// The agent reaches a sign-in, hands its browser window to a person, waits, and carries on in the same tab.
//
//   npm install && npm start            # against the demo shop, which this script starts
//   npm start -- --timeout 30           # give up after 30 seconds (default 300, Browz allows 10 to 1800)
//
// Exit codes: 0 the job is done; 3 a person is still needed (nobody came, they cancelled, or the site still
// is not signed in); 1 anything else. A plain script plays the agent, so you need no model to try it.
//
// The profile runs with a window, because a person has to see it: run this where the Browz app is open.
//   WORK_URL, MARKER, IDENTITY   your own page, text only a signed-in page shows, and a name for the profile
import { connect } from './browz.mjs';
import { startShop, MARKER as DEMO_MARKER } from './demo-shop.mjs';

const flag = process.argv.indexOf('--timeout');
const timeoutSec = flag > 0 ? Number(process.argv[flag + 1]) : 300;
const shop = process.env.WORK_URL ? null : await startShop();
const WORK_URL = process.env.WORK_URL || `${shop.url}/orders`;
const MARKER = process.env.MARKER || DEMO_MARKER;
const IDENTITY = process.env.IDENTITY || 'demo-shop/handoff';

const started = Date.now();
const log = (text) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s  ${text}`);
const { call, close } = await connect();
let sessionId;
try {
  // 1. The same saved profile every time, with a window.
  const session = (await call('browz_session_open', { task: 'orders, with a hand-off', mode: 'persistent', identity: IDENTITY, headless: false })).data;
  sessionId = session.sessionId;
  const id = session.profileId;
  const tab = async () => (await call('browz_tabs_list', { id })).data.items[0].targetId;

  // 2. Open the page the job needs, and look.
  await call('browz_navigate', { id, url: WORK_URL });
  let page = (await call('browz_snapshot', { id })).data;
  const firstTab = await tab();

  if (!page.snapshot.includes(MARKER)) {
    log(`not signed in${page.challenge ? `; Browz flagged the page: ${page.challenge.kind}` : ''}. Asking a person, for up to ${timeoutSec} s`);
    // 3. Hand over. The call does not return until the person is done, cancels, or the time is up.
    const { text } = await call('browz_request_human', {
      id, timeoutSec,
      reason: `Sign in at ${new URL(WORK_URL).host}, code included. Browz notices when you reach the page`,
      doneWhenUrlContains: new URL(WORK_URL).pathname, // or leave this out and let the person click "I'm done"
    }, {
      timeout: (timeoutSec + 30) * 1000, // your MCP client's own limit has to be longer than timeoutSec
      onprogress: () => log('waiting'),
    });
    log(`handed back: ${text.split('\n')[0]}`);

    // 4. "Handed back" is not "signed in". Read the page again, and look for the marker.
    page = (await call('browz_snapshot', { id })).data;
  }
  if (page.snapshot.includes(MARKER)) {
    log(`carrying on in ${await tab() === firstTab ? 'the same tab' : 'ANOTHER TAB'}, ${page.url}`);
    console.log(`OK: ${(page.snapshot.match(/Order \d+/g) ?? []).length} orders read`); // your job goes here
  } else {
    log('STOPPED: handed back, but the page is still not signed in');
    process.exitCode = 3;
  }
} catch (e) {
  // Nobody came, Cancel and a closed browser all arrive as tool errors that say what happened.
  log(`STOPPED: ${e.message}`);
  process.exitCode = e.message.startsWith('browz_request_human') ? 3 : 1;
} finally {
  if (sessionId) await call('browz_session_close', { sessionId }).catch(() => {}); // keeps the profile and its sign-in
  await close();
  shop?.close();
}
