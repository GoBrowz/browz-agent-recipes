# Browz agent recipes

Working recipes that give AI agents a persistent, signed-in browser profile with its own proxy, through
[Browz](https://gobrowz.com/?ref=gh-recipes). Each profile is an isolated browser with its own
fingerprint, proxy, cookies and storage, so an agent keeps its sign-ins between runs. Recipes cover the
Claude Agent SDK, Vercel AI SDK, Mastra, Playwright MCP, browser-use, CrewAI, LangChain and LangGraph,
LlamaIndex, the OpenAI Agents SDK, n8n, Stagehand, Pydantic AI, Haystack, Strands Agents, Claude Code,
Cursor, Playwright, Puppeteer and Selenium, over the MCP server, the hosted MCP server, the Local API
(REST, OpenAPI 3.1), the TypeScript SDK and CDP.

## Quick start

1. Install Browz and open it: [gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes).
2. Pick a recipe from the table below and open its folder.
3. Follow its README (usually `npm install && node index.mjs`, or `uv run main.py`). Add `--no-llm`
   where offered to check the setup without a model key.

Requirements: the Browz app running on the same computer (the headless recipe runs `browz-mcp serve`
instead), Node.js 20+ for the JavaScript recipes, [uv](https://docs.astral.sh/uv/) and Python 3.11+ for the
Python ones, and a model API key for recipes that run an LLM.

Every folder is a small complete project with its own README: what it does, prerequisites, how to run
it, the output to expect, and what is good to know.

| Recipe | Shows | Uses | Checked |
|---|---|---|---|
| [claude-code-mcp](claude-code-mcp/) | Claude Code with one isolated, wiped browser per task | local MCP (stdio), `browz_session_open` | ran (Claude Code 2.1) |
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
| [two-accounts-side-by-side](two-accounts-side-by-side/) | Two accounts a site allows, signed in at once, kept apart | Local API snapshot + act | ran |
| [human-handoff](human-handoff/) | The agent hands the window to you for a sign-in, then carries on | local MCP, `browz_request_human` | ran (headed Mac) |
| [stored-sign-in](stored-sign-in/) | The agent signs in with a password and one-time code stored in Browz, and never sees them | local MCP with an agent key, `browz_credential_fill` | ran (0.1.9, script and Claude Code) |
| [headless-scheduled](headless-scheduled/) | A scheduled job on a server: one wiped session per page | `browz-mcp serve`, cron/systemd/launchd | ran |

"Ran" means the recipe was run end to end against Browz 0.1.8 on 12 Nov 2026, against a scratch data
folder, using only our own demo pages, `example.com` and `example.org`. The rows marked 0.1.12 were
run on 9, 10 and 19 Dec 2026 against Browz 0.1.12 the same way; `--no-llm` and `check` runs exercise the
framework and the profile with a scripted stand-in for the model.

The hosted MCP server is listed on Glama, where you can browse its tools and check its score:
[![Browz MCP connector](https://glama.ai/mcp/connectors/com.gobrowz/browz/badges/score.svg)](https://glama.ai/mcp/connectors/com.gobrowz/browz)

## More

- [All recipes on gobrowz.com](https://gobrowz.com/docs/recipes?ref=gh-recipes) and the integration pages for
  [Claude Agent SDK](https://gobrowz.com/integrations/ai-agents/claude-agent-sdk?ref=gh-recipes),
  [Vercel AI SDK](https://gobrowz.com/integrations/ai-agents/vercel-ai-sdk?ref=gh-recipes),
  [Mastra](https://gobrowz.com/integrations/ai-agents/mastra?ref=gh-recipes),
  [CrewAI](https://gobrowz.com/integrations/ai-agents/crewai?ref=gh-recipes),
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
Browz must be installed and open; local use needs no account.

- **Claude Code:** `/plugin install browz --marketplace GoBrowz/browz-agent-recipes`
- **Gemini CLI:** `gemini extensions install https://github.com/GoBrowz/browz-agent-recipes`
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
Browz app and the `@browz/sdk` and `@browz/mcp` packages are not covered by it; they are used under
the Browz terms ([gobrowz.com](https://gobrowz.com/?ref=gh-recipes)).
