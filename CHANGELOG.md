# HADRON — Registro de Cambios (Changelog)

## v1.0.0 (2026-12-02) — Transición Multiplataforma a Tauri 2.0 + Rust (Windows 11, macOS y Android)

* **Núcleo nativo en Rust (`src-tauri/`)**: Reemplaza el empaquetado pesado Python/PyInstaller por un núcleo nativo liviano con SQLite WAL embebido (`rusqlite`, `SCHEMA_VERSION = 2`), exportación/restauración `.ZIP` retrocompatible (`backups.rs`), generación nativa de Excel y gráficos (`rust_xlsxwriter` en `exports.rs`) y soporte unificado desktop + móvil (`mobile_entry_point`).
* **Puente transparente frontend (`src-web/js/hadron_api_bridge.js`)**: Intercepta automáticamente las llamadas `/api/...` y las encamina a los 16 comandos Rust `#[tauri::command]` reutilizando el 100% de las pantallas y motores de `v0.9.0`.
* **Pipeline multiplataforma (`.github/workflows/release-multiplatform.yml`)**: Compilación automática en GitHub Actions para Windows 11 (`.exe`/`.msi`), macOS Universal (`.dmg`) y Android (`.apk`), más compilador local `compilar_local_Windows.bat`.

## v0.9.0 (2026-12-02) — Limpieza de Arquitectura y Base Multiplataforma (Preparación Tauri 2.0 + Rust)

* **Extracción total de CSS y JS fuera de `static/index.html`**: Se movieron las 185 líneas de estilos a `static/css/hadron.css` y las 1.360 líneas de JavaScript inline a `static/js/hadron_core_app.js` y `static/js/hadron_ui_helpers.js`, reduciendo `index.html` a la mitad (~1.560 líneas de HTML puro) sin alterar el orden de inicialización ni las zonas protegidas.
* **Puente de transporte multiplataforma (`static/js/hadron_api_bridge.js`)**: Se incorporó `window.HadronApi` con autodetección de entorno (`pywebview`, `web` y futuro `tauri`) para desacoplar las llamadas al backend.
* **Abstracción de sistema operativo (`platform_adapter.py`)**: Centraliza apertura de rutas, rutas de configuración y soporte multi-SO (Windows, macOS y Linux) desacoplado de `app.py`.
* **Plano técnico hacia `v1.0.0` (`ARQUITECTURA_MULTIPLATAFORMA_TAURI.md`)**: Documentación completa con equivalencia de los 35 endpoints FastAPI a comandos Rust (`#[tauri::command]`), compatibilidad total del Backup `.ZIP` (`schema_version = 2`) y comandos de compilación para Windows 11, macOS y Android.

## v0.8.0 (2026-12-02) — Buscador Interpretativo, PDF Compartido (Ley 13.154) y 5 Exportaciones Excel

* **Buscador interpretativo en Cartera Local (`hadron_v8_search.js`, `hadron_v66_geo_ux.js`, `static/index.html`)**: Se eliminaron los filtros rígidos de FB, Mercado y Moneda y se incorporó un buscador minimalista 100% local que lee toda la metadata de cada propiedad, correlaciona sinónimos inmobiliarios (`depto`, `cochera`, `pileta`, `patio`, etc.), cruza calles/barrios de Rosario y localidades de Santa Fe, interpreta moneda/tope de precio (`"hasta 120k usd"`) y tolera pequeños errores de tipeo.
* **PDF Compartido multipágina para colegas (`hadron_v8_shared_pdf.js`, `static/index.html`)**: Diferenciado del *PDF Exposición* (seguimiento interno). Genera una ficha comercial veraz (Ley Prov. 13.154 / COCIR) sin código interno, sin datos del propietario ni seguimiento: Página 1 con foto principal + ficha técnica + descripción + Dirección y Precio; Página 2+ con collage ordenado de fotos + resumen acotado repitiendo Dirección y Precio en cada página. Preconfigurado con **EXCELLENCE SERVICIOS INMOBILIARIOS · MATIAS JESUS RAGUSA CCI MAT1269** y tilde opcional en *Opciones*.
* **5 nuevas exportaciones Excel individuales (`excel_exporter.py`, `app.py`, `static/index.html`)**: Se sumaron dentro de *Archivos y Exportaciones*: **Solo Calendario**, **Clientes**, **Consultas**, **Agenda Semanal** y **Vendido + Gráficas** (con gráficos nativos de Excel).

## v0.7.1 (2026-12-02) — Pestaña Unificada "Archivos y Exportaciones", +1 Hora Real y Blindaje de Backups

* **Fusión de pestaña (`static/index.html`)**: Se unificaron *Subida de Archivos* y *Exportaciones y Logs* en la pestaña **Archivos y Exportaciones**.
* **Backup sin duplicación (`static/index.html`)**: Se quitó la tarjeta duplicada de Backup Manual y Restauración de la vista de Exportaciones, manteniendo intacta y desacoplada la función completa dentro de **Opciones** (`runManualBackupRestore()`).
* **Blindaje anti-obsolescencia de Backups (`storage.py`, `app.py`)**: Se incorporó `SCHEMA_VERSION = 2` (`PRAGMA user_version` en SQLite + `manifest.json` y `database.json` en el `.ZIP`), migrador encadenado `migrate_backup_payload()` para restaurar backups antiguos sin errores y respaldo automático `_pre_restore_auto_*.json` previo a cada restauración.
* **Postergar `+1 hora` real (`hadron_v7_tasks_events.js`)**: Al tocar `+1 hora` en un recordatorio, ahora retrasa efectivamente 1 hora la fecha/hora de la tarea o evento (y su hora de fin en Eventos), actualizando al instante la lista, el Calendario y SQLite.

## v0.7.0 (2026-12-02) — Motor de Tareas y Eventos 2.0 (Recordatorios, Repetición, Colores y Buscador)

* **Tareas y Eventos (`static/js/hadron_v7_tasks_events.js`, `static/index.html`, `storage.py`)**: Se renombró la sección a **Tareas y Eventos** y se incorporó el tipo **Evento** con rango de fecha y hora (`Desde -> Hasta`), soporte multi-día unificado con barra continua en el **Calendario** y transición automática a *Pasado* sin casilla de completado.
* **Recordatorios múltiples y personalizados (`notifications.py`, `hadron_v7_tasks_events.js`)**: Permite asignar varios recordatorios simultáneos con accesos rápidos (`15 min`, `1 h`, `1 día`, `1 sem`, `1 mes`) y tiempo personalizado en minutos, horas, días, semanas o meses antes, integrados a las alertas en pantalla y notificaciones nativas de Windows.
* **Repetición con espejado y borrado por alcance (`hadron_v7_tasks_events.js`, `notifications.py`)**: Permite repetir Tareas o Eventos cada N días, semanas (eligiendo días específicos como todos los miércoles) o meses. Editar la serie actualiza todas las ocurrencias; completar una Tarea solo marca esa fecha puntual; eliminar permite elegir entre *Solo esta ocurrencia*, *Esta y las futuras* o *Todas (pasadas y futuras)*.
* **Categorización por color de casilla**: Paleta de 8 colores Cupertino + predeterminado visible en el panel lateral y en el Calendario.
* **Buscador minimalista cronológico**: Buscador en tiempo real por palabras clave sobre Tareas y Eventos ordenado cronológicamente.
* **Retrocompatibilidad garantizada (`storage.py`)**: Normalización automática de tareas heredadas de versiones anteriores con compatibilidad total en `/api/backup/export` y `/api/backup/restore`.

## v0.6.9 (2026-12-02) — Modo 100% Portátil, Desinstalador Reparado, Fechas con Día y Mejoras de Interfaz

* **Desinstalador reparado (`desinstalar_HADRON.pyw`)**: Se corrigió el fallo que abría/cerraba ventanas `cmd` repetidamente y terminaba en `nobreak` sin borrar archivos. Ahora el borrado silencioso se lanza recién después de cerrar el cartel de confirmación, espera al cierre real del proceso por PID con `ping` (sin `timeout /nobreak`) y usa únicamente `CREATE_NO_WINDOW`.
* **Modo 100% portátil sin instalador (`build_release.py`, `compilar_HADRON.bat`)**: Se eliminó `installer_app.py`. La compilación genera directamente `release_v0.6.9/` con `HADRON.exe` (portátil) y `Desinstalador_HADRON.exe`.
* **Fechas con día de la semana (`hadron_v66_geo_ux.js`)**: Todas las fechas muestran ahora el día de la semana en español manteniendo el formato sin coma (ej.: `Dic 9 miércoles 2026 10:00`).
* **Reordenamiento de pestañas (`static/index.html`, `hadron_v6_calendar.js`, `hadron_v65_core.js`)**:
  * **Calendario** pasó a la barra superior principal entre **Propiedades** y **CRM**.
  * **Datos, Servicios y Papeles** pasó a la izquierda de **Seguimiento y Gráficos** y ahora es la pestaña que se abre por defecto al entrar a una propiedad.
* **Subtítulos explicativos en íconos `?` (`static/index.html`)**: Todas las explicaciones extensas de secciones y modales se trasladaron a íconos `?` discretos con tooltip flotante al pasar el mouse.

> Numeración de desarrollo (`v0.x.x`).

## v0.6.8 (2026-11-30) — Compilador Desde Cero (.exe + Instalador .exe), Desinstalador Completo y Arquitectura Multi-Asesor

* **Compilador desde cero sin descargas innecesarias (`compilar_HADRON.bat` + `build_release.py`)**: Instala únicamente las dependencias necesarias para compilar (`requirements.txt` + PyInstaller), sin descargar `winget`, WebView2 ni Inno Setup, y genera en una sola pasada tres ejecutables independientes en `release_v0.6.8/`: `HADRON.exe`, `Desinstalador_HADRON.exe` y `Instalador_HADRON_v0.6.8.exe`.

* **Instalador ejecutable `.exe` autocontenido (`installer_app.py`)**: El instalador `Instalador_HADRON_v0.6.8.exe` ya trae embebidos `HADRON.exe` y `Desinstalador_HADRON.exe` adentro; al abrirlo en Windows 10, Windows 11 o Windows 11 LTSC no necesita internet ni Python, te permite elegir carpeta de programa y carpeta de datos, e instala todo en menos de 3 segundos.

* **Desinstalador compilado con borrado definitivo de la carpeta original (`desinstalar_HADRON.pyw` → `Desinstalador_HADRON.exe`)**: Funciona incluso sin Python, suelta el directorio activo hacia `%TEMP%` y ejecuta una limpieza externa desde `C:\` con reintentos automáticos para borrar el 100% de la carpeta original sin bloqueos de Windows, manteniendo tu opción de conservar y abrir tus backups.

* **Informe de Arquitectura Multi-Asesor y Diseño de Backend ACM + Rutinas (T-04 y T-05)**: Entregado el documento estratégico `ARQUITECTURA_HADRON_MULTI_ASESOR.html` evaluando el salto a servidor común (FastAPI + PostgreSQL + Web) y planteando el motor de comparativos por m² y rutinas coordinadas por propiedad y empresa, sin modificar todavía el código del CRM.

## v0.6.7 (2026-11-30) — Carga Instantánea 0ms, Fotos Inteligentes e Instalador Gráfico

* **Carga instantánea de Cartera local y Agenda Semanal (T-01)**: Corregida la demora inicial al abrir HADRON conectando las miniaturas de la lista de propiedades y la grilla calendario de Agenda Semanal directamente al primer render (0 ms, sin parpadeos).

* **Instalador gráfico visual y confiable (T-02)**: Reemplazado el instalador en consola negra por una ventana gráfica oscura (`instalar_HADRON.pyw` lanzada desde `instalar_HADRON.bat`) con barra de progreso, 5 pasos claros, opción de carpeta de usuario o Archivos de programa, detección de Python real evitando el acceso falso de Microsoft Store, registro de errores visible y botón final «Abrir HADRON ahora».

* **Rescate de fotos de menor calidad cuando hay menos de 8 (T-03)**: Separación real entre logos/íconos/mapas y fotos genuinas de la propiedad con menor resolución; si una propiedad tiene menos de 8 fotos, HADRON rescata automáticamente fotos reales hasta llegar a 8 sin sumar jamás duplicadas.

* **Desinstalador completo incluyendo carpeta original (T-04)**: El instalador guarda el manifiesto de instalación para que `desinstalar_HADRON.pyw` elimine de forma segura tanto la aplicación instalada como la carpeta original de HADRON (scripts y entorno), manteniendo tu elección de conservar y abrir tus backups.

* **Portada inteligente sin foto institucional (T-05)**: Detección automática de placas institucionales (por análisis visual y por repetición entre distintas propiedades) que las mueve al final de la galería para que la portada sea siempre la foto más relevante de la propiedad.

* **Una sola forma de instalar y abrir (T-06)**: Eliminados `iniciar_app.bat` y `compilar_exe.bat` para dejar un flujo único y limpio: `instalar_HADRON.bat` para instalar y el acceso directo **HADRON** en tu Escritorio para abrir.

## v0.6.6 (2026-11-30) — Matching Geográfico Inteligente, UX Refinada e Instalador 1-Clic

* **Tareas clickeables al instante (T-01)**: Corregida la demora de ~20 segundos al cambiar entre filtros de tareas (*Hoy* / *Pend.* / *Hechas*) mediante delegación de eventos permanente para editar cualquier tarea en 0 ms.

* **Matching inteligente por palabras clave y mapa Rosario / Santa Fe (T-02)**: Extracción automática de tipología, presupuesto, moneda y ubicación desde las notas de cada consulta (por ej. `Terreno 20.000USD carcaraña`), junto con un mapa interno de calles y barrios de Rosario (12 barrios) y 25 localidades/comunas de Santa Fe con sugerencias por cercanía.

* **Formato de fechas unificado sin coma (T-03)**: Todas las fechas visibles de la aplicación, tareas, calendario y fichas se muestran en formato legible abreviado sin coma (por ej. `Nov 30 2026`).

* **Agenda Semanal en grilla calendario por semanas completas (T-04)**: Reemplazados los botones sueltos de semana por una grilla mensual tipo calendario donde cada fila representa una semana completa (Lun–Dom) clickeable con indicador de actividad.

* **Cartera local con foto miniatura y título ampliado (T-05)**: Cada propiedad en la lista izquierda muestra ahora su foto de portada en miniatura y un título/dirección más grande y legible.

* **Desinstalador gráfico con protección de backups (T-06)**: Nueva ventana gráfica (`desinstalar_HADRON.pyw` / `desinstalar_app.bat`) que elimina solo los archivos creados por HADRON, permite elegir si conservar los backups (abriendo automáticamente la carpeta de respaldos) o borrar todo, sin tocar nunca herramientas del sistema ni archivos externos.

* **Instalador 1-clic en Archivos de programa (T-07)**: Nuevo `instalar_HADRON.bat` que solicita permisos de administrador, instala dependencias si faltan, compila `HADRON.exe` con su ícono oficial, lo instala en `Archivos de programa\HADRON` y crea el acceso directo en el Escritorio y Menú Inicio (incluye además script opcional `HADRON_setup.iss` para Inno Setup).

## v0.6.5 (2026-11-30) — Rendimiento Instantáneo, UX Fluida y Backups Completos
- **Arranque instantáneo y reactividad síncrona**: Eliminada la animación de inicio, agregados lazy imports en Python y bus reactivo (`syncEverything`) con `DocumentFragment` para que altas de clientes, tareas y propiedades aparezcan al instante en buscadores, selectores y calendario.
- **Correcciones**: Acomodados botones «Copiar» en *Ficha Marketplace* sin colisiones y eliminada la comisión precargada `3%` en *Vendido Acumulado*.
- **Proyecto de Negocios (2 pantallas rotativas)**: Rotación automática cada 60 s con barrido izquierda→derecha entre metas semanales y metas anuales/salario.
- **Calendario ampliado y Tareas editables**: Casillas más grandes con marquee suave para textos largos, tareas editables al hacer clic desde cualquier vista, eventos pasados difuminados en Cronología y auto-scroll al día de hoy.
- **Clientes y Consultas flexibles + Matching editable**: Inputs de propiedad/cliente con búsqueda o texto libre; clientes clickeables para editar en modal flotante; consultas con lista de coincidencias clickeables y botón para excluir falsos positivos.
- **Base de Datos ordenable y Agenda por Mes/Semanas**: 15 columnas ordenables (`▲`/`▼`) con filas clickeables a la ficha; ECM movido a *Comercialización* y selector semanal reemplazado por *Mes + botones dinámicos de semanas*.
- **Backups v0.6.5 con confirmación de restauración**: Respaldo y restauración íntegra de toda la información diaria (incluyendo tareas, objetivos y exclusiones de matching) con modal de confirmación detallando registros restaurados y errores (`0 errores`).

## v0.6.0 (2026-11-29) — Calendario, Animación Hadron y Optimización de Espacio

* **Vista Calendario + Selector de Vista (`Fichas | Base de Datos | Calendario`)**: Calendario mensual con tareas coloreadas por prioridad, resumen semanal de consultas/agenda y columna lateral cronológica día por día.

* **Recordatorios diarios inteligentes**: En *Proyecto de Negocios*, muestra las tareas de hoy una sola vez al día al abrir el programa, con contador `1/N` y opciones **Completar**, **Posponer 1 h** y **Ocultar por hoy**.

* **Sub-pestañas en Tareas**: Filtros rápidos **Hoy**, **Pendientes** y **Completadas**.

* **Recordatorio desde Control de Visitas**: Botón directo para crear una tarea recordatorio de control de visitas y armado de exposición al cliente.

* **Logo Red de Nodos Hadron + Splash Animado 60fps + Icono `.ico`**: Nuevo logo de núcleo central y red de propiedades, ventana renombrada a **HADRON**, animación Canvas de colisión de hadrones al iniciar y ruta `/favicon.ico` (elimina el WARNING 404).

* **Compresión y optimización de espacio (`storage_optimizer.py`)**: Archivo frío `.zip` de fotos descartadas y propiedades vendidas (conservando portada WebP), compresión de backups viejos y `SQLite VACUUM + WAL TRUNCATE`.

## v0.5.5 (2026-11-29) — Dólar Oficial, Notificaciones In-App y Editor de Speechs

* **Expensas HTML/PDF**: Parser corregido para formatos argentinos con decimales `,00` y variantes de texto.

* **API Dólar Oficial**: Promedio compra/venta automático (DolarApi / Bluelytics) con sobreescritura independiente de USD o ARS y suma de comisiones en pesos al salario mensual.

* **Proyecto de Negocios semanal**: Metas ingresadas por semana + cálculo automático de volumen y ventas anuales desde *Salario Mensual* y *Comisión de Ticket Promedio*.

* **Notificaciones difuminadas in-app y Modal de Tareas**: Aviso fade-in/out sobre *Proyecto de Negocios* con sonido WebAudio (Alta), visual (Media) o solo listado (Baja), multi-vínculo de propiedades/clientes y efectos al caducar.

* **Consultas editables y Editor de Speechs**: Consultas clickeables en modal flotante, botón **Abrir carpeta de fotos** en *Ficha Marketplace*, propiedades clickeables en todas las pestañas y editor de speechs por categorías con variables `$...$`.

## v0.5.0 (2026-11-28) — CRM Relacional, Objetivos y Tareas

* **Expensas con regla preventiva**: Si el valor es `1 USD` o `1 ARS`, toma las expensas como valor principal.

* **Columna derecha fija**: 1/3 *Proyecto de Negocios* + 2/3 *Tareas con deadlines*.

* **Agenda Semanal Lunes–Domingo**: Selector de calendario dividido en *Contactación*, *Seguimientos* y *Comercialización* con etiquetas.

* **Interconexión total y Análisis de Ventas**: Clientes multi-propiedad, Consultas sin duplicación, sincronización bidireccional con *Vendido Acumulado* + gráficos anuales y Excel relacional de 7 hojas base.

## v0.4.5 (2026-11-28) — Identidad Hadron (RAÍZ) y Tipologías Rígidas

* Header minimalista, modal flotante de opciones en engranaje (`⚙️`) y eliminación de exportación a Obsidian.

* Generador automático único `RAIZ-xxxx` y tipologías rígidas (16 tipos de propiedad × 4 operaciones).

* Estética Cupertino en Excel y PDF de exposición en 2 páginas A4 completas.

## v0.4.0 (2026-11-27) — Evolución a CRM Local (Cupertino Dark)

* Rediseño Cupertino Dark en 4 pestañas principales (*Propiedades*, *CRM*, *Subida de Archivos*, *Exportaciones y Logs*).

* Alta manual de propiedades/fotos, módulos CRM (*Clientes A/B/C*, *Consultas*, *Agenda*, *Vendidos*, *Speech*), checklist de 6 papeles y Centro de Logs Diagnósticos.

## v0.3.3 (2026-11-27)

* Cierre sin bloqueo mediante diálogo nativo Win32, orden cronológico de visitas web y sistema de Backup Manual legible (`.ZIP`) con restauración.

## v0.3.2 (2026-11-27)

* Separación de precios en **USD** y **ARS (\$)** y filtros por moneda y rango mín./máx.

## v0.3.1 (2026-11-27)

* Sanitización XML en Excel, modal con ruta exacta de exportación y PDF de exposición compacto.

## v0.3.0 (2026-11-27)

* Migración a **SQLite (WAL)**, motor de lotes en segundo plano para 3.900+ archivos y `.ZIP` masivos, y bloqueo de teselas `256×256` de mapas web.

## v0.2.0 (2026-11-26)

* Transición a aplicación de escritorio local Python (FastAPI + PyWebView + openpyxl) con pantalla de carga, carpeta elegible y desinstalador seguro.

## v0.1.0 (2026-11-25)

* Versión inicial web para extracción de fichas PDF/HTML, deduplicación de fotos, seguimiento comercial y exportación a Excel.