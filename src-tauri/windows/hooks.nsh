; HADRON v1.1.2 — Hook de desinstalación limpia para Windows (NSIS)
; Elimina cachés WebView2, configuración residual en AppData, claves de registro
; y pregunta siempre al usuario si desea eliminar su carpeta de datos.

!macro NSIS_HOOK_POSTUNINSTALL
  StrCpy $R0 "$DOCUMENTS\GestionInmobiliaria_Datos"
  IfFileExists "$APPDATA\org.hadron.crm\workspace_path.txt" has_ws_cfg done_ws_cfg
  has_ws_cfg:
    FileOpen $R1 "$APPDATA\org.hadron.crm\workspace_path.txt" r
    FileRead $R1 $R2
    FileClose $R1
    StrCmp $R2 "" done_ws_cfg
    StrCpy $R0 $R2
  done_ws_cfg:

  RMDir /r "$LOCALAPPDATA\org.hadron.crm"
  RMDir /r "$LOCALAPPDATA\HADRON"
  RMDir /r "$APPDATA\org.hadron.crm"
  RMDir /r "$APPDATA\HADRON"

  DeleteRegKey HKCU "Software\org.hadron.crm"
  DeleteRegKey HKCU "Software\HADRON"

  IfFileExists "$R0\*.*" ask_delete_data skip_delete_data
  ask_delete_data:
    MessageBox MB_YESNO|MB_ICONQUESTION "¿Querés eliminar también tu carpeta de datos de HADRON (propiedades, clientes y backups)?$\r$\n$\r$\nCarpeta: $R0" IDNO skip_delete_data
    RMDir /r "$R0"
  skip_delete_data:
!macroend
