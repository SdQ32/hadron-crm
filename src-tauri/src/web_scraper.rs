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
        photos_total: usize,
        photos_status: String, // "pending" | "downloading" | "done" | "none"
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
        let downloading_photos_count = s.items.iter().filter(|i| i.photos_status == "downloading").count();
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
                    "photos_total": it.photos_total,
                    "photos_status": it.photos_status,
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
            "downloading_photos_count": downloading_photos_count,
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
                photos_total: 0,
                photos_status: "pending".to_string(),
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
                    let expected_photos = payload
                        .get("photo_urls")
                        .and_then(|v| v.as_array())
                        .map(|a| a.len())
                        .unwrap_or(0)
                        .max(
                            payload
                                .get("photos_base64")
                                .and_then(|v| v.as_array())
                                .map(|a| a.len())
                                .unwrap_or(0),
                        );
                    let captured_idx = {
                        let mut guard = session_mutex().lock().unwrap_or_else(|e| e.into_inner());
                        let idx = guard.current_index;
                        if let Some(item) = guard.items.get_mut(idx) {
                            item.photos_total = expected_photos;
                            item.photos_status = if expected_photos > 0 {
                                "downloading".to_string()
                            } else {
                                "done".to_string()
                            };
                        }
                        idx
                    };
                    let bg_payload = payload.clone();
                    let bg_app = app.clone();
                    if !saved_code.is_empty() && expected_photos > 0 {
                        std::thread::spawn(move || {
                            let attached = if let Ok(st_bg) = WorkspaceStorage::for_app(&bg_app) {
                                let bg_photos = collect_scraped_photos(&bg_payload);
                                attach_scraped_photos_to_property(
                                    &st_bg,
                                    &saved_code,
                                    bg_photos,
                                    Some(&bg_app),
                                )
                                .unwrap_or(0)
                            } else {
                                0
                            };
                            let snap_done = {
                                let mut guard = session_mutex().lock().unwrap_or_else(|e| e.into_inner());
                                if let Some(item) = guard.items.get_mut(captured_idx) {
                                    item.photos_count = attached;
                                    item.photos_status = "done".to_string();
                                }
                                snapshot_session(&guard)
                            };
                            emit_queue_update(&bg_app, &snap_done);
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

  function extractZonaPropAvisoFolder(url) {
    const m = String(url || '').toLowerCase().replace(/\/resize\//g, '/').match(/(\/avisos\/\d+(?:\/\d{2})+)/);
    return m ? m[1] : '';
  }

  function canonicalPhotoKey(url) {
    const clean = String(url || '').split('?')[0].toLowerCase();
    if (/zonapropcdn/i.test(clean)) {
      const idM = clean.match(/\/(\d{7,14})\.(?:jpe?g|webp|png)$/);
      if (idM) return 'zp:' + idM[1];
    }
    return clean
      .replace(/\/resize\//g, '/')
      .replace(/\/(?:extra_large|large|medium|small|thumb)_u_/g, '/u_')
      .replace(/\/\d+x\d+\//g, '/size/')
      .replace(/_u_(?:small|medium|large)(?=\.[a-z]+$)/g, '')
      .replace(/-[a-z](?=\.(?:jpg|jpeg|webp|png)$)/g, '')
      .replace(/\.(?:jpe?g|webp|png)$/g, '');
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
    const isZonaProp = portal === 'ZonaProp';

    // En ZonaProp identificar la carpeta exacta de este aviso (desde og:image, galería principal o ID al final de la URL)
    const allPathIds = location.pathname.match(/\d{6,10}/g) || [];
    const postingDigits = allPathIds.length ? allPathIds[allPathIds.length - 1] : '';
    let zpAvisoFolder = '';
    if (isZonaProp) {
      const ogMeta = document.querySelector('meta[property="og:image"]');
      if (ogMeta) zpAvisoFolder = extractZonaPropAvisoFolder(ogMeta.getAttribute('content'));
      if (!zpAvisoFolder) {
        const heroImg = document.querySelector('[data-qa="GALLERY_IMAGE"] img, [class*="Multimedia"] img, [class*="multimedia"] img');
        if (heroImg) zpAvisoFolder = extractZonaPropAvisoFolder(heroImg.currentSrc || heroImg.src || heroImg.getAttribute('data-src'));
      }
    }

    const belongsToCurrentListing = (u) => {
      if (!isZonaProp && !/zonapropcdn/i.test(u)) return true;
      if (/zonapropcdn/i.test(u)) {
        const folder = extractZonaPropAvisoFolder(u);
        if (zpAvisoFolder) {
          if (folder && folder !== zpAvisoFolder) return false;
        } else if (postingDigits) {
          const digitsOnly = u.replace(/[^\d]/g, '');
          if (!digitsOnly.includes(postingDigits)) return false;
        }
      }
      return true;
    };

    const pushUrl = (raw) => {
      const u = upgradePhotoUrl(raw, portal);
      if (!u) return;
      if (!belongsToCurrentListing(u)) return;
      const key = canonicalPhotoKey(u);
      if (!seen.has(key)) {
        seen.add(key);
        urls.push(u);
      }
    };

    const extractImgCand = (img) => {
      const srcset = img.getAttribute('data-srcset') || img.getAttribute('srcset') || '';
      const bestSrcset = srcset ? srcset.split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean).pop() : '';
      return img.getAttribute('data-zoom')
        || img.getAttribute('data-zoom-image')
        || img.getAttribute('data-original')
        || img.getAttribute('data-full')
        || img.getAttribute('data-lazy')
        || img.getAttribute('data-src')
        || img.getAttribute('data-flickity-lazyload')
        || bestSrcset
        || img.currentSrc
        || img.src;
    };

    // 0a. Si hay un modal/lightbox de galería abierto (ej. "Ver todas las fotos"), priorizar esas fotos limpias
    const modalImgs = document.querySelectorAll('dialog[open] img, [role="dialog"] img, [class*="gallery-modal"] img, [class*="GalleryModal"] img, [class*="MultimediaModal"] img, [class*="PhotoModal"] img, [class*="lightbox"] img, [class*="Lightbox"] img');
    if (modalImgs.length >= 2) {
      modalImgs.forEach((img) => {
        if (isInsideRecommendedSection(img)) return;
        pushUrl(extractImgCand(img));
      });
      if (urls.length >= 2) {
        return urls.slice(0, 40);
      }
    }

    // 0b. Datos estructurados __NEXT_DATA__ (portales Next.js modernos como Adinco público)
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
        pushUrl(extractImgCand(img));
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
    //    En ZonaProp solo si tenemos carpeta/ID exacto del aviso actual (evita mezclar avisos recomendados)
    if (urls.length < 18 && (!isZonaProp || zpAvisoFolder || postingDigits)) {
      const genericImgRe = /https?:\/\/[^\s"'<>\\]+?\.(?:jpe?g|webp)(?:\?[^\s"'<>\\]*)?/gi;
      const photoPathHintRe = isZonaProp
        ? /zonapropcdn\.com\/avisos\//i
        : /(?:_u_|extra_large|avisos\/|D_NQ_NP_|static-content\/|\/photos\/|\/fotos\/|\/images\/prop)/i;
      document.querySelectorAll('script').forEach((sc) => {
        const txt = sc.textContent || '';
        if (txt.length < 200 || txt.length > 600000) return;
        let m;
        genericImgRe.lastIndex = 0;
        while ((m = genericImgRe.exec(txt)) !== null) {
          const rawU = m[0];
          if (!photoPathHintRe.test(rawU)) continue;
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
        pushUrl(extractImgCand(img));
      });
    }

    return urls.slice(0, 40);
  }

  function cleanMultilineText(s) {
    return String(s || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((ln) => ln.replace(/[ \t]+/g, ' ').trim())
      .filter((ln, idx, arr) => ln || (idx > 0 && arr[idx - 1]))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function isInsideChromeOrRecommended(el) {
    if (!el || isInsideRecommendedSection(el)) return true;
    let node = el;
    let depth = 0;
    const chromeRe = /(?:nav-menu|mega-menu|megamenu|breadcrumb|contact-form|contact_form|contactform|question|pregunt|comment|comentario|footer|header-nav|site-header|site-footer|categories-menu|categ-menu|nav-categs|modal-contact|lead-form|inquiry)/i;
    while (node && node !== document.body && depth < 12) {
      const tag = (node.tagName || '').toUpperCase();
      if (tag === 'NAV' || tag === 'HEADER' || tag === 'FOOTER' || tag === 'FORM') return true;
      const role = (node.getAttribute && node.getAttribute('role')) || '';
      if (/^(?:navigation|menu|menubar|banner|contentinfo)$/i.test(role)) return true;
      const cls = typeof node.className === 'string' ? node.className : '';
      const id = node.id || '';
      if (chromeRe.test(cls) || chromeRe.test(id)) return true;
      node = node.parentElement;
      depth++;
    }
    return false;
  }

  function isJunkSpecText(txt) {
    const low = String(txt || '').toLowerCase();
    if (!low || low.length < 2 || low.length > 110) return true;
    if (low.includes('?') || low.includes('¿')) return true;
    if (/@(?:gmail|hotmail|outlook|yahoo|live|icloud)\./i.test(low)) return true;
    if (/^(?:inicio|home|compartir|imprimir|contactar|whatsapp|ver mapa|guardar|favorito|denunciar|iniciar sesi[oó]n|registrarse|buscar|volver|leer m[aá]s|leer menos|ocultar aviso|mostrar aviso|agregar comentario|identificador)$/i.test(low)) return true;
    if (/(?:publicar aviso|valu[aá] tu propiedad|derechos reservados|copyright|openstreetmap|t[eé]rminos y condiciones|pol[ií]tica de privacidad|ocultar aviso|mostrar aviso|agregar comentario|sigue disponible|nunca te pediremos|c[oó]digos de verificaci[oó]n|desde mercado libre|celulares y smartphones|accesorios para celulares|componentes de pc|tablets y accesorios|videojuegos|para playstation|para nintendo|drones y accesorios|servicios inmobiliarios|cci mat|te brindamos|expresados|corroborados|contractual)/i.test(low)) return true;
    return false;
  }

  function classifySpecLine(line) {
    const low = String(line || '').toLowerCase();
    if (/(?:m²|m2|superficie|\bsup\.?\b|\bfrente\b|\bfondo\b|\blargo\b|\bancho\b|medidas?\s+de(?:l)?\s+(?:terreno|lote)|dimensiones|hect[aá]rea|\b\d+(?:[.,]\d+)?\s*(?:m|mts?)?\s*[x×]\s*\d+(?:[.,]\d+)?)/i.test(low)) {
      return 'surface';
    }
    if (/^(?:cantidad\s+de\s+pisos|pisos\s+del\s+edificio|plantas|luminosidad|agua\s+caliente|calefacci[oó]n|tipo\s+de\s+edificaci[oó]n|ascensores(?:\s+principales|\s+de\s+servicio)?|acepta\s+mascotas|mascotas|propiedad\s+ocupada|ocupada|disposici[oó]n|orientaci[oó]n|estado(?:\s+de\s+la\s+propiedad|\s+del\s+inmueble|\s+general)?|antig[uü]edad|apto\s+(?:para\s+)?cr[eé]dito|acepta\s+permuta|permuta)\s*[:\-]/i.test(low)) {
      return 'feature';
    }
    if (/(?:agua\s+corriente|agua\s+potable|agua\s+caliente|gas\s+natural|gas\s+envasado|^gas$|luz|electricidad|energ[ií]a\s+el[eé]ctrica|cloaca|desag[uü]e|pavimento|asfalto|internet|wi-?fi|fibra\s+[oó]ptica|cable|videocable|tel[eé]fono|calefacci[oó]n|caldera|losa\s+radiante|radiadores|termotanque|calef[oó]n|aire\s+acondicionado|split|extractor\s+de?\s*aire|seguridad|vigilancia|c[aá]maras|control\s+de\s+acceso|porter[ií]a|encargado|port[oó]n\s+autom[aá]tico|grupo\s+electr[oó]geno|ascensor|pileta|piscina|parrilla|parrillero|quincho|sol[aá]rium|gimnasio|\bsum\b|sal[oó]n\s+de\s+usos\s+m[uú]ltiples|sauna|jacuzzi|hidromasaje|laundry|coworking|bicicletero|lavadero|baulera|balc[oó]n|patio|jard[ií]n|parque|terraza|galer[ií]a|deck|fog[oó]n|vestidor|placard|aberturas\s+dvh|vidrio\s+doble|alarma|cerco\s+el[eé]ctrico|riego|cocina\s+equipada|vivienda\s+multifamiliar)/i.test(low) && !/:\s*no$/i.test(low)) {
      return 'service';
    }
    return 'feature';
  }

  function findFirstRealPrice(selectors) {
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const n of nodes) {
        if (isInsideRecommendedSection(n)) continue;
        const txt = cleanText(n.textContent);
        if (!txt || txt.length > 60) continue;
        const parsed = parsePriceNumbers(txt);
        if (parsed.price_usd > 0 || parsed.price_ars > 0) return txt;
      }
    }
    return '';
  }

  function collectUniversalSpecs() {
    const surfaces = [];
    const features = [];
    const services = [];
    const seen = new Set();
    let neighborhood = '';
    let acceptsSwap = null;
    let aptCredit = null;
    let condition = '';
    let antiquity = '';
    let disposition = '';
    let orientation = '';

    const addItem = (raw) => {
      let txt = cleanText(raw);
      if (isJunkSpecText(txt)) return;
      const low = txt.toLowerCase();

      // Descartar encabezados de sección, impuestos municipales y etiquetas sin valor
      if (/^(?:sup\.?\s*(?:total|cubierta|semicubierta|descubierta|del?\s*terreno)|superficie\s*(?:total|cubierta|terreno)|ancho\s+del\s+terreno|largo\s+del\s+terreno|medidas?\s+de(?:l)?\s+terreno|identificador|rentas\s+municipales|impuestos\s+municipales|tasa\s+municipal|impuestos|tgi|api|servicios\s+del\s+edificio|caracter[ií]sticas\s+del\s+edificio|caracter[ií]sticas\s+de\s+la\s+propiedad|caracter[ií]sticas\s+generales|datos\s+del\s+edificio|informaci[oó]n\s+del\s+edificio|datos\s+b[aá]sicos|instalaciones|servicios|amenities|comodidades|adicionales|otros\s+datos|generales)\s*:?$/i.test(low)) {
        return;
      }

      const nbM = txt.match(/^(?:barrio|zona|subzona)\s*[:\-]\s*(.+)$/i);
      if (nbM && !neighborhood && nbM[1].trim().length >= 3 && !isJunkSpecText(nbM[1])) {
        neighborhood = nbM[1].trim();
      }
      if (/^(?:acepta\s+|apto\s+)?permuta\s*[:\-]\s*(s[ií]|no)\b/i.test(low)) {
        acceptsSwap = /[:\-]\s*s[ií]\b/i.test(low);
      }
      if (/^(?:apto\s+(?:para\s+)?)?cr[eé]dito(?:\s+hipotecario)?\s*[:\-]\s*(s[ií]|no)\b/i.test(low)) {
        aptCredit = /[:\-]\s*s[ií]\b/i.test(low);
      }
      const condM = txt.match(/^estado(?:\s+de\s+la\s+propiedad|\s+del\s+inmueble|\s+general)?\s*[:\-]\s*(.+)$/i);
      if (condM && !condition) condition = condM[1].trim();
      const antM = txt.match(/^antig[uü]edad\s*[:\-]\s*(.+)$/i);
      if (antM && !antiquity) antiquity = antM[1].trim();
      const dispM = txt.match(/^disposici[oó]n\s*[:\-]\s*(.+)$/i);
      if (dispM && !disposition) disposition = dispM[1].trim();
      const oriM = txt.match(/^orientaci[oó]n\s*[:\-]\s*(.+)$/i);
      if (oriM && !orientation) orientation = oriM[1].trim();

      const kind = classifySpecLine(txt);
      if (kind === 'service') {
        txt = txt.replace(/^(?:instalaciones|servicios(?:\s+del\s+edificio)?|amenities|comodidades|adicionales)\s*[:\-]\s*/i, '').trim();
        if (!txt || isJunkSpecText(txt)) return;
      }
      const dedupeKey = txt.toLowerCase();
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      if (kind === 'surface') surfaces.push(txt);
      else if (kind === 'service') services.push(txt);
      else features.push(txt);
    };

    const extractFromContainer = (box) => {
      if (!box || isInsideChromeOrRecommended(box)) return;
      box.querySelectorAll('li, [class*="item"], [class*="row"], [class*="col"], [class*="spec"], [class*="attr"], [class*="chip"], p').forEach((item) => {
        if (isInsideChromeOrRecommended(item)) return;
        const textChildren = Array.from(item.children).filter((ch) => !/^(?:svg|i|img)$/i.test(ch.tagName) && cleanText(ch.textContent));
        if (textChildren.length === 2) {
          const k = cleanText(textChildren[0].textContent).replace(/:$/, '');
          const v = cleanText(textChildren[1].textContent);
          if (k && v && k.length <= 42 && v.length <= 55 && k.toLowerCase() !== v.toLowerCase() && !k.includes(':') && !v.includes(':')) {
            if (/^identificador$/i.test(k)) return;
            addItem(k + ': ' + v);
            return;
          }
        }
        if (item.tagName === 'LI' || item.children.length === 0) {
          const txt = cleanText(item.textContent);
          if (txt.length >= 2 && txt.length <= 95) addItem(txt);
        }
      });
    };

    // 1. Tablas y listas de definición (tr th/td, dl dt/dd) — 100% genérico para Adinco, ML, Tokko, Propia, etc.
    document.querySelectorAll('table tr').forEach((tr) => {
      if (isInsideChromeOrRecommended(tr)) return;
      const cells = Array.from(tr.querySelectorAll('th, td')).map((c) => cleanText(c.textContent)).filter(Boolean);
      if (cells.length === 2 && cells[0].length <= 45 && cells[1].length <= 60) {
        if (/^identificador$/i.test(cells[0].replace(/:$/, ''))) return;
        addItem(cells[0].replace(/:$/, '') + ': ' + cells[1]);
      }
    });
    document.querySelectorAll('dl').forEach((dl) => {
      if (isInsideChromeOrRecommended(dl)) return;
      const dts = dl.querySelectorAll('dt');
      const dds = dl.querySelectorAll('dd');
      for (let i = 0; i < Math.min(dts.length, dds.length); i++) {
        const k = cleanText(dts[i].textContent).replace(/:$/, '');
        const v = cleanText(dds[i].textContent);
        if (k && v && !/^identificador$/i.test(k)) addItem(k + ': ' + v);
      }
    });

    // 2. Recolector anclado por títulos de sección (genérico para Adinco, inmobiliarias, Propia, Tokko, etc.)
    const headingSpecRe = /^(?:caracter[ií]sticas(?:\s+generales|\s+principales|\s+del\s+inmueble)?|superficies(?:\s+y\s+medidas)?|medidas(?:\s+del\s+terreno)?|servicios|instalaciones|adicionales|comodidades|amenities|detalles|datos\s+b[aá]sicos|informaci[oó]n\s+adicional|generales|ficha\s+t[eé]cnica|ambientes)$/i;
    document.querySelectorAll('h2, h3, h4, h5, strong').forEach((hd) => {
      if (isInsideChromeOrRecommended(hd)) return;
      const ht = cleanText(hd.textContent).replace(/:$/, '');
      if (!headingSpecRe.test(ht)) return;
      const sec = hd.closest('section, [class*="section"], [class*="card"], [class*="block"], [class*="panel"]') || hd.parentElement;
      if (sec && sec !== document.body && (sec.innerText || '').length < 6000) {
        extractFromContainer(sec);
      } else if (hd.nextElementSibling) {
        extractFromContainer(hd.nextElementSibling);
      }
    });

    // 3. Contenedores semánticos de características, detalles, superficies, medidas, servicios y amenities
    const specContainers = document.querySelectorAll(
      '[class*="feature"], [class*="caracteristica"], [class*="spec"], [class*="superficie"], [class*="medida"], [class*="amenity"], [class*="service"], [class*="servicio"], [data-qa*="FEATURE"], [data-qa*="DETAIL"], [id*="feature"], [id*="caracteristica"], [id*="superficie"]'
    );
    specContainers.forEach(extractFromContainer);

    return { surfaces, features, services, neighborhood, acceptsSwap, aptCredit, condition, antiquity, disposition, orientation };
  }

  function extractNeighborhoodFromAddressParts(addrRaw, crumbs) {
    const parts = String(addrRaw || '').split(',').map((s) => s.trim()).filter(Boolean);
    const cityRe = /^(?:rosario|santa fe|argentina|funes|rold[aá]n|p[eé]rez|granadero baigorria|baigorria|villa gobernador g[aá]lvez|san lorenzo|arroyo seco|pueblo esther|ibarlucea|casilda|buenos aires|capital federal|caba|c[oó]rdoba|mendoza)$/i;
    let address = parts[0] || '';
    let neighborhood = '';
    let location = parts.slice(1).join(', ');
    if (parts.length >= 3) {
      const mid = parts[1];
      if (mid && !cityRe.test(mid) && !/\b\d{2,5}\b/.test(mid)) {
        neighborhood = mid;
        location = parts.slice(2).join(', ');
      }
    } else if (parts.length === 2 && !cityRe.test(parts[0]) && !/\b\d{2,5}\b/.test(parts[0]) && cityRe.test(parts[1])) {
      neighborhood = parts[0];
    }
    if (!neighborhood && Array.isArray(crumbs) && crumbs.length) {
      for (let i = crumbs.length - 1; i >= 0; i--) {
        const c = crumbs[i];
        if (c && c.length >= 3 && c.length <= 36 && !cityRe.test(c) && !/\b\d{2,5}\b/.test(c)) {
          neighborhood = c;
          break;
        }
      }
    }
    return { address, neighborhood, location };
  }

  function extractZonaProp(ldList) {
    const title = cleanText((document.querySelector('h1') || {}).textContent)
      || cleanText((document.querySelector('meta[property="og:title"]') || {}).content);
    const priceRaw = findFirstRealPrice(['[data-qa="POSTING_CARD_PRICE"]', '.price-value', '.price-items']);
    const addrRaw = cleanText(
      (document.querySelector('.section-location-property h4, [data-qa="POSTING_CARD_LOCATION"], .title-location') || {}).textContent
    );
    const crumbs = Array.from(document.querySelectorAll('nav[aria-label*="breadcrumb"] a, [class*="breadcrumb"] a, ul[class*="Breadcrumb"] li'))
      .map((el) => cleanText(el.textContent))
      .filter((t) => t && !/^(?:inicio|home|propiedades|inmuebles|venta|alquiler|casas?|departamentos?|terrenos?|lotes?|ph|locales?)$/i.test(t));
    const parsedAddr = extractNeighborhoodFromAddressParts(addrRaw, crumbs);

    // Extraer descripción completa preservando saltos de línea (sin colapsar ni truncar)
    let desc = '';
    const descSels = [
      '#longDescription',
      '[data-qa="POSTING_DESCRIPTION"]',
      '.section-description--content',
      '[class*="description-module"]',
      '[id*="longDescription"]'
    ];
    for (const sel of descSels) {
      const el = document.querySelector(sel);
      if (el) {
        const txt = cleanMultilineText(el.innerText || el.textContent);
        if (txt.length > desc.length) desc = txt;
      }
    }
    try {
      const pre = window.__PRELOADED_STATE__;
      if (pre && typeof pre === 'object') {
        const rawJson = JSON.stringify(pre);
        const m = rawJson.match(/"description"\s*:\s*"((?:\\.|[^"\\]){40,12000})"/);
        if (m && m[1]) {
          const decoded = cleanMultilineText(JSON.parse('"' + m[1] + '"').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '));
          if (decoded.length > desc.length) desc = decoded;
        }
      }
    } catch (_) {}

    const oriAbbrMap = { N: 'Norte', S: 'Sur', E: 'Este', O: 'Oeste', W: 'Oeste', NE: 'Noreste', NO: 'Noroeste', NW: 'Noroeste', SE: 'Sureste', SO: 'Suroeste', SW: 'Suroeste' };
    const featNodes = Array.from(document.querySelectorAll(
      '.section-icon-features li, .icon-feature, [data-qa="MAIN_FEATURES"] li, #react-general-features li, [data-qa="GENERAL_FEATURES"] li, [class*="generalFeatures"] li, [class*="section-features"] li'
    )).filter((el) => !isInsideChromeOrRecommended(el));
    const feats = featNodes.map((el) => {
      const rawT = cleanText(el.textContent);
      const up = rawT.toUpperCase();
      if (oriAbbrMap[up] && (rawT === up || /orient|compass|brujula/i.test(el.innerHTML || ''))) {
        return 'Orientación: ' + oriAbbrMap[up];
      }
      return rawT;
    }).filter((t) => !isJunkSpecText(t));
    const surfaces = feats.filter((f) => classifySpecLine(f) === 'surface').join('\n');
    const features = feats.filter((f) => classifySpecLine(f) === 'feature').join(' | ');
    const services = feats.filter((f) => classifySpecLine(f) === 'service' && f.length <= 42).join(' · ');
    const expRaw = cleanText((document.querySelector('.price-extra, [data-qa="EXPENSES"]') || {}).textContent);
    const expM = expRaw.match(/([\d.,]+)/);
    return {
      title,
      address: parsedAddr.address || addrRaw,
      location: parsedAddr.location,
      neighborhood: parsedAddr.neighborhood,
      price_raw: priceRaw,
      surfaces,
      features,
      services,
      description: desc,
      expenses_amount: expM ? (parseInt(expM[1].replace(/[^\d]/g, ''), 10) || 0) : 0,
      expenses_currency: /USD|U\$S/i.test(expRaw) ? 'USD' : 'ARS',
      ldList
    };
  }

  function extractArgenProp(ldList) {
    const title = cleanText((document.querySelector('.titlebar__title, h1') || {}).textContent);
    const addrRaw = cleanText((document.querySelector('.titlebar__address') || {}).textContent);
    const crumbs = Array.from(document.querySelectorAll('.breadcrumb a, nav[aria-label*="breadcrumb"] a'))
      .map((el) => cleanText(el.textContent))
      .filter((t) => t && !/^(?:inicio|home|propiedades|inmuebles|venta|alquiler|casas?|departamentos?|terrenos?|lotes?|argenprop)$/i.test(t));
    const parsedAddr = extractNeighborhoodFromAddressParts(addrRaw, crumbs);
    const priceRaw = findFirstRealPrice(['.titlebar__price']);
    const expRaw = cleanText((document.querySelector('.titlebar__expenses') || {}).textContent);
    const desc = cleanMultilineText((document.querySelector('.section-description--content, #section-description') || {}).innerText);
    const feats = Array.from(document.querySelectorAll('.property-main-features li, .property-features li, .property-description-features li'))
      .filter((el) => !isInsideChromeOrRecommended(el))
      .map((el) => {
        const rawT = cleanText(el.textContent);
        const map = { N: 'Norte', S: 'Sur', E: 'Este', O: 'Oeste', NE: 'Noreste', NO: 'Noroeste', SE: 'Sureste', SO: 'Suroeste' };
        return map[rawT] ? ('Orientación: ' + map[rawT]) : rawT;
      })
      .filter((t) => !isJunkSpecText(t));
    const surfaces = feats.filter((f) => classifySpecLine(f) === 'surface').join('\n');
    const features = feats.filter((f) => classifySpecLine(f) === 'feature').join(' | ');
    const services = feats.filter((f) => classifySpecLine(f) === 'service').join(' · ');
    const expM = expRaw.match(/([\d.,]+)/);
    return {
      title,
      address: parsedAddr.address || addrRaw,
      location: parsedAddr.location,
      neighborhood: parsedAddr.neighborhood,
      price_raw: priceRaw,
      surfaces,
      features,
      services,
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

    const mlBadAddrRe = /(?:desde mercado libre|pin o c[oó]digos|contrase[nñ]as|verificaci[oó]n|nunca te pediremos|mercado pago|whatsapp|sms o email)/i;
    const locCandidates = Array.from(document.querySelectorAll(
      '.ui-vip-location__subtitle p, #location .ui-pdp-media__title, [id*="location"] .ui-pdp-media__title, .ui-vip-location__subtitle'
    ))
      .map((el) => cleanText(el.textContent))
      .filter((t) => t && t.length >= 4 && t.length <= 120 && !mlBadAddrRe.test(t));
    let addrRaw = locCandidates[0] || '';

    const crumbs = Array.from(document.querySelectorAll('.andes-breadcrumb__item a, nav[aria-label*="breadcrumb"] a'))
      .map((el) => cleanText(el.textContent))
      .filter((t) => t && !/^(?:inmuebles|casas|departamentos|terrenos|venta|alquiler|propiedades)$/i.test(t) && !mlBadAddrRe.test(t));
    const desc = cleanMultilineText((document.querySelector('.ui-pdp-description__content') || {}).innerText);
    if (!addrRaw && desc) {
      const mUb = desc.match(/ubicaci[oó]n\s*:\s*\n?([^\n]{4,80})/i);
      if (mUb && !mlBadAddrRe.test(mUb[1])) addrRaw = cleanText(mUb[1]);
    }
    const parsedAddr = extractNeighborhoodFromAddressParts(addrRaw, crumbs);

    const specs = [];
    document.querySelectorAll('.ui-pdp-specs__table tr, .andes-table__row').forEach((tr) => {
      if (isInsideChromeOrRecommended(tr)) return;
      const k = cleanText((tr.querySelector('th') || {}).textContent);
      const v = cleanText((tr.querySelector('td') || {}).textContent);
      if (k && v && !isJunkSpecText(k + ': ' + v)) specs.push(k + ': ' + v);
    });
    const surfaces = specs.filter((s) => classifySpecLine(s) === 'surface').join('\n');
    const features = specs.filter((s) => classifySpecLine(s) === 'feature').join(' | ');
    const services = specs.filter((s) => classifySpecLine(s) === 'service').join(' · ');
    return {
      title,
      address: parsedAddr.address || addrRaw,
      location: parsedAddr.location,
      neighborhood: parsedAddr.neighborhood,
      price_raw: priceRaw,
      surfaces,
      features,
      services,
      description: desc,
      expenses_amount: 0,
      expenses_currency: 'ARS',
      ldList
    };
  }

  function extractPropia(ldList) {
    const title = cleanText((document.querySelector('h1') || {}).textContent)
      || cleanText((document.querySelector('meta[property="og:title"]') || {}).content);
    const addrRaw = cleanText((document.querySelector('[class*="address"], [class*="ubicacion"], .location, h2') || {}).textContent);
    const parsedAddr = extractNeighborhoodFromAddressParts(addrRaw, []);
    const priceRaw = findFirstRealPrice(['[itemprop="price"]', '[class*="price"]', '[class*="precio"]', '[class*="valor"]', 'h2', 'h3']);
    const desc = cleanMultilineText((document.querySelector('[class*="description"], [class*="descripcion"], article p') || {}).innerText);
    const feats = [];
    document.querySelectorAll('[class*="feature"] li, [class*="caracteristica"] li, .amenities li').forEach((el) => {
      if (isInsideChromeOrRecommended(el)) return;
      const kids = Array.from(el.children).filter((c) => cleanText(c.textContent));
      if (kids.length === 2) {
        const k = cleanText(kids[0].textContent).replace(/:$/, '');
        const v = cleanText(kids[1].textContent);
        if (k && v && !/^identificador$/i.test(k)) {
          feats.push(k + ': ' + v);
          return;
        }
      }
      const txt = cleanText(el.textContent);
      if (!isJunkSpecText(txt)) feats.push(txt);
    });
    const surfaces = feats.filter((f) => classifySpecLine(f) === 'surface').join('\n');
    const features = feats.filter((f) => classifySpecLine(f) === 'feature').join(' | ');
    const services = feats.filter((f) => classifySpecLine(f) === 'service').join(' · ');
    return {
      title,
      address: parsedAddr.address || addrRaw,
      location: parsedAddr.location,
      neighborhood: parsedAddr.neighborhood,
      price_raw: priceRaw,
      surfaces,
      features,
      services,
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

    const priceRaw = findFirstRealPrice(['[itemprop="price"]', '[class*="price"]', '[class*="precio"]', '[class*="valor"]', '[data-qa*="PRICE"]'])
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

    const parsedAddr = extractNeighborhoodFromAddressParts(addrRaw, crumbs);
    const address = parsedAddr.address;
    let neighborhood = parsedAddr.neighborhood;
    let location = parsedAddr.location;
    const nbNode = document.querySelector('[class*="barrio"], [class*="neighborhood"], [class*="zona"]');
    if (nbNode) {
      const nbTxt = cleanText(nbNode.textContent).replace(/^(?:barrio|zona)\s*[:\-]\s*/i, '').trim();
      if (nbTxt && nbTxt.length >= 3 && nbTxt.length <= 36 && !isJunkSpecText(nbTxt)) neighborhood = nbTxt;
    }
    if (!location && crumbs.length) {
      const uniqueCrumbs = crumbs.filter((c, i, a) => a.indexOf(c) === i).slice(-2);
      location = uniqueCrumbs.join(', ');
    }

    // Buscar descripción enfocada (evitar contenedores gigantes de página completa que mezclen "Contactar" + "Ver mapa" + "Sup. total:")
    const isWholePageBlob = (t) => /(?:contactar[\s\S]{0,120}ver mapa|sup\.\s*total\s*:[\s\S]{0,160}antig[uü]edad\s*:)/i.test(t);
    const focusedDescNodes = Array.from(document.querySelectorAll(
      '[itemprop="description"], [id*="descrip"], [class*="descrip"], [class*="observaciones"]'
    )).filter((el) => !isInsideChromeOrRecommended(el));
    let descCands = focusedDescNodes
      .map((el) => cleanMultilineText(el.innerText || el.textContent))
      .filter((t) => t && t.length > 40 && t.length < 10000 && !isWholePageBlob(t))
      .sort((a, b) => b.length - a.length);
    if (!descCands.length) {
      // Buscar por título "Descripción" en el DOM (común en Adinco y webs inmobiliarias)
      document.querySelectorAll('h2, h3, h4, h5').forEach((hd) => {
        if (/^descripci[oó]n$/i.test(cleanText(hd.textContent))) {
          const box = hd.nextElementSibling || hd.parentElement;
          if (box) {
            const t = cleanMultilineText(box.innerText || box.textContent);
            if (t.length > 40 && t.length < 10000 && !isWholePageBlob(t)) descCands.push(t);
          }
        }
      });
    }
    const ogDesc = cleanMultilineText((document.querySelector('meta[property="og:description"]') || {}).content);
    const desc = descCands[0] || ogDesc || '';

    const expMatch = (document.body ? document.body.innerText : '').match(/expensas[:\s]*(?:U\$[DS]|USD|\$|ARS)?\s*([\d.,]+)/i);
    const expRaw = expMatch ? expMatch[0] : '';
    const expNum = expMatch ? (parseInt(expMatch[1].replace(/[^\d]/g, ''), 10) || 0) : 0;

    return {
      title,
      address,
      location,
      neighborhood,
      price_raw: priceRaw,
      surfaces: '',
      features: '',
      services: '',
      description: desc,
      expenses_amount: expNum,
      expenses_currency: /USD|U\$[DS]/i.test(expRaw) ? 'USD' : 'ARS',
      ldList
    };
  }

  function mergeUniqueLines(baseStr, extraArr, sep) {
    const out = [];
    const seen = new Set();
    const pushOne = (s) => {
      const t = cleanText(s);
      if (!t) return;
      const k = t.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(t);
      }
    };
    String(baseStr || '').split(/\n|\|/).forEach(pushOne);
    (extraArr || []).forEach(pushOne);
    return out.join(sep);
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

    // Recolección universal NO hardcodeada de tablas, listas, dl/dt/dd y tarjetas label/value
    const uni = collectUniversalSpecs();
    res.surfaces = mergeUniqueLines(res.surfaces, uni.surfaces, '\n');
    res.features = mergeUniqueLines(res.features, uni.features, ' | ');
    res.services = mergeUniqueLines(res.services, uni.services, ' · ');
    if (!res.neighborhood && uni.neighborhood) res.neighborhood = uni.neighborhood;
    let acceptsSwap = uni.acceptsSwap;
    let aptCredit = uni.aptCredit;
    const scrapedCondition = uni.condition || '';
    const scrapedAntiquity = uni.antiquity || '';
    const scrapedDisposition = uni.disposition || '';
    const scrapedOrientation = uni.orientation || '';

    // Enriquecimiento universal desde __NEXT_DATA__ (Adinco público y portales Next.js) — FUSIONANDO sin descartar
    if (nextProp) {
      if (typeof nextProp.title === 'string' && nextProp.title.trim().length > 4) {
        res.title = cleanText(nextProp.title);
      }
      if (typeof nextProp.description === 'string' && nextProp.description.trim().length > 25) {
        const nextDesc = cleanMultilineText(nextProp.description.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '));
        if (!res.description || nextDesc.length > res.description.length) {
          res.description = nextDesc;
        }
      }
      if (nextProp.address && typeof nextProp.address === 'object') {
        const st = cleanText([nextProp.address.street, nextProp.address.number].filter(Boolean).join(' '));
        if (st) res.address = st;
        const nb = nextProp.address.neighborhood || nextProp.address.sublocality || nextProp.address.zone;
        if (nb) res.neighborhood = cleanText(typeof nb === 'object' ? (nb.name || nb.label) : nb);
        const locParts = [
          typeof nextProp.address.city === 'object' ? nextProp.address.city.name : (nextProp.address.city || nextProp.address.locality),
          typeof nextProp.address.province === 'object' ? nextProp.address.province.name : (nextProp.address.province || nextProp.address.state)
        ].filter(Boolean);
        if (locParts.length && !res.location) res.location = locParts.join(', ');
      }
      if (!res.price_raw && nextProp.price) {
        const cur = nextProp.currency || (nextProp.currencyId === 2 ? 'USD' : 'USD');
        res.price_raw = cur + ' ' + nextProp.price;
      }
      const nextFeats = [];
      if (nextProp.bedrooms) nextFeats.push('Dormitorios: ' + nextProp.bedrooms);
      if (nextProp.bathrooms) nextFeats.push('Baños: ' + nextProp.bathrooms);
      if (nextProp.toilettes) nextFeats.push('Toilettes: ' + nextProp.toilettes);
      if (nextProp.garages) nextFeats.push('Cocheras: ' + nextProp.garages);
      if (nextProp.rooms) nextFeats.push('Ambientes: ' + nextProp.rooms);
      if (nextProp.floors) nextFeats.push('Plantas: ' + nextProp.floors);
      if (nextProp.age || nextProp.antiquity) nextFeats.push('Antigüedad: ' + (nextProp.age || nextProp.antiquity));
      if (nextProp.orientation) nextFeats.push('Orientación: ' + nextProp.orientation);
      if (nextProp.condition || nextProp.property_condition) nextFeats.push('Estado: ' + (nextProp.condition || nextProp.property_condition));
      if (nextFeats.length) res.features = mergeUniqueLines(res.features, nextFeats, ' | ');

      const nextSurfs = [];
      const addSurf = (lbl, val, unit) => {
        if (val != null && String(val).trim() && Number(String(val).replace(',', '.')) > 0) {
          nextSurfs.push(lbl + ': ' + String(val).trim() + ' ' + unit);
        }
      };
      addSurf('Sup. total', nextProp.total_surface || nextProp.totalSurface || nextProp.surface, 'm²');
      addSurf('Sup. cubierta', nextProp.covered_surface || nextProp.coveredSurface || nextProp.roofed_surface, 'm²');
      addSurf('Sup. semicubierta', nextProp.semicovered_surface || nextProp.semicoveredSurface, 'm²');
      addSurf('Sup. descubierta', nextProp.uncovered_surface || nextProp.uncoveredSurface, 'm²');
      addSurf('Sup. terreno', nextProp.land_surface || nextProp.landSurface || nextProp.lot_surface || nextProp.lotSurface, 'm²');
      addSurf('Frente / Ancho', nextProp.front_measure || nextProp.frontMeasure || nextProp.width || nextProp.ancho || nextProp.frente, 'm');
      addSurf('Fondo / Largo', nextProp.depth_measure || nextProp.depthMeasure || nextProp.length || nextProp.largo || nextProp.fondo, 'm');
      if (typeof nextProp.measures === 'string' && nextProp.measures.trim()) nextSurfs.push('Medidas del terreno: ' + nextProp.measures.trim());
      if (nextSurfs.length) res.surfaces = mergeUniqueLines(res.surfaces, nextSurfs, '\n');

      // Recorrer atributos genéricos / características / tags dentro de __NEXT_DATA__
      const dynArrays = [nextProp.characteristics, nextProp.features, nextProp.attributes, nextProp.tags, nextProp.amenities, nextProp.details].filter(Array.isArray);
      const dynSurfs = [];
      const dynFeats = [];
      const dynSrvs = [];
      dynArrays.forEach((arr) => {
        arr.forEach((it) => {
          if (typeof it === 'string') {
            const k = classifySpecLine(it);
            if (k === 'surface') dynSurfs.push(it);
            else if (k === 'service') dynSrvs.push(it);
            else dynFeats.push(it);
          } else if (it && typeof it === 'object') {
            const name = cleanText(it.name || it.label || it.title || it.key || '');
            const val = it.value != null ? cleanText(String(it.value)) : '';
            const txt = (name && val && val !== 'true') ? (name + ': ' + val) : name;
            if (!txt || val === 'false') return;
            const k = classifySpecLine(txt);
            if (k === 'surface') dynSurfs.push(txt);
            else if (k === 'service') dynSrvs.push(txt);
            else dynFeats.push(txt);
          }
        });
      });
      if (dynSurfs.length) res.surfaces = mergeUniqueLines(res.surfaces, dynSurfs, '\n');
      if (dynFeats.length) res.features = mergeUniqueLines(res.features, dynFeats, ' | ');
      if (dynSrvs.length) res.services = mergeUniqueLines(res.services, dynSrvs, ' · ');

      const srvArr = Array.isArray(nextProp.services) ? nextProp.services : [];
      const srvNames = srvArr.map((s) => (typeof s === 'string' ? s : (s && (s.name || s.label)))).filter(Boolean);
      if (srvNames.length) res.services = mergeUniqueLines(res.services, srvNames, ' · ');

      if (typeof nextProp.accepts_swap === 'boolean') acceptsSwap = nextProp.accepts_swap;
      else if (typeof nextProp.swap === 'boolean') acceptsSwap = nextProp.swap;
      else if (typeof nextProp.permuta === 'boolean') acceptsSwap = nextProp.permuta;
      if (typeof nextProp.credit === 'boolean') aptCredit = nextProp.credit;
      else if (typeof nextProp.apt_credit === 'boolean') aptCredit = nextProp.apt_credit;
    }

    let lat = null, lng = null;
    let agentParts = [];
    const isValidArgCoord = (la, lo) => Number.isFinite(la) && Number.isFinite(lo) && la <= -20 && la >= -57 && lo <= -52 && lo >= -75;
    const setCoordsIfValid = (la, lo) => {
      if (lat !== null && lng !== null) return;
      const fla = parseFloat(la), flo = parseFloat(lo);
      if (isValidArgCoord(fla, flo)) { lat = fla; lng = flo; }
    };

    if (nextProp) {
      setCoordsIfValid(nextProp.latitude || nextProp.lat, nextProp.longitude || nextProp.lng || nextProp.lon);
      if (nextProp.geo) setCoordsIfValid(nextProp.geo.latitude || nextProp.geo.lat, nextProp.geo.longitude || nextProp.geo.lng);
      if (nextProp.location && typeof nextProp.location === 'object') {
        setCoordsIfValid(nextProp.location.latitude || nextProp.location.lat, nextProp.location.longitude || nextProp.location.lng);
      }
      if (nextProp.map && typeof nextProp.map === 'object') {
        setCoordsIfValid(nextProp.map.latitude || nextProp.map.lat, nextProp.map.longitude || nextProp.map.lng);
      }
      const agObj = nextProp.agency || nextProp.broker || nextProp.publisher || nextProp.seller || nextProp.branch;
      if (typeof agObj === 'string' && agObj.trim()) agentParts.push(cleanText(agObj));
      else if (agObj && typeof agObj === 'object') {
        if (agObj.name || agObj.title) agentParts.push(cleanText(agObj.name || agObj.title));
        if (agObj.whatsapp || agObj.phone || agObj.telephone) agentParts.push(cleanText(agObj.whatsapp || agObj.phone || agObj.telephone));
      }
    }

    for (const ld of ldList) {
      if (typeof ld.description === 'string' && ld.description.length > 40) {
        const ldDesc = cleanMultilineText(ld.description);
        if (!res.description || ldDesc.length > res.description.length) {
          res.description = ldDesc;
        }
      }
      if (ld.address) {
        if (!res.address) {
          if (typeof ld.address === 'string') res.address = cleanText(ld.address);
          else if (ld.address.streetAddress) res.address = cleanText(ld.address.streetAddress);
        }
        if (!res.neighborhood && ld.address.addressLocality && ld.address.addressRegion) {
          const candNb = cleanText(ld.address.addressLocality);
          if (candNb && !/^(?:rosario|santa fe|argentina|buenos aires)$/i.test(candNb)) {
            res.neighborhood = candNb;
          }
        }
        if (!res.location && ld.address.addressLocality) {
          res.location = [ld.address.addressLocality, ld.address.addressRegion].filter(Boolean).join(', ');
        }
      }
      if (ld.floorSize && ld.floorSize.value) {
        res.surfaces = mergeUniqueLines(res.surfaces, ['Sup. total: ' + ld.floorSize.value + ' m²'], '\n');
      }
      if (!res.price_raw && ld.offers && ld.offers.price) {
        res.price_raw = (ld.offers.priceCurrency || 'USD') + ' ' + ld.offers.price;
      }
      if (ld.geo && ld.geo.latitude && ld.geo.longitude) {
        setCoordsIfValid(ld.geo.latitude, ld.geo.longitude);
      }
      const ldSeller = ld.seller || ld.provider || ld.author || (ld.offers && ld.offers.seller);
      if (ldSeller && typeof ldSeller === 'object') {
        if (ldSeller.name) agentParts.push(cleanText(ldSeller.name));
        if (ldSeller.telephone) agentParts.push(cleanText(ldSeller.telephone));
      }
    }

    // Rescate universal de coordenadas desde atributos DOM, iframes/enlaces de Google Maps / OSM y scripts
    if (lat === null || lng === null) {
      document.querySelectorAll('[data-lat][data-lng], [data-latitude][data-longitude], [data-lat][data-lon]').forEach((el) => {
        if (lat !== null) return;
        setCoordsIfValid(
          el.getAttribute('data-lat') || el.getAttribute('data-latitude'),
          el.getAttribute('data-lng') || el.getAttribute('data-longitude') || el.getAttribute('data-lon')
        );
      });
    }
    if (lat === null || lng === null) {
      const mapNodes = document.querySelectorAll('iframe[src*="map"], a[href*="google.com/maps"], a[href*="maps.google"], a[href*="openstreetmap.org"]');
      mapNodes.forEach((el) => {
        if (lat !== null) return;
        const rawUrl = el.getAttribute('src') || el.getAttribute('href') || '';
        let m = rawUrl.match(/(?:q=|@|ll=|center=)(-?\d{2}\.\d{3,8}),\s*(-?\d{2}\.\d{3,8})/);
        if (m) { setCoordsIfValid(m[1], m[2]); return; }
        const mlat = rawUrl.match(/mlat=(-?\d{2}\.\d{3,8})/); const mlon = rawUrl.match(/mlon=(-?\d{2}\.\d{3,8})/);
        if (mlat && mlon) setCoordsIfValid(mlat[1], mlon[1]);
      });
    }
    if (lat === null || lng === null) {
      const scNodes = document.querySelectorAll('script');
      for (const sc of scNodes) {
        const t = sc.textContent || '';
        if (t.length < 30 || t.length > 450000) continue;
        let m = t.match(/["']?lat(?:itude)?["']?\s*[:=]\s*["']?(-3\d\.\d{3,8}|-2\d\.\d{3,8}|-4\d\.\d{3,8})["']?[^\n\r]{0,80}?["']?(?:lng|lon|longitude)["']?\s*[:=]\s*["']?(-[567]\d\.\d{3,8})["']?/i);
        if (m) { setCoordsIfValid(m[1], m[2]); if (lat !== null) break; }
        m = t.match(/LatLng\s*\(\s*(-[234]\d\.\d{3,8})\s*,\s*(-[567]\d\.\d{3,8})\s*\)/);
        if (m) { setCoordsIfValid(m[1], m[2]); if (lat !== null) break; }
      }
    }

    // Rescate de contacto / inmobiliaria / WhatsApp si aún no está completo
    const waLink = document.querySelector('a[href*="wa.me/"], a[href*="whatsapp.com/send"]');
    if (waLink) {
      const href = waLink.getAttribute('href') || '';
      const pm = href.match(/(?:wa\.me\/|phone=)(\+?\d{8,15})/i);
      if (pm) agentParts.push('WhatsApp ' + pm[1]);
    }
    const telLink = document.querySelector('a[href^="tel:"]');
    if (telLink) {
      const tel = cleanText((telLink.getAttribute('href') || '').replace(/^tel:/i, ''));
      if (tel.replace(/[^\d]/g, '').length >= 7) agentParts.push(tel);
    }
    const pubNode = document.querySelector('[class*="publisher"] h2, [class*="publisher"] h3, [class*="inmobiliaria"] h2, [class*="inmobiliaria"] h3, [class*="agency"] [class*="name"], [data-qa="POSTING_PUBLISHER_NAME"]');
    if (pubNode && !isInsideRecommendedSection(pubNode)) {
      const pn = cleanText(pubNode.textContent);
      if (pn && pn.length >= 2 && pn.length <= 65) agentParts.unshift(pn);
    }
    const stripBoilerplate = (txt) => String(txt || '').replace(/consultas@consumidor\.gob\.ar/gi, '').trim();
    const agentSeen = new Set();
    const agentFinal = agentParts
      .map((x) => stripBoilerplate(x))
      .filter((x) => x && x.length >= 3 && !agentSeen.has(x.toLowerCase()) && (agentSeen.add(x.toLowerCase()), true))
      .slice(0, 3)
      .join(' · ');

    const bodyText = stripBoilerplate(cleanMultilineText((document.body && document.body.innerText) || '').slice(0, 26000));
    const parsedPrice = parsePriceNumbers(res.price_raw || res.title || bodyText.slice(0, 1500));
    const photoUrls = collectPhotoUrls(portal, ldList, nextProp);

    // Rescate universal de Expensas si el extractor del portal no las capturó
    let expensesAmount = res.expenses_amount || 0;
    let expensesCurrency = res.expenses_currency || 'ARS';
    if (!expensesAmount) {
      const expSearch = [res.features, res.surfaces, bodyText.slice(0, 4500)].join('\n');
      const em = expSearch.match(/expensas\s*[:\-]?\s*(u\$s|u\$d|usd|\$)?\s*([\d.]{3,10})/i);
      if (em) {
        const num = parseInt(em[2].replace(/\./g, ''), 10);
        if (Number.isFinite(num) && num >= 50 && num <= 50000000) {
          expensesAmount = num;
          expensesCurrency = (em[1] && /u\$|usd/i.test(em[1])) ? 'USD' : 'ARS';
        }
      }
    }

    // Rescate universal de Entre calles (sin cruzar punto, coma, salto de línea ni arrastrar Barrio/Localidad)
    let betweenStreets = '';
    const bwSrc = [res.address, res.features, res.description, bodyText.slice(0, 3000)].join('\n');
    const stTok = '(?:(?:Av|Bv|Dr|Gral|Pte|Ing|Prof|Cnel|Pres|Sta|Sto)\\.\\s*)?[A-ZÁÉÍÓÚÑ0-9][A-Za-zÁÉÍÓÚÑáéíóúñ0-9 ]{1,24}';
    const bwRe = new RegExp('(?:entre\\s+calles\\s*[:\\-]?\\s*|\\bentre\\s+)(' + stTok + '\\s+y\\s+' + stTok + ')');
    const bwm = bwSrc.match(bwRe);
    if (bwm) {
      betweenStreets = cleanText(bwm[1])
        .replace(/\s+(?:barrio|zona|rosario|santa\s+fe|funes|rold[aá]n|p[eé]rez|a\s+metros|a\s+cuadras|en\s+el|en\s+la|ubicad|cerca).*$/i, '')
        .replace(/[.,;:\-\(]+$/, '')
        .trim();
    }
    // Rescate universal de orientación abreviada (O, E, N, S, NE, NO, SE, SO) cuando aparece en íconos de ficha
    let finalScrapedOrientation = scrapedOrientation;
    if (!finalScrapedOrientation) {
      const abbrMap = { N: 'Norte', S: 'Sur', E: 'Este', O: 'Oeste', W: 'Oeste', NE: 'Noreste', NO: 'Noroeste', SE: 'Sureste', SO: 'Suroeste' };
      const oriNodes = document.querySelectorAll('.icon-feature, .section-icon-features li, [data-qa="MAIN_FEATURES"] li, [class*="orient"]');
      for (const el of oriNodes) {
        if (isInsideChromeOrRecommended(el)) continue;
        const t = cleanText(el.textContent);
        if (abbrMap[t]) { finalScrapedOrientation = abbrMap[t]; break; }
        const mOri = t.match(/^orientaci[oó]n\s*[:\-]?\s*(NE|NO|SE|SO|[NSEOW])$/i);
        if (mOri && abbrMap[mOri[1].toUpperCase()]) { finalScrapedOrientation = abbrMap[mOri[1].toUpperCase()]; break; }
      }
    }

    if (!res.location && /rosario/i.test(res.description || location.pathname)) {
      res.location = 'Rosario, Santa Fe';
    }
    const addressFinal = res.address || res.title || '';
    const out = {
      url: location.href,
      portal,
      title: res.title || document.title || '',
      address: addressFinal,
      between_streets: betweenStreets,
      location: res.location || '',
      neighborhood: res.neighborhood || '',
      price_text: parsedPrice.price_text || res.price_raw || '',
      price_usd: parsedPrice.price_usd,
      price_ars: parsedPrice.price_ars,
      expenses_amount: expensesAmount,
      expenses_currency: expensesCurrency,
      surfaces: res.surfaces || '',
      features: res.features || '',
      services: res.services || '',
      agent: agentFinal,
      description: stripBoilerplate(res.description || ''),
      raw_text: bodyText,
      lat,
      lng,
      photo_urls: photoUrls
    };
    if (typeof acceptsSwap === 'boolean') out.accepts_swap = acceptsSwap;
    if (typeof aptCredit === 'boolean') out.apt_credit = aptCredit;
    if (scrapedCondition) out.condition = scrapedCondition;
    if (scrapedAntiquity) out.antiquity = scrapedAntiquity;
    if (scrapedDisposition) out.disposition = scrapedDisposition;
    if (finalScrapedOrientation) out.orientation = finalScrapedOrientation;
    return out;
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
        .code-box { display:flex; align-items:center; gap:5px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.14); border-radius:9px; padding:3px 7px; }
        .code-box label { font-size:10.5px; color:#aeaeb2; font-weight:600; white-space:nowrap; }
        .code-box input { width:126px; background:transparent; border:none; outline:none; color:#64d2ff; font-family:ui-monospace,Consolas,monospace; font-size:11.5px; font-weight:700; text-transform:uppercase; }
        .code-box input::placeholder { color:#6e6e73; font-weight:500; }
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
        <div class="code-box" title="Código detectado automáticamente. Podés escribir el código que quieras antes de capturar.">
          <label for="hsCodeInput">Cód.:</label>
          <input id="hsCodeInput" type="text" maxlength="24" placeholder="Auto" spellcheck="false" />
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
    const codeInput = shadow.getElementById('hsCodeInput');
    const btnRescan = shadow.getElementById('btnRescan');
    const btnSkip = shadow.getElementById('btnSkip');
    const btnCapture = shadow.getElementById('btnCapture');
    const elMsg = shadow.getElementById('hsMsg');

    if (codeInput) {
      codeInput.addEventListener('input', () => {
        codeInput.dataset.userEdited = codeInput.value.trim() ? '1' : '';
      });
    }

    function suggestCodeFromUrl(urlStr, portalName) {
      const raw = String(urlStr || '').trim();
      const low = raw.toLowerCase();
      const pLow = String(portalName || '').toLowerCase();
      let pref = 'WEB';
      if (low.includes('zonaprop') || pLow.includes('zonaprop')) pref = 'ZONAPROP';
      else if (low.includes('argenprop') || pLow.includes('argenprop')) pref = 'ARGEN';
      else if (low.includes('propia') || pLow.includes('propia')) pref = 'PROPIA';
      else if (low.includes('adinco') || pLow.includes('adinco')) pref = 'ADINCO';
      else if (low.includes('mercadolibre') || pLow.includes('mercadolibre')) pref = 'ML';
      else if (low.includes('remax') || pLow.includes('remax')) pref = 'REMAX';
      else {
        try {
          const host = new URL(raw).hostname.replace(/^(?:www|m|mobile|propiedades|casa|casas|inmuebles|portal|app)\./i, '');
          const seg = (host.split('.')[0] || 'web').replace(/^inmobiliaria(?=.{3,})/i, '').replace(/[^a-z0-9]/gi, '').slice(0, 10);
          if (seg.length >= 2) pref = seg.toUpperCase();
        } catch (_) {}
      }
      const ml = raw.match(/\bMLA-?(\d{6,14})\b/i);
      if (ml) return (pref + '-' + ml[1]).slice(0, 24);
      const num = low.match(/(?:--|-|\/)(\d{4,12})(?:\.html|\/|\?|#|$)/);
      if (num) return (pref + '-' + num[1]).slice(0, 24);
      const qm = raw.match(/[?&](?:id|cod|codigo|aviso|propiedad|ref)=([a-z0-9_-]{3,16})/i);
      if (qm) return (pref + '-' + qm[1].toUpperCase()).slice(0, 24);
      const segLast = low.split('?')[0].replace(/\/+$/, '').split('/').pop() || '';
      const slugNum = segLast.match(/([a-z0-9]+-\d{2,10})$/i);
      if (slugNum) return (pref + '-' + slugNum[1].toUpperCase()).slice(0, 24);
      return '';
    }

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
      if (codeInput && !codeInput.dataset.userEdited) {
        const suggested = suggestCodeFromUrl(latestData.url, latestData.portal);
        if (suggested) codeInput.value = suggested;
      }
      setDot(dotAddr, latestData.address && latestData.address.length >= 4 ? 'ok' : 'err');
      setDot(dotPrice, (latestData.price_usd > 0 || latestData.price_ars > 0 || latestData.price_text) ? 'ok' : 'warn');
      const pCount = (latestData.photo_urls || []).length;
      cntPhotos.textContent = String(pCount);
      setDot(dotPhotos, pCount >= 3 ? 'ok' : (pCount > 0 ? 'warn' : 'err'));
      setDot(dotDesc, latestData.description && latestData.description.length >= 40 ? 'ok' : 'warn');
      if (!elMsg.dataset.userLocked) {
        if (latestData.portal === 'ZonaProp') {
          showMsg('Tip ZonaProp: tocá "Ver todas las fotos" en la publicación y luego "Re-escanear" (o Alt+R) para sumar la galería completa.', '#ffd60a');
        } else if (latestData.portal === 'ArgenProp') {
          showMsg('Tip ArgenProp: tocá "Más fotos" / la galería en la publicación y luego "Re-escanear" (o Alt+R) para sumar todas las fotos.', '#ffd60a');
        } else if (latestData.portal === 'MercadoLibre') {
          showMsg('Tip MercadoLibre: abrí "Ver más fotos" y tocá "Re-escanear" (o presioná Alt+R) para sumar la galería completa.', '#ffd60a');
        }
      }
    }

    // Mantener la barra flotante siempre por encima incluso cuando portales como MercadoLibre abren un <dialog> en Top-Layer
    function keepHostOnTop() {
      try {
        const openDialogs = Array.from(document.querySelectorAll('dialog[open]'));
        const topDialog = openDialogs.length ? openDialogs[openDialogs.length - 1] : null;
        if (topDialog && host.parentElement !== topDialog) {
          topDialog.appendChild(host);
        } else if (!topDialog && document.body && host.parentElement !== document.body) {
          document.body.appendChild(host);
        }
        host.style.zIndex = '2147483647';
        host.style.pointerEvents = 'auto';
      } catch (_) {}
    }
    let galleryRescanTimer = null;
    let lastModalImgCount = 0;
    function onDomMutation() {
      keepHostOnTop();
      const modalCount = document.querySelectorAll('dialog[open] img, [role="dialog"] img, [class*="gallery-modal"] img, [class*="GalleryModal"] img, [class*="MultimediaModal"] img').length;
      if (modalCount !== lastModalImgCount) {
        lastModalImgCount = modalCount;
        clearTimeout(galleryRescanTimer);
        galleryRescanTimer = setTimeout(() => { try { refreshScan(); } catch (_) {} }, 450);
      }
    }
    try {
      const mo = new MutationObserver(onDomMutation);
      mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'class', 'style'] });
    } catch (_) {}
    window.addEventListener('keydown', (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && String(e.key || '').toLowerCase() === 'r') {
        e.preventDefault();
        keepHostOnTop();
        refreshScan();
        showMsg('Página re-escaneada con Alt+R (' + (latestData.photo_urls || []).length + ' fotos detectadas).', '#64d2ff');
      }
    }, true);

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
        const manualCode = (codeInput && codeInput.dataset.userEdited === '1') ? codeInput.value.trim() : '';
        const payload = Object.assign({}, latestData, { photos_base64: [], custom_code: manualCode });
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
