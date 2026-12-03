# Cómo contribuir a HADRON CRM

¡Gracias por tu interés en mejorar **HADRON**! Este proyecto es código abierto bajo licencia **GNU GPL v3.0 (`GPL-3.0-only`)**.

## Reglas antes de enviar un Pull Request
1. **Respetar las zonas protegidas:** arranque instantáneo, almacenamiento local SQLite WAL, compatibilidad hacia atrás con backups `schema_version = 2`, y ejecución sin nube obligatoria.
2. **Contratos Frontend ↔ Rust:** cualquier cambio en un comando `#[tauri::command]` debe verificar que los nombres de parámetros y claves JSON devueltas coincidan 1-a-1 con `src-web/js/hadron_api_bridge.js` y `src-web/js/hadron_core_app.js`.
3. **Sin secretos en el código:** nunca incluir API keys, bases de datos personales (`cartera.db`), ni backups `.ZIP` en los commits.
4. **Propiedad de marca:** el código fuente se comparte bajo GPL-3.0, pero las marcas **HADRON**, **EXCELLENCE SERVICIOS INMOBILIARIOS** y la matrícula **MATIAS JESUS RAGUSA CCI MAT1269** permanecen reservadas a sus titulares y no deben usarse en forks de terceros.
