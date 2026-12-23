# Mastra in a Browz profile

Give a [Mastra](https://mastra.ai) agent a browser of its own: a Browz profile with its own cookies
and storage (and proxy, if you give it one), plus a consistent fingerprint, driven through the Browz
MCP tools with Mastra's own `MCPClient` from `@mastra/mcp`. The script opens the browser before the
agent runs and closes it afterwards, whatever the model does.

## What it does

`index.mjs`:

1. starts the Browz MCP server (`browz-mcp`, inside the Browz app) over stdio with `MCPClient`
   (`servers: { browz: { command, args } }`, a two-minute `timeout`). One client, so one server
   process, for the whole run; `disconnect()` stops it at the end;
2. takes the tools from `listToolsets()`, which keeps their own names (`listTools()` would add a
   `browz_` prefix), and opens a Browz session with `browz_session_open` (the tool's `execute`, from
   the script). By default it is ephemeral: a fresh profile that is wiped when the session closes.
   With `BROWZ_IDENTITY=<name>` it is persistent: the same profile, with its cookies and proxy, every
   time that identity comes back;
3. runs a Mastra `Agent` with five page tools: `browz_navigate`, `browz_snapshot`, `browz_act`,
   `browz_wait` and `browz_screenshot`, `maxSteps: 8`, and instructions that name the profile id:
   open `https://example.com/` and report the title. The agent has no tool that creates, deletes or
   lists profiles;
4. reads the title back through Browz (`browz_snapshot`, for the check) and closes the session with
   `browz_session_close` in a `finally` block.

`--no-llm` (`npm run check`) swaps the model for the AI SDK's `MockLanguageModelV4` (from `ai/test`;
Mastra runs AI SDK model objects as they are) with a scripted function. It asks for the same tool
calls a model would (navigate, then snapshot) and answers with the title it read. The agent's tool
loop, the MCP tools and the browser are all real; only the model's choices are scripted. It checks
the wiring without an API key.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- Node.js 22.13 or later (what `@mastra/core` requires).
- An Anthropic API key for the model, which Mastra names `anthropic/<model>`. `npm run check` needs
  none.

The MCP server reads the app's Local API token from `~/.browz/api-token`, so there is no token to
paste. `mcpStdioCommand()` from `@browz/sdk` finds the server: `$BROWZ_MCP` if you set it (for
example `/Applications/Browz.app/Contents/Resources/browz-mcp`), else `npx -y @browz/mcp`.

## Run it

```sh
cd mastra
npm install
npm run check                               # the wiring, no model: should print "ok": true
echo 'ANTHROPIC_API_KEY=...' > .env         # LLM_MODEL=<model id> to choose the model
npm start                                   # the agent with the model
BROWZ_IDENTITY=research-1 npm start         # a persistent identity, kept for the next run
```

## Expected output

```json
{"framework":"mastra","mode":"no-llm","ok":true,"profileId":"pdd86437e2f617196","sessionMode":"ephemeral","tools":["browz_act","browz_navigate","browz_screenshot","browz_snapshot","browz_wait"],"answer":"The page title is Example Domain.","title":"Example Domain","cleanup":"cleaned","profileLeft":false}
```

With `BROWZ_IDENTITY=recipe-check/mastra`, two runs in a row used the same profile id, with
`"sessionMode": "persistent"`, `"cleanup": "kept"` and `"profileLeft": true` (kept, as it should be);
we then deleted it.

Run with `--no-llm` on 19 Dec 2026 against Browz 0.1.12 (the stdio server talking to a headless
`browz-mcp serve` agent, scratch data folder), with @mastra/core 1.91.0, @mastra/mcp 2.13.2 and
@browz/sdk 0.3.0 on Node.js 24. The run with a model uses the same code and was not run for this
release.

## Good to know

- The versions are pinned in `package.json` and `package-lock.json`. `ai` is a dev dependency, only
  for the scripted stand-in.
- `listTools()` names every tool `<server>_<tool>`, so every Browz tool would get a second `browz_` prefix;
  `listToolsets()` keeps the names as Browz gives them, which is why the recipe uses it.
- Set an `id` on `MCPClient` when a process creates more than one client with the same
  configuration.
- Give the agent only the tools it needs. Keeping the session tools with the script means the agent
  cannot open a second browser or delete a profile, and the browser is closed even when the model
  stops early. `requireToolApproval` on the server config asks a person before tools run.
- For real limits, run the server with a local agent key instead of the owner's token
  (`browz-mcp agent-token create --data ~/.browz --name mastra --profiles own --sites example.com` prints it once;
  save it to a file only you can read, then run with `BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>`). The
  script passes `BROWZ_*` settings on to the server. Browz enforces the key's scopes, profiles and
  sites, and logs its calls (`browz-mcp agent-token log --data ~/.browz`). `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell).
- `browz_session_open` takes `proxy: "pool"` or a `proxyId` to give a new identity a proxy from your
  Browz pool; a returning identity keeps its own.
- The agent never sees your passwords: sign in by hand once in a persistent identity's window and
  later runs start signed in. A person completes CAPTCHAs; Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/ai-agents/mastra](https://gobrowz.com/integrations/ai-agents/mastra?ref=gh-recipes).
