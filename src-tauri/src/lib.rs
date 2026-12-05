pub mod backups;
pub mod commands;
pub mod exports;
pub mod parser_media;
pub mod storage;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            commands::cmd_load_state,
            commands::cmd_save_state,
            commands::cmd_create_property,
            commands::cmd_upload_property_photos,
            commands::cmd_read_photo_data_url,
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
            commands::cmd_optimize_storage,
            commands::cmd_revert_optimization,
            commands::cmd_cleanup_portfolio_texts,
            commands::cmd_open_path,
            commands::cmd_open_url,
            commands::cmd_pick_folder,
            commands::cmd_dollar_official,
            commands::cmd_export_excel
        ])
        .run(tauri::generate_context!())
        .expect("error while running HADRON Tauri application");
}
