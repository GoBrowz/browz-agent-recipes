# Codex + Browz MCP: one isolated browser per task

Give [Codex](https://learn.chatgpt.com/docs/extend/mcp) a real browser for each task it does, with
its own cookies and storage, plus a consistent fingerprint, wiped when the task ends. The same
configuration is read by the Codex CLI, the IDE extension and the ChatGPT desktop app.

## What it does

- `.codex/config.toml` adds the Browz MCP server to this project, gives Codex eight of its tools
  (session, page and hand-off tools) and leaves out the ones that list, change or delete profiles.
- `AGENTS.md` tells Codex how to browse: open a `browz_session_open` session per task, read with
  `browz_snapshot`, act with `browz_act`, hand sign-ins to you with `browz_request_human`, and close
  the session with `browz_session_close`.
- `try-it.sh` runs a sample prompt with `codex exec`.
- `check.mjs` tests the whole setup without an OpenAI account, with a scripted stand-in for the model.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
  The MCP server reads the app's own token from its data folder, so no token goes in any config. A Browz
  account is optional for local use.
- Codex (`npm install -g @openai/codex`) and Node.js 20 or later (for `npx`). Without Node, set
  `command` to the binary inside the app
  (`/Applications/Browz.app/Contents/Resources/browz-mcp` on macOS) and `args` to `[]`.

## Run it

```sh
cd codex-mcp
# no sign-in and no key: should print "ok": true
node check.mjs
# once
codex login
# the sample prompt with your Codex model
./try-it.sh
```

Or run `codex` in this folder, trust the project when asked, and type the prompt in `prompt.txt`:

> Using Browz, in one isolated session of its own: open https://example.com, tell me the page title
> and the text of its only link, take a screenshot, then close the session.

For your own project, copy `.codex/config.toml` and the `AGENTS.md` section into it. To have Browz in
every project, with all its tools, run this once instead:

```sh
codex mcp add browz -- npx -y @browz/mcp
```

Then add `required = true` under `[mcp_servers.browz]` in `~/.codex/config.toml`, so that Codex waits for Browz. For
`codex exec`, also add `default_tools_approval_mode = "approve"`; it lets Codex use every Browz tool without asking. To check,
type `/mcp` inside Codex: it should say `browz: connected (39 tools)`. `codex mcp list` shows only the saved entry.

## Expected output

`node check.mjs` prints one line (shortened here):

```json
{"client":"codex","mode":"scripted-model","ok":true,"calls":["browz_session_open","browz_navigate","browz_snapshot","browz_session_close"],"title":"Example Domain","cleanup":"cleaned","answer":"The page title is Example Domain."}
```

With a model, Codex makes the same calls, plus `browz_screenshot`, and answers in its own words.

Run on 24 Dec 2026 with Codex CLI 0.180.0 against Browz 0.1.12 (a headless `browz-mcp serve` agent,
scratch data folder), with `check.mjs`: the real `codex exec`, this `config.toml`, the MCP server and the
browser, and a scripted model. `try-it.sh` uses the same configuration and needs a Codex sign-in; it was
not run with an OpenAI model for this release.

## Good to know

- Codex reads `.codex/config.toml` only in a project you trust. `try-it.sh` passes `--trust`, which
  saves that choice for this repository.
- `required = true` makes Codex wait for the server and stop with an error when it does not start.
  Without it, Codex waits only a second for optional servers when it builds the first tool list.
- `default_tools_approval_mode = "approve"` runs the eight tools without asking; `"prompt"` asks you
  about each call. `codex exec` cannot ask, so it needs `"approve"`. Without it the call ends with
  `MCP tool call cancelled: interactive approval is unavailable in exec mode`, and `codex exec` still exits
  with code 0. `approval_policy = "never"` does not help: it refuses the same calls.
- In a script, add `--json` and look for `"status":"failed"` on `mcp_tool_call` items instead of relying on the
  exit code. Outside a Git repository, `codex exec` also needs `--skip-git-repo-check`.
- Codex passes only a few environment variables on to MCP servers. `env_vars` names the `BROWZ_*` ones
  to let through, such as `BROWZ_LOCAL_AGENT_TOKEN_FILE`.
- For real limits, give Codex a local agent key instead of the owner's token
  (`npx -y @browz/mcp agent-token create --data ~/.browz --name codex --profiles own --sites example.com` prints it once; save
  it to a file only you can read, then set `BROWZ_LOCAL_AGENT_TOKEN_FILE=<file>`). Browz enforces the
  key's scopes, profiles and sites, and logs its calls. `--data` is the desktop app's data folder: `~/.browz` on Mac and Linux, `%USERPROFILE%\.browz` on Windows (`$env:USERPROFILE\.browz` in PowerShell).
- To keep a sign-in between tasks, ask for a persistent session with a name ("use the Browz identity
  research-1"): the same profile, with its cookies and proxy, comes back each time.
- A person completes CAPTCHAs; Browz never solves them. Use it only on sites whose terms allow
  automated access.
- Guide: [gobrowz.com/integrations/ai-agents/codex-cli](https://gobrowz.com/integrations/ai-agents/codex-cli?ref=gh-recipes).
