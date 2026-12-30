## [1.6.2-nightly.14] - 2026-12-30
- **Validador de servicios**: soporte completo de plurales (`Cloacas`, `Desagües`, `Estufas`, `Ascensores`, `Cocheras`, `Balcones`, etc.) en `clean_services_text` para que pasen todas las pruebas automáticas (55/55).

## [1.6.2-nightly.13] - 2026-12-30
- **Corrección de compilación**: resuelta referencia faltante al filtrar valores de dos líneas en el extractor de atributos técnicos (`parser_media.rs`).

## [1.6.2-nightly.12] - 2026-12-30
- **Exportación PDF (Compartido y Exposición)**: botón directo **"📂 Abrir carpeta"** en la notificación al terminar de exportar para abrir la carpeta exacta donde se guardó el archivo.
- **Mapa en PDF Compartido**: resolución aumentada (`1120×490`, casi el doble de nitidez sin pixelado), encuadre más amplio para mostrar mejor el barrio y avenidas cercanas, nuevo pin estilizado de punto de interés en azul ejecutivo con ícono de propiedad y etiqueta inferior redondeada.
- **Desinstalador Windows**: en modo desinstalación completa ahora elimina también las carpetas personalizadas de datos (no solo los archivos internos), protegiendo carpetas del sistema (`Documentos`, `Escritorio`, perfil de usuario).
- **Mapa de Ficha (Georreferenciación)**: la búsqueda automática ahora combina siempre **Dirección + Localidad** elegida (sin caer por defecto en Rosario cuando corresponde otra localidad).
- **Motor de Captura Web (Universal + Adinco)**:
  - Detección reforzada de **Apto crédito**, **Acepta permuta**, **Estado de la propiedad** (`Regular`, `Muy Bueno`, etc.) y **Antigüedad** (`45 años`, etc.) tanto desde la estructura del portal como desde etiquetas en dos líneas.
  - Separación entre **Disposición** (`Al frente`, `Contrafrente`, `Interno`, `Lateral`) y **Orientación** cardinal (`Norte`, `Sur`, `Este`, `Oeste`, etc.) en la ficha y en el texto de publicación.
  - Limpieza automática de prefijos de categoría en Servicios/Amenities (ej. `Instalaciones: Lavadero` pasa a `Lavadero`) y descarte de encabezados/ruido fiscal (`Rentas municipales`, `Servicios del edificio`, `Características del edificio`).
  - Preservación de atributos técnicos clave en Características (`Cantidad de pisos` / `Plantas`, `Luminosidad`, `Agua caliente`, `Calefacción`, `Tipo de edificación`, `Ascensores principales`, `Acepta mascotas`, `Propiedad ocupada`).
  - **Galería y conteo de fotos en ZonaProp**: filtrado estricto por carpeta exacta del aviso actual (evita contar hasta 40 fotos mezclando propiedades similares o duplicados `.jpg`/`.webp`/`resize`), prioridad automática a la galería abierta ("Ver todas las fotos") y actualización automática del contador al abrirla.
  - **Servicios en ZonaProp y portales**: corte estricto al detectar `Ambientes`, `Información del anunciante` o pie legal del portal, más validación por vocabulario real de servicios/instalaciones/amenities (evita arrastrar ambientes sueltos, calificaciones, visualizaciones, dirección o links de Defensa del Consumidor).
  - **Entre calles y orientación abreviada (`N`, `S`, `E`, `O`)**: el detector de entre calles ahora frena en punto, coma o palabras como `Barrio`/`Zona` (ej. `Amenábar y Gaboto` sin arrastrar el barrio), y los íconos de orientación de una letra (`O`, `E`, `N`, `S`) se reconocen y traducen automáticamente a `Oeste`, `Este`, `Norte` o `Sur`.
- **Diccionario ortográfico interno ampliado**: incorporadas más de 400 palabras habituales del programa y del rubro inmobiliario (portales como `zonaprop`, `argenprop`, `adinco`, `mercadolibre`; términos como `amenities`, `mail`, `whatsapp`, `pdf`, `crm`; instalaciones, materiales, impuestos/legal, barrios de Rosario, localidades de Santa Fe y voseo argentino).

## [1.6.2-nightly.11] - 2026-12-29
### Corrección de prueba automática en generación de códigos web
- **Pruebas unitarias (`src-tauri/src/parser_media.rs`)**:
  - Ajustada la expectativa del test `test_universal_unique_web_codes_prevent_adinco_captura_collision` al formato limpio `EJEMPLO-2301` generado para URLs de sitios inmobiliarios con ID numérico al final.

## [1.6.2-nightly.10] - 2026-12-29
### Reorganización de Ficha de Datos, Motor de Captura Web Completo, Códigos Únicos, PDF Compartido y UI
- **Ficha de Datos, Servicios y Papeles reorganizada (`index.html`, `sig_map.js`)**:
  - Reordenamiento visual en 7 bloques lógicos: *Identificación, Tipología y Valores*; *Ubicación, Barrio y Georreferenciación (Mapa SIG)* (moviendo **Barrio / Zona** junto a Dirección, Entre calles, Localidad y el Mapa); *Superficies, Medidas y Características*; *Condiciones Clave y Estado* (Apto Crédito, Permuta, Estado, Antigüedad, Orientación); *Servicios, Instalaciones y Amenities*; *Checklist de Papeles y Documentación*; y *Origen, Contacto, Descripción y Tasación*.
- **Motor de Extracción Web y Publicación Fidedigna (`web_scraper.rs`, `text_cleaners.rs`, `parser_media.rs`)**:
  - **Códigos únicos universales + campo editable en barra de captura**: eliminada la colisión `ADINCO-CAPTURA` al capturar múltiples avisos; extracción automática de códigos por portal/ID/dominio con respaldo por hash único, escudo anti-colisión en base de datos (`-2`, `-3`) y campo `Cód.:` editable en la barra flotante antes de capturar.
  - **Descripción íntegra, superficies en dos líneas y características limpias**: prioridad a la descripción enfocada (sin menú de navegación ni texto invertido), rescate de pares `Sup. total:\n150 m²` y `Sup. cubierta:\n110 m²`, y filtrado de encabezados basura (*Datos básicos*, *Instalaciones*, *Características de la propiedad*, *Código aviso*).
  - **Georreferenciación, localidades de Santa Fe/Rosario, agente y amenities**: captura ampliada de coordenadas (`lat`/`lng`) desde JSON-LD, `__NEXT_DATA__`, atributos DOM, Google Maps/OpenStreetMap y scripts; catálogo ampliado de 42 localidades de Santa Fe y Gran Rosario; detección de *Entre calles*, *Expensas*, *Agente/Inmobiliaria/WhatsApp* y *Servicios + Amenities de edificios* (SUM, pileta, gimnasio, seguridad 24hs, ascensor, aberturas DVH, etc.) respetando negaciones.
  - **Título de venta (`saleTitle`) y Texto de publicación (`postText`)**: reconstrucción final sobre el 100% de los datos consolidados (valor con expensas, ubicación con entre calles y barrio, condiciones clave, superficies, características, servicios/amenities y descripción completa) listo para Facebook Marketplace y portales propios.
- **PDF Compartido (`pdf_export.rs`)**:
  - Corregido el encimado de palabras (`2 DORMITORIOSCONTERRAZA`, `equipadocon`) emitiendo cada línea en un único bloque tipográfico nativo PDF (`PageCanvas::text_runs`) y ajustando el cálculo de ancho de mayúsculas.
- **Interfaz y Estabilidad (`profile_manager.js`, `index.html`, `hadron.css`)**:
  - Centrado el logo y alineadas las 3 tarjetas de la pantalla de **Bienvenida a HADRON**.
  - Eliminado el bloque negro que cubría la pantalla al achicar el tamaño de la ventana (alineación de breakpoints de panel lateral a `1024px`).

## [1.6.2-nightly.9] - 2026-12-28
### Corrección de tests automáticos en `text_cleaners.rs`
- **Expresión regular compatible con Rust (`src-tauri/src/text_cleaners.rs`)**:
  - Reemplazado el look-ahead `(?=...)` (no soportado por el motor `regex` de Rust) al dividir superficies pegadas por un grupo de captura estándar, y preservadas las etiquetas originales con `:` al deduplicar superficies semánticamente.

## [1.6.2-nightly.8] - 2026-12-27
### Bienvenida a HADRON como inicio de sesión + Corrección quirúrgica de extracción en los 6 portales reales
- **Bienvenida a HADRON y flujo inicial (`core/api_bridge.js`, `features/profiles/profile_manager.js`)**:
  - Eliminada la condición de carrera que mostraba primero el viejo diálogo de carpeta antes que la Bienvenida a HADRON (obligando antes a tocar *Volver* para verla).
  - Rediseñada visualmente la pantalla de **Bienvenida a HADRON** al estilo inicio de sesión moderno, con 3 caminos claros (*Abrir carpeta existente*, *Empezar desde cero* con ubicación a elección o Documentos, y *Restaurar desde backup `.zip`* eligiendo carpeta destino) y paso fluido hacia el **Selector de Perfiles**.
- **Capturador Web — Correcciones reales en Adinco, ArgenProp, ZonaProp, MercadoLibre, Propia y webs inmobiliarias (`web_scraper.rs`, `text_cleaners.rs`, `parser_media.rs`)**:
  - **Adinco y webs basadas en Adinco (`inmobiliariaexcellence.com`)**: descripción enfocada sin mezclar el bloque de ficha/mapa ni alterar el orden de párrafos; recolector universal anclado a títulos de sección (*Características*, *Superficies*, *Servicios*, *Instalaciones*, *Adicionales*) para traer medidas (`9 x 20`), superficies, cocheras, amenities, servicios y flags (*Estado: Muy Bueno*, *Acepta permuta: Sí*, *Apto crédito: No*, *Acepta mascotas: Sí*). Corregido el bug donde `Antigüedad` capturaba `Baño/s:` en lugar de `40 años`.
  - **ArgenProp**: agregado aviso de re-escaneo tras abrir *Más fotos*; excluidos formularios de contacto, preguntas rápidas (`¿Cuántos m²...?`, `¿Acepta crédito hipotecario?`), sugerencias `@gmail/@hotmail` y botones *Ocultar/Mostrar aviso*; eliminados falsos positivos de *Apto Crédito* y filtrado de correos genéricos de portales (`info@argenprop.com`) en Agente/Contacto.
  - **ZonaProp**: deduplicación semántica de superficies (`300 m² tot.` + `Sup. total: 300 m²` → una sola línea) y limpieza de pies de inmobiliaria/UI (*CCI MAT*, *Leer menos*, *Favorito*, *API*, *TGI*) en Servicios.
  - **MercadoLibre**: barra flotante HUD movida automáticamente al `<dialog open>` activo (Top-Layer) + atajo `Alt+R` para que nunca quede bloqueada detrás de *Ver más fotos*; bloqueados textos anti-estafa (*PIN o códigos de verificación*, *nunca te pediremos contraseñas*) y *Desde Mercado Libre* en dirección/localidad/barrio; excluidos menús de categorías (*Celulares*, *Videojuegos*, etc.) en Características.
  - **Propia**: búsqueda del primer precio numérico real (evitando el *Consultar* falso), emparejamiento automático de pares `Etiqueta | Valor` (*Condición: Muy Bueno*, *Orientación: Oeste*, etc.), descarte de `Identificador` + ID y eliminación de etiquetas de superficie sin número.
- **Pruebas automáticas (`text_cleaners.rs`)**: agregado `test_v162_n8_portal_noise_dedup_antiquity_and_credit` validando todos los casos reales reportados.

## [1.6.2-nightly.7] - 2026-12-27
### Corrección del instalador/desinstalador Windows (NSIS `hooks.nsh`)
- **Macros NSIS (`src-tauri/windows/hooks.nsh`)**:
  - Reemplazado `${__LINE__}` (que cambia en cada línea dentro de una macro y rompía el salto a etiquetas al compilar con `makensis`) por un identificador único explícito (`UID`) por invocación en `HADRON_TRIM_EOL` y `HADRON_PURGE_LIST_FILE`.

## [1.6.2-nightly.6] - 2026-12-27
### Reforma integral del Capturador Web, CRM Externo, Desinstalador de carpetas personalizadas y Cola de Descarga visible
- **Desinstalador Windows (`windows/hooks.nsh`, `storage.rs`, `constants.rs`)**:
  - Registro automático de todas las carpetas de datos personalizadas usadas por el usuario (`known_workspaces*.txt`) y corrección del recorte de rutas en NSIS (`HADRON_TRIM_EOL` + `HADRON_PURGE_LIST_FILE`) para eliminar limpiamente carpetas fuera de Documentos en modo Parcial y Completo.
- **Notas → Consultas (`features/notes/notes_md.js`)**:
  - Al hacer clic en una consulta mencionada desde Notas ahora se abre su **ficha completa** (`openInquiryTab`) en lugar del editor flotante.
- **CRM Externo sin pantalla negra (`external_crm.rs`)**:
  - Reemplazada la navegación de sincronización en `document_start` que abortaba la carga inicial de WebView2 por un canal pasivo vía `on_document_title_changed` sin recargar la página, más limpieza automática de estado al abrir una ventana nueva y foco explícito.
- **Capturador Web y Extracción Verídica (`web_scraper.rs`, `text_cleaners.rs`, `parser_media.rs`)**:
  - **Dimensiones del terreno y advertencia `??`**: extracción genérica (no hardcodeada) de `Largo`, `Ancho`, `Frente`, `Fondo`, `X x Y m` y superficies desde tablas, listas y datos estructurados (`__NEXT_DATA__`, `__PRELOADED_STATE__`, DOM semántico) en Adinco y todos los portales; las superficies mencionadas solo en la descripción (ej. `300m2`) se agregan marcadas con `??` para verificación manual.
  - **Descripción completa en ZonaProp y Ficha de Publicación (`postText`)**: corregido el descarte de párrafos completos cuando contenían un pie legal o matrícula al final, y reconstrucción garantizada de `postText` tras fusionar todos los campos extraídos.
  - **Características, Servicios, Permutas y Barrios**: recolector universal de especificaciones por portal, detección ampliada de permutas argentinas (*recibe menor*, *en parte de pago*, *toma vehículo*) respetando negaciones, y detección estructural de barrios + catálogo ampliado de Rosario y Gran Rosario.
- **Cola de Descarga Web visible (`features/scraper/scraper_queue.js`, `web_scraper.rs`)**:
  - Nuevo panel flotante colapsable en la esquina inferior derecha que muestra en tiempo real el estado de cada propiedad capturada (`En pantalla`, `Descargando fotos X/Y`, `✓ Lista (N fotos)`) y permite abrir su ficha con un clic.

## [1.6.2-nightly.5] - 2026-12-27
### Correcciones críticas de Bienvenida/Perfiles, CRM Externo, UI, `API I.A.` y Capturador Web genérico
- **Bienvenida a HADRON y Selector de Perfiles (`features/profiles/profile_manager.js`)**:
  - Corregida la ruta inexistente `/api/config/workspace-dir` → `POST /api/config` (`workspace_dir` + `first_run_configured: true`) que impedía funcionar a *Usar Documentos*, *Abrir carpeta existente*, *Crear nuevo perfil* y *Crear desde backup*.
  - Corregida la clave `profile_setup_completed` → `profile_configured: true` (ahora persistida correctamente por Rust para no volver a mostrar el asistente al reiniciar).
  - Al restaurar un backup `.zip`, el nombre del perfil se precarga usando el nombre de la inmobiliaria (`broker_agency`).
- **Errores de UI y navegación (`css/hadron.css`, `ui/command_palette.js`, `features/notes/notes_md.js`)**:
  - Corregido el solapamiento del selector de roles de cliente (`#clAddRolesWrap` / `#clfRolesWrap`) en escritorio y modales.
  - `Ctrl+K → Nueva Consulta / Búsqueda` ahora abre directamente el creador flotante (`#btnOpenModalAddInquiry`).
  - Clic en un cliente desde Notas ahora abre su **ficha** (`HadronClientsWorkspace.openClientTab(id, true)`) en lugar del editor flotante.
- **CRM Externo (`external_crm.rs`)**:
  - Migrado el almacenamiento de pestañas de `sessionStorage` (aislado por subdominio/origen) a `window.name` (`__HADRON_CRM_STATE_V5__::`) para evitar que al navegar o abrir enlaces entre subdominios se recarguen o pisen las demás pestañas.
  - Agregado `mousedown` (`button === 1`) `preventDefault()` junto con `auxclick` para cerrar pestañas limpiamente con la ruedita central sin activar autoscroll.
- **Renombre y mejoras de `API I.A.` (`api_bridge.js`, `app.js`, `index.html`, `profile_manager.js`, `hooks.nsh`)**:
  - Renombradas las etiquetas visibles de *Gemini* / *API Gemini* a **`API I.A.`** (incluido el desinstalador NSIS de Windows).
  - Barra de carga con progreso real y notificación visible cuando el sistema realiza fallback a un modelo inferior.
  - Prompt de observaciones/estrategia reescrito como análisis objetivo de informe (sin *"Estimado propietario"*), conciso (**2 a 3 oraciones**), considerando visitas, consultas por canal/CRM y tratando **Cartel** como contacto telefónico/WhatsApp.
- **Capturador Web escalable (`features/scraper/scraper_queue.js`, `web_scraper.rs`)**:
  - Agregado botón **Limpiar URLs** y protección contra cierre accidental del modal al arrastrar selección de texto fuera del cuadro de URLs.
  - Nuevo extractor genérico multi-portal (`extractGeneric`) basado en JSON-LD, breadcrumbs, selectores semánticos, superficies y descripciones reales; galerías ampliadas hasta **40 detectadas / 36 descargadas** (lazy-load, lightbox `data-fancybox`, `srcset` y fondos CSS).
- **Documentación y controles (`AGENTS.md`, `README.md`)**:
  - Actualizados con la arquitectura modular actual (`commands/`, `core/`, `ui/`, `features/`, SQLite FTS5, 77 comandos IPC) y diagrama visual de arquitectura en `README.md`.

## [1.6.2-nightly.4] - 2026-12-26
### Corrección de compilación Android APK en GitHub Actions (Gradle `:buildSrc`)
- **Repositorios de Gradle para Android (`.github/workflows/release-multiplatform.yml`)**:
  - Parcheado `gen/android/buildSrc/settings.gradle.kts` y agregado script de inicialización `~/.gradle/init.d/hadron-repos.gradle` para incluir `mavenCentral()` y `google()` junto a `gradlePluginPortal()` en `pluginManagement.repositories`.
  - Resuelve el error de configuración en `:buildSrc` donde Gradle no encontraba `org.jetbrains.kotlin:kotlin-stdlib` y `kotlin-gradle-plugins-bom` al buscar únicamente en `plugins.gradle.org/m2/`.

## [1.6.2-nightly.3] - 2026-12-26
### Ajuste en test unitario de SQLite FTS5 (`storage.rs`)
- Corregida la cadena de prueba de caracteres especiales en `test_fts5_search_and_triggers` (`[1400*]` en lugar de `[2*3]`) para que coincida con la dirección de la propiedad de prueba mientras sigue validando que los operadores de FTS5 nunca rompen la consulta.

## [1.6.2-nightly.2] - 2026-12-26
### Correcciones de compilación + `SPEC_01` Fase B — Búsqueda instantánea con SQLite FTS5
- **Corrección de compilación y cero warnings (`commands/profiles.rs`, `commands/sync_backup.rs`)**:
  - Corregido el uso de `WorkspaceStorage::new(...)` al crear o seleccionar perfiles y eliminados 3 imports sin uso en `sync_backup.rs`.
- **Índice de texto completo SQLite FTS5 por perfil (`storage.rs`, `notes.rs`)**:
  - Nueva tabla virtual `hadron_fts` con tokenizador `unicode61 remove_diacritics 2` (búsqueda sin importar tildes ni mayúsculas, con prefijos instantáneos y ranking `bm25`).
  - **Triggers automáticos** sobre `properties` (`AFTER INSERT`, `AFTER UPDATE`, `AFTER DELETE`) y limpieza automática de clientes para mantener el índice sincronizado en tiempo real.
  - Sincronización transaccional de `clients` al guardar la base y de notas `.md` al guardar, renombrar o borrar en `notes.rs`, con indexado inicial automático para bases existentes al abrir por primera vez.
  - Test unitario `test_fts5_search_and_triggers` integrado en `cargo test --lib`.
- **Puente IPC y Paleta de Comandos (`commands/crm.rs`, `lib.rs`, `core/api_bridge.js`, `ui/command_palette.js`)**:
  - Nuevo comando `cmd_search_fts` (`/api/search/fts`) y helper global `window.HadronSearchFTS(query, scope, limit)` integrado de forma no bloqueante en `Ctrl+K`.

## [1.6.2-nightly.1] - 2026-12-26
### `SPEC_01` Fase A — Modularización del backend Rust (`src-tauri/src/commands/`)
- **División de `commands.rs` (~3.433 líneas) en 6 módulos por dominio**:
  - `commands/mod.rs`: punto de entrada limpio y re-exportación de tipos compartidos.
  - `commands/config.rs` (10 comandos): configuración global, carpetas, logs, utilidades del sistema y optimización de almacenamiento.
  - `commands/properties.rs` (19 comandos): estado principal, propiedades, fotos, archivo frío, ingesta multi-portal y exportaciones Excel/PDF.
  - `commands/crm.rs` (8 comandos): notificaciones nativas y notas Markdown interconectadas.
  - `commands/sync_backup.rs` (22 comandos): backups integrales/selectivos, sincronización ZIP, LAN y P2P.
  - `commands/publishers.rs` (9 comandos): capturador web, CRMs externos y HUD de Facebook Marketplace.
  - `commands/profiles.rs` (8 comandos): selector de perfiles, cifrado en reposo e historial de backups.
- **Cero cambios de contrato IPC**: los 76 comandos en `lib.rs` mantienen exactamente los mismos nombres y firmas para el frontend (`api_bridge.js`).
- **Auditoría recursiva completa (`scripts/audit_hadron.py`)**: el Anillo 2 ahora recorre subcarpetas de `src-tauri/src/` (incluyendo `commands/`) para validar `HadronConfig`.

## [1.6.1] - 2026-12-26
### Lanzamiento estable v1.6.1 — Perfiles cifrados, CRMs externos con pestañas aisladas, Facebook HUD, Gemini 3, Seguridad CodeQL y Frontend Modular
- **Selector de Perfiles y cifrado local opcional (`profiles.rs`, `security.rs`, `features/profiles/profile_manager.js`)**:
  - Múltiples perfiles independientes con base SQLite, fotos, notas y sesiones separadas, logos constelación únicos por perfil, contraseña opcional con código de recuperación (`HADRON-XXXX-XXXX-XXXX`), bloqueo rápido (`Ctrl+L` / *Bloquear ahora*) con barra de progreso real y backups cifrados automáticos con historial clickeable.
  - Asistente inicial guiado con opción de abrir carpeta existente, crear perfil nuevo o **crear directamente desde un backup `.zip`** (incluyendo backups cifrados con precarga verificada de propiedades, clientes, notas, identidad y clave de Gemini).
- **CRMs Externos integrados y livianos (`external_crm.rs`, `features/publishers/external_crm.js`)**:
  - Ventana independiente con sesión persistente, 0 MB de RAM hasta abrirla y liberación total al apagarla (`Apagar CRM Externo`), autocompletado de CRMs en Opciones y pestañas aisladas con identidad fija por documento (clic con ruedita en segundo plano, `Ctrl+W`, `Ctrl+Tab`, barra de carga de 4 px).
- **Asistente de Facebook Marketplace con HUD acoplado (`fb_assistant.rs`, `features/publishers/facebook_assistant.js`)**:
  - 5 pasos guiados con Deshacer/Rehacer, guía de primer inicio de sesión, sincronización magnética de ventana, arrastre nativo de fotos desde Windows y cierre en 1 clic con recordatorio a 7 días.
- **Gemini 3 resiliente y sin cuelgues (`core/api_bridge.js`, `core/app.js`)**:
  - Migración a la familia Gemini 3 (`gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite`) con salto automático ante alta demanda (`429`/`503`) y límite de tiempo de 22 s por intento.
- **Pantallas de carga y Desinstalador Windows 3 modos (`ui/loading_fx.js`, `hooks.nsh`)**:
  - Botón *Enviar a segundo plano* con píldora flotante en todas las cargas excepto el bloqueo de perfil, y desinstalador NSIS con 3 opciones claras (conservar datos, borrar todo o limpiar cachés).
- **Seguridad, calidad y compilación limpia (`security.rs`, `p2p_sync.rs`, `parser_media.rs`, `features/scraper/scraper_queue.js`)**:
  - 14/14 alertas de GitHub CodeQL resueltas (XSS en vista previa de URLs, migración a `hmac` + `pbkdf2` estándar 100 % retrocompatible con `HENC1`, eliminación de valores criptográficos fijos) y **0 warnings** de compilación en Windows y Android.
- **Arquitectura frontend 100 % modular (`SPEC_03` Fases 0–4 completadas)**:
  - Reorganización completa de los 42 scripts bajo `core/`, `ui/` y `features/` (0 archivos sueltos en raíz de `src-web/js/` y 0 archivos con prefijo `hadron_v*`), preservando el orden exacto de carga y auditoría `audit_hadron.py` actualizada.

## [1.6.1-nightly.11] - 2026-12-26
### Cierre de Fase 4 (`SPEC_03`) — Arquitectura 100 % modular sin archivos con versión
- **Cero archivos sueltos en `src-web/js/` y cero prefijos `hadron_v*`**:
  - **`core/`**: `constants.js`, `api_bridge.js`, `utils.js`, `state.js`, `router.js`, `app.js`.
  - **`ui/`**: `modals.js`, `themes.js`, `loading_fx.js`, `alerts_audio.js`, `shortcuts.js`, `options_tabs.js`, `spellcheck.js`, `linkify.js`, `command_palette.js`, `android_ux.js`, `mobile_shell.js`, `master_detail.js`, `android_native.js`, `mobile_workspace.js`.
  - **`features/`**: `properties/` (`exposure_and_crm_base.js`, `portfolio_table_and_tabs.js`, `geo_and_dates.js`, `metrics.js`, `database_table.js`, `sig_map.js`), `calendar/` (`calendar_view.js`, `tasks_events.js`, `agenda_ux.js`), `clients/`, `inquiries/`, `notes/`, `search/` (`context_search.js`, `geo_search.js`, `quick_search.js`), `exports/` (`shared_pdf.js`), `sync/`, `scraper/`, `publishers/` y `profiles/`.
- **Orden de carga y sobrescrituras preservados 1:1**: verificado que cada `<script>` en `src-web/index.html` mantiene la precedencia exacta original (sin pérdidas ni regresiones) y actualizado `scripts/audit_hadron.py` para auditar `core/api_bridge.js` y `core/app.js`.

## [1.6.1-nightly.10] - 2026-12-26
### Fase 3 (`SPEC_03`) — Reorganización integral por dominios (`features/` y `ui/`)
- **Dominios consolidados bajo `src-web/js/features/`**:
  - `features/clients/clients_workspace.js`
  - `features/inquiries/inquiries_workspace.js`
  - `features/calendar/calendar_view.js` y `features/calendar/tasks_events.js`
  - `features/properties/sig_map.js` y nuevo módulo extraído `features/properties/database_table.js` (desde `hadron_core_app.js`)
  - `features/scraper/scraper_queue.js`
  - `features/sync/sync_hub.js` y `features/sync/qr.js`
- **Capa de interfaz móvil consolidada bajo `src-web/js/ui/`**: `mobile_shell.js`, `master_detail.js`, `android_native.js`, `mobile_workspace.js` y `android_ux.js`.
- **Actualización de `src-web/index.html`**: todas las cargas apuntan a las nuevas rutas por dominio manteniendo exactamente el mismo orden de ejecución (cero regresiones).

## [1.6.1-nightly.9] - 2026-12-26
### Compilación Rust 0 warnings y cierre completo de Fase 2 (`SPEC_03`)
- **0 warnings en Rust (`src-tauri/src/security.rs`)**: eliminado `mut` innecesario en la lectura de `/dev/urandom` (`unused_mut`).
- **Fase 2 de reorganización modular completada (`SPEC_03`)**:
  - Migrados los módulos independientes a su estructura definitiva: `src-web/js/ui/modals.js` (con `HadronConfirm`, `HadronToast`, tooltips y validador de teléfonos), `src-web/js/ui/shortcuts.js`, `src-web/js/ui/spellcheck.js` y `src-web/js/features/notes/notes_md.js`.
  - Actualizadas las cargas en `src-web/index.html` y la verificación en `scripts/audit_hadron.py` (cero regresiones).

## [1.6.1-nightly.8] - 2026-12-26
### Pestañas CRM aisladas, Gemini sin cuelgues, Segundo Plano, Seguridad CodeQL (14/14) y Fase 2 (`features/properties/`)
- **CRM Externo con identidad fija por pestaña (`external_crm.rs`)**: cada documento queda vinculado a un `PAGE_TAB_ID` inmutable y marca `isNavigatingAway` al navegar, evitando que una pestaña saliente o abierta con la ruedita del mouse sobrescriba el título de otra pestaña; deduplicación de aperturas dobles (`350 ms`) y observación reactiva de `<title>`.
- **Gemini sin cuelgues infinitos (`hadron_api_bridge.js`, `hadron_core_app.js`)**: agregado límite de tiempo (`AbortController` de 22 s por intento), lectura segura de respuestas no-JSON, inclusión de `gemini-3.1-flash-lite` en la cascada y validación/cierre garantizado del indicador en *Depurando ficha con Gemini*.
- **Enviar a segundo plano restaurado (`hadron_loading_fx.js`, `hadron_core_app.js`, `profile_manager.js`)**: reactivado el botón *Enviar a segundo plano* + píldora flotante inferior con progreso en vivo en todas las pantallas de carga, manteniéndolo oculto exclusivamente durante el bloqueo/cifrado de perfil (`Ctrl+L` / *Bloquear ahora*).
- **Precarga completa al crear perfil desde backup (`.zip`) (`profile_manager.js`)**: corregida la detección de cancelación y de respaldos cifrados (`password_required` reutilizando el mismo `.zip` sin volver a abrir el selector), agregado resumen visual de propiedades/clientes/notas restauradas, preservación de identidad/API Key importadas y recarga automática tras guardar el código de recuperación.
- **Compilación Android limpia de warnings (`parser_media.rs`)**: silenciados los 2 warnings `dead_code` en Android/iOS para `ingest_scraped_property` y `attach_scraped_photos_to_property`.
- **Seguridad y Calidad GitHub CodeQL (14 alertas resueltas)**:
  - `#2` (XSS en `hadron_v160_scraper_queue.js`): vista previa de URLs reescrita con creación DOM segura (`createElement`/`textContent`, cero `innerHTML` con texto de usuario).
  - `#3` (Hashing de contraseñas en `security.rs`): migración a crates estándar `hmac` + `pbkdf2` (100 % retrocompatible byte a byte con archivos `HENC1` existentes).
  - `#4–#15` (Valores criptográficos fijos en `security.rs`, `p2p_sync.rs`): eliminados todos los arreglos `[0u8; ...]` de claves/nonces mediante `std::array::from_fn` / `Vec` y reemplazadas todas las contraseñas literales de tests unitarios por valores generados dinámicamente en ejecución.
- **Fase 2 (`SPEC_03`) — Primer módulo de dominio extraído (`src-web/js/features/properties/metrics.js`)**: extraída la lógica pura de precios, filtros y métricas de exposición desde `hadron_core_app.js` con delegación limpia y cero regresiones.

## [1.6.1-nightly.7] - 2026-12-26
### Corrección de compilación Rust (`tauri::Emitter`)
- **Fix de compilación (`src-tauri/src/commands.rs`)**: agregado `use tauri::Emitter;` en el encabezado para habilitar la emisión de eventos de progreso real (`hadron://profile-lock-progress`) al bloquear perfiles.

## [1.6.1-nightly.6] - 2026-12-26
### Correcciones de estabilidad, CRM Externo, Carga Real y Arranque de Fase 2 (`SPEC_03`)
- **Onboarding sin bucle + *Crear desde backup* (`profile_manager.js`)**:
  - Agregado el campo **Nombre del perfil (obligatorio)** con botón *Guardar y entrar* deshabilitado hasta completarlo, y opción **Más tarde** que marca `profile_setup_completed: true` para no volver a aparecer al reiniciar.
  - Nuevo flujo **Crear desde backup (`.zip`)** en la bienvenida y en el paso de identidad (con soporte para backups cifrados) que importa identidad, clave de Gemini y cartera pidiendo solo nombre obligatorio y contraseña opcional.
- **Gemini resiliente ante alta demanda (`hadron_api_bridge.js`)**: agregados códigos `503`/`500`/`502`/`504` y mensajes de *"high demand / overloaded"* al salto automático con pausa breve entre `gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-3.5-flash-lite`.
- **Sincronización real de ventanas cerradas (`fb_assistant.rs`, `facebook_assistant.js`, `external_crm.rs`, `external_crm.js`)**: emitidos eventos nativos `hadron://fb-closed` y `hadron://ext-crm-closed` al cerrar desde Windows o el HUD, ocultando al instante *Cerrar FB* y *Apagar CRM Externo* en la cinta superior cuando no hay ventana abierta.
- **Pantalla de carga unificada con progreso real (`profiles.rs`, `commands.rs`, `hadron_loading_fx.js`)**: eliminado el botón *Enviar a segundo plano*, reseteados textos residuales entre cargas y conectada la barra de progreso real (`hadron://profile-lock-progress`) al cifrado archivo por archivo con `Ctrl+L`.
- **CRM Externo más ágil y sin fusión de pestañas (`external_crm.rs`)**: asignado `tabId` único incremental por pestaña (fin del bug que unía dos pestañas distintas), eliminado el micro-scroll vertical de la barra de pestañas (`overflow-y: hidden` + ruedita horizontal), y montaje instantáneo de la barra en `document_start`.
- **Fase 2 (`SPEC_03`) iniciada (`src-web/js/core/`)**: creados los módulos fundacionales `core/utils.js`, `core/state.js` y `core/router.js` integrados en `index.html` como base para dividir `hadron_core_app.js` sin regresiones.

## [1.6.1-nightly.5] - 2026-12-26
### Pulido integral pre-Fase 2: Gemini 3, Logos Constelación, Onboarding Guiado, CRM Externo, HUD acoplado y Desinstalador 3 modos
- **Gemini 3 (fin de errores de modelos retirados)**: migrada la cascada de modelos en `hadron_api_bridge.js`, `hadron_core_app.js`, `commands.rs` e `index.html` a `gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-3.5-flash-lite`, normalizando automáticamente cualquier configuración heredada de `2.0-*` o `2.5-*`.
- **Selector de Perfiles, Logos Constelación y Onboarding Guiado (`profiles.rs`, `commands.rs`, `profile_manager.js`, `index.html`)**:
  - Cada perfil genera su propio **logo constelación estilo HADRON** con semilla y paleta única, mostrado tanto en las tarjetas como en el botón superior de la barra.
  - Eliminación de perfil con confirmación **dentro de la ventana de HADRON** (sin `window.prompt` externo), borrando de forma completa `profiles/<id>/`, sesión en RAM e historial en `global/backups_index.json`.
  - **Bloquear ahora** muestra la pantalla de carga mientras cifra y vuelve limpiamente al Selector de Perfiles.
  - Limpieza minimalista: eliminados micro-textos redundantes (`"Cifrado local HENC1 · 100% offline"`, `"0 MB hasta que los abrís"`), ayuda de perfiles movida a botón `?` con hover, lista de presets de CRMs reemplazada por autocompletado (`<datalist>`) en **Nombre**, y botones de inicio de sesión para **CRM Externo** y **Facebook Marketplace** agregados en *Opciones → Identidad e IA*.
  - Filas de **Últimos backups** clickeables para abrir su carpeta en el Explorador, y nombre del `.zip` generado usando el **nombre actual del perfil** (no `principal`).
  - **Onboarding guiado**: pantalla inicial con *"Abrir carpeta existente (`GestionInmobiliaria_Datos`)"* vs *"Crear nuevo perfil"* → datos de inmobiliaria/Gemini + accesos rápidos de inicio de sesión.
- **CRM Externo (`external_crm.rs`)**: botón **Apagar CRM Externo** corregido (destruye la ventana y libera RAM), barra de carga más visible (`4px`), pestañas conectadas hacia abajo con títulos congelados independientes por pestaña, prefetch al pasar el cursor, rueda del mouse para abrir/cerrar pestañas y atajos de teclado (`Ctrl+W`, `Ctrl+R`, `Alt+←/→`, `Ctrl+Tab`).
- **Asistente Facebook Marketplace (`fb_assistant.rs`, `fb_hud.html`, `facebook_assistant.js`)**: HUD acoplado magnéticamente sobre la ventana de Facebook (sin inyectar JS en el DOM), guía de primer inicio de sesión con botón para redirigir directo a crear publicación, y botón **Marcar Publicado + Recordatorio 7 días** bloqueado hasta pegar el link de la publicación.
- **Desinstalador de Windows (`src-tauri/windows/hooks.nsh`)**: ofrece 3 modos claros al desinstalar: **Solo programa (`.exe`)**, **Parcial** (borra datos/perfiles conservando configuración y clave Gemini) o **Total** (borra todo lo creado por HADRON).

## [1.6.1-nightly.4] - 2026-12-26
### Selector de Perfiles, Separación Configuración/Datos, Cifrado `HENC1` y Specs `v1.7.0`
- **Specs oficiales en `docs/specs/`**: creados `SPEC_01_CRITERIOS_Y_ARQUITECTURA_v1.7.md`, `SPEC_02_SELECTOR_PERFILES_Y_CIFRADO.md` y `SPEC_03_REFACTOR_FRONTEND_PROGRESIVO.md`.
- **Auditoría recursiva (`scripts/audit_hadron.py`)**: Anillos 1 y 3 actualizados a `os.walk()` para auditar subcarpetas modulares de `src-web/js/` (`core/`, `features/`, `ui/`) y `src-tauri/src/`.
- **Selector de Perfiles y Cifrado en Reposo (`src-tauri/src/profiles.rs`, `src-web/js/features/profiles/profile_manager.js`)**:
  - Separación entre **Rama Global** (`global/profiles_registry.json`, `global/backups_index.json`, tema, clave Gemini, CRMs externos) y **Rama por Perfil** (`profiles/<id>/` con su propia `cartera.db`, `propiedades/`, `notas/` y `backups/`), migrando de forma transparente `v1.6.x` al perfil **Principal** sin mover fotos ni romper rutas.
  - Contraseña opcional por perfil usando el motor `HENC1` (cifra `cartera.db`, notas `.md` y fotos al bloquear o cambiar de perfil) + **Código de Recuperación Único** (`HADRON-XXXX-XXXX-XXXX`) y bloqueo rápido `Ctrl+L` / por inactividad (5, 15 o 30 min).
  - Backups conscientes del perfil: los perfiles protegidos cifran automáticamente sus backups `.zip` y registran el historial en `global/backups_index.json`.

## [1.6.1-nightly.3] - 2026-12-26
### Correcciones críticas de QA, CRMs con pestañas y HUD flotante de Facebook Marketplace
- **Reutilización real de carpeta de datos (`commands.rs`, `storage.rs`)**: `cmd_pick_folder` ahora importa `datos_sistema/hadron_config.json` (datos empresariales, API Key de Gemini y CRMs externos) **antes** de guardar el nuevo puntero de carpeta, evitando repetir el asistente inicial.
- **Gemini sin modelos retirados (`hadron_api_bridge.js`, `index.html`)**: eliminados `gemini-2.0-flash` y `gemini-2.0-flash-lite` de la cascada de fallback y del selector de Opciones; cualquier perfil heredado se normaliza automáticamente a `gemini-2.5-flash`.
- **Persistencia de CRMs Externos + Pestañas + Indicador de carga (`external_crm.rs`, `external_crm.js`)**: corregida la hidratación al reiniciar HADRON; la ventana del CRM ahora iguala el tamaño de HADRON, intercepta enlaces `target="_blank"` / `window.open()` (fichas de Adinco) en pestañas reales, muestra barra de carga animada al iniciar sesión/navegar y ofrece el botón **Apagar CRM Externo** para destruir la ventana y liberar 100% de la RAM.
- **Facebook Marketplace: arrastre nativo de fotos + HUD flotante de 5 pasos (`fb_assistant.rs`, `fb_hud.html`, `facebook_assistant.js`)**: activado `disable_drag_drop_handler()` para permitir arrastrar fotos directo desde el Explorador de Windows hacia Facebook; los 5 pasos (copiando `mpSaleTitle` *"Título de venta"*, precio, descripción, tags y apertura de carpeta de fotos + **Deshacer / Rehacer paso**) ahora viven en una mini-barra flotante nativa (`hadron_fb_hud`) completamente fuera del DOM de Facebook (0% riesgo de bloqueo).
- **Limpieza de interfaz**: eliminados el bloque de vínculo CRM en *Datos y Documentación*, la barra *Puente CRM* y los campos duplicados en *Ficha de Publicación*, ubicando el Asistente Facebook Marketplace compacto al pie.

## [1.6.1-nightly.2] - 2026-12-26
### Eje B — Asistente Human-in-the-Loop para Facebook Marketplace
- **Ventana secundaria nativa anti-bloqueo** (`src-tauri/src/fb_assistant.rs`): abre Facebook Marketplace en WebView2 nativo con sesión persistente (`webview_sessions/facebook`), cero inyección de JavaScript en el DOM de Facebook, posicionamiento lateral derecho, instancia única reutilizable y destrucción completa al cerrar para liberar toda la RAM.
- **Asistente guiado de 5 pasos** (`src-web/js/features/publishers/facebook_assistant.js`): copia rápida con progreso visual (`0/5` → `5/5`) de título, precio numérico, descripción depurada, generador local determinístico de etiquetas (tags) y apertura directa de la carpeta de fotos para arrastrar manualmente.
- **Cierre y seguimiento integrados**: pegado rápido del link publicado (`mpFbLink`), marcado automático como `Publicado` con la fecha de hoy (`mpDate`) y creación en 1 clic de tarea de renovación/seguimiento a 7 días en el Calendario (`tasks`).

## [1.6.1-nightly.1] - 2026-12-24
### Eje A — Integración de CRMs Externos + Saneamiento Base (`v1.6.1` → `v1.7.0`)
- **Ventana secundaria persistente para CRMs argentinos** (`src-tauri/src/external_crm.rs`): apertura bajo demanda (0 MB en reposo) para Adinco, Tokko Broker, Xintel, KiteProp, MapaProp o 2clics, con sesión/cookies guardadas en `webview_sessions/crm_externo`, reutilización de ventana única, posicionamiento lateral derecho y liberación total de RAM al cerrar.
- **Acceso rápido y barra Puente CRM** (`src-web/js/features/publishers/external_crm.js`): configuración de perfiles en Opciones (`HadronConfig.external_crms`), menú desplegable `CRMs Externos` dentro del menú superior de CRM, campos `externalCrmUrl` y `externalCrmCode` por propiedad y copia rápida en 1 clic (código, dirección, precio, superficies y descripción).
- **Higiene y base arquitectónica (`v1.6.1` → `v1.7.0`)**: exclusión de `Microsoft/` en `.gitignore`, actualización de `AGENTS.md` con módulos actuales y Contratos de Datos, y carpeta modular `src-web/js/features/publishers/`.

## [1.6.0] - 2026-12-24
### Versión Estable `v1.6.0`
- **Reutilización transparente de carpeta de datos**: Al reinstalar o seleccionar una carpeta de trabajo que ya contiene configuración empresarial o API Key de Gemini (`datos_sistema/hadron_config.json`), HADRON importa automáticamente el perfil y evita volver a mostrar el asistente de datos empresariales/API.
- **Gemini resiliente (anti-cuota `429`)**: Cascada automática de modelos (`gemini-2.5-flash` → `gemini-2.5-flash-lite` → `gemini-2.0-flash-lite`) y fallback automático cuando la cuota de búsqueda web (`google_search`) está restringida en cuentas gratuitas de Google AI Studio.
- **Consolidación completa del ciclo `v1.6.0-nightly.1` → `.11`**:
  - Capturador de portales multi-URL con recordatorio ZonaProp, descarga paralela de fotos en segundo plano, recarga en vivo de cartelera y limpieza de recomendaciones/emails de consumidor.
  - Rediseño editorial de PDFs (Ficha Comercial con mapa visual y Ficha de Exposición con foto circular, canales minimalistas y análisis estratégico con Gemini) y Excel (tipografía `Calibri 9.5pt`, altura dinámica de filas y hoja `Notas` en Excel Global con vínculos entrantes/salientes).
  - Sincronización P2P Iroh no bloqueante, vinculación atómica bidireccional e hidratación limpia desde Android hacia Windows tras vaciar datos locales.
  - Mejoras Android (`FileProvider` con `fsync`, limpieza al desinstalar, modo móvil refinado).

## [1.6.0-nightly.11] - 2026-12-23
### Corrección de compilación Rust
- Actualizada la firma de `build_global_wb` en `src-tauri/src/exports.rs` para aceptar `Option<&WorkspaceStorage>`, resolviendo la llamada desde `export_excel_bytes_by_kind` (`E0061`).

## [1.6.0-nightly.10] - 2026-12-23
### Corrección de auditoría IPC (ANILLO-3)
- Corregida la invocación en `analyzeValuationStrategyWithGemini` (`src-web/js/hadron_api_bridge.js`) para usar `cmd_load_state` en lugar de `cmd_load_db`/`cmd_get_config`.

## [1.6.0-nightly.9] - 2026-12-23
### Sincronización P2P (Android ↔ Windows)
- **Comandos P2P no bloqueantes y vinculación atómica**: `cmd_p2p_create_ticket`, `cmd_p2p_pair_ticket` y `cmd_p2p_sync_now` corren en `spawn_blocking`; la vinculación valida persistencia en ambos extremos antes de responder `ok` y dispara la sincronización inicial en segundo plano para evitar bloqueos en "Vinculando y sincronizando".
- **Hidratación desde dispositivo con datos tras borrar Desktop**: Si una base local está vacía (0 registros) y el par remoto trae datos, `smart_merge` ignora tombstones locales y la sincronización manual/inicial fuerza envío completo (sin sonda vacía), transfiriendo todos los datos desde Android a Windows.
- **Refresco en tiempo real**: El evento `hadron:p2p-changed` actualiza la lista de pares y recarga la UI automáticamente al aplicar cambios remotos.

### Exportaciones Excel y PDF de Exposición
- **Legibilidad y ajuste dinámico de celdas Excel**: Tipografía `Calibri 9.5pt`, números/monedas sin salto de línea y altura de fila dinámica según el texto envuelto en todas las hojas.
- **Excel Global con hoja `Notas`**: Se agregó la 7.ª hoja (`Notas`) con Nombre, Categoría, Etiquetas, Vínculos Entrantes (`[[...]]`), Vínculos Salientes y fecha de actualización, sin volcar el texto interno completo.
- **PDF de Exposición — Tasación y Estrategia con Gemini + Web**: Se reemplazó el selector de plantillas fijas por los botones **Copiar notas de tasación** y **Analizar con Gemini** (con búsqueda web en tiempo real y fuentes consultadas).

## [1.6.0-nightly.8] - 2026-12-22
### Correcciones de tests Rust
- Agregado campo `skip_photos: None` en el test unitario de `WireHeader` en `p2p_sync.rs`.

## [1.6.0-nightly.7] - 2026-12-22
### Correcciones de compilación Rust
- Eliminada llamada `set_gridlines_visible` en `exports.rs` (las grillas ya vienen activas por defecto en `rust_xlsxwriter`).
- Agregado campo `skip_photos: None` en el inicializador `WireHeader` del emparejamiento P2P (`p2p_sync.rs`).
- Corregido uso calificado `regex::Regex::new` en `parser_media.rs` para eliminar `consultas@consumidor.gob.ar`.

## [1.6.0-nightly.6] - 2026-12-22
### Capturador de Portales y Cartera Local
- **Recordatorio ZonaProp**: Aviso en la barra de captura al detectar ZonaProp para abrir "Ver todas las fotos" y pulsar "Re-escanear".
- **Descarga de fotos en segundo plano**: Al capturar una propiedad la cola avanza al instante mientras las fotos se descargan en paralelo en Rust y actualizan la cartelera en vivo sin necesidad de `Ctrl+R`.
- **Navegación directa a Cartelera Local**: Al finalizar la cola ("Capturar y Finalizar"), el sistema redirige automáticamente a la cartelera local actualizada.
- **Limpieza de carruseles y textos**: Se excluyen fotos de secciones de recomendaciones ("Encontrá propiedades similares", "Más recomendaciones para vos") y se elimina `consultas@consumidor.gob.ar` de las descripciones.
- **Mapas y Roles de Clientes**: Habilitado `tile.openstreetmap.org` en CSP para mapas de fichas y PDF, y alineados los roles del formulario "Nuevo Cliente".

### Rediseño Editorial de PDFs y Exportaciones Excel
- **PDF Ficha Comercial**: Paleta editorial propia (azul marino, esmeralda para valores, dorado y sombras translúcidas), foto principal a ancho completo, galería centrada, `Medidas` limpias sin truncar, `Orientación/Operación` en terrenos, separadores `---` en Markdown, mapa visual debajo de especificaciones principales, sin links web en la descripción y sin páginas en blanco.
- **PDF Exposición a Clientes**: Miniatura circular de la propiedad en el encabezado, iconos vectoriales minimalistas por canal de consulta, estética unificada y submenú de *Observaciones de tasación y estrategia comercial* en la pestaña Seguimiento (con presets o opción *Ninguna*).
- **Exportaciones Excel**: Estética editorial unificada en todos los libros (Cartelera, Global, Calendario, Clientes, Consultas, Agenda Semanal y Vendido), con formato esmeralda en montos, etiquetas de estado, totales y corrección de campos faltantes en Excel Global.

### Android, Sincronización Inteligente y Optimización de RAM
- **Android**: Corrección de apertura de PDFs con `fsync` y validación previa vía `FileProvider`, eliminación de copias residuales en `Documents/HADRON` al desinstalar, y ocultamiento del calendario semanal roto en vista móvil (escritorio `>= 1024px` intacto).
- **Sincronización P2P inteligente**: Sync reactivo (debounce de 4 s tras cambios locales) y ahorro de datos móviles (en 4G/5G sincroniza solo base y notas sin descargar fotos pesadas, completando las fotos automáticamente al volver a Wi-Fi).
- **Consumo de RAM**: Caché LRU acotada de fotos en frontend (máx. 36 entradas + `lazy/async`), caché SQLite ajustada y runtime P2P con 1 hilo de trabajo.

## [1.6.0-nightly.5] - 2026-12-22
### Correcciones críticas de QA (PC + Android) y rediseño integral de PDFs
- **Capturador de portales WebView (`commands.rs`, `web_scraper.rs`):** Comandos de apertura/cierre pasados a modo asíncrono (`async fn`) eliminando el deadlock de WebView2 en Windows, con User-Agent de escritorio y cierre limpio.
- **Android — Cámara QR y apertura nativa de PDFs (`release-multiplatform.yml`, `hadron_v150_sync_hub.js`):** Permiso `CAMERA` en manifiesto, solicitud única al iniciar por primera vez + re-solicitud al escanear QR, `WebChromeClient.onPermissionRequest` en `MainActivity.kt`, y copia al caché de `FileProvider` con `ClipData` + `grantUriPermission` para abrir PDFs sin errores.
- **Contraseña de respaldos `.ZIP` (`hadron_v150_sync_hub.js`, `hadron_api_bridge.js`):** Campo compacto al exportar y modal seguro dentro de la app al restaurar respaldos cifrados.
- **Limpieza y rediseño editorial de los 2 PDFs (`constants.rs`, `pdf_export.rs`):** Eliminada carpeta de usuario `plantillas/`, estética adaptada al tema activo sin menciones a HADRON, renderizado Markdown de Gemini, fotos filtradas por categoría `General` con layout adaptativo vertical/horizontal, y mejoras en Exposición de Seguimiento.

## [1.6.0-nightly.1] - 2026-12-21
### Sprint A (T-01 y T-02) — Seguridad Base, P2P Confiable en 2 Fases y Vinculación por QR
- **Saneamiento y seguridad base (`Cargo.toml`, `tauri.conf.json`, `constants.rs`, `commands.rs`):**
  - Resuelto conflicto Git en `Cargo.toml` y sincronizado SemVer `1.6.0-nightly.1` en los 5 archivos del repositorio.
  - Activada Content Security Policy (CSP) en `tauri.conf.json` y lista blanca estricta de esquemas (`http`, `https`, `mailto`, `tel`) en `cmd_open_url`.
- **Motor P2P Iroh confiable y QR (`p2p_sync.rs`, `hadron_v150_sync_hub.js`, `hadron_v160_qr.js`):**
  - Refresco instantáneo de dispositivos vinculados en ambos equipos mediante evento IPC `hadron:p2p-changed` y retorno inmediato de `paired_peers`.
  - Corregido el estado trabado en *"App cerrada / En espera"* al limpiar `last_offline_peers` en sincronizaciones entrantes y distinguir timeouts de transferencia de dispositivos apagados.
  - Protocolo en 2 fases retrocompatible: convergencia inicial completa al vincular (reportando error real si falla en vez de silenciarlo) y sonda liviana de 0 bytes cuando no hay cambios locales.
  - Nueva vinculación por **código QR 100 % offline** (generador SVG local + escáner por cámara `BarcodeDetector` en PC y Android).

## [1.5.1] - 2026-12-21 (Versión Estable)
### Sincronización P2P definitiva, Tombstones de borrado y UX Móvil
- **Sincronización de tareas y borrados propagados (`storage.rs`, `backups.rs`, `p2p_sync.rs`, `hadron_v7_tasks_events.js`):**
  - Sellado automático de `updatedAt` al completar/desmarcar tareas o editar cualquier registro CRM/propiedad para que `smart_merge` replique los cambios al instante en el otro dispositivo.
  - Registro automático de **tombstones** (`tombstones` en SQLite/P2P) al eliminar clientes, consultas, propiedades, tareas o acciones semanales: los elementos eliminados ya no resucitan al sincronizar y la eliminación se propaga de forma segura entre PC y Android.
- **Conexión P2P estable y sin reinicios (`p2p_sync.rs`, `backups.rs`, `hadron_core_app.js`, `hadron_v150_sync_hub.js`):**
  - Cierre limpio de streams QUIC (`send_reply_and_wait`) que elimina `read error: connection lost` al vincular o sincronizar desde Windows hacia Android.
  - Hash canónico P2P independiente de la ruta local (`workspace_dir`) + refresco en caliente en memoria (`HadronHotRefreshFromDisk`) sin `window.location.reload()`.
  - Diferenciación clara entre **dispositivo con app cerrada / sin red** (aviso ámbar *"App cerrada / En espera"*) y **errores reales de sincronización** (rojo).
- **Corrector ortográfico y estabilidad (`hadron_spellcheck.js`, `hadron_v150_sync_hub.js`):**
  - Corregido `ReferenceError: updateCustomDictCount is not defined` → `updateDictCountBadge`.
  - Desactivado el corrector ortográfico (nativo y propio) en los campos de código P2P (`#p2pTicketInput` / `#p2pTicketOutput`).
- **Ajustes UX Desktop/Móvil (`hadron_v140_clients_workspace.js`, `hadron_v5_modules.js`, `hadron_mobile.css`):**
  - Selector de roles en *Crear nuevo cliente* unificado con el formato de píldoras de las fichas (sin superposición).
  - Agenda semanal en móvil: se oculta la tira visual de 7 días y se incorpora un selector directo de fecha calendario (`input[type="date"]`) con botón `+ Sumar acción` y feed del día.
  - Bloques de contenido móvil a ancho completo (*edge-to-edge*) sobre el fondo oscuro para aprovechar el 100 % de la pantalla (Escritorio `>= 1024px` 100 % intacto).

## [1.5.1-nightly.14] - 2026-12-18
### Agregado y Mejorado (Sprints A y B)
- **Sincronización automática P2P con Iroh (`p2p_sync.rs` + `hadron_v150_sync_hub.js`):** Motor QUIC cifrado de extremo a extremo (TLS 1.3) que funciona tanto en la misma Wi-Fi como por Internet/4G sin apps externas ni servidores de datos. Emparejamiento de 1 paso mediante código `hadron-p2p:v1:...`, intercambio bidireccional seguro sobre fusión inteligente de 3 vías (`smart_merge`), auto-sincronización al iniciar y al guardar cambios, y protección de claves privadas en `HadronConfig::sanitized_for_backup()`.
- **Viewport estático global (`hadron.css` + `hadron_mobile.css`):** Se extendió el ajuste de pantalla completa del Calendario a todas las vistas (Desktop y Android), eliminando el scroll global de página y dejando cada bloque con scroll interno independiente.
- **Formularios estilo Base de Datos / Ficha de Inspección (`hadron.css` + `hadron_mobile.css`):** Rediseño limpio de campos en Propiedades, Clientes, Consultas y Acciones (filas limpias con foco sutil y tarjetas agrupadas, optimizado especialmente para Android).
- **Agenda semanal móvil renovada (`hadron_v5_modules.js` + `hadron_mobile.css`):** Nueva tira semanal fija de 7 días (`L M X J V S D`) con navegación rápida (`‹`, `Hoy`, `›`), indicadores por categoría, chips de filtro y feed diario independiente con botón `+ Acción`.

## [1.5.1-nightly.13] - 2026-12-17
### Corregido y Documentado
- **Fix Rust CI (`E0597`) en `src-tauri/src/lan_sync.rs`:** Se guardó el resultado de `match found.lock()` en una variable local (`peers_out`) antes de retornar en `scan_subnet_tcp_peers` para liberar el `MutexGuard` antes del fin de alcance.
- **Guía `AGENTS.md` (Agentic Coding Token-Optimal):** Se agregó mapa de saltos por módulo, invariantes protegidos y protocolo de micro-sprints atómicos para minimizar consumo de tokens y facilitar reruns limpios.

## [1.5.1-nightly.12] - 2026-12-17
### Corregido y Mejorado
- **Sincronización LAN Wi-Fi Zero-Config:**
  - `lan_sync.rs`: envío de descubrimiento UDP por cada placa de red privada local + escaneo paralelo TCP `/24` en el puerto fijo `45892` como respaldo automático cuando el router o Android bloquean UDP broadcast/multicast.
  - `hooks.nsh`: creación automática de reglas entrantes de Windows Firewall (TCP `45892-45899` y UDP `45891`) al instalar y limpieza al desinstalar.
  - `release-multiplatform.yml`: inyección automática de permisos Wi-Fi/Multicast (`ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`, `usesCleartextTraffic`) y `WifiManager.MulticastLock` en el APK de Android.
- **Motor dinámico de Viewport y fixes Android:** Detección en vivo de pantalla (`visualViewport`, orientación, clase de pantalla y `safe-area` calibrado sin doble padding), eliminación de doble scrollbar y bloque negro en Fichas, y contención estricta de Notas sin desborde horizontal ni encogimiento de la píldora superior.
- **Calendario full-screen estático (Desktop y Móvil) + Viewport fluido:** La vista de Calendario se ajusta al 100% de la pantalla disponible con marco oscuro fino y sin scroll de página (grilla adaptable `1fr` para 5 o 6 semanas), manteniendo scroll interno únicamente en la cronología.

## [1.5.1-nightly.11] - 2026-12-17
### Corregido y Mejorado (Sprints A y B)
- **Desinstalador Windows (`hooks.nsh`):** Lee los punteros de ambos canales (`workspace_path.txt` y `workspace_path_nightly.txt`) antes de limpiar AppData y muestra un diálogo Sí/No para que el usuario elija si desea eliminar también la carpeta de datos en Documentos.
- **Menú hover *Archivos y Exportaciones*:** Respaldo CSS `:hover` + puente invisible de hover + `hadron-nav-dropdown-wide` + sincronización de estado activo en `hadron_v140_shortcuts_ux.js`.
- **Sincronización del Diccionario personal:** Volcado automático previo a exportar/enviar por LAN e hidratación inmediata de `localStorage` + contador de *Reiniciar diccionario* al restaurar completo, selectivo o por LAN.
- **Informe de Exposición PDF:** Se agregó la columna **Origen** a *Control Cronológico de Visitas Web* y el PDF se imprime/guarda automáticamente con la **dirección limpia de la propiedad** como nombre de archivo.
- **Limpieza de bloques obsoletos:** Se eliminaron *Almacenamiento Local Móvil* (`hadronAndroidStorageCard`) y *Sincronización Híbrida On-Demand* en Desktop y Móvil manteniendo el Diff Preview de 3 vías.
- **Panel minimalista de Migración y LAN:** Textos extensos movidos a botones `?`, fusión de *Subir paquete* y *Recuperación selectiva* en un único botón *Importar / Restaurar (.ZIP)* con todos los módulos marcados por defecto, y eliminación de referencias *"Estilo LocalSend / Blip"*.
- **Motor LAN Wi-Fi (`lan_sync.rs`):** Puerto TCP fijo preferido (`45892` con fallback `45893..45899`), detección priorizada de IP Wi-Fi real (`192.168.x.x`/`10.x.x.x`), descubrimiento UDP en 3 ráfagas (~1.8s) con broadcast de subred y diagnóstico claro ante bloqueos de Firewall.

## [v1.5.1-nightly.10] — Ajustes UX y Desinstalador Seguro de Windows

- **Desplegable *Archivos y Exportaciones* operativo:** Se registró `navArchivosWrap` → `navArchivosDropdown` en `hadron_v140_shortcuts_ux.js` para desplegar el submenú (*Importación, Excel y Logs* / *Sincronización y Backups*) al pasar el mouse o hacer clic, cerrándose automáticamente al elegir una vista.
- **Desinstalador Windows (`hooks.nsh`) sin borrado de datos:** El desinstalador NSIS ahora limpia únicamente cachés WebView2, AppData y registro, preservando siempre intacta la carpeta de datos del usuario (`GestionInmobiliaria_Datos`, `GestionInmobiliaria_Datos_nightly` o cualquier carpeta personalizada).
- **Botón minimalista para Logs:** Se reemplazó el botón de texto *Expandir logs* por una sola flecha (`chevron-down`) que rota al expandir o contraer el panel.
- **Opciones más limpias:** Se eliminó el bloque de texto aclaratorio sobre el traslado de backups en la ventana de Opciones.

## [v1.5.1-nightly.9] — Fix en Pruebas Unitarias de Backups (`cargo test`)

- **Fix `backups.rs` test (`E0061`):** Se agregó el 5.º parámetro `None` en la llamada de prueba unitaria a `restore_selective_backup_zip` (`backups.rs:1281`) para pasar `cargo test --lib` en CI tras superar `cargo check` limpio.

## [v1.5.1-nightly.8] — Hotfix de Compilación Rust (CI Pre-Estable)

- **Fix `backups.rs` (`E0061`):** Se eliminó el parámetro residual `None,` en la firma de `restore_selective_backup_zip` que impedía compilar en `cargo check` (CI). Todas las funciones nuevas de los Sprints 1–7 (`lan_sync.rs`, compresión automática en frío, espejo público `Documentos/HADRON/`, `Ctrl+K` unificado, visitas por origen y mejoras Android) compilan limpias y listas para pruebas previas a `v1.5.1` estable.

## [v1.5.1-nightly.7] — Sprint 7: Agenda Google Calendar en Android, Gráficos Responsivos y Espejo Público `Documentos/HADRON/`

- **Espejo público `Documentos/HADRON/` en Android:** Sincronización automática desde `app_data_dir` hacia `Documentos/HADRON/` (`exportaciones/`, `backups_manuales/`, `pdfs/` y `datos_espejo/hadron_data_espejo.json`) cada vez que guardás datos o exportás archivos, manteniendo la carpeta pública siempre actualizada con SQLite.
- **Excel y PDFs (Compartido y Exposición) operativos en Android:** Las exportaciones `.xlsx` se copian al espejo público `Documentos/HADRON/exportaciones/` y abren el menú nativo para abrir/compartir; los PDF Compartido y de Exposición se guardan en `Documentos/HADRON/pdfs/` y se comparten o descargan listos para imprimir sin fallos del WebView.
- **Agenda Semanal estilo Google Calendar en Android:** Nueva franja horizontal `Lun–Dom` con conteo por día + feed cronológico vertical filtrable y botón `+ Acción este día` (vista Escritorio `>= 1024px` intacta).
- **Gráficos semanales responsivos:** Se eliminó el desborde horizontal (`min-w-[420px]`) en los SVG de evolución semanal para que encajen al 100% en pantallas de teléfono.

## [v1.5.1-nightly.6] — Sprint 6: Buscador Unificado Ctrl+K, Visitas Web por Origen y Mejoras UX

- **Buscador unificado `Ctrl + K`:** Se integró el motor completo de búsqueda de cartera local, clientes y consultas con normalización de acentos y coincidencia multi-término sobre precios, barrios, características, servicios, descripciones y presupuestos (ej. buscar *"apto crédito"* muestra propiedades aptas con insignia `🏦 Apto crédito`).
- **Control de visitas web por origen y comparativa mensual:** Cada período ahora permite detallar el origen de las visitas (*Zonaprop, Argenprop, Mercado Libre, Instagram/Facebook, Web propia, WhatsApp* u otro), suma automáticamente los totales acumulados por origen y calcula la **comparativa mes a mes** (variación absoluta y porcentual respecto al mes anterior).
- **Agenda Semanal más limpia:** Se eliminó la botonera repetitiva de días (`wkDayButtonsStrip`). Ahora basta con hacer **doble clic en cualquier día del calendario semanal** o usar el botón *+ Registrar acción*.
- **Carpeta de fotos en pestaña Fotos:** Se trasladó el botón *Abrir carpeta de fotos* desde *Ficha de Publicación* a la pestaña *Fotos* de cada propiedad, con ícono de carpeta (`folder-open`).

## [v1.5.1-nightly.5] — Sprint 5: Servidor Local LAN Endurecido (Envío Directo PC ↔ Android)

- **Servidor Local LAN en Rust (`lan_sync.rs`):** Nuevo motor peer-to-peer local inspirado en LocalSend / Blip, 100% en biblioteca estándar Rust (sin servidores externos ni dependencias extra), integrado en *Archivos y Exportaciones → Sincronización y Backups*.
- **Descubrimiento automático por Wi-Fi local:** Beacon UDP multicast (`239.255.77.88:45891`) + fallback broadcast con botón *Buscar en Wi-Fi* y carga manual de IP/Puerto. Nunca difunde PINs ni datos privados.
- **Hardening de seguridad de 7 capas:** Apagado por defecto con auto-apagado tras 15 min de inactividad; aceptación estricta de IPs de red privada (RFC1918/loopback); PIN efímero de 6 dígitos por sesión validado con SHA-256 en tiempo constante; bloqueo automático por IP tras 5 intentos fallidos; límite de payload de 512 MB; verificación criptográfica SHA-256 del `.ZIP`; y confirmación manual obligatoria en el receptor que abre el **Diff Preview de 3 vías** antes de tocar SQLite.

## [v1.5.1-nightly.4] — Sprint 4: Sincronización, Paquetes de Migración y Compresión Automática en Frío

- **Sincronización y Backups unificados:** Se trasladó la gestión de respaldos desde *Opciones* hacia *Archivos y Exportaciones → Sincronización y Backups*, integrando el nuevo bloque de **Paquete de Migración Completo (.ZIP)** con botones dedicados (*Bajar paquete de migración*, *Subir paquete de migración* y *Recuperación selectiva por módulo*) en convivencia con la Sincronización Híbrida (Push & Pull con Diff Preview).
- **Compresión automática en frío con miniaturas livianas (por defecto):** Se eliminó el bloque manual de compresión y mantenimiento de *Opciones*. Al descartar una foto o marcar una propiedad como *Vendida* (conservando su portada en HD), HADRON archiva automáticamente los originales pesados en un `.zip` ultra comprimido (Deflate nivel 9 + `manifest_frio.json`) dentro de `archivo_frio/` y deja en su lugar una miniatura JPEG liviana para que la galería siga mostrándola sin romperse.
- **Restauración HD automática bajo demanda:** Si volvés a incluir una foto archivada en frío o reactivás una propiedad vendida, HADRON recupera automáticamente su archivo original HD desde `archivo_frio/` sin pérdida de calidad.

## [v1.5.1-nightly.3] - Sprint 3: Rediseño de Archivos y Exportaciones, Excel Global e Historial

### Novedades y mejoras
- **Menú desplegable en *Archivos y Exportaciones*:** el selector entre *Importación, Excel y Logs* y *Sincronización y Backups* ahora vive en un menú desplegable superior (igual que *Propiedades* y *CRM*), eliminando la barra duplicada de la vista principal y sincronizando el pill superior en móvil.
- **Receptor de archivos simplificado (2 botones):** unificación de los antiguos 4 botones en **Seleccionar carpeta para cargar** y **Seleccionar archivo a cargar** (con soporte integrado para PDF, HTML, `.ZIP`/`.7z`/`.RAR` y notas `.md` enrutadas directo a Notas) y eliminación del botón redundante de creación manual de propiedades.
- **Excel de Cartelera + Excel Global + Historial en `exportaciones/`:** renombrado de *Excel Ejecutivo* a **Excel de Cartelera de Propiedades**, nuevo **Excel Global** (`EXCEL_GLOBAL_*.xlsx`, 7 hojas con todas las bases del CRM en un solo libro) y bloque **Historial de Exportaciones** que lista únicamente los `.xlsx` presentes en `exportaciones/` con apertura directa y acceso a carpeta.
- **Centro de Logs minimizable:** el visor de logs ahora inicia contraído por defecto con botón de expandir/minimizar para priorizar el receptor de archivos y el exportador de Excel.

## [v1.5.1-nightly.2] - Sprint 2: Correcciones Quirúrgicas Solo Android (Propiedades, CRM, Notas y Calendario)

### Correcciones (aisladas en `html[data-viewport="mobile"]`, Escritorio sin cambios)
- **Propiedades móvil limpia:** oculta la topbar heredada de escritorio (textos sueltos *Fichas / Base de Datos* y contador numérico flotante) y corrige `.hadron-prop-grid:not(.hidden)` para que al elegir **Base de Datos** se oculte correctamente la Cartera Local.
- **Clientes y Consultas Master → Detail:** enrutamiento de clics de tarjetas por `window.HadronClientsWorkspace.openClientTab` / `window.HadronInquiriesWorkspace.openInquiryTab`, sincronización limpia al abrir fichas desde **Base de Datos** (sin bloque negro debajo y volviendo a la vista exacta de origen), y botones de tipo/rol de cliente alineados con `flex-wrap` en el alta de nuevo cliente.
- **Interconexiones sincronizadas:** al tocar una propiedad o consulta vinculada desde una ficha, se cierra el detalle actual, se actualiza la barra superior e inferior móvil (`syncChrome`) y se abre la ficha destino a pantalla completa.
- **Notas táctiles corregidas:** corregido el selector `[data-open-note]` para que tocar cualquier nota abra el editor a pantalla completa, y el pill superior de Notas alterna entre el panel lateral de categorías/notas y la nota abierta.
- **Calendario a ancho completo y Objetivos sin scroll:** ajustado el ancho edge-to-edge del calendario en Android y eliminada la barra de scroll interna en las barras de progreso de Proyectos de Negocio.

## [v1.5.1-nightly.1] - Sprint 1: Auditoría Integral de Backups y Fix PDF Exposición

### Correcciones y mejoras
- **Diccionario ortográfico en Backups (`spell_custom_dict`):** `saveStateToDisk` ahora persiste el diccionario personalizado en SQLite en cada guardado y antes de exportar backups, y lo sincroniza automáticamente en restauración completa y selectiva.
- **Datos de Inmobiliaria y Matrícula en Backups (`hadron_config.json`):** los cambios desde Opciones o PDF Compartido ahora se guardan en `hadron_config.json` y se consolidan antes de empaquetar el `.ZIP`; además la restauración selectiva y de sincronización restauran la configuración preservando la ruta local del dispositivo.
- **Barra de progreso y recarga instantánea al cargar Backups:** barra porcentual por etapas (lectura de `.ZIP`, verificación SHA-256, restauración SQLite/fotos/notas/configuración/diccionario y recarga completa en memoria) con invalidación de caché visual y resumen fiel con conteos reales de todos los módulos.
- **PDF Exposición sin barra de tareas móvil (`@media print`):** reglas de alta especificidad en `hadron_mobile.css` ocultan la barra inferior de Android, el pill superior, el botón flotante de tareas y el padding móvil al exportar o imprimir PDFs.

## [v1.5.0-b] - Fix de compilación Rust en `preview_sync_diff_bytes`

### Correcciones
- **Fix `cargo check` (`src-tauri/src/backups.rs`):** desempaquetado correcto de `entry.name().map_err(|e| e.to_string())?.replace('\\', "/")` en `preview_sync_diff_bytes` para compatibilidad con el `Result<Cow<'_, str>, ZipError>` del crate `zip`.

## [v1.5.0-a] - Corrección de Auditoría CI y Empaquetado Limpio

### Correcciones
- **Limpieza y validación de `src-tauri/tauri.conf.json`:** regenerado en JSON estricto sin conflictos de merge, manteniendo versión SemVer válida (`1.5.0-a`) y título de ventana estático (`HADRON — CRM Inmobiliario Local`).
- **Blindaje de `scripts/audit_hadron.py`:** ahora detecta automáticamente marcadores de conflicto Git (`<<<<<<<` / `>>>>>>>`) en el Anillo 1 y reporta errores de JSON en `tauri.conf.json` sin lanzar *tracebacks* crudos en el Anillo 2.

## [v1.5.0] - Release Estable Multiplataforma (Android Mobile UX + Dual Viewport + Sincronización Híbrida On-Demand)

### Novedades consolidadas (Sprints 1 a 6)
- **Centro de Sincronización Híbrida On-Demand (`hadron_v150_sync_hub.js` + `cmd_sync_preview_zip` / `cmd_sync_preview_bytes` / `cmd_sync_apply_zip`):**
  - Nueva subpestaña **`🔄 Sincronización`** dentro de *Archivos y Exportaciones* con modo híbrido (*Paquete / Nube Personal* + *Carpeta Sincronizada / LAN Wi-Fi*).
  - **Push & Pull con Diff Preview de 3 vías:** analiza el paquete `.ZIP` entrante (verificando `SHA-256`) y muestra exactamente cuántos registros son nuevos, cuáles son más recientes en el paquete y cuáles están protegidos localmente antes de escribir un solo byte.
  - **Fusión Inteligente (`smart_merge`):** protege automáticamente registros locales con fecha de modificación más nueva y crea un snapshot preventivo antes de aplicar cambios.
  - **Política móvil de fotos (`Solo Wi-Fi` vs `Wi-Fi + Datos móviles`):** cuando el teléfono usa datos móviles con *Solo Wi-Fi* activo, omite automáticamente las fotos pesadas (`no_photos`) mientras sincroniza todos los archivos livianos (Propiedades texto, Clientes, Consultas, Agenda, Tareas, Ventas y Notas `.md`).
- **Experiencia Android y Dual Viewport (`< 1024px` vs `>= 1024px`):**
  - Motor `data-platform` / `data-viewport`, Compact Top App Bar con píldora contextual, Bottom Tab Bar fija (`>= 48px`, `safe-area-inset-bottom`) y Bottom Sheets táctiles con gesto *swipe-down*.
  - Flujo *Master → Detail* pantalla completa con `← Volver` en Propiedades, Clientes, Consultas y Notas, tarjetas táctiles con 1 toque a WhatsApp/Llamar y soporte nativo del botón/gesto Atrás de Android (`popstate`).
  - Cámara trasera directa (`capture="environment"`), optimización GPU 60 FPS (*lazy-loading* + `content-visibility: auto`), Notas `100dvh` con barra Markdown fija sobre el teclado virtual (`visualViewport`) y Drawer de Tareas con contador en vivo.
- **Correcciones y Gobernanza Open-Source:**
  - Fix de **Abrir carpeta** en Windows (`cmd_open_path` con `CommandExt::raw_arg`) para rutas con espacios.
  - Documentación open-source actualizada al estándar GPL-3.0 (`README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md` y toda la carpeta `docs/`).

## [v1.5.0-nightly.5] - Sprint 5 (Notas Móvil 100dvh + Teclado Virtual, Calendario Táctil y Drawer de Tareas)

### Cambios principales
- **Notas Markdown adaptadas a móvil (`hadron_v150_mobile_workspace.js` + `hadron_mobile.css`):** flujo *Master → Detail* a pantalla completa (`100dvh`) con barra superior fija **`← Notas` + Guardar** y barra táctil de formato Markdown (`H1`, `H2`, `B`, `I`, `• Lista`, `☑ Tarea`, `[[CRM]]` y `⌨ ▾`) acoplada dinámicamente sobre el teclado virtual de Android vía `window.visualViewport`.
- **Calendario táctil optimizado:** celdas de día de fácil toque con desplazamiento suave automático hacia la cronología del día seleccionado en pantallas chicas.
- **Drawer de Tareas y Proyecto de Negocios:** animación deslizante fluida, badge contador de tareas pendientes en vivo sobre el botón flotante (**FAB**) y cierre nativo mediante el botón/gesto Atrás de Android (`popstate`).

## [v1.5.0-nightly.4] - Sprint 4 (Integración Nativa Android: Cámara/Galería, Almacenamiento y Rendimiento 60 FPS)

### Cambios principales
- **Cámara nativa directa en Propiedades (`hadron_v150_android_native.js`):** nuevo botón táctil **`📸 Tomar foto`** en la pestaña *Fotos* y en el modal *Nueva Propiedad* (`capture="environment"`), conectado directamente al flujo de guardado físico por carpetas (`fotos/general/`).
- **Tarjeta de Almacenamiento Local Móvil y Detector de Red:** visible en *Archivos y Exportaciones* en viewport móvil con estado en vivo de conexión (**Wi-Fi activo**, **Datos móviles 4G/5G** o **Offline**), accesos táctiles directos a **Exportar `.ZIP`** y **Restaurar `.ZIP`**, y ocultamiento automático en Android de botones exclusivos del Explorador de Windows.
- **Optimización GPU y memoria en WebView Android:** *lazy-loading* estricto (`loading="lazy"`, `decoding="async"`) en galerías y listas, `content-visibility: auto` en carteleras largas y reducción de `backdrop-filter` costosos para mantener un scroll fluido a 60 FPS.

## [v1.5.0-nightly.3] - Sprint 3 (Flujo Master → Detail Mobile + Tarjetas Táctiles 1-Toque WhatsApp/Llamar)

### Cambios principales
- **Master → Detail a pantalla completa (`hadron_v150_master_detail.js` + `hadron_mobile.css`):** en viewport móvil (`< 1024px`), al tocar una ficha en **Propiedades**, **Clientes** o **Consultas** (o abrirla desde la Base de Datos / búsqueda global), el detalle se desliza a pantalla completa con barra fija superior **`← Volver`** y ocultamiento automático de la barra multi-pestaña desktop (`Ctrl+W`) y la barra inferior.
- **Acciones rápidas a 1 toque (WhatsApp y Llamar):** botones táctiles directos en las tarjetas de **Clientes** y **Consultas** y en la barra superior de la ficha abierta (normalización automática de prefijo argentino `549` para `wa.me` y apertura nativa vía `cmd_open_url` / `tel:`).
- **Soporte nativo del gesto/botón Atrás de Android (`popstate`):** deslizar o presionar Atrás en el celular cierra limpiamente el detalle o el *Bottom Sheet* activo volviendo al listado en lugar de salir de la aplicación.

## [v1.5.0-nightly.2] - Sprint 2 (Fix Explorador Windows en rutas con espacios + Gobernanza Open-Source y Docs)

### Correcciones
- **Fix "Abrir carpeta" en Windows (`cmd_open_path`):** corregido el fallo que hacía que Windows Explorer abriera *Documentos* al revelar backups o archivos en rutas con espacios (ej. `...\proyecto HADRON\HADRON_Backup_....zip`). Ahora usa `CommandExt::raw_arg` con formato nativo `/select,"<ruta>"`, normaliza barras invertidas, elimina el prefijo `\\?\` y hace fallback seguro a la carpeta padre si el archivo ya no existe.

### Documentación y Estándares Open-Source
- Actualización integral al estándar actual de software libre (**GNU GPL v3.0**) de `README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md` y toda la carpeta `docs/` (`ARCHITECTURE.md`, `BACKUP_POLICY.md`, `DATA_SCHEMA.md`, `IPC_CONTRACTS.md` con los 40 comandos IPC verificados, flujo dual Windows + Android y reglas para agentes de IA).

## [v1.5.0-nightly.1] - Sprint 1 (Motor de Viewport y Navegación Mobile Android/Desktop)

### Cambios principales
- **Motor de Viewport y Plataforma (`hadron_v150_mobile_shell.js` + `hadron_mobile.css`):** detección automática `html[data-platform="android|ios|desktop"]` y `html[data-viewport="mobile|desktop"]` (`< 1024px`) con cero impacto sobre el escritorio (`>= 1024px`).
- **Bottom Tab Bar fija en zona del pulgar (Material 3 / Instagram / WhatsApp Business):** barra inferior nativa con 5 destinos principales (**Propiedades**, **CRM**, **Calendario**, **Notas** y **Archivos**), áreas táctiles `>= 48px`, indicador píldora activo y respeto automático de `env(safe-area-inset-bottom)`.
- **Compact Mobile Top App Bar (Airbnb / WhatsApp Business):** oculta la barra superior desktop de hover-dropdowns en móvil y la reemplaza por una píldora interactiva central (*Sección · Sub-vista*) junto a botones táctiles de **Buscar** y **Opciones**.
- **Bottom Sheet táctil con gesto *swipe-down* (Uber / Airbnb):** hoja deslizable para alternar con un pulgar entre **Fichas / Base de Datos / + Nueva Propiedad** en Propiedades y entre **Clientes (Fichas / Base)**, **Consultas (Fichas / Base)**, **Agenda Semanal**, **Ventas** y **Speech** dentro del CRM.
- **Compilación dual Windows (.exe) + Android (.apk):** lista para pruebas simultáneas en ambos dispositivos desde el tag `v1.5.0-nightly.1`.

## [v1.4.3] - Release Estable Multiplataforma

### Cambios consolidados
- **Visor de Logs Diagnósticos:** el botón **Actualizar** ahora recarga con feedback visual, sello horario/contador y posiciona automáticamente el scroll en la última línea registrada.
- **Motor físico de fotos y botón `Refrescar y ordenar fotos` (`cmd_sync_property_photos`):** búsqueda recursiva insensible a mayúsculas, invalidación de caché de miniaturas, guardado inmediato al descartar/categorizar y botón dedicado para releer la carpeta de la propiedad y distribuir todas las imágenes en `fotos/<categoría>/` (`fotos/general/` por defecto) y `fotos/descartadas/`.
- **Modo Selección seguro + `Shift + Clic` en Base de Datos:** selección por tramo sobre el orden visible y bloqueo de apertura de ficha mientras el modo selección está activo (clic en cualquier parte de la fila suma/quita la selección sin missclicks; **Salir de selección** o `Esc` restablece la apertura normal).
- **Rediseño de Agenda Semanal:** ventana flotante contextual al tocar cualquier día de la franja **Lun–Dom**, la semana activa o `+ Registrar acción`, multiplicador de **Cantidad** (por defecto `1`) y nueva vista **`📊 Gráficos`** con KPIs, barras apiladas de las últimas 10 semanas y ranking de acciones.
- **Preparación CI para v1.5.0 (Windows + Android):** el workflow `release-multiplatform.yml` compila automáticamente **Windows (.exe) y Android (.apk)** tanto en releases estables como en las próximas versiones `nightly` de `v1.5.0`.

## [v1.4.3-nightly] - Sprint 3 Completo (Agenda Semanal Flotante + Multiplicador + Gráficos)

### Cambios principales
- **Ventana flotante de carga en Agenda Semanal:** la botonera de *Contactación / Seguimientos / Comercialización*, vinculación (cliente, propiedad, consulta o nota) y observaciones salió del cuerpo fijo de la pantalla y ahora se abre en un modal flotante al hacer clic en cualquier día de la semana (franja Lun–Dom), en la semana activa o en el botón `+ Registrar acción`.
- **Multiplicador de cantidad de acciones:** nuevo campo `Cantidad` (por defecto `1`, hasta `50`) para duplicar automáticamente una acción repetida en registros independientes.
- **Vista de Gráficos de Actividad Semanal (`📋 Tablero semanal` / `📊 Gráficos`):** KPIs de actividad, gráfico de barras apiladas por categoría de las últimas 10 semanas y ranking de acciones más realizadas (100% offline en SVG).

## [v1.4.3-nightly.2] - Sprint 2 (Modo Selección Seguro + Selección por Tramo Shift+Clic en Base de Datos)

### Cambios principales
- **Selección por tramo (`Shift + Clic`) en Base de Datos de Propiedades:** seleccionar una fila y hacer `Shift + Clic` en otra marca o desmarca automáticamente todo el tramo comprendido sobre el orden visible actual.
- **Bloqueo de apertura de ficha en Modo Selección:** al activar **Seleccionar** o tener al menos una casilla tildada, hacer clic en cualquier parte de una fila suma o quita esa propiedad de la selección sin sacarte de la tabla por missclick. Al tocar **Salir de selección** (o presionar `Esc`), la tabla vuelve a abrir fichas con normalidad.

## [v1.4.3-nightly.1] - Sprint 1 (Logs Auto-Scroll + Motor Físico de Fotos + Botón Refrescar Fotos)

### Cambios principales
- **Visor de Logs (`#btnRefreshLogs` + `#logViewerBox`):** el botón **Actualizar** ahora recarga con feedback visual, sello horario de última lectura y posiciona automáticamente el scroll en la última línea registrada.
- **Movimiento físico confiable de fotos:** búsqueda recursiva insensible a mayúsculas dentro de `propiedades/<carpeta>`, invalidación de caché de miniaturas y guardado inmediato al descartar o cambiar categoría.
- **Nuevo botón `Refrescar y ordenar fotos` (`cmd_sync_property_photos`):** relee la carpeta de la propiedad en disco, detecta imágenes nuevas copiadas manualmente y distribuye todas las fotos en `fotos/<categoria>/` (por defecto `fotos/general/`) y `fotos/descartadas/`.

## [v1.4.2] - Corrección de Compilación Rust + Guía de Atajos en Opciones

### Cambios principales
- **Corrección de compilación Rust (`cargo check`):**
  - `src-tauri/src/backups.rs`: se corrigió el identificador `rel_path` y la llamada a `is_already_compressed_media` al contabilizar imágenes empaquetadas y restauradas.
  - `src-tauri/src/parser_media.rs`: se corrigió la decodificación de entidades HTML usando `decode_html_entities` al extraer descripciones completas desde `__NEXT_DATA__` y JSON-LD.
- **Nueva pestaña `⌨️ Atajos` en Opciones:** Referencia completa y categorizada de todos los atajos de teclado y mouse de HADRON (Navegación y Búsqueda, Fichas/Notas/Acciones y Editor Markdown).

## [v1.4.1] - Release de Correcciones e Integridad de Cartera

### Cambios principales
- **Título de ventana estático:** `tauri.conf.json` ahora usa el título permanente `HADRON — CRM Inmobiliario Local` sin versiones ni etiquetas `(Nightly)`.
- **Limpieza física al eliminar propiedades y backups precisos:**
  - Eliminar propiedades (individual o masivo) borra automáticamente su carpeta física `propiedades/<carpeta>` en disco con validación anti-path-traversal.
  - Al exportar o restaurar backups, solo se empaquetan, restauran y contabilizan imágenes pertenecientes a propiedades activas, eliminando carpetas residuales y corrigiendo el conteo de fotos restauradas.
- **Títulos comerciales inteligentes (`Apto Crédito`, `Cochera`, `Apto Permuta`):**
  - Detección estricta de negaciones (`Apto crédito: No`, `No apto crédito`, `Permuta: No`, `Cocheras: 0`, `Sin cochera`).
  - Se evita etiquetar `APTO CRÉDITO` en terrenos/lotes/cocheras y se evita `CON COCHERA` cuando la propiedad ya es una cochera o un terreno.
  - Detección y visibilidad destacada de `APTO PERMUTA` en el título de publicación.
- **Organización física de fotos por categoría y `descartadas/`:**
  - Las fotos subidas o ingeridas se guardan por defecto en `fotos/general/` (o `fotos/descartadas/` si ingresan descartadas).
  - Cambiar de categoría o descartar/restaurar una foto mueve el archivo físicamente a `fotos/<categoria>/` o `fotos/descartadas/` manteniendo compatibilidad total con rutas heredadas.
- **Descripciones completas sin cortes:** Extracción de la descripción íntegra desde `__NEXT_DATA__` (Adinco / portales Next.js) y JSON-LD, y ajuste del sanitizador para no truncar texto ante subtítulos internos como `UBICACIÓN`.
- **Speech & Mensajería:** Categorías centradas visualmente con pastillas de color diferenciado y borde superior acentuado por categoría.

## [v1.4.0] - Release Estable Multiplataforma
- **Workspace Dual Multi-Pestaña en todo el CRM:** vistas unificadas `Fichas` (Cartelera + Ficha multi-pestaña conectada) y `Base de Datos` (con exportación nativa `.xlsx`) en **Propiedades**, **Clientes** y **Consultas y Búsquedas**.
- **Barra superior deslizable Principal ↔ CRM:** transición vertical limpia con flecha minimalista `↑` y subrayado deslizante animado (`#crmNavUnderline`) idéntico al menú principal, con desplegables `Fichas / Base de Datos` en Propiedades, Clientes y Consultas.
- **Pulido visual y correcciones finales v1.4.0:**
  - Eliminación del botón `+ Nota de Cliente` en el encabezado de ficha (se conserva `+ Crear nota con su nombre` en la sección de notas relacionadas).
  - Avatares ilustrados SVG offline de clientes ampliados (`44px`/`52px`) con 10 peinados, lentes, barba opcional y mayor variedad cromática.
  - Eliminación del parpadeo negro al cambiar de vistas, animación simétrica de cierre en el panel lateral derecho y al cerrar pestañas (`Ctrl+W`, `X` o ruedita del mouse).
  - Corrección del desfasaje de fechas en Agenda Semanal por zona horaria UTC-3 (uso estricto de fecha local).
  - Corrección del borde izquierdo oscuro en carteleras de Clientes y Consultas (reemplazo de `divide-y` por `border-b`) y carteleras más angostas (`col-span-3 / col-span-9`).
  - Ícono de **Archivos y Exportaciones** corregido (`shrink-0 w-4 h-4`).
- **Configuración y Backups completos:** bloque unificado **Datos empresariales y API Gemini** sin defaults hardcodeados en el código; respaldo y restauración integral de configuración, notas precargadas, fotos y diccionario.
- **Documentación actualizada:** `AGENTS.md` y `CONTRIBUTING.md` renovados para el ciclo **v1.5.0 (Android y Dual Viewport Desktop/Mobile)**.

## [v1.4.0-nightly.5] - Nightly Windows (Barra CRM Deslizable + Rediseño Clientes/Consultas + Avatares SVG + Multi-vínculos)
- **Barra superior deslizable Principal ↔ CRM:** al hacer clic en **CRM**, las pestañas principales se deslizan hacia arriba y suben en la misma posición `↑` (volver) + **Clientes**, **Consultas**, **Agenda**, **Ventas** y **Speech**, con menús desplegables glass `Fichas / Base de Datos` en **Clientes** y **Consultas**.
- **Rediseño unificado de Clientes y Consultas:** eliminación de cabeceras muertas, barras de Base de Datos estilo Propiedades con botón **Exportar Excel**, vista **Fichas** unificada (cartelera compacta + ficha multi-pestaña), buscador integrado en cartelera (sin filtro `Calif.:` en Fichas de Clientes), avatares SVG determinísticos de personajes dibujados para cada cliente, fechas legibles (`Dom 13, Diciembre 2026`) y badges diferenciados por color para medio, tag y tipo de negocio.
- **Nueva Consulta y Ficha multi-vínculo:** campo **Título de la búsqueda** en el alta, soporte para sumar varias propiedades consultadas y varios clientes vinculados tanto al crear como al editar (movido a **Clientes vinculados** con `+ Vincular cliente`), y eliminación del botón duplicado `Nueva nota` junto a `Guardar cambios`.
- **Configuración unificada y sin datos predeterminados:** bloque único **Datos empresariales y API Gemini** en Opciones; datos de la inmobiliaria y matrícula vacíos por defecto en el programa y guardados/restaurados automáticamente vía backups.
- **Fix de scroll en pestañas:** eliminación del scrollbar/desplazamiento al abrir pestañas en la vista de Fichas de Propiedades, Clientes y Consultas.

## [v1.4.0-nightly.4] - Nightly Windows (Corrección Fichas CRM + Diseño Compacto + Keybinds + Backup Config + Animaciones)
- **Fix crítico Fichas en Clientes y Consultas:** se incorporaron los scripts `./js/hadron_v140_clients_workspace.js` y `./js/hadron_v140_inquiries_workspace.js` en `index.html` y se sumó un control automático de scripts huérfanos al Anillo 3 de auditoría.
- **Reajuste de diseño y aprovechamiento vertical:** sub-pestañas de CRM y switch `Fichas / Base de Datos` de Propiedades integrados en menús desplegables glass bajo la barra superior; resumen de métricas CRM reubicado al pie; botón `+ Nueva` integrado en el encabezado de **Cartera local**; bloque de Propiedades unificado y márgenes superiores reducidos en todas las pestañas.
- **Pestañas conectadas y animaciones 60fps:** pestañas multi-ficha conectadas visualmente a la ficha inferior con barra de acento animada, transición suave al cambiar entre `Fichas ↔ Base de Datos` y pestañas principales, y colapso más fluido del panel lateral derecho.
- **Backup completo de configuración:** guardado y restauración automática de inmobiliaria, matrícula, preferencia de incluir matrícula en PDF compartido, prefijo propio, dominio y API Key/modelo de Gemini.
- **Atajos de teclado y cierre con ruedita:** `Ctrl + W` y clic de ruedita cierran pestañas abiertas (Propiedades, Clientes, Consultas y Notas); además se sumaron `Ctrl + S`, `Ctrl + Tab` / `Ctrl + Shift + Tab`, `Alt + 1..5`, `Alt + N` y `Ctrl + B`.

# Changelog — HADRON CRM Inmobiliario

## [1.4.0-nightly] - 2026-12-13 (Candidata Nightly Windows — Sprint 4 completo)
### Rediseño de Seguimiento de Consultas y Búsquedas + Integración Global
- **Doble vista en Consultas y Búsquedas (`Base de datos de Seguimiento` + `Fichas`)**: en *Fichas* se incorpora la *Cartelera de Seguimientos* (fecha, lead, medio, tag y título de búsqueda) y a la derecha una ficha multi-pestaña editable.
- **Relacionalidad completa en Ficha de Seguimiento**: muestra **Clientes vinculados** (con salto directo a su ficha), **Notas relacionadas** (con botón para crear nota nueva desde la consulta) y **Coincidencias con la cartera** (con miniatura, clic para abrir en Propiedades → Fichas y botón **Quitar** persistente con opción de restaurar).
- **Buscadores y navegación unificados**: `Ctrl+K`, tablas y saltos entre entidades abren directamente las fichas correspondientes en el nuevo sistema de pestañas múltiples de Propiedades, Clientes y Consultas.

## [1.4.0-nightly.3] - 2026-12-13 (Preliminar Windows — Sprint 3)
### Rediseño de Clientes (Multi-rol + Doble Vista Base de Datos / Fichas Multi-Pestaña)
- **Nombre de pestaña limpio**: se quitó `(A/B/C)` del título de la pestaña de Clientes conservando intactos la calificación y el filtro rápido `A / B / C`.
- **Roles múltiples acumulables**: ahora un cliente puede combinar varios roles (`Vendedor`, `Comprador`, `Locador`, `Inquilino`, `Referido / Indirecto`) con retrocompatibilidad completa en SQLite y backups.
- **Doble vista en Clientes (`Base de datos de Clientes` + `Fichas`)**: en *Fichas* se muestra la *Cartelera de Clientes* a la izquierda (nombre, calificación, roles, cantidad de propiedades y consultas) y a la derecha una ficha multi-pestaña editable con **Propiedades vinculadas** (miniatura y datos estilo cartera local), **Consultas/Búsquedas**, **Notas donde se menciona** y botón para crear una nota con el nombre del cliente.

## [1.4.0-nightly.2] - 2026-12-13 (Preliminar Windows — Sprint 2)
### Rediseño de Propiedades (Fichas Multi-Pestaña + Base de Datos)
- **Estética limpia estilo Notas**: eliminada la barra de 4 contadores superiores en Propiedades para priorizar el espacio de trabajo.
- **Fichas con pestañas múltiples abiertas (`HadronPropTabs`)**: ahora se pueden abrir, editar y comparar varias propiedades a la vez desde una barra superior de pestañas con cierre individual, manteniendo intactos formularios, subida de archivos, fotos, exposición, seguimiento y mapa SIG.
- **Criterios detectados de búsqueda en Cartera local**: al filtrar en la cartera local se muestran debajo del buscador los chips de criterios detectados (moneda, rango de precio y términos interpretados).
- **Base de Datos enfocada en edición en lote y Excel Ejecutivo**: incorporado el botón **Abrir en Fichas** para abrir varias propiedades seleccionadas como pestañas simultáneas, y acotada la edición en bloque a **Estado de publicación** (`Pendiente`, `Publicado`, `Pausado`, `Vendido`), **Mercado** (`Disponible`, `Reservada`, `Vendida`, `Alquilada`, `Retirada`) y **Cambio de prefijo** (conservando la numeración).

## [1.4.0-nightly.1] - 2026-12-13 (Preliminar Windows — Sprint 1)
### Corregido y Mejorado
- **Precarga automática de Notas al iniciar y tras restaurar backups**: las conexiones y menciones de Clientes y Consultas aparecen disponibles de inmediato sin necesidad de abrir primero la pestaña Notas.
- **Animaciones restauradas en Metas Anuales y Salario Mensual Promedio**: animación fluida `0% -> valor` con efecto *shimmer* sutil al renderizar las barras de progreso.
- **Selector nativo "Guardar como..." al crear backups (.ZIP)**: ahora pregunta dónde guardar el respaldo (sugiriendo Escritorio/Documentos fuera de la carpeta de datos), incorpora aviso preventivo en Opciones y alerta si se guarda dentro de la carpeta de datos que podría borrar el desinstalador.
- **Notas vinculadas con nombre real de Cliente y Consulta**: corregida la lectura de estado en `openOrCreateEntityNote` para que tanto el título de la nota como el enlace (`[[client:...]]` / `[[inquiry:...]]`) muestren siempre el nombre real del Cliente o de la Consulta.

## [1.3.5a] - 2026-12-11
### Corregido (CI / Compilación Rust)
- Corregido `E0425` (`pending_media` faltante en el alcance de `restore_selective_backup_bytes` en `src-tauri/src/backups.rs`) y eliminada la declaración duplicada en `restore_manual_backup_bytes` para compilar limpio con 0 errores y 0 advertencias.

## [1.3.5] - 2026-12-11
### Corregido y Mejorado
- **Confirmación real dentro de Tauri al eliminar en bloque**: corregido el bug de borrado previo a la confirmación en Propiedades y Notas; ahora espera confirmación nativa in-app (`HadronConfirm`) antes de borrar.
- **Edición en bloque rediseñada y checkboxes circulares**: simplificada la barra masiva de propiedades (Estado de publicación, Mercado y Cambio de prefijo conservando numeración), eliminado el botón "Limpiar" y estilizados los casilleros con estética circular Cupertino.
- **Origen propio por prefijo con o sin guión**: normalizado `RAGUSA-` / `RAGUSA` en Rust y JS, con recálculo instantáneo al guardar Opciones.
- **Formularios de Consultas y `Ctrl+K`**: corregida la grilla de 2 columnas del modal de Nueva Consulta / Matching, reubicado el buscador a la izquierda del botón `+ Nueva Consulta`, y `Ctrl+K -> Nuevo Cliente` abre directamente el formulario de alta.
- **Parser de portales, códigos automáticos y orientación**: operación priorizada desde URL (`vecl*` -> Venta, `alcl*` -> Alquiler), generación automática de códigos según portal (`ZONAPROP-`, `ARGEN-`, `PROPIA-`, `ADINCO-`, `ML-`, `REMAX-`), y detección de abreviaturas cardinales (`N`, `S`, `E`, `O`, `NE`, `NO`, `SE`, `SO`).
- **Georreferenciación SIG Rosario**: diccionario de alias de calles (`Fraga` -> `Rosendo María Fraga`, `Oroño`, `Entre Ríos`, etc.), filtro estricto `departamento=Rosario`, guardia anti-Hipódromo Independencia y precarga automática de propiedades con coordenadas base.
- **Backup integral y restauración limpia**: selección directa de carpeta sin subcarpeta redundante, módulo de Cartera de Propiedades y Diccionario Personal en restauración selectiva, borrado completo de notas previas en restauración total y recarga inmediata de notas.
- **PDF Compartido adaptativo (Opción A) + nombre por dirección**: ajuste dinámico por líneas visuales y cantidad de especificaciones (sin recuadro vacío largo ni saltos huérfanos) y título del documento igual a la dirección del inmueble.
- **Optimización de RAM**: carga diferida (*lazy*) del diccionario masivo `es_ar_dict.txt`, eliminación de estructuras duplicadas en memoria JS, `PRAGMA cache_size = -2000` + `PRAGMA shrink_memory` en SQLite, `keepBuffer: 1` en mapa Leaflet y decodificación asíncrona de miniaturas.

## [1.3.4c] — 2026-12-11 (Estable — Corrección Desconcatenación ZonaProp/Adinco en Tests Unitarios)

### Correcciones
- **Extractor de Características (`text_cleaners.rs`):** Corregido el regex de `deconcatenate_real_estate_text` para que nunca parta frases naturales de cantidad + sustantivo (como `2 dormitorios` o `3 ambientes`), dividiendo solo cuando la etiqueta siguiente lleva `:` (ej. `Dormitorios: 3 Baños: 2`). Corrige los 2 tests fallidos de ZonaProp y Adinco (`24/24` tests).

## [1.3.4b] — 2026-12-11 (Estable — Fix Borrow E0716 + Auditoría Automática de 5 Anillos y AGENTS.md)

### Correcciones y Prevención
- **Compilación Rust (`cargo check`):** Corregido `error[E0716]` (temporary value dropped while borrowed) en `build_post_text` (`src-tauri/src/parser_media.rs`) mediante vinculación previa `let raw_svcs = s("services");`.
- **Modelo de Prevención en Repositorio:** Agregados `AGENTS.md` (guía contextual e invariantes) y `scripts/audit_hadron.py` (auditor estático de 5 anillos concéntricos) integrado como compuerta automática en `.github/workflows/check-rust.yml`.

## [1.3.4a] — 2026-12-11 (Estable — Corrección de Compilación Rust CI y Auditoría Integral)

### Correcciones
- **Compilación Rust (`cargo check` / `cargo test`):**
  - Escapados correctamente los literales de carácter `\n` en `build_post_text` (`src-tauri/src/parser_media.rs`).
  - Completado el campo `agency_code_prefix` en la restauración combinada de `HadronConfig` (`src-tauri/src/backups.rs`).
  - Eliminado import no utilizado `infer_contextual_property_type` en `src-tauri/src/parser_media.rs` (0 errores, 0 warnings).
- **Auditoría Frontend y Estabilidad:**
  - Corregida referencia nula residual a `#filterClientRating` al inicializar listeners en `hadron_core_app.js` (que podía interrumpir la inicialización de eventos).
  - Eliminado bloque muerto en el modal de restauración selectiva y asegurada la recarga de `goals` y `speeches` tras restaurar módulos.

## [1.3.4] — 2026-12-11 (Estable — Scraper Inteligente, Georreferenciación SIG AR, Edición Masiva y Diccionario es_AR)

### Novedades y Mejoras
- **Scraper, Tipología y Texto de Publicación (Rust + IA):**
  - Clasificador de tipología por zonas ponderadas (evita que casas con mención de terreno/lote se clasifiquen como Terreno).
  - Extractor de precios con filtro de contexto (ignora expensas, cuotas y valores por m²) y anti-basura de navegación en `Servicios:`.
  - Limpieza automática de descripciones y servicios duplicados (se eliminó el botón manual redundante).
  - Prefijo de código configurable en Opciones (`agency_code_prefix`) para distinguir automáticamente **Inmobiliaria propia**, **Red de corredores** y **Vendedor directo**.
  - Título de venta destacado TODO EN MAYÚSCULAS por sistema de puntos (`TIPOLOGÍA EN OPERACIÓN · DESTACADOS · BARRIO, LOCALIDAD`).
  - Texto de publicación reorganizado sin la línea fija de `Contacto:` y depuración con Gemini limpia (sin saludos, separadores `---` ni códigos internos).
- **Georreferenciación SIG, Matching y PDF Compartido:**
  - Geocodificación multiproveedor con datos completos de la ficha: **Georef AR** (`apis.datos.gob.ar`) como fuente primaria, seguido de Photon y Nominatim con validación geográfica de Argentina.
  - Matching inteligente en Consultas: excluye propiedades propias vinculadas al consultante y depura nombres propios de la consulta BM25.
  - PDF compartido con páginas de continuación para descripciones extensas (sin cortes) y grilla fotográfica con tarjetas de altura fija y márgenes uniformes.
- **Productividad, Ordenamiento y Backup Unificado:**
  - Selección múltiple y barra flotante de edición/eliminación masiva en **Propiedades** y **Notas** (mover categoría, archivar, eliminar + botón **Archivar** en el menú `⋮` y filtro `Archivadas`).
  - Ordenamiento por clic en encabezados de columnas en **Cartera de Clientes** (sin selector redundante A/B/C) y **Seguimiento de Consultas** (sin selector redundante de orden).
  - Modal unificado de restauración de backups por módulos con opciones de **Combinar/Actualizar**, **Reemplazar módulos marcados** y **Eliminar todo y usar solo el backup**.
- **Galería, Búsqueda en Notas y Corrector es_AR Masivo:**
  - Reordenamiento fotográfico fluido mediante Pointer Events y separadores editables por categoría (`General`, `Fachada`, `Interiores`, `Diseño / Renders`, `Planos` o personalizados).
  - Búsqueda contextual en Notas con extracto resaltado (`<mark>`) debajo de cada resultado y salto automático a la línea coincidente.
  - Diccionario offline masivo `es_AR` (+105.000 términos, vocabulario inmobiliario/urbanístico y localidades argentinas) con carga asíncrona no bloqueante y reglas morfológicas ampliadas.

## [1.3.3] — 2026-12-10 (Estable — Workspace Diferido Real, Scraper ZonaProp/Adinco, Enlaces Obsidian y Fluidez Visual)

### Correcciones y mejoras
- **Workspace diferido real (`storage.rs`, `commands.rs`, `hadron_api_bridge.js`):** Bloqueo estructural que impide crear `GestionInmobiliaria_Datos` antes de elegir carpeta en el wizard inicial, incluso cuando corren tareas de fondo como la caché de cotización del dólar.
- **Scraper ZonaProp y Adinco (`parser_media.rs`):** Extractores estructurados para `mainFeatures` / `generalFeatures` / `#section-icon-features-property` de ZonaProp y `__NEXT_DATA__` de Adinco (superficies totales/cubiertas, ambientes, dormitorios, baños, expensas, características, servicios y URL canónica).
- **Apertura de enlaces web y `#btnOpenWeb`:** Registro de `/api/open-url` → `cmd_open_url` en el bridge Tauri e invocación nativa desde `HadronLinkify` sin conflictos de eventos.
- **Enlaces estilo Obsidian `[[URL|Nombre]]` y acortador automático:** Limpieza de parámetros de tracking (`n_src`, `n_search_id`, `utm_*`, `fbclid`), detección con o sin `https://`, renderizado clickeable y auto-formateo al pegar URLs en Notas.
- **Notas vinculadas a Clientes y Consultas:** Botón directo **📝 Nota** con contador en tablas y modales de Clientes y Consultas para abrir o crear su nota pre-estructurada.
- **Categorías de Notas con reordenamiento vertical fluido:** Migrado a Pointer Events para subir y bajar categorías sin bloqueos de WebView2 manteniendo fija "Todas las notas".
- **Estabilidad visual:** Animación GPU-friendly 60fps en paneles laterales (`hadron.css`), lock de inicialización + `ResizeObserver` en el Mapa SIG (`hadron_v120_sig_map.js`) y ancho mínimo sin salto de línea en el badge de Matching Cartera.

## [1.3.2] — 2026-12-10 (Estable — Workspace Diferido, Cronología Derecha, Categorías Drag & Drop, Corrector Verbal y Enlaces Globales)

### Solucionado y Mejorado
- **Creación diferida de `GestionInmobiliaria_Datos`:** Se protegieron `cmd_notes_list`, `cmd_get_logs` y `cmd_save_state` para no crear carpetas en disco antes de que el usuario elija su ubicación inicial; al seleccionar una carpeta destino en `cmd_pick_folder`, se crea `GestionInmobiliaria_Datos` dentro de ella (o se abre directamente si ya es un workspace existente).
- **Calendario + Cronología acoplada a la derecha sin desfasajes:** Se ubicó la Cronología acoplada al lado derecho del Calendario (manteniendo el apilado inferior en pantallas angostas), se eliminó el `margin: -6px` de `.hadron-chrono-flash` que desbordaba el resaltado fuera de la barra y se ajustaron las tarjetas con `overflow-x-hidden` y `break-words` para eliminar la barra de scroll horizontal.
- **Reordenamiento Drag & Drop de Categorías en Notas:** Ahora se pueden arrastrar las categorías para subirlas o bajarlas con persistencia inmediata, manteniendo **Todas las notas** fija en la parte superior.
- **Corrector ortográfico (Verbos, Acrónimos y Nombres Propios):** Se integró un motor morfológico completo para conjugaciones verbales regulares, irregulares, voseo rioplatense, cambios ortográficos y pronombres enclíticos (`ubicarse`, `contactarnos`, etc.), se incorporaron abreviaciones del rubro inmobiliario (`dorm`, `apto`, `depto`, `m2`, `tgi`, `api`, `dvh`, etc.), nombres propios/localidades (incluyendo detección dinámica desde clientes y propiedades del CRM) y filtrado de URLs/emails.
- **Detección global de enlaces al navegador del sistema (`hadron_linkify.js`):** Conversión automática de URLs (`https://`, `http://`, `www.`) en hipervínculos clicables y chips de enlace debajo de campos de texto largo, abriendo siempre en el navegador predeterminado del sistema vía `tauri-plugin-opener` (Windows, macOS, Linux y Android).
- **Consultas y Matching / Edición de Consulta:** Se reubicó el bloque de detalle de búsqueda y notas a la columna derecha (como `<textarea>` amplio y redimensionable) tanto en el alta de consultas como en el modal de detalle y edición.

## [1.3.1] — 2026-12-09 (Estable — Parche de UX, Corrector, Exportador de Notas y Ctrl+K)

### Solucionado y Mejorado
- **Calendario + Cronología unificados:** Se integraron ambos paneles dentro de una única tarjeta continua, con la **Cronología siempre a la izquierda** en pantallas amplias y apilándose automáticamente **debajo del calendario** cuando el ancho disponible es angosto.
- **Agenda Semanal depurada:** Se eliminó el selector redundante de días (Lun–Dom) encima de las botoneras de contactaciones; se aumentó la altura vertical del selector de días integrado en las filas semanales y se diferenciaron visualmente las columnas `SEM` y `ACT.` con separadores y badges dedicados.
- **Exportador independiente de Notas (.ZIP por categoría):** Nuevo comando nativo `cmd_export_notes` (`POST /api/notes/export`) accesible desde **Archivos y Exportaciones → Solo Notas (.ZIP)** y desde el menú `⋮` de **Notas**. Genera un archivo ZIP con subcarpetas por categoría, cada nota en `.md` con YAML Frontmatter, `INDICE_NOTAS.md` y `_categories.json`.
- **Corrector ortográfico ampliado:** Diccionario offline ES/EN expandido a más de 1.900 raíces de español cotidiano, oficina, software e inmobiliario, con reglas morfológicas mejoradas para conjugaciones regulares, plurales y adverbios en `-mente`, eliminando falsos positivos como *corrector*, *texto* o *alquilar*.
- **Paleta global `Ctrl+K` blindada:** Se corrigió la pérdida de foco y la destrucción del DOM al pasar el cursor (`mousemove`), migrando la navegación con flechas, `Enter` y `Escape` a escucha global en fase de captura y selección confiable en `mousedown`.
- **Metadatos del instalador Windows:** Se completaron `publisher`, `shortDescription`, `copyright` y título de ventana para `v1.3.1` en `tauri.conf.json`.

## [1.3.0] — Lanzamiento Estable Multiplataforma (2026-12-09)
Lanzamiento estable consolidado de la serie `v1.3.0` (integrando los Sprints W–AH y las 4 Auditorías de Calidad):
- **Notas Markdown estilo Obsidian:** Live Preview línea por línea, pestañas múltiples tipo navegador, categorías personalizables con borrado/migración segura, vínculos bidireccionales `[[...]]`, creación rápida de clientes/consultas sin salir de la nota y corrector ortográfico offline ES/EN con diccionario personal reiniciable.
- **Búsqueda Inteligente y Geo-Espacial (`Ctrl+K`):** paleta global de comandos, motor contextual BM25 y búsqueda por distancia real en kilómetros (Haversine) con índice offline de barrios de Rosario y localidades de Santa Fe.
- **Mapa SIG y Ficha Técnica:** Mapa SIG colapsable integrado en *Datos* junto a la dirección, extracción automática de factores técnicos (*Apto Crédito*, estado, antigüedad, orientación, barrio/zona) y menú contextual `⋮` en ficha de propiedad.
- **Calendario Continuo 70/30 y CRM:** carriles continuos para eventos multidia, clic simple que centra la cronología sin ocultar el mes, doble clic para crear tareas/eventos, agenda semanal editable con selector de día embebido, badges por canal en consultas y aviso diario único de *Próximos 7 días*.
- **HUD Minimalista y Estabilidad:** encabezado centrado con subrayado animado, píldora de estado en esquina inferior izquierda con auto-fade, *Opciones* en 4 pestañas por frecuencia de uso (manteniendo Respaldos estrictamente dentro de *Opciones*), SQLite WAL endurecido con `busy_timeout = 5000`, 0 diálogos nativos, 0 `.unwrap()` en producción Rust y 18 tests unitarios.

## [1.3.0-nightly.16] — Auditorías 2 y 3 (Núcleo Frontend, Rendimiento y Privacidad)
- **0 diálogos nativos del navegador (`alert`/`confirm`/`prompt`):** se reemplazaron los últimos 3 `alert()` restantes en `hadron_api_bridge.js` y `hadron_themes.js` por notificaciones *toast* internas coherentes con la estética de HADRON.
- **Optimización de temporizadores en segundo plano:** se blindaron los intervalos del Mapa SIG (inactivo fuera de *Propiedades*) y del carrusel de *Proyecto de Negocios* (inactivo cuando el panel lateral está oculto) para evitar trabajo innecesario de CPU/DOM.
- **Integridad estructural y privacidad verificadas:** 0 IDs duplicados en `index.html`, 23/23 módulos JS validados con `node --check` y 0 fugas de datos personales en todo el frontend.

## [1.3.0-nightly.15] — Auditoría 1 (Backend Rust, SQLite WAL y Pruebas Unitarias)
- **Hardening de concurrencia SQLite (`storage.rs`):** se incorporaron `PRAGMA busy_timeout = 5000` y `PRAGMA temp_store = MEMORY` junto a `WAL`, `synchronous = NORMAL` y `foreign_keys = ON`, previniendo bloqueos `SQLITE_BUSY` durante operaciones concurrentes de autoguardado, backups y notas.
- **Auditoría de seguridad de memoria y comandos:** verificados 0 `.unwrap()` en rutas de producción (6.617 líneas de Rust), 36/36 comandos `#[tauri::command]` registrados correctamente en `lib.rs` y 0 fugas de datos personales.
- **Cobertura de tests ampliada (18 tests Rust):** agregado `test_sqlite_wal_busy_timeout_and_state_roundtrip` en `storage.rs` verificando `PRAGMA quick_check` y persistencia completa de estado.

## [1.3.0-nightly.14] — Sprint AH (Pestañas Múltiples Estilo Navegador en Notas)
- **Barra de pestañas múltiples en la parte superior de Notas:** abrí varias notas en simultáneo e intercambiá entre ellas en un clic (estilo navegador/Obsidian), con ícono de categoría, cierre individual (`×` o clic central del mouse), botón `+` para abrir nueva nota en pestaña y persistencia automática de pestañas abiertas entre sesiones.

## [1.3.0-nightly.13] — Sprint AG (Búsqueda Geo-Espacial Avanzada y Corrector Ortográfico Offline ES/EN)
- **Búsqueda Geo-Espacial por radio en kilómetros (`hadron_geo_search.js`):** nuevo motor en 3 capas integrado al buscador de Propiedades y a la Paleta Global (`Ctrl+K`) para entender consultas naturales como *"casa a 5 kilómetros de Tiro Suizo"* o *"depto a 8 cuadras de Pichincha"*, usando índice offline de ~75 barrios de Rosario/localidades de Santa Fe, cálculo exacto Haversine (km) y caché local con fallback Photon.
- **Corrector Ortográfico Offline ES/EN (`hadron_spellcheck.js`):** actúa en Notas y campos de texto largo (descripciones, observaciones, speech), subrayando con línea roja ondulada las palabras mal escritas, mostrando popover de sugerencias al pasar el mouse y permitiendo sumar palabras al diccionario personal o reiniciarlo desde *Opciones → General*.

## [1.3.0-nightly.12] — Sprint AF (Calendario Continuo 70/30, Carriles Multidia y CRM Semanal Editable)
- **Calendario más alto y proporción 7/10 — 3/10:** celdas más altas (`132px`) para mostrar cómodamente 3+ eventos/tareas por día y cronología ensanchada al 30% del ancho.
- **Carriles continuos (*lane layout*) para eventos multidia:** cada evento de varios días mantiene siempre la misma altura visual horizontal entre casillas, ordenándose por encima de tareas puntuales sin perder continuidad.
- **Navegación fluida en Calendario:** clic simple en un día centra y resalta suavemente ese día en la cronología sin ocultar el resto del mes; doble clic en cualquier casilla abre el modal de nueva tarea/evento precargado con esa fecha.
- **Agenda semanal integrada y editable:** selector de día embebido dentro de cada fila semanal, campo de vinculación unificado (clientes, propiedades, consultas o notas), detalle breve y edición completa al hacer clic sobre cualquier acción de *Contactación*, *Seguimientos* o *Comercialización*.
- **Íconos por medio de consulta:** badges visuales con ícono y color según canal de ingreso (WhatsApp, ZonaProp, Argenprop, MercadoLibre, Instagram, Web, Teléfono, Email, Oficina, Referido) en *Consultas y Búsquedas* y en la Agenda Semanal.

## [1.3.0-nightly.11] — Sprint AE (Confirmación Interna, HUD en Esquina y Recordatorio Diario 7 Días)
- **Confirmación segura en modal interno para Notas y Categorías:** se reemplazó `window.confirm()` por `#hadronConfirmModal` (`window.HadronConfirm`), evitando cualquier eliminación prematura antes de la confirmación explícita y manteniendo la estética de HADRON.
- **Reubicación de Condiciones clave y Factores técnicos:** el bloque de *Apto Crédito*, *Estado*, *Antigüedad*, *Orientación* y *Barrio/Zona* ahora se ubica entre *Superficies y medidas / Características* y *Servicios detallados* en la pestaña *Datos*.
- **HUD de versión y guardado pegado a la esquina:** la píldora de estado ahora queda anclada en la esquina inferior izquierda (`bottom: 0; left: 0`).
- **Persistencia global del panel lateral de Tareas y Eventos:** mostrar u ocultar la columna derecha se mantiene de forma uniforme al cambiar entre pestañas.
- **Aviso diario de *Próximos 7 días*:** eliminado de la rotación de *Proyecto de Negocios* y convertido en modal estilo recordatorio con fondo difuminado, tareas clicables para editar y aparición automática una sola vez por día en la primera apertura.

## [1.3.0-nightly.10] — Sprint AD (Arquitectura de Uso, HUD y Flujos Continuos)
- **Paleta de Comandos y Búsqueda Global (`Ctrl+K` / `Cmd+K`):** nuevo módulo `hadron_command_palette.js` integrado con `HadronContextSearch` para saltar al instante a cualquier propiedad, cliente, consulta, nota, tarea o acción rápida desde cualquier vista.
- **Creación rápida desde Notas (`[[...]]`) sin salir de la nota:** elegir `+ Crear nuevo Cliente` o `+ Crear nueva Consulta/Búsqueda` abre un modal compacto sobre Notas, guarda el registro e inserta automáticamente el vínculo `[[...]]` en la línea activa.
- **Dirección y Mapa SIG integrados en *Datos*:** se corrigió el montaje de factores técnicos en `#tabDatos` y se ubicó el Mapa SIG colapsable directamente debajo de Dirección, Entre calles y Localidad.
- **Panel lateral colapsable y sensible al contexto:** la columna derecha (*Proyecto de Negocios* y *Tareas*) ahora se oculta automáticamente en *Notas* (lienzo completo) y *Calendario* (evita duplicación), con botón manual en la barra superior para mostrarla u ocultarla en cualquier vista.
- **Opciones reorganizadas en 4 pestañas por frecuencia de uso:** *General*, *Identidad e IA*, *Apariencia* y *Respaldos* (manteniendo los backups y restauraciones exclusivamente dentro de *Opciones*, separados de *Archivos y Exportaciones*), con pie fijo para *Aplicar cambios*.
- **Jerarquía limpia en ficha de Propiedad:** acción primaria destacada (*PDF Compartido*), acceso rápido a *Sitio Web* y menú contextual `⋮` para acciones secundarias y destructivas (*PDF Exposición*, *Excel Cliente*, *Eliminar*).

## [1.3.0-nightly.9] — Sprint AC: HUD Minimalista, Live Preview Línea por Línea y Pulido Visual

### Mejorado y Rediseñado
- **Navegación principal minimalista y centrada:** las pestañas (*Propiedades, Calendario, CRM, Notas, Archivos y Exportaciones*) se centran en el encabezado sin cajas ni bloques contenedores, mostrando ícono + texto con una **línea subrayada animada** que se desliza suavemente bajo la pestaña activa.
- **HUD flotante inferior izquierdo (Versión + Guardado):** la versión y el indicador de estado/hora de guardado se trasladan a un bloque flotante discreto abajo a la izquierda del viewport que atenúa su opacidad tras guardar (vuelve a 100% al pasar el mouse o al editar).
- **Notas con Live Preview línea por línea y controles a la derecha:** al mover el cursor de una línea a otra con teclado o clic, la línea saliente se renderiza al instante como en Vista Previa con botones CRM clicables; el switch animado, `?` y `⋮` pasan arriba a la derecha, y se eliminan las menciones no vinculadas dejando únicamente **Vínculos salientes** y **Vínculos entrantes**.
- **Calendario continuo:** casilleros de días unidos sin separación (`gap: 0`) para mejorar la lectura e interacción con eventos de varios días.
- **Modal de Edición de Cliente:** truncado automático en el selector y chips de consultas/búsquedas vinculadas para que títulos extensos nunca desborden la ventana flotante.

## [1.3.0-nightly.8] — Sprint AB: Reinterpretación Minimalista de Notas (Estilo Obsidian)

### Agregado y Rediseñado
- **Categorías ampliadas con eliminación flexible:** catálogo ampliado a 32 íconos y nuevo modal/comando Rust (`cmd_notes_delete_category` + test unitario, **17 tests en CI**) para elegir entre **eliminar la categoría moviendo sus notas a otra categoría** o **eliminar la categoría junto con todas sus notas `.md`**.
- **Sidebar unificado y lista minimalista:** Categorías y Notas unidas en una sola columna pegada sin separación al editor; botón **Importar `.md`** trasladado a *Archivos y Exportaciones → Importación y Carga* (asignando automáticamente la categoría `"General"`); botón de nueva nota reducido a **`+`** junto al buscador; lista limpia sin bloques (solo ícono de categoría + título, separadores invisibles al hover y **doble clic** sobre el nombre para renombrar).
- **Editor de nota en columna única con Live Preview y switch animado:** eliminadas las etiquetas y la barra de botones de formato; arriba a la izquierda se concentran el submenú **`⋮`** (archivo `.md`, selector de categoría, Guardar, Eliminar, fecha de creación y contador de palabras), la guía rápida **`?`** y un **switch animado estilo interruptor de luz** para alternar entre **Live Preview** (editable por teclado y renderizado con botones clicables al salir, configurable en Opciones) y **Vista Previa** de solo lectura, creciendo verticalmente hacia abajo sin pantalla dividida.
- **Vínculos y menciones no vinculadas:** pie de nota dividido en **Vínculos salientes**, **Vínculos entrantes**, **Menciones no vinculadas salientes** (con botón `+ Vincular` en un clic) y **Menciones no vinculadas entrantes**.

## [1.3.0-nightly.7] — Sprint AA: Mapa SIG Corregido, Backup Selectivo, Factores Inmobiliarios y Tareas

### Corregido
- **Mapa SIG y precarga por coordenadas/dirección (`hadron_v120_sig_map.js`):** corregido el error por el cual el mapa quedaba fijo en el mismo punto cuando se abría desde la pestaña *Publicación* (inicialización diferida cuando el contenedor está visible, recentrado forzado + `invalidateSize(true)` al cambiar de pestaña o propiedad, limpieza de pisos/deptos y geocodificación multi-proveedor **Photon** + fallback **Nominatim** + centroides de localidades de Santa Fe).
- **Tareas próximos 7 días (`hadron_v65_core.js`):** alineadas verticalmente de arriba hacia abajo dentro del resumen diario de Proyecto de Negocios.

### Agregado y Mejorado
- **Advertencia de Backup completo + Recuperación de Backup selectivo:** renombrada *"Recuperación Selectiva de Emergencia"* a **"Recuperación de Backup selectivo"**; al elegir **Restaurar Backup completo**, se muestra una alerta explícita avisando que se borrará toda la información actual y ofreciendo acceso directo a **Recuperación de Backup selectivo** para sumar y actualizar datos sin borrar lo existente.
- **Características con separador `|`:** `split_and_clean_features_and_surfaces` separa los aspectos técnicos con `" | "` en cargas nuevas y limpieza retroactiva.
- **Factores técnicos y geográficos automáticos:** detección y edición directa en ficha de **Apto crédito**, **Estado**, **Antigüedad**, **Orientación** y **Barrio / Zona** (inferido desde la dirección y texto), más definición de **Localidades específicas de Santa Fe** (*Rosario, San Lorenzo, Granadero Baigorria, Carcarañá, Funes, Roldán, Villa Gobernador Gálvez, Pérez*, entre otras) con autocompletado y nuevo test unitario en Rust (**16 tests automáticos en CI**).

## [1.3.0-nightly.4] — Sprint Z: Notas Interconectadas en Markdown (.md)

### Agregado
- **Nueva pestaña general `Notas`** (inspirada en Obsidian, Logseq y Notion) con persistencia real en archivos `.md` dentro de `<workspace>/notas/` y compatibilidad de formato (YAML Frontmatter, encabezados, listas, checkboxes, callouts y bloque de código) e importación directa de archivos `.md` externos.
- **Categorías personalizables con íconos:** barra lateral izquierda para crear categorías con ícono propio, guardadas como metadatos en `_categories.json` y en el frontmatter de cada nota para organizar y filtrar rápidamente.
- **Título = nombre de archivo `.md`:** el título grande en negrita sincroniza automáticamente el nombre del archivo en disco de forma atómica.
- **Autocompletado `[[...]]` conectado a todo el CRM:** al escribir `[[` en el cuerpo de la nota se despliega un buscador contextual para vincular, abrir, editar o crear **Propiedades, Clientes, Consultas/Búsquedas, Tareas/Eventos, Actividades de Agenda Semanal y otras Notas**, acompañado de barra de **Vínculos detectados** y panel de **Backlinks**.
- **Buscador contextual de notas:** integrado con `HadronContextSearch` (BM25 + sinónimos + tolerancia a errores tipográficos) buscando por título, categoría, etiquetas y contenido.
- **Integración total en Backups `.ZIP` y Recuperación Selectiva:** `backups.rs` resguarda y restaura automáticamente `<workspace>/notas/` (archivos `.md` y `_categories.json`), suma la opción `Notas (.md)` en el modal de recuperación selectiva y agrega 2 nuevas pruebas unitarias en Rust (**15 tests automáticos en CI**).

## [1.3.0-nightly.3] — Sprint Y: Motor Contextual de Texto en toda la Aplicación

### Agregado
- **Motor Contextual de Texto (`hadron_context_search.js`):** motor local-first en español (priorizando calidad sobre velocidad) con plegado de tildes, stemming morfológico, diccionario de sinónimos inmobiliarios argentinos, expansión geográfica de barrios/calles de Rosario y Gran Rosario, tolerancia a errores tipográficos (Damerau-Levenshtein) y ranking **BM25 ponderado por campo**.
- **Nuevos buscadores contextuales** incorporados en las secciones que no contaban con búsqueda: **Consultas y Búsquedas (`#searchInquiries`)**, **Vendido (`#searchSold`)** y **Speech (`#searchSpeeches`)**.
- **Scraper HTML/PDF con inferencia contextual en Rust:** nuevas utilidades `fold_spanish_accents` e `infer_contextual_property_type` en `text_cleaners.rs` (+ test unitario en CI, total 13 tests Rust) para clasificar correctamente fichas con abreviaturas (`depto`, `lote`, `ph`, `galpón`, `cochera`).

### Mejorado
- **Cartera Local, Clientes y Tareas/Eventos:** todos migrados al motor contextual BM25 + fuzzy + sinónimos.
- **Matching Automático de Consultas y Búsquedas:** ahora combina presupuesto, tipo de operación y afinidad semántica contextual de las notas de búsqueda contra la cartera activa, mostrando el porcentaje de afinidad.
- **Calendario v7:** sincronizado sin bloques de semanas y con atenuación de actividades pasadas también en el renderizador de eventos recurrentes.

## [1.3.0-nightly.2] — Sprint X: CRM, Calendario, Proyecto de Negocios y Recuperación Selectiva

### Agregado
- **Recuperación selectiva de emergencia desde Backup `.ZIP`:** nuevo modal y comandos Rust (`cmd_backup_restore_selective` / `cmd_backup_restore_selective_bytes`) para recuperar selectivamente **Vendido, Consultas y Búsquedas, Clientes, Calendario (Tareas/Eventos) o Agenda Semanal** en modo *Combinar* o *Reemplazar*, con backup preventivo automático previo y verificación SHA-256 (+ test unitario en CI).
- **Clientes conectados a múltiples Consultas/Búsquedas:** vínculo bidireccional desde la ficha del Cliente y desde el modal de Consulta/Búsqueda, con badges clicables directos en la tabla de Clientes.
- **Ordenamiento en Consultas y Búsquedas:** selector rápido para ordenar por fecha (más recientes o más antiguas) o alfabéticamente por lead (`A → Z` / `Z → A`).
- **Resumen diario de la semana en Proyecto de Negocios:** en la primera apertura del día muestra las tareas y eventos próximos (7 días) con pantallas paginadas (`◀` / `▶`) cuando hay varios ítems, clicables para abrir/editar.

### Mejorado
- **Renombre global:** *"Consultas y Matching"* renombrado a **"Consultas y Búsquedas"**.
- **Proyecto de Negocios más legible:** tipografía y barras de mayor contraste; en la pantalla de **Ventas Anuales y Salario Mensual Promedio**, barras más anchas, altas y centradas verticalmente ocupando todo el cuadro.
- **Calendario y Cronología más claros:** eliminado el bloque de semanas de la vista mensual (grilla directa de 7 columnas) y atenuación/oscurecimiento automático (`.hadron-past-activity`) de las actividades ya pasadas en Calendario y Cronología.

## [1.3.0-nightly.1] — Sprint W: Aislamiento Nightly, Estabilidad Crítica, CI y Scraper

### Agregado y Aislamiento de Canales
- **Convivencia segura Stable + Nightly:** en compilaciones `-nightly`, HADRON propone y utiliza automáticamente la carpeta `GestionInmobiliaria_Datos_nightly` y su propio archivo de configuración (`hadron_config_nightly.json` / `workspace_path_nightly.txt`), evitando cualquier cruce de bases de datos o fotos con la instalación Stable.
- **4 nuevas pruebas unitarias en Rust** (`text_cleaners.rs`) cubriendo desconcatenación de `Superficies y medidas`, filtrado de servicios negativos, protección contextual contra falsos positivos de `Gas` y aislamiento del canal Nightly (11 tests automáticos en CI).

### Corregido
- **Modales flotantes:** nueva utilidad `bindSafeBackdropClose` (`pointerdown` + `click` sobre el fondo) aplicada a todas las ventanas flotantes; seleccionar texto o estirar un cuadro de texto y soltar el mouse afuera ya nunca cierra la ventana ni descarta ediciones.
- **Control mensual (consultas y muestras) y canales:** escritura fluida sin pérdida de foco tecla a tecla; los KPIs, totales y gráficos Chart.js se actualizan en vivo sin reconstruir los `<input>`.
- **Scraper y limpieza retroactiva (`Superficies y medidas`):** desconcatenación automática de etiquetas pegadas, extracción de líneas de superficie desde `Características` hacia `Superficies y medidas`, y corrección del campo `features` en la depuración retroactiva (`cmd_cleanup_portfolio_texts`).
- **Servicios detallados (falso positivo de `Gas`):** descarte previo de elementos HTML tachados/deshabilitados (`<del>`, `<s>`, clases `disabled`/`no-disponible`, íconos `fa-times`/`✗`), filtrado de valores negativos (`Gas natural: No`, `Sin gas`) y verificación contextual frente a fichas `100% eléctrico` / `sin gas`.
- **GitHub Actions CI:** migración de `actions/setup-java@v4` a `actions/setup-java@v5` en `release-multiplatform.yml` (elimina el aviso de deprecación de Node.js 20 en el build Android).

## [1.2.0] - 2026-12-07
### Lanzamiento Estable Multiplataforma (Windows, macOS, Linux y Android)
- **Respaldos Integrales a Prueba de Fallos (`hadron_full_state_v4`):** El backup `.ZIP` incluye `database.json`, snapshot consistente SQLite (`VACUUM INTO`), `hadron_config.json`, 100% de las fotos de la cartera y los 6 Excel ejecutivos/CRM, con escritura atómica, verificación criptográfica `SHA-256`, `Pre-Upgrade Snapshot` automático y sincronización segura entre Desktop y Android.
- **Ingesta Multi-Portal 10×–20× Más Rápida y Motor de Metadatos:** Soporte optimizado para ZonaProp, Argenprop, Mercado Libre, Propia, Adinco y fichas clásicas/PDF/ZIP/7z/RAR; separación automática de dirección física y título comercial, bloqueo anti-fantasma (`*_files/f.txt`) y motor de limpieza de descripciones, características y servicios (con botón retroactivo para fichas existentes).
- **Mapa SIG Interactivo y PDF Compartido A4:** Precarga automática del pin desde coordenadas o dirección (Leaflet + OpenStreetMap), exportación de mapa estático al PDF Compartido en geometría estricta A4 (`210×296 mm`) priorizando la descripción depurada con Gemini.
- **CRM Rediseñado y Optimizador Reversible:** Agenda Semanal 50/50 fija con etiquetas por dirección, modales flotantes reestructurados, rollback automático a **Pendiente** al borrar ventas, tooltips claros en *Ratio Cierre vs. Publicado*, filtros reales en el Centro de Logs, temas Claro/Oscuro corregidos, Opciones en 3 pestañas y botón **Revertir optimización** para recuperar fotos en frío.
- **Distribución 4 Plataformas + Auditoría Open-Source (`docs/`):** Builds estables para Windows 11 (`.exe`), macOS Universal (`.dmg`), Linux (`.AppImage` y `.deb`) y Android (`.apk`), con pruebas automatizadas (`cargo test --lib` + `node --check`), permisos mínimos CodeQL y especificación técnica completa en `docs/`.

## [1.2.0-nightly.12] - 2026-12-07
### Auditoría Sprint A4 — Especificación Open-Source (`docs/`) y Contratos para Colaboradores
- **Documentación viva en `docs/`:** Creados `ARCHITECTURE.md`, `DATA_SCHEMA.md`, `IPC_CONTRACTS.md` (mapa de los 29 comandos Tauri) y `BACKUP_POLICY.md` (especificación completa de `hadron_full_state_v4`, escritura atómica, `SHA-256`, `Pre-Upgrade Snapshot` y pruebas CI).
- **Actualización de `CONTRIBUTING.md`:** Enlazada la documentación técnica y el checklist obligatorio de calidad antes de cada merge `nightly` → `main`.

## [1.2.0-nightly.11] - 2026-12-07
### Auditoría Sprint A3 — Contratos JSDoc, `hadron_constants.js`, Tokens CSS y Seguridad CI
- **Constantes y contratos del frontend (`hadron_constants.js`):** Centralizados `Z_INDEX`, geometría `PDF_A4`, parámetros `SIG_MAP`, `LOGS` y `RATIO_THRESHOLDS` junto con tipos JSDoc (`@typedef Property`, `PropertyPhoto`, `SoldRecord`).
- **Tokens CSS semánticos (`--z-modal`, `--z-tooltip`, `--z-loading`):** Eliminados valores sueltos de capas en `hadron.css`.
- **Validación JS automática en CI + Permisos mínimos (CodeQL):** `check-rust.yml` ahora ejecuta `node --check` sobre todos los scripts del frontend además de `cargo check` y `cargo test --lib`, y `release-multiplatform.yml` aplica privilegio mínimo (`contents: read` global y `contents: write` exclusivo en el job de publicación).

## [1.2.0-nightly.10] - 2026-12-07
### Auditoría Sprint A2 — Modularización Rust, Cero "Números Mágicos" y Tests de Limpieza
- **Módulo central `constants.rs`:** Centralizados todos los umbrales de imágenes, límites de logs, rotación de snapshots y versiones de esquema/backup con documentación `rustdoc` explícita.
- **Extracción de `text_cleaners.rs`:** Separado el motor de depuración de descripciones, servicios (`Otros:`), especificaciones (`m²`) y filtro anti-fantasma (`*_files/f.txt`) desde `parser_media.rs`, acompañado de **5 pruebas unitarias automáticas** ejecutadas en CI (`cargo test --lib`, ahora 7 tests totales).
- **Documentación de arquitectura en `lib.rs`:** Añadida documentación de crate (`//!`) describiendo responsabilidades y límites de cada módulo Rust.

## [1.2.0-nightly.9] - 2026-12-07
### Auditoría Sprint A1 — Blindaje de Datos, Integridad SHA-256 y Recuperación Ante Fallos
- **Escritura atómica (`atomic_write_bytes`):** Todos los backups, fotos restauradas y snapshots se escriben primero en archivo temporal con `sync_all()` y renombrado atómico para evitar corrupción ante cortes de energía o cierres abruptos.
- **Verificación criptográfica `SHA-256` (`hadron_full_state_v4`):** Cada backup `.ZIP` calcula e incluye el hash `SHA-256` de `database.json` y un snapshot consistente SQLite (`VACUUM INTO`); al restaurar, HADRON verifica el hash antes de tocar la base activa y ejecuta `PRAGMA quick_check` al finalizar.
- **Pre-Upgrade Snapshot automático:** Al detectar una actualización de versión (`app_meta.last_app_version`), HADRON genera automáticamente un respaldo inmutable previo (`.db` + `.json`) con rotación de los últimos 10 snapshots.
- **Pruebas automatizadas en CI (`cargo test --lib`):** GitHub Actions ahora ejecuta pruebas automáticas de backup completo → borrado total → restauración y rechazo de backups alterados en cada push.

## [1.2.0-nightly.8] - 2026-12-07
### Mejora de Georreferenciación SIG (Sprint V — Pre-lanzamiento v1.2.0)
- **Precarga automática del Mapa SIG:** Al abrir una ficha, el mapa centra y coloca automáticamente el pin usando las coordenadas guardadas (`latitude`/`longitude` o campos legacy `lat`/`lng`). Si la propiedad aún no tiene coordenadas, geocodifica automáticamente la dirección + localidad (con caché en memoria y protección contra cambios rápidos de ficha) para precargar el pin sin intervención manual.

## [1.2.0-nightly.7] - 2026-12-05
### Correcciones de estabilidad, limpieza de textos y PDF A4 (Sprint U)
- **Filtros del Centro de Logs:** Corregida la lectura de parámetros `?level=` en `hadron_api_bridge.js` para filtrar en tiempo real por `ERROR`, `WARNING`, `INFO` o `Todos`.
- **Notificación de carga en segundo plano:** Corregido el orden de variables en `hadron_loading_fx.js` y conectado el cierre automático al terminar cada tarea para que el cartel nunca quede colgado.
- **Motor de limpieza de descripciones, características y servicios:** Corta automáticamente pies de portal, mapas, avisos legales y datos de inmobiliaria en la descripción, unifica `m²`, elimina `"Otros:"` en servicios detallados y suma el botón **Limpiar descripciones y servicios duplicados** en Opciones para depurar fichas ya cargadas.
- **PDF Compartido A4 sin desfasajes:** Ajustado `@page { size: A4 portrait; margin: 0; }` con páginas estrictas de `210mm × 296mm` y padding interno, eliminando el desborde de `20mm` que corría las hojas al imprimir o guardar como PDF.

## [1.2.0-nightly.6] - 2026-12-05
### Correcciones y mejoras UI/UX pre-estable (Sprint T)
- **Filtros del Centro de Logs:** Conectado el filtrado real por nivel (`ERROR`, `WARNING`, `INFO`, `Todos`) entre la interfaz y Rust.
- **Tooltip de ayuda `?` en Opciones:** Corregido el orden de capas (`z-index`) para que el cartel explicativo de *Compresión y ahorro de espacio* se muestre correctamente sobre la ventana de Opciones, tanto al pasar el cursor como al hacer clic.
- **Rollback automático en Vendido Acumulado:** Al eliminar una operación en *Vendido Acumulado*, la propiedad vinculada vuelve retroactivamente a estado **Pendiente**.
- **Claridad en Ratio de Cierre vs. Precio Publicado:** Agregada leyenda explicativa de la fórmula y tooltips detallados con **Precio Publicado**, **Precio de Cierre**, **Ratio (%)** y **Brecha porcentual** diferenciada por color.
- **PDF Compartido A4 + Descripción Gemini:** Fijada la geometría estricta A4 (`210×297 mm`) con ajuste inteligente de texto y continuación limpia en Página 2 para que la descripción nunca se desborde, priorizando automáticamente la descripción depurada con Gemini cuando exista.

## [1.2.0-nightly.5] - 2026-12-05
### Nuevas funciones y mejoras (Sprint S)
- **Backup integral de estado y sincronización (Desktop ↔ Android):** El respaldo `.ZIP` ahora incluye `database.json`, `hadron_config.json` (preferencias, Gemini, perfil de corredor), todas las fotos de la cartera (`propiedades/*/fotos/*`) y los 6 Excel ejecutivos y de seguimiento CRM. La restauración recupera el 100% del estado incluso si se borró la carpeta principal de datos, conservando la ruta local del dispositivo al sincronizar entre Windows y Android.
- **Ingesta 10×–20× más rápida:** Caché global de expresiones regulares (`OnceLock`), passthrough directo de JPEG sin recodificar, miniaturas rápidas y salto inteligente de fotos ya existentes al actualizar propiedades.
- **Motor de reconocimiento de metadatos multi-portal y filtro anti-fantasma:** Separa correctamente la dirección real (`streetAddress` / `item_address` / patrones de calle y altura) del título comercial en ZonaProp, Argenprop, Mercado Libre, Propia y Adinco, y bloquea carpetas auxiliares `*_files/` y archivos `f.txt` / *Closure Library*.
- **Optimizador de espacio 100% reversible:** Archiva únicamente fotos descartadas y secundarias de propiedades Vendidas con manifiesto (`manifest_frio.json`) y agrega el botón **Revertir optimización** para recuperarlas en un clic.

## [1.2.0-nightly.4] - 2026-12-04
### Corregido y Pulido (QA Pre-Stable v1.2.0)
- **Opciones → Apariencia y Temas:** movido `#hadronThemeConfigBox` (temas y tipografía empresarial) fuera de *Preferencias e integración Gemini* hacia la pestaña exclusiva **Apariencia y Temas**.
- **Carga en segundo plano real:** al tocar **"Enviar a segundo plano"** en la pantalla de carga, el modal se oculta definitivamente y el progreso en vivo continúa visible en una mini-tarjeta en la zona de notificaciones (`#toastBox`) con botón *Ver*.
- **Mapa SIG en Ficha de Publicación + Switches en Datos:** movido el mapa interactivo (Leaflet/OSM con pin arrastrable y guardado de coordenadas) a la pestaña **Ficha de Publicación**, manteniendo **Apto Crédito** y **Acepta Permuta** en **Datos, Servicios y Papeles**.
- **Filtro anti-propiedades fantasma (ZonaProp/Closure):** bloqueados archivos auxiliares con *"Copyright The Closure Library Authors"* y códigos falsos como `DURATION-50`.
- **Control humano de fotos descartadas:** las imágenes descartadas (QR/logos/baja resolución, excluyendo tiles de mapas) ahora se guardan con `included: false` para poder revisarlas y reactivarlas desde *"Mostrar descartadas"*, y luego comprimirlas con **Optimizar y Comprimir Base de Datos**.

## [1.2.0-nightly.3] - 2026-12-03
### Nuevo y Mejorado (Sprint R — Multi-Portal, Fotos de PDF, Campos Nuevos y SIG Mapa)
- **Extractor Multi-Portal en Rust (`parser_media.rs`):** soporte para fichas HTML de **Propia (`propia.com.ar`)**, **Adinco (`propiedades.adinco.net`)**, **Argenprop (`argenprop.com`)**, **ZonaProp (`zonaprop.com.ar`)**, **Mercado Libre (`mercadolibre.com.ar`)** y la ficha clásica, relevando portal de origen, *Título de venta*, `Apto Crédito`, `Acepta Permuta` y coordenadas exactas (`latitude`/`longitude`).
- **Extracción de fotos incrustadas en PDF:** escaneo nativo en Rust de imágenes JPEG embebidas dentro de archivos `.pdf` con filtrado automático de logos/QR/duplicados y guardado directo en la galería de la propiedad.
- **Nuevos campos en UI y Excel:** agregado **🏷️ Título de venta** en la pestaña *Publicación*, switches dedicados **🏦 Apto Crédito** y **🔄 Acepta Permuta** en *Datos*, y las 5 nuevas columnas en la exportación Excel ejecutiva.
- **SIG / Mapa Interactivo (`hadron_v120_sig_map.js`):** mapa Leaflet + OpenStreetMap en la ficha de propiedad con zoom, geocodificación por dirección (*Ubicar por dirección*) y **marcador arrastrable** que guarda la posición exacta corregida en SQLite.
- **Imagen estática del mapa en PDF Compartido:** genera automáticamente una imagen PNG estática del mapa centrado en las coordenadas de la propiedad (con pin marcado) para incrustarla en la ficha compartida con colegas.

## [1.2.0-nightly.2] - 2026-12-03
### Corregido y Mejorado (Sprint Q — CRM, Agenda Semanal 50/50, Calendario e Íconos)
- **Opciones en pestañas corregidas (`hadron_options_tabs.js`):** *Preferencias e integración Gemini* y *Matrícula en PDF Compartido* permanecen estrictamente en **Sistema y Preferencias**; **Apariencia y Temas** muestra exclusivamente el selector de temas y la tipografía empresarial.
- **Agenda Semanal inline 50/50 de ancho fijo:** retirada de la ventana flotante y reestructurada con título superior, 50% izquierdo (Mes, Año, detalle de semana de ancho fijo y selector de semanas) y 50% derecho (tira de días, botonera sectorizada y campos de etiquetado/notas mostrando **dirección/nombre de propiedades** en vez de códigos).
- **Modales flotantes CRM reestructurados:** distribución limpia en 2 columnas con etiquetas claras en *Nuevo Cliente*, *Seguimiento de Consultas y Matching* (título actualizado y botón arriba a la derecha) y *Vendido Acumulado* (bloque compacto de Dólar Oficial Promedio).
- **Calendario ampliado + Íconos:** bloques de Calendario y Cronología unidos con mayor espacio visual (`9/3`), más íconos en las 5 pestañas del CRM y en las características de las propiedades.

## [1.2.0-nightly.1] - 2026-12-03
### Nuevo y Corregido (Sprint P — Nightly Windows + Linux Stable + Android + Modos Claros + Opciones)
- **Alerta CodeQL #1 cerrada:** agregado bloque explícito `permissions: { contents: read }` en `.github/workflows/check-rust.yml` con soporte para rama `nightly`.
- **Canal Nightly (solo Windows) y Stable multiplataforma con Linux (`.AppImage` y `.deb`):** los tags `*-nightly*` compilan únicamente Windows para iterar rápido; los tags estables compilan **Windows + macOS Universal + Linux (`.AppImage` y `.deb` en `ubuntu-22.04`) + Android**.
- **Ícono oficial y Notificaciones Nativas en Android:** agregado `cargo tauri icon icons/icon.png` en el build Android (mismo ícono que Windows) y comando Rust `cmd_send_native_notification` conectado a `tauri-plugin-notification` para disparar notificaciones nativas al vencer recordatorios.
- **Arreglo definitivo de Modos Claros:** eliminados los fondos oscuros residuales en Cartera Local y encabezado de Ficha de Propiedad, y corregidos los textos blancos invisibles en Tareas.
- **Ventana de Opciones compacta en 3 pestañas temáticas:** *Sistema y Preferencias*, *Apariencia y Temas* y *Compresión y Respaldos* sin scrollear toda la app.

## [1.1.6] - 2026-12-03
### Nuevo y Mejorado (Sprint O — CRM Flotante, Agenda Sectorizada, Metas Dopamínicas y Speechs/Mails)
- **Agenda Semanal con tira calendario Lun–Dom y botonera sectorizada:** reemplazados los selectores desplegables por una botonera visual dividida en 3 sectores (**Contactación**, **Seguimientos** y **Comercialización**) con etiqueta/vínculo combinado a Cliente o Propiedad y detalle opcional.
- **Formularios de CRM en ventanas flotantes:** los formularios de carga de **Clientes**, **Consultas**, **Agenda Semanal** y **Vendido Acumulado** ahora abren en modales flotantes (`+ Nuevo...`), liberando todo el espacio de pantalla para las tablas en Desktop y Android.
- **Barras de progreso dopamínicas en Proyecto de Negocios:** barras más gruesas (`15px`) con gradiente neón animado en movimiento continuo, destello de brillo y efecto *Jackpot* dorado al llegar al 100%.
- **Biblioteca ampliada de Speechs y Mails al Corredor Inmobiliario (100% sanitizada):** sumadas 10 plantillas profesionales (contactación multicanal, seguimiento a compradores, fidelización post-venta y los 5 mails estructurados al Corredor: *Aprobación/Legajo*, *Publicación*, *Oferta/Reserva*, *Cierre/Venta* y *Seguimiento de operación*) con botón directo **"📧 Enviar Mail"**.

## [1.1.5d] - 2026-12-03
### Corregido y Mejorado (Sprint N)
- **Renderizado de fotos en Cartera Local y Ficha:** corregida la clave `file`/`name` en `parser_media.rs` y la ruta `propiedades/<carpeta>/fotos/` en `cmd_read_photo_data_url`, recuperando instantáneamente las fotos incluso de propiedades ya importadas.
- **Barra de progreso real + Animación de partículas físicas (`hadron_loading_fx.js`):** emisión de progreso en vivo desde Rust (`hadron://ingest-progress`) con contador archivo por archivo, porcentaje, botón de cierre de seguridad y animación Canvas 60fps de partículas cuánticas.
- **Fix Excel `/xl/styles.xml` en los 7 tipos de exportación:** corregidos los formatos de moneda (`"U$D "#,##0` y `"$ "#,##0`) y tamaños de fuente enteros en `exports.rs` para abrir sin carteles de reparación en Microsoft Excel.
- **Optimizador y Compresor real (paridad `v0.6.8`):** archiva fotos descartadas y de propiedades vendidas en `archivo_frio/`, comprime backups antiguos, ejecuta `PRAGMA wal_checkpoint(TRUNCATE); VACUUM;` e informa los MB reales ahorrados.

## [1.1.5a] - 2026-12-03
### Corregido y Mejorado
- **Corrección de compilación Rust (`parser_media.rs`):** resuelto error de tipo (`E0308`) en `existing_hashes.insert(h.to_string())` para compilar limpiamente en Windows 11, macOS Universal y Android.
- **Notas automáticas desde `CHANGELOG.md` en GitHub Releases:** cada Release ahora extrae y publica automáticamente los cambios de la versión correspondiente desde `CHANGELOG.md`.
- **Soporte de Releases Estables vs. Pre-releases / Nightly:** los tags con `-nightly`, `-beta`, `-alpha` o `-rc` se marcan automáticamente como *Pre-release* en GitHub; los tags estables (`v1.1.5a`, `v1.1.6`) se publican como *Latest*.
- **Verificación rápida `cargo check` (`.github/workflows/check-rust.yml`):** valida la compilación Rust en ~1–2 minutos al hacer Push a `main`.

## [1.1.5] - 2026-12-03
### Corregido y Mejorado (Sprint M — Excel Ejecutivo HADRON, Publicación y Alertas con Sonido)
- **Exportador Excel Ejecutivo estilo HADRON (`exports.rs`):** retomada la estética Cupertino Ejecutiva (paleta `#1C1C1E` / `#F2F2F7` / `#F9F9FB` / `#E8F8EE` / `#0A84FF`, tipografía `Segoe UI`, bordes, filas cebra, anchos automáticos, encabezados inmovilizados, autofiltros y gráficos nativos) volcando toda la información disponible en los 7 tipos de exportación:
  - *Cartera Ejecutiva:* Dashboard con 6 KPIs + gráfico de tipologías, `Base_Propiedades` completa (22 columnas) y hoja `PMKT`.
  - *Excel Cliente:* ficha individual de exposición de la propiedad seleccionada con tabla y gráfico de visitas web.
  - *Vendido Acumulado, Clientes, Consultas, Agenda Semanal y Calendario:* todos sus campos completos con estética unificada.
- **Renombrado global "Marketplace / FB" → "Publicación":** actualizadas etiquetas de la pestaña, campos, KPIs, tabla y encabezados de Excel a *Ficha de Publicación* / *Estado de Publicación* / *Publicadas* (100% compatible con backups previos).
- **Recordatorios con sonido, animaciones e íconos de alerta (`hadron_alerts_audio.js`):** campana ejecutiva sintetizada 100% offline (Web Audio API), ícono de campana animada y pulso luminoso al disparar recordatorios, chequeo automático cada 60s y control de activación + botón **"🔔 Probar sonido"** en Opciones.
- **Calendario semanal sincronizado en el motor v7:** bloques por semana (*Semana 1..6*) + puntos compactos en móvil activos en tiempo real.

## [1.1.4] - 2026-12-03
### Corregido y Mejorado (Sprint L — Android UX/UI y Calendario Responsive)
- **Ficha editable en Android:** corregida la delegación de toque en Cartera Local (fase *capture* + llamada directa a `openPropertyDetail()`), abriendo siempre la ficha editable completa al tocar cualquier propiedad.
- **Arreglo de superposición (`z-index`) en Tareas y Proyecto de Negocios:** todos los modales del sistema (`newTaskModal`, `goalsModal`, `deleteRecurrenceModal`, `optionsModal`, `newPropModal`, etc.) ahora renderizan por encima del panel móvil de Tareas, Proyecto de Negocios, Ficha e Inspector con padding de área segura.
- **Calendario mensual separado por semanas y escalable:** el calendario ahora agrupa los días en bloques visuales por semana (*Semana 1..5/6*) con contador de actividad semanal, grilla fluida `repeat(7, minmax(0, 1fr))` sin scroll horizontal e indicadores compactos en móvil que escalan a cualquier viewport (Android, tablet y Desktop).

## [1.1.3] - 2026-12-03
### Corregido y Mejorado (Sprint K)
- **Motor de ingesta real en Rust (`parser_media.rs`, paridad `v0.6.8`):** extracción completa de metadatos en fichas HTML y PDF (código real, dirección, ubicación, tipología, operación, precios USD/ARS, expensas, superficies, características, servicios, URL, agente y descripción), filtrado de HTML auxiliares dentro de `_files/` (corrige la creación de propiedades fantasma/duplicadas), fusión inteligente por código real y rescate de fotos filtrando logos, QR, tiles de mapas y placas institucionales.
- **Drag & Drop nativo (`tauri://drag-drop`) + Comprimidos multi-formato:** soporte para arrastrar carpetas completas, PDFs, HTMLs y archivos comprimidos directo a HADRON; botón **"Cargar comprimido (.ZIP / .7z / .RAR)"** sin la palabra *"masivo"*.
- **Fix pantalla "Cargando..." trabada en Android/Desktop:** cierre garantizado del overlay al cancelar o finalizar la selección de archivos (`cancel`, `visibilitychange`, `focus` + `try/finally`).
- **Seguridad Dependabot (`zip = "9.0.5"`):** cierra las 3 alertas de seguridad (`CVE-2026-115905`, `CVE-2026-115909`, `CVE-2026-115906`) adaptando `entry.name()`.
- **Desinstalador Windows (`hooks.nsh`):** limpieza total de residuos con consulta separada para conservar los archivos de la carpeta `backups/` en `Documentos\HADRON_Backups_Resguardados` si el usuario decide borrar los datos de la app.
- **GitHub Actions v2 (`release-multiplatform.yml`):** arreglo `--repo "$GITHUB_REPOSITORY"` en `gh release create`, caché de Rust (`Swatinem/rust-cache@v2`) y `tauri-cli`, selectores de plataforma en `workflow_dispatch` y actualización a actions nativos de Node.js 24.
- **Limpieza:** eliminado `compilar_local_Windows.bat` (compilador local inutilizado).

## [1.1.2] — 2026-12-03
### Versión Pública Open Source, Tipografía Empresarial y Releases Automáticas
- **Identidad 100% neutra y configurable localmente:** eliminados todos los datos personales/comerciales del código fuente; identificador actualizado a `org.hadron.crm`. Nuevo **Asistente de Perfil Profesional** al iniciar por primera vez para cargar manualmente Inmobiliaria, Corredor/Matrícula y Sitio Web (guardados solo en el dispositivo local).
- **Tipografía Empresarial (`IBM Plex Sans` + selector):** configurada `IBM Plex Sans` con cifras tabulares (`tabular-nums`) por defecto y agregado el selector de fuentes (`IBM Plex Sans`, `Inter`, `Source Sans 3`, `Plus Jakarta Sans`, `Sistema`) en *Opciones → Apariencia y Temas*.
- **GitHub Releases Públicas + Firma Fija de Android:** el workflow soporta llave fija oficial vía GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASS`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASS`) y publica automáticamente una GitHub Release con `.exe` NSIS, `hadron.exe` portable, `.dmg` y `.apk` firmado al crear un tag `v*`.

## [1.1.1] — 2026-12-03
- Paridad completa de ingesta de archivos/carpetas/ZIP, fotos por propiedad, Depurar con Gemini, `+ Período`, PDF Compartido sin ventanas emergentes, apertura asíncrona en Windows, Cupertino Claro limpio y ajustes UX/UI de Android.

## [1.1.0] — 2026-12-03
- Interfaz adaptativa moderna para Android y motor extensible de temas Cupertino claro/oscuro automático.
