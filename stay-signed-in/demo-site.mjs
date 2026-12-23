// A small shop back office with one made-up account, on this computer only (127.0.0.1).
//
//   node demo-site.mjs            # start it; leave it running between the agent's runs
//   node demo-site.mjs --expire   # sign everyone out on the server, as a site does when a session ends
//
// It behaves like many real sites in one awkward way: without a valid session, /orders does not fail.
// It answers 200 with the same heading and "You have no open orders."
import http from 'node:http';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.env.PORT || 4180);
const USER = 'demo-seller', PASSWORD = 'demo-password'; // made up, and useless anywhere else
const ORDERS = ['1041 Blue mug', '1042 Desk lamp', '1043 Notebook'];

if (process.argv.includes('--expire')) {
  await fetch(`http://127.0.0.1:${PORT}/expire`, { method: 'POST' });
  console.log('every session on the demo site has ended');
  process.exit(0);
}

const sessions = new Set();
const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><body>${body}</body></html>`;
const signInForm = (note = '') => page('Sign in', `<h1>Sign in to Demo Shop</h1>${note}
  <p>Made-up account: ${USER} / ${PASSWORD}</p>
  <form method="post" action="/sign-in">
    <label>Username <input name="username" autocomplete="username"></label>
    <label>Password <input name="password" type="password" autocomplete="current-password"></label>
    <button>Sign in</button>
  </form>`);
const ordersPage = (signedIn) => page('Orders', `${signedIn ? `<p>Signed in as ${USER}</p>` : '<a href="/sign-in">Sign in</a>'}
  <h1>Open orders</h1>
  ${signedIn ? `<ul>${ORDERS.map((o) => `<li>Order ${o}</li>`).join('')}</ul>` : '<p>You have no open orders.</p>'}`);

http.createServer(async (req, res) => {
  const sid = /demo_sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  const send = (status, html, headers = {}) => res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers }).end(html);
  if (req.method === 'POST' && req.url === '/expire') { sessions.clear(); return send(200, 'ok'); }
  if (req.method === 'POST' && req.url === '/sign-in') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const form = new URLSearchParams(body);
    if (form.get('username') !== USER || form.get('password') !== PASSWORD) return send(401, signInForm('<p role="alert">Wrong username or password.</p>'));
    const id = randomUUID();
    sessions.add(id);
    return send(303, '', { Location: '/orders', 'Set-Cookie': `demo_sid=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` });
  }
  if (req.url === '/sign-in') return send(200, signInForm());
  if (req.url === '/orders') return send(200, ordersPage(sessions.has(sid)));
  send(404, page('Not found', '<h1>Not found</h1>'));
}).listen(PORT, '127.0.0.1', () => console.log(`Demo Shop: http://127.0.0.1:${PORT}/orders  (Ctrl+C stops it and ends every session)`));
