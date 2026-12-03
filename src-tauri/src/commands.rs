use crate::backups::{
    create_manual_backup_zip_with_bytes, decode_base64, encode_base64,
    restore_manual_backup_bytes,
};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use crate::backups::restore_manual_backup_zip;
use crate::exports::export_excel_by_kind;
use crate::storage::{append_log_line, WorkspaceStorage, APP_VERSION};
use serde_json::{json, Value};
use std::fs;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::path::PathBuf;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_dialog::DialogExt;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
pub fn cmd_load_state(app: tauri::AppHandle) -> Result<Value, String> {
    let (root, cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    let st = WorkspaceStorage::new(root)?;
    let mut db = st.load_database()?;
    let default_ws = WorkspaceStorage::default_workspace_for_app(&app);
    if let Some(obj) = db.as_object_mut() {
        obj.insert("version".into(), json!(APP_VERSION));
        obj.insert(
            "config".into(),
            json!({
                "workspace_dir": st.root.to_string_lossy(),
                "default_workspace_dir": default_ws.to_string_lossy(),
                "autosave_seconds": cfg.autosave_seconds.unwrap_or(30),
                "needs_workspace_setup": needs_setup,
                "is_mobile": WorkspaceStorage::is_mobile(),
                "base_url": ""
            }),
        );
    }
    Ok(db)
}

#[tauri::command]
pub fn cmd_save_state(app: tauri::AppHandle, payload: Value) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let updated_at = st.save_database(&payload)?;
    Ok(json!({ "status": "ok", "updated_at": updated_at }))
}

#[tauri::command]
pub fn cmd_create_property(app: tauri::AppHandle, payload: Value) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let mut db = st.load_database()?;
    let mut prop = payload;
    if prop
        .get("code")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .is_empty()
    {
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
pub fn cmd_next_code(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    Ok(json!({ "code": st.next_property_code()? }))
}

#[tauri::command]
pub fn cmd_save_config(app: tauri::AppHandle, payload: Value) -> Result<Value, String> {
    let mut cfg = WorkspaceStorage::load_config(&app);
    if !WorkspaceStorage::is_mobile() {
        if let Some(ws) = payload.get("workspace_dir").and_then(|v| v.as_str()) {
            let trimmed = ws.trim();
            if !trimmed.is_empty() {
                cfg.workspace_dir = Some(trimmed.to_string());
                cfg.first_run_configured = Some(true);
            }
        }
    }
    if let Some(sec) = payload.get("autosave_seconds").and_then(|v| v.as_u64()) {
        cfg.autosave_seconds = Some(sec.max(5));
    }
    if payload
        .get("first_run_configured")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        cfg.first_run_configured = Some(true);
        if cfg.workspace_dir.is_none() {
            cfg.workspace_dir = Some(
                WorkspaceStorage::default_workspace_for_app(&app)
                    .to_string_lossy()
                    .to_string(),
            );
        }
    }
    WorkspaceStorage::save_config(&app, &cfg)?;
    let st = WorkspaceStorage::for_app(&app)?;
    append_log_line(
        &st.log_file(),
        "INFO",
        &format!("Configuración actualizada (workspace: {})", st.root.to_string_lossy()),
    );
    Ok(json!({
        "status": "ok",
        "config": {
            "workspace_dir": st.root.to_string_lossy(),
            "autosave_seconds": cfg.autosave_seconds.unwrap_or(30),
            "needs_workspace_setup": false,
            "is_mobile": WorkspaceStorage::is_mobile()
        }
    }))
}

#[tauri::command]
pub fn cmd_get_logs(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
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
pub fn cmd_log_client(app: tauri::AppHandle, payload: Value) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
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
pub fn cmd_export_logs(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let lp = st.log_file();
    if !lp.exists() {
        append_log_line(&lp, "INFO", "Log inicializado en HADRON v1.0.1");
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
pub fn cmd_backup_export(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let (zip_path, count, bytes) = create_manual_backup_zip_with_bytes(&st)?;
    let mut resp = json!({
        "status": "ok",
        "filename": zip_path.file_name().and_then(|n| n.to_str()).unwrap_or("backup.zip"),
        "path": zip_path.to_string_lossy(),
        "folder": zip_path.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
        "count": count,
        "is_mobile": WorkspaceStorage::is_mobile()
    });
    if WorkspaceStorage::is_mobile() {
        if let Some(obj) = resp.as_object_mut() {
            obj.insert("zip_base64".into(), json!(encode_base64(&bytes)));
        }
    }
    Ok(resp)
}

#[tauri::command]
pub fn cmd_backup_restore(app: tauri::AppHandle) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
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
        let st = WorkspaceStorage::for_app(&app)?;
        restore_manual_backup_zip(&path_buf, &st)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Ok(json!({ "status": "use_file_picker" }))
    }
}

#[tauri::command]
pub fn cmd_backup_restore_bytes(
    app: tauri::AppHandle,
    filename: String,
    zip_base64: String,
) -> Result<Value, String> {
    let bytes = decode_base64(&zip_base64)?;
    let st = WorkspaceStorage::for_app(&app)?;
    let name = if filename.trim().is_empty() {
        "backup.zip"
    } else {
        filename.trim()
    };
    restore_manual_backup_bytes(&bytes, name, &st)
}

#[tauri::command]
pub fn cmd_optimize_storage(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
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
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        app.opener()
            .open_path(path, None::<&str>)
            .map_err(|e| format!("No se pudo abrir la ruta: {e}"))?;
        Ok(json!({ "status": "ok" }))
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Ok(json!({ "status": "ok", "mobile_local_path": path }))
    }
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
        let st = WorkspaceStorage::for_app(&app)?;
        Ok(json!({ "status": "ok", "path": st.root.to_string_lossy() }))
    }
}

#[tauri::command]
pub fn cmd_dollar_official() -> Result<Value, String> {
    Ok(json!({ "status": "ok", "venta": 0, "compra": 0 }))
}

#[tauri::command]
pub fn cmd_export_excel(
    app: tauri::AppHandle,
    kind: String,
    code: String,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let out = export_excel_by_kind(&st, &kind, &code)?;
    Ok(json!({
        "status": "ok",
        "filename": out.file_name().and_then(|n| n.to_str()).unwrap_or("export.xlsx"),
        "path": out.to_string_lossy(),
        "folder": out.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default()
    }))
}
