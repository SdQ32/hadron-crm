//! Comandos Tauri IPC para capturador web, CRMs externos y asistente HUD de Facebook Marketplace.

use serde_json::Value;

#[tauri::command]
pub async fn cmd_scraper_start_queue(
    app: tauri::AppHandle,
    urls: Vec<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || crate::web_scraper::start_queue(&app, urls))
        .await
        .map_err(|e| format!("Error interno al iniciar cola de captura: {e}"))?
}

#[tauri::command]
pub fn cmd_scraper_status() -> Result<Value, String> {
    Ok(crate::web_scraper::get_status())
}

#[tauri::command]
pub async fn cmd_scraper_close(app: tauri::AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || crate::web_scraper::close_scraper(&app))
        .await
        .map_err(|e| format!("Error interno al cerrar capturador: {e}"))
}

#[tauri::command]
pub async fn cmd_open_external_crm(
    app: tauri::AppHandle,
    url: String,
    title: Option<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::external_crm::open_external_crm(&app, url, title)
    })
    .await
    .map_err(|e| format!("Error interno al abrir CRM externo: {e}"))?
}

#[tauri::command]
pub async fn cmd_close_external_crm(app: tauri::AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || crate::external_crm::close_external_crm(&app))
        .await
        .map_err(|e| format!("Error interno al cerrar CRM externo: {e}"))
}

#[tauri::command]
pub async fn cmd_open_fb_marketplace(
    app: tauri::AppHandle,
    url: Option<String>,
    payload: Option<Value>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::fb_assistant::open_fb_marketplace(&app, url, payload)
    })
    .await
    .map_err(|e| format!("Error interno al abrir Facebook Marketplace: {e}"))?
}

#[tauri::command]
pub async fn cmd_close_fb_marketplace(app: tauri::AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || crate::fb_assistant::close_fb_marketplace(&app))
        .await
        .map_err(|e| format!("Error interno al cerrar Facebook Marketplace: {e}"))
}

#[tauri::command]
pub fn cmd_fb_hud_get_payload() -> Result<Value, String> {
    Ok(crate::fb_assistant::get_fb_hud_payload())
}

#[tauri::command]
pub fn cmd_fb_hud_confirm_login(app: tauri::AppHandle) -> Result<Value, String> {
    crate::fb_assistant::confirm_fb_login_and_go_marketplace(&app)
}
