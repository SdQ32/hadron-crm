# Cómo contribuir a HADRON CRM

¡Gracias por tu interés en mejorar **HADRON**! Este proyecto es código abierto bajo licencia **GNU GPL v3.0 (`GPL-3.0-only`)**.

## Flujo de Ramas y Versionado Semántico (SemVer)
- **`main` (Estable):** contiene únicamente versiones listas para producción (`v1.3.0`, `v1.3.1`, `v1.3.2` para correcciones y mejoras incrementales; `v1.4.0` para módulos mayores).
- **`nightly` (Pruebas):** recibe sprints acotados (`v1.3.1-nightly.1`, etc.) con carpeta de datos aislada (`GestionInmobiliaria_Datos_nightly`) para probar sin tocar la base de producción.
- Nunca se mergea `nightly` en `main` sin pasar el checklist completo y las 4 auditorías de calidad.

## Metodología de Sprints Acotados (Desarrollo Humano o Asistido por IA)
Para mantener escalabilidad, contexto limpio y evitar regresiones en cascada:
1. **Sprints cortos (máximo 4 a 6 puntos):** dividir lluvias de ideas grandes en iteraciones acotadas ordenadas por dependencia técnica (Bugs → Datos/Rust → Lógica → UI/UX → Empaquetado).
2. **Zonas protegidas:** arranque instantáneo, SQLite WAL con `busy_timeout`, compatibilidad hacia atrás con backups `.ZIP` (`schema_version = 2` + SHA-256), 0 diálogos nativos (`alert`/`confirm`/`prompt`) y ejecución 100% offline.
3. **Contratos Frontend ↔ Rust:** cualquier cambio en un comando `#[tauri::command]` debe registrarse en `src-tauri/src/lib.rs` y coincidir 1-a-1 con `src-web/js/hadron_api_bridge.js`.
4. **Auditorías periódicas en 4 pasadas:** (1) Backend Rust y tests, (2) Núcleo Frontend y timers, (3) Módulos funcionales y privacidad pública, (4) Documentación y `CHANGELOG.md`.
5. **Privacidad pública estricta:** 0 datos personales, 0 API keys, 0 teléfonos reales y 0 nombres de inmobiliarias específicas en código, pruebas o capturas.

## Documentación Técnica
- [Arquitectura del Proyecto](docs/ARCHITECTURE.md)
- [Esquema SQLite y Reglas de Migración](docs/DATA_SCHEMA.md)
- [Contratos IPC Frontend ↔ Rust](docs/IPC_CONTRACTS.md)
- [Política de Backups e Integridad SHA-256](docs/BACKUP_POLICY.md)

### Checklist obligatorio antes de mergear `nightly` → `main`
1. `cargo check` y `cargo test --lib` en verde (0 warnings, 0 `.unwrap()` en rutas de producción).
2. `node --check src-web/js/*.js` sin errores y 0 IDs duplicados en `src-web/index.html`.
3. Cero llamadas a `alert()`, `confirm()` o `prompt()` nativos del navegador.
4. Cualquier nueva entidad o archivo `.md` contemplado en `backups.rs` y verificado en los tests.
5. Cero datos personales, claves API o nombres de inmobiliarias reales en el repositorio.
