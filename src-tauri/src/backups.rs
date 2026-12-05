use crate::exports::export_excel_bytes_by_kind;
use crate::storage::{
    migrate_backup_payload, HadronConfig, WorkspaceStorage, APP_VERSION, DEFAULT_CRM_KEYS,
    SCHEMA_VERSION,
};
use chrono::Local;
use serde_json::{json, Value};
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

    // Recolectar todas las fotos y archivos de cartera bajo propiedades/
    let props_dir = st.root.join("propiedades");
    let mut media_files: Vec<(String, PathBuf)> = Vec::new();
    if props_dir.is_dir() {
        walk_collect_rel_files(&props_dir, &props_dir, &mut media_files);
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

        // 1. Base de datos completa (SQLite -> JSON portable multiplataforma)
        zf.start_file(
            format!("{root_folder}/datos_sistema/database.json"),
            opts_deflated,
        )
        .map_err(|e| e.to_string())?;
        zf.write_all(
            serde_json::to_string_pretty(&db)
                .unwrap_or_default()
                .as_bytes(),
        )
        .map_err(|e| e.to_string())?;

        // 2. Configuración del programa (Gemini, tema/perfil, matrícula, preferencias)
        let mut includes_config = false;
        if let Some(c) = cfg {
            if let Ok(cfg_raw) = serde_json::to_string_pretty(c) {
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
                    if zf.write_all(&file_bytes).is_ok() {
                        photos_packed += 1;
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

        // 5. Manifiesto de integridad y sincronización
        let manifest = json!({
            "app_version": APP_VERSION,
            "schema_version": SCHEMA_VERSION,
            "backup_format": "hadron_full_state_v3",
            "created_at": Local::now().to_rfc3339(),
            "total_properties": props.len(),
            "total_photos": photos_packed,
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

    fs::write(&zip_path, &buffer).map_err(|e| format!("No se pudo guardar ZIP local: {e}"))?;
    Ok((zip_path, props.len(), buffer))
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
    let mut raw_cfg_val: Option<HadronConfig> = None;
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
            let mut s = String::new();
            entry
                .read_to_string(&mut s)
                .map_err(|e| format!("Error leyendo database.json: {e}"))?;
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
        }
    }

    let raw_db = raw_db_val
        .ok_or_else(|| "No se encontró database.json dentro del archivo .ZIP.".to_string())?;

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
            if fs::write(&snap_file, txt).is_ok() {
                safety_path_str = snap_file.to_string_lossy().to_string();
            }
        }
    }

    // Restaurar fotos y archivos de propiedades/ (incluso si la carpeta fue borrada)
    let mut photos_restored: usize = 0;
    let props_root = st.root.join("propiedades");
    for (rel, bytes) in pending_media {
        let target = props_root.join(&rel);
        if let Some(parent) = target.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if fs::write(&target, &bytes).is_ok() {
            photos_restored += 1;
        }
    }

    // Restaurar configuración del programa preservando la ruta local de este dispositivo
    let mut config_restored = false;
    if let (Some(restored_cfg), Some(app_handle)) = (raw_cfg_val, app) {
        let current_cfg = WorkspaceStorage::load_config(app_handle);
        let merged_cfg = HadronConfig {
            workspace_dir: current_cfg.workspace_dir.or(restored_cfg.workspace_dir),
            autosave_seconds: restored_cfg.autosave_seconds.or(current_cfg.autosave_seconds),
            first_run_configured: Some(true),
            base_url: restored_cfg.base_url.or(current_cfg.base_url),
            gemini_api_key: restored_cfg.gemini_api_key.or(current_cfg.gemini_api_key),
            gemini_model: restored_cfg.gemini_model.or(current_cfg.gemini_model),
            dollar_cache: restored_cfg.dollar_cache.or(current_cfg.dollar_cache),
            broker_agency: restored_cfg.broker_agency.or(current_cfg.broker_agency),
            broker_credential: restored_cfg
                .broker_credential
                .or(current_cfg.broker_credential),
            profile_configured: restored_cfg
                .profile_configured
                .or(current_cfg.profile_configured),
        };
        if WorkspaceStorage::save_config(app_handle, &merged_cfg).is_ok() {
            config_restored = true;
        }
    }

    let (migrated_db, from_schema, to_schema) =
        migrate_backup_payload(raw_db, manifest_val.as_ref());
    let updated_at = st.save_database(&migrated_db)?;
    let reloaded = st.load_database()?;

    let props_count = reloaded
        .get("properties")
        .and_then(|v| v.as_array())
        .map(|a| a.len())
        .unwrap_or(0);

    let mut resp = json!({
        "status": "ok",
        "count": props_count,
        "photos_restored": photos_restored,
        "config_restored": config_restored,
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
