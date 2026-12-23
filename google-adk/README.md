# Google ADK in a Browz profile

Give a [Google Agent Development Kit](https://google.github.io/adk-docs/) agent a browser of its
own: a Browz profile with its own cookies and storage (and proxy, if you give it one), plus a
consistent fingerprint, driven through the Browz MCP tools with ADK's own `McpToolset`. The script
opens the browser before the agent runs and closes it afterwards, whatever the model does.

## What it does

`main.py`:

1. starts the Browz MCP server (`browz-mcp`, inside the Browz app) over stdio with the MCP Python SDK
   and opens a Browz session with `browz_session_open`. By default it is ephemeral: a fresh profile that
   is wiped when the session closes. With `BROWZ_IDENTITY=<name>` it is persistent: the same profile,
   with its cookies and proxy, every time that identity comes back;
2. runs an ADK `LlmAgent` with an `McpToolset` whose `tool_filter` keeps five page tools:
   `browz_navigate`, `browz_snapshot`, `browz_act`, `browz_wait` and `browz_screenshot`, and an
   instruction that names the profile id: open `https://example.com/` and report the title. The agent has
   no tool that creates, deletes or lists profiles;
3. reads the title back through Browz (`browz_snapshot`, for the check) and closes the session with
   `browz_session_close` in a `finally` block.

`--no-llm` swaps Gemini for a small `BaseLlm` subclass with a script. It asks for the same tool calls a
model would (navigate, then snapshot) and answers with the title it read. ADK's `Runner`, the MCP tools
and the browser are all real; only the model's choices are scripted. It checks the wiring without an API
key.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- [uv](https://docs.astral.sh/uv/) (Python 3.11 or later).
- A Gemini API key (`GOOGLE_API_KEY`) for the model. `--no-llm` needs none.

The MCP server reads the app's Local API token from `~/.browz/api-token`, so there is no token to
paste. `browz-mcp==0.1.4` from PyPI (imported as `browz`) finds the server: `$BROWZ_MCP` if you set
it (for example `/Applications/Browz.app/Contents/Resources/browz-mcp`), else `npx -y @browz/mcp`.

## Run it

```sh
cd google-adk
uv sync
uv run main.py --no-llm                     # the wiring, no model: should print "ok": true
echo 'GOOGLE_API_KEY=...' > .env            # LLM_MODEL=<model id> to choose (default gemini-3.5-flash)
uv run main.py                              # the agent with the model
BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity, kept for the next run
```

## Expected output

```json
{"framework": "google-adk", "mode": "no-llm", "ok": true, "profileId": "p5dd169effe1901e0", "sessionMode": "ephemeral", "tools": ["browz_act", "browz_navigate", "browz_screenshot", "browz_snapshot", "browz_wait"], "answer": "The page title is Example Domain.", "title": "Example Domain", "cleanup": "cleaned", "profileLeft": false}
```

With `BROWZ_IDENTITY=recipe-check/google-adk`, two runs in a row used the same profile id, with
`"sessionMode": "persistent"`, `"cleanup": "kept"` and `"profileLeft": true` (kept, as it should be);
we then deleted it.

Run with `--no-llm` on 23 Dec 2026 against Browz 0.1.12 (headless agent, scratch data folder), with
google-adk 2.17.1, mcp 2.4.0 and browz-mcp 0.1.4 on Python 3.14. The run with a model uses the same agent
and tools and was not run for this release.

## Good to know

- The versions are pinned in `pyproject.toml` and `uv.lock`. MCP support is an extra in ADK 2:
  `google-adk[mcp]`.
- `StdioConnectionParams(timeout=120)` matters: the default is 5 seconds, less than a first `npx` start
  or a slow page can take.
- The script's connection and the toolset's are two server processes on the same Browz. A session belongs
  to Browz, not to the connection, so the profile one of them opened works from the other by its id.
- In an `adk web` or `adk run` project, put the `McpToolset` in the agent's `tools` and add
  `browz_session_open` and `browz_session_close` to `tool_filter`, so that the agent opens and closes its
  own session.
- For real limits, run the server with a local agent key instead of the owner's token
  (`browz-mcp agent-token create --data ~/.browz --name google-adk --profiles own --sites example.com` prints it once;
  save it to a file only you can read, then run with `BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>`). The script
  passes `BROWZ_*` settings on to the server. Browz enforces the key's scopes, profiles and sites, and
  logs its calls (`browz-mcp agent-token log --data ~/.browz`). `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell).
- `browz_session_open` takes `proxy: "pool"` or a `proxyId` to give a new identity a proxy from your
  Browz pool; a returning identity keeps its own.
- The agent never sees your passwords: sign in by hand once in a persistent identity's window and later
  runs start signed in. A person completes CAPTCHAs; Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/ai-agents/google-adk](https://gobrowz.com/integrations/ai-agents/google-adk?ref=gh-recipes).
