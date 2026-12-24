# Índice de Skills Portables — HADRON CRM

Regla general: **cero activación en cascada** (elegir únicamente la skill que corresponde al tipo de pedido; los triggers son mutuamente excluyentes).

- `desarrollo-crm-hadron.md`: Implementación técnica, depuración y empaquetado controlado. Ejecución directa liviana (Carril A) por defecto; ciclo `BUILD -> REVIEW -> HUMAN VERIFY -> PACKAGE` (Carril B) solo ante fallos complejos, zonas críticas (`p2p_sync.rs`, `storage.rs`, `backups.rs`, `hooks.nsh`, exportadores) o cierre de release.
- `hadron-agentic-context.md`: Ediciones puntuales de 1 a 4 archivos, hotfixes o reruns con lectura mínima de contexto.
- `hadron-continuidad-chat.md`: Bloque compacto de cierre de hito (`checkpoint` / `cerrar hito` / `handover`) solo bajo pedido explícito.
- `auditoria-codigo-hadron.md`: Auditoría estructural en 5 anillos (o diagnóstico de 1 anillo, modo solo lectura) únicamente bajo pedido explícito.
- `specforge-workflow-ia.md`: Planificación de sprints o PRD con 3 compuertas livianas (`CLARIFY`, `ARCH-DATA`, `SPEC`) sin editar código hasta aprobación.

## Skills Aisladas (NO cargar en desarrollo de HADRON CRM)
- `laboratorio-practico-web.md`
- `compendio-academico-unr.md`
- `investigacion-tecnica-inmobiliaria.md`
