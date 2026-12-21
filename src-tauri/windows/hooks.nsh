; HADRON v1.5.1 — Hooks de instalación y desinstalación para Windows (NSIS)
; Instalación: registra reglas entrantes de Firewall para sincronización LAN Wi-Fi sin pasos manuales.
; Desinstalación: limpia reglas Firewall, lee punteros de workspace ANTES de limpiar AppData y pregunta Sí/No por la carpeta de datos.
; Nota: Windows\Prefetch es administrado automáticamente por Windows (SysMain).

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
