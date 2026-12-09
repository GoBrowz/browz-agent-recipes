"""browser-use 1.0 driving a Browz profile over CDP.

    uv run main.py               # the task with a model: ANTHROPIC_API_KEY or OPENAI_API_KEY in .env
    uv run main.py --no-llm      # the Browz wiring only: a scripted stand-in for the model, no key

1. A profile: BROWZ_PROFILE_ID (one of yours, with its own proxy and sign-ins; started and stopped,
   never deleted), or a throwaway profile, behind BROWZ_PROXY_ID if you set it (a proxy from your
   Browz pool), deleted again at the end.
2. Browz starts it through the Local API and answers with its DevTools endpoint.
3. browser-use attaches with Browser(cdp_url=...): it drives that browser, it never launches one.
4. The agent runs; the page title is read back through Browz itself, not taken from the model.
5. The profile is stopped through Browz (which saves its cookies and storage); a throwaway one is
   deleted and purged.

Prints one JSON line and exits 0 only when the title read through Browz is "Example Domain", the
agent's answer names it, and no throwaway profile is left.
"""

import argparse
import asyncio
import json
import os
import pathlib
import sys
import time

from browser_use import Agent, Browser
from browz import Browz
from browz.agents import local_credentials

HERE = pathlib.Path(__file__).resolve().parent
URL = os.environ.get("BROWZ_TEST_URL", "https://example.com/")
TASK = f"Open {URL} and tell me the exact title of the page."


def load_env(path=HERE / ".env"):
    """KEY=value lines from .env into os.environ; variables already set win."""
    if path.exists():
        for line in path.read_text().splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and value.strip() and not key.startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def make_llm():
    """The model: LLM_MODEL if set, else by the key that is set."""
    from browser_use import ChatAnthropic, ChatOpenAI

    model = os.environ.get("LLM_MODEL", "")
    if os.environ.get("ANTHROPIC_API_KEY") and not model.startswith("gpt"):
        return ChatAnthropic(model=model or "claude-haiku-5-5")
    if os.environ.get("OPENAI_API_KEY"):
        return ChatOpenAI(model=model or "gpt-5.4-mini")
    raise SystemExit("set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env, or run with --no-llm")


def scripted_llm():
    """--no-llm: a Pydantic AI FunctionModel in place of a provider. It writes the same kind of Python
    cell a model would (browser-use 1.0 agents act by running Python in a REPL), then finishes with
    the title the cell printed. Everything else is the real Agent, browser and profile."""
    from pydantic_ai.messages import ModelResponse, ToolCallPart, ToolReturnPart
    from pydantic_ai.models.function import FunctionModel

    def respond(messages, info):
        returns = [p for m in messages for p in getattr(m, "parts", []) if isinstance(p, ToolReturnPart)]
        if not returns:
            cell = f"goto_url({URL!r})\nimport time; time.sleep(1)\nprint(page_info()['title'])"
            return ModelResponse(parts=[ToolCallPart("python", {"code": cell})])
        printed = "".join(str(c) for c in returns[-1].content).strip()
        return ModelResponse(parts=[ToolCallPart("finish", {"result": f"The page title is {printed}."})])

    return FunctionModel(respond)


async def run_agent(session, args):
    # Attach to the browser Browz started. Browser() alone would be a cloud browser and
    # Browser('chromium') a fresh local one: neither has the profile's fingerprint, proxy or cookies.
    browser = Browser(cdp_url=session.cdp_endpoint)
    llm = scripted_llm() if args.no_llm else make_llm()
    agent = Agent(TASK, llm=llm, browser=browser, judge=not args.no_llm)
    history = await agent.run(max_steps=args.max_steps)
    return history.final_result()


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--no-llm", action="store_true", help="check the Browz wiring without a model")
    p.add_argument("--max-steps", type=int, default=10)
    args = p.parse_args()
    load_env()

    host, token = local_credentials()  # BROWZ_TOKEN, else the app's own token file
    browz = Browz(token=token, host=host)
    result = {"framework": "browser-use", "mode": "no-llm" if args.no_llm else "llm", "ok": False}

    own = os.environ.get("BROWZ_PROFILE_ID")
    proxy = os.environ.get("BROWZ_PROXY_ID")
    profile_id = own or browz.profiles.create(
        name=f"recipe-browser-use-{int(time.time() * 1000)}", **({"proxyId": proxy} if proxy else {})
    )["id"]
    result["profileId"] = profile_id
    started = False
    try:
        session = browz.browser.start(profile_id)
        started = True
        result["answer"] = asyncio.run(run_agent(session, args))
        # Read back through Browz: the agent's page is in the profile's own browser.
        result["title"] = browz.browser.evaluate(profile_id, "document.title").get("value")
    except Exception as e:  # noqa: BLE001 - every failure is reported in the result line
        result["error"] = f"{type(e).__name__}: {e}"
    finally:
        if started:
            browz.browser.stop(profile_id)
        if not own:
            browz.profiles.delete(profile_id)
            browz.profiles.purge(profile_id)
    result["profileLeft"] = (not own) and any(x["id"] == profile_id for x in browz.profiles.list())
    result["ok"] = (result.get("title") == "Example Domain" and "Example Domain" in str(result.get("answer"))
                    and not result["profileLeft"])
    print(json.dumps(result))
    sys.exit(0 if result["ok"] else 1)


if __name__ == "__main__":
    main()
