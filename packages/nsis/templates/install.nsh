Var appExe
Var erbAutoLaunch
Var erbDesktop
Var packageArch
Var keepShortcuts

Function .onInit
  !insertmacro erbSetScope
  !insertmacro erbAcquire
  ${StdUtils.GetParameter} $erbWindow "erb-hwnd" "0"
  ${If} $erbWindow == 0
    FindWindow $erbWindow "ReactInstallerWindow" "${APP_PACKAGE_NAME} 安装程序"
  ${EndIf}
  !insertmacro erbProgress 1
  !ifmacrodef addLicenseFiles
    InitPluginsDir
    !insertmacro addLicenseFiles
  !endif
FunctionEnd

Function erbPrepare
  !insertmacro erbCheckPath "$INSTDIR"
  StrCpy $erbDestination "$INSTDIR"
  StrCpy $erbStage "$INSTDIR.erb-new"
  StrCpy $erbBackup "$INSTDIR.erb-old"
  !insertmacro erbCheckProcess
  Call erbRecover
  !ifdef ERB_WEBVIEW_RUNTIME
    ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" pv
    !ifndef INSTALL_MODE_PER_ALL_USERS
      ${If} $0 == ""
      ${OrIf} $0 == "0.0.0.0"
        ReadRegStr $0 HKCU "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" pv
      ${EndIf}
    !endif
    ${If} $0 == ""
    ${OrIf} $0 == "0.0.0.0"
      !insertmacro erbFail 1150
    ${EndIf}
  !endif
  !ifdef ERB_VC_RUNTIME
    ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" Installed
    ${If} $0 != 1
      !insertmacro erbFail 1150
    ${EndIf}
  !endif
  ${If} ${FileExists} "$erbStage\*.*"
  ${OrIf} ${FileExists} "$erbBackup\*.*"
    !insertmacro erbFail 183
  ${EndIf}
  ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
  StrCpy $erbUpgrade 0
  ${If} $0 != ""
    ${If} $0 != $INSTDIR
      !insertmacro erbFail 87
    ${EndIf}
    ReadINIStr $0 "$INSTDIR\${ERB_MARK}" owner guid
    ${If} $0 != "${APP_GUID}"
      !insertmacro erbFail 5
    ${EndIf}
    StrCpy $erbUpgrade 1
    ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ERB_Associations
    !ifdef ERB_ASSOCIATIONS
      ${If} $0 != ""
      ${AndIf} $0 != "${ERB_ASSOCIATIONS}"
        !insertmacro erbFail 87
      ${EndIf}
    !else
      ${If} $0 != ""
        !insertmacro erbFail 87
      ${EndIf}
    !endif
    !ifndef ERB_ALLOW_DOWNGRADE
      ReadRegStr $0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
      ${VersionCompare} "$0" "${VERSION}" $1
      ${If} $1 == 1
        !insertmacro erbFail 1638
      ${EndIf}
    !endif
  ${ElseIf} ${FileExists} "$INSTDIR\*.*"
    ClearErrors
    RMDir "$INSTDIR"
    ${If} ${Errors}
      !insertmacro erbFail 183
    ${EndIf}
  ${EndIf}
  ReadRegStr $erbAutoLaunch SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ERB_AutoLaunch
  ${If} $erbAutoLaunch == ""
    StrCpy $erbAutoLaunch "${ERB_AUTO_LAUNCH}"
  ${EndIf}
  ${StdUtils.GetParameter} $erbAutoLaunch "erb-autolaunch" "$erbAutoLaunch"
  !ifdef ERB_NO_AUTO_LAUNCH
    StrCpy $erbAutoLaunch 0
  !endif
  ${If} $erbAutoLaunch != "0"
  ${AndIf} $erbAutoLaunch != "1"
    !insertmacro erbFail 87
  ${EndIf}
  !ifmacrodef customInit
    !insertmacro customInit
  !endif
  !ifdef DO_NOT_CREATE_DESKTOP_SHORTCUT
    StrCpy $erbDesktop 0
  !else
    ReadRegStr $erbDesktop SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ERB_DesktopShortcut
    ${If} $erbDesktop == ""
      StrCpy $erbDesktop "${ERB_DESKTOP}"
      ${If} $erbUpgrade == 1
        !insertmacro setLinkVars
        ${If} ${FileExists} "$oldDesktopLink"
          StrCpy $erbDesktop 1
        ${Else}
          StrCpy $erbDesktop 0
        ${EndIf}
      ${EndIf}
    ${EndIf}
    ${StdUtils.GetParameter} $erbDesktop "erb-desktop" "$erbDesktop"
    ${If} ${isNoDesktopShortcut}
      StrCpy $erbDesktop 0
    ${EndIf}
    ${If} $erbDesktop != "0"
    ${AndIf} $erbDesktop != "1"
      !insertmacro erbFail 87
    ${EndIf}
  !endif
  !ifmacrodef erbPreflight
    ClearErrors
    !insertmacro erbPreflight
    ${If} ${Errors}
      !insertmacro erbFail 1150
    ${EndIf}
  !endif
FunctionEnd

Function erbExtract
  !insertmacro erbProgress 3
  InitPluginsDir
  SetOutPath "$erbStage"
  StrCpy $INSTDIR "$erbStage"
  !ifdef COMPRESS
    SetCompress off
  !endif
  !insertmacro identify_package
  !insertmacro compute_files_for_current_arch
  !ifdef COMPRESS
    SetCompress "${COMPRESS}"
  !endif
  !ifdef ZIP_COMPRESSION
    nsisunz::Unzip "$PLUGINSDIR\app-$packageArch.zip" "$INSTDIR"
    Pop $0
    ${If} $0 != "success"
      SetErrors
      Return
    ${EndIf}
  !else
    Nsis7z::Extract "$PLUGINSDIR\app-$packageArch.7z"
  !endif
  !insertmacro custom_files_post_decompression
  File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"
  !ifdef UNINSTALLER_ICON
    File /oname=uninstallerIcon.ico "${UNINSTALLER_ICON}"
  !endif
  !ifmacrodef customInstall
    !insertmacro customInstall
  !endif
  SetOutPath "$TEMP"
  StrCpy $INSTDIR "$erbDestination"
  ${IfNot} ${FileExists} "$erbStage\${APP_EXECUTABLE_FILENAME}"
  ${OrIfNot} ${FileExists} "$erbStage\resources\erb\meta.json"
  ${OrIfNot} ${FileExists} "$erbStage\${UNINSTALL_FILENAME}"
    SetErrors
  ${EndIf}
FunctionEnd

Function erbRegister
  !insertmacro erbProgress 4
  StrCpy $appExe "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  !insertmacro setLinkVars
  ClearErrors
  !insertmacro registryAddInstallInfo
  !ifmacrodef erbRecordChoices
    !insertmacro erbRecordChoices
  !endif
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ERB_AutoLaunch "$erbAutoLaunch"
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ERB_DesktopShortcut "$erbDesktop"
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ERB_Version "${VERSION}"
  IfErrors done
  ${If} $erbAutoLaunch == "1"
    WriteRegStr SHELL_CONTEXT "${ERB_RUN}" "${APP_GUID}" '"$appExe"'
  ${Else}
    DeleteRegValue SHELL_CONTEXT "${ERB_RUN}" "${APP_GUID}"
    ClearErrors
  ${EndIf}
  done:
FunctionEnd

; A restart after commit must replay the recorded intent, even if the recovery
; package was launched with a different --no-desktop-shortcut option.
Function erbCompleteRegistration
  ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
  ReadINIStr $1 "$erbDestination\${ERB_MARK}" owner guid
  StrCpy $appExe "$erbDestination\${APP_EXECUTABLE_FILENAME}"
  ${If} $0 != $erbDestination
  ${OrIf} $1 != "${APP_GUID}"
  ${OrIfNot} ${FileExists} "$appExe"
    !insertmacro erbFail 13
  ${EndIf}
  ReadRegStr $erbDesktop SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ERB_DesktopShortcut
  ${If} $erbDesktop != "0"
  ${AndIf} $erbDesktop != "1"
    !insertmacro erbFail 13
  ${EndIf}
  !insertmacro setLinkVars
  ClearErrors
  StrCpy $keepShortcuts "false"
  !insertmacro addStartMenuLink $keepShortcuts
  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    ${IfNot} ${FileExists} "$newStartMenuLink"
      !insertmacro erbFail 5
    ${EndIf}
  !endif
  ${If} $erbDesktop == 1
    ClearErrors
    CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ${If} ${Errors}
      !insertmacro erbFail 5
    ${EndIf}
    WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  ${Else}
    ReadRegStr $0 SHELL_CONTEXT "${ERB_TX}\Install" ERB_DesktopShortcut
    ${If} $0 == 1
      ClearErrors
      Delete "$oldDesktopLink"
      ${If} ${Errors}
        !insertmacro erbFail 5
      ${EndIf}
    ${EndIf}
  ${EndIf}
  !ifmacrodef registerFileAssociations
    ClearErrors
    !insertmacro registerFileAssociations
    ${If} ${Errors}
      !insertmacro erbFail 5
    ${EndIf}
  !endif
FunctionEnd

Section "install" ERB_SECTION
  Call erbPrepare
  Call erbBegin
  ClearErrors
  !ifmacrodef erbBeforeDeploy
    !insertmacro erbBeforeDeploy
    IfErrors failed
  !endif
  Call erbExtract
  IfErrors failed
  !ifmacrodef erbAfterDeploy
    !insertmacro erbAfterDeploy
    IfErrors failed
  !endif
  !ifmacrodef erbMigrate
    ${If} $erbUpgrade == 1
      !insertmacro erbMigrate
      IfErrors failed
    ${EndIf}
  !endif
  WriteRegStr SHELL_CONTEXT "${ERB_TX}" Phase "switching"
  IfErrors failed
  ${If} $erbUpgrade == 1
    Rename "$erbDestination" "$erbBackup"
    IfErrors failed
  ${EndIf}
  Rename "$erbStage" "$erbDestination"
  IfErrors failed
  WriteRegStr SHELL_CONTEXT "${ERB_TX}" Phase "registering"
  IfErrors failed
  Call erbRegister
  IfErrors failed
  !ifdef ERB_ASSOCIATIONS
    !insertmacro erbAssociations erbClaimClass
    WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ERB_Associations "${ERB_ASSOCIATIONS}"
    IfErrors failed
  !endif
  !ifmacrodef erbAfterRegister
    !insertmacro erbAfterRegister
    IfErrors failed
  !endif
  WriteRegStr SHELL_CONTEXT "${ERB_TX}" Phase "committed"
  IfErrors failed
  Call erbRecover
  !insertmacro erbRelease
  SetErrorLevel 0
  Goto done
  failed:
    !ifdef ERB_ROLLBACK
      Call erbRecover
    !endif
    !insertmacro erbFail 1603
  done:
SectionEnd
