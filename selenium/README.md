# Selenium attached to a saved Browz profile

Run Selenium WebDriver code in a Browz profile that keeps its cookies, storage and proxy between
runs, so a site you signed in to stays signed in.

## What it does

`main.py`:

1. Finds the profile named `selenium-recipe`, or creates it (`POST /api/v1/profile/create`), with
   a proxy from your Browz pool if you pass `--proxy-id`. The profile is kept, so the next run
   finds it again.
2. Starts it (`POST /api/v1/browser/start`, `reuse: true`). The reply has the profile's debug port.
3. Checks that ChromeDriver's major version equals the Browz engine's (from
   `http://127.0.0.1:<debugPort>/json/version`), then attaches ChromeDriver with the
   `debuggerAddress` option.
4. Opens `example.com`, reads the cookie an earlier run left, and sets it again with a 30-day expiry.
5. `driver.quit()` ends the ChromeDriver session, and `POST /api/v1/browser/stop` stops the profile.
   Browz saves the profile when it stops.

`--remove` deletes and purges the recipe's profile. `BROWZ_PROFILE_ID` uses one of your own
profiles instead, with its own proxy and sign-ins (never deleted).

- Selenium cannot attach to a running browser by itself. ChromeDriver can, through
  `debuggerAddress`. `webdriver.Chrome()` without it launches a new Chrome with none of the profile's
  fingerprint, proxy or cookies.
- The proxy is a setting on the profile, not on Selenium: no `--proxy-server` flag and no proxy
  extension. Every run of that profile goes out through it.
- A profile that is already running (open on your screen, say) is attached to and left running.

## Prerequisites

- The Browz app, installed and open ([gobrowz.com/download](https://gobrowz.com/download?ref=gh-recipes)).
- [uv](https://docs.astral.sh/uv/) (Python 3.10 or later).
- ChromeDriver with the same major version as the Browz engine (156 for Browz 0.1.12). Download it
  from [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) and put its
  path in `BROWZ_CHROMEDRIVER`. Pass the path yourself: otherwise Selenium Manager fetches a driver
  for whatever Chrome is installed on your computer, which is not the browser you attach to.
- Optional: a proxy from your Browz pool (`browz proxy add …`, or `POST /api/v1/proxy/create`).

Credentials come from `~/.browz/api-token` and `~/.browz/agent.json` (`BROWZ_DATA`, `BROWZ_TOKEN`,
`BROWZ_API` override them), so there is no token to paste.

## Run it

```sh
cd selenium
uv sync
export BROWZ_CHROMEDRIVER=/path/to/chromedriver
uv run main.py                         # creates selenium-recipe; visits: 1
uv run main.py                         # same profile; cookieFromLastRun: "1", visits: 2
uv run main.py --remove                # delete the recipe's profile
uv run main.py --proxy-id <proxy id>   # a fresh selenium-recipe behind that proxy
BROWZ_PROFILE_ID=<id> uv run main.py   # one of your own profiles (never deleted)
```

## Expected output

First and second run:

```json
{"ok": true, "profileId": "p8a277dd3f2cdea37", "createdNow": true, "selenium": "4.46.0", "browser": "156.0.8078.48", "chromedriver": "156.0.8078.80", "title": "Example Domain", "cookieFromLastRun": null, "visits": 1}
{"ok": true, "profileId": "p8a277dd3f2cdea37", "createdNow": false, "selenium": "4.46.0", "browser": "156.0.8078.48", "chromedriver": "156.0.8078.80", "title": "Example Domain", "cookieFromLastRun": "1", "visits": 2}
```

Run on 10 Dec 2026 against Browz 0.1.12 (headless agent, scratch data folder), with Selenium
4.46.0 and ChromeDriver 156.0.8078.80 from Chrome for Testing on macOS arm64. The `--proxy-id`
run used a local test proxy; its log showed both runs' requests to `example.com`, including the
second run, which had no `--proxy-id`.

## Good to know

- `selenium` is pinned to the version Browz reviews (4.46.0). ChromeDriver must match the engine's
  major version, not its exact build: 156.0.8078.80 drives engine 156.0.8078.48. When Browz moves
  to a new engine, update ChromeDriver too; a driver of another major refuses the session, and
  `main.py` says which one to get.
- Keep a cookie between runs by giving it an expiry. A cookie without one is a session cookie and
  is gone when the browser stops, in Browz as in any Chrome. Sign-ins usually set persistent cookies.
- Other Selenium bindings (Java, C#, JavaScript) have the same `debuggerAddress` option on their
  Chrome options. ChromeDriver must run on the same computer as the profile.
- `execute_script()` runs script in the page; prefer plain navigation and input where you can.
- Use it only on sites whose terms allow automated access. A person completes CAPTCHAs; Browz never solves them.
- Guide: [gobrowz.com/integrations/automation/selenium](https://gobrowz.com/integrations/automation/selenium?ref=gh-recipes).
  For Playwright or Puppeteer, see [playwright-cdp](../playwright-cdp/) and [puppeteer-cdp](../puppeteer-cdp/).
