use crate::storage::WorkspaceStorage;
use serde_json::{json, Value};
use tauri_plugin_notification::NotificationExt;
#[tauri::command]
pub fn cmd_notifications_due() -> Result<Value, String> {
    Ok(json!({ "due": [] }))
}

#[tauri::command]
pub fn cmd_send_native_notification(
    app: tauri::AppHandle,
    title: String,
    body: String,
) -> Result<Value, String> {
    let clean_title = if title.trim().is_empty() {
        "HADRON CRM · Recordatorio".to_string()
    } else {
        title.trim().to_string()
    };
    let clean_body = body.trim().to_string();
    let _ = app
        .notification()
        .builder()
        .title(clean_title)
        .body(clean_body)
        .show();
    Ok(json!({ "status": "ok" }))
}


// ==================== NOTAS INTERCONECTADAS (.MD) ====================

#[tauri::command]
pub fn cmd_notes_list(app: tauri::AppHandle) -> Result<Value, String> {
    let (root, _, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Ok(json!({
            "notes": [],
            "categories": [
                { "id": "cat_general", "name": "General", "icon": "📝" },
                { "id": "cat_propiedades", "name": "Propiedades", "icon": "🏠" },
                { "id": "cat_clientes", "name": "Clientes", "icon": "👤" }
            ]
        }));
    }
    let st = WorkspaceStorage::new(root)?;
    crate::notes::list_notes_and_categories(&st)
}

#[tauri::command]
pub fn cmd_notes_save(app: tauri::AppHandle, payload: Value) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    crate::notes::save_note(&st, &payload)
}

#[tauri::command]
pub fn cmd_notes_delete(app: tauri::AppHandle, filename: String) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    crate::notes::delete_note(&st, &filename)
}

#[tauri::command]
pub fn cmd_notes_save_categories(app: tauri::AppHandle, categories: Value) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    crate::notes::save_categories(&st, &categories)
}

#[tauri::command]
pub fn cmd_notes_delete_category(
    app: tauri::AppHandle,
    name: String,
    mode: String,
    target_category: String,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    crate::notes::delete_category(&st, &name, &mode, &target_category)
}

#[tauri::command]
pub fn cmd_export_notes(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    crate::notes::export_notes_zip(&st)
}

#[tauri::command]
pub fn cmd_search_fts(
    app: tauri::AppHandle,
    query: String,
    scope: Option<String>,
    limit: Option<usize>,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let results = st.search_fts(&query, scope.as_deref(), limit.unwrap_or(24))?;
    Ok(json!({
        "status": "ok",
        "count": results.len(),
        "results": results
    }))
}
