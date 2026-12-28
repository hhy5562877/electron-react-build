Var erbDestination
Var erbBackup
Var erbStage
Var erbUpgrade
Var erbWindow

; Recovery must use the declarations of the interrupted installer. A bare
; separator distinguishes an explicit empty association set from a legacy log.
!ifdef ERB_ASSOCIATIONS
  !define ERB_TX_CLASSES "${ERB_ASSOCIATIONS}"
!else
  !define ERB_TX_CLASSES "|"
!endif
!ifdef DO_NOT_CREATE_START_MENU_SHORTCUT
  !define ERB_TX_MENU "-"
!else ifdef MENU_FILENAME
  !define ERB_TX_MENU "+${MENU_FILENAME}"
!else
  !define ERB_TX_MENU "+"
!endif
!define ERB_TX_ID "${APP_ID}|${APP_EXECUTABLE_FILENAME}|${SHORTCUT_NAME}|${ERB_TX_MENU}"

!macro erbProgress step
  StrCpy $0 $erbWindow
  System::Call 'user32::GetClassNameW(p r0, w .r1, i 128)i.r2'
  ${If} $2 != 0
  ${AndIf} $1 == "ReactInstallerWindow"
    System::Call 'user32::PostMessageW(p r0, i 32773, p ${step}, p 0)'
  ${EndIf}
!macroend

!macro erbDeleteOwned path
  ${If} ${FileExists} "${path}\*.*"
    !insertmacro erbCheckPath "${path}"
    ReadINIStr $0 "${path}\${ERB_MARK}" owner guid
    ${If} $0 != "${APP_GUID}"
      !insertmacro erbFail 5
    ${EndIf}
    ClearErrors
    RMDir /r "${path}"
    ${If} ${Errors}
      !insertmacro erbFail 32
    ${EndIf}
  ${EndIf}
!macroend

; SHCopyKey must use explicit 64-bit handles. NSIS itself is a 32-bit process.
!macro erbCopyKey from to
  System::Call 'advapi32::RegOpenKeyExW(p ${ERB_HIVE}, w "${from}", i 0, i 0x20119, *p .r1)i.r0'
  ${If} $0 != 0
    !insertmacro erbFail 5
  ${EndIf}
  System::Call 'advapi32::RegCreateKeyExW(p ${ERB_HIVE}, w "${to}", i 0, p 0, i 0, i 0x2011F, p 0, *p .r2, p 0)i.r0'
  ${If} $0 == 0
    System::Call 'shlwapi::SHCopyKeyW(p r1, p 0, p r2, i 0)i.r0'
    System::Call 'advapi32::RegCloseKey(p r2)'
  ${EndIf}
  System::Call 'advapi32::RegCloseKey(p r1)'
  ${If} $0 != 0
    !insertmacro erbFail 5
  ${EndIf}
!macroend

Function erbBegin
  !insertmacro erbProgress 2
  ClearErrors
  WriteRegStr SHELL_CONTEXT "${ERB_TX}" Path "$erbDestination"
  WriteRegStr SHELL_CONTEXT "${ERB_TX}" Upgrade "$erbUpgrade"
  WriteRegStr SHELL_CONTEXT "${ERB_TX}" Identity "${ERB_TX_ID}"
  WriteRegStr SHELL_CONTEXT "${ERB_TX}" Associations "${ERB_TX_CLASSES}"
  IfErrors beginFailed
  WriteRegStr SHELL_CONTEXT "${ERB_TX}" Phase "staging"
  ${If} ${Errors}
    beginFailed:
    !insertmacro erbFail 5
  ${EndIf}
  ${If} $erbUpgrade == "1"
    !insertmacro erbCopyKey "${INSTALL_REGISTRY_KEY}" "${ERB_TX}\Install"
    !insertmacro erbCopyKey "${UNINSTALL_REGISTRY_KEY}" "${ERB_TX}\Uninstall"
  ${EndIf}
  ClearErrors
  CreateDirectory "$erbStage"
  WriteINIStr "$erbStage\${ERB_MARK}" owner guid "${APP_GUID}"
  ${If} ${Errors}
    !insertmacro erbFail 5
  ${EndIf}
FunctionEnd

Function erbRecover
  ReadRegStr $R0 SHELL_CONTEXT "${ERB_TX}" Phase
  ${If} $R0 == ""
    Return
  ${EndIf}
  ReadRegStr $R1 SHELL_CONTEXT "${ERB_TX}" Path
  ${If} $R1 != $erbDestination
    !insertmacro erbFail 1618
  ${EndIf}
  ReadRegStr $0 SHELL_CONTEXT "${ERB_TX}" Identity
  ReadRegStr $1 SHELL_CONTEXT "${ERB_TX}" Associations
  ${If} $0 == ""
  ${AndIf} $1 == ""
    ; Old logs had no class list. Never discard claims we cannot account for.
    EnumRegValue $0 SHELL_CONTEXT "${ERB_TX}\Claims" 0
    ReadRegStr $1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ERB_Associations
    ${If} $0 != ""
    ${OrIf} $1 != ""
      !insertmacro erbFail 87
    ${EndIf}
  ${ElseIf} $0 != "${ERB_TX_ID}"
  ${OrIf} $1 != "${ERB_TX_CLASSES}"
    !insertmacro erbFail 87
  ${EndIf}
  SetOutPath "$TEMP"
  ${If} $R0 == "committed"
    Call erbCompleteRegistration
    !insertmacro erbDeleteOwned "$erbBackup"
  ${ElseIf} $R0 == "switching"
  ${OrIf} $R0 == "registering"
    !insertmacro erbProgress 5
    ReadRegStr $erbUpgrade SHELL_CONTEXT "${ERB_TX}" Upgrade
    ${If} $erbUpgrade == "1"
      ReadRegStr $0 SHELL_CONTEXT "${ERB_TX}\Install" InstallLocation
      ReadRegStr $1 SHELL_CONTEXT "${ERB_TX}\Uninstall" DisplayVersion
      ${If} $0 != $erbDestination
      ${OrIf} $1 == ""
        !insertmacro erbFail 13
      ${EndIf}
      ${If} ${FileExists} "$erbBackup\*.*"
        !insertmacro erbCheckPath "$erbBackup"
        ReadINIStr $0 "$erbBackup\${ERB_MARK}" owner guid
        ${If} $0 != "${APP_GUID}"
          !insertmacro erbFail 5
        ${EndIf}
        !insertmacro erbDeleteOwned "$erbDestination"
        ClearErrors
        Rename "$erbBackup" "$erbDestination"
        ${If} ${Errors}
          !insertmacro erbFail 32
        ${EndIf}
      ${EndIf}
    ${ElseIf} $erbUpgrade == "0"
      !insertmacro erbDeleteOwned "$erbDestination"
    ${Else}
      !insertmacro erbFail 13
    ${EndIf}
    ${If} $R0 == "registering"
      !ifdef ERB_ASSOCIATIONS
        !insertmacro erbAssociations erbUndoClass
      !endif
      DeleteRegKey SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}"
      DeleteRegKey SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}"
      ${If} $erbUpgrade == "1"
        !insertmacro erbCopyKey "${ERB_TX}\Install" "${INSTALL_REGISTRY_KEY}"
        !insertmacro erbCopyKey "${ERB_TX}\Uninstall" "${UNINSTALL_REGISTRY_KEY}"
      ${EndIf}
      ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ERB_AutoLaunch
      ${If} $0 == "1"
        WriteRegStr SHELL_CONTEXT "${ERB_RUN}" "${APP_GUID}" '"$erbDestination\${APP_EXECUTABLE_FILENAME}"'
      ${Else}
        DeleteRegValue SHELL_CONTEXT "${ERB_RUN}" "${APP_GUID}"
      ${EndIf}
    ${EndIf}
  ${ElseIf} $R0 != "staging"
    !insertmacro erbFail 13
  ${EndIf}
  !ifmacrodef erbRollback
    ${If} $R0 != "committed"
      ClearErrors
      !insertmacro erbRollback
      ${If} ${Errors}
        !insertmacro erbFail 1603
      ${EndIf}
    ${EndIf}
  !endif
  !insertmacro erbDeleteOwned "$erbStage"
  DeleteRegKey SHELL_CONTEXT "${ERB_TX}"
FunctionEnd
