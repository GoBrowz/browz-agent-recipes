// A Vercel AI SDK agent working in a Browz browser of its own, through the Browz MCP tools.
//
//   npm start                              # with a model: ANTHROPIC_API_KEY in .env (LLM_MODEL to choose)
//   npm run check                          # --no-llm: a scripted stand-in for the model, no key
//   BROWZ_IDENTITY=research-1 npm start    # a persistent identity: the same profile next run
//
// 1. createMCPClient from @ai-sdk/mcp starts the Browz MCP server (browz-mcp, inside the Browz app:
//    $BROWZ_MCP, else `npx -y @browz/mcp`) over stdio and keeps ONE connection for the whole run.
//    The server reads the app's own Local API token from its data folder; no token is configured here.
// 2. The script opens a Browz session with browz_session_open (callTool): a fresh profile wiped on
//    close (ephemeral, the default), or, with BROWZ_IDENTITY, that identity's own profile with its
//    cookies and proxy (persistent).
// 3. generateText gets the page tools only (navigate, snapshot, act, wait, screenshot), picked from
//    client.tools(), and a system prompt that names the profile id, so the model cannot create,
//    delete or touch any other profile. isStepCount(8) lets it take several tool steps.
// 4. The script reads the title back through Browz (browz_snapshot, for the check) and closes the
//    session in a finally block, whatever the model did: an ephemeral profile is wiped, a
//    persistent one is kept for next time.
//
// Prints one JSON line and exits 0 only when the title read through Browz is "Example Domain", the
// answer names it, and an ephemeral profile is gone afterwards.
import { readFileSync, existsSync } from 'node:fs';
import { createMCPClient } from '@ai-sdk/mcp';
import { StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio';
import { generateText, isStepCount } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { mcpStdioCommand, mcpStdioEnv } from '@browz/sdk';

const URL_ = process.env.BROWZ_TEST_URL || 'https://example.com/';
const TASK = `Open ${URL_} and tell me the exact title of the page.`;
// The tools the model gets. Profile and session tools stay with the script.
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

// A tool result as an object: its structured content, else the first JSON object in its text.
function data(result) {
  if (result.structuredContent) return result.structuredContent;
  const text = (result.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  return JSON.parse(text.slice(text.indexOf('{')));
}

// The page title in a browz_snapshot result (structured "title", else the "Title: ..." line).
function titleIn(value) {
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  return s.match(/"title":\s*"((?:[^"\\]|\\.)*)"/)?.[1] ?? s.match(/Title: ([^\n\\]*)/)?.[1]?.trim() ?? null;
}

// --no-llm: a scripted stand-in for the model (the AI SDK's own MockLanguageModelV4). It asks for
// the same tool calls a model would (navigate, then snapshot) and answers with the title it read.
// Everything else is real: generateText's tool loop, the MCP tools, Browz and the browser.
function scriptedModel() {
  const usage = { inputTokens: { total: 0, noCache: 0 }, outputTokens: { total: 0, text: 0 } };
  const call = (toolName, input) => ({
    content: [{ type: 'tool-call', toolCallId: `call-${toolName}`, toolName, input: JSON.stringify(input) }],
    finishReason: { unified: 'tool-calls', raw: undefined }, usage, warnings: [],
  });
  return new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      const pid = prompt.map((m) => (typeof m.content === 'string' ? m.content : '')).join(' ').match(/profile id (\S+?)[.\s]/)[1];
      const results = prompt.filter((m) => m.role === 'tool').flatMap((m) => m.content);
      if (results.length === 0) return call('browz_navigate', { id: pid, url: URL_ });
      if (results.length === 1) return call('browz_snapshot', { id: pid });
      const title = titleIn(results.at(-1).output);
      return { content: [{ type: 'text', text: `The page title is ${title}.` }], finishReason: { unified: 'stop', raw: undefined }, usage, warnings: [] };
    },
  });
}

async function model() {
  if (noLlm) return scriptedModel();
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('set ANTHROPIC_API_KEY in .env, or run with --no-llm');
  const { anthropic } = await import('@ai-sdk/anthropic');
  return anthropic(process.env.LLM_MODEL || 'claude-haiku-5-5');
}

const result = { framework: 'vercel-ai-sdk', mode: noLlm ? 'no-llm' : 'llm', ok: false };
let browz;
try {
  // Only BROWZ_* settings (a non-default data folder or port) are passed on; the token stays put.
  const env = mcpStdioEnv();
  browz = await createMCPClient({ transport: new StdioMCPTransport({ ...mcpStdioCommand(), ...(env ? { env } : {}) }) });
  const identity = (process.env.BROWZ_IDENTITY || '').trim();
  const openArgs = { task: `AI SDK agent: ${TASK}`.slice(0, 160), ...(identity ? { mode: 'persistent', identity } : {}) };
  const session = data(await browz.callTool({ name: 'browz_session_open', arguments: openArgs }));
  const pid = session.profileId;
  Object.assign(result, { profileId: pid, sessionMode: session.mode });
  try {
    const all = await browz.tools();
    const tools = Object.fromEntries(PAGE_TOOLS.map((name) => [name, all[name]]));
    result.tools = Object.keys(tools).sort();
    const { text } = await generateText({
      model: await model(),
      tools,
      stopWhen: isStepCount(8),
      system: `You work in one Browz browser, profile id ${pid}. Pass that id to every browz_* tool. Read pages with browz_snapshot. Answer briefly.`,
      prompt: TASK,
    });
    result.answer = text;
    result.title = titleIn(data(await browz.callTool({ name: 'browz_snapshot', arguments: { id: pid } })));
  } finally {
    const closed = data(await browz.callTool({ name: 'browz_session_close', arguments: { sessionId: session.sessionId } }));
    result.cleanup = closed.cleanup;
    const list = await browz.callTool({ name: 'browz_profile_list', arguments: {} });
    result.profileLeft = JSON.stringify(list).includes(pid);
  }
} catch (e) {
  result.error = `${e?.name ?? 'Error'}: ${e?.message ?? e}`;
} finally {
  await browz?.close();
}
const persistent = result.sessionMode === 'persistent';
result.ok = result.title === 'Example Domain' && String(result.answer).includes('Example Domain') && result.profileLeft === persistent;
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
