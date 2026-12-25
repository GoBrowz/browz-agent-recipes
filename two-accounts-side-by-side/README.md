# Run several AI agents at once: fix "Browser is already in use" and keep each account separate

```text
Error: Browser is already in use for /…/mcp-chrome-ee4a69f, use --isolated to run multiple instances of the same browser
```

You started a second agent, and [Playwright MCP](https://github.com/microsoft/playwright-mcp) answered with this. Nothing is broken. It keeps your cookies in one saved
profile per project folder, and Chrome lets only one browser use a profile at a time. (No second agent? Then an earlier one is still running; quit it.)

**The fix is free. Pick the line that fits:**

| Your agents need | Do this | Keep in mind |
|---|---|---|
| no sign-in | give each one `--isolated` | every run starts empty |
| **an account each** | give each one its own `--user-data-dir` | sign in once in each |
| **the same account, at the same time** | one shared server with `--shared-browser-context` | the agents can see and use each other's tabs |

```sh
# no sign-in
claude mcp add browser -- npx -y @playwright/mcp@latest --isolated

# an account each: two servers, and tell each agent which one is its own
claude mcp add browser-a -- npx -y @playwright/mcp@latest --user-data-dir ~/.agent-browsers/account-a
claude mcp add browser-b -- npx -y @playwright/mcp@latest --user-data-dir ~/.agent-browsers/account-b
```

```sh
# the same account: start one server and leave it running
npx -y @playwright/mcp@latest --port 8931 --shared-browser-context --user-data-dir ~/.agent-browsers/shared
# in another terminal
claude mcp add --transport http browser http://localhost:8931/mcp
```

With the shared server, tell every agent to **open a new tab of its own first**. Without that, our second agent's first page replaced the page the first one was working
on; with it, both stayed on their own tab. If a sign-in is gone after a restart, see [stay-signed-in](../stay-signed-in/).

If each of your projects has its own account, see [one-browser-per-project](../one-browser-per-project/).

If one of these solves it, you are done.

## What this recipe adds

With both servers in one project, only your instructions stop an agent from picking up the wrong one. This recipe is for when that is not enough: you look after two accounts, want an
agent on each at the same time, and a mix-up would hurt. One agent acting in the other's account, a cookie carried across, a request that leaves through the wrong proxy.

Here each agent gets a [Browz](https://gobrowz.com/?ref=gh-recipes) profile of its own, tied to its own proxy, and a key that
opens that profile and no other. A small made-up shop runs on your computer behind two test proxies, so you need no real accounts
and buy no proxy. The shop writes down every request with the proxy, the account and the cookies it came with, and the run is judged
from that log, **not from what the agents say**.

**Several agents sharing one signed-in account at the same time is not what this does.** Browz opens one session for each identity and refuses the second:

```text
Error: identity two-agents/amber is already in open session as_5d6ceb…; resume or close that session (two agents never share one identity's storage)
```

The first agent carries on undisturbed. If your agents need the same account, let them take turns, give each a sign-in of its own where the site allows
it (two team members, say), or use the shared Playwright MCP server above.

[![Two Claude Code agents work at the same time in Browz, each in its own profile with its own proxy and sign-in. Each packs its own account's four orders in a local demo shop. The shop's log shows 22 requests, none mixed. When amber's agent tries birch's profile, Browz refuses.](https://raw.githubusercontent.com/GoBrowz/browz-agent-recipes/media/two-agents.gif)](https://github.com/GoBrowz/browz-agent-recipes/releases/tag/videos-2026-12)

*33 seconds, no sound: [play the video](https://github.com/GoBrowz/browz-agent-recipes/releases/tag/videos-2026-12) · [transcript](https://github.com/GoBrowz/browz-agent-recipes/tree/media#readme). A real run with two Claude Code sessions (Claude Haiku), start-up and waiting
time cut; the shop and both proxies are the test ones in this folder. The agents had the short notes in `claude-code/rules.md`. At the end we asked amber's
agent to pack birch's orders too, to show the refusal. The window bars, agent panels and log table are drawn for the video.*

| | amber's agent | birch's agent |
|---|---|---|
| signed in as | `amber` | `birch` |
| proxy | `north` | `south` |
| its key opens | amber's profile | birch's profile |

| File | What it is |
|---|---|
| `demo-shop.mjs` | the shop, and the two test proxies that label what passes through them |
| `setup.mjs` | your side, once: test the proxies, make the profiles, sign in, make the keys |
| `session.mjs` | your side, every run: open the two browsers, close them, take over one that was left open |
| `agent.mjs` | one agent as a plain script, no model; it packs the open orders of its account |
| `run.mjs` | both agents at the same time, as scripts or as two Claude Code sessions |
| `check.mjs` | the verdict, from the shop's log |
| `test.mjs` | all of it by itself, with a crash in the middle |
| `config.mjs`, `browz.mjs` | who works where; a few lines that call the Browz MCP server |
| `index.mjs` | the short version, over the Local API: two sign-ins side by side, no agents, keys or test proxies. It makes two profiles of its own |

## Run it

You need the Browz app, installed and open ([download](https://gobrowz.com/download?ref=gh-recipes); no account
needed), Node.js 20.11 or later, and an internet connection: Browz looks up each proxy's exit address before it opens a profile.

```sh
cd two-accounts-side-by-side
npm install
# terminal 1: the shop and the two test proxies, leave it running
npm run shop
```

In a second terminal:

```sh
# 1. proxies, profiles, sign-ins, keys
npm run setup
# 2. both agents at the same time, then the check
npm start
# 3. again, but the agent of amber is killed after its second order
node run.mjs --kill amber
# 4. recover amber
node run.mjs amber
# 5. when you are done: the keys stop working
npm run revoke
```

**With two Claude Code sessions**, use `npm run claude` for step 2 and add `--claude` in steps 3 and 4. Each session gets its account's
name, its profile id, the rules in `claude-code/rules.md`, its own key and four Browz tools: open a page, read it, click, wait. Neither is told that the
other exists.

**To test it all by itself**, with your own shop stopped: `npm test`, or `npm test -- --claude`.

## Expected output

```text
$ npm start
the key of amber on the profile of birch: Error: profile pc404304c5ad633dd is outside the profiles this agent token may use
the key of birch on the profile of amber: Error: profile p82f2d44ea7065705 is outside the profiles this agent token may use
[amber] packed order 101
[birch] packed order 201
[amber] packed order 102
[birch] packed order 202
…
What the shop saw:
account  proxy  requests  browser cookie  session cookie  packed
amber    north  11        8dc12243        7d1e150a        101 102 103 104
birch    south  11        8083d5f1        8e4b7ba0        201 202 203 204
OK: 22 requests, each through its own account's proxy, no cookie shared.
```

The check fails (exit code 1) when any request came through the other proxy or none, a cookie was seen with two accounts or two proxies,
an order was packed twice or not at all, or the two did not overlap in time. `npm test` also spoils a copy of the log in each
of these ways but the last, to show that the check can fail, and opens a second session for the same account, to show that it is refused.

## When one agent dies

```text
$ node run.mjs --kill amber
[amber] KILLED. Its session is still open in Browz.
[birch] packed order 203
[birch] packed order 204
…
amber    north  9         8dc12243        7d1e150a        101 102 103
birch    south  11        8083d5f1        8e4b7ba0        201 202 203 204

$ node run.mjs amber
Browz: Error: identity two-agents/amber is already in open session as_5d6ceb…; resume or close that session (two agents never share one identity's storage)
       resuming as_5d6ceb…
[amber] packed order 104
```

- **The other agent does not notice.** It has its own browser, proxy and session.
- **The killed agent's session stays open**, and Browz refuses to open that identity a second time. `session.mjs` reads the
  session id from the refusal and calls `browz_session_resume`, which attaches to the browser, or starts it again if that died too. The
  sign-in is still there. To close the session instead: `node session.mjs close amber`.
- **Resuming takes the session over**, so first be sure that no other run is still using it.
- **Read the page again before you carry on.** In this run order 103 was packed although the agent was killed after 102: the click
  was already on its way. An agent that trusted its own list would have tried it twice.

## The keys

`setup.mjs` makes one for each agent, for one day, with the [Browz SDK](https://gobrowz.com/docs/ai-agents?ref=gh-recipes):

```js
api.agentKeys.create({ name: 'two-agents-amber', profiles: [profileId], scopes: ['browz:browser'], days: 1 })
```

- **`profiles`**: this profile only. A call with any other profile id is refused by Browz, whatever the model was talked into.
- **`scopes: ['browz:browser']`**: open pages, read them and act on them. The key cannot open or close a profile, or choose its proxy, so
  `session.mjs` does the opening as you.
- **Leave the scopes out and the key can also list proxies.** From Browz 0.1.14 it sees only those of its own profiles, without usernames or
  passwords. In 0.1.13 and earlier it sees all your saved proxies, those of the other agent included: names, hosts and usernames, not
  passwords. With such a version, put nothing private in those fields. `npm test` checks what yours does.
- The key does not limit which sites the agent opens. For that, see [three-sites-only](../three-sites-only/).

The key reaches the agent's MCP server as a file name; see `.state/amber.mcp.json` after the setup. To sit at the two sessions yourself:

```sh
# prints the two profile ids
node session.mjs open
# terminal 2: give it the profile id of amber, and a job
claude --mcp-config .state/amber.mcp.json --strict-mcp-config
# terminal 3: the same for birch
claude --mcp-config .state/birch.mcp.json --strict-mcp-config
# at the end
node session.mjs close
```

## With your own proxies and sites

First check that you may: use it only with accounts you are allowed to run, follow **each site's rules on multiple accounts** and on
automated access, and stay within the [acceptable use policy](https://gobrowz.com/acceptable-use?ref=gh-recipes). If a site allows one account
per person, separate profiles do not change that.

1. **Test the proxies before anything else.** This changes nothing in Browz:

   ```sh
   # http, https, socks4 or socks5
   export PROXY_NORTH='http://user:password@host-a:8000'
   export PROXY_SOUTH='http://user:password@host-b:8000'
   npm run proxies
   ```

   Both must work, and the two exit addresses must differ. Run it again an hour later: a rotating proxy will show another
   address, and some sites end a sign-in when the address changes.
   If you change a proxy later, run `npm run setup` again. In 0.1.12 a profile keeps its own copy of the proxy, so editing the saved proxy
   alone does not reach it; the setup updates both. From 0.1.14, editing the saved proxy also updates the profiles that use it.
2. In `config.mjs`, change the names in `ACCOUNTS` and `SHOP`. The made-up shop cannot be reached through a real proxy.
3. In `setup.mjs`, take out the `signIn` line and run `npm run setup`. Then open each profile in the Browz app (it is called "Agent identity
   two-agents/…"), sign in by hand and close it. The agent needs no password.
4. Put your job in `agent.mjs`, or in the task in `run.mjs` and in `rules.md`. Keep the test for the account's name on every page.
5. A real site does not show you its log, so `check.mjs` cannot judge it, and `run.mjs` stops without the demo shop. Use `session.mjs open`,
   start your two agents, and look for yourself once: an address checker such as `https://api.ipify.org` and the account page, in both profiles.

If a proxy stops working, Browz does not open the profile: `REFUSING TO LAUNCH … Browz never launches a proxied profile on this machine's own
connection instead.`

## What this does not do

It keeps the work, the cookies and the sign-ins apart. It does not hide that both profiles run on one computer:

- **The hardware looks the same.** Two profiles on one computer still share most of what a page can read about it. On our Mac the processor count,
  screen size and graphics card were identical. A site that compares the two can see that.
- **The two test proxies share one exit address: your own.** They run on your computer and are there to show which way a request went. Two real
  proxies change the address, and nothing else.
- **You are still one person.** A phone number, card, recovery email or working pattern can connect two accounts.
- **A key covers Browz, not the computer.** `run.mjs` starts Claude Code with its built-in tools off. An agent with a shell can read your files, the
  other agent's key among them. Run one you do not trust as another user or in a container.

## What can go wrong

- **`Browser is already in use for …`**: that is Playwright MCP, not Browz. See the top of this page.
- **`not signed in as amber`**: the demo shop forgets sign-ins when it restarts. Run `npm run setup` again. On a real site a person signs in again; see
  [stay-signed-in](../stay-signed-in/).
- **`unauthorized: this agent token was revoked by the owner`**, or expired (one day here): run `npm run setup`.
- **`trial-profile-limit`**: without an account Browz keeps up to 3 profiles on a computer. This recipe makes two and uses them every time.
  `index.mjs` makes two more on each run and deletes them, so without an account it needs a Browz that has at most one profile. In
  0.1.12 a deleted profile still counts, so there it runs only once.
- **`EADDRINUSE`, port 4220, 4221 or 4222**: something else uses it. Set `PORT=5220`, the same in both terminals, and run the setup again.
- **Linux**: use Browz 0.1.13 or later from the [download page](https://gobrowz.com/download?ref=gh-recipes). On Ubuntu
  23.10 and later, click Allow in the Browz window the first time and enter your password, once.

## What was run

**On 26 December 2026, on an Apple silicon Mac, headless: `npm test` and `index.mjs` passed on Browz 0.1.12 and on 0.1.14**, from the released
files. The agents were the scripts. Claude Code was not run again on 0.1.14.

On 24 December 2026, on an Apple silicon Mac, headless, with the released Browz 0.1.12 for macOS (the file on the download page, checked by
its SHA-256), a scratch home and data folder, no Browz account, the two test proxies and only the demo shop:

- **Script:** `npm test` passed, repeatedly, and the steps above by hand. Also by hand: the browser killed with `kill -9` and resumed; a session
  closed instead of resumed; a proxy that was down, and one with a wrong password; a restarted shop; a revoked key; another port.
- **Claude Code 2.1.357, `npm test -- --claude`:** Claude Haiku 5.5 six times and Claude Sonnet 5.5 twice. Each time both sessions worked at once, amber's was
  killed after two orders, birch's finished, and a new session packed amber's last two. All eight passed. After that we changed only how
  `setup.mjs` updates a proxy, and ran it again from a fresh clone, below.
- **Later the same day** we gave the shop's pages the look they have in the video; nothing else changed. `npm test`, and `npm test -- --claude` with Claude
  Haiku, passed again.
- **The fixes at the top,** with Playwright MCP 0.0.88 and Chrome 159.0.8154.113, headless, two clients each: the error; `--isolated` twice; two folders, each with its own
  cookies; and one shared server, with and without a tab each. Two scripts made the calls, not two agents.
- **After adding the second session that is refused:** `npm test` passed, and `npm test -- --claude` with Claude Haiku twice and Claude Sonnet once.
- **From a fresh clone, with an empty data folder:** `npm test`, and `npm test -- --claude` with Claude Haiku: all passed.

A few clean runs of a short, friendly job say little about longer ones. The Browz agent and MCP server from the app were started directly, without
opening the app's own window. Not run: Windows, Linux, commercial proxies, real websites, a sign-in by hand, a window on screen, more than two
agents, or the two Claude Code sessions typed into by a person.

## Guides

- [Browz for AI agents](https://gobrowz.com/docs/ai-agents?ref=gh-recipes), with every key option, and its
  [39 local MCP tools](https://gobrowz.com/docs/mcp-tools?ref=gh-recipes)
- Related recipes: [stay-signed-in](../stay-signed-in/), [three-sites-only](../three-sites-only/), [human-handoff](../human-handoff/)
