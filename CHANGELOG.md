# Changelog — HADRON CRM Inmobiliario

## [1.1.2] — 2026-12-03
### Versión Pública Open Source, Tipografía Empresarial y Releases Automáticas
- **Identidad 100% neutra y configurable localmente:** eliminados todos los datos personales/comerciales del código fuente; identificador actualizado a `org.hadron.crm`. Nuevo **Asistente de Perfil Profesional** al iniciar por primera vez para cargar manualmente Inmobiliaria, Corredor/Matrícula y Sitio Web (guardados solo en el dispositivo local).
- **Tipografía Empresarial (`IBM Plex Sans` + selector):** configurada `IBM Plex Sans` con cifras tabulares (`tabular-nums`) por defecto y agregado el selector de fuentes (`IBM Plex Sans`, `Inter`, `Source Sans 3`, `Plus Jakarta Sans`, `Sistema`) en *Opciones → Apariencia y Temas*.
- **GitHub Releases Públicas + Firma Fija de Android:** el workflow soporta llave fija oficial vía GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASS`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASS`) y publica automáticamente una GitHub Release con `.exe` NSIS, `hadron.exe` portable, `.dmg` y `.apk` firmado al crear un tag `v*`.

## [1.1.1] — 2026-12-03
- Paridad completa de ingesta de archivos/carpetas/ZIP, fotos por propiedad, Depurar con Gemini, `+ Período`, PDF Compartido sin ventanas emergentes, apertura asíncrona en Windows, Cupertino Claro limpio y ajustes UX/UI de Android.

## [1.1.0] — 2026-12-03
- Interfaz adaptativa moderna para Android y motor extensible de temas Cupertino claro/oscuro automático.
