//! Motor de sincronización P2P automático basado en Iroh (QUIC + TLS 1.3 E2E).
//!
//! Reemplaza el descubrimiento LAN manual por una identidad criptográfica estable
//! por dispositivo (`EndpointId`):
//! - Funciona en la misma red Wi-Fi (conexión directa) y por Internet / 4G-5G
//!   mediante *hole punching* QUIC y *relay* cifrado de extremo a extremo.
//! - Emparejamiento de 1 solo paso mediante Ticket / QR (`hadron-p2p:v1:...`).
//! - Sincronización bidireccional automática de paquetes livianos en memoria
//!   aplicados con fusión inteligente de 3 vías (`smart_merge`), sin exponer
//!   archivos `.db` / `-wal` crudos.

use crate::backups::{
    create_p2p_sync_zip_bytes_opts, decode_base64, encode_base64, restore_selective_backup_bytes,
};
use crate::constants::APP_VERSION;
use crate::storage::{append_structured_log, P2pPairedPeer, WorkspaceStorage};
use chrono::Local;
use iroh::endpoint::presets;
use iroh::{Endpoint, EndpointAddr, EndpointId, RelayUrl, SecretKey};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::str::FromStr;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::Emitter;

const P2P_ALPN: &[u8] = b"hadron-crm-p2p/1";
const TICKET_PREFIX: &str = "hadron-p2p:v1:";
const MAX_FRAME_BYTES: usize = 256 * 1024 * 1024; // 256 MB
const PAIRING_CODE_TTL_SECS: u64 = 15 * 60;
const AUTO_SYNC_INTERVAL_SECS: u64 = 180;
const LOCAL_CHANGE_DEBOUNCE_SECS: u64 = 4;

const ALL_P2P_MODULES: [&str; 9] = [
    "properties",
    "clients",
    "inquiries",
    "calendar",
    "weekly_activity",
    "sold_records",
    "notes",
    "spell_custom_dict",
    "tombstones",
];

#[derive(Clone, Debug, Serialize, Deserialize)]
struct P2pTicketPayload {
    id: String,
    #[serde(default)]
    relay: Option<String>,
    name: String,
    code: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct WireHeader {
    op: String,
    device_name: String,
    app_version: String,
    #[serde(default)]
    pairing_code: Option<String>,
    #[serde(default)]
    relay_url: Option<String>,
    #[serde(default)]
    db_sha256: Option<String>,
    #[serde(default)]
    payload_sha256: Option<String>,
    #[serde(default)]
    skip_photos: Option<bool>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct WireReplyHeader {
    status: String,
    #[serde(default)]
    message: Option<String>,
    #[serde(default)]
    device_name: Option<String>,
    #[serde(default)]
    relay_url: Option<String>,
    #[serde(default)]
    applied: bool,
    #[serde(default)]
    unchanged: bool,
    #[serde(default)]
    db_sha256: Option<String>,
    #[serde(default)]
    payload_sha256: Option<String>,
}

struct P2pState {
    started: bool,
    online: bool,
    syncing: bool,
    endpoint_id: String,
    relay_url: Option<String>,
    device_name: String,
    pairing_code: Option<String>,
    pairing_expires_at: Option<Instant>,
    last_sync_at: Option<String>,
    last_error: Option<String>,
    last_offline_peers: Vec<String>,
    last_remote_update_seq: u64,
    last_synced_db_hash: Option<String>,
    dirty_since: Option<Instant>,
    metered_network: bool,
    photos_deferred_for_wifi: bool,
    endpoint: Option<Endpoint>,
    runtime: Option<Arc<tokio::runtime::Runtime>>,
    app_handle: Option<tauri::AppHandle>,
}

impl Default for P2pState {
    fn default() -> Self {
        Self {
            started: false,
            online: false,
            syncing: false,
            endpoint_id: String::new(),
            relay_url: None,
            device_name: default_device_name(),
            pairing_code: None,
            pairing_expires_at: None,
            last_sync_at: None,
            last_error: None,
            last_offline_peers: Vec::new(),
            last_remote_update_seq: 0,
            last_synced_db_hash: None,
            dirty_since: None,
            metered_network: false,
            photos_deferred_for_wifi: false,
            endpoint: None,
            runtime: None,
            app_handle: None,
        }
    }
}

fn p2p_state() -> &'static Arc<Mutex<P2pState>> {
    static INSTANCE: OnceLock<Arc<Mutex<P2pState>>> = OnceLock::new();
    INSTANCE.get_or_init(|| Arc::new(Mutex::new(P2pState::default())))
}

fn default_device_name() -> String {
    let host = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_default();
    let clean = host.trim();
    if !clean.is_empty() {
        return format!("HADRON ({clean})");
    }
    if cfg!(target_os = "android") {
        "HADRON Android".to_string()
    } else if cfg!(target_os = "windows") {
        "HADRON Windows".to_string()
    } else if cfg!(target_os = "macos") {
        "HADRON macOS".to_string()
    } else {
        "HADRON".to_string()
    }
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(out, "{:02x}", b);
    }
    out
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(out, "{:02x}", b);
    }
    out
}

fn hex_to_32_bytes(hex: &str) -> Result<[u8; 32], String> {
    let clean = hex.trim();
    if clean.len() != 64 {
        return Err("Longitud inválida de clave secreta P2P".to_string());
    }
    let mut parsed = Vec::with_capacity(32);
    for i in 0..32 {
        let part = &clean[i * 2..i * 2 + 2];
        let byte = u8::from_str_radix(part, 16)
            .map_err(|_| "Caracteres hexadecimales inválidos en clave P2P".to_string())?;
        parsed.push(byte);
    }
    parsed
        .try_into()
        .map_err(|_| "Longitud inválida de clave secreta P2P".to_string())
}

fn generate_pairing_code() -> String {
    let now_ns = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut hasher = Sha256::new();
    hasher.update(now_ns.to_le_bytes());
    hasher.update(std::process::id().to_le_bytes());
    hasher.update(SecretKey::generate().to_bytes());
    let digest = hasher.finalize();
    let hex = bytes_to_hex(&digest[..6]);
    hex.to_uppercase()
}

fn encode_frame<T: Serialize>(header: &T, body: &[u8]) -> Result<Vec<u8>, String> {
    let hdr_bytes = serde_json::to_vec(header).map_err(|e| e.to_string())?;
    let hdr_len = u32::try_from(hdr_bytes.len())
        .map_err(|_| "Encabezado P2P demasiado grande".to_string())?;
    let mut frame = Vec::with_capacity(4 + hdr_bytes.len() + body.len());
    frame.extend_from_slice(&hdr_len.to_be_bytes());
    frame.extend_from_slice(&hdr_bytes);
    frame.extend_from_slice(body);
    Ok(frame)
}

fn decode_frame<T: for<'de> Deserialize<'de>>(raw: &[u8]) -> Result<(T, &[u8]), String> {
    if raw.len() < 4 {
        return Err("Trama P2P incompleta".to_string());
    }
    let hdr_len = u32::from_be_bytes([raw[0], raw[1], raw[2], raw[3]]) as usize;
    if raw.len() < 4 + hdr_len {
        return Err("Encabezado P2P truncado".to_string());
    }
    let header: T = serde_json::from_slice(&raw[4..4 + hdr_len])
        .map_err(|e| format!("JSON P2P inválido: {e}"))?;
    Ok((header, &raw[4 + hdr_len..]))
}

fn ensure_or_create_secret_key(app: &tauri::AppHandle) -> (SecretKey, String) {
    let mut cfg = WorkspaceStorage::load_config(app);
    let device_name = cfg
        .p2p_device_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(default_device_name);

    if let Some(ref hex) = cfg.p2p_secret_hex {
        if let Ok(bytes) = hex_to_32_bytes(hex) {
            return (SecretKey::from_bytes(&bytes), device_name);
        }
    }

    let key = SecretKey::generate();
    cfg.p2p_secret_hex = Some(bytes_to_hex(&key.to_bytes()));
    if cfg.p2p_device_name.is_none() {
        cfg.p2p_device_name = Some(device_name.clone());
    }
    if cfg.p2p_auto_sync.is_none() {
        cfg.p2p_auto_sync = Some(true);
    }
    let _ = WorkspaceStorage::save_config(app, &cfg);
    (key, device_name)
}

fn upsert_paired_peer(
    app: &tauri::AppHandle,
    endpoint_id: &str,
    device_name: &str,
    relay_url: Option<String>,
    mark_synced: bool,
) -> Result<Vec<P2pPairedPeer>, String> {
    let mut cfg = WorkspaceStorage::load_config(app);
    let mut peers = cfg.p2p_paired_peers.take().unwrap_or_default();
    let now_str = Local::now().format("%d/%m/%Y %H:%M").to_string();

    if let Some(existing) = peers.iter_mut().find(|p| p.endpoint_id == endpoint_id) {
        if !device_name.trim().is_empty() {
            existing.device_name = device_name.trim().to_string();
        }
        if relay_url.is_some() {
            existing.relay_url = relay_url;
        }
        if mark_synced {
            existing.last_sync_at = Some(now_str);
        }
    } else {
        peers.push(P2pPairedPeer {
            endpoint_id: endpoint_id.to_string(),
            device_name: if device_name.trim().is_empty() {
                "HADRON P2P".to_string()
            } else {
                device_name.trim().to_string()
            },
            relay_url,
            added_at: now_str.clone(),
            last_sync_at: if mark_synced { Some(now_str) } else { None },
        });
    }

    cfg.p2p_paired_peers = Some(peers.clone());
    WorkspaceStorage::save_config(app, &cfg)?;
    Ok(peers)
}

fn mark_peer_online_and_emit(app: &tauri::AppHandle, device_name: &str, event_kind: &str) {
    let low = device_name.trim().to_lowercase();
    if let Ok(mut g) = p2p_state().lock() {
        if !low.is_empty() {
            g.last_offline_peers
                .retain(|n| n.trim().to_lowercase() != low);
        }
    }
    let _ = app.emit(
        "hadron:p2p-changed",
        json!({ "kind": event_kind, "device_name": device_name }),
    );
}

fn is_peer_trusted(app: &tauri::AppHandle, endpoint_id: &str) -> bool {
    let cfg = WorkspaceStorage::load_config(app);
    cfg.p2p_paired_peers
        .as_deref()
        .unwrap_or(&[])
        .iter()
        .any(|p| p.endpoint_id == endpoint_id)
}

fn build_peer_addr(endpoint_id: &str, relay_url: Option<&str>) -> Result<EndpointAddr, String> {
    let id = EndpointId::from_str(endpoint_id.trim())
        .map_err(|e| format!("EndpointId inválido: {e}"))?;
    let mut addr = EndpointAddr::new(id);
    if let Some(r) = relay_url.map(str::trim).filter(|s| !s.is_empty()) {
        if let Ok(parsed) = RelayUrl::from_str(r) {
            addr = addr.with_relay_url(parsed);
        }
    }
    Ok(addr)
}

fn current_relay_string(ep: &Endpoint) -> Option<String> {
    let addr = ep.addr();
    let res = addr.relay_urls().next().map(|u| u.to_string());
    res
}

fn apply_incoming_zip_blocking(app: &tauri::AppHandle, zip_bytes: &[u8]) -> Result<bool, String> {
    let st = WorkspaceStorage::for_app(app)?;
    let mods: Vec<String> = ALL_P2P_MODULES.iter().map(|s| s.to_string()).collect();
    let res = restore_selective_backup_bytes(
        zip_bytes,
        "p2p_sync_auto.zip",
        &mods,
        "smart_merge",
        &st,
        Some(app),
    )?;
    let changed = res
        .get("changed_total")
        .and_then(|v| v.as_u64())
        .unwrap_or(0)
        > 0;
    Ok(changed)
}

fn build_local_zip_blocking(
    app: &tauri::AppHandle,
    include_photos: bool,
) -> Result<(Vec<u8>, String, String), String> {
    let st = WorkspaceStorage::for_app(app)?;
    let cfg = WorkspaceStorage::load_config(app);
    let (zip_bytes, db_sha256) = create_p2p_sync_zip_bytes_opts(&st, Some(&cfg), include_photos)?;
    let payload_sha256 = sha256_hex(&zip_bytes);
    Ok((zip_bytes, db_sha256, payload_sha256))
}

async fn send_reply_and_wait(
    mut send: iroh::endpoint::SendStream,
    conn: iroh::endpoint::Connection,
    frame: &[u8],
) {
    if send.write_all(frame).await.is_ok() {
        let _ = send.finish();
        // Esperar cierre limpio del par remoto para no abortar QUIC antes de que reciba el FIN
        let _ = tokio::time::timeout(Duration::from_secs(12), conn.closed()).await;
    }
}

async fn handle_incoming_connection(conn: iroh::endpoint::Connection, app: tauri::AppHandle) {
    let remote_id = conn.remote_id().to_string();
    let (send, mut recv) = match conn.accept_bi().await {
        Ok(pair) => pair,
        Err(_) => return,
    };

    let raw = match recv.read_to_end(MAX_FRAME_BYTES).await {
        Ok(b) => b,
        Err(_) => return,
    };

    let (hdr, body) = match decode_frame::<WireHeader>(&raw) {
        Ok(parsed) => parsed,
        Err(err) => {
            let reply = WireReplyHeader {
                status: "error".to_string(),
                message: Some(err),
                device_name: None,
                relay_url: None,
                applied: false,
                unchanged: false,
                db_sha256: None,
                payload_sha256: None,
            };
            if let Ok(frame) = encode_frame(&reply, &[]) {
                send_reply_and_wait(send, conn, &frame).await;
            }
            return;
        }
    };

    let (local_name, local_relay) = {
        let st_guard = p2p_state().lock();
        match st_guard {
            Ok(g) => (g.device_name.clone(), g.relay_url.clone()),
            Err(_) => (default_device_name(), None),
        }
    };

    if hdr.op == "pair_hello" {
        let code_ok = {
            let st_guard = p2p_state().lock();
            match st_guard {
                Ok(mut g) => {
                    let valid = match (&g.pairing_code, g.pairing_expires_at, &hdr.pairing_code) {
                        (Some(expected), Some(exp), Some(got)) => {
                            Instant::now() <= exp && expected.eq_ignore_ascii_case(got.trim())
                        }
                        _ => false,
                    };
                    if valid {
                        g.pairing_code = None;
                        g.pairing_expires_at = None;
                    }
                    valid
                }
                Err(_) => false,
            }
        };

        let reply = if code_ok || is_peer_trusted(&app, &remote_id) {
            match upsert_paired_peer(&app, &remote_id, &hdr.device_name, hdr.relay_url.clone(), false) {
                Ok(_) => {
                    mark_peer_online_and_emit(&app, &hdr.device_name, "paired");
                    if let Ok(st) = WorkspaceStorage::for_app(&app) {
                        append_structured_log(
                            &st.log_file(),
                            "INFO",
                            "P2P_PAIR",
                            "Dispositivo vinculado por P2P",
                            &format!("{} ({})", hdr.device_name, remote_id),
                        );
                    }
                    WireReplyHeader {
                        status: "ok".to_string(),
                        message: Some("Dispositivo vinculado correctamente".to_string()),
                        device_name: Some(local_name),
                        relay_url: local_relay,
                        applied: false,
                        unchanged: false,
                        db_sha256: None,
                        payload_sha256: None,
                    }
                }
                Err(save_err) => WireReplyHeader {
                    status: "error".to_string(),
                    message: Some(format!("El equipo remoto no pudo guardar la vinculación: {save_err}")),
                    device_name: Some(local_name),
                    relay_url: local_relay,
                    applied: false,
                    unchanged: false,
                    db_sha256: None,
                    payload_sha256: None,
                },
            }
        } else {
            WireReplyHeader {
                status: "error".to_string(),
                message: Some("Código de vinculación inválido o vencido. Generá un ticket nuevo.".to_string()),
                device_name: Some(local_name),
                relay_url: local_relay,
                applied: false,
                unchanged: false,
                db_sha256: None,
                payload_sha256: None,
            }
        };

        if let Ok(frame) = encode_frame(&reply, &[]) {
            send_reply_and_wait(send, conn, &frame).await;
        }
        return;
    }

    if !is_peer_trusted(&app, &remote_id) {
        let reply = WireReplyHeader {
            status: "error".to_string(),
            message: Some("El otro equipo ya no tiene este dispositivo vinculado (p. ej. se borraron sus datos). Desvinculá y volvé a escanear el QR.".to_string()),
            device_name: Some(local_name),
            relay_url: local_relay,
            applied: false,
            unchanged: false,
            db_sha256: None,
            payload_sha256: None,
        };
        if let Ok(frame) = encode_frame(&reply, &[]) {
            send_reply_and_wait(send, conn, &frame).await;
        }
        return;
    }

    if hdr.op == "sync_exchange" {
        if let Some(ref expected_sha) = hdr.payload_sha256 {
            if !body.is_empty() && sha256_hex(body) != *expected_sha {
                let reply = WireReplyHeader {
                    status: "error".to_string(),
                    message: Some("Error de integridad SHA-256 en el paquete recibido.".to_string()),
                    device_name: Some(local_name),
                    relay_url: local_relay,
                    applied: false,
                    unchanged: false,
                    db_sha256: None,
                    payload_sha256: None,
                };
                if let Ok(frame) = encode_frame(&reply, &[]) {
                    send_reply_and_wait(send, conn, &frame).await;
                }
                return;
            }
        }

        let app_clone = app.clone();
        let body_owned = body.to_vec();
        let remote_db_hash = hdr.db_sha256.clone();
        let reply_include_photos = !hdr.skip_photos.unwrap_or(false);

        let exchange_res = tokio::task::spawn_blocking(move || -> Result<(bool, Vec<u8>, String, String), String> {
            let (_, before_db_hash, _) = build_local_zip_blocking(&app_clone, false)?;
            let mut applied = false;
            if !body_owned.is_empty() && remote_db_hash.as_deref() != Some(before_db_hash.as_str()) {
                applied = apply_incoming_zip_blocking(&app_clone, &body_owned)?;
            }
            let (after_zip, after_db_hash, after_payload_hash) = build_local_zip_blocking(&app_clone, reply_include_photos)?;
            Ok((applied, after_zip, after_db_hash, after_payload_hash))
        })
        .await;

        match exchange_res {
            Ok(Ok((applied, after_zip, after_db_hash, after_payload_hash))) => {
                let unchanged_for_sender = hdr.db_sha256.as_deref() == Some(after_db_hash.as_str());
                let now_str = Local::now().format("%d/%m/%Y %H:%M").to_string();
                let _ = upsert_paired_peer(&app, &remote_id, &hdr.device_name, hdr.relay_url.clone(), true);

                if let Ok(mut g) = p2p_state().lock() {
                    g.last_sync_at = Some(now_str);
                    g.last_error = None;
                    g.last_synced_db_hash = Some(after_db_hash.clone());
                    if applied {
                        g.last_remote_update_seq = g.last_remote_update_seq.saturating_add(1);
                    }
                }
                mark_peer_online_and_emit(
                    &app,
                    &hdr.device_name,
                    if applied { "synced_applied" } else { "synced" },
                );

                let (reply_hdr, reply_body): (WireReplyHeader, &[u8]) = if unchanged_for_sender {
                    (
                        WireReplyHeader {
                            status: "ok".to_string(),
                            message: None,
                            device_name: Some(local_name),
                            relay_url: local_relay,
                            applied,
                            unchanged: true,
                            db_sha256: Some(after_db_hash),
                            payload_sha256: None,
                        },
                        &[],
                    )
                } else {
                    (
                        WireReplyHeader {
                            status: "ok".to_string(),
                            message: None,
                            device_name: Some(local_name),
                            relay_url: local_relay,
                            applied,
                            unchanged: false,
                            db_sha256: Some(after_db_hash),
                            payload_sha256: Some(after_payload_hash),
                        },
                        &after_zip,
                    )
                };

                if let Ok(frame) = encode_frame(&reply_hdr, reply_body) {
                    send_reply_and_wait(send, conn, &frame).await;
                }
            }
            Ok(Err(err)) => {
                let reply = WireReplyHeader {
                    status: "error".to_string(),
                    message: Some(err),
                    device_name: Some(local_name),
                    relay_url: local_relay,
                    applied: false,
                    unchanged: false,
                    db_sha256: None,
                    payload_sha256: None,
                };
                if let Ok(frame) = encode_frame(&reply, &[]) {
                    send_reply_and_wait(send, conn, &frame).await;
                }
            }
            Err(join_err) => {
                let reply = WireReplyHeader {
                    status: "error".to_string(),
                    message: Some(format!("Error interno P2P: {join_err}")),
                    device_name: Some(local_name),
                    relay_url: local_relay,
                    applied: false,
                    unchanged: false,
                    db_sha256: None,
                    payload_sha256: None,
                };
                if let Ok(frame) = encode_frame(&reply, &[]) {
                    send_reply_and_wait(send, conn, &frame).await;
                }
            }
        }
    }
}

async fn sync_with_single_peer(
    ep: &Endpoint,
    app: &tauri::AppHandle,
    peer: &P2pPairedPeer,
    force_full: bool,
) -> Result<bool, String> {
    let addr = build_peer_addr(&peer.endpoint_id, peer.relay_url.as_deref())?;
    let (local_name, local_relay, last_synced_hash, is_metered) = {
        let g = p2p_state().lock().map_err(|_| "Estado P2P bloqueado".to_string())?;
        (
            g.device_name.clone(),
            g.relay_url.clone(),
            g.last_synced_db_hash.clone(),
            g.metered_network,
        )
    };
    let include_photos = !is_metered;
    let app_for_zip = app.clone();
    let (local_zip, local_db_hash, local_payload_hash) =
        tokio::task::spawn_blocking(move || build_local_zip_blocking(&app_for_zip, include_photos))
            .await
            .map_err(|e| format!("Error preparando datos P2P: {e}"))??;

    if current_relay_string(ep).is_none() {
        let _ = tokio::time::timeout(Duration::from_secs(3), ep.online()).await;
    }
    let conn = tokio::time::timeout(Duration::from_secs(18), ep.connect(addr, P2P_ALPN))
        .await
        .map_err(|_| format!("Tiempo de espera agotado al conectar con {}", peer.device_name))?
        .map_err(|e| format!("No se pudo conectar con {}: {e}", peer.device_name))?;

    let (mut send, mut recv) = conn
        .open_bi()
        .await
        .map_err(|e| format!("No se pudo abrir canal P2P: {e}"))?;

    // Fase 2 (delta/sonda liviana): solo omitimos cuerpo en sync automático si ya convergimos.
    // En sincronización manual o inicial (force_full), siempre enviamos nuestro paquete completo
    // para que un dispositivo recién limpiado reciba los datos de inmediato.
    let send_empty_probe =
        !force_full && peer.last_sync_at.is_some() && last_synced_hash.as_deref() == Some(local_db_hash.as_str());
    let req_hdr = WireHeader {
        op: "sync_exchange".to_string(),
        device_name: local_name,
        app_version: APP_VERSION.to_string(),
        pairing_code: None,
        relay_url: local_relay,
        db_sha256: Some(local_db_hash.clone()),
        payload_sha256: if send_empty_probe {
            None
        } else {
            Some(local_payload_hash)
        },
        skip_photos: if is_metered { Some(true) } else { None },
    };
    if let Ok(mut g) = p2p_state().lock() {
        if is_metered {
            g.photos_deferred_for_wifi = true;
        } else {
            g.photos_deferred_for_wifi = false;
        }
    }
    let req_body: &[u8] = if send_empty_probe { &[] } else { &local_zip };
    let req_frame = encode_frame(&req_hdr, req_body)?;
    send.write_all(&req_frame)
        .await
        .map_err(|e| format!("Error enviando paquete P2P: {e}"))?;
    send.finish()
        .map_err(|e| format!("Error cerrando envío P2P: {e}"))?;

    let reply_raw = tokio::time::timeout(Duration::from_secs(120), recv.read_to_end(MAX_FRAME_BYTES))
        .await
        .map_err(|_| "Tiempo de espera agotado esperando respuesta P2P".to_string())?
        .map_err(|e| format!("Error leyendo respuesta P2P: {e}"))?;

    let (reply_hdr, reply_body) = decode_frame::<WireReplyHeader>(&reply_raw)?;
    if reply_hdr.status != "ok" {
        conn.close(1u32.into(), b"err");
        return Err(reply_hdr
            .message
            .unwrap_or_else(|| "El dispositivo remoto rechazó la sincronización".to_string()));
    }

    let mut applied_remote = false;
    if !reply_hdr.unchanged && !reply_body.is_empty() {
        if let Some(ref expected_sha) = reply_hdr.payload_sha256 {
            if sha256_hex(reply_body) != *expected_sha {
                conn.close(1u32.into(), b"sha");
                return Err("Error de integridad SHA-256 en la respuesta remota".to_string());
            }
        }
        let app_for_apply = app.clone();
        let body_owned = reply_body.to_vec();
        applied_remote = tokio::task::spawn_blocking(move || apply_incoming_zip_blocking(&app_for_apply, &body_owned))
            .await
            .map_err(|e| format!("Error aplicando cambios remotos: {e}"))??;
    }

    conn.close(0u32.into(), b"ok");

    let remote_name = reply_hdr
        .device_name
        .as_deref()
        .unwrap_or(&peer.device_name);
    let _ = upsert_paired_peer(
        app,
        &peer.endpoint_id,
        remote_name,
        reply_hdr.relay_url.or_else(|| peer.relay_url.clone()),
        true,
    );

    let now_str = Local::now().format("%d/%m/%Y %H:%M").to_string();
    let probe_diverged = send_empty_probe
        && !reply_hdr.unchanged
        && reply_hdr.db_sha256.as_deref() != Some(local_db_hash.as_str());
    if let Ok(mut g) = p2p_state().lock() {
        g.last_sync_at = Some(now_str);
        g.last_error = None;
        if probe_diverged {
            // El remoto tenía un estado distinto (ej. base borrada) y solo enviamos sonda vacía:
            // forzar reenvío completo en el próximo ciclo inmediato.
            g.last_synced_db_hash = None;
            g.dirty_since = Some(Instant::now());
        } else {
            g.last_synced_db_hash = reply_hdr.db_sha256.or(Some(local_db_hash));
            g.dirty_since = None;
        }
        let p_low = peer.device_name.trim().to_lowercase();
        let r_low = remote_name.trim().to_lowercase();
        g.last_offline_peers.retain(|n| {
            let nl = n.trim().to_lowercase();
            nl != p_low && nl != r_low
        });
        if applied_remote {
            g.last_remote_update_seq = g.last_remote_update_seq.saturating_add(1);
        }
    }
    mark_peer_online_and_emit(
        app,
        remote_name,
        if applied_remote { "synced_applied" } else { "synced" },
    );

    Ok(applied_remote || reply_hdr.applied)
}

fn is_peer_offline_error(err: &str) -> bool {
    let low = err.to_lowercase();
    // Distinguir dispositivo apagado/inaccesible de timeouts de transferencia de datos
    if low.contains("esperando respuesta")
        || low.contains("leyendo respuesta")
        || low.contains("enviando paquete")
        || low.contains("integridad sha-256")
    {
        return false;
    }
    low.contains("tiempo de espera agotado al conectar")
        || low.contains("no se pudo conectar")
        || low.contains("timed out")
        || low.contains("unreachable")
        || low.contains("no route")
        || low.contains("refused")
}

async fn run_sync_all_peers(
    ep: &Endpoint,
    app: &tauri::AppHandle,
    force_full: bool,
) -> Result<Value, String> {
    let already_syncing = {
        let mut g = p2p_state().lock().map_err(|_| "Estado P2P bloqueado".to_string())?;
        if g.syncing {
            true
        } else {
            g.syncing = true;
            false
        }
    };
    if already_syncing {
        return Ok(json!({ "status": "busy", "synced_peers": 0 }));
    }

    let cfg = WorkspaceStorage::load_config(app);
    let peers = cfg.p2p_paired_peers.unwrap_or_default();
    let mut synced = 0usize;
    let mut changed = false;
    let mut offline_peers: Vec<String> = Vec::new();
    let mut errors: Vec<String> = Vec::new();

    for peer in &peers {
        match sync_with_single_peer(ep, app, peer, force_full).await {
            Ok(did_change) => {
                synced += 1;
                if did_change {
                    changed = true;
                }
            }
            Err(err) => {
                if is_peer_offline_error(&err) {
                    offline_peers.push(peer.device_name.clone());
                } else {
                    errors.push(format!("{}: {}", peer.device_name, err));
                }
            }
        }
    }

    if let Ok(mut g) = p2p_state().lock() {
        g.syncing = false;
        g.last_offline_peers = offline_peers.clone();
        if !errors.is_empty() {
            g.last_error = Some(errors[0].clone());
        } else {
            g.last_error = None;
        }
    }

    Ok(json!({
        "status": if synced > 0 || peers.is_empty() { "ok" } else if errors.is_empty() { "offline" } else { "partial" },
        "synced_peers": synced,
        "total_peers": peers.len(),
        "changed": changed,
        "offline_peers": offline_peers,
        "errors": errors,
    }))
}

pub fn start_background_if_needed(app: tauri::AppHandle) {
    let should_start = {
        match p2p_state().lock() {
            Ok(mut g) => {
                if g.started {
                    false
                } else {
                    g.started = true;
                    g.app_handle = Some(app.clone());
                    true
                }
            }
            Err(_) => false,
        }
    };
    if !should_start {
        return;
    }

    let (secret_key, device_name) = ensure_or_create_secret_key(&app);
    let expected_id = secret_key.public().to_string();
    if let Ok(mut g) = p2p_state().lock() {
        g.endpoint_id = expected_id;
        g.device_name = device_name;
    }

    let rt = match tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .thread_name("hadron-p2p")
        .enable_all()
        .build()
    {
        Ok(r) => Arc::new(r),
        Err(e) => {
            if let Ok(mut g) = p2p_state().lock() {
                g.last_error = Some(format!("No se pudo iniciar motor P2P: {e}"));
                g.started = false;
            }
            return;
        }
    };

    if let Ok(mut g) = p2p_state().lock() {
        g.runtime = Some(Arc::clone(&rt));
    }

    let rt_bg = Arc::clone(&rt);
    let app_bg = app.clone();
    rt_bg.spawn(async move {
        let ep = match Endpoint::builder(presets::N0)
            .secret_key(secret_key)
            .alpns(vec![P2P_ALPN.to_vec()])
            .bind()
            .await
        {
            Ok(e) => e,
            Err(e) => {
                if let Ok(mut g) = p2p_state().lock() {
                    g.last_error = Some(format!("Error iniciando nodo Iroh: {e}"));
                    g.started = false;
                }
                return;
            }
        };

        let _ = tokio::time::timeout(Duration::from_secs(6), ep.online()).await;
        let relay = current_relay_string(&ep);
        let ep_id = ep.id().to_string();
        if let Ok(mut g) = p2p_state().lock() {
            g.endpoint_id = ep_id;
            g.relay_url = relay.clone();
            g.online = relay.is_some();
            g.endpoint = Some(ep.clone());
        }

        // Bucle de recepción de conexiones entrantes
        let ep_accept = ep.clone();
        let app_accept = app_bg.clone();
        tokio::spawn(async move {
            while let Some(incoming) = ep_accept.accept().await {
                let app_conn = app_accept.clone();
                tokio::spawn(async move {
                    if let Ok(conn) = incoming.await {
                        handle_incoming_connection(conn, app_conn).await;
                    }
                });
            }
        });

        // Bucle periódico de auto-sincronización y debounce por cambios locales
        let mut tick = tokio::time::interval(Duration::from_secs(5));
        let mut last_periodic = Instant::now();
        let mut ran_initial = false;

        loop {
            tick.tick().await;
            let relay_now = current_relay_string(&ep);
            let (auto_enabled, has_peers) = {
                let cfg = WorkspaceStorage::load_config(&app_bg);
                let enabled = cfg.p2p_auto_sync.unwrap_or(true);
                let peers_non_empty = cfg
                    .p2p_paired_peers
                    .as_deref()
                    .map(|p| !p.is_empty())
                    .unwrap_or(false);
                (enabled, peers_non_empty)
            };

            let dirty_ready = {
                match p2p_state().lock() {
                    Ok(mut g) => {
                        g.relay_url = relay_now.clone();
                        g.online = relay_now.is_some();
                        match g.dirty_since {
                            Some(t) if t.elapsed() >= Duration::from_secs(LOCAL_CHANGE_DEBOUNCE_SECS) => true,
                            _ => false,
                        }
                    }
                    Err(_) => false,
                }
            };

            let periodic_due = !ran_initial
                || last_periodic.elapsed() >= Duration::from_secs(AUTO_SYNC_INTERVAL_SECS);

            if auto_enabled && has_peers && (dirty_ready || periodic_due) {
                ran_initial = true;
                last_periodic = Instant::now();
                let _ = run_sync_all_peers(&ep, &app_bg, false).await;
            }
        }
    });
}

pub fn notify_local_change() {
    if let Ok(mut g) = p2p_state().lock() {
        g.dirty_since = Some(Instant::now());
    }
}

pub fn set_metered_network(metered: bool) -> Value {
    let mut triggered_wifi_catchup = false;
    if let Ok(mut g) = p2p_state().lock() {
        let was_metered = g.metered_network;
        g.metered_network = metered;
        if was_metered && !metered && g.photos_deferred_for_wifi {
            g.last_synced_db_hash = None;
            g.dirty_since = Some(Instant::now());
            triggered_wifi_catchup = true;
        }
    }
    json!({ "status": "ok", "metered": metered, "wifi_catchup": triggered_wifi_catchup })
}

pub fn get_p2p_status(app: &tauri::AppHandle) -> Value {
    start_background_if_needed(app.clone());
    let cfg = WorkspaceStorage::load_config(app);
    let peers = cfg.p2p_paired_peers.unwrap_or_default();
    let auto_sync = cfg.p2p_auto_sync.unwrap_or(true);

    let snap = {
        match p2p_state().lock() {
            Ok(g) => json!({
                "status": "ok",
                "started": g.started,
                "online": g.online,
                "syncing": g.syncing,
                "endpoint_id": g.endpoint_id,
                "relay_url": g.relay_url,
                "device_name": g.device_name,
                "auto_sync": auto_sync,
                "last_sync_at": g.last_sync_at,
                "last_error": g.last_error,
                "offline_peers": g.last_offline_peers,
                "remote_update_seq": g.last_remote_update_seq,
                "paired_peers": peers,
            }),
            Err(_) => json!({
                "status": "error",
                "started": false,
                "online": false,
                "paired_peers": peers,
            }),
        }
    };
    snap
}

pub fn create_pairing_ticket(
    app: &tauri::AppHandle,
    device_name: Option<String>,
) -> Result<Value, String> {
    start_background_if_needed(app.clone());

    let (ep_opt, rt_opt) = {
        let mut g = p2p_state().lock().map_err(|_| "Estado P2P bloqueado".to_string())?;
        if let Some(ref dn) = device_name {
            let clean = dn.trim();
            if !clean.is_empty() {
                g.device_name = clean.to_string();
                let mut cfg = WorkspaceStorage::load_config(app);
                cfg.p2p_device_name = Some(clean.to_string());
                let _ = WorkspaceStorage::save_config(app, &cfg);
            }
        }
        (g.endpoint.clone(), g.runtime.clone())
    };

    // Esperar brevemente a que el endpoint tenga relay si acaba de iniciar
    let mut relay_url: Option<String> = None;
    let endpoint_id: String;
    if let (Some(ep), Some(rt)) = (ep_opt, rt_opt) {
        let ep_wait = ep.clone();
        let _ = rt.block_on(async {
            let _ = tokio::time::timeout(Duration::from_secs(4), ep_wait.online()).await;
        });
        relay_url = current_relay_string(&ep);
        endpoint_id = ep.id().to_string();
    } else {
        let (key, _) = ensure_or_create_secret_key(app);
        endpoint_id = key.public().to_string();
    }

    let code = generate_pairing_code();
    let final_name = {
        let mut g = p2p_state().lock().map_err(|_| "Estado P2P bloqueado".to_string())?;
        g.pairing_code = Some(code.clone());
        g.pairing_expires_at = Some(Instant::now() + Duration::from_secs(PAIRING_CODE_TTL_SECS));
        if relay_url.is_some() {
            g.relay_url = relay_url.clone();
            g.online = true;
        }
        g.device_name.clone()
    };

    let payload = P2pTicketPayload {
        id: endpoint_id.clone(),
        relay: relay_url.clone(),
        name: final_name.clone(),
        code: code.clone(),
    };
    let raw_json = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
    let ticket = format!("{TICKET_PREFIX}{}", encode_base64(&raw_json));

    Ok(json!({
        "status": "ok",
        "ticket": ticket,
        "endpoint_id": endpoint_id,
        "relay_url": relay_url,
        "device_name": final_name,
        "expires_minutes": PAIRING_CODE_TTL_SECS / 60,
    }))
}

pub fn pair_with_ticket(app: &tauri::AppHandle, ticket_raw: &str) -> Result<Value, String> {
    start_background_if_needed(app.clone());
    let cleaned = ticket_raw.trim();
    let b64 = cleaned
        .strip_prefix(TICKET_PREFIX)
        .ok_or_else(|| "El código de vinculación no tiene formato HADRON válido.".to_string())?;
    let decoded = decode_base64(b64)?;
    let ticket: P2pTicketPayload = serde_json::from_slice(&decoded)
        .map_err(|e| format!("Ticket de vinculación corrupto: {e}"))?;

    let (ep, rt, local_name, local_relay, own_id) = {
        let g = p2p_state().lock().map_err(|_| "Estado P2P bloqueado".to_string())?;
        let ep = g
            .endpoint
            .clone()
            .ok_or_else(|| "El nodo P2P aún se está iniciando. Reintentá en 2 segundos.".to_string())?;
        let rt = g
            .runtime
            .clone()
            .ok_or_else(|| "Runtime P2P no disponible.".to_string())?;
        (
            ep,
            rt,
            g.device_name.clone(),
            g.relay_url.clone(),
            g.endpoint_id.clone(),
        )
    };

    if ticket.id.trim() == own_id.trim() {
        return Err("No podés vincular este dispositivo consigo mismo.".to_string());
    }

    let addr = build_peer_addr(&ticket.id, ticket.relay.as_deref())?;
    let app_clone = app.clone();
    let ticket_clone = ticket.clone();

    let ep_for_bg = ep.clone();
    let app_for_bg = app.clone();
    let (remote_name, remote_relay, paired_peers, new_peer) = rt.block_on(async move {
        if current_relay_string(&ep).is_none() {
            let _ = tokio::time::timeout(Duration::from_secs(3), ep.online()).await;
        }
        let conn = tokio::time::timeout(Duration::from_secs(20), ep.connect(addr, P2P_ALPN))
            .await
            .map_err(|_| "No se pudo contactar al otro dispositivo. Verificá que ambos tengan HADRON abierto y conexión a red.".to_string())?
            .map_err(|e| format!("Error de conexión P2P: {e}"))?;

        let (mut send, mut recv) = conn
            .open_bi()
            .await
            .map_err(|e| format!("Error abriendo canal de vinculación: {e}"))?;

        let req = WireHeader {
            op: "pair_hello".to_string(),
            device_name: local_name,
            app_version: APP_VERSION.to_string(),
            pairing_code: Some(ticket_clone.code.clone()),
            relay_url: local_relay,
            db_sha256: None,
            payload_sha256: None,
            skip_photos: None,
        };
        let frame = encode_frame(&req, &[])?;
        send.write_all(&frame)
            .await
            .map_err(|e| format!("Error enviando solicitud de vinculación: {e}"))?;
        send.finish()
            .map_err(|e| format!("Error cerrando envío de vinculación: {e}"))?;

        let raw_reply = tokio::time::timeout(Duration::from_secs(15), recv.read_to_end(1024 * 1024))
            .await
            .map_err(|_| "Tiempo de espera agotado al confirmar vinculación.".to_string())?
            .map_err(|e| format!("Error leyendo respuesta de vinculación: {e}"))?;

        let (reply, _) = decode_frame::<WireReplyHeader>(&raw_reply)?;
        conn.close(0u32.into(), b"paired");

        if reply.status != "ok" {
            return Err(reply
                .message
                .unwrap_or_else(|| "El dispositivo remoto rechazó la vinculación.".to_string()));
        }

        let peer_name = reply.device_name.unwrap_or_else(|| ticket_clone.name.clone());
        let peer_relay = reply.relay_url.or_else(|| ticket_clone.relay.clone());
        let peers_now = upsert_paired_peer(&app_clone, &ticket_clone.id, &peer_name, peer_relay.clone(), false)?;
        mark_peer_online_and_emit(&app_clone, &peer_name, "paired");

        let new_peer = P2pPairedPeer {
            endpoint_id: ticket_clone.id.clone(),
            device_name: peer_name.clone(),
            relay_url: peer_relay.clone(),
            added_at: Local::now().format("%d/%m/%Y %H:%M").to_string(),
            last_sync_at: None,
        };
        Ok::<(String, Option<String>, Vec<P2pPairedPeer>, P2pPairedPeer), String>(
            (peer_name, peer_relay, peers_now, new_peer),
        )
    })?;

    // Fase 1 asíncrona: disparar convergencia inicial en segundo plano sin trabar el botón de vincular
    rt.spawn(async move {
        tokio::time::sleep(Duration::from_millis(350)).await;
        if let Err(err) = sync_with_single_peer(&ep_for_bg, &app_for_bg, &new_peer, true).await {
            if let Ok(mut g) = p2p_state().lock() {
                g.last_error = Some(format!("{}: {}", new_peer.device_name, err));
            }
            mark_peer_online_and_emit(&app_for_bg, &new_peer.device_name, "sync_error");
        }
    });

    Ok(json!({
        "status": "ok",
        "peer": {
            "endpoint_id": ticket.id,
            "device_name": remote_name,
            "relay_url": remote_relay,
        },
        "paired_peers": paired_peers,
        "initial_synced": false,
        "initial_sync_started": true,
        "initial_sync_error": Value::Null,
    }))
}

pub fn sync_now(app: &tauri::AppHandle) -> Result<Value, String> {
    start_background_if_needed(app.clone());
    let (ep, rt) = {
        let g = p2p_state().lock().map_err(|_| "Estado P2P bloqueado".to_string())?;
        let ep = g
            .endpoint
            .clone()
            .ok_or_else(|| "El nodo P2P aún se está iniciando. Reintentá en 2 segundos.".to_string())?;
        let rt = g
            .runtime
            .clone()
            .ok_or_else(|| "Runtime P2P no disponible.".to_string())?;
        (ep, rt)
    };
    let app_clone = app.clone();
    rt.block_on(async move { run_sync_all_peers(&ep, &app_clone, true).await })
}

pub fn unpair_peer(app: &tauri::AppHandle, endpoint_id: &str) -> Result<Value, String> {
    let mut cfg = WorkspaceStorage::load_config(app);
    let mut peers = cfg.p2p_paired_peers.take().unwrap_or_default();
    let before = peers.len();
    peers.retain(|p| p.endpoint_id != endpoint_id.trim());
    cfg.p2p_paired_peers = Some(peers.clone());
    WorkspaceStorage::save_config(app, &cfg)?;
    Ok(json!({
        "status": "ok",
        "removed": before.saturating_sub(peers.len()),
        "paired_peers": peers,
    }))
}

pub fn set_auto_sync(app: &tauri::AppHandle, enabled: bool) -> Result<Value, String> {
    let mut cfg = WorkspaceStorage::load_config(app);
    cfg.p2p_auto_sync = Some(enabled);
    WorkspaceStorage::save_config(app, &cfg)?;
    Ok(json!({
        "status": "ok",
        "auto_sync": enabled,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex_secret_key_roundtrip() {
        let sk = SecretKey::generate();
        let hex = bytes_to_hex(&sk.to_bytes());
        assert_eq!(hex.len(), 64);
        let decoded = hex_to_32_bytes(&hex).expect("valid hex");
        let sk2 = SecretKey::from_bytes(&decoded);
        assert_eq!(sk.public().to_string(), sk2.public().to_string());
    }

    #[test]
    fn wire_frame_roundtrip() {
        let hdr = WireHeader {
            op: "sync_exchange".to_string(),
            device_name: "Test PC".to_string(),
            app_version: "1.5.1".to_string(),
            pairing_code: None,
            relay_url: None,
            db_sha256: Some("abc".to_string()),
            payload_sha256: Some("def".to_string()),
            skip_photos: None,
        };
        let body = b"zip-payload-demo";
        let frame = encode_frame(&hdr, body).expect("encode");
        let (out_hdr, out_body) = decode_frame::<WireHeader>(&frame).expect("decode");
        assert_eq!(out_hdr.op, "sync_exchange");
        assert_eq!(out_hdr.device_name, "Test PC");
        assert_eq!(out_body, body);
    }
}
