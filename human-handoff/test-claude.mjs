// The same hand-off with Claude Code as the agent and a stand-in for the person:   npm run test:claude
// Claude Code has to be installed and signed in. Two short runs: the person comes, and nobody comes. Windows come to the front.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { startShop, ACCOUNT, MARKER } from './demo-shop.mjs';
import { browz, submit, waiting } from './stand-in.mjs';

const { BROWZ_MCP, BROWZ_DATA } = process.env;
const server = { command: BROWZ_MCP || 'npx', args: BROWZ_MCP ? [] : ['-y', '@browz/mcp'], env: BROWZ_DATA ? { BROWZ_DATA } : {} };
const TOOLS = ['session_open', 'navigate', 'wait', 'snapshot', 'request_human', 'session_close'].map((t) => `mcp__browz__browz_${t}`);

async function run(name, timeoutSec, person) {
  const shop = await startShop(); // a new shop: signed out
  const task = `With the Browz identity demo-shop/handoff, open ${shop.url}/orders and list the order numbers. If a person has to step in, give them ${timeoutSec} seconds. Marker: ${MARKER}`;
  const claude = spawn('claude', ['-p', task, '--append-system-prompt', readFileSync('claude-code/rules.md', 'utf8'), '--mcp-config', JSON.stringify({ mcpServers: { browz: server } }),
    '--strict-mcp-config', '--tools', '', '--allowedTools', TOOLS.join(','), '--output-format', 'stream-json', '--verbose'], { stdio: ['ignore', 'pipe', 'inherit'] });
  let transcript = '';
  claude.stdout.on('data', (d) => { transcript += d; });
  const ended = new Promise((resolve) => claude.on('close', resolve));
  await person(shop, await waiting());
  await ended;
  shop.close();
  const events = transcript.trim().split('\n').map((line) => JSON.parse(line));
  const calls = events.flatMap((e) => (e.type === 'assistant' ? e.message.content : [])).filter((b) => b.type === 'tool_use').map((b) => b.name.replace('mcp__browz__browz_', ''));
  const answer = events.find((e) => e.type === 'result')?.result ?? '';
  console.log(`${name}\n  tools: ${calls.join(', ')}\n  answer: ${answer.replace(/\n+/g, ' / ')}`);
  for (const secret of [ACCOUNT.password, ACCOUNT.code]) assert.ok(!transcript.includes(secret), 'the password or the code is in the transcript');
  return { calls, answer };
}

const came = await run('the person comes', 120, async (shop, { profileId }) => {
  await submit(profileId, shop.url, { username: ACCOUNT.username, password: ACCOUNT.password });
  await submit(profileId, shop.url, { code: ACCOUNT.code });
  // and clicks I'm done, unless the hand-off has already ended
  for (const { handoffId } of await browz('handoff/list') ?? []) await browz('handoff/complete', { handoffId });
});
assert.ok(['1041', '1042', '1043'].every((order) => came.answer.includes(order)), 'the orders are missing from the answer');
const alone = await run('nobody comes', 20, async () => {});
assert.match(alone.answer, /PERSON NEEDED/);
assert.equal(alone.calls.filter((c) => c === 'request_human').length, 1);
console.log('PASSED: no password and no code in either transcript');
