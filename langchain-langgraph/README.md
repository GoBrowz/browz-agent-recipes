# LangChain and LangGraph in a Browz profile

Give a [LangChain](https://docs.langchain.com/oss/python/langchain/overview) agent a browser of its
own: a Browz profile with its own cookies and storage (and proxy, if you give it one), plus a
consistent fingerprint, driven through the Browz MCP tools, inside a
[LangGraph](https://docs.langchain.com/oss/python/langgraph/overview) graph that opens the browser
before the agent runs and closes it afterwards.

## What it does

`main.py` builds a three-node LangGraph graph, `open_browser -> agent -> close_browser`:

1. **open_browser** calls `browz_session_open`. By default the session is ephemeral: a fresh profile
   that is wiped when the session closes. With `BROWZ_IDENTITY=<name>` it is persistent: the same
   profile, with its cookies and proxy, every time that identity comes back.
2. **agent** is a LangChain `create_agent` agent (itself a LangGraph graph) with five page tools,
   `browz_navigate`, `browz_snapshot`, `browz_act`, `browz_wait` and `browz_screenshot`, and the
   profile id in its system prompt. It opens `https://example.com/` and reports the title. It has no
   tool that creates, deletes or lists profiles.
3. **close_browser** reads the title back through Browz (`browz_snapshot`, for the check) and calls
   `browz_session_close`. The graph closes the session whatever the model does, and a `finally`
   block closes it again if a node raised.

The tools come from the Browz MCP server (`browz-mcp`, inside the Browz app) over stdio through
`langchain.mcp.MCPAdapter`, which keeps one server process for the whole run.

`--no-llm` swaps the model for a scripted chat model that asks for the same tool calls a model would
(navigate, then snapshot) and answers with the title it read. The agent loop, the graph, the MCP
tools and the browser are all real; only the model's choices are scripted. It checks the wiring
without an API key.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- [uv](https://docs.astral.sh/uv/) (Python 3.11 to 3.13).
- An Anthropic or OpenAI API key for the model. `--no-llm` needs none.

The MCP server reads the app's Local API token from `~/.browz/api-token`, so there is no token to
paste. `browz-mcp==0.1.4` from PyPI (imported as `browz`) finds the server: `$BROWZ_MCP` if you set
it (for example `/Applications/Browz.app/Contents/Resources/browz-mcp`), else `npx -y @browz/mcp`.

## Run it

```sh
cd langchain-langgraph
uv sync
uv run main.py --no-llm                     # the wiring, no model: should print "ok": true
echo 'ANTHROPIC_API_KEY=...' > .env         # or OPENAI_API_KEY; LLM_MODEL=provider:model to choose
uv run main.py                              # the agent with the model
BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity, kept for the next run
```

## Expected output

```json
{"framework": "langgraph", "mode": "no-llm", "ok": true, "profileId": "paaf645f2542b2e2b", "sessionMode": "ephemeral", "answer": "The page title is Example Domain.", "title": "Example Domain", "profileLeft": false}
```

With `BROWZ_IDENTITY=recipe-check/langgraph`, two runs in a row used the same profile id, with
`"sessionMode": "persistent"` and `"profileLeft": true` (kept, as it should be); we then deleted it.
With a local agent key limited to `example.com` (`BROWZ_LOCAL_AGENT_TOKEN_FILE`), the same run
passed, and with `BROWZ_TEST_URL=https://example.org/` Browz refused the page, so the agent found
no title and the run failed, as it should.

Run with `--no-llm` on 9 Dec 2026 against Browz 0.1.12 (headless agent, scratch data folder), with
langchain 1.5.3, langgraph 1.3.0 and browz-mcp 0.1.4. The run with a model uses the same graph and
tools and was not run for this release.

## Good to know

- The versions are pinned in `pyproject.toml` and `uv.lock`. `langchain.mcp` is marked beta in
  LangChain 1.5; the script silences its import warning. With an older LangChain,
  `langchain-mcp-adapters` does the same job: `MultiServerMCPClient`, `client.session("browz")` and
  `load_mcp_tools(session)` (`browz.agents.langchain_tool_session()` wraps them).
- Give the agent only the tools it needs. Keeping the session tools in the graph means the agent
  cannot open a second browser or delete a profile, and the browser is closed even when the model
  stops early.
- For real limits, run the server with a local agent key instead of the owner's token. Create one
  (`browz-mcp agent-token create --data ~/.browz --name langgraph --profiles own --sites example.com` prints it
  once; save it to a file only you can read), then run with `BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>`.
  The script passes `BROWZ_*` settings on to the server. Browz enforces the key's scopes, profiles
  and sites, and logs its calls (`browz-mcp agent-token log --data ~/.browz`). `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell).
- `browz_session_open` takes `proxy: "pool"` or a `proxyId` to give a new identity a proxy from your
  Browz pool; a returning identity keeps its own.
- The agent never sees your passwords: sign in by hand once in a persistent identity's window and
  later runs start signed in. A person completes CAPTCHAs; Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guides: [gobrowz.com/integrations/ai-agents/langgraph](https://gobrowz.com/integrations/ai-agents/langgraph?ref=gh-recipes)
  and [gobrowz.com/integrations/ai-agents/langchain](https://gobrowz.com/integrations/ai-agents/langchain?ref=gh-recipes).
