---
name: desarrollo-crm-hadron
trigger: explicit_dev_task
exclude_when: [theoretical_question, initial_sprint_planning, scoped_edit_1_to_4_files, explicit_audit_only]
---
# Desarrollo CRM HADRON (Tauri 2.0 + Rust + SQLite WAL + JS Vanilla)

Guía técnica para implementar cambios, depurar fallos y cerrar versiones en HADRON CRM (Windows NSIS + Android APK, GPL-3.0-only).

## Selección de carril (obligatorio antes de actuar)
- **Carril A — Ejecución Directa (por defecto):** Para cambios acotados o mejoras claras sin riesgo estructural. Leer solo los archivos involucrados, aplicar cambios respetando invariantes, validar (`node --check` en JS tocados, revisión estática Rust) y entregar pasos de prueba. No tocar SemVer, ZIP ni Drive salvo pedido explícito.
- **Carril B — Ciclo Controlado (`BUILD -> REVIEW -> HUMAN VERIFY -> PACKAGE`):** Activar únicamente si un bug falló en intento previo / rompió CI, si toca zonas críticas (`p2p_sync.rs`, `storage.rs`, `backups.rs`, `lan_sync.rs`, `hooks.nsh`, migraciones SQLite) o al cerrar/empaquetar release.

## Invariantes intocables
- Título estático: `"HADRON — CRM Inmobiliario Local"` en `src-tauri/tauri.conf.json`.
- Aislamiento de canales en `constants.rs` (`GestionInmobiliaria_Datos` vs `_nightly`).
- Integridad Desktop (`>= 1024px`): todo estilo móvil encapsulado bajo `html[data-viewport="mobile"]` o `.hadron-mobile`.
- Retrocompatibilidad: `#[serde(default)]` en structs Rust nuevos; volcar/hidratar `spell_custom_dict`.
- Higiene GPL v3.0: cero datos privados hardcodeados; depurar código obsoleto al migrar arquitecturas.
- SemVer sincronizado (solo al empaquetar): `Cargo.toml`, `tauri.conf.json`, `constants.rs`, `src-web/index.html`, `CHANGELOG.md`.

## Comandos para el desarrollador (cero suposiciones de entorno)
- **Nunca asumir herramientas instaladas en la PC** (`cargo`, `rustc`, `node`, `npm`, `python`, `java`, `gradle`, etc.) al pedirle al desarrollador que ejecute comandos.
- **Priorizar GitHub Actions CI** para compilar, correr tests y validar CodeQL en la nube.
- Si hace falta sugerir un comando local opcional, aclarar que es **opcional**, indicar en qué carpeta correrlo, cómo comprobar si la herramienta está instalada y ofrecer el flujo por GitHub Actions (o cómo instalarla) como alternativa directa.
