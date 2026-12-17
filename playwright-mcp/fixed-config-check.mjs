// Checks the fixed-config way (Playwright MCP 0.0.87 or later) without a model: Playwright MCP is
// pointed at the profile's folder, not at a port,
//
//   --cdp-endpoint "remote-debugging://chrome?userDataDir=<Browz data folder>/profiles/<profile id>"
//
// so one MCP config keeps working although the profile gets a new DevTools port at every start.
// It starts a throwaway profile, sets a cookie through Playwright MCP, reconnects, restarts the
// profile through Browz, reconnects with the same config, reads the cookie back, then deletes it.
//
//   node fixed-config-check.mjs
//
// Prints one JSON line and exits 0 only when the cookie survived both the reconnect and the restart.
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Browz, localCredentials } from '@browz/sdk';

const require = createRequire(import.meta.url);
const PLAYWRIGHT_MCP = join(dirname(require.resolve('@playwright/mcp/package.json')), 'cli.js');
const DATA = process.env.BROWZ_DATA || join(homedir(), '.browz');
const text = (r) => (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');

const browz = new Browz(await localCredentials());
const profileId = (await browz.profiles.create({ name: `playwright-mcp-fixed-${Date.now()}` })).id;
// The value that goes in the MCP config. The folder must be URL-encoded.
const endpoint = `remote-debugging://chrome?userDataDir=${encodeURIComponent(join(DATA, 'profiles', profileId))}`;

// One MCP session, as a client such as Claude Code would run it with that config.
async function mcpSession(fn) {
  const client = new Client({ name: 'browz-recipe-check', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [PLAYWRIGHT_MCP, '--cdp-endpoint', endpoint],
    stderr: 'ignore',
  }));
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    if (r.isError) throw new Error(`${name}: ${text(r)}`);
    return text(r);
  };
  try { return await fn(call); } finally { await client.close(); }
}
const cookieOf = async (call) => {
  await call('browser_navigate', { url: 'https://example.com/' });
  return /pwmcp=[\w-]+/.exec(await call('browser_evaluate', { function: '() => document.cookie' }))?.[0] ?? null;
};

const result = { ok: false, profileId };
try {
  const first = await browz.browser.start(profileId);
  result.portFirst = first.debugPort;
  await mcpSession(async (call) => {
    await call('browser_navigate', { url: 'https://example.com/' });
    result.title = /Page Title: (.*)/.exec(await call('browser_snapshot'))?.[1]?.trim();
    await call('browser_evaluate', { function: "() => { document.cookie = 'pwmcp=kept; max-age=86400; path=/'; }" });
  });
  result.afterReconnect = await mcpSession(cookieOf);
  result.runningAfterDisconnect = (await browz.browser.active()).some((a) => a.id === profileId);

  await browz.browser.stop(profileId); // Browz saves the profile's cookies and storage
  const second = await browz.browser.start(profileId);
  result.portAfterRestart = second.debugPort;
  result.afterRestart = await mcpSession(cookieOf); // the same config, a new port
} catch (e) {
  result.error = String(e?.message || e).split('\n')[0];
} finally {
  await browz.browser.stop(profileId).catch(() => {});
  await browz.profiles.delete(profileId);
  await browz.profiles.purge(profileId);
}
result.ok = result.title === 'Example Domain' && result.afterReconnect === 'pwmcp=kept'
  && result.afterRestart === 'pwmcp=kept' && result.portFirst !== result.portAfterRestart;
console.log(JSON.stringify(result));
process.exitCode = result.ok ? 0 : 1;
