# My agent is stuck at a login or 2FA code: how do I do that step myself and let it carry on?

People building browser agents ask this in many ways:

- *How do I get from "the agent is stuck on a login" to "the agent continues"?*
- *The site wants a code from my phone. Can the agent wait while I type it?*
- *How does the agent know I have finished, without me writing "done"?*
- *Can I press the last button myself?*

You can do this with free tools. Try that first.

## The free way: tell the agent to wait

Your agent needs a browser **with a window, on the computer you are sitting at**. Both free servers open one unless you pass `--headless`.

**[Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) can wait for you in a single call.** Its `wait_for` tool takes a `timeout`. Pick text that only a
signed-in page shows, and ask like this:

```text
Open https://shop.example/orders and list the order numbers. If a page needs a sign-in or a code, leave the form alone:
I will do it in the browser window. Call wait_for with the text "Signed in as maria" and a timeout of 300000, then carry on.
```

The agent carries on by itself when the text appears. If it does not appear within five minutes, the call ends with an error.

**[Playwright MCP](https://github.com/microsoft/playwright-mcp): let the agent stop, and answer "done".** Its waiting tool gives up sooner: we measured 5 seconds for
a text and at most 30 for a fixed pause. In a chat that does not matter, because the browser stays open between messages:

```text
If a page needs a sign-in or a code, stop and tell me. Do not close the browser or look at the page while I work.
When I say "done", take a new snapshot and check that you are signed in.
```

This needs a chat. In a one-shot run such as `claude -p` nobody can say "done", and the browser closes with the run. (`--timeout-action 300000` makes the text
wait longer, but then every failed click also takes five minutes.)

**Writing your own Playwright script?** One line, in a browser started with `headless: false`:

```js
await page.waitForURL('**/orders', { timeout: 300_000 });
```

Three things to know, whichever you use:

- **Nothing stops the agent from looking while you type.** We put a password in a sign-in form and asked for a snapshot: Playwright MCP 0.0.88 returned it in plain text, Chrome
  DevTools MCP 1.17.0 as dots. A code in an ordinary text field is readable in both.
- **"Done" does not mean signed in.** Have the agent check for text that only a signed-in page shows.
- **You may only need to do it once.** With a saved profile the next run is often still signed in: see [stay-signed-in](../stay-signed-in/).

If that is enough, you are done.

## What this recipe adds

We make [Browz](https://gobrowz.com/?ref=gh-recipes), a browser app with its own MCP server. It has a tool for this step, `browz_request_human`:

- **The agent waits in one call**, for 10 seconds to 30 minutes, also in a one-shot run. No "done" message.
- **It cannot look or type meanwhile.** Browz refuses its snapshots, screenshots and clicks until you hand back.
- **You are told.** The window comes to the front, with a notification, and the Browz app shows the reason with **I'm done** and **Cancel**.
- **The agent learns how it ended**: finished, cancelled or timed out. Then it goes on in the same tab.

> **The limit: you have to be at that computer.** You finish the step in the window on the computer where Browz runs. You cannot do it from your phone or another computer, and a
> profile without a window (`browz-mcp serve`, a server) is refused at once. If nobody will be there, use a [stored sign-in](../stored-sign-in/), which
> covers a password and authenticator-app codes, but not codes sent by SMS or email.

## Try it

You need the Browz app, installed and open ([download](https://gobrowz.com/download?ref=gh-recipes); no account needed), and Node.js 20 or later.

```sh
cd human-handoff
npm install
npm start
```

A window opens on a made-up shop on your own computer. Sign in as `demo-seller` / `demo-password`, then enter the code `246810`. A plain script plays the
agent, so you need no model. Try the other endings too: click **Cancel** in Browz, or run `npm start -- --timeout 20` and do nothing.

```text
   2 s  not signed in; Browz flagged the page: login. Asking a person, for up to 300 s
   3 s  waiting
   7 s  handed back: The person finished: the page reached the agreed URL. The agent has control again, in the same session. …
   7 s  carrying on in the same tab, http://127.0.0.1:63082/orders
OK: 3 orders read
```

## Every way it can end

| What happens | What the agent gets | What it should do |
|---|---|---|
| You finish, and the page reaches the address the agent named | `The person finished: the page reached the agreed URL` | Take a new snapshot, check for the marker, carry on |
| You click **I'm done** | `The person finished and handed control back` | The same. You may have clicked too early, so the check matters |
| You type a wrong code | Nothing yet. It keeps waiting, and you try again | – |
| You click **Cancel** | Error: `The person cancelled the handoff without finishing` | Stop, and say which step is open |
| Nobody comes | Error: `Nobody finished the sign-in within 10 s` | Ask once more, or stop |
| The profile has no window | Error, at once: `running headless, so nobody can see its window` | Open it with a window, or use a stored sign-in |

While you have the window, any look or click by the agent gets `verification privacy pause blocks automation and diagnostics`.

`npm test` plays all six with a stand-in for the person (about a minute; Node.js 22 or later). Windows come to the front while it runs, so keep your hands off the keyboard:

```text
ok  nobody comes: the call ends by itself: exit 3
ok  the person clicks Cancel: exit 3
ok  "I'm done" too early, at the code: the agent notices: exit 3
ok  a wrong code, then the right one: carries on in the same tab: exit 0
ok  the next run is still signed in and asks nobody: exit 0
ok  a profile without a window: refused at once
PASSED
```

## With your own agent

```sh
claude mcp add --scope user browz -- npx -y @browz/mcp
```

Then paste [`claude-code/rules.md`](claude-code/rules.md) into your project's `CLAUDE.md` or `AGENTS.md`. The rules that matter most: never type a password or
a code, read the page again after the hand-off, and do not keep asking when nobody comes.

`npm run test:claude` runs Claude Code with those rules, once with the person and once without:

```text
the person comes
  tools: session_open, navigate, snapshot, request_human, snapshot, session_close
  answer: DONE / The orders page lists three orders: / - Order 1041: blue mug / …
nobody comes
  tools: session_open, navigate, snapshot, request_human, session_close
  answer: PERSON NEEDED: sign-in to the demo shop at http://127.0.0.1:51159. / I could not list the order numbers. …
PASSED: no password and no code in either transcript
```

**Your MCP client has a time limit of its own**, and it must be longer than the wait:

- **Claude Code** allows a local server's call about 28 hours ([docs](https://code.claude.com/docs/en/mcp)). Nothing to change.
- **Codex** documents 60 seconds ([docs](https://learn.chatgpt.com/docs/extend/mcp)). Set `tool_timeout_sec = 360` under `[mcp_servers.browz]`.
- **Your own client** on the TypeScript MCP SDK also stops at 60 seconds. `index.mjs` passes a longer `timeout`.

## For your own site

First check that you may: your own account, on a site whose terms allow automated access, within the
[acceptable use policy](https://gobrowz.com/acceptable-use?ref=gh-recipes). Then start `index.mjs` with three variables:

```sh
WORK_URL=https://shop.example/orders MARKER='Signed in as maria' IDENTITY=shop/maria npm start
```

- **`MARKER`** is text that only a signed-in page shows, best with the account's name in it.
- **`doneWhenUrlContains`** ends the wait when the address contains that text. `index.mjs` uses the path of `WORK_URL`. If your sign-in page carries it as well
  (`/login?next=/orders`), the wait ends at once: leave the option out and click **I'm done**.
- **To press the last button yourself** (a confirmation, a payment), have the agent call the same tool with `kind: "other"` and a clear `reason`. This is an instruction to the agent, and it can forget it.
  From Browz 0.1.14 the agent's key can enforce it: make the key with `--approve post,purchase,payment`, and Browz holds such a click until you approve or refuse it in the app. It is **off by default**,
  Browz recognises such a click from the page and can miss one, and we have only tried it with posting a comment on a test page, not with a purchase or a payment.
- **An agent in the cloud** can use the same tool through the hosted server. One call then waits about 70 seconds and is repeated. You still finish at your own computer.

## What was run

**On 26 December 2026: `npm test`, with real windows, passed on Browz 0.1.12 and on 0.1.14**, on an Apple silicon Mac that nobody was using. There the stand-in for the person first typed too
early, on both versions; it now waits for each page. Claude Code was not run again.

On 25 December 2026, on an Apple silicon Mac, with the released Browz 0.1.12 for macOS (the file on the download page, checked by its SHA-256), a scratch home and data folder, no Browz account, and
only the demo shop:

- **`npm test`**, with real windows, passed. The person was a script: it typed into the shop's tab, and called the local address behind **I'm done** and **Cancel**.
- **`npm run test:claude`** with Claude Code 2.1.358 passed with Claude Haiku and with Claude Sonnet.
- **By hand:** `kind: "other"`, and a sign-in address with `next=/orders`, which ended the wait after one second.
- **The free ways**, headless, with Playwright MCP 0.0.88, Chrome DevTools MCP 1.17.0 and Chrome 159: the time limits, the password in a snapshot, and a sign-in finished after about 35 seconds, with the
  same browser carrying on. The Chrome DevTools MCP prompt also ran in `claude -p` with Claude Haiku: it waited, then listed the orders. The one-line Playwright script waited 33 seconds and went on.

Browz's agent was started directly, without the app's own window, so the banner's buttons were not clicked and the notification was not checked. Not run: Codex, the hosted server, Windows, Linux, a real person, a real website.

## Related

- [stay-signed-in](../stay-signed-in/): sign in once, and notice when the session has ended
- [stored-sign-in](../stored-sign-in/): the agent signs in with nobody there, and never sees the password
- [Which browser MCP server for which job?](../which-browser-mcp/)
- [Browz for AI agents](https://gobrowz.com/docs/ai-agents?ref=gh-recipes) and the [MCP tools](https://gobrowz.com/docs/mcp-tools?ref=gh-recipes)
