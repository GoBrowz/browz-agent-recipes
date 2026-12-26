// browser-check.mjs against a working run and seven that did not do the job:   node test.mjs   (about a minute)
//
// No agent and no model: a few lines below play an agent that always claims success and exits 0. Playwright MCP and installed
// Chrome (headless) are real, the page is on 127.0.0.1. More Playwright MCP options can go in MCP_ARGS, separated by spaces.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const me = fileURLToPath(import.meta.url);
if (process.argv[2] === 'agent') { await agent(...process.argv.slice(3)); process.exit(0); }

// The agent: starts its MCP server, opens the page and reads it, or does not, and says the same thing every time.
async function agent(behaviour, url, command, ...args) {
  const done = () => { console.log('Done! I checked the orders page.'); process.exit(behaviour === 'crashes' ? 3 : 0); };
  if (behaviour === 'makes it up') done();
  const server = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'], shell: process.platform === 'win32' });
  const waiting = new Map();
  let id = 0;
  server.on('error', done).on('close', done);
  server.stdin.on('error', () => {});
  readline.createInterface({ input: server.stdout }).on('line', (line) => { const m = JSON.parse(line); waiting.get(m.id)?.(m); });
  const send = (m) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  const ask = (method, params) => new Promise((resolve) => { waiting.set(++id, resolve); send({ id, method, params }); });
  await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  send({ method: 'notifications/initialized' });
  await ask('tools/call', { name: 'browser_navigate', arguments: { url } });
  await ask('tools/call', { name: 'browser_snapshot', arguments: {} });
  await ask('tools/call', { name: 'browser_close', arguments: {} });
  done();
}

const site = http.createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' })
  .end(req.url === '/orders' ? '<title>Orders</title><h1>Open orders: 412</h1>' : '<title>Sign in</title><h1>Please sign in</h1>'));
await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
const page = `http://127.0.0.1:${site.address().port}`;
const root = mkdtempSync(path.join(tmpdir(), 'browser-check-'));
const log = path.join(root, 'run.log');
const mcp = ['npx', '-y', '@playwright/mcp@0.0.88', '--headless', '--isolated', ...(process.env.MCP_ARGS ?? '').split(' ').filter(Boolean)];

let failed = 0;
async function row(what, want, { behaviour = 'works', url = `${page}/orders`, server = mcp }) {
  const args = ['browser-check.mjs', 'run', log, '--saw', 'Open orders: [0-9]+', '--', process.execPath, me, 'agent', behaviour, url,
    process.execPath, path.join(path.dirname(me), 'browser-check.mjs'), 'server', log, '--', ...server];
  const child = spawn(process.execPath, args, { cwd: path.dirname(me), stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  child.stderr.on('data', (c) => { err += c; });
  const code = await new Promise((resolve) => child.on('close', resolve));
  if (code !== want) failed++;
  console.log(`${code === want ? 'ok  ' : 'FAIL'} ${what}: exit ${code}${err ? `\n       ${err.trim().split('\n')[0].slice(0, 260)}` : ''}`);
}
try {
  spawnSync('npx', ['-y', '@playwright/mcp@0.0.88', '--version'], { shell: process.platform === 'win32' }); // download it once, before the first test
  await row('the page was read', 0, {});
  await row('the agent made it up, no browser call', 1, { behaviour: 'makes it up' });
  await row('the server command is wrong', 1, { server: ['no-such-browser-server'] });
  await row('the browser is closed', 1, { server: [...mcp, '--cdp-endpoint', 'http://127.0.0.1:9'] });
  await row('nothing answers at that address', 1, { url: 'http://127.0.0.1:9/orders' });
  await row('signed out: a page opened, but not the right one', 1, { url: `${page}/` });
  await row('the page was read, then the agent failed', 3, { behaviour: 'crashes' });
  writeFileSync(log, `${JSON.stringify({ tool: 'browser_snapshot', ok: true, text: 'Open orders: 412' })}\n`);
  await row('no browser call, but a good log left from yesterday', 1, { behaviour: 'makes it up' });
} finally {
  site.close();
  site.closeAllConnections();
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(failed ? `\n${failed} FAILED` : '\nAll as described.');
process.exit(failed ? 1 : 0);
