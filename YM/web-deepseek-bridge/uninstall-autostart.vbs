Option Explicit
Dim sh, fso, startup, linkPath
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
startup = sh.SpecialFolders("Startup")
linkPath = startup & "\Dafeiyu-DeepSeek-Web-Bridge.lnk"
If fso.FileExists(linkPath) Then
  fso.DeleteFile linkPath, True
  WScript.Echo "Removed startup shortcut: " & linkPath
Else
  WScript.Echo "Startup shortcut not found: " & linkPath
End If
