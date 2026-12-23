# OpenAI Agents SDK + hosted Browz MCP (agent token)

A cloud or server-side agent built with the [OpenAI Agents SDK](https://openai.github.io/openai-agents-python/mcp/)
drives a Browz profile on your computer through the hosted MCP server, `https://mcp.gobrowz.com/mcp`,
authenticated with a Browz agent token.

## What it does

`main.py` connects `MCPServerStreamableHttp` to the hosted server with
`Authorization: Bearer $BROWZ_AGENT_TOKEN`, gives the Browz tools to an `Agent`, and runs a task:
create a profile, start it, open https://example.com, report the title, take a screenshot, end the
session and delete the profile. `--no-llm` does the same steps as direct tool calls, so you can
check the wiring without a model key.

The hosted server relays each call to the Browz app on your computer. The browser is your real
profile there (same engine, fingerprint, proxy and storage); nothing runs in a hosted browser.

## Prerequisites

- The Browz app on your computer: open, signed in, with Settings › Account › **Remote control** on.
  Remote control needs a hardware security chip (Apple silicon or a T2 Mac, or TPM 2.0 on Windows
  and Linux).
- A Browz **agent token**: in the app, *Automate › Connect an AI agent*, or on your account page.
  It is shown once. Keep it in the environment, never in code.
- [uv](https://docs.astral.sh/uv/) (or Python 3.10+ with `pip install openai-agents==0.26.2`).
- `OPENAI_API_KEY` for the model (not needed with `--no-llm`).

## Run it

```sh
cd openai-agents-hosted-mcp
uv sync
export BROWZ_AGENT_TOKEN=...        # from your secret store
uv run main.py --no-llm            # the Browz steps only
export OPENAI_API_KEY=...
uv run main.py                     # the agent does the task
```

With more than one computer online, set `BROWZ_DEVICE_ID` (from the `browz_devices_list` tool).

`BROWZ_MCP_URL` points the same code at any Browz Streamable HTTP endpoint, for example a
[`browz-mcp serve`](../headless-scheduled/) on your own server, with its bearer token as
`BROWZ_AGENT_TOKEN`.

## Expected output

```json
{
  "ok": true,
  "mcp": "https://mcp.gobrowz.com/mcp",
  "tools": 17,
  "profileId": "p…",
  "title": "Example Domain",
  "screenshotBytes": 160989
}
```

With the model, the last field is `"answer"`, e.g. "The page title is Example Domain. I took a
screenshot, ended the session and deleted the profile."

How this was checked (9 Dec 2026, again): `--no-llm` ran end to end through `MCPServerStreamableHttp`
with openai-agents 0.26.2 (mcp 2.3.0) against Browz 0.1.12's `browz-mcp serve` (headless, scratch
data folder) over HTTP with a bearer token (`"tools": 39` there, the local server's count); first
run on 12 Nov 2026 against 0.1.8. It was not run against the hosted server itself, and the model
path was not run; it is the SDK's standard `Agent` + `Runner` usage. `--no-llm` calls the tools
directly rather than through a stand-in model.

## Good to know

- The versions are pinned in `pyproject.toml` and `uv.lock`.
- For the same SDK on the computer with Browz, with an agent that works in its own session and gets
  only the page tools, see [openai-agents-local-mcp](../openai-agents-local-mcp/) (and the
  [pydantic-ai](../pydantic-ai/), [strands](../strands/), [haystack](../haystack/) and
  [llamaindex](../llamaindex/) recipes for other frameworks).

- The hosted server is a free public beta. On the Free plan an account gets 2 hosted sessions at
  once, 2,000 actions and 300 relay minutes a month, and 30 tool calls a minute per connection.
  When an allowance is used up, the tool result says how long to wait.
- The hosted server offers the profile, page and hand-off tools this recipe uses (`browz_navigate`,
  `browz_snapshot`, `browz_act`, `browz_screenshot`, `browz_request_human`, …). Cookies, JavaScript
  (`browz_evaluate`), downloads and `browz_session_open` run on the local server
  ([claude-code-mcp](../claude-code-mcp/)).
- Page snapshots, screenshots and typed text pass through our server, which can read them while passing
  them on. It keeps a copy, encrypted with keys we hold, for 7 days, and backups can hold that copy for up to
  30 more days; the action log (tool, profile, page origin and path, outcome) is kept 90 days.
- A person completes CAPTCHAs; Browz never solves them. Use it only where each site's terms allow automated access.

## Guide

- OpenAI Agents SDK on gobrowz.com: [gobrowz.com/integrations/ai-agents/openai-agents](https://gobrowz.com/integrations/ai-agents/openai-agents?ref=gh-recipes).
