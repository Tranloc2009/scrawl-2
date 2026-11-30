Unicode true
RequestExecutionLevel user
Name "LOCALFIT Scout"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\LOCALFIT Scout"
InstallDirRegKey HKCU "Software\LOCALFIT Scout" "InstallDir"
SetCompressor zlib
SetCompress off

!include "MUI2.nsh"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Vietnamese"

!macro CheckScoutClosed
  FindWindow $0 "Chrome_WidgetWin_1" "LOCALFIT Scout"
  StrCmp $0 0 +3
  MessageBox MB_ICONEXCLAMATION|MB_OK "Hãy chọn Thoát Scout trong menu ở khay hệ thống rồi chạy lại trình cài đặt."
  Abort
!macroend

Section "LOCALFIT Scout"
  !insertmacro CheckScoutClosed
  IfFileExists "$WINDIR\Sysnative\tar.exe" +3
  MessageBox MB_ICONSTOP|MB_OK "Cần Windows 64 bit có tar.exe để cài đặt Scout."
  Abort
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File /oname=scout.zip "${ARCHIVE}"
  SetOutPath "$INSTDIR"
  nsExec::ExecToStack '"$WINDIR\Sysnative\tar.exe" -xf "$PLUGINSDIR\scout.zip" -C "$INSTDIR"'
  Pop $0
  Pop $1
  StrCmp $0 0 +3
  MessageBox MB_ICONSTOP|MB_OK "Không giải nén được Scout. $1"
  Abort
  Delete "$PLUGINSDIR\scout.zip"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\LOCALFIT Scout"
  CreateShortCut "$SMPROGRAMS\LOCALFIT Scout\LOCALFIT Scout.lnk" "$INSTDIR\LOCALFIT Scout.exe"
  CreateShortCut "$DESKTOP\LOCALFIT Scout.lnk" "$INSTDIR\LOCALFIT Scout.exe"
  WriteRegStr HKCU "Software\LOCALFIT Scout" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LOCALFIT Scout" "DisplayName" "LOCALFIT Scout"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LOCALFIT Scout" "DisplayVersion" "1.0.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LOCALFIT Scout" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LOCALFIT Scout" "DisplayIcon" "$INSTDIR\LOCALFIT Scout.exe"
SectionEnd

Section "Uninstall"
  !insertmacro CheckScoutClosed
  Delete "$DESKTOP\LOCALFIT Scout.lnk"
  Delete "$SMPROGRAMS\LOCALFIT Scout\LOCALFIT Scout.lnk"
  RMDir "$SMPROGRAMS\LOCALFIT Scout"
  RMDir /r "$INSTDIR\locales"
  RMDir /r "$INSTDIR\resources"
  Delete "$INSTDIR\LOCALFIT Scout.exe"
  Delete "$INSTDIR\chrome_100_percent.pak"
  Delete "$INSTDIR\chrome_200_percent.pak"
  Delete "$INSTDIR\d3dcompiler_47.dll"
  Delete "$INSTDIR\dxcompiler.dll"
  Delete "$INSTDIR\dxil.dll"
  Delete "$INSTDIR\electron_wer.dll"
  Delete "$INSTDIR\ffmpeg.dll"
  Delete "$INSTDIR\icudtl.dat"
  Delete "$INSTDIR\libEGL.dll"
  Delete "$INSTDIR\libGLESv2.dll"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\LICENSES.chromium.html"
  Delete "$INSTDIR\resources.pak"
  Delete "$INSTDIR\snapshot_blob.bin"
  Delete "$INSTDIR\v8_context_snapshot.bin"
  Delete "$INSTDIR\version"
  Delete "$INSTDIR\vk_swiftshader.dll"
  Delete "$INSTDIR\vk_swiftshader_icd.json"
  Delete "$INSTDIR\vulkan-1.dll"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\LOCALFIT Scout"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LOCALFIT Scout"
SectionEnd
