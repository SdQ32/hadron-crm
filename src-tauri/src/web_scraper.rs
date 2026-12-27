//! Scraper WebView nativo aislado con micro-listener `127.0.0.1` + nonce (Sprint B · T-05 / T-06).
//!
//! Seguridad y aislamiento:
//! - Solo activo en escritorio (`not(android/ios)`). En Android compila un stub limpio.
//! - La ventana secundaria usa el label `"hadron_scraper"`, que NO figura en `capabilities/default.json`
//!   (`"windows": ["main"]`), por lo que el sitio externo carece totalmente de acceso al IPC de Tauri.
//! - El script inyectado se comunica únicamente con un micro-servidor efímero en `127.0.0.1:<puerto>`
//!   protegido por un `X-Hadron-Nonce` aleatorio por sesión.

#[cfg(any(target_os = "android", target_os = "ios"))]
use serde_json::json;
use serde_json::Value;

pub const SCRAPER_WINDOW_LABEL: &str = "hadron_scraper";

/// Detecta el portal inmobiliario a partir de una URL.
pub fn detect_portal_from_url(url: &str) -> &'static str {
    let low = url.trim().to_lowercase();
    if low.contains("zonaprop.") {
        "ZonaProp"
    } else if low.contains("argenprop.") {
        "ArgenProp"
    } else if low.contains("mercadolibre.") {
        "MercadoLibre"
    } else if low.contains("propia.") {
        "Propia"
    } else if low.contains("adinco.") {
        "Adinco"
    } else {
        "Web"
    }
}

/// Valida y normaliza una lista de URLs (solo http/https, deduplicadas preservando orden).
pub fn sanitize_queue_urls(raw_urls: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let http_prefix = concat!("http", "://");
    let https_prefix = concat!("https", "://");
    for raw in raw_urls {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let normalized = if trimmed.starts_with(http_prefix) || trimmed.starts_with(https_prefix) {
            trimmed.to_string()
        } else if trimmed.starts_with("www.") {
            format!("{https_prefix}{trimmed}")
        } else {
            continue;
        };
        let key = normalized.trim_end_matches('/').to_lowercase();
        if seen.insert(key) {
            out.push(normalized);
        }
    }
    out
}

/// Comparación en tiempo constante para el nonce de sesión.
pub fn verify_nonce_ct(expected: &str, provided: &str) -> bool {
    let a = expected.as_bytes();
    let b = provided.as_bytes();
    if a.is_empty() || a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop_impl {
    use super::{detect_portal_from_url, sanitize_queue_urls, verify_nonce_ct, SCRAPER_WINDOW_LABEL};
    use crate::backups::decode_base64;
    use crate::parser_media::{attach_scraped_photos_to_property, ingest_scraped_property};
    use crate::storage::{append_structured_log, WorkspaceStorage};
    use serde_json::{json, Value};
    use sha2::{Digest, Sha256};
    use std::io::{Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::process::Command;
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::{Arc, Mutex, OnceLock};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

    const MAX_HTTP_BODY_BYTES: usize = 32 * 1024 * 1024;
    const MAX_FALLBACK_CURL_PHOTOS: usize = 40;

    #[derive(Clone)]
    struct QueueItem {
        url: String,
        portal: String,
        status: String, // "pending" | "active" | "captured" | "skipped" | "error"
        code: String,
        address: String,
        photos_count: usize,
        error: String,
    }

    struct ScraperSession {
        active: bool,
        port: u16,
        nonce: String,
        current_index: usize,
        items: Vec<QueueItem>,
        stop_flag: Arc<AtomicBool>,
    }

    impl Default for ScraperSession {
        fn default() -> Self {
            Self {
                active: false,
                port: 0,
                nonce: String::new(),
                current_index: 0,
                items: Vec::new(),
                stop_flag: Arc::new(AtomicBool::new(true)),
            }
        }
    }

    static SESSION: OnceLock<Mutex<ScraperSession>> = OnceLock::new();
    static NONCE_SEQ: AtomicU64 = AtomicU64::new(1);

    fn session_mutex() -> &'static Mutex<ScraperSession> {
        SESSION.get_or_init(|| Mutex::new(ScraperSession::default()))
    }

    fn generate_session_nonce() -> String {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = NONCE_SEQ.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        let mut hasher = Sha256::new();
        hasher.update(format!("HADRON-SCRAPER-NONCE-{nanos}-{seq}-{pid}").as_bytes());
        let digest = hasher.finalize();
        digest.iter().take(16).map(|b| format!("{b:02x}")).collect()
    }

    fn snapshot_session(s: &ScraperSession) -> Value {
        let captured_count = s.items.iter().filter(|i| i.status == "captured").count();
        let skipped_count = s.items.iter().filter(|i| i.status == "skipped").count();
        let total = s.items.len();
        let current_url = s
            .items
            .get(s.current_index)
            .map(|i| i.url.clone())
            .unwrap_or_default();
        let current_portal = s
            .items
            .get(s.current_index)
            .map(|i| i.portal.clone())
            .unwrap_or_default();
        let items_json: Vec<Value> = s
            .items
            .iter()
            .enumerate()
            .map(|(idx, it)| {
                json!({
                    "index": idx,
                    "url": it.url,
                    "portal": it.portal,
                    "status": it.status,
                    "code": it.code,
                    "address": it.address,
                    "photos_count": it.photos_count,
                    "error": it.error
                })
            })
            .collect();
        json!({
            "status": "ok",
            "supported": true,
            "active": s.active,
            "port": s.port,
            "current_index": s.current_index,
            "total": total,
            "current_url": current_url,
            "current_portal": current_portal,
            "captured_count": captured_count,
            "skipped_count": skipped_count,
            "items": items_json
        })
    }

    fn emit_queue_update(app: &AppHandle, snap: &Value) {
        let _ = app.emit("hadron:scraper-queue-updated", snap.clone());
    }

    pub fn get_status() -> Value {
        let guard = session_mutex().lock().unwrap_or_else(|e| e.into_inner());
        snapshot_session(&guard)
    }

    pub fn close_scraper(app: &AppHandle) -> Value {
        let snap = {
            let mut guard = session_mutex().lock().unwrap_or_else(|e| e.into_inner());
            guard.stop_flag.store(true, Ordering::SeqCst);
            guard.active = false;
            snapshot_session(&guard)
        };
        if let Some(win) = app.get_webview_window(SCRAPER_WINDOW_LABEL) {
            let _ = win.close();
        }
        emit_queue_update(app, &snap);
        snap
    }

    pub fn start_queue(app: &AppHandle, raw_urls: Vec<String>) -> Result<Value, String> {
        let urls = sanitize_queue_urls(&raw_urls);
        if urls.is_empty() {
            return Err("Ingresá al menos una URL válida (esquema http o https).".into());
        }

        // Cerrar sesión previa si hubiera una activa
        {
            let mut guard = session_mutex().lock().unwrap_or_else(|e| e.into_inner());
            guard.stop_flag.store(true, Ordering::SeqCst);
            guard.active = false;
        }
        if let Some(old_win) = app.get_webview_window(SCRAPER_WINDOW_LABEL) {
            let _ = old_win.close();
            std::thread::sleep(Duration::from_millis(180));
        }

        let listener = TcpListener::bind(("127.0.0.1", 0))
            .map_err(|e| format!("No se pudo iniciar el micro-listener local: {e}"))?;
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("Error configurando listener local: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Error leyendo puerto efímero: {e}"))?
            .port();

        let nonce = generate_session_nonce();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let mut items: Vec<QueueItem> = urls
            .iter()
            .enumerate()
            .map(|(idx, u)| QueueItem {
                url: u.clone(),
                portal: detect_portal_from_url(u).to_string(),
                status: if idx == 0 {
                    "active".to_string()
                } else {
                    "pending".to_string()
                },
                code: String::new(),
                address: String::new(),
                photos_count: 0,
                error: String::new(),
            })
            .collect();

        let first_url_str = items[0].url.clone();
        let first_url = tauri::Url::parse(&first_url_str)
            .map_err(|e| format!("URL inválida ({first_url_str}): {e}"))?;

        let snap = {
            let mut guard = session_mutex().lock().unwrap_or_else(|e| e.into_inner());
            guard.active = true;
            guard.port = port;
            guard.nonce = nonce.clone();
            guard.current_index = 0;
            guard.items = std::mem::take(&mut items);
            guard.stop_flag = stop_flag.clone();
            snapshot_session(&guard)
        };

        // Lanzar hilo del micro-listener local 127.0.0.1:<port>
        let app_for_srv = app.clone();
        let stop_for_srv = stop_flag.clone();
        std::thread::spawn(move || {
            run_micro_listener(listener, stop_for_srv, app_for_srv);
        });

        // Crear WebviewWindow secundaria aislada (sin IPC de main) con barra Shadow DOM inyectada
        let init_script = build_injected_scraper_script(port, &nonce);
        let builder = WebviewWindowBuilder::new(
            app,
            SCRAPER_WINDOW_LABEL,
            WebviewUrl::External(first_url),
        )
        .title("HADRON · Capturador de Portales")
        .inner_size(1240.0, 820.0)
        .center()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
        .initialization_script(&init_script);

        let win = builder
            .build()
            .map_err(|e| format!("No se pudo abrir la ventana de captura: {e}"))?;

        // Si el usuario cierra la ventana manualmente con la X, apagar listener y actualizar estado
        let app_for_close = app.clone();
        let stop_for_close = stop_flag.clone();
        win.on_window_event(move |event| {
            if matches!(
                event,
                tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed
            ) {
                stop_for_close.store(true, Ordering::SeqCst);
                let snap_closed = {
                    let mut guard = session_mutex().lock().unwrap_or_else(|e| e.into_inner());
                    guard.active = false;
                    snapshot_session(&guard)
                };
                emit_queue_update(&app_for_close, &snap_closed);
            }
        });

        if let Ok(st) = WorkspaceStorage::for_app(app) {
            append_structured_log(
                &st.log_file(),
                "OK",
                "WEB_SCRAPER_START",
                "Iniciar cola de captura WebView aislada",
                &format!("urls={}, port=127.0.0.1:{port}", snap["total"]),
            );
        }

        emit_queue_update(app, &snap);
        Ok(snap)
    }

    fn run_micro_listener(listener: TcpListener, stop_flag: Arc<AtomicBool>, app: AppHandle) {
        while !stop_flag.load(Ordering::SeqCst) {
            match listener.accept() {
                Ok((stream, addr)) => {
                    if !addr.ip().is_loopback() {
                        continue;
                    }
                    let app_c = app.clone();
                    std::thread::spawn(move || {
                        handle_http_connection(stream, &app_c);
                    });
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(40));
                }
                Err(_) => {
                    std::thread::sleep(Duration::from_millis(80));
                }
            }
        }
    }

    fn send_http_json(stream: &mut TcpStream, status_line: &str, body: &Value) {
        let body_bytes = serde_json::to_vec(body).unwrap_or_else(|_| b"{}".to_vec());
        let header = format!(
            "HTTP/1.1 {status_line}\r\n\
             Content-Type: application/json; charset=utf-8\r\n\
             Content-Length: {}\r\n\
             Access-Control-Allow-Origin: *\r\n\
             Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
             Access-Control-Allow-Headers: Content-Type, X-Hadron-Nonce\r\n\
             Access-Control-Max-Age: 600\r\n\
             Connection: close\r\n\r\n",
            body_bytes.len()
        );
        let _ = stream.write_all(header.as_bytes());
        let _ = stream.write_all(&body_bytes);
        let _ = stream.flush();
    }

    fn send_http_preflight(stream: &mut TcpStream) {
        let header = "HTTP/1.1 204 No Content\r\n\
             Access-Control-Allow-Origin: *\r\n\
             Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
             Access-Control-Allow-Headers: Content-Type, X-Hadron-Nonce\r\n\
             Access-Control-Max-Age: 600\r\n\
             Content-Length: 0\r\n\
             Connection: close\r\n\r\n";
        let _ = stream.write_all(header.as_bytes());
        let _ = stream.flush();
    }

    fn read_http_request(stream: &mut TcpStream) -> Option<(String, String, String, Vec<u8>)> {
        let _ = stream.set_read_timeout(Some(Duration::from_secs(12)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(12)));

        let mut buf: Vec<u8> = Vec::with_capacity(8192);
        let mut tmp = [0u8; 4096];
        let header_end;
        loop {
            let n = stream.read(&mut tmp).ok()?;
            if n == 0 {
                return None;
            }
            buf.extend_from_slice(&tmp[..n]);
            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                header_end = pos + 4;
                break;
            }
            if buf.len() > 65536 {
                return None;
            }
        }

        let header_str = String::from_utf8_lossy(&buf[..header_end]).to_string();
        let mut lines = header_str.lines();
        let req_line = lines.next()?.trim();
        let mut parts = req_line.split_whitespace();
        let method = parts.next()?.to_uppercase();
        let path = parts.next()?.split('?').next().unwrap_or("/").to_string();

        let mut content_len: usize = 0;
        let mut provided_nonce = String::new();
        for line in lines {
            if let Some((k, v)) = line.split_once(':') {
                let kl = k.trim().to_ascii_lowercase();
                let val = v.trim();
                if kl == "content-length" {
                    content_len = val.parse::<usize>().unwrap_or(0);
                } else if kl == "x-hadron-nonce" {
                    provided_nonce = val.to_string();
                }
            }
        }

        if content_len > MAX_HTTP_BODY_BYTES {
            return None;
        }

        let mut body = buf[header_end..].to_vec();
        while body.len() < content_len {
            let n = stream.read(&mut tmp).ok()?;
            if n == 0 {
                break;
            }
            body.extend_from_slice(&tmp[..n]);
        }
        body.truncate(content_len);
        Some((method, path, provided_nonce, body))
    }

    fn handle_http_connection(mut stream: TcpStream, app: &AppHandle) {
        let Some((method, path, provided_nonce, body)) = read_http_request(&mut stream) else {
            return;
        };

        if method == "OPTIONS" {
            send_http_preflight(&mut stream);
            return;
        }

        let expected_nonce = {
            let guard = session_mutex().lock().unwrap_or_else(|e| e.into_inner());
            guard.nonce.clone()
        };

        if !verify_nonce_ct(&expected_nonce, &provided_nonce) {
            send_http_json(
                &mut stream,
                "403 Forbidden",
                &json!({ "status": "error", "error": "Nonce inválido" }),
            );
            return;
        }

        if method == "GET" && path == "/status" {
            let snap = get_status();
            send_http_json(&mut stream, "200 OK", &snap);
            return;
        }

        if method == "POST" && path == "/skip" {
            let resp = advance_queue_after_action(app, false, None, None);
            send_http_json(&mut stream, "200 OK", &resp);
            return;
        }

        if method == "POST" && path == "/capture" {
            let payload: Value = match serde_json::from_slice(&body) {
                Ok(v) => v,
                Err(e) => {
                    send_http_json(
                        &mut stream,
                        "400 Bad Request",
                        &json!({ "status": "error", "error": format!("JSON inválido: {e}") }),
                    );
                    return;
                }
            };

            let st = match WorkspaceStorage::for_app(app) {
                Ok(s) => s,
                Err(e) => {
                    send_http_json(
                        &mut stream,
                        "500 Internal Server Error",
                        &json!({ "status": "error", "error": e }),
                    );
                    return;
                }
            };

            // Guardado inmediato de texto/datos para avanzar al siguiente aviso sin esperar descargas
            match ingest_scraped_property(&st, &payload, Vec::new(), Some(app)) {
                Ok(captured) => {
                    let saved_code = captured
                        .get("code")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let bg_payload = payload.clone();
                    let bg_app = app.clone();
                    if !saved_code.is_empty() {
                        std::thread::spawn(move || {
                            if let Ok(st_bg) = WorkspaceStorage::for_app(&bg_app) {
                                let bg_photos = collect_scraped_photos(&bg_payload);
                                let _ = attach_scraped_photos_to_property(
                                    &st_bg,
                                    &saved_code,
                                    bg_photos,
                                    Some(&bg_app),
                                );
                            }
                        });
                    }
                    let resp = advance_queue_after_action(app, true, Some(captured), None);
                    send_http_json(&mut stream, "200 OK", &resp);
                }
                Err(e) => {
                    let resp = advance_queue_after_action(app, false, None, Some(e.clone()));
                    send_http_json(
                        &mut stream,
                        "500 Internal Server Error",
                        &json!({ "status": "error", "error": e, "queue": resp }),
                    );
                }
            }
            return;
        }

        send_http_json(
            &mut stream,
            "404 Not Found",
            &json!({ "status": "error", "error": "Ruta no encontrada" }),
        );
    }

    fn collect_scraped_photos(payload: &Value) -> Vec<(String, Vec<u8>)> {
        let mut photos: Vec<(String, Vec<u8>)> = Vec::new();
        if let Some(arr) = payload.get("photos_base64").and_then(|v| v.as_array()) {
            for (idx, item) in arr.iter().take(24).enumerate() {
                let name = item
                    .get("name")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| s.trim().to_string())
                    .unwrap_or_else(|| format!("foto_{:02}.jpg", idx + 1));
                let raw_b64 = item.get("data").and_then(|v| v.as_str()).unwrap_or("");
                let clean_b64 = raw_b64
                    .split_once(",")
                    .map(|(_, b)| b)
                    .unwrap_or(raw_b64)
                    .trim();
                if clean_b64.len() < 128 {
                    continue;
                }
                if let Ok(bytes) = decode_base64(clean_b64) {
                    if bytes.len() >= 2048 {
                        photos.push((name, bytes));
                    }
                }
            }
        }

        let http_prefix = concat!("http", "://");
        let https_prefix = concat!("https", "://");

        // Fallback desktop vía curl para CDNs con CORS estricto cuando el WebView no pudo leer bytes con fetch
        if photos.len() < 4 {
            if let Some(urls) = payload.get("photo_urls").and_then(|v| v.as_array()) {
                let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
                for (idx, uval) in urls.iter().enumerate() {
                    if photos.len() >= MAX_FALLBACK_CURL_PHOTOS {
                        break;
                    }
                    let u = uval.as_str().unwrap_or("").trim();
                    if !(u.starts_with(http_prefix) || u.starts_with(https_prefix)) {
                        continue;
                    }
                    if !seen.insert(u.to_string()) {
                        continue;
                    }
                    if let Some(bytes) = download_photo_via_curl(u) {
                        if bytes.len() >= 2048 {
                            photos.push((format!("portal_hd_{:02}.jpg", idx + 1), bytes));
                        }
                    }
                }
            }
        }

        photos
    }

    fn download_photo_via_curl(url: &str) -> Option<Vec<u8>> {
        let mut cmd = Command::new("curl");
        cmd.args([
            "-fsSL",
            "--max-time",
            "10",
            "--max-filesize",
            "12582912",
            "-A",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            url,
        ]);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let out = cmd.output().ok()?;
        if !out.status.success() || out.stdout.len() < 2048 {
            return None;
        }
        Some(out.stdout)
    }

    fn advance_queue_after_action(
        app: &AppHandle,
        was_captured: bool,
        captured: Option<Value>,
        err_msg: Option<String>,
    ) -> Value {
        let (next_url_opt, queue_done, snap) = {
            let mut guard = session_mutex().lock().unwrap_or_else(|e| e.into_inner());
            let idx = guard.current_index;
            if let Some(item) = guard.items.get_mut(idx) {
                if was_captured {
                    item.status = "captured".to_string();
                    if let Some(ref c) = captured {
                        item.code = c.get("code").and_then(|v| v.as_str()).unwrap_or("").to_string();
                        item.address = c
                            .get("address")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        item.photos_count = c
                            .get("photos_count")
                            .and_then(|v| v.as_u64())
                            .unwrap_or(0) as usize;
                    }
                } else if let Some(ref em) = err_msg {
                    item.status = "error".to_string();
                    item.error = em.clone();
                } else {
                    item.status = "skipped".to_string();
                }
            }

            if err_msg.is_none() {
                guard.current_index += 1;
            }

            let next_idx = guard.current_index;
            let next_url_opt = if err_msg.is_none() && next_idx < guard.items.len() {
                guard.items[next_idx].status = "active".to_string();
                Some(guard.items[next_idx].url.clone())
            } else {
                None
            };
            let queue_done = err_msg.is_none() && next_url_opt.is_none();
            if queue_done {
                guard.active = false;
                guard.stop_flag.store(true, Ordering::SeqCst);
            }
            let snap = snapshot_session(&guard);
            (next_url_opt, queue_done, snap)
        };

        emit_queue_update(app, &snap);

        if let Some(next_url_str) = next_url_opt.clone() {
            if let Ok(parsed) = tauri::Url::parse(&next_url_str) {
                if let Some(win) = app.get_webview_window(SCRAPER_WINDOW_LABEL) {
                    let _ = win.navigate(parsed);
                }
            }
        } else if queue_done {
            let app_c = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(650));
                if let Some(win) = app_c.get_webview_window(SCRAPER_WINDOW_LABEL) {
                    let _ = win.close();
                }
            });
        }

        json!({
            "status": "ok",
            "captured": captured,
            "queue_done": queue_done,
            "next_url": next_url_opt.unwrap_or_default(),
            "queue": snap
        })
    }

    fn build_injected_scraper_script(port: u16, nonce: &str) -> String {
        let template = r##"
(function () {
  'use strict';
  if (window.top !== window.self) return;
  if (window.__HADRON_SCRAPER_MOUNTED__) return;
  window.__HADRON_SCRAPER_MOUNTED__ = true;

  const API_BASE = ['http', '://', '127.0.0.1:__HADRON_PORT__'].join('');
  const NONCE = '__HADRON_NONCE__';

  function detectPortal(url) {
    const u = String(url || location.href).toLowerCase();
    if (u.includes('zonaprop.')) return 'ZonaProp';
    if (u.includes('argenprop.')) return 'ArgenProp';
    if (u.includes('mercadolibre.')) return 'MercadoLibre';
    if (u.includes('propia.')) return 'Propia';
    if (u.includes('adinco.')) return 'Adinco';
    return 'Web';
  }

  function cleanText(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
  }

  function parseJsonLd() {
    const out = [];
    document.querySelectorAll('script[type="application/ld+json"]').forEach((sc) => {
      try {
        const parsed = JSON.parse(sc.textContent || '{}');
        if (Array.isArray(parsed)) out.push(...parsed);
        else if (parsed && typeof parsed === 'object') out.push(parsed);
      } catch (_) {}
    });
    return out;
  }

  function parsePriceNumbers(text) {
    const s = String(text || '');
    const mUsd = s.match(/(?:U\$S|USD|US\$|U\$D)\s*([\d.,]+)/i);
    if (mUsd) {
      const n = parseInt(mUsd[1].replace(/[^\d]/g, ''), 10) || 0;
      if (n > 0) return { price_usd: n, price_ars: 0, price_text: 'USD ' + n };
    }
    const mArs = s.match(/(?:ARS|\$)\s*([\d.,]+)/i);
    if (mArs) {
      const n = parseInt(mArs[1].replace(/[^\d]/g, ''), 10) || 0;
      if (n > 0) return { price_usd: 0, price_ars: n, price_text: 'ARS $ ' + n };
    }
    return { price_usd: 0, price_ars: 0, price_text: '' };
  }

  function upgradePhotoUrl(url, portal) {
    let u = String(url || '').trim();
    if (!u || u.startsWith('data:') || u.startsWith('blob:')) return '';
    if (u.startsWith('//')) u = 'https:' + u;
    if (!/^https?:/i.test(u)) return '';
    const low = u.toLowerCase();
    if (/(logo|icon|favicon|avatar|sprite|badge|watermark|whatsapp|facebook|instagram|staticmap|maptile|placeholder|spinner|ytimg|youtube|\.svg(\?|$))/i.test(low)) {
      return '';
    }
    if (/\/(?:thumb|medium|small)_u_/i.test(u)) {
      u = u.replace(/\/(?:thumb|medium|small)_u_/i, '/extra_large_u_');
    }
    if (portal === 'MercadoLibre' || /mlstatic/i.test(u)) {
      u = u.replace(/-[A-Z]\.(jpg|jpeg|webp)$/i, '-O.$1');
    } else if (portal === 'ZonaProp' || /zonapropcdn/i.test(u)) {
      u = u.replace(/\/\d+x\d+\//, '/1200x1200/');
    } else if (portal === 'ArgenProp' || /argenprop/i.test(u)) {
      u = u.replace(/_u_small|_u_medium/i, '_u_large');
    }
    return u;
  }

  function canonicalPhotoKey(url) {
    const clean = String(url || '').split('?')[0].toLowerCase();
    return clean
      .replace(/\/(?:extra_large|large|medium|small|thumb)_u_/g, '/u_')
      .replace(/\/\d+x\d+\//g, '/size/')
      .replace(/_u_(?:small|medium|large)(?=\.[a-z]+$)/g, '')
      .replace(/-[a-z](?=\.(?:jpg|jpeg|webp)$)/g, '');
  }

  function parseNextDataProperty() {
    try {
      const sc = document.getElementById('__NEXT_DATA__');
      if (!sc || !sc.textContent) return null;
      const root = JSON.parse(sc.textContent);
      const pp = (root && root.props && root.props.pageProps) || root;
      const seen = new Set();
      const queue = [pp];
      let best = null;
      let bestScore = 0;
      while (queue.length && seen.size < 250) {
        const cur = queue.shift();
        if (!cur || typeof cur !== 'object' || seen.has(cur)) continue;
        seen.add(cur);
        if (!Array.isArray(cur)) {
          let score = 0;
          if (typeof cur.title === 'string' && cur.title.length > 5) score += 2;
          if (typeof cur.description === 'string' && cur.description.length > 20) score += 3;
          if (cur.address && typeof cur.address === 'object') score += 3;
          if (cur.price != null) score += 2;
          if (Array.isArray(cur.multimedia) || Array.isArray(cur.photos) || Array.isArray(cur.images)) score += 4;
          if (cur.bedrooms != null || cur.bathrooms != null) score += 2;
          if (score > bestScore) {
            bestScore = score;
            best = cur;
          }
          for (const v of Object.values(cur)) {
            if (v && typeof v === 'object') queue.push(v);
          }
        }
      }
      return bestScore >= 5 ? best : null;
    } catch (_) {
      return null;
    }
  }

  function isInsideRecommendedSection(el) {
    let node = el;
    let depth = 0;
    const badAttrRe = /(similar|recommend|recomendad|related|relacionad|posting-card|postingcard|ui-recommendations|poly-card|suggestions|nearby|cercan|other-properties|otras-propiedades|destacad|featured-list|cross-selling|carousel-card|card-container)/i;
    const badHeadingRe = /(propiedades similares|m[aá]s recomendaciones|tambi[eé]n te puede|te pueden interesar|otros usuarios|avisos similares|inmuebles relacionados|parecidas)/i;
    while (node && node !== document.body && depth < 12) {
      const cls = typeof node.className === 'string' ? node.className : '';
      const id = node.id || '';
      const qa = (node.getAttribute && (node.getAttribute('data-qa') || node.getAttribute('data-testid') || node.getAttribute('aria-label'))) || '';
      if (badAttrRe.test(cls) || badAttrRe.test(id) || badAttrRe.test(qa)) return true;
      if (node.tagName === 'SECTION' || node.tagName === 'ASIDE') {
        const hd = node.querySelector('h2, h3, h4');
        if (hd && badHeadingRe.test(hd.textContent || '')) return true;
      }
      node = node.parentElement;
      depth++;
    }
    return false;
  }

  function collectPhotoUrls(portal, ldList, nextProp) {
    const urls = [];
    const seen = new Set();
    const pushUrl = (raw) => {
      const u = upgradePhotoUrl(raw, portal);
      if (!u) return;
      const key = canonicalPhotoKey(u);
      if (!seen.has(key)) {
        seen.add(key);
        urls.push(u);
      }
    };

    // 0. Datos estructurados __NEXT_DATA__ (portales Next.js modernos como Adinco público)
    if (nextProp) {
      const mediaArrs = [nextProp.multimedia, nextProp.photos, nextProp.images, nextProp.pictures].filter(Array.isArray);
      mediaArrs.forEach((arr) => {
        arr.forEach((it) => {
          if (typeof it === 'string') pushUrl(it);
          else if (it && typeof it === 'object') {
            if (it.type && /video|youtube|tour|360/i.test(String(it.type))) return;
            pushUrl(it.extra_large || it.large || it.original || it.url || it.src || it.medium || it.thumb);
          }
        });
      });
    }

    // 1. Priorizar galería principal y lightbox/modal (genérico y multi-portal)
    const gallerySelectors = [
      '[data-qa="GALLERY_IMAGE"] img',
      '[class*="Multimedia"] img',
      '[class*="multimedia"] img',
      '[class*="gallery-modal"] img',
      '[class*="GalleryModal"] img',
      '[role="dialog"] img',
      '.ui-pdp-gallery__figure img',
      '.ui-pdp-gallery img',
      '.gallery-content img',
      '.property-gallery img',
      '.hero-gallery img',
      '.fotorama img',
      '.swiper-slide img',
      '.slick-slide img',
      '.carousel-item img',
      '[class*="carousel"] img',
      '[class*="slider"] img',
      '[class*="gallery"] img',
      '[class*="galeria"] img',
      '[class*="fotos"] img',
      '[data-fancybox] img',
      '[data-lightbox] img'
    ];
    for (const sel of gallerySelectors) {
      document.querySelectorAll(sel).forEach((img) => {
        if (isInsideRecommendedSection(img)) return;
        const srcset = img.getAttribute('data-srcset') || img.getAttribute('srcset') || '';
        const bestSrcset = srcset ? srcset.split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean).pop() : '';
        const cand = img.getAttribute('data-zoom')
          || img.getAttribute('data-zoom-image')
          || img.getAttribute('data-original')
          || img.getAttribute('data-full')
          || img.getAttribute('data-lazy')
          || img.getAttribute('data-src')
          || img.getAttribute('data-flickity-lazyload')
          || bestSrcset
          || img.currentSrc
          || img.src;
        pushUrl(cand);
      });
    }

    // 2. Enlaces directos a imágenes en lightbox
    document.querySelectorAll('a[data-fancybox], a[data-lightbox], a[href*=".jpg"], a[href*=".jpeg"], a[href*=".webp"], a[href*=".png"]').forEach((a) => {
      if (isInsideRecommendedSection(a)) return;
      const href = a.getAttribute('href') || '';
      if (/^https?:\/\//i.test(href) && /\.(?:jpe?g|webp|png)(?:\?|$)/i.test(href)) {
        pushUrl(href);
      }
    });

    // 3. Fondos CSS (background-image) usados por galerías y sliders modernos
    document.querySelectorAll('[class*="slide"], [class*="gallery"] [style*="background"], [class*="galeria"] [style*="background"], [data-bg]').forEach((el) => {
      if (isInsideRecommendedSection(el)) return;
      const db = el.getAttribute('data-bg') || el.getAttribute('data-background');
      if (db) pushUrl(db);
      const st = el.getAttribute('style') || '';
      const bm = st.match(/url\(['"]?(https?:\/\/[^'")]+)['"]?\)/i);
      if (bm && bm[1]) pushUrl(bm[1]);
    });

    // 4. Scripts de hidratación genéricos cuando la galería DOM usa lazy-load parcial
    if (urls.length < 18) {
      const pageUrlIdMatch = location.pathname.match(/(\d{6,10})/);
      const postingDigits = pageUrlIdMatch ? pageUrlIdMatch[1] : '';
      const genericImgRe = /https?:\/\/[^\s"'<>\\]+?\.(?:jpe?g|webp)(?:\?[^\s"'<>\\]*)?/gi;
      const photoPathHintRe = /(?:_u_|extra_large|avisos\/|D_NQ_NP_|static-content\/|\/photos\/|\/fotos\/|\/images\/prop)/i;
      document.querySelectorAll('script').forEach((sc) => {
        const txt = sc.textContent || '';
        if (txt.length < 200 || txt.length > 600000) return;
        let m;
        genericImgRe.lastIndex = 0;
        while ((m = genericImgRe.exec(txt)) !== null) {
          const rawU = m[0];
          if (!photoPathHintRe.test(rawU)) continue;
          if (/zonapropcdn/i.test(rawU) && postingDigits) {
            const digitsOnly = rawU.replace(/[^\d]/g, '');
            if (!digitsOnly.includes(postingDigits)) continue;
          }
          pushUrl(rawU);
          if (urls.length >= 40) break;
        }
      });
    }

    // 5. Complementar con JSON-LD y og:image de la publicación actual
    for (const ld of ldList) {
      const imgs = ld && ld.image;
      if (typeof imgs === 'string') pushUrl(imgs);
      else if (Array.isArray(imgs)) {
        imgs.forEach((it) => pushUrl(typeof it === 'string' ? it : (it && it.url)));
      }
    }
    const ogImg = document.querySelector('meta[property="og:image"]');
    if (ogImg) pushUrl(ogImg.getAttribute('content'));

    // 6. Fallback acotado si la galería principal trajo menos de 6 fotos (siempre excluyendo recomendados)
    if (urls.length < 6) {
      document.querySelectorAll('main img, article img, picture img').forEach((img) => {
        if (isInsideRecommendedSection(img)) return;
        const w = img.naturalWidth || img.width || 0;
        const h = img.naturalHeight || img.height || 0;
        if (w < 320 || h < 220) return;
        const cand = img.getAttribute('data-zoom')
          || img.getAttribute('data-original')
          || img.getAttribute('data-src')
          || img.currentSrc
          || img.src;
        pushUrl(cand);
      });
    }

    return urls.slice(0, 40);
  }

  function extractZonaProp(ldList) {
    const title = cleanText((document.querySelector('h1') || {}).textContent)
      || cleanText((document.querySelector('meta[property="og:title"]') || {}).content);
    const priceRaw = cleanText(
      (document.querySelector('[data-qa="POSTING_CARD_PRICE"], .price-value, .price-items') || {}).textContent
    );
    const addr = cleanText(
      (document.querySelector('.section-location-property h4, [data-qa="POSTING_CARD_LOCATION"], .title-location') || {}).textContent
    );
    const desc = cleanText(
      (document.querySelector('#longDescription, [data-qa="POSTING_DESCRIPTION"], .section-description--content') || {}).innerText
    );
    const featNodes = Array.from(document.querySelectorAll('.section-icon-features li, .icon-feature, [data-qa="MAIN_FEATURES"] li'));
    const feats = featNodes.map((el) => cleanText(el.textContent)).filter(Boolean);
    const surfaces = feats.filter((f) => /m²|m2|tot|cub|sup/i.test(f)).join(' · ');
    const features = feats.filter((f) => !/m²|m2|tot|cub|sup/i.test(f)).join(' | ');
    const expRaw = cleanText((document.querySelector('.price-extra, [data-qa="EXPENSES"]') || {}).textContent);
    const expM = expRaw.match(/([\d.,]+)/);
    return {
      title,
      address: addr.split(',')[0] || addr,
      location: addr.includes(',') ? addr.split(',').slice(1).join(', ').trim() : '',
      price_raw: priceRaw,
      surfaces,
      features,
      description: desc,
      expenses_amount: expM ? (parseInt(expM[1].replace(/[^\d]/g, ''), 10) || 0) : 0,
      expenses_currency: /USD|U\$S/i.test(expRaw) ? 'USD' : 'ARS',
      ldList
    };
  }

  function extractArgenProp(ldList) {
    const title = cleanText((document.querySelector('.titlebar__title, h1') || {}).textContent);
    const addr = cleanText((document.querySelector('.titlebar__address') || {}).textContent);
    const priceRaw = cleanText((document.querySelector('.titlebar__price') || {}).textContent);
    const expRaw = cleanText((document.querySelector('.titlebar__expenses') || {}).textContent);
    const desc = cleanText((document.querySelector('.section-description--content, #section-description') || {}).innerText);
    const feats = Array.from(document.querySelectorAll('.property-main-features li, .property-features li'))
      .map((el) => cleanText(el.textContent))
      .filter(Boolean);
    const surfaces = feats.filter((f) => /m²|m2|sup|tot|cub/i.test(f)).join(' · ');
    const features = feats.filter((f) => !/m²|m2|sup|tot|cub/i.test(f)).join(' | ');
    const expM = expRaw.match(/([\d.,]+)/);
    return {
      title,
      address: addr.split(',')[0] || addr,
      location: addr.includes(',') ? addr.split(',').slice(1).join(', ').trim() : '',
      price_raw: priceRaw,
      surfaces,
      features,
      description: desc,
      expenses_amount: expM ? (parseInt(expM[1].replace(/[^\d]/g, ''), 10) || 0) : 0,
      expenses_currency: /USD|U\$S/i.test(expRaw) ? 'USD' : 'ARS',
      ldList
    };
  }

  function extractMercadoLibre(ldList) {
    const title = cleanText((document.querySelector('.ui-pdp-title, h1') || {}).textContent);
    const sym = cleanText((document.querySelector('.ui-pdp-price__second-line .andes-money-amount__currency-symbol, .andes-money-amount__currency-symbol') || {}).textContent);
    const frac = cleanText((document.querySelector('.ui-pdp-price__second-line .andes-money-amount__fraction, .andes-money-amount__fraction') || {}).textContent);
    const priceRaw = (sym + ' ' + frac).trim();
    const addr = cleanText((document.querySelector('.ui-vip-location__subtitle p, .ui-pdp-media__title') || {}).textContent);
    const desc = cleanText((document.querySelector('.ui-pdp-description__content') || {}).innerText);
    const specs = [];
    document.querySelectorAll('.ui-pdp-specs__table tr, .andes-table__row').forEach((tr) => {
      const k = cleanText((tr.querySelector('th') || {}).textContent);
      const v = cleanText((tr.querySelector('td') || {}).textContent);
      if (k && v) specs.push(k + ': ' + v);
    });
    const surfaces = specs.filter((s) => /superficie|m²|m2|terreno|cubiert/i.test(s)).join(' · ');
    const features = specs.filter((s) => !/superficie|m²|m2|terreno|cubiert/i.test(s)).slice(0, 14).join(' | ');
    return {
      title,
      address: addr.split(',')[0] || addr,
      location: addr.includes(',') ? addr.split(',').slice(1).join(', ').trim() : '',
      price_raw: priceRaw,
      surfaces,
      features,
      description: desc,
      expenses_amount: 0,
      expenses_currency: 'ARS',
      ldList
    };
  }

  function extractPropia(ldList) {
    const title = cleanText((document.querySelector('h1') || {}).textContent)
      || cleanText((document.querySelector('meta[property="og:title"]') || {}).content);
    const addr = cleanText((document.querySelector('[class*="address"], [class*="ubicacion"], .location, h2') || {}).textContent);
    const priceRaw = cleanText((document.querySelector('[class*="price"], [class*="precio"]') || {}).textContent);
    const desc = cleanText((document.querySelector('[class*="description"], [class*="descripcion"], article p') || {}).innerText);
    const feats = Array.from(document.querySelectorAll('[class*="feature"] li, [class*="caracteristica"] li, .amenities li'))
      .map((el) => cleanText(el.textContent))
      .filter(Boolean);
    const surfaces = feats.filter((f) => /m²|m2|sup|tot|cub/i.test(f)).join(' · ');
    const features = feats.filter((f) => !/m²|m2|sup|tot|cub/i.test(f)).join(' | ');
    return {
      title,
      address: addr.split(',')[0] || addr,
      location: addr.includes(',') ? addr.split(',').slice(1).join(', ').trim() : '',
      price_raw: priceRaw,
      surfaces,
      features,
      description: desc,
      expenses_amount: 0,
      expenses_currency: 'ARS',
      ldList
    };
  }

  function extractGeneric(ldList) {
    const rawTitle = cleanText((document.querySelector('h1') || {}).textContent)
      || cleanText((document.querySelector('meta[property="og:title"]') || {}).content)
      || cleanText(document.title);
    const title = rawTitle
      .replace(/^\s*(?:U\$[DS]|USD|\$)\s*[\d.,]+\s*[-–—|·]\s*/i, '')
      .trim() || rawTitle;

    const priceNode = document.querySelector(
      '[itemprop="price"], [class*="price"], [class*="precio"], [class*="valor"], [data-qa*="PRICE"]'
    );
    const priceRaw = cleanText((priceNode || {}).textContent)
      || ((rawTitle.match(/(?:U\$[DS]|USD|\$)\s*[\d.,]+/i) || [])[0] || '');

    const addrNode = document.querySelector(
      '[itemprop="streetAddress"], [class*="direccion"], [class*="address"], [class*="ubicacion"], [class*="location"], .titlebar__address'
    );
    let addrRaw = cleanText((addrNode || {}).textContent);
    const crumbs = Array.from(document.querySelectorAll('nav[aria-label*="breadcrumb"] a, .breadcrumb a, [itemprop="itemListElement"]'))
      .map((el) => cleanText(el.textContent))
      .filter((t) => t && !/^(?:inicio|home|propiedades|inmuebles|venta|alquiler|casas?|departamentos?|terrenos?|lotes?)$/i.test(t));

    if (!addrRaw) {
      const segs = title.split(/\s*[-–—|]\s*/).map((s) => s.trim()).filter(Boolean);
      const streetSeg = segs.find((s) => /\b(?:al\s+\d+|\d{2,5})\b/i.test(s) && !/(?:dorm|baño|amb|m2|m²|usd|u\$d)/i.test(s));
      if (streetSeg) addrRaw = streetSeg;
    }

    const addrParts = addrRaw.split(',').map((s) => s.trim()).filter(Boolean);
    const address = addrParts[0] || '';
    let neighborhood = '';
    let location = addrParts.slice(1).join(', ');
    const nbNode = document.querySelector('[class*="barrio"], [class*="neighborhood"], [class*="zona"]');
    if (nbNode) neighborhood = cleanText(nbNode.textContent);
    if (!location && crumbs.length) {
      const uniqueCrumbs = crumbs.filter((c, i, a) => a.indexOf(c) === i).slice(-2);
      location = uniqueCrumbs.join(', ');
    }

    const descCands = Array.from(document.querySelectorAll(
      '[itemprop="description"], [id*="descrip"], [class*="descrip"], [class*="detail-text"], [class*="observaciones"], article'
    ))
      .map((el) => cleanText(el.innerText || el.textContent))
      .filter((t) => t && t.length > 40 && t.length < 10000)
      .sort((a, b) => b.length - a.length);
    const ogDesc = cleanText((document.querySelector('meta[property="og:description"]') || {}).content);
    const desc = descCands[0] || ogDesc || '';

    const featSet = new Set();
    document.querySelectorAll('li, [class*="feature"], [class*="amenity"], [class*="spec"], [class*="dato"], [class*="detalle"] tr, dl').forEach((el) => {
      if (el.tagName === 'DL') {
        const dts = el.querySelectorAll('dt');
        const dds = el.querySelectorAll('dd');
        for (let i = 0; i < Math.min(dts.length, dds.length); i++) {
          const kv = cleanText(dts[i].textContent) + ': ' + cleanText(dds[i].textContent);
          if (kv.length > 3 && kv.length < 90) featSet.add(kv);
        }
        return;
      }
      const txt = cleanText(el.textContent);
      if (txt && txt.length >= 3 && txt.length <= 85 && /(?:m²|m2|sup|tot|cub|terreno|dorm|bañ|amb|cocher|antig|expens|planta|orient)/i.test(txt)) {
        featSet.add(txt);
      }
    });
    const feats = Array.from(featSet);
    const surfaces = feats.filter((f) => /(?:m²|m2|sup\.?|tot\.?|cub\.?|terreno)/i.test(f)).slice(0, 6).join(' · ');
    const features = feats.filter((f) => !/(?:m²|m2|sup\.?|tot\.?|cub\.?|terreno)/i.test(f)).slice(0, 14).join(' | ');
    const expMatch = (document.body ? document.body.innerText : '').match(/expensas[:\s]*(?:U\$[DS]|USD|\$|ARS)?\s*([\d.,]+)/i);
    const expRaw = expMatch ? expMatch[0] : '';
    const expNum = expMatch ? (parseInt(expMatch[1].replace(/[^\d]/g, ''), 10) || 0) : 0;

    return {
      title,
      address,
      location,
      neighborhood,
      price_raw: priceRaw,
      surfaces,
      features,
      description: desc,
      expenses_amount: expNum,
      expenses_currency: /USD|U\$[DS]/i.test(expRaw) ? 'USD' : 'ARS',
      ldList
    };
  }

  function extractCurrentPage() {
    const portal = detectPortal(location.href);
    const ldList = parseJsonLd();
    const nextProp = parseNextDataProperty();
    let res = {};
    if (portal === 'ZonaProp') res = extractZonaProp(ldList);
    else if (portal === 'ArgenProp') res = extractArgenProp(ldList);
    else if (portal === 'MercadoLibre') res = extractMercadoLibre(ldList);
    else if (portal === 'Propia') res = extractPropia(ldList);
    else res = extractGeneric(ldList);

    // Enriquecimiento universal desde __NEXT_DATA__ (Adinco público y portales Next.js)
    if (nextProp) {
      if (typeof nextProp.title === 'string' && nextProp.title.trim().length > 4) {
        res.title = cleanText(nextProp.title);
      }
      if (typeof nextProp.description === 'string' && nextProp.description.trim().length > 25) {
        if (!res.description || res.description.length < nextProp.description.trim().length) {
          res.description = cleanText(nextProp.description);
        }
      }
      if (nextProp.address && typeof nextProp.address === 'object') {
        const st = cleanText([nextProp.address.street, nextProp.address.number].filter(Boolean).join(' '));
        if (st) res.address = st;
        if (nextProp.address.neighborhood) res.neighborhood = cleanText(nextProp.address.neighborhood);
        const locParts = [nextProp.address.city || nextProp.address.locality, nextProp.address.province || nextProp.address.state].filter(Boolean);
        if (locParts.length && !res.location) res.location = locParts.join(', ');
      }
      if (!res.price_raw && nextProp.price) {
        const cur = nextProp.currency || (nextProp.currencyId === 2 ? 'USD' : 'USD');
        res.price_raw = cur + ' ' + nextProp.price;
      }
      const nextFeats = [];
      if (nextProp.bedrooms) nextFeats.push(nextProp.bedrooms + ' dormitorios');
      if (nextProp.bathrooms) nextFeats.push(nextProp.bathrooms + ' baños');
      if (nextProp.garages) nextFeats.push(nextProp.garages + ' cocheras');
      if (nextProp.rooms) nextFeats.push(nextProp.rooms + ' ambientes');
      if (nextFeats.length && !res.features) res.features = nextFeats.join(' | ');
      const nextSurfs = [];
      if (nextProp.total_surface || nextProp.totalSurface) nextSurfs.push('Sup. Total: ' + (nextProp.total_surface || nextProp.totalSurface) + ' m²');
      if (nextProp.covered_surface || nextProp.coveredSurface) nextSurfs.push('Sup. Cubierta: ' + (nextProp.covered_surface || nextProp.coveredSurface) + ' m²');
      if (nextSurfs.length && !res.surfaces) res.surfaces = nextSurfs.join(' · ');
      const srvArr = Array.isArray(nextProp.services) ? nextProp.services : [];
      const srvNames = srvArr.map((s) => (typeof s === 'string' ? s : (s && (s.name || s.label)))).filter(Boolean);
      if (srvNames.length && !res.services) res.services = srvNames.join(', ');
    }

    let lat = null, lng = null;
    for (const ld of ldList) {
      if (!res.description && typeof ld.description === 'string' && ld.description.length > 40) {
        res.description = cleanText(ld.description);
      }
      if (ld.address) {
        if (!res.address) {
          if (typeof ld.address === 'string') res.address = cleanText(ld.address);
          else if (ld.address.streetAddress) res.address = cleanText(ld.address.streetAddress);
        }
        if (!res.neighborhood && ld.address.addressRegion && /barrio|matheu|centro|pichincha|fisherton|echesortu|alberdi|abasto|lourdes|mart[ií]n/i.test(String(ld.address.addressRegion))) {
          res.neighborhood = cleanText(ld.address.addressRegion);
        }
        if (!res.location && ld.address.addressLocality) {
          res.location = [ld.address.addressLocality, ld.address.addressRegion].filter(Boolean).join(', ');
        }
      }
      if (!res.surfaces && ld.floorSize && ld.floorSize.value) {
        res.surfaces = 'Sup. Total: ' + ld.floorSize.value + ' m²';
      }
      if (!res.price_raw && ld.offers && ld.offers.price) {
        res.price_raw = (ld.offers.priceCurrency || 'USD') + ' ' + ld.offers.price;
      }
      if (ld.geo && ld.geo.latitude && ld.geo.longitude) {
        lat = parseFloat(ld.geo.latitude);
        lng = parseFloat(ld.geo.longitude);
      }
    }

    const stripBoilerplate = (txt) => String(txt || '').replace(/consultas@consumidor\.gob\.ar/gi, '').trim();
    const bodyText = stripBoilerplate(cleanText((document.body && document.body.innerText) || '').slice(0, 22000));
    const parsedPrice = parsePriceNumbers(res.price_raw || res.title || bodyText.slice(0, 1500));
    const photoUrls = collectPhotoUrls(portal, ldList, nextProp);

    // Extraer ubicación (ej. "Rosario, Santa Fe") si quedó vacía pero está en la descripción o URL
    if (!res.location && /rosario/i.test(res.description || location.pathname)) {
      res.location = 'Rosario, Santa Fe';
    }
    const addressFinal = res.address || res.title || '';
    return {
      url: location.href,
      portal,
      title: res.title || document.title || '',
      address: addressFinal,
      location: res.location || '',
      neighborhood: res.neighborhood || '',
      price_text: parsedPrice.price_text || res.price_raw || '',
      price_usd: parsedPrice.price_usd,
      price_ars: parsedPrice.price_ars,
      expenses_amount: res.expenses_amount || 0,
      expenses_currency: res.expenses_currency || 'ARS',
      surfaces: res.surfaces || '',
      features: res.features || '',
      services: res.services || '',
      description: stripBoilerplate(res.description || ''),
      raw_text: bodyText,
      lat,
      lng,
      photo_urls: photoUrls
    };
  }

  async function fetchPhotosAsBase64(urls) {
    const out = [];
    for (let i = 0; i < Math.min(urls.length, 40); i++) {
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 5000);
        const resp = await fetch(urls[i], { credentials: 'include', signal: ctrl.signal });
        clearTimeout(tid);
        if (!resp.ok) continue;
        const blob = await resp.blob();
        if (!blob || blob.size < 2048 || blob.size > 10 * 1024 * 1024) continue;
        const dataUrl = await new Promise((resolve) => {
          const r = new FileReader();
          r.onloadend = () => resolve(String(r.result || ''));
          r.onerror = () => resolve('');
          r.readAsDataURL(blob);
        });
        if (dataUrl && dataUrl.includes(',')) {
          out.push({ name: 'foto_' + String(i + 1).padStart(2, '0') + '.jpg', data: dataUrl });
        }
      } catch (_) {}
    }
    return out;
  }

  function mountToolbar() {
    if (!document.body || document.getElementById('hadron-scraper-host')) return;
    const host = document.createElement('div');
    host.id = 'hadron-scraper-host';
    host.style.cssText = 'position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:auto;';
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `
      <style>
        .bar {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          background: rgba(20, 22, 28, 0.94);
          color: #f5f5f7;
          border: 1px solid rgba(255,255,255,0.16);
          border-radius: 16px;
          padding: 10px 14px;
          box-shadow: 0 18px 44px rgba(0,0,0,0.55);
          backdrop-filter: blur(14px);
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
          max-width: 94vw;
          font-size: 12px;
        }
        .brand { font-weight: 800; letter-spacing: 0.04em; color: #0a84ff; display:flex; align-items:center; gap:6px; }
        .badge { background: rgba(10,132,255,0.18); color:#64d2ff; border:1px solid rgba(10,132,255,0.35); border-radius:999px; padding:2px 8px; font-size:11px; font-weight:700; }
        .sem { display:flex; align-items:center; gap:8px; background:rgba(255,255,255,0.05); padding:5px 10px; border-radius:10px; }
        .dot { width:8px; height:8px; border-radius:50%; display:inline-block; margin-right:4px; }
        .ok { background:#30d158; box-shadow:0 0 6px #30d158; }
        .warn { background:#ff9f0a; box-shadow:0 0 6px #ff9f0a; }
        .err { background:#ff453a; box-shadow:0 0 6px #ff453a; }
        .item { display:inline-flex; align-items:center; color:#d1d1d6; font-size:11.5px; }
        .actions { display:flex; align-items:center; gap:6px; margin-left:auto; }
        button {
          border:none; border-radius:10px; padding:7px 12px; font-size:12px; font-weight:700; cursor:pointer;
          transition: transform .1s ease, opacity .15s ease;
        }
        button:active { transform: scale(0.97); }
        button:disabled { opacity: 0.55; cursor: wait; }
        .btn-sec { background: rgba(255,255,255,0.1); color:#f5f5f7; }
        .btn-sec:hover { background: rgba(255,255,255,0.18); }
        .btn-pri { background: #30d158; color:#0b1911; }
        .btn-pri:hover { background: #3ee066; }
        .status-msg { width:100%; font-size:11px; color:#aeaeb2; display:none; padding-top:2px; }
      </style>
      <div class="bar">
        <div class="brand">
          <span>HADRON</span>
          <span id="hsPortal" class="badge">Portal</span>
          <span id="hsQueue" class="badge">1 / 1</span>
        </div>
        <div class="sem">
          <span class="item"><span id="dotAddr" class="dot warn"></span>Dirección</span>
          <span class="item"><span id="dotPrice" class="dot warn"></span>Precio</span>
          <span class="item"><span id="dotPhotos" class="dot warn"></span>Fotos (<span id="cntPhotos">0</span>)</span>
          <span class="item"><span id="dotDesc" class="dot warn"></span>Descripción</span>
        </div>
        <div class="actions">
          <button id="btnRescan" type="button" class="btn-sec">Re-escanear</button>
          <button id="btnSkip" type="button" class="btn-sec">Saltar</button>
          <button id="btnCapture" type="button" class="btn-pri">Capturar y Siguiente ▶</button>
        </div>
        <div id="hsMsg" class="status-msg"></div>
      </div>
    `;

    const elPortal = shadow.getElementById('hsPortal');
    const elQueue = shadow.getElementById('hsQueue');
    const dotAddr = shadow.getElementById('dotAddr');
    const dotPrice = shadow.getElementById('dotPrice');
    const dotPhotos = shadow.getElementById('dotPhotos');
    const cntPhotos = shadow.getElementById('cntPhotos');
    const dotDesc = shadow.getElementById('dotDesc');
    const btnRescan = shadow.getElementById('btnRescan');
    const btnSkip = shadow.getElementById('btnSkip');
    const btnCapture = shadow.getElementById('btnCapture');
    const elMsg = shadow.getElementById('hsMsg');

    let latestData = null;
    let queueMeta = { current_index: 0, total: 1 };

    function setDot(el, state) {
      el.className = 'dot ' + state;
    }

    function showMsg(text, color) {
      elMsg.textContent = text;
      elMsg.style.color = color || '#aeaeb2';
      elMsg.style.display = text ? 'block' : 'none';
    }

    function refreshScan() {
      latestData = extractCurrentPage();
      elPortal.textContent = latestData.portal;
      setDot(dotAddr, latestData.address && latestData.address.length >= 4 ? 'ok' : 'err');
      setDot(dotPrice, (latestData.price_usd > 0 || latestData.price_ars > 0 || latestData.price_text) ? 'ok' : 'warn');
      const pCount = (latestData.photo_urls || []).length;
      cntPhotos.textContent = String(pCount);
      setDot(dotPhotos, pCount >= 3 ? 'ok' : (pCount > 0 ? 'warn' : 'err'));
      setDot(dotDesc, latestData.description && latestData.description.length >= 40 ? 'ok' : 'warn');
      if (latestData.portal === 'ZonaProp' && !elMsg.dataset.userLocked) {
        showMsg('Tip ZonaProp: tocá "Ver todas las fotos" en la publicación y luego "Re-escanear" para sumar la galería completa.', '#ffd60a');
      }
    }

    async function refreshQueueMeta() {
      try {
        const r = await fetch(API_BASE + '/status', {
          headers: { 'X-Hadron-Nonce': NONCE }
        });
        if (r.ok) {
          const d = await r.json();
          queueMeta = { current_index: d.current_index || 0, total: d.total || 1 };
          const curNum = Math.min(queueMeta.current_index + 1, queueMeta.total);
          elQueue.textContent = curNum + ' / ' + queueMeta.total;
          btnCapture.textContent = curNum >= queueMeta.total ? 'Capturar y Finalizar ✓' : 'Capturar y Siguiente ▶';
        }
      } catch (_) {}
    }

    btnRescan.addEventListener('click', () => {
      refreshScan();
      showMsg('Página re-escaneada (' + (latestData.photo_urls || []).length + ' fotos detectadas).', '#64d2ff');
    });

    btnSkip.addEventListener('click', async () => {
      btnSkip.disabled = true;
      btnCapture.disabled = true;
      showMsg('Saltando propiedad...', '#ff9f0a');
      try {
        await fetch(API_BASE + '/skip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Hadron-Nonce': NONCE },
          body: '{}'
        });
      } catch (err) {
        showMsg('Error al saltar: ' + err, '#ff453a');
        btnSkip.disabled = false;
        btnCapture.disabled = false;
      }
    });

    btnCapture.addEventListener('click', async () => {
      btnCapture.disabled = true;
      btnSkip.disabled = true;
      elMsg.dataset.userLocked = '1';
      refreshScan();
      showMsg('Guardando ficha y encolando descarga de fotos en segundo plano...', '#30d158');
      try {
        const payload = Object.assign({}, latestData, { photos_base64: [] });
        const resp = await fetch(API_BASE + '/capture', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Hadron-Nonce': NONCE },
          body: JSON.stringify(payload)
        });
        const data = await resp.json();
        if (!resp.ok || data.status !== 'ok') {
          throw new Error(data.error || 'Error guardando propiedad');
        }
        const savedCode = (data.captured && data.captured.code) || 'OK';
        showMsg(
          data.queue_done
            ? ('¡Guardada ' + savedCode + '! Finalizando y abriendo cartelera (fotos descargándose en segundo plano)...')
            : ('¡Guardada ' + savedCode + '! Cargando siguiente publicación (fotos en segundo plano)...'),
          '#30d158'
        );
      } catch (err) {
        delete elMsg.dataset.userLocked;
        showMsg('No se pudo capturar: ' + String(err && err.message ? err.message : err), '#ff453a');
        btnCapture.disabled = false;
        btnSkip.disabled = false;
      }
    });

    refreshQueueMeta();
    refreshScan();
    setTimeout(refreshScan, 1200);
    setTimeout(refreshScan, 3000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountToolbar, { once: true });
  } else {
    mountToolbar();
  }
  window.addEventListener('load', mountToolbar, { once: true });
})();
"##;
        template
            .replace("__HADRON_PORT__", &port.to_string())
            .replace("__HADRON_NONCE__", nonce)
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn start_queue(app: &tauri::AppHandle, urls: Vec<String>) -> Result<Value, String> {
    desktop_impl::start_queue(app, urls)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn start_queue(_app: &tauri::AppHandle, _urls: Vec<String>) -> Result<Value, String> {
    Err("El capturador de portales WebView está disponible solo en HADRON de escritorio (Windows/macOS/Linux).".into())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn get_status() -> Value {
    desktop_impl::get_status()
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn get_status() -> Value {
    json!({
        "status": "ok",
        "supported": false,
        "active": false,
        "current_index": 0,
        "total": 0,
        "items": []
    })
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn close_scraper(app: &tauri::AppHandle) -> Value {
    desktop_impl::close_scraper(app)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn close_scraper(_app: &tauri::AppHandle) -> Value {
    get_status()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_detect_portal_from_url() {
        assert_eq!(detect_portal_from_url("zonaprop.test/a"), "ZonaProp");
        assert_eq!(detect_portal_from_url("argenprop.test/b"), "ArgenProp");
        assert_eq!(detect_portal_from_url("mercadolibre.test/c"), "MercadoLibre");
        assert_eq!(detect_portal_from_url("propia.test/d"), "Propia");
        assert_eq!(detect_portal_from_url("otro-sitio-local"), "Web");
    }

    #[test]
    fn test_sanitize_queue_urls_dedup_and_scheme() {
        let p = concat!("https", "://");
        let input = vec![
            format!("{p}sitio-a/prop1"),
            format!("{p}sitio-a/prop1/"),
            "javascript:alert(1)".to_string(),
            "nota-sin-esquema".to_string(),
            "www.sitio-b/prop2".to_string(),
        ];
        let clean = sanitize_queue_urls(&input);
        assert_eq!(clean.len(), 2);
        assert_eq!(clean[0], format!("{p}sitio-a/prop1"));
        assert_eq!(clean[1], format!("{p}www.sitio-b/prop2"));
    }

    #[test]
    fn test_verify_nonce_constant_time() {
        assert!(verify_nonce_ct("abcdef123456", "abcdef123456"));
        assert!(!verify_nonce_ct("abcdef123456", "abcdef123457"));
        assert!(!verify_nonce_ct("abcdef123456", ""));
        assert!(!verify_nonce_ct("", ""));
    }
}
