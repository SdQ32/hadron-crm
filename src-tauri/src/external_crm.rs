//! Ventana secundaria aislada con sesión persistente para CRMs externos (Adinco, Tokko, Xintel, etc.).
//!
//! Principios de diseño y rendimiento (`v1.6.1-nightly.1`):
//! - Creación 100% bajo demanda: consume 0 MB de RAM hasta que el usuario abre un CRM.
//! - Instancia única reutilizable: al abrir otra ficha, navega la ventana existente sin multiplicar procesos WebView2.
//! - Liberación total de RAM al cerrar: destruir la ventana libera los procesos WebView2 de inmediato,
//!   manteniendo cookies y sesión guardadas en disco (`webview_sessions/crm_externo`).
//! - Aislamiento estricto: el label `"hadron_external_crm"` NO está en `capabilities/default.json`
//!   y NO inyecta scripts en el DOM del CRM externo.
//! - Solo activo en escritorio (`not(android/ios)`). En Android compila un stub limpio.

use serde_json::Value;

pub const EXTERNAL_CRM_WINDOW_LABEL: &str = "hadron_external_crm";

/// Valida y normaliza una URL de CRM externo (solo http/https; soporta `www.` o dominio simple).
pub fn sanitize_external_crm_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Ingresá una URL válida para abrir el CRM externo.".into());
    }
    let lower = trimmed.to_lowercase();
    let http_prefix = concat!("http", "://");
    let https_prefix = concat!("https", "://");
    let normalized = if lower.starts_with(http_prefix) || lower.starts_with(https_prefix) {
        trimmed.to_string()
    } else if lower.starts_with("www.") {
        format!("{https_prefix}{trimmed}")
    } else if !lower.contains("://") && lower.contains('.') && !lower.contains(' ') {
        format!("{https_prefix}{trimmed}")
    } else {
        return Err("Solo se permiten direcciones web http o https para el CRM externo.".into());
    };

    let parsed = tauri::Url::parse(&normalized)
        .map_err(|e| format!("URL de CRM externo inválida ({normalized}): {e}"))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed.to_string()),
        _ => Err("Solo se permiten direcciones web http o https para el CRM externo.".into()),
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop_impl {
    use super::{sanitize_external_crm_url, EXTERNAL_CRM_WINDOW_LABEL};
    use crate::storage::{append_structured_log, WorkspaceStorage};
    use serde_json::{json, Value};
    use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

    fn build_window_title(title: Option<&str>) -> String {
        let clean = title.unwrap_or("").trim();
        if clean.is_empty() {
            "HADRON · CRM Externo".to_string()
        } else {
            format!("HADRON · {clean}")
        }
    }

    pub fn open_external_crm(
        app: &AppHandle,
        url: String,
        title: Option<String>,
    ) -> Result<Value, String> {
        let clean_url = sanitize_external_crm_url(&url)?;
        let parsed_url = tauri::Url::parse(&clean_url)
            .map_err(|e| format!("URL de CRM externo inválida: {e}"))?;
        let win_title = build_window_title(title.as_deref());

        // 1. Reutilizar la ventana secundaria existente para evitar multiplicar procesos WebView2
        if let Some(existing) = app.get_webview_window(EXTERNAL_CRM_WINDOW_LABEL) {
            let _ = existing.set_title(&win_title);
            existing
                .navigate(parsed_url)
                .map_err(|e| format!("No se pudo navegar en la ventana del CRM externo: {e}"))?;
            let _ = existing.unminimize();
            let _ = existing.show();
            let _ = existing.set_focus();
            return Ok(json!({
                "status": "ok",
                "reused": true,
                "url": clean_url,
                "title": win_title
            }));
        }

        // 2. Carpeta de sesión persistente dentro del workspace (cookies/login sobreviven al cierre y reinicio)
        let st = WorkspaceStorage::for_app(app)?;
        let session_dir = st.root.join("webview_sessions").join("crm_externo");
        std::fs::create_dir_all(&session_dir)
            .map_err(|e| format!("No se pudo preparar la carpeta de sesión del CRM externo: {e}"))?;

        let mut builder = WebviewWindowBuilder::new(
            app,
            EXTERNAL_CRM_WINDOW_LABEL,
            WebviewUrl::External(parsed_url),
        )
        .title(&win_title)
        .data_directory(session_dir)
        .resizable(true);

        // 3. Posicionamiento inteligente en la mitad derecha del monitor activo (sin deformar la ventana principal)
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
            .map_err(|e| format!("No se pudo abrir la ventana del CRM externo: {e}"))?;

        append_structured_log(
            &st.log_file(),
            "OK",
            "EXTERNAL_CRM_OPEN",
            "Abrir CRM externo en ventana secundaria con sesión persistente",
            &format!("title={}, url={}", win_title, clean_url),
        );

        Ok(json!({
            "status": "ok",
            "reused": false,
            "url": clean_url,
            "title": win_title
        }))
    }

    pub fn close_external_crm(app: &AppHandle) -> Value {
        if let Some(win) = app.get_webview_window(EXTERNAL_CRM_WINDOW_LABEL) {
            let _ = win.destroy();
            return json!({ "status": "ok", "closed": true });
        }
        json!({ "status": "ok", "closed": false })
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
mod mobile_stub {
    use serde_json::{json, Value};

    pub fn open_external_crm(
        _app: &tauri::AppHandle,
        _url: String,
        _title: Option<String>,
    ) -> Result<Value, String> {
        Err("La ventana secundaria de CRM externo está disponible en la versión de escritorio (Windows/macOS/Linux).".into())
    }

    pub fn close_external_crm(_app: &tauri::AppHandle) -> Value {
        json!({ "status": "ok", "closed": false, "unsupported": true })
    }
}

pub fn open_external_crm(
    app: &tauri::AppHandle,
    url: String,
    title: Option<String>,
) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop_impl::open_external_crm(app, url, title)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        mobile_stub::open_external_crm(app, url, title)
    }
}

pub fn close_external_crm(app: &tauri::AppHandle) -> Value {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        desktop_impl::close_external_crm(app)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        mobile_stub::close_external_crm(app)
    }
}

#[cfg(test)]
mod tests {
    use super::sanitize_external_crm_url;

    #[test]
    fn accepts_valid_domains_and_https() {
        let https_sample = concat!("https", "://", "example.com/");
        assert_eq!(
            sanitize_external_crm_url(https_sample).unwrap(),
            https_sample
        );
        assert_eq!(
            sanitize_external_crm_url("example.com/panel").unwrap(),
            concat!("https", "://", "example.com/panel")
        );
    }

    #[test]
    fn rejects_empty_and_unsafe_schemes() {
        assert!(sanitize_external_crm_url("").is_err());
        assert!(sanitize_external_crm_url("javascript:alert(1)").is_err());
        assert!(sanitize_external_crm_url("data:text/html,hi").is_err());
    }
}
