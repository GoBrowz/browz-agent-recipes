# OpenAI Agents SDK + local Browz MCP (stdio)

An agent built with the [OpenAI Agents SDK](https://openai.github.io/openai-agents-python/mcp/)
works in a browser of its own: a Browz profile with its own cookies and storage (and proxy, if you
give it one), plus a consistent fingerprint, driven through the Browz MCP server on the same
computer with the SDK's `MCPServerStdio`. The script opens the browser before the agent runs and
closes it afterwards, whatever the model does. For an agent in the cloud, see
[openai-agents-hosted-mcp](../openai-agents-hosted-mcp/).

## What it does

`main.py`:

1. starts the Browz MCP server (`browz-mcp`, inside the Browz app) over stdio with `MCPServerStdio`.
   The `async with` block keeps one connection open for the whole run and stops the server at the end;
2. opens a Browz session with `browz_session_open` (`call_tool`, from the script). By default it is
   ephemeral: a fresh profile that is wiped when the session closes. With `BROWZ_IDENTITY=<name>` it
   is persistent: the same profile, with its cookies and proxy, every time that identity comes back;
3. runs an `Agent` with five page tools, kept by the server's static tool filter
   (`create_static_tool_filter`): `browz_navigate`, `browz_snapshot`, `browz_act`, `browz_wait` and
   `browz_screenshot`, and instructions that name the profile id: open `https://example.com/` and
   report the title. The agent has no tool that creates, deletes or lists profiles;
4. reads the title back through Browz (`browz_snapshot`, for the check) and closes the session with
   `browz_session_close` in a `finally` block.

`--no-llm` swaps the model for a small scripted `Model` subclass. It asks for the same tool calls a
model would (navigate, then snapshot) and answers with the title it read. The `Runner`'s loop, the
MCP server and tools and the browser are all real; only the model's choices are scripted. It checks
the wiring without an API key (tracing is switched off for that run, as there is no key to send
traces with).

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)), or a headless
  `browz-mcp serve` on the same computer (then set `BROWZ_DATA` to its data folder).
- [uv](https://docs.astral.sh/uv/) (Python 3.11 to 3.13).
- `OPENAI_API_KEY` for the model. `--no-llm` needs none.

The MCP server reads the app's Local API token from `~/.browz/api-token`, so there is no token to
paste. `browz-mcp==0.1.4` from PyPI (imported as `browz`) finds the server: `$BROWZ_MCP` if you set
it (for example `/Applications/Browz.app/Contents/Resources/browz-mcp`), else `npx -y @browz/mcp`.

## Run it

```sh
cd openai-agents-local-mcp
uv sync
uv run main.py --no-llm                     # the wiring, no model: should print "ok": true
echo 'OPENAI_API_KEY=...' > .env            # LLM_MODEL=<model id> to choose (default gpt-5.4-mini)
uv run main.py                              # the agent with the model
BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity, kept for the next run
```

## Expected output

```json
{"framework": "openai-agents", "mode": "no-llm", "ok": true, "profileId": "p3557f7e6bf1fe112", "sessionMode": "ephemeral", "tools": ["browz_act", "browz_navigate", "browz_screenshot", "browz_snapshot", "browz_wait"], "answer": "The page title is Example Domain.", "title": "Example Domain", "cleanup": "cleaned", "profileLeft": false}
```

With `BROWZ_IDENTITY=recipe-check/openai-agents`, two runs in a row used the same profile id, with
`"sessionMode": "persistent"`, `"cleanup": "kept"` and `"profileLeft": true` (kept, as it should be);
we then deleted it. With a local agent key limited to `example.com` (`BROWZ_LOCAL_AGENT_TOKEN_FILE`),
the same run passed, and with `BROWZ_TEST_URL=https://example.org/` Browz refused the page (the key's
log shows `refused … (off_list)`), so the agent found no title and the run failed, as it should; the
session was still closed and wiped.

Run with `--no-llm` on 10 Dec 2026 against Browz 0.1.12 (the stdio server talking to a headless
`browz-mcp serve` agent, scratch data folder), with openai-agents 0.27.0 (mcp 2.3.0), browz-mcp 0.1.4
and Python 3.12. The run with a model uses the same agent and tools and was not run for this release.

## Good to know

- The versions are pinned in `pyproject.toml` and `uv.lock`.
- `mcp_servers=[browz]` with no filter gives the agent every Browz tool; the static filter narrows it.
  The filter applies to the agent only: the script still calls `browz_session_open` and
  `browz_session_close` itself on the same connection.
- `client_session_timeout_seconds=120` gives a slow page time to load; the SDK's default is 5
  seconds, which opening a profile can exceed.
- The Browz Python package also has `browz.agents.openai_agents_mcp_server()`, which builds an
  `MCPServerStdio` (or, with `remote=True`, the hosted server's `MCPServerStreamableHttp`) with a
  60-second timeout and a cached tool list; pass `tool_filter=` to it for the same narrowing.
- Give the agent only the tools it needs. Keeping the session tools with the script means the agent
  cannot open a second browser or delete a profile, and the browser is closed even when the model
  stops early.
- For real limits, run the server with a local agent key instead of the owner's token
  (`browz-mcp agent-token create --data ~/.browz --name openai-agents --profiles own --sites example.com` prints it
  once; save it to a file only you can read, then run with `BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>`).
  The script passes `BROWZ_*` settings on to the server. Browz enforces the key's scopes, profiles and
  sites, and logs its calls (`browz-mcp agent-token log --data ~/.browz`). `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell).
- `browz_session_open` takes `proxy: "pool"` or a `proxyId` to give a new identity a proxy from your
  Browz pool; a returning identity keeps its own.
- The agent never sees your passwords: sign in by hand once in a persistent identity's window and
  later runs start signed in. A person completes CAPTCHAs; Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/ai-agents/openai-agents](https://gobrowz.com/integrations/ai-agents/openai-agents?ref=gh-recipes).
