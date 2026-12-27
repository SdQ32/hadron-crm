# SPEC_05 — HADRON v1.6.2-nightly.6: Overhaul de Captura Web, Cola de Descarga y Correcciones Críticas

## 1. Objetivo
Cerrar los bloqueantes previos a **v1.6.2 estable** con foco en precisión de datos inmobiliarios (rellenar todos los formularios de propiedad con información verídica y veraz, marcando con `??` cualquier medida inferida con ambigüedad), visibilidad en vivo de la cola de descarga web, y corrección definitiva del desinstalador, enlaces de consultas en Notas y ventana de CRM externo.

## 2. Alcance y Diagnóstico de Causa Raíz

### 2.1 Desinstalador Windows (`src-tauri/windows/hooks.nsh`, `src-tauri/src/storage.rs`, `src-tauri/src/constants.rs`)
- **Causa raíz:** `hooks.nsh` ejecutaba `StrCpy $R0 $R0 -2` sobre `workspace_path.txt` (que Rust guarda sin `\r\n`), amputando los últimos 2 caracteres de la ruta personalizada. Además no llevaba registro de múltiples carpetas de datos creadas por el usuario.
- **Reforma:**
  - Registrar cada carpeta de datos usada/creada (deduplicada, una por línea con `\r\n`) en `known_workspaces.txt` / `known_workspaces_nightly.txt` dentro de `%APPDATA%\org.hadron.crm\`.
  - Implementar en NSIS un trim real de `\r` y `\n` al final de cada línea y recorrer tanto `workspace_path*.txt` como `known_workspaces*.txt`, validando rutas no vacías y no raíz (`C:\`) antes de ejecutar eliminación Parcial o Total.

### 2.2 Clic en consulta desde Notas (`src-web/js/features/notes/notes_md.js`)
- **Causa raíz:** `openEntityLink('inquiry', id)` invocaba `window.HadronV5.openInquiryModal(id)` (editor flotante) en vez de abrir la ficha en el espacio de Consultas.
- **Reforma:** Cambiar a pestaña `crm` → `consultas` y abrir la ficha con `window.HadronInquiriesWorkspace.openInquiryTab(id, true)` (manteniendo fallback si el módulo no estuviera cargado).

### 2.3 Ventana de CRM Externo en negro (`src-tauri/src/external_crm.rs`)
- **Causa raíz:** El script inyectado en `document_start` llamaba inmediatamente a `pushStateToRust()` haciendo `location.href = 'https://hadron-crm-sync.local/state?s=...'`. En WebView2, reasignar `location.href` durante `document_start` aborta la carga del documento remoto, y al cancelar `on_navigation` devolviendo `false`, la ventana queda en negro de forma permanente.
- **Reforma:**
  - Eliminar por completo `SYNC_SENTINEL_HOST` y cualquier escritura a `location.href` para sincronizar pestañas.
  - Sincronizar el estado de pestañas hacia Rust sin tocar navegación mediante `on_document_title_changed` con un prefijo interno invisible (`__HADRON_TABS_SYNC__:`) que se restaura en el mismo tick y nunca altera el título nativo de la ventana ni dispara recargas.
  - Mantener `on_navigation` únicamente para `CLOSE_SENTINEL_HOST` al presionar explícitamente "Apagar CRM Externo".

### 2.4 Overhaul del Capturador Web y Motor de Extracción (`web_scraper.rs`, `text_cleaners.rs`, `parser_media.rs`)
- **Descripción completa y transmisión a `postText`:**
  - Preservar saltos de línea reales en la descripción (`cleanMultilineText`) en todos los portales (ZonaProp, ArgenProp, MercadoLibre, Propia, Adinco y genéricos), buscando también en `__NEXT_DATA__`, `__PRELOADED_STATE__` y JSON-LD.
  - Reformar `sanitize_property_description`: cuando aparece un marcador legal o matrícula de corredor en una línea, recortar solo desde el marcador en adelante (sin descartar el párrafo previo) y quitar falsos cortes como `"superficie total:"` o `"estado de la propiedad:"`.
  - Reconstruir `postText = build_post_text(obj)` al final de `ingest_scraped_property` luego de consolidar todos los campos de alta confianza.
- **Extracción universal NO hardcodeada de características, superficies y medidas lineales:**
  - Recolectar de forma genérica todos los pares `Clave: Valor` (tablas `tr/th/td`, listas `dl/dt/dd`, `li`, grillas label/value, secciones de características/detalles/especificaciones y `__NEXT_DATA__` profundo), excluyendo secciones de recomendados/similares.
  - Reconocer y normalizar medidas lineales (`Frente`, `Fondo`, `Ancho`, `Largo`, `Medidas del terreno`, `X x Y m`) y superficies (`Total`, `Cubierta`, `Semicubierta`, `Descubierta`, `Terreno/Lote`).
  - **Detección desde descripción con advertencia `??`:** si en la descripción aparecen menciones numéricas de superficie (ej. `300 m²` / `300m2`) o medidas lineales (`10 x 30 m`) que no están cubiertas explícitamente en los datos estructurados o resultan ambiguas respecto a si son total/cubierta/terreno, agregarlas al campo de superficies con la marca `??` para revisión del usuario.
- **Acepta permuta (`acceptsSwap`):** ampliar `detect_accepts_swap` con frases reales del mercado argentino (`recibe menor`, `parte de pago`, `toma vehículo/auto`, `evalúa/escucha permuta`, `canje`, pares `Permuta: Sí`), respetando siempre negaciones explícitas (`No acepta permuta`, `Permuta: No`).
- **Barrios (`neighborhood`):** extracción estructural genérica desde pares `Barrio:`/`Zona:`, `__NEXT_DATA__`, JSON-LD, breadcrumbs y segmentos intermedios de ubicación (`Calle 123, Barrio, Ciudad, Provincia`), menciones `Barrio <Nombre>` / `B° <Nombre>` y catálogo ampliado de Rosario y Gran Rosario.

### 2.5 Cola de Descarga Web Visible (`web_scraper.rs`, `src-web/js/features/scraper/scraper_queue.js`)
- Rastrear en Rust el estado de descarga de fotos por cada propiedad capturada (`photos_status`: `pending` / `downloading` / `done` / `error`, `photos_downloaded`, `photos_total`), emitiendo `hadron:scraper-queue-updated` en cada avance y al finalizar.
- Mostrar en el frontend un panel flotante colapsable de **Cola de Descarga Web** (esquina inferior derecha) con barra de progreso, estado por propiedad y acceso directo a la ficha apenas termina de cargarse.

## 3. Verificación
- CI en GitHub Actions: `cargo check`, `cargo test --lib` (incluyendo nuevos tests unitarios de superficies/largo-ancho/`??`, descripción completa→`postText`, permuta y barrios), `node --check` recursivo y `scripts/audit_hadron.py` (6/6 anillos limpios).
