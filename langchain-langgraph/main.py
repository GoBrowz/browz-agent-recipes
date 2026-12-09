"""A LangChain agent, in a LangGraph graph, working in a Browz browser of its own through the Browz MCP tools.

    uv run main.py                              # with a model: ANTHROPIC_API_KEY or OPENAI_API_KEY in .env
    uv run main.py --no-llm                     # a scripted stand-in for the model, no key
    BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity: the same profile next run

The graph is START -> open_browser -> agent -> close_browser -> END:

1. open_browser calls browz_session_open: a fresh profile wiped on close (ephemeral, the default), or,
   with BROWZ_IDENTITY, that identity's own profile with its cookies and proxy (persistent).
2. agent is a LangChain create_agent agent (itself a LangGraph graph). It gets the page tools only
   (navigate, snapshot, act, wait, screenshot) and the profile id, so it cannot create, delete or
   touch any other profile.
3. close_browser reads the title back through Browz (browz_snapshot, for the check) and calls
   browz_session_close: an ephemeral profile is wiped, a persistent one is kept for next time. The
   graph closes the session whatever the model does; a finally block closes it again if a node
   raised (closing twice is harmless).

The Browz MCP server is the browz-mcp command inside the Browz app ($BROWZ_MCP, else `npx -y
@browz/mcp`), over stdio, through langchain.mcp.MCPAdapter. It reads the app's own Local API token
from its data folder, so no token is configured here.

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
import warnings
from typing import Any, TypedDict

from langchain_core._api import LangChainBetaWarning

warnings.filterwarnings("ignore", category=LangChainBetaWarning)  # langchain.mcp is beta in 1.5

from browz.agents import mcp_stdio_command, mcp_stdio_env  # noqa: E402
from langchain.agents import create_agent  # noqa: E402
from langchain.mcp import MCPAdapter  # noqa: E402
from langgraph.graph import END, START, StateGraph  # noqa: E402

HERE = pathlib.Path(__file__).resolve().parent
URL = os.environ.get("BROWZ_TEST_URL", "https://example.com/")
TASK = f"Open {URL} and tell me the exact title of the page."
# The tools the agent gets. Profile and session tools stay with the graph.
PAGE_TOOLS = ["browz_navigate", "browz_snapshot", "browz_act", "browz_wait", "browz_screenshot"]


def load_env(path=HERE / ".env"):
    """KEY=value lines from .env into os.environ; variables already set win."""
    if path.exists():
        for line in path.read_text().splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and value.strip() and not key.startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def local_mcp_config():
    """MCPConfig for the local Browz MCP server over stdio. Only BROWZ_* settings are passed on
    (a non-default data folder or port); the token stays in the data folder."""
    command, args = mcp_stdio_command()
    server = {"command": command, "args": args}
    env = mcp_stdio_env()
    if env:
        server["env"] = env
    return {"mcpServers": {"browz": server}}


def text_of(result):
    """The text of an MCP tool result: a string or a list of content blocks."""
    if isinstance(result, list):
        return "\n".join(b.get("text", "") for b in result if isinstance(b, dict) and b.get("type") == "text")
    return str(result)


def first_json(result):
    text = text_of(result)
    return json.JSONDecoder().raw_decode(text[text.find("{"):])[0]


def title_in(snapshot):
    """The "Title: ..." line browz_snapshot starts with."""
    m = re.search(r"^Title: (.*)$", snapshot, re.M)
    return m.group(1).strip() if m else None


def model():
    """The model: LLM_MODEL ("provider:model") if set, else by the key that is set."""
    if os.environ.get("LLM_MODEL"):
        return os.environ["LLM_MODEL"]
    if os.environ.get("ANTHROPIC_API_KEY"):
        return "anthropic:claude-haiku-5-5"
    if os.environ.get("OPENAI_API_KEY"):
        return "openai:gpt-5.4-mini"
    raise SystemExit("set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env, or run with --no-llm")


def scripted_model():
    """--no-llm: a chat model that answers from a script instead of a provider. It asks for the same
    tool calls a model would (navigate, then snapshot) and answers with the title the snapshot shows.
    Everything else is real: create_agent, the graph, the MCP tools, Browz and the browser."""
    from langchain_core.language_models import BaseChatModel
    from langchain_core.messages import AIMessage, ToolMessage
    from langchain_core.outputs import ChatGeneration, ChatResult

    class ScriptedModel(BaseChatModel):
        @property
        def _llm_type(self):
            return "scripted"

        def bind_tools(self, tools, **kwargs):
            return self

        def _generate(self, messages, stop=None, run_manager=None, **kwargs):
            pid = re.search(r"profile id (\S+?)[.\s]", str(messages[0].content)).group(1)
            done = [m for m in messages if isinstance(m, ToolMessage)]
            if not done:
                msg = AIMessage("", tool_calls=[{"name": "browz_navigate", "args": {"id": pid, "url": URL}, "id": "c1"}])
            elif len(done) == 1:
                msg = AIMessage("", tool_calls=[{"name": "browz_snapshot", "args": {"id": pid}, "id": "c2"}])
            else:
                msg = AIMessage(f"The page title is {title_in(text_of(done[-1].content))}.")
            return ChatResult(generations=[ChatGeneration(message=msg)])

    return ScriptedModel()


class State(TypedDict, total=False):
    task: str
    session: dict
    answer: str
    title: str
    closed: dict


def build_graph(tools: dict[str, Any], llm: Any):
    identity = os.environ.get("BROWZ_IDENTITY", "").strip()

    async def open_browser(state: State):
        args = {"task": "LangGraph agent: " + state["task"][:150]}
        if identity:
            args |= {"mode": "persistent", "identity": identity}
        return {"session": first_json(await tools["browz_session_open"].ainvoke(args))}

    async def agent(state: State):
        pid = state["session"]["profileId"]
        prompt = (f"You work in one Browz browser, profile id {pid}. Pass that id to every browz_* tool. "
                  "Read pages with browz_snapshot. Answer briefly.")
        worker = create_agent(llm, [tools[n] for n in PAGE_TOOLS], system_prompt=prompt)
        out = await worker.ainvoke({"messages": [{"role": "user", "content": state["task"]}]},
                                   {"recursion_limit": 30})
        return {"answer": text_of(out["messages"][-1].content)}

    async def close_browser(state: State):
        session = state["session"]
        page = text_of(await tools["browz_snapshot"].ainvoke({"id": session["profileId"]}))
        closed = first_json(await tools["browz_session_close"].ainvoke({"sessionId": session["sessionId"]}))
        return {"title": title_in(page), "closed": closed}

    g = StateGraph(State)
    g.add_node("open_browser", open_browser)
    g.add_node("agent", agent)
    g.add_node("close_browser", close_browser)
    g.add_edge(START, "open_browser")
    g.add_edge("open_browser", "agent")
    g.add_edge("agent", "close_browser")
    g.add_edge("close_browser", END)
    return g.compile()


async def run(args, result):
    async with MCPAdapter(local_mcp_config()) as adapter:   # one browz-mcp process for the whole run
        tools = {t.name: t for t in await adapter.list_tools()}
        graph = build_graph(tools, scripted_model() if args.no_llm else model())
        state = {}
        try:
            async for step in graph.astream({"task": TASK}, stream_mode="values"):
                state = step
        finally:
            if state.get("session") and not state.get("closed"):
                await tools["browz_session_close"].ainvoke({"sessionId": state["session"]["sessionId"]})
        session = state.get("session", {})
        result |= {"profileId": session.get("profileId"), "sessionMode": session.get("mode"),
                   "answer": state.get("answer"), "title": state.get("title")}
        listed = text_of(await tools["browz_profile_list"].ainvoke({}))
        result["profileLeft"] = bool(session.get("profileId")) and session["profileId"] in listed


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--no-llm", action="store_true", help="a scripted stand-in for the model, no API key")
    args = p.parse_args()
    load_env()
    result = {"framework": "langgraph", "mode": "no-llm" if args.no_llm else "llm", "ok": False}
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
