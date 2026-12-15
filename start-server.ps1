# AlpenPfad Schweiz - lokaler Server (ohne Admin-Rechte, ohne Node/Python)
# Standard: nur dieser PC (127.0.0.1). Mit -Lan auch Handys im eigenen Heim-WLAN (0.0.0.0).
# Der Proxy /api/proxy?url=... laesst nur http(s) zu und nur die Dienste in $AllowedProxyHosts
# (gleiche Liste wie server.mjs).

param(
  [int]$Port = 8080,
  [switch]$Lan,
  [switch]$OpenHandyPage,
  [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$Root = [System.IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path)).TrimEnd('\', '/')

$AllowedProxyHosts = @(
  'brouter.de',
  'routing.openstreetmap.de',
  'aws.slf.ch',
  'api3.geo.admin.ch',
  'overpass-api.de',
  'overpass.kumi.systems',
  'transport.opendata.ch',
  'api.open-meteo.com'
)

# Nur Seiten von diesem PC oder aus dem Heimnetz duerfen per Skript zugreifen
$LocalOriginPattern = '^https?://(localhost|127\.0\.0\.1|\[::1\]|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d{1,5})?$'
# Interne Dateien nie ausliefern
$BlockedPattern = '(^|/)\.|\.(ps1|bat|cmd|exe|zip|log|mjs|toml)$|^/(node_modules|netlify|android|ios)(/|$)'

function Test-ProxyTarget([string]$Target) {
  # Gibt @{ Ok; Status; Error; Uri } zurueck
  $u = $null
  if ([string]::IsNullOrWhiteSpace($Target)) { return @{ Ok = $false; Status = 400; Error = 'Parameter url fehlt' } }
  if (-not [System.Uri]::TryCreate($Target, [System.UriKind]::Absolute, [ref]$u)) { return @{ Ok = $false; Status = 400; Error = 'Ungueltige Ziel-URL' } }
  if ($u.Scheme -ne 'http' -and $u.Scheme -ne 'https') { return @{ Ok = $false; Status = 400; Error = 'Nur http und https erlaubt' } }
  if (-not [string]::IsNullOrEmpty($u.UserInfo)) { return @{ Ok = $false; Status = 400; Error = 'Zugangsdaten in der URL sind nicht erlaubt' } }
  if ($AllowedProxyHosts -notcontains $u.Host.ToLowerInvariant()) { return @{ Ok = $false; Status = 403; Error = 'Host nicht in der Proxy-Freigabeliste' } }
  return @{ Ok = $true; Status = 200; Uri = $u }
}

function Get-LocalLanIp {
  try {
    $udp = New-Object System.Net.Sockets.UdpClient
    $udp.Connect("8.8.8.8", 80)
    $ip = ([System.Net.IPEndPoint]$udp.Client.LocalEndPoint).Address.IPAddressToString
    $udp.Close()
    if ($ip -and $ip -ne "127.0.0.1") { return $ip }
  } catch {}
  try {
    $ips = [System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) |
      Where-Object { $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and $_.IPAddressToString -notlike "127.*" -and $_.IPAddressToString -notlike "169.254.*" }
    if ($ips -and @($ips).Count -gt 0) { return @($ips)[0].IPAddressToString }
  } catch {}
  return "localhost"
}

# Nur zum Testen der Pruefregeln (ohne Server zu starten): . .\start-server.ps1 -Port 0
if ($Port -eq 0) { return }

$LanIp = if ($Lan) { Get-LocalLanIp } else { "127.0.0.1" }
$BindAddress = if ($Lan) { [System.Net.IPAddress]::Any } else { [System.Net.IPAddress]::Loopback }

$MimeTypes = @{
  ".html"        = "text/html; charset=utf-8"
  ".css"         = "text/css; charset=utf-8"
  ".js"          = "text/javascript; charset=utf-8"
  ".json"        = "application/json; charset=utf-8"
  ".webmanifest" = "application/manifest+json; charset=utf-8"
  ".svg"         = "image/svg+xml"
  ".png"         = "image/png"
  ".jpg"         = "image/jpeg"
  ".jpeg"        = "image/jpeg"
  ".ico"         = "image/x-icon"
  ".gpx"         = "application/gpx+xml; charset=utf-8"
  ".txt"         = "text/plain; charset=utf-8"
  ".xml"         = "application/xml; charset=utf-8"
  ".md"          = "text/plain; charset=utf-8"
}

# Falls der Port belegt ist, automatisch den naechsten freien nehmen
$Listener = $null
for ($tryPort = $Port; $tryPort -le ($Port + 10); $tryPort++) {
  try {
    $Listener = New-Object System.Net.Sockets.TcpListener($BindAddress, $tryPort)
    $Listener.Start()
    $Port = $tryPort
    break
  } catch {
    if ($tryPort -eq ($Port + 10)) { throw }
  }
}

$LocalUrl = "http://localhost:$Port"
$HandyUrl = "http://${LanIp}:$Port"

Write-Host ""
Write-Host "  ============================================================" -ForegroundColor Green
Write-Host "   ALPENPFAD SCHWEIZ - LOKALER SERVER AKTIV" -ForegroundColor Green
Write-Host "  ============================================================" -ForegroundColor Green
Write-Host ""
Write-Host "   Am PC oeffnen: $LocalUrl" -ForegroundColor Cyan
if ($Lan) {
  Write-Host "   Auf dem Handy im gleichen WLAN oeffnen:" -ForegroundColor Cyan
  Write-Host "   >>>  $HandyUrl  <<<" -ForegroundColor Yellow
  Write-Host "   QR-Code und Anleitung: $LocalUrl/handy.html" -ForegroundColor Gray
  Write-Host "   Falls die Windows-Firewall fragt: nur 'Private Netzwerke' zulassen." -ForegroundColor Gray
} else {
  Write-Host "   Nur dieser PC hat Zugriff. Fuer das Handy im WLAN: Handy-App-Starten.bat (Schalter -Lan)." -ForegroundColor Gray
}
Write-Host "   Druecke Strg+C zum Beenden." -ForegroundColor DarkGray
Write-Host ""

if (-not $NoBrowser) {
  try {
    if ($Lan -and $OpenHandyPage) { Start-Process "$LocalUrl/handy.html" | Out-Null }
    else { Start-Process $LocalUrl | Out-Null }
  } catch {}
}

$RamCache = @{}

function Get-CachedAsset([string]$FullPath, [string]$Ext) {
  $item = Get-Item -LiteralPath $FullPath
  $stamp = $item.LastWriteTimeUtc.Ticks
  if ($RamCache.ContainsKey($FullPath) -and $RamCache[$FullPath].Stamp -eq $stamp) {
    return $RamCache[$FullPath]
  }
  $raw = [System.IO.File]::ReadAllBytes($FullPath)
  $gz = $null
  if (@(".html", ".js", ".css", ".json", ".svg", ".webmanifest", ".gpx", ".txt", ".xml", ".md") -contains $Ext -and $raw.Length -gt 512) {
    $ms = New-Object System.IO.MemoryStream
    $gs = New-Object System.IO.Compression.GZipStream($ms, [System.IO.Compression.CompressionLevel]::Fastest, $true)
    $gs.Write($raw, 0, $raw.Length)
    $gs.Dispose()
    $gz = $ms.ToArray()
    $ms.Dispose()
  }
  $entry = [PSCustomObject]@{ Stamp = $stamp; Raw = $raw; Gzip = $gz }
  $RamCache[$FullPath] = $entry
  return $entry
}

$StatusTexts = @{ 200 = 'OK'; 204 = 'No Content'; 400 = 'Bad Request'; 403 = 'Forbidden'; 404 = 'Not Found'; 405 = 'Method Not Allowed'; 413 = 'Payload Too Large'; 500 = 'Internal Server Error'; 502 = 'Bad Gateway'; 504 = 'Gateway Timeout' }

function Send-HttpResponse {
  param(
    [System.IO.Stream]$Stream,
    [int]$StatusCode,
    [string]$ContentType,
    [byte[]]$BodyBytes,
    [hashtable]$ExtraHeaders = @{},
    [string]$Origin = "",
    [switch]$HeadOnly
  )
  if ($null -eq $BodyBytes) { $BodyBytes = [byte[]]@() }
  $text = if ($StatusTexts.ContainsKey($StatusCode)) { $StatusTexts[$StatusCode] } else { 'OK' }
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append("HTTP/1.1 $StatusCode $text`r`n")
  if ($ContentType) { [void]$sb.Append("Content-Type: $ContentType`r`n") }
  [void]$sb.Append("Content-Length: $($BodyBytes.Length)`r`n")
  [void]$sb.Append("X-Content-Type-Options: nosniff`r`n")
  if ($Origin -and $Origin -match $LocalOriginPattern) {
    [void]$sb.Append("Access-Control-Allow-Origin: $Origin`r`n")
    [void]$sb.Append("Vary: Origin`r`n")
  }
  if (-not $ExtraHeaders.ContainsKey("Cache-Control")) { [void]$sb.Append("Cache-Control: no-cache`r`n") }
  foreach ($k in $ExtraHeaders.Keys) { [void]$sb.Append("${k}: $($ExtraHeaders[$k])`r`n") }
  [void]$sb.Append("Connection: close`r`n`r`n")
  $hb = [System.Text.Encoding]::ASCII.GetBytes($sb.ToString())
  $Stream.Write($hb, 0, $hb.Length)
  if ($BodyBytes.Length -gt 0 -and -not $HeadOnly) { $Stream.Write($BodyBytes, 0, $BodyBytes.Length) }
  $Stream.Flush()
}

function Send-Json($Stream, [int]$Status, [string]$Json, [string]$Origin) {
  Send-HttpResponse -Stream $Stream -StatusCode $Status -ContentType "application/json; charset=utf-8" -BodyBytes ([System.Text.Encoding]::UTF8.GetBytes($Json)) -Origin $Origin
}

function Invoke-Proxy($Stream, [System.Uri]$Uri, [string]$Origin) {
  $req = [System.Net.HttpWebRequest]::Create($Uri)
  $req.Method = "GET"
  $req.AllowAutoRedirect = $false
  $req.Timeout = 12000
  $req.ReadWriteTimeout = 12000
  $req.UserAgent = "AlpenPfad-Schweiz/3.13 (Tourenplanung Schweiz)"
  $resp = $null
  try {
    try { $resp = $req.GetResponse() } catch [System.Net.WebException] { $resp = $_.Exception.Response; if ($null -eq $resp) { throw } }
    $code = [int]$resp.StatusCode
    if ($code -ge 300 -and $code -lt 400) { Send-Json $Stream 502 '{"error":"Weiterleitung nicht erlaubt"}' $Origin; return }
    $ms = New-Object System.IO.MemoryStream
    $rs = $resp.GetResponseStream()
    $buf = New-Object byte[] 65536
    while (($n = $rs.Read($buf, 0, $buf.Length)) -gt 0) {
      $ms.Write($buf, 0, $n)
      if ($ms.Length -gt 15MB) { Send-Json $Stream 413 '{"error":"Antwort zu gross"}' $Origin; return }
    }
    $ct = if ($resp.ContentType) { $resp.ContentType } else { "application/json; charset=utf-8" }
    $status = if ($StatusTexts.ContainsKey($code)) { $code } else { 502 }
    Send-HttpResponse -Stream $Stream -StatusCode $status -ContentType $ct -BodyBytes $ms.ToArray() -ExtraHeaders @{ "Cache-Control" = "public, max-age=300" } -Origin $Origin
  } catch {
    Send-Json $Stream 502 '{"error":"Externer Dienst nicht erreichbar"}' $Origin
  } finally {
    if ($resp) { $resp.Close() }
  }
}

try {
  while ($true) {
    $Client = $Listener.AcceptTcpClient()
    $Client.NoDelay = $true
    $Client.ReceiveTimeout = 5000
    $Client.SendTimeout = 8000
    try {
      $Stream = $Client.GetStream()
      $Reader = New-Object System.IO.StreamReader($Stream, [System.Text.Encoding]::ASCII, $false, 4096, $true)
      $RequestLine = $Reader.ReadLine()
      if ([string]::IsNullOrWhiteSpace($RequestLine)) { continue }

      $AcceptsGzip = $false
      $Origin = ""
      $hcount = 0
      while ($true) {
        $hline = $Reader.ReadLine()
        if ([string]::IsNullOrEmpty($hline)) { break }
        if (++$hcount -gt 100) { break }
        if ($hline -match "(?i)^Accept-Encoding:.*gzip") { $AcceptsGzip = $true }
        if ($hline -match "(?i)^Origin:\s*(.+)$") { $Origin = $Matches[1].Trim() }
      }

      $Parts = $RequestLine.Split(' ')
      $Method = $Parts[0].ToUpperInvariant()
      $RawUrl = if ($Parts.Length -ge 2) { $Parts[1] } else { "/" }
      $QIdx = $RawUrl.IndexOf('?')
      $PathPart = if ($QIdx -ge 0) { $RawUrl.Substring(0, $QIdx) } else { $RawUrl }
      $QueryPart = if ($QIdx -ge 0) { $RawUrl.Substring($QIdx + 1) } else { "" }
      $CleanPath = [Uri]::UnescapeDataString($PathPart)

      if ($Method -eq "OPTIONS") {
        Send-HttpResponse -Stream $Stream -StatusCode 204 -ContentType "" -BodyBytes ([byte[]]@()) -ExtraHeaders @{ "Access-Control-Allow-Methods" = "GET"; "Access-Control-Allow-Headers" = "content-type" } -Origin $Origin
        continue
      }
      if ($Method -ne "GET" -and $Method -ne "HEAD") {
        Send-Json $Stream 405 '{"error":"Nur GET"}' $Origin
        continue
      }

      if ($CleanPath -eq "/api/health") { Send-Json $Stream 200 '{"status":"ok","proxy":true}' $Origin; continue }

      if ($CleanPath -eq "/api/lan-info") {
        $CurrentIp = if ($Lan) { Get-LocalLanIp } else { "127.0.0.1" }
        $lanFlag = if ($Lan) { "true" } else { "false" }
        Send-Json $Stream 200 "{`"ip`":`"$CurrentIp`",`"port`":$Port,`"lan`":$lanFlag,`"mobileUrl`":`"http://${CurrentIp}:$Port`"}" $Origin
        continue
      }

      if ($CleanPath -eq "/api/proxy") {
        $Target = ""
        foreach ($kv in $QueryPart.Split('&')) {
          if ($kv.StartsWith("url=")) { $Target = [Uri]::UnescapeDataString($kv.Substring(4).Replace('+', ' ')) }
        }
        $chk = Test-ProxyTarget $Target
        if (-not $chk.Ok) {
          $msg = $chk.Error.Replace('"', "'")
          Send-Json $Stream $chk.Status "{`"error`":`"$msg`"}" $Origin
          continue
        }
        Invoke-Proxy $Stream $chk.Uri $Origin
        continue
      }

      if ($CleanPath -eq "/") { $CleanPath = "/index.html" }
      if ($CleanPath -match $BlockedPattern -or $CleanPath.Contains([char]0)) {
        Send-HttpResponse -Stream $Stream -StatusCode 404 -ContentType "text/plain; charset=utf-8" -BodyBytes ([System.Text.Encoding]::UTF8.GetBytes("404 Nicht gefunden")) -Origin $Origin
        continue
      }
      $Sep = [System.IO.Path]::DirectorySeparatorChar
      $RelPath = $CleanPath.TrimStart('/').Replace('/', $Sep)
      $FullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $RelPath))

      if (-not $FullPath.StartsWith($Root + $Sep, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $FullPath -PathType Leaf)) {
        Send-HttpResponse -Stream $Stream -StatusCode 404 -ContentType "text/plain; charset=utf-8" -BodyBytes ([System.Text.Encoding]::UTF8.GetBytes("404 Nicht gefunden")) -Origin $Origin
        continue
      }

      $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
      $Mime = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
      $Asset = Get-CachedAsset $FullPath $Ext
      $Extra = @{}
      $BodyToSend = $Asset.Raw
      if ($AcceptsGzip -and $null -ne $Asset.Gzip) {
        $BodyToSend = $Asset.Gzip
        $Extra["Content-Encoding"] = "gzip"
        $Extra["Vary"] = "Accept-Encoding"
      }
      if ($CleanPath -eq "/AlpenPfad-Einzeldatei.html" -and $QueryPart -match "download=1") {
        $Extra["Content-Disposition"] = 'attachment; filename="AlpenPfad-Einzeldatei.html"'
      }
      Send-HttpResponse -Stream $Stream -StatusCode 200 -ContentType $Mime -BodyBytes $BodyToSend -ExtraHeaders $Extra -Origin $Origin -HeadOnly:($Method -eq "HEAD")
    } catch {
      # Einzelne abgebrochene Verbindung tolerieren
    } finally {
      $Client.Close()
    }
  }
} finally {
  if ($Listener) { $Listener.Stop() }
}
