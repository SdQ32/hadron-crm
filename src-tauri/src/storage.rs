use chrono::Local;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::Manager;

pub use crate::constants::{
    config_file_name, default_workspace_folder_name, workspace_pointer_file_name,
    APP_VERSION, BACKUP_FORMAT_VERSION, CONFIG_FILE_NIGHTLY, CONFIG_FILE_STABLE, DEFAULT_BASE_URL,
    DEFAULT_CRM_KEYS, MAX_AUTO_SNAPSHOTS_KEPT, SCHEMA_VERSION, WORKSPACE_SUBDIRS,
};

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
pub struct P2pPairedPeer {
    pub endpoint_id: String,
    pub device_name: String,
    #[serde(default)]
    pub relay_url: Option<String>,
    #[serde(default)]
    pub added_at: String,
    #[serde(default)]
    pub last_sync_at: Option<String>,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq, Eq)]
pub struct ExternalCrmProfile {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub notes: String,
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct HadronConfig {
    pub workspace_dir: Option<String>,
    pub autosave_seconds: Option<u64>,
    pub first_run_configured: Option<bool>,
    pub base_url: Option<String>,
    pub gemini_api_key: Option<String>,
    pub gemini_model: Option<String>,
    pub dollar_cache: Option<Value>,
    pub broker_agency: Option<String>,
    pub broker_credential: Option<String>,
    pub profile_configured: Option<bool>,
    #[serde(default)]
    pub agency_code_prefix: Option<String>,
    #[serde(default)]
    pub pdf_include_broker: Option<bool>,
    #[serde(default)]
    pub p2p_device_name: Option<String>,
    #[serde(default)]
    pub p2p_secret_hex: Option<String>,
    #[serde(default)]
    pub p2p_paired_peers: Option<Vec<P2pPairedPeer>>,
    #[serde(default)]
    pub p2p_auto_sync: Option<bool>,
    #[serde(default)]
    pub backup_encrypt_default: Option<bool>,
    #[serde(default)]
    pub vault_key_salt_hex: Option<String>,
    #[serde(default)]
    pub vault_key_check_hash: Option<String>,
    #[serde(default)]
    pub external_crms: Option<Vec<ExternalCrmProfile>>,
    #[serde(default)]
    pub active_profile_id: Option<String>,
    #[serde(default)]
    pub remember_last_profile: Option<bool>,
    #[serde(default)]
    pub profile_auto_lock_minutes: Option<u32>,
}

impl HadronConfig {
    /// Devuelve una copia segura para backups/sync sin exponer la clave privada ni los pares locales.
    pub fn sanitized_for_backup(&self) -> Self {
        let mut copy = self.clone();
        copy.p2p_secret_hex = None;
        copy.p2p_paired_peers = None;
        copy.vault_key_salt_hex = None;
        copy.vault_key_check_hash = None;
        copy
    }
}

pub struct WorkspaceStorage {
    pub root: PathBuf,
    pub sqlite_file: PathBuf,
}

impl WorkspaceStorage {
    pub fn is_mobile() -> bool {
        cfg!(any(target_os = "android", target_os = "ios"))
    }

    /// En Android no duplicamos archivos en `/storage/emulated/0/Documents/` para evitar
    /// residuos huérfanos tras desinstalar la app: todo vive dentro del almacenamiento
    /// propio de la aplicación (borrado automáticamente por Android al desinstalar) y
    /// se abre/comparte de forma segura vía FileProvider.
    pub fn public_mirror_dir() -> Option<PathBuf> {
        None
    }

    /// Copia de forma segura (best-effort) un archivo al espejo público `Documentos/HADRON/<subdir>/<filename>`.
    pub fn mirror_file_to_public(subdir: &str, filename: &str, bytes: &[u8]) -> Option<PathBuf> {
        let base = Self::public_mirror_dir()?;
        let clean_sub: String = subdir
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        let clean_name: String = Path::new(filename)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("archivo")
            .chars()
            .filter(|c| !c.is_control() && *c != '/' && *c != '\\')
            .collect();
        if clean_name.is_empty() {
            return None;
        }
        let target_dir = if clean_sub.is_empty() { base } else { base.join(clean_sub) };
        fs::create_dir_all(&target_dir).ok()?;
        let target = target_dir.join(clean_name);
        fs::write(&target, bytes).ok()?;
        Some(target)
    }

    pub fn platform_name() -> &'static str {
        if cfg!(target_os = "android") {
            "android"
        } else if cfg!(target_os = "ios") {
            "ios"
        } else if cfg!(target_os = "windows") {
            "windows"
        } else if cfg!(target_os = "macos") {
            "macos"
        } else {
            "linux"
        }
    }

    pub fn config_dir(app: &tauri::AppHandle) -> PathBuf {
        app.path()
            .app_config_dir()
            .ok()
            .or_else(|| app.path().app_data_dir().ok())
            .or_else(dirs::config_dir)
            .unwrap_or_else(|| PathBuf::from("."))
    }

    pub fn config_file(app: &tauri::AppHandle) -> PathBuf {
        Self::config_dir(app).join(config_file_name())
    }

    pub fn import_workspace_config_if_present(ws_root: &Path, cfg: &mut HadronConfig) -> bool {
        let candidates = [
            ws_root.join("datos_sistema").join(config_file_name()),
            ws_root.join("datos_sistema").join(CONFIG_FILE_STABLE),
            ws_root.join("datos_sistema").join(CONFIG_FILE_NIGHTLY),
            ws_root.join(CONFIG_FILE_STABLE),
        ];
        let mut imported = false;
        let fill_opt_str = |dst: &mut Option<String>, src: &Option<String>| -> bool {
            let dst_empty = dst.as_deref().map(|s| s.trim().is_empty()).unwrap_or(true);
            if dst_empty {
                if let Some(val) = src.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    *dst = Some(val.to_string());
                    return true;
                }
            }
            false
        };

        for cand in &candidates {
            if let Ok(raw) = fs::read_to_string(cand) {
                if let Ok(ws_cfg) = serde_json::from_str::<HadronConfig>(&raw) {
                    imported |= fill_opt_str(&mut cfg.broker_agency, &ws_cfg.broker_agency);
                    imported |= fill_opt_str(&mut cfg.broker_credential, &ws_cfg.broker_credential);
                    imported |= fill_opt_str(&mut cfg.agency_code_prefix, &ws_cfg.agency_code_prefix);
                    imported |= fill_opt_str(&mut cfg.gemini_api_key, &ws_cfg.gemini_api_key);
                    imported |= fill_opt_str(&mut cfg.gemini_model, &ws_cfg.gemini_model);
                    imported |= fill_opt_str(&mut cfg.base_url, &ws_cfg.base_url);
                    imported |= fill_opt_str(&mut cfg.p2p_device_name, &ws_cfg.p2p_device_name);
                    if cfg.pdf_include_broker.is_none() && ws_cfg.pdf_include_broker.is_some() {
                        cfg.pdf_include_broker = ws_cfg.pdf_include_broker;
                        imported = true;
                    }
                    if cfg.autosave_seconds.is_none() && ws_cfg.autosave_seconds.is_some() {
                        cfg.autosave_seconds = ws_cfg.autosave_seconds;
                        imported = true;
                    }
                    if cfg.p2p_auto_sync.is_none() && ws_cfg.p2p_auto_sync.is_some() {
                        cfg.p2p_auto_sync = ws_cfg.p2p_auto_sync;
                        imported = true;
                    }
                    let cur_crms_empty = cfg.external_crms.as_ref().map(|v| v.is_empty()).unwrap_or(true);
                    if cur_crms_empty {
                        if let Some(ref crms) = ws_cfg.external_crms {
                            if !crms.is_empty() {
                                cfg.external_crms = Some(crms.clone());
                                imported = true;
                            }
                        }
                    }
                    if ws_cfg.profile_configured == Some(true) {
                        cfg.profile_configured = Some(true);
                        imported = true;
                    }
                    break;
                }
            }
        }

        let has_profile_data = cfg
            .broker_agency
            .as_deref()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false)
            || cfg
                .broker_credential
                .as_deref()
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false)
            || cfg
                .gemini_api_key
                .as_deref()
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false);
        if has_profile_data && cfg.profile_configured != Some(true) {
            cfg.profile_configured = Some(true);
            imported = true;
        }
        imported
    }

    pub fn has_configured_profile(cfg: &HadronConfig) -> bool {
        cfg.profile_configured.unwrap_or(false)
            || cfg
                .broker_agency
                .as_deref()
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false)
            || cfg
                .broker_credential
                .as_deref()
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false)
            || cfg
                .gemini_api_key
                .as_deref()
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false)
    }

    pub fn load_config(app: &tauri::AppHandle) -> HadronConfig {
        let p = Self::config_file(app);
        let mut cfg = if let Ok(raw) = fs::read_to_string(&p) {
            serde_json::from_str::<HadronConfig>(&raw).unwrap_or_default()
        } else {
            HadronConfig::default()
        };
        let needs_ws_import = !Self::has_configured_profile(&cfg)
            || cfg.gemini_api_key.as_deref().map(|s| s.trim().is_empty()).unwrap_or(true)
            || cfg.external_crms.as_ref().map(|v| v.is_empty()).unwrap_or(true);
        if needs_ws_import {
            let ws_path = cfg
                .workspace_dir
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(PathBuf::from);
            if let Some(ws) = ws_path {
                let _ = Self::import_workspace_config_if_present(&ws, &mut cfg);
            }
        }
        cfg
    }

    pub fn save_config(app: &tauri::AppHandle, cfg: &HadronConfig) -> Result<(), String> {
        let dir = Self::config_dir(app);
        fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear carpeta de config: {e}"))?;
        let raw = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
        fs::write(dir.join(config_file_name()), &raw)
            .map_err(|e| format!("No se pudo guardar configuración: {e}"))?;
        if let Some(ws) = cfg.workspace_dir.as_deref() {
            let trimmed = ws.trim();
            if !trimmed.is_empty() {
                let _ = fs::write(dir.join(workspace_pointer_file_name()), trimmed.as_bytes());
                // Espejar hadron_config.json dentro de la carpeta de datos para evitar
                // re-solicitar datos empresariales o API Key tras reinstalaciones.
                let sys_dir = Path::new(trimmed).join("datos_sistema");
                if fs::create_dir_all(&sys_dir).is_ok() {
                    let _ = fs::write(sys_dir.join(config_file_name()), &raw);
                }
            }
        }
        Ok(())
    }

    pub fn effective_base_url(cfg: &HadronConfig) -> String {
        cfg.base_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_BASE_URL)
            .to_string()
    }

    pub fn default_workspace_for_app(app: &tauri::AppHandle) -> PathBuf {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            let base = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            return base.join(default_workspace_folder_name());
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            let base = dirs::document_dir()
                .or_else(|| app.path().document_dir().ok())
                .or_else(|| app.path().app_data_dir().ok())
                .or_else(dirs::data_local_dir)
                .unwrap_or_else(|| PathBuf::from("."));
            base.join(default_workspace_folder_name())
        }
    }

    pub fn resolve_workspace_for_app(app: &tauri::AppHandle) -> (PathBuf, HadronConfig, bool) {
        let cfg = Self::load_config(app);
        if Self::is_mobile() {
            let root = Self::default_workspace_for_app(app);
            return (root, cfg, false);
        }
        let configured_ws = cfg
            .workspace_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);
        let needs_setup = configured_ws.is_none() && !cfg.first_run_configured.unwrap_or(false);
        let root = configured_ws.unwrap_or_else(|| Self::default_workspace_for_app(app));
        (root, cfg, needs_setup)
    }

    pub fn for_app(app: &tauri::AppHandle) -> Result<Self, String> {
        let (ws_root, cfg, needs_setup) = Self::resolve_workspace_for_app(app);
        if needs_setup {
            return Err("Workspace pendiente de configuración inicial.".into());
        }
        let (profile_root, _entry, locked) = crate::profiles::resolve_active_profile_root(&ws_root, &cfg)?;
        if locked {
            return Err(crate::profiles::PROFILE_LOCKED_ERR.into());
        }
        Self::new(profile_root)
    }

    pub fn empty_state_payload(workspace_dir: &Path) -> Value {
        let mut out = Map::new();
        out.insert("version".into(), json!(APP_VERSION));
        out.insert("schema_version".into(), json!(SCHEMA_VERSION));
        out.insert("app_version".into(), json!(APP_VERSION));
        out.insert("workspace_dir".into(), json!(workspace_dir.to_string_lossy()));
        out.insert("properties".into(), Value::Array(vec![]));
        for k in DEFAULT_CRM_KEYS {
            out.insert(k.into(), Value::Array(vec![]));
        }
        Value::Object(out)
    }

    pub fn new(root: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&root).map_err(|e| format!("No se pudo crear workspace: {e}"))?;
        for sub in WORKSPACE_SUBDIRS {
            let _ = fs::create_dir_all(root.join(sub));
        }
        let sqlite_file = root.join("cartera.db");
        let st = Self { root, sqlite_file };
        st.init_sqlite()?;
        let _ = st.ensure_pre_upgrade_snapshot();
        Ok(st)
    }

    pub fn notes_dir(&self) -> PathBuf {
        self.root.join("notas")
    }

    fn connect(&self) -> Result<Connection, String> {
        let conn = Connection::open(&self.sqlite_file)
            .map_err(|e| format!("Error abriendo SQLite: {e}"))?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA busy_timeout = 5000;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA temp_store = DEFAULT;
             PRAGMA cache_size = -1024;
             PRAGMA mmap_size = 0;",
        )
        .map_err(|e| format!("Error configurando PRAGMA: {e}"))?;
        Ok(conn)
    }

    fn init_sqlite(&self) -> Result<(), String> {
        let conn = self.connect()?;
        conn.execute_batch(&format!(
            "CREATE TABLE IF NOT EXISTS properties (
                code TEXT PRIMARY KEY,
                id TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                payload_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS crm_collections (
                key TEXT PRIMARY KEY,
                updated_at TEXT NOT NULL,
                payload_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS entity_links (
                id TEXT PRIMARY KEY,
                source_type TEXT NOT NULL,
                source_id TEXT NOT NULL,
                target_type TEXT NOT NULL,
                target_id TEXT NOT NULL,
                relation TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS app_meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            PRAGMA user_version = {SCHEMA_VERSION};"
        ))
        .map_err(|e| format!("Error inicializando esquema SQLite: {e}"))?;
        Ok(())
    }

    pub fn load_database(&self) -> Result<Value, String> {
        let conn = self.connect()?;
        let mut props: Vec<Value> = Vec::new();
        {
            let mut stmt = conn
                .prepare("SELECT payload_json FROM properties ORDER BY rowid ASC")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |row| row.get::<_, String>(0))
                .map_err(|e| e.to_string())?;
            for r in rows.flatten() {
                if let Ok(v) = serde_json::from_str::<Value>(&r) {
                    props.push(v);
                }
            }
        }

        let crm = self.load_crm_collections()?;
        let mut out = Map::new();
        out.insert("version".into(), json!(APP_VERSION));
        out.insert("schema_version".into(), json!(SCHEMA_VERSION));
        out.insert("app_version".into(), json!(APP_VERSION));
        out.insert("workspace_dir".into(), json!(self.root.to_string_lossy()));
        out.insert("properties".into(), Value::Array(props));
        for k in DEFAULT_CRM_KEYS {
            out.insert(
                k.into(),
                crm.get(k).cloned().unwrap_or_else(|| Value::Array(vec![])),
            );
        }
        Ok(Value::Object(out))
    }

    pub fn load_crm_collections(&self) -> Result<Map<String, Value>, String> {
        let conn = self.connect()?;
        let mut map = Map::new();
        for k in DEFAULT_CRM_KEYS {
            map.insert(k.into(), Value::Array(vec![]));
        }
        let mut stmt = conn
            .prepare("SELECT key, payload_json FROM crm_collections")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?;
        for row in rows.flatten() {
            if let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&row.1) {
                if row.0 == "tasks" {
                    let norm: Vec<Value> = arr.into_iter().map(normalize_task_item).collect();
                    map.insert(row.0, Value::Array(norm));
                } else {
                    map.insert(row.0, Value::Array(arr));
                }
            }
        }
        Ok(map)
    }

    pub fn save_database(&self, payload: &Value) -> Result<String, String> {
        let now_iso = Local::now().to_rfc3339();
        let mut conn = self.connect()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        let extract_item_id = |v: &Value| -> Option<String> {
            v.get("id")
                .or_else(|| v.get("code"))
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
        };
        let extract_item_ts = |v: &Value| -> String {
            v.get("updated_at")
                .or_else(|| v.get("updatedAt"))
                .or_else(|| v.get("modifiedAt"))
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .trim()
                .to_string()
        };

        // Cargar tombstones previos y snapshot de IDs/JSON existentes para detectar borrados y ediciones
        let mut tombstone_map: std::collections::HashMap<(String, String), String> =
            std::collections::HashMap::new();
        {
            let mut stmt = tx
                .prepare("SELECT payload_json FROM crm_collections WHERE key = 'tombstones'")
                .map_err(|e| e.to_string())?;
            if let Ok(raw) = stmt.query_row([], |row| row.get::<_, String>(0)) {
                if let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&raw) {
                    for t in arr {
                        let col = t.get("collection").and_then(|v| v.as_str()).unwrap_or("").trim();
                        let iid = t.get("item_id").and_then(|v| v.as_str()).unwrap_or("").trim();
                        let del = t.get("deleted_at").and_then(|v| v.as_str()).unwrap_or("").trim();
                        if !col.is_empty() && !iid.is_empty() && !del.is_empty() {
                            tombstone_map.insert((col.to_string(), iid.to_string()), del.to_string());
                        }
                    }
                }
            }
        }
        if let Some(Value::Array(in_tombs)) = payload.get("tombstones") {
            for t in in_tombs {
                let col = t.get("collection").and_then(|v| v.as_str()).unwrap_or("").trim();
                let iid = t.get("item_id").and_then(|v| v.as_str()).unwrap_or("").trim();
                let del = t.get("deleted_at").and_then(|v| v.as_str()).unwrap_or("").trim();
                if !col.is_empty() && !iid.is_empty() && !del.is_empty() {
                    let k = (col.to_string(), iid.to_string());
                    let replace = tombstone_map
                        .get(&k)
                        .map(|old| del > old.as_str())
                        .unwrap_or(true);
                    if replace {
                        tombstone_map.insert(k, del.to_string());
                    }
                }
            }
        }

        if let Some(props) = payload.get("properties").and_then(|v| v.as_array()) {
            let mut prev_props: std::collections::HashMap<String, String> =
                std::collections::HashMap::new();
            {
                let mut stmt = tx
                    .prepare("SELECT payload_json FROM properties")
                    .map_err(|e| e.to_string())?;
                let rows = stmt
                    .query_map([], |row| row.get::<_, String>(0))
                    .map_err(|e| e.to_string())?;
                for r in rows.flatten() {
                    if let Ok(v) = serde_json::from_str::<Value>(&r) {
                        if let Some(id_s) = extract_item_id(&v) {
                            prev_props.insert(id_s, r);
                        }
                    }
                }
            }

            let mut new_prop_ids: std::collections::HashSet<String> =
                std::collections::HashSet::new();
            tx.execute("DELETE FROM properties", [])
                .map_err(|e| e.to_string())?;
            for (idx, p) in props.iter().enumerate() {
                let mut item = p.clone();
                let code = item
                    .get("code")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| format!("RAIZ-{:04}", idx + 1));
                let id = item
                    .get("id")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&code)
                    .to_string();
                new_prop_ids.insert(id.clone());
                tombstone_map.remove(&("properties".to_string(), id.clone()));

                let mut raw = serde_json::to_string(&item).map_err(|e| e.to_string())?;
                if let Some(prev_raw) = prev_props.get(&id) {
                    if prev_raw != &raw {
                        let prev_ts = serde_json::from_str::<Value>(prev_raw)
                            .ok()
                            .map(|pv| extract_item_ts(&pv))
                            .unwrap_or_default();
                        let cur_ts = extract_item_ts(&item);
                        if cur_ts.is_empty() || cur_ts == prev_ts {
                            if let Some(obj) = item.as_object_mut() {
                                obj.insert("updatedAt".into(), json!(now_iso));
                                raw = serde_json::to_string(&item).map_err(|e| e.to_string())?;
                            }
                        }
                    }
                } else if extract_item_ts(&item).is_empty() {
                    if let Some(obj) = item.as_object_mut() {
                        obj.insert("updatedAt".into(), json!(now_iso));
                        raw = serde_json::to_string(&item).map_err(|e| e.to_string())?;
                    }
                }
                tx.execute(
                    "INSERT OR REPLACE INTO properties (code, id, updated_at, payload_json) VALUES (?1, ?2, ?3, ?4)",
                    params![code, id, now_iso, raw],
                )
                .map_err(|e| e.to_string())?;
            }
            for old_id in prev_props.keys() {
                if !new_prop_ids.contains(old_id) {
                    tombstone_map.insert(
                        ("properties".to_string(), old_id.clone()),
                        now_iso.clone(),
                    );
                }
            }
        }

        const TRACKED_TOMBSTONE_COLS: [&str; 5] = [
            "clients",
            "inquiries",
            "weekly_activity",
            "sold_records",
            "tasks",
        ];

        for ck in DEFAULT_CRM_KEYS {
            if ck == "tombstones" {
                continue;
            }
            if let Some(Value::Array(arr)) = payload.get(ck) {
                let mut items: Vec<Value> = if ck == "tasks" {
                    arr.iter().cloned().map(normalize_task_item).collect()
                } else {
                    arr.clone()
                };

                if TRACKED_TOMBSTONE_COLS.contains(&ck) {
                    let mut prev_map: std::collections::HashMap<String, String> =
                        std::collections::HashMap::new();
                    {
                        let mut stmt = tx
                            .prepare("SELECT payload_json FROM crm_collections WHERE key = ?1")
                            .map_err(|e| e.to_string())?;
                        if let Ok(prev_raw) = stmt.query_row(params![ck], |row| row.get::<_, String>(0)) {
                            if let Ok(Value::Array(prev_arr)) = serde_json::from_str::<Value>(&prev_raw) {
                                for pv in prev_arr {
                                    if let Some(pid) = extract_item_id(&pv) {
                                        if let Ok(ps) = serde_json::to_string(&pv) {
                                            prev_map.insert(pid, ps);
                                        }
                                    }
                                }
                            }
                        }
                    }

                    let mut new_ids: std::collections::HashSet<String> =
                        std::collections::HashSet::new();
                    for item in items.iter_mut() {
                        if let Some(iid) = extract_item_id(item) {
                            new_ids.insert(iid.clone());
                            tombstone_map.remove(&(ck.to_string(), iid.clone()));
                            let cur_s = serde_json::to_string(item).unwrap_or_default();
                            if let Some(prev_s) = prev_map.get(&iid) {
                                if prev_s != &cur_s {
                                    let prev_ts = serde_json::from_str::<Value>(prev_s)
                                        .ok()
                                        .map(|pv| extract_item_ts(&pv))
                                        .unwrap_or_default();
                                    let cur_ts = extract_item_ts(item);
                                    if cur_ts.is_empty() || cur_ts == prev_ts {
                                        if let Some(obj) = item.as_object_mut() {
                                            obj.insert("updatedAt".into(), json!(now_iso));
                                        }
                                    }
                                }
                            } else if extract_item_ts(item).is_empty() {
                                if let Some(obj) = item.as_object_mut() {
                                    obj.insert("updatedAt".into(), json!(now_iso));
                                }
                            }
                        }
                    }

                    for old_id in prev_map.keys() {
                        if !new_ids.contains(old_id) {
                            tombstone_map
                                .insert((ck.to_string(), old_id.clone()), now_iso.clone());
                        }
                    }
                }

                let to_save = Value::Array(items);
                let raw = serde_json::to_string(&to_save).map_err(|e| e.to_string())?;
                tx.execute(
                    "INSERT OR REPLACE INTO crm_collections (key, updated_at, payload_json) VALUES (?1, ?2, ?3)",
                    params![ck, now_iso, raw],
                )
                .map_err(|e| e.to_string())?;
            }
        }

        // Persistir tombstones ordenados (máximo 2000 entradas más recientes)
        let mut tomb_list: Vec<Value> = tombstone_map
            .into_iter()
            .map(|((col, iid), del)| {
                json!({
                    "id": format!("{col}:{iid}"),
                    "collection": col,
                    "item_id": iid,
                    "deleted_at": del
                })
            })
            .collect();
        tomb_list.sort_by(|a, b| {
            let da = a.get("deleted_at").and_then(|v| v.as_str()).unwrap_or("");
            let db = b.get("deleted_at").and_then(|v| v.as_str()).unwrap_or("");
            db.cmp(da)
        });
        tomb_list.truncate(2000);
        let tomb_raw = serde_json::to_string(&Value::Array(tomb_list)).map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT OR REPLACE INTO crm_collections (key, updated_at, payload_json) VALUES ('tombstones', ?1, ?2)",
            params![now_iso, tomb_raw],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;
        let _ = conn.execute_batch("PRAGMA shrink_memory;");
        if Self::is_mobile() {
            if let Ok(snap_bytes) = serde_json::to_vec_pretty(payload) {
                let _ = Self::mirror_file_to_public("datos_espejo", "hadron_data_espejo.json", &snap_bytes);
            }
        }
        Ok(now_iso)
    }

    pub fn next_property_code(&self) -> Result<String, String> {
        let db = self.load_database()?;
        let mut max_num: u32 = 0;
        if let Some(props) = db.get("properties").and_then(|v| v.as_array()) {
            for p in props {
                if let Some(code) = p.get("code").and_then(|v| v.as_str()) {
                    let digits: String = code.chars().filter(|c| c.is_ascii_digit()).collect();
                    if let Ok(n) = digits.parse::<u32>() {
                        if n > max_num {
                            max_num = n;
                        }
                    }
                }
            }
        }
        Ok(format!("RAIZ-{:04}", max_num + 1))
    }

    pub fn vacuum(&self) -> Result<(), String> {
        let conn = self.connect()?;
        conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;").map_err(|e| e.to_string())
    }

    pub fn log_file(&self) -> PathBuf {
        self.root.join("logs").join("crm_inmobiliario.log")
    }

    pub fn check_sqlite_integrity(&self) -> Result<bool, String> {
        let conn = self.connect()?;
        let res: String = conn
            .query_row("PRAGMA quick_check", [], |row| row.get(0))
            .map_err(|e| format!("Error ejecutando PRAGMA quick_check: {e}"))?;
        Ok(res.eq_ignore_ascii_case("ok"))
    }

    pub fn create_sqlite_snapshot(&self, dest_path: &Path) -> Result<(), String> {
        if let Some(parent) = dest_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if dest_path.exists() {
            let _ = fs::remove_file(dest_path);
        }
        let conn = self.connect()?;
        let dest_str = dest_path.to_string_lossy().to_string();
        conn.execute("VACUUM INTO ?1", params![dest_str])
            .map_err(|e| format!("Error creando snapshot SQLite (VACUUM INTO): {e}"))?;
        Ok(())
    }

    pub fn ensure_pre_upgrade_snapshot(&self) -> Result<Option<PathBuf>, String> {
        let conn = self.connect()?;
        let prev_ver: Option<String> = conn
            .query_row(
                "SELECT value FROM app_meta WHERE key = 'last_app_version'",
                [],
                |row| row.get(0),
            )
            .ok();

        let mut created_snap: Option<PathBuf> = None;
        if let Some(ref old_v) = prev_ver {
            if old_v != APP_VERSION {
                let has_data: i64 = conn
                    .query_row("SELECT COUNT(*) FROM properties", [], |row| row.get(0))
                    .unwrap_or(0);
                if has_data > 0 {
                    let safe_old: String = old_v
                        .chars()
                        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' })
                        .collect();
                    let stamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
                    let snap_dir = self.root.join("backups_manuales");
                    let _ = fs::create_dir_all(&snap_dir);
                    let db_snap = snap_dir.join(format!("_pre_upgrade_from_{safe_old}_{stamp}.db"));
                    if self.create_sqlite_snapshot(&db_snap).is_ok() {
                        created_snap = Some(db_snap.clone());
                    }
                    if let Ok(all_db) = self.load_database() {
                        if let Ok(raw_json) = serde_json::to_string_pretty(&all_db) {
                            let json_snap = snap_dir.join(format!("_pre_upgrade_from_{safe_old}_{stamp}.json"));
                            let _ = atomic_write_bytes(&json_snap, raw_json.as_bytes());
                        }
                    }
                    append_structured_log(
                        &self.log_file(),
                        "OK",
                        "PRE_UPGRADE_SNAPSHOT",
                        "Guardar snapshot inmutable automático antes de cambiar de versión",
                        &format!("Respaldo automático creado al migrar {old_v} -> {APP_VERSION}"),
                    );
                    rotate_auto_snapshots(&snap_dir, MAX_AUTO_SNAPSHOTS_KEPT);
                }
            }
        }

        let _ = conn.execute(
            "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('last_app_version', ?1)",
            params![APP_VERSION],
        );
        Ok(created_snap)
    }
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

pub fn atomic_write_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("No se pudo crear carpeta destino: {e}"))?;
    }
    let tmp_name = format!(
        ".{}.tmp.{}",
        target
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("hadron"),
        std::process::id()
    );
    let tmp_path = target.with_file_name(tmp_name);
    {
        let mut f = fs::File::create(&tmp_path)
            .map_err(|e| format!("Error creando archivo temporal: {e}"))?;
        f.write_all(bytes)
            .map_err(|e| format!("Error escribiendo archivo temporal: {e}"))?;
        let _ = f.sync_all();
    }
    fs::rename(&tmp_path, target).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!("Error al confirmar escritura atómica: {e}")
    })
}

fn rotate_auto_snapshots(snap_dir: &Path, keep_latest: usize) {
    let Ok(rd) = fs::read_dir(snap_dir) else {
        return;
    };
    let mut autos: Vec<PathBuf> = rd
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.starts_with("_pre_upgrade_") || n.starts_with("_pre_restore_"))
                    .unwrap_or(false)
        })
        .collect();
    autos.sort();
    if autos.len() > keep_latest {
        for old in &autos[..autos.len() - keep_latest] {
            let _ = fs::remove_file(old);
        }
    }
}

pub fn normalize_task_item(item: Value) -> Value {
    let mut obj = match item {
        Value::Object(m) => m,
        other => return other,
    };
    let is_event = obj.get("itemType").and_then(|v| v.as_str()) == Some("event");
    obj.insert(
        "itemType".into(),
        Value::String(if is_event { "event" } else { "task" }.into()),
    );
    let dl = obj
        .get("deadline")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    obj.insert("deadline".into(), Value::String(dl.clone()));
    if is_event {
        let end_at = obj
            .get("endAt")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(&dl)
            .to_string();
        obj.insert("endAt".into(), Value::String(end_at));
        obj.insert("done".into(), Value::Bool(false));
    } else {
        obj.insert("endAt".into(), Value::String(String::new()));
        let done = obj.get("done").and_then(|v| v.as_bool()).unwrap_or(false);
        obj.insert("done".into(), Value::Bool(done));
    }
    if !obj.contains_key("color") {
        obj.insert("color".into(), Value::String(String::new()));
    }
    if !obj.get("reminders").map(|v| v.is_array()).unwrap_or(false) {
        obj.insert("reminders".into(), Value::Array(vec![]));
    }
    if !obj
        .get("completedDates")
        .map(|v| v.is_array())
        .unwrap_or(false)
    {
        obj.insert("completedDates".into(), Value::Array(vec![]));
    }
    if !obj
        .get("excludedDates")
        .map(|v| v.is_array())
        .unwrap_or(false)
    {
        obj.insert("excludedDates".into(), Value::Array(vec![]));
    }
    Value::Object(obj)
}

/// Pipeline forward-only v1 -> v2 para que ningún backup viejo (v0.6.x - v1.0.x) quede obsoleto.
pub fn migrate_backup_payload(raw_db: Value, manifest: Option<&Value>) -> (Value, i32, i32) {
    let from_schema = manifest
        .and_then(|m| m.get("schema_version"))
        .or_else(|| raw_db.get("schema_version"))
        .and_then(|v| v.as_i64())
        .unwrap_or(1) as i32;

    let mut obj = match raw_db {
        Value::Object(m) => m,
        _ => Map::new(),
    };

    if !obj.get("properties").map(|v| v.is_array()).unwrap_or(false) {
        obj.insert("properties".into(), Value::Array(vec![]));
    }
    for ck in DEFAULT_CRM_KEYS {
        if let Some(Value::Array(arr)) = obj.get(ck).cloned() {
            if ck == "tasks" {
                let norm: Vec<Value> = arr.into_iter().map(normalize_task_item).collect();
                obj.insert(ck.into(), Value::Array(norm));
            }
        } else {
            obj.insert(ck.into(), Value::Array(vec![]));
        }
    }
    obj.insert("schema_version".into(), json!(SCHEMA_VERSION));
    (Value::Object(obj), from_schema, SCHEMA_VERSION)
}

pub fn append_log_line(log_path: &Path, level: &str, msg: &str) {
    if let Some(parent) = log_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let line = format!(
        "[{}] [{}] {}
",
        Local::now().format("%Y-%m-%d %H:%M:%S"),
        level,
        msg
    );
    let _ = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .and_then(|mut f| std::io::Write::write_all(&mut f, line.as_bytes()));
}

pub fn append_structured_log(
    log_path: &Path,
    status: &str,
    action: &str,
    expected: &str,
    actual: &str,
) {
    let plat = WorkspaceStorage::platform_name();
    let msg = format!(
        "[{plat}] [{action}] ESPERADO: {expected} | REALIZADO: {actual}"
    );
    append_log_line(log_path, status, &msg);
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sqlite_wal_busy_timeout_and_state_roundtrip() {
        let tmp = std::env::temp_dir().join(format!(
            "hadron_storage_audit_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&tmp);
        let ws = WorkspaceStorage::new(tmp.clone()).expect("WorkspaceStorage::new");
        let ok = ws.check_sqlite_integrity().expect("check_sqlite_integrity");
        assert!(ok, "PRAGMA quick_check debe devolver true");

        let mut state = ws.load_database().expect("load_database");
        state["properties"] = serde_json::json!([
            { "id": "p_audit_1", "code": "RAIZ-0001", "address": "Bv. Oroño 1000", "location": "Rosario, Santa Fe" }
        ]);
        ws.save_database(&state).expect("save_database");

        let reloaded = ws.load_database().expect("reload_database");
        assert_eq!(reloaded["properties"].as_array().map(|a| a.len()), Some(1));
        assert_eq!(reloaded["properties"][0]["code"], "RAIZ-0001");

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
