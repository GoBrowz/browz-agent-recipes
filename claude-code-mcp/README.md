# Claude Code + Browz MCP: one isolated browser per task

Give Claude Code a real browser for each task it does, with its own cookies and storage, plus a
consistent fingerprint, wiped when the task ends.

## What it does

- `.mcp.json` adds the Browz MCP server to this project (Claude Code reads it from the project root).
- `CLAUDE.md` tells Claude Code how to browse: open a `browz_session_open` session per task, read with
  `browz_snapshot`, act with `browz_act`, hand sign-ins to you with `browz_request_human`, and close
  the session with `browz_session_close`.
- `try-it.sh` runs a sample prompt non-interactively, with only the Browz tools allowed.

Copy `.mcp.json` and the `CLAUDE.md` section into your own project, or add the server for every
project with:

```sh
claude mcp add --scope user browz -- npx -y @browz/mcp
```

Without `--scope user`, Claude Code adds it for the current folder only.

`claude -p` cannot ask you to allow a call. Without `--allowedTools mcp__browz` (`try-it.sh` passes it), it refuses each one (`Claude requested
permissions to use mcp__browz__browz_session_open, but you haven't granted it yet.`) and still ends with exit code 0. In a script, add
`--output-format json` and check that `permission_denials` is empty.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)). The MCP
  server reads the app's own Local API token from its data folder, so no token goes in any config.
- A Browz account is optional for local use: this recipe works while the app shows its sign-in
  screen. An account adds sync across computers, teams and the hosted MCP server for cloud agents.
- [Claude Code](https://docs.claude.com/en/docs/claude-code) and Node.js 20 or later (for `npx`).
  Without Node, point `command` at the binary inside the app instead, e.g.
  `/Applications/Browz.app/Contents/Resources/browz-mcp` on macOS.

## Run it

```sh
cd claude-code-mcp
./try-it.sh
```

Or open Claude Code in this folder (`claude`), approve the `browz` server when asked, and type the
prompt in `prompt.txt`:

> Using Browz, in one isolated session of its own: open https://example.com, tell me the page title
> and the text of its only link, take a screenshot, then close the session.

**Check that the rules load.** The sample prompt spells out every step, so it works even when Claude Code does not read
`CLAUDE.md`. Ask something that does not mention Browz:

```sh
claude -p "What is the page title of https://example.com, and what does its only link say?" \
  --mcp-config .mcp.json --strict-mcp-config --allowedTools mcp__browz \
  --output-format stream-json --verbose | grep -o '"name":"mcp__browz__[a-z_]*"'
```

You should see `browz_session_open` first and `browz_session_close` last. If you see nothing, `CLAUDE.md` was not loaded:

- **The folder is inside a session's scratchpad** (`…/claude/<project>/<session id>/scratchpad/…`, where Claude Code may put a repository
  it cloned for you). Claude Code does not load a `CLAUDE.md` from there. Move the folder somewhere else, such as your home folder.
- **It was started with `--bare` or `--safe-mode`**, which skip `CLAUDE.md`.
- **You are in another folder.** Start Claude Code in the folder that holds `CLAUDE.md`, or below it.

`claude -p … --debug-file debug.txt` writes the reason to `debug.txt`: search it for `not loading`. For an unattended job, do not depend on
the folder: pass the rules with `--append-system-prompt "$(cat CLAUDE.md)"`, as [stay-signed-in](../stay-signed-in/) does.

## Expected output

Claude Code calls `browz_session_open`, `browz_navigate`, `browz_snapshot`, `browz_screenshot` and
`browz_session_close`, then answers along these lines:

```text
- Page title: Example Domain
- Link text: "Learn more" (the only link on the page)
- Screenshot: shows the "This domain is for use in documentation examples…" notice
- Session: ephemeral session as_…, profile p…; closed, and Browz reported the profile cleaned up.
```

Run on 24 Dec 2026 with Claude Code 2.1.357 (Claude Haiku 5.5) and the released Browz 0.1.12, against a scratch data folder.
`try-it.sh`: three runs, each with one session, opened and closed. The check above: in this folder, all three runs used a Browz session
and closed it; in a copy inside a session's scratchpad, none of three used Browz. Not run: the interactive window. First verified
on 12 Nov 2026 with Browz 0.1.8.

## Good to know

- Your plan sets how many sessions run at once (2 on Free, 5 on Pro 20, and more on larger plans; see
  [sessions](https://gobrowz.com/docs/ai-agents?ref=gh-recipes)). Close sessions you are done with; an ephemeral
  session left open is wiped after `ttlMinutes` (default one day).
- A session with no proxy uses this computer's IP. Pass `"proxy": "pool"` (or a `proxyId`) to
  `browz_session_open` to give each task its own exit.
- A person completes CAPTCHAs; Browz never solves them. When a page asks for a person, the agent hands the window to you.
- Use it only on sites whose terms allow automated access.

## Guide

- Claude Code on gobrowz.com: [gobrowz.com/integrations/ai-agents/claude-code](https://gobrowz.com/integrations/ai-agents/claude-code?ref=gh-recipes).
