#!/usr/bin/env node
// Playwright MCP inside a Browz profile: a stdio MCP server command for any MCP client.
//
//   node browz-playwright-mcp.mjs [playwright-mcp options…]
//
// 1. Starts a Browz profile through the Local API (@browz/sdk): the one named in BROWZ_PROFILE (a name
//    or an id; started and stopped, never deleted), or a throwaway profile, optionally behind a pool
//    proxy (BROWZ_PROXY_ID), deleted again at the end unless BROWZ_KEEP=1.
// 2. Runs Playwright MCP (@playwright/mcp) with --cdp-endpoint set to that profile's DevTools
//    endpoint, on this process's own stdin and stdout, so the MCP client talks to it directly.
// 3. When the client disconnects, Playwright MCP exits; the profile is then stopped through Browz,
//    which saves its cookies and storage, and a throwaway profile is deleted and purged.
//
// Why a wrapper: a profile gets a new DevTools port at every start, so a fixed --cdp-endpoint in an
// MCP config would point at nothing the next day. Everything this prints goes to stderr: stdout is
// the MCP channel.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Browz, localCredentials } from '@browz/sdk';

const log = (msg) => process.stderr.write(`[browz-playwright-mcp] ${msg}\n`);
const require = createRequire(import.meta.url);
// The package's own `playwright-mcp` command (its "bin"), next to its package.json.
const PLAYWRIGHT_MCP = join(dirname(require.resolve('@playwright/mcp/package.json')), 'cli.js');

const browz = new Browz(await localCredentials());

// ── 1. The profile ────────────────────────────────────────────────────────────────────────────────
const wanted = (process.env.BROWZ_PROFILE || '').trim();
let profileId;
let owned = false;
if (wanted) {
  const match = (await browz.profiles.list()).filter((p) => p.id === wanted || p.name === wanted);
  if (match.length !== 1) throw new Error(`BROWZ_PROFILE="${wanted}" matches ${match.length} profiles; use its id`);
  profileId = match[0].id;
} else {
  const proxyId = (process.env.BROWZ_PROXY_ID || '').trim();
  profileId = (await browz.profiles.create({ name: `playwright-mcp-${Date.now()}`, ...(proxyId ? { proxyId } : {}) })).id;
  owned = true;
}

// reuse: if the profile is already open (on your screen, say), attach to it and leave it open.
const session = await browz.browser.start(profileId, { reuse: true });
const endpoint = session.wsEndpoint ?? session.cdpEndpoint;
log(`profile ${profileId} started; Playwright MCP attaches to ${session.cdpEndpoint}`);

let cleaned = false;
async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  try {
    if (!session.alreadyRunning) await browz.browser.stop(profileId);
    if (owned && process.env.BROWZ_KEEP !== '1') {
      await browz.profiles.delete(profileId);
      await browz.profiles.purge(profileId);
    }
    log(`profile ${profileId} ${session.alreadyRunning ? 'left running' : 'stopped'}${owned && process.env.BROWZ_KEEP !== '1' ? ' and deleted' : ''}`);
  } catch (e) {
    log(`cleanup failed: ${e?.message || e}`);
  }
}

// ── 2. Playwright MCP on our stdio, attached to the profile ─────────────────────────────────────────
// Never let Playwright MCP launch a browser of its own: it would be a stock browser with none of
// the profile's fingerprint, proxy or cookies. --cdp-endpoint makes it attach instead.
const child = spawn(process.execPath, [PLAYWRIGHT_MCP, '--cdp-endpoint', endpoint, ...process.argv.slice(2)], {
  stdio: 'inherit',
});

// ── 3. Stop the profile when the client goes away ───────────────────────────────────────────────────
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => child.kill(sig));
}
child.on('exit', async (code, signal) => {
  await cleanup();
  process.exit(code ?? (signal ? 0 : 1));
});
