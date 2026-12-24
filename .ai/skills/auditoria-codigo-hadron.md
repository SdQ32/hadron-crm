---
name: auditoria-codigo-hadron
trigger: explicit_audit_only
exclude_when: [routine_dev, bugfix, nightly_packaging]
---
# Auditoría de Código HADRON (5 Anillos — Solo Diagnóstico)

Activar únicamente cuando el usuario solicite explícitamente auditar código, arquitectura, seguridad o validar una versión estable.

## Método (Script primero, lectura selectiva después)
1. Ejecutar `node --check src-web/js/*.js` y `python scripts/audit_hadron.py`.
2. Abrir archivos fuente solo donde haya advertencias o en el subsistema pedido (5 anillos completos o 1 anillo focalizado).
3. Entregar informe priorizado (**Crítico / Medio / Mejora**) con archivo, línea y riesgo. **No modificar archivos** hasta confirmación del usuario.

## Los 5 Anillos
1. Sintaxis JS/JSON, conflictos Git (`<<<<<<<`), patrones Rust (`E0716`/`E0597`/`E0063`) y tests.
2. Contratos `Default`/structs, SemVer en 5 archivos, título estático y aislamiento Stable/Nightly.
3. Correspondencia 1:1 IPC (`commands.rs` <-> `lib.rs` <-> `hadron_api_bridge.js`), IDs DOM y encapsulado móvil.
4. Integridad SQLite/WAL, backups SHA-256, P2P/LAN, `spell_custom_dict`, `tombstones` y `hooks.nsh`.
5. Higiene pública GPL v3.0, seguridad de datos sensibles (CSP, esquemas URL, cifrado) y deuda técnica.
