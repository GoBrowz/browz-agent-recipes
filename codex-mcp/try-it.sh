#!/bin/sh
# Run the sample prompt with Codex, non-interactively. Sign in to Codex first (`codex login`) and have the
# Browz app open. --trust marks this folder as trusted, which Codex needs before it reads .codex/config.toml.
set -eu
cd "$(dirname "$0")"
codex exec --trust --skip-git-repo-check --sandbox read-only "$@" "$(cat prompt.txt)" </dev/null
