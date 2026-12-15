# AGENTS.md — Guía Operativa para Agentes de IA y Desarrolladores (HADRON CRM)

Este documento define las reglas inviolables, contratos técnicos, zonas protegidas y el flujo de trabajo por compuertas obligatorio para cualquier agente de IA o desarrollador humano que modifique **HADRON CRM** (línea activa **v1.5.0 — Android, Dual Viewport y Sincronización Híbrida**, base estable **v1.4.3**).

## 1. Arquitectura y Mapa de Archivos

- **Backend nativo (`src-tauri/src/` — Rust + Tauri 2.0, 40 comandos IPC):**
  - `constants.rs`: fuente única de verdad para `APP_VERSION` (SemVer), `SCHEMA_VERSION`, `BACKUP_FORMAT_VERSION`, umbrales y nombres de carpetas (`GestionInmobiliaria_Datos` en estable, `GestionInmobiliaria_Datos_nightly` en tags `-nightly*`).
  - `storage.rs`: SQLite en modo WAL (`cartera.db`), `HadronConfig` (`hadron_config.json`), escritura atómica (`atomic_write_bytes`), `SHA-256`, `PRAGMA quick_check` y `Pre-Upgrade Snapshot` automático.
  - `backups.rs`: exportación/restauración integral `hadron_full_state_v4` (`.ZIP` + `SHA-256`), recuperación selectiva, fotos organizadas por carpeta, notas `.md`, diccionario ortográfico y configuración completa (datos de inmobiliaria, matrícula, prefijo, dominio, Gemini API).
  - `commands.rs`: los 40 comandos IPC (`#[tauri::command]`), incluyendo motor físico de fotos (`cmd_move_property_photo`, `cmd_sync_property_photos`, `cmd_delete_property_folders`) y apertura nativa de carpetas (`cmd_open_path` con `CommandExt::raw_arg` en Windows para rutas con espacios).
  - `parser_media.rs` y `text_cleaners.rs`: ingesta multi-portal (HTML/PDF/TXT/ZIP/7z/RAR), extracción completa desde `__NEXT_DATA__`/JSON-LD sin truncamientos, detección exacta de *Apto Crédito* / *Cochera* / *Apto Permuta* y deduplicación perceptual (aHash).
  - `notes.rs` y `exports.rs`: persistencia de Notas Markdown con categorías y generación nativa de planillas Excel (`.xlsx`).
- **Frontend (`src-web/` — HTML5 + CSS3 + JS Vanilla modular sin bundler):**
  - `css/hadron.css`, `css/hadron_themes.css`, `css/hadron_v116_crm.css`: estilos base, temas y módulos CRM de escritorio.
  - `css/hadron_android.css` y `css/hadron_mobile.css`: capa adaptativa móvil (`html[data-viewport="mobile"]`, `< 1024px`) con cero impacto en escritorio (`>= 1024px`).
  - `js/hadron_api_bridge.js`: traduce `fetch('/api/...')` a `window.__TAURI__.core.invoke('cmd_*')`.
  - `js/hadron_v150_mobile_shell.js`: motor de detección `data-platform` / `data-viewport`, Compact Top App Bar, Bottom Tab Bar fija (`>= 48px`) y Bottom Sheets táctiles con *swipe-down*.
- **Auditoría automatizada:** `python3 scripts/audit_hadron.py` (5 Anillos concéntricos obligatorios).

## 2. Reglas de Oro (Inviolables)

1. **Cero pérdida de datos y retrocompatibilidad de backups:** Todo campo nuevo en `HadronConfig` o en entidades del CRM (`properties`, `clients`, `inquiries`, `notes`, `weekly_activity`, etc.) debe usar `#[serde(default)]` en Rust y valores por defecto seguros en JS para restaurar backups de versiones anteriores sin errores.
2. **Privacidad estricta de repositorio público (GNU GPL v3.0):** Jamás hardcodear nombres reales de inmobiliarias, nombres de personas, matrículas, correos, teléfonos, rutas de usuario (`C:\Users\...`) ni API keys en el código fuente o en documentación. `DEFAULT_BASE_URL`, `DEFAULT_BROKER_AGENCY` y `DEFAULT_BROKER_CREDENTIAL` deben permanecer vacíos (`""`).
3. **Título de ventana siempre estático:** En `src-tauri/tauri.conf.json`, `"title"` debe permanecer exactamente `"HADRON — CRM Inmobiliario Local"`. Nunca anexar número de versión ni `(Nightly)` al título de la ventana.
4. **SemVer sincronizado en 4 archivos:** `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/constants.rs` y `#appVersionBadge` en `src-web/index.html`.
   - **CI Nightly (`v*-nightly*`):** compila automáticamente **Windows (`.exe`) y Android (`.apk`)** en `.github/workflows/release-multiplatform.yml` y aísla sus datos en `GestionInmobiliaria_Datos_nightly`.
   - **CI Estable (`vX.Y.Z`):** compila las 4 plataformas (**Windows, Android, macOS y Linux**).
5. **Cero scripts JS huérfanos y contratos IPC cerrados:** Todo archivo en `src-web/js/*.js` debe enlazarse en `src-web/index.html` con prefijo `./js/`, y todo `cmd_*` invocado en `hadron_api_bridge.js` debe existir en `commands.rs` y estar registrado en `lib.rs`.
6. **Fechas siempre en hora local (nunca `toISOString().slice(0, 10)`):** En zonas horarias negativas (ej. UTC-3), `toISOString()` adelanta un día después de las 21:00 hs. Usar siempre `localIsoDate(d)` basado en `getFullYear()`, `getMonth() + 1` y `getDate()`.
7. **Rutas de Windows con espacios en `explorer.exe`:** Nunca usar `cmd.arg(format!("/select,{}", path))` en Windows porque Rust envuelve `"/select,..."` completo entre comillas y Explorer cae silenciosamente a *Documentos*. Usar `CommandExt::raw_arg(format!("/select,\"{}\"", win_path))` con barras `\` y sin prefijo `\\?\`.
8. **Animaciones simétricas ("ida y vuelta") sin parpadeo:** Evitar `opacity: 0` en cambios de pestaña sobre fondos oscuros (`0.78 -> 1`), animar las mismas propiedades al abrir y cerrar, y usar `border-b` en listas con `border-l-4` activo en lugar de `divide-y`.
9. **Separación Desktop vs Mobile (`v1.5.0+`):**
   - Desktop (`>= 1024px`, `html[data-viewport="desktop"]`) no debe sufrir cambios visuales ni regresiones por reglas móviles.
   - Mobile (`< 1024px`, `html[data-viewport="mobile"]`) exige áreas táctiles mínimas de `48x48px`, `env(safe-area-inset-bottom)`, cero dependencia exclusiva de `:hover` o atajos de teclado, y flujo *Master → Detail* con botón `← Volver`.

## 3. Flujo de Trabajo Spec-Driven (6 Fases y Compuertas)

1. **CLARIFY:** Confirmar alcance, archivos afectados, contratos IPC y criterios de aceptación antes de editar.
2. **SPEC / PLAN:** Dividir en sprints cortos y atómicos (1 responsabilidad clara por sprint o módulo).
3. **BUILD:** Aplicar cambios quirúrgicos respetando zonas protegidas y sin romper la estructura modular.
4. **REVIEW (Compuerta obligatoria):**
   - Ejecutar `node --check src-web/js/*.js` (0 errores de sintaxis).
   - Ejecutar `python3 scripts/audit_hadron.py` (debe devolver `APROBADO — 5/5 anillos limpios, 0 advertencia(s)`).
   - Verificar en Rust llaves, tipos, `#[cfg(target_os = "...")]` y `cargo check` / `cargo test --lib` cuando el toolchain esté disponible.
5. **VERIFY:** Validar casos borde (rutas con espacios en Windows, fechas UTC-3, restauración de backups antiguos, viewport `< 1024px` y `>= 1024px`).
6. **DELIVER:** Actualizar `CHANGELOG.md` y la documentación afectada en `docs/`, empaquetar limpio (sin `target/`, `.git/`, `node_modules/`, `__pycache__/`) y etiquetar según SemVer.

## 4. Documentación Relacionada

Antes de tocar almacenamiento, backups o comandos IPC, consultar obligatoriamente:
- `docs/ARCHITECTURE.md`
- `docs/DATA_SCHEMA.md`
- `docs/BACKUP_POLICY.md`
- `docs/IPC_CONTRACTS.md`
