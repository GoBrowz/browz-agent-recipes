# Why your AI agent keeps getting signed out, and how to keep it signed in

You sign in once, the agent works, and tomorrow it is back at the login page. There are four usual causes, and three of them have a free
fix that needs nothing from us:

| Why it is signed out | How to tell | The fix |
|---|---|---|
| **The browser starts empty.** Nothing is saved between runs | Signed out of every site, every run | Use a saved profile. [Playwright MCP](https://github.com/microsoft/playwright-mcp) has one unless you pass `--isolated`; if you need that, start it from a saved state with `--storage-state` |
| **It is another profile.** Playwright MCP keeps one for each folder you start your agent in | Signed in when you work in one project, signed out in the next | Name the profile yourself: `--user-data-dir /full/path/agent-browser`, or keep one for each project [on purpose](../one-browser-per-project/) |
| **The cookie has no expiry date.** Chrome normally drops such a cookie when it closes | Some sites remember you, others never do, although the profile is saved | Start installed Chrome with `--restore-last-session`, [below](#the-cookie-that-disappears) |
| **The site ended the session**: a time limit, a changed password, a sign-out elsewhere, a new address | It worked for hours or days, then stopped, without a restart | No browser setting helps. Notice it, and sign in again: that is what this recipe does |

Whichever browser you use, take the last row seriously. Many sites show a signed-out visitor a normal page with nothing in it, and the agent
reports "no open orders" as if it were true.

## The cookie that disappears

A site can give your sign-in cookie an expiry date, or leave it out. Without one, Chrome keeps it only until the browser closes, also in a saved
profile. For an agent that can be often: a headless Playwright MCP also closes its browser by itself after an hour without a tool call
(`--idle-timeout`).

We measured it on 24 December 2026 with Playwright MCP 0.0.88, Chrome 159.0.8154.113 and macOS. "3 of 3" means the cookie was still there after three out of
three restarts:

| Saved profile | Cookie with a date | Cookie without a date |
|---|---|---|
| Playwright MCP, as it comes | 3 of 3 | **0 of 3** |
| Playwright MCP with `--restore-last-session` | 3 of 3 | 3 of 3 |
| Browz 0.1.12, which passes that switch itself | 3 of 3 | 3 of 3 |

Both Playwright MCP rows came out the same when the agent closed the browser and when its client simply left. All of it ran headless.

**The free fix.** Save this as `browser.json`, with your own path:

```json
{"browser": {"browserName": "chromium", "userDataDir": "/full/path/agent-browser",
  "launchOptions": {"channel": "chrome", "args": ["--restore-last-session"]}}}
```

```sh
claude mcp add browser -- npx -y @playwright/mcp@latest --config /full/path/browser.json
```

Then ask your agent to open the site, and sign in once by hand in the window that appears. Two things to know: Chrome also reopens the tabs of the last run, and that folder
is as good as your password, so keep it private.

**Check it on your computer**, against a small page of its own (Node.js 20 and installed Chrome; about three minutes):

```sh
cd stay-signed-in
npm install
npm run cookies
# the same for a saved Browz profile, with Browz open
npm run cookies -- --browz
```

If that is all you needed, you are done.

## What this recipe adds

Here a person signs in once, in a [Browz](https://gobrowz.com/?ref=gh-recipes) profile. Every later run opens that
same profile and **must find a marker that only a signed-in page shows** before it uses anything on the page. No marker: it
saves nothing, says so, and exits with code 3 until a person signs in again.

It runs against a small demo shop on your own computer with a made-up account, so you need no real account
to try it. The shop's sign-in cookie has no expiry date.

[![Claude Code is asked to mark a demo shop's paid orders as packed. It opens a saved Browz profile that is already signed in, packs two orders, leaves the unpaid one and reports back. In a second run, with Browz closed in between, it is still signed in and packs two more.](https://raw.githubusercontent.com/GoBrowz/browz-agent-recipes/media/stays-signed-in.gif)](https://github.com/GoBrowz/browz-agent-recipes/releases/tag/videos-2026-12)

*44 seconds, no sound: [play the video](https://github.com/GoBrowz/browz-agent-recipes/releases/tag/videos-2026-12) · [transcript](https://github.com/GoBrowz/browz-agent-recipes/tree/media#readme). Two real runs on the same day, with Browz closed in between and waiting time cut, on a local
demo shop. Claude had short project notes: the rules in `claude-code/rules.md`, the shop's address and the profile's name. The terminal and browser bar are
drawn for the video. [Do the same job yourself](#the-job-in-the-video).*

| File | What it is |
|---|---|
| `agent.mjs` | the agent as a plain script, no model: the check, the hand-off to a person, a small job |
| `claude-code/` | the same job done by Claude Code over MCP, told the rules and checked by the script |
| `demo-site.mjs` | the demo shop, whose signed-out orders page looks like an empty one |
| `test.mjs` | sign in, run, expire, stop, sign in again: all of it, with no person and no model |
| `cookie-check.mjs` | the measurement above: which cookies survive a restart |
| `browz.mjs` | a few lines that start the Browz MCP server and call its tools |

## Run it

You need the Browz app, installed and open ([download](https://gobrowz.com/download?ref=gh-recipes); no account
needed), and Node.js 20 or later.

```sh
cd stay-signed-in
npm install
# terminal 1: the demo shop, leave it running
npm run site
```

In a second terminal:

```sh
# 1. nobody has signed in yet: it stops
node agent.mjs
# 2. a Browz window opens: sign in as demo-seller / demo-password
node agent.mjs sign-in
# 3. works, now and on every later run
node agent.mjs
# 4. the shop ends the session, as sites do
npm run expire
# 5. it stops instead of saving an empty list
node agent.mjs
```

Then `node agent.mjs sign-in` again puts it right. You can close Browz between runs: the sign-in is kept in the profile.

**With Claude Code**, while the demo shop runs:

```sh
# exits 0 when done, 3 when not signed in
node claude-code/run.mjs
```

It gives Claude the task, the rules in `rules.md` and five Browz tools. It then looks for the marker itself, in
the page snapshots Claude received, so the exit code does not depend on how Claude words its answer. The sign-in
is still yours to do, with step 2. To use the rules in your own project, paste them into its `CLAUDE.md` and add the server with
`claude mcp add --scope user browz -- npx -y @browz/mcp` (without `--scope user`, only the folder you
run it in gets Browz).

### The job in the video

With the demo shop running and signed in (step 2):

```sh
# Claude marks the paid orders as packed and leaves the rest
node claude-code/run.mjs --pack
# the next day's orders; quit and open Browz first if you like, but leave the shop running
npm run next-day
node claude-code/run.mjs --pack
```

This gives Claude one more tool, `browz_act`, to click with. The request and the answer are worded a little differently from the video.

**To test it all by itself:** `npm test` (about a minute).

## Expected output

```text
$ node agent.mjs                      # step 1, and step 5
profile p8d309e80a6631df8 (the same one as last time)
STOPPED: not signed in. "Signed in as demo-seller" is not on http://127.0.0.1:4180/orders. Nothing was saved.
A person needs to run: node agent.mjs sign-in

$ node agent.mjs                      # step 3
profile p8d309e80a6631df8 (the same one as last time)
OK: signed in, 3 open orders saved to out/orders.json

$ npm test
ok  before anyone signed in, it stops: exit 3
ok  after the sign-in, it works: exit 0
ok  a new run is still signed in: exit 0
ok  after the session expired, it stops: exit 3
ok  after signing in again, it works: exit 0
PASSED
```

`node claude-code/run.mjs`, after the session expired (exit 3):

```text
STOPPED: not signed in. "Signed in as demo-seller" was missing from a page Claude read.
A person needs to run: node agent.mjs sign-in
```

## Use it on your own site

First check that you may: use it only with your own account, on a site whose terms allow automated access,
and within the [acceptable use policy](https://gobrowz.com/acceptable-use?ref=gh-recipes). Then, in `agent.mjs`:

1. **`WORK_URL` and `SIGN_IN_URL`**: the page the job reads, and the page to sign in on.
2. **`MARKER`**: sign in, open `WORK_URL`, and pick text that is there only when signed in, best with the account's
   name in it. Then open the same page signed out and make sure the text is gone. "Orders" or "Welcome" is
   a bad marker, because a signed-out page can say it too.
3. **`IDENTITY`**: one name per account, such as `shop-a/maria`. The name decides which profile opens.
4. **`saveOrders`**: your job. Keep it working from the text `readSignedIn` returns, which is the same snapshot the marker was
   found in. If the job opens more pages, call the check on each.

For Claude Code, change the same values and `TASK` in `claude-code/run.mjs`. In a scheduled job, alert on exit code 3: it means "a person is
needed", not "try again".

## What can go wrong

- **`identity ... is already in open session as_...`**: a run was killed before it closed its session, or
  another run is using the profile. If no other run is active, close it with `browz_session_close` and that
  session id; the sign-in is kept.
- **`trial-profile-limit`**: without an account Browz keeps up to 3 profiles on a computer; a free
  account has 5. In 0.1.12 a deleted profile still counts towards the 3; in later versions it frees its place. This recipe uses one, and the test uses
  the same one.
- **The agent stops although you are signed in**: the marker is not in the page text (it may be an image), or the site
  changed its wording. Look at what `browz_snapshot` returns.
- **The sign-in window does not appear**: a person needs a computer with a screen. Under `browz-mcp serve` profiles
  have no window; there, use a [stored sign-in](../stored-sign-in/).
- **You are signed out sooner than you expect**: see the table at the top; some sites also end a session when the address or device changes.
  A Browz profile keeps its device settings and its proxy between runs. The timezone follows the proxy's exit;
  languages are set on the profile.
- **Linux**: use Browz 0.1.13 or later from the [download page](https://gobrowz.com/download?ref=gh-recipes). On Ubuntu
  23.10 and later, click Allow in the Browz window the first time and enter your password, once.
- **A model can say "OK" when it is not.** In one of our runs Claude stopped correctly on the signed-out page, then
  wrote "OK: Not done". Decide from the page, in code, as both scripts here do.

## What was run

On 23 December 2026, on Apple silicon Macs, with the released Browz 0.1.12 for macOS (the file on the download page, checked by its
SHA-256), a scratch home and data folder, no Browz account, no proxy, and only the demo shop:

- **Script, headless:** `npm test` passed. By hand: stopped before the sign-in, signed in, closed Browz's agent and started it again,
  ran twice (same profile, 3 orders), and stopped after `npm run expire`.
- **Hand-off, with a window:** steps 1 to 5 and a second sign-in. The person was a stand-in script that typed into the page.
- **Claude Code 2.1.357 with Claude Haiku 5.5, headless:** `claude-code/run.mjs` five times: twice signed in (exit 0),
  three times after the session had ended (exit 3). Two earlier versions taught us the current shape: rules kept
  only in a `CLAUDE.md` were not loaded, because our test folder was inside a Claude Code scratchpad, where it skips that file, so Claude
  left its session open and blocked the next one; and an exit code taken from
  Claude's last line was once wrong. So the script passes the rules itself and reads the pages itself.
- **On 24 December,** after the shop got the look, the order status and the "Mark packed" buttons it has in the video: `npm test` passed; with Claude Haiku,
  `run.mjs` once, and `run.mjs --pack` signed in on both days, with Browz closed in between (it packed the two paid orders each time and left the
  third), and once after the session had ended (exit 3).
- **Later on 24 December,** after the shop's sign-in cookie lost its expiry date, which is the harder case: `npm test` passed; signed in, stopped Browz's agent, started it again, and was still
  signed in; `run.mjs` with Claude Haiku passed three times signed in, and stopped with exit 3 twice when signed out. `npm run cookies` with Playwright MCP 0.0.88 and
  Chrome 159.0.8154.113, and `npm run cookies -- --browz`, gave the table at the top. The `browser.json` there was run as printed, but headless and by a script.
  A headless Playwright MCP that closed its browser when idle (after 4 seconds instead of an hour) also lost the cookie without a date, and kept it with the switch.
- **From a fresh clone, that day:** `npm run cookies`, the same with `-- --browz`, `npm test`, and `run.mjs` twice signed out (exit 3).

The Browz agent and MCP server from the app were started directly, without opening the app's own window. Not run: Windows, Linux, a
real website, a real person at the hand-off, or another model.

## Guides

- [Keep AI agents logged in](https://gobrowz.com/keep-ai-agents-logged-in?ref=gh-recipes)
- [Browz for AI agents](https://gobrowz.com/docs/ai-agents?ref=gh-recipes) and its
  [39 local MCP tools](https://gobrowz.com/docs/mcp-tools?ref=gh-recipes)
- Related recipes: [human-handoff](../human-handoff/), [stored-sign-in](../stored-sign-in/),
  [headless-scheduled](../headless-scheduled/)
