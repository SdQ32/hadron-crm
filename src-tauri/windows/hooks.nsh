; HADRON v1.5.1 — Hook de desinstalación limpia para Windows (NSIS)
; 1. Lee punteros de workspace (Stable y Nightly) ANTES de limpiar AppData.
; 2. Limpia cachés WebView2, AppData y claves de registro de usuario.
; 3. Pregunta al usuario si desea eliminar también la carpeta de datos en Documentos.
; Nota: Windows\Prefetch es administrado automáticamente por Windows (SysMain).

!macro NSIS_HOOK_POSTUNINSTALL
  ; Leer posibles rutas personalizadas antes de borrar AppData
  StrCpy $R0 ""
  StrCpy $R1 ""
  IfFileExists "$APPDATA\org.hadron.crm\workspace_path.txt" 0 +5
    FileOpen $0 "$APPDATA\org.hadron.crm\workspace_path.txt" r
    FileRead $0 $R0
    FileClose $0
    StrCpy $R0 $R0 -2 ; quitar posible CRLF si aplica (se valida con IfFileExists abajo)
  IfFileExists "$APPDATA\org.hadron.crm\workspace_path_nightly.txt" 0 +4
    FileOpen $0 "$APPDATA\org.hadron.crm\workspace_path_nightly.txt" r
    FileRead $0 $R1
    FileClose $0

  ; Limpieza completa de residuos de aplicación y caché WebView2
  RMDir /r "$LOCALAPPDATA\org.hadron.crm"
  RMDir /r "$LOCALAPPDATA\HADRON"
  RMDir /r "$APPDATA\org.hadron.crm"
  RMDir /r "$APPDATA\HADRON"

  DeleteRegKey HKCU "Software\org.hadron.crm"
  DeleteRegKey HKCU "Software\HADRON"

  ; Preguntar al usuario si también desea eliminar la carpeta de datos en Documentos
  MessageBox MB_YESNO|MB_ICONQUESTION "HADRON fue desinstalado.$\r$\n$\r$\n¿Deseás eliminar también tu carpeta de datos en Documentos (propiedades, clientes, fotos y backups locales)?" IDNO skip_hadron_data_delete
    ; Eliminar carpetas por defecto (Stable y Nightly) en Documentos
    IfFileExists "$DOCUMENTS\GestionInmobiliaria_Datos\*.*" 0 +2
      RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos"
    IfFileExists "$DOCUMENTS\GestionInmobiliaria_Datos_nightly\*.*" 0 +2
      RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos_nightly"

    ; Eliminar rutas personalizadas si existían en los punteros
    StrCmp $R0 "" +3 0
      IfFileExists "$R0\*.*" 0 +2
        RMDir /r "$R0"
    StrCmp $R1 "" +3 0
      IfFileExists "$R1\*.*" 0 +2
        RMDir /r "$R1"
  skip_hadron_data_delete:
!macroend
