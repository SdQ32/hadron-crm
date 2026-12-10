# Arquitectura de HADRON CRM

HADRON es un CRM inmobiliario **local-first**, multiplataforma y de código abierto (**GNU GPL v3.0**), construido con **Tauri 2.0 + Rust + SQLite (WAL) + HTML/CSS/JavaScript Vanilla**. No depende de servidores externos para almacenar datos sensibles del usuario: toda la cartera, fotografías, CRM, respaldos y logs viven en la carpeta local elegida por el usuario.

## 1. Estructura del Núcleo Rust (`src-tauri/src/`)

| Módulo | Responsabilidad principal |
| :--- | :--- |
| `constants.rs` | Fuente única de verdad para `APP_VERSION`, `SCHEMA_VERSION`, `BACKUP_FORMAT_VERSION`, umbrales de imágenes, límites de logs y subcarpetas estándar (cero números mágicos). |
| `storage.rs` | Conexión SQLite WAL (`cartera.db`), migraciones de esquema, `HadronConfig` (`hadron_config.json`), escritura atómica (`atomic_write_bytes`), hashing `SHA-256`, `PRAGMA quick_check`, snapshots `VACUUM INTO` y `Pre-Upgrade Snapshot` automático. |
| `backups.rs` | Exportación/restauración del paquete integral `hadron_full_state_v4` (`.ZIP` con `database.json`, `cartera_snapshot.db`, `hadron_config.json`, fotos y 6 Excel) + suite `#[cfg(test)]` de recuperación tras borrado total y rechazo de SHA-256 alterado. |
| `text_cleaners.rs` | Motor de limpieza de textos inmobiliarios (`normalize_m2_breaks`, `clean_services_text`, `clean_specs_text`, `sanitize_property_description`), caché global de regex (`cached_regex`) y filtro anti-fantasma (`is_auxiliary_asset_path`, `is_non_property_content`) + 5 pruebas unitarias. |
| `parser_media.rs` | Ingesta rápida de HTML, PDF, TXT y archivos comprimidos (`.zip`, `.7z`, `.rar`), extracción multi-portal (ZonaProp, Argenprop, Mercado Libre, Propia, Adinco y fichas clásicas), análisis/deduplicación perceptual (aHash) y passthrough directo de JPEG. |
| `exports.rs` | Generación de planillas Excel ejecutivas (`CARTERA_EJECUTIVA`, `EXPOSICION`, `CLIENTES`, `CONSULTAS`, `AGENDA_SEMANAL`, `VENDIDO_GRAFICAS`, `CALENDARIO`) con `rust_xlsxwriter`. |
| `commands.rs` | Comandos Tauri IPC (`#[tauri::command]`) expuestos al frontend, incluyendo optimizador de espacio reversible (`archivo_frio/`) y limpieza retroactiva de textos. |
| `lib.rs` | Registro de plugins Tauri (`dialog`, `opener`, `notification`) y tabla de comandos IPC. |

## 2. Estructura del Frontend (`src-web/`)

- **`js/hadron_constants.js`** (cargado primero): define `window.HADRON_CONSTANTS` (capas `Z_INDEX`, geometría `PDF_A4`, `SIG_MAP`, `LOGS`, `RATIO_THRESHOLDS`) y contratos JSDoc (`@typedef Property`, `PropertyPhoto`, `SoldRecord`).
- **`js/hadron_api_bridge.js`**: intercepta `window.fetch('/api/...')` y lo traduce a `window.__TAURI__.core.invoke('cmd_*', args)`, manteniendo compatibilidad entre Desktop y Android.
- **`js/hadron_core_app.js`**: estado global (`state`), listado de propiedades, inspector de ficha, guardado automático y CRUD base del CRM.
- **Módulos funcionales:**
  - `hadron_v5_modules.js`: analíticas, gráficos (`Chart.js`) y ratio cierre/publicado.
  - `hadron_v6_calendar.js`: calendario semanal, botones de optimización/reversión/limpieza y respaldos.
  - `hadron_v7_tasks_events.js`: tareas, recordatorios y agenda operativa.
  - `hadron_v8_search.js` y `hadron_v8_shared_pdf.js`: buscador instantáneo y generador de Ficha Compartida A4 (con mapa estático y descripción depurada con Gemini).
  - `hadron_v116_crm_ux.js`: modales flotantes CRM, Agenda Semanal 50/50 y plantillas de Speech/Emails.
  - `hadron_v120_sig_map.js`: Mapa SIG interactivo (Leaflet + OpenStreetMap) con precarga automática desde coordenadas o dirección.
  - `hadron_loading_fx.js`, `hadron_options_tabs.js`, `hadron_themes.js`, `hadron_alerts_audio.js`, `hadron_android_ux.js`, `hadron_ui_helpers.js`: UX, carga en segundo plano, temas claro/oscuro, audio offline y adaptación móvil.

## 3. Modelo de Ramas y Releases (CI/CD)

- **`nightly`:** rama de integración y pruebas. Cada tag `v*-nightly.*` compila **solo Windows** y publica un **Pre-release** en GitHub Releases.
- **`main`:** rama estable de producción. Cada tag estable `vX.Y.Z` compila **4 plataformas** (Windows `.exe`, macOS `.dmg`, Linux `.AppImage` + `.deb`, Android `.apk`) y publica como **Latest**.
- **`check-rust.yml`:** corre automáticamente en cada push a `main` o `nightly` ejecutando `cargo check`, `cargo test --lib` (7 pruebas de integridad/limpieza) y `node --check` sobre todos los scripts JS.


## Inventario Modular v1.3.0 (Estable)
- **Backend Rust (`src-tauri/src/`, 10 módulos, 36 comandos IPC, 18 tests unitarios):**
  - `storage.rs` (SQLite WAL + `busy_timeout = 5000` + `temp_store = MEMORY`), `commands.rs`, `parser_media.rs`, `text_cleaners.rs`, `backups.rs` (ZIP + SHA-256 + recuperación selectiva), `notes.rs` (CRUD Markdown + categorías), `exports.rs`, `constants.rs`, `lib.rs`, `main.rs`.
- **Frontend Vanilla (`src-web/js/`, 23 módulos):**
  - Núcleo y puente: `hadron_core_app.js`, `hadron_api_bridge.js`, `hadron_constants.js`, `hadron_ui_helpers.js`, `hadron_options_tabs.js`, `hadron_themes.js`, `hadron_loading_fx.js`, `hadron_alerts_audio.js`, `hadron_android_ux.js`.
  - Módulos de negocio: `hadron_v5_modules.js`, `hadron_v6_calendar.js`, `hadron_v65_core.js`, `hadron_v66_geo_ux.js`, `hadron_v7_tasks_events.js`, `hadron_v8_search.js`, `hadron_v8_shared_pdf.js`, `hadron_v116_crm_ux.js`, `hadron_v120_sig_map.js`.
  - Inteligencia local y productividad (v1.3.0): `hadron_context_search.js` (BM25 + sinónimos), `hadron_geo_search.js` (radio en km Haversine + índice local Rosario/Santa Fe + caché Photon), `hadron_notes_md.js` (Live Preview línea por línea + pestañas múltiples + `[[...]]`), `hadron_spellcheck.js` (corrector offline ES/EN), `hadron_command_palette.js` (`Ctrl+K`).
