# AlpenPfad Schweiz 3D - Oeffentlicher HTTPS-App-Download-Tunnel (ohne Account / ohne WLAN-Sperre)
# Laedt bei Bedarf das offizielle Cloudflare-Tunnel-Tool (cloudflared.exe) herunter, startet den lokalen
# App-Server und erzeugt sofort eine oeffentliche https://...-Download-Adresse + QR-Code fuer jedes Handy (4G/5G/WLAN)!

param(
  [int]$Port = 8085,
  [switch]$NoBrowser = $false
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ToolsDir = Join-Path $Root ".tools"
if (-not (Test-Path $ToolsDir)) { New-Item -ItemType Directory -Path $ToolsDir | Out-Null }

$CloudflaredExe = Join-Path $ToolsDir "cloudflared.exe"
if (-not (Test-Path $CloudflaredExe)) {
  Write-Host "Lade offizielles Cloudflare HTTPS-Tunnel-Modul herunter (einmalig)..." -ForegroundColor Cyan
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $DownloadUrl = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
  Invoke-WebRequest -Uri $DownloadUrl -OutFile $CloudflaredExe -UseBasicParsing
}

# Starte lokalen AlpenPfad-Server im Hintergrund
$ServerProc = Start-Process powershell -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$Root\start-server.ps1`" -Port $Port -NoBrowser" -PassThru -WindowStyle Hidden
Start-Sleep -Milliseconds 900

$TunnelLog = Join-Path $ToolsDir "tunnel.log"
$TunnelErr = Join-Path $ToolsDir "tunnel.err.log"
if (Test-Path $TunnelLog) { Remove-Item $TunnelLog -Force }
if (Test-Path $TunnelErr) { Remove-Item $TunnelErr -Force }

Write-Host "Erzeuge oeffentlichen HTTPS-Download-Link (funktioniert ueber 4G/5G & jedes WLAN)..." -ForegroundColor Cyan
$TunnelProc = Start-Process -FilePath $CloudflaredExe -ArgumentList "tunnel --url http://127.0.0.1:$Port --no-autoupdate" -RedirectStandardOutput $TunnelLog -RedirectStandardError $TunnelErr -PassThru -WindowStyle Hidden

$PublicUrl = $null
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  $Combined = ""
  if (Test-Path $TunnelErr) { $Combined += (Get-Content $TunnelErr -Raw -ErrorAction SilentlyContinue) }
  if (Test-Path $TunnelLog) { $Combined += (Get-Content $TunnelLog -Raw -ErrorAction SilentlyContinue) }
  if ($Combined -match "(https://[a-z0-9\-]+\.trycloudflare\.com)") {
    $PublicUrl = $Matches[1]
    break
  }
}

if (-not $PublicUrl) {
  Stop-Process -Id $TunnelProc.Id -Force -ErrorAction SilentlyContinue
  Stop-Process -Id $ServerProc.Id -Force -ErrorAction SilentlyContinue
  throw "HTTPS-Tunnel konnte nicht aufgebaut werden."
}

$DownloadPageUrl = "$PublicUrl/download.html"
[System.IO.File]::WriteAllText((Join-Path $ToolsDir "latest-public-url.txt"), $DownloadPageUrl, [System.Text.Encoding]::UTF8)

# Baue lokale QR-Code-Uebersichtsseite fuer den oeffentlichen HTTPS-Link
$QrHtml = @"
<!DOCTYPE html>
<html lang="de-CH">
<head>
  <meta charset="utf-8"/>
  <title>AlpenPfad Schweiz – Öffentlicher Handy-Download-Link</title>
  <style>
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; font-family:'Segoe UI',system-ui,sans-serif; background:#0D1914; color:#F1F7F4; padding:24px; }
    .box { max-width:540px; width:100%; background:#15251E; border:1px solid rgba(148,190,170,0.22); border-radius:26px; padding:32px; text-align:center; box-shadow:0 24px 60px rgba(0,0,0,0.55); }
    .qr { width:240px; height:240px; margin:18px auto; background:#FFF; padding:14px; border-radius:18px; }
    .qr svg { width:100%; height:100%; display:block; }
    a.url { display:inline-block; color:#34D399; font-family:Consolas,monospace; font-size:15px; font-weight:700; background:rgba(16,185,129,0.14); border:1px solid rgba(52,211,153,0.4); padding:10px 16px; border-radius:12px; word-break:break-all; text-decoration:none; margin:8px 0 14px; }
    p { color:#9CB4A8; font-size:14px; line-height:1.55; }
  </style>
</head>
<body>
  <div class="box">
    <div style="color:#34D399;font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;">Öffentlicher HTTPS-App-Download aktiv</div>
    <h1 style="margin:6px 0 8px;font-size:24px;">Jetzt mit Android-Handy scannen</h1>
    <p>Dieser Link geht über echtes <strong>HTTPS im Internet</strong> – er funktioniert sofort über <strong>4G / 5G Mobilfunk und jedes WLAN</strong>!</p>
    <div class="qr" id="qr"></div>
    <a class="url" href="$DownloadPageUrl" target="_blank" rel="noopener">$DownloadPageUrl</a>
    <p style="font-size:12.5px;">Auf dem Handy öffnet sich direkt die AlpenPfad-Downloadseite mit dem grünen Knopf <strong>«App jetzt installieren»</strong>.</p>
  </div>
  <script src="https://unpkg.com/qrcode-generator@1.4.4/qrcode.js"></script>
  <script>
    if (window.qrcode) {
      var q = window.qrcode(0, 'M');
      q.addData('$DownloadPageUrl');
      q.make();
      document.getElementById('qr').innerHTML = q.createSvgTag({ cellSize: 6, margin: 1, scalable: true });
    }
  </script>
</body>
</html>
"@

$LiveQrFile = Join-Path $Root "Online-QR-Code.html"
[System.IO.File]::WriteAllText($LiveQrFile, $QrHtml, [System.Text.Encoding]::UTF8)

Write-Host ""
Write-Host "  ======================================================================" -ForegroundColor Green
Write-Host "   OEFFENTLICHER HTTPS-DOWNLOAD-LINK FUER DEIN ANDROID-HANDY BEREIT!" -ForegroundColor Green
Write-Host "  ======================================================================" -ForegroundColor Green
Write-Host ""
Write-Host "   Download-Seite:  $DownloadPageUrl" -ForegroundColor Yellow
Write-Host "   Direkt zur App:  $PublicUrl" -ForegroundColor Cyan
Write-Host ""

if (-not $NoBrowser) {
  try { Start-Process $LiveQrFile | Out-Null } catch {}
}

Write-Host "   Tunnel laeuft. Druecke Strg+C zum Beenden." -ForegroundColor Gray
try {
  Wait-Process -Id $TunnelProc.Id
} finally {
  Stop-Process -Id $TunnelProc.Id -Force -ErrorAction SilentlyContinue
  Stop-Process -Id $ServerProc.Id -Force -ErrorAction SilentlyContinue
}
