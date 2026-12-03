use crate::storage::{
    migrate_backup_payload, WorkspaceStorage, APP_VERSION, DEFAULT_CRM_KEYS, SCHEMA_VERSION,
};
use chrono::Local;
use serde_json::{json, Value};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub fn create_manual_backup_zip(st: &WorkspaceStorage) -> Result<(PathBuf, usize), String> {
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

    let file = File::create(&zip_path).map_err(|e| format!("No se pudo crear ZIP: {e}"))?;
    let mut zf = ZipWriter::new(file);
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
        "HADRON v{APP_VERSION} (Schema v{SCHEMA_VERSION})\nFecha: {}\nPropiedades: {}\nCompatible con Windows, macOS y Android.\n",
        Local::now().format("%Y-%m-%d %H:%M"),
        props.len()
    );
    zf.start_file(format!("{root_folder}/LEEME_RESUMEN_CARTERA.txt"), opts)
        .map_err(|e| e.to_string())?;
    zf.write_all(summary_txt.as_bytes())
        .map_err(|e| e.to_string())?;

    zf.finish().map_err(|e| e.to_string())?;
    Ok((zip_path, props.len()))
}

pub fn restore_manual_backup_zip(zip_path: &Path, st: &WorkspaceStorage) -> Result<Value, String> {
    let file = File::open(zip_path).map_err(|e| format!("No se pudo abrir el .ZIP: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("El archivo no es un .ZIP válido: {e}"))?;

    let mut manifest_val: Option<Value> = None;
    let mut raw_db_val: Option<Value> = None;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();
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
        "source_file": zip_path.file_name().and_then(|n| n.to_str()).unwrap_or("backup.zip"),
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
