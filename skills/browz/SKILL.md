---
name: browz
description: Browse the web through Browz, an anti-detect browser for people and AI agents, with one isolated browser profile (own proxy, cookies and storage, plus a consistent fingerprint) per task. Use when a task needs a real browser that stays separate from other tasks or accounts, when the user mentions Browz, or when driving Browz profiles over its MCP server (local or hosted at https://mcp.gobrowz.com/mcp) or attaching Playwright, Puppeteer or Selenium over CDP.
license: MIT
---

# Browz: one isolated browser per task

[Browz](https://gobrowz.com) runs on the user's computer (macOS, Windows, Linux). Each profile is a
separate browser with its own proxy, cookies and storage, plus a consistent fingerprint. Agents
drive the same profiles through MCP, a local REST API, a CLI, SDKs or CDP. The Browz app must be
installed and open ([gobrowz.com/download](https://gobrowz.com/download)); local use needs no
account.

## Connect

- **Local MCP (stdio), preferred:** `npx -y @browz/mcp` (or `uvx browz-mcp`). For Claude Code:
  `claude mcp add --scope user browz -- npx -y @browz/mcp`; for Codex: `codex mcp add browz -- npx -y @browz/mcp`. It reads the app's own credentials, so there is no
  token to paste.
- **Hosted MCP (free public beta), for cloud agents:** `https://mcp.gobrowz.com/mcp` (Streamable
  HTTP, OAuth 2.1 or a Browz agent token as a bearer token). It relays to the user's computer, which
  must have Browz open with Settings › Account › Remote control on.
- **CDP:** create and start a profile through the Local API (`http://127.0.0.1:50333`,
  `POST /api/v1/profile/create`, `POST /api/v1/browser/start`, bearer token from
  `~/.browz/api-token`; let the script read the file, and never print the token or copy it into the
  chat), then attach to the returned `cdpEndpoint`. Attach, never launch: use
  `chromium.connectOverCDP()` and the existing context (`browser.contexts()[0]`), or
  `puppeteer.connect()`. Disconnect at the end; do not close the browser.

## Work loop (MCP)

1. **One task, one session.** Start with `browz_session_open` (`task` says what you are doing;
   keep `mode: "ephemeral"` unless the task names a returning identity). Never reuse another task's
   session. Pass `"proxy": "pool"` or a `proxyId` when the task needs its own exit.
2. Pass the returned `profileId` as `id` to the page tools: `browz_navigate`, then `browz_snapshot`
   (an accessibility tree with refs such as `e12`), then `browz_act` on those refs. Take a new
   snapshot after every navigation. Use `browz_screenshot` only to check layout or images.
3. **A person handles sign-ins, codes and CAPTCHAs.** If a snapshot says `NEEDS A PERSON`, call
   `browz_request_human` with a short reason and wait. For a sign-in the user stored in Browz, use
   `browz_credential_list` and `browz_credential_fill`; Browz types it and the agent never sees it.
   Never type a password or code yourself, and never try to solve a CAPTCHA.
4. End with `browz_session_close` (it wipes an ephemeral profile). Close sessions you are done with;
   the plan limits how many run at once.

## Rules

- Use Browz only where each site's terms and the law allow, and within
  [gobrowz.com/acceptable-use](https://gobrowz.com/acceptable-use). If a page says automated access
  is not allowed, stop and tell the user.
- Prefer a local agent key with only the profiles, sites and scopes the task needs over the owner's
  token (`npx -y @browz/mcp agent-token create --data ~/.browz --name "<task>" --profiles own --sites <site>`).

## Recipes and reference

Complete, runnable examples in this repository:
[claude-code-mcp](../../claude-code-mcp/), [codex-mcp](../../codex-mcp/),
[opencode-mcp](../../opencode-mcp/), [cursor-mcp](../../cursor-mcp/),
[openai-agents-hosted-mcp](../../openai-agents-hosted-mcp/), [playwright-cdp](../../playwright-cdp/),
[puppeteer-cdp](../../puppeteer-cdp/), [typescript-sdk-proxy](../../typescript-sdk-proxy/),
[python-rest-api](../../python-rest-api/), [human-handoff](../../human-handoff/),
[stored-sign-in](../../stored-sign-in/), [headless-scheduled](../../headless-scheduled/).

Reference: [agent guide](https://gobrowz.com/docs/ai-agents),
[MCP tools](https://gobrowz.com/mcp/tools.json),
[Local API (OpenAPI 3.1)](https://gobrowz.com/openapi/local-api.json),
[llms.txt](https://gobrowz.com/llms.txt).
