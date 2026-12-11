# AGENTS.md — Guía Contextual y Contratos de Ingeniería para HADRON CRM

> Este archivo orienta a asistentes de IA y desarrolladores sobre la arquitectura, invariantes críticas y auditorías obligatorias de **HADRON CRM** (local-first, Tauri 2.0 + Rust + SQLite WAL + Vanilla HTML/CSS/JS, GNU GPL v3.0).

## 1. Orientación del Repositorio
- `src-tauri/src/`: Backend nativo Rust.
  - `constants.rs`: Fuente única de verdad de `APP_VERSION` y nombres de canales (estable vs nightly).
  - `storage.rs`: `HadronConfig`, `WorkspaceStorage` (candado de setup inicial) y SQLite WAL.
  - `backups.rs`: Creación/restauración de backups `.zip` completos y selectivos (con backup preventivo + integridad SQLite).
  - `parser_media.rs` y `text_cleaners.rs`: Ingesta web/PDF/HTML, limpieza de servicios, precios, tipología y texto de publicación.
  - `commands.rs`: Comandos IPC (`#[tauri::command]`) consumidos por el frontend.
- `src-web/`: Frontend Vanilla HTML/CSS/JS (`index.html`, `js/hadron_*.js`, `data/es_ar_dict.txt`).
  - `js/hadron_api_bridge.js`: Único puente entre `fetch('/api/...')` y `window.__TAURI__.core.invoke(...)`.
- `scripts/audit_hadron.py`: Auditor estático automático de 5 anillos (sin dependencias externas).
- Documentación profunda: ver `docs/ARCHITECTURE.md`, `docs/DATA_SCHEMA.md`, `docs/BACKUP_POLICY.md` y `docs/IPC_CONTRACTS.md`.

## 2. Invariantes Críticas (NO ROMPER)
1. **SemVer estricto y avance por letra en correcciones:** Siempre que se corrija un error o log de compilación, avanzar la versión sumando la siguiente letra al final (ej. `1.3.4` → `1.3.4a` → `1.3.4b`). Ese sufijo visible va en `constants.rs` (`APP_VERSION`), título de ventana, `index.html`, `README.md` y `CHANGELOG.md`, mientras `src-tauri/Cargo.toml` y `src-tauri/tauri.conf.json` (`version`) mantienen formato SemVer estricto (`MAJOR.MINOR.PATCH`, ej. `1.3.4`).
2. **Candado de Workspace:** `WorkspaceStorage::for_app` nunca debe crear carpetas ni SQLite mientras `needs_setup == true`.
3. **Integridad de Backups y Datos:**
   - Todo campo agregado a `HadronConfig` en `storage.rs` DEBE agregarse a todos los inicializadores `HadronConfig { ... }` en `backups.rs` y a las respuestas de `commands.rs`.
   - Toda restauración destructiva debe generar backup preventivo y validar `PRAGMA integrity_check`.
   - Tras restaurar backups en frontend, recargar siempre TODAS las colecciones (`properties`, `clients`, `inquiries`, `weekly_activity`, `sold_records`, `tasks`, `calendar_events`, `goals`, `speeches` y `HadronNotes`).
4. **Higiene de Privacidad (Repositorio Público):** Jamás hardcodear nombres reales de inmobiliarias, personas, teléfonos, emails ni API keys. Todo dato de marca va por configuración en Opciones (ej. `agency_code_prefix`, `broker_agency`).

## 3. Reglas Prácticas (Do / Don't)
### Do
- Vincular `String` propios en variables (`let raw = s("...");`) antes de hacer `.split(...)` o `.lines()` hacia `Vec<&str>` (evita `error[E0716]`).
- Usar `OnceLock<Regex>` para patrones dinámicos con `format!`; reservar `cached_regex` solo para `&'static str`.
- Pasar referencias `&re` cuando una closure recibe `&regex::Regex`.
- Usar encadenamiento opcional (`document.getElementById('id')?.addEventListener(...)`) al eliminar o modificar controles del DOM.
- Trabajar en pasos pequeños y ejecutar `python3 scripts/audit_hadron.py` al cerrar cada paso.

### Don't
- No escribir literales de carácter `'\n'` desde scripts sin doble escape (`'\\n'`).
- No dejar imports sin usar ni bloques muertos (`if (false)`).
- No eliminar elementos HTML sin auditar todas sus referencias en `src-web/js/*.js`.
- No empaquetar `target/`, `.git/` ni `node_modules/` en entregables.

## 4. Comandos de Verificación Obligatorios (Auditoría de 5 Anillos)
Antes de cualquier commit, push o entrega de ZIP, ejecutar en este orden:
```bash
# Anillos 1 a 5: sintaxis JS, patrones Rust, contratos Struct/IPC/DOM, backups y privacidad
python3 scripts/audit_hadron.py

# Cuando Rust/Cargo esté disponible (entorno local o GitHub Actions):
cd src-tauri && cargo check && cargo test --lib
```
