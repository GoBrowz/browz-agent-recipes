"""A LlamaIndex agent working in a Browz browser of its own, through the Browz MCP tools.

    uv run main.py                              # with a model: ANTHROPIC_API_KEY or OPENAI_API_KEY in .env
    uv run main.py --no-llm                     # a scripted stand-in for the model, no key
    BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity: the same profile next run

1. llama-index-tools-mcp's BasicMCPClient talks to the Browz MCP server over Streamable HTTP:
   `browz-mcp serve` (headless) or `browz-mcp --http` next to the open app, at $BROWZ_MCP_URL
   (default http://127.0.0.1:50334/mcp), with the server's bearer token from a file. BasicMCPClient
   opens a short connection per call; a Browz session belongs to Browz, not to the connection, so it
   lasts until the script closes it.
2. The script opens a Browz session with browz_session_open: a fresh profile wiped on close
   (ephemeral, the default), or, with BROWZ_IDENTITY, that identity's own profile with its cookies
   and proxy (persistent).
3. McpToolSpec turns five page tools (navigate, snapshot, act, wait, screenshot) into LlamaIndex
   FunctionTools, with the profile id fixed as a partial parameter: the model never sees or passes
   it, and it has no tool that creates, deletes or lists profiles. A FunctionAgent does the task.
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

from llama_index.core.agent.workflow import FunctionAgent
from llama_index.core.base.llms.types import ChatMessage, MessageRole, ToolCallBlock
from llama_index.core.llms.mock import MockFunctionCallingLLM
from llama_index.tools.mcp import BasicMCPClient, McpToolSpec

HERE = pathlib.Path(__file__).resolve().parent
URL = os.environ.get("BROWZ_TEST_URL", "https://example.com/")
TASK = f"Open {URL} and tell me the exact title of the page."
MCP_URL = os.environ.get("BROWZ_MCP_URL", "http://127.0.0.1:50334/mcp")
# The tools the agent gets. Profile and session tools stay with the script.
PAGE_TOOLS = ["browz_navigate", "browz_snapshot", "browz_act", "browz_wait", "browz_screenshot"]


def load_env(path=HERE / ".env"):
    """KEY=value lines from .env into os.environ; variables already set win."""
    if path.exists():
        for line in path.read_text().splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and value.strip() and not key.startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def bearer() -> str:
    """The bearer token, read from a file so it never sits in code or on a command line: a local agent
    key (BROWZ_LOCAL_AGENT_TOKEN_FILE, scoped and audited), else the server's own token
    (BROWZ_MCP_TOKEN_FILE, else mcp-http-token in the data folder: $BROWZ_DATA, else ~/.browz-headless
    for `serve`, else ~/.browz for `--http` next to the app)."""
    for var in ("BROWZ_LOCAL_AGENT_TOKEN_FILE", "BROWZ_MCP_TOKEN_FILE"):
        if os.environ.get(var):
            return pathlib.Path(os.environ[var]).expanduser().read_text().strip()
    folders = [os.environ["BROWZ_DATA"]] if os.environ.get("BROWZ_DATA") else ["~/.browz-headless", "~/.browz"]
    for folder in folders:
        f = pathlib.Path(folder).expanduser() / "mcp-http-token"
        if f.exists():
            return f.read_text().strip()
    raise SystemExit("no MCP bearer token: set BROWZ_MCP_TOKEN_FILE (see README)")


def mcp_client() -> BasicMCPClient:
    """LlamaIndex's MCP client for the Browz server. Opening a profile or loading a slow page can take
    longer than the 30-second default, so the timeout is raised."""
    return BasicMCPClient(MCP_URL, headers={"Authorization": f"Bearer {bearer()}"}, timeout=120)


def text_of(result: Any) -> str:
    """A CallToolResult (or anything else) as text."""
    content = getattr(result, "content", None)
    if content is not None:
        return "\n".join(getattr(c, "text", "") for c in content)
    return str(result)


def first_json(result: Any) -> dict:
    """A tool result as a dict: its structured content, else the first JSON object in its text."""
    structured = getattr(result, "structured_content", None)
    if isinstance(structured, dict):
        return structured
    text = text_of(result)
    return json.JSONDecoder().raw_decode(text[text.find("{"):])[0]


async def call(client: BasicMCPClient, name: str, **arguments: Any) -> Any:
    """Call a Browz tool from the script (not through the agent); a tool error raises."""
    result = await client.call_tool(name, arguments)
    if result.is_error:
        raise RuntimeError(f"{name}: {text_of(result)[:300]}")
    return result


def title_in(snapshot: Any):
    """The page title from a browz_snapshot result: the "Title: ..." line of its text."""
    m = re.search(r"Title: (.*?)(?:\\n|\n|$)", text_of(snapshot) if not isinstance(snapshot, str) else snapshot)
    return m.group(1).strip() if m else None


def llm():
    """The model: Anthropic if ANTHROPIC_API_KEY is set, else OpenAI. LLM_MODEL picks the model."""
    if os.environ.get("ANTHROPIC_API_KEY"):
        from llama_index.llms.anthropic import Anthropic
        return Anthropic(model=os.environ.get("LLM_MODEL", "claude-haiku-5-5"), max_tokens=2048)
    if os.environ.get("OPENAI_API_KEY"):
        from llama_index.llms.openai import OpenAI
        return OpenAI(model=os.environ.get("LLM_MODEL", "gpt-5.4-mini"))
    raise SystemExit("set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env, or run with --no-llm")


def scripted(messages: list[ChatMessage], **kwargs: Any) -> ChatMessage:
    """--no-llm: LlamaIndex's MockFunctionCallingLLM calls this instead of a provider. It asks for the
    same tool calls a model would (navigate, then snapshot) and then answers with the title the snapshot
    shows. Everything else is real: the FunctionAgent's loop, the MCP tools, Browz and the browser."""
    results = [m for m in messages if m.role == MessageRole.TOOL]
    if not results:
        return ChatMessage(role=MessageRole.ASSISTANT, blocks=[
            ToolCallBlock(tool_call_id="call-1", tool_name="browz_navigate", tool_kwargs={"url": URL})])
    if len(results) == 1:
        return ChatMessage(role=MessageRole.ASSISTANT, blocks=[
            ToolCallBlock(tool_call_id="call-2", tool_name="browz_snapshot", tool_kwargs={})])
    return ChatMessage(role=MessageRole.ASSISTANT, content=f"The page title is {title_in(results[-1].content)}.")


async def run(args, result: dict) -> None:
    identity = os.environ.get("BROWZ_IDENTITY", "").strip()
    client = mcp_client()
    open_args = {"task": "LlamaIndex agent: " + TASK[:150]}
    if identity:
        open_args |= {"mode": "persistent", "identity": identity}
    session = first_json(await call(client, "browz_session_open", **open_args))
    pid = session["profileId"]
    result |= {"profileId": pid, "sessionMode": session.get("mode")}
    try:
        # The profile id is a partial parameter: filled in on every call, removed from the tools' schemas.
        spec = McpToolSpec(client=client, allowed_tools=PAGE_TOOLS, global_partial_params={"id": pid})
        tools = await spec.to_tool_list_async()
        result["tools"] = sorted(t.metadata.name for t in tools)
        agent = FunctionAgent(
            tools=tools,
            llm=MockFunctionCallingLLM(response_generator=scripted) if args.no_llm else llm(),
            system_prompt="You work in one Browz browser that is already open. Read pages with browz_snapshot. "
                          "Answer briefly.",
        )
        result["answer"] = str(await agent.run(TASK)).strip()
        result["title"] = title_in(await call(client, "browz_snapshot", id=pid))
    finally:
        closed = first_json(await call(client, "browz_session_close", sessionId=session["sessionId"]))
        result["cleanup"] = closed.get("cleanup")
        result["profileLeft"] = pid in text_of(await call(client, "browz_profile_list"))


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--no-llm", action="store_true", help="a scripted stand-in for the model, no API key")
    args = p.parse_args()
    load_env()
    result = {"framework": "llamaindex", "mode": "no-llm" if args.no_llm else "llm", "ok": False}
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
