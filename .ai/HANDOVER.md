# HANDOVER — HADRON CRM
- **Fecha:** 2026-12-21
- **Rama:** `nightly` (Base estable cerrada: `v1.5.1`)
- **Versión objetivo:** `v1.6.0-nightly.1`
- **Stack:** Tauri 2.0 | Rust | SQLite WAL | Vanilla JS/CSS | Windows (PowerShell / NSIS) & Android (APK) | GPL-3.0-only
- **Repo local:** `C:\Users\Nahuel\Desktop\proyecto HADRON\HADRON`
- **Compilación / CI:** Sin Node/Python/Cargo locales en Windows; validación y builds (Windows `.exe` + Android `.apk`) vía GitHub Desktop + GitHub Actions.

## 1. Estado de Sprints

### Sprint A — Cerrado en disco (`T-01` a `T-04`) — Pendiente commit/push y validación en CI
- **[x] T-01 · Saneamiento de versión y seguridad base:** SemVer `v1.6.0-nightly.1` sincronizado en los 5 archivos (`Cargo.toml`, `tauri.conf.json`, `constants.rs`, `src-web/index.html`, `CHANGELOG.md`), lista blanca de esquemas en `cmd_open_url` y CSP activa en `tauri.conf.json`.
- **[x] T-02 · P2P Iroh confiable + QR + Convergencia de estado:** Evento `hadron:p2p-changed` (refresco instantáneo de pares), limpieza de `last_offline_peers` en sync entrante/saliente, protocolo en 2 fases (convergencia inicial + sonda 0 bytes sin cambios) y QR 100 % offline (`hadron_v160_qr.js` + escáner `BarcodeDetector`).
- **[x] T-03 · Apertura nativa Android + Motor PDF binario real (2 formatos) + Plantillas Affinity:**
  - Apertura nativa Android (`ACTION_VIEW` + `FileProvider` `hadron_file_paths.xml` + `HadronAndroidBridge` en `MainActivity.kt` parcheado desde `.github/workflows/release-multiplatform.yml`) para `.xlsx` y `.pdf`, separada de `ACTION_SEND`.
  - Motor PDF 1.4 binario real (`application/pdf`, sin crates nuevos) en `src-tauri/src/pdf_export.rs` + `cmd_export_pdf` para los **2 únicos formatos**:
    1. **PDF Comercial / Compartido (`commercial`):** portada con foto principal, precio, dirección/barrio, **4 KPIs dinámicos según tipología y operación** (sin dormitorios/baños en terrenos/cocheras; sin dormitorios en locales; cochera según tipología/operación; expensas priorizadas en alquiler), ficha técnica, descripción multipágina y galería (6 fotos/pág.).
    2. **PDF Exposición de Seguimiento (`exposure`):** 2 páginas con KPIs, tablas de visitas/canales, gráficos de barras vectoriales nativos y análisis de conversión/tasación.
  - Carpeta `plantillas/` en `WORKSPACE_SUBDIRS` (`brand_theme.json`, `encabezado_ficha.png`, `pie_institucional.png`, `marca_agua.png`, `LEEME_AFFINITY.txt`) para **Affinity (by Canva)**.
  - Eliminación total del viejo exportador `.html` móvil (`/api/mobile/save-doc`, `cmd_save_mobile_document` y bloques `text/html` en `hadron_v8_shared_pdf.js` y `hadron_core_app.js`).
- **[x] T-04 · Seguridad de datos sensibles en Backend:**
  - Nuevo módulo `src-tauri/src/security.rs` (sin crates nuevos) con sanitizador automático de fugas sensibles (teléfonos, WhatsApp, emails, códigos internos, notas privadas, propietario/llaves/comisión/DNI/CUIT y enlaces personales) aplicado a todos los campos del PDF comercial sin ocultar campos en frontend.
  - Cifrado opcional con contraseña para respaldos `.ZIP` portables (`HENC1`: PBKDF2-HMAC-SHA256 100k + ChaCha20 + HMAC-SHA256) en `backups.rs` / `commands.rs` / `hadron_api_bridge.js` / `hadron_v150_sync_hub.js` (`#migBackupPasswordInput` + prompt automático `password_required`), 100 % retrocompatible con `.ZIP` sin clave.
  - Base arquitectónica de protección por clave en backend (`HadronConfig` con campos `#[serde(default)]` excluidos de backups).

### Sprint B — Cerrado en disco (`T-05` + `T-06`) — Pendiente commit/push y validación en CI
- **[x] T-05 · Motor Scraper WebView nativo aislado (`#[cfg(not(android/ios))]` + stub Android):**
  - Nuevo módulo `src-tauri/src/web_scraper.rs` (sin crates nuevos): abre una ventana secundaria aislada (`hadron_scraper`, sin acceso al IPC de `main`) junto a un micro-listener efímero en `127.0.0.1:<puerto>` protegido por `X-Hadron-Nonce` aleatorio por sesión.
  - Nueva función `ingest_scraped_property` en `src-tauri/src/parser_media.rs`: normaliza campos, deduplica por URL/código, descarga/filtra fotos HD (vía `fetch` en WebView + fallback desktop `curl` para CDNs con CORS estricto), guarda directo en SQLite y emite `hadron:scraper-captured`.
  - Nuevos comandos IPC `cmd_scraper_start_queue`, `cmd_scraper_status` y `cmd_scraper_close` en `commands.rs` y `lib.rs`.
- **[x] T-06 · Extractores multi-portal + Barra Shadow DOM + Cola multi-URL 1 a 1:**
  - Extractores dedicados para **ZonaProp, ArgenProp, MercadoLibre y Propia** (con fallback JSON-LD y OpenGraph) inyectados en la ventana aislada.
  - Barra flotante encapsulada en **Shadow DOM** con semáforo en vivo (Dirección, Precio, Fotos, Descripción) y botones **`Re-escanear`**, **`Saltar`** y **`Capturar y Siguiente ▶`** (auto-navega a la siguiente URL y cierra al finalizar).
  - Nuevo panel frontal `src-web/js/hadron_v160_scraper_queue.js` conectado al botón **`Capturar desde Portales (URLs)`** en la pestaña *Subida de Archivos* (`src-web/index.html`, oculto en móvil) y rutas `/api/scraper/*` en `hadron_api_bridge.js`, con detección de portal, aviso de duplicados y recarga en vivo de la cartera sin reiniciar.

## 2. Invariantes Intocables del Proyecto
- **Título estático:** `"HADRON — CRM Inmobiliario Local"` en `src-tauri/tauri.conf.json` (nunca agregar versión ni canal).
- **Desktop (`>= 1024px`) intocable:** todo ajuste móvil va encapsulado bajo `html[data-viewport="mobile"]` o `.hadron-mobile`.
- **Aislamiento Stable vs Nightly (`constants.rs`):** `GestionInmobiliaria_Datos` vs `GestionInmobiliaria_Datos_nightly`.
- **Solo 2 PDFs oficiales:** Comercial unificado (colegas/clientes) + Exposición de Seguimiento (propietarios).
- **Retrocompatibilidad:** todo campo nuevo en Rust debe usar `#[serde(default)]`; validar `PRAGMA integrity_check` y no romper `tombstones` ni `spell_custom_dict`.
- **Depuración continua:** cuando una nueva arquitectura queda validada, eliminar el código viejo sin usar.
- **Estilo de trabajo:** Explicaciones en español argentino claro sin jerga técnica innecesaria y plan **Spec-First** confirmando archivos antes de editar.

## 3. Archivos Clave Tocados en Sprint A (`T-03`/`T-04`) y Sprint B (`T-05`/`T-06`)
- `src-tauri/src/pdf_export.rs` *(nuevo)*
- `src-tauri/src/security.rs` *(nuevo)*
- `src-tauri/src/web_scraper.rs` *(nuevo)*
- `src-tauri/src/parser_media.rs`
- `src-tauri/src/backups.rs`
- `src-tauri/src/commands.rs`
- `src-tauri/src/constants.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/src/storage.rs`
- `src-web/index.html`
- `src-web/js/hadron_api_bridge.js`
- `src-web/js/hadron_v8_shared_pdf.js`
- `src-web/js/hadron_core_app.js`
- `src-web/js/hadron_v150_sync_hub.js`
- `src-web/js/hadron_v160_scraper_queue.js` *(nuevo)*
- `.github/workflows/release-multiplatform.yml`

## 4. Guardrails de Traspaso
- Nunca subir `.db`, `-wal`, `-shm`, tickets P2P, API keys ni carpetas `GestionInmobiliaria_Datos*`.
- Mantener `.ai/.context_bundle.txt` en `.gitignore`.
- Actualizar este archivo antes de rotar de cuenta o agente.
