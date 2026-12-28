Var erbDeleteData

Function un.onInit
  !insertmacro erbSetScope
  !insertmacro erbCheckPath "$INSTDIR"
  ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
  ReadINIStr $1 "$INSTDIR\${ERB_MARK}" owner guid
  ${If} $0 != $INSTDIR
  ${OrIf} $1 != "${APP_GUID}"
    !insertmacro erbFail 5
  ${EndIf}
  !insertmacro erbAcquire
  ReadRegStr $0 SHELL_CONTEXT "${ERB_TX}" Phase
  ${If} $0 != ""
    !insertmacro erbFail 1618
  ${EndIf}
  StrCpy $erbDeleteData 0
  !ifdef ERB_UNINSTALL_UI
    ${IfNot} ${Silent}
    ${AndIfNot} ${isUpdated}
      InitPluginsDir
      File "/oname=$PLUGINSDIR\erb-uninstall.exe" "${ERB_UNINSTALL_UI}"
      ClearErrors
      ExecWait '"$PLUGINSDIR\erb-uninstall.exe"' $0
      ${If} ${Errors}
        StrCpy $0 2
      ${EndIf}
      ${If} $0 == 10
        StrCpy $erbDeleteData 1
        SetSilent silent
      ${ElseIf} $0 == 0
        SetSilent silent
      ${ElseIf} $0 != 2
        !insertmacro erbFail 1223
      ${EndIf}
    ${EndIf}
  !endif
FunctionEnd

Section "Uninstall"
  !insertmacro erbCheckProcess
  !insertmacro setLinkVars
  !ifmacrodef erbBeforeUninstall
    ClearErrors
    !insertmacro erbBeforeUninstall
    ${If} ${Errors}
      !insertmacro erbFail 1603
    ${EndIf}
  !endif
  SetOutPath "$TEMP"
  ClearErrors
  RMDir /r "$INSTDIR"
  ${If} ${Errors}
    !insertmacro erbFail 32
  ${EndIf}
  !ifndef DO_NOT_CREATE_DESKTOP_SHORTCUT
    ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ERB_DesktopShortcut
    ${If} $0 != "0"
      Delete "$oldDesktopLink"
    ${EndIf}
  !endif
  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    Delete "$oldStartMenuLink"
  !endif
  !ifmacrodef unregisterFileAssociations
    !insertmacro unregisterFileAssociations
  !endif
  !ifdef ERB_ASSOCIATIONS
    !insertmacro erbAssociations erbReleaseClass
  !endif
  !ifndef INSTALL_MODE_PER_ALL_USERS
    ${If} $erbDeleteData == 1
      !insertmacro erbCheckPath "$APPDATA\${APP_PACKAGE_NAME}\erb"
      RMDir /r "$APPDATA\${APP_PACKAGE_NAME}\erb"
    ${EndIf}
  !endif
  DeleteRegValue SHELL_CONTEXT "${ERB_RUN}" "${APP_GUID}"
  DeleteRegKey SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}"
  DeleteRegKey SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}"
  !insertmacro erbRelease
  SetErrorLevel 0
SectionEnd
