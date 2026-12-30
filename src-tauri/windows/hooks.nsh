; HADRON v1.6.2-nightly.7 — Hooks de instalación y desinstalación para Windows (NSIS)
; Instalación: registra reglas entrantes de Firewall para sincronización LAN Wi-Fi sin pasos manuales.
; Desinstalación: ofrece 3 modos claros:
;   1) Solo programa (.exe) -> ideal para actualizar o reinstalar sin perder nada
;   2) Parcial -> elimina bases de datos pero conserva configuración de perfil y clave de API I.A.
;   3) Total -> elimina absolutamente todo lo creado por HADRON (incluidas carpetas personalizadas)

!macro HADRON_TRIM_EOL VAR UID
  hadron_trim_loop_${UID}:
    StrLen $9 ${VAR}
    IntCmp $9 0 hadron_trim_done_${UID} hadron_trim_done_${UID} 0
    StrCpy $8 ${VAR} 1 -1
    StrCmp $8 "$\r" hadron_trim_cut_${UID}
    StrCmp $8 "$\n" hadron_trim_cut_${UID}
    StrCmp $8 " " hadron_trim_cut_${UID}
    StrCmp $8 "\" hadron_trim_cut_${UID}
    Goto hadron_trim_done_${UID}
  hadron_trim_cut_${UID}:
    StrCpy ${VAR} ${VAR} -1
    Goto hadron_trim_loop_${UID}
  hadron_trim_done_${UID}:
!macroend

!macro HADRON_PURGE_LIST_FILE FILE_PATH MODE UID
  IfFileExists "${FILE_PATH}" 0 hadron_purge_eof_${UID}
    FileOpen $0 "${FILE_PATH}" r
    IfErrors hadron_purge_eof_${UID}
  hadron_purge_next_${UID}:
    ClearErrors
    FileRead $0 $R2
    IfErrors hadron_purge_close_${UID}
    !insertmacro HADRON_TRIM_EOL $R2 "${UID}"
    StrLen $9 $R2
    IntCmp $9 4 0 hadron_purge_next_${UID} 0
    StrCmp "${MODE}" "FULL" hadron_purge_full_${UID}
    ; Modo PARCIAL: borrar datos de negocio, conservar datos_sistema/ y global/
    Delete "$R2\cartera.db*"
    RMDir /r "$R2\propiedades"
    RMDir /r "$R2\notas"
    RMDir /r "$R2\profiles"
    Goto hadron_purge_next_${UID}
  hadron_purge_full_${UID}:
    ; Protección: nunca borrar carpetas de sistema raíz como Documentos, Escritorio o perfil de usuario
    StrCmp "$R2" "$DOCUMENTS" hadron_purge_next_${UID}
    StrCmp "$R2" "$DESKTOP" hadron_purge_next_${UID}
    StrCmp "$R2" "$PROFILE" hadron_purge_next_${UID}
    RMDir /r "$R2"
    RMDir "$R2"
    nsExec::ExecToLog 'cmd /c if exist "$R2" rd /s /q "$R2"'
    Goto hadron_purge_next_${UID}
  hadron_purge_close_${UID}:
    FileClose $0
  hadron_purge_eof_${UID}:
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Registrar reglas de Firewall de Windows para sincronización local Wi-Fi (TCP 45892-45899 y UDP 45891)
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="HADRON CRM LAN (TCP)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="HADRON CRM LAN (UDP)"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="HADRON CRM LAN (TCP)" dir=in action=allow program="$INSTDIR\hadron.exe" protocol=TCP localport=45892-45899 profile=private,public enable=yes'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="HADRON CRM LAN (UDP)" dir=in action=allow program="$INSTDIR\hadron.exe" protocol=UDP localport=45891 profile=private,public enable=yes'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Limpiar reglas de Firewall LAN creadas por el instalador
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="HADRON CRM LAN (TCP)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="HADRON CRM LAN (UDP)"'

  ; Pregunta 1: ¿Solo eliminar el programa (.exe) para actualizar/reinstalar?
  MessageBox MB_YESNO|MB_ICONQUESTION "HADRON fue desinstalado.$\r$\n$\r$\n¿Querés conservar tus datos y configuración (opción recomendada para actualizar o reinstalar)?$\r$\n$\r$\n• SÍ = Solo eliminar el programa (.exe), sin borrar perfiles ni bases.$\r$\n• NO = Elegir eliminación Parcial o Total de datos." IDYES hadron_uninstall_exe_only

  ; Pregunta 2: Eliminación Total vs Parcial (conservar perfiles/configuración)
  MessageBox MB_YESNOCANCEL|MB_ICONEXCLAMATION "Elegí qué datos de HADRON querés eliminar:$\r$\n$\r$\n• SÍ = ELIMINACIÓN TOTAL (borra TODO: bases de datos, fotos, backups, perfiles, carpetas personalizadas y configuración).$\r$\n• NO = ELIMINACIÓN PARCIAL (borra bases de datos y propiedades, pero conserva configuración de perfil y API I.A.).$\r$\n• CANCELAR = Conservar todos los datos (solo se eliminó el programa)." IDYES hadron_uninstall_full IDNO hadron_uninstall_partial
  Goto hadron_uninstall_exe_only

  hadron_uninstall_partial:
    ; Borrar solo caché WebView2, manteniendo AppData/configuración del usuario
    RMDir /r "$LOCALAPPDATA\org.hadron.crm"
    RMDir /r "$LOCALAPPDATA\HADRON"

    ; Borrar bases de datos y carpetas de propiedades/notas en Documentos, conservando datos_sistema/ y global/
    Delete "$DOCUMENTS\GestionInmobiliaria_Datos\cartera.db*"
    RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos\propiedades"
    RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos\notas"
    RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos\profiles"
    Delete "$DOCUMENTS\GestionInmobiliaria_Datos_nightly\cartera.db*"
    RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos_nightly\propiedades"
    RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos_nightly\notas"
    RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos_nightly\profiles"

    ; Borrar datos en todas las carpetas personalizadas registradas (sin borrar AppData)
    !insertmacro HADRON_PURGE_LIST_FILE "$APPDATA\org.hadron.crm\workspace_path.txt" "PARTIAL" "p_ws_s"
    !insertmacro HADRON_PURGE_LIST_FILE "$APPDATA\org.hadron.crm\workspace_path_nightly.txt" "PARTIAL" "p_ws_n"
    !insertmacro HADRON_PURGE_LIST_FILE "$APPDATA\org.hadron.crm\known_workspaces.txt" "PARTIAL" "p_kn_s"
    !insertmacro HADRON_PURGE_LIST_FILE "$APPDATA\org.hadron.crm\known_workspaces_nightly.txt" "PARTIAL" "p_kn_n"
    Goto hadron_uninstall_done

  hadron_uninstall_full:
    ; Primero eliminar TODAS las carpetas personalizadas registradas antes de borrar AppData
    !insertmacro HADRON_PURGE_LIST_FILE "$APPDATA\org.hadron.crm\workspace_path.txt" "FULL" "f_ws_s"
    !insertmacro HADRON_PURGE_LIST_FILE "$APPDATA\org.hadron.crm\workspace_path_nightly.txt" "FULL" "f_ws_n"
    !insertmacro HADRON_PURGE_LIST_FILE "$APPDATA\org.hadron.crm\known_workspaces.txt" "FULL" "f_kn_s"
    !insertmacro HADRON_PURGE_LIST_FILE "$APPDATA\org.hadron.crm\known_workspaces_nightly.txt" "FULL" "f_kn_n"

    ; Luego eliminar carpetas por defecto en Documentos
    IfFileExists "$DOCUMENTS\GestionInmobiliaria_Datos\*.*" 0 +2
      RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos"
    IfFileExists "$DOCUMENTS\GestionInmobiliaria_Datos_nightly\*.*" 0 +2
      RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos_nightly"

    ; Limpieza total de residuos de aplicación, caché WebView2 y configuración
    RMDir /r "$LOCALAPPDATA\org.hadron.crm"
    RMDir /r "$LOCALAPPDATA\HADRON"
    RMDir /r "$APPDATA\org.hadron.crm"
    RMDir /r "$APPDATA\HADRON"
    DeleteRegKey HKCU "Software\org.hadron.crm"
    DeleteRegKey HKCU "Software\HADRON"
    Goto hadron_uninstall_done

  hadron_uninstall_exe_only:
    ; Solo se eliminó el ejecutable; se conservan AppData, perfiles y bases de datos intactas.

  hadron_uninstall_done:
!macroend
