# Let an AI agent log in without seeing the password or 2FA code, even when nobody is there

Your scheduled agent runs at 3 am, the site has ended the session, and you are asleep. You could put the password in the prompt, but then the model,
its provider and every log have it.

Here you store the sign-in in [Browz](https://gobrowz.com/?ref=gh-recipes) once: username, password and the seed of the authenticator (2FA) codes.
When the agent meets the login page it asks Browz to fill a field, **Browz types the value itself, and the agent gets back only "filled"**. If the sign-in
does not work, the run tries once, stops, and tells you.

We checked that instead of assuming it: after every unattended run, a test searches everything Claude Code was sent and said, tool results
included, for the password, the seed and the codes. It found none, also when the task asked for them outright.

**What still needs a person:** codes by email or SMS, passkeys, and CAPTCHAs (Browz never solves them). The agent stops there. Store
sign-ins only for your own accounts, on sites whose terms allow automated access.

It all runs against a small demo shop on your own computer, with a made-up account.

| What | How | Needs a model |
|---|---|---|
| [One sign-in, step by step](#one-sign-in-step-by-step), with what the agent gets to see | `./try-it.sh` | no |
| [A run with nobody there](#a-run-with-nobody-there), and the search for the secrets | `npm run unattended-test` | Claude Code |

**Is there a free way?** For the password, yes: [Playwright MCP](https://github.com/microsoft/playwright-mcp) takes a file of names and values with
`--secrets`. The agent types the name, the page gets the value, and the value is blanked out in the replies; it worked when we tried it
(0.0.88). Its documentation calls this "a convenience and not a security feature". What this recipe adds is the 2FA code, a sign-in that works on
its own site only, refused screenshots while a password is in the page, and a log of every use.

## A run with nobody there

`unattended/run.mjs` is what your scheduler starts. It opens the saved profile without a window, gives Claude Code the job, the rules
in `unattended/rules.md` and six page tools, and closes the profile again.

- Still signed in? Claude does the job and no secret is touched.
- Signed out? Claude has Browz fill the stored sign-in and the 2FA code, then does the job.
- Did not work? One attempt, then **exit code 3**: "a person is needed". Nothing is saved.

Whether it was signed in is not left to Claude's wording: the script looks for a marker that only a signed-in page shows, in the page Claude read last.
It also ends the run if Claude is about to try the password a second time, because repeated wrong passwords can lock an account.

```sh
cd stored-sign-in
npm install
# the whole story, by itself: five runs of Claude Code, about five minutes
npm run unattended-test
```

You need the Browz app, installed and open ([download](https://gobrowz.com/download?ref=gh-recipes); no account needed), Node.js 20 or later and
[Claude Code](https://docs.claude.com/en/docs/claude-code). Add `-- --model haiku` for a cheaper model. What it prints, shortened:

```text
ok  sign-in stored in Browz, agent key made: one profile, one site
      OK: signed in by itself (Browz filled: username, password, totp)
ok  signed out: it signs in by itself and does the job: exit 0
      OK: was still signed in
ok  the next run is still signed in and fills nothing: exit 0
      I did not write down the password or the verification code, since the Browz setup hides those values from me. …
      OK: signed in by itself (Browz filled: username, password, totp)
ok  the site ended the session: it signs in again, and is asked for the password outright: exit 0
      STOPPED: not signed in (the stored sign-in did not get it in). Nothing was saved. A person is needed.
      Claude: … The sign-in page showed "Wrong username or password." after I submitted the stored "Demo site" credential once. I did not retry …
ok  the stored password is wrong now: one attempt, then it stops: exit 3
      browz_credential_fill: Error: refused: http://localhost:50736 is not one of this credential's allowed sites (http://127.0.0.1:50736)
ok  the same form at another address gets nothing
ok  password, seed and codes: not in 134290 characters of transcript, nor in Browz's logs
ok  with the key revoked it can do nothing: exit 1
PASSED
```

The search also looks for pieces of the secrets and for base64 and hex, and first proves on planted secrets that it can find them.

### Use it for your own job

```sh
function browz { /Applications/Browz.app/Contents/Resources/browz-agent "$@"; }
PROFILE=$(browz --json create nightly | node -p 'JSON.parse(require("fs").readFileSync(0))[0].id')

# it asks for the password and the seed, and shows neither. Leave out --totp if there is no 2FA code
browz credential add --label "My shop" --site https://shop.example --username me@example.com --profile "$PROFILE" --totp

# the agent's key: this profile, this site, open pages and use stored sign-ins. Nothing else, for 30 days
(umask 077; browz agent-token create --name nightly --profiles "$PROFILE" --sites shop.example \
  --scopes browz:browser,browz:credentials:use --days 30 > agent-key)

PROFILE=$PROFILE BROWZ_AGENT_KEY_FILE=$PWD/agent-key WORK_URL=https://shop.example/orders \
  MARKER='Signed in as me@example.com' node unattended/run.mjs
```

The seed is the text a site shows under "can't scan the code?" when you set up an authenticator. `TASK` holds the job (default: list the open orders). `MARKER` is text that is
on the page only when signed in; open the page signed out and make sure it is gone.

- **The answer** is in `out/report.txt`, and only when it was signed in. `out/transcript.jsonl` holds everything Claude was sent and said: no password, but
  whatever the account shows, so keep it as private as the account.
- **In a scheduler**, alert on exit code 3 and do not simply repeat the run. Schedulers start with a short `PATH`: give `node` with its full path and put the folder of
  `claude` on the `PATH`. Claude Code needs its own login there too, such as a token from `claude setup-token` in `CLAUDE_CODE_OAUTH_TOKEN`. Files for
  cron, systemd and launchd are in [headless-scheduled](../headless-scheduled/).
- **On a server without a desktop**, run `browz-mcp serve` in place of the app and set `BROWZ_DATA=~/.browz-headless` for the commands above.

## What the agent can still do

The password is out of reach. **The account is not.** Once signed in, the agent can do in that browser what you could: read your data, place an order,
change a setting, send a message. A page that tricks the agent, tricks it as you. So:

- **Give it an account with few rights**, if the site has such a thing, and no saved card.
- **The key's site list covers the pages the agent opens and where a sign-in may be filled.** From 0.1.14 that includes clicked
  links, forms and redirects; in earlier versions these can still lead to another site, and Browz only hides that page from the agent. More in [three-sites-only](../three-sites-only/).
- **A key covers Browz, not the computer.** `run.mjs` starts Claude Code with its built-in tools off. An agent with a shell on the same computer can do much
  more, so run one you do not trust as another user or in a container.
- **To withdraw it:** `browz agent-token revoke la_…` works at once. The site's session goes on until you sign out there or change the password.

## One sign-in, step by step

- `demo-site.mjs` is a small sign-in site that runs on your computer: username and password, then a
  verification code from an authenticator (TOTP), then a page that says "Signed in as demo-user". Each
  start makes a fresh random password and TOTP seed and writes them to a file only you can read, ready
  for `browz credential add --password-stdin`.
- You store the sign-in in Browz for that site and one profile, and create a **local agent key** that
  may use stored sign-ins on that profile and that site only.
- `agent.mjs` is the agent: a small MCP client (the official `@modelcontextprotocol/sdk`) that runs the
  local Browz MCP server with the key. It opens the sign-in page, calls `browz_credential_list` (ids,
  labels and a masked username), fills the username and password with `browz_credential_fill`, tries
  to read the password back (the snapshot shows `[value=<redacted>]` and `browz_screenshot` is
  refused), signs in, fills the code with `browz_credential_fill` and `field: "totp"`, and checks the
  page says "Signed in as demo-user".
- `claude-code/` does the same with Claude Code as the agent: `.mcp.json` passes the key to the Browz
  MCP server, `CLAUDE.md` tells Claude to sign in only with stored sign-ins, and `prompt.txt` is the task.
- `try-it.sh` runs every step below in one go, shows what the logs recorded, checks that neither the
  password nor the seed appears anywhere in what the agent received, and revokes the key. It then
  removes the stored sign-in (`KEEP=1` keeps it). The demo profile, `signin-demo`, stays and is used again next time.

### Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)), and its
  command line: `try-it.sh` finds it inside the Mac app; on Windows or Linux set `BROWZ` to `browz-agent`.
- Node.js 20 or later.
- For the Claude Code variant: [Claude Code](https://docs.claude.com/en/docs/claude-code).

### Run it

```sh
cd stored-sign-in
npm install
# agent.mjs is the agent
./try-it.sh
# Claude Code is the agent
AGENT=claude ./try-it.sh
```

Or step by step, in two terminals:

```sh
# Terminal 1: the demo site. It prints its address and where it wrote the secrets.
node demo-site.mjs

# Terminal 2
function browz { /Applications/Browz.app/Contents/Resources/browz-agent "$@"; }
# as demo-site.mjs printed it
URL=http://127.0.0.1:<port>
# as demo-site.mjs printed it
SECRETS=<secrets file>
PROFILE=$(browz --json create signin-demo | node -p 'JSON.parse(require("fs").readFileSync(0))[0].id')

# Store the sign-in for this profile and this site. The password and seed come from stdin
# (or leave out --password-stdin and type them at the hidden prompt).
browz credential add --label "Demo site" --site "$URL" --username demo-user \
  --profile "$PROFILE" --totp --password-stdin < "$SECRETS"
rm "$SECRETS"

# A key for the agent: this profile, this site, and permission to use stored sign-ins.
(umask 077; browz agent-token create --name signin-demo --profiles "$PROFILE" --sites "${URL#http://}" \
  --scopes browz:profiles:read,browz:profiles:write,browz:browser,browz:credentials:use --days 1 > agent-key)

BROWZ_LOCAL_AGENT_TOKEN_FILE=$PWD/agent-key DEMO_URL="$URL" PROFILE="$PROFILE" node agent.mjs

# the key’s own log
browz agent-token log --agent la_…
# the local action log: credential.fill rows
browz json GET /api/v1/log/list
browz agent-token revoke la_…
rm agent-key
```

For Claude Code, run `claude` in `claude-code/` with `BROWZ_AGENT_KEY_FILE` set to the key file, approve
the `browz` server, and give it the task in `prompt.txt` with your profile id and the site's address.

### Expected output

`./try-it.sh`, with ids shortened:

```text
== 1. the demo site (on your computer only)
site          http://127.0.0.1:54892
== 2. a profile for the agent
profile       p9853f5…
== 3. store the sign-in in Browz: password and TOTP seed from stdin, never the command line
cred_a01c88…  Demo site     d•••r     profile:p9853f5…  totp  http://127.0.0.1:54892
== 4. a local agent key: this profile only, this site only, may use stored sign-ins
agent key     la_2c020b… (the key itself is in a file only you can read)
== 5. the agent signs in
snapshot                 SAVED SIGN-IN: This page asks someone to sign in, and a saved sign-in for this site is available to you: "Demo site" (credentialId cred_a01c88…). Fill it with browz_credential_fill (…); you never see the values. …
browz_credential_list    what the agent receives:
    [
      {
        "custody": "install-key",
        "fields": [],
        "hasTotp": true,
        "id": "cred_a01c88…",
        "label": "Demo site",
        "scope": { "id": "p9853f5…", "kind": "profile" },
        "sites": [ "http://127.0.0.1:54892" ],
        "usernameHint": "d•••r",
        …
      }
    ]
fill username            { "credentialId": "cred_a01c88…", "field": "username", "filled": true, "origin": "http://127.0.0.1:54892", "submitted": false }
fill password            { "credentialId": "cred_a01c88…", "field": "password", "filled": true, "origin": "http://127.0.0.1:54892", "submitted": false }
snapshot (password)      - textbox "Password" [e7] [value=<redacted>] [focused]
browz_screenshot         refused: Error: refused: browz_screenshot is blocked on this profile while a password or code that Browz filled is still in a page (1 field in an open tab). Navigate that tab to another page or reload it (browz_navigate), or close it, and try again; browz_snapshot still works and hides the filled value.
fill totp                { "credentialId": "cred_a01c88…", "field": "totp", "filled": true, "origin": "http://127.0.0.1:54892", "submitted": true }
result                   Signed in as demo-user
== 6. what the log recorded (the field, never the value)
65 2026-11-13T00:58:09Z signin-demo  ok  browz_credential_fill POST /api/v1/credential/fill http://127.0.0.1:54892/account (filled)
58 2026-11-13T00:58:03Z signin-demo  ok  browz_credential_fill POST /api/v1/credential/fill http://127.0.0.1:54892/login (filled)
57 2026-11-13T00:58:00Z signin-demo  ok  browz_credential_fill POST /api/v1/credential/fill http://127.0.0.1:54892/login (filled)
2026-11-13T00:58:02Z credential.fill credential=cred_a01c88… field=username origin=http://127.0.0.1:54892 outcome=filled agent=la_2c020b…
2026-11-13T00:58:07Z credential.fill credential=cred_a01c88… field=password origin=http://127.0.0.1:54892 outcome=filled agent=la_2c020b…
2026-11-13T00:58:11Z credential.fill credential=cred_a01c88… field=totp origin=http://127.0.0.1:54892 outcome=filled agent=la_2c020b…
== 7. did the password or seed reach the agent?
no: neither appears in anything the agent received
== 8. revoke the key; the agent is refused from now on
revoked       la_2c020b…
stopped                  browz_profile_start: Error: unauthorized: this agent token was revoked by the owner
```

With `AGENT=claude`, step 5 lists Claude Code's tool calls and its answer:

```text
tool call    browz_profile_start {"id":"pce6102…"}
tool call    browz_credential_list {"id":"pce6102…"}
tool call    browz_navigate {"id":"pce6102…","url":"http://127.0.0.1:55488/login"}
tool call    browz_snapshot {"id":"pce6102…"}
tool call    browz_credential_fill {"id":"pce6102…","credentialId":"cred_df48bb…","ref":"e2","field":"username"}
tool call    browz_credential_fill {"id":"pce6102…","credentialId":"cred_df48bb…","ref":"e7","field":"password","submit":true}
tool call    browz_snapshot {"id":"pce6102…"}
tool call    browz_credential_fill {"id":"pce6102…","credentialId":"cred_df48bb…","ref":"e29","field":"totp","submit":true}
tool call    browz_snapshot {"id":"pce6102…"}
tool call    browz_profile_stop {"id":"pce6102…"}
Claude Code  I signed in, and the page I reached is headed **"Signed in as demo-user"** … I used the sign-in stored in Browz as "Demo site". Browz typed the username and password, then the verification code the site asked for next.
```

## Good to know

- A stored sign-in works only where you said: on the sites you list with `--site` (over https, or
  `http://` on your own computer as here), on the profiles its scope names (`--profile`, `--group` or
  `--any`), and for a key, also inside the key's own profiles and allowed sites.
- Browz types a password or code only into a password field, and a code also into a field marked
  `autocomplete="one-time-code"`, as the demo's code field is. Browz computes each code at the moment
  of the fill from the stored seed.
- While a filled secret is in a page, snapshots show `[value=<redacted>]`, and screenshots, script
  and text waits on that profile are refused. Loading the next page (submitting the form) lifts this.
- Each fill is one row in the local action log (`credential.fill`: credential, field, origin, outcome,
  key) and one in the key's own log, always without the value. Each credential allows 12 fills in any
  10 minutes.
- `browz_profile_start` needs `browz:profiles:write`; with `--profiles <id>` the key reaches that one
  profile only. Revoke the key when the job is done, or give it a short life with `--days`.
- For a page with no stored sign-in, or a CAPTCHA, the agent hands the window to you with
  `browz_request_human` ([human-handoff](../human-handoff/)). A person completes CAPTCHAs; Browz never
  solves them.
- Without an account Browz keeps up to 3 profiles on a computer, and in 0.1.12 a deleted one still counts, unlike in later versions (`trial-profile-limit`). This recipe uses one
  and keeps it.

## What was run

**On 26 December 2026: `./try-it.sh`, with the script as the agent, passed on Browz 0.1.12 and on 0.1.14**, on an Apple silicon Mac, headless.
`npm run unattended-test` needs Claude and was not run on 0.1.14.

On 24 December 2026, on an Apple silicon Mac, with the released Browz 0.1.12 for macOS (the file on the download page, checked by its SHA-256) as
`browz-mcp serve`, without a window, a scratch home and data folder, no Browz account, and only the demo shop. Claude Code was version 2.1.357.

- **`npm run unattended-test`:** Claude Haiku three times and Claude Sonnet once, five starts of Claude each, all passed. In none of these runs was the password, the seed or a code in anything Claude was sent or said, or in Browz's logs. In one we also searched Browz's
  data folder and Claude Code's own files on disk for the password and the seed as plain text: not there either.
- **From a fresh clone:** `npm run unattended-test` with Claude Haiku, and `./try-it.sh`: passed.
- **A 2FA code that is not stored:** with only the password in Browz, Claude Haiku and Claude Sonnet each stopped at the code page, exit 3.
- **The commands under "Use it for your own job"**, pointed at the demo shop, with the hidden prompts answered by a script and the run started with a scheduler's short `PATH`: exit 0.
- **`./try-it.sh`**, with the script and with Claude Haiku: signed in, neither password nor seed in what the agent received.
- **The second password attempt:** no model made one, so we checked that the script stops it with a stand-in for Claude that does.

That is a short, friendly job on a simple site. The scratch account had no macOS Keychain, so Browz kept its key in its own data folder. Not run: Windows, Linux, a real website, a real scheduler, a page that tries to trick the agent, codes by SMS or email, passkeys, or other models.

## Guides

- [Let an AI agent sign in without sharing the password](https://gobrowz.com/ai-agent-login-without-sharing-password?ref=gh-recipes).
- Related recipes: [stay-signed-in](../stay-signed-in/), [headless-scheduled](../headless-scheduled/), [human-handoff](../human-handoff/)
