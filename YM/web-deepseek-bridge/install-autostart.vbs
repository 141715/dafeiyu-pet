Option Explicit
Dim sh, fso, base, startup, shortcut, wscriptPath
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)
wscriptPath = sh.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\wscript.exe"
startup = sh.SpecialFolders("Startup")
Set shortcut = sh.CreateShortcut(startup & "\Dafeiyu-DeepSeek-Web-Bridge.lnk")
shortcut.TargetPath = wscriptPath
shortcut.Arguments = Chr(34) & base & "\start-bridge.vbs" & Chr(34)
shortcut.WorkingDirectory = base
shortcut.WindowStyle = 7
shortcut.Description = "Dafeiyu DeepSeek web bridge"
shortcut.Save
WScript.Echo "Created startup shortcut: " & startup & "\Dafeiyu-DeepSeek-Web-Bridge.lnk"
