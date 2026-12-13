#!/bin/bash
# Copy the extension to the Windows folder Brave loads it from. Then click "reload" on the extension.
set -e
SRC="$(cd "$(dirname "$0")/.." && pwd)/extension/"
WIN_USER="${AIF_WIN_USER:-$USER}" # your Windows user name, if it differs from the WSL one
DEST="/mnt/c/Users/$WIN_USER/ai-fight/extension/"
mkdir -p "$DEST"
rsync -a --delete "$SRC" "$DEST"
echo "Synced to C:\\Users\\$WIN_USER\\ai-fight\\extension"
