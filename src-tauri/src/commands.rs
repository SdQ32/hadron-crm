use crate::backups::{
    create_manual_backup_zip_with_bytes, decode_base64, encode_base64,
    restore_manual_backup_bytes,
};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use crate::backups::restore_manual_backup_zip;
use crate::exports::export_excel_by_kind;
use crate::storage::{
    append_log_line, append_structured_log, WorkspaceStorage, APP_VERSION,
};
use chrono::Local;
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
    let default_ws = WorkspaceStorage::default_workspace_for_app(&app);
    let base_url = WorkspaceStorage::effective_base_url(&cfg);

    // En primer arranque en PC NO creamos Documentos\GestionInmobiliaria_Datos hasta que el usuario elija carpeta
    let mut db = if needs_setup {
        WorkspaceStorage::empty_state_payload(&root)
    } else {
        let st = WorkspaceStorage::new(root.clone())?;
        st.load_database()?
    };

    if let Some(obj) = db.as_object_mut() {
        obj.insert("version".into(), json!(APP_VERSION));
        obj.insert("workspace_dir".into(), json!(root.to_string_lossy()));
        obj.insert(
            "config".into(),
            json!({
                "workspace_dir": root.to_string_lossy(),
                "default_workspace_dir": default_ws.to_string_lossy(),
                "autosave_seconds": cfg.autosave_seconds.unwrap_or(30),
                "needs_workspace_setup": needs_setup,
                "is_mobile": WorkspaceStorage::is_mobile(),
                "base_url": base_url,
                "gemini_api_key": cfg.gemini_api_key.clone().unwrap_or_default(),
                "gemini_model": cfg.gemini_model.clone().unwrap_or_else(|| "gemini-3.5-flash-lite".into())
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
    let code = {
        let existing = prop
            .get("code")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if existing.is_empty() {
            st.next_property_code()?
        } else {
            existing
        }
    };
    let prop_id = prop
        .get("id")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("prop_{}_{}", code.to_lowercase(), Local::now().timestamp_millis()));

    if let Some(obj) = prop.as_object_mut() {
        obj.insert("code".into(), json!(code));
        obj.insert("id".into(), json!(prop_id));
        if !obj.contains_key("photos") {
            obj.insert("photos".into(), json!([]));
        }
        if !obj.contains_key("tracking") {
            obj.insert("tracking".into(), json!({}));
        }
        if !obj.contains_key("createdAt") {
            obj.insert("createdAt".into(), json!(Local::now().to_rfc3339()));
        }
    }

    if let Some(arr) = db.get_mut("properties").and_then(|v| v.as_array_mut()) {
        arr.insert(0, prop.clone());
    }
    let updated_at = st.save_database(&db)?;
    let reloaded = st.load_database()?;
    let props = reloaded
        .get("properties")
        .cloned()
        .unwrap_or_else(|| json!([]));
    let total = props.as_array().map(|a| a.len()).unwrap_or(0);

    append_structured_log(
        &st.log_file(),
        "OK",
        "CREATE_PROPERTY",
        "Crear propiedad en SQLite y devolver lista properties actualizada al frontend",
        &format!("Propiedad {code} creada correctamente (total en cartera: {total})"),
    );

    Ok(json!({
        "status": "ok",
        "property": prop,
        "properties": props,
        "updated_at": updated_at
    }))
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
    if let Some(url) = payload.get("base_url").and_then(|v| v.as_str()) {
        let trimmed = url.trim();
        cfg.base_url = Some(if trimmed.is_empty() {
            crate::storage::DEFAULT_BASE_URL.to_string()
        } else {
            trimmed.to_string()
        });
    }
    if let Some(key) = payload.get("gemini_api_key").and_then(|v| v.as_str()) {
        cfg.gemini_api_key = Some(key.trim().to_string());
    }
    if let Some(model) = payload.get("gemini_model").and_then(|v| v.as_str()) {
        if !model.trim().is_empty() {
            cfg.gemini_model = Some(model.trim().to_string());
        }
    }
    if let Some(dc) = payload.get("dollar_cache") {
        if dc.is_object() {
            cfg.dollar_cache = Some(dc.clone());
        }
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
    append_structured_log(
        &st.log_file(),
        "OK",
        "SAVE_CONFIG",
        "Persistir configuración en hadron_config.json y activar workspace",
        &format!(
            "Workspace={}, BaseURL={}",
            st.root.to_string_lossy(),
            WorkspaceStorage::effective_base_url(&cfg)
        ),
    );
    Ok(json!({
        "status": "ok",
        "config": {
            "workspace_dir": st.root.to_string_lossy(),
            "autosave_seconds": cfg.autosave_seconds.unwrap_or(30),
            "needs_workspace_setup": false,
            "is_mobile": WorkspaceStorage::is_mobile(),
            "base_url": WorkspaceStorage::effective_base_url(&cfg),
            "gemini_api_key": cfg.gemini_api_key.unwrap_or_default(),
            "gemini_model": cfg.gemini_model.unwrap_or_else(|| "gemini-3.5-flash-lite".into())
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
        .take(200)
        .map(|line| {
            let level = if line.contains("[ERROR]") || line.contains("[CONTRACT_MISMATCH]") {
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
    let (root, _, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Ok(json!({ "status": "ok", "skipped": "awaiting_workspace_setup" }));
    }
    let st = WorkspaceStorage::new(root)?;
    if let (Some(action), Some(expected), Some(actual)) = (
        payload.get("action").and_then(|v| v.as_str()),
        payload.get("expected").and_then(|v| v.as_str()),
        payload.get("actual").and_then(|v| v.as_str()),
    ) {
        let status = payload
            .get("status")
            .and_then(|v| v.as_str())
            .unwrap_or("OK");
        append_structured_log(&st.log_file(), status, action, expected, actual);
    } else {
        let lvl = payload
            .get("level")
            .and_then(|v| v.as_str())
            .unwrap_or("INFO");
        let msg = payload
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        append_log_line(&st.log_file(), lvl, msg);
    }
    Ok(json!({ "status": "ok" }))
}

#[tauri::command]
pub fn cmd_export_logs(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let lp = st.log_file();
    if !lp.exists() {
        append_log_line(&lp, "INFO", "Log inicializado en HADRON v1.0.2");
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
    append_structured_log(
        &st.log_file(),
        "OK",
        "BACKUP_EXPORT",
        "Generar backup ZIP local (y compartir en Android)",
        &format!(
            "Archivo {} ({count} propiedades, {} bytes)",
            zip_path.file_name().and_then(|n| n.to_str()).unwrap_or("backup.zip"),
            bytes.len()
        ),
    );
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
        let res = restore_manual_backup_zip(&path_buf, &st)?;
        append_structured_log(
            &st.log_file(),
            "OK",
            "BACKUP_RESTORE",
            "Restaurar ZIP en SQLite con snapshot previo y migración v1->v2",
            &format!("Restaurado {} ({} props)", path_buf.to_string_lossy(), res.get("count").and_then(|v| v.as_u64()).unwrap_or(0)),
        );
        Ok(res)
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
    let res = restore_manual_backup_bytes(&bytes, name, &st)?;
    append_structured_log(
        &st.log_file(),
        "OK",
        "BACKUP_RESTORE_BYTES",
        "Restaurar ZIP desde memoria en Android/Desktop sin URI content://",
        &format!("Restaurado {name} ({} bytes)", bytes.len()),
    );
    Ok(res)
}

#[tauri::command]
pub fn cmd_optimize_storage(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    st.vacuum()?;
    append_structured_log(
        &st.log_file(),
        "OK",
        "OPTIMIZE_STORAGE",
        "Compactar base SQLite WAL con VACUUM",
        "VACUUM ejecutado sin errores",
    );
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
pub fn cmd_open_path(
    app: tauri::AppHandle,
    path: String,
    reveal: Option<bool>,
) -> Result<Value, String> {
    let clean = path.trim();
    if clean.is_empty() {
        return Err("Ruta vacía".into());
    }
    let want_reveal = reveal.unwrap_or(false);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let p = PathBuf::from(clean);
        if want_reveal {
            #[cfg(target_os = "windows")]
            {
                let mut cmd = std::process::Command::new("explorer.exe");
                if p.is_file() {
                    cmd.arg(format!("/select,{}", p.to_string_lossy()));
                } else {
                    cmd.arg(p.to_string_lossy().to_string());
                }
                cmd.spawn()
                    .map_err(|e| format!("No se pudo abrir la carpeta en el Explorador: {e}"))?;
                return Ok(json!({ "status": "ok", "revealed": true }));
            }
            #[cfg(target_os = "macos")]
            {
                std::process::Command::new("open")
                    .arg("-R")
                    .arg(&p)
                    .spawn()
                    .map_err(|e| format!("No se pudo mostrar en Finder: {e}"))?;
                return Ok(json!({ "status": "ok", "revealed": true }));
            }
            #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
            {
                let target = if p.is_file() {
                    p.parent().unwrap_or(&p).to_path_buf()
                } else {
                    p
                };
                app.opener()
                    .open_path(target.to_string_lossy().to_string(), None::<&str>)
                    .map_err(|e| format!("No se pudo abrir la carpeta: {e}"))?;
                return Ok(json!({ "status": "ok", "revealed": true }));
            }
        }
        app.opener()
            .open_path(clean.to_string(), None::<&str>)
            .map_err(|e| format!("No se pudo abrir el archivo: {e}"))?;
        Ok(json!({ "status": "ok", "revealed": false }))
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, want_reveal);
        Ok(json!({ "status": "ok", "mobile_local_path": clean }))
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
                let p_str = p.to_string_lossy().to_string();
                let mut cfg = WorkspaceStorage::load_config(&app);
                cfg.workspace_dir = Some(p_str.clone());
                cfg.first_run_configured = Some(true);
                WorkspaceStorage::save_config(&app, &cfg)?;
                let st = WorkspaceStorage::new(p)?;
                append_structured_log(
                    &st.log_file(),
                    "OK",
                    "PICK_FOLDER",
                    "Seleccionar carpeta, persistir workspace_dir en config e inicializar SQLite",
                    &format!("Nueva carpeta activa: {p_str}"),
                );
                Ok(json!({ "status": "ok", "path": p_str, "workspace_dir": p_str }))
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
pub fn cmd_dollar_official(app: tauri::AppHandle) -> Result<Value, String> {
    let cfg = WorkspaceStorage::load_config(&app);
    if let Some(cached) = cfg.dollar_cache {
        return Ok(cached);
    }
    Ok(json!({
        "status": "ok",
        "avg": 1150,
        "buy": 1130,
        "sell": 1170,
        "source": "Referencia local (sin conexión)",
        "updated_at": Local::now().to_rfc3339()
    }))
}

#[tauri::command]
pub fn cmd_export_excel(
    app: tauri::AppHandle,
    kind: String,
    code: String,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let out = export_excel_by_kind(&st, &kind, &code)?;
    append_structured_log(
        &st.log_file(),
        "OK",
        "EXPORT_EXCEL",
        &format!("Generar Excel '{kind}' en carpeta exportaciones"),
        &format!("Guardado en {}", out.to_string_lossy()),
    );
    Ok(json!({
        "status": "ok",
        "filename": out.file_name().and_then(|n| n.to_str()).unwrap_or("export.xlsx"),
        "path": out.to_string_lossy(),
        "folder": out.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default()
    }))
}
