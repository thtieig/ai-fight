param([string]$State = 'minimized', [string]$Match = 'gemini')
$tid = ((Invoke-RestMethod 'http://127.0.0.1:9333/json') | Where-Object { $_.type -eq 'page' -and $_.url -like "*$Match*" } | Select-Object -First 1).id
$w = & $PSScriptRoot\cdp.ps1 -Browser -Method Browser.getWindowForTarget -ParamsJson ("{`"targetId`":`"$tid`"}") | ConvertFrom-Json
$wid = $w.result.windowId
& $PSScriptRoot\cdp.ps1 -Browser -Method Browser.setWindowBounds -ParamsJson ("{`"windowId`":$wid,`"bounds`":{`"windowState`":`"$State`"}}")
