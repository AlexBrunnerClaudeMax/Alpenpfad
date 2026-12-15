# AlpenPfad Schweiz - baut AlpenPfad-Einzeldatei.html (eine einzige HTML-Datei, laeuft per Doppelklick ohne Server).
# Aufbau wie index.html: css/app.css, vendor/maplibre-gl.css + .js, alle aktiven js/*.js in der Ladereihenfolge
# von index.html, data/*.json ueber einen fetch-Shim (window.__AP_FILES), js/tilework.js als Blob-Worker
# (window.__AP_TW) und vendor/anthropic.js nur als Text, der erst bei Bedarf geladen wird (window.__AP_SDK).
#
# Aufruf:  powershell -NoProfile -ExecutionPolicy Bypass -File build-singlefile.ps1 [-OutDir <Ordner>] [-NoSdk] [-HandyCopy]

param(
  [string]$OutDir = "",
  [switch]$NoSdk,
  [switch]$HandyCopy
)

$ErrorActionPreference = "Stop"
$Root = [System.IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path))
if (-not $OutDir) { $OutDir = $Root }
$Utf8 = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Web

function Read-Text([string]$Rel) {
  $p = Join-Path $Root $Rel
  if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { throw "Datei fehlt: $Rel" }
  return [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8)
}
function Get-B64([string]$Rel) { return [Convert]::ToBase64String([System.IO.File]::ReadAllBytes((Join-Path $Root $Rel))) }
# JS-Zeichenkette; < > & ' werden als < usw. kodiert, darum kann nichts das <script> vorzeitig beenden
function ConvertTo-JsString([string]$s) { return [System.Web.HttpUtility]::JavaScriptStringEncode($s, $true) }
# Quelltext, der direkt in <script> steht
function Protect-Script([string]$s) { return $s.Replace('</script', '<\/script').Replace('</SCRIPT', '<\/SCRIPT').Replace('<!--', '<\!--') }

$html = Read-Text "index.html"
$core = Read-Text "js/core.js"
$m = [regex]::Match($core, "AP\.VERSION = '([^']+)'")
$Version = if ($m.Success) { $m.Groups[1].Value } else { "?" }

# 1) Daten: alle data/*.json (ausser Altlasten) eingebettet
$files = New-Object System.Text.StringBuilder
[void]$files.Append('{')
$firstFile = $true
Get-ChildItem -LiteralPath (Join-Path $Root "data") -Filter "*.json" | Sort-Object Name | ForEach-Object {
  if ($_.Name -eq "atlas.json") { return }
  if (-not $firstFile) { [void]$files.Append(',') }
  $firstFile = $false
  [void]$files.Append((ConvertTo-JsString ("data/" + $_.Name)))
  [void]$files.Append(':')
  [void]$files.Append((ConvertTo-JsString ([System.IO.File]::ReadAllText($_.FullName, [System.Text.Encoding]::UTF8))))
}
[void]$files.Append('}')

$shim = @"
<script>
window.__AP_SINGLE_FILE__ = true;
(function () {
  var F = window.__AP_FILES = $($files.ToString());
  var of = window.fetch.bind(window);
  var ready = new Promise(function (r) { if (document.readyState !== 'loading') r(); else document.addEventListener('DOMContentLoaded', function () { setTimeout(r, 0); }); });
  window.fetch = function (u, i) {
    var k = typeof u === 'string' ? u : (u && u.url) || '';
    k = k.replace(/^\.\//, '');
    // erst nach dem Laden aller Skripte antworten (wie bei einem Server)
    if (Object.prototype.hasOwnProperty.call(F, k)) return ready.then(function () { return new Response(F[k], { status: 200, headers: { 'content-type': 'application/json' } }); });
    return of(u, i);
  };
})();
</script>
"@

# 2) Kopf: Manifest weg (geht ohne Server nicht), Icons und CSS direkt eingebettet
$html = [regex]::Replace($html, '\s*<link rel="manifest"[^>]*>', '')
$html = $html.Replace('href="icons/icon.svg"', 'href="data:image/svg+xml;base64,' + (Get-B64 "icons/icon.svg") + '"')
$html = $html.Replace('href="icons/apple-touch-icon.png"', 'href="data:image/png;base64,' + (Get-B64 "icons/apple-touch-icon.png") + '"')
foreach ($css in @("vendor/maplibre-gl.css", "css/app.css")) {
  $tag = '<link rel="stylesheet" href="' + $css + '" />'
  if (-not $html.Contains($tag)) { throw "Stylesheet nicht gefunden in index.html: $css" }
  $html = $html.Replace($tag, "<style>`n" + (Read-Text $css).Replace('</style', '<\/style') + "`n</style>")
}

# 3) Skripte in der Reihenfolge von index.html
$tw = Read-Text "js/tilework.js"
$sdkPath = Join-Path $Root "vendor/anthropic.js"
$sdk = if (-not $NoSdk -and (Test-Path -LiteralPath $sdkPath)) { Read-Text "vendor/anthropic.js" } else { "" }
$pre = $shim + "`n<script>window.__AP_TW = " + (ConvertTo-JsString $tw) + ";"
if ($sdk) { $pre += "window.__AP_SDK = " + (ConvertTo-JsString $sdk) + ";" }
$pre += "</script>`n"

$rx = [regex]'<script defer src="((?:vendor|js)/[^"]+\.js)"></script>'
$matches2 = $rx.Matches($html)
if ($matches2.Count -lt 20) { throw "Zu wenige Skripte in index.html gefunden ($($matches2.Count))" }
$sb = New-Object System.Text.StringBuilder
$pos = 0
$n = 0
foreach ($mm in $matches2) {
  [void]$sb.Append($html.Substring($pos, $mm.Index - $pos))
  if ($n -eq 0) { [void]$sb.Append($pre) }
  [void]$sb.Append("<script>`n" + (Protect-Script (Read-Text $mm.Groups[1].Value)) + "`n</script>")
  $pos = $mm.Index + $mm.Length
  $n++
}
[void]$sb.Append($html.Substring($pos))
$out = $sb.ToString()

# 4) Pruefen: keine lokalen Verweise mehr
$left = [regex]::Matches($out, '<script[^>]+src="(?!https)[^"]+"|<link[^>]+href="(?:css|vendor|icons)/[^"]+"')
if ($left.Count -gt 0) { throw "Noch lokale Verweise: $($left[0].Value)" }
if ($out.Contains([string][char]0x00DF)) { throw "Unerlaubtes Zeichen (Eszett) in der Einzeldatei" }

if (-not (Test-Path -LiteralPath $OutDir)) { New-Item -ItemType Directory -Path $OutDir | Out-Null }
$names = @("AlpenPfad-Einzeldatei.html")
if ($HandyCopy) { $names += "AlpenPfad-Handy-App.html" }
foreach ($name in $names) {
  $target = Join-Path $OutDir $name
  [System.IO.File]::WriteAllText($target, $out, $Utf8)
  $kb = [math]::Round((Get-Item -LiteralPath $target).Length / 1KB)
  Write-Host "$name gebaut: Version $Version, $n Skripte, $kb KB" -ForegroundColor Green
}
