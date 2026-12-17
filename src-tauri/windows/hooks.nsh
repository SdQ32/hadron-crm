; HADRON v1.5.1 — Hook de desinstalación limpia para Windows (NSIS)
; 1. Elimina únicamente los residuos de la aplicación (cachés WebView2, AppData y claves de registro).
; 2. Conserva SIEMPRE intacta la carpeta de datos del usuario (GestionInmobiliaria_Datos,
;    GestionInmobiliaria_Datos_nightly o cualquier carpeta personalizada elegida).

!macro NSIS_HOOK_POSTUNINSTALL
  ; Limpieza completa de residuos de aplicación y caché WebView2
  RMDir /r "$LOCALAPPDATA\org.hadron.crm"
  RMDir /r "$LOCALAPPDATA\HADRON"
  RMDir /r "$APPDATA\org.hadron.crm"
  RMDir /r "$APPDATA\HADRON"

  DeleteRegKey HKCU "Software\org.hadron.crm"
  DeleteRegKey HKCU "Software\HADRON"
!macroend
