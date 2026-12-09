"""A Pydantic AI agent working in a Browz browser of its own, through the Browz MCP tools.

    uv run main.py                              # with a model: ANTHROPIC_API_KEY or OPENAI_API_KEY in .env
    uv run main.py --no-llm                     # a scripted stand-in for the model, no key
    BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity: the same profile next run

1. Pydantic AI's MCPToolset starts the Browz MCP server (browz-mcp, inside the Browz app: $BROWZ_MCP,
   else `npx -y @browz/mcp`) over stdio and keeps ONE connection open for the whole `async with`
   block. The server reads the app's own Local API token from its data folder; no token is
   configured here.
2. The script opens a Browz session with browz_session_open: a fresh profile wiped on close
   (ephemeral, the default), or, with BROWZ_IDENTITY, that identity's own profile with its cookies
   and proxy (persistent).
3. A pydantic_ai Agent gets the page tools only (navigate, snapshot, act, wait, screenshot) through
   `filtered()`, and instructions that name the profile id, so it cannot create, delete or touch any
   other profile. Its answer is typed: a `Page` with the title.
4. The script reads the title back through Browz (browz_snapshot, for the check) and closes the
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
from pydantic import BaseModel
from pydantic_ai import Agent
from pydantic_ai.mcp import MCPToolset, StdioTransport
from pydantic_ai.messages import ModelMessage, ModelResponse, ToolCallPart, ToolReturnPart
from pydantic_ai.models.function import AgentInfo, FunctionModel

HERE = pathlib.Path(__file__).resolve().parent
URL = os.environ.get("BROWZ_TEST_URL", "https://example.com/")
TASK = f"Open {URL} and tell me the exact title of the page."
# The tools the agent gets. Profile and session tools stay with the script.
PAGE_TOOLS = {"browz_navigate", "browz_snapshot", "browz_act", "browz_wait", "browz_screenshot"}


class Page(BaseModel):
    """The agent's typed answer."""
    title: str


def load_env(path=HERE / ".env"):
    """KEY=value lines from .env into os.environ; variables already set win."""
    if path.exists():
        for line in path.read_text().splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and value.strip() and not key.startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def browz_toolset() -> MCPToolset:
    """An MCPToolset for the local Browz MCP server over stdio. Only BROWZ_* settings are passed on
    (a non-default data folder or port); the token stays in the data folder. Opening a profile can
    take longer than a default timeout, so both are raised."""
    command, args = mcp_stdio_command()
    return MCPToolset(StdioTransport(command=command, args=args, env=mcp_stdio_env()),
                      init_timeout=60, read_timeout=120)


def text_of(out: Any) -> str:
    """direct_call_tool's result as text (a string, a list of parts, or structured content)."""
    if isinstance(out, str):
        return out
    if isinstance(out, list):
        return "\n".join(text_of(o) for o in out)
    return json.dumps(out)


async def call(browz: MCPToolset, name: str, **arguments: Any) -> Any:
    """Call a Browz tool from the script (not through the agent) and return its result."""
    return await browz.direct_call_tool(name, arguments)


def first_json(out: Any) -> dict:
    """A tool result as a dict: its structured content, else the first JSON object in its text."""
    if isinstance(out, dict):
        return out
    text = text_of(out)
    return json.JSONDecoder().raw_decode(text[text.find("{"):])[0]


def title_in(snapshot: Any):
    """The page title from a browz_snapshot result: its structured content's "title" (what Pydantic AI
    hands over when the server sends structured content), else the "Title: ..." line of its text."""
    if isinstance(snapshot, dict):
        return snapshot.get("title")
    m = re.search(r"^Title: (.*)$", text_of(snapshot), re.M)
    return m.group(1).strip() if m else None


def model():
    """The model: Anthropic if ANTHROPIC_API_KEY is set, else OpenAI. LLM_MODEL picks the model."""
    if os.environ.get("ANTHROPIC_API_KEY"):
        return "anthropic:" + os.environ.get("LLM_MODEL", "claude-haiku-5-5")
    if os.environ.get("OPENAI_API_KEY"):
        return "openai:" + os.environ.get("LLM_MODEL", "gpt-5.4-mini")
    raise SystemExit("set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env, or run with --no-llm")


def scripted(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
    """--no-llm: Pydantic AI's FunctionModel calls this instead of a provider. It asks for the same
    tool calls a model would (navigate, then snapshot) and returns the typed answer with the title the
    snapshot shows. Everything else is real: the Agent's run loop, the MCP tools, Browz and the browser."""
    pid = re.search(r"profile id (\S+?)[.\s]", info.instructions or "").group(1)
    results = [p for m in messages for p in m.parts if isinstance(p, ToolReturnPart)]
    if not results:
        return ModelResponse(parts=[ToolCallPart("browz_navigate", {"id": pid, "url": URL})])
    if len(results) == 1:
        return ModelResponse(parts=[ToolCallPart("browz_snapshot", {"id": pid})])
    output_tool = info.output_tools[0].name
    return ModelResponse(parts=[ToolCallPart(output_tool, {"title": title_in(results[-1].content)})])


async def run(args, result: dict) -> None:
    identity = os.environ.get("BROWZ_IDENTITY", "").strip()
    browz = browz_toolset()
    async with browz:                                    # one browz-mcp process for the whole run
        open_args = {"task": "Pydantic AI agent: " + TASK[:150]}
        if identity:
            open_args |= {"mode": "persistent", "identity": identity}
        session = first_json(await call(browz, "browz_session_open", **open_args))
        pid = session["profileId"]
        result |= {"profileId": pid, "sessionMode": session.get("mode")}
        try:
            agent = Agent(
                FunctionModel(scripted) if args.no_llm else model(),
                output_type=Page,
                toolsets=[browz.filtered(lambda ctx, tool: tool.name in PAGE_TOOLS)],
                instructions=(f"You work in one Browz browser, profile id {pid}. Pass that id to every browz_* "
                              "tool. Read pages with browz_snapshot. Answer briefly."),
            )
            page = (await agent.run(TASK)).output
            result["answer"] = f"The page title is {page.title}."
            result["title"] = title_in(await call(browz, "browz_snapshot", id=pid))
        finally:
            closed = first_json(await call(browz, "browz_session_close", sessionId=session["sessionId"]))
            result["cleanup"] = closed.get("cleanup")
            result["profileLeft"] = pid in text_of(await call(browz, "browz_profile_list"))


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--no-llm", action="store_true", help="a scripted stand-in for the model, no API key")
    args = p.parse_args()
    load_env()
    result = {"framework": "pydantic-ai", "mode": "no-llm" if args.no_llm else "llm", "ok": False}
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
