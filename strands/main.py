"""A Strands Agents agent working in a Browz browser of its own, through the Browz MCP tools.

    uv run main.py                              # with a model: ANTHROPIC_API_KEY or OPENAI_API_KEY in .env
    uv run main.py --no-llm                     # a scripted stand-in for the model, no key
    BROWZ_IDENTITY=research-1 uv run main.py    # a persistent identity: the same profile next run

1. Strands' MCPClient starts the Browz MCP server (browz-mcp, inside the Browz app: $BROWZ_MCP, else
   `npx -y @browz/mcp`) over stdio and keeps ONE connection open for the whole `with` block. The
   server reads the app's own Local API token from its data folder; no token is configured here.
2. The script opens a Browz session with browz_session_open: a fresh profile wiped on close
   (ephemeral, the default), or, with BROWZ_IDENTITY, that identity's own profile with its cookies
   and proxy (persistent).
3. A strands Agent gets the page tools only (navigate, snapshot, act, wait, screenshot) and a system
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
import uuid
from typing import Any

from browz.agents import mcp_stdio_command, mcp_stdio_env
from mcp import StdioServerParameters, stdio_client
from strands import Agent
from strands.models.model import Model
from strands.tools.mcp import MCPClient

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


def mcp_client():
    """An MCPClient for the local Browz MCP server over stdio. Only BROWZ_* settings are passed on
    (a non-default data folder or port); the token stays in the data folder."""
    command, args = mcp_stdio_command()
    params = StdioServerParameters(command=command, args=args, env=mcp_stdio_env())
    return MCPClient(lambda: stdio_client(params), startup_timeout=60)


def call(client: MCPClient, name: str, **arguments: Any) -> str:
    """Call a Browz tool from the script (not through the agent) and return its text."""
    out = client.call_tool_sync(f"script-{uuid.uuid4().hex[:8]}", name, arguments)
    text = "\n".join(b["text"] for b in out.get("content", []) if "text" in b)
    if out.get("status") != "success":
        raise RuntimeError(f"{name}: {text}")
    return text


def first_json(text: str) -> dict:
    return json.JSONDecoder().raw_decode(text[text.find("{"):])[0]


def title_in(snapshot: str):
    """The "Title: ..." line browz_snapshot starts with."""
    m = re.search(r"^Title: (.*)$", snapshot, re.M)
    return m.group(1).strip() if m else None


def model():
    """The model: Anthropic if ANTHROPIC_API_KEY is set, else OpenAI. LLM_MODEL picks the model."""
    if os.environ.get("ANTHROPIC_API_KEY"):
        from strands.models.anthropic import AnthropicModel
        return AnthropicModel(model_id=os.environ.get("LLM_MODEL", "claude-haiku-5-5"), max_tokens=2048)
    if os.environ.get("OPENAI_API_KEY"):
        from strands.models.openai import OpenAIModel
        return OpenAIModel(model_id=os.environ.get("LLM_MODEL", "gpt-5.4-mini"))
    raise SystemExit("set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env, or run with --no-llm")


class ScriptedModel(Model):
    """--no-llm: a model that answers from a script instead of a provider. It streams the same tool
    calls a model would (navigate, then snapshot) and answers with the title the snapshot shows.
    Everything else is real: the Agent's event loop, the MCP tools, Browz and the browser."""

    def update_config(self, **model_config: Any) -> None:
        pass

    def get_config(self) -> Any:
        return {}

    async def structured_output(self, output_model, prompt, system_prompt=None, **kwargs):
        raise NotImplementedError
        yield  # pragma: no cover

    async def stream(self, messages, tool_specs=None, system_prompt=None, **kwargs):
        pid = re.search(r"profile id (\S+?)[.\s]", system_prompt or "").group(1)
        results = [b["toolResult"] for m in messages for b in m["content"] if "toolResult" in b]
        yield {"messageStart": {"role": "assistant"}}
        if len(results) < 2:
            name, args = ("browz_navigate", {"id": pid, "url": URL}) if not results else ("browz_snapshot", {"id": pid})
            yield {"contentBlockStart": {"start": {"toolUse": {"toolUseId": f"c{len(results) + 1}", "name": name}}}}
            yield {"contentBlockDelta": {"delta": {"toolUse": {"input": json.dumps(args)}}}}
            yield {"contentBlockStop": {}}
            yield {"messageStop": {"stopReason": "tool_use"}}
        else:
            page = "\n".join(c.get("text", "") for c in results[-1]["content"])
            yield {"contentBlockDelta": {"delta": {"text": f"The page title is {title_in(page)}."}}}
            yield {"contentBlockStop": {}}
            yield {"messageStop": {"stopReason": "end_turn"}}


def run(args, result: dict) -> None:
    identity = os.environ.get("BROWZ_IDENTITY", "").strip()
    with mcp_client() as client:                         # one browz-mcp process for the whole run
        tools = {t.tool_name: t for t in client.list_tools_sync()}
        open_args = {"task": "Strands agent: " + TASK[:150]}
        if identity:
            open_args |= {"mode": "persistent", "identity": identity}
        session = first_json(call(client, "browz_session_open", **open_args))
        pid = session["profileId"]
        result |= {"profileId": pid, "sessionMode": session.get("mode")}
        try:
            agent = Agent(
                model=ScriptedModel() if args.no_llm else model(),
                tools=[tools[n] for n in PAGE_TOOLS],
                system_prompt=(f"You work in one Browz browser, profile id {pid}. Pass that id to every browz_* "
                               "tool. Read pages with browz_snapshot. Answer briefly."),
                callback_handler=None,
            )
            result["answer"] = str(agent(TASK)).strip()
            result["title"] = title_in(call(client, "browz_snapshot", id=pid))
        finally:
            closed = first_json(call(client, "browz_session_close", sessionId=session["sessionId"]))
            result["cleanup"] = closed.get("cleanup")
            result["profileLeft"] = pid in call(client, "browz_profile_list")


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--no-llm", action="store_true", help="a scripted stand-in for the model, no API key")
    args = p.parse_args()
    load_env()
    result = {"framework": "strands", "mode": "no-llm" if args.no_llm else "llm", "ok": False}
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
