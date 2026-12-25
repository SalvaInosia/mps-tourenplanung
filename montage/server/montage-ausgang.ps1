<#
  Montage-App -> AbSys (MPS)  ·  Version 1.0
  Holt fertige Rückläufer der Montage-App und legt sie im AbSys-Importordner ab.
  Das Skript legt nur NEUE Dateien an. Es überschreibt, verschiebt und löscht in den AbSys-Ordnern nichts.

  Einrichtung: in den Ordner von absys-sync.ps1 legen (C:\MPS\absys-sync). Es benutzt dieselbe absys-sync.json.
  Aufruf:
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\MPS\absys-sync\montage-ausgang.ps1" -Test   (nur anzeigen)
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\MPS\absys-sync\montage-ausgang.ps1"         (normaler Lauf)
  Optional in absys-sync.json:  "adresse_ausgang" (sonst wird sie aus "adresse" abgeleitet), "foto_ordner" (sonst der Ordner Bilder neben Import)
#>
param([switch]$Test, [string]$Config = (Join-Path $PSScriptRoot 'absys-sync.json'))
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$UTF8 = New-Object System.Text.UTF8Encoding($false)
$logDir = Join-Path $PSScriptRoot 'logs'
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
$logFile = Join-Path $logDir ('montage-ausgang-' + (Get-Date -Format 'yyyy-MM') + '.log')
function Log([string]$text) { $z = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $text; Write-Host $z; [IO.File]::AppendAllText($logFile, $z + "`r`n", $UTF8) }

$mutex = New-Object System.Threading.Mutex($false, 'MPS-Montage-Ausgang')
if (-not $mutex.WaitOne(0)) { Log 'Vorheriger Lauf noch aktiv, übersprungen.'; exit 0 }
$ende = 0
try {
  if (-not (Test-Path -LiteralPath $Config)) { throw "Einstellungsdatei fehlt: $Config" }
  $cfg = [IO.File]::ReadAllText($Config, $UTF8) | ConvertFrom-Json
  if (-not $cfg.adresse -or -not $cfg.schluessel) { throw 'In absys-sync.json fehlen "adresse" oder "schluessel".' }
  $adresse = $cfg.adresse_ausgang
  if (-not $adresse) { $adresse = $cfg.adresse.TrimEnd('/') -replace '/absys-eingang$', '/montage-ausgang' }
  if ($adresse -notmatch '^https?://.+/montage-ausgang$') { throw 'Adresse der Funktion montage-ausgang nicht erkannt. Bitte "adresse_ausgang" eintragen.' }
  $kopf = @{ 'X-Absys-Token' = $cfg.schluessel }

  # Antwort als Bytes lesen: Windows PowerShell 5.1 kann Umlaute sonst falsch entschlüsseln
  $web = New-Object Net.WebClient; $web.Headers.Add('X-Absys-Token', $cfg.schluessel)
  $a = $UTF8.GetString($web.DownloadData($adresse)) | ConvertFrom-Json
  $ziel = $a.konfig.import_auftrag; if (-not $ziel) { $ziel = $cfg.import_auftrag }
  if (-not $ziel -or -not (Test-Path -LiteralPath $ziel -PathType Container)) { throw "Importordner nicht erreichbar: $ziel" }
  $fotoZiel = $a.konfig.foto_ordner; if (-not $fotoZiel) { $fotoZiel = $cfg.foto_ordner }
  # Üblicher Aufbau: X:\AbSysApp\Import\Auftrag und X:\AbSysApp\Bilder
  if (-not $fotoZiel) { $fotoZiel = Join-Path (Split-Path -Parent (Split-Path -Parent $ziel.TrimEnd('\', '/'))) 'Bilder' }
  $fotoOk = $fotoZiel -and (Test-Path -LiteralPath $fotoZiel -PathType Container)
  if (-not $Test -and -not $fotoOk) { throw "Fotoordner nicht erreichbar: $fotoZiel. Bitte 'foto_ordner' in absys-sync.json eintragen (Lauf mit -Test zeigt, wo die Bilder liegen)." }
  $rueck = @($a.rueck | Where-Object { $_ })

  if ($Test) {
    Log ('Test: Verbindung OK. XML nach ' + $ziel)
    Log ('Test: Fotos nach ' + $(if ($fotoOk) { $fotoZiel } else { $fotoZiel + ' (NICHT erreichbar)' }))
    Log ('Test: ' + $rueck.Count + ' Rückläufer warten.')
    foreach ($r in $rueck) { Log ('Test:   ' + $r.datei + ' mit ' + @($r.fotos | Where-Object { $_ }).Count + ' Fotos') }
    # Wo liegen die Fotos der bisherigen App? Dort erwartet AbSys sie vermutlich auch künftig.
    $wurzel = Split-Path -Parent (Split-Path -Parent $ziel.TrimEnd('\', '/'))
    if ($wurzel) {
      $o = @(Get-ChildItem -LiteralPath $wurzel -Recurse -File -Filter '*.jpg' -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^[A-Z]{3}-A-\d{4}-\d+' } | Group-Object DirectoryName | Sort-Object Count -Descending)
      if ($o.Count) { foreach ($x in ($o | Select-Object -First 5)) { Log ('Test: Vorhandene Montagefotos: ' + $x.Count + ' in ' + $x.Name) } } else { Log ('Test: Unter ' + $wurzel + ' liegen keine Montagefotos der bisherigen App.') }
    }
    exit 0
  }

  function Quittung($o) { Invoke-RestMethod -Method Post -Uri $adresse -Headers $kopf -ContentType 'application/json; charset=utf-8' -Body ($UTF8.GetBytes(($o | ConvertTo-Json -Compress))) -TimeoutSec 30 | Out-Null }
  # Erst unter vorläufigem Namen schreiben, dann umbenennen: AbSys sieht nie eine halbe Datei
  function LegeAb([byte[]]$b, [string]$ordner, [string]$name) {
    $pfad = Join-Path $ordner $name
    if (Test-Path -LiteralPath $pfad) {
      $alt = [IO.File]::ReadAllBytes($pfad)
      if ([Convert]::ToBase64String($alt) -eq [Convert]::ToBase64String($b)) { return }
      throw "Datei gibt es schon mit anderem Inhalt: $pfad"
    }
    $tmp = $pfad + '.teil'
    [IO.File]::WriteAllBytes($tmp, $b); [IO.File]::Move($tmp, $pfad)
  }
  $daten = Join-Path $ziel 'Data'
  # Empfangskontrolle: AbSys verschiebt eingelesene Dateien nach Data. Was dort fehlt, sieht das Büro als „nicht eingelesen“.
  foreach ($w in @($a.warten | Where-Object { $_ })) {
    try { if (Test-Path -LiteralPath (Join-Path $daten $w.datei)) { Quittung @{ id = $w.id; eingelesen = $true }; Log ($w.datei + ' von AbSys eingelesen.') } } catch { Log ('Empfangskontrolle ' + $w.datei + ': ' + $_.Exception.Message) }
  }
  foreach ($r in $rueck) {
    try {
      if ($r.datei -cnotmatch '^[A-Z]{3}-[A-Za-z0-9-]{3,40}_\d{4}(-\d\d){5}\.XML$') { throw 'Unerlaubter Dateiname.' }
      $fotos = @($r.fotos | Where-Object { $_ })
      foreach ($f in $fotos) {
        if ($f.name -cnotmatch '^[A-Z]{3}-[A-Za-z0-9-]{3,70}\.jpg$') { throw 'Unerlaubter Fotoname.' }
        $bild = (New-Object Net.WebClient).DownloadData($f.url); LegeAb $bild $fotoZiel $f.name
      }
      # Die Auftragsdatei zuletzt, damit die Fotos beim Einlesen schon da sind
      if (-not $r.inhalt) { Log ($r.datei + ' wurde im Büro von Hand erledigt, nur Fotos übergeben.') } elseif (Test-Path -LiteralPath (Join-Path $daten $r.datei)) { Log ($r.datei + ' ist in AbSys schon eingelesen.') } else { LegeAb ($UTF8.GetBytes($r.inhalt)) $ziel $r.datei }
      Quittung @{ id = $r.id; ok = $true }
      Log ($r.datei + ' abgelegt, Fotos: ' + $fotos.Count)
    } catch {
      $ende = 1; $m = $_.Exception.Message; Log ('FEHLER ' + $r.datei + ': ' + $m)
      try { Quittung @{ id = $r.id; ok = $false; fehler = $m } } catch { }
    }
  }
} catch { $ende = 1; Log ('FEHLER ' + $_.Exception.Message) } finally { $mutex.ReleaseMutex() }
exit $ende
