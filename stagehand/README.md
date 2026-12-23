# Stagehand in a Browz profile

Run [Stagehand](https://docs.stagehand.dev) against a Browz profile on your own computer: `act`,
`extract` and `observe` work in a browser with the profile's own proxy, cookies and storage, plus a
consistent fingerprint.

## What it does

`index.mjs` takes a profile (yours, from `BROWZ_PROFILE_ID`, or a throwaway one, behind
`BROWZ_PROXY_ID` if you set it) and starts it with `@browz/sdk` (`POST /api/v1/browser/start`).
`stagehandOptions(session)` from the SDK then gives Stagehand `env: 'LOCAL'` and
`localBrowserLaunchOptions.cdpUrl`, so Stagehand attaches to that browser. It opens
`https://example.com/`, the model extracts the title with a zod schema and observes the main link,
and the script reads the title from the page. `stagehand.close()` detaches, the profile is stopped
through Browz (`POST /api/v1/browser/stop`), and a throwaway profile is deleted and purged.

`npm run check` makes Stagehand's page calls without a model. It checks Browz and Stagehand together
without an API key.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- Node.js 20 or later.
- An Anthropic or OpenAI API key for the model. `npm run check` needs none.
- Optional: a proxy from your Browz pool; put its id in `BROWZ_PROXY_ID`.

`@browz/sdk` reads the app's Local API token from `~/.browz/api-token` and its port from
`~/.browz/agent.json`, so there is no token to paste.

## Run it

```sh
cd stagehand
npm install
npm run check                    # the wiring, no model: should print "ok": true
cp .env.example .env             # then put your API key in .env
npm start                        # extract and observe with the model
```

## Expected output

```json
{"framework":"stagehand","mode":"no-llm","ok":true,"profileId":"p7618522a8e97c6f9","title":"Example Domain","profileLeft":false}
```

With a model the line also has `"answer":"Example Domain"`, `"model"` and `"observed"`.
`npm run check` was run on 9 Dec 2026 against Browz 0.1.12 (headless agent, scratch data folder),
Stagehand 3.7.4. The run with a model was not run for this release.

## Good to know

- Use Stagehand 3 (pinned to 3.7.4, npm tag `v3-latest`). Stagehand 4 attaches with
  `localBrowser.connect({ cdpUrl })` and then loads its own browser extension over CDP. A Browz
  profile starts with only the extensions you gave it, so Stagehand 4 waits for that extension and
  stops after 60 seconds ("Stagehand initialization timed out", measured 9 Dec 2026 with 4.5.0).
  `stagehandConnectArgs(session)` in `@browz/sdk` is ready for it if that changes.
- `stagehand.close()` on an attached browser only detaches. Stop the profile through Browz so it
  saves its cookies and storage.
- The model gets page content, never your passwords: sign in by hand once in the profile's window
  (keep the profile with `BROWZ_PROFILE_ID`) and later runs start signed in. A person completes
  CAPTCHAs; Browz never solves them.
- Use it only on sites whose terms allow automated access.
- Guide: [gobrowz.com/integrations/automation/stagehand](https://gobrowz.com/integrations/automation/stagehand?ref=gh-recipes).
