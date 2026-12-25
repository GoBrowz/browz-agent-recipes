// A made-up shop on this computer: a sign-in, then a 6-digit code, then the orders. Nothing leaves the machine.
//   user demo-seller, password demo-password, code 246810 (a real site would send it to your phone)
import http from 'node:http';
import { randomUUID } from 'node:crypto';

export const ACCOUNT = { username: 'demo-seller', password: 'demo-password', code: '246810' };
export const MARKER = 'Signed in as demo-seller'; // only a signed-in page says this

export async function startShop(port = 0) {
  const sessions = new Map(); // cookie -> 'code' (password was right) or 'in'
  const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title>
<style>body{font:17px system-ui;max-width:26rem;margin:4rem auto}label{display:block;margin:1rem 0}input{display:block;font:inherit;width:100%}</style>
<h1>${title}</h1>${body}</html>`;
  const site = http.createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://shop');
    const sid = /demo_handoff=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
    const go = (to, cookie) => res.writeHead(303, { Location: to, ...(cookie ? { 'Set-Cookie': `demo_handoff=${cookie}; Path=/; HttpOnly; SameSite=Lax` } : {}) }).end();
    if (req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const form = new URLSearchParams(body);
      if (pathname === '/sign-in') {
        if (form.get('username') !== ACCOUNT.username || form.get('password') !== ACCOUNT.password) return go('/sign-in?wrong=1');
        const id = randomUUID();
        sessions.set(id, 'code');
        return go('/code', id);
      }
      if (pathname === '/code' && sessions.has(sid)) {
        if (form.get('code') !== ACCOUNT.code) return go('/code?wrong=1');
        sessions.set(sid, 'in');
        return go('/orders');
      }
      return go('/sign-in');
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const wrong = (text) => (searchParams.has('wrong') ? `<p role="alert">${text}</p>` : '');
    if (pathname === '/orders' && sessions.get(sid) === 'in') return res.end(page('Orders', `<p>${MARKER}</p><ul><li>Order 1041: blue mug</li><li>Order 1042: green mug</li><li>Order 1043: tea tray</li></ul>`));
    if (pathname === '/code' && sessions.has(sid)) return res.end(page('Two-step verification', `${wrong('That code is not right.')}<form method="post"><label>Verification code <input name="code" inputmode="numeric" autocomplete="one-time-code"></label><button>Continue</button></form>`));
    if (pathname === '/sign-in') return res.end(page('Sign in to the demo shop', `${wrong('Wrong username or password.')}<form method="post"><label>Username <input name="username"></label><label>Password <input name="password" type="password"></label><button>Sign in</button></form>`));
    go('/sign-in');
  });
  await new Promise((resolve, reject) => { site.once('error', reject); site.listen(port, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${site.address().port}`, close: () => { site.close(); site.closeAllConnections(); } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { url } = await startShop(Number(process.env.PORT || 4186));
  console.log(`demo shop on ${url}/orders   user ${ACCOUNT.username}, password ${ACCOUNT.password}, code ${ACCOUNT.code}`);
}
