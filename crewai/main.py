"""A CrewAI crew working in a Browz browser of its own, through the Browz MCP tools.

    uv run main.py                              # with a model: ANTHROPIC_API_KEY or OPENAI_API_KEY in .env
    uv run main.py --no-llm                     # a scripted stand-in for the model, no key
    BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity: the same profile next run

1. crewai_tools.MCPServerAdapter starts the Browz MCP server (browz-mcp, inside the Browz app:
   $BROWZ_MCP, else `npx -y @browz/mcp`) over stdio and keeps ONE session open for the whole crew.
   The server reads the app's own Local API token from its data folder; no token is configured here.
2. The script opens a Browz session with browz_session_open: a fresh profile wiped on close
   (ephemeral, the default), or, with BROWZ_IDENTITY, that identity's own profile with its cookies
   and proxy (persistent).
3. One agent gets the page tools only (navigate, snapshot, act, wait, screenshot) and a task that
   names the profile id, so it cannot create, delete or touch any other profile. The crew runs.
4. The script reads the title back through Browz (browz_snapshot, for the check) and closes the
   session with browz_session_close in a finally block: an ephemeral profile is wiped, a persistent
   one is kept for next time.

Prints one JSON line and exits 0 only when the title read through Browz is "Example Domain", the
crew's answer names it, and an ephemeral profile is gone afterwards.
"""

import argparse
import json
import os
import pathlib
import re
import sys

# Before crewai is imported: no usage telemetry or tracing for this run.
os.environ.setdefault("CREWAI_DISABLE_TELEMETRY", "true")
os.environ.setdefault("CREWAI_TRACING_ENABLED", "false")
os.environ.setdefault("OTEL_SDK_DISABLED", "true")

from browz.agents import mcp_stdio_command, mcp_stdio_env  # noqa: E402
from crewai import LLM, Agent, BaseLLM, Crew, Task  # noqa: E402
from crewai_tools import MCPServerAdapter  # noqa: E402
from mcp import StdioServerParameters  # noqa: E402

HERE = pathlib.Path(__file__).resolve().parent
URL = os.environ.get("BROWZ_TEST_URL", "https://example.com/")
# The tools the agent gets. Opening and closing the session stays with the script.
PAGE_TOOLS = ["browz_navigate", "browz_snapshot", "browz_act", "browz_wait", "browz_screenshot"]
SCRIPT_TOOLS = ["browz_session_open", "browz_session_close", "browz_profile_list"]


def load_env(path=HERE / ".env"):
    """KEY=value lines from .env into os.environ; variables already set win."""
    if path.exists():
        for line in path.read_text().splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and value.strip() and not key.startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def local_mcp_server():
    """The local Browz MCP server over stdio. Only BROWZ_* settings are passed on (a non-default data
    folder or port); the token stays in the data folder."""
    command, args = mcp_stdio_command()
    return StdioServerParameters(command=command, args=args, env=mcp_stdio_env())


def first_json(text):
    text = str(text)
    return json.JSONDecoder().raw_decode(text[text.find("{"):])[0]


def model():
    """The model: LLM_MODEL ("provider/model") if set, else by the key that is set."""
    if os.environ.get("LLM_MODEL"):
        return LLM(model=os.environ["LLM_MODEL"])
    if os.environ.get("ANTHROPIC_API_KEY"):
        return LLM(model="anthropic/claude-haiku-5-5")
    if os.environ.get("OPENAI_API_KEY"):
        return LLM(model="openai/gpt-5.4-mini")
    raise SystemExit("set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env, or run with --no-llm")


class ScriptedLLM(BaseLLM):
    """--no-llm: answers from a script instead of a provider, in CrewAI's text tool format (Thought /
    Action / Action Input, then Final Answer). It asks for the same tool calls a model would
    (navigate, then snapshot) and answers with the title the snapshot showed. Everything else is
    real: the crew, the agent loop, the MCP tools, Browz and the browser."""

    turn: int = 0

    def call(self, messages, tools=None, callbacks=None, available_functions=None, **kwargs):
        text = messages if isinstance(messages, str) else "\n".join(str(m.get("content", "")) for m in messages)
        pid = re.search(r"profile id (\S+?)[.\s]", text).group(1)
        self.turn += 1
        if self.turn == 1:
            return (f"Thought: I open the page first.\nAction: browz_navigate\n"
                    f'Action Input: {json.dumps({"id": pid, "url": URL})}')
        if self.turn == 2:
            return f'Thought: Now I read it.\nAction: browz_snapshot\nAction Input: {json.dumps({"id": pid})}'
        title = re.findall(r"Title: ([^\n\\]*)", text)
        return f"Thought: I now know the final answer\nFinal Answer: The page title is {title[-1].strip() if title else 'unknown'}."

    def supports_function_calling(self):
        return False


def run(args, result):
    identity = os.environ.get("BROWZ_IDENTITY", "").strip()
    with MCPServerAdapter(local_mcp_server(), *PAGE_TOOLS, *SCRIPT_TOOLS, connect_timeout=60) as tool_list:
        tools = {t.name: t for t in tool_list}
        open_args = {"task": "CrewAI crew: read a page title"}
        if identity:
            open_args |= {"mode": "persistent", "identity": identity}
        session = first_json(tools["browz_session_open"].run(**open_args))
        pid = session["profileId"]
        result |= {"profileId": pid, "sessionMode": session["mode"]}
        try:
            browser_agent = Agent(
                role="Browser operator",
                goal="Do web tasks in the one Browz browser you are given",
                backstory="You control a web browser only through the browz_* tools. Read pages with browz_snapshot.",
                tools=[tools[n] for n in PAGE_TOOLS],
                llm=ScriptedLLM(model="scripted") if args.no_llm else model(),
                max_iter=15,
                verbose=False,
            )
            task = Task(
                description=f"You work in the Browz browser with profile id {pid}. Pass that id to every "
                            f"browz_* tool. Open {URL} and tell me the exact title of the page.",
                expected_output="The page title",
                agent=browser_agent,
            )
            result["answer"] = str(Crew(agents=[browser_agent], tasks=[task]).kickoff())
            title = re.search(r"^Title: (.*)$", str(tools["browz_snapshot"].run(id=pid)), re.M)
            result["title"] = title.group(1).strip() if title else None
        finally:
            tools["browz_session_close"].run(sessionId=session["sessionId"])
        result["profileLeft"] = pid in str(tools["browz_profile_list"].run())


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--no-llm", action="store_true", help="a scripted stand-in for the model, no API key")
    args = p.parse_args()
    load_env()
    result = {"framework": "crewai", "mode": "no-llm" if args.no_llm else "llm", "ok": False}
    try:
        run(args, result)
    except Exception as e:  # noqa: BLE001 - every failure is reported in the result line
        while isinstance(e, BaseExceptionGroup) and e.exceptions:
            e = e.exceptions[0]
        result["error"] = f"{type(e).__name__}: {e}"
    persistent = result.get("sessionMode") == "persistent"
    result["ok"] = (result.get("title") == "Example Domain" and "Example Domain" in str(result.get("answer"))
                    and result.get("profileLeft") == persistent)
    print(json.dumps(result))
    sys.exit(0 if result["ok"] else 1)


if __name__ == "__main__":
    main()
