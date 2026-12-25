"""A Google ADK agent working in a Browz browser of its own, through the Browz MCP tools.

    uv run main.py                              # with Gemini: GOOGLE_API_KEY in .env
    uv run main.py --no-llm                     # a scripted stand-in for the model, no key
    BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity: the same profile next run

1. The script opens a Browz session with browz_session_open over its own MCP connection (browz-mcp,
   inside the Browz app: $BROWZ_MCP, else `npx -y @browz/mcp`): a fresh profile wiped on close
   (ephemeral, the default), or, with BROWZ_IDENTITY, that identity's own profile with its cookies
   and proxy (persistent). The server reads the app's own Local API token from its data folder; no
   token is configured here.
2. An ADK LlmAgent gets the page tools only (navigate, snapshot, act, wait, screenshot) through an
   McpToolset with a tool_filter, and an instruction that names the profile id. It has no tool that
   creates, deletes or lists profiles. A Browz session belongs to Browz, not to one MCP connection, so
   the profile the script opened works from the toolset's connection too.
3. The script reads the title back through Browz (browz_snapshot, for the check) and closes the
   session in a finally block, whatever the agent did: an ephemeral profile is wiped, a persistent
   one is kept for next time.

Prints one JSON line and exits 0 only when the title read through Browz is "Example Domain", the
agent's answer names it, and an ephemeral profile is gone afterwards.
"""

import argparse
import asyncio
import json
import os
import pathlib
import re
import sys
from typing import Any

from browz.agents import mcp_stdio_command, mcp_stdio_env
from google.adk.agents import LlmAgent
from google.adk.models.base_llm import BaseLlm
from google.adk.models.llm_response import LlmResponse
from google.adk.runners import InMemoryRunner
from google.adk.tools.mcp_tool.mcp_session_manager import StdioConnectionParams
from google.adk.tools.mcp_tool.mcp_toolset import McpToolset
from google.genai import types
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

HERE = pathlib.Path(__file__).resolve().parent
URL = os.environ.get("BROWZ_TEST_URL", "https://example.com/")
TASK = f"Open {URL} and tell me the exact title of the page."
# The tools the agent gets. Profile and session tools stay with the script.
PAGE_TOOLS = ["browz_navigate", "browz_snapshot", "browz_act", "browz_wait", "browz_screenshot"]


def load_env(path=HERE / ".env"):
    """KEY=value lines from .env into os.environ; variables already set win."""
    if path.exists():
        for line in path.read_text().splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and value.strip() and not key.startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def server_params() -> StdioServerParameters:
    """How to start the local Browz MCP server. Only BROWZ_* settings are passed on (a non-default data
    folder, or a local agent key file); the token stays in the data folder."""
    command, args = mcp_stdio_command()
    return StdioServerParameters(command=command, args=args, env=mcp_stdio_env())


def text_of(result: Any) -> str:
    """A tool result as text."""
    return "\n".join(getattr(c, "text", "") for c in getattr(result, "content", None) or [])


def first_json(result: Any) -> dict:
    """The first JSON object in a tool result's text."""
    text = text_of(result)
    return json.JSONDecoder().raw_decode(text[text.find("{"):])[0]


async def call(browz: ClientSession, name: str, **arguments: Any) -> Any:
    """Call a Browz tool from the script (not through the agent); a tool error raises."""
    result = await browz.call_tool(name, arguments)
    if result.is_error:
        raise RuntimeError(f"{name}: {text_of(result)[:300]}")
    return result


def title_in(text: str):
    """The page title in a browz_snapshot result's text ("Title: ..." line; JSON-escaped in tool output)."""
    m = re.search(r"Title: (.*?)(?:\\n|\n|\"|$)", text)
    return m.group(1).strip() if m else None


class ScriptedModel(BaseLlm):
    """--no-llm: an ADK model that asks for the same tool calls a model would (navigate, then snapshot)
    and then answers with the title the snapshot shows. Everything else is real: the Runner's loop, the
    MCP server and tools, Browz and the browser."""

    model: str = "scripted"
    pid: str

    async def generate_content_async(self, llm_request, stream=False):
        results = [p.function_response for c in llm_request.contents for p in c.parts or [] if p.function_response]
        if not results:
            part = types.Part.from_function_call(name="browz_navigate", args={"id": self.pid, "url": URL})
        elif len(results) == 1:
            part = types.Part.from_function_call(name="browz_snapshot", args={"id": self.pid})
        else:
            part = types.Part(text=f"The page title is {title_in(json.dumps(results[-1].response))}.")
        yield LlmResponse(content=types.Content(role="model", parts=[part]))


async def ask(agent: LlmAgent) -> str:
    """Run the agent once on TASK and return its final answer."""
    runner = InMemoryRunner(agent=agent, app_name="browz-recipe")
    session = await runner.session_service.create_session(app_name="browz-recipe", user_id="local")
    answer = ""
    async for event in runner.run_async(user_id="local", session_id=session.id,
                                        new_message=types.UserContent(TASK)):
        if event.is_final_response() and event.content:
            answer = "".join(p.text or "" for p in event.content.parts or [])
    return answer


async def run(args, result: dict) -> None:
    if not args.no_llm and not os.environ.get("GOOGLE_API_KEY"):
        raise SystemExit("set GOOGLE_API_KEY in .env, or run with --no-llm")
    identity = os.environ.get("BROWZ_IDENTITY", "").strip()
    async with stdio_client(server_params()) as (read, write), ClientSession(read, write) as browz:
        await browz.initialize()
        open_args = {"task": "Google ADK agent: " + TASK[:150]}
        if identity:
            open_args |= {"mode": "persistent", "identity": identity}
        session = first_json(await call(browz, "browz_session_open", **open_args))
        pid = session["profileId"]
        result |= {"profileId": pid, "sessionMode": session.get("mode")}
        # Opening a slow page can take longer than the 5-second default, so the timeout is raised.
        toolset = McpToolset(
            connection_params=StdioConnectionParams(server_params=server_params(), timeout=120),
            tool_filter=PAGE_TOOLS,
        )
        try:
            result["tools"] = sorted(t.name for t in await toolset.get_tools())
            agent = LlmAgent(
                name="browz_agent",
                model=ScriptedModel(pid=pid) if args.no_llm else os.environ.get("LLM_MODEL", "gemini-3.6-flash"),
                instruction=(f"You work in one Browz browser, profile id {pid}. Pass that id to every browz_* "
                             "tool. Read pages with browz_snapshot. Answer briefly."),
                tools=[toolset],
            )
            result["answer"] = await ask(agent)
            result["title"] = title_in(text_of(await call(browz, "browz_snapshot", id=pid)))
        finally:
            await toolset.close()
            closed = first_json(await call(browz, "browz_session_close", sessionId=session["sessionId"]))
            result["cleanup"] = closed.get("cleanup")
            result["profileLeft"] = pid in text_of(await call(browz, "browz_profile_list"))


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--no-llm", action="store_true", help="a scripted stand-in for the model, no API key")
    args = p.parse_args()
    load_env()
    result = {"framework": "google-adk", "mode": "no-llm" if args.no_llm else "llm", "ok": False}
    try:
        asyncio.run(run(args, result))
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
