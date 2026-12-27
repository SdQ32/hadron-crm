# Registro Centralizado de Rutas, Comandos IPC y Campos (HADRON)

> **Fuente Única de Verdad (Single Source of Truth)** para evitar desincronizaciones entre Frontend (`src-web/js/**`), el puente (`src-web/js/core/api_bridge.js`), el Backend Rust (`src-tauri/src/commands/**`) y SQLite (`src-tauri/src/storage.rs`).
>
> **Regla obligatoria para toda IA o desarrollador:**
> 1. **Nunca inventar una ruta `/api/*`** sin verificar antes que esté declarada en `api_bridge.js` y listada aquí.
> 2. **Nunca enviar un campo a `POST /api/config`** que no exista en `HadronConfig` (`src-tauri/src/storage.rs`) con `#[serde(default)]`.
> 3. Si renombrás o agregás una ruta o campo, actualizá **en el mismo cambio**: `storage.rs` / `commands/*.rs` → `api_bridge.js` → módulos JS → este registro → corré `python scripts/audit_hadron.py` (Anillo 6 verifica automáticamente la paridad).

---

## 1. Mapa Canónico de Rutas `/api/*` → Comando Rust `cmd_*`

### Estado, Configuración y Sistema
| Ruta Frontend (`/api/*`) | Método | Comando Rust (`invoke`) | Notas / Parámetros clave |
|---|---|---|---|
| `/api/state` | `GET` | `cmd_load_state` | Devuelve `{ config, properties, clients, inquiries, tasks, ... }` |
| `/api/state` | `POST` | `cmd_save_state` | Persiste base SQLite completa |
| `/api/config` | `POST` | `cmd_save_config` | **Única ruta para guardar `workspace_dir`, `first_run_configured`, `profile_configured`, `gemini_api_key`, etc.** (NO existe `/api/config/workspace-dir`) |
| `/api/pick-folder` | `POST` | `cmd_pick_workspace_folder` | Abre selector nativo de carpeta |
| `/api/open-path` | `POST` | `cmd_open_path` | `{ path, reveal }` |
| `/api/open-external` | `POST` | `cmd_open_external_url` | `{ url }` |
| `/api/search/fts` | `GET` | `cmd_search_fts` | Búsqueda global FTS5 (`?q=...&limit=...`) |

### Propiedades, Fotos, PDFs y API I.A.
| Ruta Frontend (`/api/*`) | Método | Comando Rust (`invoke`) | Notas / Parámetros clave |
|---|---|---|---|
| `/api/property/create` | `POST` | `cmd_create_property` | Crea ficha manual + carpeta local |
| `/api/property/:code/photos` | `POST` | `cmd_upload_property_photos` | Acepta **imágenes y documentos `.pdf`** (`mediaType: "image" \| "pdf"`) |
| `/api/photo/:folder/:file` | `GET` | `cmd_read_photo_data_url` | Devuelve `data_url` (`image/*` o `application/pdf`) |
| `/api/properties/move-photo` | `POST` | `cmd_move_property_photo` | Reubica archivo en carpeta de categoría / descartadas |
| `/api/properties/sync-photos` | `POST` | `cmd_sync_property_photos` | Sincroniza carpeta física con `prop.photos` |
| `/api/gemini/refine/:code` | `POST` | *(handler JS `refinePropertyWithGemini`)* | Depuración comercial con **API I.A.** y progreso en vivo |
| `/api/gemini/valuation-strategy/:code` | `POST` | *(handler JS `analyzeValuationStrategyWithGemini`)* | Análisis estratégico conciso (2–3 oraciones) con **API I.A.** |

### Perfiles y Backups
| Ruta Frontend (`/api/*`) | Método | Comando Rust (`invoke`) | Notas / Parámetros clave |
|---|---|---|---|
| `/api/profiles/list` | `GET` | `cmd_list_profiles` | Lista perfiles del workspace + estado de bloqueo |
| `/api/profiles/create` | `POST` | `cmd_create_profile` | Crea perfil nuevo (opcionalmente cifrado `HENC1`) |
| `/api/profiles/select` | `POST` | `cmd_select_profile` | Cambia/desbloquea perfil activo |
| `/api/profiles/update` | `POST` | `cmd_update_profile` | Renombra o edita color/overrides/auto-bloqueo |
| `/api/profiles/password` | `POST` | `cmd_set_profile_password` | Activa/cambia/quita cifrado `HENC1` |
| `/api/profiles/lock` | `POST` | `cmd_lock_profile` | Bloquea y cifra el perfil activo |
| `/api/profiles/delete` | `POST` | `cmd_delete_profile` | Elimina perfil previa confirmación por nombre |
| `/api/profiles/backups` | `GET` | `cmd_list_profile_backups` | Historial de respaldos por perfil |
| `/api/backup/export` | `POST` | `cmd_backup_export` | Exporta `.zip` con `manifest.json` (`profile_name` + SHA-256) |
| `/api/backup/restore` | `POST` | `cmd_backup_restore` | Restaura `.zip` y devuelve `restored_profile_name` |

### Notas, Capturador Web y CRM Externo
| Ruta Frontend (`/api/*`) | Método | Comando Rust (`invoke`) | Notas / Parámetros clave |
|---|---|---|---|
| `/api/notes` | `GET` | `cmd_list_notes` | Notas `.md` y categorías |
| `/api/notes/save` | `POST` | `cmd_save_note` | Guarda nota Markdown y reindexa FTS5 |
| `/api/scraper/start` | `POST` | `cmd_scraper_start_queue` | Inicia cola multi-URL en WebView aislada |
| `/api/scraper/status` | `GET` | `cmd_scraper_status` | Estado actual de la cola |
| `/api/scraper/close` | `POST` | `cmd_scraper_close` | Cierra ventana de captura |
| `/api/external-crm/open` | `POST` | `cmd_open_external_crm` | Abre ventana CRM externo (pestañas en memoria Rust) |
| `/api/external-crm/close` | `POST` | `cmd_close_external_crm` | Apaga ventana CRM externo y libera RAM |

---

## 2. Campos Canónicos de `HadronConfig` (`src-tauri/src/storage.rs`)

> **Importante:** usar siempre los nombres exactos de esta tabla. Errores comunes a evitar: usar `profile_setup_completed` (NO existe; el correcto es `profile_configured`).

| Campo en `HadronConfig` | Tipo | Descripción |
|---|---|---|
| `workspace_dir` | `Option<String>` | Carpeta raíz local (`GestionInmobiliaria_Datos` / `_nightly`) |
| `autosave_seconds` | `Option<u64>` | Intervalo de autoguardado |
| `first_run_configured` | `Option<bool>` | Marca que ya se eligió carpeta en bienvenida |
| `profile_configured` | `Option<bool>` | Marca que ya se configuró el perfil inicial |
| `base_url` | `Option<String>` | URL base opcional |
| `gemini_api_key` | `Option<String>` | Clave interna de **API I.A.** |
| `gemini_model` | `Option<String>` | Modelo seleccionado de **API I.A.** (ej. `gemini-3.8-flash`) |
| `dollar_cache` | `Option<Value>` | Caché de cotización USD |
| `broker_agency` | `Option<String>` | Nombre de la inmobiliaria (NO usar como nombre de perfil al restaurar backup) |
| `broker_credential` | `Option<String>` | Corredor y matrícula |
| `agency_code_prefix` | `Option<String>` | Prefijo de código de propiedades |
| `pdf_include_broker` | `Option<bool>` | Incluir datos de corredor en PDFs |
| `external_crms` | `Option<Vec<ExternalCrmProfile>>` | Lista de CRMs externos guardados |
| `active_profile_id` | `Option<String>` | ID del perfil activo |
| `remember_last_profile` | `Option<bool>` | Recordar último perfil al abrir |
| `profile_auto_lock_minutes` | `Option<u32>` | Minutos de inactividad para auto-bloqueo |
| `p2p_device_name` / `p2p_secret_hex` / `p2p_paired_peers` / `p2p_auto_sync` | varios | Sincronización P2P local (secretos excluidos de backups) |
| `backup_encrypt_default` / `vault_key_salt_hex` / `vault_key_check_hash` | varios | Cifrado local `HENC1` (hashes excluidos de backups) |

---

## 3. Campos Canónicos de Entidades Principales

- **Propiedad (`state.properties[]`):** `id`, `code`, `folderName`, `propertyType`, `operationType`, `url`, `agent`, `price`, `priceUsd`, `priceArs`, `expensesAmount`, `expensesCurrency`, `address`, `betweenStreets`, `neighborhood`, `location`, `surfaces`, `features`, `services`, `description`, `postText`, `valuationNotes`, `tracking` (`visitPeriods`, `channels`, `monthly`, `marketStatus`, `signPlaced`, `owner`), `docsChecklist`, `photos[]` (`file`, `category`, `mediaType: "image" | "pdf"`, `originalName`, `included`, `isCover`), `photoCategories[]`, `mpStatus`, `mpTitle`, `mpDate`, `externalCrmUrl`, `externalCrmCode`.
- **Cliente (`state.clients[]`):** `id`, `name`, `rating` (`A|B|C`), `type`, `roles[]`, `phone`, `email`, `location`, `profession`, `relationship`, `linkedProperties`, `notes`.
- **Consulta (`state.inquiries[]`):** `id`, `name`, `searchTitle`, `date`, `phone`, `channel` (`ZonaProp`, `ArgenProp`, `MercadoLibre`, `Cartel`, `WhatsApp`, etc.), `businessType`, `tag`, `loyalty`, `currency`, `budget`, `propertyCode`, `propertyCodes[]`, `clientIds[]`, `notes`.
