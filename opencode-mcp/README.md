# OpenCode + Browz MCP: one isolated browser per task

Give [OpenCode](https://opencode.ai/docs/mcp-servers/) a real browser for each task it does, with
its own cookies and storage, plus a consistent fingerprint, wiped when the task ends. It works with
whichever model you use in OpenCode.

*For OpenCode 2 (checked with 2.6.7 on 26 December 2026). Still on version 1? Use [the files from before](https://github.com/GoBrowz/browz-agent-recipes/tree/9de4b3e/opencode-mcp).
A separate browser for each project, also without Browz: [one-browser-per-project](../one-browser-per-project/).*

## What it does

- `opencode.json` adds the Browz MCP server to this project and allows eight of its tools (session, page
  and hand-off tools). Everything else is denied, OpenCode's shell and file tools included, so this
  folder is a browsing agent and nothing more.
- `AGENTS.md` tells the agent how to browse: open a `browz_session_open` session per task, read with
  `browz_snapshot`, act with `browz_act`, hand sign-ins to you with `browz_request_human`, and close
  the session with `browz_session_close`.
- `try-it.sh` waits until Browz has connected, then runs a sample prompt with `opencode run`.
- `check.mjs` tests the whole setup without a model key, with a scripted stand-in for the model.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
  The MCP server reads the app's own token from its data folder, so no token goes in any config. A Browz
  account is optional for local use.
- OpenCode 2 (`npm install -g @opencode/cli`) and Node.js 20 or later (for `npx`). Without Node, set
  `command` to the binary inside the app
  (`["/Applications/Browz.app/Contents/Resources/browz-mcp"]` on macOS).

## Run it

```sh
cd opencode-mcp
# no key: should print "ok": true
node check.mjs
# the sample prompt with your default model
./try-it.sh
# or another one, opencode models lists them
./try-it.sh -m <provider>/<model>
```

Or run `opencode` in this folder and type the prompt in `prompt.txt`:

> Using Browz, in one isolated session of its own: open https://example.com, tell me the page title
> and the text of its only link, take a screenshot, then close the session.

For your own project, copy the `mcp` block into its `opencode.json` and the `AGENTS.md` section into its
`AGENTS.md`. Leave out the `permissions` block if the agent should keep its other tools.

## Expected output

`node check.mjs` prints one line (shortened here):

```json
{"client":"opencode","mode":"scripted-model","ok":true,"calls":["browz_session_open","browz_navigate","browz_snapshot","browz_session_close"],"title":"Example Domain","cleanup":"cleaned","answer":"The page title is Example Domain."}
```

With a model, the answer looks like this:

```text
- Page title: Example Domain
- Only link text: Learn more
- Screenshot taken (image captured by Browz; I can't display images in this session). Isolated ephemeral session closed.
```

Run on 26 Dec 2026 with OpenCode 2.6.7 against the released Browz 0.1.12 for macOS (its agent started without the window,
scratch data folder): `check.mjs` with these files as they are, with the scripted model. No real model has run them on
OpenCode 2 yet. The answer above is from 23 Dec 2026, OpenCode 1.19.6 and its free `opencode/big-pickle`.

## Good to know

- **The first turn can start without the browser.** OpenCode 2 waits two seconds for a new server, and `npx` often needs longer. In our
  tests `opencode run` then went ahead with no Browz tools and still ended with exit code 0. After Browz has connected once in a
  project, OpenCode remembers its tools: run `opencode mcp list` until it says `✓ browz  connected`. The first try can answer
  `No MCP servers configured`. That command leaves OpenCode's background service running; `opencode service stop` ends it.
- **Coming from version 1?** The old `mcp` and `permission` blocks still loaded in our test. OpenCode's
  [migration guide](https://opencode.ai/docs/migrate-v1) turns the old `timeout` into a limit for every call too, so `60000` would also cut
  off a wait for a person after a minute. This file sets only the time to start and to list the tools.
- OpenCode names an MCP tool `<server>_<tool>`, so `browz_navigate` of the server `browz` is
  `browz_browz_navigate`. Permission rules use those names, and the last rule that matches wins.
- Give the agent the tools it needs and no more. While we built this recipe, a model that still had the
  shell fetched the page with `curl` in the middle of the task, outside the Browz profile and its proxy.
  The first rule, which denies everything, prevents that. It also turns off OpenCode's Code Mode for this
  folder, so the model sees the eight tools by name.
- For real limits, give OpenCode a local agent key instead of the owner's token
  (`npx -y @browz/mcp agent-token create --data ~/.browz --name opencode --profiles own --sites example.com` prints it once;
  save it to a file only you can read, then set `BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>`). Browz enforces
  the key's scopes, profiles and sites, and logs its calls. `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell).
- To keep a sign-in between tasks, ask for a persistent session with a name ("use the Browz identity
  research-1"): the same profile, with its cookies and proxy, comes back each time.
- A person completes CAPTCHAs; Browz never solves them. Use it only on sites whose terms allow
  automated access.
- Agent guide: [gobrowz.com/docs/ai-agents](https://gobrowz.com/docs/ai-agents?ref=gh-recipes).
