// The same job done by Claude Code, unattended:   node claude-code/run.mjs
// The job in the video, which changes something:   node claude-code/run.mjs --pack
//
// Claude gets the task, the rules in rules.md and five Browz tools (with --pack also browz_act, to click), nothing else. Whether it was signed in is
// not left to its wording: this script reads the page snapshots Claude received and looks for the marker.
// Exit codes: 0 done, 3 not signed in (Claude's answer is not used), 1 anything else.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const WORK_URL = process.env.WORK_URL || 'http://127.0.0.1:4180/orders';
const MARKER = process.env.MARKER || 'Signed in as demo-seller';
const IDENTITY = process.env.IDENTITY || 'demo-shop/demo-seller';
const PACK = process.argv.includes('--pack');
const TASK = `Using the Browz identity ${IDENTITY}, open ${WORK_URL} and ${PACK
  ? 'mark the paid orders as packed, one at a time. Leave the rest. Say which you packed, and which you left and why.' : 'list the open orders.'}
The marker for being signed in is: ${MARKER}`;
const TOOLS = ['session_open', 'navigate', 'wait', 'snapshot', 'session_close', ...(PACK ? ['act'] : [])].map((t) => `mcp__browz__browz_${t}`);

const here = new URL('.', import.meta.url);
const claude = spawn('claude', ['-p', TASK, '--append-system-prompt', readFileSync(new URL('rules.md', here), 'utf8'),
  '--mcp-config', '.mcp.json', '--strict-mcp-config', '--tools', '', '--allowedTools', TOOLS.join(','),
  '--output-format', 'stream-json', '--verbose'], { cwd: here, stdio: ['ignore', 'pipe', 'inherit'] });
claude.on('error', (e) => { console.error(`FAILED: could not start claude: ${e.message}`); process.exit(1); });

const toolOf = new Map(); // tool call id -> tool name
const snapshots = [];
let result;
for await (const line of createInterface({ input: claude.stdout })) {
  const event = JSON.parse(line);
  if (event.type === 'result') result = event;
  for (const block of Array.isArray(event.message?.content) ? event.message.content : []) {
    if (block.type === 'tool_use') toolOf.set(block.id, block.name);
    if (block.type === 'tool_result' && !block.is_error && toolOf.get(block.tool_use_id) === 'mcp__browz__browz_snapshot') snapshots.push(JSON.stringify(block.content));
  }
}

if (!result || result.is_error || !snapshots.length) {
  console.error(`FAILED: ${result?.result || 'Claude Code gave no answer'}`);
  process.exitCode = 1;
} else if (!snapshots.every((s) => s.includes(MARKER))) {
  console.error(`STOPPED: not signed in. "${MARKER}" was missing from a page Claude read.\nA person needs to run: node agent.mjs sign-in`);
  process.exitCode = 3;
} else {
  console.log(`${result.result}\n\nOK: signed in on every page Claude read (${snapshots.length})`);
}
