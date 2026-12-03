# HADRON v1.0.0 — CRM Inmobiliario Local-First (Tauri 2.0 + Rust)

Aplicación de gestión inmobiliaria **100% local**, con base de datos **SQLite WAL** y **backups `.ZIP` portables (`schema_version = 2`)** compatibles entre **Windows 11**, **macOS** y **Android** (y retrocompatibles con versiones `v0.6.x`–`v0.9.0`).

## Estructura del proyecto

- `src-web/`: Frontend modular (HTML puro, `css/hadron.css`, 10 módulos JS + puente transparente `hadron_api_bridge.js`).
- `src-tauri/`: Núcleo nativo en Rust + Tauri 2.0 (`storage.rs`, `backups.rs`, `exports.rs`, `commands.rs`, `lib.rs`).
- `.github/workflows/release-multiplatform.yml`: Compilación automática en GitHub Actions para Windows 11 (`.exe`/`.msi`), macOS Universal (`.dmg`) y Android (`.apk`).

## Compilar ejecutables

### Opción 1 — Automática en GitHub Actions (Windows + macOS + Android juntos)
1. Subí este repositorio a GitHub.
2. Entrá a la pestaña **Actions -> Release Multiplataforma HADRON -> Run workflow** (o creá un tag `v1.0.0`).
3. En unos minutos descargás los 3 paquetes listos desde **Artifacts**:
   - `HADRON-windows-latest` (`.exe` / `.msi`)
   - `HADRON-macos-latest` (`.dmg` Universal Intel + Apple Silicon)
   - `HADRON-Android-APK` (`.apk`)

### Opción 2 — Local en tu PC con Windows 11
1. Instalá Rust desde `https://rustup.rs/` (con Visual Studio Build Tools C++).
2. Ejecutá `compilar_local_Windows.bat`.

## Licencia y Marca

- **Código fuente:** Distribuido bajo licencia **GNU General Public License v3.0 (`SPDX-License-Identifier: GPL-3.0-only`)**. Se permite usar, compartir y crear *forks*, con la obligación legal de conservar la autoría original y publicar cualquier derivado bajo la misma licencia abierta.
- **Marca y nombres comerciales:** Los nombres **HADRON**, **EXCELLENCE SERVICIOS INMOBILIARIOS** y la matrícula **MATIAS JESUS RAGUSA CCI MAT1269** son de uso exclusivo de su titular; los *forks* deben utilizar un nombre propio y retirar la matrícula y marca original.
