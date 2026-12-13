#!/bin/bash
# Start/stop the debate Brave with remote debugging for live tests. TESTING ONLY:
# while the port is open any local program can control the logged-in browser.
HERE="$(cd "$(dirname "$0")" && pwd)"
PS="$HERE/ps.sh"; CDP="$(wslpath -w "$HERE/cdp.ps1")"
BRAVE='C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe'
WIN_USER="${AIF_WIN_USER:-$USER}" # your Windows user name, if it differs from the WSL one
case "$1" in
  start)
    # The extension is NOT passed with --load-extension: Brave drops a command-line-loaded extension from the
    # profile when it next starts without the flag, which removed the user's own unpacked copy (2026-12-11).
    # The profile already has it loaded unpacked (README, one-time setup).
    ARGS="'--user-data-dir=C:\\Users\\${WIN_USER}\\BraveAIFight','--remote-debugging-port=9333','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling'"
    ARGS="$ARGS,'--new-window','${2:-https://gemini.google.com/app}'"
    "$PS" -Command "Start-Process -FilePath '$BRAVE' -ArgumentList $ARGS; Start-Sleep 6; try { (Invoke-RestMethod http://127.0.0.1:9333/json/version).Browser } catch { 'NOT REACHABLE' }"
    ;;
  stop)
    "$PS" -File "$CDP" -Browser -Method Browser.close >/dev/null 2>&1; echo stopped ;;
  open) # open a URL in a NEW window: open <url>
    "$PS" -File "$CDP" -Browser -Method Target.createTarget -ParamsJson "{\"url\":\"$2\",\"newWindow\":true}" ;;
  *) echo "usage: $0 start [url] | stop | open <url>"; exit 1 ;;
esac
