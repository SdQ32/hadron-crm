; HADRON v1.6.1-nightly.5 — Hooks de instalación y desinstalación para Windows (NSIS)
; Instalación: registra reglas entrantes de Firewall para sincronización LAN Wi-Fi sin pasos manuales.
; Desinstalación: ofrece 3 modos claros:
;   1) Solo programa (.exe) -> ideal para actualizar o reinstalar sin perder nada
;   2) Parcial -> elimina bases de datos pero conserva configuración de perfil y clave de API I.A.
;   3) Total -> elimina absolutamente todo lo creado por HADRON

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

  ; Leer posibles rutas personalizadas antes de modificar AppData
  StrCpy $R0 ""
  StrCpy $R1 ""
  IfFileExists "$APPDATA\org.hadron.crm\workspace_path.txt" 0 +5
    FileOpen $0 "$APPDATA\org.hadron.crm\workspace_path.txt" r
    FileRead $0 $R0
    FileClose $0
    StrCpy $R0 $R0 -2
  IfFileExists "$APPDATA\org.hadron.crm\workspace_path_nightly.txt" 0 +4
    FileOpen $0 "$APPDATA\org.hadron.crm\workspace_path_nightly.txt" r
    FileRead $0 $R1
    FileClose $0

  ; Pregunta 1: ¿Solo eliminar el programa (.exe) para actualizar/reinstalar?
  MessageBox MB_YESNO|MB_ICONQUESTION "HADRON fue desinstalado.$\r$\n$\r$\n¿Querés conservar tus datos y configuración (opción recomendada para actualizar o reinstalar)?$\r$\n$\r$\n• SÍ = Solo eliminar el programa (.exe), sin borrar perfiles ni bases.$\r$\n• NO = Elegir eliminación Parcial o Total de datos." IDYES hadron_uninstall_exe_only

  ; Pregunta 2: Eliminación Total vs Parcial (conservar perfiles/configuración)
  MessageBox MB_YESNOCANCEL|MB_ICONEXCLAMATION "Elegí qué datos de HADRON querés eliminar:$\r$\n$\r$\n• SÍ = ELIMINACIÓN TOTAL (borra TODO: bases de datos, fotos, backups, perfiles y configuración).$\r$\n• NO = ELIMINACIÓN PARCIAL (borra bases de datos y propiedades, pero conserva configuración de perfil y API I.A.).$\r$\n• CANCELAR = Conservar todos los datos (solo se eliminó el programa)." IDYES hadron_uninstall_full IDNO hadron_uninstall_partial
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

    StrCmp $R0 "" +5 0
      Delete "$R0\cartera.db*"
      RMDir /r "$R0\propiedades"
      RMDir /r "$R0\notas"
      RMDir /r "$R0\profiles"
    StrCmp $R1 "" +5 0
      Delete "$R1\cartera.db*"
      RMDir /r "$R1\propiedades"
      RMDir /r "$R1\notas"
      RMDir /r "$R1\profiles"
    Goto hadron_uninstall_done

  hadron_uninstall_full:
    ; Limpieza total de residuos de aplicación, caché WebView2 y configuración
    RMDir /r "$LOCALAPPDATA\org.hadron.crm"
    RMDir /r "$LOCALAPPDATA\HADRON"
    RMDir /r "$APPDATA\org.hadron.crm"
    RMDir /r "$APPDATA\HADRON"
    DeleteRegKey HKCU "Software\org.hadron.crm"
    DeleteRegKey HKCU "Software\HADRON"

    IfFileExists "$DOCUMENTS\GestionInmobiliaria_Datos\*.*" 0 +2
      RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos"
    IfFileExists "$DOCUMENTS\GestionInmobiliaria_Datos_nightly\*.*" 0 +2
      RMDir /r "$DOCUMENTS\GestionInmobiliaria_Datos_nightly"

    StrCmp $R0 "" +3 0
      IfFileExists "$R0\*.*" 0 +2
        RMDir /r "$R0"
    StrCmp $R1 "" +3 0
      IfFileExists "$R1\*.*" 0 +2
        RMDir /r "$R1"
    Goto hadron_uninstall_done

  hadron_uninstall_exe_only:
    ; Solo se eliminó el ejecutable; se conservan AppData, perfiles y bases de datos intactas.

  hadron_uninstall_done:
!macroend
