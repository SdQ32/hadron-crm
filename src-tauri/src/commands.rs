use crate::backups::{create_manual_backup_zip, restore_manual_backup_zip};
use crate::exports::export_excel_by_kind;
use crate::storage::{append_log_line, WorkspaceStorage, APP_VERSION};
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

fn get_storage() -> Result<WorkspaceStorage, String> {
    WorkspaceStorage::new(WorkspaceStorage::default_workspace())
}

#[tauri::command]
pub fn cmd_load_state() -> Result<Value, String> {
    let st = get_storage()?;
    let mut db = st.load_database()?;
    if let Some(obj) = db.as_object_mut() {
        obj.insert("version".into(), json!(APP_VERSION));
        obj.insert(
            "config".into(),
            json!({
                "workspace_dir": st.root.to_string_lossy(),
                "autosave_seconds": 30,
                "base_url": ""
            }),
        );
    }
    Ok(db)
}

#[tauri::command]
pub fn cmd_save_state(payload: Value) -> Result<Value, String> {
    let st = get_storage()?;
    let updated_at = st.save_database(&payload)?;
    Ok(json!({ "status": "ok", "updated_at": updated_at }))
}

#[tauri::command]
pub fn cmd_create_property(payload: Value) -> Result<Value, String> {
    let st = get_storage()?;
    let mut db = st.load_database()?;
    let mut prop = payload;
    if prop.get("code").and_then(|v| v.as_str()).unwrap_or("").is_empty() {
        let code = st.next_property_code()?;
        if let Some(obj) = prop.as_object_mut() {
            obj.insert("code".into(), json!(code));
        }
    }
    if let Some(arr) = db.get_mut("properties").and_then(|v| v.as_array_mut()) {
        arr.insert(0, prop.clone());
    }
    let updated_at = st.save_database(&db)?;
    Ok(json!({ "status": "ok", "property": prop, "updated_at": updated_at }))
}

#[tauri::command]
pub fn cmd_next_code() -> Result<Value, String> {
    let st = get_storage()?;
    Ok(json!({ "code": st.next_property_code()? }))
}

#[tauri::command]
pub fn cmd_save_config(payload: Value) -> Result<Value, String> {
    let st = get_storage()?;
    append_log_line(&st.log_file(), "INFO", "Configuración actualizada");
    Ok(json!({ "status": "ok", "config": payload }))
}

#[tauri::command]
pub fn cmd_get_logs() -> Result<Value, String> {
    let st = get_storage()?;
    let log_p = st.log_file();
    let content = fs::read_to_string(&log_p).unwrap_or_default();
    let logs: Vec<Value> = content
        .lines()
        .rev()
        .take(150)
        .map(|line| {
            let level = if line.contains("[ERROR]") {
                "ERROR"
            } else if line.contains("[WARNING]") {
                "WARNING"
            } else {
                "INFO"
            };
            json!({ "level": level, "message": line })
        })
        .collect();
    Ok(json!({ "logs": logs }))
}

#[tauri::command]
pub fn cmd_log_client(payload: Value) -> Result<Value, String> {
    let st = get_storage()?;
    let lvl = payload
        .get("level")
        .and_then(|v| v.as_str())
        .unwrap_or("INFO");
    let msg = payload
        .get("message")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    append_log_line(&st.log_file(), lvl, msg);
    Ok(json!({ "status": "ok" }))
}

#[tauri::command]
pub fn cmd_export_logs() -> Result<Value, String> {
    let st = get_storage()?;
    let lp = st.log_file();
    if !lp.exists() {
        append_log_line(&lp, "INFO", "Log inicializado en HADRON v1.0.0");
    }
    Ok(json!({
        "status": "ok",
        "filename": lp.file_name().and_then(|n| n.to_str()).unwrap_or("crm_inmobiliario.log"),
        "path": lp.to_string_lossy(),
        "folder": lp.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default()
    }))
}

#[tauri::command]
pub fn cmd_notifications_due() -> Result<Value, String> {
    Ok(json!({ "due": [] }))
}

#[tauri::command]
pub fn cmd_backup_export() -> Result<Value, String> {
    let st = get_storage()?;
    let (zip_path, count) = create_manual_backup_zip(&st)?;
    Ok(json!({
        "status": "ok",
        "filename": zip_path.file_name().and_then(|n| n.to_str()).unwrap_or("backup.zip"),
        "path": zip_path.to_string_lossy(),
        "folder": zip_path.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
        "count": count
    }))
}

#[tauri::command]
pub fn cmd_backup_restore(app: tauri::AppHandle) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Backups ZIP", &["zip"])
        .blocking_pick_file();
    let Some(file_path) = picked else {
        return Ok(json!({ "status": "cancelled" }));
    };
    let path_buf: PathBuf = file_path
        .into_path()
        .map_err(|e| format!("Ruta inválida: {e}"))?;
    let st = get_storage()?;
    restore_manual_backup_zip(&path_buf, &st)
}

#[tauri::command]
pub fn cmd_optimize_storage() -> Result<Value, String> {
    let st = get_storage()?;
    st.vacuum()?;
    Ok(json!({
        "status": "ok",
        "before_mb": 0,
        "after_mb": 0,
        "saved_mb": 0,
        "discarded_archived": 0,
        "sold_archived": 0,
        "backups_compressed": 0
    }))
}

#[tauri::command]
pub fn cmd_open_path(app: tauri::AppHandle, path: String) -> Result<Value, String> {
    if path.trim().is_empty() {
        return Err("Ruta vacía".into());
    }
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| format!("No se pudo abrir la ruta: {e}"))?;
    Ok(json!({ "status": "ok" }))
}

#[tauri::command]
pub fn cmd_pick_folder(app: tauri::AppHandle) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let picked = app.dialog().file().blocking_pick_folder();
        match picked {
            Some(fp) => {
                let p = fp.into_path().map_err(|e| e.to_string())?;
                Ok(json!({ "status": "ok", "path": p.to_string_lossy() }))
            }
            None => Ok(json!({ "status": "cancelled" })),
        }
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        let st = get_storage()?;
        Ok(json!({ "status": "ok", "path": st.root.to_string_lossy() }))
    }
}

#[tauri::command]
pub fn cmd_dollar_official() -> Result<Value, String> {
    Ok(json!({ "status": "ok", "venta": 0, "compra": 0 }))
}

#[tauri::command]
pub fn cmd_export_excel(kind: String, code: String) -> Result<Value, String> {
    let st = get_storage()?;
    let out = export_excel_by_kind(&st, &kind, &code)?;
    Ok(json!({
        "status": "ok",
        "filename": out.file_name().and_then(|n| n.to_str()).unwrap_or("export.xlsx"),
        "path": out.to_string_lossy(),
        "folder": out.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default()
    }))
}
