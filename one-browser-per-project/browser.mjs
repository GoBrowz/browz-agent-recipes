// Starts a Playwright MCP server the way a client does, and calls its tools. No model.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';

const PACKAGE = `@playwright/mcp@${process.env.PLAYWRIGHT_MCP || 'latest'}`;

export async function startBrowser(cwd, args = [], env = {}) {
  const client = new Client({ name: 'one-browser-per-project', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: 'npx', args: ['-y', PACKAGE, '--headless', ...args], cwd, stderr: 'ignore',
    env: { ...getDefaultEnvironment(), npm_config_update_notifier: 'false', ...env } }));
  const call = async (name, input = {}) => (await client.callTool({ name, arguments: input }, undefined, { timeout: 120_000 })).content.map((c) => c.text ?? '').join('\n');
  /** Opens a page and says who the site thinks we are, or gives the error. */
  const who = async (url) => said(await call('browser_navigate', { url }));
  const said = (text) => /Page Title: Signed in as (\w+)/.exec(text)?.[1] ?? /Browser is already in use/.exec(text)?.[0] ?? `? ${text.slice(0, 200)}`;
  /** Fills in the site's own form, as a person would. */
  const signIn = async (url, account) => {
    await call('browser_navigate', { url });
    await call('browser_type', { target: 'input[name=account]', element: 'Account', text: account, submit: true });
    await call('browser_wait_for', { text: `Signed in as ${account}` });
    return who(url);
  };
  return { call, who, signIn, version: client.getServerVersion()?.version, close: () => client.close() };
}
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
