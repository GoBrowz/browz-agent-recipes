# Which browser MCP server for which job? Playwright MCP, Chrome DevTools MCP and Browz

*Checked on 25 December 2026: Playwright MCP 0.0.88, Chrome DevTools MCP 1.17.0, Browz 0.1.12. **We make Browz**, so every statement below links to the official
documentation or to a test you can run. For most of the jobs in the table we recommend a free, open-source server, not ours.*

**Short answer**

- **Testing your own site, or any one-off browsing: [Playwright MCP](https://github.com/microsoft/playwright-mcp).**
- **Finding out why a page is slow or broken: [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp).**
- **One account you stay signed in to: either of those two**, with a saved profile.
- **Several signed-in accounts at once, each with its own proxy, kept apart by the software and not only by your prompt: [Browz](https://gobrowz.com/?ref=gh-recipes).**

You can install more than one: each keeps its own profiles by default.

## By job

| Job | Playwright MCP | Chrome DevTools MCP | Browz | Use |
|---|---|---|---|---|
| **Test your own site** | Chrome, Edge, Firefox and WebKit; device emulation; optional test assertions [[1]](#sources) | Officially supports only Chrome and Chrome for Testing; emulation, Lighthouse audits [[2]](#sources)[[3]](#sources) | Opens and clicks through pages; no test tools [[4]](#sources) | **Playwright MCP** |
| **Debug a page** | Console and network requests, traces [[1]](#sources)[[T1]](#what-we-tested) | Console, network, performance traces, memory snapshots [[3]](#sources)[[T1]](#what-we-tested) | No console, network or performance tool [[4]](#sources) | **Chrome DevTools MCP** |
| **Stay signed in to one account** | Saved profile for each project by default [[1]](#sources) | Saved profile by default, one for all projects [[5]](#sources) | Saved profile for each name you give [[T2]](#what-we-tested) | **Either free one** |
| **Work in the Chrome you use every day** | Yes, with its extension [[6]](#sources) | Yes, with `--autoConnect` [[5]](#sources) | No, it has its own profiles | **Either free one** |
| **Several agents in one signed-in account** | Yes: the extension gives each client its own tabs [[6]](#sources) | Yes, on one shared server, by page id [[5]](#sources) | No, a second session on the same profile is refused [[T3]](#what-we-tested) | **Either free one** |
| **Several accounts at once** | One server entry and folder for each account [[1]](#sources) | One server entry and folder for each account [[7]](#sources) | One server, a profile for each account; a key can limit an agent to its own [[T3]](#what-we-tested) | Two accounts: free. More, or a mix-up would hurt: **Browz** |
| **A proxy for each account** | `--proxy-server`, one for each server entry; passwords work [[1]](#sources)[[T4]](#what-we-tested) | `--proxyServer`, one for each server entry; a proxy with a password failed [[7]](#sources)[[T4]](#what-we-tested) | Saved with the profile; passwords work [[T3]](#what-we-tested) | One proxy: **Playwright MCP**. One for each account: **Browz** |
| **Unattended runs** | `--headless`; closes the browser after an hour idle [[1]](#sources) | `--headless`; idle limit optional [[7]](#sources) | `browz-mcp serve`, headless; can sign in with a [stored password](../stored-sign-in/) | No sign-in: **either free one**. A sign-in with nobody there: **Browz** |

## When the free servers are the better choice

- **You test or debug what you build.** Browz has no tool for the console, the network or performance, and it does not open Firefox or WebKit.
- **You need one browser and one account.** A saved profile is enough. If you still get signed out, try the [free fixes](../stay-signed-in/) first.
- **You want your own Chrome**, with the sign-ins and tabs you already have.
- **You want open source.** Playwright MCP has the Apache-2.0 licence and Chrome DevTools MCP BSD-3-Clause. Browz is a closed-source app with a
  [free plan](https://gobrowz.com/pricing?ref=gh-recipes): 5 profiles, and 2 agent sessions open at once. Without an account it keeps up to 3 profiles.
- **You want nothing extra to install.** Both start with `npx` and use your Chrome. Browz is an app that has to be installed and running.

## When Browz is worth installing

- **Several accounts, side by side.** You can do this with the free servers: one entry for each account, each with its own `--user-data-dir`. Your instructions then keep an agent from
  picking up the wrong one. With Browz, each agent's key opens its own profile and is refused on the others: [two-accounts-side-by-side](../two-accounts-side-by-side/).
- **A proxy that belongs to the account.** It is saved with the profile. If the proxy does not answer when the profile opens, Browz refuses to open it instead of using your own connection.
- **Signing in with nobody there.** The agent fills in a password and an authenticator code stored in Browz and never sees them: [stored-sign-in](../stored-sign-in/). Playwright
  MCP can hide passwords from the model too, with `--secrets`; its documentation calls that a convenience, not a security feature [[1]](#sources).
- **A person has to step in.** `browz_request_human` pauses the agent until you finish: [human-handoff](../human-handoff/), which also shows the free ways.

What Browz does not do: two profiles on one computer still share most of what a page can read about the hardware, and separate profiles do not change a site's rules on multiple accounts.

## Limiting which sites an agent can open

None of the three lists is a complete fence.

- **Playwright MCP**: `--allowed-origins` "does not serve as a security boundary and does not affect redirects" [[1]](#sources).
- **Chrome DevTools MCP**: `--allowedUrlPattern` blocks page loads and the requests a page makes [[7]](#sources). By its description this is the widest of the three. It needs Chrome 149 or later. We did not test it.
- **Browz**: an agent key's site list covers every page a tab opens; from 0.1.14 that includes clicked links, forms and redirects, which earlier versions let through. It does not cover what an allowed page loads by itself, such as images, scripts and frames: [three-sites-only](../three-sites-only/).

## Set them up

```sh
# Playwright MCP
claude mcp add --scope user playwright -- npx -y @playwright/mcp@latest
# Chrome DevTools MCP
claude mcp add --scope user chrome-devtools -- npx -y chrome-devtools-mcp@latest
# Browz: install and open the app first, https://gobrowz.com/download
claude mcp add --scope user browz -- npx -y @browz/mcp

# two accounts with a free server: one entry and one folder each, here for the current project only
claude mcp add shop-a -- npx -y @playwright/mcp@latest --user-data-dir ~/.agent-browsers/shop-a
claude mcp add shop-b -- npx -y @playwright/mcp@latest --user-data-dir ~/.agent-browsers/shop-b
```

`--scope user` adds a server for all your projects; without it, Claude Code adds it for the current folder only.

For one account in each project, there is a script and a tested guide: [one-browser-per-project](../one-browser-per-project/).

You can also combine them: [Playwright MCP's tools in a Browz profile](../playwright-mcp/).

Every server adds its tool descriptions to the model's context, unless your client loads them on demand. We counted:

| | Tools | Characters of descriptions |
|---|---|---|
| Playwright MCP | 25 | 19 thousand |
| Browz | 39 | 25 thousand |
| Chrome DevTools MCP | 38 | 36 thousand |

Chrome DevTools MCP has a smaller set, `--slim` [[2]](#sources). For coding agents, Microsoft suggests looking at
[Playwright CLI](https://github.com/microsoft/playwright-cli) instead of MCP, because it uses fewer tokens [[1]](#sources).

## What we tested

On 25 December 2026, on an Apple silicon Mac, headless, with Chrome 159, small pages on the same computer, and a script making the calls, not a model.
Run the first two servers' tests yourself (Node.js 20, installed Chrome, about two minutes): `npm install && npm test`.

- **T1, a broken page.** Its request fails with a 500, then its script throws. Playwright MCP and Chrome DevTools MCP both reported the error and the failed request.
- **T2, a restart.** A cookie with an expiry date survived 3 of 3 restarts in all three. A cookie without one survived 0 of 3 in Playwright MCP and Chrome DevTools MCP, and 3 of 3 in Browz, which starts its browser with
  `--restore-last-session`. The same switch gives 3 of 3 in both free servers: `--chrome-arg=--restore-last-session` for Chrome DevTools MCP, and
  [a config file](../stay-signed-in/#the-cookie-that-disappears) for Playwright MCP. The Browz figures, and that last one, are from 24 December.
- **T3, two at once.** A second copy of either free server on the same profile was refused: `Browser is already in use` and `The browser is already running`. Browz ran two accounts at once through two proxies with
  passwords, 22 requests and none mixed, and refused a second session on the same profile (24 December, [here](../two-accounts-side-by-side/#what-was-run)).
- **T4, a proxy with a password** in the proxy address. Playwright MCP worked. Chrome DevTools MCP answered `ERR_NO_SUPPORTED_PROXIES`, and worked with a proxy that needs no password.

```text
Playwright MCP 1.67.0-alpha-2026-12-17: 25 tools, 19 thousand characters of tool descriptions
  finds the script error: true; finds the failed request: true
  a second copy on the same profile: Error: Browser is already in use for …
  after a restart: cookie with a date 3 of 3, without 0 of 3
  a proxy without a password: works
  a proxy with a password: works

Chrome DevTools MCP 1.17.0: 38 tools, 36 thousand characters of tool descriptions
  finds the script error: true; finds the failed request: true
  a second copy on the same profile: The browser is already running for …
  after a restart: cookie with a date 3 of 3, without 0 of 3
  after a restart (--restore-last-session): cookie with a date 3 of 3, without 3 of 3
  a proxy without a password: works
  a proxy with a password: ERR_NO_SUPPORTED_PROXIES
```

(The npm package 0.0.88 reports the Playwright version inside it.) We did not measure speed, tokens or how often a model succeeds, so this page says nothing about them. Cells without a **T** come from the documentation and were not tested.

## Sources

All read on 25 December 2026.

1. Playwright MCP, [README](https://github.com/microsoft/playwright-mcp#readme): options, user profile, tools
2. Chrome DevTools MCP, [README](https://github.com/ChromeDevTools/chrome-devtools-mcp#readme)
3. Chrome DevTools MCP, [tool reference](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md)
4. Browz, [the 39 tools of the local server](https://gobrowz.com/docs/mcp-tools?ref=gh-recipes)
5. Chrome DevTools MCP, [advanced usage](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/advanced-usage.md): concurrent sessions, user data directory, running Chrome
6. Playwright, [Chrome extension README](https://github.com/microsoft/playwright/tree/main/packages/extension#readme): tab ownership
7. Chrome DevTools MCP, [configuration](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/configuration.md)

These tools change quickly. If something here is out of date or unfair, please [open an issue](https://github.com/GoBrowz/browz-agent-recipes/issues).
