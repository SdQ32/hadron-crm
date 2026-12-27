use crate::backups::{
    create_manual_backup_zip_with_password, decode_base64, encode_base64,
    preview_sync_diff_bytes, restore_manual_backup_bytes_with_password,
    restore_selective_backup_bytes, restore_selective_backup_bytes_with_password,
};
use crate::exports::{export_excel_by_kind, list_exports_history};
use crate::pdf_export::{export_commercial_pdf, export_exposure_pdf};
use crate::parser_media::{clean_services_with_context, extract_property_factors, ingest_named_buffers, ingest_paths, sanitize_property_description, split_and_clean_features_and_surfaces};
use crate::constants::{
    COLD_ARCHIVE_DIR, DEFAULT_LOG_LIMIT, MAX_DB_JSON_BACKUPS_KEPT, MAX_LOG_LIMIT, MIN_LOG_LIMIT,
};
use crate::storage::{
    append_log_line, append_structured_log, WorkspaceStorage, APP_VERSION,
};
use chrono::Local;
use serde::Deserialize;
use serde_json::{json, Value};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tauri::Emitter;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

#[derive(Deserialize)]
pub struct UploadedFilePayload {
    pub name: String,
    pub base64: String,
}

fn sanitize_filename(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("archivo");
    let clean: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if clean.is_empty() {
        "archivo".to_string()
    } else {
        clean
    }
}

fn ensure_property_defaults(obj: &mut serde_json::Map<String, Value>, code: &str) {
    if !obj
        .get("folderName")
        .and_then(|v| v.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
    {
        obj.insert("folderName".into(), json!(code));
    }
    if !obj.get("photos").map(|v| v.is_array()).unwrap_or(false) {
        obj.insert("photos".into(), json!([]));
    }
    if !obj.get("tracking").map(|v| v.is_object()).unwrap_or(false) {
        obj.insert(
            "tracking".into(),
            json!({ "visitPeriods": [], "channels": {}, "monthly": [] }),
        );
    } else if let Some(trk) = obj.get_mut("tracking").and_then(|v| v.as_object_mut()) {
        if !trk
            .get("visitPeriods")
            .map(|v| v.is_array())
            .unwrap_or(false)
        {
            trk.insert("visitPeriods".into(), json!([]));
        }
        if !trk.get("channels").map(|v| v.is_object()).unwrap_or(false) {
            trk.insert("channels".into(), json!({}));
        }
        if !trk.get("monthly").map(|v| v.is_array()).unwrap_or(false) {
            trk.insert("monthly".into(), json!([]));
        }
    }
}

#[tauri::command]
pub fn cmd_load_state(app: tauri::AppHandle) -> Result<Value, String> {
    let (ws_root, cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    let default_ws = WorkspaceStorage::default_workspace_for_app(&app);
    let base_url = WorkspaceStorage::effective_base_url(&cfg);

    let (profile_root, active_entry, profile_locked, profiles_list_val, auto_lock_minutes) = if needs_setup {
        (ws_root.clone(), None, false, json!([]), 0u32)
    } else {
        let reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
        let (p_root, entry, locked) = crate::profiles::resolve_active_profile_root(&ws_root, &cfg)?;
        let list: Vec<Value> = reg
            .profiles
            .iter()
            .map(|p| crate::profiles::serialize_profile_public(p, &ws_root, p.id == entry.id))
            .collect();
        (p_root, Some(entry), locked, Value::Array(list), reg.auto_lock_minutes)
    };

    let mut db = if needs_setup || profile_locked {
        WorkspaceStorage::empty_state_payload(&profile_root)
    } else {
        let st = WorkspaceStorage::new(profile_root.clone())?;
        let mut loaded = st.load_database()?;
        if let Some(arr) = loaded.get_mut("properties").and_then(|v| v.as_array_mut()) {
            for p in arr.iter_mut() {
                let code = p
                    .get("code")
                    .and_then(|v| v.as_str())
                    .unwrap_or("RAIZ-0001")
                    .to_string();
                if let Some(obj) = p.as_object_mut() {
                    ensure_property_defaults(obj, &code);
                }
            }
        }
        loaded
    };

    let effective_agency = active_entry
        .as_ref()
        .and_then(|e| e.agency_override.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| cfg.broker_agency.clone().unwrap_or_default());
    let effective_credential = active_entry
        .as_ref()
        .and_then(|e| e.credential_override.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| cfg.broker_credential.clone().unwrap_or_default());
    let active_profile_val = active_entry
        .as_ref()
        .map(|e| crate::profiles::serialize_profile_public(e, &ws_root, true))
        .unwrap_or(Value::Null);

    if let Some(obj) = db.as_object_mut() {
        obj.insert("version".into(), json!(APP_VERSION));
        obj.insert("workspace_dir".into(), json!(profile_root.to_string_lossy()));
        obj.insert("profile_locked".into(), json!(profile_locked));
        obj.insert("active_profile".into(), active_profile_val.clone());
        obj.insert("profiles".into(), profiles_list_val.clone());
        obj.insert(
            "config".into(),
            json!({
                "workspace_dir": ws_root.to_string_lossy(),
                "active_profile_dir": profile_root.to_string_lossy(),
                "default_workspace_dir": default_ws.to_string_lossy(),
                "autosave_seconds": cfg.autosave_seconds.unwrap_or(30),
                "needs_workspace_setup": needs_setup,
                "is_mobile": WorkspaceStorage::is_mobile(),
                "base_url": base_url,
                "gemini_api_key": cfg.gemini_api_key.clone().unwrap_or_default(),
                "gemini_model": cfg.gemini_model.clone().unwrap_or_else(|| "gemini-3.8-flash".into()),
                "broker_agency": effective_agency,
                "broker_credential": effective_credential,
                "agency_code_prefix": cfg.agency_code_prefix.clone().unwrap_or_default(),
                "external_crms": cfg.external_crms.clone().unwrap_or_default(),
                "profile_locked": profile_locked,
                "active_profile": active_profile_val,
                "profiles": profiles_list_val,
                "profile_auto_lock_minutes": auto_lock_minutes,
                "needs_profile_setup": !WorkspaceStorage::has_configured_profile(&cfg)
            }),
        );
    }
    Ok(db)
}

const AUTO_COLD_MIN_BYTES: u64 = 28 * 1024;

fn build_lightweight_thumbnail(raw_bytes: &[u8]) -> Option<Vec<u8>> {
    let img = image::load_from_memory(raw_bytes).ok()?;
    let thumb = img.thumbnail(360, 360).to_rgb8();
    let mut out: Vec<u8> = Vec::new();
    let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 58);
    enc.encode(
        thumb.as_raw(),
        thumb.width(),
        thumb.height(),
        image::ExtendedColorType::Rgb8,
    )
    .ok()?;
    if !out.is_empty() && out.len() < raw_bytes.len() {
        Some(out)
    } else {
        None
    }
}

fn read_cold_photo_from_zip(zip_path: &Path, entry_name: &str) -> Option<Vec<u8>> {
    let file = fs::File::open(zip_path).ok()?;
    let mut archive = ZipArchive::new(file).ok()?;
    let mut entry = archive.by_name(entry_name).ok()?;
    let mut buf = Vec::new();
    entry.read_to_end(&mut buf).ok()?;
    if buf.is_empty() {
        None
    } else {
        Some(buf)
    }
}

fn restore_cold_photo_from_archive(
    cold_dir: &Path,
    preferred_zip: &str,
    folder: &str,
    fname: &str,
) -> Option<Vec<u8>> {
    let entry_name = format!("{folder}/{fname}");
    if !preferred_zip.is_empty() && !preferred_zip.contains("..") {
        let preferred_path = cold_dir.join(preferred_zip);
        if preferred_path.is_file() {
            if let Some(bytes) = read_cold_photo_from_zip(&preferred_path, &entry_name) {
                return Some(bytes);
            }
        }
    }
    let mut zips: Vec<PathBuf> = fs::read_dir(cold_dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.starts_with("fotos_frias_auto_") && n.ends_with(".zip"))
                    .unwrap_or(false)
        })
        .collect();
    zips.sort();
    zips.reverse();
    for zp in zips {
        if let Some(bytes) = read_cold_photo_from_zip(&zp, &entry_name) {
            return Some(bytes);
        }
    }
    None
}

/// Comprime automáticamente en frío (ZIP nivel 9 en `archivo_frio/`) las fotos pesadas
/// descartadas (`included == false`) o secundarias de propiedades Vendidas (preservando la portada HD),
/// dejando en disco un thumbnail liviano para que la galería siga mostrándolas sin romperse.
/// Si el usuario vuelve a incluir una foto o reactiva una propiedad vendida, restaura su original HD.
fn auto_compress_cold_photos(st: &WorkspaceStorage, db: &mut Value) -> (usize, usize) {
    let cold_dir = st.root.join(COLD_ARCHIVE_DIR);
    let mut restored_count: usize = 0;

    struct PendingArchive {
        prop_idx: usize,
        photo_idx: usize,
        code: String,
        folder: String,
        fname: String,
        entry_name: String,
        reason: String,
        disk_path: PathBuf,
        raw_bytes: Vec<u8>,
        thumb_bytes: Vec<u8>,
    }

    let mut pending: Vec<PendingArchive> = Vec::new();

    if let Some(props) = db.get_mut("properties").and_then(|v| v.as_array_mut()) {
        for (prop_idx, prop) in props.iter_mut().enumerate() {
            let code = prop
                .get("code")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let folder = prop
                .get("folderName")
                .and_then(|v| v.as_str())
                .or_else(|| prop.get("code").and_then(|v| v.as_str()))
                .unwrap_or("")
                .trim()
                .to_string();
            if folder.is_empty() {
                continue;
            }
            let market_status = prop
                .get("tracking")
                .and_then(|t| t.get("marketStatus"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_lowercase();
            let is_sold = market_status == "vendida" || market_status == "vendido";

            let cover_fname = prop
                .get("photos")
                .and_then(|v| v.as_array())
                .and_then(|arr| {
                    arr.iter()
                        .find(|ph| {
                            ph.get("included").and_then(|v| v.as_bool()).unwrap_or(true)
                                && ph.get("cover").and_then(|v| v.as_bool()).unwrap_or(false)
                        })
                        .or_else(|| {
                            arr.iter().find(|ph| {
                                ph.get("included").and_then(|v| v.as_bool()).unwrap_or(true)
                            })
                        })
                })
                .and_then(|ph| {
                    ph.get("file")
                        .and_then(|v| v.as_str())
                        .or_else(|| ph.get("name").and_then(|v| v.as_str()))
                })
                .unwrap_or("")
                .to_string();

            if let Some(photos) = prop.get_mut("photos").and_then(|v| v.as_array_mut()) {
                for (photo_idx, ph) in photos.iter_mut().enumerate() {
                    let fname = ph
                        .get("file")
                        .and_then(|v| v.as_str())
                        .or_else(|| ph.get("name").and_then(|v| v.as_str()))
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    if fname.is_empty() || fname.contains("..") || fname.contains('/') || fname.contains('\\') {
                        continue;
                    }
                    let included = ph.get("included").and_then(|v| v.as_bool()).unwrap_or(true);
                    let already_cold = ph
                        .get("cold_archived")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let should_be_cold = !included || (is_sold && fname != cover_fname);

                    let p1 = st.root.join("propiedades").join(&folder).join("fotos").join(&fname);
                    let p2 = st.root.join("propiedades").join(&folder).join(&fname);
                    let target_opt = if p1.is_file() {
                        Some(p1.clone())
                    } else if p2.is_file() {
                        Some(p2.clone())
                    } else {
                        None
                    };

                    if should_be_cold && !already_cold {
                        if let Some(disk_path) = target_opt {
                            if let Ok(meta) = fs::metadata(&disk_path) {
                                if meta.len() > AUTO_COLD_MIN_BYTES {
                                    if let Ok(raw_bytes) = fs::read(&disk_path) {
                                        if let Some(thumb_bytes) = build_lightweight_thumbnail(&raw_bytes) {
                                            let reason = if !included {
                                                "discarded".to_string()
                                            } else {
                                                "sold_secondary".to_string()
                                            };
                                            let entry_name = format!("{folder}/{fname}");
                                            pending.push(PendingArchive {
                                                prop_idx,
                                                photo_idx,
                                                code: code.clone(),
                                                folder: folder.clone(),
                                                fname: fname.clone(),
                                                entry_name,
                                                reason,
                                                disk_path,
                                                raw_bytes,
                                                thumb_bytes,
                                            });
                                        }
                                    }
                                }
                            }
                        }
                    } else if !should_be_cold && already_cold {
                        let preferred_zip = ph
                            .get("cold_archive")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        if let Some(hd_bytes) = restore_cold_photo_from_archive(&cold_dir, &preferred_zip, &folder, &fname) {
                            let dest = target_opt.unwrap_or(p1);
                            if let Some(parent) = dest.parent() {
                                let _ = fs::create_dir_all(parent);
                            }
                            if fs::write(&dest, &hd_bytes).is_ok() {
                                if let Some(obj) = ph.as_object_mut() {
                                    obj.remove("cold_archived");
                                    obj.remove("cold_archive");
                                    obj.remove("cold_original_bytes");
                                    obj.remove("cold_thumb_bytes");
                                }
                                restored_count += 1;
                            }
                        }
                    }
                }
            }
        }
    }

    let mut archived_count: usize = 0;
    if !pending.is_empty() && fs::create_dir_all(&cold_dir).is_ok() {
        let stamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
        let zip_name = format!("fotos_frias_auto_{stamp}.zip");
        let zip_path = cold_dir.join(&zip_name);
        let opts = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .compression_level(Some(9));

        let manifest_items: Vec<Value> = pending
            .iter()
            .map(|item| {
                json!({
                    "code": item.code,
                    "folder": item.folder,
                    "file": item.fname,
                    "entry": item.entry_name,
                    "reason": item.reason,
                    "original_bytes": item.raw_bytes.len(),
                    "thumb_bytes": item.thumb_bytes.len()
                })
            })
            .collect();

        let write_ok = (|| -> Result<(), String> {
            let f = fs::File::create(&zip_path).map_err(|e| e.to_string())?;
            let mut zf = ZipWriter::new(f);
            zf.start_file("manifest_frio.json", opts)
                .map_err(|e| e.to_string())?;
            let manifest_json = serde_json::to_string_pretty(&json!({
                "type": "auto_cold_thumbnails",
                "created_at": Local::now().to_rfc3339(),
                "items": manifest_items
            }))
            .unwrap_or_default();
            zf.write_all(manifest_json.as_bytes())
                .map_err(|e| e.to_string())?;
            for item in &pending {
                zf.start_file(&item.entry_name, opts)
                    .map_err(|e| e.to_string())?;
                zf.write_all(&item.raw_bytes).map_err(|e| e.to_string())?;
            }
            zf.finish().map_err(|e| e.to_string())?;
            Ok(())
        })()
        .is_ok();

        if write_ok {
            if let Some(props) = db.get_mut("properties").and_then(|v| v.as_array_mut()) {
                for item in &pending {
                    if fs::write(&item.disk_path, &item.thumb_bytes).is_ok() {
                        if let Some(ph) = props
                            .get_mut(item.prop_idx)
                            .and_then(|p| p.get_mut("photos"))
                            .and_then(|arr| arr.as_array_mut())
                            .and_then(|arr| arr.get_mut(item.photo_idx))
                            .and_then(|v| v.as_object_mut())
                        {
                            ph.insert("cold_archived".into(), json!(true));
                            ph.insert("cold_archive".into(), json!(zip_name));
                            ph.insert("cold_original_bytes".into(), json!(item.raw_bytes.len()));
                            ph.insert("cold_thumb_bytes".into(), json!(item.thumb_bytes.len()));
                        }
                        archived_count += 1;
                    }
                }
            }
        }
    }

    (archived_count, restored_count)
}

#[tauri::command]
pub fn cmd_save_state(app: tauri::AppHandle, mut payload: Value) -> Result<Value, String> {
    let (root, _, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Ok(json!({ "status": "ok", "skipped": "awaiting_workspace_setup" }));
    }
    let st = WorkspaceStorage::new(root)?;
    let (cold_archived, cold_restored) = auto_compress_cold_photos(&st, &mut payload);
    if cold_archived > 0 || cold_restored > 0 {
        append_structured_log(
            &st.log_file(),
            "OK",
            "AUTO_COLD_PHOTOS",
            "Compresión automática en frío con thumbnails livianos y restauración HD bajo demanda",
            &format!(
                "Archivadas en frío: {cold_archived} foto(s) · Restauradas a HD: {cold_restored} foto(s)"
            ),
        );
    }
    let updated_at = st.save_database(&payload)?;
    crate::p2p_sync::notify_local_change();
    Ok(json!({
        "status": "ok",
        "updated_at": updated_at,
        "cold_archived": cold_archived,
        "cold_restored": cold_restored
    }))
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
        .unwrap_or_else(|| {
            format!(
                "prop_{}_{}",
                code.to_lowercase(),
                Local::now().timestamp_millis()
            )
        });

    if let Some(obj) = prop.as_object_mut() {
        obj.insert("code".into(), json!(code));
        obj.insert("id".into(), json!(prop_id));
        ensure_property_defaults(obj, &code);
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
        "Crear propiedad en SQLite con tracking.visitPeriods y devolver properties",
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
pub fn cmd_upload_property_photos(
    app: tauri::AppHandle,
    code: String,
    files: Vec<UploadedFilePayload>,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let mut db = st.load_database()?;
    let mut added: usize = 0;

    if let Some(arr) = db.get_mut("properties").and_then(|v| v.as_array_mut()) {
        if let Some(prop) = arr
            .iter_mut()
            .find(|p| p.get("code").and_then(|v| v.as_str()) == Some(code.as_str()))
        {
            if let Some(obj) = prop.as_object_mut() {
                ensure_property_defaults(obj, &code);
                let folder_name = obj
                    .get("folderName")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&code)
                    .to_string();
                let photo_dir = st.root.join("propiedades").join(&folder_name).join("fotos").join("general");
                fs::create_dir_all(&photo_dir).map_err(|e| format!("Error creando carpeta de fotos: {e}"))?;

                let mut photos_arr = obj
                    .get("photos")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();

                for (idx, f) in files.iter().enumerate() {
                    let bytes = decode_base64(&f.base64)?;
                    let safe = sanitize_filename(&f.name);
                    let final_name = format!(
                        "{}_{}_{}",
                        Local::now().format("%Y%m%d%H%M%S"),
                        idx + 1,
                        safe
                    );
                    fs::write(photo_dir.join(&final_name), &bytes)
                        .map_err(|e| format!("No se pudo guardar foto {final_name}: {e}"))?;
                    photos_arr.push(json!({
                        "file": format!("general/{final_name}"),
                        "category": "General",
                        "included": true,
                        "isCover": photos_arr.is_empty()
                    }));
                    added += 1;
                }
                obj.insert("photos".into(), Value::Array(photos_arr));
            }
        } else {
            return Err(format!("No se encontró la propiedad {code}"));
        }
    }

    st.save_database(&db)?;
    let reloaded = st.load_database()?;
    let props = reloaded
        .get("properties")
        .cloned()
        .unwrap_or_else(|| json!([]));

    append_structured_log(
        &st.log_file(),
        "OK",
        "UPLOAD_PHOTOS",
        "Guardar fotos en propiedades/<folderName> y devolver properties",
        &format!("Se agregaron {added} foto(s) a {code}"),
    );

    Ok(json!({
        "status": "ok",
        "added": added,
        "properties": props
    }))
}

fn photo_category_slug(cat: &str) -> String {
    let folded = crate::text_cleaners::fold_spanish_accents(cat);
    let mut slug = String::new();
    let mut prev_us = false;
    for ch in folded.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch);
            prev_us = false;
        } else if !prev_us && !slug.is_empty() {
            slug.push('_');
            prev_us = true;
        }
    }
    let clean = slug.trim_matches('_').to_string();
    if clean.is_empty() { "general".to_string() } else { clean }
}

fn sanitize_rel_photo_parts(raw: &str) -> Vec<String> {
    raw.split(|c| c == '/' || c == '\\')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && *s != "." && *s != "..")
        .map(|s| s.to_string())
        .collect()
}

fn is_supported_photo_filename(name: &str) -> bool {
    let low = name.to_lowercase();
    low.ends_with(".jpg")
        || low.ends_with(".jpeg")
        || low.ends_with(".png")
        || low.ends_with(".webp")
        || low.ends_with(".gif")
        || low.ends_with(".avif")
}

fn find_file_recursive_ci(dir: &Path, target_lower: &str, depth: usize) -> Option<PathBuf> {
    if depth == 0 || !dir.is_dir() {
        return None;
    }
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
            if let Some(nm) = p.file_name().and_then(|s| s.to_str()) {
                if nm.to_lowercase() == target_lower {
                    return Some(p);
                }
            }
        } else if p.is_dir() {
            if let Some(found) = find_file_recursive_ci(&p, target_lower, depth - 1) {
                return Some(found);
            }
        }
    }
    None
}

fn resolve_existing_photo_path(prop_root: &Path, file_name: &str) -> Option<PathBuf> {
    let parts = sanitize_rel_photo_parts(file_name);
    if parts.is_empty() {
        return None;
    }
    let basename = parts.last().cloned().unwrap_or_default();
    let fotos_root = prop_root.join("fotos");

    let mut rel_fotos = fotos_root.clone();
    for p in &parts {
        rel_fotos = rel_fotos.join(p);
    }
    if rel_fotos.is_file() {
        return Some(rel_fotos);
    }

    let mut rel_prop = prop_root.to_path_buf();
    for p in &parts {
        rel_prop = rel_prop.join(p);
    }
    if rel_prop.is_file() {
        return Some(rel_prop);
    }

    let candidates = [
        fotos_root.join(&basename),
        prop_root.join(&basename),
        fotos_root.join("general").join(&basename),
        fotos_root.join("descartadas").join(&basename),
    ];
    for c in candidates {
        if c.is_file() {
            return Some(c);
        }
    }

    let target_low = basename.to_lowercase();
    if let Some(found) = find_file_recursive_ci(&fotos_root, &target_low, 4) {
        return Some(found);
    }
    find_file_recursive_ci(prop_root, &target_low, 3)
}

fn move_photo_file_safe(src: &Path, dst: &Path) -> Result<bool, String> {
    if src == dst {
        return Ok(false);
    }
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Error creando carpeta destino: {e}"))?;
    }
    if dst.is_file() {
        let _ = fs::remove_file(dst);
    }
    if fs::rename(src, dst).is_err() {
        fs::copy(src, dst).map_err(|e| format!("No se pudo copiar foto al moverla: {e}"))?;
        let _ = fs::remove_file(src);
    }
    Ok(true)
}

fn collect_all_images_under(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth == 0 || !dir.is_dir() {
        return;
    }
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                if let Some(nm) = p.file_name().and_then(|s| s.to_str()) {
                    if is_supported_photo_filename(nm) {
                        out.push(p);
                    }
                }
            } else if p.is_dir() {
                collect_all_images_under(&p, depth - 1, out);
            }
        }
    }
}

#[tauri::command]
pub fn cmd_read_photo_data_url(
    app: tauri::AppHandle,
    folder_name: String,
    file_name: String,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let safe_folder = Path::new(&folder_name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&folder_name);
    let prop_root = st.root.join("propiedades").join(safe_folder);
    let p = resolve_existing_photo_path(&prop_root, &file_name)
        .ok_or_else(|| format!("Foto no encontrada: {file_name}"))?;
    let bytes = fs::read(&p).map_err(|e| format!("No se pudo leer foto: {e}"))?;
    let lower = p
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&file_name)
        .to_lowercase();
    let mime = if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else {
        "image/jpeg"
    };
    let data_url = format!("data:{mime};base64,{}", encode_base64(&bytes));
    Ok(json!({ "status": "ok", "data_url": data_url }))
}

#[tauri::command]
pub fn cmd_move_property_photo(
    app: tauri::AppHandle,
    folder_name: String,
    current_file: String,
    target_category: String,
    included: bool,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let safe_folder = Path::new(&folder_name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&folder_name);
    let parts = sanitize_rel_photo_parts(&current_file);
    let Some(basename) = parts.last().cloned() else {
        return Err("Nombre de archivo inválido.".into());
    };
    let prop_root = st.root.join("propiedades").join(safe_folder);
    let target_sub = if included {
        photo_category_slug(&target_category)
    } else {
        "descartadas".to_string()
    };
    let dst_dir = prop_root.join("fotos").join(&target_sub);
    fs::create_dir_all(&dst_dir).map_err(|e| format!("Error creando carpeta destino: {e}"))?;
    let dst = dst_dir.join(&basename);

    let mut moved = false;
    let mut found = false;
    if let Some(src) = resolve_existing_photo_path(&prop_root, &current_file) {
        found = true;
        moved = move_photo_file_safe(&src, &dst)?;
    }

    let new_rel = format!("{target_sub}/{basename}");
    append_structured_log(
        &st.log_file(),
        if found { "OK" } else { "WARNING" },
        "MOVE_PHOTO",
        &format!("Mover foto a propiedades/{safe_folder}/fotos/{target_sub}/"),
        &format!("file={new_rel}, found={found}, moved={moved}, included={included}"),
    );

    Ok(json!({
        "status": "ok",
        "found": found,
        "moved": moved,
        "file": new_rel
    }))
}

#[tauri::command]
pub fn cmd_sync_property_photos(
    app: tauri::AppHandle,
    code: String,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let mut db = st.load_database()?;
    let mut moved_count: usize = 0;
    let mut discovered_count: usize = 0;
    let mut discarded_count: usize = 0;
    let mut folder_out = String::new();

    if let Some(arr) = db.get_mut("properties").and_then(|v| v.as_array_mut()) {
        if let Some(prop) = arr
            .iter_mut()
            .find(|p| p.get("code").and_then(|v| v.as_str()) == Some(code.as_str()))
        {
            if let Some(obj) = prop.as_object_mut() {
                ensure_property_defaults(obj, &code);
                let folder_name = obj
                    .get("folderName")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                    .unwrap_or(&code)
                    .to_string();
                let safe_folder = Path::new(&folder_name)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or(&folder_name)
                    .to_string();
                folder_out = safe_folder.clone();

                let prop_root = st.root.join("propiedades").join(&safe_folder);
                let fotos_root = prop_root.join("fotos");
                fs::create_dir_all(fotos_root.join("general"))
                    .map_err(|e| format!("Error creando carpeta fotos/general: {e}"))?;

                let mut photos_arr = obj
                    .get("photos")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();

                let mut tracked_lower: std::collections::HashSet<String> = std::collections::HashSet::new();

                // 1. Reorganizar físicamente todas las fotos ya registradas en la propiedad
                for ph in photos_arr.iter_mut() {
                    if let Some(pobj) = ph.as_object_mut() {
                        let cur_file = pobj
                            .get("file")
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.trim().is_empty())
                            .or_else(|| pobj.get("name").and_then(|v| v.as_str()))
                            .unwrap_or("")
                            .to_string();
                        if cur_file.is_empty() {
                            continue;
                        }
                        let parts = sanitize_rel_photo_parts(&cur_file);
                        let Some(basename) = parts.last().cloned() else {
                            continue;
                        };
                        let included = pobj.get("included").and_then(|v| v.as_bool()).unwrap_or(true);
                        let cat_str = pobj
                            .get("category")
                            .and_then(|v| v.as_str())
                            .map(|s| s.trim())
                            .filter(|s| !s.is_empty())
                            .unwrap_or("General")
                            .to_string();
                        let target_sub = if included {
                            photo_category_slug(&cat_str)
                        } else {
                            discarded_count += 1;
                            "descartadas".to_string()
                        };
                        let dst = fotos_root.join(&target_sub).join(&basename);
                        if let Some(src) = resolve_existing_photo_path(&prop_root, &cur_file) {
                            if move_photo_file_safe(&src, &dst).unwrap_or(false) {
                                moved_count += 1;
                            }
                        }
                        let new_rel = format!("{target_sub}/{basename}");
                        pobj.insert("file".into(), json!(new_rel.clone()));
                        pobj.insert("category".into(), json!(cat_str));
                        pobj.insert("webUrl".into(), json!(format!("/media/{safe_folder}/fotos/{new_rel}")));
                        tracked_lower.insert(basename.to_lowercase());
                    }
                }

                // 2. Descubrir imágenes nuevas en disco dentro de propiedades/<folder> y ordenarlas
                let mut disk_images: Vec<PathBuf> = Vec::new();
                collect_all_images_under(&prop_root, 4, &mut disk_images);
                for img_path in disk_images {
                    let Some(basename) = img_path.file_name().and_then(|s| s.to_str()).map(|s| s.to_string()) else {
                        continue;
                    };
                    if tracked_lower.contains(&basename.to_lowercase()) {
                        continue;
                    }
                    let parent_name = img_path
                        .parent()
                        .and_then(|p| p.file_name())
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_lowercase();
                    let is_disc = parent_name == "descartadas";
                    let (target_sub, cat_label, inc_val) = if is_disc {
                        discarded_count += 1;
                        ("descartadas".to_string(), "General".to_string(), false)
                    } else if !parent_name.is_empty()
                        && parent_name != "fotos"
                        && parent_name != safe_folder.to_lowercase()
                    {
                        let slug = photo_category_slug(&parent_name);
                        let mut chars = parent_name.chars();
                        let pretty = match chars.next() {
                            Some(f) => format!("{}{}", f.to_uppercase(), chars.as_str().replace('_', " ")),
                            None => "General".to_string(),
                        };
                        (slug, pretty, true)
                    } else {
                        ("general".to_string(), "General".to_string(), true)
                    };
                    let dst = fotos_root.join(&target_sub).join(&basename);
                    if move_photo_file_safe(&img_path, &dst).unwrap_or(false) {
                        moved_count += 1;
                    }
                    let new_rel = format!("{target_sub}/{basename}");
                    photos_arr.push(json!({
                        "file": new_rel,
                        "name": basename,
                        "category": cat_label,
                        "included": inc_val,
                        "isCover": photos_arr.is_empty(),
                        "webUrl": format!("/media/{safe_folder}/fotos/{target_sub}/{basename}")
                    }));
                    tracked_lower.insert(basename.to_lowercase());
                    discovered_count += 1;
                }

                obj.insert("photos".into(), Value::Array(photos_arr));
            }
        } else {
            return Err(format!("No se encontró la propiedad {code}"));
        }
    }

    st.save_database(&db)?;
    let reloaded = st.load_database()?;
    let props = reloaded.get("properties").cloned().unwrap_or_else(|| json!([]));

    append_structured_log(
        &st.log_file(),
        "OK",
        "SYNC_PHOTOS",
        "Releer y distribuir fotos en carpetas de categorías y descartadas",
        &format!("Propiedad {code}: {moved_count} movidas, {discovered_count} nuevas, {discarded_count} descartadas"),
    );

    Ok(json!({
        "status": "ok",
        "folder": folder_out,
        "moved": moved_count,
        "discovered": discovered_count,
        "discarded": discarded_count,
        "properties": props
    }))
}

#[tauri::command]
pub fn cmd_delete_property_folders(
    app: tauri::AppHandle,
    folders: Vec<String>,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let props_root = st.root.join("propiedades");
    let mut deleted: usize = 0;
    for raw_folder in folders {
        let trimmed = raw_folder.trim();
        if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
            continue;
        }
        let Some(safe_name) = Path::new(trimmed).file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if safe_name.is_empty() || safe_name == "." || safe_name == ".." {
            continue;
        }
        let target = props_root.join(safe_name);
        if target.is_dir() && fs::remove_dir_all(&target).is_ok() {
            deleted += 1;
        }
    }
    Ok(json!({ "status": "ok", "deleted": deleted }))
}

#[tauri::command]
pub async fn cmd_open_property_photos_folder(
    app: tauri::AppHandle,
    code: String,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let db = st.load_database()?;
    let mut folder_name = code.clone();
    if let Some(arr) = db.get("properties").and_then(|v| v.as_array()) {
        if let Some(p) = arr
            .iter()
            .find(|x| x.get("code").and_then(|v| v.as_str()) == Some(code.as_str()))
        {
            if let Some(fnm) = p.get("folderName").and_then(|v| v.as_str()) {
                if !fnm.trim().is_empty() {
                    folder_name = fnm.to_string();
                }
            }
        }
    }
    let photo_dir = st.root.join("propiedades").join(&folder_name);
    fs::create_dir_all(&photo_dir).map_err(|e| e.to_string())?;
    let path_str = photo_dir.to_string_lossy().to_string();
    cmd_open_path(app, path_str.clone(), Some(true)).await?;
    Ok(json!({ "status": "ok", "path": path_str }))
}

#[tauri::command]
pub async fn cmd_ingest_pick_folder(app: tauri::AppHandle) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let app_clone = app.clone();
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app_clone.dialog().file().blocking_pick_folder()
        })
        .await
        .map_err(|e| e.to_string())?;

        let Some(fp) = picked else {
            return Ok(json!({ "status": "cancelled" }));
        };
        let dir = fp.into_path().map_err(|e| e.to_string())?;
        let st = WorkspaceStorage::for_app(&app)?;
        let cfg = WorkspaceStorage::load_config(&app);
        let base_url = WorkspaceStorage::effective_base_url(&cfg);
        let app_emit = app.clone();
        tauri::async_runtime::spawn_blocking(move || ingest_paths(&st, &[dir], &base_url, Some(&app_emit)))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Ok(json!({ "status": "use_file_picker", "accept": ".html,.htm,.pdf,.txt,.zip,.7z,.rar" }))
    }
}

#[tauri::command]
pub async fn cmd_ingest_pick_files(app: tauri::AppHandle) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let app_clone = app.clone();
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app_clone
                .dialog()
                .file()
                .add_filter(
                    "Archivos compatibles (PDF, HTML, ZIP, 7z, RAR, MD, TXT)",
                    &["pdf", "html", "htm", "zip", "7z", "rar", "tar", "gz", "tgz", "md", "markdown", "txt"],
                )
                .blocking_pick_files()
        })
        .await
        .map_err(|e| e.to_string())?;

        let Some(files) = picked else {
            return Ok(json!({ "status": "cancelled" }));
        };
        let paths: Vec<PathBuf> = files.into_iter().filter_map(|fp| fp.into_path().ok()).collect();
        if paths.is_empty() {
            return Ok(json!({ "status": "cancelled" }));
        }
        let st = WorkspaceStorage::for_app(&app)?;
        let mut md_imported = 0usize;
        let mut other_paths: Vec<PathBuf> = Vec::new();
        let notes_dir = st.notes_dir();
        let _ = fs::create_dir_all(&notes_dir);
        for p in paths {
            let is_md = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("md") || e.eq_ignore_ascii_case("markdown"))
                .unwrap_or(false);
            if is_md {
                if let (Some(fname), Ok(bytes)) = (p.file_name().and_then(|n| n.to_str()), fs::read(&p)) {
                    let target = notes_dir.join(fname);
                    if crate::storage::atomic_write_bytes(&target, &bytes).is_ok() {
                        md_imported += 1;
                    }
                }
            } else {
                other_paths.push(p);
            }
        }
        if other_paths.is_empty() {
            return Ok(json!({ "status": "ok", "notes_imported": md_imported, "added": 0, "updated": 0 }));
        }
        let cfg = WorkspaceStorage::load_config(&app);
        let base_url = WorkspaceStorage::effective_base_url(&cfg);
        let app_emit = app.clone();
        let mut res = tauri::async_runtime::spawn_blocking(move || ingest_paths(&st, &other_paths, &base_url, Some(&app_emit)))
            .await
            .map_err(|e| e.to_string())??;
        if md_imported > 0 {
            if let Some(obj) = res.as_object_mut() {
                obj.insert("notes_imported".into(), json!(md_imported));
            }
        }
        Ok(res)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Ok(json!({ "status": "use_file_picker", "accept": ".pdf,.html,.htm,.txt,.zip,.7z,.rar,.md,.markdown" }))
    }
}

#[tauri::command]
pub async fn cmd_ingest_pick_zip(app: tauri::AppHandle) -> Result<Value, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let app_clone = app.clone();
        let picked = tauri::async_runtime::spawn_blocking(move || {
            app_clone
                .dialog()
                .file()
                .add_filter(
                    "Archivos comprimidos (ZIP, 7z, RAR, TAR, GZ)",
                    &["zip", "7z", "rar", "tar", "gz", "tgz"],
                )
                .blocking_pick_file()
        })
        .await
        .map_err(|e| e.to_string())?;

        let Some(fp) = picked else {
            return Ok(json!({ "status": "cancelled" }));
        };
        let p = fp.into_path().map_err(|e| e.to_string())?;
        let st = WorkspaceStorage::for_app(&app)?;
        let cfg = WorkspaceStorage::load_config(&app);
        let base_url = WorkspaceStorage::effective_base_url(&cfg);
        let app_emit = app.clone();
        tauri::async_runtime::spawn_blocking(move || ingest_paths(&st, &[p], &base_url, Some(&app_emit)))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Ok(json!({ "status": "use_file_picker", "accept": ".zip,.7z,.rar,.tar,.gz,.tgz,application/zip,application/x-7z-compressed,application/vnd.rar" }))
    }
}

#[tauri::command]
pub async fn cmd_ingest_paths(
    app: tauri::AppHandle,
    paths: Vec<String>,
) -> Result<Value, String> {
    let pb: Vec<PathBuf> = paths
        .into_iter()
        .map(|s| PathBuf::from(s.trim()))
        .filter(|p| p.exists())
        .collect();
    if pb.is_empty() {
        return Ok(json!({ "status": "cancelled" }));
    }
    let st = WorkspaceStorage::for_app(&app)?;
    let cfg = WorkspaceStorage::load_config(&app);
    let base_url = WorkspaceStorage::effective_base_url(&cfg);
    let app_emit = app.clone();
    tauri::async_runtime::spawn_blocking(move || ingest_paths(&st, &pb, &base_url, Some(&app_emit)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn cmd_ingest_files_bytes(
    app: tauri::AppHandle,
    files: Vec<UploadedFilePayload>,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let cfg = WorkspaceStorage::load_config(&app);
    let base_url = WorkspaceStorage::effective_base_url(&cfg);
    let mut collected = Vec::new();
    for f in files {
        if let Ok(bytes) = decode_base64(&f.base64) {
            collected.push((f.name, bytes));
        }
    }
    if collected.is_empty() {
        return Ok(json!({ "status": "cancelled" }));
    }
    let app_emit = app.clone();
    tauri::async_runtime::spawn_blocking(move || ingest_named_buffers(&st, collected, &base_url, Some(&app_emit)))
        .await
        .map_err(|e| e.to_string())?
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

#[tauri::command]
pub fn cmd_notifications_due() -> Result<Value, String> {
    Ok(json!({ "due": [] }))
}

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
pub fn cmd_cleanup_portfolio_texts(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let mut db = st.load_database()?;
    let mut cleaned_properties: usize = 0;

    if let Some(props) = db.get_mut("properties").and_then(|v| v.as_array_mut()) {
        for p in props.iter_mut() {
            if let Some(obj) = p.as_object_mut() {
                let raw_surf = obj.get("surfaces").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let raw_feat = obj
                    .get("features")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .or_else(|| obj.get("characteristics").and_then(|v| v.as_str()))
                    .unwrap_or("")
                    .to_string();
                let raw_serv = obj.get("services").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let raw_desc = obj.get("description").and_then(|v| v.as_str()).unwrap_or("").to_string();

                let raw_addr = obj.get("address").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let raw_loc = obj.get("location").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let (new_feat, new_surf) = split_and_clean_features_and_surfaces(&raw_feat, &raw_surf);
                let new_desc = sanitize_property_description(&raw_desc);
                let new_serv = clean_services_with_context(&raw_serv, &new_desc, &new_feat);
                let factors = extract_property_factors(&new_feat, &new_desc, &raw_addr, &raw_loc);

                let cur_barrio = obj.get("neighborhood").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let cur_cond = obj.get("condition").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let cur_ant = obj.get("antiquity").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let cur_ori = obj.get("orientation").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let cur_apt = obj.get("aptCredit").and_then(|v| v.as_bool()).unwrap_or(false);

                let mut changed = new_surf != raw_surf
                    || new_feat != raw_feat
                    || new_serv != raw_serv
                    || new_desc != raw_desc;

                if !factors.locality.is_empty() && (raw_loc.is_empty() || raw_loc.eq_ignore_ascii_case("Santa Fe, Argentina") || raw_loc.eq_ignore_ascii_case("Santa Fe")) {
                    obj.insert("location".into(), json!(factors.locality));
                    changed = true;
                }
                if cur_barrio.is_empty() && !factors.neighborhood.is_empty() {
                    obj.insert("neighborhood".into(), json!(factors.neighborhood));
                    changed = true;
                }
                if cur_cond.is_empty() && !factors.condition.is_empty() {
                    obj.insert("condition".into(), json!(factors.condition));
                    changed = true;
                }
                if cur_ant.is_empty() && !factors.antiquity.is_empty() {
                    obj.insert("antiquity".into(), json!(factors.antiquity));
                    changed = true;
                }
                if cur_ori.is_empty() && !factors.orientation.is_empty() {
                    obj.insert("orientation".into(), json!(factors.orientation));
                    changed = true;
                }
                if !cur_apt && factors.apt_credit {
                    obj.insert("aptCredit".into(), json!(true));
                    changed = true;
                }

                if changed {
                    obj.insert("surfaces".into(), json!(new_surf));
                    obj.insert("features".into(), json!(new_feat));
                    obj.insert("services".into(), json!(new_serv));
                    obj.insert("description".into(), json!(new_desc));
                    cleaned_properties += 1;
                }
            }
        }
    }

    if cleaned_properties > 0 {
        let _ = st.save_database(&db);
    }
    append_structured_log(
        &st.log_file(),
        "OK",
        "CLEANUP_TEXTS",
        "Depurar descripciones, características y servicios duplicados en la cartera",
        &format!("Limpiadas {cleaned_properties} propiedades"),
    );

    Ok(json!({
        "status": "ok",
        "cleaned_properties": cleaned_properties,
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

#[tauri::command]
pub fn cmd_export_excel(
    app: tauri::AppHandle,
    kind: String,
    code: String,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let out = export_excel_by_kind(&st, &kind, &code)?;
    let fname = out
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("export.xlsx")
        .to_string();
    let mut public_path = String::new();
    let mut xlsx_b64: Option<String> = None;
    if WorkspaceStorage::is_mobile() {
        if let Ok(bytes) = fs::read(&out) {
            if let Some(mp) = WorkspaceStorage::mirror_file_to_public("exportaciones", &fname, &bytes) {
                public_path = mp.to_string_lossy().to_string();
            }
            xlsx_b64 = Some(encode_base64(&bytes));
        }
    }
    append_structured_log(
        &st.log_file(),
        "OK",
        "EXPORT_EXCEL",
        &format!("Generar Excel '{kind}' en carpeta exportaciones"),
        &format!("Guardado en {}", out.to_string_lossy()),
    );
    let mut resp = json!({
        "status": "ok",
        "filename": fname,
        "path": out.to_string_lossy(),
        "folder": out.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default()
    });
    if !public_path.is_empty() {
        resp["public_path"] = json!(public_path);
    }
    if let Some(b64) = xlsx_b64 {
        resp["xlsx_base64"] = json!(b64);
    }
    Ok(resp)
}

#[tauri::command]
pub fn cmd_export_pdf(
    app: tauri::AppHandle,
    kind: String,
    code: String,
    include_broker: Option<bool>,
    theme: Option<crate::pdf_export::BrandTheme>,
    map_image_base64: Option<String>,
) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    let cfg = WorkspaceStorage::load_config(&app);
    let norm_kind = kind.trim().to_lowercase();
    let res = match norm_kind.as_str() {
        "commercial" | "shared" | "comercial" => {
            export_commercial_pdf(&st, &cfg, &code, include_broker, theme, map_image_base64)?
        }
        "exposure" | "seguimiento" | "exposicion" => export_exposure_pdf(&st, &cfg, &code, theme)?,
        _ => {
            return Err(
                "Formato PDF no soportado. Usar 'commercial' o 'exposure'.".to_string(),
            )
        }
    };
    let mut public_path = String::new();
    let mut pdf_b64: Option<String> = None;
    if WorkspaceStorage::is_mobile() {
        if let Ok(bytes) = fs::read(&res.path) {
            if let Some(mp) = WorkspaceStorage::mirror_file_to_public("pdfs", &res.filename, &bytes) {
                public_path = mp.to_string_lossy().to_string();
            }
            pdf_b64 = Some(encode_base64(&bytes));
        }
    }
    append_structured_log(
        &st.log_file(),
        "OK",
        "EXPORT_PDF",
        &format!("Generar PDF binario '{norm_kind}' para '{code}'"),
        &format!(
            "{} ({} pág., {} bytes)",
            res.path.to_string_lossy(),
            res.pages,
            res.size_bytes
        ),
    );
    let mut resp = json!({
        "status": "ok",
        "kind": norm_kind,
        "filename": res.filename,
        "path": res.path.to_string_lossy(),
        "folder": res.path.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default(),
        "mime": "application/pdf",
        "pages": res.pages,
        "size_bytes": res.size_bytes,
        "kpis": res.kpis,
        "redacted_leaks": res.redacted_leaks
    });
    if !public_path.is_empty() {
        resp["public_path"] = json!(public_path);
    }
    if let Some(b64) = pdf_b64 {
        resp["pdf_base64"] = json!(b64);
    }
    Ok(resp)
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
pub fn cmd_list_exports(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    list_exports_history(&st)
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

#[tauri::command]
pub async fn cmd_scraper_start_queue(
    app: tauri::AppHandle,
    urls: Vec<String>,
) -> Result<Value, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::web_scraper::start_queue(&app_clone, urls)
    })
    .await
    .map_err(|e| format!("Error iniciando ventana de captura: {e}"))?
}

#[tauri::command]
pub fn cmd_scraper_status() -> Result<Value, String> {
    Ok(crate::web_scraper::get_status())
}

#[tauri::command]
pub async fn cmd_scraper_close(app: tauri::AppHandle) -> Result<Value, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || crate::web_scraper::close_scraper(&app_clone))
        .await
        .map_err(|e| format!("Error cerrando ventana de captura: {e}"))
}

#[tauri::command]
pub async fn cmd_open_external_crm(
    app: tauri::AppHandle,
    url: String,
    title: Option<String>,
) -> Result<Value, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::external_crm::open_external_crm(&app_clone, url, title)
    })
    .await
    .map_err(|e| format!("Error abriendo ventana de CRM externo: {e}"))?
}

#[tauri::command]
pub async fn cmd_close_external_crm(app: tauri::AppHandle) -> Result<Value, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::external_crm::close_external_crm(&app_clone)
    })
    .await
    .map_err(|e| format!("Error cerrando ventana de CRM externo: {e}"))
}

#[tauri::command]
pub async fn cmd_open_fb_marketplace(
    app: tauri::AppHandle,
    url: Option<String>,
    payload: Option<Value>,
) -> Result<Value, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::fb_assistant::open_fb_marketplace(&app_clone, url, payload)
    })
    .await
    .map_err(|e| format!("Error abriendo Facebook Marketplace: {e}"))?
}

#[tauri::command]
pub async fn cmd_close_fb_marketplace(app: tauri::AppHandle) -> Result<Value, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::fb_assistant::close_fb_marketplace(&app_clone)
    })
    .await
    .map_err(|e| format!("Error cerrando Facebook Marketplace: {e}"))
}

#[tauri::command]
pub fn cmd_fb_hud_get_payload() -> Result<Value, String> {
    Ok(crate::fb_assistant::get_fb_hud_payload())
}

#[tauri::command]
pub fn cmd_fb_hud_confirm_login(app: tauri::AppHandle) -> Result<Value, String> {
    crate::fb_assistant::confirm_fb_login_and_go_marketplace(&app)
}

// ============================================================================
// SELECTOR DE PERFILES, SEPARACIÓN CONFIG/DATOS Y CIFRADO EN REPOSO (v1.7.0)
// ============================================================================

#[tauri::command]
pub fn cmd_profiles_list(app: tauri::AppHandle) -> Result<Value, String> {
    let (ws_root, cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Ok(json!({ "status": "ok", "profiles": [], "active_profile": null, "profile_locked": false, "auto_lock_minutes": 0 }));
    }
    let reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
    let (_p_root, active, locked) = crate::profiles::resolve_active_profile_root(&ws_root, &cfg)?;
    let list: Vec<Value> = reg
        .profiles
        .iter()
        .map(|p| crate::profiles::serialize_profile_public(p, &ws_root, p.id == active.id))
        .collect();
    Ok(json!({
        "status": "ok",
        "profiles": list,
        "active_profile": crate::profiles::serialize_profile_public(&active, &ws_root, true),
        "profile_locked": locked,
        "remember_last_profile": reg.remember_last_profile,
        "auto_lock_minutes": reg.auto_lock_minutes
    }))
}

#[tauri::command]
pub fn cmd_profiles_create(
    app: tauri::AppHandle,
    name: String,
    color: Option<String>,
    icon: Option<String>,
    password: Option<String>,
    agency_override: Option<String>,
    credential_override: Option<String>,
) -> Result<Value, String> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err("Ingresá un nombre para el nuevo perfil.".to_string());
    }
    let (ws_root, cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Err("Primero configurá tu carpeta de datos principal.".to_string());
    }
    let mut reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
    let base_id = crate::profiles::sanitize_profile_id(clean_name);
    let mut id = base_id.clone();
    let mut suffix = 2u32;
    while reg.profiles.iter().any(|p| p.id == id) {
        id = format!("{base_id}_{suffix}");
        suffix += 1;
    }
    let now = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
    let (logo_seed, rand_color, rand_bg) = crate::profiles::generate_random_logo_seed();
    let chosen_color = color.filter(|s| !s.trim().is_empty()).unwrap_or(rand_color);
    let mut entry = crate::profiles::ProfileEntry {
        id: id.clone(),
        name: clean_name.to_string(),
        color: chosen_color,
        bg_color: rand_bg,
        logo_seed,
        icon: icon.unwrap_or_else(|| "building-2".to_string()),
        encrypted: false,
        salt_hex: None,
        check_hash_hex: None,
        recovery_salt_hex: None,
        recovery_check_hash_hex: None,
        recovery_wrapped_hex: None,
        agency_override: agency_override.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
        credential_override: credential_override.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
        created_at: now.clone(),
        last_used_at: now,
        is_legacy_root: false,
    };

    let clean_pass = password.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(|s| s.to_string());
    let mut recovery_code: Option<String> = None;
    if let Some(ref p) = clean_pass {
        recovery_code = Some(crate::profiles::attach_password_to_entry(&mut entry, p)?);
    }

    let p_root = crate::profiles::profile_data_root(&ws_root, &entry);
    let _ = WorkspaceStorage::new(p_root.clone())?;
    if let Some(ref p) = clean_pass {
        let _ = crate::profiles::seal_profile_vault(&p_root, p)?;
    }

    reg.profiles.push(entry.clone());
    crate::profiles::save_registry(&ws_root, &reg)?;
    Ok(json!({
        "status": "ok",
        "profile": crate::profiles::serialize_profile_public(&entry, &ws_root, false),
        "recovery_code": recovery_code
    }))
}

#[tauri::command]
pub fn cmd_profiles_select(
    app: tauri::AppHandle,
    profile_id: String,
    password: Option<String>,
) -> Result<Value, String> {
    let (ws_root, mut cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Err("Workspace pendiente de configuración inicial.".to_string());
    }
    let mut reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;

    if let Ok((_, prev_entry)) = crate::profiles::get_active_profile_entry(&ws_root, &cfg) {
        if prev_entry.id != profile_id && prev_entry.encrypted {
            if let Some(prev_pass) = crate::profiles::get_unlocked_password_in_ram(&prev_entry.id) {
                let prev_root = crate::profiles::profile_data_root(&ws_root, &prev_entry);
                let _ = crate::profiles::seal_profile_vault(&prev_root, &prev_pass);
            }
        }
    }

    let idx = reg
        .profiles
        .iter()
        .position(|p| p.id == profile_id)
        .ok_or_else(|| "El perfil seleccionado no existe.".to_string())?;
    let target = reg.profiles[idx].clone();
    let target_root = crate::profiles::profile_data_root(&ws_root, &target);

    let mut verified_pass: Option<String> = None;
    if target.encrypted {
        let secret = password.as_deref().unwrap_or("");
        let real_pass = crate::profiles::verify_profile_secret(&target, secret)?;
        let _ = crate::profiles::unseal_profile_vault(&target_root, &real_pass)?;
        verified_pass = Some(real_pass);
    }

    let _ = WorkspaceStorage::new(target_root)?;
    let now = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
    reg.profiles[idx].last_used_at = now;
    reg.active_profile_id = target.id.clone();
    crate::profiles::save_registry(&ws_root, &reg)?;

    cfg.active_profile_id = Some(target.id.clone());
    let _ = WorkspaceStorage::save_config(&app, &cfg);
    crate::profiles::mark_session_unlocked(&target.id, verified_pass);

    let _ = crate::external_crm::close_external_crm(&app);
    let _ = crate::fb_assistant::close_fb_marketplace(&app);

    Ok(json!({
        "status": "ok",
        "active_profile": crate::profiles::serialize_profile_public(&reg.profiles[idx], &ws_root, true)
    }))
}

#[tauri::command]
pub fn cmd_profiles_lock(app: tauri::AppHandle) -> Result<Value, String> {
    let (ws_root, cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Ok(json!({ "status": "ok", "sealed": 0 }));
    }
    let _ = app.emit(
        "hadron://profile-lock-progress",
        json!({ "done": 0, "total": 1, "pct": 5, "stage": "Cerrando ventanas y sesiones externas..." }),
    );
    let _ = crate::external_crm::close_external_crm(&app);
    let _ = crate::fb_assistant::close_fb_marketplace(&app);
    let app_ev = app.clone();
    let sealed = crate::profiles::lock_active_session_with_progress(&ws_root, &cfg, move |done, total, stage| {
        let pct = if total == 0 { 100 } else { ((done * 100) / total).min(100) };
        let _ = app_ev.emit(
            "hadron://profile-lock-progress",
            json!({ "done": done, "total": total, "pct": pct, "stage": stage }),
        );
    })?;
    Ok(json!({ "status": "ok", "sealed": sealed, "profile_locked": true }))
}

#[tauri::command]
pub fn cmd_profiles_update_meta(
    app: tauri::AppHandle,
    profile_id: String,
    name: Option<String>,
    color: Option<String>,
    icon: Option<String>,
    agency_override: Option<String>,
    credential_override: Option<String>,
    auto_lock_minutes: Option<u32>,
) -> Result<Value, String> {
    let (ws_root, mut cfg, _) = WorkspaceStorage::resolve_workspace_for_app(&app);
    let mut reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
    let idx = reg
        .profiles
        .iter()
        .position(|p| p.id == profile_id)
        .ok_or_else(|| "Perfil no encontrado.".to_string())?;
    if let Some(n) = name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        reg.profiles[idx].name = n.to_string();
    }
    if let Some(c) = color.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        reg.profiles[idx].color = c.to_string();
    }
    if let Some(ic) = icon.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        reg.profiles[idx].icon = ic.to_string();
    }
    if let Some(ag) = agency_override {
        let t = ag.trim().to_string();
        reg.profiles[idx].agency_override = if t.is_empty() { None } else { Some(t) };
    }
    if let Some(cr) = credential_override {
        let t = cr.trim().to_string();
        reg.profiles[idx].credential_override = if t.is_empty() { None } else { Some(t) };
    }
    if let Some(mins) = auto_lock_minutes {
        reg.auto_lock_minutes = mins;
        cfg.profile_auto_lock_minutes = Some(mins);
        let _ = WorkspaceStorage::save_config(&app, &cfg);
    }
    crate::profiles::save_registry(&ws_root, &reg)?;
    let is_active = reg.active_profile_id == reg.profiles[idx].id;
    Ok(json!({
        "status": "ok",
        "profile": crate::profiles::serialize_profile_public(&reg.profiles[idx], &ws_root, is_active),
        "auto_lock_minutes": reg.auto_lock_minutes
    }))
}

#[tauri::command]
pub fn cmd_profiles_set_password(
    app: tauri::AppHandle,
    profile_id: String,
    current_password: Option<String>,
    new_password: Option<String>,
) -> Result<Value, String> {
    let (ws_root, cfg, _) = WorkspaceStorage::resolve_workspace_for_app(&app);
    let mut reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
    let idx = reg
        .profiles
        .iter()
        .position(|p| p.id == profile_id)
        .ok_or_else(|| "Perfil no encontrado.".to_string())?;
    let p_root = crate::profiles::profile_data_root(&ws_root, &reg.profiles[idx]);

    if reg.profiles[idx].encrypted {
        let cur = current_password.as_deref().unwrap_or("");
        let real_cur = crate::profiles::verify_profile_secret(&reg.profiles[idx], cur)?;
        let _ = crate::profiles::unseal_profile_vault(&p_root, &real_cur)?;
    }

    let clean_new = new_password.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(|s| s.to_string());
    let mut recovery_code: Option<String> = None;
    if let Some(ref np) = clean_new {
        recovery_code = Some(crate::profiles::attach_password_to_entry(&mut reg.profiles[idx], np)?);
        if reg.active_profile_id == profile_id {
            crate::profiles::mark_session_unlocked(&profile_id, Some(np.clone()));
        } else {
            let _ = crate::profiles::seal_profile_vault(&p_root, np)?;
        }
    } else {
        crate::profiles::clear_password_from_entry(&mut reg.profiles[idx]);
        if reg.active_profile_id == profile_id {
            crate::profiles::mark_session_unlocked(&profile_id, None);
        }
    }
    crate::profiles::save_registry(&ws_root, &reg)?;
    Ok(json!({
        "status": "ok",
        "encrypted": reg.profiles[idx].encrypted,
        "recovery_code": recovery_code
    }))
}

#[tauri::command]
pub fn cmd_profiles_delete(
    app: tauri::AppHandle,
    profile_id: String,
    confirm_name: String,
) -> Result<Value, String> {
    let (ws_root, mut cfg, _) = WorkspaceStorage::resolve_workspace_for_app(&app);
    let mut reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
    if reg.profiles.len() <= 1 {
        return Err("No podés eliminar el único perfil existente.".to_string());
    }
    let idx = reg
        .profiles
        .iter()
        .position(|p| p.id == profile_id)
        .ok_or_else(|| "Perfil no encontrado.".to_string())?;
    if reg.profiles[idx].is_legacy_root {
        return Err("El perfil Principal original no puede eliminarse; podés renombrarlo o crear otros perfiles.".to_string());
    }
    if reg.profiles[idx].name.trim().to_lowercase() != confirm_name.trim().to_lowercase() {
        return Err("El nombre de confirmación no coincide.".to_string());
    }
    let removed = reg.profiles.remove(idx);
    if reg.active_profile_id == removed.id {
        let _ = crate::external_crm::close_external_crm(&app);
        let _ = crate::fb_assistant::close_fb_marketplace(&app);
    }
    crate::profiles::clear_profile_from_ram(&removed.id);
    let p_root = crate::profiles::profile_data_root(&ws_root, &removed);
    if p_root != ws_root && p_root.starts_with(ws_root.join("profiles")) && p_root.exists() {
        if let Err(e) = fs::remove_dir_all(&p_root) {
            // Reintento breve por si SQLite/WebView liberó el handle un instante después
            std::thread::sleep(std::time::Duration::from_millis(180));
            if let Err(e2) = fs::remove_dir_all(&p_root) {
                return Err(format!("No se pudieron eliminar todos los archivos del perfil: {e} / {e2}"));
            }
        }
    }
    crate::profiles::remove_profile_from_backup_history(&ws_root, &removed.id);
    if reg.active_profile_id == removed.id {
        reg.active_profile_id = reg.profiles[0].id.clone();
        cfg.active_profile_id = Some(reg.active_profile_id.clone());
        let _ = WorkspaceStorage::save_config(&app, &cfg);
    }
    crate::profiles::save_registry(&ws_root, &reg)?;
    Ok(json!({ "status": "ok", "deleted_id": removed.id, "active_profile_id": reg.active_profile_id }))
}

#[tauri::command]
pub fn cmd_profiles_backup_history(app: tauri::AppHandle) -> Result<Value, String> {
    let (ws_root, _, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Ok(json!({ "status": "ok", "history": [] }));
    }
    let list = crate::profiles::load_backup_history(&ws_root);
    Ok(json!({ "status": "ok", "history": list }))
}
