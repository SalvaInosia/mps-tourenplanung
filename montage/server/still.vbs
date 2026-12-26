' Startet ein PowerShell-Skript ohne Fenster:  wscript.exe "C:\AbSys\still.vbs" "C:\AbSys\montage-ausgang.ps1"
q = Chr(34)
b = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File"
For Each a In WScript.Arguments
  b = b & " " & q & a & q
Next
WScript.Quit CreateObject("WScript.Shell").Run(b, 0, True)
