# AGENTS.md — Guía Operativa para Agentes de IA y Desarrolladores (HADRON CRM)

Este documento define las reglas de arquitectura, flujo de trabajo por compuertas y contratos técnicos obligatorios para desarrollar, auditar y mantener **HADRON CRM** (actualmente en **v1.4.0 Estable** y preparando **v1.5.0 — Android & Dual Viewport**).

## 1. Stack y Estructura del Proyecto

- **Backend nativo:** Rust + Tauri 2.0 (`src-tauri/src/`).
  - `storage.rs`: SQLite en modo WAL (`hadron.db`), configuración local (`hadron_config.json`), esquema y migraciones.
  - `backups.rs`: Exportación/restauración `.ZIP` con SHA-256, fotos, notas `.md`, diccionario ortográfico y configuración completa (inmobiliaria, matrícula, prefijo, dominio, Gemini API).
  - `commands.rs`: Comandos IPC Tauri (`cmd_*`) y puente de guardado/exportación.
  - `exports.rs`: Generación nativa de Excel (`.xlsx`) para Propiedades, Clientes, Consultas, Calendario, Agenda Semanal y Vendido Acumulado.
  - `constants.rs`: `APP_VERSION` (SemVer estricto), `SCHEMA_VERSION`, `DEFAULT_CRM_KEYS` y nombres de carpetas (`GestionInmobiliaria_Datos` en estable, `GestionInmobiliaria_Datos_nightly` en tags `-nightly*`).
- **Frontend:** HTML5 + CSS3 (`src-web/css/hadron.css` + Tailwind) + JavaScript Vanilla modular (`src-web/js/*.js`) sin bundler obligatorio.
- **Auditoría automatizada:** `python3 scripts/audit_hadron.py` (5 Anillos concéntricos).

## 2. Reglas de Oro (Inviolables)

1. **Cero pérdida de datos y retrocompatibilidad de backups:** Todo campo nuevo en `HadronConfig` o en entidades del CRM (`properties`, `clients`, `inquiries`, `notes`, etc.) debe usar `#[serde(default)]` en Rust y degradar con valores seguros en JS para restaurar backups antiguos sin errores.
2. **Privacidad de repositorio público (GNU GPL v3.0):** Jamás hardcodear nombres reales de inmobiliarias, matrículas, correos, teléfonos ni API keys en el código fuente. `DEFAULT_BASE_URL`, `DEFAULT_BROKER_AGENCY` y `DEFAULT_BROKER_CREDENTIAL` deben permanecer vacíos (`""`).
3. **SemVer sincronizado en 4 lugares:** `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/constants.rs` y `#appVersionBadge` en `src-web/index.html`.
   - Tags `-nightly*` compilan únicamente Windows en GitHub Actions y aíslan sus datos en `GestionInmobiliaria_Datos_nightly`.
   - Tags estables (`v1.4.0`, `v1.5.0`) compilan multiplataforma (Windows, macOS, Linux y Android).
4. **Cero scripts JS huérfanos:** Todo archivo en `src-web/js/*.js` debe estar enlazado con prefijo `./js/` en `src-web/index.html`. El Anillo 3 de `scripts/audit_hadron.py` bloquea automáticamente cualquier archivo faltante.
5. **Fechas siempre en hora local (nunca `toISOString().slice(0, 10)`):** En zonas horarias negativas (ej. Argentina UTC-3), `toISOString()` adelanta un día después de las 21:00 hs. Usar siempre `localIsoDate(d)` basado en `getFullYear()`, `getMonth() + 1` y `getDate()`.
6. **Animaciones simétricas ("ida y vuelta") sin parpadeo:**
   - Evitar `opacity: 0` en cambios de pestaña sobre fondos oscuros (usar `opacity: 0.78 -> 1` para evitar parpadeos negros).
   - Al colapsar paneles o cerrar pestañas, animar las mismas propiedades que al abrir (`max-width`, `opacity`, `transform`) sin propiedades instantáneas que rompan la transición (no usar `width: 0 !important` si la transición es sobre `max-width`).
   - En listas con borde izquierdo activo (`border-l-4`), usar `border-b` en cada ítem en lugar de `divide-y` para evitar que Tailwind sobrescriba `border-left-color` en los elementos posteriores al primero.

## 3. Flujo de Trabajo Spec-Driven (6 Fases)

1. **CLARIFY:** Aclarar alcance, datos afectados y criterios de aceptación antes de tocar código.
2. **SPEC / PLAN:** Dividir en sprints cortos y atómicos (máximo 1 responsabilidad por módulo JS o comando Rust).
3. **BUILD:** Aplicar cambios quirúrgicos respetando contratos IPC y zonas protegidas.
4. **REVIEW:** Ejecutar `python3 scripts/audit_hadron.py` (debe aprobar 5/5 anillos con 0 advertencias) + `node --check` en los `.js` modificados + verificación de llaves/structs en Rust.
5. **VERIFY:** Probar el flujo de backup/restore y los casos borde (fechas UTC-3, cierre de pestañas con `Ctrl+W`/ruedita, viewport reducido).
6. **DELIVER:** Actualizar `CHANGELOG.md`, `README.md`, empaquetar limpio (sin `target/`, `.git/`, `node_modules/`) y etiquetar según SemVer.

## 4. Contrato de Próxima Etapa: v1.5.0 (Android y Dual Viewport Desktop/Mobile)

Al desarrollar para **v1.5.0**, todo módulo nuevo o refactorizado debe respetar la separación entre **Desktop (`>= 1024px`)** y **Mobile / Android (`< 1024px` o `is_mobile()`)**:

- **Detección de plataforma:** En Rust usar `WorkspaceStorage::is_mobile()` (`#[cfg(target_os = "android")]`); en frontend usar `document.documentElement.dataset.platform` (`desktop` | `android`) y breakpoints responsivos (`< 1024px`).
- **Navegación Mobile:** Barra inferior fija (Bottom Tab Bar) con áreas táctiles mínimas de `44x44px` (`safe-area-inset-bottom`), en reemplazo de hover dropdowns de escritorio.
- **Vistas adaptativas:** En móvil las vistas duales (`Cartelera + Ficha`) funcionan en flujo **Master → Detail** con botón de regreso y gestos táctiles, sin multi-pestañas horizontales apretadas.
- **Almacenamiento Android:** Usar el directorio privado de la app (`app_data_dir`) y el selector nativo de archivos Android para importar/exportar backups `.ZIP` y fotos de cámara/galería sin depender de rutas de escritorio.
