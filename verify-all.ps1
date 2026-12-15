# AlpenPfad Schweiz - Gesamtpruefung und Cloud-Paket
#  1. Altlasten im Web-Ordner?           6. Einzeldatei neu bauen (build-singlefile.ps1) und pruefen
#  2. Rechtschreibung (kein Eszett), keine Emojis/TODO im UI-Code
#  3. JSON gueltig                       7. dist/ (nur die echte Web-App) neu bauen
#  4. JS-Syntax (node --check, sonst lexikalisch)   8. AlpenPfad-Cloud-Upload.zip bauen und Inhalt pruefen
#  5. Symbole (AP.ic) und DOM-IDs
# Aufruf: powershell -NoProfile -ExecutionPolicy Bypass -File verify-all.ps1 [-SkipBuild] [-NoNode]

param(
  [switch]$SkipBuild,
  [switch]$NoNode
)

$ErrorActionPreference = "Stop"
$Root = [System.IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path)).TrimEnd('\', '/')
$Enc = New-Object System.Text.UTF8Encoding $false
$Errors = New-Object System.Collections.Generic.List[string]
$Notes = New-Object System.Collections.Generic.List[string]
function P([string]$Rel) { return Join-Path $Root ($Rel.Replace('/', [System.IO.Path]::DirectorySeparatorChar)) }
function Read-T([string]$Rel) { return [System.IO.File]::ReadAllText((P $Rel), [System.Text.Encoding]::UTF8) }
function Rel([string]$Full) { return $Full.Substring($Root.Length).TrimStart('\', '/').Replace('\', '/') }

$List = (Read-T "tools/dist-list.json") | ConvertFrom-Json
$IndexHtml = Read-T "index.html"
$ActiveJs = @([regex]::Matches($IndexHtml, '<script[^>]*\ssrc="(js/[^"]+\.js)"') | ForEach-Object { $_.Groups[1].Value })
$AllJs = @($ActiveJs) + @($List.extraJs)
Write-Host "AlpenPfad Pruefung in $Root" -ForegroundColor Cyan
Write-Host " - Aktive Module laut index.html: $($ActiveJs.Count)"

# ---------- 1. Altlasten ----------
foreach ($l in $List.legacy) { if (Test-Path -LiteralPath (P $l)) { $Errors.Add("Altlast im Web-Ordner: $l (in den Ordner alpenpfad-ch-altlasten verschieben)") } }
foreach ($f in Get-ChildItem -LiteralPath (P "js") -Filter "*.js" -File) {
  $r = "js/" + $f.Name
  if ($AllJs -notcontains $r) { $Errors.Add("Unbenutzte JS-Datei im Web-Ordner: $r") }
}
foreach ($f in Get-ChildItem -LiteralPath (P "css") -File) { if ($List.css -notcontains ("css/" + $f.Name)) { $Errors.Add("Unbenutzte CSS-Datei: css/$($f.Name)") } }
foreach ($js in $AllJs) { if (-not (Test-Path -LiteralPath (P $js))) { $Errors.Add("Modul fehlt: $js") } }

# ---------- 2. Rechtschreibung, Emojis, TODO ----------
$TextFiles = @("index.html", "download.html", "handy.html", "Online-QR-Code.html", "manifest.webmanifest", "sw.js", "README.md", "server.mjs", "netlify/functions/ai.mjs") + @($List.css) + $AllJs
$TextFiles += @(Get-ChildItem -LiteralPath (P "data") -Filter "*.json" -File | ForEach-Object { "data/" + $_.Name })
$Eszett = [string][char]0x00DF
$EmojiRx = New-Object System.Text.RegularExpressions.Regex('[\uD83C-\uD83E][\uDC00-\uDFFF]|[☀-➿⭐⭕️]')
foreach ($t in $TextFiles) {
  if (-not (Test-Path -LiteralPath (P $t))) { continue }
  $s = Read-T $t
  if ($s.Contains($Eszett)) { $Errors.Add("Eszett gefunden in $t (Schweizer Rechtschreibung: ss)") }
  if ($t -notlike "data/*") {
    $em = $EmojiRx.Match($s)
    if ($em.Success) { $Errors.Add("Emoji/Piktogramm-Zeichen in $t bei Position $($em.Index)") }
    if ($s -match '\b(TODO|FIXME|XXX)\b') { $Errors.Add("TODO/FIXME in $t") }
  }
}

# ---------- 3. JSON ----------
$JsonFiles = @("manifest.webmanifest", "package.json", "capacitor.config.json", "tools/dist-list.json") + @(Get-ChildItem -LiteralPath (P "data") -Filter "*.json" -File | ForEach-Object { "data/" + $_.Name })
foreach ($j in $JsonFiles) {
  try { $null = (Read-T $j) | ConvertFrom-Json } catch { $Errors.Add("Ungueltiges JSON: $j") }
}
$poi = (Read-T "data/poi.json") | ConvertFrom-Json
$poiKeys = @($poi.PSObject.Properties | ForEach-Object { $_.Name })
if ($poiKeys -contains "peaks" -or $poiKeys -contains "water") { $Errors.Add("data/poi.json enthaelt noch peaks/water (nur huts wird gebraucht)") }
$cap = (Read-T "capacitor.config.json") | ConvertFrom-Json
if ($cap.webDir -ne "dist") { $Errors.Add("capacitor.config.json: webDir muss dist sein (ist $($cap.webDir))") }

# ---------- 4. JS-Syntax ----------
$SyntaxFiles = $AllJs + @("sw.js", "server.mjs", "netlify/functions/ai.mjs", "tools/build-dist.mjs")
$node = $null
if (-not $NoNode) { $node = Get-Command node -ErrorAction SilentlyContinue }
if ($node) {
  foreach ($f in $SyntaxFiles) {
    $out = & $node.Source --check (P $f) 2>&1
    if ($LASTEXITCODE -ne 0) { $Errors.Add("Syntaxfehler (node --check) in ${f}: $(($out | Select-Object -First 3) -join ' ')") }
  }
  $Notes.Add("JS-Syntax mit node --check geprueft ($($SyntaxFiles.Count) Dateien)")
} else {
  # Ohne Node: Klammern, Zeichenketten, Vorlagen und Kommentare lexikalisch pruefen
  foreach ($f in $SyntaxFiles) {
    $Src = Read-T $f
    $cb = 0; $rb = 0; $sq = 0; $state = 0  # 0 Code, 1 //, 2 /* */, 3 '', 4 "", 5 ``, 6 Regex
    $rxClass = $false; $tpl = New-Object System.Collections.Generic.Stack[int]; $prev = [char]'('
    $word = ""
    for ($i = 0; $i -lt $Src.Length; $i++) {
      $c = $Src[$i]; $n = if ($i + 1 -lt $Src.Length) { $Src[$i + 1] } else { [char]0 }
      switch ($state) {
        1 { if ($c -eq "`n") { $state = 0 }; continue }
        2 { if ($c -eq '*' -and $n -eq '/') { $state = 0; $i++ }; continue }
        3 { if ($c -eq '\') { $i++ } elseif ($c -eq "'") { $state = 0; $prev = 'x' } elseif ($c -eq "`n") { $Errors.Add("Offene Zeichenkette in $f"); $state = 0 }; continue }
        4 { if ($c -eq '\') { $i++ } elseif ($c -eq '"') { $state = 0; $prev = 'x' } elseif ($c -eq "`n") { $Errors.Add("Offene Zeichenkette in $f"); $state = 0 }; continue }
        6 { if ($c -eq '\') { $i++ } elseif ($c -eq '[') { $rxClass = $true } elseif ($c -eq ']') { $rxClass = $false } elseif ($c -eq '/' -and -not $rxClass) { $state = 0; $prev = 'x' }; continue }
        5 {
          if ($c -eq '\') { $i++; continue }
          if ($c -eq '`') { $state = 0; $prev = 'x'; continue }
          if ($c -eq '$' -and $n -eq '{') { $tpl.Push($cb); $cb++; $state = 0; $prev = '{'; $i++ }
          continue
        }
      }
      if ($c -eq '/' -and $n -eq '/') { $state = 1; $i++; continue }
      if ($c -eq '/' -and $n -eq '*') { $state = 2; $i++; continue }
      if ($c -eq "'") { $state = 3; continue }
      if ($c -eq '"') { $state = 4; continue }
      if ($c -eq '`') { $state = 5; continue }
      if ($c -eq '/' -and ("=(,:;!&|?+-*{}[~^%<>".IndexOf($prev) -ge 0 -or @('return', 'typeof', 'case', 'in', 'of', 'else', 'void', 'throw') -contains $word)) { $state = 6; $rxClass = $false; continue }
      if ([char]::IsLetterOrDigit($c) -or $c -eq '_' -or $c -eq '$') { $word += $c } elseif (-not [char]::IsWhiteSpace($c)) { $word = "" }
      if (-not [char]::IsWhiteSpace($c)) { $prev = $c }
      if ($c -eq '{') { $cb++ }
      elseif ($c -eq '}') { $cb--; if ($tpl.Count -gt 0 -and $tpl.Peek() -eq $cb) { [void]$tpl.Pop(); $state = 5 } }
      elseif ($c -eq '(') { $rb++ } elseif ($c -eq ')') { $rb-- }
      elseif ($c -eq '[') { $sq++ } elseif ($c -eq ']') { $sq-- }
    }
    if ($cb -ne 0 -or $rb -ne 0 -or $sq -ne 0 -or ($state -ne 0 -and $state -ne 1)) { $Errors.Add("Klammern/Zeichenketten unausgeglichen in ${f}: {}=$cb ()=$rb []=$sq Zustand=$state") }
  }
  $Notes.Add("Node nicht gefunden: JS lexikalisch geprueft ($($SyntaxFiles.Count) Dateien)")
}

# ---------- 5. Symbole und DOM-IDs ----------
$IconsCode = Read-T "js/icons.js"
$Icons = New-Object System.Collections.Generic.HashSet[string]
foreach ($m in [regex]::Matches($IconsCode, "(?m)^\s{4}([a-zA-Z0-9_]+)\s*:\s*'")) { [void]$Icons.Add($m.Groups[1].Value) }
$AllCode = ($AllJs | ForEach-Object { Read-T $_ }) -join "`n"
foreach ($m in [regex]::Matches($AllCode, "AP\.ic\(\s*'([a-zA-Z0-9_]+)'")) { if (-not $Icons.Contains($m.Groups[1].Value)) { $Errors.Add("Unbekanntes Symbol AP.ic('$($m.Groups[1].Value)')") } }
$Ids = New-Object System.Collections.Generic.HashSet[string]
$PagesHtml = (@("download.html", "handy.html", "Online-QR-Code.html") | Where-Object { Test-Path -LiteralPath (P $_) } | ForEach-Object { Read-T $_ }) -join "`n"
foreach ($m in [regex]::Matches($IndexHtml + "`n" + $PagesHtml + "`n" + $AllCode, "\bid\s*=\s*[`"'\\]*([a-zA-Z0-9_-]+)")) { [void]$Ids.Add($m.Groups[1].Value) }
foreach ($m in [regex]::Matches($AllCode, "getElementById\(\s*'([a-zA-Z0-9_-]+)'\s*\)|AP\.\$\(\s*'#([a-zA-Z0-9_-]+)'\s*\)")) {
  $id = if ($m.Groups[1].Success) { $m.Groups[1].Value } else { $m.Groups[2].Value }
  if (-not $Ids.Contains($id)) { $Errors.Add("Fehlende DOM-ID #$id") }
}
# Service Worker: alle vorab geladenen Dateien vorhanden?
$sw = Read-T "sw.js"
foreach ($m in [regex]::Matches($sw, "'\./([^']+)'")) { if (-not (Test-Path -LiteralPath (P $m.Groups[1].Value))) { $Errors.Add("sw.js verweist auf fehlende Datei: $($m.Groups[1].Value)") } }
$Version = ([regex]::Match((Read-T "js/core.js"), "AP\.VERSION = '([^']+)'")).Groups[1].Value
if ($sw -notmatch [regex]::Escape("ap2-$Version")) { $Errors.Add("sw.js hat nicht die App-Version $Version") }

# ---------- 6. Einzeldatei ----------
$Single = P "AlpenPfad-Einzeldatei.html"
if (-not $SkipBuild) {
  try { & (P "build-singlefile.ps1") | Out-Host } catch { $Errors.Add("build-singlefile.ps1 fehlgeschlagen: $($_.Exception.Message)") }
}
if (Test-Path -LiteralPath $Single) {
  $sh = [System.IO.File]::ReadAllText($Single, [System.Text.Encoding]::UTF8)
  if ($sh.Contains($Eszett)) { $Errors.Add("Eszett in AlpenPfad-Einzeldatei.html") }
  if ($sh -notmatch [regex]::Escape("AP.VERSION = '$Version'")) { $Errors.Add("Einzeldatei hat nicht Version $Version") }
  if ([regex]::IsMatch($sh, '<script[^>]+src="(?!https)[^"]+"|<link[^>]+href="(?:css|vendor|icons)/')) { $Errors.Add("Einzeldatei hat noch lokale Verweise") }
  foreach ($js in $ActiveJs) { $first = (Read-T $js).Split("`n")[0].Trim(); if ($first.Length -gt 10 -and -not $sh.Contains($first)) { $Errors.Add("Einzeldatei: Modul fehlt ($js)") } }
} else { $Errors.Add("AlpenPfad-Einzeldatei.html fehlt") }

# ---------- 7. dist/ ----------
$Dist = P "dist"
if (Test-Path -LiteralPath $Dist) { Remove-Item -LiteralPath $Dist -Recurse -Force }
$Wanted = New-Object System.Collections.Generic.List[string]
foreach ($f in @($List.rootFiles) + @($List.css) + @($List.vendor) + $AllJs) { $Wanted.Add($f) }
foreach ($f in $List.optionalRootFiles) { if (Test-Path -LiteralPath (P $f)) { $Wanted.Add($f) } }
foreach ($f in Get-ChildItem -LiteralPath (P "data") -Filter "*.json" -File) { if ($List.dataExclude -notcontains $f.Name) { $Wanted.Add("data/" + $f.Name) } }
foreach ($d in $List.dirs) { foreach ($f in Get-ChildItem -LiteralPath (P $d) -File) { $Wanted.Add("$d/" + $f.Name) } }
$DistBytes = 0
foreach ($f in $Wanted) {
  $src = P $f
  if (-not (Test-Path -LiteralPath $src)) { $Errors.Add("Fuer dist/ fehlt: $f"); continue }
  $dst = Join-Path $Dist ($f.Replace('/', [System.IO.Path]::DirectorySeparatorChar))
  $dd = Split-Path -Parent $dst
  if (-not (Test-Path -LiteralPath $dd)) { New-Item -ItemType Directory -Path $dd -Force | Out-Null }
  Copy-Item -LiteralPath $src -Destination $dst -Force
  $DistBytes += (Get-Item -LiteralPath $src).Length
}
[System.IO.File]::WriteAllText((Join-Path $Dist ".nojekyll"), "", $Enc)
$Notes.Add("dist/ gebaut: $($Wanted.Count) Dateien, $([math]::Round($DistBytes / 1MB, 1)) MB")

# ---------- 8. Cloud-ZIP ----------
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$ZipPath = P "AlpenPfad-Cloud-Upload.zip"
if (Test-Path -LiteralPath $ZipPath) { Remove-Item -LiteralPath $ZipPath -Force }
$ZipExtra = @("netlify.toml", "package.json", "netlify/functions/ai.mjs", "tools/build-dist.mjs", "tools/dist-list.json", "README.md")
$zip = [System.IO.Compression.ZipFile]::Open($ZipPath, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($f in Get-ChildItem -LiteralPath $Dist -Recurse -File -Force) {
    $rel = "dist/" + $f.FullName.Substring($Dist.Length).TrimStart('\', '/').Replace('\', '/')
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal)
  }
  foreach ($f in $ZipExtra) {
    if (-not (Test-Path -LiteralPath (P $f))) { $Errors.Add("Fuer das ZIP fehlt: $f"); continue }
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (P $f), $f, [System.IO.Compression.CompressionLevel]::Optimal)
  }
} finally { $zip.Dispose() }

# ZIP-Inhalt pruefen
$zr = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
try {
  $names = @($zr.Entries | ForEach-Object { $_.FullName })
  foreach ($e in $names) {
    if ($e -match '\.(ps1|bat|cmd|exe|zip|log)$' -or $e -match '(^|/)\.tools/' -or $e -match '(^|/)node_modules/') { $Errors.Add("Verbotene Datei im ZIP: $e") }
    foreach ($l in $List.legacy) { if ($e -eq "dist/$l") { $Errors.Add("Altlast im ZIP: $e") } }
    if ($e -match '^dist/js/' -and $AllJs -notcontains $e.Substring(5)) { $Errors.Add("Unbenutzte JS-Datei im ZIP: $e") }
  }
  foreach ($must in @("dist/index.html", "dist/sw.js", "dist/css/app.css", "dist/vendor/maplibre-gl.js", "dist/data/tours.json", "netlify/functions/ai.mjs", "netlify.toml")) { if ($names -notcontains $must) { $Errors.Add("Im ZIP fehlt: $must") } }
  $singles = @($names | Where-Object { $_ -like "*AlpenPfad-Einzeldatei.html" -or $_ -like "*AlpenPfad-Handy-App.html" })
  if ($singles.Count -gt 0) { $Errors.Add("Einzeldatei gehoert nicht ins Cloud-ZIP (6 MB Duplikat): $($singles -join ', ')") }
  $Notes.Add("Cloud-ZIP: $($names.Count) Dateien, $([math]::Round((Get-Item -LiteralPath $ZipPath).Length / 1MB, 1)) MB")
} finally { $zr.Dispose() }

# ---------- Ergebnis ----------
Write-Host ""
foreach ($n in $Notes) { Write-Host " - $n" }
Write-Host " - Version: $Version, Symbole: $($Icons.Count)"
if ($Errors.Count -eq 0) {
  Write-Host ""
  Write-Host "  ALLES OK: 0 Fehler" -ForegroundColor Green
  exit 0
} else {
  Write-Host ""
  Write-Host "  $($Errors.Count) Fehler:" -ForegroundColor Red
  foreach ($e in $Errors) { Write-Host "   - $e" -ForegroundColor Red }
  exit 1
}
