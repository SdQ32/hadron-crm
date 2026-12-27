//! Gestión de Perfiles Múltiples, separación Configuración/Datos y Cifrado en Reposo (`HENC1`).
//!
//! Implementa `docs/specs/SPEC_02_SELECTOR_PERFILES_Y_CIFRADO.md`:
//! - Rama Global (`<ws_root>/global/`): registro de perfiles e historial de backups del dispositivo.
//! - Rama de Perfil (`<ws_root>/profiles/<id>/` o `<ws_root>` para el perfil `principal` heredado de v1.6.x):
//!   base SQLite (`cartera.db`), propiedades/fotos, notas, sesiones web y backups propios.
//! - Cifrado opcional por perfil con `crate::security` (`HENC1`: PBKDF2-HMAC-SHA256 + ChaCha20 + HMAC-SHA256)
//!   y código de recuperación único (`HADRON-XXXX-XXXX-XXXX`).

use crate::security::{
    create_vault_key_verifier, open_bytes_with_password, seal_bytes_with_password,
    verify_vault_passphrase,
};
use crate::storage::HadronConfig;
use chrono::Local;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

pub const DEFAULT_PROFILE_ID: &str = "principal";
pub const PROFILE_LOCKED_ERR: &str = "PROFILE_LOCKED";

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ProfileEntry {
    pub id: String,
    pub name: String,
    #[serde(default = "default_profile_color")]
    pub color: String,
    #[serde(default = "default_profile_bg_color")]
    pub bg_color: String,
    #[serde(default)]
    pub logo_seed: u32,
    #[serde(default = "default_profile_icon")]
    pub icon: String,
    #[serde(default)]
    pub encrypted: bool,
    #[serde(default)]
    pub salt_hex: Option<String>,
    #[serde(default)]
    pub check_hash_hex: Option<String>,
    #[serde(default)]
    pub recovery_salt_hex: Option<String>,
    #[serde(default)]
    pub recovery_check_hash_hex: Option<String>,
    #[serde(default)]
    pub recovery_wrapped_hex: Option<String>,
    #[serde(default)]
    pub agency_override: Option<String>,
    #[serde(default)]
    pub credential_override: Option<String>,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub last_used_at: String,
    #[serde(default)]
    pub is_legacy_root: bool,
}

fn default_profile_color() -> String {
    "#0a84ff".to_string()
}

fn default_profile_bg_color() -> String {
    "#111827".to_string()
}

fn default_profile_icon() -> String {
    "building-2".to_string()
}

pub fn generate_random_logo_seed() -> (u32, String, String) {
    let nanos = Local::now().timestamp_nanos_opt().unwrap_or(1337) as u64;
    let mixed = nanos.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
    let seed = ((mixed >> 16) as u32).max(1);
    let palettes: &[(&str, &str)] = &[
        ("#38bdf8", "#0f172a"),
        ("#34d399", "#06281e"),
        ("#a78bfa", "#1e1438"),
        ("#fb923c", "#2a160c"),
        ("#f472b6", "#2c1024"),
        ("#22d3ee", "#082530"),
        ("#fbbf24", "#271d09"),
        ("#60a5fa", "#111d36"),
    ];
    let (fg, bg) = palettes[(seed as usize) % palettes.len()];
    (seed, fg.to_string(), bg.to_string())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ProfilesRegistry {
    pub active_profile_id: String,
    #[serde(default = "default_true")]
    pub remember_last_profile: bool,
    #[serde(default)]
    pub auto_lock_minutes: u32,
    pub profiles: Vec<ProfileEntry>,
}

fn default_true() -> bool {
    true
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct BackupHistoryEntry {
    pub profile_id: String,
    pub profile_name: String,
    pub filename: String,
    pub path: String,
    pub encrypted: bool,
    pub count: usize,
    pub created_at: String,
}

#[derive(Default)]
struct ProfileSessionState {
    active_profile_id: Option<String>,
    unlocked_passwords: HashMap<String, String>,
    explicitly_locked: bool,
}

static SESSION_STATE: OnceLock<Mutex<ProfileSessionState>> = OnceLock::new();

fn session_lock() -> &'static Mutex<ProfileSessionState> {
    SESSION_STATE.get_or_init(|| Mutex::new(ProfileSessionState::default()))
}

pub fn global_dir(ws_root: &Path) -> PathBuf {
    ws_root.join("global")
}

pub fn registry_path(ws_root: &Path) -> PathBuf {
    global_dir(ws_root).join("profiles_registry.json")
}

pub fn backups_index_path(ws_root: &Path) -> PathBuf {
    global_dir(ws_root).join("backups_index.json")
}

pub fn profile_data_root(ws_root: &Path, entry: &ProfileEntry) -> PathBuf {
    if entry.is_legacy_root {
        ws_root.to_path_buf()
    } else {
        ws_root.join("profiles").join(&entry.id)
    }
}

pub fn sanitize_profile_id(name: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for ch in name.trim().to_lowercase().chars() {
        let mapped = match ch {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            c if c.is_ascii_alphanumeric() => c,
            _ => '_',
        };
        if mapped == '_' {
            if !out.is_empty() && !last_dash {
                out.push('_');
                last_dash = true;
            }
        } else {
            out.push(mapped);
            last_dash = false;
        }
    }
    let trimmed = out.trim_matches('_').to_string();
    if trimmed.is_empty() {
        format!("perfil_{}", Local::now().format("%Y%m%d%H%M%S"))
    } else {
        trimmed.chars().take(32).collect()
    }
}

/// Carga o inicializa el registro global de perfiles, migrando de forma transparente v1.6.x.
pub fn load_or_init_registry(ws_root: &Path, cfg: &HadronConfig) -> Result<ProfilesRegistry, String> {
    let gdir = global_dir(ws_root);
    let _ = fs::create_dir_all(&gdir);
    let reg_file = registry_path(ws_root);

    if let Ok(raw) = fs::read_to_string(&reg_file) {
        if let Ok(mut reg) = serde_json::from_str::<ProfilesRegistry>(&raw) {
            if !reg.profiles.is_empty() {
                if !reg.profiles.iter().any(|p| p.id == reg.active_profile_id) {
                    reg.active_profile_id = reg.profiles[0].id.clone();
                }
                return Ok(reg);
            }
        }
    }

    let now = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
    let default_name = cfg
        .broker_agency
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| "Principal".to_string());

    let principal = ProfileEntry {
        id: DEFAULT_PROFILE_ID.to_string(),
        name: default_name,
        color: "#38bdf8".to_string(),
        bg_color: "#0f172a".to_string(),
        logo_seed: 101,
        icon: "building-2".to_string(),
        encrypted: false,
        salt_hex: None,
        check_hash_hex: None,
        recovery_salt_hex: None,
        recovery_check_hash_hex: None,
        recovery_wrapped_hex: None,
        agency_override: None,
        credential_override: None,
        created_at: now.clone(),
        last_used_at: now,
        // Conserva la raíz v1.6.x sin mover fotos ni romper rutas existentes.
        is_legacy_root: true,
    };

    let reg = ProfilesRegistry {
        active_profile_id: DEFAULT_PROFILE_ID.to_string(),
        remember_last_profile: cfg.remember_last_profile.unwrap_or(true),
        auto_lock_minutes: cfg.profile_auto_lock_minutes.unwrap_or(0),
        profiles: vec![principal],
    };
    save_registry(ws_root, &reg)?;
    Ok(reg)
}

pub fn save_registry(ws_root: &Path, reg: &ProfilesRegistry) -> Result<(), String> {
    let gdir = global_dir(ws_root);
    fs::create_dir_all(&gdir).map_err(|e| format!("No se pudo crear carpeta global: {e}"))?;
    let raw = serde_json::to_string_pretty(reg).map_err(|e| e.to_string())?;
    let tmp = registry_path(ws_root).with_extension("json.tmp");
    fs::write(&tmp, raw.as_bytes()).map_err(|e| format!("Error guardando registro de perfiles: {e}"))?;
    fs::rename(&tmp, registry_path(ws_root))
        .map_err(|e| format!("Error confirmando registro de perfiles: {e}"))?;
    Ok(())
}

pub fn get_active_profile_entry(ws_root: &Path, cfg: &HadronConfig) -> Result<(ProfilesRegistry, ProfileEntry), String> {
    let reg = load_or_init_registry(ws_root, cfg)?;
    let preferred_id = {
        let guard = session_lock().lock().map_err(|_| "Estado de sesión ocupado".to_string())?;
        guard
            .active_profile_id
            .clone()
            .or_else(|| cfg.active_profile_id.clone())
            .unwrap_or_else(|| reg.active_profile_id.clone())
    };
    let entry = reg
        .profiles
        .iter()
        .find(|p| p.id == preferred_id)
        .or_else(|| reg.profiles.iter().find(|p| p.id == reg.active_profile_id))
        .or_else(|| reg.profiles.first())
        .cloned()
        .ok_or_else(|| "No hay perfiles configurados.".to_string())?;
    Ok((reg, entry))
}

pub fn is_profile_unlocked_in_ram(profile_id: &str) -> bool {
    session_lock()
        .lock()
        .map(|g| !g.explicitly_locked && g.unlocked_passwords.contains_key(profile_id))
        .unwrap_or(false)
}

pub fn get_unlocked_password_in_ram(profile_id: &str) -> Option<String> {
    session_lock()
        .lock()
        .ok()
        .and_then(|g| {
            if g.explicitly_locked {
                None
            } else {
                g.unlocked_passwords.get(profile_id).cloned()
            }
        })
}

/// Resuelve la carpeta de datos del perfil activo e indica si está bloqueado por contraseña.
pub fn resolve_active_profile_root(
    ws_root: &Path,
    cfg: &HadronConfig,
) -> Result<(PathBuf, ProfileEntry, bool), String> {
    let (_reg, entry) = get_active_profile_entry(ws_root, cfg)?;
    let root = profile_data_root(ws_root, &entry);
    let locked = entry.encrypted && !is_profile_unlocked_in_ram(&entry.id);
    Ok((root, entry, locked))
}

/// Genera un código de recuperación legible de un solo uso (`HADRON-XXXX-XXXX-XXXX`).
pub fn generate_recovery_code() -> String {
    let seed_str = format!(
        "HADRON_RECOVERY_{}_{:?}",
        Local::now().timestamp_nanos_opt().unwrap_or(0),
        std::process::id()
    );
    let (salt_hex, check_hex) =
        create_vault_key_verifier(&seed_str).unwrap_or_else(|_| ("a1b2c3d4".into(), "e5f60718".into()));
    let digest = Sha256::digest(format!("{salt_hex}:{check_hex}").as_bytes());
    const ALPHABET: &[u8] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    let mut chars: Vec<char> = Vec::with_capacity(12);
    for b in digest.iter().take(12) {
        chars.push(ALPHABET[(*b as usize) % ALPHABET.len()] as char);
    }
    format!(
        "HADRON-{}-{}-{}",
        chars[0..4].iter().collect::<String>(),
        chars[4..8].iter().collect::<String>(),
        chars[8..12].iter().collect::<String>(),
    )
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(s, "{b:02x}");
    }
    s
}

fn hex_to_bytes(hex: &str) -> Option<Vec<u8>> {
    let clean = hex.trim();
    if clean.len() % 2 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity(clean.len() / 2);
    for i in (0..clean.len()).step_by(2) {
        out.push(u8::from_str_radix(&clean[i..i + 2], 16).ok()?);
    }
    Some(out)
}

fn collect_files_recursive(dir: &Path, out: &mut Vec<PathBuf>) {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                collect_files_recursive(&p, out);
            } else if p.is_file() {
                out.push(p);
            }
        }
    }
}

/// Cifra en reposo `cartera.db`, notas `.md` y fotos del perfil usando `HENC1`.
pub fn seal_profile_vault(profile_root: &Path, password: &str) -> Result<usize, String> {
    seal_profile_vault_with_progress(profile_root, password, |_, _, _| {})
}

/// Variante con callback de progreso real `(hechos, total, etapa)` para la barra de bloqueo.
pub fn seal_profile_vault_with_progress<F: FnMut(usize, usize, &str)>(
    profile_root: &Path,
    password: &str,
    mut on_progress: F,
) -> Result<usize, String> {
    let pass = password.trim();
    if pass.len() < 4 {
        return Err("La contraseña debe tener al menos 4 caracteres.".to_string());
    }

    let db_path = profile_root.join("cartera.db");
    let mut note_files = Vec::new();
    let notes_dir = profile_root.join("notas");
    if notes_dir.is_dir() {
        let mut all = Vec::new();
        collect_files_recursive(&notes_dir, &mut all);
        for f in all {
            let fname = f.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if !fname.ends_with(".henc") && (fname.ends_with(".md") || fname.ends_with(".json")) {
                note_files.push(f);
            }
        }
    }
    let mut photo_files = Vec::new();
    let props_dir = profile_root.join("propiedades");
    if props_dir.is_dir() {
        let mut all = Vec::new();
        collect_files_recursive(&props_dir, &mut all);
        for f in all {
            let lower = f.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
            if matches!(lower.as_str(), "jpg" | "jpeg" | "png" | "webp" | "bmp") {
                photo_files.push(f);
            }
        }
    }

    let total = (if db_path.exists() { 1 } else { 0 }) + note_files.len() + photo_files.len();
    let total_safe = total.max(1);
    let mut sealed_count = 0usize;
    on_progress(0, total_safe, "Preparando cierre seguro del perfil...");

    if db_path.exists() {
        on_progress(sealed_count, total_safe, "Cifrando base de datos principal...");
        if let Ok(conn) = Connection::open(&db_path) {
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        }
        let raw = fs::read(&db_path).map_err(|e| format!("No se pudo leer cartera.db: {e}"))?;
        let enc = seal_bytes_with_password(&raw, pass)?;
        let enc_path = profile_root.join("cartera.db.henc");
        fs::write(&enc_path, &enc).map_err(|e| format!("No se pudo cifrar cartera.db: {e}"))?;
        let _ = fs::remove_file(&db_path);
        let _ = fs::remove_file(profile_root.join("cartera.db-wal"));
        let _ = fs::remove_file(profile_root.join("cartera.db-shm"));
        sealed_count += 1;
        on_progress(sealed_count, total_safe, "Base de datos cifrada");
    }

    for f in note_files {
        if let Ok(raw) = fs::read(&f) {
            if let Ok(enc) = seal_bytes_with_password(&raw, pass) {
                let enc_p = PathBuf::from(format!("{}.henc", f.to_string_lossy()));
                if fs::write(&enc_p, &enc).is_ok() {
                    let _ = fs::remove_file(&f);
                    sealed_count += 1;
                    on_progress(sealed_count, total_safe, "Cifrando notas del perfil...");
                }
            }
        }
    }

    for f in photo_files {
        if let Ok(raw) = fs::read(&f) {
            if let Ok(enc) = seal_bytes_with_password(&raw, pass) {
                let enc_p = PathBuf::from(format!("{}.henc", f.to_string_lossy()));
                if fs::write(&enc_p, &enc).is_ok() {
                    let _ = fs::remove_file(&f);
                    sealed_count += 1;
                    on_progress(sealed_count, total_safe, "Cifrando fotos y archivos...");
                }
            }
        }
    }

    on_progress(total_safe, total_safe, "Perfil bloqueado de forma segura");
    Ok(sealed_count)
}

/// Descifra en memoria/disco temporal del perfil `cartera.db.henc`, notas y fotos verificando HMAC primero.
pub fn unseal_profile_vault(profile_root: &Path, password: &str) -> Result<usize, String> {
    let pass = password.trim();
    if pass.is_empty() {
        return Err("Ingresá la contraseña del perfil.".to_string());
    }
    let mut unsealed_count = 0usize;

    // 1. Verificar y descifrar cartera.db.henc primero (si falla HMAC, no toca ningún archivo)
    let enc_db = profile_root.join("cartera.db.henc");
    if enc_db.exists() {
        let blob = fs::read(&enc_db).map_err(|e| format!("No se pudo leer bóveda del perfil: {e}"))?;
        let plain = open_bytes_with_password(&blob, pass)?;
        let db_path = profile_root.join("cartera.db");
        fs::write(&db_path, &plain).map_err(|e| format!("No se pudo restaurar cartera.db: {e}"))?;
        let _ = fs::remove_file(&enc_db);
        unsealed_count += 1;
    }

    // 2. Descifrar notas y fotos `.henc`
    for sub in ["notas", "propiedades"] {
        let dir = profile_root.join(sub);
        if !dir.is_dir() {
            continue;
        }
        let mut files = Vec::new();
        collect_files_recursive(&dir, &mut files);
        for f in files {
            let s = f.to_string_lossy();
            if !s.ends_with(".henc") {
                continue;
            }
            let blob = fs::read(&f).map_err(|e| format!("Error leyendo archivo cifrado: {e}"))?;
            let plain = open_bytes_with_password(&blob, pass)?;
            let orig_path = PathBuf::from(&s[..s.len() - 5]);
            fs::write(&orig_path, &plain)
                .map_err(|e| format!("Error descifrando archivo del perfil: {e}"))?;
            let _ = fs::remove_file(&f);
            unsealed_count += 1;
        }
    }

    Ok(unsealed_count)
}

/// Verifica la contraseña o el código de recuperación único y devuelve la contraseña efectiva de la bóveda.
pub fn verify_profile_secret(entry: &ProfileEntry, input_secret: &str) -> Result<String, String> {
    let secret = input_secret.trim();
    if secret.is_empty() {
        return Err("Ingresá la contraseña del perfil.".to_string());
    }
    if let (Some(salt), Some(hash)) = (entry.salt_hex.as_deref(), entry.check_hash_hex.as_deref()) {
        if verify_vault_passphrase(secret, salt, hash) {
            return Ok(secret.to_string());
        }
    }
    // Intentar con código de recuperación único (HADRON-XXXX-XXXX-XXXX)
    let norm_rec = secret.to_uppercase();
    if let (Some(rsalt), Some(rhash), Some(wrapped_hex)) = (
        entry.recovery_salt_hex.as_deref(),
        entry.recovery_check_hash_hex.as_deref(),
        entry.recovery_wrapped_hex.as_deref(),
    ) {
        if verify_vault_passphrase(&norm_rec, rsalt, rhash) {
            let blob = hex_to_bytes(wrapped_hex)
                .ok_or_else(|| "Código de recuperación dañado.".to_string())?;
            let plain_bytes = open_bytes_with_password(&blob, &norm_rec)?;
            let real_pass = String::from_utf8(plain_bytes)
                .map_err(|_| "No se pudo recuperar la clave interna.".to_string())?;
            return Ok(real_pass);
        }
    }
    Err("Contraseña o código de recuperación incorrectos.".to_string())
}

pub fn attach_password_to_entry(entry: &mut ProfileEntry, new_password: &str) -> Result<String, String> {
    let pass = new_password.trim();
    let (salt_hex, check_hash_hex) = create_vault_key_verifier(pass)?;
    let recovery_code = generate_recovery_code();
    let (rsalt, rhash) = create_vault_key_verifier(&recovery_code)?;
    let wrapped = seal_bytes_with_password(pass.as_bytes(), &recovery_code)?;
    entry.encrypted = true;
    entry.salt_hex = Some(salt_hex);
    entry.check_hash_hex = Some(check_hash_hex);
    entry.recovery_salt_hex = Some(rsalt);
    entry.recovery_check_hash_hex = Some(rhash);
    entry.recovery_wrapped_hex = Some(bytes_to_hex(&wrapped));
    Ok(recovery_code)
}

pub fn clear_password_from_entry(entry: &mut ProfileEntry) {
    entry.encrypted = false;
    entry.salt_hex = None;
    entry.check_hash_hex = None;
    entry.recovery_salt_hex = None;
    entry.recovery_check_hash_hex = None;
    entry.recovery_wrapped_hex = None;
}

pub fn mark_session_unlocked(profile_id: &str, password_opt: Option<String>) {
    if let Ok(mut g) = session_lock().lock() {
        g.active_profile_id = Some(profile_id.to_string());
        g.explicitly_locked = false;
        if let Some(p) = password_opt {
            g.unlocked_passwords.insert(profile_id.to_string(), p);
        }
    }
}

pub fn lock_active_session(ws_root: &Path, cfg: &HadronConfig) -> Result<usize, String> {
    lock_active_session_with_progress(ws_root, cfg, |_, _, _| {})
}

pub fn lock_active_session_with_progress<F: FnMut(usize, usize, &str)>(
    ws_root: &Path,
    cfg: &HadronConfig,
    mut on_progress: F,
) -> Result<usize, String> {
    let (_reg, entry) = get_active_profile_entry(ws_root, cfg)?;
    let mut sealed = 0usize;
    if entry.encrypted {
        if let Some(pass) = get_unlocked_password_in_ram(&entry.id) {
            let root = profile_data_root(ws_root, &entry);
            sealed = seal_profile_vault_with_progress(&root, &pass, &mut on_progress)?;
        }
    }
    if let Ok(mut g) = session_lock().lock() {
        g.unlocked_passwords.clear();
        g.explicitly_locked = true;
    }
    Ok(sealed)
}

pub fn clear_profile_from_ram(profile_id: &str) {
    if let Ok(mut g) = session_lock().lock() {
        g.unlocked_passwords.remove(profile_id);
    }
}

pub fn serialize_profile_public(entry: &ProfileEntry, ws_root: &Path, is_active: bool) -> Value {
    let root = profile_data_root(ws_root, entry);
    let unlocked = !entry.encrypted || is_profile_unlocked_in_ram(&entry.id);
    let prop_count = if unlocked && root.join("cartera.db").exists() {
        Connection::open(root.join("cartera.db"))
            .ok()
            .and_then(|c| c.query_row("SELECT COUNT(*) FROM properties", [], |r| r.get::<_, i64>(0)).ok())
            .unwrap_or(0)
    } else {
        -1
    };
    json!({
        "id": entry.id,
        "name": entry.name,
        "color": entry.color,
        "bg_color": entry.bg_color,
        "logo_seed": entry.logo_seed,
        "icon": entry.icon,
        "encrypted": entry.encrypted,
        "unlocked": unlocked,
        "active": is_active,
        "is_legacy_root": entry.is_legacy_root,
        "agency_override": entry.agency_override.clone().unwrap_or_default(),
        "credential_override": entry.credential_override.clone().unwrap_or_default(),
        "created_at": entry.created_at,
        "last_used_at": entry.last_used_at,
        "properties_count": prop_count
    })
}

pub fn append_backup_history(ws_root: &Path, item: BackupHistoryEntry) {
    let p = backups_index_path(ws_root);
    let _ = fs::create_dir_all(global_dir(ws_root));
    let mut list: Vec<BackupHistoryEntry> = fs::read_to_string(&p)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    list.insert(0, item);
    if list.len() > 80 {
        list.truncate(80);
    }
    if let Ok(raw) = serde_json::to_string_pretty(&list) {
        let _ = fs::write(&p, raw);
    }
}

pub fn load_backup_history(ws_root: &Path) -> Vec<BackupHistoryEntry> {
    fs::read_to_string(backups_index_path(ws_root))
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

pub fn remove_profile_from_backup_history(ws_root: &Path, profile_id: &str) {
    let p = backups_index_path(ws_root);
    if let Ok(raw) = fs::read_to_string(&p) {
        if let Ok(mut list) = serde_json::from_str::<Vec<BackupHistoryEntry>>(&raw) {
            list.retain(|item| item.profile_id != profile_id);
            if let Ok(updated) = serde_json::to_string_pretty(&list) {
                let _ = fs::write(&p, updated);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_profile_id_handles_accents_and_spaces() {
        assert_eq!(sanitize_profile_id("Sucursal Norte — Centro"), "sucursal_norte_centro");
        assert_eq!(sanitize_profile_id("Inmobiliaria Ñandú"), "inmobiliaria_nandu");
    }

    #[test]
    fn seal_and_unseal_profile_vault_roundtrip() {
        let dir = std::env::temp_dir().join(format!(
            "hadron_prof_test_{}",
            Local::now().timestamp_nanos_opt().unwrap_or(1)
        ));
        fs::create_dir_all(dir.join("notas")).unwrap();
        fs::create_dir_all(dir.join("propiedades/P1/fotos")).unwrap();
        fs::write(dir.join("cartera.db"), b"SQLITE_DUMMY_CONTENT").unwrap();
        fs::write(dir.join("notas/nota1.md"), b"# Nota secreta").unwrap();
        fs::write(dir.join("propiedades/P1/fotos/f1.jpg"), b"\xFF\xD8\xFFDEMO").unwrap();

        let sealed = seal_profile_vault(&dir, "ClavePerfil2026!").expect("seal");
        assert_eq!(sealed, 3);
        assert!(!dir.join("cartera.db").exists());
        assert!(dir.join("cartera.db.henc").exists());

        // Contraseña incorrecta debe fallar sin tocar archivos
        assert!(unseal_profile_vault(&dir, "Incorrecta").is_err());
        assert!(dir.join("cartera.db.henc").exists());

        let unsealed = unseal_profile_vault(&dir, "ClavePerfil2026!").expect("unseal");
        assert_eq!(unsealed, 3);
        assert_eq!(fs::read(dir.join("cartera.db")).unwrap(), b"SQLITE_DUMMY_CONTENT");
        assert_eq!(fs::read(dir.join("notas/nota1.md")).unwrap(), b"# Nota secreta");
        let _ = fs::remove_dir_all(&dir);
    }
}
