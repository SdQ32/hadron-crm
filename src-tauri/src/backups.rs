use crate::exports::export_excel_bytes_by_kind;
use crate::storage::{
    atomic_write_bytes, migrate_backup_payload, sha256_hex, HadronConfig, WorkspaceStorage,
    APP_VERSION, BACKUP_FORMAT_VERSION, DEFAULT_CRM_KEYS, SCHEMA_VERSION,
};
use chrono::Local;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

fn walk_collect_rel_files(base: &Path, current: &Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(rd) = fs::read_dir(current) else {
        return;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        if p.is_dir() {
            walk_collect_rel_files(base, &p, out);
        } else if p.is_file() {
            if let Ok(rel) = p.strip_prefix(base) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                if !rel_str.is_empty() && !rel_str.contains("..") {
                    out.push((rel_str, p));
                }
            }
        }
    }
}

fn is_already_compressed_media(rel_path: &str) -> bool {
    let low = rel_path.to_lowercase();
    low.ends_with(".jpg")
        || low.ends_with(".jpeg")
        || low.ends_with(".png")
        || low.ends_with(".webp")
        || low.ends_with(".gif")
        || low.ends_with(".avif")
}

pub fn create_manual_backup_zip_with_bytes(
    st: &WorkspaceStorage,
    cfg: Option<&HadronConfig>,
) -> Result<(PathBuf, usize, Vec<u8>), String> {
    let db = st.load_database()?;
    let props = db
        .get("properties")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let stamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
    let backup_dir = st.root.join("backups_manuales");
    fs::create_dir_all(&backup_dir).map_err(|e| e.to_string())?;

    let zip_name = format!("BACKUP_HADRON_v{APP_VERSION}_{stamp}.zip");
    let root_folder = format!("BACKUP_HADRON_v{APP_VERSION}_{stamp}");
    let zip_path = backup_dir.join(&zip_name);

    // Recolectar SOLO las carpetas de propiedades activas en db["properties"] (ignora carpetas residuales de propiedades borradas)
    let active_folders: std::collections::HashSet<String> = props
        .iter()
        .filter_map(|p| {
            let f = p.get("folderName").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty())
                .or_else(|| p.get("code").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty()));
            f.map(|s| s.to_string())
        })
        .collect();
    let props_dir = st.root.join("propiedades");
    let mut media_files: Vec<(String, PathBuf)> = Vec::new();
    if props_dir.is_dir() {
        for folder in &active_folders {
            let fpath = props_dir.join(folder);
            if fpath.is_dir() {
                walk_collect_rel_files(&props_dir, &fpath, &mut media_files);
            }
        }
    }

    // Generar los 6 Excel ejecutivos y de seguimiento en memoria
    let excel_specs: [(&str, &str); 6] = [
        ("executive", "CARTERA_EJECUTIVA.xlsx"),
        ("clients", "CLIENTES.xlsx"),
        ("inquiries", "CONSULTAS.xlsx"),
        ("agenda", "AGENDA_SEMANAL.xlsx"),
        ("sold", "VENDIDO_GRAFICAS.xlsx"),
        ("calendar", "CALENDARIO.xlsx"),
    ];
    let mut excel_buffers: Vec<(&str, Vec<u8>)> = Vec::new();
    for (kind, fname) in excel_specs {
        if let Ok(bytes) = export_excel_bytes_by_kind(&db, kind) {
            excel_buffers.push((fname, bytes));
        }
    }

    let mut buffer: Vec<u8> = Vec::new();
    let mut photos_packed: usize = 0;
    {
        let cursor = Cursor::new(&mut buffer);
        let mut zf = ZipWriter::new(cursor);
        let opts_deflated =
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let opts_stored =
            SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        // 1. Base de datos completa (SQLite -> JSON portable multiplataforma) + checksum SHA-256
        let db_json_bytes = serde_json::to_string_pretty(&db)
            .unwrap_or_default()
            .into_bytes();
        let db_sha256 = sha256_hex(&db_json_bytes);
        zf.start_file(
            format!("{root_folder}/datos_sistema/database.json"),
            opts_deflated,
        )
        .map_err(|e| e.to_string())?;
        zf.write_all(&db_json_bytes).map_err(|e| e.to_string())?;

        // 1b. Snapshot binario consistente SQLite (VACUUM INTO)
        let tmp_sql_snap = std::env::temp_dir().join(format!(
            "hadron_snap_{}_{}.db",
            stamp,
            std::process::id()
        ));
        let mut sqlite_sha256 = String::new();
        if st.create_sqlite_snapshot(&tmp_sql_snap).is_ok() {
            if let Ok(sql_bytes) = fs::read(&tmp_sql_snap) {
                sqlite_sha256 = sha256_hex(&sql_bytes);
                if zf
                    .start_file(
                        format!("{root_folder}/datos_sistema/cartera_snapshot.db"),
                        opts_deflated,
                    )
                    .is_ok()
                {
                    let _ = zf.write_all(&sql_bytes);
                }
            }
            let _ = fs::remove_file(&tmp_sql_snap);
        }

        // 2. Configuración del programa (Gemini, tema/perfil, matrícula, preferencias)
        let mut includes_config = false;
        if let Some(c) = cfg {
            let safe_cfg = c.sanitized_for_backup();
            if let Ok(cfg_raw) = serde_json::to_string_pretty(&safe_cfg) {
                zf.start_file(
                    format!("{root_folder}/datos_sistema/hadron_config.json"),
                    opts_deflated,
                )
                .map_err(|e| e.to_string())?;
                zf.write_all(cfg_raw.as_bytes())
                    .map_err(|e| e.to_string())?;
                includes_config = true;
            }
        }

        // 3. Toda la cartera fotográfica (propiedades/<carpeta>/fotos/*)
        for (rel_path, abs_path) in &media_files {
            if let Ok(file_bytes) = fs::read(abs_path) {
                let entry_opts = if is_already_compressed_media(rel_path) {
                    opts_stored
                } else {
                    opts_deflated
                };
                if zf
                    .start_file(format!("{root_folder}/propiedades/{rel_path}"), entry_opts)
                    .is_ok()
                {
                    if zf.write_all(&file_bytes).is_ok() && is_already_compressed_media(rel_path) {
                        photos_packed += 1;
                    }
                }
            }
        }

        // 3b. Notas Markdown (.md) y categorías personalizadas (notas/)
        let mut notes_packed: usize = 0;
        let notes_dir = st.notes_dir();
        if notes_dir.exists() {
            if let Ok(entries) = fs::read_dir(&notes_dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if !p.is_file() {
                        continue;
                    }
                    let Some(fname) = p.file_name().and_then(|n| n.to_str()) else {
                        continue;
                    };
                    if let Ok(fbytes) = fs::read(&p) {
                        if zf
                            .start_file(format!("{root_folder}/notas/{fname}"), opts_deflated)
                            .is_ok()
                        {
                            if zf.write_all(&fbytes).is_ok() {
                                notes_packed += 1;
                            }
                        }
                    }
                }
            }
        }

        // 4. Planillas Excel ejecutivas y de seguimiento CRM
        for (fname, xbytes) in &excel_buffers {
            if zf
                .start_file(
                    format!("{root_folder}/exportaciones_excel/{fname}"),
                    opts_stored,
                )
                .is_ok()
            {
                let _ = zf.write_all(xbytes);
            }
        }

        // 5. Manifiesto de integridad y sincronización (incluye nombre del perfil origen)
        let resolved_profile_name: String = {
            let ws_root_guess = if st.root.parent().and_then(|p| p.file_name()).and_then(|n| n.to_str()) == Some("perfiles") {
                st.root.parent().and_then(|p| p.parent()).unwrap_or(&st.root)
            } else {
                &st.root
            };
            let cfg_clone = cfg.cloned().unwrap_or_default();
            crate::profiles::get_active_profile_entry(ws_root_guess, &cfg_clone)
                .ok()
                .map(|(_, e)| e.name)
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "Principal".to_string())
        };
        let manifest = json!({
            "app_version": APP_VERSION,
            "schema_version": SCHEMA_VERSION,
            "backup_format": BACKUP_FORMAT_VERSION,
            "created_at": Local::now().to_rfc3339(),
            "profile_name": resolved_profile_name,
            "database_sha256": db_sha256,
            "sqlite_snapshot_sha256": sqlite_sha256,
            "total_properties": props.len(),
            "total_photos": photos_packed,
            "total_notes_files": notes_packed,
            "total_excel_exports": excel_buffers.len(),
            "includes_config": includes_config,
            "sync_compatible": ["windows", "macos", "linux", "android"]
        });
        zf.start_file(
            format!("{root_folder}/datos_sistema/manifest.json"),
            opts_deflated,
        )
        .map_err(|e| e.to_string())?;
        zf.write_all(
            serde_json::to_string_pretty(&manifest)
                .unwrap_or_default()
                .as_bytes(),
        )
        .map_err(|e| e.to_string())?;

        // 6. Resumen legible
        let summary_txt = format!(
            "HADRON v{APP_VERSION} (Schema v{SCHEMA_VERSION})\n\
Fecha: {}\n\
Propiedades: {}\n\
Fotos y archivos de cartera incluidos: {}\n\
Planillas Excel incluidas: {}\n\
Configuración del programa incluida: {}\n\
\n\
Este respaldo integral restaura el 100% de la cartera, fotos, CRM y configuración\n\
incluso si se borra la carpeta de datos, y permite sincronizar Windows, macOS, Linux y Android.\n",
            Local::now().format("%Y-%m-%d %H:%M"),
            props.len(),
            photos_packed,
            excel_buffers.len(),
            if includes_config { "Sí" } else { "No" }
        );
        zf.start_file(
            format!("{root_folder}/LEEME_RESUMEN_CARTERA.txt"),
            opts_deflated,
        )
        .map_err(|e| e.to_string())?;
        zf.write_all(summary_txt.as_bytes())
            .map_err(|e| e.to_string())?;

        zf.finish().map_err(|e| e.to_string())?;
    }

    atomic_write_bytes(&zip_path, &buffer).map_err(|e| format!("No se pudo guardar ZIP local: {e}"))?;
    Ok((zip_path, props.len(), buffer))
}

fn extract_notas_rel_path(entry_name: &str) -> Option<String> {
    let norm = entry_name.replace('\\', "/");
    let rel = if let Some(idx) = norm.find("/notas/") {
        &norm[idx + "/notas/".len()..]
    } else if let Some(rest) = norm.strip_prefix("notas/") {
        rest
    } else {
        return None;
    };
    let clean = rel.trim_start_matches('/');
    if clean.is_empty() || clean.ends_with('/') || clean.contains("..") || clean.contains('/') {
        return None;
    }
    Some(clean.to_string())
}

fn extract_propiedades_rel_path(entry_name: &str) -> Option<String> {
    let norm = entry_name.replace('\\', "/");
    if norm.ends_with('/') || norm.contains("..") {
        return None;
    }
    if let Some(idx) = norm.find("/propiedades/") {
        let rel = &norm[idx + "/propiedades/".len()..];
        if !rel.is_empty() {
            return Some(rel.to_string());
        }
    } else if let Some(rel) = norm.strip_prefix("propiedades/") {
        if !rel.is_empty() {
            return Some(rel.to_string());
        }
    }
    None
}

pub fn restore_manual_backup_bytes(
    zip_bytes: &[u8],
    source_name: &str,
    st: &WorkspaceStorage,
    app: Option<&tauri::AppHandle>,
) -> Result<Value, String> {
    let cursor = Cursor::new(zip_bytes);
    let mut archive =
        ZipArchive::new(cursor).map_err(|e| format!("El archivo no es un .ZIP válido: {e}"))?;

    let mut manifest_val: Option<Value> = None;
    let mut raw_db_val: Option<Value> = None;
    let mut raw_db_bytes: Vec<u8> = Vec::new();
    let mut raw_cfg_val: Option<HadronConfig> = None;
    let mut pending_media: Vec<(String, Vec<u8>)> = Vec::new();
    let mut pending_notes: Vec<(String, Vec<u8>)> = Vec::new();

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().map_err(|e| e.to_string())?.to_string();
        if entry.is_dir() {
            continue;
        }
        if name.ends_with("datos_sistema/manifest.json") || name == "manifest.json" {
            let mut s = String::new();
            if entry.read_to_string(&mut s).is_ok() {
                manifest_val = serde_json::from_str(&s).ok();
            }
        } else if name.ends_with("datos_sistema/database.json")
            || name.ends_with("/database.json")
            || name == "database.json"
        {
            let mut raw_bytes = Vec::new();
            entry
                .read_to_end(&mut raw_bytes)
                .map_err(|e| format!("Error leyendo database.json: {e}"))?;
            let s = String::from_utf8(raw_bytes.clone())
                .map_err(|e| format!("Codificación UTF-8 inválida en database.json: {e}"))?;
            raw_db_bytes = raw_bytes;
            raw_db_val = Some(
                serde_json::from_str(&s)
                    .map_err(|e| format!("JSON inválido en backup: {e}"))?,
            );
        } else if name.ends_with("datos_sistema/hadron_config.json")
            || name.ends_with("/hadron_config.json")
            || name == "hadron_config.json"
        {
            let mut s = String::new();
            if entry.read_to_string(&mut s).is_ok() {
                raw_cfg_val = serde_json::from_str::<HadronConfig>(&s).ok();
            }
        } else if let Some(rel) = extract_propiedades_rel_path(&name) {
            let mut buf = Vec::new();
            if entry.read_to_end(&mut buf).is_ok() && !buf.is_empty() {
                pending_media.push((rel, buf));
            }
        } else if let Some(note_rel) = extract_notas_rel_path(&name) {
            let mut buf = Vec::new();
            if entry.read_to_end(&mut buf).is_ok() && !buf.is_empty() {
                pending_notes.push((note_rel, buf));
            }
        }
    }

    let raw_db = raw_db_val
        .ok_or_else(|| "No se encontró database.json dentro del archivo .ZIP.".to_string())?;

    // Verificación criptográfica SHA-256 (si el manifiesto v4+ incluye hash)
    let actual_db_sha = sha256_hex(&raw_db_bytes);
    let mut integrity_verified = false;
    if let Some(expected_sha) = manifest_val
        .as_ref()
        .and_then(|m| m.get("database_sha256"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
    {
        if !expected_sha.eq_ignore_ascii_case(&actual_db_sha) {
            return Err(format!(
                "Backup dañado o alterado (checksum SHA-256 inválido). Esperado: {}, Actual: {}. Se abortó la restauración para proteger tus datos.",
                expected_sha, actual_db_sha
            ));
        }
        integrity_verified = true;
    }

    // Automatic pre-restore safety snapshot
    let mut safety_path_str = String::new();
    if let Ok(current_all) = st.load_database() {
        let snap_dir = st.root.join("backups_manuales");
        let _ = fs::create_dir_all(&snap_dir);
        let snap_file = snap_dir.join(format!(
            "_pre_restore_auto_{}.json",
            Local::now().format("%Y%m%d_%H%M%S")
        ));
        if let Ok(txt) = serde_json::to_string_pretty(&current_all) {
            if atomic_write_bytes(&snap_file, txt.as_bytes()).is_ok() {
                safety_path_str = snap_file.to_string_lossy().to_string();
            }
        }
    }

    // Restaurar fotos y archivos de propiedades/ (incluso si la carpeta fue borrada)
    // v1.3.5: En restauración total ("borrar todo"), vaciar notas previas para evitar notas residuales
    let mut restored_notes: usize = 0;
    let notes_dir = st.notes_dir();
    let _ = fs::create_dir_all(&notes_dir);
    if let Ok(entries) = fs::read_dir(&notes_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                let _ = fs::remove_file(p);
            }
        }
    }
    for (fname, bytes) in pending_notes {
        if atomic_write_bytes(&notes_dir.join(&fname), &bytes).is_ok() {
            restored_notes += 1;
        }
    }
    let restored_folders: std::collections::HashSet<String> = raw_db
        .get("properties")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|p| {
                    p.get("folderName").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty())
                        .or_else(|| p.get("code").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty()))
                        .map(|s| s.to_string())
                })
                .collect()
        })
        .unwrap_or_default();

    let mut photos_restored: usize = 0;
    let props_root = st.root.join("propiedades");
    let _ = fs::create_dir_all(&props_root);
    // Limpiar carpetas residuales de propiedades que no pertenecen al backup restaurado
    if let Ok(entries) = fs::read_dir(&props_root) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                if let Some(dir_name) = p.file_name().and_then(|n| n.to_str()) {
                    if !restored_folders.contains(dir_name) {
                        let _ = fs::remove_dir_all(&p);
                    }
                }
            }
        }
    }
    for (rel, bytes) in pending_media {
        let top_folder = rel.split('/').next().unwrap_or("");
        if !restored_folders.contains(top_folder) {
            continue;
        }
        let target = props_root.join(&rel);
        if let Some(parent) = target.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if atomic_write_bytes(&target, &bytes).is_ok() && is_already_compressed_media(&rel) {
            photos_restored += 1;
        }
    }

    // Restaurar configuración del programa preservando la ruta local de este dispositivo
    let mut config_restored = false;
    let mut restored_cfg_json: Option<Value> = None;
    let pick_non_empty = |a: Option<String>, b: Option<String>| -> Option<String> {
        match a {
            Some(ref s) if !s.trim().is_empty() => a,
            _ => b,
        }
    };
    if let (Some(restored_cfg), Some(app_handle)) = (raw_cfg_val, app) {
        let current_cfg = WorkspaceStorage::load_config(app_handle);
        let merged_cfg = HadronConfig {
            workspace_dir: pick_non_empty(current_cfg.workspace_dir, restored_cfg.workspace_dir),
            autosave_seconds: restored_cfg.autosave_seconds.or(current_cfg.autosave_seconds),
            first_run_configured: Some(true),
            base_url: pick_non_empty(restored_cfg.base_url, current_cfg.base_url),
            gemini_api_key: pick_non_empty(restored_cfg.gemini_api_key, current_cfg.gemini_api_key),
            gemini_model: pick_non_empty(restored_cfg.gemini_model, current_cfg.gemini_model),
            dollar_cache: restored_cfg.dollar_cache.or(current_cfg.dollar_cache),
            broker_agency: pick_non_empty(restored_cfg.broker_agency, current_cfg.broker_agency),
            broker_credential: pick_non_empty(
                restored_cfg.broker_credential,
                current_cfg.broker_credential,
            ),
            profile_configured: restored_cfg
                .profile_configured
                .or(current_cfg.profile_configured),
            agency_code_prefix: pick_non_empty(
                restored_cfg.agency_code_prefix,
                current_cfg.agency_code_prefix,
            ),
            pdf_include_broker: restored_cfg
                .pdf_include_broker
                .or(current_cfg.pdf_include_broker),
            p2p_device_name: current_cfg.p2p_device_name,
            p2p_secret_hex: current_cfg.p2p_secret_hex,
            p2p_paired_peers: current_cfg.p2p_paired_peers,
            p2p_auto_sync: current_cfg.p2p_auto_sync,
            backup_encrypt_default: current_cfg.backup_encrypt_default,
            vault_key_salt_hex: current_cfg.vault_key_salt_hex,
            vault_key_check_hash: current_cfg.vault_key_check_hash,
            external_crms: restored_cfg.external_crms.or(current_cfg.external_crms),
            active_profile_id: current_cfg.active_profile_id,
            remember_last_profile: current_cfg.remember_last_profile,
            profile_auto_lock_minutes: current_cfg.profile_auto_lock_minutes,
        };
        if WorkspaceStorage::save_config(app_handle, &merged_cfg).is_ok() {
            config_restored = true;
            restored_cfg_json = serde_json::to_value(&merged_cfg).ok();
        }
    }

    let (migrated_db, from_schema, to_schema) =
        migrate_backup_payload(raw_db, manifest_val.as_ref());
    let updated_at = st.save_database(&migrated_db)?;
    let reloaded = st.load_database()?;

    let arr_len = |k: &str| -> usize {
        reloaded
            .get(k)
            .and_then(|v| v.as_array())
            .map(|a| a.len())
            .unwrap_or(0)
    };
    let props_count = arr_len("properties");
    let dict_count = arr_len("spell_custom_dict");
    let restored_profile_name: Option<String> = manifest_val
        .as_ref()
        .and_then(|m| m.get("profile_name"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            // Compatibilidad con backups previos: extraer nombre del perfil desde HADRON_Backup_<perfil>_YYYYMMDD_HHMMSS.zip
            let stem = Path::new(source_name)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("");
            let rest = stem
                .strip_prefix("HADRON_Backup_")
                .or_else(|| stem.strip_prefix("hadron_backup_"))?;
            let cleaned = rest.trim_end_matches("_CIFRADO");
            let parts: Vec<&str> = cleaned.split('_').collect();
            if parts.len() >= 3 {
                let candidate = parts[..parts.len() - 2].join(" ").replace('-', " ").trim().to_string();
                if !candidate.is_empty() && !candidate.chars().all(|c| c.is_ascii_digit()) {
                    return Some(candidate);
                }
            }
            None
        });

    let mut resp = json!({
        "status": "ok",
        "count": props_count,
        "photos_restored": photos_restored,
        "restored_notes": restored_notes,
        "restored_profile_name": restored_profile_name,
        "config_restored": config_restored,
        "config": restored_cfg_json,
        "summary": {
            "properties": props_count,
            "photos": photos_restored,
            "clients": arr_len("clients"),
            "inquiries": arr_len("inquiries"),
            "weekly_activity": arr_len("weekly_activity"),
            "sold_records": arr_len("sold_records"),
            "tasks": arr_len("tasks"),
            "business_goals": arr_len("business_goals"),
            "speech_templates": arr_len("speech_templates"),
            "notes": restored_notes,
            "spell_custom_dict": dict_count,
            "config_restored": config_restored,
        },
        "integrity_verified": integrity_verified,
        "sqlite_healthy": st.check_sqlite_integrity().unwrap_or(false),
        "database_sha256": actual_db_sha,
        "source_file": source_name,
        "migrated_from_schema": from_schema,
        "current_schema": to_schema,
        "safety_snapshot": safety_path_str,
        "updated_at": updated_at,
        "errors": [],
        "properties": reloaded.get("properties").cloned().unwrap_or_else(|| json!([]))
    });
    if let Some(obj) = resp.as_object_mut() {
        for ck in DEFAULT_CRM_KEYS {
            obj.insert(
                ck.into(),
                reloaded.get(ck).cloned().unwrap_or_else(|| json!([])),
            );
        }
    }
    Ok(resp)
}

pub fn restore_manual_backup_zip(
    zip_path: &Path,
    st: &WorkspaceStorage,
    app: Option<&tauri::AppHandle>,
) -> Result<Value, String> {
    let bytes = fs::read(zip_path).map_err(|e| format!("No se pudo leer el .ZIP: {e}"))?;
    let name = zip_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("backup.zip");
    restore_manual_backup_bytes(&bytes, name, st, app)
}


/// Restaura selectivamente módulos específicos (Vendido, Consultas, Clientes, Calendario/Tareas,
/// Agenda Semanal) desde un archivo `.ZIP` de respaldo en caso de emergencia, sin sobrescribir
/// propiedades ni el resto de la base de datos. Crea un backup preventivo antes de escribir.
///
/// - `modules`: lista de claves aceptadas (`"sold_records"`, `"inquiries"`, `"clients"`, `"calendar"`, `"tasks"`, `"weekly_activity"`).
/// - `mode`: `"merge"` (combina por `id` conservando registros actuales) o `"replace"` (reemplaza solo los módulos elegidos).
pub fn restore_selective_backup_bytes(
    zip_bytes: &[u8],
    source_name: &str,
    modules: &[String],
    mode: &str,
    st: &WorkspaceStorage,
    app: Option<&tauri::AppHandle>,
) -> Result<Value, String> {
    let mut target_keys: Vec<&'static str> = Vec::new();
    for m in modules {
        let key: Option<&'static str> = match m.trim().to_lowercase().as_str() {
            "properties" | "propiedades" | "cartera" => Some("properties"),
            "sold_records" | "vendido" => Some("sold_records"),
            "inquiries" | "consultas" | "busquedas" => Some("inquiries"),
            "clients" | "clientes" => Some("clients"),
            "calendar" | "calendario" | "tasks" | "tareas" => Some("tasks"),
            "weekly_activity" | "agenda_semanal" | "agenda" => Some("weekly_activity"),
            "notes" | "notas" => Some("notes"),
            "spell_custom_dict" | "diccionario" | "dictionary" => Some("spell_custom_dict"),
            "tombstones" | "eliminados" => Some("tombstones"),
            "config" | "configuracion" | "inmobiliaria" => Some("config"),
            _ => None,
        };
        if let Some(k) = key {
            if !target_keys.contains(&k) {
                target_keys.push(k);
            }
        }
    }
    if target_keys.is_empty() {
        return Err("Seleccioná al menos un módulo válido para restaurar (Vendido, Consultas, Clientes, Calendario o Agenda Semanal).".to_string());
    }

    let cursor = Cursor::new(zip_bytes);
    let mut archive =
        ZipArchive::new(cursor).map_err(|e| format!("El archivo no es un .ZIP válido: {e}"))?;

    let mut manifest_val: Option<Value> = None;
    let mut raw_db_bytes: Vec<u8> = Vec::new();
    let mut raw_db_val: Option<Value> = None;
    let mut raw_cfg_val: Option<HadronConfig> = None;
    let mut pending_notes: Vec<(String, Vec<u8>)> = Vec::new();
    let mut pending_media: Vec<(String, Vec<u8>)> = Vec::new();

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().map_err(|e| e.to_string())?.to_string();
        if entry.is_dir() {
            continue;
        }
        if name.ends_with("datos_sistema/manifest.json") || name == "manifest.json" {
            let mut s = String::new();
            if entry.read_to_string(&mut s).is_ok() {
                manifest_val = serde_json::from_str(&s).ok();
            }
        } else if name.ends_with("datos_sistema/database.json")
            || name.ends_with("/database.json")
            || name == "database.json"
        {
            let mut buf = Vec::new();
            entry
                .read_to_end(&mut buf)
                .map_err(|e| format!("Error leyendo database.json: {e}"))?;
            let s = String::from_utf8(buf.clone())
                .map_err(|e| format!("Codificación UTF-8 inválida en database.json: {e}"))?;
            raw_db_bytes = buf;
            raw_db_val = Some(
                serde_json::from_str(&s).map_err(|e| format!("JSON inválido en backup: {e}"))?,
            );
        } else if name.ends_with("datos_sistema/hadron_config.json")
            || name.ends_with("/hadron_config.json")
            || name == "hadron_config.json"
        {
            let mut s = String::new();
            if entry.read_to_string(&mut s).is_ok() {
                raw_cfg_val = serde_json::from_str::<HadronConfig>(&s).ok();
            }
        } else if let Some(note_rel) = extract_notas_rel_path(&name) {
            let mut buf = Vec::new();
            if entry.read_to_end(&mut buf).is_ok() && !buf.is_empty() {
                pending_notes.push((note_rel, buf));
            }
        } else if let Some(media_rel) = extract_propiedades_rel_path(&name) {
            let mut buf = Vec::new();
            if entry.read_to_end(&mut buf).is_ok() && !buf.is_empty() {
                pending_media.push((media_rel, buf));
            }
        }
    }

    let backup_db = raw_db_val
        .ok_or_else(|| "No se encontró database.json dentro del archivo .ZIP.".to_string())?;

    let actual_db_sha = sha256_hex(&raw_db_bytes);
    let mut integrity_verified = false;
    if let Some(expected_sha) = manifest_val
        .as_ref()
        .and_then(|m| m.get("database_sha256"))
        .and_then(|v| v.as_str())
    {
        if !expected_sha.trim().is_empty() {
            if !expected_sha.eq_ignore_ascii_case(&actual_db_sha) {
                return Err(format!(
                    "Integridad comprometida: SHA-256 de database.json no coincide con manifest.json (esperado {}..., obtenido {}...).",
                    &expected_sha.chars().take(12).collect::<String>(),
                    &actual_db_sha.chars().take(12).collect::<String>()
                ));
            }
            integrity_verified = true;
        }
    }

    let is_p2p_auto = source_name == "p2p_sync_auto.zip";
    // Snapshot preventivo automático solo en restauraciones manuales (evita saturar disco en P2P auto-sync)
    let safety_path = if is_p2p_auto {
        String::new()
    } else {
        create_manual_backup_zip_with_bytes(st, None)
            .ok()
            .map(|(p, _, _)| p.to_string_lossy().to_string())
            .unwrap_or_default()
    };

    let mut live_db = st.load_database()?;
    let replace_mode = mode.trim().eq_ignore_ascii_case("replace");
    let mut restored_counts = serde_json::Map::new();
    let mut total_changes: usize = 0;
    let mut db_changes: usize = 0;

    if target_keys.contains(&"notes") {
        let notes_dir = st.notes_dir();
        let _ = fs::create_dir_all(&notes_dir);
        if replace_mode {
            if let Ok(entries) = fs::read_dir(&notes_dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_file() {
                        let _ = fs::remove_file(p);
                    }
                }
            }
        }
        let mut notes_restored = 0usize;
        for (fname, bytes) in &pending_notes {
            let target = notes_dir.join(fname);
            let same = fs::read(&target).map(|existing| existing == *bytes).unwrap_or(false);
            if !same && atomic_write_bytes(&target, bytes).is_ok() {
                notes_restored += 1;
            }
        }
        total_changes += notes_restored;
        restored_counts.insert("notes".to_string(), json!(notes_restored));
    }
    let skip_photos = modules
        .iter()
        .any(|m| m.trim().eq_ignore_ascii_case("no_photos"));
    if target_keys.contains(&"properties") && !skip_photos && !pending_media.is_empty() {
        let props_root = st.root.join("propiedades");
        let mut media_changed = 0usize;
        for (rel, bytes) in &pending_media {
            let target = props_root.join(rel);
            let same = fs::read(&target).map(|existing| existing == *bytes).unwrap_or(false);
            if same {
                continue;
            }
            if let Some(parent) = target.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if atomic_write_bytes(&target, bytes).is_ok() {
                media_changed += 1;
            }
        }
        total_changes += media_changed;
    }

    if let Some(live_obj) = live_db.as_object_mut() {
        let smart_merge = mode.trim().eq_ignore_ascii_case("smart_merge");
        let mut tombstone_map: std::collections::HashMap<(String, String), String> =
            std::collections::HashMap::new();
        if !replace_mode {
            let local_core_count: usize = [
                "properties",
                "clients",
                "inquiries",
                "tasks",
                "sold_records",
                "weekly_activity",
            ]
            .iter()
            .map(|k| {
                live_obj
                    .get(*k)
                    .and_then(|v| v.as_array())
                    .map(|a| a.len())
                    .unwrap_or(0)
            })
            .sum();
            let incoming_core_count: usize = [
                "properties",
                "clients",
                "inquiries",
                "tasks",
                "sold_records",
                "weekly_activity",
            ]
            .iter()
            .map(|k| {
                backup_db
                    .get(*k)
                    .and_then(|v| v.as_array())
                    .map(|a| a.len())
                    .unwrap_or(0)
            })
            .sum();
            // Si la base local fue vaciada/reseteada (0 registros) y el par remoto trae datos,
            // ignorar los tombstones locales para hidratar limpiamente desde el par remoto.
            let local_empty_hydrating =
                smart_merge && local_core_count == 0 && incoming_core_count > 0;

            let mut collect_tombs = |arr_opt: Option<&Vec<Value>>| {
                if let Some(arr) = arr_opt {
                    for t in arr {
                        let col = t.get("collection").and_then(|v| v.as_str()).unwrap_or("").trim();
                        let iid = t.get("item_id").and_then(|v| v.as_str()).unwrap_or("").trim();
                        let del = t.get("deleted_at").and_then(|v| v.as_str()).unwrap_or("").trim();
                        if !col.is_empty() && !iid.is_empty() && !del.is_empty() {
                            let k = (col.to_string(), iid.to_string());
                            let newer = tombstone_map
                                .get(&k)
                                .map(|old| del > old.as_str())
                                .unwrap_or(true);
                            if newer {
                                tombstone_map.insert(k, del.to_string());
                            }
                        }
                    }
                }
            };
            if !local_empty_hydrating {
                collect_tombs(live_obj.get("tombstones").and_then(|v| v.as_array()));
            }
            collect_tombs(backup_db.get("tombstones").and_then(|v| v.as_array()));
            let mut merged_tombs: Vec<Value> = tombstone_map
                .iter()
                .map(|((col, iid), del)| {
                    json!({
                        "id": format!("{col}:{iid}"),
                        "collection": col,
                        "item_id": iid,
                        "deleted_at": del
                    })
                })
                .collect();
            merged_tombs.sort_by(|a, b| {
                let da = a.get("deleted_at").and_then(|v| v.as_str()).unwrap_or("");
                let db = b.get("deleted_at").and_then(|v| v.as_str()).unwrap_or("");
                db.cmp(da)
            });
            merged_tombs.truncate(2000);
            live_obj.insert("tombstones".to_string(), Value::Array(merged_tombs));
        }

        for key in &target_keys {
            if *key == "notes" || *key == "config" || *key == "tombstones" {
                continue;
            }
            let incoming = backup_db
                .get(*key)
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();

            if replace_mode {
                let cnt = incoming.len();
                live_obj.insert((*key).to_string(), Value::Array(incoming));
                restored_counts.insert((*key).to_string(), json!(cnt));
                db_changes += cnt;
                total_changes += cnt;
            } else {
                let extract_ts = |v: &Value| -> String {
                    v.get("updated_at")
                        .or_else(|| v.get("updatedAt"))
                        .or_else(|| v.get("modifiedAt"))
                        .or_else(|| v.get("date"))
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .trim()
                        .to_string()
                };
                let extract_key = |v: &Value| -> Option<String> {
                    v.get("id")
                        .or_else(|| v.get("code"))
                        .and_then(|x| x.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from)
                };
                let mut current = live_obj
                    .get(*key)
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
                let mut merged_added_or_updated = 0usize;

                // Aplicar tombstones remotos/locales a la lista local (propagar borrados)
                if smart_merge && !tombstone_map.is_empty() {
                    let before_len = current.len();
                    current.retain(|local_item| {
                        if let Some(lid) = extract_key(local_item) {
                            if let Some(del_at) = tombstone_map.get(&((*key).to_string(), lid)) {
                                let local_ts = extract_ts(local_item);
                                if local_ts.is_empty() || del_at.as_str() >= local_ts.as_str() {
                                    return false;
                                }
                            }
                        }
                        true
                    });
                    if current.len() < before_len {
                        merged_added_or_updated += before_len - current.len();
                    }
                }

                for item in incoming {
                    if let Some(id_str) = extract_key(&item) {
                        // Evitar resucitar elementos eliminados posteriormente
                        if smart_merge {
                            if let Some(del_at) = tombstone_map.get(&((*key).to_string(), id_str.clone())) {
                                let inc_ts = extract_ts(&item);
                                if inc_ts.is_empty() || del_at.as_str() >= inc_ts.as_str() {
                                    continue;
                                }
                            }
                        }
                        if let Some(pos) = current
                            .iter()
                            .position(|x| extract_key(x).as_deref() == Some(id_str.as_str()))
                        {
                            if smart_merge {
                                let local_ts = extract_ts(&current[pos]);
                                let inc_ts = extract_ts(&item);
                                // Proteger registros locales más nuevos: solo reemplazar si el entrante es más reciente
                                if !inc_ts.is_empty() && (local_ts.is_empty() || inc_ts > local_ts) {
                                    current[pos] = item;
                                    merged_added_or_updated += 1;
                                }
                            } else {
                                current[pos] = item;
                                merged_added_or_updated += 1;
                            }
                        } else {
                            current.push(item);
                            merged_added_or_updated += 1;
                        }
                    } else if !current.contains(&item) {
                        current.push(item);
                        merged_added_or_updated += 1;
                    }
                }
                live_obj.insert((*key).to_string(), Value::Array(current));
                restored_counts.insert((*key).to_string(), json!(merged_added_or_updated));
                db_changes += merged_added_or_updated;
                total_changes += merged_added_or_updated;
            }
        }
    }

    // Restaurar datos de inmobiliaria/configuración si fue solicitado o si faltan localmente
    let mut config_restored = false;
    let mut restored_cfg_json: Option<Value> = None;
    if let (Some(restored_cfg), Some(app_handle)) = (raw_cfg_val, app) {
        let current_cfg = WorkspaceStorage::load_config(app_handle);
        let explicitly_requested = target_keys.contains(&"config");
        let missing_local_agency = current_cfg
            .broker_agency
            .as_deref()
            .map(|s| s.trim().is_empty())
            .unwrap_or(true);
        if explicitly_requested || missing_local_agency {
            let pick_non_empty = |a: Option<String>, b: Option<String>| -> Option<String> {
                match a {
                    Some(ref s) if !s.trim().is_empty() => a,
                    _ => b,
                }
            };
            let merged_cfg = HadronConfig {
                workspace_dir: pick_non_empty(current_cfg.workspace_dir, restored_cfg.workspace_dir),
                autosave_seconds: restored_cfg.autosave_seconds.or(current_cfg.autosave_seconds),
                first_run_configured: Some(true),
                base_url: pick_non_empty(restored_cfg.base_url, current_cfg.base_url),
                gemini_api_key: pick_non_empty(restored_cfg.gemini_api_key, current_cfg.gemini_api_key),
                gemini_model: pick_non_empty(restored_cfg.gemini_model, current_cfg.gemini_model),
                dollar_cache: restored_cfg.dollar_cache.or(current_cfg.dollar_cache),
                broker_agency: pick_non_empty(restored_cfg.broker_agency, current_cfg.broker_agency),
                broker_credential: pick_non_empty(restored_cfg.broker_credential, current_cfg.broker_credential),
                profile_configured: restored_cfg.profile_configured.or(current_cfg.profile_configured),
                agency_code_prefix: pick_non_empty(restored_cfg.agency_code_prefix, current_cfg.agency_code_prefix),
                pdf_include_broker: restored_cfg.pdf_include_broker.or(current_cfg.pdf_include_broker),
                p2p_device_name: current_cfg.p2p_device_name,
                p2p_secret_hex: current_cfg.p2p_secret_hex,
                p2p_paired_peers: current_cfg.p2p_paired_peers,
                p2p_auto_sync: current_cfg.p2p_auto_sync,
                backup_encrypt_default: current_cfg.backup_encrypt_default,
                vault_key_salt_hex: current_cfg.vault_key_salt_hex,
                vault_key_check_hash: current_cfg.vault_key_check_hash,
                external_crms: restored_cfg.external_crms.or(current_cfg.external_crms),
                active_profile_id: current_cfg.active_profile_id,
                remember_last_profile: current_cfg.remember_last_profile,
                profile_auto_lock_minutes: current_cfg.profile_auto_lock_minutes,
            };
            if WorkspaceStorage::save_config(app_handle, &merged_cfg).is_ok() {
                config_restored = true;
                restored_cfg_json = serde_json::to_value(&merged_cfg).ok();
                restored_counts.insert("config".to_string(), json!(1));
                total_changes += 1;
            }
        }
    }

    if replace_mode || db_changes > 0 {
        st.save_database(&live_db)?;
    }
    let reloaded = st.load_database()?;

    Ok(json!({
        "status": "ok",
        "source": source_name,
        "mode": if replace_mode { "replace" } else { "merge" },
        "modules": target_keys,
        "restored_counts": Value::Object(restored_counts),
        "changed_total": total_changes,
        "config_restored": config_restored,
        "config": restored_cfg_json,
        "spell_custom_dict": reloaded.get("spell_custom_dict").cloned().unwrap_or_else(|| json!([])),
        "integrity_verified": integrity_verified,
        "safety_backup_path": safety_path,
    }))
}

pub fn restore_selective_backup_zip(
    zip_path: &Path,
    modules: &[String],
    mode: &str,
    st: &WorkspaceStorage,
    app: Option<&tauri::AppHandle>,
) -> Result<Value, String> {
    let bytes = fs::read(zip_path).map_err(|e| format!("No se pudo leer el .ZIP: {e}"))?;
    let name = zip_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("backup.zip");
    restore_selective_backup_bytes(&bytes, name, modules, mode, st, app)
}

/// Analiza un paquete .ZIP entrante y calcula un Diff Preview de 3 vías contra el estado local
/// SIN modificar ningún archivo ni tabla en disco (v1.5.0 Sincronización Híbrida On-Demand).
pub fn preview_sync_diff_bytes(
    zip_bytes: &[u8],
    source_name: &str,
    st: &WorkspaceStorage,
) -> Result<Value, String> {
    let cursor = Cursor::new(zip_bytes);
    let mut archive =
        ZipArchive::new(cursor).map_err(|e| format!("El archivo no es un .ZIP válido: {e}"))?;

    let mut manifest_val: Option<Value> = None;
    let mut raw_db_bytes: Vec<u8> = Vec::new();
    let mut raw_db_val: Option<Value> = None;
    let mut incoming_notes_count = 0usize;
    let mut incoming_photos_count = 0usize;
    let mut incoming_photos_bytes = 0u64;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().map_err(|e| e.to_string())?.replace('\\', "/");
        if name.ends_with("datos_sistema/manifest.json") || name == "manifest.json" {
            let mut s = String::new();
            if entry.read_to_string(&mut s).is_ok() {
                manifest_val = serde_json::from_str(&s).ok();
            }
        } else if name.ends_with("datos_sistema/database.json")
            || name.ends_with("/database.json")
            || name == "database.json"
        {
            let mut buf = Vec::new();
            entry
                .read_to_end(&mut buf)
                .map_err(|e| format!("Error leyendo database.json: {e}"))?;
            let s = String::from_utf8(buf.clone())
                .map_err(|e| format!("Codificación UTF-8 inválida en database.json: {e}"))?;
            raw_db_bytes = buf;
            raw_db_val = Some(
                serde_json::from_str(&s).map_err(|e| format!("JSON inválido en paquete: {e}"))?,
            );
        } else if extract_notas_rel_path(&name).is_some() {
            incoming_notes_count += 1;
        } else if extract_propiedades_rel_path(&name).is_some() {
            incoming_photos_count += 1;
            incoming_photos_bytes = incoming_photos_bytes.saturating_add(entry.size());
        }
    }

    let backup_db = raw_db_val
        .ok_or_else(|| "No se encontró database.json dentro del paquete .ZIP.".to_string())?;

    let actual_db_sha = sha256_hex(&raw_db_bytes);
    let mut sha256_valid = true;
    if let Some(expected_sha) = manifest_val
        .as_ref()
        .and_then(|m| m.get("database_sha256"))
        .and_then(|v| v.as_str())
    {
        if !expected_sha.trim().is_empty() && !expected_sha.eq_ignore_ascii_case(&actual_db_sha) {
            sha256_valid = false;
        }
    }

    let live_db = st.load_database()?;

    let extract_ts = |v: &Value| -> String {
        v.get("updated_at")
            .or_else(|| v.get("updatedAt"))
            .or_else(|| v.get("modifiedAt"))
            .or_else(|| v.get("date"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .trim()
            .to_string()
    };
    let extract_key = |v: &Value| -> Option<String> {
        v.get("id")
            .or_else(|| v.get("code"))
            .and_then(|x| x.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
    };

    let tracked = [
        ("properties", "Propiedades"),
        ("clients", "Clientes"),
        ("inquiries", "Consultas"),
        ("weekly_activity", "Agenda Semanal"),
        ("tasks", "Calendario y Tareas"),
        ("sold_records", "Ventas y Cierres"),
    ];

    let mut modules_diff = Vec::new();
    for (key, label) in tracked {
        let local_arr = live_db
            .get(key)
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let inc_arr = backup_db
            .get(key)
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        let mut new_items = 0usize;
        let mut newer_incoming = 0usize;
        let mut protected_local = 0usize;

        for item in &inc_arr {
            if let Some(id_str) = extract_key(item) {
                if let Some(existing) = local_arr
                    .iter()
                    .find(|x| extract_key(x).as_deref() == Some(id_str.as_str()))
                {
                    let local_ts = extract_ts(existing);
                    let inc_ts = extract_ts(item);
                    if !inc_ts.is_empty() && (local_ts.is_empty() || inc_ts > local_ts) {
                        newer_incoming += 1;
                    } else if !local_ts.is_empty() && !inc_ts.is_empty() && local_ts > inc_ts {
                        protected_local += 1;
                    }
                } else {
                    new_items += 1;
                }
            } else if !local_arr.contains(item) {
                new_items += 1;
            }
        }

        modules_diff.push(json!({
            "key": key,
            "label": label,
            "local_count": local_arr.len(),
            "incoming_count": inc_arr.len(),
            "new_items": new_items,
            "newer_incoming": newer_incoming,
            "protected_local": protected_local
        }));
    }

    let local_notes_count = fs::read_dir(st.notes_dir())
        .map(|rd| rd.flatten().filter(|e| e.path().is_file()).count())
        .unwrap_or(0);

    modules_diff.push(json!({
        "key": "notes",
        "label": "Notas Markdown (.md)",
        "local_count": local_notes_count,
        "incoming_count": incoming_notes_count,
        "new_items": incoming_notes_count.saturating_sub(local_notes_count),
        "newer_incoming": incoming_notes_count.min(local_notes_count),
        "protected_local": 0
    }));

    let photo_mb = ((incoming_photos_bytes as f64) / (1024.0 * 1024.0) * 100.0).round() / 100.0;
    let source_version = manifest_val
        .as_ref()
        .and_then(|m| m.get("app_version"))
        .and_then(|v| v.as_str())
        .unwrap_or("desconocida")
        .to_string();
    let exported_at = manifest_val
        .as_ref()
        .and_then(|m| m.get("exported_at").or_else(|| m.get("created_at")))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    Ok(json!({
        "status": "ok",
        "source": source_name,
        "sha256_valid": sha256_valid,
        "source_version": source_version,
        "exported_at": exported_at,
        "photo_count": incoming_photos_count,
        "photo_mb": photo_mb,
        "modules": modules_diff
    }))
}


/// Crea un paquete ZIP liviano en memoria para sincronización P2P (sin Excel ni archivo en disco).
pub fn create_p2p_sync_zip_bytes(
    st: &WorkspaceStorage,
    cfg: Option<&HadronConfig>,
) -> Result<(Vec<u8>, String), String> {
    create_p2p_sync_zip_bytes_opts(st, cfg, true)
}

/// Variante con control de fotos (`include_photos = false` para ahorrar datos móviles 4G/5G).
pub fn create_p2p_sync_zip_bytes_opts(
    st: &WorkspaceStorage,
    cfg: Option<&HadronConfig>,
    include_photos: bool,
) -> Result<(Vec<u8>, String), String> {
    let db = st.load_database()?;
    let props = db
        .get("properties")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let stamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
    let root_folder = format!("P2P_SYNC_HADRON_v{APP_VERSION}_{stamp}");

    let active_folders: std::collections::HashSet<String> = props
        .iter()
        .filter_map(|p| {
            let f = p
                .get("folderName")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    p.get("code")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim())
                        .filter(|s| !s.is_empty())
                });
            f.map(|s| s.to_string())
        })
        .collect();

    let props_dir = st.root.join("propiedades");
    let mut media_files: Vec<(String, PathBuf)> = Vec::new();
    if include_photos && props_dir.is_dir() {
        for folder in &active_folders {
            let fpath = props_dir.join(folder);
            if fpath.is_dir() {
                walk_collect_rel_files(&props_dir, &fpath, &mut media_files);
            }
        }
    }

    let mut buffer: Vec<u8> = Vec::new();
    let mut photos_packed: usize = 0;
    let mut notes_packed: usize = 0;
    let db_sha256: String;
    let mut canonical_hasher = Sha256::new();
    {
        let cursor = Cursor::new(&mut buffer);
        let mut zf = ZipWriter::new(cursor);
        let opts_deflated =
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let opts_stored =
            SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        // Hash canónico independiente de plataforma/ruta local (excluye workspace_dir y metadatos de versión)
        let mut canonical_db = db.clone();
        if let Some(obj) = canonical_db.as_object_mut() {
            obj.remove("workspace_dir");
            obj.remove("version");
            obj.remove("app_version");
            obj.remove("schema_version");
        }
        let canonical_db_bytes = serde_json::to_string(&canonical_db)
            .unwrap_or_default()
            .into_bytes();
        canonical_hasher.update(&canonical_db_bytes);

        let db_json_bytes = serde_json::to_string(&db)
            .unwrap_or_default()
            .into_bytes();
        db_sha256 = sha256_hex(&db_json_bytes);
        zf.start_file(
            format!("{root_folder}/datos_sistema/database.json"),
            opts_deflated,
        )
        .map_err(|e| e.to_string())?;
        zf.write_all(&db_json_bytes).map_err(|e| e.to_string())?;

        if let Some(c) = cfg {
            let safe_cfg = c.sanitized_for_backup();
            if let Ok(cfg_raw) = serde_json::to_string(&safe_cfg) {
                zf.start_file(
                    format!("{root_folder}/datos_sistema/hadron_config.json"),
                    opts_deflated,
                )
                .map_err(|e| e.to_string())?;
                zf.write_all(cfg_raw.as_bytes())
                    .map_err(|e| e.to_string())?;
            }
        }

        for (rel_path, abs_path) in &media_files {
            if let Ok(file_bytes) = fs::read(abs_path) {
                let entry_opts = if is_already_compressed_media(rel_path) {
                    opts_stored
                } else {
                    opts_deflated
                };
                if zf
                    .start_file(format!("{root_folder}/propiedades/{rel_path}"), entry_opts)
                    .is_ok()
                {
                    if zf.write_all(&file_bytes).is_ok() && is_already_compressed_media(rel_path) {
                        photos_packed += 1;
                    }
                }
            }
        }

        let notes_dir = st.notes_dir();
        if notes_dir.exists() {
            let mut note_files: Vec<(String, PathBuf)> = Vec::new();
            walk_collect_rel_files(&notes_dir, &notes_dir, &mut note_files);
            note_files.sort_by(|a, b| a.0.cmp(&b.0));
            for (rel_path, abs_path) in &note_files {
                if let Ok(file_bytes) = fs::read(abs_path) {
                    canonical_hasher.update(rel_path.as_bytes());
                    canonical_hasher.update(&file_bytes);
                    if zf
                        .start_file(format!("{root_folder}/notas/{rel_path}"), opts_deflated)
                        .is_ok()
                    {
                        if zf.write_all(&file_bytes).is_ok() {
                            notes_packed += 1;
                        }
                    }
                }
            }
        }

        let manifest = json!({
            "format_version": BACKUP_FORMAT_VERSION,
            "app_version": APP_VERSION,
            "created_at": Local::now().to_rfc3339(),
            "platform": WorkspaceStorage::platform_name(),
            "properties_count": props.len(),
            "photos_count": photos_packed,
            "notes_count": notes_packed,
            "database_sha256": db_sha256,
            "p2p_lightweight": true
        });
        let manifest_raw = serde_json::to_string(&manifest).unwrap_or_default();
        zf.start_file(format!("{root_folder}/MANIFEST.json"), opts_deflated)
            .map_err(|e| e.to_string())?;
        zf.write_all(manifest_raw.as_bytes())
            .map_err(|e| e.to_string())?;
        zf.finish().map_err(|e| e.to_string())?;
    }

    let digest = canonical_hasher.finalize();
    let canonical_sync_hash: String = digest.iter().map(|b| format!("{:02x}", b)).collect();
    Ok((buffer, canonical_sync_hash))
}

pub fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    let mut i = 0;
    while i < input.len() {
        let b0 = input[i];
        let b1 = if i + 1 < input.len() { input[i + 1] } else { 0 };
        let b2 = if i + 2 < input.len() { input[i + 2] } else { 0 };
        let n = ((b0 as u32) << 16) | ((b1 as u32) << 8) | (b2 as u32);
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        if i + 1 < input.len() {
            out.push(TABLE[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if i + 2 < input.len() {
            out.push(TABLE[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
        i += 3;
    }
    out
}

pub fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    fn val(b: u8) -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.len() % 4 != 0 {
        return Err("Base64 inválido (longitud incorrecta)".into());
    }
    let mut out = Vec::with_capacity((clean.len() / 4) * 3);
    for chunk in clean.chunks(4) {
        let a = val(chunk[0]).ok_or("Base64 inválido")?;
        let b = val(chunk[1]).ok_or("Base64 inválido")?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2]).ok_or("Base64 inválido")?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3]).ok_or("Base64 inválido")?;
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

/// Envuelve un backup `.ZIP` en un sobre `.ZIP` portable cifrado con contraseña (`HENC1`:
/// PBKDF2-HMAC-SHA256 + ChaCha20 + HMAC-SHA256), ocultando tanto datos como nombres de archivos.
pub fn wrap_backup_zip_encrypted(inner_zip_bytes: &[u8], password: &str) -> Result<Vec<u8>, String> {
    let sealed = crate::security::seal_bytes_with_password(inner_zip_bytes, password)?;
    let mut out_buf: Vec<u8> = Vec::with_capacity(sealed.len() + 1024);
    {
        let cursor = Cursor::new(&mut out_buf);
        let mut zf = ZipWriter::new(cursor);
        let opts_stored =
            SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        let opts_deflated =
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        let manifest = json!({
            "format": "hadron_encrypted_zip_v1",
            "encrypted": true,
            "kdf": "PBKDF2-HMAC-SHA256",
            "cipher": "ChaCha20-HMAC-SHA256",
            "app_version": APP_VERSION,
            "created_at": Local::now().to_rfc3339(),
            "payload": crate::security::ENCRYPTED_BACKUP_PAYLOAD_NAME
        });
        let manifest_bytes = serde_json::to_string_pretty(&manifest)
            .unwrap_or_default()
            .into_bytes();
        zf.start_file(crate::security::ENCRYPTED_BACKUP_MANIFEST_NAME, opts_deflated)
            .map_err(|e| e.to_string())?;
        zf.write_all(&manifest_bytes).map_err(|e| e.to_string())?;

        zf.start_file(crate::security::ENCRYPTED_BACKUP_PAYLOAD_NAME, opts_stored)
            .map_err(|e| e.to_string())?;
        zf.write_all(&sealed).map_err(|e| e.to_string())?;

        let readme = concat!(
            "RESPALDO CIFRADO — HADRON CRM\n",
            "=============================\n\n",
            "Este archivo .ZIP está protegido con contraseña (ChaCha20 + PBKDF2-HMAC-SHA256 + HMAC-SHA256).\n",
            "Para restaurarlo, importalo desde HADRON CRM e ingresá la contraseña elegida al exportarlo.\n"
        );
        zf.start_file("LEEME_CIFRADO.txt", opts_deflated)
            .map_err(|e| e.to_string())?;
        zf.write_all(readme.as_bytes()).map_err(|e| e.to_string())?;
        zf.finish().map_err(|e| e.to_string())?;
    }
    Ok(out_buf)
}

/// Detecta si un `.ZIP` corresponde a un respaldo cifrado `hadron_encrypted_zip_v1`.
/// Si no está cifrado, devuelve los bytes originales sin cambios (100 % retrocompatible).
pub fn unwrap_backup_zip_if_encrypted(
    zip_bytes: &[u8],
    password: Option<&str>,
) -> Result<(Vec<u8>, bool), String> {
    let cursor = Cursor::new(zip_bytes);
    let mut archive =
        ZipArchive::new(cursor).map_err(|e| format!("El archivo no es un .ZIP válido: {e}"))?;

    let mut enc_entry_idx: Option<usize> = None;
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index(i) {
            if let Ok(name) = entry.name() {
                if name == crate::security::ENCRYPTED_BACKUP_PAYLOAD_NAME
                    || name.ends_with(&format!("/{}", crate::security::ENCRYPTED_BACKUP_PAYLOAD_NAME))
                {
                    enc_entry_idx = Some(i);
                    break;
                }
            }
        }
    }

    let Some(idx) = enc_entry_idx else {
        return Ok((zip_bytes.to_vec(), false));
    };

    let pass = password.map(str::trim).unwrap_or("");
    if pass.is_empty() {
        return Err(crate::security::ENCRYPTED_PASSWORD_REQUIRED_ERR.to_string());
    }
    let mut entry = archive.by_index(idx).map_err(|e| e.to_string())?;
    let mut sealed = Vec::new();
    entry
        .read_to_end(&mut sealed)
        .map_err(|e| format!("No se pudo leer el bloque cifrado: {e}"))?;
    let plain = crate::security::open_bytes_with_password(&sealed, pass)?;
    Ok((plain, true))
}

/// Genera un respaldo `.ZIP` manual con cifrado opcional por contraseña.
pub fn create_manual_backup_zip_with_password(
    st: &WorkspaceStorage,
    cfg: Option<&HadronConfig>,
    password: Option<&str>,
) -> Result<(PathBuf, usize, Vec<u8>, bool), String> {
    let (zip_path, count, bytes) = create_manual_backup_zip_with_bytes(st, cfg)?;
    let pass = password.map(str::trim).unwrap_or("");
    if pass.is_empty() {
        return Ok((zip_path, count, bytes, false));
    }
    let enc_bytes = wrap_backup_zip_encrypted(&bytes, pass)?;
    let enc_name = zip_path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| format!("{s}_CIFRADO.zip"))
        .unwrap_or_else(|| "BACKUP_HADRON_CIFRADO.zip".to_string());
    let enc_path = zip_path
        .parent()
        .unwrap_or(&st.root)
        .join(&enc_name);
    atomic_write_bytes(&enc_path, &enc_bytes)?;
    if enc_path != zip_path {
        let _ = fs::remove_file(&zip_path);
    }
    Ok((enc_path, count, enc_bytes, true))
}

pub fn restore_manual_backup_bytes_with_password(
    zip_bytes: &[u8],
    source_name: &str,
    password: Option<&str>,
    st: &WorkspaceStorage,
    app: Option<&tauri::AppHandle>,
) -> Result<Value, String> {
    let (plain, was_encrypted) = unwrap_backup_zip_if_encrypted(zip_bytes, password)?;
    let mut res = restore_manual_backup_bytes(&plain, source_name, st, app)?;
    if let Some(obj) = res.as_object_mut() {
        obj.insert("was_encrypted".into(), json!(was_encrypted));
    }
    Ok(res)
}

pub fn restore_selective_backup_bytes_with_password(
    zip_bytes: &[u8],
    source_name: &str,
    modules: &[String],
    mode: &str,
    password: Option<&str>,
    st: &WorkspaceStorage,
    app: Option<&tauri::AppHandle>,
) -> Result<Value, String> {
    let (plain, was_encrypted) = unwrap_backup_zip_if_encrypted(zip_bytes, password)?;
    let mut res = restore_selective_backup_bytes(&plain, source_name, modules, mode, st, app)?;
    if let Some(obj) = res.as_object_mut() {
        obj.insert("was_encrypted".into(), json!(was_encrypted));
    }
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_ws(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        std::env::temp_dir().join(format!("hadron_test_{tag}_{nanos}"))
    }

    #[test]
    fn test_full_backup_restore_roundtrip_after_total_wipe() {
        let dir1 = temp_ws("roundtrip_src");
        let st1 = WorkspaceStorage::new(dir1.clone()).expect("workspace 1");

        // Cargar propiedad + cliente + foto real
        let photo_dir = dir1.join("propiedades").join("RAIZ-0001").join("fotos");
        fs::create_dir_all(&photo_dir).unwrap();
        let fake_jpeg = vec![0xFFu8, 0xD8, 0xFF, 0xE0, 0x00, 0x10, b'J', b'F', b'I', b'F'];
        atomic_write_bytes(&photo_dir.join("foto_01.jpg"), &fake_jpeg).unwrap();

        let payload = json!({
            "properties": [{
                "id": "p_1",
                "code": "RAIZ-0001",
                "folderName": "RAIZ-0001",
                "address": "Bv. Oroño 850",
                "location": "Rosario, Santa Fe",
                "propertyType": "Departamento",
                "operationType": "Venta",
                "priceUsd": 125000,
                "photos": [{ "file": "foto_01.jpg", "included": true }]
            }],
            "clients": [{ "id": "c_1", "name": "Comprador Prueba" }],
            "inquiries": [],
            "weekly_activity": [],
            "sold_records": [],
            "speech_templates": [],
            "tasks": [],
            "business_goals": []
        });
        st1.save_database(&payload).expect("save db");

        let cfg = HadronConfig {
            broker_agency: Some("Inmobiliaria Demo".into()),
            broker_credential: Some("MAT-0000".into()),
            ..Default::default()
        };
        let (_zip_path, count, zip_bytes) =
            create_manual_backup_zip_with_bytes(&st1, Some(&cfg)).expect("create backup");
        assert_eq!(count, 1);

        // Simular borrado TOTAL de la carpeta de datos
        fs::remove_dir_all(&dir1).unwrap();
        assert!(!dir1.exists());

        // Restaurar en carpeta limpia nueva
        let dir2 = temp_ws("roundtrip_dst");
        let st2 = WorkspaceStorage::new(dir2.clone()).expect("workspace 2");
        let res = restore_manual_backup_bytes(&zip_bytes, "backup_test.zip", &st2, None)
            .expect("restore backup");

        assert_eq!(res["count"], 1);
        assert_eq!(res["photos_restored"], 1);
        assert_eq!(res["integrity_verified"], true);
        assert_eq!(res["sqlite_healthy"], true);

        let restored_photo = fs::read(dir2.join("propiedades/RAIZ-0001/fotos/foto_01.jpg"))
            .expect("restored photo exists");
        assert_eq!(restored_photo, fake_jpeg);

        let reloaded = st2.load_database().expect("reload db");
        assert_eq!(reloaded["properties"][0]["address"], "Bv. Oroño 850");
        assert_eq!(reloaded["clients"][0]["name"], "Comprador Prueba");

        let _ = fs::remove_dir_all(&dir2);
    }

    #[test]
    fn test_restore_rejects_corrupted_sha256() {
        let dir = temp_ws("corrupt_sha");
        let st = WorkspaceStorage::new(dir.clone()).expect("workspace");
        let payload = json!({
            "properties": [{ "id": "p_1", "code": "RAIZ-0001", "address": "Calle Real 100" }],
            "clients": [], "inquiries": [], "weekly_activity": [], "sold_records": [],
            "speech_templates": [], "tasks": [], "business_goals": []
        });
        st.save_database(&payload).unwrap();

        // Construir ZIP con database.json alterado respecto al hash del manifest
        let mut buf = Vec::new();
        {
            let mut zf = ZipWriter::new(Cursor::new(&mut buf));
            let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            zf.start_file("datos_sistema/manifest.json", opts).unwrap();
            zf.write_all(br#"{"database_sha256":"0000000000000000000000000000000000000000000000000000000000000000"}"#).unwrap();
            zf.start_file("datos_sistema/database.json", opts).unwrap();
            zf.write_all(br#"{"properties":[]}"#).unwrap();
            zf.finish().unwrap();
        }

        let err = restore_manual_backup_bytes(&buf, "corrupt.zip", &st, None);
        assert!(err.is_err(), "Debe rechazar un backup con SHA-256 inválido");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_selective_backup_restore_merge_and_replace() {
        let dir = std::env::temp_dir().join(format!(
            "hadron_sel_restore_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let st = WorkspaceStorage::new(dir.clone()).expect("init workspace");
        let mut db = WorkspaceStorage::empty_state_payload(&dir);
        db["properties"] = json!([{ "id": "p_orig", "code": "RAIZ-0001", "address": "Calle Original 100" }]);
        db["clients"] = json!([{ "id": "c_1", "name": "Cliente Backup" }]);
        db["sold_records"] = json!([{ "id": "s_1", "address": "Venta Backup 500", "price": 95000 }]);
        db["inquiries"] = json!([{ "id": "i_1", "name": "Lead Backup", "channel": "WhatsApp" }]);
        st.save_database(&db).expect("save initial db");

        let (zip_path, _, _) = create_manual_backup_zip_with_bytes(&st, None).expect("create backup zip");

        // Modificar la DB activa (simular pérdida de clientes/vendidos pero agregando una propiedad nueva y un cliente nuevo)
        let mut live = st.load_database().expect("load live");
        live["properties"] = json!([
            { "id": "p_orig", "code": "RAIZ-0001", "address": "Calle Original 100" },
            { "id": "p_new", "code": "RAIZ-0002", "address": "Propiedad Nueva 200" }
        ]);
        live["clients"] = json!([{ "id": "c_new", "name": "Cliente Nuevo" }]);
        live["sold_records"] = json!([]);
        st.save_database(&live).expect("save modified live");

        // Restaurar selectivamente clients + sold_records en modo MERGE
        let res = restore_selective_backup_zip(
            &zip_path,
            &["clients".to_string(), "sold_records".to_string()],
            "merge",
            &st,
            None,
        )
        .expect("selective merge ok");
        assert_eq!(res["status"], "ok");
        assert_eq!(res["integrity_verified"], true);

        let after = st.load_database().expect("reload after merge");
        // Propiedades intactas (sigue habiendo 2)
        assert_eq!(after["properties"].as_array().unwrap().len(), 2);
        // Clientes combinados (Cliente Nuevo + Cliente Backup = 2)
        assert_eq!(after["clients"].as_array().unwrap().len(), 2);
        // Vendido recuperado (1)
        assert_eq!(after["sold_records"].as_array().unwrap().len(), 1);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_backup_and_restore_includes_markdown_notes() {
        let dir = std::env::temp_dir().join(format!(
            "hadron_notes_bk_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let st = WorkspaceStorage::new(dir.clone()).expect("init workspace");
        let db = WorkspaceStorage::empty_state_payload(&dir);
        st.save_database(&db).expect("save db");

        crate::notes::save_note(
            &st,
            &json!({
                "id": "n_bk_1",
                "title": "Estrategia Q4",
                "category": "Operaciones",
                "categoryIcon": "💰",
                "body": "Nota crítica vinculada a [[prop:RAIZ-0001|Ricardone]]."
            }),
        )
        .expect("save md note");
        assert!(st.notes_dir().join("Estrategia Q4.md").exists());

        let (zip_path, _, _) = create_manual_backup_zip_with_bytes(&st, None).expect("create backup zip");

        let _ = fs::remove_dir_all(st.notes_dir());
        assert!(!st.notes_dir().join("Estrategia Q4.md").exists());

        let res = restore_manual_backup_zip(&zip_path, &st, None).expect("restore backup");
        assert_eq!(res["status"], "ok");
        assert!(res["restored_notes"].as_u64().unwrap_or(0) >= 1);
        let restored_md = fs::read_to_string(st.notes_dir().join("Estrategia Q4.md"))
            .expect("restored md readable");
        assert!(restored_md.contains("[[prop:RAIZ-0001|Ricardone]]"));

        let _ = fs::remove_dir_all(&dir);
    }
}
