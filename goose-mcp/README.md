# Goose + Browz MCP: one isolated browser per task

Give [Goose](https://goose-docs.ai/docs/getting-started/using-extensions) a real browser for each task it does, with
its own cookies and storage, wiped when the task ends. Goose calls MCP servers *extensions*.

## Add Browz to Goose

Install the Browz app and open it ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)). Local use
needs no account and no token. You also need Node.js 20 or later, for `npx`.

Run `goose configure`, choose **Add Extension**, then **Command-line Extension**, and answer:

| Goose asks | Type |
|---|---|
| What would you like to call this extension? | `browz` |
| What command should be run? | `npx -y @browz/mcp` |
| Please set the timeout for this tool (in secs) | `300` (Enter alone does not accept the number shown) |
| Enter a description for this extension | `Browz browser` (it cannot be empty) |
| Would you like to add environment variables? | No |

Or put the same thing under `extensions:` in `~/.config/goose/config.yaml`:

```yaml
extensions:
  browz:
    enabled: true
    type: stdio
    name: browz
    description: Browz browser
    cmd: npx
    args: ["-y", "@browz/mcp"]
    timeout: 300
```

Then start `goose session` and ask:

> Using Browz, open https://example.com in a session of its own, tell me the page title, then close the session.

To try it once without saving anything:

```sh
goose session --with-extension "browz:npx -y @browz/mcp"
```

## Run it with nobody there

```sh
cd goose-mcp
# no model key: should print "ok": true
node check.mjs
# the sample task with your Goose model
node run.mjs
# your own task
node run.mjs "Using Browz, open https://example.org in a session of its own and tell me what the page is for."
```

- `browz.yaml` is a Goose recipe with eight Browz tools and without Goose's own shell and file tools. You can also
  run it directly: `goose run --recipe browz.yaml`.
- `run.mjs` runs that recipe and exits 1 when the browser work did not happen.
- `check.mjs` tests all of it with a scripted stand-in for the model.

**Do not rely on the exit code of `goose run` alone.** What Goose 1.64.0 did here:

| Situation | `goose run` | `run.mjs` |
|---|---|---|
| Goose's default mode (`auto`) | works, asks nothing, exit 0 | exit 0 |
| `GOOSE_MODE` is `approve` or `smart_approve` | stops at the first Browz call that needs approval, exit 1 | sets `auto` for its own run |
| Browz is closed | `Browz is not open` (before 0.1.14: `no Browz agent is reachable`), **exit 0** | exit 1 |
| The extension did not start | `Failed to start extension 'browz'`, goes on without it, **exit 0** | exit 1 |

## Expected output

`node check.mjs` prints one line (shortened here):

```json
{"client":"goose","mode":"scripted-model","ok":true,"calls":["browz_session_open","browz_navigate","browz_snapshot","browz_session_close"],"title":"Example Domain","cleanup":"cleaned","answer":"The page title is Example Domain."}
```

`node run.mjs` with a model:

```text
The page title of https://example.com is **"Example Domain"**.

I ran this in its own Browz session, an ephemeral profile. The session is closed and its profile was wiped.
```

Run on 25 Dec 2026 on a Mac with the Goose CLI 1.64.0, `@browz/mcp` 0.1.4 and Browz 0.1.12 (a headless
`browz-mcp serve` agent, scratch data folder). `goose configure`, `goose session` and the table above ran with a scripted
model. `run.mjs` ran with a real one, Claude Haiku through Goose's
[Claude ACP provider](https://goose-docs.ai/docs/guides/acp-providers), with Browz open and with it closed.
Not tested: Goose Desktop, Windows and Linux.

## Good to know

- In the default mode Goose runs every tool without asking, Browz and shell alike. To be asked, type `/mode approve` in a
  session. **Always Allow** is saved for that one tool and also counts in later `goose run` calls.
- `browz.yaml` limits what Goose offers the model. An ACP provider such as Claude Code brings its own tools as well,
  a shell included; limit those in that tool.
- Goose names an MCP tool `<extension>__<tool>`: `browz__browz_navigate`.
- For real limits, use a local agent key instead of the owner's token
  (`npx -y @browz/mcp agent-token create --data ~/.browz --name goose --profiles own --sites example.com` prints it once).
  Save it to a file only you can read and set `BROWZ_LOCAL_AGENT_TOKEN_FILE` to that file under `envs`. Browz then
  enforces the key's profiles and sites.
- To keep a sign-in between tasks, ask for a persistent session with a name ("use the Browz identity research-1").
  Without an account, Browz keeps up to 3 profiles on a computer.
- A person completes CAPTCHAs; Browz never solves them. Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/ai-agents/goose](https://gobrowz.com/integrations/ai-agents/goose?ref=gh-recipes).
