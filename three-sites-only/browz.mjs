// Starts the local Browz MCP server and calls its tools. A refusal is returned, not thrown: the refusals are
// what this recipe is about.
//   BROWZ_MCP   the browz-mcp binary to run (default: npx -y @browz/mcp, which finds the app's)
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { INFO_FILE, KEY_FILE, PAGES } from './config.mjs';

const { BROWZ_MCP, BROWZ_DATA } = process.env;
export const command = BROWZ_MCP || 'npx';
export const args = BROWZ_MCP ? [] : ['-y', '@browz/mcp'];

/** Connect as the agent, with its key; or, without a key file, as you, the owner of this Browz. */
export async function connect(keyFile) {
  const client = new Client({ name: 'browz-three-sites-recipe', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command, args, stderr: 'inherit',
    env: { ...getDefaultEnvironment(), ...(BROWZ_DATA ? { BROWZ_DATA } : {}), ...(keyFile ? { BROWZ_LOCAL_AGENT_TOKEN_FILE: keyFile } : {}) },
  }));
  async function call(tool, input) {
    const result = await client.callTool({ name: tool, arguments: input }, undefined, { timeout: 120_000 });
    const text = result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    return { tool, input, ok: !result.isError, text, data: result.structuredContent };
  }
  return { call, version: client.getServerVersion().version, close: () => client.close() }; // the version of the Browz app
}

/** Is this version of Browz `wanted` or later? */
export function atLeast(version, wanted) {
  const [a, b] = [version, wanted].map((v) => v.split('.').map(Number));
  const i = a.findIndex((n, k) => n !== b[k]);
  return i < 0 || a[i] > b[i];
}

/** `browz-mcp agent-token ...`: your commands for agent keys. An agent key cannot run them. `--data` is the app's folder. */
export function agentToken(action, ...rest) {
  const run = spawnSync(command, [...args, 'agent-token', action, '--data', BROWZ_DATA || join(homedir(), '.browz'), ...rest], { encoding: 'utf8', shell: process.platform === 'win32' });
  if (run.error || run.status !== 0) throw new Error(`agent-token ${action}: ${run.error?.message || run.stderr.trim()}`);
  return run;
}

/** You open the profile, the agent works in it, you close it. The agent's key can do neither. */
export async function inProfile(work) {
  const { profileId } = JSON.parse(readFileSync(INFO_FILE, 'utf8'));
  const owner = await connect();
  try {
    await owner.call('browz_profile_stop', { id: profileId }); // left open by a run that was killed
    const start = await owner.call('browz_profile_start', { id: profileId, headless: true });
    if (!start.ok) throw new Error(start.text);
    try { return await work(profileId, KEY_FILE); } finally {
      await owner.call('browz_navigate', { id: profileId, url: PAGES[0] }); // the next start opens the last page again, so end on an allowed one
      await owner.call('browz_profile_stop', { id: profileId });
    }
  } finally { await owner.close(); }
}
