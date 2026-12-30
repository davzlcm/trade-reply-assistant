; 覆盖安装/升级时保留用户配置（%APPDATA%\com.tradereply.desktop\settings.json 及 WebView 数据）。
; 卸载时仅当用户在卸载确认页勾选“删除应用数据”才清理旧版遗留的配置目录。
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    Delete "$APPDATA\外贸回复助手\settings.json"
    Delete "$APPDATA\trade-reply-assistant\settings.json"
  ${EndIf}
!macroend
