// Starts the local Browz MCP server and calls its tools. A refusal is returned, not thrown.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';

/** How to start the server: with a key file, as that agent; without one, as you, the owner of this Browz. */
export function server(keyFile) {
  const { BROWZ_MCP, BROWZ_DATA } = process.env; // only for a Browz that is not in its usual place
  const env = { BROWZ_MCP, BROWZ_DATA, BROWZ_LOCAL_AGENT_TOKEN_FILE: keyFile };
  return { command: 'npx', args: ['-y', '@browz/mcp'], env: Object.fromEntries(Object.entries(env).filter(([, value]) => value)) };
}

export async function connect(keyFile) {
  const client = new Client({ name: 'browz-two-agents-recipe', version: '1.0.0' });
  const { env, ...rest } = server(keyFile);
  await client.connect(new StdioClientTransport({ ...rest, stderr: 'inherit', env: { ...getDefaultEnvironment(), ...env } }));
  async function call(tool, input) {
    const result = await client.callTool({ name: tool, arguments: input }, undefined, { timeout: 120_000 });
    return { ok: !result.isError, text: result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'), data: result.structuredContent };
  }
  /** The same, for calls that have to work. */
  async function must(tool, input) {
    const result = await call(tool, input);
    if (!result.ok) throw new Error(`${tool}: ${result.text}`);
    return result;
  }
  return { call, must, version: client.getServerVersion().version, close: () => client.close() }; // the version of the Browz app
}

/** The page as text, and a way to find a button or field in it: ref('button', 'Sign in') is something like "e12". */
export async function read(browz, id) {
  const { text } = await browz.must('browz_snapshot', { id, mode: 'full' });
  const ref = (role, name) => text.split('\n').find((line) => line.includes(`${role} "${name}"`))?.match(/\[(e\d+)\]/)?.[1];
  return { text, ref };
}
