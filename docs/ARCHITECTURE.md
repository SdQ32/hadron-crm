# Arquitectura de HADRON CRM (`v1.5.0`)

HADRON es un CRM inmobiliario **local-first**, multiplataforma y de código abierto (**GNU GPL v3.0**), construido con **Tauri 2.0 + Rust + SQLite (WAL) + HTML/CSS/JavaScript Vanilla**. No requiere servidores externos: toda la cartera, fotografías, notas, CRM, respaldos y logs viven en la carpeta local elegida por el usuario (`GestionInmobiliaria_Datos` en estable, `GestionInmobiliaria_Datos_nightly` en `nightly`).

## 1. Núcleo Rust (`src-tauri/src/` — 10 módulos, 43 comandos IPC)

| Módulo | Responsabilidad principal |
| :--- | :--- |
| `constants.rs` | Fuente única de verdad para `APP_VERSION`, `SCHEMA_VERSION`, `BACKUP_FORMAT_VERSION`, umbrales de imágenes, límites de logs y subcarpetas estándar. |
| `storage.rs` | Conexión SQLite WAL (`cartera.db`, `busy_timeout = 5000`, `temp_store = MEMORY`), `HadronConfig` (`hadron_config.json`), escritura atómica (`atomic_write_bytes`), `SHA-256`, `PRAGMA quick_check`, snapshots `VACUUM INTO` y `Pre-Upgrade Snapshot` automático. |
| `backups.rs` | Exportación, restauración integral (`hadron_full_state_v4`) y recuperación selectiva `.ZIP` + `SHA-256` (SQLite, JSON, configuración, notas `.md`, diccionario ortográfico, fotos categorizadas y 6 Excel), con tests automatizados de borrado total y rechazo de hash alterado. |
| `notes.rs` | Persistencia CRUD de Notas Markdown, categorías con íconos y exportación. |
| `text_cleaners.rs` | Limpieza y normalización de descripciones, características y servicios inmobiliarios, caché de regex y filtro anti-fantasma. |
| `parser_media.rs` | Ingesta multi-portal (HTML, PDF, TXT, `.zip`, `.7z`, `.rar`), extracción completa sin truncamientos (`__NEXT_DATA__`/JSON-LD), detección exacta de *Apto Crédito* / *Cochera* / *Apto Permuta* y deduplicación perceptual (aHash). |
| `exports.rs` | Generación nativa de planillas Excel ejecutivas (`.xlsx`) con `rust_xlsxwriter`. |
| `commands.rs` | Los 43 comandos Tauri IPC (`#[tauri::command]`), incluyendo motor físico de fotos (`cmd_move_property_photo`, `cmd_sync_property_photos`, `cmd_delete_property_folders`), apertura segura de carpetas en Windows (`cmd_open_path` con `CommandExt::raw_arg`) y optimizador reversible (`archivo_frio/`). |
| `lib.rs` | Registro de plugins Tauri (`dialog`, `opener`, `notification`) y tabla de 43 comandos IPC. |
| `main.rs` | Punto de entrada nativo del binario Desktop. |

## 2. Frontend Modular (`src-web/` — sin bundler obligatorio)

### Hojas de estilo (`src-web/css/`)
- `hadron.css`, `hadron_themes.css`, `hadron_v116_crm.css`: sistema visual Cupertino, temas claro/oscuro/personalizados y módulos CRM de escritorio.
- `hadron_android.css` y `hadron_mobile.css`: capa adaptativa móvil activada exclusivamente en `html[data-viewport="mobile"]` (`< 1024px`) con cero impacto en escritorio (`>= 1024px`).

### Módulos JavaScript (`src-web/js/`)
- **Núcleo y puente:** `hadron_constants.js`, `hadron_api_bridge.js`, `hadron_core_app.js`, `hadron_ui_helpers.js`, `hadron_options_tabs.js`, `hadron_themes.js`, `hadron_loading_fx.js`, `hadron_alerts_audio.js`.
- **Motor Mobile y Dual Viewport (`v1.5.0`):** `hadron_android_ux.js` , `hadron_v150_mobile_shell.js` , `hadron_v150_master_detail.js` , `hadron_v150_android_native.js` , `hadron_v150_mobile_workspace.js` y `hadron_v150_sync_hub.js` (Sincronización Híbrida On-Demand con Diff Preview 3 vías y política Solo Wi-Fi para fotos) (Notas 100dvh + toolbar sobre teclado virtual, Calendario táctil y Drawer de Tareas) (cámara nativa, detector de red, accesos táctiles a backup y lazy-loading 60 FPS) (flujo Master → Detail pantalla completa, botón Atrás Android y acciones 1-toque WhatsApp/Llamar) (detección `data-platform` / `data-viewport`, Compact Top App Bar con píldora contextual, Bottom Tab Bar fija `>= 48px` y Bottom Sheets táctiles con *swipe-down*).
- **Módulos de negocio y CRM:** `hadron_v5_modules.js`, `hadron_v6_calendar.js`, `hadron_v65_core.js`, `hadron_v66_geo_ux.js`, `hadron_v7_tasks_events.js`, `hadron_v8_search.js`, `hadron_v8_shared_pdf.js`, `hadron_v116_crm_ux.js` (Agenda Semanal flotante + multiplicador + gráficos SVG), `hadron_v120_sig_map.js`, `hadron_v140_clients_workspace.js`, `hadron_v140_inquiries_workspace.js`, `hadron_v140_shortcuts_ux.js`.
- **Productividad e inteligencia local:** `hadron_context_search.js` (BM25 + sinónimos), `hadron_geo_search.js` (Haversine km + caché local), `hadron_notes_md.js` (Live Preview + pestañas + `[[...]]`), `hadron_spellcheck.js` (corrector ES/EN), `hadron_linkify.js`, `hadron_command_palette.js` (`Ctrl+K`).

## 3. Modelo de Ramas y CI/CD

- **`nightly` (`v*-nightly.*`):** compila automáticamente **Windows (`.exe`) y Android (`.apk` firmado)** en `.github/workflows/release-multiplatform.yml` y publica un *Pre-release* en GitHub Releases.
- **`main` (`vX.Y.Z`):** compila las 4 plataformas (**Windows `.exe`**, **Android `.apk`**, **macOS `.dmg`** y **Linux `.AppImage`/`.deb`**) y publica como *Latest*.
- **Auditoría continua:** `python3 scripts/audit_hadron.py` (5 anillos) + `node --check` + `cargo check` + `cargo test --lib`.
