//! Comandos Tauri IPC para selector de perfiles, cifrado en reposo e historial de backups por perfil.

use crate::storage::WorkspaceStorage;
use chrono::Local;
use serde_json::{json, Value};
use std::fs;
use tauri::Emitter;

#[tauri::command]
pub fn cmd_profiles_list(app: tauri::AppHandle) -> Result<Value, String> {
    let (ws_root, cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Ok(json!({
            "needs_setup": true,
            "profiles": [],
            "active_profile": Value::Null,
            "profile_locked": false,
            "auto_lock_minutes": 0
        }));
    }
    let reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
    let (_, active_entry) = crate::profiles::get_active_profile_entry(&ws_root, &cfg)?;
    let profile_locked =
        active_entry.encrypted && !crate::profiles::is_profile_unlocked_in_ram(&active_entry.id);
    let profiles_json: Vec<Value> = reg
        .profiles
        .iter()
        .map(|p| crate::profiles::serialize_profile_public(p, &ws_root, p.id == active_entry.id))
        .collect();
    let active_json = crate::profiles::serialize_profile_public(&active_entry, &ws_root, true);
    Ok(json!({
        "needs_setup": false,
        "profiles": profiles_json,
        "active_profile": active_json,
        "profile_locked": profile_locked,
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
    let (ws_root, cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Err("Configurá primero la carpeta de datos de HADRON.".into());
    }
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err("Ingresá un nombre para el perfil.".into());
    }
    let mut reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
    let base_id = crate::profiles::sanitize_profile_id(clean_name);
    let mut final_id = base_id.clone();
    let mut suffix = 2usize;
    while reg.profiles.iter().any(|p| p.id == final_id) {
        final_id = format!("{base_id}_{suffix}");
        suffix += 1;
    }

    let (logo_seed, rand_fg, rand_bg) = crate::profiles::generate_random_logo_seed();
    let chosen_color = color
        .map(|c| c.trim().to_string())
        .filter(|c| !c.is_empty())
        .unwrap_or(rand_fg);
    let chosen_icon = icon
        .map(|i| i.trim().to_string())
        .filter(|i| !i.is_empty())
        .unwrap_or_else(|| "building-2".to_string());
    let now = Local::now().to_rfc3339();

    let mut entry = crate::profiles::ProfileEntry {
        id: final_id.clone(),
        name: clean_name.to_string(),
        color: chosen_color,
        bg_color: rand_bg,
        logo_seed,
        icon: chosen_icon,
        encrypted: false,
        salt_hex: None,
        check_hash_hex: None,
        recovery_salt_hex: None,
        recovery_check_hash_hex: None,
        recovery_wrapped_hex: None,
        agency_override: agency_override
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        credential_override: credential_override
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty()),
        created_at: now.clone(),
        last_used_at: now,
        is_legacy_root: false,
    };

    let prof_root = crate::profiles::profile_data_root(&ws_root, &entry);
    fs::create_dir_all(&prof_root)
        .map_err(|e| format!("No se pudo crear la carpeta del perfil: {e}"))?;
    let _ = WorkspaceStorage::new(prof_root.clone())?;

    let mut recovery_code: Option<String> = None;
    if let Some(raw_pass) = password.map(|p| p.trim().to_string()).filter(|p| !p.is_empty()) {
        if raw_pass.len() < 4 {
            return Err("La contraseña del perfil debe tener al menos 4 caracteres.".into());
        }
        let code = crate::profiles::attach_password_to_entry(&mut entry, &raw_pass)?;
        crate::profiles::seal_profile_vault(&prof_root, &raw_pass)?;
        recovery_code = Some(code);
    }

    let pub_json = crate::profiles::serialize_profile_public(&entry, &ws_root, false);
    reg.profiles.push(entry);
    crate::profiles::save_registry(&ws_root, &reg)?;
    Ok(json!({
        "status": "ok",
        "profile": pub_json,
        "recovery_code": recovery_code
    }))
}

#[tauri::command]
pub fn cmd_profiles_select(
    app: tauri::AppHandle,
    profile_id: String,
    password: Option<String>,
) -> Result<Value, String> {
    let (ws_root, cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Err("Configurá primero la carpeta de datos de HADRON.".into());
    }
    let target_id = profile_id.trim();
    if target_id.is_empty() {
        return Err("Perfil no especificado.".into());
    }

    // Cerrar ventanas externas del perfil saliente para no mezclar sesiones
    let _ = crate::external_crm::close_external_crm(&app);
    let _ = crate::fb_assistant::close_fb_marketplace(&app);
    let _ = crate::web_scraper::close_scraper(&app);

    let mut reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
    let (_, prev_entry) = crate::profiles::get_active_profile_entry(&ws_root, &cfg)?;

    // Si estamos cambiando desde otro perfil cifrado que estaba abierto, sellarlo primero
    if prev_entry.id != target_id && prev_entry.encrypted {
        if let Some(prev_pass) = crate::profiles::get_unlocked_password_in_ram(&prev_entry.id) {
            let prev_root = crate::profiles::profile_data_root(&ws_root, &prev_entry);
            let _ = crate::profiles::seal_profile_vault(&prev_root, &prev_pass);
        }
        crate::profiles::clear_profile_from_ram(&prev_entry.id);
    }

    let idx = reg
        .profiles
        .iter()
        .position(|p| p.id == target_id)
        .ok_or_else(|| format!("No se encontró el perfil '{target_id}'."))?;

    let entry = reg.profiles[idx].clone();
    let prof_root = crate::profiles::profile_data_root(&ws_root, &entry);
    fs::create_dir_all(&prof_root)
        .map_err(|e| format!("No se pudo acceder a la carpeta del perfil: {e}"))?;

    if entry.encrypted {
        if !crate::profiles::is_profile_unlocked_in_ram(&entry.id) {
            let input_secret = password
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Ingresá la contraseña o el código de recuperación del perfil.".to_string())?;
            let real_pass = crate::profiles::verify_profile_secret(&entry, &input_secret)?;
            crate::profiles::unseal_profile_vault(&prof_root, &real_pass)?;
            crate::profiles::mark_session_unlocked(&entry.id, Some(real_pass));
        } else {
            let existing = crate::profiles::get_unlocked_password_in_ram(&entry.id);
            crate::profiles::mark_session_unlocked(&entry.id, existing);
        }
    } else {
        crate::profiles::mark_session_unlocked(&entry.id, None);
    }

    let _ = WorkspaceStorage::new(prof_root)?;

    reg.active_profile_id = entry.id.clone();
    reg.profiles[idx].last_used_at = Local::now().to_rfc3339();
    crate::profiles::save_registry(&ws_root, &reg)?;

    let active_json = crate::profiles::serialize_profile_public(&reg.profiles[idx], &ws_root, true);
    Ok(json!({
        "status": "ok",
        "active_profile": active_json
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
        json!({ "done": 0, "total": 1, "pct": 10, "stage": "Cerrando ventanas externas..." }),
    );
    let _ = crate::external_crm::close_external_crm(&app);
    let _ = crate::fb_assistant::close_fb_marketplace(&app);
    let _ = crate::web_scraper::close_scraper(&app);

    let app_ev = app.clone();
    let sealed = crate::profiles::lock_active_session_with_progress(&ws_root, &cfg, move |done, total, stage| {
        let pct = if total > 0 {
            15 + ((done * 80) / total).min(80)
        } else {
            90
        };
        let _ = app_ev.emit(
            "hadron://profile-lock-progress",
            json!({ "done": done, "total": total, "pct": pct, "stage": stage }),
        );
    })?;
    let _ = app.emit(
        "hadron://profile-lock-progress",
        json!({ "done": sealed, "total": sealed.max(1), "pct": 100, "stage": "Perfil bloqueado y protegido." }),
    );
    Ok(json!({ "status": "ok", "sealed": sealed }))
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
    let (ws_root, cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Err("Configurá primero la carpeta de datos de HADRON.".into());
    }
    let mut reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
    let target_id = profile_id.trim();
    let idx = reg
        .profiles
        .iter()
        .position(|p| p.id == target_id)
        .ok_or_else(|| format!("No se encontró el perfil '{target_id}'."))?;

    if let Some(n) = name {
        let clean = n.trim();
        if !clean.is_empty() {
            reg.profiles[idx].name = clean.to_string();
        }
    }
    if let Some(c) = color {
        let clean = c.trim();
        if !clean.is_empty() {
            reg.profiles[idx].color = clean.to_string();
        }
    }
    if let Some(i) = icon {
        let clean = i.trim();
        if !clean.is_empty() {
            reg.profiles[idx].icon = clean.to_string();
        }
    }
    if let Some(a) = agency_override {
        let clean = a.trim().to_string();
        reg.profiles[idx].agency_override = if clean.is_empty() { None } else { Some(clean) };
    }
    if let Some(cr) = credential_override {
        let clean = cr.trim().to_string();
        reg.profiles[idx].credential_override = if clean.is_empty() { None } else { Some(clean) };
    }
    if let Some(mins) = auto_lock_minutes {
        reg.auto_lock_minutes = mins.min(240);
    }

    crate::profiles::save_registry(&ws_root, &reg)?;
    let is_active = reg.active_profile_id == reg.profiles[idx].id;
    let pub_json = crate::profiles::serialize_profile_public(&reg.profiles[idx], &ws_root, is_active);
    Ok(json!({ "status": "ok", "profile": pub_json, "auto_lock_minutes": reg.auto_lock_minutes }))
}

#[tauri::command]
pub fn cmd_profiles_set_password(
    app: tauri::AppHandle,
    profile_id: String,
    current_password: Option<String>,
    new_password: Option<String>,
) -> Result<Value, String> {
    let (ws_root, cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Err("Configurá primero la carpeta de datos de HADRON.".into());
    }
    let mut reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
    let target_id = profile_id.trim();
    let idx = reg
        .profiles
        .iter()
        .position(|p| p.id == target_id)
        .ok_or_else(|| format!("No se encontró el perfil '{target_id}'."))?;

    let prof_root = crate::profiles::profile_data_root(&ws_root, &reg.profiles[idx]);
    let was_encrypted = reg.profiles[idx].encrypted;
    let is_active = reg.active_profile_id == reg.profiles[idx].id;

    // Si el perfil ya tenía contraseña, verificarla y descifrarlo si estaba cerrado
    if was_encrypted {
        let cur = current_password
            .clone()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| crate::profiles::get_unlocked_password_in_ram(target_id))
            .ok_or_else(|| "Ingresá la contraseña actual del perfil para continuar.".to_string())?;
        let verified_old = crate::profiles::verify_profile_secret(&reg.profiles[idx], &cur)?;
        if !crate::profiles::is_profile_unlocked_in_ram(target_id) {
            crate::profiles::unseal_profile_vault(&prof_root, &verified_old)?;
        }
    }

    let next_pass = new_password
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let mut recovery_code: Option<String> = None;
    if let Some(np) = next_pass {
        if np.len() < 4 {
            return Err("La nueva contraseña debe tener al menos 4 caracteres.".into());
        }
        let code = crate::profiles::attach_password_to_entry(&mut reg.profiles[idx], &np)?;
        if is_active {
            crate::profiles::mark_session_unlocked(target_id, Some(np));
        } else {
            crate::profiles::seal_profile_vault(&prof_root, &np)?;
            crate::profiles::clear_profile_from_ram(target_id);
        }
        recovery_code = Some(code);
    } else {
        crate::profiles::clear_password_from_entry(&mut reg.profiles[idx]);
        crate::profiles::clear_profile_from_ram(target_id);
        if is_active {
            crate::profiles::mark_session_unlocked(target_id, None);
        }
    }

    crate::profiles::save_registry(&ws_root, &reg)?;
    let pub_json = crate::profiles::serialize_profile_public(&reg.profiles[idx], &ws_root, is_active);
    Ok(json!({
        "status": "ok",
        "profile": pub_json,
        "recovery_code": recovery_code
    }))
}

#[tauri::command]
pub fn cmd_profiles_delete(
    app: tauri::AppHandle,
    profile_id: String,
    confirm_name: String,
) -> Result<Value, String> {
    let (ws_root, cfg, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Err("Configurá primero la carpeta de datos de HADRON.".into());
    }
    let mut reg = crate::profiles::load_or_init_registry(&ws_root, &cfg)?;
    if reg.profiles.len() <= 1 {
        return Err("No podés eliminar el único perfil existente.".into());
    }
    let target_id = profile_id.trim();
    let idx = reg
        .profiles
        .iter()
        .position(|p| p.id == target_id)
        .ok_or_else(|| format!("No se encontró el perfil '{target_id}'."))?;

    let entry = reg.profiles[idx].clone();
    if entry.is_legacy_root {
        return Err("El perfil Principal heredado no se puede eliminar porque comparte la raíz del espacio de trabajo.".into());
    }
    if confirm_name.trim().to_lowercase() != entry.name.trim().to_lowercase() {
        return Err(format!(
            "El nombre de confirmación no coincide con '{}'.",
            entry.name
        ));
    }

    let prof_root = crate::profiles::profile_data_root(&ws_root, &entry);
    if prof_root.exists() && prof_root != ws_root {
        fs::remove_dir_all(&prof_root)
            .map_err(|e| format!("No se pudo eliminar la carpeta del perfil: {e}"))?;
    }

    let removed = reg.profiles.remove(idx);
    crate::profiles::clear_profile_from_ram(&removed.id);
    crate::profiles::remove_profile_from_backup_history(&ws_root, &removed.id);
    if reg.active_profile_id == removed.id {
        if let Some(first) = reg.profiles.first() {
            reg.active_profile_id = first.id.clone();
        }
    }
    crate::profiles::save_registry(&ws_root, &reg)?;
    Ok(json!({
        "status": "ok",
        "deleted_id": removed.id,
        "active_profile_id": reg.active_profile_id
    }))
}

#[tauri::command]
pub fn cmd_profiles_backup_history(app: tauri::AppHandle) -> Result<Value, String> {
    let (ws_root, _, needs_setup) = WorkspaceStorage::resolve_workspace_for_app(&app);
    if needs_setup {
        return Ok(json!({ "history": [] }));
    }
    let history = crate::profiles::load_backup_history(&ws_root);
    Ok(json!({ "history": history }))
}
