# Contribuir a HADRON CRM

¡Gracias por colaborar con **HADRON CRM**! Este proyecto es software libre bajo licencia **GNU GPL v3.0**, diseñado como CRM inmobiliario local-first (Tauri 2.0 + Rust + SQLite WAL + HTML/CSS/JS Vanilla).

## Requisitos de Entorno

- **Rust** (estable) + **Cargo**
- **Tauri CLI v2** (`cargo install tauri-cli`)
- **Python 3.10+** (para ejecutar la auditoría de 5 anillos `scripts/audit_hadron.py`)
- **Node.js 18+** (opcional para `node --check` sobre módulos JS)
- Para compilar **Android (v1.5.0+)**: Android SDK, NDK y `rustup target add aarch64-linux-android armv7-linux-androideabi`.

## Convenciones de Código y Pull Requests

1. **Auditoría obligatoria antes de cada PR o commit:**
   ```bash
   python3 scripts/audit_hadron.py
   ```
   El resultado debe ser `APROBADO (5/5 anillos limpios, 0 advertencia(s))`.
2. **Privacidad y limpieza:** Nunca subas datos reales de clientes, direcciones privadas, API keys de Gemini, matrículas personales ni carpetas `target/` o `GestionInmobiliaria_Datos/`.
3. **Versionado SemVer:**
   - Para pruebas en Windows antes de una release oficial, usar sufijos `-nightly.N` (ej. `1.5.0-nightly.1`).
   - Para releases oficiales multiplataforma, usar versión limpia (`1.4.0`, `1.5.0`).
   - Mantener sincronizados `Cargo.toml`, `tauri.conf.json`, `constants.rs` e `index.html`.
4. **Módulos JS:** Todo nuevo archivo en `src-web/js/` debe incluirse en `src-web/index.html` usando ruta relativa `./js/<archivo>.js` y mantener sintaxis compatible sin paso de compilación obligatorio.
5. **Compatibilidad Desktop y Mobile (rumbo a v1.5.0):**
   - No depender exclusivamente de `:hover` para acciones críticas (siempre ofrecer alternativa de toque/tap).
   - Respetar áreas táctiles mínimas de `44x44px` en controles móviles y usar `localIsoDate()` para fechas en zona horaria local.

## Reporte de Bugs y Propuestas

Al abrir un Issue, indicá:
- Versión exacta de HADRON (visible en el HUD inferior izquierdo).
- Sistema operativo (Windows, Linux, macOS o Android) y resolución aproximada de pantalla.
- Pasos para reproducirlo y, si es posible, captura o log diagnóstico exportado desde **Opciones**.
