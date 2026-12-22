# HANDOVER — HADRON CRM
- **Fecha:** 2026-12-21
- **Rama:** `nightly` (Base estable cerrada: `v1.5.1`)
- **Versión objetivo:** `v1.6.0-nightly.5`
- **Stack:** Tauri 2.0 | Rust | SQLite WAL | Vanilla JS/CSS | Windows (PowerShell / NSIS) & Android (APK) | GPL-3.0-only
- **Repo local:** `C:\Users\Nahuel\Desktop\proyecto HADRON\HADRON`
- **Compilación / CI:** Sin Node/Python/Cargo locales en Windows; validación y builds (Windows `.exe` + Android `.apk`) vía GitHub Desktop + GitHub Actions.

## 1. Estado de Sprints

### Sprint A (`T-01`–`T-04`) + Sprint B (`T-05`–`T-06`) — Completados y compilados (`v1.6.0-nightly.3`)
- CSP activa, whitelist en `cmd_open_url`, P2P Iroh 2 fases + QR offline, apertura nativa Android, motor PDF 1.4 binario real (2 formatos oficiales), sanitizador PDF (`security.rs`), cifrado `.ZIP` (`HENC1`) y capturador WebView aislado multi-portal (`web_scraper.rs` + `hadron_v160_scraper_queue.js`).

### QA & Rediseño Editorial (`v1.6.0-nightly.5`) — Cerrado en disco, listo para commit/push y CI
- **[x] Capturador de portales (fix deadlock Windows WebView2):** `cmd_scraper_start_queue` y `cmd_scraper_close` migrados a `pub async fn` con `tauri::async_runtime::spawn_blocking` (`commands.rs`), User-Agent de escritorio estándar y manejo limpio de `WindowEvent::CloseRequested` + `Destroyed` (`web_scraper.rs`).
- **[x] Android APK (cámara QR + visor PDF nativo):** Permiso `CAMERA` en `AndroidManifest.xml` con pedido único en primer arranque + `WebChromeClient.onPermissionRequest` en `MainActivity.kt` y chequeo previo desde `hadron_v150_sync_hub.js`; apertura PDF vía staging en `cacheDir/hadron_open/` con `ClipData.newRawUri` y `grantUriPermission` por paquete resolvedor (`.github/workflows/release-multiplatform.yml`).
- **[x] Contraseñas de respaldo `.ZIP`:** Campo compacto (`w-48 sm:w-56`) y modal Cupertino *in-app* (`promptBackupPasswordInApp` en `hadron_api_bridge.js`) reemplazando `window.prompt`.
- **[x] Limpieza de plantillas de usuario:** Eliminada carpeta `plantillas/` de `WORKSPACE_SUBDIRS` y código de lectura de PNG externos en `pdf_export.rs`.
- **[x] Rediseño editorial PDF Comercial (`commercial`):**
  - Paleta sincronizada con el tema activo de la app (`readActivePdfTheme()` → `cmd_export_pdf` → `Palette::from_theme`), encabezados con degradado suave, tarjetas y marcos redondeados.
  - Precio superior auto-escalado (nunca truncado con `"..."`).
  - `Sup. Total` estrictamente en `m²` (sin confundirse con medidas `frente x fondo`), KPIs de Terreno claros (`Servicios` + `Condición`).
  - `Ubicación` muestra dirección real + localidad; `Apto Crédito` deduplicado sin contradicciones.
  - `Servicios` en sección propia con chips redondeados.
  - `Ubicación en Mapa` con captura estática desde `HadronSIG.renderStaticMapDataUrl` (y fallback vectorial con pin + coordenadas WGS84).
  - Descripción comercial con renderizado Markdown (`**negrita**`, `*cursiva*`, encabezados y viñetas).
  - Nota Ley Prov. 13.154 suavizada y natural.
  - Fotos filtradas estrictamente por categoría `"General"` + galería adaptativa (2 columnas para horizontales, 3 columnas para verticales) con marcos redondeados.
- **[x] Rediseño editorial PDF Exposición (`exposure`):**
  - Misma estética redondeada y paleta sincronizada con el tema activo, **cero menciones** a HADRON ni versión en ninguno de los 2 PDFs.
  - Jerarquía clara en *1. Ficha del Inmueble y Comercialización* (tarjetas destacadas de gestión arriba, datos de referencia abajo).
  - *2. Control Cronológico* preservado; *3. Distribución por Canal* con íconos/badges vectoriales y mini barras de participación.
  - Gráficas página 2 con barras de puntas redondeadas, degradados verticales, grillas punteadas suaves y mejor aire visual.

## 2. Invariantes Intocables del Proyecto
- **Título estático:** `"HADRON — CRM Inmobiliario Local"` en `src-tauri/tauri.conf.json`.
- **Desktop (`>= 1024px`) intocable:** todo ajuste móvil encapsulado bajo `html[data-viewport="mobile"]` o `.hadron-mobile`.
- **Aislamiento Stable vs Nightly (`constants.rs`):** `GestionInmobiliaria_Datos` vs `GestionInmobiliaria_Datos_nightly`.
- **Solo 2 PDFs oficiales:** Comercial unificado + Exposición de Seguimiento (sin menciones al nombre del programa ni versión).
- **Retrocompatibilidad:** todo campo nuevo en Rust debe usar `#[serde(default)]`.

## 3. Guardrails de Traspaso
- Nunca subir `.db`, `-wal`, `-shm`, tickets P2P, API keys ni carpetas `GestionInmobiliaria_Datos*`.
- Mantener `.ai/.context_bundle.txt` en `.gitignore`.
