# Política de Backups, Integridad y Recuperación Ante Fallos

HADRON opera con información comercial sensible en entorno **local-first**. El diseño de respaldo garantiza **cero pérdida de datos** ante cortes de energía, errores de software, borrado accidental de la carpeta de datos o migración entre dispositivos (Windows, Android, macOS y Linux).

## 1. Formato del Backup Integral (`hadron_full_state_v4`)

Cada archivo `HADRON_Backup_<FECHA>.zip` contiene:
```text
HADRON_Backup_YYYYMMDD_HHMMSS/
├── datos_sistema/
│   ├── manifest.json          # Versión, conteos reales de propiedades/fotos activas y SHA-256
│   ├── database.json          # Base completa portable (propiedades + colecciones CRM)
│   ├── cartera_snapshot.db    # Snapshot binario consistente SQLite (VACUUM INTO)
│   └── hadron_config.json     # Preferencias, Gemini, datos de inmobiliaria y matrícula
├── notas/                     # Notas Markdown (.md) y categorías personalizadas
├── propiedades/
│   └── <folderName>/fotos/    # Fotos organizadas en subcarpetas (<categoría>/ y descartadas/)
├── exportaciones_excel/       # 6 planillas Excel legibles sin HADRON
│   ├── CARTERA_EJECUTIVA.xlsx
│   ├── CLIENTES.xlsx
│   ├── CONSULTAS.xlsx
│   ├── AGENDA_SEMANAL.xlsx
│   ├── VENDIDO_GRAFICAS.xlsx
│   └── CALENDARIO.xlsx
└── LEEME_RESUMEN_CARTERA.txt
```

## 2. Garantías de Integridad

1. **Escritura atómica (`atomic_write_bytes`):** todo archivo crítico se escribe en un temporal `.tmp.<pid>`, se sincroniza a disco (`sync_all()`) y se renombra atómicamente. Nunca queda un backup truncado.
2. **Verificación criptográfica `SHA-256`:** antes de restaurar, `restore_manual_backup_bytes` calcula el `SHA-256` real de `database.json` y lo compara contra `manifest.json`. Si difiere, **aborta inmediatamente** sin tocar la base activa.
3. **Conteo exacto y limpieza física:** al eliminar una propiedad se elimina también su carpeta física (`cmd_delete_property_folders`), evitando carpetas huérfanas y conteos inflados al exportar o restaurar.
4. **Snapshot automático previo a restaurar y previo a actualizar (`Pre-Upgrade Snapshot`):**
   - Antes de restaurar un backup manual se guarda automáticamente `_pre_restore_auto_<FECHA>.json`.
   - Al iniciar una versión nueva (`app_meta.last_app_version != APP_VERSION`), se genera automáticamente `_pre_upgrade_from_<OLD>_<FECHA>.db` (`VACUUM INTO`) y `.json`, rotando los últimos 10 snapshots.
5. **Recuperación selectiva:** permite restaurar módulos específicos (Propiedades, Clientes, Consultas, Agenda, Notas, etc.) desde un `.ZIP` sin sobrescribir el resto de la cartera.
6. **Portabilidad Desktop ↔ Android:** al restaurar `hadron_config.json`, HADRON preserva el `workspace_dir` válido del dispositivo destino para no romper rutas entre Windows y Android, y conserva los datos de inmobiliaria/matrícula dentro del backup sin hardcodearlos en el binario.

## 3. Pruebas Automatizadas en CI

Cada push a `nightly` o `main` ejecuta `cargo test --lib` en GitHub Actions, incluyendo:
- `test_full_backup_restore_roundtrip_after_total_wipe`: genera cartera + CRM + foto → exporta backup → **borra completamente la carpeta de datos** → restaura en una carpeta nueva → verifica 100% de igualdad.
- `test_restore_rejects_corrupted_sha256`: valida que un backup adulterado o corrupto sea rechazado antes de modificar datos reales.
