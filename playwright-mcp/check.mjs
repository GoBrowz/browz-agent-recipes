// Checks the wiring without a model: an MCP client starts browz-playwright-mcp.mjs exactly as Claude
// Code or Cursor would, calls Playwright MCP's own tools, and confirms through Browz that the page
// opened inside the Browz profile and that the profile was cleaned up afterwards.
//
//   node check.mjs
//
// Prints one JSON line and exits 0 only when the title is "Example Domain" and no throwaway
// profile is left.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Browz, localCredentials } from '@browz/sdk';

const HERE = dirname(fileURLToPath(import.meta.url));
const URL_TO_OPEN = process.env.BROWZ_TEST_URL || 'https://example.com/';
const text = (r) => (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');

const browz = new Browz(await localCredentials());
const before = new Set((await browz.profiles.list()).map((p) => p.id));
const result = { ok: false };

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(HERE, 'browz-playwright-mcp.mjs')],
  env: { ...process.env },
  stderr: 'inherit',
});
const client = new Client({ name: 'browz-recipe-check', version: '1.0.0' });
try {
  await client.connect(transport);
  const tools = (await client.listTools()).tools.map((t) => t.name);
  result.tools = tools.length;

  // The profile Browz started for this server: the one profile that is new and running.
  const running = (await browz.browser.active()).map((a) => a.id).filter((id) => !before.has(id));
  result.profileId = running[0];

  await client.callTool({ name: 'browser_navigate', arguments: { url: URL_TO_OPEN } });
  const snapshot = text(await client.callTool({ name: 'browser_snapshot', arguments: {} }));
  result.snapshotTitle = /Page Title: (.*)/.exec(snapshot)?.[1]?.trim();

  // Read back through Browz itself: the page Playwright MCP opened is in the profile's browser.
  result.titleViaBrowz = (await browz.browser.evaluate(result.profileId, 'document.title')).value;
} catch (e) {
  result.error = String(e?.message || e);
} finally {
  await client.close().catch(() => {});
}

// browz-playwright-mcp.mjs stops and deletes its throwaway profile once the client has gone.
for (let i = 0; i < 50 && (await browz.profiles.list()).some((p) => p.id === result.profileId); i++) {
  await new Promise((r) => setTimeout(r, 200));
}
result.profileLeft = (await browz.profiles.list()).some((p) => p.id === result.profileId);
result.ok = result.titleViaBrowz === 'Example Domain' && result.snapshotTitle === 'Example Domain' && !result.profileLeft;
console.log(JSON.stringify(result));
process.exitCode = result.ok ? 0 : 1;
