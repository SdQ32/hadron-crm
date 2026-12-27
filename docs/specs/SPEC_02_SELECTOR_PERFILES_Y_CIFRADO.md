# SPEC 02 — Selector de Perfiles, Separación Configuración/Datos y Cifrado (`v1.7.0`)

**Proyecto:** HADRON — CRM Inmobiliario Local  
**Estado:** Listo para implementación por fases  
**Motor criptográfico base:** `HENC1` ya existente en `src-tauri/src/security.rs` (PBKDF2-HMAC-SHA256 100.000 iteraciones + ChaCha20 RFC 8439 + HMAC-SHA256 Encrypt-then-MAC, cero dependencias externas)

---

## 1. Objetivo

Permitir que una misma instalación de HADRON gestione **múltiples perfiles independientes** (por ejemplo: *Inmobiliaria Principal*, *Sucursal Norte*, *Pruebas*, *Socio B*), separando limpiamente:

1. **Rama Global del Dispositivo (Configuración):** preferencias que pertenecen al equipo/usuario y no se duplican innecesariamente.
2. **Rama por Perfil (Bóveda de Datos):** toda la información sensible de negocio (propiedades, clientes, consultas, agenda, notas, fotos, sesiones web y backups propios), con **cifrado opcional con contraseña**.

---

## 2. Arquitectura de carpetas (Dos ramas limpias)

Dentro de la carpeta de datos activa (`GestionInmobiliaria_Datos/` en estable o `GestionInmobiliaria_Datos_nightly/` en nightly):

```text
GestionInmobiliaria_Datos[_nightly]/
├── global/
│   ├── config_global.json        # Datos base del dispositivo, tema, clave Gemini, CRMs externos, idioma
│   ├── profiles_registry.json    # Lista de perfiles (id, nombre, color/ícono, cifrado sí/no, último uso)
│   └── backups_index.json        # Historial unificado de backups hechos en este dispositivo
├── profiles/
│   ├── principal/                # Perfil migrado automáticamente desde v1.6.x
│   │   ├── profile_meta.json     # Nombre, datos de inmobiliaria propios (override opcional), salt/check_hash si tiene clave
│   │   ├── hadron.db             # Base SQLite WAL (propiedades, clientes, consultas, agenda, tareas)
│   │   ├── notas/                # Notas Markdown del perfil
│   │   ├── fotos/                # Fotos locales de propiedades del perfil
│   │   ├── webview_sessions/     # Cookies separadas por perfil (crm_externo/, facebook/)
│   │   └── backups/              # Copias de seguridad del perfil (.zip o .hbk cifrado)
│   └── <profile_id>/
│       └── ... (misma estructura aislada)
└── legacy_backup_v16/            # Respaldo automático intacto antes de migrar v1.6.x → v1.7.0
```

### Separación exacta de qué va en cada rama

| Rama | Qué guarda | Comportamiento al cambiar de perfil |
|---|---|---|
| **Rama Global (`global/`)** | Tema visual (claro/oscuro), clave API de Gemini, lista de CRMs externos, preferencias de ventana, historial global de backups realizados en el dispositivo, datos empresariales por defecto. | Se mantiene activa; no obliga a volver a configurar Gemini ni el tema. |
| **Rama de Perfil (`profiles/<id>/`)** | Base de datos (`propiedades`, `clientes`, `consultas`, `agenda/tareas`), `notas/`, `fotos/`, datos de inmobiliaria específicos del perfil (si difieren de los globales), `webview_sessions/` y `backups/` propios. | Se cierra limpiamente la conexión SQLite actual, se limpian estados en memoria y se abre la carpeta del perfil elegido. |

---

## 3. Migración transparente desde `v1.6.x` (Cero pérdida de datos)

Al iniciar HADRON `v1.7.0` por primera vez sobre una carpeta existente de `v1.6.x`:
1. Detecta la estructura anterior (`datos_sistema/`, `hadron.db`, `fotos/`, `notas/`).
2. Crea `global/` y `profiles/principal/`.
3. **Copia** (no borra hasta validar integridad) la configuración global a `global/config_global.json` y los datos operativos a `profiles/principal/`.
4. Registra el perfil **"Principal"** (sin contraseña por defecto) en `global/profiles_registry.json`.
5. El usuario entra directo a sus datos de siempre sin repetir el asistente inicial ni perder una sola foto o ficha.

---

## 4. Seguridad y cifrado opcional por perfil

### Cómo funciona la contraseña
- Cada perfil puede ser **Abierto** (acceso directo, ideal para PC personal) o **Protegido con contraseña**.
- Al activar contraseña en un perfil:
  1. Se genera un `salt` aleatorio y un verificador (`vault_key_check_hash`) usando `security.rs` (`HENC1`, PBKDF2-HMAC-SHA256 con 100.000 iteraciones). **La contraseña nunca se guarda en texto plano.**
  2. La clave derivada vive únicamente en memoria RAM mientras el perfil está desbloqueado y se borra al bloquear, cambiar de perfil o cerrar HADRON.
  3. **Qué se cifra con `HENC1`:**
     - Notas y archivos adjuntos del perfil.
     - Fotos de propiedades (formato `.henc` en disco, descifradas en memoria al mostrarlas).
     - Base de datos `hadron.db` en reposo (cifrada al cerrar/bloquear el perfil y descifrada en archivo temporal seguro solo durante la sesión activa, o cifrada en paquete al generar backups).
     - **Backups del perfil:** todo backup generado desde un perfil protegido se exporta cifrado (`.hbk` / `.zip.henc`) usando la misma clave, impidiendo que alguien abra el ZIP en otra PC sin la contraseña.

### Código de Recuperación Único (antipérdida)
- Como HADRON es 100% local y no existe un botón "recuperar contraseña por mail", al crear una contraseña el sistema genera **una sola vez** una **Clave de Recuperación** (ej. 6 bloques legibles tipo `HADRON-XXXX-XXXX-XXXX`).
- Se ofrece copiarla o guardarla como comprobante imprimible antes de confirmar. Permite restablecer la contraseña local si el usuario la olvida.

---

## 5. Sistema de Backups actualizado para Perfiles

Se actualiza `src-tauri/src/backups.rs` con 3 modos claros:
1. **Backup del Perfil Actual:** guarda `hadron.db`, `notas/`, `fotos/` y `profile_meta.json` del perfil activo. Si el perfil tiene contraseña, el backup se cifra automáticamente.
2. **Backup Global (Configuración del dispositivo):** guarda `global/config_global.json` y la lista de CRMs externos (sin mezclar bases de datos pesadas).
3. **Backup Completo (Todos los perfiles + Configuración):** paquete integral para mudar HADRON a una PC nueva, preservando intacto el cifrado individual de cada perfil protegido.
- **Restauración inteligente:** al importar un backup, HADRON permite elegir si **reemplaza el perfil actual** o lo importa como **un perfil nuevo** (evitando pisar datos por error).

---

## 6. Experiencia de usuario (Estética Cupertino) y funciones adicionales

### Pantalla de Selector de Perfiles (arranque o cambio rápido)
- Estilo limpio tipo macOS / iPadOS (tarjetas traslúcidas, bordes redondeados suaves, tipografía clara, sin recargar la vista):
  - **Grilla de perfiles** con avatar de iniciales o ícono, color identificador, cantidad rápida de propiedades y un candado discreto si está protegido.
  - **Acceso en 1 clic** para perfiles abiertos; **campo de contraseña integrado en la misma tarjeta** (con animación suave si es incorrecta) para perfiles protegidos.
  - Botón discreto **"+ Nuevo perfil"** y opción de **"Recordar último perfil"** si el usuario trabaja casi siempre con uno solo.
- **Cambio rápido desde la barra superior:** chip compacto con el nombre y color del perfil activo para cambiar o **Bloquear ahora** (atajo `Ctrl+L` / botón candado).

### Funciones adicionales recomendadas para perfiles
1. **Bloqueo automático por inactividad** (configurable: 5, 15, 30 min o desactivado) para perfiles con contraseña.
2. **Etiqueta visual de color por perfil** en el chip superior para saber de un vistazo en qué base estás trabajando (evita cargar una propiedad en la sucursal equivocada).
3. **Identidad comercial opcional por perfil:** cada perfil puede heredar los datos de inmobiliaria globales o definir su propio logo, matrícula y teléfono para los PDFs exportados.
4. **Duplicar estructura sin datos** (crear un perfil nuevo copiando solo configuraciones/plantillas, listo para empezar limpio).

---

## 7. Contratos de comandos Tauri (Backend ↔ Frontend)

Nuevos comandos en `src-tauri/src/commands/profiles.rs` (y puente en `hadron_api_bridge.js`):
- `cmd_profiles_list()` → lista perfiles + estado de migración + último perfil usado.
- `cmd_profiles_create(name, color, icon, password_opt, inherit_agency)` → crea carpeta, DB limpia y devuelve código de recuperación si hay contraseña.
- `cmd_profiles_select(profile_id, password_opt)` → cierra DB actual, desbloquea/verifica clave en RAM, monta la DB del perfil y recarga estado.
- `cmd_profiles_lock()` → limpia clave de RAM, cierra ventanas externas del perfil y muestra pantalla de selector.
- `cmd_profiles_update_meta(profile_id, name, color, icon, agency_override)` → edita nombre, color o identidad del perfil.
- `cmd_profiles_set_password(profile_id, current_opt, new_password_opt)` → activa, cambia o quita cifrado del perfil.
- `cmd_profiles_delete(profile_id, confirm_name)` → elimina perfil tras doble confirmación y respaldo previo opcional.
