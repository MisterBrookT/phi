#!/bin/sh
# The Mac's model gateway: CLIProxyAPI on 127.0.0.1:8318, with awake.py, so the Mac stays awake while a request runs.
# The program, its config and its keys are in ~/.cliproxy (0700), never in this repo.
set -e
D="$HOME/.cliproxy"
python3 "$(dirname "$0")/awake.py" 8318 &
W=$!
trap 'kill $W 2>/dev/null' EXIT INT TERM
"$D/bin/cli-proxy-api" -config "$D/config.yaml"
