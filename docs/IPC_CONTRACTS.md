# Contratos IPC (Frontend ↔ Rust / Tauri 2.0)

El frontend realiza llamadas estándar `fetch('/api/...')` que `src-web/js/hadron_api_bridge.js` traduce a los **43 comandos Tauri** registrados en `src-tauri/src/lib.rs` e implementados en `src-tauri/src/commands.rs`.

## Tabla Completa de Comandos Registrados (43 IPC)

### Estado, Configuración y Sistema
| Ruta Frontend (`hadron_api_bridge.js`) | Comando Rust (`commands.rs`) | Propósito |
| :--- | :--- | :--- |
| `GET /api/state` | `cmd_load_state` | Carga cartera, colecciones CRM y configuración activa. |
| `POST /api/save` | `cmd_save_state` | Persiste transaccionalmente propiedades y colecciones CRM en SQLite. |
| `POST /api/property/create` | `cmd_create_property` | Crea una ficha manual nueva con código consecutivo. |
| `GET /api/next-code` | `cmd_next_code` | Devuelve el próximo código disponible (`RAIZ-XXXX`). |
| `POST /api/config` | `cmd_save_config` | Persiste `hadron_config.json` (preferencias, Gemini, datos de inmobiliaria y matrícula). |
| `POST /api/pick-folder` | `cmd_pick_folder` | Selecciona nueva carpeta de datos (workspace) en escritorio. |
| `GET /api/dollar-official` | `cmd_dollar_official` | Consulta y cachea la cotización oficial del dólar. |
| `POST /api/open-path` | `cmd_open_path` | Abre archivo o revela su ubicación en el explorador (en Windows usa `CommandExt::raw_arg` con `/select,"<ruta>"` para soportar rutas con espacios). |
| *(interno)* | `cmd_open_url` | Abre URL externa segura en el navegador predeterminado. |

### Fotografías y Limpieza Física de Propiedades
| Ruta Frontend (`hadron_api_bridge.js`) | Comando Rust (`commands.rs`) | Propósito |
| :--- | :--- | :--- |
| `POST /api/property/:code/photos` | `cmd_upload_property_photos` | Sube fotografías manuales a `fotos/<categoría>/` (`general/` por defecto). |
| `GET /api/photo/:folder/:file` | `cmd_read_photo_data_url` | Lee imagen local como Data URL segura para WebView (con búsqueda recursiva). |
| `POST /api/property/:code/photo-move` | `cmd_move_property_photo` | Mueve físicamente una foto entre categorías o hacia/desde `fotos/descartadas/`. |
| `POST /api/property/:code/photos-sync` | `cmd_sync_property_photos` | Relee la carpeta física de la propiedad y reordena las fotos según sus categorías y descartes. |
| `POST /api/property/delete-folders` | `cmd_delete_property_folders` | Elimina físicamente las carpetas de propiedades borradas para evitar residuos. |
| `POST /api/property/:code/open-photos-folder` | `cmd_open_property_photos_folder` | Abre en el explorador del sistema la carpeta `fotos/` de la ficha. |

### Ingesta Multi-Portal
| Ruta Frontend (`hadron_api_bridge.js`) | Comando Rust (`commands.rs`) | Propósito |
| :--- | :--- | :--- |
| `POST /api/jobs/start-folder` | `cmd_ingest_pick_folder` | Selecciona carpeta e importa fichas/fotos emitiendo `hadron://ingest-progress`. |
| `POST /api/jobs/start-zip` | `cmd_ingest_pick_zip` | Selecciona `.zip`/`.7z`/`.rar` e importa fichas/fotos. |
| `POST /api/ingest-system-files` | `cmd_ingest_pick_files` | Selecciona múltiples archivos HTML/PDF/TXT. |
| `POST /api/ingest-paths` | `cmd_ingest_paths` | Ingesta directa por rutas (drag & drop nativo Tauri). |
| `POST /api/ingest` | `cmd_ingest_files_bytes` | Ingesta por buffers en memoria (Android / `<input type="file">`). |

### Backups, Recuperación Selectiva y Optimización
| Ruta Frontend (`hadron_api_bridge.js`) | Comando Rust (`commands.rs`) | Propósito |
| :--- | :--- | :--- |
| `POST /api/backup/export` | `cmd_backup_export` | Genera backup integral `hadron_full_state_v4` (`.ZIP` + `SHA-256`). |
| `POST /api/backup/restore` | `cmd_backup_restore` | Abre selector `.ZIP` (Desktop) o activa picker móvil (Android) y restaura. |
| *(interno móvil)* | `cmd_backup_restore_bytes` | Restaura backup `.ZIP` desde bytes Base64 en Android sin rutas `content://`. |
| `POST /api/backup/restore-selective` | `cmd_backup_restore_selective` | Restaura únicamente los módulos elegidos desde un backup `.ZIP`. |
| *(interno móvil)* | `cmd_backup_restore_selective_bytes` | Recuperación selectiva desde bytes Base64 en móvil. |
| `POST /api/storage/optimize` | `cmd_optimize_storage` | Archiva en `archivo_frio/` fotos descartadas y secundarias de vendidas + `VACUUM`. |
| `POST /api/storage/revert` | `cmd_revert_optimization` | Restaura fotos desde `archivo_frio/*.zip` usando `manifest_frio.json`. |
| `POST /api/storage/cleanup-texts` | `cmd_cleanup_portfolio_texts` | Depura retroactivamente descripciones, características y servicios. |

### Notas Markdown
| Ruta Frontend (`hadron_api_bridge.js`) | Comando Rust (`commands.rs`) | Propósito |
| :--- | :--- | :--- |
| `GET /api/notes` | `cmd_notes_list` | Lista todas las notas `.md` y sus categorías. |
| `POST /api/notes/save` | `cmd_notes_save` | Crea o actualiza una nota Markdown en disco. |
| `POST /api/notes/delete` | `cmd_notes_delete` | Elimina una nota Markdown. |
| `POST /api/notes/categories` | `cmd_notes_save_categories` | Guarda las categorías e íconos personalizados de Notas. |
| `POST /api/notes/categories/delete` | `cmd_notes_delete_category` | Elimina una categoría de Notas. |
| `POST /api/notes/export` | `cmd_export_notes` | Exporta notas seleccionadas a disco. |

### Logs, Notificaciones y Excel
| Ruta Frontend (`hadron_api_bridge.js`) | Comando Rust (`commands.rs`) | Propósito |
| :--- | :--- | :--- |
| `GET /api/logs?level=&limit=` | `cmd_get_logs` | Lee y filtra `logs/crm_inmobiliario.log` por nivel. |
| `POST /api/logs/client` | `cmd_log_client` | Registra errores JS o auditoría desde el WebView. |
| `POST /api/logs/export` | `cmd_export_logs` | Exporta reporte `.txt` de logs diagnósticos. |
| `GET /api/notifications/due` | `cmd_notifications_due` | Devuelve recordatorios vencidos o próximos. |
| `POST /api/notifications/send` | `cmd_send_native_notification` | Dispara notificación nativa multiplataforma. |
| `POST /api/export/excel` | `cmd_export_excel` | Genera planilla Excel ejecutiva (`executive`, `client`, `clients`, `inquiries`, `agenda`, `sold`, `calendar`). |

### Sincronización Híbrida On-Demand (`v1.5.0`)
| Ruta Frontend (`hadron_api_bridge.js`) | Comando Rust (`commands.rs`) | Propósito |
| :--- | :--- | :--- |
| `POST /api/sync/preview` | `cmd_sync_preview_zip` | Selecciona paquete `.ZIP` y devuelve Diff Preview de 3 vías sin modificar el disco. |
| `POST /api/sync/preview-bytes` | `cmd_sync_preview_bytes` | Calcula Diff Preview de 3 vías desde bytes Base64 en Android. |
| `POST /api/sync/apply-zip` | `cmd_sync_apply_zip` | Aplica `smart_merge` (o modo elegido) desde el `.ZIP` ya analizado, con soporte `no_photos` (Solo Wi-Fi). |
