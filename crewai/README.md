# CrewAI in a Browz profile

Give a [CrewAI](https://docs.crewai.com) agent a browser of its own: a Browz profile with its own
cookies and storage (and proxy, if you give it one), plus a consistent fingerprint, driven through
the Browz MCP tools. The script opens the browser before the crew runs and closes it afterwards,
whatever the model does.

## What it does

`main.py`:

1. starts the Browz MCP server (`browz-mcp`, inside the Browz app) over stdio with
   `crewai_tools.MCPServerAdapter`, which keeps one session open for the whole crew;
2. opens a Browz session with `browz_session_open`. By default it is ephemeral: a fresh profile that
   is wiped when the session closes. With `BROWZ_IDENTITY=<name>` it is persistent: the same
   profile, with its cookies and proxy, every time that identity comes back;
3. runs a crew with one agent that has five page tools, `browz_navigate`, `browz_snapshot`,
   `browz_act`, `browz_wait` and `browz_screenshot`, and a task that names the profile id: open
   `https://example.com/` and report the title. The agent has no tool that creates, deletes or lists
   profiles;
4. reads the title back through Browz (`browz_snapshot`, for the check) and closes the session with
   `browz_session_close` in a `finally` block.

`--no-llm` swaps the model for a scripted `BaseLLM` that answers in CrewAI's text tool format
(`Action:` and `Action Input:`, then `Final Answer:`). It asks for the same tool calls a model would
(navigate, then snapshot) and answers with the title it read. The crew, the agent loop, the MCP
tools and the browser are all real; only the model's choices are scripted. It checks the wiring
without an API key.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- [uv](https://docs.astral.sh/uv/) (Python 3.11 to 3.13; CrewAI does not support 3.14 yet).
- An Anthropic or OpenAI API key for the model. `--no-llm` needs none.

The MCP server reads the app's Local API token from `~/.browz/api-token`, so there is no token to
paste. `browz-mcp==0.1.4` from PyPI (imported as `browz`) finds the server: `$BROWZ_MCP` if you set
it (for example `/Applications/Browz.app/Contents/Resources/browz-mcp`), else `npx -y @browz/mcp`.

## Run it

```sh
cd crewai
uv sync
uv run main.py --no-llm                     # the wiring, no model: should print "ok": true
echo 'ANTHROPIC_API_KEY=...' > .env         # or OPENAI_API_KEY; LLM_MODEL=provider/model to choose
uv run main.py                              # the crew with the model
BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity, kept for the next run
```

## Expected output

```json
{"framework": "crewai", "mode": "no-llm", "ok": true, "profileId": "pe2d7a252a8fcf149", "sessionMode": "ephemeral", "answer": "The page title is Example Domain.", "title": "Example Domain", "profileLeft": false}
```

With `BROWZ_IDENTITY=recipe-check/crewai`, two runs in a row used the same profile id, with
`"sessionMode": "persistent"` and `"profileLeft": true` (kept, as it should be); we then deleted it.
The run also passed with a local agent key limited to `example.com` in place of the owner's token.

Run with `--no-llm` on 9 Dec 2026 against Browz 0.1.12 (headless agent, scratch data folder), with
crewai and crewai-tools 1.15.51 and browz-mcp 0.1.4, in about 14 seconds. The run with a model uses
the same crew and tools and was not run for this release.

## Good to know

- The versions are pinned in `pyproject.toml` and `uv.lock`.
- CrewAI also takes MCP servers as `Agent(mcps=[MCPServerStdio(...)])`. In crewai 1.15.51 that
  form opens a new client, and so starts a new `browz-mcp` process, for every tool call, with a
  30-second limit per call. Browser state lives in the Browz app, so it works, but
  `MCPServerAdapter` keeps one server for the whole crew and lets the script open and close the
  session around it. `browz.agents.crewai_mcp_server()` builds the `mcps` form if you prefer it.
- Give each agent only the tools it needs: name them after the server parameters, as `main.py`
  does. Keeping the session tools with the script means the agent cannot open a second browser or
  delete a profile, and the browser is closed even when the crew fails.
- For real limits, run the server with a local agent key instead of the owner's token
  (`browz-mcp agent-token create --data ~/.browz --name crew --profiles own --sites example.com` prints it once;
  save it to a file only you can read, then run with `BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>`). Browz
  enforces the key's scopes, profiles and sites, and logs its calls. `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell).
- Two agents in one crew can each have their own browser: open one session per agent and put its
  profile id in that agent's task.
- `main.py` turns CrewAI's usage telemetry and tracing off for its own runs
  (`CREWAI_DISABLE_TELEMETRY`, `CREWAI_TRACING_ENABLED=false`, `OTEL_SDK_DISABLED`).
- The agent never sees your passwords: sign in by hand once in a persistent identity's window and
  later runs start signed in. A person completes CAPTCHAs; Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/ai-agents/crewai](https://gobrowz.com/integrations/ai-agents/crewai?ref=gh-recipes).
