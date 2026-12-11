# Accept a JavaScript dialog (e.g. "Leave site?") on the first tab whose URL contains -Match.
param([string]$Match = 'control.html', [int]$Port = 9333)
$t = (Invoke-RestMethod "http://127.0.0.1:$Port/json") | Where-Object { $_.type -eq 'page' -and $_.url -like "*$Match*" } | Select-Object -First 1
$ws = New-Object System.Net.WebSockets.ClientWebSocket; $cts = New-Object Threading.CancellationTokenSource 20000; $ct = $cts.Token  # bounded: never hang
$ws.ConnectAsync([Uri]$t.webSocketDebuggerUrl, $ct).Wait()
function Send($id, $method, $params) { $b = [Text.Encoding]::UTF8.GetBytes((@{ id = $id; method = $method; params = $params } | ConvertTo-Json -Compress)); $ws.SendAsync([ArraySegment[byte]]$b, 'Text', $true, $ct).Wait() }
Send 1 'Page.enable' @{}
Start-Sleep -Milliseconds 500
Send 2 'Page.handleJavaScriptDialog' @{ accept = $true }
$buf = New-Object byte[] 65536
for ($i = 0; $i -lt 10; $i++) { $r = $ws.ReceiveAsync([ArraySegment[byte]]$buf, $ct).Result; $s = [Text.Encoding]::UTF8.GetString($buf, 0, $r.Count); if ($s -match '"id":2') { $s; break } }
$ws.Dispose(); $cts.Dispose()
