use crate::storage::{
    migrate_backup_payload, WorkspaceStorage, APP_VERSION, DEFAULT_CRM_KEYS, SCHEMA_VERSION,
};
use chrono::Local;
use serde_json::{json, Value};
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub fn create_manual_backup_zip_with_bytes(
    st: &WorkspaceStorage,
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

    let mut buffer: Vec<u8> = Vec::new();
    {
        let cursor = Cursor::new(&mut buffer);
        let mut zf = ZipWriter::new(cursor);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        let manifest = json!({
            "app_version": APP_VERSION,
            "schema_version": SCHEMA_VERSION,
            "backup_format": "human_readable_v2",
            "created_at": Local::now().to_rfc3339(),
            "total_properties": props.len()
        });

        zf.start_file(format!("{root_folder}/datos_sistema/manifest.json"), opts)
            .map_err(|e| e.to_string())?;
        zf.write_all(
            serde_json::to_string_pretty(&manifest)
                .unwrap_or_default()
                .as_bytes(),
        )
        .map_err(|e| e.to_string())?;

        zf.start_file(format!("{root_folder}/datos_sistema/database.json"), opts)
            .map_err(|e| e.to_string())?;
        zf.write_all(
            serde_json::to_string_pretty(&db)
                .unwrap_or_default()
                .as_bytes(),
        )
        .map_err(|e| e.to_string())?;

        let summary_txt = format!(
            "HADRON v{APP_VERSION} (Schema v{SCHEMA_VERSION})
Fecha: {}
Propiedades: {}
Compatible con Windows, macOS y Android.
",
            Local::now().format("%Y-%m-%d %H:%M"),
            props.len()
        );
        zf.start_file(format!("{root_folder}/LEEME_RESUMEN_CARTERA.txt"), opts)
            .map_err(|e| e.to_string())?;
        zf.write_all(summary_txt.as_bytes())
            .map_err(|e| e.to_string())?;

        zf.finish().map_err(|e| e.to_string())?;
    }

    fs::write(&zip_path, &buffer).map_err(|e| format!("No se pudo guardar ZIP local: {e}"))?;
    Ok((zip_path, props.len(), buffer))
}

pub fn restore_manual_backup_bytes(
    zip_bytes: &[u8],
    source_name: &str,
    st: &WorkspaceStorage,
) -> Result<Value, String> {
    let cursor = Cursor::new(zip_bytes);
    let mut archive =
        ZipArchive::new(cursor).map_err(|e| format!("El archivo no es un .ZIP válido: {e}"))?;

    let mut manifest_val: Option<Value> = None;
    let mut raw_db_val: Option<Value> = None;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().map_err(|e| e.to_string())?.to_string();
        if name.ends_with("datos_sistema/manifest.json") {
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
        "photos_restored": 0,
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

pub fn restore_manual_backup_zip(zip_path: &Path, st: &WorkspaceStorage) -> Result<Value, String> {
    let bytes = fs::read(zip_path).map_err(|e| format!("No se pudo leer el .ZIP: {e}"))?;
    let name = zip_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("backup.zip");
    restore_manual_backup_bytes(&bytes, name, st)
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
