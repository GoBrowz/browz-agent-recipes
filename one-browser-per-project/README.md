# One browser per project: keep each project signed in to its own account

*"Each of my projects belongs to another client, with another account on the same websites. How do I stop my coding agent from using the wrong one?"*

*"Two agents run my app on `localhost:3000` and `localhost:3001`. Why does signing in to one sign me out of the other?"*

Both have a free answer that needs nothing from us. *(We make [Browz](https://gobrowz.com/?ref=gh-recipes), a browser for agents. It comes last here, with
what it adds and what it does not.)*

| You want | Do this |
|---|---|
| **A separate signed-in browser for each project** | Add [Playwright MCP](https://github.com/microsoft/playwright-mcp) to the project. It already keeps one browser profile for each project folder |
| **The same sign-in in a second worktree, or after moving the folder** | Give the profile a folder with a name: `--user-data-dir`, [below](#1-give-the-project-its-browser) |
| **Two tasks in one project at the same time** | Give each a signed-in copy, [below](#2-two-tasks-in-one-project) |
| **Two copies of your app on localhost, in one browser** | Open them as `a.localhost:3000` and `b.localhost:3001`, [below](#3-two-apps-on-localhost) |

Your client's own built-in browser may still share one set of sign-ins between projects, so tell the agent which browser to use, [below](#tell-the-agent).

## 1. Give the project its browser

This script writes the config files for you. Without `--write` it only shows them:

```sh
git clone https://github.com/GoBrowz/browz-agent-recipes
cd browz-agent-recipes/one-browser-per-project
# the project's folder, and a name for its browser
node add-browser.mjs ~/work/acme acme
node add-browser.mjs ~/work/acme acme --write
# or only for some clients
node add-browser.mjs ~/work/acme acme --write --only claude,codex
```

It keeps your other settings and leaves an existing server called `browser` alone. Or paste the lines yourself, with your own full path. **Do not write `~`:** Playwright MCP
does not turn it into your home folder. In our test it made a folder called `~` inside the project, with the sign-ins in it.

**Claude Code**, and VS Code's Copilot agents: `.mcp.json`

```json
{ "mcpServers": { "browser": { "type": "stdio", "command": "npx",
  "args": ["-y", "@playwright/mcp@latest", "--user-data-dir", "/Users/you/.agent-browsers/acme"] } } }
```

**Cursor**: the same text in `.cursor/mcp.json`

**Codex**: `.codex/config.toml`. Codex reads it only in a project you have marked as trusted.

```toml
[mcp_servers.browser]
command = "npx"
args = ["-y", "@playwright/mcp@latest", "--user-data-dir", "/Users/you/.agent-browsers/acme"]
startup_timeout_sec = 60
required = true
```

**OpenCode 2**: `opencode.json`. (Version 1 has the servers directly under `mcp`, without `servers`.)

```json
{ "mcp": { "servers": { "browser": { "type": "local",
  "command": ["npx", "-y", "@playwright/mcp@latest", "--user-data-dir", "/Users/you/.agent-browsers/acme"] } } } }
```

Then, once for each project: start the agent there, approve the new server if it asks, have it open the site, and **sign in yourself in the window that appears**.

- **Keep the browser folder private and outside the project.** Whoever has it has your sign-ins. The files above hold a path from your computer, so leave them out of a
  repository you share.
- **Do not add a second `browser` for all projects** in your user settings. An agent that sees two may pick the wrong one.
- **Signed out again after a restart?** Some sites set a cookie without an expiry date, and Chrome drops it: [the fix](../stay-signed-in/#the-cookie-that-disappears).

### Which of these we ran

| | What we did | Documentation |
|---|---|---|
| Claude Code 2.1.358 | ran it: two projects at once, each on its own account | [project scope](https://code.claude.com/docs/en/mcp#project-scope) |
| Codex 0.180.0 | the same | [MCP](https://developers.openai.com/codex/mcp) |
| OpenCode 2.6.7 | the same | [MCP servers](https://opencode.ai/docs/mcp-servers) |
| Cursor | **only the start:** its command-line agent (2026.12.23) read the file and listed the 25 browser tools. No agent opened a page | [MCP](https://cursor.com/docs/mcp) (now leads to the Grok Build documentation) |
| VS Code | **not run,** from the documentation: Copilot reads `.mcp.json` in the workspace root. `.vscode/mcp.json` belongs to the older Local agent | [MCP configuration](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) |

### Tell the agent

Put this in the project's `CLAUDE.md` or `AGENTS.md`, with your own names. It is an instruction, not a lock:

```md
For websites, use only the `browser` MCP server, not a built-in browser.
This project belongs to the account "acme". Before you change anything on a site, read the account name on the page.
If it is another one, or nobody is signed in, stop and tell me.
```

### Unattended runs

The first turn can start before `npx` has the browser ready, and the run then goes on without it and ends with exit code 0:

- **Claude Code:** set `CLAUDE_CODE_MCP_STARTUP_WAIT_MS=60000` for `claude -p`, and allow the tools with `--allowedTools mcp__browser`.
- **Codex:** `required = true`, above, waits. `codex exec` also needs `default_tools_approval_mode = "approve"` in the same section, which allows every tool of that server.
- **OpenCode 2:** it waits two seconds. Run `opencode mcp list` in the project until it says `✓ browser  connected`; after that it remembers the tools.

## 2. Two tasks in one project

Chrome lets one browser use a profile at a time. The second task gets:

```text
Error: Browser is already in use for …, use --isolated to run multiple instances of the same browser
```

The first one carries on undisturbed, and the second works once the first browser has closed. If they have to run together:

- **A signed-in copy for each task.** Save the sign-in once: start Playwright MCP with `--caps=storage` and have the agent call `browser_storage_state`. Then start the tasks with
  `--isolated --storage-state=/full/path/acme.json`. Nothing they change in the browser is saved back. The file is as good as your password, and Playwright MCP saves it
  inside the folder it was started in, so move it out of the project.
- **No sign-in needed?** `--isolated` alone.
- **One shared browser, or an account for each agent:** [two-accounts-side-by-side](../two-accounts-side-by-side/).

**Worktrees.** Without `--user-data-dir`, a new worktree is a new folder, so it gets a new, signed-out browser. With it, all worktrees share the sign-in, and only one of them can use it at a time.

## 3. Two apps on localhost

[Cookies do not know about ports](https://www.rfc-editor.org/rfc/rfc6265#section-8.5). To a browser, `localhost:3000` and `localhost:3001` are one site with one set of cookies, so the second sign-in
overwrites the first when both apps use the same cookie name, as two copies of one app do.

With a browser for each project, from step 1, the problem is gone. When both have to be open in one browser, give each its own name:

```text
http://a.localhost:3000
http://b.localhost:3001
```

There is nothing to install or to add to your hosts file: Chrome sends every name that ends in `.localhost` to your own computer. In our tests both sign-ins then stayed. Three things to know:

- **Cookies with `Domain=localhost`** were refused on `a.localhost`, and the sign-in failed. Leave the domain out. `Secure` cookies worked, without https.
- **The development servers of Vite 8.4, Next.js 16.5 and webpack 6.4 answered** on `a.localhost` with their default settings. Another server may have a list of allowed hosts to add it to.
- **A sign-in through Google or GitHub, or CORS rules,** may name `localhost:3000` exactly. Add the new address there. We did not test that.

This keeps apart what runs on your computer. For two accounts on one shared test server, use two browsers.

## Check it on your computer

Node.js 20.11 or later and installed Chrome. Everything runs headless, on a made-up site, in temporary folders:

```sh
npm install
# the browser part, about two minutes
npm test
# the config files, with the clients you have installed; no model, no key
npm run test:clients
```

```text
1. Two projects, a browser folder each, both open
ok   project bolt before its own sign-in: nobody
ok   project acme: amber
ok   project bolt: birch

2. Both closed and started again
ok   project acme: amber
ok   project bolt: birch

3. A second task in project acme while the first is still open
ok   the second task: Browser is already in use
ok   the first task: amber
ok   the second task, once the first has closed: amber

4. The same, with a signed-in copy for each task (--isolated --storage-state)
ok   two tasks at once: amber and amber

5. No folder named: Playwright MCP picks one for each project folder
ok   project bolt: nobody
ok   project acme after a restart: amber
ok   a second worktree of acme: nobody

6. Two apps on localhost, in one browser
ok   localhost and localhost, first app after signing in to the second: nobody
ok   localhost and localhost, second app: birch
ok   a.localhost and b.localhost, first app after signing in to the second: amber
ok   a.localhost and b.localhost, second app: birch
```

## When Browz helps

The steps above are enough for most people. In them, your config and your instructions decide which browser an agent uses. [Browz](https://gobrowz.com/?ref=gh-recipes) is worth installing when that is not
enough, for example when you look after many client accounts:

- **One app shows every project's browser** as a profile with a name. You sign in there.
- **A key for each project.** Give the agent in project acme a key that opens the profile acme. Browz refuses it on every other profile, whatever the model was told.
- **A proxy saved with the profile,** if a client's account needs one. If it does not answer, the profile does not open.

It is closed source, with a [free plan](https://gobrowz.com/pricing?ref=gh-recipes): up to 3 profiles without an account, 5 with one.
[Download it](https://gobrowz.com/download?ref=gh-recipes) (now 0.1.12 for Mac and Windows, 0.1.13 for Linux), open it, make a profile, sign in there,
close the profile and copy its id. Then:

```sh
# prints the key once. Save it in a file that only you can read, outside the project
npx -y @browz/mcp agent-token create --name acme --profiles <profile id> --data ~/.browz
# in PowerShell on Windows, end with: --data $env:USERPROFILE\.browz
```

```json
{ "mcpServers": { "browz": { "type": "stdio", "command": "npx", "args": ["-y", "@browz/mcp"],
  "env": { "BROWZ_LOCAL_AGENT_TOKEN_FILE": "/Users/you/.agent-keys/acme" } } } }
```

With such a key the agent starts its profile with `browz_profile_start`. `browz_session_open` answers that this key cannot create profiles. The key works for 30 days.

**What Browz does not do**

- **Two tasks in one project:** they do not get a browser each. With one key, the second task landed in the first one's tab and changed its page. Let them take turns.
- **Two apps on localhost** share cookies inside one Browz profile as well. Use the names from step 3.
- **It is not another computer.** Two profiles on one machine still share most of what a page can read about the hardware.
- **It does not change a site's rules** on multiple accounts or automated access. Use accounts you may use.
- **A key covers Browz, not your files.** An agent with a shell can read another project's key, or its browser folder.

Two agents with a key and a proxy each, checked from the site's own log: [two-accounts-side-by-side](../two-accounts-side-by-side/).

## What was run

On 26 December 2026, on an Apple silicon Mac with macOS 26.6 and Chrome 159, headless, Playwright MCP 0.0.88. Scripts made the calls; no model took part.

- `npm test`, and `npm run test:clients` with Claude Code, Codex and OpenCode as in the table. The site's log decided which account a project was on.
- The same three clients with no folder named: also one account for each project.
- By hand: the `~` folder, the three development servers, the cookie rules, Cursor's `mcp list-tools`.
- Browz 0.1.12, its agent started without the window: two profiles, two keys, both open at once, each on its own account and refused on the other's, still signed in after a restart, and the second task above. No proxy this time.

Not run: Windows, Linux, a window on screen, a sign-in by a person, real websites, the built-in browsers of these clients.

These tools change quickly. If something here is out of date, please [open an issue](https://github.com/GoBrowz/browz-agent-recipes/issues).
