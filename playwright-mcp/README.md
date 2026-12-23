# Playwright MCP in a Browz profile

Give Claude Code, Cursor, VS Code or any MCP client the [Playwright
MCP](https://github.com/microsoft/playwright-mcp) browser tools, running in a Browz profile: the
agent's pages open in a browser with the profile's own proxy, cookies and storage, plus a consistent
fingerprint, which it keeps between sessions.

## What it does

`browz-playwright-mcp.mjs` is the command your MCP client starts. It:

1. takes a profile: yours, from `BROWZ_PROFILE` (a name or an id; started and stopped, never
   deleted), or a throwaway one, behind `BROWZ_PROXY_ID` if you set it;
2. starts it through the Local API (`POST /api/v1/browser/start`, with `@browz/sdk`);
3. runs Playwright MCP with `--cdp-endpoint` set to that profile's DevTools endpoint, on its own
   stdin and stdout, so the client talks to Playwright MCP directly;
4. when the client disconnects, stops the profile through Browz (`POST /api/v1/browser/stop`), which
   saves its cookies and storage, and deletes and purges a throwaway profile.

A profile gets a new DevTools port at every start, so a fixed `ws://` or `http://` address in an
MCP config stops working once the profile restarts. The wrapper looks the endpoint up each time.
Options after the command go to Playwright MCP (for example `--caps vision`). Playwright MCP 0.0.87
and later can also find the port themselves: see [a fixed config](#a-fixed-config-no-wrapper-playwright-mcp-0087-or-later).

`check.mjs` tests the wiring without a model. It starts the wrapper as an MCP client would, calls
`browser_navigate` and `browser_snapshot`, reads the title back through Browz, and checks that the
throwaway profile is gone.

`fixed-config-check.mjs` tests the fixed config below without a model: it sets a cookie through
Playwright MCP, reconnects, restarts the profile through Browz (new port), reconnects with the same
`--cdp-endpoint` and reads the cookie back.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- Node.js 20 or later.
- An MCP client: Claude Code, Cursor, VS Code, Claude Desktop, or your own.

## Run it

```sh
cd playwright-mcp
npm install
# the wiring, no model: should print "ok": true
npm run check
# the fixed config (Playwright MCP 0.0.87+): "ok": true
npm run check:fixed
# Claude Code
claude mcp add playwright -- node "$PWD/browz-playwright-mcp.mjs"
claude "Open https://example.com and tell me the page title"
```

`.mcp.json` in this folder is the same server for Claude Code started here. For Cursor, VS Code or
Claude Desktop, add the server to their MCP config the same way: `command` `node`, `args` the full
path of `browz-playwright-mcp.mjs`. To use one of your profiles, add
`"env": { "BROWZ_PROFILE": "Research – Sydney" }` to the server entry.

## A fixed config, no wrapper (Playwright MCP 0.0.87 or later)

Playwright MCP 0.0.87 accepts `remote-debugging://chrome?userDataDir=<folder>` as `--cdp-endpoint`.
It then reads the browser's current port from the `DevToolsActivePort` file in that folder each time
it connects. A Browz profile's folder is `<Browz data folder>/profiles/<profile id>` (`~/.browz` by
default) and does not change, so one MCP config keeps working across profile restarts:

```sh
function browz { /Applications/Browz.app/Contents/Resources/browz-agent "$@"; }
# your profiles and their ids
browz list
# or open the profile in the app
browz start pw-agent
```

```json
{
  "mcpServers": {
    "playwright": {
      "command": "npx",
      "args": [
        "-y", "@playwright/mcp@0.0.87",
        "--cdp-endpoint", "remote-debugging://chrome?userDataDir=%2FUsers%2Fyou%2F.browz%2Fprofiles%2Fpb8dfa13c988698ee"
      ]
    }
  }
}
```

- The folder must be URL-encoded: `node -e "console.log(encodeURIComponent(require('os').homedir() + '/.browz/profiles/<id>'))"`.
- `chrome` only names the kind of browser; with `userDataDir` set, Playwright MCP reads the port from
  the Browz profile's folder.
- Start the profile first. This config attaches and never starts or stops anything: Playwright MCP
  connects at the first tool call, and if the profile is not running that call fails with
  "Could not connect to chrome". The profile stays open when the client disconnects; `browz stop
  pw-agent` (or closing it in the app) saves it.
- Use the wrapper when you want the profile started and stopped with the client, or a throwaway
  profile per session.

## Expected output

`npm run check`:

```json
{"ok":true,"tools":25,"profileId":"p49ae17aa85ce7917","snapshotTitle":"Example Domain","titleViaBrowz":"Example Domain","profileLeft":false}
```

Claude Code (`claude -p` with this folder's `.mcp.json`, only `browser_navigate` and
`browser_snapshot` allowed) answered `Example Domain` in 3 turns, and the throwaway profile was
deleted when it exited.

`npm run check:fixed`:

```json
{"ok":true,"profileId":"p39401d133c7139ff","portFirst":53621,"title":"Example Domain","afterReconnect":"pwmcp=kept","runningAfterDisconnect":true,"portAfterRestart":53699,"afterRestart":"pwmcp=kept"}
```

With the fixed config above (`browz start`, then `browz stop` and `browz start` between sessions, so
the port changed from 54319 to 54523), Claude Code (`claude -p --mcp-config`) answered
`The page title is "Example Domain" and document.cookie is "signedin=yes"` after the restart.

Both checks and the fixed-config Claude Code run were run on 18 Dec 2026 against Browz 0.1.12
(headless agent, scratch data folder) with Playwright MCP 0.0.87 and Claude Code 2.1. The wrapper's
Claude Code run is from 9 Dec 2026, with Playwright MCP 0.0.86.

## Good to know

- Playwright MCP works in the profile's own browser context, so what the agent signs in to stays in
  the profile: a cookie set during one session was still in the profile after it was stopped and started again.
- Never run Playwright MCP without `--cdp-endpoint` for this. It would launch a stock browser of its
  own, with none of the profile's fingerprint, proxy or cookies.
- With `BROWZ_PROFILE` set to a profile that is already open, the wrapper attaches to it and leaves
  it open at the end.
- Browz has its own MCP server too, with per-task sessions, hand-off to a person and site limits for
  agent keys ([claude-code-mcp](../claude-code-mcp/)). Use Playwright MCP when your prompts and tools
  already expect its `browser_*` tools.
- The agent never sees your passwords: sign in by hand once in the profile's window and later
  sessions start signed in. A person completes CAPTCHAs; Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/automation/playwright-mcp](https://gobrowz.com/integrations/automation/playwright-mcp?ref=gh-recipes).
