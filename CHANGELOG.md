# Changelog — HADRON CRM Inmobiliario

## [1.1.0] — 2026-12-03
### App Android UX/UI Moderna (Adaptativa, sin duplicar código)
- **Detección automática de Android/móvil (`hadron_android.css` + `hadron_android_ux.js`):** reorganiza el mismo DOM de HADRON sin alterar la experiencia de escritorio en Windows/macOS.
- **Menú superior derecho (3 rayitas / Drawer):** agrupa *Propiedades, Calendario, CRM, Archivos y Exportaciones* y *Configuración y Temas* en un panel deslizable lateral.
- **Propiedades Master-Detail:** pestañas y controles arriba, Cartera Local visible por defecto sin abrir edición, bloques de resumen (KPIs) abajo de todo; al tocar una propiedad se abre la vista completa de edición por encima con **flecha atrás (`←`) arriba a la derecha**.
- **Calendario Split 50/50:** mitad superior con el calendario mensual y mitad inferior con la cronología scrolleable independiente.
- **Botón flotante (FAB) inferior derecho:** abre el panel dividido **1/3 superior = Proyecto de Negocios** y **2/3 inferiores = Tareas y Eventos**.
- **CRM y Opciones adaptadas a Android:** pestañas desplazables táctiles, inputs sin zoom accidental y opciones adaptadas al almacenamiento local privado y backups compartibles (ocultando acciones del Explorador de Windows).

### Sistema Extensible de Temas (Cupertino Automático + Comunidad)
- **Modo Claro / Oscuro automático** sincronizado en tiempo real con el sistema del teléfono o PC (`prefers-color-scheme`), con presets **Cupertino Oscuro**, **Cupertino Claro**, **Nord Polar**, **Catppuccin Mocha** y **Material You Claro**.
- **Creador integrado de temas (`+ Sumar tema`)** dentro de *Opciones → Apariencia y Temas* para definir y guardar temas personalizados.

## [1.0.2] — 2026-12-03
### Errores Graves Corregidos
- **Elección previa de carpeta de datos en PC:** en el primer arranque en Windows/macOS, HADRON ya no crea `Documentos\GestionInmobiliaria_Datos` por anticipado; muestra una pantalla bloqueante para elegir tu carpeta (o confirmar Documentos) antes de inicializar `cartera.db`.
- **Cambio real de carpeta de datos:** `cmd_pick_folder` ahora persiste automáticamente la nueva ruta en `hadron_config.json` y `workspace_path.txt` e inicializa el nuevo workspace de inmediato.
- **Creación instantánea de propiedades:** `cmd_create_property` ahora devuelve la lista completa `properties` actualizada junto con `property`, mostrando la propiedad nueva al instante sin recargar.

### Errores Funcionales Corregidos
- **Posponer `+1 hora` en recordatorios:** ahora desplaza el vencimiento desde `max(vencimiento, ahora) + 1 hora` y establece `snoozeUntil`, quitando el cartel de la pantalla inmediatamente.
- **Validación estricta de Teléfono / WhatsApp:** los campos de teléfono en Clientes y Consultas solo aceptan dígitos, `+` inicial, espacios, guiones y paréntesis (ej. `+54 9 341 217-3959`).
- **Dólar Oficial Promedio en vivo:** consulta real a `dolarapi.com/v1/dolares/oficial` con cálculo de promedio y caché local offline en `hadron_config.json`.
- **Abrir carpeta en exportaciones:** `cmd_open_path` ahora respeta `reveal: true` y abre el Explorador de Windows con el archivo Excel seleccionado (`explorer.exe /select`) en lugar de abrir Excel.
- **Dominio base precargado:** configurado por defecto en `https://www.inmobiliariaexcellence.com/`.

### Observabilidad, Android y Repositorio Abierto
- **Logs estructurados (Realizado vs. Esperado):** registro automático `[OK]` / `[CONTRACT_MISMATCH]` / `[ERROR]` en `crm_inmobiliario.log`.
- **Android APK firmado automáticamente (v1+v2+v3)** en GitHub Actions (`HADRON-Android-signed.apk`).
- Agregados `SECURITY.md` y `CONTRIBUTING.md` para la publicación abierta en GitHub.

## [1.0.1] — 2026-12-02
- Almacenamiento local nativo en Android (`app_data_dir`), backups por bytes con compartir nativo, eliminación del `.msi` y desinstalador NSIS limpio (`hooks.nsh`).
