# Stay signed in between runs, and notice when you no longer are

An agent that has to sign in on every run keeps asking you for passwords and codes, so you want it to stay
signed in. The trap is the day the session ends: many sites then show a normal page with nothing
in it, and the agent reports "no open orders" as if it were true.

Here a person signs in once, in a [Browz](https://gobrowz.com/?ref=gh-recipes) profile. Every later run opens that
same profile and **must find a marker that only a signed-in page shows** before it uses anything on the page. No marker: it
saves nothing, says so, and exits with code 3 until a person signs in again.

It runs against a small demo shop on your own computer with a made-up account, so you need no real account
to try it.

| File | What it is |
|---|---|
| `agent.mjs` | the agent as a plain script, no model: the check, the hand-off to a person, a small job |
| `claude-code/` | the same job done by Claude Code over MCP, with the check written as rules |
| `demo-site.mjs` | the demo shop, whose signed-out orders page looks like an empty one |
| `test.mjs` | sign in, run, expire, stop, sign in again: all of it, with no person and no model |
| `browz.mjs` | a few lines that start the Browz MCP server and call its tools |

## Steps

You need the Browz app, installed and open ([download](https://gobrowz.com/download?ref=gh-recipes); no account
needed), and Node.js 20 or later.

```sh
cd stay-signed-in
npm install
npm run site               # terminal 1: the demo shop; leave it running
```

In a second terminal:

```sh
node agent.mjs             # 1. nobody has signed in yet: it stops
node agent.mjs sign-in     # 2. a Browz window opens: sign in as demo-seller / demo-password
node agent.mjs             # 3. works, now and on every later run
npm run expire             # 4. the shop ends the session, as sites do
node agent.mjs             # 5. it stops instead of saving an empty list
```

Then `node agent.mjs sign-in` again puts it right. You can close Browz between runs: the sign-in is kept in the profile.

**With Claude Code**, while the demo shop runs:

```sh
./claude-code/try-it.sh    # exits 0 when done, 3 when not signed in
```

It gives Claude the task in `prompt.txt`, the rules in `rules.md` and five Browz tools. The sign-in is still
yours to do, with step 2. To use the rules in your own project, paste them into its `CLAUDE.md` and add the server with
`claude mcp add browz -- npx -y @browz/mcp`.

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

Claude Code, after the session expired, ends its answer with:

```text
STOPPED: not signed in — marker "Signed in as demo-seller" was missing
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

For Claude Code, put the same values in `prompt.txt`. In a scheduled job, alert on exit code 3: it means "a person is
needed", not "try again".

## What can go wrong

- **`identity ... is already in open session as_...`**: a run was killed before it closed its session, or
  another run is using the profile. If no other run is active, close it with `browz_session_close` and that
  session id; the sign-in is kept.
- **`trial-profile-limit`**: without an account Browz keeps up to 3 profiles on a computer; a free
  account has 5. In 0.1.12 a deleted profile still counts towards the 3. This recipe uses one, and the test uses
  the same one.
- **The agent stops although you are signed in**: the marker is not in the page text (it may be an image), or the site
  changed its wording. Look at what `browz_snapshot` returns.
- **The sign-in window does not appear**: a person needs a computer with a screen. Under `browz-mcp serve` profiles
  have no window; there, use a [stored sign-in](../stored-sign-in/).
- **You are signed out sooner than you expect**: some sites end a session when the address or device changes.
  A Browz profile keeps its device settings and its proxy between runs. The timezone follows the proxy's exit;
  languages are set on the profile.
- **Linux**: the Browz app has a known problem on Ubuntu 23.10 and later. See the
  [download page](https://gobrowz.com/download?ref=gh-recipes) first.
- **A model can skip a rule.** The script cannot save orders without the marker; Claude Code is told not to. For anything that matters, keep
  the check in code, as `agent.mjs` does.

## What was run

On 23 December 2026, on Apple silicon Macs, with the released Browz 0.1.12 for macOS (the file on the download page, checked by its
SHA-256), a scratch home and data folder, no Browz account, no proxy, and only the demo shop:

- **Script, headless:** `npm test` passed. By hand: stopped before the sign-in, signed in, closed Browz's agent and started it again,
  ran twice (same profile, 3 orders), and stopped after `npm run expire`. It also stayed signed in when the shop's
  cookie had no expiry date.
- **Hand-off, with a window:** steps 1 to 5 and a second sign-in. The person was a stand-in script that typed into the page.
- **Claude Code 2.1.357 with Claude Haiku 5.5, headless:** `try-it.sh` four times: twice signed in (exit 0), twice
  after the session had ended (exit 3). An earlier version kept the rules only in a `CLAUDE.md`, which that run did not
  load; the session was left open and blocked the next run. That is why `try-it.sh` passes the rules itself.

The Browz agent and MCP server from the app were started directly, without opening the app's own window. Not run: Windows, Linux, a
real website, a real person at the hand-off, or another model.

## Guides

- [Keep AI agents logged in](https://gobrowz.com/keep-ai-agents-logged-in?ref=gh-recipes)
- [Browz for AI agents](https://gobrowz.com/docs/ai-agents?ref=gh-recipes) and its
  [39 local MCP tools](https://gobrowz.com/docs/mcp-tools?ref=gh-recipes)
- Related recipes: [human-handoff](../human-handoff/), [stored-sign-in](../stored-sign-in/),
  [headless-scheduled](../headless-scheduled/)
