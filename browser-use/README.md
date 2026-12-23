# browser-use in a Browz profile

Run a [browser-use](https://docs.browser-use.com) agent in a Browz profile instead of a fresh
browser: the agent works in a browser with the profile's own proxy, cookies and storage, plus a
consistent fingerprint, in a window you can watch.

## What it does

`main.py` takes a profile (yours, from `BROWZ_PROFILE_ID`, or a throwaway one, behind
`BROWZ_PROXY_ID` if you set it), starts it through the Local API (`POST /api/v1/browser/start`),
and gives browser-use its DevTools endpoint with `Browser(cdp_url=...)`. The agent opens
`https://example.com/` and reports the title; the script reads the title back through Browz
(`POST /api/v1/browser/evaluate`), stops the profile (`POST /api/v1/browser/stop`) and deletes and
purges a throwaway one.

Two rules make the difference:

- **Attach, never launch.** In browser-use 1.0, `Browser()` alone is a cloud browser and
  `Browser('chromium')` a new local one. Neither has the profile's identity, proxy or sign-ins.
  `Browser(cdp_url=...)` drives the browser Browz started.
- **Stop through Browz.** When `agent.run()` ends, browser-use detaches and leaves a `cdp_url`
  browser running. The script then stops the profile through Browz, which saves its cookies and storage.

`--no-llm` swaps the model for a scripted Pydantic AI `FunctionModel` that writes the same kind of
Python cell a model would. It checks Browz and browser-use together without an API key.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- [uv](https://docs.astral.sh/uv/) (Python 3.11 or later).
- An Anthropic or OpenAI API key for the model. `--no-llm` needs none.
- Optional: a proxy from your Browz pool (`browz proxy add …`, or `POST /api/v1/proxy/create`);
  put its id in `BROWZ_PROXY_ID`.

The Browz SDK (`browz-mcp` on PyPI, imported as `browz`) reads the app's Local API token from
`~/.browz/api-token` and its port from `~/.browz/agent.json`, so there is no token to paste.

## Run it

```sh
cd browser-use
uv sync
uv run main.py --no-llm          # the wiring, no model: should print "ok": true
cp .env.example .env             # then put your API key in .env
uv run main.py                   # the agent with the model
BROWZ_PROFILE_ID=<id> uv run main.py   # one of your own profiles (started and stopped, never deleted)
```

## Expected output

```json
{"framework": "browser-use", "mode": "no-llm", "ok": true, "profileId": "pff7cf9eb7a32ef5b", "answer": "The page title is Example Domain.", "title": "Example Domain", "profileLeft": false}
```

Run with `--no-llm` on 9 Dec 2026 against Browz 0.1.12 (headless agent, scratch data folder),
browser-use 1.0.12. The run with a model uses the same profile wiring and was not run for this
release.

## Good to know

- browser-use is pinned to 1.0.12, as its README advises (`browser-use==<version>`). browser-use 1.0
  changed the API from 0.x: `Browser(cdp_url=...)` is the 1.0 name, and `BrowserSession` and
  `BrowserProfile` are gone.
- The profile's own window size, proxy and fingerprint replace browser-use's launch options. With a
  `cdp_url` browser, browser-use sets none of them.
- browser-use sends anonymous usage telemetry by default. Set `ANONYMIZED_TELEMETRY=false` to turn it off.
- The agent never sees your passwords: sign in by hand once in the profile's window (keep the
  profile with `BROWZ_PROFILE_ID`) and later runs start signed in. A person completes CAPTCHAs;
  Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/automation/browser-use](https://gobrowz.com/integrations/automation/browser-use?ref=gh-recipes).
