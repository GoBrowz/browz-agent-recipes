# Pydantic AI in a Browz profile

Give a [Pydantic AI](https://pydantic.dev/docs/ai/) agent a browser of its own: a Browz profile with
its own cookies and storage (and proxy, if you give it one), plus a consistent fingerprint, driven
through the Browz MCP tools with Pydantic AI's own `MCPToolset`. The script opens the browser before
the agent runs and closes it afterwards, whatever the model does.

## What it does

`main.py`:

1. starts the Browz MCP server (`browz-mcp`, inside the Browz app) over stdio with
   `pydantic_ai.mcp.MCPToolset` and a `StdioTransport`. The `async with` block keeps one connection
   open for the whole run and stops the server at the end;
2. opens a Browz session with `browz_session_open` (`direct_call_tool`, from the script). By default
   it is ephemeral: a fresh profile that is wiped when the session closes. With
   `BROWZ_IDENTITY=<name>` it is persistent: the same profile, with its cookies and proxy, every time
   that identity comes back;
3. runs a Pydantic AI `Agent` with five page tools, kept by `MCPToolset.filtered()`:
   `browz_navigate`, `browz_snapshot`, `browz_act`, `browz_wait` and `browz_screenshot`, and
   instructions that name the profile id: open `https://example.com/` and report the title. The answer
   is typed (`output_type=Page`, a Pydantic model with the title). The agent has no tool that creates,
   deletes or lists profiles;
4. reads the title back through Browz (`browz_snapshot`, for the check) and closes the session with
   `browz_session_close` in a `finally` block.

`--no-llm` swaps the model for Pydantic AI's `FunctionModel` with a scripted function. It asks for
the same tool calls a model would (navigate, then snapshot) and returns the typed answer with the
title it read. The agent's run loop, the MCP tools and the browser are all real; only the model's
choices are scripted. It checks the wiring without an API key.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- [uv](https://docs.astral.sh/uv/) (Python 3.11 to 3.13).
- An Anthropic or OpenAI API key for the model. `--no-llm` needs none.

The MCP server reads the app's Local API token from `~/.browz/api-token`, so there is no token to
paste. `browz-mcp==0.1.4` from PyPI (imported as `browz`) finds the server: `$BROWZ_MCP` if you set
it (for example `/Applications/Browz.app/Contents/Resources/browz-mcp`), else `npx -y @browz/mcp`.

## Run it

```sh
cd pydantic-ai
uv sync
uv run main.py --no-llm                     # the wiring, no model: should print "ok": true
echo 'ANTHROPIC_API_KEY=...' > .env         # or OPENAI_API_KEY; LLM_MODEL=<model id> to choose
uv run main.py                              # the agent with the model
BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity, kept for the next run
```

## Expected output

```json
{"framework": "pydantic-ai", "mode": "no-llm", "ok": true, "profileId": "pab6e581be0b15b05", "sessionMode": "ephemeral", "answer": "The page title is Example Domain.", "title": "Example Domain", "cleanup": "cleaned", "profileLeft": false}
```

Pydantic AI may print a banner on stderr first; `PYDANTIC_AI_NO_BANNER=1` turns it off.

With `BROWZ_IDENTITY=recipe-check/pydantic-ai`, two runs in a row used the same profile id, with
`"sessionMode": "persistent"`, `"cleanup": "kept"` and `"profileLeft": true` (kept, as it should be);
we then deleted it. With a local agent key limited to `example.com` (`BROWZ_LOCAL_AGENT_TOKEN_FILE`),
the same run passed, and with `BROWZ_TEST_URL=https://example.org/` Browz refused the page (the key's
log shows `refused … (off_list)`), so the agent found no title and the run failed, as it should; the
session was still closed and wiped.

Run with `--no-llm` on 9 Dec 2026 against Browz 0.1.12 (headless agent, scratch data folder), with
pydantic-ai-slim 2.80.0 (fastmcp-slim 4.2.5, mcp 2.3.0) and browz-mcp 0.1.4. The run with a model uses
the same agent and tools and was not run for this release.

## Good to know

- The versions are pinned in `pyproject.toml` and `uv.lock`.
- Browz sends structured content with its tool results, and Pydantic AI hands that to the agent (and
  to `direct_call_tool`) as a dict: a snapshot comes back as `{"title": …, "snapshot": …}`. The
  script reads either form.
- `toolsets=[toolset]` with `async with agent:` gives the agent every Browz tool and one connection
  for the run; `filtered()` narrows it, and `prefixed("web")` renames the tools when the agent has
  other MCP servers too. The explicit `async with` on the toolset used here lets the script open and
  close the session around the agent with the same server connection.
- Give the agent only the tools it needs. Keeping the session tools with the script means the agent
  cannot open a second browser or delete a profile, and the browser is closed even when the model
  stops early.
- `init_timeout=60` and `read_timeout=120` give the server time to start the first time (when `npx`
  may download the launcher) and a slow page time to load.
- For real limits, run the server with a local agent key instead of the owner's token
  (`browz-mcp agent-token create --data ~/.browz --name pydantic-ai --profiles own --sites example.com` prints it
  once; save it to a file only you can read, then run with `BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>`).
  The script passes `BROWZ_*` settings on to the server. Browz enforces the key's scopes, profiles and
  sites, and logs its calls (`browz-mcp agent-token log --data ~/.browz`). `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell).
- `browz_session_open` takes `proxy: "pool"` or a `proxyId` to give a new identity a proxy from your
  Browz pool; a returning identity keeps its own.
- The agent never sees your passwords: sign in by hand once in a persistent identity's window and
  later runs start signed in. A person completes CAPTCHAs; Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/ai-agents/pydantic-ai](https://gobrowz.com/integrations/ai-agents/pydantic-ai?ref=gh-recipes).
