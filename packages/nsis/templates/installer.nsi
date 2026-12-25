; ERB 1.0. The same entry point is compiled twice by electron-builder.
!include "common.nsh"
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "UAC.nsh"
!include "nsProcess.nsh"
!include "WordFunc.nsh"
!define /redef APP_EXECUTABLE_FILENAME "${APP_PACKAGE_NAME}.exe"
!define /redef APP_FILENAME "${APP_PACKAGE_NAME}"
!define INSTALL_REGISTRY_KEY "Software\${APP_GUID}"
!define UNINSTALL_REGISTRY_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}"
!define ERB_TX "Software\ERB\Transactions\${APP_GUID}"
!define ERB_RUN "Software\Microsoft\Windows\CurrentVersion\Run"
!define ERB_MARK ".erb-owner.ini"

!ifdef INSTALL_MODE_PER_ALL_USERS
  !define ERB_HIVE 0x80000002
!else
  !define ERB_HIVE 0x80000001
!endif
!ifdef BUILD_UNINSTALLER
  RequestExecutionLevel user
  SilentInstall silent
  !insertmacro MUI_UNPAGE_CONFIRM
  !insertmacro MUI_UNPAGE_INSTFILES
  !insertmacro MUI_UNPAGE_FINISH
!else
  !ifdef INSTALL_MODE_PER_ALL_USERS
    RequestExecutionLevel admin
  !else
    RequestExecutionLevel user
  !endif
  !ifmacrodef licensePage
    !insertmacro licensePage
  !endif
  !ifndef INSTALL_MODE_PER_ALL_USERS
    !ifdef allowToChangeInstallationDirectory
      !insertmacro MUI_PAGE_DIRECTORY
    !endif
  !endif
  !insertmacro MUI_PAGE_INSTFILES
  !insertmacro MUI_PAGE_FINISH
!endif
!insertmacro addLangs

Var oldDesktopLink
Var newDesktopLink
Var oldStartMenuLink
Var newStartMenuLink
Var oldShortcutName
Var oldMenuDirectory
Var erbMutex
Var installMode
!include "${ERB_SOURCE}\guards.nsh"

!ifdef BUILD_UNINSTALLER
  Function .onInit
    WriteUninstaller "${UNINSTALLER_OUT_FILE}"
    !insertmacro quitSuccess
  FunctionEnd
  Section
  SectionEnd
  !include "${ERB_SOURCE}\uninstall.nsh"
!else
  !include "installer.nsh"
  !include "${ERB_SOURCE}\transaction.nsh"
  !include "${ERB_SOURCE}\install.nsh"
!endif
