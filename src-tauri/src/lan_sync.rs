//! Servidor Local LAN endurecido para HADRON CRM (v1.5.1 Sprint 5).
//!
//! Diseñado para sincronización directa PC ↔ Android
//! sobre Wi-Fi local sin servidores externos ni dependencias adicionales:
//! - Apagado por defecto (on-demand) con apagado automático tras 15 min de inactividad.
//! - Acepta ÚNICAMENTE IPs de red local privada (RFC1918 / loopback / link-local).
//! - Descubrimiento automático UDP (multicast 239.255.77.88:45891 + broadcast fallback)
//!   sin exponer PINs ni datos sensibles.
//! - Autenticación por sesión con PIN efímero de 6 dígitos verificado vía SHA-256 en
//!   tiempo constante y bloqueo automático tras 5 intentos fallidos por IP.
//! - Confirmación manual obligatoria en el receptor: los paquetes entrantes se verifican
//!   con SHA-256 en una carpeta temporal y nunca tocan SQLite hasta que el usuario los
//!   acepta y revisa el Diff Preview de 3 vías.

use crate::backups::{create_manual_backup_zip_with_bytes, preview_sync_diff_bytes};
use crate::constants::APP_VERSION;
use crate::storage::{append_structured_log, HadronConfig, WorkspaceStorage};
use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const LAN_DISCOVERY_PORT: u16 = 45891;
const LAN_TCP_PORT_BASE: u16 = 45892;
const LAN_MULTICAST_ADDR: Ipv4Addr = Ipv4Addr::new(239, 255, 77, 88);
const MAX_LAN_PAYLOAD_BYTES: usize = 512 * 1024 * 1024; // 512 MB
const MAX_FAILED_PIN_ATTEMPTS: u32 = 5;
const IDLE_SHUTDOWN_SECS: u64 = 15 * 60;
const PEER_TTL_SECS: u64 = 15;

static SESSION_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LanPeer {
    pub ip: String,
    pub port: u16,
    pub device_name: String,
    pub session_id: String,
    pub app_version: String,
    #[serde(skip)]
    pub seen_at: Option<Instant>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PendingLanTransfer {
    pub id: String,
    pub sender_name: String,
    pub sender_ip: String,
    pub filename: String,
    pub size_bytes: usize,
    pub sha256: String,
    pub received_at: String,
    #[serde(skip)]
    pub staged_path: PathBuf,
}

struct LanRuntime {
    running: bool,
    stop_flag: Option<Arc<AtomicBool>>,
    local_ip: String,
    all_ips: Vec<String>,
    port: u16,
    pin: String,
    session_id: String,
    device_name: String,
    staging_dir: Option<PathBuf>,
    last_activity: Instant,
    failed_attempts: HashMap<String, u32>,
    peers: HashMap<String, LanPeer>,
    pending_transfers: Vec<PendingLanTransfer>,
}

impl Default for LanRuntime {
    fn default() -> Self {
        Self {
            running: false,
            stop_flag: None,
            local_ip: String::new(),
            all_ips: Vec::new(),
            port: 0,
            pin: String::new(),
            session_id: String::new(),
            device_name: default_device_name(),
            staging_dir: None,
            last_activity: Instant::now(),
            failed_attempts: HashMap::new(),
            peers: HashMap::new(),
            pending_transfers: Vec::new(),
        }
    }
}

fn lan_state() -> &'static Arc<Mutex<LanRuntime>> {
    static INSTANCE: OnceLock<Arc<Mutex<LanRuntime>>> = OnceLock::new();
    INSTANCE.get_or_init(|| Arc::new(Mutex::new(LanRuntime::default())))
}

pub fn is_private_lan_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_private() || v4.is_loopback() || v4.is_link_local(),
        IpAddr::V6(v6) => v6.is_loopback(),
    }
}

fn detect_local_ipv4s() -> Vec<String> {
    let probes = [
        "192.168.1.1:80",
        "192.168.0.1:80",
        "192.168.100.1:80",
        "192.168.10.1:80",
        "192.168.43.1:80",
        "172.16.0.1:80",
        "10.0.0.1:80",
        "1.1.1.1:80",
        "8.8.8.8:80",
    ];
    let mut found: Vec<Ipv4Addr> = Vec::new();
    for target in probes {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(target).is_ok() {
                if let Ok(local) = sock.local_addr() {
                    if let IpAddr::V4(v4) = local.ip() {
                        if v4.is_private() && !v4.is_loopback() && !found.contains(&v4) {
                            found.push(v4);
                        }
                    }
                }
            }
        }
    }
    found.sort_by_key(|ip| {
        let o = ip.octets();
        if o[0] == 192 && o[1] == 168 {
            0
        } else if o[0] == 10 {
            1
        } else {
            2
        }
    });
    if found.is_empty() {
        vec!["127.0.0.1".to_string()]
    } else {
        found.into_iter().map(|ip| ip.to_string()).collect()
    }
}

fn subnet_broadcast_addrs(ips: &[String]) -> Vec<SocketAddr> {
    let mut out = Vec::new();
    for ip_str in ips {
        if let Ok(v4) = ip_str.parse::<Ipv4Addr>() {
            if v4.is_private() && !v4.is_loopback() {
                let o = v4.octets();
                let bcast = Ipv4Addr::new(o[0], o[1], o[2], 255);
                let sa = SocketAddr::new(IpAddr::V4(bcast), LAN_DISCOVERY_PORT);
                if !out.contains(&sa) {
                    out.push(sa);
                }
            }
        }
    }
    out
}

fn send_udp_per_interface(payload: &[u8], ips: &[String]) {
    let mcast = SocketAddr::new(IpAddr::V4(LAN_MULTICAST_ADDR), LAN_DISCOVERY_PORT);
    let bcast = SocketAddr::new(IpAddr::V4(Ipv4Addr::BROADCAST), LAN_DISCOVERY_PORT);
    for ip_str in ips {
        if let Ok(v4) = ip_str.parse::<Ipv4Addr>() {
            if v4.is_private() && !v4.is_loopback() {
                if let Ok(iface_sock) = UdpSocket::bind((v4, 0)) {
                    let _ = iface_sock.set_broadcast(true);
                    let o = v4.octets();
                    let sub_bcast = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(o[0], o[1], o[2], 255)), LAN_DISCOVERY_PORT);
                    let _ = iface_sock.send_to(payload, sub_bcast);
                    let _ = iface_sock.send_to(payload, bcast);
                    let _ = iface_sock.send_to(payload, mcast);
                }
            }
        }
    }
}

fn probe_tcp_peer_ping(ip: Ipv4Addr, port: u16, own_sid: &str) -> Option<LanPeer> {
    let addr = SocketAddr::new(IpAddr::V4(ip), port);
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(180)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
    let ip_str = ip.to_string();
    let req = format!(
        "GET /hadron-lan/ping HTTP/1.1\r\nHost: {ip_str}:{port}\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(req.as_bytes()).ok()?;
    let (code, body) = read_http_response(&mut stream).ok()?;
    if code != 200 || body.get("protocol").and_then(|v| v.as_str()) != Some("hadron-lan-v1") {
        return None;
    }
    let peer_sid = body.get("session_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if peer_sid.is_empty() || peer_sid == own_sid {
        return None;
    }
    Some(LanPeer {
        ip: ip_str,
        port,
        device_name: body
            .get("device_name")
            .and_then(|v| v.as_str())
            .unwrap_or("HADRON LAN")
            .to_string(),
        session_id: peer_sid,
        app_version: body
            .get("app_version")
            .and_then(|v| v.as_str())
            .unwrap_or("?")
            .to_string(),
        seen_at: Some(Instant::now()),
    })
}

fn scan_subnet_tcp_peers(local_ips: &[String], own_sid: &str) -> Vec<LanPeer> {
    let mut own_v4s: Vec<Ipv4Addr> = Vec::new();
    let mut prefixes: Vec<[u8; 3]> = Vec::new();
    for ip_str in local_ips {
        if let Ok(v4) = ip_str.parse::<Ipv4Addr>() {
            if v4.is_private() && !v4.is_loopback() {
                own_v4s.push(v4);
                let o = v4.octets();
                let pref = [o[0], o[1], o[2]];
                if !prefixes.contains(&pref) && prefixes.len() < 2 {
                    prefixes.push(pref);
                }
            }
        }
    }
    if prefixes.is_empty() {
        return Vec::new();
    }

    let mut targets: Vec<Ipv4Addr> = Vec::new();
    for pref in prefixes {
        for host in 1u8..=254u8 {
            let cand = Ipv4Addr::new(pref[0], pref[1], pref[2], host);
            if !own_v4s.contains(&cand) {
                targets.push(cand);
            }
        }
    }

    let queue = Arc::new(Mutex::new(targets));
    let found = Arc::new(Mutex::new(Vec::<LanPeer>::new()));
    let worker_count = 48usize;
    let mut handles = Vec::with_capacity(worker_count);

    for _ in 0..worker_count {
        let q_arc = Arc::clone(&queue);
        let f_arc = Arc::clone(&found);
        let sid_owned = own_sid.to_string();
        handles.push(thread::spawn(move || loop {
            let next_ip = {
                match q_arc.lock() {
                    Ok(mut g) => g.pop(),
                    Err(_) => None,
                }
            };
            let ip = match next_ip {
                Some(v) => v,
                None => break,
            };
            if let Some(peer) = probe_tcp_peer_ping(ip, LAN_TCP_PORT_BASE, &sid_owned) {
                if let Ok(mut out) = f_arc.lock() {
                    out.push(peer);
                }
            }
        }));
    }

    for h in handles {
        let _ = h.join();
    }

    let peers_out = match found.lock() {
        Ok(g) => g.clone(),
        Err(_) => Vec::new(),
    };
    peers_out
}

fn sha256_hex(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for i in 0..ab.len() {
        diff |= ab[i] ^ bb[i];
    }
    diff == 0
}

fn generate_ephemeral_session() -> (String, String) {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let seq = SESSION_COUNTER.fetch_add(1, Ordering::Relaxed);
    let seed = format!("hadron-lan:{nanos}:{pid}:{seq}");
    let mut hasher = Sha256::new();
    hasher.update(seed.as_bytes());
    let digest = hasher.finalize();

    let mut session_id = String::with_capacity(16);
    for b in &digest[0..8] {
        session_id.push_str(&format!("{b:02x}"));
    }
    let raw_num = u32::from_be_bytes([digest[8], digest[9], digest[10], digest[11]]);
    let pin_num = 100_000 + (raw_num % 900_000);
    (session_id, format!("{pin_num:06}"))
}

fn default_device_name() -> String {
    let platform = if cfg!(target_os = "android") {
        "Android"
    } else if cfg!(target_os = "windows") {
        "Windows"
    } else if cfg!(target_os = "macos") {
        "macOS"
    } else {
        "Desktop"
    };
    let host = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_default();
    let clean_host = host.trim();
    if clean_host.is_empty() {
        format!("HADRON {platform}")
    } else {
        format!("HADRON {platform} ({clean_host})")
    }
}

fn sanitize_header_text(raw: &str, fallback: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_control() && *c != '/' && *c != '\\')
        .take(96)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

fn write_http_json(stream: &mut TcpStream, status_line: &str, body: &Value) {
    let payload = serde_json::to_string(body).unwrap_or_else(|_| "{}".to_string());
    let resp = format!(
        "HTTP/1.1 {status_line}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        payload.len(),
        payload
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

fn handle_tcp_client(mut stream: TcpStream, peer_addr: SocketAddr, state_arc: Arc<Mutex<LanRuntime>>) {
    if !is_private_lan_ip(peer_addr.ip()) {
        return;
    }
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));

    let peer_ip = peer_addr.ip().to_string();
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    });

    let mut req_line = String::new();
    if reader.read_line(&mut req_line).unwrap_or(0) == 0 {
        return;
    }
    let parts: Vec<&str> = req_line.trim().split_whitespace().collect();
    if parts.len() < 2 {
        write_http_json(&mut stream, "400 Bad Request", &json!({ "error": "Solicitud inválida" }));
        return;
    }
    let method = parts[0];
    let path = parts[1];

    let mut headers: HashMap<String, String> = HashMap::new();
    let mut header_bytes: usize = req_line.len();
    loop {
        let mut line = String::new();
        let n = reader.read_line(&mut line).unwrap_or(0);
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        header_bytes += n;
        if header_bytes > 16 * 1024 {
            write_http_json(&mut stream, "431 Request Header Fields Too Large", &json!({ "error": "Cabeceras demasiado grandes" }));
            return;
        }
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }

    if method == "GET" && path == "/hadron-lan/ping" {
        let (device_name, session_id) = {
            let mut st = match state_arc.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            st.last_activity = Instant::now();
            (st.device_name.clone(), st.session_id.clone())
        };
        write_http_json(
            &mut stream,
            "200 OK",
            &json!({
                "status": "ok",
                "protocol": "hadron-lan-v1",
                "device_name": device_name,
                "session_id": session_id,
                "app_version": APP_VERSION
            }),
        );
        return;
    }

    if method == "POST" && path == "/hadron-lan/push" {
        let (expected_hash, staging_dir_opt, locked_out) = {
            let mut st = match state_arc.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            st.last_activity = Instant::now();
            let attempts = *st.failed_attempts.get(&peer_ip).unwrap_or(&0);
            let expected = sha256_hex(format!("{}:{}", st.pin, st.session_id).as_bytes());
            (expected, st.staging_dir.clone(), attempts >= MAX_FAILED_PIN_ATTEMPTS)
        };

        if locked_out {
            write_http_json(
                &mut stream,
                "429 Too Many Requests",
                &json!({ "error": "IP bloqueada por demasiados intentos de PIN fallidos en esta sesión." }),
            );
            return;
        }

        let provided_hash = headers.get("x-hadron-pin-hash").map(|s| s.as_str()).unwrap_or("");
        if !constant_time_eq(provided_hash, &expected_hash) {
            if let Ok(mut st) = state_arc.lock() {
                let entry = st.failed_attempts.entry(peer_ip.clone()).or_insert(0);
                *entry += 1;
            }
            write_http_json(
                &mut stream,
                "403 Forbidden",
                &json!({ "error": "PIN de sesión incorrecto." }),
            );
            return;
        }

        let content_len: usize = headers
            .get("content-length")
            .and_then(|v| v.parse::<usize>().ok())
            .unwrap_or(0);
        if content_len == 0 || content_len > MAX_LAN_PAYLOAD_BYTES {
            write_http_json(
                &mut stream,
                "413 Payload Too Large",
                &json!({ "error": "Tamaño de paquete inválido o supera el límite de 512 MB." }),
            );
            return;
        }

        let _ = stream.set_read_timeout(Some(Duration::from_secs(120)));
        let mut body = vec![0u8; content_len];
        if reader.read_exact(&mut body).is_err() {
            write_http_json(
                &mut stream,
                "400 Bad Request",
                &json!({ "error": "Transferencia interrumpida antes de completar el archivo." }),
            );
            return;
        }

        let actual_sha = sha256_hex(&body);
        if let Some(claimed_sha) = headers.get("x-hadron-sha256") {
            if !claimed_sha.is_empty() && !constant_time_eq(&claimed_sha.to_ascii_lowercase(), &actual_sha) {
                write_http_json(
                    &mut stream,
                    "422 Unprocessable Entity",
                    &json!({ "error": "Integridad SHA-256 inválida. Reintentá el envío." }),
                );
                return;
            }
        }

        let staging_dir = match staging_dir_opt {
            Some(d) => d,
            None => {
                write_http_json(
                    &mut stream,
                    "500 Internal Server Error",
                    &json!({ "error": "Directorio temporal LAN no disponible." }),
                );
                return;
            }
        };
        let _ = fs::create_dir_all(&staging_dir);

        let transfer_id = format!(
            "lan_{}_{}",
            Local::now().format("%Y%m%d_%H%M%S"),
            SESSION_COUNTER.fetch_add(1, Ordering::Relaxed)
        );
        let filename = sanitize_header_text(
            headers.get("x-hadron-filename").map(|s| s.as_str()).unwrap_or(""),
            &format!("{transfer_id}.zip"),
        );
        let sender_name = sanitize_header_text(
            headers.get("x-hadron-sender").map(|s| s.as_str()).unwrap_or(""),
            &format!("Dispositivo ({peer_ip})"),
        );
        let staged_path = staging_dir.join(format!("{transfer_id}.zip"));

        if fs::write(&staged_path, &body).is_err() {
            write_http_json(
                &mut stream,
                "500 Internal Server Error",
                &json!({ "error": "No se pudo guardar el paquete temporalmente." }),
            );
            return;
        }

        let pending = PendingLanTransfer {
            id: transfer_id.clone(),
            sender_name,
            sender_ip: peer_ip,
            filename,
            size_bytes: body.len(),
            sha256: actual_sha.clone(),
            received_at: Local::now().format("%d/%m/%Y %H:%M:%S").to_string(),
            staged_path,
        };

        if let Ok(mut st) = state_arc.lock() {
            st.last_activity = Instant::now();
            st.pending_transfers.push(pending);
        }

        write_http_json(
            &mut stream,
            "200 OK",
            &json!({
                "status": "queued",
                "transfer_id": transfer_id,
                "sha256": actual_sha,
                "message": "Paquete recibido con SHA-256 verificado. Esperando confirmación manual en el receptor."
            }),
        );
        return;
    }

    write_http_json(&mut stream, "404 Not Found", &json!({ "error": "Ruta no encontrada" }));
}

fn spawn_udp_discovery_loop(stop_flag: Arc<AtomicBool>, state_arc: Arc<Mutex<LanRuntime>>) {
    thread::spawn(move || {
        let sock = match UdpSocket::bind(("0.0.0.0", LAN_DISCOVERY_PORT)) {
            Ok(s) => s,
            Err(_) => return,
        };
        let _ = sock.set_broadcast(true);
        let _ = sock.join_multicast_v4(&LAN_MULTICAST_ADDR, &Ipv4Addr::UNSPECIFIED);
        let _ = sock.set_read_timeout(Some(Duration::from_millis(250)));

        let mut last_beacon = Instant::now() - Duration::from_secs(10);
        let mut buf = [0u8; 2048];

        while !stop_flag.load(Ordering::Relaxed) {
            let (port, device_name, session_id) = {
                match state_arc.lock() {
                    Ok(st) if st.running => (st.port, st.device_name.clone(), st.session_id.clone()),
                    _ => break,
                }
            };

            let beacon_str = json!({
                "type": "HADRON_BEACON_V1",
                "device_name": device_name,
                "port": port,
                "session_id": session_id,
                "app_version": APP_VERSION
            })
            .to_string();

            if last_beacon.elapsed() >= Duration::from_secs(3) {
                let mcast = SocketAddr::new(IpAddr::V4(LAN_MULTICAST_ADDR), LAN_DISCOVERY_PORT);
                let bcast = SocketAddr::new(IpAddr::V4(Ipv4Addr::BROADCAST), LAN_DISCOVERY_PORT);
                let local_ips_now = state_arc
                    .lock()
                    .map(|st| st.all_ips.clone())
                    .unwrap_or_default();
                let _ = sock.send_to(beacon_str.as_bytes(), mcast);
                let _ = sock.send_to(beacon_str.as_bytes(), bcast);
                for sb in subnet_broadcast_addrs(&local_ips_now) {
                    let _ = sock.send_to(beacon_str.as_bytes(), sb);
                }
                send_udp_per_interface(beacon_str.as_bytes(), &local_ips_now);
                last_beacon = Instant::now();
            }

            if let Ok((n, src)) = sock.recv_from(&mut buf) {
                if !is_private_lan_ip(src.ip()) {
                    continue;
                }
                let text = String::from_utf8_lossy(&buf[..n]);
                if text.trim() == "HADRON_DISCOVER_V1" {
                    let _ = sock.send_to(beacon_str.as_bytes(), src);
                } else if let Ok(val) = serde_json::from_str::<Value>(&text) {
                    if val.get("type").and_then(|v| v.as_str()) == Some("HADRON_BEACON_V1") {
                        let peer_sid = val.get("session_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                        let peer_port = val.get("port").and_then(|v| v.as_u64()).unwrap_or(0) as u16;
                        if !peer_sid.is_empty() && peer_sid != session_id && peer_port > 0 {
                            let peer = LanPeer {
                                ip: src.ip().to_string(),
                                port: peer_port,
                                device_name: val
                                    .get("device_name")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("HADRON LAN")
                                    .to_string(),
                                session_id: peer_sid.clone(),
                                app_version: val
                                    .get("app_version")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("?")
                                    .to_string(),
                                seen_at: Some(Instant::now()),
                            };
                            if let Ok(mut st) = state_arc.lock() {
                                st.peers.insert(peer_sid, peer);
                            }
                        }
                    }
                }
            }
        }
    });
}

fn collect_fresh_peers(st: &mut LanRuntime) -> Vec<LanPeer> {
    st.peers.retain(|_, p| {
        p.seen_at
            .map(|t| t.elapsed() <= Duration::from_secs(PEER_TTL_SECS))
            .unwrap_or(false)
    });
    let mut out: Vec<LanPeer> = st.peers.values().cloned().collect();
    out.sort_by(|a, b| a.device_name.cmp(&b.device_name));
    out
}

pub fn stop_lan_receiver() -> Value {
    let state_arc = lan_state();
    let mut st = match state_arc.lock() {
        Ok(g) => g,
        Err(_) => return json!({ "running": false }),
    };
    if let Some(flag) = st.stop_flag.take() {
        flag.store(true, Ordering::Relaxed);
    }
    for tr in st.pending_transfers.drain(..) {
        let _ = fs::remove_file(&tr.staged_path);
    }
    st.running = false;
    st.port = 0;
    st.pin.clear();
    st.session_id.clear();
    st.failed_attempts.clear();
    json!({ "status": "ok", "running": false })
}

pub fn start_lan_receiver(st_ws: &WorkspaceStorage, custom_device_name: Option<String>) -> Result<Value, String> {
    let _ = stop_lan_receiver();

    let mut bound_listener: Option<TcpListener> = None;
    for candidate_port in LAN_TCP_PORT_BASE..=(LAN_TCP_PORT_BASE + 7) {
        if let Ok(l) = TcpListener::bind(("0.0.0.0", candidate_port)) {
            bound_listener = Some(l);
            break;
        }
    }
    let listener = match bound_listener {
        Some(l) => l,
        None => TcpListener::bind(("0.0.0.0", 0))
            .map_err(|e| format!("No se pudo iniciar el servidor local LAN: {e}"))?,
    };
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("Error configurando socket LAN: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("No se pudo leer el puerto local: {e}"))?
        .port();

    let all_ips = detect_local_ipv4s();
    let local_ip = all_ips.first().cloned().unwrap_or_else(|| "127.0.0.1".to_string());
    let (session_id, pin) = generate_ephemeral_session();
    let device_name = custom_device_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(default_device_name);

    let staging_dir = st_ws.root.join("temp_lan");
    let _ = fs::create_dir_all(&staging_dir);

    let stop_flag = Arc::new(AtomicBool::new(false));
    let state_arc = Arc::clone(lan_state());

    {
        let mut st = state_arc
            .lock()
            .map_err(|_| "Estado LAN bloqueado".to_string())?;
        st.running = true;
        st.stop_flag = Some(Arc::clone(&stop_flag));
        st.local_ip = local_ip.clone();
        st.all_ips = all_ips.clone();
        st.port = port;
        st.pin = pin.clone();
        st.session_id = session_id.clone();
        st.device_name = device_name.clone();
        st.staging_dir = Some(staging_dir);
        st.last_activity = Instant::now();
        st.failed_attempts.clear();
        st.pending_transfers.clear();
    }

    let tcp_stop = Arc::clone(&stop_flag);
    let tcp_state = Arc::clone(&state_arc);
    thread::spawn(move || {
        while !tcp_stop.load(Ordering::Relaxed) {
            let expired = tcp_state
                .lock()
                .map(|st| st.last_activity.elapsed() >= Duration::from_secs(IDLE_SHUTDOWN_SECS))
                .unwrap_or(true);
            if expired {
                tcp_stop.store(true, Ordering::Relaxed);
                if let Ok(mut st) = tcp_state.lock() {
                    st.running = false;
                }
                break;
            }
            match listener.accept() {
                Ok((stream, peer_addr)) => {
                    let st_clone = Arc::clone(&tcp_state);
                    thread::spawn(move || handle_tcp_client(stream, peer_addr, st_clone));
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(150));
                }
                Err(_) => {
                    thread::sleep(Duration::from_millis(200));
                }
            }
        }
    });

    spawn_udp_discovery_loop(Arc::clone(&stop_flag), Arc::clone(&state_arc));

    append_structured_log(
        &st_ws.log_file(),
        "OK",
        "LAN_SERVER_START",
        "Iniciar receptor LAN endurecido (solo red privada + PIN efímero + confirmación manual)",
        &format!("Escuchando en {local_ip}:{port} como '{device_name}'"),
    );

    Ok(get_lan_status())
}

pub fn get_lan_status() -> Value {
    let state_arc = lan_state();
    let mut st = match state_arc.lock() {
        Ok(g) => g,
        Err(_) => return json!({ "running": false, "peers": [], "pending_transfers": [] }),
    };
    let peers = collect_fresh_peers(&mut st);
    json!({
        "status": "ok",
        "running": st.running,
        "ip": st.local_ip,
        "all_ips": st.all_ips,
        "port": st.port,
        "pin": st.pin,
        "session_id": st.session_id,
        "device_name": st.device_name,
        "peers": peers,
        "pending_transfers": st.pending_transfers
    })
}

pub fn discover_lan_peers() -> Result<Value, String> {
    let own_sid = lan_state()
        .lock()
        .map(|st| st.session_id.clone())
        .unwrap_or_default();

    let sock = UdpSocket::bind("0.0.0.0:0")
        .map_err(|e| format!("No se pudo abrir socket UDP de descubrimiento: {e}"))?;
    let _ = sock.set_broadcast(true);
    let _ = sock.set_read_timeout(Some(Duration::from_millis(120)));

    let probe = b"HADRON_DISCOVER_V1";
    let mcast = SocketAddr::new(IpAddr::V4(LAN_MULTICAST_ADDR), LAN_DISCOVERY_PORT);
    let bcast = SocketAddr::new(IpAddr::V4(Ipv4Addr::BROADCAST), LAN_DISCOVERY_PORT);
    let local_ips = detect_local_ipv4s();
    let subnet_bcasts = subnet_broadcast_addrs(&local_ips);

    let send_burst = |s: &UdpSocket| {
        let _ = s.send_to(probe, mcast);
        let _ = s.send_to(probe, bcast);
        for sb in &subnet_bcasts {
            let _ = s.send_to(probe, sb);
        }
        send_udp_per_interface(probe, &local_ips);
    };
    send_burst(&sock);

    let started = Instant::now();
    let deadline = started + Duration::from_millis(1100);
    let mut bursts_sent: u8 = 1;
    let mut buf = [0u8; 2048];
    let mut found: HashMap<String, LanPeer> = HashMap::new();

    while Instant::now() < deadline {
        if bursts_sent == 1 && started.elapsed() >= Duration::from_millis(320) {
            send_burst(&sock);
            bursts_sent = 2;
        } else if bursts_sent == 2 && started.elapsed() >= Duration::from_millis(680) {
            send_burst(&sock);
            bursts_sent = 3;
        }
        if let Ok((n, src)) = sock.recv_from(&mut buf) {
            if !is_private_lan_ip(src.ip()) {
                continue;
            }
            let text = String::from_utf8_lossy(&buf[..n]);
            if let Ok(val) = serde_json::from_str::<Value>(&text) {
                if val.get("type").and_then(|v| v.as_str()) == Some("HADRON_BEACON_V1") {
                    let peer_sid = val.get("session_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let peer_port = val.get("port").and_then(|v| v.as_u64()).unwrap_or(0) as u16;
                    if !peer_sid.is_empty() && peer_sid != own_sid && peer_port > 0 {
                        found.insert(
                            peer_sid.clone(),
                            LanPeer {
                                ip: src.ip().to_string(),
                                port: peer_port,
                                device_name: val
                                    .get("device_name")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("HADRON LAN")
                                    .to_string(),
                                session_id: peer_sid,
                                app_version: val
                                    .get("app_version")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("?")
                                    .to_string(),
                                seen_at: Some(Instant::now()),
                            },
                        );
                    }
                }
            }
        }
    }

    // Fallback activo TCP /24 en puerto fijo 45892: funciona incluso si el router o Android bloquean UDP broadcast/multicast
    if found.is_empty() {
        for tcp_peer in scan_subnet_tcp_peers(&local_ips, &own_sid) {
            found.entry(tcp_peer.session_id.clone()).or_insert(tcp_peer);
        }
    }

    let mut peers: Vec<LanPeer> = Vec::new();
    if let Ok(mut st) = lan_state().lock() {
        for (k, v) in found {
            st.peers.insert(k, v);
        }
        peers = collect_fresh_peers(&mut st);
    }

    Ok(json!({
        "status": "ok",
        "peers": peers
    }))
}

fn read_http_response(stream: &mut TcpStream) -> Result<(u16, Value), String> {
    let mut raw = Vec::new();
    stream
        .read_to_end(&mut raw)
        .map_err(|e| format!("Error leyendo respuesta del receptor: {e}"))?;
    let text = String::from_utf8_lossy(&raw);
    let (head, body) = text
        .split_once("\r\n\r\n")
        .or_else(|| text.split_once("\n\n"))
        .ok_or_else(|| "Respuesta HTTP incompleta del receptor LAN.".to_string())?;
    let status_code: u16 = head
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(0);
    let parsed: Value = serde_json::from_str(body.trim()).unwrap_or_else(|_| json!({ "raw": body.trim() }));
    Ok((status_code, parsed))
}

pub fn push_to_lan_peer(
    st_ws: &WorkspaceStorage,
    cfg: Option<&HadronConfig>,
    target_ip: &str,
    target_port: u16,
    pin: &str,
    sender_name: Option<String>,
) -> Result<Value, String> {
    let ip: IpAddr = target_ip
        .trim()
        .parse()
        .map_err(|_| "Dirección IP inválida. Ingresá una IP local (ej. 192.168.1.20).".to_string())?;
    if !is_private_lan_ip(ip) {
        return Err("Por seguridad, el servidor LAN solo permite enviar a direcciones de red local privada (Wi-Fi/LAN).".to_string());
    }
    if target_port == 0 {
        return Err("Puerto destino inválido.".to_string());
    }
    let clean_pin = pin.trim();
    if clean_pin.len() != 6 || !clean_pin.chars().all(|c| c.is_ascii_digit()) {
        return Err("Ingresá el PIN de 6 dígitos que figura en el dispositivo receptor.".to_string());
    }

    let addr = SocketAddr::new(ip, target_port);

    // 1. Handshake ping para verificar receptor HADRON y obtener session_id
    let (session_id, target_device) = {
        let mut ping_stream = TcpStream::connect_timeout(&addr, Duration::from_secs(6))
            .map_err(|e| format!("No se pudo conectar con {target_ip}:{target_port} ({e}). Verificá: 1) misma red Wi-Fi, 2) receptor activo, 3) en Windows, que tu Wi-Fi esté en perfil Red Privada y el Firewall permita HADRON."))?;
        let _ = ping_stream.set_read_timeout(Some(Duration::from_secs(10)));
        let _ = ping_stream.set_write_timeout(Some(Duration::from_secs(10)));
        let req = format!("GET /hadron-lan/ping HTTP/1.1\r\nHost: {target_ip}:{target_port}\r\nConnection: close\r\n\r\n");
        ping_stream
            .write_all(req.as_bytes())
            .map_err(|e| format!("Error en handshake LAN: {e}"))?;
        let (code, body) = read_http_response(&mut ping_stream)?;
        if code != 200 || body.get("protocol").and_then(|v| v.as_str()) != Some("hadron-lan-v1") {
            return Err("El destino no corresponde a un receptor HADRON LAN activo.".to_string());
        }
        let sid = body
            .get("session_id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let dev = body
            .get("device_name")
            .and_then(|v| v.as_str())
            .unwrap_or("HADRON LAN")
            .to_string();
        (sid, dev)
    };

    // 2. Generar paquete de migración completo (.ZIP) + firma SHA-256
    let (zip_path, prop_count, zip_bytes) = create_manual_backup_zip_with_bytes(st_ws, cfg)?;
    let filename = zip_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("HADRON_LAN_Sync.zip")
        .to_string();
    let payload_sha = sha256_hex(&zip_bytes);
    let pin_hash = sha256_hex(format!("{clean_pin}:{session_id}").as_bytes());
    let sender = sender_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(default_device_name);

    // 3. Enviar paquete vía TCP POST /hadron-lan/push
    let mut push_stream = TcpStream::connect_timeout(&addr, Duration::from_secs(8))
        .map_err(|e| format!("No se pudo abrir canal de envío LAN: {e}"))?;
    let _ = push_stream.set_read_timeout(Some(Duration::from_secs(120)));
    let _ = push_stream.set_write_timeout(Some(Duration::from_secs(120)));

    let header_block = format!(
        "POST /hadron-lan/push HTTP/1.1\r\nHost: {target_ip}:{target_port}\r\nContent-Type: application/zip\r\nContent-Length: {}\r\nX-Hadron-Pin-Hash: {pin_hash}\r\nX-Hadron-Sha256: {payload_sha}\r\nX-Hadron-Sender: {sender}\r\nX-Hadron-Filename: {filename}\r\nConnection: close\r\n\r\n",
        zip_bytes.len()
    );
    push_stream
        .write_all(header_block.as_bytes())
        .map_err(|e| format!("Error enviando cabeceras LAN: {e}"))?;
    push_stream
        .write_all(&zip_bytes)
        .map_err(|e| format!("Error enviando paquete por Wi-Fi: {e}"))?;
    let _ = push_stream.flush();

    let (status_code, resp_body) = read_http_response(&mut push_stream)?;
    if status_code != 200 {
        let err_msg = resp_body
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("El receptor rechazó el envío.");
        return Err(err_msg.to_string());
    }

    append_structured_log(
        &st_ws.log_file(),
        "OK",
        "LAN_PUSH",
        "Enviar paquete completo por servidor local LAN con PIN efímero y SHA-256",
        &format!(
            "Enviado a {target_device} ({target_ip}:{target_port}) · {prop_count} propiedades · {} bytes",
            zip_bytes.len()
        ),
    );

    Ok(json!({
        "status": "ok",
        "target_ip": target_ip,
        "target_port": target_port,
        "target_device": target_device,
        "filename": filename,
        "bytes_sent": zip_bytes.len(),
        "sha256": payload_sha,
        "message": format!("Paquete enviado a {target_device}. Aceptalo en el otro dispositivo para ver el Diff Preview.")
    }))
}

pub fn accept_pending_transfer(st_ws: &WorkspaceStorage, transfer_id: &str) -> Result<Value, String> {
    let transfer = {
        let mut st = lan_state()
            .lock()
            .map_err(|_| "Estado LAN bloqueado".to_string())?;
        let idx = st
            .pending_transfers
            .iter()
            .position(|t| t.id == transfer_id)
            .ok_or_else(|| "La transferencia LAN ya no está disponible.".to_string())?;
        st.pending_transfers.remove(idx)
    };

    let zip_bytes = fs::read(&transfer.staged_path)
        .map_err(|e| format!("No se pudo leer el paquete LAN recibido: {e}"))?;
    let mut preview = preview_sync_diff_bytes(&zip_bytes, &transfer.filename, st_ws)?;
    if let Some(obj) = preview.as_object_mut() {
        obj.insert(
            "zip_path".into(),
            json!(transfer.staged_path.to_string_lossy().to_string()),
        );
        obj.insert("lan_sender".into(), json!(transfer.sender_name));
    }

    append_structured_log(
        &st_ws.log_file(),
        "OK",
        "LAN_ACCEPT",
        "Aceptar transferencia LAN y abrir Diff Preview de 3 vías",
        &format!(
            "Transferencia {} de {} ({}) lista para revisión",
            transfer.id, transfer.sender_name, transfer.sender_ip
        ),
    );

    Ok(preview)
}

pub fn reject_pending_transfer(transfer_id: &str) -> Result<Value, String> {
    let mut st = lan_state()
        .lock()
        .map_err(|_| "Estado LAN bloqueado".to_string())?;
    if let Some(idx) = st.pending_transfers.iter().position(|t| t.id == transfer_id) {
        let tr = st.pending_transfers.remove(idx);
        let _ = fs::remove_file(&tr.staged_path);
    }
    Ok(json!({ "status": "ok", "rejected": transfer_id }))
}
