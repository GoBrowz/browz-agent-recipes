"""An OpenAI Agents SDK agent working in a Browz browser of its own, through the local Browz MCP server.

    uv run main.py                              # with a model: OPENAI_API_KEY in .env
    uv run main.py --no-llm                     # a scripted stand-in for the model, no key
    BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity: the same profile next run

1. The Agents SDK's MCPServerStdio starts the Browz MCP server (browz-mcp, inside the Browz app:
   $BROWZ_MCP, else `npx -y @browz/mcp`) over stdio and keeps ONE connection open for the whole
   `async with` block. The server reads the app's own Local API token from its data folder; no token
   is configured here.
2. The script opens a Browz session with browz_session_open: a fresh profile wiped on close
   (ephemeral, the default), or, with BROWZ_IDENTITY, that identity's own profile with its cookies
   and proxy (persistent).
3. An Agent gets the page tools only (navigate, snapshot, act, wait, screenshot) through the server's
   static tool filter, and instructions that name the profile id, so it cannot create, delete or touch
   any other profile.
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

from agents import Agent, Runner, set_tracing_disabled
from agents.items import ModelResponse
from agents.mcp import MCPServerStdio, create_static_tool_filter
from agents.models.interface import Model
from agents.usage import Usage
from browz.agents import mcp_stdio_command, mcp_stdio_env
from openai.types.responses import ResponseFunctionToolCall, ResponseOutputMessage, ResponseOutputText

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


def mcp_server() -> MCPServerStdio:
    """The local Browz MCP server over stdio, limited to the page tools for the agent. Only BROWZ_*
    settings are passed on (a non-default data folder, or a local agent key file); the token stays in
    the data folder. Opening a profile can take longer than the 5-second default, so it is raised."""
    command, args = mcp_stdio_command()
    params = {"command": command, "args": args}
    if (env := mcp_stdio_env()) is not None:
        params["env"] = env
    return MCPServerStdio(name="browz", params=params, client_session_timeout_seconds=120,
                          tool_filter=create_static_tool_filter(allowed_tool_names=PAGE_TOOLS))


def text_of(result: Any) -> str:
    """A CallToolResult (or anything else) as text."""
    content = getattr(result, "content", None)
    if content is not None:
        return "\n".join(getattr(c, "text", "") for c in content)
    return str(result)


async def call(browz: MCPServerStdio, name: str, **arguments: Any) -> Any:
    """Call a Browz tool from the script (not through the agent; the tool filter applies to the agent
    only); a tool error raises."""
    result = await browz.call_tool(name, arguments)
    if result.is_error:
        raise RuntimeError(f"{name}: {text_of(result)[:300]}")
    return result


def first_json(result: Any) -> dict:
    """A tool result as a dict: its structured content, else the first JSON object in its text."""
    structured = getattr(result, "structured_content", None)
    if isinstance(structured, dict):
        return structured
    text = text_of(result)
    return json.JSONDecoder().raw_decode(text[text.find("{"):])[0]


def title_in(text: str):
    """The page title in a browz_snapshot result's text ("Title: ..." line; JSON-escaped in tool output)."""
    m = re.search(r"Title: (.*?)(?:\\n|\n|\"|$)", text)
    return m.group(1).strip() if m else None


class ScriptedModel(Model):
    """--no-llm: an Agents SDK Model that asks for the same tool calls a model would (navigate, then
    snapshot) and then answers with the title the snapshot shows. Everything else is real: the Runner's
    loop, the MCP server and tools, Browz and the browser."""

    def __init__(self, pid: str):
        self.pid = pid

    async def get_response(self, system_instructions, input, model_settings, tools, output_schema, handoffs,
                           tracing, **kwargs) -> ModelResponse:
        items = input if isinstance(input, list) else []
        outputs = [i for i in items if isinstance(i, dict) and i.get("type") == "function_call_output"]
        if len(outputs) < 2:
            name, args = (("browz_navigate", {"id": self.pid, "url": URL}) if not outputs
                          else ("browz_snapshot", {"id": self.pid}))
            out = [ResponseFunctionToolCall(type="function_call", call_id=f"call-{len(outputs) + 1}", name=name,
                                            arguments=json.dumps(args), id=f"fc-{len(outputs) + 1}", status="completed")]
        else:
            title = title_in(str(outputs[-1].get("output")))
            out = [ResponseOutputMessage(type="message", id="msg-1", role="assistant", status="completed", content=[
                ResponseOutputText(type="output_text", text=f"The page title is {title}.", annotations=[])])]
        return ModelResponse(output=out, usage=Usage(), response_id=None)

    def stream_response(self, *args, **kwargs):
        raise NotImplementedError("the scripted model does not stream")


async def run(args, result: dict) -> None:
    if args.no_llm:
        set_tracing_disabled(True)                        # no OpenAI key, so nothing to export traces to
    elif not os.environ.get("OPENAI_API_KEY"):
        raise SystemExit("set OPENAI_API_KEY in .env, or run with --no-llm")
    identity = os.environ.get("BROWZ_IDENTITY", "").strip()
    async with mcp_server() as browz:                     # one browz-mcp process for the whole run
        open_args = {"task": "OpenAI Agents SDK agent: " + TASK[:150]}
        if identity:
            open_args |= {"mode": "persistent", "identity": identity}
        session = first_json(await call(browz, "browz_session_open", **open_args))
        pid = session["profileId"]
        result |= {"profileId": pid, "sessionMode": session.get("mode")}
        try:
            agent = Agent(
                name="Browz agent",
                model=ScriptedModel(pid) if args.no_llm else os.environ.get("LLM_MODEL", "gpt-5.4-mini"),
                mcp_servers=[browz],
                instructions=(f"You work in one Browz browser, profile id {pid}. Pass that id to every browz_* "
                              "tool. Read pages with browz_snapshot. Answer briefly."),
            )
            result["tools"] = sorted(t.name for t in await agent.get_mcp_tools(run_context=None) if t)
            result["answer"] = (await Runner.run(agent, TASK, max_turns=10)).final_output
            result["title"] = title_in(text_of(await call(browz, "browz_snapshot", id=pid)))
        finally:
            closed = first_json(await call(browz, "browz_session_close", sessionId=session["sessionId"]))
            result["cleanup"] = closed.get("cleanup")
            result["profileLeft"] = pid in text_of(await call(browz, "browz_profile_list"))


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--no-llm", action="store_true", help="a scripted stand-in for the model, no API key")
    args = p.parse_args()
    load_env()
    result = {"framework": "openai-agents", "mode": "no-llm" if args.no_llm else "llm", "ok": False}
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
