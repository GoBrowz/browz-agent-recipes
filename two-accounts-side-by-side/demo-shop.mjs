// A small made-up shop and two test proxies, all on this computer only (127.0.0.1).
//
//   http://shop.test/   the shop. The name exists only behind the two proxies, so a browser that does not use
//                       one of them cannot open it at all.
//   north, south        two ordinary HTTP proxies with a login. Each one writes its own name on every request it
//                       passes to the shop, and the shop writes that name in its log.
//
// The log is what check.mjs reads: http://127.0.0.1:4220/log. Only programs on this computer can get it; through a
// proxy it is not there.
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { ACCOUNTS, PASSWORD, PROXIES, SHOP_PORT } from './config.mjs';

const ORDERS = { amber: ['Blue mug', 'Tea towel', 'Oak tray', 'Milk jug'], birch: ['Wool scarf', 'Felt hat', 'Mittens', 'Rain cape'] };
let orders; // account -> [{ number, item, packed }]
let log; // one line per request, in the order they arrived
const sessions = new Map(); // session cookie -> account
function reset() {
  log = [];
  orders = Object.fromEntries(ACCOUNTS.map((a, i) => [a.name, ORDERS[a.name].map((item, j) => ({ number: (i + 1) * 100 + j + 1, item, packed: false }))]));
}
reset();

const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><body><h1>${title}</h1>${body}</body></html>`;
const ordersPage = (account) => page('Orders', `<p>Signed in as ${account}</p><ul>${orders[account].map((o) => `<li>Order ${o.number}: ${o.item}.
  ${o.packed ? 'Packed.' : `<form method="post" action="/pack/${o.number}"><button>Pack order ${o.number}</button></form>`}</li>`).join('')}</ul>`);

const shop = http.createServer((req, res) => {
  const proxy = req.headers['x-test-proxy']; // the proxies replace whatever the browser sent under this name
  if (!proxy && req.url === '/log') return res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' }).end(JSON.stringify(log));
  if (!proxy && req.url === '/reset' && req.method === 'POST') { reset(); return res.writeHead(204, { Connection: 'close' }).end(); }

  const cookies = Object.fromEntries((req.headers.cookie || '').split('; ').map((c) => c.split('=')));
  const account = sessions.get(cookies.session);
  // `browser` is a cookie every new visitor gets, before any sign-in: it names the cookie jar, not the person.
  const browser = cookies.browser || randomBytes(4).toString('hex');
  const entry = { time: Date.now(), proxy: proxy || 'none', account: account || null, browser, session: cookies.session?.slice(0, 8) ?? null, request: `${req.method} ${req.url}` };
  log.push(entry);
  const setCookies = cookies.browser ? [] : [`browser=${browser}; Path=/; Max-Age=2592000`];
  const send = (status, headers, body = '') => res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Set-Cookie': setCookies, ...headers }).end(body);

  if (req.method === 'POST' && req.url === '/sign-in') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const form = new URLSearchParams(body);
      if (!ORDERS[form.get('account')] || form.get('password') !== PASSWORD) return send(403, {}, page('Wrong account or password', ''));
      const session = randomBytes(16).toString('hex');
      sessions.set(session, form.get('account'));
      setCookies.push(`session=${session}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax`);
      send(303, { Location: '/orders' });
    });
    return;
  }
  const number = Number(/^\/pack\/(\d+)$/.exec(req.url)?.[1]);
  if (req.method === 'POST' && number && account) {
    const order = orders[account].find((o) => o.number === number);
    entry.packed = order && !order.packed ? number : null; // null: not this account's order, or packed before
    if (entry.packed) order.packed = true;
    return send(303, { Location: '/orders' });
  }
  if (req.url === '/orders' && account) return send(200, {}, ordersPage(account));
  if (req.url === '/' || req.url === '/orders') {
    return send(200, {}, page('Not signed in', `<form method="post" action="/sign-in"><label>Account <input name="account"></label>
      <label>Password <input name="password" type="password"></label><button>Sign in</button></form>`));
  }
  send(404, {}, page('Not found', ''));
});

/** One HTTP proxy. shop.test goes to the shop, with this proxy's name on it; everything else goes where it was going. */
function testProxy({ name, port, user, pass }) {
  const wanted = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
  const allowed = (req) => req.headers['proxy-authorization'] === wanted;
  const target = (host, port) => (host === 'shop.test' ? { host: '127.0.0.1', port: SHOP_PORT } : { host, port });
  const proxy = http.createServer((req, res) => { // plain http
    if (!allowed(req)) return res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="test proxy"' }).end();
    if (!URL.canParse(req.url)) return res.writeHead(400).end();
    const url = new URL(req.url);
    const headers = { ...req.headers };
    delete headers['proxy-authorization'];
    delete headers['x-test-proxy'];
    if (url.hostname === 'shop.test') headers['x-test-proxy'] = name;
    const onward = http.request({ ...target(url.hostname, url.port || 80), path: url.pathname + url.search, method: req.method, headers }, (answer) => {
      res.writeHead(answer.statusCode, answer.headers);
      answer.pipe(res);
    });
    onward.on('error', () => res.destroy());
    req.pipe(onward);
  });
  proxy.on('connect', (req, socket, head) => { // https: passed on unread, so it carries no name
    if (!allowed(req)) return socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="test proxy"\r\n\r\n');
    const [, host, port] = /^(.*):(\d+)$/.exec(req.url) ?? [];
    if (!host || host === 'shop.test') return socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    const onward = net.connect(Number(port), host.replace(/^\[|\]$/g, ''), () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      onward.write(head);
      onward.pipe(socket).pipe(onward);
    });
    onward.on('error', () => socket.destroy());
    socket.on('error', () => onward.destroy());
  });
  return new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(port, '127.0.0.1', resolve); });
}

await new Promise((resolve, reject) => { shop.once('error', reject); shop.listen(SHOP_PORT, '127.0.0.1', resolve); });
for (const proxy of PROXIES) await testProxy(proxy);
console.log(`The shop and two test proxies, on this computer only (Ctrl+C stops them):
  http://shop.test/                 the shop, only through a proxy
  ${PROXIES.map((p) => `127.0.0.1:${p.port}  ${p.name}`).join('\n  ')}
  http://127.0.0.1:${SHOP_PORT}/log        what the shop saw`);
