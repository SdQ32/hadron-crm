# Cómo contribuir a HADRON CRM

¡Gracias por tu interés en mejorar **HADRON**! Este proyecto es código abierto bajo licencia **GNU GPL v3.0 (`GPL-3.0-only`)**.

## Reglas antes de enviar un Pull Request
1. **Respetar las zonas protegidas:** arranque instantáneo, almacenamiento local SQLite WAL, compatibilidad hacia atrás con backups `schema_version = 2`, y ejecución sin nube obligatoria.
2. **Contratos Frontend ↔ Rust:** cualquier cambio en un comando `#[tauri::command]` debe verificar que los nombres de parámetros y claves JSON devueltas coincidan 1-a-1 con `src-web/js/hadron_api_bridge.js` y `src-web/js/hadron_core_app.js`.
3. **Sin secretos ni datos personales:** nunca incluir API keys, bases de datos personales (`cartera.db`), datos de inmobiliarias específicas ni backups `.ZIP` en los commits.


## Documentación Técnica y Especificación del Proyecto

Antes de abrir un Pull Request, revisá la especificación viva en `docs/`:
- [Arquitectura del Proyecto](docs/ARCHITECTURE.md)
- [Esquema SQLite y Reglas de Migración](docs/DATA_SCHEMA.md)
- [Contratos IPC Frontend ↔ Rust](docs/IPC_CONTRACTS.md)
- [Política de Backups e Integridad SHA-256](docs/BACKUP_POLICY.md)

### Checklist obligatorio antes de mergear `nightly` → `main`
1. `cargo check` y `cargo test --lib` en verde en GitHub Actions.
2. `node --check src-web/js/*.js` sin errores.
3. Ningún número mágico nuevo sin registrar en `constants.rs` o `hadron_constants.js`.
4. Cualquier nueva entidad o archivo incluido en `backups.rs` y verificado en los tests.
5. Cero datos personales, claves API o nombres de inmobiliarias reales en el repositorio.
