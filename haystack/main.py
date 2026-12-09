"""A Haystack agent working in a Browz browser of its own, through the Browz MCP tools.

    uv run main.py                              # with a model: ANTHROPIC_API_KEY or OPENAI_API_KEY in .env
    uv run main.py --no-llm                     # a scripted stand-in for the model, no key
    BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity: the same profile next run

1. mcp-haystack's MCPToolset starts the Browz MCP server (browz-mcp, inside the Browz app: $BROWZ_MCP,
   else `npx -y @browz/mcp`) over stdio and keeps ONE connection open for the whole run. The server
   reads the app's own Local API token from its data folder; no token is configured here.
2. The script opens a Browz session with browz_session_open: a fresh profile wiped on close
   (ephemeral, the default), or, with BROWZ_IDENTITY, that identity's own profile with its cookies
   and proxy (persistent).
3. A haystack Agent gets the page tools only (navigate, snapshot, act, wait, screenshot) and a system
   prompt that names the profile id, so it cannot create, delete or touch any other profile.
4. The script reads the title back through Browz (browz_snapshot, for the check) and closes the
   session in a finally block, whatever the agent did: an ephemeral profile is wiped, a persistent
   one is kept for next time.

Prints one JSON line and exits 0 only when the title read through Browz is "Example Domain", the
agent's answer names it, and an ephemeral profile is gone afterwards.
"""

import argparse
import json
import os
import pathlib
import re
import sys
from typing import Any

from browz.agents import mcp_stdio_command, mcp_stdio_env
from haystack import component
from haystack.components.agents import Agent
from haystack.dataclasses import ChatMessage, ToolCall
from haystack_integrations.tools.mcp import MCPToolset, StdioServerInfo

HERE = pathlib.Path(__file__).resolve().parent
URL = os.environ.get("BROWZ_TEST_URL", "https://example.com/")
TASK = f"Open {URL} and tell me the exact title of the page."
# The tools the agent gets. Profile and session tools stay with the script.
PAGE_TOOLS = ["browz_navigate", "browz_snapshot", "browz_act", "browz_wait", "browz_screenshot"]
SCRIPT_TOOLS = ["browz_session_open", "browz_session_close", "browz_profile_list"]


def load_env(path=HERE / ".env"):
    """KEY=value lines from .env into os.environ; variables already set win."""
    if path.exists():
        for line in path.read_text().splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and value.strip() and not key.startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def mcp_toolset():
    """One MCPToolset for the local Browz MCP server over stdio, with the tools this run uses. Only
    BROWZ_* settings are passed on (a non-default data folder or port); the token stays in the data
    folder. Page loads can take longer than the default 30 s, so the timeouts are raised."""
    command, args = mcp_stdio_command()
    server = StdioServerInfo(command=command, args=args, env=mcp_stdio_env())
    return MCPToolset(server_info=server, tool_names=SCRIPT_TOOLS + PAGE_TOOLS,
                      connection_timeout=60, invocation_timeout=120)


def text_of(result: Any) -> str:
    """The text of an MCP tool result as MCPToolset returns it: CallToolResult JSON with content[]."""
    try:
        parsed = json.loads(result) if isinstance(result, str) else result
    except json.JSONDecodeError:
        return str(result)
    if isinstance(parsed, dict) and isinstance(parsed.get("content"), list):
        return "\n".join(b.get("text", "") for b in parsed["content"] if isinstance(b, dict) and b.get("type") == "text")
    return str(result)


def first_json(result: Any) -> dict:
    text = text_of(result)
    return json.JSONDecoder().raw_decode(text[text.find("{"):])[0]


def title_in(snapshot: str):
    """The "Title: ..." line browz_snapshot starts with."""
    m = re.search(r"^Title: (.*)$", snapshot, re.M)
    return m.group(1).strip() if m else None


def model():
    """The chat generator: Anthropic if ANTHROPIC_API_KEY is set, else OpenAI. LLM_MODEL picks the model."""
    if os.environ.get("ANTHROPIC_API_KEY"):
        from haystack_integrations.components.generators.anthropic import AnthropicChatGenerator
        return AnthropicChatGenerator(model=os.environ.get("LLM_MODEL", "claude-haiku-5-5"))
    if os.environ.get("OPENAI_API_KEY"):
        from haystack.components.generators.chat import OpenAIChatGenerator
        return OpenAIChatGenerator(model=os.environ.get("LLM_MODEL", "gpt-5.4-mini"))
    raise SystemExit("set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env, or run with --no-llm")


@component
class ScriptedChatGenerator:
    """--no-llm: a chat generator that answers from a script instead of a provider. It asks for the
    same tool calls a model would (navigate, then snapshot) and answers with the title the snapshot
    shows. Everything else is real: the Agent loop, the MCP tools, Browz and the browser."""

    @component.output_types(replies=list[ChatMessage])
    def run(self, messages: list[ChatMessage], tools: Any = None, **kwargs: Any) -> dict:
        system = next(m.text for m in messages if m.is_from("system"))
        pid = re.search(r"profile id (\S+?)[.\s]", system).group(1)
        results = [r for m in messages for r in m.tool_call_results]
        if not results:
            reply = ChatMessage.from_assistant(tool_calls=[ToolCall("browz_navigate", {"id": pid, "url": URL}, id="c1")])
        elif len(results) == 1:
            reply = ChatMessage.from_assistant(tool_calls=[ToolCall("browz_snapshot", {"id": pid}, id="c2")])
        else:
            reply = ChatMessage.from_assistant(f"The page title is {title_in(text_of(results[-1].result))}.")
        return {"replies": [reply]}


def run(args, result: dict) -> None:
    identity = os.environ.get("BROWZ_IDENTITY", "").strip()
    toolset = mcp_toolset()
    session = None
    try:
        toolset.warm_up()                                  # starts browz-mcp, loads the tools
        tools = {t.name: t for t in toolset}
        open_args = {"task": "Haystack agent: " + TASK[:150]}
        if identity:
            open_args |= {"mode": "persistent", "identity": identity}
        session = first_json(tools["browz_session_open"].invoke(**open_args))
        pid = session["profileId"]
        result |= {"profileId": pid, "sessionMode": session.get("mode")}

        agent = Agent(
            chat_generator=ScriptedChatGenerator() if args.no_llm else model(),
            tools=[tools[n] for n in PAGE_TOOLS],
            system_prompt=(f"You work in one Browz browser, profile id {pid}. Pass that id to every browz_* "
                           "tool. Read pages with browz_snapshot. Answer briefly."),
            max_agent_steps=15,
        )
        agent.warm_up()
        out = agent.run(messages=[ChatMessage.from_user(TASK)])
        result["answer"] = out["last_message"].text
        result["title"] = title_in(text_of(tools["browz_snapshot"].invoke(id=pid)))
    finally:
        if session:
            closed = first_json(tools["browz_session_close"].invoke(sessionId=session["sessionId"]))
            result["cleanup"] = closed.get("cleanup")
            listed = text_of(tools["browz_profile_list"].invoke())
            result["profileLeft"] = session["profileId"] in listed
        toolset.close()                                    # stops browz-mcp


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--no-llm", action="store_true", help="a scripted stand-in for the model, no API key")
    args = p.parse_args()
    load_env()
    result = {"framework": "haystack", "mode": "no-llm" if args.no_llm else "llm", "ok": False}
    try:
        run(args, result)
    except Exception as e:  # noqa: BLE001 - every failure is reported in the result line
        result["error"] = f"{type(e).__name__}: {e}"
    persistent = result.get("sessionMode") == "persistent"
    result["ok"] = (result.get("title") == "Example Domain" and "Example Domain" in str(result.get("answer"))
                    and result.get("profileLeft") == persistent)
    print(json.dumps(result))
    sys.exit(0 if result["ok"] else 1)


if __name__ == "__main__":
    main()
