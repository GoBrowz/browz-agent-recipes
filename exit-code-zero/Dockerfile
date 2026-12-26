# The six clients, Playwright MCP and Chromium, to measure the table in the README again (see clients.mjs).
FROM node:24-trixie-slim
RUN apt-get update -q && apt-get install -yq --no-install-recommends ca-certificates chromium curl git libdbus-1-3 libgomp1 libxcb1 procps && rm -rf /var/lib/apt/lists/*
RUN npm install -g --no-audit --no-fund @anthropic-ai/claude-code@2.1.358 @openai/codex@0.180.0 @google/gemini-cli@0.74.1 \
  openclaw@2026.12.21 @opencode/cli@2.6.7 @playwright/mcp@0.0.88
RUN curl -fsSL "https://github.com/block/goose/releases/download/v1.64.0/goose-$(uname -m)-unknown-linux-gnu.tar.gz" | tar xz -C /usr/local/bin
COPY browser-check.mjs clients.mjs test.mjs /guide/
USER node
WORKDIR /guide
CMD ["node", "clients.mjs"]
