// Starts the local Browz MCP server as you, the owner of this Browz, and returns call(tool, args).
//   BROWZ_MCP   the browz-mcp binary to run (default: npx -y @browz/mcp, which finds the app's)
//   BROWZ_DATA  the data folder, when it is not ~/.browz: with `browz-mcp serve` it is ~/.browz-headless
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';

/** How to start the server. With a key file it acts as that agent, not as you. */
export function server(keyFile) {
  const { BROWZ_MCP, BROWZ_DATA } = process.env;
  const env = Object.entries({ BROWZ_DATA, BROWZ_LOCAL_AGENT_TOKEN_FILE: keyFile }).filter(([, value]) => value);
  return { command: BROWZ_MCP || 'npx', args: BROWZ_MCP ? [] : ['-y', '@browz/mcp'], env: Object.fromEntries(env) };
}

export async function connect(keyFile) {
  const client = new Client({ name: 'browz-unattended-recipe', version: '1.0.0' });
  const { env, ...rest } = server(keyFile);
  await client.connect(new StdioClientTransport({ ...rest, env: { ...getDefaultEnvironment(), ...env }, stderr: 'inherit' }));
  async function call(name, input) {
    const result = await client.callTool({ name, arguments: input }, undefined, { timeout: 120_000 });
    const text = result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    if (result.isError) throw new Error(`${name}: ${text}`);
    return text;
  }
  return { call, close: () => client.close() };
}
