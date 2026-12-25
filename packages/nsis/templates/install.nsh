Var appExe
Var erbAutoLaunch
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
  ${If} $erbAutoLaunch != "0"
  ${AndIf} $erbAutoLaunch != "1"
    !insertmacro erbFail 87
  ${EndIf}
  !ifmacrodef customInit
    !insertmacro customInit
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

Section "install" ERB_SECTION
  Call erbPrepare
  Call erbBegin
  ClearErrors
  Call erbExtract
  IfErrors failed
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
  WriteRegStr SHELL_CONTEXT "${ERB_TX}" Phase "committed"
  IfErrors failed
  StrCpy $keepShortcuts "false"
  !insertmacro addStartMenuLink $keepShortcuts
  !insertmacro addDesktopLink $keepShortcuts
  !ifmacrodef registerFileAssociations
    !insertmacro registerFileAssociations
  !endif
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
