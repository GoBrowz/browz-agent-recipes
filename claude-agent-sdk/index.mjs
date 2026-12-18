// A Claude Agent SDK agent working in a Browz browser of its own, through the Browz MCP tools.
//
//   npm start                              # with a model: ANTHROPIC_API_KEY in .env (LLM_MODEL to choose)
//   npm run check                          # --check: the Browz side only (MCP server, session, page), no model
//   BROWZ_IDENTITY=research-1 npm start    # a persistent identity: the same profile next run
//
// 1. The script starts its own connection to the Browz MCP server (browz-mcp, inside the Browz app:
//    $BROWZ_MCP, else `npx -y @browz/mcp`) with the MCP TypeScript SDK, and opens a Browz session with
//    browz_session_open: a fresh profile wiped on close (ephemeral, the default), or, with
//    BROWZ_IDENTITY, that identity's own profile with its cookies and proxy (persistent). The server
//    reads the app's own Local API token from its data folder; no token is configured here.
// 2. query() from @anthropic-ai/claude-agent-sdk runs the agent with the same server in mcpServers,
//    no built-in tools (`tools: []`), and only the five page tools allowed, by their MCP names
//    (mcp__browz__browz_navigate, ...). permissionMode 'dontAsk' denies anything not allowed, so the
//    agent cannot open, delete or list profiles, run commands or edit files. settingSources: [] keeps
//    your own Claude Code settings out of it. The system prompt names the profile id.
// 3. The script reads the title back through Browz (browz_snapshot, for the check) and closes the
//    session in a finally block, whatever the agent did: an ephemeral profile is wiped, a
//    persistent one is kept for next time.
//
// Prints one JSON line and exits 0 only when the title read through Browz is "Example Domain", the
// agent's answer names it (skipped with --check), and an ephemeral profile is gone afterwards.
import { readFileSync, existsSync } from 'node:fs';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mcpStdioCommand, mcpStdioEnv } from '@browz/sdk';

const URL_ = process.env.BROWZ_TEST_URL || 'https://example.com/';
const TASK = `Open ${URL_} and tell me the exact title of the page.`;
// The tools the agent gets, by the names Claude Code gives MCP tools: mcp__<server>__<tool>.
const PAGE_TOOLS = ['browz_navigate', 'browz_snapshot', 'browz_act', 'browz_wait', 'browz_screenshot'];
const ALLOWED = PAGE_TOOLS.map((t) => `mcp__browz__${t}`);
const check = process.argv.includes('--check');

// KEY=value lines from .env into process.env; variables already set win.
const envFile = new URL('.env', import.meta.url);
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.trim().match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && m[2].trim() && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
  }
}

// The Browz MCP server over stdio. Only BROWZ_* settings (a non-default data folder or port) are
// passed on; the token stays in the data folder.
const env = mcpStdioEnv();
const server = { type: 'stdio', ...mcpStdioCommand(), ...(env ? { env } : {}), timeout: 120000 };

// A tool result as an object: its structured content, else the first JSON object in its text.
function data(result) {
  if (result.structuredContent) return result.structuredContent;
  const text = (result.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  return JSON.parse(text.slice(text.indexOf('{')));
}
const titleIn = (snapshot) => data(snapshot).title ?? null;

// The agent: Claude Code's loop with the Browz page tools and nothing else.
async function runAgent(pid) {
  let answer = null;
  const used = new Set();
  for await (const message of query({
    prompt: TASK,
    options: {
      model: process.env.LLM_MODEL || 'claude-haiku-5-5',
      systemPrompt: `You work in one Browz browser, profile id ${pid}. Pass that id to every browz tool. Read pages with browz_snapshot. Answer briefly.`,
      mcpServers: { browz: { ...server, alwaysLoad: true } },
      tools: [],
      allowedTools: ALLOWED,
      permissionMode: 'dontAsk',
      settingSources: [],
      maxTurns: 10,
    },
  })) {
    if (message.type === 'assistant') {
      for (const block of message.message.content) if (block.type === 'tool_use') used.add(block.name);
    }
    if (message.type === 'result') {
      if (message.subtype !== 'success') throw new Error(`agent stopped: ${message.subtype}`);
      answer = message.result;
    }
  }
  return { answer, used: [...used].sort() };
}

const result = { framework: 'claude-agent-sdk', mode: check ? 'check' : 'llm', ok: false };
const browz = new Client({ name: 'browz-recipe-claude-agent-sdk', version: '1.0.0' });
try {
  if (!check && !process.env.ANTHROPIC_API_KEY && !process.env.CLAUDE_CODE_OAUTH_TOKEN) {
    throw new Error('set ANTHROPIC_API_KEY in .env, or run npm run check');
  }
  await browz.connect(new StdioClientTransport({ command: server.command, args: server.args, ...(env ? { env } : {}) }));
  const call = (name, args = {}) => browz.callTool({ name, arguments: args }, undefined, { timeout: 120000 });
  const identity = (process.env.BROWZ_IDENTITY || '').trim();
  const session = data(await call('browz_session_open', { task: `Claude Agent SDK agent: ${TASK}`.slice(0, 160), ...(identity ? { mode: 'persistent', identity } : {}) }));
  const pid = session.profileId;
  Object.assign(result, { profileId: pid, sessionMode: session.mode });
  try {
    const listed = (await browz.listTools()).tools.map((t) => t.name);
    result.tools = PAGE_TOOLS.filter((t) => listed.includes(t)).map((t) => `mcp__browz__${t}`).sort();
    if (check) {
      // The page step the agent would take, done by the script: navigate, then snapshot.
      await call('browz_navigate', { id: pid, url: URL_ });
      result.answer = 'not asked (check)';
    } else {
      const run = await runAgent(pid);
      Object.assign(result, { answer: run.answer, toolsUsed: run.used });
    }
    result.title = titleIn(await call('browz_snapshot', { id: pid }));
  } finally {
    result.cleanup = data(await call('browz_session_close', { sessionId: session.sessionId })).cleanup;
    result.profileLeft = JSON.stringify(await call('browz_profile_list')).includes(pid);
  }
} catch (e) {
  result.error = `${e?.name ?? 'Error'}: ${e?.message ?? e}`;
} finally {
  await browz.close();
}
const persistent = result.sessionMode === 'persistent';
result.ok = result.title === 'Example Domain' && result.profileLeft === persistent
  && (check ? result.tools?.length === PAGE_TOOLS.length : String(result.answer).includes('Example Domain'));
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
