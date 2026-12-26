# Browz agent recipes

Give an AI agent its own persistent, signed-in browser over MCP.
[Browz](https://gobrowz.com/?ref=gh-recipes) runs isolated browser profiles on your computer, each
with its own proxy, cookies and storage, plus a consistent fingerprint; these are working recipes
for the agent tools you already use.

[![Two Claude Code agents work at the same time in Browz, each in its own profile with its own proxy and sign-in. Each packs its own account's four orders in a local demo shop. The shop's log shows 22 requests, none mixed. When amber's agent tries birch's profile, Browz refuses.](https://raw.githubusercontent.com/GoBrowz/browz-agent-recipes/media/two-agents.gif)](https://github.com/GoBrowz/browz-agent-recipes/releases/tag/videos-2026-12)

*Two Claude Code agents at once, 33 seconds: [play the video](https://github.com/GoBrowz/browz-agent-recipes/releases/tag/videos-2026-12) · [transcript](https://github.com/GoBrowz/browz-agent-recipes/tree/media#readme) · [run it yourself](two-accounts-side-by-side/).
A real run with start-up and waiting time cut, on a local demo shop with test proxies. The agents had short project notes, and we asked amber's agent
to try the other profile, to show the refusal. A second video shows [an agent that stays signed in](stay-signed-in/).*

## Your first MCP call

1. [Download Browz](https://gobrowz.com/download?ref=gh-recipes) (macOS, Windows, Linux) and open it. Local
   use needs no account and no token.
2. Add the server to your agent:

   ```sh
   # Claude Code, in every folder; without --scope user it is added for the current folder only
   claude mcp add --scope user browz -- npx -y @browz/mcp
   # Codex
   codex mcp add browz -- npx -y @browz/mcp
   ```

   Codex may begin a turn before a server started with `npx` is ready, and `codex exec` cannot ask you to allow a
   call: it cancels it, and still ends with exit code 0. For `codex exec`, add these two lines under
   `[mcp_servers.browz]` in `~/.codex/config.toml`; the second lets Codex use Browz without asking:

   ```toml
   required = true
   default_tools_approval_mode = "approve"
   ```

   `claude -p` cannot ask either: it refuses the calls, and still ends with exit code 0. Allow Browz for that run:

   ```sh
   claude -p "Using Browz, open https://example.com in a session of its own, tell me the page title, then close the session." \
     --allowedTools mcp__browz
   ```

   Gemini CLI has an [extension](#install-as-a-plugin-or-extension).

   Any other MCP client (Cursor and most others read this shape; [OpenCode](opencode-mcp/) has its own):

   ```json
   { "mcpServers": { "browz": { "command": "npx", "args": ["-y", "@browz/mcp"] } } }
   ```

3. Ask it: *"Using Browz, open https://example.com in a session of its own, tell me the page title, then
   close the session."*

No agent at hand? Call the server directly with the MCP Inspector. A browser opens, and the reply holds
its `profileId` and `sessionId`:

```sh
npx -y @modelcontextprotocol/inspector --cli npx -y @browz/mcp \
  --method tools/call --tool-name browz_session_open --tool-arg task=hello
```

Close it the same way with `--tool-name browz_session_close --tool-arg sessionId=<sessionId>`.

The local server has 39 tools ([reference](https://gobrowz.com/docs/mcp-tools?ref=gh-recipes)). Agents in the
cloud use the hosted server, `https://mcp.gobrowz.com/mcp` (17 tools, OAuth, free public beta), which
needs a Browz account and the app open on your computer.

## Pick a recipe

- **Coding agents:** [Claude Code](claude-code-mcp/), [Codex](codex-mcp/), [OpenCode](opencode-mcp/),
  [Cursor](cursor-mcp/), [Playwright MCP](playwright-mcp/).
- **Python frameworks:** [LangChain and LangGraph](langchain-langgraph/), [Google ADK](google-adk/),
  [OpenAI Agents SDK](openai-agents-local-mcp/), [Pydantic AI](pydantic-ai/), [CrewAI](crewai/),
  [LlamaIndex](llamaindex/), [Strands Agents](strands/), [Haystack](haystack/), [browser-use](browser-use/).
- **TypeScript frameworks:** [Vercel AI SDK](vercel-ai-sdk/), [Mastra](mastra/),
  [Claude Agent SDK](claude-agent-sdk/), [Stagehand](stagehand/).
- **Your own code:** [Playwright](playwright-cdp/), [Puppeteer](puppeteer-cdp/), [Selenium](selenium/),
  [Python over REST](python-rest-api/), [TypeScript SDK](typescript-sdk-proxy/), [n8n](n8n/).
- **Limits and servers:** [limit an agent to three sites](three-sites-only/),
  [hand a sign-in to a person](human-handoff/), [scheduled jobs on a server](headless-scheduled/).

**Or start from the question.** All but the second begin with what the free tools can do without Browz:

- *Why does my AI agent keep getting signed out?* [Four causes, a fix for each, and a script to check yours](stay-signed-in/)
- *How can an agent log in without seeing my password or 2FA code, even at 3 am?* [Stored sign-in, with an unattended run](stored-sign-in/)
- *"Browser is already in use": how do I run several agents at once, and keep each account separate?* [Two agents, two accounts](two-accounts-side-by-side/)
- *My agent is stuck at a login or 2FA code: how do I do that step myself and let it carry on?* [Free ways to wait, then a hand-off](human-handoff/)
- *Why is my agent's cron job green when it never opened the browser?* [Exit code 0 in six clients, and a check that fails instead](exit-code-zero/)
- *How do I keep each project signed in to its own account, also with two apps on localhost?* [One browser per project](one-browser-per-project/), for Claude Code, Codex, OpenCode, Cursor and VS Code
- *Playwright MCP, Chrome DevTools MCP or Browz?* [Which browser MCP server for which job](which-browser-mcp/), compared and tested on 25 December 2026

Every folder is a small complete project with its own README: what it does, prerequisites, how to run
it, the output to expect, and what is good to know. Add `--no-llm` or run the check where offered to test
the setup without a model key. JavaScript recipes need Node.js 20+, Python ones
[uv](https://docs.astral.sh/uv/) and Python 3.11+.

| Recipe | Shows | Uses | Checked |
|---|---|---|---|
| [claude-code-mcp](claude-code-mcp/) | Claude Code with one isolated, wiped browser per task | local MCP (stdio), `browz_session_open` | ran (Claude Code 2.1, 0.1.12) |
| [codex-mcp](codex-mcp/) | Codex with one isolated, wiped browser per task and only the tools it needs | local MCP (stdio), `.codex/config.toml` | ran `check` with a scripted model (Codex 0.180, 0.1.12) |
| [opencode-mcp](opencode-mcp/) | OpenCode as a browsing agent: Browz tools allowed, everything else denied | local MCP (stdio), `opencode.json` | ran `check` with a scripted model (OpenCode 2.6, 0.1.12, 26 Dec) |
| [goose-mcp](goose-mcp/) | Goose with Browz, and an unattended run that exits 1 when the browser work did not happen | local MCP (stdio), `goose configure`, a Goose recipe | ran with a model and `check` (Goose 1.64, 0.1.12, 25 Dec) |
| [openclaw-mcp](openclaw-mcp/) | OpenClaw with Browz, and an unattended run that exits 1 when the browser work did not happen | local MCP (stdio), `openclaw mcp add`, `openclaw agent exec` | ran with a model and `check` (OpenClaw 2026.12, 0.1.12, 25 Dec) |
| [cursor-mcp](cursor-mcp/) | Cursor's agent opening pages in Browz, with a project rule | local MCP (stdio) | config only |
| [openai-agents-hosted-mcp](openai-agents-hosted-mcp/) | An OpenAI Agents SDK agent on the hosted server with an agent token | hosted MCP (Streamable HTTP) | ran `--no-llm` against `serve` (0.1.12) |
| [playwright-cdp](playwright-cdp/) | Existing Playwright code inside a Browz profile | Local API + CDP | ran (again on 0.1.12) |
| [playwright-mcp](playwright-mcp/) | Playwright MCP's browser tools for Claude Code, Cursor or any MCP client, in a Browz profile | Local API + CDP, `@playwright/mcp --cdp-endpoint` | ran (check and Claude Code, 0.1.12) |
| [browser-use](browser-use/) | A browser-use 1.0 agent working in a Browz profile | Local API + CDP, `Browser(cdp_url=…)` | ran `--no-llm` (0.1.12) |
| [stagehand](stagehand/) | Stagehand 3 `act`, `extract` and `observe` in a Browz profile | `@browz/sdk` + CDP, `stagehandOptions` | ran `check` (0.1.12) |
| [langchain-langgraph](langchain-langgraph/) | A LangChain agent in a LangGraph graph that opens its own Browz session first and always closes it | local MCP (stdio), `langchain.mcp.MCPAdapter`, `browz_session_open` | ran `--no-llm` (0.1.12) |
| [crewai](crewai/) | A CrewAI crew whose agent works in its own Browz session, opened and closed around the crew | local MCP (stdio), `MCPServerAdapter`, `browz_session_open` | ran `--no-llm` (0.1.12) |
| [haystack](haystack/) | A Haystack `Agent` that works in its own Browz session, opened and closed around it | local MCP (stdio), mcp-haystack `MCPToolset`, `browz_session_open` | ran `--no-llm` (0.1.12) |
| [strands](strands/) | A Strands Agents agent that works in its own Browz session, opened and closed around it | local MCP (stdio), Strands `MCPClient`, `browz_session_open` | ran `--no-llm` (0.1.12) |
| [pydantic-ai](pydantic-ai/) | A Pydantic AI agent with typed output that works in its own Browz session, opened and closed around it | local MCP (stdio), Pydantic AI `MCPToolset`, `browz_session_open` | ran `--no-llm` (0.1.12) |
| [google-adk](google-adk/) | A Google ADK `LlmAgent` that works in its own Browz session, opened and closed around it | local MCP (stdio), ADK `McpToolset` with a `tool_filter`, `browz_session_open` | ran `--no-llm` (ADK 2.17, 0.1.12) |
| [llamaindex](llamaindex/) | A LlamaIndex `FunctionAgent` that works in its own Browz session, with the profile id fixed for every tool | `browz-mcp serve` (Streamable HTTP), `llama-index-tools-mcp` `McpToolSpec`, `browz_session_open` | ran `--no-llm` (0.1.12) |
| [openai-agents-local-mcp](openai-agents-local-mcp/) | An OpenAI Agents SDK agent that works in its own Browz session, opened and closed around it | local MCP (stdio), `MCPServerStdio` with a tool filter, `browz_session_open` | ran `--no-llm` (0.1.12) |
| [vercel-ai-sdk](vercel-ai-sdk/) | A Vercel AI SDK `generateText` agent that works in its own Browz session, opened and closed around it | local MCP (stdio), `@ai-sdk/mcp` `createMCPClient`, `browz_session_open` | ran `--no-llm` (0.1.12) |
| [mastra](mastra/) | A Mastra `Agent` that works in its own Browz session, opened and closed around it | local MCP (stdio), `@mastra/mcp` `MCPClient.listToolsets()`, `browz_session_open` | ran `--no-llm` (0.1.12) |
| [claude-agent-sdk](claude-agent-sdk/) | A Claude Agent SDK agent with only the five page tools, in its own Browz session | local MCP (stdio), `query()` with `mcpServers`, `allowedTools`, `dontAsk` | ran with a model (0.1.12) |
| [n8n](n8n/) | Three n8n workflows: HTTP Request nodes, the MCP Client node, and an AI Agent with the MCP Client Tool | Local API (REST), `browz-mcp --http` | ran `check --no-llm` (n8n 2.50.8, 0.1.12) |
| [puppeteer-cdp](puppeteer-cdp/) | Existing Puppeteer code inside a Browz profile | Local API + CDP | ran |
| [selenium](selenium/) | Selenium in a saved profile that keeps its cookies and proxy between runs | Local API + ChromeDriver `debuggerAddress` | ran (0.1.12, ChromeDriver 156) |
| [typescript-sdk-proxy](typescript-sdk-proxy/) | A profile behind a proxy: create, launch, screenshot, stop | `@browz/sdk` | ran, type-checked |
| [python-rest-api](python-rest-api/) | The whole loop from Python with the standard library | Local API (REST) | ran |
| [two-accounts-side-by-side](two-accounts-side-by-side/) | Several agents at once: what "Browser is already in use" means and its free fixes, then two agents, each in its own profile with its own proxy, cookies, sign-in and key; proved from the shop's log, with one agent killed and recovered | local MCP with an agent key per agent, `browz_session_open`, `browz_session_resume`, `@browz/sdk` | ran (script on 0.1.12 and 0.1.14, Claude Code on 0.1.12) |
| [one-browser-per-project](one-browser-per-project/) | A script that gives a project its own signed-in browser in five clients' config files, with a free server; two tasks in one project; two apps on localhost; then a Browz key for each project | Playwright MCP; Browz optional | ran (Claude Code, Codex, OpenCode with a scripted model, 26 Dec; Cursor's start only; VS Code from its documentation) |
| [stay-signed-in](stay-signed-in/) | Why agents get signed out, with a check of which cookies survive a restart; then an agent that stays signed in between runs, and stops with a clear message when the session has ended | local MCP, persistent `browz_session_open`, `browz_wait`, `browz_request_human` | ran (script on 0.1.12 and 0.1.14, hand-off and Claude Code on 0.1.12) |
| [three-sites-only](three-sites-only/) | A research agent whose key allows three sites and one profile: a planted line sends it to a fourth, Browz refuses, the run reports it | local MCP with an agent key, `--sites`, `--profiles` | ran (script on 0.1.12 and 0.1.14, Claude Code on 0.1.12) |
| [human-handoff](human-handoff/) | How an agent can wait while a person signs in or types a code: free ways first, then a hand-off in which the agent cannot look, with a cancel, a timeout and a wrong code | local MCP, persistent `browz_session_open`, `browz_request_human` | ran with a window (script on 0.1.12 and 0.1.14, Claude Code on 0.1.12) |
| [stored-sign-in](stored-sign-in/) | The agent signs in with a password and 2FA code stored in Browz and never sees them, also unattended; the transcript is searched for both, and a failed sign-in stops the run | local MCP with an agent key, `browz_credential_fill` | ran (script on 0.1.12 and 0.1.14, Claude Code on 0.1.12) |
| [headless-scheduled](headless-scheduled/) | A scheduled job on a server: one wiped session per page | `browz-mcp serve`, cron/systemd/launchd | ran |

"Ran" means the recipe was run end to end against Browz 0.1.8 on 12 Nov 2026, against a scratch data
folder, using only our own demo pages, `example.com` and `example.org`. The rows marked 0.1.12 were
run on 9, 10, 19, 23, 24, 25 and 26 Dec 2026 against Browz 0.1.12 the same way; `--no-llm` and `check` runs exercise the
framework and the profile with a scripted stand-in for the model. On 26 Dec 2026 every row with a script, `--no-llm` or
`check` run also passed on Browz 0.1.14 on a Mac, except one-browser-per-project, whose tests do not use Browz. Runs with a real model were not repeated on 0.1.14. Where 0.1.14 behaves
differently from 0.1.12, the recipe says so.

The hosted MCP server is listed on Glama, where you can browse its tools and check its score:
[![Browz MCP connector](https://glama.ai/mcp/connectors/com.gobrowz/browz/badges/score.svg)](https://glama.ai/mcp/connectors/com.gobrowz/browz)

## More

- [All recipes on gobrowz.com](https://gobrowz.com/docs/recipes?ref=gh-recipes) and the integration pages for
  [Claude Agent SDK](https://gobrowz.com/integrations/ai-agents/claude-agent-sdk?ref=gh-recipes),
  [Vercel AI SDK](https://gobrowz.com/integrations/ai-agents/vercel-ai-sdk?ref=gh-recipes),
  [Mastra](https://gobrowz.com/integrations/ai-agents/mastra?ref=gh-recipes),
  [CrewAI](https://gobrowz.com/integrations/ai-agents/crewai?ref=gh-recipes),
  [Codex](https://gobrowz.com/integrations/ai-agents/codex-cli?ref=gh-recipes),
  [Google ADK](https://gobrowz.com/integrations/ai-agents/google-adk?ref=gh-recipes),
  [LangGraph](https://gobrowz.com/integrations/ai-agents/langgraph?ref=gh-recipes),
  [LlamaIndex](https://gobrowz.com/integrations/ai-agents/llamaindex?ref=gh-recipes),
  [OpenAI Agents SDK](https://gobrowz.com/integrations/ai-agents/openai-agents?ref=gh-recipes),
  [Pydantic AI](https://gobrowz.com/integrations/ai-agents/pydantic-ai?ref=gh-recipes),
  [n8n](https://gobrowz.com/integrations/ai-agents/n8n?ref=gh-recipes),
  [browser-use](https://gobrowz.com/integrations/automation/browser-use?ref=gh-recipes),
  [Playwright MCP](https://gobrowz.com/integrations/automation/playwright-mcp?ref=gh-recipes),
  [Stagehand](https://gobrowz.com/integrations/automation/stagehand?ref=gh-recipes).
- [MCP tools reference](https://gobrowz.com/docs/mcp-tools?ref=gh-recipes): every tool the Browz MCP server exposes.
- [What breaks AI browser agents](https://gobrowz.com/research/what-breaks-ai-browser-agents?ref=gh-recipes): our research report.

## Install as a plugin or extension

This repository is also a small plugin: the local Browz MCP server (39 tools) plus the agent skill below.
Browz must be installed and open; local use needs no account. The plugin starts one fixed launcher version,
`@browz/mcp@0.1.4`.

- **Claude Code:** `/plugin install browz --marketplace GoBrowz/browz-agent-recipes`. Installed this way, the tools
  have a longer name: for `claude -p`, use `--allowedTools mcp__plugin_browz_browz`.
- **Gemini CLI:** `gemini extensions install https://github.com/GoBrowz/browz-agent-recipes`, then answer `y`.
  Gemini starts Browz only in folders you have told it to trust; `/mcp` there shows it as ready, with 39 tools.
  `gemini -p` cannot ask you, so it leaves the Browz tools out without saying so, and still ends with exit code 0. Add
  `--allowed-mcp-server-names browz` to use them in that run. In a folder you have not trusted it stops with exit code 55; add
  `--skip-trust` if you know what is in the folder.
- **Codex:** use `codex mcp add` [above](#your-first-mcp-call); it gives Codex all 39 tools.
- **Clients that load [Agent Plugins](https://agent-plugins.org/):** the manifest is [`plugin.json`](plugin.json),
  with the server in [`mcp.json`](mcp.json).

## Agent skill

[`skills/browz/SKILL.md`](skills/browz/SKILL.md) is an agent skill (the `SKILL.md` format used by
Claude Code and other agents) that teaches an agent to use Browz: connect over MCP or CDP, one
isolated session per task, hand sign-ins and CAPTCHAs to a person, and close the session at the end.
Install it with `npx skills add GoBrowz/browz-agent-recipes`, or copy the folder into your agent's
skills folder (for Claude Code, `~/.claude/skills/browz/`).

## Before you start

- Install Browz and open it: [gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes). The Local API and
  the local MCP server read the app's own token from its data folder (`~/.browz/api-token`), so no
  recipe asks you to paste a token. The headless recipe uses `browz-mcp serve` instead of the app.
- Reference: the MCP tool list ([gobrowz.com/mcp/tools.json](https://gobrowz.com/mcp/tools.json)), the
  Local API ([gobrowz.com/openapi/local-api.json](https://gobrowz.com/openapi/local-api.json)) and the
  agent guide ([gobrowz.com/docs/ai-agents](https://gobrowz.com/docs/ai-agents?ref=gh-recipes)).

## Use them responsibly

- Use Browz only where each site's terms allow it, and within Browz's acceptable use policy
  ([gobrowz.com/acceptable-use](https://gobrowz.com/acceptable-use?ref=gh-recipes)): no fraud, no accounts a
  platform forbids, no returning after a ban, no fake engagement.
- A person completes CAPTCHAs; Browz never solves them. Your passwords and codes stay in Browz and
  the agent never sees them. When a page needs a person, the agent asks you ([human-handoff](human-handoff/)).
- Give each agent its own local agent key with only the scopes, profiles and sites it needs, rather
  than the owner's token.

## Licence

The recipes in this repository are under the MIT licence ([LICENSE](LICENSE)). Browz itself, the
Browz app and the `@browz/sdk` package are not covered by it; they are used under the Browz terms
([gobrowz.com](https://gobrowz.com/?ref=gh-recipes)). The launcher behind `@browz/mcp` has its own repository,
[GoBrowz/browz-mcp](https://github.com/GoBrowz/browz-mcp), under the MIT licence.
