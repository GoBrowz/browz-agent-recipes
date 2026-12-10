"""Selenium (Python) attached to a saved Browz profile, through ChromeDriver's debuggerAddress.

    uv sync
    BROWZ_CHROMEDRIVER=/path/to/chromedriver uv run main.py            # run it twice: the cookie stays
    BROWZ_CHROMEDRIVER=... uv run main.py --proxy-id <id>              # first run: the profile gets this proxy
    BROWZ_CHROMEDRIVER=... BROWZ_PROFILE_ID=<id> uv run main.py        # one of your own profiles
    uv run main.py --remove                                            # delete the recipe's profile

1. Find the profile named "selenium-recipe", or create it (with BROWZ_PROXY_ID / --proxy-id as its
   proxy). It is kept between runs, so its cookies and storage are too.
2. Start it through the Local API (POST /api/v1/browser/start). The reply has the debug port.
3. Attach ChromeDriver to 127.0.0.1:<debugPort> with the debuggerAddress option. Selenium cannot
   attach on its own, and webdriver.Chrome() without debuggerAddress would launch a new browser with
   none of the profile's fingerprint, proxy or cookies.
4. Open example.com, read a cookie set by an earlier run, then set it again with a 30-day expiry.
5. driver.quit() ends the ChromeDriver session; Browz stops the profile and saves it.

ChromeDriver's MAJOR version must equal the Browz engine's (the "Browser" field of
http://127.0.0.1:<debugPort>/json/version). Pass its path in BROWZ_CHROMEDRIVER: otherwise Selenium
Manager downloads a driver for whatever Chrome is installed, which is not the browser you attach to.

Credentials: BROWZ_TOKEN and BROWZ_API (host:port) when set, otherwise the token in
<BROWZ_DATA or ~/.browz>/api-token and the port in agent.json (default 50333).
"""

import argparse
import json
import os
import pathlib
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from importlib.metadata import version

from selenium import webdriver
from selenium.webdriver.chrome.service import Service

PROFILE_NAME = "selenium-recipe"
COOKIE = "recipe_visits"
URL_TO_OPEN = os.environ.get("BROWZ_TEST_URL", "https://example.com/")

# ── Local API credentials: the Browz app writes its token to <data dir>/api-token ──────────────
DATA = pathlib.Path(os.environ.get("BROWZ_DATA") or pathlib.Path.home() / ".browz")


def credentials():
    token = os.environ.get("BROWZ_TOKEN") or (DATA / "api-token").read_text().strip()
    host = os.environ.get("BROWZ_API")
    if not host:
        port = 50333
        try:
            port = json.loads((DATA / "agent.json").read_text()).get("port") or port
        except (OSError, ValueError):
            pass
        host = f"127.0.0.1:{port}"
    return host, token


HOST, TOKEN = credentials()


def api(path, body=None, timeout=120):
    """One Local API call: GET without a body, POST with one. Raises with the agent's message."""
    req = urllib.request.Request(
        f"http://{HOST}{path}",
        data=None if body is None else json.dumps(body).encode(),
        method="GET" if body is None else "POST",
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            reply = json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as e:
        reply = json.loads(e.read() or b"{}")
        raise RuntimeError(f"{path}: HTTP {e.code}: {reply.get('msg') or reply.get('error')}") from None
    if reply.get("code", 0) != 0:
        raise RuntimeError(f"{path}: {reply.get('msg') or reply}")
    return reply


def find_recipe_profile():
    q = urllib.parse.quote(PROFILE_NAME)
    profiles = api(f"/api/v1/profile/list?q={q}").get("data") or []
    if isinstance(profiles, dict):
        profiles = profiles.get("list") or profiles.get("profiles") or []
    return next((p for p in profiles if p.get("name") == PROFILE_NAME), None)


def major(text):
    m = re.search(r"(\d+)\.\d+\.\d+\.\d+", text or "")
    return int(m.group(1)) if m else None


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--proxy-id", default=os.environ.get("BROWZ_PROXY_ID"),
                   help="a proxy from your Browz pool, set on the profile when it is created")
    p.add_argument("--remove", action="store_true", help="delete and purge the recipe's profile, then exit")
    args = p.parse_args()

    if args.remove:
        found = find_recipe_profile()
        if found:
            api("/api/v1/profile/delete", {"id": found["id"]})
            api("/api/v1/profile/purge", {"id": found["id"]})
        print(json.dumps({"ok": True, "removed": found["id"] if found else None}))
        return 0

    driver_path = os.environ.get("BROWZ_CHROMEDRIVER")
    if not driver_path:
        sys.exit("Set BROWZ_CHROMEDRIVER to a ChromeDriver of the Browz engine's major version (see README).")

    # 1. The profile: yours, or the recipe's own, kept between runs.
    created = False
    profile_id = os.environ.get("BROWZ_PROFILE_ID")
    if not profile_id:
        found = find_recipe_profile()
        if found:
            profile_id = found["id"]
        else:
            body = {"name": PROFILE_NAME, **({"proxyId": args.proxy_id} if args.proxy_id else {})}
            profile_id = api("/api/v1/profile/create", body)["data"]["id"]
            created = True

    result = {"ok": False, "profileId": profile_id, "createdNow": created, "selenium": version("selenium")}
    driver = None
    session = None
    try:
        # 2. Start through Browz. reuse: True attaches to a profile that is already open.
        session = api("/api/v1/browser/start", {"id": profile_id, "reuse": True})["data"]
        address = f"127.0.0.1:{session['debugPort']}"

        # The driver must match the engine's major version, or ChromeDriver refuses the session.
        with urllib.request.urlopen(f"http://{address}/json/version", timeout=10) as res:
            engine = json.loads(res.read())["Browser"]
        driver_version = subprocess.run([driver_path, "--version"], capture_output=True, text=True).stdout
        if major(engine) != major(driver_version):
            raise RuntimeError(f"ChromeDriver {driver_version.split()[1]} does not match the engine {engine}: "
                               f"use ChromeDriver {major(engine)}")

        # 3. Attach.
        options = webdriver.ChromeOptions()
        options.add_experimental_option("debuggerAddress", address)
        driver = webdriver.Chrome(service=Service(executable_path=driver_path), options=options)
        result["browser"] = driver.capabilities.get("browserVersion")
        result["chromedriver"] = (driver.capabilities.get("chrome") or {}).get("chromedriverVersion", "").split(" ")[0]

        # 4. The task: open a page and read what an earlier run left in this profile.
        driver.set_page_load_timeout(30)
        driver.get(URL_TO_OPEN)
        result["title"] = driver.title
        previous = driver.get_cookie(COOKIE)
        visits = int(previous["value"]) + 1 if previous else 1
        result["cookieFromLastRun"] = previous["value"] if previous else None
        # A cookie with an expiry survives a browser restart; a session cookie (no expiry) does not.
        driver.add_cookie({"name": COOKIE, "value": str(visits), "path": "/",
                           "expiry": int(time.time()) + 30 * 24 * 3600})
        result["visits"] = visits
        result["ok"] = True
    finally:
        # 5. End the ChromeDriver session, then let Browz stop the browser and save the profile.
        if driver is not None:
            try:
                driver.quit()
            except Exception:  # noqa: BLE001 - the profile is stopped below either way
                pass
        if session is not None and not session.get("alreadyRunning"):
            api("/api/v1/browser/stop", {"id": profile_id})
        print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
