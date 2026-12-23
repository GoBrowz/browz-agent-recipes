#!/bin/sh
# Run prompt.txt with Claude Code under the rules in rules.md, unattended, with five Browz tools and nothing else.
# Exit codes: 0 done, 3 not signed in, 1 anything else. The Browz app and the demo site must be running.
set -eu
cd "$(dirname "$0")"
t=mcp__browz__browz_
answer=$(claude -p "$(cat prompt.txt)" --append-system-prompt "$(cat rules.md)" \
  --mcp-config .mcp.json --strict-mcp-config --tools "" \
  --allowedTools "${t}session_open,${t}navigate,${t}wait,${t}snapshot,${t}session_close")
printf '%s\n' "$answer"
if printf '%s\n' "$answer" | grep -q '^STOPPED: not signed in'; then
  echo 'A person needs to run: node agent.mjs sign-in' >&2
  exit 3
fi
printf '%s\n' "$answer" | grep -q '^OK:'
