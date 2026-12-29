//! Constantes globales del núcleo HADRON CRM.
//!
//! Centraliza versiones, umbrales de procesamiento de imágenes, límites de logs
//! y convenciones de carpetas para evitar "números mágicos" dispersos en el código.

/// Versión actual del aplicativo (SemVer + canal nightly cuando aplica).
pub const APP_VERSION: &str = "1.6.2-nightly.10";

/// Devuelve `true` cuando la compilación corresponde al canal Nightly (`-nightly`).
pub fn is_nightly_build() -> bool {
    APP_VERSION.contains("-nightly")
}

/// Carpeta de datos sugerida por defecto para instalaciones estables.
pub const DEFAULT_WORKSPACE_DIR_STABLE: &str = "GestionInmobiliaria_Datos";

/// Carpeta de datos sugerida por defecto para compilaciones Nightly (aislada de Stable).
pub const DEFAULT_WORKSPACE_DIR_NIGHTLY: &str = "GestionInmobiliaria_Datos_nightly";

/// Archivo de configuración para instalaciones estables.
pub const CONFIG_FILE_STABLE: &str = "hadron_config.json";

/// Archivo de configuración aislado para compilaciones Nightly.
pub const CONFIG_FILE_NIGHTLY: &str = "hadron_config_nightly.json";

/// Puntero de ruta de workspace para instalaciones estables.
pub const WORKSPACE_POINTER_STABLE: &str = "workspace_path.txt";

/// Puntero de ruta de workspace aislado para compilaciones Nightly.
pub const WORKSPACE_POINTER_NIGHTLY: &str = "workspace_path_nightly.txt";

/// Registro histórico de todas las carpetas de datos creadas/usadas en Stable (para desinstalación limpia).
pub const KNOWN_WORKSPACES_STABLE: &str = "known_workspaces.txt";

/// Registro histórico de todas las carpetas de datos creadas/usadas en Nightly (para desinstalación limpia).
pub const KNOWN_WORKSPACES_NIGHTLY: &str = "known_workspaces_nightly.txt";

/// Nombre efectivo de la carpeta de datos por defecto según el canal (Stable vs Nightly).
pub fn default_workspace_folder_name() -> &'static str {
    if is_nightly_build() {
        DEFAULT_WORKSPACE_DIR_NIGHTLY
    } else {
        DEFAULT_WORKSPACE_DIR_STABLE
    }
}

/// Nombre efectivo del archivo de configuración según el canal (Stable vs Nightly).
pub fn config_file_name() -> &'static str {
    if is_nightly_build() {
        CONFIG_FILE_NIGHTLY
    } else {
        CONFIG_FILE_STABLE
    }
}

/// Nombre efectivo del archivo puntero de workspace según el canal (Stable vs Nightly).
pub fn workspace_pointer_file_name() -> &'static str {
    if is_nightly_build() {
        WORKSPACE_POINTER_NIGHTLY
    } else {
        WORKSPACE_POINTER_STABLE
    }
}

/// Nombre efectivo del registro de carpetas conocidas según el canal (Stable vs Nightly).
pub fn known_workspaces_file_name() -> &'static str {
    if is_nightly_build() {
        KNOWN_WORKSPACES_NIGHTLY
    } else {
        KNOWN_WORKSPACES_STABLE
    }
}

/// Versión del esquema SQLite / JSON para migraciones aditivas reversibles.
pub const SCHEMA_VERSION: i32 = 2;

/// Identificador del formato de respaldo integral (JSON + SQLite snapshot + fotos + Excel + SHA-256).
pub const BACKUP_FORMAT_VERSION: &str = "hadron_full_state_v4";

/// URL base opcional para armado de enlaces de propiedades (vacía por defecto en build público).
pub const DEFAULT_BASE_URL: &str = "";

/// Colecciones CRM persistidas en la tabla `crm_collections` de SQLite.
pub const DEFAULT_CRM_KEYS: [&str; 9] = [
    "clients",
    "inquiries",
    "weekly_activity",
    "sold_records",
    "speech_templates",
    "tasks",
    "business_goals",
    "spell_custom_dict",
    "tombstones",
];

/// Subcarpetas estándar creadas dentro del workspace del usuario.
pub const WORKSPACE_SUBDIRS: [&str; 5] = [
    "propiedades",
    "exportaciones",
    "backups_manuales",
    "logs",
    "notas",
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
