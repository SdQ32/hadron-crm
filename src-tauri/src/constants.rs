//! Constantes globales del núcleo HADRON CRM.
//!
//! Centraliza versiones, umbrales de procesamiento de imágenes, límites de logs
//! y convenciones de carpetas para evitar "números mágicos" dispersos en el código.

/// Versión actual del aplicativo (SemVer + canal nightly cuando aplica).
pub const APP_VERSION: &str = "1.2.0-nightly.12";

/// Versión del esquema SQLite / JSON para migraciones aditivas reversibles.
pub const SCHEMA_VERSION: i32 = 2;

/// Identificador del formato de respaldo integral (JSON + SQLite snapshot + fotos + Excel + SHA-256).
pub const BACKUP_FORMAT_VERSION: &str = "hadron_full_state_v4";

/// URL base opcional para armado de enlaces de propiedades (vacía por defecto en build público).
pub const DEFAULT_BASE_URL: &str = "";

/// Colecciones CRM persistidas en la tabla `crm_collections` de SQLite.
pub const DEFAULT_CRM_KEYS: [&str; 7] = [
    "clients",
    "inquiries",
    "weekly_activity",
    "sold_records",
    "speech_templates",
    "tasks",
    "business_goals",
];

/// Subcarpetas estándar creadas dentro del workspace del usuario.
pub const WORKSPACE_SUBDIRS: [&str; 4] = [
    "propiedades",
    "exportaciones",
    "backups_manuales",
    "logs",
];

/// Carpeta de archivo frío reversible utilizada por el optimizador de espacio.
pub const COLD_ARCHIVE_DIR: &str = "archivo_frio";

/// Cantidad máxima de snapshots automáticos (`_pre_upgrade_*` / `_pre_restore_*`) conservados.
pub const MAX_AUTO_SNAPSHOTS_KEPT: usize = 10;

/// Cantidad máxima de respaldos JSON sueltos en `backups_db/` antes de comprimir los más antiguos.
pub const MAX_DB_JSON_BACKUPS_KEPT: usize = 5;

/// Límites del visor de logs (`cmd_get_logs`).
pub const DEFAULT_LOG_LIMIT: usize = 200;
pub const MIN_LOG_LIMIT: usize = 10;
pub const MAX_LOG_LIMIT: usize = 1000;

/// Umbrales de filtrado y análisis de imágenes de propiedades.
pub const IMG_MIN_WIDTH_PX: u32 = 220;
pub const IMG_MIN_HEIGHT_PX: u32 = 140;
pub const IMG_LOGO_MIN_WIDTH_PX: u32 = 90;
pub const IMG_LOGO_MIN_HEIGHT_PX: u32 = 75;
pub const IMG_LOGO_MIN_AREA_PX: f64 = 8500.0;
pub const IMG_MAX_ASPECT_RATIO: f64 = 4.2;
pub const IMG_MIN_PHOTOS_TARGET: usize = 8;
pub const IMG_STATS_THUMB_SIZE: u32 = 32;

/// Umbrales de detección anti-fantasma y aceleración de actualizaciones.
pub const TEXT_NON_PROP_SAMPLE_CHARS: usize = 6000;
pub const TEXT_MIN_REAL_ESTATE_SIGNALS: usize = 2;
pub const LEGACY_SKIP_MIN_PHOTOS: usize = 3;
