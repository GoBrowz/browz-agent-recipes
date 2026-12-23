// Who works where. Each account has an agent, a Browz profile, a proxy and a key of its own.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const SHOP_PORT = Number(process.env.PORT || 4220); // this computer's side of the demo shop, with its log
export const SHOP = 'http://shop.test'; // the shop as the browsers see it, through a proxy
export const PASSWORD = 'demo-password'; // made up, for the made-up shop

// The two test proxies in demo-shop.mjs. PROXY_NORTH and PROXY_SOUTH, such as http://user:password@host:8000, replace them.
export const PROXIES = [
  { name: 'north', scheme: 'http', host: '127.0.0.1', port: SHOP_PORT + 1, user: 'north-user', pass: 'north-demo' },
  { name: 'south', scheme: 'http', host: '127.0.0.1', port: SHOP_PORT + 2, user: 'south-user', pass: 'south-demo' },
].map((test) => {
  const own = process.env[`PROXY_${test.name.toUpperCase()}`];
  if (!own) return test;
  const { protocol, hostname, port, username, password } = new URL(own);
  return { name: test.name, scheme: protocol.slice(0, -1), host: hostname, port: Number(port), user: decodeURIComponent(username), pass: decodeURIComponent(password) };
});
export const ACCOUNTS = [
  { name: 'amber', proxy: 'north' },
  { name: 'birch', proxy: 'south' },
];
export const identityOf = (account) => `two-agents/${account}`; // the same name opens the same profile every time

// What setup.mjs makes: the profile ids and the two keys. It is not in git.
export const STATE_DIR = path.join(import.meta.dirname, '.state');
export const STATE_FILE = path.join(STATE_DIR, 'state.json');
export const keyFile = (account) => path.join(STATE_DIR, `${account}.key`);
export const mcpFile = (account) => path.join(STATE_DIR, `${account}.mcp.json`);
/** account -> { profileId, keyId } */
export function readState() {
  try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch { throw new Error('not set up yet: npm run setup'); }
}
