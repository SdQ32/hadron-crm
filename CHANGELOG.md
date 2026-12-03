# Changelog — HADRON CRM Inmobiliario

## [1.0.1] — 2026-12-02
### Corregido y Mejorado
- **Android (compilación + guardado local + compartir backups):**
  - Se aislaron todas las llamadas de escritorio (`blocking_pick_folder`, `blocking_pick_file`, `open_path`) fuera del target móvil para eliminar el error `E0599` en la compilación `.apk`.
  - `storage.rs` usa `app.path().app_data_dir()` en Android para almacenar `cartera.db` y backups de forma local y segura sin depender de `dirs::document_dir()`.
  - Nuevo flujo de backups por bytes (`cmd_backup_restore_bytes` + `zip_base64` en `cmd_backup_export`): en Android guarda una copia local y abre la ventana nativa para compartir/descargar el `.ZIP` (WhatsApp, Drive, Archivos, correo), y restaura cualquier `.ZIP` desde el selector de archivos sin errores de URI `content://`.
- **Windows / macOS (elección de carpeta de datos):**
  - Persistencia real de `workspace_dir` en `hadron_config.json` (+ `workspace_path.txt`) desde **Opciones** y modal de bienvenida en el primer arranque para elegir dónde guardar los datos.
- **Windows (instalador limpio, sin `.msi`):**
  - Se eliminó el paquete `.msi` del flujo de compilación; Windows ahora genera únicamente el instalador **NSIS (`.exe`)** y el ejecutable portable **`hadron.exe`**.
  - Se agregó `src-tauri/windows/hooks.nsh` (`NSIS_HOOK_POSTUNINSTALL`) para eliminar cachés de WebView2 (`%LOCALAPPDATA%`), configuración (`%APPDATA%`) y claves de registro residuales, preguntando siempre al usuario si desea borrar también su carpeta de datos.

## [1.0.0] — 2026-12-02
- Transición completa a arquitectura multiplataforma **Tauri 2.0 + Rust** (Windows 11, macOS Universal y Android).
