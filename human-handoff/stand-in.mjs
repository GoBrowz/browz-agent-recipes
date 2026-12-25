// Plays the person, for test.mjs only. It types into the demo shop's own tab over that tab's DevTools connection, never
// with system keystrokes, and "clicks" I'm done or Cancel by calling the same local address as those buttons in Browz.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const data = process.env.BROWZ_DATA || path.join(homedir(), '.browz');
export async function browz(route, body) {
  const { port } = JSON.parse(readFileSync(path.join(data, 'agent.json'), 'utf8'));
  const reply = await fetch(`http://127.0.0.1:${port}/api/v1/browser/${route}`, {
    method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${readFileSync(path.join(data, 'api-token'), 'utf8').trim()}` },
  });
  return (await reply.json()).data;
}
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The hand-off that is waiting now, with its profile, reason and time left. */
export async function waiting() {
  for (let i = 0; i < 120; i++, await sleep(500)) {
    const [handoff] = await browz('handoff/list') ?? [];
    if (handoff) return handoff;
  }
  throw new Error('no hand-off appeared within a minute');
}

/** Fill the form on the page the person is looking at, and press Enter. `url` must be the demo shop. */
export async function submit(profileId, url, fields) {
  const { debugPort } = await browz(`status?id=${profileId}`);
  const tab = (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith(url));
  if (!tab) throw new Error('the demo shop is not open in that profile');
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let next = 0;
  const send = (method, params) => new Promise((resolve) => {
    const id = ++next;
    socket.addEventListener('message', function reply({ data: text }) {
      const message = JSON.parse(text);
      if (message.id === id) { socket.removeEventListener('message', reply); resolve(message.result); }
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
  for (const [name, text] of Object.entries(fields)) {
    await send('Runtime.evaluate', { expression: `document.querySelector('[name=${name}]').focus()` });
    await send('Input.insertText', { text });
  }
  const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...enter });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
  await sleep(1200);
  socket.close();
}
