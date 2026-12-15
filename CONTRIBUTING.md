# Contribuir a HADRON CRM

¡Gracias por colaborar con **HADRON CRM**! Este proyecto es software libre bajo licencia **GNU General Public License v3.0 (`GPL-3.0-only`)**, diseñado como CRM inmobiliario *local-first* multiplataforma (**Tauri 2.0 + Rust + SQLite WAL + HTML/CSS/JS Vanilla**).

## Requisitos de entorno

- **Rust** (canal estable) + **Cargo**
- **Tauri CLI v2** (`cargo install tauri-cli`)
- **Python 3.10+** (para ejecutar la auditoría automatizada de 5 anillos `scripts/audit_hadron.py`)
- **Node.js 18+** (para validación rápida `node --check` sobre módulos JS)
- **Para compilar Android (`v1.5.0+`):** Android SDK, NDK, Java 17 y targets Rust `aarch64-linux-android` / `armv7-linux-androideabi`.

## Flujo de contribución (Fork & Pull Request)

1. Creá un fork del repositorio y trabajá sobre una rama descriptiva (`fix/...`, `feat/...`, `docs/...`) a partir de `nightly` (o `main` para hotfixes).
2. Leé `AGENTS.md` y la carpeta `docs/` antes de modificar el esquema SQLite, los backups o los contratos IPC.
3. Mantené commits atómicos siguiendo [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`).
4. Antes de abrir el Pull Request, ejecutá obligatoriamente:
   ```bash
   for f in src-web/js/*.js; do node --check "$f"; done
   python3 scripts/audit_hadron.py
   cd src-tauri && cargo check && cargo test --lib
   ```
   La auditoría debe aprobar con **`5/5 anillos limpios, 0 advertencia(s)`**.

## Estándares obligatorios del proyecto

- **Privacidad y limpieza:** nunca subas datos reales de clientes, direcciones privadas, matrículas, API keys, rutas personales ni carpetas `target/` o `GestionInmobiliaria_Datos/`.
- **Retrocompatibilidad de backups:** todo campo nuevo en Rust debe usar `#[serde(default)]` y tener valor por defecto seguro en JS.
- **Título de ventana estático:** `src-tauri/tauri.conf.json` debe conservar siempre `"title": "HADRON — CRM Inmobiliario Local"`.
- **Versionado SemVer sincronizado:** mantener alineados `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/constants.rs` y `#appVersionBadge` en `src-web/index.html`.
  - Tags `-nightly.N` (ej. `v1.5.0-nightly.2`) compilan **Windows (`.exe`) y Android (`.apk`)** en GitHub Actions como *Pre-release*.
  - Tags estables (`v1.5.0`) compilan **Windows, Android, macOS y Linux**.
- **Dual Viewport (Desktop `>= 1024px` y Mobile `< 1024px`):** no depender únicamente de `:hover` o atajos de teclado para acciones esenciales; respetar áreas táctiles mínimas de `48x48px`, `env(safe-area-inset-bottom)` y fechas locales (`localIsoDate()`).

## Reporte de errores y propuestas

Al abrir un Issue, incluí:
- Versión exacta de HADRON (visible en el HUD inferior izquierdo o en **Opciones**).
- Plataforma y resolución (Windows, Android, macOS o Linux).
- Pasos exactos para reproducir el problema y, si aplica, el archivo `.txt` exportado desde el visor de **Logs diagnósticos**.

## Licencia de las contribuciones

Al enviar un Pull Request, aceptás que tu contribución se distribuya bajo la licencia **GNU GPL v3.0** del proyecto. Para vulnerabilidades de seguridad, consultá [SECURITY.md](SECURITY.md) en lugar de abrir un Issue público.
