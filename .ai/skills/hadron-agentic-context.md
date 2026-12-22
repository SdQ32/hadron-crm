---
name: hadron-agentic-context
trigger: scoped_edit_1_to_4_files
exclude_when: [sprint_planning, full_audit, release_packaging]
---
# HADRON Agentic Context (Edición Acotada / Hotfix)

Optimiza tokens y lectura mínima para hotfixes, reruns o cambios acotados de 1 a 4 archivos en HADRON CRM.
1. Leer `.ai/HANDOVER.md` (o `AGENTS.md`) + únicamente los 1–4 archivos afectados en una sola pasada.
2. Aplicar el cambio mínimo respetando las invariantes (Desktop `>= 1024px`, título estático, `#[serde(default)]`).
3. Validar solo con `node --check` sobre los JS tocados y chequeo manual de lifetimes/structs en Rust (`E0716`, `E0597`, `E0063`).
4. No correr auditorías completas, no actualizar SemVer ni generar paquetes ZIP/Drive.
