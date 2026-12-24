; Registers Rota with Windows as a web browser so it can be picked as the default
; browser in Settings > Apps > Default apps. Per-user install, so everything lives in HKCU.

!macro customInstall
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota" "" "Rota"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota\DefaultIcon" "" "$INSTDIR\Rota.exe,0"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota\shell\open\command" "" '"$INSTDIR\Rota.exe"'
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota\Capabilities" "ApplicationName" "Rota"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota\Capabilities" "ApplicationDescription" "Rota Tarayıcı"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota\Capabilities" "ApplicationIcon" "$INSTDIR\Rota.exe,0"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota\Capabilities\StartMenu" "StartMenuInternet" "Rota"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota\Capabilities\URLAssociations" "http" "RotaURL"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota\Capabilities\URLAssociations" "https" "RotaURL"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota\Capabilities\FileAssociations" ".htm" "RotaHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota\Capabilities\FileAssociations" ".html" "RotaHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Rota\Capabilities\FileAssociations" ".pdf" "RotaHTML"
  WriteRegStr HKCU "Software\RegisteredApplications" "Rota" "Software\Clients\StartMenuInternet\Rota\Capabilities"

  WriteRegStr HKCU "Software\Classes\RotaURL" "" "Rota URL"
  WriteRegStr HKCU "Software\Classes\RotaURL" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\RotaURL\DefaultIcon" "" "$INSTDIR\Rota.exe,0"
  WriteRegStr HKCU "Software\Classes\RotaURL\shell\open\command" "" '"$INSTDIR\Rota.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\RotaHTML" "" "Rota HTML Belgesi"
  WriteRegStr HKCU "Software\Classes\RotaHTML\DefaultIcon" "" "$INSTDIR\Rota.exe,0"
  WriteRegStr HKCU "Software\Classes\RotaHTML\shell\open\command" "" '"$INSTDIR\Rota.exe" "%1"'
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Rota"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Rota"
  DeleteRegKey HKCU "Software\Classes\RotaURL"
  DeleteRegKey HKCU "Software\Classes\RotaHTML"
!macroend
