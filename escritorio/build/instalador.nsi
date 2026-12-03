; Instalador de Chess Escritorio (por usuario, sin permisos de administrador).
; Se compila con makensis desde Linux: scripts/instalador.sh
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel user

!ifndef VERSION
  !define VERSION "1.0.0"
!endif
!define NOMBRE "Chess Escritorio"
!define EXE "Chess Escritorio.exe"
!define CLAVE_DESINSTALAR "Software\Microsoft\Windows\CurrentVersion\Uninstall\es.suez.chess-escritorio"

Name "${NOMBRE}"
OutFile "..\dist\Chess Escritorio Setup ${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\${NOMBRE}"
Icon "icon.ico"
UninstallIcon "icon.ico"
BrandingText "${NOMBRE} ${VERSION}"
ShowInstDetails nevershow
AutoCloseWindow true

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${NOMBRE}"
VIAddVersionKey "FileDescription" "Instalador de ${NOMBRE}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "SuezUno"
VIAddVersionKey "LegalCopyright" "SuezUno"

Page instfiles
UninstPage instfiles

Section "Instalar"
  ; Cerrar la app si está abierta (se actualiza encima).
  nsExec::Exec 'taskkill /IM "${EXE}" /F'
  Sleep 800
  SetOutPath "$INSTDIR"
  File /r "..\dist\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"

  CreateShortCut "$SMPROGRAMS\${NOMBRE}.lnk" "$INSTDIR\${EXE}"
  CreateShortCut "$DESKTOP\${NOMBRE}.lnk" "$INSTDIR\${EXE}"

  WriteRegStr HKCU "${CLAVE_DESINSTALAR}" "DisplayName" "${NOMBRE}"
  WriteRegStr HKCU "${CLAVE_DESINSTALAR}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${CLAVE_DESINSTALAR}" "Publisher" "SuezUno"
  WriteRegStr HKCU "${CLAVE_DESINSTALAR}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${CLAVE_DESINSTALAR}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${CLAVE_DESINSTALAR}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKCU "${CLAVE_DESINSTALAR}" "NoModify" 1
  WriteRegDWORD HKCU "${CLAVE_DESINSTALAR}" "NoRepair" 1

  Exec '"$INSTDIR\${EXE}"'
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM "${EXE}" /F'
  Sleep 800
  Delete "$SMPROGRAMS\${NOMBRE}.lnk"
  Delete "$DESKTOP\${NOMBRE}.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "es.suez.chess-escritorio"
  DeleteRegKey HKCU "${CLAVE_DESINSTALAR}"
  RMDir /r "$INSTDIR"
  ; Los ajustes y la sesión de chess.com quedan en %APPDATA%\Chess Escritorio (por si reinstalas).
SectionEnd
