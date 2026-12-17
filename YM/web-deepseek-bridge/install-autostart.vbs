Option Explicit
Dim sh, fso, base, startup, shortcut, wscriptPath
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)
wscriptPath = sh.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\wscript.exe"
startup = sh.SpecialFolders("Startup")
Set shortcut = sh.CreateShortcut(startup & "\大肥鱼DeepSeek网页桥.lnk")
shortcut.TargetPath = wscriptPath
shortcut.Arguments = Chr(34) & base & "\start-bridge.vbs" & Chr(34)
shortcut.WorkingDirectory = base
shortcut.WindowStyle = 7
shortcut.Description = "大肥鱼 DeepSeek 网页端桥接"
shortcut.Save
WScript.Echo "已创建启动项：" & startup & "\大肥鱼DeepSeek网页桥.lnk"
