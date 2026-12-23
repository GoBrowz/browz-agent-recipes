# LlamaIndex in a Browz profile

Give a [LlamaIndex](https://developers.llamaindex.ai/python/framework/) agent a browser of its own:
a Browz profile with its own cookies and storage (and proxy, if you give it one), plus a consistent
fingerprint, driven through the Browz MCP tools with LlamaIndex's own MCP support
(`llama-index-tools-mcp`). The script opens the browser before the agent runs and closes it
afterwards, whatever the model does.

## What it does

`main.py`:

1. connects LlamaIndex's `BasicMCPClient` to the Browz MCP server over Streamable HTTP:
   `browz-mcp serve` (headless, no desktop needed) or `browz-mcp --http` next to the open Browz app,
   at `BROWZ_MCP_URL` (default `http://127.0.0.1:50334/mcp`), with the server's bearer token read
   from a file;
2. opens a Browz session with `browz_session_open` (from the script). By default it is ephemeral: a
   fresh profile that is wiped when the session closes. With `BROWZ_IDENTITY=<name>` it is
   persistent: the same profile, with its cookies and proxy, every time that identity comes back;
3. builds the agent's tools with `McpToolSpec`: `allowed_tools` keeps five page tools
   (`browz_navigate`, `browz_snapshot`, `browz_act`, `browz_wait` and `browz_screenshot`), and
   `global_partial_params={"id": <profile id>}` fills in the profile id on every call and removes it
   from the tools' schemas, so the model never sees or passes it. A `FunctionAgent` then opens
   `https://example.com/` and reports the title. The agent has no tool that creates, deletes or lists
   profiles;
4. reads the title back through Browz (`browz_snapshot`, for the check) and closes the session with
   `browz_session_close` in a `finally` block.

`--no-llm` swaps the model for LlamaIndex's `MockFunctionCallingLLM` with a scripted response
function. It asks for the same tool calls a model would (navigate, then snapshot) and answers with the
title it read. The `FunctionAgent`'s loop, the MCP tools and the browser are all real; only the
model's choices are scripted. It checks the wiring without an API key.

## Prerequisites

- Browz ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)) and its MCP server running over HTTP, one of:
  - headless: `BROWZ_MCP_TOKEN_FILE=~/.browz-mcp-token /Applications/Browz.app/Contents/Resources/browz-mcp serve`
    (make the token first: `umask 077; openssl rand -hex 32 > ~/.browz-mcp-token`; Linux and Docker
    in the [headless-scheduled](../headless-scheduled/) recipe);
  - next to the open app: `npx -y @browz/mcp --http` (its token is `~/.browz/mcp-http-token`, which
    the script finds by itself).
- [uv](https://docs.astral.sh/uv/) (Python 3.11 to 3.13).
- An Anthropic or OpenAI API key for the model. `--no-llm` needs none.

## Run it

```sh
cd llamaindex
uv sync
export BROWZ_MCP_TOKEN_FILE=~/.browz-mcp-token   # not needed for `--http` next to the app
uv run main.py --no-llm                     # the wiring, no model: should print "ok": true
echo 'ANTHROPIC_API_KEY=...' > .env         # or OPENAI_API_KEY; LLM_MODEL=<model id> to choose
uv run main.py                              # the agent with the model
BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity, kept for the next run
```

`BROWZ_MCP_URL` points it at another port, for example `serve --port 50991`.

## Expected output

```json
{"framework": "llamaindex", "mode": "no-llm", "ok": true, "profileId": "p5c3e5b04299eaa52", "sessionMode": "ephemeral", "tools": ["browz_act", "browz_navigate", "browz_screenshot", "browz_snapshot", "browz_wait"], "answer": "The page title is Example Domain.", "title": "Example Domain", "cleanup": "cleaned", "profileLeft": false}
```

With `BROWZ_IDENTITY=recipe-check/llamaindex`, two runs in a row used the same profile id, with
`"sessionMode": "persistent"`, `"cleanup": "kept"` and `"profileLeft": true` (kept, as it should be);
we then deleted it. With a local agent key limited to `example.com` as the bearer
(`BROWZ_LOCAL_AGENT_TOKEN_FILE`), the same run passed, and with `BROWZ_TEST_URL=https://example.org/`
Browz refused the page (the key's log shows `refused … (off_list)`), so the agent found no title and
the run failed, as it should; the session was still closed and wiped.

Run with `--no-llm` on 10 Dec 2026 against Browz 0.1.12's `browz-mcp serve` (headless, scratch data
folder) with llama-index-core 0.14.26, llama-index-tools-mcp 0.7.0 (mcp 2.3.0) and Python 3.12. The run
with a model uses the same agent and tools and was not run for this release.

## Good to know

- The versions are pinned in `pyproject.toml` and `uv.lock`.
- `BasicMCPClient` opens a short MCP connection for each call rather than one for the whole run. That
  is fine with Browz: a session belongs to Browz, not to the connection, so the profile stays open
  between calls until `browz_session_close`. It also means a session the script forgets to close
  stays open; the `finally` block is what closes it. `browz_session_list` shows any that are left.
- The same code works over stdio, `BasicMCPClient("npx", args=["-y", "@browz/mcp"])` with the app
  open, but each call then starts a new server process; over HTTP the server is started once.
- `allowed_tools` plus partial parameters is the smallest useful surface: the model can only work in
  the one profile the script opened, and cannot open a second browser or delete a profile.
- `global_partial_params` applies to every tool you allow. All five page tools take `id`; if you add a
  tool that does not, take the parameter off for it with
  `partial_params_by_tool={"<tool>": {"id": None}}`.
- For real limits, give the agent a local agent key instead of the server's token
  (`browz-mcp agent-token create --data ~/.browz --name llamaindex --profiles own --sites example.com` prints it once,
  add `--data <folder>` for a `serve` data folder; save it to a file only you can read, then run with
  `BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>`). Browz enforces the key's scopes, profiles and sites, and
  logs its calls (`browz-mcp agent-token log --data ~/.browz`). `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell).
- `serve` listens on loopback. To reach it from another machine, put a TLS reverse proxy in front;
  never serve plain HTTP beyond the machine.
- `browz_session_open` takes `proxy: "pool"` or a `proxyId` to give a new identity a proxy from your
  Browz pool; a returning identity keeps its own.
- The agent never sees your passwords: sign in by hand once in a persistent identity's window and
  later runs start signed in. A person completes CAPTCHAs; Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/ai-agents/llamaindex](https://gobrowz.com/integrations/ai-agents/llamaindex?ref=gh-recipes).
