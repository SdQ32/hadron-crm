use crate::constants::{
    COLD_ARCHIVE_DIR, DEFAULT_LOG_LIMIT, MAX_DB_JSON_BACKUPS_KEPT, MAX_LOG_LIMIT, MIN_LOG_LIMIT,
};
use crate::storage::{append_log_line, append_structured_log, WorkspaceStorage};
use chrono::Local;
use serde_json::{json, Value};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};
#[tauri::command]
pub fn cmd_save_config(app: tauri::AppHandle, payload: Value) -> Result<Value, String> {
    let mut cfg = WorkspaceStorage::load_config(&app);
    if !WorkspaceStorage::is_mobile() {
        if let Some(ws) = payload.get("workspace_dir").and_then(|v| v.as_str()) {
            let trimmed = ws.trim();
            if !trimmed.is_empty() {
                cfg.workspace_dir = Some(trimmed.to_string());
                cfg.first_run_configured = Some(true);
                let _ = WorkspaceStorage::import_workspace_config_if_present(
                    std::path::Path::new(trimmed),
                    &mut cfg,
                );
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
    if let Some(ag) = payload.get("broker_agency").and_then(|v| v.as_str()) {
        cfg.broker_agency = Some(ag.trim().to_string());
    }
    if let Some(cr) = payload.get("broker_credential").and_then(|v| v.as_str()) {
        cfg.broker_credential = Some(cr.trim().to_string());
    }
    if let Some(pib) = payload.get("pdf_include_broker").and_then(|v| v.as_bool()) {
        cfg.pdf_include_broker = Some(pib);
    }
    if let Some(pc) = payload.get("profile_configured").and_then(|v| v.as_bool()) {
        cfg.profile_configured = Some(pc);
    }
    if let Some(ap) = payload.get("agency_code_prefix").and_then(|v| v.as_str()) {
        cfg.agency_code_prefix = Some(ap.trim().to_uppercase());
    }
    if let Some(raw_crms) = payload.get("external_crms").and_then(|v| v.as_array()) {
        let mut cleaned: Vec<crate::storage::ExternalCrmProfile> = Vec::new();
        for (idx, item) in raw_crms.iter().take(20).enumerate() {
            let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let base_url = item.get("base_url").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            if name.is_empty() || base_url.is_empty() {
                continue;
            }
            let id = item
                .get("id")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("crm_{}", idx + 1));
            let notes = item.get("notes").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            cleaned.push(crate::storage::ExternalCrmProfile { id, name, base_url, notes });
        }
        cfg.external_crms = Some(cleaned);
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
    let (_, _, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Ok(json!({
            "status": "ok",
            "config": {
                "workspace_dir": "",
                "autosave_seconds": cfg.autosave_seconds.unwrap_or(30),
                "needs_workspace_setup": true,
                "is_mobile": WorkspaceStorage::is_mobile(),
                "base_url": WorkspaceStorage::effective_base_url(&cfg),
                "gemini_api_key": cfg.gemini_api_key.clone().unwrap_or_default(),
                "gemini_model": cfg.gemini_model.clone().unwrap_or_else(|| "gemini-3.8-flash".into()),
                "broker_agency": cfg.broker_agency.clone().unwrap_or_default(),
                "broker_credential": cfg.broker_credential.clone().unwrap_or_default(),
                "agency_code_prefix": cfg.agency_code_prefix.clone().unwrap_or_default(),
                "external_crms": cfg.external_crms.clone().unwrap_or_default(),
                "needs_profile_setup": !WorkspaceStorage::has_configured_profile(&cfg)
            }
        }));
    }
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
    let needs_prof = !WorkspaceStorage::has_configured_profile(&cfg);
    Ok(json!({
        "status": "ok",
        "config": {
            "workspace_dir": st.root.to_string_lossy(),
            "autosave_seconds": cfg.autosave_seconds.unwrap_or(30),
            "needs_workspace_setup": false,
            "is_mobile": WorkspaceStorage::is_mobile(),
            "base_url": WorkspaceStorage::effective_base_url(&cfg),
            "gemini_api_key": cfg.gemini_api_key.unwrap_or_default(),
            "gemini_model": cfg.gemini_model.unwrap_or_else(|| "gemini-3.8-flash".into()),
            "broker_agency": cfg.broker_agency.unwrap_or_default(),
            "broker_credential": cfg.broker_credential.unwrap_or_default(),
            "agency_code_prefix": cfg.agency_code_prefix.unwrap_or_default(),
            "external_crms": cfg.external_crms.unwrap_or_default(),
            "needs_profile_setup": needs_prof
        }
    }))
}

#[tauri::command]
pub fn cmd_get_logs(
    app: tauri::AppHandle,
    level: Option<String>,
    limit: Option<usize>,
) -> Result<Value, String> {
    let (root, _, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Ok(json!({ "logs": [], "path": "", "count": 0 }));
    }
    let st = WorkspaceStorage::new(root)?;
    let log_p = st.log_file();
    let content = fs::read_to_string(&log_p).unwrap_or_default();
    let want_level = level
        .unwrap_or_default()
        .trim()
        .to_uppercase();
    let max_items = limit.unwrap_or(DEFAULT_LOG_LIMIT).clamp(MIN_LOG_LIMIT, MAX_LOG_LIMIT);

    let logs: Vec<Value> = content
        .lines()
        .rev()
        .filter(|line| !line.trim().is_empty())
        .map(|line| {
            let lvl = if line.contains("[ERROR]") || line.contains("[CONTRACT_MISMATCH]") {
                "ERROR"
            } else if line.contains("[WARNING]") || line.contains("[WARN]") {
                "WARNING"
            } else {
                "INFO"
            };
            (lvl, line)
        })
        .filter(|(lvl, _)| {
            want_level.is_empty() || want_level == "ALL" || want_level == "TODOS" || *lvl == want_level
        })
        .take(max_items)
        .map(|(lvl, line)| json!({ "level": lvl, "message": line }))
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
        append_log_line(&lp, "INFO", "Log inicializado en HADRON v1.1.1");
    }
    Ok(json!({
        "status": "ok",
        "filename": lp.file_name().and_then(|n| n.to_str()).unwrap_or("crm_inmobiliario.log"),
        "path": lp.to_string_lossy(),
        "folder": lp.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default()
    }))
}

fn dir_size_bytes(path: &Path) -> u64 {
    let mut total = 0u64;
    if let Ok(rd) = fs::read_dir(path) {
        for entry in rd.flatten() {
            let p = entry.path();
            if p.is_dir() {
                total += dir_size_bytes(&p);
            } else if let Ok(meta) = p.metadata() {
                total += meta.len();
            }
        }
    }
    total
}

#[tauri::command]
pub fn cmd_optimize_storage(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let before_bytes = dir_size_bytes(&st.root);
    let stamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
    let cold_dir = st.root.join(COLD_ARCHIVE_DIR);
    let _ = fs::create_dir_all(&cold_dir);

    let mut db = st.load_database()?;
    let mut discarded_archived: usize = 0;
    let mut sold_archived: usize = 0;
    let mut backups_compressed: usize = 0;
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    // 1. Archivar en frío SOLO fotos descartadas (included == false). Nunca toca fotos activas de propiedades en venta.
    {
        let disc_zip_path = cold_dir.join(format!("fotos_descartadas_{stamp}.zip"));
        let mut disc_entries: Vec<(String, Vec<u8>)> = Vec::new();
        let mut disc_manifest: Vec<Value> = Vec::new();
        if let Some(props) = db.get_mut("properties").and_then(|v| v.as_array_mut()) {
            for p in props.iter_mut() {
                let code = p.get("code").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let folder = p
                    .get("folderName")
                    .and_then(|v| v.as_str())
                    .or_else(|| p.get("code").and_then(|v| v.as_str()))
                    .unwrap_or("")
                    .to_string();
                if folder.is_empty() {
                    continue;
                }
                if let Some(photos) = p.get("photos").and_then(|v| v.as_array()).cloned() {
                    let mut kept = Vec::new();
                    for ph in photos {
                        let inc = ph.get("included").and_then(|v| v.as_bool()).unwrap_or(true);
                        if !inc {
                            let fname = ph
                                .get("file")
                                .and_then(|v| v.as_str())
                                .or_else(|| ph.get("name").and_then(|v| v.as_str()))
                                .unwrap_or("")
                                .to_string();
                            if !fname.is_empty() {
                                let p1 = st.root.join("propiedades").join(&folder).join("fotos").join(&fname);
                                let p2 = st.root.join("propiedades").join(&folder).join(&fname);
                                let target = if p1.is_file() { Some(p1) } else if p2.is_file() { Some(p2) } else { None };
                                if let Some(tp) = target {
                                    if let Ok(bytes) = fs::read(&tp) {
                                        let entry_name = format!("{folder}/{fname}");
                                        disc_entries.push((entry_name.clone(), bytes));
                                        disc_manifest.push(json!({
                                            "code": code,
                                            "folder": folder,
                                            "file": fname,
                                            "entry": entry_name,
                                            "reason": "discarded",
                                            "photo": ph
                                        }));
                                        let _ = fs::remove_file(&tp);
                                        discarded_archived += 1;
                                        continue;
                                    }
                                }
                            }
                            // Si no había archivo en disco, igualmente la quitamos de la ficha activa
                        } else {
                            kept.push(ph);
                        }
                    }
                    if let Some(pobj) = p.as_object_mut() {
                        pobj.insert("photos".into(), Value::Array(kept));
                    }
                }
            }
        }
        if !disc_entries.is_empty() {
            if let Ok(f) = fs::File::create(&disc_zip_path) {
                let mut zf = ZipWriter::new(f);
                if zf.start_file("manifest_frio.json", opts).is_ok() {
                    let _ = zf.write_all(
                        serde_json::to_string_pretty(&json!({
                            "type": "discarded",
                            "created_at": Local::now().to_rfc3339(),
                            "items": disc_manifest
                        }))
                        .unwrap_or_default()
                        .as_bytes(),
                    );
                }
                for (name, bytes) in disc_entries {
                    if zf.start_file(&name, opts).is_ok() {
                        let _ = zf.write_all(&bytes);
                    }
                }
                let _ = zf.finish();
            }
        }
    }

    // 2. Archivar en frío fotos secundarias SOLO de propiedades con estado Vendida (conservando portada)
    {
        let sold_zip_path = cold_dir.join(format!("propiedades_vendidas_{stamp}.zip"));
        let mut sold_entries: Vec<(String, Vec<u8>)> = Vec::new();
        let mut sold_manifest: Vec<Value> = Vec::new();
        if let Some(props) = db.get_mut("properties").and_then(|v| v.as_array_mut()) {
            for p in props.iter_mut() {
                let status = p
                    .get("tracking")
                    .and_then(|t| t.get("marketStatus"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_lowercase();
                if status != "vendida" {
                    continue;
                }
                let code = p.get("code").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let folder = p
                    .get("folderName")
                    .and_then(|v| v.as_str())
                    .or_else(|| p.get("code").and_then(|v| v.as_str()))
                    .unwrap_or("")
                    .to_string();
                if folder.is_empty() {
                    continue;
                }
                if let Some(photos) = p.get("photos").and_then(|v| v.as_array()).cloned() {
                    if photos.len() <= 1 {
                        continue;
                    }
                    let cover = photos[0].clone();
                    for ph in photos.iter().skip(1) {
                        let fname = ph
                            .get("file")
                            .and_then(|v| v.as_str())
                            .or_else(|| ph.get("name").and_then(|v| v.as_str()))
                            .unwrap_or("")
                            .to_string();
                        if !fname.is_empty() {
                            let p1 = st.root.join("propiedades").join(&folder).join("fotos").join(&fname);
                            let p2 = st.root.join("propiedades").join(&folder).join(&fname);
                            let target = if p1.is_file() { Some(p1) } else if p2.is_file() { Some(p2) } else { None };
                            if let Some(tp) = target {
                                if let Ok(bytes) = fs::read(&tp) {
                                    let entry_name = format!("{folder}/{fname}");
                                    sold_entries.push((entry_name.clone(), bytes));
                                    sold_manifest.push(json!({
                                        "code": code,
                                        "folder": folder,
                                        "file": fname,
                                        "entry": entry_name,
                                        "reason": "sold_secondary",
                                        "photo": ph
                                    }));
                                    let _ = fs::remove_file(&tp);
                                    sold_archived += 1;
                                }
                            }
                        }
                    }
                    if let Some(pobj) = p.as_object_mut() {
                        pobj.insert("photos".into(), Value::Array(vec![cover]));
                    }
                }
            }
        }
        if !sold_entries.is_empty() {
            if let Ok(f) = fs::File::create(&sold_zip_path) {
                let mut zf = ZipWriter::new(f);
                if zf.start_file("manifest_frio.json", opts).is_ok() {
                    let _ = zf.write_all(
                        serde_json::to_string_pretty(&json!({
                            "type": "sold_secondary",
                            "created_at": Local::now().to_rfc3339(),
                            "items": sold_manifest
                        }))
                        .unwrap_or_default()
                        .as_bytes(),
                    );
                }
                for (name, bytes) in sold_entries {
                    if zf.start_file(&name, opts).is_ok() {
                        let _ = zf.write_all(&bytes);
                    }
                }
                let _ = zf.finish();
            }
        }
    }

    // 3. Comprimir respaldos JSON antiguos en backups_db/ (conservando los últimos 5)
    {
        let bdir = st.root.join("backups_db");
        if bdir.is_dir() {
            let mut jsons: Vec<PathBuf> = fs::read_dir(&bdir)
                .into_iter()
                .flatten()
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.is_file() && p.extension().and_then(|s| s.to_str()).map(|s| s.eq_ignore_ascii_case("json")).unwrap_or(false))
                .collect();
            jsons.sort();
            if jsons.len() > MAX_DB_JSON_BACKUPS_KEPT {
                let old_ones = &jsons[..jsons.len() - MAX_DB_JSON_BACKUPS_KEPT];
                let bzip_path = cold_dir.join(format!("backups_db_{stamp}.zip"));
                if let Ok(f) = fs::File::create(&bzip_path) {
                    let mut zf = ZipWriter::new(f);
                    for jp in old_ones {
                        if let (Some(name), Ok(bytes)) = (jp.file_name().and_then(|n| n.to_str()), fs::read(jp)) {
                            if zf.start_file(name, opts).is_ok() {
                                let _ = zf.write_all(&bytes);
                                let _ = fs::remove_file(jp);
                                backups_compressed += 1;
                            }
                        }
                    }
                    let _ = zf.finish();
                }
            }
        }
    }

    // 4. Guardar DB limpia y compactar SQLite WAL
    let _ = st.save_database(&db);
    st.vacuum()?;
    let after_bytes = dir_size_bytes(&st.root);

    let before_mb = ((before_bytes as f64) / (1024.0 * 1024.0) * 100.0).round() / 100.0;
    let after_mb = ((after_bytes as f64) / (1024.0 * 1024.0) * 100.0).round() / 100.0;
    let saved_mb = (((before_bytes.saturating_sub(after_bytes)) as f64) / (1024.0 * 1024.0) * 100.0).round() / 100.0;

    append_structured_log(
        &st.log_file(),
        "OK",
        "OPTIMIZE_STORAGE",
        "Archivar fotos descartadas/vendidas con manifiesto reversible y compactar SQLite WAL",
        &format!("{before_mb} MB -> {after_mb} MB (ahorrados {saved_mb} MB · {discarded_archived} desc., {sold_archived} vend., {backups_compressed} backups)"),
    );

    Ok(json!({
        "status": "ok",
        "before_mb": before_mb,
        "after_mb": after_mb,
        "saved_mb": saved_mb,
        "discarded_archived": discarded_archived,
        "sold_archived": sold_archived,
        "backups_compressed": backups_compressed,
        "properties": db.get("properties").cloned().unwrap_or_else(|| json!([]))
    }))
}

#[tauri::command]
pub fn cmd_revert_optimization(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let cold_dir = st.root.join(COLD_ARCHIVE_DIR);
    if !cold_dir.is_dir() {
        return Ok(json!({
            "status": "ok",
            "restored_photos": 0,
            "restored_properties": 0,
            "archives_processed": 0,
            "message": "No hay archivos en frío pendientes de revertir."
        }));
    }

    let mut db = st.load_database()?;
    let mut restored_photos: usize = 0;
    let mut archives_processed: usize = 0;
    let mut touched_folders: std::collections::HashSet<String> = std::collections::HashSet::new();

    let mut zip_files: Vec<PathBuf> = fs::read_dir(&cold_dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            if !p.is_file() {
                return false;
            }
            let name = p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_lowercase();
            name.ends_with(".zip")
                && (name.starts_with("fotos_descartadas_") || name.starts_with("propiedades_vendidas_"))
        })
        .collect();
    zip_files.sort();

    for zp in zip_files {
        let Ok(file) = fs::File::open(&zp) else {
            continue;
        };
        let Ok(mut archive) = ZipArchive::new(file) else {
            continue;
        };
        let is_discarded_zip = zp
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_lowercase()
            .starts_with("fotos_descartadas_");

        let mut manifest_map: std::collections::HashMap<String, Value> = std::collections::HashMap::new();
        for i in 0..archive.len() {
            if let Ok(mut entry) = archive.by_index(i) {
                let ename = match entry.name() {
                    Ok(n) => n.to_string(),
                    Err(_) => continue,
                };
                if ename == "manifest_frio.json" {
                    let mut raw = String::new();
                    if entry.read_to_string(&mut raw).is_ok() {
                        if let Ok(mval) = serde_json::from_str::<Value>(&raw) {
                            if let Some(items) = mval.get("items").and_then(|v| v.as_array()) {
                                for it in items {
                                    if let Some(ek) = it.get("entry").and_then(|v| v.as_str()) {
                                        manifest_map.insert(ek.to_string(), it.clone());
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        let mut archive_restored_any = false;
        for i in 0..archive.len() {
            let Ok(mut entry) = archive.by_index(i) else {
                continue;
            };
            if entry.is_dir() {
                continue;
            }
            let ename = match entry.name() {
                Ok(n) => n.replace('\\', "/"),
                Err(_) => continue,
            };
            if ename == "manifest_frio.json" || ename.contains("..") {
                continue;
            }
            let parts: Vec<&str> = ename.split('/').filter(|s| !s.is_empty()).collect();
            if parts.len() < 2 {
                continue;
            }
            let folder = parts[0].to_string();
            let fname = parts[parts.len() - 1].to_string();
            let mut bytes = Vec::new();
            if entry.read_to_end(&mut bytes).is_err() || bytes.is_empty() {
                continue;
            }

            let target_dir = st.root.join("propiedades").join(&folder).join("fotos");
            let _ = fs::create_dir_all(&target_dir);
            if fs::write(target_dir.join(&fname), &bytes).is_ok() {
                restored_photos += 1;
                archive_restored_any = true;
                touched_folders.insert(folder.clone());

                if let Some(props) = db.get_mut("properties").and_then(|v| v.as_array_mut()) {
                    if let Some(prop) = props.iter_mut().find(|p| {
                        let pf = p
                            .get("folderName")
                            .and_then(|v| v.as_str())
                            .or_else(|| p.get("code").and_then(|v| v.as_str()))
                            .unwrap_or("");
                        pf == folder
                    }) {
                        let mut photos_arr = prop
                            .get("photos")
                            .and_then(|v| v.as_array())
                            .cloned()
                            .unwrap_or_default();
                        let already_present = photos_arr.iter().any(|ph| {
                            ph.get("file").and_then(|v| v.as_str()) == Some(fname.as_str())
                                || ph.get("name").and_then(|v| v.as_str()) == Some(fname.as_str())
                        });
                        if !already_present {
                            let restored_meta = manifest_map
                                .get(&ename)
                                .and_then(|it| it.get("photo"))
                                .cloned()
                                .unwrap_or_else(|| {
                                    json!({
                                        "name": fname,
                                        "file": fname,
                                        "webUrl": format!("/media/{folder}/fotos/{fname}"),
                                        "included": !is_discarded_zip,
                                        "reason": if is_discarded_zip { "Restaurada desde archivo frío (descartada)" } else { "" }
                                    })
                                });
                            photos_arr.push(restored_meta);
                            if let Some(pobj) = prop.as_object_mut() {
                                pobj.insert("photos".into(), Value::Array(photos_arr));
                            }
                        }
                    }
                }
            }
        }
        if archive_restored_any {
            archives_processed += 1;
            let _ = fs::remove_file(&zp);
        }
    }

    let _ = st.save_database(&db);
    append_structured_log(
        &st.log_file(),
        "OK",
        "OPTIMIZE_REVERT",
        "Revertir optimización de espacio restaurando fotos desde archivo_frio/",
        &format!("Restauradas {restored_photos} fotos en {} propiedades ({archives_processed} archivos procesados)", touched_folders.len()),
    );

    Ok(json!({
        "status": "ok",
        "restored_photos": restored_photos,
        "restored_properties": touched_folders.len(),
        "archives_processed": archives_processed,
        "properties": db.get("properties").cloned().unwrap_or_else(|| json!([]))
    }))
}


#[tauri::command]
pub async fn cmd_open_path(
    app: tauri::AppHandle,
    path: String,
    reveal: Option<bool>,
) -> Result<Value, String> {
    let clean = path.trim().to_string();
    if clean.is_empty() {
        return Err("Ruta vacía".into());
    }
    let want_reveal = reveal.unwrap_or(false);

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let app_clone = app.clone();
        tauri::async_runtime::spawn_blocking(move || -> Result<Value, String> {
            let p = PathBuf::from(&clean);
            if want_reveal {
                #[cfg(target_os = "windows")]
                {
                    use std::os::windows::process::CommandExt;
                    let normalize_win = |path_ref: &std::path::Path| -> String {
                        path_ref
                            .to_string_lossy()
                            .replace('/', "\\")
                            .trim_start_matches(r"\\?\")
                            .replace('"', "")
                    };
                    let mut cmd = std::process::Command::new("explorer.exe");
                    if p.is_file() {
                        // explorer.exe exige /select,"C:\ruta con espacios\archivo.zip".
                        // raw_arg evita que Rust envuelva "/select,..." completo entre comillas,
                        // lo cual hacía que Explorer fallara y abriera la carpeta Documentos.
                        let win_file = normalize_win(&p);
                        cmd.raw_arg(format!("/select,\"{}\"", win_file));
                    } else if p.is_dir() {
                        cmd.arg(normalize_win(&p));
                    } else if let Some(parent) = p.parent().filter(|parent| parent.is_dir()) {
                        cmd.arg(normalize_win(parent));
                    } else {
                        cmd.arg(normalize_win(&p));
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
                    app_clone
                        .opener()
                        .open_path(target.to_string_lossy().to_string(), None::<&str>)
                        .map_err(|e| format!("No se pudo abrir la carpeta: {e}"))?;
                    return Ok(json!({ "status": "ok", "revealed": true }));
                }
            }
            app_clone
                .opener()
                .open_path(clean, None::<&str>)
                .map_err(|e| format!("No se pudo abrir el archivo: {e}"))?;
            Ok(json!({ "status": "ok", "revealed": false }))
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        let lower = clean.to_lowercase();
        let mime = if lower.ends_with(".pdf") {
            "application/pdf"
        } else if lower.ends_with(".xlsx") {
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        } else if lower.ends_with(".xls") {
            "application/vnd.ms-excel"
        } else if lower.ends_with(".zip") {
            "application/zip"
        } else if lower.ends_with(".csv") {
            "text/csv"
        } else if lower.ends_with(".txt") {
            "text/plain"
        } else {
            "*/*"
        };
        Ok(json!({
            "status": "ok",
            "mobile_local_path": clean,
            "mime": mime,
            "action": if want_reveal { "share" } else { "view" }
        }))
    }
}

#[tauri::command]
pub async fn cmd_open_url(app: tauri::AppHandle, url: String) -> Result<Value, String> {
    let raw = url.trim();
    if raw.is_empty() || raw == "#" {
        return Err("URL vacía".into());
    }
    let lower = raw.to_lowercase();
    let clean = if lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("mailto:")
        || lower.starts_with("tel:")
    {
        raw.to_string()
    } else if lower.starts_with("www.") {
        format!("https://{raw}")
    } else {
        return Err("Esquema de URL no permitido. Solo se aceptan enlaces http, https, mailto o tel.".into());
    };
    app.opener()
        .open_url(clean, None::<&str>)
        .map_err(|e| format!("No se pudo abrir el enlace: {e}"))?;
    Ok(json!({ "status": "ok" }))
}

#[tauri::command]
pub async fn cmd_pick_folder(app: tauri::AppHandle) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let app_clone = app.clone();
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app_clone.dialog().file().blocking_pick_folder()
        })
        .await
        .map_err(|e| e.to_string())?;

        match picked {
            Some(fp) => {
                // v1.3.5: Usar directamente la carpeta elegida por el usuario sin anidar subcarpeta extra
                let p = fp.into_path().map_err(|e| e.to_string())?;
                let p_str = p.to_string_lossy().to_string();
                let mut cfg = WorkspaceStorage::load_config(&app);
                cfg.workspace_dir = Some(p_str.clone());
                cfg.first_run_configured = Some(true);
                let _ = WorkspaceStorage::import_workspace_config_if_present(&p, &mut cfg);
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
