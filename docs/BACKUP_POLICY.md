# Política de Backups, Integridad y Recuperación Ante Fallos

HADRON opera con información comercial sensible en entorno local-first. El diseño de respaldo persigue **cero pérdida de datos** ante cortes de energía, errores de software, borrado accidental de la carpeta de datos o migración entre dispositivos (Windows, macOS, Linux y Android).

## 1. Formato del Backup Integral (`hadron_full_state_v4`)

Cada archivo `BACKUP_HADRON_v<VER>_<FECHA>.zip` contiene:
```text
BACKUP_HADRON_vX.Y.Z_YYYYMMDD_HHMMSS/
├── datos_sistema/
│   ├── manifest.json          # Versión, conteos y checksums SHA-256
│   ├── database.json          # Base completa portable (propiedades + 7 colecciones CRM)
│   ├── cartera_snapshot.db    # Snapshot binario consistente SQLite (VACUUM INTO)
│   └── hadron_config.json     # Preferencias, Gemini, perfil/matrícula del corredor
├── propiedades/
│   └── <folderName>/fotos/*   # 100% de las fotografías de la cartera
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

1. **Escritura atómica (`atomic_write_bytes`):** Todo archivo crítico se escribe en un temporal `.tmp.<pid>`, se sincroniza a disco (`sync_all()`) y se renombra atómicamente. Nunca queda un backup truncado.
2. **Verificación criptográfica `SHA-256`:** Antes de restaurar, `restore_manual_backup_bytes` calcula el `SHA-256` real de `database.json` y lo compara con `manifest.json`. Si difiere, **aborta inmediatamente** sin tocar la base activa.
3. **Snapshot automático previo a restaurar y previo a actualizar (`Pre-Upgrade Snapshot`):**
   - Al restaurar un backup manual se guarda automáticamente `_pre_restore_auto_<FECHA>.json`.
   - Al abrir una versión nueva de HADRON (`app_meta.last_app_version != APP_VERSION`), se genera automáticamente `_pre_upgrade_from_<OLD>_<FECHA>.db` (`VACUUM INTO`) y `.json` antes de ejecutar cambios, rotando los últimos 10 snapshots.
4. **Verificación SQLite post-restauración:** Tras restaurar, HADRON ejecuta `PRAGMA quick_check` y devuelve `sqlite_healthy: true`.
5. **Sincronización segura Desktop ↔ Android:** Al restaurar `hadron_config.json`, HADRON conserva el `workspace_dir` válido del dispositivo destino para no romper rutas entre Windows y Android.

## 3. Pruebas Automatizadas en CI

Cada push a `nightly` o `main` ejecuta `cargo test --lib` en GitHub Actions, incluyendo:
- `test_full_backup_restore_roundtrip_after_total_wipe`: crea cartera + CRM + foto -> genera backup -> **borra completamente la carpeta de datos** -> restaura en una carpeta nueva -> verifica 100% de igualdad byte a byte.
- `test_restore_rejects_corrupted_sha256`: valida que un backup adulterado o corrupto sea rechazado antes de modificar datos reales.
