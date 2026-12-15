# Esquema de Datos y Reglas de Migración (`SCHEMA_VERSION = 2`)

HADRON almacena sus datos estructurados en `<workspace>/cartera.db` (SQLite 3 en modo `WAL`, `synchronous = NORMAL`, `foreign_keys = ON`, `busy_timeout = 5000`), las notas en `<workspace>/notas/` y las fotografías organizadas físicamente por categoría en `<workspace>/propiedades/<folderName>/fotos/<categoría>/` (`general/` por defecto y `descartadas/` para las descartadas).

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
1. `clients` — Cartera de clientes compradores/propietarios (A/B/C).
2. `inquiries` — Consultas, búsquedas y cruces automáticos con propiedades.
3. `weekly_activity` — Acciones registradas en la Agenda Semanal (incluye multiplicador de cantidad y vinculaciones).
4. `sold_records` — Operaciones cerradas (*Vendido Acumulado*).
5. `speech_templates` — Plantillas de mensajería y correos por categoría.
6. `tasks` — Tareas, eventos recurrentes y recordatorios con vencimiento.
7. `business_goals` — Metas comerciales y barras de progreso.

## 2. Configuración local (`hadron_config.json`)

Guardada en el directorio de configuración del sistema operativo (`app_config_dir()`). Contiene `workspace_dir`, `autosave_seconds`, `first_run_configured`, `base_url`, `gemini_api_key`, `gemini_model`, `dollar_cache`, `broker_agency`, `broker_credential`, `profile_configured` y preferencias de la interfaz.

> **Regla de privacidad:** El repositorio público **nunca** incluye datos reales de inmobiliarias, matrículas, teléfonos, rutas personales ni claves API. Los datos empresariales se persisten únicamente en `hadron_config.json` y se viajan dentro del backup `.ZIP` del usuario.

## 3. Reglas obligatorias de evolución (`nightly` → `stable`)

1. **Solo cambios aditivos:** todo campo nuevo en Rust debe usar `#[serde(default)]` / `Option<T>` y fallback seguro en JS para abrir bases y backups antiguos sin errores.
2. **Nunca eliminar ni renombrar claves existentes sin migrador:** si cambia un formato, registrar la transformación en `migrate_backup_payload()` (`src-tauri/src/storage.rs`) e incrementar `SCHEMA_VERSION`.
3. **Respaldo incluido desde el día 1:** cualquier nueva colección o subcarpeta introducida en `nightly` debe agregarse inmediatamente a `create_manual_backup_zip_with_bytes` y `restore_manual_backup_bytes` (`src-tauri/src/backups.rs`).
