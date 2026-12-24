// A small shop back office with one made-up account, on this computer only (127.0.0.1).
//
//   node demo-site.mjs            # start it; leave it running between the agent's runs
//   node demo-site.mjs --expire   # sign everyone out on the server, as a site does when a session ends
//   node demo-site.mjs --next-day # load the next day's orders; nobody is signed out
//
// It behaves like many real sites in one awkward way: without a valid session, /orders does not fail.
// It answers 200 with the same heading and "You have no open orders."
// Its sign-in cookie has no expiry date, the harder kind to keep: many browsers drop those when they close.
import http from 'node:http';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.env.PORT || 4180);
const USER = 'demo-seller', PASSWORD = 'demo-password'; // made up, and useless anywhere else
const DAYS = [ // [number, item, paid]
  [['1041', 'Blue mug', true], ['1042', 'Desk lamp', false], ['1043', 'Notebook', true]],
  [['1042', 'Desk lamp', true], ['1044', 'Tea towel', true], ['1045', 'Plant pot', false]],
];
const ordersOf = (day) => DAYS[day].map(([number, item, paid]) => ({ number, item, status: paid ? 'Paid' : 'Awaiting payment' }));

if (process.argv.includes('--expire')) {
  await fetch(`http://127.0.0.1:${PORT}/expire`, { method: 'POST' });
  console.log('every session on the demo site has ended');
  process.exit(0);
}
if (process.argv.includes('--next-day')) {
  await fetch(`http://127.0.0.1:${PORT}/next-day`, { method: 'POST' });
  console.log("the shop now shows the next day's orders");
  process.exit(0);
}

let orders = ordersOf(0);
const sessions = new Set();
const css = `*{box-sizing:border-box}body{margin:0;background:#f4f5f7;color:#14161a;font:600 32px/1.3 -apple-system,"Segoe UI","Helvetica Neue",Arial,sans-serif}
main{max-width:940px;margin:0 auto;padding:20px 0}header{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}
header b{font-size:38px}header p{margin:0;background:#dcfce7;color:#14532d;border-radius:99px;padding:10px 26px;font-size:28px}
h1{font-size:42px;margin:0 0 14px}ul{list-style:none;margin:0;padding:0}li{background:#fff;border:2px solid #e2e5ea;border-radius:18px;height:104px;padding:0 28px;margin-bottom:14px;display:flex;align-items:center;gap:22px}
li .n{color:#5b6270;width:96px}li .i{flex:1}li .s{font-size:27px;color:#5b6270}form{margin:0}button{font:inherit;font-size:29px;background:#1d4ed8;color:#fff;border:0;border-radius:14px;padding:16px 26px}
li.packed{background:#f0fdf4;border-color:#22c55e}li.packed .s{color:#15803d;font-size:32px}label{display:block;margin:20px 0}input{font:inherit;padding:10px}`;
const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><style>${css}</style><body><main>${body}</main></body></html>`;
const signInForm = (note = '') => page('Sign in', `<h1>Sign in to Demo Shop</h1>${note}
  <p>Made-up account: ${USER} / ${PASSWORD}</p>
  <form method="post" action="/sign-in">
    <label>Username <input name="username" autocomplete="username"></label>
    <label>Password <input name="password" type="password" autocomplete="current-password"></label>
    <button>Sign in</button>
  </form>`);
const row = ({ number, item, status }) => `<li class="${status === 'Packed' ? 'packed' : ''}"><span class="n">${number}</span><span class="i">${item}</span>
  <span class="s">${status === 'Packed' ? '&#10003; Packed' : status}</span>${
  status === 'Paid' ? `<form method="post" action="/pack/${number}"><button aria-label="Mark packed ${number}">Mark packed</button></form>` : ''}</li>`;
const ordersPage = (signedIn) => page('Orders', `<header><b>Demo Shop</b>${signedIn ? `<p>Signed in as ${USER}</p>` : '<a href="/sign-in">Sign in</a>'}</header>
  <h1>Open orders</h1>
  ${signedIn ? `<ul>${orders.map(row).join('')}</ul>` : '<p>You have no open orders.</p>'}`);

http.createServer(async (req, res) => {
  const sid = /demo_sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  const send = (status, html, headers = {}) => res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers }).end(html);
  if (req.method === 'POST' && req.url === '/expire') { sessions.clear(); return send(200, 'ok'); }
  if (req.method === 'POST' && req.url === '/next-day') { orders = ordersOf(1); return send(200, 'ok'); }
  if (req.method === 'POST' && req.url === '/sign-in') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const form = new URLSearchParams(body);
    if (form.get('username') !== USER || form.get('password') !== PASSWORD) return send(401, signInForm('<p role="alert">Wrong username or password.</p>'));
    const id = randomUUID();
    sessions.add(id);
    return send(303, '', { Location: '/orders', 'Set-Cookie': `demo_sid=${id}; Path=/; HttpOnly; SameSite=Lax` });
  }
  const number = /^\/pack\/(\d+)$/.exec(req.url)?.[1];
  if (req.method === 'POST' && number && sessions.has(sid)) {
    const order = orders.find((o) => o.number === number);
    if (order?.status === 'Paid') order.status = 'Packed';
    return send(303, '', { Location: '/orders' });
  }
  if (req.url === '/sign-in') return send(200, signInForm());
  if (req.url === '/orders') return send(200, ordersPage(sessions.has(sid)));
  send(404, page('Not found', '<h1>Not found</h1>'));
}).listen(PORT, '127.0.0.1', () => console.log(`Demo Shop: http://127.0.0.1:${PORT}/orders  (Ctrl+C stops it and ends every session)`));
