---
name: hadron-continuidad-chat
trigger: explicit_checkpoint_or_handover
exclude_when: [chat_start, routine_coding, daily_tasks]
---
# HADRON Continuidad de Chat (Checkpoint / Handover)

Activar ÚNICAMENTE cuando el usuario escriba explícitamente `checkpoint`, `cerrar hito` o `handover`.
Genera un bloque compacto (máximo 12 líneas) con:
- Versión / Rama y estado del último hito cerrado.
- Decisiones bloqueadas e invariantes activas.
- Pendiente inmediato y archivos de referencia.
Actualizar `.ai/HANDOVER.md` antes de cerrar y no disparar auditorías ni subidas automáticas.
