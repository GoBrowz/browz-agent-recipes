// Starts the local Browz MCP server and returns call(tool, args). Nothing here is about signing in.
//   BROWZ_MCP   the browz-mcp binary to run (default: npx -y @browz/mcp, which finds the app's)
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';

export async function connect() {
  const { BROWZ_MCP, BROWZ_DATA } = process.env;
  const client = new Client({ name: 'browz-stay-signed-in-recipe', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: BROWZ_MCP || 'npx',
    args: BROWZ_MCP ? [] : ['-y', '@browz/mcp'],
    env: { ...getDefaultEnvironment(), ...(BROWZ_DATA ? { BROWZ_DATA } : {}) },
    stderr: 'inherit',
  }));
  async function call(name, args, options = {}) {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000, ...options });
    const text = result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    if (result.isError) throw new Error(`${name}: ${text}`);
    return { text, data: result.structuredContent ?? {} };
  }
  return { call, close: () => client.close() };
}
