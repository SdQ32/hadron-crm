# HANDOVER TÉCNICO — HADRON CRM `v1.6.1`

**Estado base:** `v1.6.0` estable (Tauri 2.0 · Rust · SQLite WAL · Vanilla JS/CSS · Windows + Android)  
**Fecha de corte:** 2026-12-24  
**Objetivo:** Documento de traspaso listo para investigación, diseño detallado e implementación de los 3 ejes de **`v1.6.1`**:
1. Integración de CRMs inmobiliarios de Argentina (interlazado de workflow).
2. Asistente *Human-in-the-Loop* para Facebook Marketplace en ventana secundaria (sin bloqueos).
3. Saneamiento arquitectónico y escalabilidad del repositorio (`v1.6.1` → `v2.0`).

---

## 0. Invariantes Protegidos (No Romper en `v1.6.1`)
- **Título estático:** `"HADRON — CRM Inmobiliario Local"` en `src-tauri/tauri.conf.json`.
- **SemVer sincronizado en 5 archivos:** `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/constants.rs`, `src-web/index.html` (`#appVersionBadge`) y `CHANGELOG.md`.
- **Desktop intocable (`>= 1024px`):** todo ajuste móvil permanece encapsulado en `html[data-viewport="mobile"]` (`src-web/css/hadron_mobile.css`).
- **PDFs limpios:** cero menciones a `"HADRON"` ni números de versión en PDFs exportados.
- **Compatibilidad de configuración:** todo campo nuevo en `HadronConfig` (`src-tauri/src/storage.rs`) debe llevar `#[serde(default)]`.
- **Auditoría obligatoria:** `python3 scripts/audit_hadron.py` debe cerrar `5/5 anillos limpios` (sin teléfonos `341`, sin comandos IPC huérfanos en `hadron_api_bridge.js`).
- **Compilación:** no hay `rustc`/`node`/`python` locales en la PC de desarrollo; los builds corren en GitHub Actions (`.github/workflows/`).

---

## 1. Eje A — Integración de CRMs Inmobiliarios en Argentina

### Contexto del ecosistema argentino
Los CRMs más difundidos en inmobiliarias de Argentina son **Tokko Broker**, **KiteProp**, **Adinco**, **Xintel**, **MapaProp**, **2clics** e **Inmomap**:
- **Tokko Broker** y **KiteProp** ofrecen API REST/webhooks modernos.
- **Adinco**, **Xintel**, **MapaProp**, **2clics** e **Inmomap** operan principalmente como portales web con autenticación de usuario/sesión.

### Arquitectura recomendada en 2 niveles

#### Nivel 1 (Objetivo `v1.6.1` — Universal para Adinco y todos los CRMs web)
1. **Ventana secundaria con sesión persistente (`WebviewWindow`):**
   - Crear módulo Rust `src-tauri/src/external_crm.rs` + comandos IPC `cmd_open_external_crm` / `cmd_close_external_crm`.
   - Usar `WebviewWindowBuilder::new(...).data_directory(st.root.join("webview_sessions").join("crm_externo"))` (Tauri 2.0) para que cookies y sesión de Adinco (u otro CRM) persistan entre reinicios sin reloguear.
   - Restringir esta función a Desktop (`#[cfg(not(any(target_os = "android", target_os = "ios")))]`).
2. **Configuración en Opciones (`HadronConfig`):**
   - Agregar campo con `#[serde(default)]`:
     ```rust
     pub external_crms: Option<Vec<ExternalCrmProfile>>, // { id, name, base_url, notes }
     ```
   - Permitir dar de alta uno o varios accesos rápidos (ej. `Adinco`, `Tokko`, `Xintel`) desde **Opciones** y abrirlos desde la barra superior o desde la ficha de una propiedad.
3. **Interlazado de workflow ("Puente CRM"):**
   - Agregar campos opcionales en cada propiedad (`externalCrmUrl`, `externalCrmCode`) para saltar directo a la ficha equivalente en el CRM de la empresa.
   - Mostrar una barra compacta de copia rápida en HADRON (código, dirección, valor USD/ARS, superficies, descripción depurada) para trasladar datos entre HADRON y el CRM externo en segundos.

#### Nivel 2 (Proyección `v1.6.2+` — Conectores API opcionales)
- Módulo `src-tauri/src/crm_connectors.rs` con API Key opcional para **Tokko Broker** y **KiteProp** (importación directa de cartera y consultas por REST sin abrir WebView).

### Criterios de aceptación (Eje A)
- [ ] Configurar URL de Adinco en Opciones, abrirlo en ventana secundaria y comprobar que la sesión queda guardada al cerrar y volver a abrir HADRON.
- [ ] Guardar `externalCrmUrl` en una propiedad y abrir esa ficha específica desde la cartelera.
- [ ] Barra "Puente CRM" operativa con copia al portapapeles en 1 clic sin modificar el DOM del CRM externo.

---

## 2. Eje B — Facebook Marketplace en Ventana Secundaria (*Human-in-the-Loop*)

### Principio anti-bloqueo (Crítico)
Facebook bloquea cuentas rápidamente ante señales de automatización DOM (`dispatchEvent`, relleno sintético de inputs, `navigator.webdriver`, clics programáticos o cadencias mecánicas).  
**Regla de oro:** **NO inyectar JavaScript en el DOM de Facebook** ni simular tecleo/clics. Facebook debe recibir únicamente interacción humana real dentro de un WebView2 nativo.

### Diseño de implementación (`v1.6.1`)
1. **Ventana secundaria nativa dedicada (`src-tauri/src/fb_assistant.rs`):**
   - Abrir `https://www.facebook.com/marketplace/create/item` en un `WebviewWindow` nativo con `data_directory` propio (`webview_sessions/facebook`) para mantener la sesión iniciada.
   - Posicionar/dimensionar la ventana de Facebook al costado de la ventana principal de HADRON (o mostrar una mini-barra acompañante *always-on-top* del lado de HADRON, completamente fuera del DOM de Facebook).
2. **Asistente paso a paso desde *Ficha de Publicación* (5 pasos, 1 clic = copiar al portapapeles):**
   - **Paso 1 — Título:** botón `Copiar título` (`prop.mpTitle` / `prop.saleTitle`) → avanza visualmente al paso 2.
   - **Paso 2 — Precio numérico:** botón `Copiar precio` (`mpNumericPrice`).
   - **Paso 3 — Descripción depurada:** botón `Copiar descripción` (`prop.mpPost` / `prop.description`).
   - **Paso 4 — Etiquetas (tags) automáticas:** generador local determinístico desde `propertyType`, `operationType`, `location`, `neighborhood`, ambientes/dormitorios y `features` (ej. `departamento rosario centro 2 dormitorios balcón cochera`) → botón `Copiar tags`.
   - **Paso 5 — Fotos:** botón `Abrir carpeta de fotos` (reutilizando `cmd_open_property_photos_folder`) para que el usuario seleccione y arrastre con el mouse las fotos activas hacia Facebook.
3. **Cierre y seguimiento integrado:**
   - Paso final en la barra: pegar el link publicado (`mpFbLink`), cambiar `mpStatus` a `"Publicado"`, sellar `mpDate` con la fecha de hoy y ofrecer 1 clic para agendar recordatorio de renovación/seguimiento a 7 días en el Calendario (`tasks`).

### Criterios de aceptación (Eje B)
- [ ] Desde *Ficha de Publicación*, abrir Facebook Marketplace con sesión persistente y cero scripts inyectados en el DOM de Facebook.
- [ ] Completar los 5 pasos de copia + apertura de carpeta de fotos sin perder el foco ni trabar la UI.
- [ ] Guardar link publicado, marcar como `Publicado` y crear tarea de seguimiento a 7 días desde el mismo flujo.

---

## 3. Eje C — Auditoría de Código, Refactor Progresivo y Escalabilidad

### Diagnóstico actual (`v1.6.0`)
- **Backend Rust (`src-tauri/src/`):** Arquitectura **Modular Monolith** muy sana (`storage.rs`, `p2p_sync.rs`, `backups.rs`, `exports.rs`, `pdf_export.rs`, `notes.rs`, `web_scraper.rs`, `commands.rs`). Escala bien; dividir `commands.rs` en sub-módulos (`commands/p2p.rs`, `commands/exports.rs`, etc.) solo cuando supere ~3.500 líneas.
- **Base de datos:** SQLite WAL + JSON rinde excelente para cientos/miles de inmuebles. A futuro (`v1.7+`), evaluar **SQLite FTS5** nativo para búsqueda instantánea en miles de notas y consultas.
- **Frontend (`src-web/js/`):** Principal punto de deuda técnica. Hoy conviven **34 archivos planos** con prefijos históricos de versión (`hadron_v5_*`, `hadron_v65_*`, `hadron_v116_*`, `hadron_v140_*`, `hadron_v150_*`, `hadron_v160_*`) y un monolito `hadron_core_app.js` de **181 KB**.

### Plan de saneamiento recomendado (progresivo, sin Big Bang)
1. **Higiene del repositorio (Sprint 0 de `v1.6.1`):**
   - Verificar si existe la carpeta residual `Microsoft/` en la raíz del repo, asegurarse de que no esté trackeada en Git y agregarla a `.gitignore`.
   - Actualizar `AGENTS.md` con:
     - Módulos recientes en el Mapa de Saltos (`p2p_sync.rs`, `web_scraper.rs`, `pdf_export.rs`, `notes.rs`, `external_crm.rs`, `fb_assistant.rs`).
     - Sección **Contratos de Datos** con nombres canónicos de campos (`operationType`, `priceUsd`, `priceArs`, `tracking.marketStatus`, `valuationNotes`, `mpStatus`, `mpFbLink`, `HadronConfig`) para que cualquier agente opere sin rastrear múltiples archivos.
2. **Modularización por dominio (Feature-Sliced con ES Modules nativos, sin bundler):**
   - Todos los módulos nuevos de `v1.6.1` nacen directamente en la nueva jerarquía:
     ```text
     src-web/js/
       core/        (state.js, api_bridge.js, router.js, utils.js)
       features/
         properties/ (list.js, detail.js, tracking.js, exposure.js)
         clients/
         inquiries/
         calendar/
         notes/
         sync/
         scraper/
         publishers/  (facebook_assistant.js, external_crm.js)
       ui/          (mobile_shell.js, modals.js, shortcuts.js)
     ```
   - Extraer progresivamente de `hadron_core_app.js` los bloques más grandes (PDF/Seguimiento, Publicación/Marketplace, Opciones) hacia `features/` a medida que se toquen, manteniendo compatibilidad con `window.*` mientras dura la transición.

---

## 4. Secuencia sugerida de sprints para `v1.6.1`
1. **Sprint 1 (Higiene + Base):** `.gitignore` (`Microsoft/`), actualización de `AGENTS.md` con Contratos de Datos, carpeta `src-web/js/features/publishers/`.
2. **Sprint 2 (Eje A — CRMs Externos):** `external_crm.rs`, `HadronConfig.external_crms`, UI en Opciones + barra "Puente CRM" + prueba real con Adinco.
3. **Sprint 3 (Eje B — Facebook Marketplace):** `fb_assistant.rs`, barra guiada de 5 pasos + generador de tags + apertura de carpeta de fotos + cierre de seguimiento en Calendario.
4. **Sprint 4 (QA + Release):** Auditoría `5/5`, prueba Windows + verificación de no-regresión en Android, cierre de `v1.6.1`.
