param([string]$JsFile = '', [string]$Match = 'gemini.google.com', [int]$Port = 9333,
      [string]$Method = 'Runtime.evaluate', [string]$ParamsJson = '{}', [switch]$Browser, [int]$TimeoutSec = 180)
$ErrorActionPreference = 'Stop'
# Every wait is bounded: a stuck call must never leave PowerShell spinning (it once burned CPU for 3 hours).
if ($Browser) {
  $wsUrl = (Invoke-RestMethod "http://127.0.0.1:$Port/json/version").webSocketDebuggerUrl
} else {
  $targets = Invoke-RestMethod "http://127.0.0.1:$Port/json"
  $t = $targets | Where-Object { $_.type -eq 'page' -and $_.url -like "*$Match*" } | Select-Object -First 1
  if (-not $t) { Write-Output ('NO_TARGET: ' + (($targets | ForEach-Object { $_.type + ' ' + $_.url }) -join ' | ')); exit 1 }
  $wsUrl = $t.webSocketDebuggerUrl
}
$ws = New-Object System.Net.WebSockets.ClientWebSocket
$cts = New-Object Threading.CancellationTokenSource ($TimeoutSec * 1000)
$ct = $cts.Token
try {
$ws.ConnectAsync([Uri]$wsUrl, $ct).Wait()
if ($JsFile) {
  $expr = [IO.File]::ReadAllText($JsFile)
  $params = @{ expression = $expr; awaitPromise = $true; returnByValue = $true; userGesture = $true }
} else { $params = $ParamsJson | ConvertFrom-Json }
$msg = @{ id = 1; method = $Method; params = $params } | ConvertTo-Json -Depth 20 -Compress
$bytes = [Text.Encoding]::UTF8.GetBytes($msg)
$ws.SendAsync([ArraySegment[byte]]$bytes, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).Wait()
$buf = New-Object byte[] 65536
while ($ws.State -eq 'Open') {
  $ms = New-Object IO.MemoryStream
  do {
    $r = $ws.ReceiveAsync([ArraySegment[byte]]$buf, $ct).Result
    if ($r.MessageType -eq 'Close') { Write-Output 'CLOSED: the page closed the connection'; exit 3 }
    $ms.Write($buf, 0, $r.Count)
  } while (-not $r.EndOfMessage)
  $s = [Text.Encoding]::UTF8.GetString($ms.ToArray())
  if ($s -match '"id":1[,}]') { [Console]::OutputEncoding = [Text.Encoding]::UTF8; Write-Output $s; break }
}
} catch {
  if ($cts.IsCancellationRequested) { Write-Output "TIMEOUT: no answer within $TimeoutSec s"; exit 2 }
  throw
} finally { $ws.Dispose(); $cts.Dispose() }
