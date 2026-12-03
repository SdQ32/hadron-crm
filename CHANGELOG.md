# Changelog — HADRON CRM Inmobiliario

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
