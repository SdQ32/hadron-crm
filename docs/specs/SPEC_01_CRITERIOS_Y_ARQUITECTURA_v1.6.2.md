# SPEC 01 — Criterios de Ingeniería, Hábitos de Trabajo y Arquitectura (`v1.6.1` → `v1.6.2`)

**Proyecto:** HADRON — CRM Inmobiliario Local (Windows + Android)  
**Estado:** Aprobado para ejecución (`Spec-First`)  
**Horizonte:** Estabilización `v1.6.1` (completada) y evolución arquitectónica `v1.6.2`  
**Audiencia:** Equipo humano (sin jerga innecesaria) y agentes de IA (Gemini 4 Neon / Modo Tarea)

---

## 1. Propósito de este documento

Establecer reglas claras y verificables para que cada cambio nuevo en HADRON:
1. **No rompa funciones que ya andan bien** (regla de cero regresiones).
2. **Consuma pocos recursos** (RAM y disco controlados, especialmente en ventanas web).
3. **Sea fácil de leer y editar** tanto para personas como para agentes de IA, evitando archivos gigantes imposibles de mantener.
4. **Conserve la privacidad local-first**: los datos inmobiliarios viven en la carpeta del usuario, nunca en servidores de terceros no autorizados.

---

## 2. Invariantes protegidos de HADRON (Nunca romper)

Antes de cerrar cualquier cambio o versión, se debe verificar el cumplimiento estricto de estos 7 puntos:

| # | Invariante | Qué verificar |
|---|---|---|
| 1 | **Título estático de ventana** | `src-tauri/tauri.conf.json` mantiene exactamente `"HADRON — CRM Inmobiliario Local"`. |
| 2 | **Versionado SemVer sincronizado** | Formato con guion (`1.6.2-nightly.N` o `1.6.2`, nunca `_`) sincronizado en los 5 archivos: `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/constants.rs`, `src-web/index.html` (`#appVersionBadge`) y `CHANGELOG.md`. |
| 3 | **Aislamiento de canales** | La versión estable usa `GestionInmobiliaria_Datos` y la nightly usa `GestionInmobiliaria_Datos_nightly`. Jamás deben mezclar bases ni configuraciones. |
| 4 | **Separación Escritorio vs. Móvil** | El diseño de escritorio (`>= 1024px`) queda intacto; los estilos de celular viven aislados bajo `html[data-viewport="mobile"]` (`hadron_mobile.css`). |
| 5 | **PDFs limpios de marca interna** | Ningún PDF exportado (Ficha Comercial, Ficha de Exposición) menciona `"HADRON"` ni el número de versión. |
| 6 | **Compatibilidad de configuración** | Todo campo nuevo en `HadronConfig` (`src-tauri/src/storage.rs`) lleva `#[serde(default)]` y se actualiza en todos los inicializadores manuales de `src-tauri/src/backups.rs`. |
| 7 | **Auditoría y privacidad de datos** | `scripts/audit_hadron.py` pasa `5/5`, cero comandos huérfanos en `hadron_api_bridge.js` y cero números de teléfono reales (ej. prefijos personales) en código o tests. |

---

## 3. Hábitos de trabajo (Personas y Agentes de IA)

### Flujo obligatorio Spec-First
1. **Definir antes de tocar código:** todo módulo nuevo o cambio de arquitectura parte de una Spec breve en `docs/specs/` que indica qué archivos se crean/editan y qué invariantes se protegen.
2. **Cambios chicos y verificables:** cada incremento (nightly o sprint) resuelve un bloque coherente y se valida con una lista de pruebas concreta en Windows y Android.
3. **Sin promesas vacías ni suposiciones:** si falta un dato o falla una compilación en GitHub Actions, se corrige la causa raíz antes de seguir sumando funciones.
4. **Ventanas externas aisladas:** toda web externa (CRMs como Adinco/Tokko/Xintel o Facebook Marketplace) corre en ventanas sin acceso al puente interno de Tauri (`capabilities/default.json` solo autoriza `main` y `hadron_fb_hud`), se crea bajo demanda (0 MB de RAM al abrir HADRON) y se destruye por completo al cerrarse para liberar 100% de la memoria, manteniendo cookies en disco.

---

## 4. Paso 0 obligatorio — Actualizar el auditor automático

Hoy `scripts/audit_hadron.py` (Anillo 1) revisa archivos JS con `os.listdir(JS_DIR)`, lo cual **solo inspecciona la raíz de `src-web/js/`** e ignora subcarpetas como `src-web/js/features/publishers/`.

**Acción requerida antes de mover archivos:**
- Reemplazar el listado plano en `scripts/audit_hadron.py` por un recorrido recursivo con `os.walk(JS_DIR)` para que todos los módulos en `core/`, `features/` y `ui/` queden auditados automáticamente (sintaxis, comandos IPC y reglas de calidad).

---

## 5. Hoja de ruta técnica hacia `v1.6.2`

### A. Backend Rust — División de `commands.rs` (~3.200 líneas)
Dividir `src-tauri/src/commands.rs` en una carpeta `src-tauri/src/commands/` manteniendo el mismo `invoke_handler` en `lib.rs`:
- `commands/mod.rs` (re-exportaciones limpias)
- `commands/config.rs` (configuración global, carpetas, diagnóstico)
- `commands/profiles.rs` (selector de perfiles, cambio de perfil, desbloqueo cifrado)
- `commands/properties.rs` (propiedades, fotos, exportaciones)
- `commands/crm.rs` (clientes, consultas, agenda, notas)
- `commands/sync_backup.rs` (backups por perfil y P2P)
- `commands/publishers.rs` (CRMs externos y HUD de Facebook Marketplace)

### B. Búsqueda instantánea con SQLite FTS5 (proyección `v1.6.2`)
- Agregar índice de texto completo (`FTS5`) sobre propiedades, clientes y notas dentro de cada base de datos de perfil para filtrar miles de fichas en milisegundos sin congelar la interfaz.
- Mantener disparadores (`triggers`) automáticos al insertar, editar o borrar registros para que el índice nunca quede desactualizado.

### C. Frontend modular por dominio (ver `SPEC_03`)
- Migrar de forma gradual (patrón *Strangler Fig*) los 34 archivos planos y el monolito `hadron_core_app.js` (~181 KB) hacia `core/`, `features/` y `ui/` sin romper ninguna pantalla.
