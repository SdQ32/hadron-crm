//! Asistente Human-in-the-Loop para Facebook Marketplace en ventana secundaria aislada (`v1.6.1-nightly.3`).
//!
//! Principio anti-bloqueo (Crítico):
//! - CERO inyección de JavaScript en el DOM de Facebook (`hadron_fb_marketplace` no lleva `initialization_script`).
//! - CERO clics/tecleo sintético ni automatización web.
//! - La barra HUD de los 5 pasos (`hadron_fb_hud`) es una mini-ventana flotante nativa de HADRON (`fb_hud.html`)
//!   totalmente separada y fuera del DOM de Facebook.
//! - `disable_drag_drop_handler()` activado en `hadron_fb_marketplace` para que el usuario pueda arrastrar y soltar
//!   fotos nativamente desde el Explorador de Windows hacia Facebook Marketplace.
//! - Destrucción completa al cerrar ambas ventanas para liberar 100% de la RAM manteniendo la sesión en disco.

use serde_json::{json, Value};
use std::sync::{Mutex, OnceLock};

pub const FB_MARKETPLACE_WINDOW_LABEL: &str = "hadron_fb_marketplace";
pub const FB_HUD_WINDOW_LABEL: &str = "hadron_fb_hud";

fn hud_payload_store() -> &'static Mutex<Option<Value>> {
    static STORE: OnceLock<Mutex<Option<Value>>> = OnceLock::new();
    STORE.get_or_init(|| Mutex::new(None))
}

pub fn set_fb_hud_payload(payload: Option<Value>) {
    if let Some(p) = payload {
        let mut guard = hud_payload_store().lock().unwrap_or_else(|e| e.into_inner());
        *guard = Some(p);
    }
}

pub fn get_fb_hud_payload() -> Value {
    let res = {
        let guard = hud_payload_store().lock().unwrap_or_else(|e| e.into_inner());
        guard.clone().unwrap_or_else(|| json!({}))
    };
    res
}

pub fn confirm_fb_login_and_go_marketplace(app: &tauri::AppHandle) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop_impl::confirm_fb_login_and_go_marketplace(app)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Ok(json!({ "status": "ok", "unsupported": true }))
    }
}

pub fn default_fb_marketplace_url() -> String {
    concat!("https", "://", "www.facebook.com/marketplace/create/item").to_string()
}

/// Valida que la URL destino pertenezca exclusivamente a Facebook (o usa la URL por defecto de creación).
pub fn sanitize_fb_marketplace_url(raw: Option<&str>) -> Result<String, String> {
    let trimmed = raw.unwrap_or("").trim();
    if trimmed.is_empty() {
        return Ok(default_fb_marketplace_url());
    }
    let parsed = tauri::Url::parse(trimmed)
        .map_err(|e| format!("URL de Facebook Marketplace inválida ({trimmed}): {e}"))?;
    if parsed.scheme() != "https" {
        return Err("Solo se permiten direcciones https de Facebook Marketplace.".into());
    }
    let host = parsed.host_str().unwrap_or("").to_lowercase();
    let is_fb_host = host == "facebook.com"
        || host == "www.facebook.com"
        || host == "m.facebook.com"
        || host == "web.facebook.com";
    if !is_fb_host {
        return Err("Esta ventana está reservada exclusivamente para Facebook Marketplace.".into());
    }
    Ok(parsed.to_string())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop_impl {
    use super::{
        sanitize_fb_marketplace_url, set_fb_hud_payload, FB_HUD_WINDOW_LABEL,
        FB_MARKETPLACE_WINDOW_LABEL,
    };
    use crate::storage::{append_structured_log, WorkspaceStorage};
    use serde_json::{json, Value};
    use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

    fn compute_layout(app: &AppHandle) -> (f64, f64, f64, f64) {
        let monitor_opt = app
            .get_webview_window("main")
            .and_then(|w| w.current_monitor().ok().flatten())
            .or_else(|| app.primary_monitor().ok().flatten());

        if let Some(mon) = monitor_opt {
            let scale = mon.scale_factor().max(1.0);
            let mon_w = mon.size().width as f64 / scale;
            let mon_h = mon.size().height as f64 / scale;
            let mon_x = mon.position().x as f64 / scale;
            let mon_y = mon.position().y as f64 / scale;

            let win_w = (mon_w * 0.56).clamp(820.0, 1120.0).min((mon_w - 40.0).max(680.0));
            let win_h = (mon_h - 156.0).clamp(560.0, 840.0).min((mon_h - 120.0).max(480.0));
            let pos_x = (mon_x + mon_w - win_w - 16.0).max(mon_x + 12.0);
            let pos_y = mon_y + 92.0;
            (win_w, win_h, pos_x, pos_y)
        } else {
            (960.0, 760.0, 140.0, 96.0)
        }
    }

    const HUD_HEIGHT: f64 = 58.0;

    fn sync_hud_to_fb_window(app: &AppHandle) {
        let (Some(fb), Some(hud)) = (
            app.get_webview_window(FB_MARKETPLACE_WINDOW_LABEL),
            app.get_webview_window(FB_HUD_WINDOW_LABEL),
        ) else {
            return;
        };
        let scale = fb.scale_factor().unwrap_or(1.0).max(1.0);
        if let (Ok(pos), Ok(size)) = (fb.outer_position(), fb.outer_size()) {
            let x = pos.x as f64 / scale;
            let y = ((pos.y as f64 / scale) - HUD_HEIGHT - 2.0).max(4.0);
            let w = (size.width as f64 / scale).max(520.0);
            let _ = hud.set_size(tauri::LogicalSize::new(w, HUD_HEIGHT));
            let _ = hud.set_position(tauri::LogicalPosition::new(x, y));
        }
    }

    fn fb_login_marker_path(app: &AppHandle) -> Option<std::path::PathBuf> {
        WorkspaceStorage::for_app(app)
            .ok()
            .map(|st| st.root.join("webview_sessions").join("facebook").join("fb_logged_in.flag"))
    }

    pub fn confirm_fb_login_and_go_marketplace(app: &AppHandle) -> Result<Value, String> {
        if let Some(marker) = fb_login_marker_path(app) {
            if let Some(parent) = marker.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let _ = std::fs::write(&marker, b"ok");
        }
        let mut cur = super::get_fb_hud_payload();
        if let Some(obj) = cur.as_object_mut() {
            obj.insert("needsLogin".into(), json!(false));
        }
        set_fb_hud_payload(Some(cur));
        let target = super::default_fb_marketplace_url();
        if let (Some(fb), Ok(parsed)) = (
            app.get_webview_window(FB_MARKETPLACE_WINDOW_LABEL),
            tauri::Url::parse(&target),
        ) {
            let _ = fb.navigate(parsed);
            let _ = fb.set_focus();
        }
        if let Some(hud) = app.get_webview_window(FB_HUD_WINDOW_LABEL) {
            let _ = hud.emit("hadron-fb-hud-refresh", json!({ "ok": true }));
        }
        Ok(json!({ "status": "ok", "url": target }))
    }

    fn open_or_update_hud(app: &AppHandle, win_w: f64, pos_x: f64, pos_y: f64) {
        let hud_y = (pos_y - HUD_HEIGHT - 2.0).max(4.0);
        if let Some(existing_hud) = app.get_webview_window(FB_HUD_WINDOW_LABEL) {
            sync_hud_to_fb_window(app);
            let _ = existing_hud.emit("hadron-fb-hud-refresh", json!({ "ok": true }));
            let _ = existing_hud.unminimize();
            let _ = existing_hud.show();
            return;
        }
        let hud_res = WebviewWindowBuilder::new(
            app,
            FB_HUD_WINDOW_LABEL,
            WebviewUrl::App("fb_hud.html".into()),
        )
        .title("HADRON · Pasos Facebook Marketplace")
        .inner_size(win_w, HUD_HEIGHT)
        .position(pos_x, hud_y)
        .always_on_top(true)
        .decorations(false)
        .resizable(false)
        .build();

        if let Ok(hud_win) = hud_res {
            let app_clone = app.clone();
            hud_win.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    if let Some(fb) = app_clone.get_webview_window(FB_MARKETPLACE_WINDOW_LABEL) {
                        let _ = fb.destroy();
                    }
                }
            });
        }
    }

    pub fn open_fb_marketplace(
        app: &AppHandle,
        url: Option<String>,
        payload: Option<Value>,
    ) -> Result<Value, String> {
        let needs_login = fb_login_marker_path(app).map(|p| !p.exists()).unwrap_or(true);
        let mut enriched = payload.unwrap_or_else(|| json!({}));
        if let Some(obj) = enriched.as_object_mut() {
            obj.insert("needsLogin".into(), json!(needs_login));
        }
        set_fb_hud_payload(Some(enriched));

        let clean_url = sanitize_fb_marketplace_url(url.as_deref())?;
        let parsed_url = tauri::Url::parse(&clean_url)
            .map_err(|e| format!("URL de Facebook Marketplace inválida: {e}"))?;
        let win_title = "HADRON · Facebook Marketplace";
        let (win_w, win_h, pos_x, pos_y) = compute_layout(app);

        // 1. Reutilizar la ventana existente y refrescar la barra HUD acoplada
        if let Some(existing) = app.get_webview_window(FB_MARKETPLACE_WINDOW_LABEL) {
            if url.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false) {
                existing
                    .navigate(parsed_url)
                    .map_err(|e| format!("No se pudo navegar en Facebook Marketplace: {e}"))?;
            }
            let _ = existing.unminimize();
            let _ = existing.show();
            let _ = existing.set_focus();
            open_or_update_hud(app, win_w, pos_x, pos_y);
            return Ok(json!({
                "status": "ok",
                "reused": true,
                "url": clean_url,
                "needs_login": needs_login
            }));
        }

        // 2. Carpeta de sesión persistente propia (cookies/login sobreviven entre reinicios)
        let st = WorkspaceStorage::for_app(app)?;
        let session_dir = st.root.join("webview_sessions").join("facebook");
        std::fs::create_dir_all(&session_dir)
            .map_err(|e| format!("No se pudo preparar la carpeta de sesión de Facebook: {e}"))?;

        // 3. Ventana nativa LIMPIA (cero JS inyectado + drag-and-drop nativo habilitado!)
        let fb_win = WebviewWindowBuilder::new(
            app,
            FB_MARKETPLACE_WINDOW_LABEL,
            WebviewUrl::External(parsed_url),
        )
        .title(win_title)
        .data_directory(session_dir)
        .disable_drag_drop_handler()
        .inner_size(win_w, win_h)
        .position(pos_x, pos_y)
        .resizable(true)
        .build()
        .map_err(|e| format!("No se pudo abrir la ventana de Facebook Marketplace: {e}"))?;

        let app_for_ev = app.clone();
        fb_win.on_window_event(move |event| match event {
            tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed => {
                if let Some(hud) = app_for_ev.get_webview_window(FB_HUD_WINDOW_LABEL) {
                    let _ = hud.destroy();
                }
                let _ = app_for_ev.emit("hadron://fb-closed", json!({ "open": false }));
            }
            tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                sync_hud_to_fb_window(&app_for_ev);
            }
            tauri::WindowEvent::Focused(true) => {
                sync_hud_to_fb_window(&app_for_ev);
                if let Some(hud) = app_for_ev.get_webview_window(FB_HUD_WINDOW_LABEL) {
                    let _ = hud.show();
                }
            }
            _ => {}
        });

        // 4. Barra HUD acoplada magnéticamente encima de Facebook (fuera del DOM de Facebook)
        open_or_update_hud(app, win_w, pos_x, pos_y);
        sync_hud_to_fb_window(app);

        append_structured_log(
            &st.log_file(),
            "OK",
            "FB_MARKETPLACE_OPEN",
            "Abrir Facebook Marketplace (drag&drop nativo + HUD flotante aislado)",
            &format!("url={clean_url}"),
        );

        Ok(json!({
            "status": "ok",
            "reused": false,
            "url": clean_url
        }))
    }

    pub fn close_fb_marketplace(app: &AppHandle) -> Value {
        let mut closed = false;
        if let Some(hud) = app.get_webview_window(FB_HUD_WINDOW_LABEL) {
            let _ = hud.destroy();
            closed = true;
        }
        if let Some(win) = app.get_webview_window(FB_MARKETPLACE_WINDOW_LABEL) {
            let _ = win.destroy();
            closed = true;
        }
        let _ = app.emit("hadron://fb-closed", json!({ "open": false }));
        json!({ "status": "ok", "closed": closed })
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
mod mobile_stub {
    use serde_json::{json, Value};

    pub fn open_fb_marketplace(
        _app: &tauri::AppHandle,
        _url: Option<String>,
        _payload: Option<Value>,
    ) -> Result<Value, String> {
        Err("La ventana secundaria de Facebook Marketplace está disponible en la versión de escritorio (Windows/macOS/Linux).".into())
    }

    pub fn close_fb_marketplace(_app: &tauri::AppHandle) -> Value {
        json!({ "status": "ok", "closed": false, "unsupported": true })
    }
}

pub fn open_fb_marketplace(
    app: &tauri::AppHandle,
    url: Option<String>,
    payload: Option<Value>,
) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop_impl::open_fb_marketplace(app, url, payload)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        mobile_stub::open_fb_marketplace(app, url, payload)
    }
}

pub fn close_fb_marketplace(app: &tauri::AppHandle) -> Value {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop_impl::close_fb_marketplace(app)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        mobile_stub::close_fb_marketplace(app)
    }
}

#[cfg(test)]
mod tests {
    use super::{default_fb_marketplace_url, sanitize_fb_marketplace_url};

    #[test]
    fn uses_default_marketplace_url_when_empty() {
        let out = sanitize_fb_marketplace_url(None).unwrap();
        assert_eq!(out, default_fb_marketplace_url());
        assert_eq!(sanitize_fb_marketplace_url(Some("   ")).unwrap(), out);
    }

    #[test]
    fn rejects_non_facebook_or_unsafe_urls() {
        assert!(sanitize_fb_marketplace_url(Some("javascript:alert(1)")).is_err());
        assert!(sanitize_fb_marketplace_url(Some(concat!("https", "://", "example.com/"))).is_err());
    }
}
