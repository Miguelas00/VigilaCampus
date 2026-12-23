; Instalador de Windows de Vigía del Campus (instalación para el usuario actual, sin permisos de administrador)
Unicode true
!include "MUI2.nsh"

!define APPNAME "Vigía del Campus"
!define EXE "VigiaDelCampus.exe"
!define VERSION "1.11.1"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\VigiaDelCampus"

Name "${APPNAME}"
OutFile "..\dist\Vigia-del-Campus-${VERSION}-win-x64-Instalador.exe"
InstallDir "$LOCALAPPDATA\Programs\Vigia del Campus"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir ${APPNAME}"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

; Cierra la app y espera hasta 30 s a que Windows suelte el .exe: justo después de cerrarse sigue
; ocupado unos segundos y, mientras, no se puede sobrescribir ni borrar.
!macro CloseApp ID
  nsExec::Exec '"$SYSDIR\taskkill.exe" /IM "${EXE}" /F'
  StrCpy $0 0
  wait_${ID}:
    IfFileExists "$INSTDIR\${EXE}" 0 free_${ID}
    ClearErrors
    FileOpen $1 "$INSTDIR\${EXE}" a
    IfErrors 0 opened_${ID}
    IntOp $0 $0 + 1
    IntCmp $0 60 free_${ID}
    Sleep 500
    Goto wait_${ID}
  opened_${ID}:
    FileClose $1
  free_${ID}:
!macroend

; Siempre en la carpeta propia de la app (también con /D=): desinstalar borra la carpeta entera, y si se pudiera
; elegir una con archivos del usuario, se borrarían también.
Function .onInit
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Vigia del Campus"
FunctionEnd

Section "Instalar"
  !insertmacro CloseApp inst
  ; Si aun así siguiera ocupado: un .exe en uso no se puede sobrescribir, pero sí renombrar
  Delete "$INSTDIR\${EXE}.old"
  Rename "$INSTDIR\${EXE}" "$INSTDIR\${EXE}.old"
  SetOutPath "$INSTDIR"
  File /r "..\dist\win-unpacked\*.*"
  Delete /REBOOTOK "$INSTDIR\${EXE}.old"
  File "icon.ico"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateShortCut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\icon.ico"
  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
SectionEnd

Section "Uninstall"
  !insertmacro CloseApp un
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "io.github.vigiadelcampus"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  Delete "$DESKTOP\${APPNAME}.lnk"
  ; Solo se borra entera la carpeta propia de la app
  StrCmp "$INSTDIR" "$LOCALAPPDATA\Programs\Vigia del Campus" 0 +2
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTKEY}"
SectionEnd
