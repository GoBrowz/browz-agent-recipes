// A tiny made-up site for the tests, on this computer only. Every copy knows the same two accounts but keeps its own sessions,
// like two apps, or two copies of one app, that you run at the same time.
import http from 'node:http';
import { randomUUID } from 'node:crypto';

export const ACCOUNTS = ['amber', 'birch'];
const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><main>${body}</main></html>`;
const form = `<h1>Sign in</h1><form method="post" action="/sign-in"><label>Account <input name="account"></label> <button>Sign in</button></form>`;

/** @param cookie extra cookie attributes, such as "; Domain=localhost" */
export async function startSite({ cookie = '; Max-Age=86400', name = 'session' } = {}) {
  const sessions = new Map();
  const log = []; // who the site thought each page load came from
  const server = http.createServer(async (req, res) => {
    const sid = new RegExp(`(?:^|; )${name}=([\\w-]+)`).exec(req.headers.cookie || '')?.[1];
    const send = (status, html, headers = {}) => res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers }).end(html);
    if (req.method === 'POST' && req.url === '/sign-in') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const account = new URLSearchParams(body).get('account');
      if (!ACCOUNTS.includes(account)) return send(401, page('Sign in', form));
      const id = randomUUID();
      sessions.set(id, account);
      return send(303, '', { Location: '/', 'Set-Cookie': `${name}=${id}; Path=/; HttpOnly; SameSite=Lax${cookie}` });
    }
    if (req.url === '/favicon.ico') return res.writeHead(404).end();
    const account = sessions.get(sid) ?? 'nobody';
    log.push({ url: req.url, account });
    return account === 'nobody' ? send(200, page('Signed in as nobody', form)) : send(200, page(`Signed in as ${account}`, `<h1>Signed in as ${account}</h1>`));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, log, close: () => { server.closeAllConnections(); server.close(); } };
}
