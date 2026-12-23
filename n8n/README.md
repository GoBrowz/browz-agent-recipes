# n8n workflows that drive Browz profiles

Three [n8n](https://docs.n8n.io) workflows to import: each opens a Browz profile, a browser with its
own cookies and storage (and proxy, if you give it one), plus a consistent fingerprint, reads a page
in it and cleans up. One uses HTTP Request nodes against the Local API, one the MCP Client node, and
one an AI Agent with the MCP Client Tool.

## What it does

| Workflow | Nodes | What it does |
|---|---|---|
| `browz-local-api.json` | HTTP Request | Creates a profile (`POST /api/v1/profile/create`), starts it, opens `https://example.com/`, reads it (`POST /api/v1/browser/snapshot`), then stops, deletes and purges the profile. No AI. |
| `browz-mcp.json` | MCP Client | Opens a Browz session (`browz_session_open`), opens the page, reads it with `browz_snapshot` and closes the session. Put a name in the Settings node's `identity` for a persistent identity: the same profile, with its cookies and proxy, on every run. No AI. |
| `browz-ai-agent.json` | AI Agent, OpenAI Chat Model, MCP Client Tool | An agent with six Browz tools (`browz_session_open`, `browz_navigate`, `browz_snapshot`, `browz_act`, `browz_wait`, `browz_session_close`) and a prompt: open a session, read the page's title, close the session. |

The read and clean-up steps run even when opening the page fails (the page nodes continue on
error), so a failed run does not leave a browser open.

n8n's MCP nodes speak HTTP (Streamable HTTP), not stdio, so the Browz MCP server runs over HTTP on
loopback: `npx -y @browz/mcp --http` serves `http://127.0.0.1:50334/mcp` with a bearer token.

`check.mjs` runs all three in a throwaway n8n (its own folder, database and key, deleted at the end)
and checks the results through Browz. `--no-llm` gives the AI Agent a scripted stand-in for its
model: an OpenAI-compatible endpoint on loopback that answers with the steps a model would take
(open the session, open the page, read it, close the session, reply with the title). The agent node,
the MCP Client Tool, the Browz MCP server and the browser are all real.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)), on the
  same computer as n8n. The Local API and the local MCP server answer on loopback only, so run n8n
  directly on that computer, not in Docker.
- n8n 2.x (we ran 2.50.8; it needs Node.js 24): `npx n8n`, or your own install.
- For the AI Agent workflow: an OpenAI API key, or swap the chat model node for another provider's.
- For `check.mjs`: Node.js 24, `npm install` here.

## Run it

```sh
npx -y @browz/mcp --http           # in a terminal you leave open: prints the token file's path
```

In n8n:

1. Create the credentials. **Browz Local API**: Header Auth, name `Authorization`, value
   `Bearer ` followed by the token in `~/.browz/api-token`. **Browz MCP**: Bearer Auth, with the token
   in `~/.browz/mcp-http-token` (or a local agent key, below). **OpenAI**: your API key.
2. Import the workflows (Workflows > Import from File, or `n8n import:workflow --input=browz-mcp.json`)
   and pick those credentials in the nodes that use them.
3. Click **Execute workflow**. The last node shows the title, `Example Domain`.

To check all three from the command line, without touching your own n8n:

```sh
cd n8n
npm install
npm run check                      # node check.mjs --no-llm: should print "ok": true
```

## Expected output

`npm run check`:

```json
{"ok":true,"n8n":"2.50.8","model":"scripted","localApi":{"status":"success","profileId":"pd47e1a7d16dc36ef","title":"Example Domain","url":"https://example.com/"},"mcp":{"status":"success","profileId":"p0fec482e6c4560f0","sessionMode":"ephemeral","title":"Example Domain","closed":"closed"},"agent":{"status":"success","output":"Example Domain"},"profilesLeft":0}
```

It passed again with a local agent key limited to `example.com` as the MCP bearer
(`BROWZ_MCP_TOKEN_FILE`). With `identity` set to `recipe-check/n8n`, two runs of `browz-mcp.json`
used the same profile, with `"sessionMode": "persistent"`; we then deleted it.

Run on 9 Dec 2026 against Browz 0.1.12 (headless agent, scratch data folder) with n8n 2.50.8, in
about 45 seconds for all three. The AI Agent ran with the scripted model; the run with an OpenAI
model uses the same workflow and was not run for this release.

## Good to know

- The workflows call `http://127.0.0.1:50333` (the Local API) and `http://127.0.0.1:50334/mcp` (the
  MCP server), the default ports. If yours differ, change them in the nodes; `~/.browz/agent.json`
  has the Local API's port.
- Prefer a local agent key to the owner's tokens for the MCP nodes:
  `browz-mcp agent-token create --data ~/.browz --name n8n --profiles own --sites example.com` prints one once; put it
  in the **Browz MCP** credential. Browz enforces its scopes, profiles and sites, and logs its calls
  (`browz-mcp agent-token log --data ~/.browz`). `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell). The Local API token gives full access to your Browz; keep it in an
  n8n credential, never in a workflow.
- Keep the agent's tool list short (Include: Selected, in the MCP Client Tool) and tell it to close
  its session. For work that has to clean up whatever the model does, use the MCP Client workflow,
  where the session is opened and closed by nodes, not by the model.
- `browz_session_open` takes `proxy: "pool"` to give a new identity a proxy from your Browz pool; a
  returning identity keeps its own.
- The agent never sees your passwords: sign in by hand once in a persistent identity's window and
  later runs start signed in. A person completes CAPTCHAs; Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/ai-agents/n8n](https://gobrowz.com/integrations/ai-agents/n8n?ref=gh-recipes).
