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

  ; Uninstalling by hand: ask whether bookmarks, passwords and settings should go too.
  ; Never on updates or silent runs; "No" is the default and the answer when nobody is there.
  ${ifNot} ${isUpdated}
  ${andIfNot} ${Silent}
    ; an all-users uninstall points $APPDATA at ProgramData; the data is the user's own
    SetShellVarContext current
    ${if} ${FileExists} "$APPDATA\${PRODUCT_NAME}\*.*"
      ${if} $LANGUAGE == 1055
        StrCpy $R9 "Rota'daki verilerin de silinsin mi?$\r$\n$\r$\nYer imlerin, kayıtlı şifrelerin, geçmişin, açık sekmelerin ve ayarların kalıcı olarak silinir. Bu geri alınamaz.$\r$\n$\r$\nHayır dersen veriler durur; Rota'yı yeniden kurunca kaldığın yerden devam edersin."
      ${else}
        StrCpy $R9 "Delete your Rota data too?$\r$\n$\r$\nBookmarks, saved passwords, history, open tabs and settings are deleted permanently. This cannot be undone.$\r$\n$\r$\nChoose No to keep them; if you install Rota again you continue where you left off."
      ${endIf}
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$R9" /SD IDNO IDNO rotaKeepData
        RMDir /r "$APPDATA\${PRODUCT_NAME}"
        RMDir /r "$LOCALAPPDATA\rota-browser-updater"
      rotaKeepData:
    ${endIf}
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
!macroend
