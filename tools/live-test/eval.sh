#!/bin/bash
# Evaluate a JS file (or - for stdin) in the first tab whose URL contains <match>: eval.sh <match> <file|->
HERE="$(cd "$(dirname "$0")" && pwd)"
TMP=$(mktemp --suffix=.js -p "${TMPDIR:-/tmp}"); if [ "$2" = - ]; then cat > "$TMP"; else cp "$2" "$TMP"; fi
"$HERE/ps.sh" -File "$(wslpath -w "$HERE/cdp.ps1")" -Match "$1" -JsFile "$(wslpath -w "$TMP")" | python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); r=d.get("result",{}); v=r.get("result",{}).get("value"); print(v if v is not None else json.dumps(d)[:2000])'
rm -f "$TMP"
