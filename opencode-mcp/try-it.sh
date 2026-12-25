#!/bin/sh
# Run the sample prompt with OpenCode, non-interactively. opencode.json in this folder adds the Browz
# server and allows only its tools. The Browz app must be open.
#   ./try-it.sh                          your default OpenCode model
#   ./try-it.sh -m <provider>/<model>    another one (`opencode models` lists them)
set -eu
cd "$(dirname "$0")"
# OpenCode 2 starts the first turn after two seconds, with or without the server: wait until it has connected once.
n=0
until opencode mcp list | grep -q 'browz *connected'; do
  n=$((n + 1))
  [ "$n" -lt 60 ] || { echo "Browz did not connect. Is the app open? See: opencode mcp list" >&2; exit 1; }
  sleep 1
done
opencode run "$@" "$(cat prompt.txt)" </dev/null
