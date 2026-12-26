# SPEC 03 — Refactorización Progresiva del Frontend (`src-web/js/`)

**Proyecto:** HADRON — CRM Inmobiliario Local

**Estado:** Plan aprobado (migración gradual *Strangler Fig*, cero pérdida de funciones)

**Objetivo:** Pasar de 34 archivos planos nombrados por versión (`hadron_v5_*` … `hadron_v160_*`) + `hadron_core_app.js` (~181 KB) a una arquitectura ordenada por **dominio funcional**, sin agregar frameworks pesados ni pasos de compilación innecesarios.

## 1. Principios de migración segura (Cero regresiones)

1. **Nunca borrar antes de verificar:** cada dominio se extrae en un archivo nuevo bajo `core/`, `features/` o `ui/`, se conecta en `src-web/index.html`, se valida con `scripts/audit_hadron.py` y recién entonces se retira el código viejo.

2. **Orden de carga explícito:** mientras coexistán scripts clásicos y módulos, se mantiene compatibilidad con los objetos globales existentes (`window.HadronApp`, `window.HadronApi`, etc.) para que ningún botón ni atajo deje de responder.

3. **Tamaño máximo objetivo por archivo:** ningún archivo nuevo debería superar ~400–500 líneas (~15–20 KB), facilitando ediciones rápidas y precisas.

## 2. Mapa de estructura destino (`src-web/js/`)

```
src-web/js/
├── core/
│   ├── state.js            # Estado global reactivo ligero (config, perfil activo, listas)
│   ├── api_bridge.js       # Evolución de hadron_api_bridge.js (puente único hacia Rust/Tauri)
│   ├── router.js           # Cambio de pestañas/vistas y estado de navegación
│   └── utils.js            # Fechas, moneda, formateadores, validadores puros
├── features/
│   ├── profiles/           # NUEVO (v1.7.0) — Selector de perfiles, desbloqueo y cambio rápido
│   │   ├── selector_ui.js
│   │   └── profile_switcher.js
│   ├── properties/         # Cartelera, detalle, seguimiento, exposición, mapa SIG
│   ├── clients/            # Cartera de clientes y relaciones
│   ├── inquiries/          # Consultas y embudo comercial
│   ├── calendar/           # Agenda, tareas y recordatorios
│   ├── notes/              # Evolución de hadron_notes_md.js
│   ├── sync/               # P2P y backups por perfil
│   ├── scraper/            # Capturador multi-URL y descarga de fotos
│   └── publishers/         # YA CREADO — external_crm.js y facebook_assistant.js
└── ui/
    ├── mobile_shell.js     # Adaptación móvil (aislada)
    ├── modals.js           # Diálogos, confirmaciones y alertas
    ├── shortcuts.js        # Atajos de teclado (Ctrl+K, Ctrl+L bloqueo, etc.)
    └── spellcheck.js       # Evolución de hadron_spellcheck.js

```

## 3. Fases de extracción (de menor a mayor riesgo)

| Fase | Qué se migra | Riesgo | Criterio de cierre | 
| ----- | ----- | ----- | ----- | 
| **Fase 0** | Actualizar `scripts/audit_hadron.py` con `os.walk(JS_DIR)` para auditar subcarpetas. | Muy bajo | `audit_hadron.py` detecta y valida `features/publishers/*.js` y pasa `5/5`. | 
| **Fase 1** | Crear `features/profiles/` nuevo desde cero (siguiendo arquitectura limpia) para el Selector de Perfiles. | Bajo | Selector operativo sin tocar el núcleo viejo innecesariamente. | 
| **Fase 2** | Extraer módulos independientes ya separados: `notes/`, `ui/spellcheck.js`, `ui/shortcuts.js`, `ui/modals.js`. | Bajo | Cero errores en consola y todas las vistas abren igual. | 
| **Fase 3** | Descomponer `hadron_core_app.js` (181 KB) sacando primero `core/utils.js` y `core/state.js`, luego `features/properties/`, `features/clients/`, `features/inquiries/` y `features/calendar/`. | Medio | `hadron_core_app.js` queda reducido a un orquestador liviano (`< 15 KB`). | 
| **Fase 4** | Consolidar archivos históricos `hadron_v5_*` … `hadron_v160_*` dentro de su dominio correspondiente y limpiar referencias viejas en `index.html`. | Medio | Cero archivos con nombre de versión en `src-web/js/`, auditoría `5/5` y pruebas Windows + Android aprobadas. | 

## 4. Regla para todo código nuevo desde hoy

Ningún archivo nuevo de frontend puede crearse en la raíz de `src-web/js/` ni llevar número de versión en el nombre (prohibido `hadron_v170_*.js`). Todo código nuevo nace directamente en `core/`, `features/<dominio>/` o `ui/`.
