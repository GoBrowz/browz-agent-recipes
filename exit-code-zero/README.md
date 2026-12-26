# My agent's cron job is green, but it never opened the browser

*You run Claude Code, Codex, Gemini CLI, Goose, OpenClaw or OpenCode from cron or CI. The browser (an MCP server) was missing, refused or
closed. The agent says so politely, and the job ends with exit code 0.*

[Somebody with the same problem](https://github.com/anthropics/claude-code/issues/90578), there a command that was not allowed, put it well: the job "ran
**8 consecutive times**, on schedule, each time waking a model, reporting in prose that it could not run the commands its task required, and exiting `0`".
"It went unnoticed for two days."

**Short answer:** exit code 0 means that the agent finished its turn, not that the work was done. The makers say so themselves for
[Codex](https://github.com/openai/codex/issues/60400) and [OpenClaw](https://docs.openclaw.ai/cli/agent) ("The turn completed. A tool can
still have failed"). So:

1. Give the client the [option that lets it use the browser](#what-each-client-does-and-the-option-that-helps) with nobody there.
2. Check the work, not the exit code: [`browser-check.mjs`](#a-check-that-works-with-every-client) fails the job unless a browser tool really
   returned the text you expected.

*We make [Browz](https://gobrowz.com/?ref=gh-recipes), a browser for AI agents. You do not need it for anything here: the tests use Playwright MCP, which is free.*

## What each client does, and the option that helps

Exit code of the client on its own, in four situations. **0** in bold is a job that looks fine and did nothing.

| Client | Server does not start | Server needs 15 s to start | Call refused | Browser closed |
|---|---|---|---|---|
| Claude Code 2.1.358, `claude -p` | **0** ᴿ | **0**, or works with the option | **0** ᴿ | **0** ᴿ |
| Codex 0.180.0, `codex exec` | **0**, or 1 with `required = true` | **0**, or works with the options | **0** | **0** |
| Gemini CLI 0.74.1, `gemini -p` | **0** | works, once the server is allowed | **0** | **0** |
| Goose 1.64.0, `goose run` | **0** | **0** | 1, with a clear message ᴿ | **0** |
| OpenClaw 2026.12.21, `openclaw agent exec` | **0** | works | **0** | **0** |
| OpenCode 2.6.7, `opencode run` | **0** | **0**, or works after `mcp list` | **0** | **0** |

Every cell was run on 26 December 2026 in a Linux container, with the real client, Playwright MCP 0.0.88 and Chromium, and **a scripted stand-in for
the model**. ᴿ: also seen with a real model (Claude Haiku) on a Mac, on 25 December, with the same client version. "Browser closed" is a server that starts,
but whose browser cannot be reached. "Call refused" is each client's own way: nothing allowed beforehand (Claude Code, Codex, Gemini CLI), `GOOSE_MODE=approve`,
OpenClaw's `tools.deny`, and an `ask` or a `deny` rule in OpenCode.

These are the options, for a server called `browser`:

| Client | To let it use the browser unattended | When the server is slow | To make a missing server fail the run |
|---|---|---|---|
| Claude Code | `--allowedTools mcp__browser` | `CLAUDE_CODE_MCP_STARTUP_WAIT_MS=60000` ([docs](https://code.claude.com/docs/en/agent-sdk/mcp#set-the-first-turn-wait-yourself)) | none found |
| Codex | `default_tools_approval_mode = "approve"` | `required = true` and `startup_timeout_sec = 60` | `required = true` ([docs](https://developers.openai.com/codex/noninteractive)) |
| Gemini CLI | `--allowed-mcp-server-names browser` | not needed at 15 s | none found |
| Goose | nothing in its default mode; `GOOSE_MODE=auto` if you changed it | none found; 8 s was fine, 15 s was not | none found |
| OpenClaw | nothing by default; a `tools.deny` rule or a small tool profile takes the tools away | not needed at 15 s | none found |
| OpenCode | nothing by default; an `ask` or `deny` rule for the server's tools refuses them | `opencode mcp list` first, until it says connected | the same `mcp list`, see below |

The two Codex lines and the timeout go under `[mcp_servers.browser]` in `~/.codex/config.toml`. For OpenCode, put this before `opencode run`:

```sh
for i in $(seq 30); do opencode mcp list | grep -q 'browser.*connected' && break; sleep 1; done
opencode mcp list | grep -q 'browser.*connected' || exit 1
```

**No option in this table catches a closed browser.** The server is there and answers; only the call fails, and the model reads that and
finishes politely.

### What it looks like

| Client | Message |
|---|---|
| Claude Code, refused | `Claude requested permissions to use mcp__browser__browser_navigate, but you haven't granted it yet.` |
| Codex, refused | `MCP tool call cancelled: interactive approval is unavailable in exec mode` |
| Codex, `required = true` | `required MCP servers failed to initialize: browser: No such file or directory` |
| Gemini CLI, not allowed | none: the model is not given the browser tools |
| Goose, server missing | `Failed to start extension 'browser' (…), continuing without it` |
| Goose, approval mode | `Tool approval required in non-interactive mode` |
| OpenClaw, server missing | `failed to start server "browser"` on stderr |
| OpenCode, `ask` rule | `permission requested: browser_browser_navigate (*); auto-rejecting` |

What is documented:

- **Claude Code** says a run "[exits cleanly](https://code.claude.com/docs/en/headless)" without a server it could not load, and which fields to read
  instead: with `--output-format stream-json --verbose`, `mcp_servers` shows each server's status and `permission_denials` lists the refused calls.
  A failed call is in neither.
- **Codex** documents `required`. A maintainer [explains](https://github.com/openai/codex/issues/60400) that 0 means the agent completed its turn, "even if an individual tool declined to
  perform an operation".
- **OpenClaw** documents its exit codes and says to check stderr. `openclaw agent exec --json` has a `toolSummary` with the tools used and the number of failures.
- **OpenCode** says it [waits at most 2 seconds](https://opencode.ai/docs/mcp-servers) for a new server.
- **Gemini CLI** [lists its exit codes](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/headless.md), with 0 for "Success"; MCP servers are not mentioned there.
  In a folder it does not trust it stops with 55 (add `--skip-trust` if you know what is in the folder).

## A check that works with every client

[`browser-check.mjs`](browser-check.mjs) is one file, needs only Node.js 20, and does two small jobs:

- **In front of the browser server** it passes everything through unchanged, and writes down which tool calls came back and what they said.
- **In front of the agent** it runs your command, then reads those notes. It exits 0 only when the agent did too *and* a successful tool result
  contained the text you name with `--saw`.

The model cannot talk its way past it: "Done! I checked the page" counts for nothing. It works with any MCP server that the client starts with a command.

**1. Put it in front of the server.** Take full paths; the log is a file the check makes itself.

```sh
curl -fsSLo ~/browser-check.mjs https://raw.githubusercontent.com/GoBrowz/browz-agent-recipes/main/exit-code-zero/browser-check.mjs

# Claude Code
claude mcp add --scope user browser -- node ~/browser-check.mjs server ~/browser-run.log -- npx -y @playwright/mcp@0.0.88 --headless
# Codex
codex mcp add browser -- node ~/browser-check.mjs server ~/browser-run.log -- npx -y @playwright/mcp@0.0.88 --headless
# Gemini CLI (it swallows the first --)
gemini mcp add --scope user browser node -- ~/browser-check.mjs server ~/browser-run.log -- npx -y @playwright/mcp@0.0.88 --headless
```

In a config file, the command is `node` and the rest are its arguments:

```json
{ "mcpServers": { "browser": { "command": "node", "args": [
  "/home/me/browser-check.mjs", "server", "/home/me/browser-run.log", "--",
  "npx", "-y", "@playwright/mcp@0.0.88", "--headless" ] } } }
```

**2. Put it in front of the agent**, in the script that cron or CI runs:

```sh
node ~/browser-check.mjs run ~/browser-run.log --saw 'Open orders: [0-9]+' -- \
  claude -p "Open https://shop.example/orders and tell me how many orders are open." --allowedTools mcp__browser
```

Now the job fails when it should:

```text
browser-check: FAILED (the agent itself ended with exit code 0): the server did not start: spawn no-such-browser-server ENOENT
browser-check: FAILED (the agent itself ended with exit code 0): the server was ready, but no browser call reached it: the client refused it, or the model did not try
browser-check: FAILED (the agent itself ended with exit code 0): 0 of 1 browser calls worked, and none showed /Open orders: [0-9]+/. First error, from browser_navigate: ### Error Error: … connect ECONNREFUSED …
```

**Choosing `--saw`.** It is a regular expression, and may be given more than once. Take a text that only the finished page shows: `Open orders: [0-9]+`, or the name of
the account that should be signed in. Not the address or the page's search term, which a tool may repeat back. A sign-in page, an error
page and an empty result then fail too, because none of them has the text.

**What it does not prove.** That the agent's answer is right, only that the page was in front of it. For a job that changes something, check the
result as well: the file, the order, the record. It is a check against silent failure, not against an agent with a shell that sets out to fool it.

Good to know:

- The log holds the text of the pages. Only you can read it, and it is deleted after the check; `--keep` keeps it.
- Two jobs at once need a log each, so a server entry each.
- Used outside the check, the server simply goes on adding to the log. Leave the first half away from the browser you use by hand.
- An agent that hangs is a different problem: put `timeout 15m` in front of it.
- It cannot sit in front of a server the client reaches by address (HTTP). Read the client's own JSON output there.

### With Browz

The same, with its own command. Here the browser is an app that somebody can close, which is the last column of the first table:

```sh
claude mcp add --scope user browz -- node ~/browser-check.mjs server ~/browz-run.log -- npx -y @browz/mcp

node ~/browser-check.mjs run ~/browz-run.log --saw 'Example Domain' -- \
  claude -p "Using Browz, open https://example.com in a session of its own, tell me the page title, then close the session." --allowedTools mcp__browz
```

With Browz closed, the check ends with 1 and `Browz is not open. Open it and try again.` [Goose](../goose-mcp/) and [OpenClaw](../openclaw-mcp/) have
a ready-made `run.mjs` here that does this from the client's own output.

## Test it yourself

```sh
# The check against one good run and seven bad ones. Uses your installed Chrome, headless; no model, no key. About a minute.
node test.mjs

# The first table again: all six clients, in a container. About 15 minutes.
docker build -t exit-code-zero . && docker run --rm --init exit-code-zero
```

`test.mjs` covers: a page that was read; an agent that makes it up; a wrong server command; a closed browser; an address that does not answer; a signed-out page; an agent that
fails by itself; and a good log left from yesterday. `clients.mjs` runs every situation with and without the check. The check passed exactly the runs in which the page was read.

## What was and was not tested

- **Run on 26 December 2026**, on Linux (Debian 13 container): everything in the first table, the options, and the check with all six clients. The model was scripted: it asks for the page if
  it is offered a browser tool, and says so if not. The check with Browz 0.1.14 (`browz-mcp serve`), open and closed, ran with a small scripted client.
- **Run on 25 December 2026**, on a Mac with Browz as the server: the cells marked ᴿ. Claude Code's real model also finished with a server that needed 10 or 20
  seconds; at 45 seconds it had no tools and exited 0. A real model may look for the tools a second time; our scripted one looks once.
- **From documentation only:** what is quoted under "What is documented", except Claude Code's `mcp_servers` and `permission_denials` and OpenClaw's
  `toolSummary`, which we saw in real runs on 25 December (OpenClaw 2026.12.20).
- **Not tested:** Windows, a visible browser window, HTTP servers, and real models in Codex, Gemini CLI and OpenCode.

These clients change every week. If a cell is no longer true, `clients.mjs` will show it.
