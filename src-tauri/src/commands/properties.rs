use super::config::cmd_open_path;
use crate::backups::{decode_base64, encode_base64};
use crate::constants::COLD_ARCHIVE_DIR;
use crate::exports::{export_excel_by_kind, list_exports_history};
use crate::parser_media::{
    clean_services_with_context, extract_property_factors, ingest_named_buffers, ingest_paths,
    sanitize_property_description, split_and_clean_features_and_surfaces,
};
use crate::pdf_export::{export_commercial_pdf, export_exposure_pdf};
use crate::storage::{append_structured_log, WorkspaceStorage, APP_VERSION};
use chrono::Local;
use serde::Deserialize;
use serde_json::{json, Value};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_dialog::DialogExt;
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
                let docs_dir = st.root.join("propiedades").join(&folder_name).join("fotos").join("documentos_pdf");
                fs::create_dir_all(&photo_dir).map_err(|e| format!("Error creando carpeta de fotos: {e}"))?;

                let mut photos_arr = obj
                    .get("photos")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();

                for (idx, f) in files.iter().enumerate() {
                    let bytes = decode_base64(&f.base64)?;
                    let safe = sanitize_filename(&f.name);
                    let is_pdf = safe.to_lowercase().ends_with(".pdf");
                    let final_name = format!(
                        "{}_{}_{}",
                        Local::now().format("%Y%m%d%H%M%S"),
                        idx + 1,
                        safe
                    );
                    if is_pdf {
                        fs::create_dir_all(&docs_dir).map_err(|e| format!("Error creando carpeta de documentos PDF: {e}"))?;
                        fs::write(docs_dir.join(&final_name), &bytes)
                            .map_err(|e| format!("No se pudo guardar PDF {final_name}: {e}"))?;
                        photos_arr.push(json!({
                            "file": format!("documentos_pdf/{final_name}"),
                            "category": "Documentos PDF",
                            "mediaType": "pdf",
                            "originalName": f.name,
                            "included": true,
                            "isCover": false
                        }));
                    } else {
                        fs::write(photo_dir.join(&final_name), &bytes)
                            .map_err(|e| format!("No se pudo guardar foto {final_name}: {e}"))?;
                        photos_arr.push(json!({
                            "file": format!("general/{final_name}"),
                            "category": "General",
                            "mediaType": "image",
                            "included": true,
                            "isCover": photos_arr.iter().all(|p| p.get("mediaType").and_then(|v| v.as_str()) == Some("pdf"))
                        }));
                    }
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
    let mime = if lower.ends_with(".pdf") {
        "application/pdf"
    } else if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else {
        "image/jpeg"
    };
    let data_url = format!("data:{mime};base64,{}", encode_base64(&bytes));
    Ok(json!({ "status": "ok", "data_url": data_url, "mime": mime }))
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
pub fn cmd_list_exports(app: tauri::AppHandle) -> Result<Value, String> {
    let st = WorkspaceStorage::for_app(&app)?;
    list_exports_history(&st)
}
