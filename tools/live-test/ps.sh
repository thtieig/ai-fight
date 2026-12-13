#!/bin/bash
# run Windows PowerShell via WSL interop loader (binfmt registration is missing)
exec /init /mnt/c/WINDOWS/System32/WindowsPowerShell/v1.0/powershell.exe -NoProfile -ExecutionPolicy Bypass "$@"
