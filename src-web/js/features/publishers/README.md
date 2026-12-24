# `src-web/js/features/publishers/`

Carpeta base de la reorganización progresiva del frontend (**`v1.6.1` → `v1.7.0`**) para módulos de publicación y canales externos.

## Módulos planificados (`v1.6.1`)
- `external_crm.js`: configuración de CRMs argentinos (Adinco, Tokko, Xintel, etc.), apertura en ventana secundaria con sesión persistente y barra **Puente CRM**.
- `facebook_assistant.js`: asistente *Human-in-the-Loop* en 5 pasos para Facebook Marketplace (copia en 1 clic, generador local de etiquetas, carpeta de fotos y recordatorio a 7 días).

## Convención durante la transición (`v1.6.1` → `v1.7.0`)
- Todo código nuevo de publicación nace en esta carpeta en lugar de sumarse a `hadron_core_app.js`.
- Mantener compatibilidad con los puntos de entrada globales (`window.*`) mientras se extraen progresivamente los bloques existentes hacia `src-web/js/features/`.
