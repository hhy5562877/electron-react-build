!macro erbFail code
  SetErrorLevel ${code}
  Quit
!macroend

; Add a file type as an Open With candidate. Never change the user's default.
!macro erbClaimClass id ext
  !define ERB_CLASS "Software\Classes\${id}"
  System::Call 'advapi32::RegOpenKeyExW(p ${ERB_HIVE}, w "${ERB_CLASS}", i 0, i 0x20119, *p .r1)i.r0'
  ${If} $0 == 0
    System::Call 'advapi32::RegCloseKey(p r1)'
    ReadRegStr $0 SHELL_CONTEXT "${ERB_CLASS}" ERB_Owner
    ${If} $0 != "${APP_GUID}"
      SetErrors
      Goto failed
    ${EndIf}
  ${ElseIf} $0 == 2
    WriteRegStr SHELL_CONTEXT "${ERB_TX}\Claims" "${id}" "1"
    IfErrors failed
    WriteRegStr SHELL_CONTEXT "${ERB_CLASS}" ERB_Owner "${APP_GUID}"
    WriteRegStr SHELL_CONTEXT "${ERB_CLASS}" "" "${APP_PACKAGE_NAME}"
    WriteRegStr SHELL_CONTEXT "${ERB_CLASS}\shell\open\command" "" '"$appExe" -- "%1"'
    !if "${ext}" == ""
      WriteRegStr SHELL_CONTEXT "${ERB_CLASS}" "URL Protocol" ""
    !else
      WriteRegStr SHELL_CONTEXT "Software\Classes\${ext}\OpenWithProgids" "${id}" ""
    !endif
    IfErrors failed
  ${Else}
    SetErrors
    Goto failed
  ${EndIf}
  !undef ERB_CLASS
!macroend

!macro erbReleaseClass id ext
  !define ERB_CLASS "Software\Classes\${id}"
  ReadRegStr $0 SHELL_CONTEXT "${ERB_CLASS}" ERB_Owner
  ${If} $0 == "${APP_GUID}"
    ReadRegStr $1 SHELL_CONTEXT "${ERB_CLASS}\shell\open\command" ""
    ${If} $1 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" -- "%1"'
    ${OrIf} $1 == ""
      DeleteRegKey SHELL_CONTEXT "${ERB_CLASS}"
      !if "${ext}" != ""
        DeleteRegValue SHELL_CONTEXT "Software\Classes\${ext}\OpenWithProgids" "${id}"
        DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\${ext}\OpenWithProgids"
        DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\${ext}"
      !endif
    ${EndIf}
  ${EndIf}
  !undef ERB_CLASS
!macroend

!macro erbUndoClass id ext
  ReadRegStr $0 SHELL_CONTEXT "${ERB_TX}\Claims" "${id}"
  ${If} $0 == 1
    !insertmacro erbReleaseClass "${id}" "${ext}"
  ${EndIf}
!macroend

!macro erbAcquire
  System::Call 'kernel32::CreateMutexW(p 0, i 1, w "Global\ERB-${APP_GUID}")p.r0 ?e'
  Pop $1
  StrCpy $erbMutex $0
  ${If} $0 == 0
  ${OrIf} $1 == 183
    !insertmacro erbFail 1618
  ${EndIf}
!macroend

!macro erbRelease
  StrCpy $0 $erbMutex
  System::Call 'kernel32::CloseHandle(p r0)'
  StrCpy $erbMutex 0
!macroend

!macro erbCheckProcess
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $0
  ${nsProcess::Unload}
  ${If} $0 != 603
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK
    !insertmacro erbFail 32
  ${EndIf}
!macroend

; Restrict recursive operations to regular directories on fixed volumes.
!macro erbCheckPath path
  StrCpy $0 "${path}"
  StrLen $1 $0
  ${If} $1 < 4
  ${OrIf} $1 > 230
    !insertmacro erbFail 87
  ${EndIf}
  StrCpy $1 $0 2 1
  ${If} $1 != ":\"
    !insertmacro erbFail 87
  ${EndIf}
  StrCpy $1 $0 3
  System::Call 'kernel32::GetDriveTypeW(w r1)i.r2'
  ${If} $2 != 3
    !insertmacro erbFail 87
  ${EndIf}
  System::Call 'kernel32::GetFullPathNameW(w r0, i ${NSIS_MAX_STRLEN}, w .r1, p 0)i.r2'
  ${If} $2 == 0
  ${OrIf} $1 != $0
    !insertmacro erbFail 87
  ${EndIf}
  ${Do}
    System::Call 'kernel32::GetFileAttributesW(w r0)i.r1 ?e'
    Pop $2
    ${If} $1 == -1
      ${If} $2 != 2
      ${AndIf} $2 != 3
        !insertmacro erbFail 5
      ${EndIf}
    ${Else}
      IntOp $1 $1 & 0x410
      ${If} $1 != 16
        !insertmacro erbFail 87
      ${EndIf}
    ${EndIf}
    ${GetParent} "$0" $0
    StrLen $1 $0
  ${LoopWhile} $1 > 3
!macroend

!macro erbSetScope
  !insertmacro check64BitAndSetRegView
  !ifdef INSTALL_MODE_PER_ALL_USERS
    !ifdef BUILD_UNINSTALLER
      ${IfNot} ${UAC_IsAdmin}
        !insertmacro UAC_RunElevated
        SetErrorLevel $0
        Quit
      ${EndIf}
    !endif
    StrCpy $installMode all
    SetShellVarContext all
    !ifndef BUILD_UNINSTALLER
      ${If} $INSTDIR != ""
        !insertmacro erbFail 87
      ${EndIf}
    !endif
    StrCpy $INSTDIR "$PROGRAMFILES64\${APP_FILENAME}"
  !else
    ${If} ${UAC_IsAdmin}
      !insertmacro erbFail 740
    ${EndIf}
    StrCpy $installMode CurrentUser
    SetShellVarContext current
    !ifndef BUILD_UNINSTALLER
      ${If} $INSTDIR == ""
        ReadRegStr $0 HKCU "${ERB_TX}" Phase
        ${If} $0 != ""
          ReadRegStr $INSTDIR HKCU "${ERB_TX}" Path
          ${If} $INSTDIR == ""
            !insertmacro erbFail 13
          ${EndIf}
        ${Else}
          ReadRegStr $INSTDIR HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
        ${EndIf}
        ${If} $INSTDIR == ""
          StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${APP_FILENAME}"
        ${EndIf}
      ${EndIf}
    !endif
  !endif
!macroend
