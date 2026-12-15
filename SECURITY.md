# Política de Seguridad — HADRON CRM

## Versiones soportadas

Solo las ramas activas de **Tauri 2.0** reciben correcciones de seguridad:

| Línea / Versión | Estado de soporte |
| :--- | :--- |
| `1.5.x` (Estable actual — Desktop + Android) | Activo |
| `1.4.x` (Estable actual) | Activo |
| `1.0.x` – `1.3.x` | Sin mantenimiento (actualizar a `1.4.x+`) |
| `< 1.0.0` (Python / PyWebView legacy) | Sin mantenimiento |

## Cómo reportar una vulnerabilidad

Si descubrís una vulnerabilidad de seguridad (por ejemplo: *path traversal* al restaurar un `.ZIP`, inyección de comandos en `cmd_open_path`, XSS en el WebView o fuga de credenciales locales), **por favor no abras un Issue público**.

1. Usá **Report a vulnerability** (*GitHub Private Vulnerability Reporting*) en la pestaña **Security** del repositorio.
2. Incluí versión afectada, sistema operativo, pasos mínimos de reproducción e impacto estimado.
3. Nos comprometemos a acusar recibo en un plazo objetivo de **72 horas**, coordinar la corrección en privado y publicar el parche junto con el aviso de seguridad correspondiente.

## Modelo de privacidad y superficie de ataque

- **Arquitectura 100% local-first:** HADRON no opera servidores centrales ni envía propiedades, clientes, notas o backups a terceros.
- **Integridad criptográfica:** los respaldos `.ZIP` se validan con **SHA-256** antes de tocar la base activa y se resguardan mediante snapshots previos (`_pre_restore_auto_*` y `_pre_upgrade_from_*`).
- **Aislamiento de credenciales:** claves opcionales (como la API key de Gemini) se almacenan exclusivamente en `hadron_config.json` dentro del perfil local del usuario y nunca forman parte del repositorio público.
- **Ejecución segura de rutas y enlaces:** los comandos IPC (`cmd_open_path`, `cmd_open_url`) validan entradas y evitan pasar argumentos sin sanitizar al sistema operativo.
