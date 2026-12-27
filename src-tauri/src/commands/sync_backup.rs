use crate::backups::{
    create_manual_backup_zip_with_password, decode_base64, encode_base64,
    preview_sync_diff_bytes, restore_manual_backup_bytes_with_password,
    restore_selective_backup_bytes, restore_selective_backup_bytes_with_password,
};
use crate::storage::{append_structured_log, WorkspaceStorage};
use chrono::Local;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_dialog::DialogExt;
#[tauri::command]
pub async fn cmd_backup_export(
    app: tauri::AppHandle,
    password: Option<String>,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let (ws_root, cfg, _) = WorkspaceStorage::resolve_workspace_for_app(&app);
    let active_entry = crate::profiles::get_active_profile_entry(&ws_root, &cfg).ok().map(|(_, e)| e);
    let profile_id = active_entry.as_ref().map(|e| e.id.clone()).unwrap_or_else(|| "principal".to_string());
    let profile_name = active_entry.as_ref().map(|e| e.name.clone()).unwrap_or_else(|| "Principal".to_string());
    let mut clean_pass = password
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    if clean_pass.is_none() {
        if active_entry.as_ref().map(|e| e.encrypted).unwrap_or(false) {
            clean_pass = crate::profiles::get_unlocked_password_in_ram(&profile_id);
        }
    }

    if WorkspaceStorage::is_mobile() {
        let (zip_path, count, bytes, encrypted) =
            create_manual_backup_zip_with_password(&st, Some(&cfg), clean_pass.as_deref())?;
        let zip_fname = zip_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("HADRON_Backup.zip");
        let _ = WorkspaceStorage::mirror_file_to_public("backups_manuales", zip_fname, &bytes);
        crate::profiles::append_backup_history(
            &ws_root,
            crate::profiles::BackupHistoryEntry {
                profile_id: profile_id.clone(),
                profile_name: profile_name.clone(),
                filename: zip_fname.to_string(),
                path: zip_path.to_string_lossy().to_string(),
                encrypted,
                count,
                created_at: chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
            },
        );
        append_structured_log(
            &st.log_file(),
            "OK",
            "BACKUP_EXPORT",
            "Generar backup ZIP local y compartir en móvil",
            &format!(
                "Archivo {} ({count} propiedades, {} bytes, cifrado={encrypted})",
                zip_fname,
                bytes.len()
            ),
        );
        let mut resp = json!({
            "status": "ok",
            "filename": zip_fname,
            "path": zip_path.to_string_lossy(),
            "folder": zip_path.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
            "count": count,
            "encrypted": encrypted,
            "profile_id": profile_id,
            "profile_name": profile_name,
            "is_mobile": true,
            "inside_workspace_warning": false
        });
        if let Some(obj) = resp.as_object_mut() {
            obj.insert("zip_base64".into(), json!(crate::backups::encode_base64(&bytes)));
        }
        return Ok(resp);
    }

    let suffix = if clean_pass.is_some() { "_CIFRADO" } else { "" };
    let safe_prof_name = crate::profiles::sanitize_profile_id(&profile_name);
    let default_name = format!(
        "HADRON_Backup_{}_{}{suffix}.zip",
        safe_prof_name,
        chrono::Local::now().format("%Y%m%d_%H%M%S")
    );
    let default_dir = dirs::desktop_dir()
        .or_else(dirs::document_dir)
        .unwrap_or_else(|| st.root.parent().unwrap_or(&st.root).to_path_buf());

    let app_clone = app.clone();
    let default_name_clone = default_name.clone();
    let default_dir_clone = default_dir.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        app_clone
            .dialog()
            .file()
            .set_title("Guardar Backup HADRON (recomendado fuera de la carpeta de datos)")
            .set_directory(default_dir_clone)
            .set_file_name(&default_name_clone)
            .add_filter("Backup HADRON (.zip)", &["zip"])
            .blocking_save_file()
    })
    .await
    .map_err(|e| format!("Error abriendo selector de guardado: {e}"))?;

    let Some(file_path) = picked else {
        return Ok(json!({ "status": "cancelled", "cancelled": true }));
    };

    let mut chosen_path = file_path
        .into_path()
        .map_err(|_| "La ubicación elegida no es una ruta local válida.".to_string())?;
    if chosen_path.extension().and_then(|e| e.to_str()).map(|e| !e.eq_ignore_ascii_case("zip")).unwrap_or(true) {
        chosen_path.set_extension("zip");
    }

    let (temp_zip_path, count, bytes, encrypted) =
        create_manual_backup_zip_with_password(&st, Some(&cfg), clean_pass.as_deref())?;
    if chosen_path != temp_zip_path {
        crate::storage::atomic_write_bytes(&chosen_path, &bytes)?;
        let _ = fs::remove_file(&temp_zip_path);
    }

    let inside_workspace = chosen_path.starts_with(&st.root);
    let fname = chosen_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("backup.zip")
        .to_string();

    append_structured_log(
        &st.log_file(),
        "OK",
        "BACKUP_EXPORT",
        "Generar backup ZIP en destino elegido por el usuario",
        &format!(
            "Archivo {} en {} ({count} propiedades, {} bytes, cifrado={encrypted}, dentro_workspace={inside_workspace})",
            fname,
            chosen_path.display(),
            bytes.len()
        ),
    );

    crate::profiles::append_backup_history(
        &ws_root,
        crate::profiles::BackupHistoryEntry {
            profile_id: profile_id.clone(),
            profile_name: profile_name.clone(),
            filename: fname.clone(),
            path: chosen_path.to_string_lossy().to_string(),
            encrypted,
            count,
            created_at: chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
        },
    );

    Ok(json!({
        "status": "ok",
        "filename": fname,
        "path": chosen_path.to_string_lossy(),
        "folder": chosen_path.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
        "count": count,
        "encrypted": encrypted,
        "profile_id": profile_id,
        "profile_name": profile_name,
        "is_mobile": false,
        "inside_workspace_warning": inside_workspace
    }))
}

#[tauri::command]
pub async fn cmd_backup_restore(
    app: tauri::AppHandle,
    password: Option<String>,
    zip_path: Option<String>,
) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let path_buf: PathBuf = if let Some(zp) = zip_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            PathBuf::from(zp)
        } else {
            let app_clone = app.clone();
            let picked = tauri::async_runtime::spawn_blocking(move || {
                app_clone
                    .dialog()
                    .file()
                    .add_filter("Backups ZIP", &["zip"])
                    .blocking_pick_file()
            })
            .await
            .map_err(|e| e.to_string())?;
            let Some(file_path) = picked else {
                return Ok(json!({ "status": "cancelled" }));
            };
            file_path
                .into_path()
                .map_err(|e| format!("Ruta inválida: {e}"))?
        };
        let bytes = fs::read(&path_buf).map_err(|e| format!("No se pudo leer el .ZIP: {e}"))?;
        let name = path_buf
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("backup.zip")
            .to_string();
        let st = WorkspaceStorage::for_app(&app)?;
        let res = match restore_manual_backup_bytes_with_password(
            &bytes,
            &name,
            password.as_deref(),
            &st,
            Some(&app),
        ) {
            Ok(v) => v,
            Err(e) if e == crate::security::ENCRYPTED_PASSWORD_REQUIRED_ERR => {
                return Ok(json!({
                    "status": "password_required",
                    "zip_path": path_buf.to_string_lossy(),
                    "filename": name
                }));
            }
            Err(e) => return Err(e),
        };
        append_structured_log(
            &st.log_file(),
            "OK",
            "BACKUP_RESTORE",
            "Restaurar ZIP en SQLite con snapshot previo y migración v1->v2",
            &format!(
                "Restaurado {} ({} props)",
                path_buf.to_string_lossy(),
                res.get("count").and_then(|v| v.as_u64()).unwrap_or(0)
            ),
        );
        Ok(res)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, password, zip_path);
        Ok(json!({ "status": "use_file_picker" }))
    }
}

#[tauri::command]
pub fn cmd_backup_restore_bytes(
    app: tauri::AppHandle,
    filename: String,
    zip_base64: String,
    password: Option<String>,
) -> Result<Value, String> {
    let bytes = decode_base64(&zip_base64)?;
    let st = WorkspaceStorage::for_app(&app)?;
    let name = if filename.trim().is_empty() {
        "backup.zip"
    } else {
        filename.trim()
    };
    let res = match restore_manual_backup_bytes_with_password(
        &bytes,
        name,
        password.as_deref(),
        &st,
        Some(&app),
    ) {
        Ok(v) => v,
        Err(e) if e == crate::security::ENCRYPTED_PASSWORD_REQUIRED_ERR => {
            return Ok(json!({
                "status": "password_required",
                "filename": name
            }));
        }
        Err(e) => return Err(e),
    };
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
pub async fn cmd_backup_restore_selective(
    app: tauri::AppHandle,
    modules: Vec<String>,
    mode: Option<String>,
    password: Option<String>,
    zip_path: Option<String>,
) -> Result<Value, String> {
    let eff_mode = mode.unwrap_or_else(|| "merge".to_string());
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let path_buf: PathBuf = if let Some(zp) = zip_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            PathBuf::from(zp)
        } else {
            let app_clone = app.clone();
            let picked = tauri::async_runtime::spawn_blocking(move || {
                app_clone
                    .dialog()
                    .file()
                    .add_filter("Backups ZIP", &["zip"])
                    .blocking_pick_file()
            })
            .await
            .map_err(|e| e.to_string())?;
            let Some(file_path) = picked else {
                return Ok(json!({ "status": "cancelled" }));
            };
            file_path
                .into_path()
                .map_err(|e| format!("Ruta inválida: {e}"))?
        };
        let bytes = fs::read(&path_buf).map_err(|e| format!("No se pudo leer el .ZIP: {e}"))?;
        let name = path_buf
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("backup.zip")
            .to_string();
        let st = WorkspaceStorage::for_app(&app)?;
        let res = match restore_selective_backup_bytes_with_password(
            &bytes,
            &name,
            &modules,
            &eff_mode,
            password.as_deref(),
            &st,
            Some(&app),
        ) {
            Ok(v) => v,
            Err(e) if e == crate::security::ENCRYPTED_PASSWORD_REQUIRED_ERR => {
                return Ok(json!({
                    "status": "password_required",
                    "zip_path": path_buf.to_string_lossy(),
                    "filename": name
                }));
            }
            Err(e) => return Err(e),
        };
        append_structured_log(
            &st.log_file(),
            "OK",
            "BACKUP_RESTORE_SELECTIVE",
            "Recuperación selectiva de emergencia desde backup .ZIP",
            &format!(
                "Módulos {:?} (modo {}) desde {}",
                modules,
                eff_mode,
                path_buf.to_string_lossy()
            ),
        );
        Ok(res)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, modules, eff_mode, password, zip_path);
        Ok(json!({ "status": "use_file_picker" }))
    }
}

#[tauri::command]
pub fn cmd_backup_restore_selective_bytes(
    app: tauri::AppHandle,
    filename: String,
    zip_base64: String,
    modules: Vec<String>,
    mode: Option<String>,
    password: Option<String>,
) -> Result<Value, String> {
    let bytes = decode_base64(&zip_base64)?;
    let st = WorkspaceStorage::for_app(&app)?;
    let name = if filename.trim().is_empty() {
        "backup.zip"
    } else {
        filename.trim()
    };
    let eff_mode = mode.unwrap_or_else(|| "merge".to_string());
    let res = match restore_selective_backup_bytes_with_password(
        &bytes,
        name,
        &modules,
        &eff_mode,
        password.as_deref(),
        &st,
        Some(&app),
    ) {
        Ok(v) => v,
        Err(e) if e == crate::security::ENCRYPTED_PASSWORD_REQUIRED_ERR => {
            return Ok(json!({
                "status": "password_required",
                "filename": name
            }));
        }
        Err(e) => return Err(e),
    };
    append_structured_log(
        &st.log_file(),
        "OK",
        "BACKUP_RESTORE_SELECTIVE_BYTES",
        "Recuperación selectiva de emergencia desde ZIP en memoria",
        &format!("Módulos {:?} (modo {}) desde {name}", modules, eff_mode),
    );
    Ok(res)
}


#[tauri::command]
pub async fn cmd_sync_preview_zip(app: tauri::AppHandle) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let app_clone = app.clone();
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app_clone
                .dialog()
                .file()
                .add_filter("Paquete HADRON (.ZIP)", &["zip"])
                .blocking_pick_file()
        })
        .await
        .map_err(|e| e.to_string())?;

        let Some(file_path) = picked else {
            return Ok(json!({ "status": "cancelled" }));
        };
        let path_buf: PathBuf = file_path
            .into_path()
            .map_err(|e| format!("Ruta inválida: {e}"))?;
        let bytes = fs::read(&path_buf)
            .map_err(|e| format!("No se pudo leer el paquete .ZIP: {e}"))?;
        let name = path_buf
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("sync_package.zip");
        let st = WorkspaceStorage::for_app(&app)?;
        let mut res = preview_sync_diff_bytes(&bytes, name, &st)?;
        if let Some(obj) = res.as_object_mut() {
            obj.insert("zip_path".into(), json!(path_buf.to_string_lossy()));
        }
        Ok(res)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Ok(json!({ "status": "use_file_picker" }))
    }
}

#[tauri::command]
pub fn cmd_sync_preview_bytes(
    app: tauri::AppHandle,
    filename: String,
    zip_base64: String,
) -> Result<Value, String> {
    let bytes = decode_base64(&zip_base64)?;
    let st = WorkspaceStorage::for_app(&app)?;
    let name = if filename.trim().is_empty() {
        "sync_package.zip"
    } else {
        filename.trim()
    };
    preview_sync_diff_bytes(&bytes, name, &st)
}

#[tauri::command]
pub fn cmd_sync_apply_zip(
    app: tauri::AppHandle,
    zip_path: String,
    modules: Vec<String>,
    mode: Option<String>,
) -> Result<Value, String> {
    let clean = zip_path.trim();
    if clean.is_empty() {
        return Err("Ruta de paquete .ZIP vacía".into());
    }
    let st = WorkspaceStorage::for_app(&app)?;
    let eff_mode = mode.unwrap_or_else(|| "smart_merge".to_string());
    let path_buf = PathBuf::from(clean);
    let bytes = fs::read(&path_buf)
        .map_err(|e| format!("No se pudo leer el paquete .ZIP: {e}"))?;
    let name = path_buf
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("sync_package.zip");
    let res = restore_selective_backup_bytes(&bytes, name, &modules, &eff_mode, &st, Some(&app))?;
    append_structured_log(
        &st.log_file(),
        "OK",
        "SYNC_PULL_APPLY",
        "Sincronización Pull aplicada tras Diff Preview",
        &format!("Módulos {:?} (modo {}) desde {}", modules, eff_mode, clean),
    );
    Ok(res)
}

#[tauri::command]
pub fn cmd_lan_start(app: tauri::AppHandle, device_name: Option<String>) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    crate::lan_sync::start_lan_receiver(&st, device_name)
}

#[tauri::command]
pub fn cmd_lan_stop() -> Result<Value, String> {
    Ok(crate::lan_sync::stop_lan_receiver())
}

#[tauri::command]
pub fn cmd_lan_status() -> Result<Value, String> {
    Ok(crate::lan_sync::get_lan_status())
}

#[tauri::command]
pub fn cmd_lan_discover() -> Result<Value, String> {
    crate::lan_sync::discover_lan_peers()
}

#[tauri::command]
pub fn cmd_lan_push(
    app: tauri::AppHandle,
    target_ip: String,
    target_port: u16,
    pin: String,
    sender_name: Option<String>,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let cfg = WorkspaceStorage::load_config(&app);
    crate::lan_sync::push_to_lan_peer(&st, Some(&cfg), &target_ip, target_port, &pin, sender_name)
}

#[tauri::command]
pub fn cmd_lan_accept_transfer(app: tauri::AppHandle, transfer_id: String) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    crate::lan_sync::accept_pending_transfer(&st, &transfer_id)
}

#[tauri::command]
pub fn cmd_lan_reject_transfer(transfer_id: String) -> Result<Value, String> {
    crate::lan_sync::reject_pending_transfer(&transfer_id)
}

#[tauri::command]
pub fn cmd_p2p_status(app: tauri::AppHandle) -> Result<Value, String> {
    Ok(crate::p2p_sync::get_p2p_status(&app))
}

#[tauri::command]
pub async fn cmd_p2p_create_ticket(
    app: tauri::AppHandle,
    device_name: Option<String>,
) -> Result<Value, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::p2p_sync::create_pairing_ticket(&app_clone, device_name)
    })
    .await
    .map_err(|e| format!("Error generando ticket P2P: {e}"))?
}

#[tauri::command]
pub async fn cmd_p2p_pair_ticket(app: tauri::AppHandle, ticket: String) -> Result<Value, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::p2p_sync::pair_with_ticket(&app_clone, &ticket)
    })
    .await
    .map_err(|e| format!("Error vinculando dispositivo P2P: {e}"))?
}

#[tauri::command]
pub async fn cmd_p2p_sync_now(app: tauri::AppHandle) -> Result<Value, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || crate::p2p_sync::sync_now(&app_clone))
        .await
        .map_err(|e| format!("Error ejecutando sincronización P2P: {e}"))?
}

#[tauri::command]
pub fn cmd_p2p_unpair(app: tauri::AppHandle, endpoint_id: String) -> Result<Value, String> {
    crate::p2p_sync::unpair_peer(&app, &endpoint_id)
}

#[tauri::command]
pub fn cmd_p2p_set_auto_sync(app: tauri::AppHandle, enabled: bool) -> Result<Value, String> {
    crate::p2p_sync::set_auto_sync(&app, enabled)
}

#[tauri::command]
pub fn cmd_p2p_set_metered(metered: bool) -> Result<Value, String> {
    Ok(crate::p2p_sync::set_metered_network(metered))
}
