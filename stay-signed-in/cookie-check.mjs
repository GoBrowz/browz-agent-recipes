// Which sign-in cookies are still there after the browser restarts?   node cookie-check.mjs
//
// A small page on this computer sets two cookies: one with an expiry date, one without. Each browser below opens the
// page, is closed, starts again on the same saved profile, and the page notes which cookies came back.
//
//   node cookie-check.mjs             # Playwright MCP with the installed Chrome: as it comes, then with one extra switch
//   node cookie-check.mjs --browz     # the same for this recipe's Browz profile (Browz has to be open)
//
//   PLAYWRIGHT_MCP=0.0.88   the version to test (default: latest)      ROUNDS=3   how often
//
// Headless, no model, nothing outside this computer except the download by npx. The profiles are temporary folders.
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { connect } from './browz.mjs';

const VERSION = process.env.PLAYWRIGHT_MCP || 'latest', ROUNDS = Number(process.env.ROUNDS || 3);

let seen; // the cookies the page got with the last request
const site = http.createServer((req, res) => {
  if (req.url === '/favicon.ico') return res.writeHead(404).end();
  seen = req.headers.cookie || '';
  if (req.url === '/sign-in') res.setHeader('Set-Cookie', ['dated=1; Max-Age=86400', 'undated=1']);
  else res.setHeader('X-Agent', chrome = /(?:Headless)?Chrome\/([\d.]+)/.exec(req.headers['user-agent'])?.[1]);
  return res.setHeader('Content-Type', 'text/html').end('<title>cookies</title><h1>ok</h1>');
});
let chrome;
await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
const SITE = `http://127.0.0.1:${site.address().port}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Playwright MCP, on a saved profile folder. */
async function playwright(folder, args) {
  const config = path.join(folder, 'browser.json');
  writeFileSync(config, JSON.stringify({ browser: { browserName: 'chromium', userDataDir: path.join(folder, 'profile'),
    launchOptions: { channel: 'chrome', headless: true, args } } }));
  const client = new Client({ name: 'cookie-check', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: 'npx', args: ['-y', `@playwright/mcp@${VERSION}`, '--config', config], stderr: 'ignore' }));
  const call = async (name, input) => {
    const result = await client.callTool({ name, arguments: input });
    if (result.isError) throw new Error(`${name}: ${result.content[0]?.text}`);
  };
  return {
    open: (url) => call('browser_navigate', { url }),
    async close(how) { if (how === 'browser_close') await call('browser_close', {}); await client.close(); await pause(3000); },
  };
}
/** A saved Browz profile. */
async function browz() {
  const { call, close } = await connect();
  const { sessionId, profileId: id } = (await call('browz_session_open', { task: 'cookie check', mode: 'persistent', identity: 'demo-shop/demo-seller' })).data;
  return {
    open: (url) => call('browz_navigate', { id, url }),
    async close() { await call('browz_session_close', { sessionId }); await close(); },
  };
}

async function check(name, start, endings) {
  for (const ending of endings) {
    const kept = { dated: 0, undated: 0 };
    for (let i = 0; i < ROUNDS; i++) {
      const folder = mkdtempSync(path.join(tmpdir(), 'cookie-check-'));
      try {
        let browser = await start(folder);
        await browser.open(`${SITE}/sign-in`);
        await browser.open(`${SITE}/before`);
        if (!seen.includes('undated') || !/(^| )dated/.test(seen)) throw new Error(`the cookies were not set: "${seen}"`);
        await browser.close(ending);
        browser = await start(folder);
        await browser.open(`${SITE}/after`);
        if (/(^| )dated/.test(seen)) kept.dated++;
        if (seen.includes('undated')) kept.undated++;
        await browser.close(ending);
      } finally { rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
    }
    console.log(`${name.padEnd(46)} ${ending.padEnd(18)} ${`${kept.dated} of ${ROUNDS}`.padEnd(8)} ${`${kept.undated} of ${ROUNDS}`.padEnd(8)} ${chrome?.split('.')[0]}`);
  }
}

console.log(`${'browser'.padEnd(46)} ${'closed by'.padEnd(18)} ${'dated'.padEnd(8)} ${'undated'.padEnd(8)} Chrome`);
if (process.argv.includes('--browz')) {
  await check('Browz, saved profile', browz, ['session_close']);
} else {
  const version = execFileSync('npx', ['-y', `@playwright/mcp@${VERSION}`, '--version'], { encoding: 'utf8', shell: process.platform === 'win32' }).trim().split(' ').at(-1);
  const endings = ['browser_close', 'client leaving'];
  await check(`Playwright MCP ${version}, saved profile`, (folder) => playwright(folder, []), endings);
  await check('  the same with --restore-last-session', (folder) => playwright(folder, ['--restore-last-session']), endings);
}
site.close();
