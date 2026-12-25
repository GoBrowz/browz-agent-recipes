// The tests behind the comparison, for the two free servers:   npm install && npm test   (about two minutes)
//
// Headless, no model, installed Chrome, and pages and proxies on this computer. Every browser gets a temporary folder, so your own
// profiles are not touched. PLAYWRIGHT_MCP and DEVTOOLS_MCP choose the versions (default: latest).
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = mkdtempSync(path.join(tmpdir(), 'which-mcp-'));
const folder = () => mkdtempSync(path.join(root, 'p-'));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function start(pkg, args) {
  const client = new Client({ name: 'which-browser-mcp', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: 'npx', args: ['-y', pkg, '--headless', ...args], stderr: 'ignore', cwd: root,
    env: { ...getDefaultEnvironment(), CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS: '1', npm_config_update_notifier: 'false' } }));
  const call = async (name, input = {}) => (await client.callTool({ name, arguments: input }, undefined, { timeout: 120_000 })).content.map((c) => c.text ?? '').join('\n');
  return { call, version: client.getServerVersion()?.version, tools: async () => (await client.listTools()).tools, close: () => client.close() };
}
const servers = {
  'Playwright MCP': {
    start: (dir, ...args) => start(`@playwright/mcp@${process.env.PLAYWRIGHT_MCP || 'latest'}`, ['--user-data-dir', dir, ...args]),
    open: (s, url) => s.call('browser_navigate', { url }),
    console: (s) => s.call('browser_console_messages', { level: 'error' }), network: (s) => s.call('browser_network_requests', { static: false }),
    proxy: '--proxy-server', chromeSwitch: null, // needs a config file: see ../stay-signed-in/cookie-check.mjs
  },
  'Chrome DevTools MCP': {
    start: (dir, ...args) => start(`chrome-devtools-mcp@${process.env.DEVTOOLS_MCP || 'latest'}`, ['--userDataDir', dir, ...args]),
    async open(s, url) {
      const pages = await s.call('list_pages');
      s.page = Number(/^(\d+):/m.exec(pages)?.[1]);
      return s.page ? s.call('navigate_page', { pageId: s.page, url }) : pages; // no page: the browser did not start
    },
    console: (s) => s.call('list_console_messages', { pageId: s.page }), network: (s) => s.call('list_network_requests', { pageId: s.page }),
    proxy: '--proxyServer', chromeSwitch: '--chrome-arg=--restore-last-session',
  },
};

// A page with a bug (its request fails, then its script does), and one that sets two sign-in cookies.
let cookies;
const site = http.createServer((req, res) => {
  if (req.url === '/api/orders') return res.writeHead(500).end('{"error":"stock table missing"}');
  if (req.url !== '/favicon.ico') cookies = req.headers.cookie || '';
  if (req.url === '/sign-in') res.setHeader('Set-Cookie', ['dated=1; Max-Age=86400', 'undated=1']);
  return res.setHeader('Content-Type', 'text/html').end(`<!doctype html><title>Orders</title><h1>Orders</h1>${req.url === '/bug' ? '<script>fetch("/api/orders").then((r) => r.json()).then((d) => d.items.map(String))</script>' : ''}`);
});
// A proxy that answers for shop.test, with and without a password.
const makeProxy = (password) => http.createServer((req, res) => {
  if (password && req.headers['proxy-authorization'] !== `Basic ${Buffer.from(password).toString('base64')}`) return res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="test"' }).end();
  return res.setHeader('Content-Type', 'text/html').end('<!doctype html><title>through the proxy</title><h1>through the proxy</h1>');
}).on('connect', (req, socket) => { socket.on('error', () => {}); socket.end('HTTP/1.1 502 Not here\r\n\r\n'); });
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const [web, open, locked] = [await listen(site), await listen(makeProxy()), await listen(makeProxy('user:secret'))];
const SITE = `http://127.0.0.1:${web}`;

for (const [name, is] of Object.entries(servers)) {
  const dir = folder();
  const first = await is.start(dir);
  const tools = await first.tools();
  const size = JSON.stringify(tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))).length;
  console.log(`\n${name} ${first.version}: ${tools.length} tools, ${Math.round(size / 1000)} thousand characters of tool descriptions`);

  await is.open(first, `${SITE}/bug`);
  const found = [await is.console(first), await is.network(first)];
  console.log(`  finds the script error: ${/reading 'map'/.test(found[0])}; finds the failed request: ${/orders.*\[?500/.test(found[1])}`);

  const second = await is.start(dir);
  console.log(`  a second copy on the same profile: ${/.*already (in use|running).*/.exec(await is.open(second, SITE))?.[0].slice(0, 60) ?? 'worked'}`);
  await second.close(); await first.close(); await pause(2000);

  for (const extra of is.chromeSwitch ? [[], [is.chromeSwitch]] : [[]]) {
    const kept = { dated: 0, undated: 0 };
    for (let i = 0; i < 3; i++) {
      const saved = folder();
      let browser = await is.start(saved, ...extra);
      await is.open(browser, `${SITE}/sign-in`); await is.open(browser, SITE);
      if (!cookies.includes('undated')) throw new Error('the cookies were not set');
      await browser.close(); await pause(3000);
      browser = await is.start(saved, ...extra);
      await is.open(browser, SITE);
      if (/(^| )dated/.test(cookies)) kept.dated++;
      if (cookies.includes('undated')) kept.undated++;
      await browser.close(); await pause(1000);
    }
    console.log(`  after a restart${extra.length ? ' (--restore-last-session)' : ''}: cookie with a date ${kept.dated} of 3, without ${kept.undated} of 3`);
  }

  for (const [kind, url] of [['without a password', `http://127.0.0.1:${open}`], ['with a password', `http://user:secret@127.0.0.1:${locked}`]]) {
    const browser = await is.start(folder(), is.proxy, url);
    const answer = await is.open(browser, 'http://shop.test/');
    console.log(`  a proxy ${kind}: ${/through the proxy/.test(answer) ? 'works' : /ERR_\w+/.exec(answer)?.[0] ?? answer.slice(0, 80)}`);
    await browser.close();
  }
}
await pause(1500);
rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
process.exit();
