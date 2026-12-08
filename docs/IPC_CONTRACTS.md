# Contratos IPC (Frontend ↔ Rust / Tauri 2.0)

El frontend realiza llamadas estándar `fetch('/api/...')` que `src-web/js/hadron_api_bridge.js` traduce a comandos Tauri registrados en `src-tauri/src/lib.rs`.

## Tabla de Comandos Registrados

| Ruta Frontend (`hadron_api_bridge.js`) | Comando Rust (`commands.rs`) | Propósito |
| :--- | :--- | :--- |
| `GET /api/state` | `cmd_load_state` | Carga cartera, colecciones CRM y configuración activa. |
| `POST /api/save` | `cmd_save_state` | Persiste transaccionalmente propiedades y colecciones CRM en SQLite. |
| `POST /api/property/create` | `cmd_create_property` | Crea una ficha manual nueva con código consecutivo. |
| `GET /api/next-code` | `cmd_next_code` | Devuelve el próximo código disponible (`RAIZ-XXXX`). |
| `POST /api/config` | `cmd_save_config` | Persiste `hadron_config.json` (preferencias, Gemini, matrícula). |
| `GET /api/logs?level=&limit=` | `cmd_get_logs` | Lee y filtra `logs/crm_inmobiliario.log` por `ALL`/`ERROR`/`WARNING`/`INFO`. |
| `POST /api/logs/client` | `cmd_log_client` | Registra errores JS o auditoría estructurada desde el WebView. |
| `POST /api/logs/export` | `cmd_export_logs` | Exporta reporte `.txt` de logs diagnósticos. |
| `GET /api/notifications/due` | `cmd_notifications_due` | Devuelve recordatorios vencidos o próximos. |
| `POST /api/notifications/send` | `cmd_send_native_notification` | Dispara notificación nativa (Windows/macOS/Linux/Android). |
| `POST /api/backup/export` | `cmd_backup_export` | Genera backup integral `hadron_full_state_v4` (`.ZIP` + `SHA-256`). |
| `POST /api/backup/restore` | `cmd_backup_restore` | Abre selector de `.ZIP` (Desktop) o activa picker móvil (Android) y restaura. |
| *(interno móvil)* | `cmd_backup_restore_bytes` | Restaura backup `.ZIP` en memoria (Base64) para Android sin rutas `content://`. |
| `POST /api/storage/optimize` | `cmd_optimize_storage` | Archiva en `archivo_frio/` solo fotos descartadas y secundarias de vendidas + `VACUUM`. |
| `POST /api/storage/revert` | `cmd_revert_optimization` | Restaura fotos desde `archivo_frio/*.zip` usando `manifest_frio.json`. |
| `POST /api/storage/cleanup-texts` | `cmd_cleanup_portfolio_texts` | Depura retroactivamente descripciones, características y servicios de toda la cartera. |
| `POST /api/jobs/start-folder` | `cmd_ingest_pick_folder` | Selecciona carpeta e importa fichas/fotos emitiendo `hadron://ingest-progress`. |
| `POST /api/jobs/start-zip` | `cmd_ingest_pick_zip` | Selecciona `.zip`/`.7z`/`.rar` e importa fichas/fotos. |
| `POST /api/ingest-system-files` | `cmd_ingest_pick_files` | Selecciona múltiples archivos HTML/PDF/TXT. |
| `POST /api/ingest-paths` | `cmd_ingest_paths` | Ingesta directa por rutas (drag & drop nativo Tauri). |
| `POST /api/ingest` | `cmd_ingest_files_bytes` | Ingesta por buffers en memoria (Android / `<input type="file">`). |
| `POST /api/property/:code/photos` | `cmd_upload_property_photos` | Agrega fotografías manuales a una ficha existente. |
| `GET /api/photo/:folder/:file` | `cmd_read_photo_data_url` | Lee imagen local como Data URL segura para WebView. |
| `POST /api/property/:code/open-photos-folder` | `cmd_open_property_photos_folder` | Abre en el explorador del sistema la carpeta `fotos/` de la ficha. |
| `POST /api/open-path` | `cmd_open_path` | Abre archivo o carpeta local con el visor del sistema. |
| *(interno)* | `cmd_open_url` | Abre URL externa segura en el navegador predeterminado. |
| `POST /api/pick-folder` | `cmd_pick_folder` | Selecciona nueva carpeta de datos (workspace). |
| `GET /api/dollar-official` | `cmd_dollar_official` | Consulta y cachea cotización oficial del dólar. |
| `POST /api/export/excel` | `cmd_export_excel` | Genera planilla Excel ejecutiva (`executive`, `client`, `clients`, `inquiries`, `agenda`, `sold`, `calendar`). |
