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
            commands::cmd_load_state,
            commands::cmd_save_state,
            commands::cmd_create_property,
            commands::cmd_upload_property_photos,
            commands::cmd_read_photo_data_url,
            commands::cmd_move_property_photo,
            commands::cmd_sync_property_photos,
            commands::cmd_delete_property_folders,
            commands::cmd_open_property_photos_folder,
            commands::cmd_ingest_pick_folder,
            commands::cmd_ingest_pick_files,
            commands::cmd_ingest_pick_zip,
            commands::cmd_ingest_files_bytes,
            commands::cmd_ingest_paths,
            commands::cmd_next_code,
            commands::cmd_save_config,
            commands::cmd_get_logs,
            commands::cmd_log_client,
            commands::cmd_export_logs,
            commands::cmd_notifications_due,
            commands::cmd_send_native_notification,
            commands::cmd_backup_export,
            commands::cmd_backup_restore,
            commands::cmd_backup_restore_bytes,
            commands::cmd_backup_restore_selective,
            commands::cmd_backup_restore_selective_bytes,
            commands::cmd_sync_preview_zip,
            commands::cmd_sync_preview_bytes,
            commands::cmd_sync_apply_zip,
            commands::cmd_notes_list,
            commands::cmd_notes_save,
            commands::cmd_notes_delete,
            commands::cmd_notes_save_categories,
            commands::cmd_notes_delete_category,
            commands::cmd_export_notes,
            commands::cmd_optimize_storage,
            commands::cmd_revert_optimization,
            commands::cmd_cleanup_portfolio_texts,
            commands::cmd_open_path,
            commands::cmd_open_url,
            commands::cmd_pick_folder,
            commands::cmd_dollar_official,
            commands::cmd_export_excel,
            commands::cmd_export_pdf,
            commands::cmd_list_exports,
            commands::cmd_lan_start,
            commands::cmd_lan_stop,
            commands::cmd_lan_status,
            commands::cmd_lan_discover,
            commands::cmd_lan_push,
            commands::cmd_lan_accept_transfer,
            commands::cmd_lan_reject_transfer,
            commands::cmd_p2p_status,
            commands::cmd_p2p_create_ticket,
            commands::cmd_p2p_pair_ticket,
            commands::cmd_p2p_sync_now,
            commands::cmd_p2p_unpair,
            commands::cmd_p2p_set_auto_sync,
            commands::cmd_p2p_set_metered,
            commands::cmd_scraper_start_queue,
            commands::cmd_scraper_status,
            commands::cmd_scraper_close,
            commands::cmd_open_external_crm,
            commands::cmd_close_external_crm,
            commands::cmd_open_fb_marketplace,
            commands::cmd_close_fb_marketplace,
            commands::cmd_fb_hud_get_payload,
            commands::cmd_fb_hud_confirm_login,
            commands::cmd_profiles_list,
            commands::cmd_profiles_create,
            commands::cmd_profiles_select,
            commands::cmd_profiles_lock,
            commands::cmd_profiles_update_meta,
            commands::cmd_profiles_set_password,
            commands::cmd_profiles_delete,
            commands::cmd_profiles_backup_history
        ])
        .run(tauri::generate_context!())
        .expect("error while running HADRON Tauri application");
}
