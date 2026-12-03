; HADRON v1.1.3 — Hook de desinstalación limpia para Windows (NSIS)
; 1. Elimina todos los residuos de la app (cachés WebView2, AppData y claves de registro).
; 2. Consulta al usuario si desea eliminar la carpeta de datos.
; 3. Si acepta borrar datos y existe carpeta backups, consulta por separado si también
;    desea borrar los backups o resguardarlos en Documentos\HADRON_Backups_Resguardados.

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

  ; Limpieza completa de residuos de aplicación y caché WebView2
  RMDir /r "$LOCALAPPDATA\org.hadron.crm"
  RMDir /r "$LOCALAPPDATA\HADRON"
  RMDir /r "$APPDATA\org.hadron.crm"
  RMDir /r "$APPDATA\HADRON"

  DeleteRegKey HKCU "Software\org.hadron.crm"
  DeleteRegKey HKCU "Software\HADRON"

  IfFileExists "$R0\*.*" ask_delete_data skip_delete_data
  ask_delete_data:
    MessageBox MB_YESNO|MB_ICONQUESTION "¿Querés eliminar también tu carpeta de datos de HADRON (propiedades, fotos, clientes y configuración)?$\r$\n$\r$\nCarpeta: $R0" IDNO skip_delete_data

    ; Verificar si existen backups para consultar antes de borrarlos
    IfFileExists "$R0\backups\*.*" ask_delete_backups delete_all_data

  ask_delete_backups:
    MessageBox MB_YESNO|MB_ICONQUESTION "Se detectaron archivos en la carpeta de backups.$\r$\n$\r$\n¿Querés eliminar TAMBIÉN los backups?$\r$\n• SÍ: elimina todo definitivamente.$\r$\n• NO: borra los datos de la app pero conserva tus backups en Documentos\HADRON_Backups_Resguardados." IDYES delete_all_data

    ; Usuario eligió NO borrar los backups -> resguardarlos antes de eliminar $R0
    CreateDirectory "$DOCUMENTS\HADRON_Backups_Resguardados"
    CopyFiles /SILENT "$R0\backups\*.*" "$DOCUMENTS\HADRON_Backups_Resguardados"
    RMDir /r "$R0"
    MessageBox MB_OK|MB_ICONINFORMATION "Se eliminaron los datos y residuos de HADRON.$\r$\nTus backups quedaron resguardados en:$\r$\n$DOCUMENTS\HADRON_Backups_Resguardados"
    Goto skip_delete_data

  delete_all_data:
    RMDir /r "$R0"

  skip_delete_data:
!macroend
