# OpenClaw + Browz MCP: one isolated browser per task

Give [OpenClaw](https://docs.openclaw.ai/tools/mcp) a real browser for each task it does, with its own cookies and
storage, wiped when the task ends. It works from any OpenClaw chat, and from scripts.

## Add Browz to OpenClaw

On the computer that runs the OpenClaw Gateway, install the Browz app and open it
([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)). Local use needs no account and no token. Then:

```sh
openclaw mcp add browz --command npx --arg -y --arg @browz/mcp --no-probe
```

`--no-probe` matters when OpenClaw already runs in the background: without it, `mcp add` stops with
`This operation requires exclusive offline state ownership` and saves nothing. The running Gateway picked up the new
server by itself; no restart was needed.

Start a new chat (`openclaw tui`, the dashboard or a channel) and ask:

> Using Browz, open https://example.com in a session of its own, tell me the page title, then close the session.

Say "using Browz": OpenClaw also has a browser tool of its own.

To see the tools, stop the Gateway and run `openclaw mcp probe browz`. It should say `browz: 39 tools`. This works
even when Browz is closed, so only a real task shows that the browser answers.

## Run it with nobody there

```sh
cd openclaw-mcp
# no model key: should print "ok": true
node check.mjs
# the sample task with your OpenClaw model
node run.mjs
# your own task
node run.mjs "Using Browz, open https://example.org in a session of its own and tell me what the page is for."
```

- `run.mjs` runs `openclaw agent exec` with eight Browz tools and nothing else: no shell, no files, not OpenClaw's own
  browser. It exits 1 when the browser work did not happen. It does not change your config, and does not need
  `openclaw mcp add` first.
- `check.mjs` tests that with a scripted stand-in for the model.

**Do not rely on the exit code of `openclaw agent exec` alone.** OpenClaw 2026.12.20 did not ask before using Browz, and
ended with exit code 0 and `"ok": true` in each of these cases:

| Situation | What the run shows |
|---|---|
| It worked | `toolSummary.failures` is 0 |
| Browz is closed | `Browz is not open` (before 0.1.14: `no Browz agent is reachable`), `toolSummary.failures` above 0 |
| The server did not start | `failed to start server "browz"` on stderr, no `browz_` name in `toolSummary.tools` |
| Browz tools blocked by `tools.deny`, or the `minimal` tool profile | `Unknown tool id: browz__…`, no `browz_` name in `toolSummary.tools` |

`toolSummary` is part of the `--json` output; `run.mjs` reads it.

## Expected output

`node check.mjs` prints one line (shortened here):

```json
{"client":"openclaw","mode":"scripted-model","ok":true,"calls":["browz_session_open","browz_navigate","browz_snapshot","browz_session_close"],"title":"Example Domain","cleanup":"cleaned","answer":"The page title is Example Domain."}
```

`node run.mjs` with a model (it may also say what it is doing on the way):

```text
The page title is **"Example Domain"**.

I opened https://example.com in its own ephemeral Browz session, read the title, and closed the session. The close reported it as cleaned, so the profile was wiped.
```

Run on 25 Dec 2026 on a Mac with OpenClaw 2026.12.20 (npm, Node.js 24.21), `@browz/mcp` 0.1.4 and Browz 0.1.12 (a
headless `browz-mcp serve` agent, scratch data folder). The Gateway, `openclaw tui`, `openclaw agent` and the table
above ran with a scripted model. `run.mjs` ran with a real one, Claude Haiku through OpenClaw's
[Claude CLI backend](https://docs.openclaw.ai/gateway/cli-backends), with Browz open and with it closed.
Not tested: the dashboard, chat channels, the OpenClaw desktop apps, Windows and Linux.

## Good to know

- Anyone who can message your OpenClaw can ask it to use Browz, with the sign-ins of the profiles it can reach. For
  real limits, use a local agent key instead of the owner's token
  (`npx -y @browz/mcp agent-token create --data ~/.browz --name openclaw --profiles own --sites example.com` prints it
  once). Save it to a file only you can read and add `--env BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>` to `openclaw mcp add`.
  Browz then enforces the key's profiles and sites.
- Blocking single tools is weaker: with `browz_session_open` and `browz_navigate` blocked, the model created a
  profile, opened the page in a new tab and finished the task. To take Browz away, use `tools.deny: ["browz__*"]`.
- OpenClaw names an MCP tool `<server>__<tool>`: `browz__browz_navigate`. With many tools it gives the model only
  the names, and calls go through `dispatch_action`; that is normal.
- To keep a sign-in between tasks, ask for a persistent session with a name ("use the Browz identity research-1").
  Without an account, Browz keeps up to 3 profiles on a computer.
- A person completes CAPTCHAs; Browz never solves them. Use it only on sites whose terms allow automated access.
- Agent guide: [gobrowz.com/docs/ai-agents](https://gobrowz.com/docs/ai-agents?ref=gh-recipes).
