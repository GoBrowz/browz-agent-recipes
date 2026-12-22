#!/bin/sh
# Run the sample prompt with OpenCode, non-interactively. opencode.json in this folder adds the Browz
# server and allows only its tools. The Browz app must be open.
#   ./try-it.sh                          your default OpenCode model
#   ./try-it.sh -m <provider>/<model>    another one (`opencode models` lists them)
set -eu
cd "$(dirname "$0")"
opencode run "$@" "$(cat prompt.txt)" </dev/null
