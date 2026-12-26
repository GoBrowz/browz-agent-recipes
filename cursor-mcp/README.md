# Cursor + Browz MCP

Let Cursor's agent open pages in an isolated Browz browser: check a local dev server, reproduce a
bug report, or read a page behind a sign-in you complete yourself.

## What it does

- `.cursor/mcp.json` adds the Browz MCP server to the project.
- `.cursor/rules/browz.mdc` is a project rule the agent picks up for any task that opens a web page:
  one `browz_session_open` session per task, `browz_snapshot` to read, `browz_act` to click and type,
  `browz_request_human` for sign-ins, `browz_session_close` at the end.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- Cursor, and Node.js 20 or later for `npx`. Without Node, set `command` to the binary inside the
  app (`/Applications/Browz.app/Contents/Resources/browz-mcp` on macOS) and `args` to `[]`.

## Run it

1. Copy the `.cursor` folder into your project's root (merge it with an existing one).
2. In Cursor (the app is now called Grok Build), open *Customize › MCPs* and check that `browz` is listed and enabled. The first start
   downloads `@browz/mcp` from npm.
3. In the agent chat, ask for example:

   > Start my dev server, then use Browz to open http://localhost:3000, click "Sign up", and tell me
   > whether the form shows an error for an empty email. Take a screenshot.

`npx -y @browz/mcp setup cursor --write` writes the same server entry into Cursor's global config
instead (it keeps your other servers and saves the old file next to it).

## Expected output

The agent lists the Browz tools in its tool calls (`browz_session_open`, `browz_navigate`,
`browz_snapshot`, `browz_act`, `browz_screenshot`, `browz_session_close`) and answers with what the
page showed, plus the screenshot.

## Good to know

- The config is the standard MCP `mcpServers` shape that Cursor documents, and the same server
  command runs end to end in [claude-code-mcp](../claude-code-mcp/).
- Your plan sets how many sessions run at once (Free 2). Close sessions when the task is done.
- A person completes CAPTCHAs; Browz never solves them. Use it only on sites whose terms allow automated access.

## Guide

- Browz for Cursor on gobrowz.com: [gobrowz.com/browz-for-cursor](https://gobrowz.com/browz-for-cursor?ref=gh-recipes).
