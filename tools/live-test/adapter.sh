#!/bin/bash
# Run one adapter op in the live page: adapter.sh <chatgpt|gemini> <op> [jsonArgs]
HERE="$(cd "$(dirname "$0")" && pwd)"; EXT="$HERE/../../extension/adapters"
SITE=$1; OP=$2; ARGS=${3:-'{}'}
case $SITE in chatgpt) MATCH=${AIF_MATCH:-chatgpt.com};; gemini) MATCH=gemini.google.com;; *) echo "site?"; exit 1;; esac
TMP=$(mktemp --suffix=.js -p "${TMPDIR:-/tmp}")
{ cat "$EXT/common.js" "$EXT/$SITE.js"; echo; echo "(async () => { try { return JSON.stringify(await AIF_SITE['$OP']($ARGS)); } catch (e) { return JSON.stringify({thrown: e && (e.code || e.message || String(e)), message: e && e.message}); } })()"; } > "$TMP"
"$HERE/ps.sh" -File "$(wslpath -w "$HERE/cdp.ps1")" -Match "$MATCH" -JsFile "$(wslpath -w "$TMP")" | python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); r=d.get("result",{}); v=r.get("result",{}).get("value"); print(v if v is not None else json.dumps(d)[:2000])'
rm -f "$TMP"
