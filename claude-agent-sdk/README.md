# Claude Agent SDK in a Browz profile

Give an agent built on the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) a
browser of its own: a Browz profile with its own cookies and storage (and proxy, if you give it
one), plus a consistent fingerprint, driven through the Browz MCP tools. The agent gets the five
page tools and nothing else: no shell, no file edits, no other profiles. The script opens the
browser before the agent runs and closes it afterwards, whatever the model does.

## What it does

`index.mjs`:

1. connects to the Browz MCP server (`browz-mcp`, inside the Browz app) over stdio with the MCP
   TypeScript SDK and opens a Browz session with `browz_session_open`. By default it is ephemeral: a
   fresh profile that is wiped when the session closes. With `BROWZ_IDENTITY=<name>` it is
   persistent: the same profile, with its cookies and proxy, every time that identity comes back;
2. runs the agent with `query()` from `@anthropic-ai/claude-agent-sdk`: the same server under
   `mcpServers.browz`, `tools: []` (no built-in tools), `allowedTools` with the five page tools by
   the names the SDK gives MCP tools (`mcp__browz__browz_navigate`, `mcp__browz__browz_snapshot`,
   `mcp__browz__browz_act`, `mcp__browz__browz_wait`, `mcp__browz__browz_screenshot`),
   `permissionMode: 'dontAsk'` (anything not allowed is denied, nothing prompts),
   `settingSources: []` (your own Claude Code settings stay out of it) and a system prompt that names
   the profile id: open `https://example.com/` and report the title;
3. reads the title back through Browz (`browz_snapshot`, for the check) and closes the session with
   `browz_session_close` in a `finally` block.

`--check` (`npm run check`) does the Browz side without a model: the server, the session, the five
tools by their `mcp__browz__…` names, the page and the clean-up. The Agent SDK runs Claude Code's own
loop, which has no scripted stand-in for the model, so the agent itself needs a key.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- Node.js 20 or later. The SDK package brings its own Claude Code binary.
- An Anthropic API key (`ANTHROPIC_API_KEY`) for the agent. `npm run check` needs none.

The MCP server reads the app's Local API token from `~/.browz/api-token`, so there is no token to
paste. `mcpStdioCommand()` from `@browz/sdk` finds the server: `$BROWZ_MCP` if you set it (for
example `/Applications/Browz.app/Contents/Resources/browz-mcp`), else `npx -y @browz/mcp`.

## Run it

```sh
cd claude-agent-sdk
npm install
npm run check                               # the Browz side, no model: should print "ok": true
echo 'ANTHROPIC_API_KEY=...' > .env         # LLM_MODEL=<model id> to choose (default claude-haiku-5-5)
npm start                                   # the agent
BROWZ_IDENTITY=research-1 npm start         # a persistent identity, kept for the next run
```

## Expected output

```json
{"framework":"claude-agent-sdk","mode":"llm","ok":true,"profileId":"p1d7ff716b3b7e879","sessionMode":"ephemeral","tools":["mcp__browz__browz_act","mcp__browz__browz_navigate","mcp__browz__browz_screenshot","mcp__browz__browz_snapshot","mcp__browz__browz_wait"],"answer":"The exact page title is **\"Example Domain\"**.","toolsUsed":["mcp__browz__browz_navigate","mcp__browz__browz_snapshot"],"title":"Example Domain","cleanup":"cleaned","profileLeft":false}
```

`npm run check` prints the same line with `"mode":"check"` and `"answer":"not asked (check)"`.

With `BROWZ_IDENTITY=recipe-check/claude-agent-sdk`, a check run and then an agent run used the
same profile id, with `"sessionMode": "persistent"`, `"cleanup": "kept"` and `"profileLeft": true`
(kept, as it should be); we then deleted it. In that run the model also tried
`mcp__browz__browz_tabs_list`, which is not in `allowedTools`: `dontAsk` denied it, and the agent
read the title from the snapshot instead.

Run on 19 Dec 2026 against Browz 0.1.12 (the stdio server talking to a headless `browz-mcp serve`
agent, scratch data folder), with @anthropic-ai/claude-agent-sdk 0.3.353 (Claude Code 2.1.353),
@modelcontextprotocol/sdk 1.32.3 and @browz/sdk 0.3.0 on Node.js 24, with Claude Haiku 5.5 as the
model.

## Good to know

- The versions are pinned in `package.json` and `package-lock.json`.
- MCP tools reach the agent as `mcp__<server>__<tool>`; the server key here is `browz`, so a Browz
  tool `browz_navigate` is `mcp__browz__browz_navigate`. `allowedTools` takes those names, and
  `mcp__browz` alone allows every tool of the server.
- `allowedTools` only says which calls run without asking. `permissionMode: 'dontAsk'` turns every
  other call into a denial, so the agent cannot open, delete or list profiles. Put tools in
  `disallowedTools` to take them out of the model's context too.
- `alwaysLoad: true` on the server keeps its tools in the prompt from the first turn instead of
  behind tool search.
- The agent's server and the script's connection are two processes on the same Browz: a session
  opened by one is usable from the other by its profile id.
- For real limits, run the server with a local agent key instead of the owner's token
  (`browz-mcp agent-token create --data ~/.browz --name claude-agent --profiles own --sites example.com` prints it
  once; save it to a file only you can read, then run with `BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>`).
  The script passes `BROWZ_*` settings on to both connections. Browz enforces the key's scopes,
  profiles and sites, and logs its calls (`browz-mcp agent-token log --data ~/.browz`). `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell).
- `browz_session_open` takes `proxy: "pool"` or a `proxyId` to give a new identity a proxy from your
  Browz pool; a returning identity keeps its own.
- The agent never sees your passwords: sign in by hand once in a persistent identity's window and
  later runs start signed in, or use [stored-sign-in](../stored-sign-in/). A person completes
  CAPTCHAs; Browz never solves them ([human-handoff](../human-handoff/)).
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/ai-agents/claude-agent-sdk](https://gobrowz.com/integrations/ai-agents/claude-agent-sdk?ref=gh-recipes).
