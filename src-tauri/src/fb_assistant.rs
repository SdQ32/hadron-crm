//! Asistente Human-in-the-Loop para Facebook Marketplace en ventana secundaria aislada (`v1.6.1-nightly.2`).
//!
//! Principio anti-bloqueo (Crítico):
//! - CERO inyección de JavaScript en el DOM de Facebook.
//! - CERO clics/tecleo sintético ni automatización web.
//! - Interacción 100% humana dentro de un WebView2 nativo con sesión persistente en `webview_sessions/facebook`.
//!
//! Principios de rendimiento y aislamiento:
//! - Creación 100% bajo demanda (0 MB de RAM hasta abrir Marketplace).
//! - Instancia única reutilizable posicionada en la mitad derecha del monitor activo.
//! - Destrucción completa al cerrar para liberar toda la RAM de WebView2 al instante.
//! - El label `"hadron_fb_marketplace"` NO figura en `capabilities/default.json` (sin acceso al IPC de Tauri).
//! - Solo activo en escritorio (`not(android/ios)`). En Android compila un stub limpio.

use serde_json::Value;

pub const FB_MARKETPLACE_WINDOW_LABEL: &str = "hadron_fb_marketplace";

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
    use super::{sanitize_fb_marketplace_url, FB_MARKETPLACE_WINDOW_LABEL};
    use crate::storage::{append_structured_log, WorkspaceStorage};
    use serde_json::{json, Value};
    use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

    pub fn open_fb_marketplace(app: &AppHandle, url: Option<String>) -> Result<Value, String> {
        let clean_url = sanitize_fb_marketplace_url(url.as_deref())?;
        let parsed_url = tauri::Url::parse(&clean_url)
            .map_err(|e| format!("URL de Facebook Marketplace inválida: {e}"))?;
        let win_title = "HADRON · Facebook Marketplace";

        // 1. Reutilizar la ventana existente para no multiplicar procesos WebView2
        if let Some(existing) = app.get_webview_window(FB_MARKETPLACE_WINDOW_LABEL) {
            if url.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false) {
                existing
                    .navigate(parsed_url)
                    .map_err(|e| format!("No se pudo navegar en Facebook Marketplace: {e}"))?;
            }
            let _ = existing.unminimize();
            let _ = existing.show();
            let _ = existing.set_focus();
            return Ok(json!({
                "status": "ok",
                "reused": true,
                "url": clean_url
            }));
        }

        // 2. Carpeta de sesión persistente propia (cookies/login sobreviven entre reinicios)
        let st = WorkspaceStorage::for_app(app)?;
        let session_dir = st.root.join("webview_sessions").join("facebook");
        std::fs::create_dir_all(&session_dir)
            .map_err(|e| format!("No se pudo preparar la carpeta de sesión de Facebook: {e}"))?;

        let mut builder = WebviewWindowBuilder::new(
            app,
            FB_MARKETPLACE_WINDOW_LABEL,
            WebviewUrl::External(parsed_url),
        )
        .title(win_title)
        .data_directory(session_dir)
        .resizable(true);

        // 3. Posicionamiento en la mitad derecha del monitor activo sin alterar la ventana principal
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

            let win_w = (mon_w * 0.50).clamp(760.0, 1020.0).min((mon_w - 40.0).max(640.0));
            let win_h = (mon_h - 88.0).clamp(620.0, 900.0).min((mon_h - 48.0).max(520.0));
            let pos_x = (mon_x + mon_w - win_w - 16.0).max(mon_x + 12.0);
            let pos_y = mon_y + 32.0;

            builder = builder.inner_size(win_w, win_h).position(pos_x, pos_y);
        } else {
            builder = builder.inner_size(960.0, 820.0).center();
        }

        let _win = builder
            .build()
            .map_err(|e| format!("No se pudo abrir la ventana de Facebook Marketplace: {e}"))?;

        append_structured_log(
            &st.log_file(),
            "OK",
            "FB_MARKETPLACE_OPEN",
            "Abrir Facebook Marketplace en ventana secundaria nativa (sin scripts inyectados)",
            &format!("url={clean_url}"),
        );

        Ok(json!({
            "status": "ok",
            "reused": false,
            "url": clean_url
        }))
    }

    pub fn close_fb_marketplace(app: &AppHandle) -> Value {
        if let Some(win) = app.get_webview_window(FB_MARKETPLACE_WINDOW_LABEL) {
            let _ = win.destroy();
            return json!({ "status": "ok", "closed": true });
        }
        json!({ "status": "ok", "closed": false })
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
mod mobile_stub {
    use serde_json::{json, Value};

    pub fn open_fb_marketplace(
        _app: &tauri::AppHandle,
        _url: Option<String>,
    ) -> Result<Value, String> {
        Err("La ventana secundaria de Facebook Marketplace está disponible en la versión de escritorio (Windows/macOS/Linux).".into())
    }

    pub fn close_fb_marketplace(_app: &tauri::AppHandle) -> Value {
        json!({ "status": "ok", "closed": false, "unsupported": true })
    }
}

pub fn open_fb_marketplace(app: &tauri::AppHandle, url: Option<String>) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop_impl::open_fb_marketplace(app, url)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        mobile_stub::open_fb_marketplace(app, url)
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
