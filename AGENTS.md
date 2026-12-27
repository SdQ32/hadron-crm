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

## 3. Mapa de Saltos por Módulo (Archivo → Responsabilidad)

### Backend Rust (`src-tauri/src/`)
| Archivo | Responsabilidad / Símbolos clave |
|---|---|
| `constants.rs` | `APP_VERSION`, rutas Stable vs Nightly (`workspace_path*.txt`) |
| `lib.rs` | Registro de comandos Tauri `invoke_handler` |
| `commands.rs` | Comandos IPC `cmd_*` expuestos al frontend |
| `storage.rs` | `WorkspaceStorage`, SQLite WAL, `HadronConfig`, espejo Android `Documentos/HADRON/` |
| `backups.rs` | Paquete `.ZIP` SHA-256, `restore_selective_backup_zip`, Diff Preview 3 vías |
| `lan_sync.rs` | Servidor LAN TCP `45892`, UDP por interfaz + escaneo paralelo TCP `/24`, PIN 6 dígitos |
| `p2p_sync.rs` | Sincronización P2P Iroh atómica, emparejamiento de dispositivos y replicación |
| `web_scraper.rs` | Capturador multi-URL de portales inmobiliarios y descarga paralela de fotos |
| `pdf_export.rs` | Generación de PDFs editoriales (ficha, exposición, seguimiento con mapa y Gemini) |
| `exports.rs` | Generación Excel (Cartelera, Global, Exposición, hoja `Notas`, módulos) |
| `notes.rs` | Persistencia, indexación y exportación de Notas Markdown |
| `parser_media.rs` | Parseo de fichas/textos y gestión de fotos/archivos locales |
| `text_cleaners.rs` | Limpieza y normalización de descripciones y textos inmobiliarios |
| `security.rs` | Cifrado de bóveda/backups y utilidades criptográficas |
| `external_crm.rs` | Ventana CRM externo con sesión persistente, pestañas (`target="_blank"`), carga visual y Apagar CRM |
| `fb_assistant.rs` | Facebook Marketplace con drag&drop nativo + mini-barra HUD flotante aislada (`hadron_fb_hud`) |
| `profiles.rs` | Perfiles múltiples, separación Config Global vs Datos, cifrado en reposo `HENC1` y código de recuperación |

### Instaladores y CI
| Archivo | Responsabilidad |
|---|---|
| `src-tauri/windows/hooks.nsh` | `NSIS_HOOK_POSTINSTALL` (reglas Firewall LAN) y `NSIS_HOOK_POSTUNINSTALL` (limpieza + diálogo Sí/No datos) |
| `.github/workflows/release-multiplatform.yml` | Builds Windows/macOS/Linux/Android + parcheo `AndroidManifest.xml` y `MulticastLock` |
| `scripts/audit_hadron.py` | Auditoría automática de 5 anillos (exigir `5/5 anillos limpios, 0 advertencias`) |

### Frontend Vanilla (`src-web/`)
| Archivo | Responsabilidad |
|---|---|
| `index.html` | Meta viewport, `#hadronAppShell`, pestañas principales, `#sectionCalendario`, `#sectionNotas`, `#appVersionBadge` |
| `css/hadron.css` | Estilos base Desktop + `body.hadron-view-calendario` (Calendario full-screen estático) |
| `css/hadron_v116_crm.css` | Layout `#workspaceCalendar` y CRM |
| `css/hadron_mobile.css` | Capa móvil encapsulada (`html[data-viewport="mobile"]`): Fichas, Notas, Bottom Nav, Calendario móvil |
| `js/hadron_api_bridge.js` | Puente HTTP/Tauri `invoke('cmd_*')` + cascada resiliente Gemini (`callGeminiWithFallback`) |
| `js/hadron_core_app.js` | Estado global, propiedades, Exposición PDF (en migración progresiva hacia `js/features/` rumbo a `v1.7.0`) |
| `js/hadron_notes_md.js` | Editor y vista de Notas Markdown |
| `js/hadron_v160_scraper_queue.js` | Cola del capturador multi-URL y progreso en vivo |
| `js/hadron_v140_shortcuts_ux.js` | Menús hover (`navArchivosWrap`), `Ctrl+K`, doble track |
| `js/hadron_v150_mobile_shell.js` | Motor dinámico `visualViewport`, `--hadron-usable-h`, `data-screen-class`, `body.hadron-view-calendario` |
| `js/hadron_v150_master_detail.js` | Master → Detail móvil (Propiedades, Clientes, Consultas) + botón Atrás Android |
| `js/hadron_v150_mobile_workspace.js` | Notas móvil (`100dvh` + teclado virtual) y FAB de Tareas |
| `js/hadron_v150_sync_hub.js` | UI minimalista Paquete `.ZIP` + LAN Wi-Fi + P2P + Diff Preview |
| `js/hadron_spellcheck.js` | Diccionario personal sincronizado (`spell_custom_dict`) |
| `js/hadron_v6_calendar.js` | Renderizado grilla mensual y cronología |
| `fb_hud.html` | Mini-barra flotante nativa de 5 pasos (con deshacer/rehacer) para Facebook Marketplace |
| `js/features/publishers/` | Estructura modular por dominio (`v1.6.1` → `v1.7.0`): `external_crm.js` y `facebook_assistant.js` |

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
