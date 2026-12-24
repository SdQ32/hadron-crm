---
name: specforge-workflow-ia
trigger: explicit_prd_or_sprint_plan
exclude_when: [simple_bugfix, direct_implementation]
---
# SpecForge Workflow IA (Planificación en 3 Compuertas)

Transforma lluvias de ideas o listas de requisitos en un plan ejecutable ordenado por dependencia técnica, sin editar código durante la planificación.

1. **Compuerta 1 — `CLARIFY` (opcional):** 1 pasada mínima de inspección si falta contexto + máximo 2–4 preguntas cerradas sobre ambigüedades reales. Saltar si ya está claro.
2. **Compuerta 2 — `ARCH & DATA`:** Ordenar por dependencia (Bloqueantes -> Datos/Contratos -> Lógica -> UI/UX -> Cierre) y listar 3–5 riesgos protegidos.
3. **Compuerta 3 — `SPEC`:** Tareas atómicas (`T-01`, `T-02`...) de 4–6 puntos por sprint (dividir en Sprint A / B si excede) con objetivo, archivos exactos y criterio de verificación humana. Detenerse para aprobación antes de editar código.
