Option Explicit
Dim sh, fso, startup, linkPath
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
startup = sh.SpecialFolders("Startup")
linkPath = startup & "\大肥鱼DeepSeek网页桥.lnk"
If fso.FileExists(linkPath) Then
  fso.DeleteFile linkPath, True
  WScript.Echo "已移除启动项：" & linkPath
Else
  WScript.Echo "启动项不存在：" & linkPath
End If
