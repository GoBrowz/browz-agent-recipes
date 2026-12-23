# Vercel AI SDK in a Browz profile

Give an [AI SDK](https://ai-sdk.dev) agent a browser of its own: a Browz profile with its own
cookies and storage (and proxy, if you give it one), plus a consistent fingerprint, driven through
the Browz MCP tools with the AI SDK's own MCP client, `createMCPClient` from `@ai-sdk/mcp`. The
script opens the browser before `generateText` runs and closes it afterwards, whatever the model
does.

## What it does

`index.mjs`:

1. starts the Browz MCP server (`browz-mcp`, inside the Browz app) over stdio with
   `createMCPClient` and the AI SDK's `StdioMCPTransport` (`@ai-sdk/mcp/mcp-stdio`). One client, so
   one server process, for the whole run; `close()` stops it at the end;
2. opens a Browz session with `browz_session_open` (`client.callTool`, from the script). By default
   it is ephemeral: a fresh profile that is wiped when the session closes. With
   `BROWZ_IDENTITY=<name>` it is persistent: the same profile, with its cookies and proxy, every time
   that identity comes back;
3. runs `generateText` with five page tools picked from `client.tools()`: `browz_navigate`,
   `browz_snapshot`, `browz_act`, `browz_wait` and `browz_screenshot`, `stopWhen: isStepCount(8)`,
   and a system prompt that names the profile id: open `https://example.com/` and report the title.
   The model has no tool that creates, deletes or lists profiles;
4. reads the title back through Browz (`browz_snapshot`, for the check) and closes the session with
   `browz_session_close` in a `finally` block.

`--no-llm` (`npm run check`) swaps the model for the AI SDK's own `MockLanguageModelV4` (from
`ai/test`) with a scripted function. It asks for the same tool calls a model would (navigate, then
snapshot) and answers with the title it read. `generateText`'s tool loop, the MCP tools and the
browser are all real; only the model's choices are scripted. It checks the wiring without an API key.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- Node.js 20 or later.
- An Anthropic API key for the model (`@ai-sdk/anthropic`). `npm run check` needs none.

The MCP server reads the app's Local API token from `~/.browz/api-token`, so there is no token to
paste. `mcpStdioCommand()` from `@browz/sdk` finds the server: `$BROWZ_MCP` if you set it (for
example `/Applications/Browz.app/Contents/Resources/browz-mcp`), else `npx -y @browz/mcp`.

## Run it

```sh
cd vercel-ai-sdk
npm install
npm run check                               # the wiring, no model: should print "ok": true
echo 'ANTHROPIC_API_KEY=...' > .env         # LLM_MODEL=<model id> to choose the model
npm start                                   # the agent with the model
BROWZ_IDENTITY=research-1 npm start         # a persistent identity, kept for the next run
```

## Expected output

```json
{"framework":"vercel-ai-sdk","mode":"no-llm","ok":true,"profileId":"p14af7a49252c05a0","sessionMode":"ephemeral","tools":["browz_act","browz_navigate","browz_screenshot","browz_snapshot","browz_wait"],"answer":"The page title is Example Domain.","title":"Example Domain","cleanup":"cleaned","profileLeft":false}
```

With `BROWZ_IDENTITY=recipe-check/vercel-ai-sdk`, two runs in a row used the same profile id, with
`"sessionMode": "persistent"`, `"cleanup": "kept"` and `"profileLeft": true` (kept, as it should be);
we then deleted it.

Run with `--no-llm` on 19 Dec 2026 against Browz 0.1.12 (the stdio server talking to a headless
`browz-mcp serve` agent, scratch data folder), with ai 7.1.15, @ai-sdk/mcp 2.0.119 and
@browz/sdk 0.3.0 on Node.js 24. The run with a model uses the same code and was not run for this
release.

## Good to know

- The versions are pinned in `package.json` and `package-lock.json`.
- `client.tools()` returns a plain object keyed by tool name, so keeping only some tools is
  `Object.fromEntries(names.map((n) => [n, all[n]]))`. Passing `schemas` to `tools()` does the same
  with typed inputs.
- Stdio needs a long-running Node.js process on the computer with Browz, such as a script, a worker
  or a local server. A serverless function cannot start it; from there, use the hosted server
  (`https://mcp.gobrowz.com/mcp`, `transport: { type: 'http', url, headers }`) with an agent token.
- `streamText` takes the same `tools`. Close the client only once the stream has finished.
- Give the model only the tools it needs. Keeping the session tools with the script means the model
  cannot open a second browser or delete a profile, and the browser is closed even when the model
  stops early.
- For real limits, run the server with a local agent key instead of the owner's token
  (`browz-mcp agent-token create --data ~/.browz --name ai-sdk --profiles own --sites example.com` prints it once;
  save it to a file only you can read, then run with `BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>`). The
  script passes `BROWZ_*` settings on to the server. Browz enforces the key's scopes, profiles and
  sites, and logs its calls (`browz-mcp agent-token log --data ~/.browz`). `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell).
- `browz_session_open` takes `proxy: "pool"` or a `proxyId` to give a new identity a proxy from your
  Browz pool; a returning identity keeps its own.
- The agent never sees your passwords: sign in by hand once in a persistent identity's window and
  later runs start signed in. A person completes CAPTCHAs; Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/ai-agents/vercel-ai-sdk](https://gobrowz.com/integrations/ai-agents/vercel-ai-sdk?ref=gh-recipes).
