Option Explicit
Dim sh, fso, base, electron, home, main, cmd, rc
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)

electron = sh.ExpandEnvironmentStrings("%DSH_PET_ELECTRON_PATH%")
If electron = "%DSH_PET_ELECTRON_PATH%" Or Not fso.FileExists(electron) Then
  home = sh.ExpandEnvironmentStrings("%DSH_HOME%")
  If home = "%DSH_HOME%" Then home = sh.ExpandEnvironmentStrings("%USERPROFILE%") & "\.dsh"
  electron = home & "\electron\electron.exe"
End If
If Not fso.FileExists(electron) Then
  MsgBox "electron.exe was not found. Start DSH / dsh-pet once so it downloads the desktop runtime, or set DSH_PET_ELECTRON_PATH to electron.exe.", 48, "Dafeiyu web bridge"
  WScript.Quit 1
End If

main = base & "\main.cjs"
cmd = Chr(34) & electron & Chr(34) & " " & Chr(34) & main & Chr(34)
rc = sh.Run(cmd, 0, False)
