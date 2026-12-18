// A Mastra agent working in a Browz browser of its own, through the Browz MCP tools.
//
//   npm start                              # with a model: ANTHROPIC_API_KEY in .env (LLM_MODEL to choose)
//   npm run check                          # --no-llm: a scripted stand-in for the model, no key
//   BROWZ_IDENTITY=research-1 npm start    # a persistent identity: the same profile next run
//
// 1. MCPClient from @mastra/mcp starts the Browz MCP server (browz-mcp, inside the Browz app:
//    $BROWZ_MCP, else `npx -y @browz/mcp`) over stdio and keeps ONE connection for the whole run.
//    The server reads the app's own Local API token from its data folder; no token is configured here.
// 2. listToolsets() returns the Browz tools under their own names. The script opens a Browz session
//    with browz_session_open (the tool's execute): a fresh profile wiped on close (ephemeral, the
//    default), or, with BROWZ_IDENTITY, that identity's own profile with its cookies and proxy
//    (persistent).
// 3. A Mastra Agent gets the page tools only (navigate, snapshot, act, wait, screenshot) and
//    instructions that name the profile id, so it cannot create, delete or touch any other profile.
// 4. The script reads the title back through Browz (browz_snapshot, for the check) and closes the
//    session in a finally block, whatever the agent did: an ephemeral profile is wiped, a
//    persistent one is kept for next time. Then it disconnects the client.
//
// Prints one JSON line and exits 0 only when the title read through Browz is "Example Domain", the
// answer names it, and an ephemeral profile is gone afterwards.
import { readFileSync, existsSync } from 'node:fs';
import { Agent } from '@mastra/core/agent';
import { MCPClient } from '@mastra/mcp';
import { mcpStdioCommand, mcpStdioEnv } from '@browz/sdk';

const URL_ = process.env.BROWZ_TEST_URL || 'https://example.com/';
const TASK = `Open ${URL_} and tell me the exact title of the page.`;
// The tools the agent gets. Profile and session tools stay with the script.
const PAGE_TOOLS = ['browz_navigate', 'browz_snapshot', 'browz_act', 'browz_wait', 'browz_screenshot'];
const noLlm = process.argv.includes('--no-llm');

// KEY=value lines from .env into process.env; variables already set win.
const envFile = new URL('.env', import.meta.url);
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.trim().match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && m[2].trim() && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
  }
}

// A tool result as an object: structured content, else the first JSON object in its text.
function data(out) {
  if (out?.structuredContent) return out.structuredContent;
  if (out && !Array.isArray(out.content) && typeof out === 'object') return out;
  const text = (out?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  return JSON.parse(text.slice(text.indexOf('{')));
}

// The page title in a browz_snapshot result (structured "title", else the "Title: ..." line).
function titleIn(value) {
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  return s.match(/"title":\s*"((?:[^"\\]|\\.)*)"/)?.[1] ?? s.match(/Title: ([^\n\\]*)/)?.[1]?.trim() ?? null;
}

// --no-llm: a scripted stand-in for the model (the AI SDK's MockLanguageModelV4, which Mastra runs
// like any AI SDK model). It asks for the same tool calls a model would (navigate, then snapshot)
// and answers with the title it read. Everything else is real: the Agent's tool loop, the MCP
// tools, Browz and the browser.
async function scriptedModel() {
  const { MockLanguageModelV4 } = await import('ai/test');
  const usage = { inputTokens: { total: 0, noCache: 0 }, outputTokens: { total: 0, text: 0 } };
  const done = (content, unified) => ({ content, finishReason: { unified, raw: undefined }, usage, warnings: [] });
  const call = (toolName, input) => done([{ type: 'tool-call', toolCallId: `call-${toolName}`, toolName, input: JSON.stringify(input) }], 'tool-calls');
  const generate = async ({ prompt }) => {
    const pid = JSON.stringify(prompt).match(/profile id (\S+?)[.\s]/)[1];
    const results = prompt.filter((m) => m.role === 'tool').flatMap((m) => m.content).filter((p) => p.type === 'tool-result');
    if (results.length === 0) return call('browz_navigate', { id: pid, url: URL_ });
    if (results.length === 1) return call('browz_snapshot', { id: pid });
    return done([{ type: 'text', text: `The page title is ${titleIn(results.at(-1).output)}.` }], 'stop');
  };
  // Mastra streams internally, so the mock answers doStream from the same script.
  const stream = async (options) => {
    const r = await generate(options);
    const chunks = [{ type: 'stream-start', warnings: [] }];
    for (const c of r.content) {
      if (c.type === 'text') chunks.push({ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: c.text }, { type: 'text-end', id: 't' });
      else chunks.push(c);
    }
    chunks.push({ type: 'finish', finishReason: r.finishReason, usage });
    return { stream: new ReadableStream({ start(ctl) { chunks.forEach((c) => ctl.enqueue(c)); ctl.close(); } }) };
  };
  return new MockLanguageModelV4({ doGenerate: generate, doStream: stream });
}

async function model() {
  if (noLlm) return scriptedModel();
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('set ANTHROPIC_API_KEY in .env, or run with --no-llm');
  return `anthropic/${process.env.LLM_MODEL || 'claude-haiku-5-5'}`;
}

const result = { framework: 'mastra', mode: noLlm ? 'no-llm' : 'llm', ok: false };
// Only BROWZ_* settings (a non-default data folder or port) are passed on; the token stays put.
// Opening a profile and loading a page can be slow, so the timeout is two minutes.
const env = mcpStdioEnv();
const mcp = new MCPClient({
  id: 'browz-recipe',
  servers: { browz: { ...mcpStdioCommand(), ...(env ? { env } : {}) } },
  timeout: 120000,
});
try {
  const { browz } = await mcp.listToolsets();
  const call = async (name, args) => data(await browz[name].execute(args));
  const identity = (process.env.BROWZ_IDENTITY || '').trim();
  const session = await call('browz_session_open', { task: `Mastra agent: ${TASK}`.slice(0, 160), ...(identity ? { mode: 'persistent', identity } : {}) });
  const pid = session.profileId;
  Object.assign(result, { profileId: pid, sessionMode: session.mode });
  try {
    const tools = Object.fromEntries(PAGE_TOOLS.map((name) => [name, browz[name]]));
    result.tools = Object.keys(tools).sort();
    const agent = new Agent({
      id: 'browz-browser-agent',
      name: 'Browser agent',
      instructions: `You work in one Browz browser, profile id ${pid}. Pass that id to every browz_* tool. Read pages with browz_snapshot. Answer briefly.`,
      model: await model(),
      tools,
    });
    const out = await agent.generate(TASK, { maxSteps: 8 });
    result.answer = out.text;
    result.title = titleIn(await call('browz_snapshot', { id: pid }));
  } finally {
    result.cleanup = (await call('browz_session_close', { sessionId: session.sessionId })).cleanup;
    result.profileLeft = JSON.stringify(await browz.browz_profile_list.execute({})).includes(pid);
  }
} catch (e) {
  result.error = `${e?.name ?? 'Error'}: ${e?.message ?? e}`;
} finally {
  await mcp.disconnect();
}
const persistent = result.sessionMode === 'persistent';
result.ok = result.title === 'Example Domain' && String(result.answer).includes('Example Domain') && result.profileLeft === persistent;
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
