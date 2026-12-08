# Esquema de Datos y Reglas de Migración (`SCHEMA_VERSION = 2`)

HADRON almacena todos los datos estructurados en `<workspace>/cartera.db` (SQLite 3 en modo `WAL`, `synchronous = NORMAL`, `foreign_keys = ON`) y los archivos fotográficos en `<workspace>/propiedades/<folderName>/fotos/`.

## 1. Tablas SQLite (`cartera.db`)

```sql
CREATE TABLE IF NOT EXISTS properties (
    code TEXT PRIMARY KEY,
    id TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS crm_collections (
    key TEXT PRIMARY KEY,
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entity_links (
    id TEXT PRIMARY KEY,
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    relation TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
```

### Claves de `crm_collections` (`DEFAULT_CRM_KEYS`)
1. `clients` — Cartera de clientes compradores/propietarios.
2. `inquiries` — Consultas y matching con propiedades.
3. `weekly_activity` — Acciones registradas en la Agenda Semanal.
4. `sold_records` — Operaciones cerradas (*Vendido Acumulado*).
5. `speech_templates` — Plantillas de mensajería y correos al corredor.
6. `tasks` — Tareas y recordatorios con vencimiento.
7. `business_goals` — Metas comerciales y barras de progreso.

## 2. Configuración local (`hadron_config.json`)

Guardada en el directorio de configuración del sistema operativo (`app_config_dir()`). Contiene `workspace_dir`, `autosave_seconds`, `first_run_configured`, `base_url`, `gemini_api_key`, `gemini_model`, `dollar_cache`, `broker_agency`, `broker_credential` y `profile_configured`.

> **Regla de privacidad:** El repositorio público **nunca** incluye datos reales de inmobiliarias, matrículas, teléfonos ni claves API.

## 3. Reglas obligatorias de evolución (`nightly` → `stable`)

1. **Solo cambios aditivos:** Toda nueva propiedad o campo CRM agregado en `nightly` debe ser opcional (`Option<T>` en Rust / fallback seguro en JS) para que bases creadas en versiones anteriores abran sin errores.
2. **Nunca eliminar ni renombrar claves existentes sin migrador:** Si cambia un formato, registrar la transformación en `migrate_backup_payload()` (`src-tauri/src/storage.rs`) e incrementar `SCHEMA_VERSION`.
3. **Respaldo incluido desde el día 1:** Cualquier nueva colección o carpeta de archivos introducida en `nightly` debe incluirse inmediatamente en `create_manual_backup_zip_with_bytes` y `restore_manual_backup_bytes` (`src-tauri/src/backups.rs`).
