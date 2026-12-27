//! Núcleo Rust de HADRON CRM (Tauri 2.0).
//!
//! Arquitectura modular:
//! - [`constants`]: versiones, umbrales y rutas estándar (cero números mágicos).
//! - [`storage`]: persistencia SQLite WAL, escritura atómica, SHA-256 y snapshots Pre-Upgrade.
//! - [`backups`]: exportación/restauración integral verificada criptográficamente (PC ↔ Android).
//! - [`text_cleaners`]: depuración de descripciones/servicios y filtro anti-fantasma.
//! - [`parser_media`]: ingesta multi-portal (HTML/PDF/ZIP/7z/RAR) y análisis de fotografías.
//! - [`exports`]: generación de planillas Excel ejecutivas con estilo Cupertino.
//! - [`commands`]: comandos Tauri IPC expuestos al frontend.

pub mod backups;
pub mod commands;
pub mod constants;
pub mod exports;
pub mod external_crm;
pub mod fb_assistant;
pub mod lan_sync;
pub mod notes;
pub mod p2p_sync;
mod parser_media;
pub mod pdf_export;
pub mod profiles;
pub mod security;
pub mod storage;
pub mod text_cleaners;
pub mod web_scraper;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            p2p_sync::start_background_if_needed(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::properties::cmd_load_state,
            commands::properties::cmd_save_state,
            commands::properties::cmd_create_property,
            commands::properties::cmd_upload_property_photos,
            commands::properties::cmd_read_photo_data_url,
            commands::properties::cmd_move_property_photo,
            commands::properties::cmd_sync_property_photos,
            commands::properties::cmd_delete_property_folders,
            commands::properties::cmd_open_property_photos_folder,
            commands::properties::cmd_ingest_pick_folder,
            commands::properties::cmd_ingest_pick_files,
            commands::properties::cmd_ingest_pick_zip,
            commands::properties::cmd_ingest_files_bytes,
            commands::properties::cmd_ingest_paths,
            commands::properties::cmd_next_code,
            commands::config::cmd_save_config,
            commands::config::cmd_get_logs,
            commands::config::cmd_log_client,
            commands::config::cmd_export_logs,
            commands::crm::cmd_notifications_due,
            commands::crm::cmd_send_native_notification,
            commands::sync_backup::cmd_backup_export,
            commands::sync_backup::cmd_backup_restore,
            commands::sync_backup::cmd_backup_restore_bytes,
            commands::sync_backup::cmd_backup_restore_selective,
            commands::sync_backup::cmd_backup_restore_selective_bytes,
            commands::sync_backup::cmd_sync_preview_zip,
            commands::sync_backup::cmd_sync_preview_bytes,
            commands::sync_backup::cmd_sync_apply_zip,
            commands::crm::cmd_notes_list,
            commands::crm::cmd_notes_save,
            commands::crm::cmd_notes_delete,
            commands::crm::cmd_notes_save_categories,
            commands::crm::cmd_notes_delete_category,
            commands::crm::cmd_export_notes,
            commands::crm::cmd_search_fts,
            commands::config::cmd_optimize_storage,
            commands::config::cmd_revert_optimization,
            commands::properties::cmd_cleanup_portfolio_texts,
            commands::config::cmd_open_path,
            commands::config::cmd_open_url,
            commands::config::cmd_pick_folder,
            commands::config::cmd_dollar_official,
            commands::properties::cmd_export_excel,
            commands::properties::cmd_export_pdf,
            commands::properties::cmd_list_exports,
            commands::sync_backup::cmd_lan_start,
            commands::sync_backup::cmd_lan_stop,
            commands::sync_backup::cmd_lan_status,
            commands::sync_backup::cmd_lan_discover,
            commands::sync_backup::cmd_lan_push,
            commands::sync_backup::cmd_lan_accept_transfer,
            commands::sync_backup::cmd_lan_reject_transfer,
            commands::sync_backup::cmd_p2p_status,
            commands::sync_backup::cmd_p2p_create_ticket,
            commands::sync_backup::cmd_p2p_pair_ticket,
            commands::sync_backup::cmd_p2p_sync_now,
            commands::sync_backup::cmd_p2p_unpair,
            commands::sync_backup::cmd_p2p_set_auto_sync,
            commands::sync_backup::cmd_p2p_set_metered,
            commands::publishers::cmd_scraper_start_queue,
            commands::publishers::cmd_scraper_status,
            commands::publishers::cmd_scraper_close,
            commands::publishers::cmd_open_external_crm,
            commands::publishers::cmd_close_external_crm,
            commands::publishers::cmd_open_fb_marketplace,
            commands::publishers::cmd_close_fb_marketplace,
            commands::publishers::cmd_fb_hud_get_payload,
            commands::publishers::cmd_fb_hud_confirm_login,
            commands::profiles::cmd_profiles_list,
            commands::profiles::cmd_profiles_create,
            commands::profiles::cmd_profiles_select,
            commands::profiles::cmd_profiles_lock,
            commands::profiles::cmd_profiles_update_meta,
            commands::profiles::cmd_profiles_set_password,
            commands::profiles::cmd_profiles_delete,
            commands::profiles::cmd_profiles_backup_history
        ])
        .run(tauri::generate_context!())
        .expect("error while running HADRON Tauri application");
}
