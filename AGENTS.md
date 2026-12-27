# AGENTS.md — Mapa de Saltos y Protocolo Token-Optimal (HADRON CRM)

> Leer **solo este archivo** + los 1–2 archivos exactos del módulo a tocar. **Nunca** escanear ni volcar el repositorio completo.

## 1. Reglas de Ahorro de Tokens y Fragmentación
- **Lotes únicos**: agrupar todas las lecturas de un sprint en 1 solo comando/script; agrupar edición + `node --check` + `audit_hadron.py` + empaquetado en 1 sola ejecución.
- **Micro-sprints atómicos (máx. 2–4 archivos por iteración)**: dividir tareas grandes en pasos independientes (`S1: Backend Rust`, `S2: Frontend CSS/JS`, `S3: CI/Instalador`, `S4: SemVer + Verificación`) para que, si se alcanza el límite de cuota, un rerun solo ejecute el paso faltante sin rehacer el resto.
- **Verificación al final, entrega liviana**: correr `node --check` y `scripts/audit_hadron.py` **una sola vez al cierre** del sprint; **no** subir ZIPs a Google Drive en cada micro-cambio (solo cuando el usuario lo pida o al cerrar una release).
- **Cero relleno en chat**: nunca pegar archivos completos ni scripts largos; listar solo archivos tocados, resultado de auditoría y pasos de prueba.
- **Errores de CI**: pegar solo las 20–40 líneas del error de `cargo check`/`cargo test` (no logs enteros).

## 2. Invariantes Protegidos (No Romper)
- **Título estático**: `"HADRON — CRM Inmobiliario Local"` en `src-tauri/tauri.conf.json` (sin versión ni `(Nightly)`).
- **SemVer con guion**: `X.Y.Z-nightly.N` o `X.Y.Z` sincronizado en 5 archivos: `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/constants.rs`, `src-web/index.html` (`#appVersionBadge`) y `CHANGELOG.md`.
- **Aislamiento de canales**: Stable (`GestionInmobiliaria_Datos`) vs Nightly (`GestionInmobiliaria_Datos_nightly`) en `constants.rs`.
- **Desktop intocable (`>= 1024px`)**: todo ajuste móvil va encapsulado bajo `html[data-viewport="mobile"]` en `hadron_mobile.css`.
- **Rust sin `rustc` local**: revisar `E0597` (guardar `match *.lock()` en `let res = ...; res`), `E0716`, `E0063` (campos de structs) y aridad en `#[cfg(test)]`.
- **Cero suposiciones de entorno local**: nunca asumir que el desarrollador tiene instalados `cargo`, `node`, `python`, `gradle` u otras herramientas al pedirle ejecutar comandos; priorizar GitHub Actions CI para compilar/testear y aclarar siempre los prerequisitos si se sugiere un comando local opcional.

## 3. Mapa de Saltos por Módulo (Archivo → Responsabilidad)

### Backend Rust (`src-tauri/src/`)
| Archivo | Responsabilidad / Símbolos clave |
|---|---|
| `constants.rs` | `APP_VERSION`, rutas Stable vs Nightly (`workspace_path*.txt`) |
| `lib.rs` | Registro de comandos Tauri `invoke_handler` |
| `commands/` | 6 módulos IPC por dominio (`mod.rs`, `config.rs`, `properties.rs`, `crm.rs`, `sync_backup.rs`, `publishers.rs`, `profiles.rs` — 77 comandos) |
| `storage.rs` | `WorkspaceStorage`, SQLite WAL + índice **FTS5** (`hadron_fts`, triggers automáticos), `HadronConfig`, espejo Android `Documentos/HADRON/` |
| `backups.rs` | Paquete `.ZIP` SHA-256, `restore_selective_backup_zip`, Diff Preview 3 vías, compatibilidad `HENC1` |
| `lan_sync.rs` | Servidor LAN TCP `45892`, UDP por interfaz + escaneo paralelo TCP `/24`, PIN 6 dígitos |
| `p2p_sync.rs` | Sincronización P2P Iroh atómica, emparejamiento de dispositivos y replicación |
| `web_scraper.rs` | Capturador multi-URL escalable (`__NEXT_DATA__`, JSON-LD, hidratación genérica y descarga hasta 40 fotos HD) |
| `pdf_export.rs` | Generación de PDFs editoriales (ficha, exposición, seguimiento con mapa y análisis API I.A.) |
| `exports.rs` | Generación Excel (Cartelera, Global, Exposición, hoja `Notas`, módulos) |
| `notes.rs` | Persistencia, indexación FTS5 y exportación de Notas Markdown |
| `parser_media.rs` | Parseo de fichas/textos y gestión de fotos/PDFs locales por propiedad |
| `text_cleaners.rs` | Limpieza y normalización de descripciones y textos inmobiliarios |
| `security.rs` | Cifrado de bóveda/backups (`hmac`/`pbkdf2`, `HENC1`) y utilidades criptográficas |
| `external_crm.rs` | Ventana CRM externo con sesión persistente, pestañas respaldadas en memoria Rust (inmunes a cambios de dominio) y cierre con clic central |
| `fb_assistant.rs` | Facebook Marketplace con drag&drop nativo + mini-barra HUD flotante aislada (`hadron_fb_hud`) |
| `profiles.rs` | Perfiles múltiples, separación Config Global vs Datos, cifrado en reposo `HENC1` y código de recuperación |

### Instaladores y CI
| Archivo | Responsabilidad |
|---|---|
| `src-tauri/windows/hooks.nsh` | `NSIS_HOOK_POSTINSTALL` (Firewall LAN) y `NSIS_HOOK_POSTUNINSTALL` (3 modos: programa / parcial / total, `API I.A.`) |
| `.github/workflows/check-rust.yml` | Verificación Rust, tests unitarios (46/46), sintaxis JS recursiva y auditoría `audit_hadron.py` |
| `.github/workflows/release-multiplatform.yml` | Builds Windows/macOS/Linux/Android (incluye parche Gradle `:buildSrc` con `mavenCentral()` + `google()`) |
| `scripts/audit_hadron.py` | Auditoría automática recursiva de **6 anillos** (incluye paridad `/api/*` y claves de `HadronConfig`; exigir `6/6 anillos limpios, 0 advertencias`) |
| `docs/ROUTE_AND_FIELD_REGISTRY.md` | **Registro centralizado obligatorio** de rutas `/api/*`, comandos `cmd_*` y campos `HadronConfig`/entidades (consultar antes de tocar rutas o campos) |

### Frontend Vanilla Modular (`src-web/` — `SPEC_03` completada)
| Archivo / Carpeta | Responsabilidad |
|---|---|
| `index.html` | Meta viewport, `#hadronAppShell`, pestañas principales, modales, `#appVersionBadge` |
| `css/hadron.css` | Estilos base Desktop, modales, selector de roles `#clAddRolesWrap`/`#clfRolesWrap` sin solapamiento |
| `css/hadron_v116_crm.css` | Layout `#workspaceCalendar` y CRM |
| `css/hadron_mobile.css` | Capa móvil encapsulada (`html[data-viewport="mobile"]`) |
| `js/core/` | `api_bridge.js` (puente IPC + `API I.A.` con progreso real y aviso de fallback), `app.js`, `constants.js`, `router.js`, `state.js`, `utils.js` |
| `js/ui/` | `command_palette.js` (`Ctrl+K` + FTS5 + modal flotante Nueva Consulta), `loading_fx.js`, `master_detail.js`, `mobile_shell.js`, `shortcuts.js`, `spellcheck.js`, `themes.js` |
| `js/features/` | Módulos por dominio: `profiles/profile_manager.js`, `clients/clients_workspace.js`, `inquiries/inquiries_workspace.js`, `notes/notes_md.js`, `scraper/scraper_queue.js`, `publishers/` (`external_crm.js`, `facebook_assistant.js`), `calendar/`, `exports/`, `properties/`, `search/`, `sync/` |
| `fb_hud.html` | Mini-barra flotante nativa de 5 pasos (con deshacer/rehacer) para Facebook Marketplace |

## 4. Contratos de Datos (Campos Canónicos)

### Propiedad (`state.properties[]` en frontend)
- **Identificación y operación:** `code`, `propertyType`, `operationType`, `url`, `agent`
- **Precios y expensas:** `price`, `priceUsd`, `priceArs`, `expensesAmount`, `expensesCurrency`
- **Ubicación y ficha técnica:** `address`, `betweenStreets`, `location`, `surfaces`, `features`, `services`, `description`
- **Seguimiento y valuación:** `valuationNotes`, `tracking.marketStatus`, `tracking.channels`, `tracking.monthly`, `docsChecklist`
- **Publicación / Marketplace:** `mpStatus`, `mpNumericPrice`, `mpDate`, `mpTitle`, `postText`, `mpFbLink`, `mpNotes`
- **CRM externo *(plan `v1.6.1`)*:** `externalCrmUrl`, `externalCrmCode`

### Configuración (`HadronConfig` en `src-tauri/src/storage.rs`)
- Todo campo nuevo debe llevar `#[serde(default)]` para no romper configuraciones existentes.
- **Campos activos:** `workspace_dir`, `autosave_seconds`, `first_run_configured`, `base_url`, `gemini_api_key`, `gemini_model`, `dollar_cache`, `broker_agency`, `broker_credential`, `profile_configured`, `agency_code_prefix`, `pdf_include_broker`, `p2p_device_name`, `p2p_secret_hex`, `p2p_paired_peers`, `p2p_auto_sync`, `backup_encrypt_default`, `vault_key_salt_hex`, `vault_key_check_hash`.
- **Seguridad en backups:** `HadronConfig::sanitized_for_backup()` excluye secretos locales (`p2p_secret_hex`, `p2p_paired_peers`, `vault_key_salt_hex`, `vault_key_check_hash`).
