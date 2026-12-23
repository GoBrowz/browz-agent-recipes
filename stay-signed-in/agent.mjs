// An agent that stays signed in between runs, and stops when it no longer is.
//
//   node agent.mjs sign-in   # once, and again whenever a run stops: a person signs in, in the Browz window
//   node agent.mjs           # every other run: check the sign-in, then save the open orders to out/orders.json
//
// Exit codes: 0 done, 3 not signed in (nothing was saved), 1 anything else.
import { mkdirSync, writeFileSync } from 'node:fs';
import { connect } from './browz.mjs';

// To use your own site, change these four. MARKER is text the site shows only when signed in; include the
// account's name, so that the wrong account does not pass either.
const WORK_URL = process.env.WORK_URL || 'http://127.0.0.1:4180/orders';
const SIGN_IN_URL = process.env.SIGN_IN_URL || 'http://127.0.0.1:4180/sign-in';
const MARKER = process.env.MARKER || 'Signed in as demo-seller';
const IDENTITY = process.env.IDENTITY || 'demo-shop/demo-seller'; // the same name opens the same profile every time

class SignedOut extends Error {}

/** Open the page and return its text, but only if that same text proves we are signed in. */
async function readSignedIn(call, id) {
  await call('browz_navigate', { id, url: WORK_URL });
  await call('browz_wait', { id, text: MARKER, timeoutMs: 10_000 }); // some pages show the account late
  const { snapshot } = (await call('browz_snapshot', { id, mode: 'full' })).data; // full: one line per list item
  if (!snapshot.includes(MARKER)) throw new SignedOut(`"${MARKER}" is not on ${WORK_URL}`);
  return snapshot;
}

/** The hand-off: Browz shows its window to the person, and this waits. The agent never sees the password. */
async function askPersonToSignIn(call, id) {
  await call('browz_navigate', { id, url: SIGN_IN_URL });
  console.log('Waiting for you to sign in, in the Browz window (10 minutes)...');
  await call('browz_request_human', {
    id, kind: 'login', reason: `Sign in at ${SIGN_IN_URL}, then click "I'm done"`,
    timeoutSec: 600, doneWhenUrlContains: new URL(WORK_URL).pathname,
  }, { timeout: 620_000 });
  await readSignedIn(call, id); // do not take "done" for an answer: look for the marker
}

/** The job. Replace it with yours; it only ever gets text from a signed-in page. */
function saveOrders(snapshot) {
  const orders = [...snapshot.matchAll(/text "(\d+)"\s+- text "([^"]+)"\s+- text "([^"]+)"/g)] // one list item: number, item, status
    .map(([, number, item, status]) => ({ number, item, status })).filter((o) => !o.status.includes('Packed'));
  mkdirSync('out', { recursive: true });
  writeFileSync('out/orders.json', `${JSON.stringify(orders, null, 2)}\n`);
  console.log(`OK: signed in, ${orders.length} open orders saved to out/orders.json`);
}

const signIn = process.argv[2] === 'sign-in';
const { call, close } = await connect();
let sessionId;
try {
  const session = (await call('browz_session_open', {
    task: signIn ? 'A person signs in' : 'Save the open orders',
    mode: 'persistent', identity: IDENTITY,
    ...(signIn ? { headless: false } : {}), // a person needs a window
  })).data;
  sessionId = session.sessionId;
  console.log(`profile ${session.profileId} (${session.newProfile ? 'new' : 'the same one as last time'})`);
  if (signIn) {
    await askPersonToSignIn(call, session.profileId);
    console.log('OK: signed in. Browz keeps the sign-in in this profile; now run: node agent.mjs');
  } else {
    saveOrders(await readSignedIn(call, session.profileId));
  }
} catch (e) {
  if (e instanceof SignedOut) {
    console.error(`STOPPED: not signed in. ${e.message}. Nothing was saved.\nA person needs to run: node agent.mjs sign-in`);
    process.exitCode = 3;
  } else {
    console.error(`FAILED: ${e.message}`);
    process.exitCode = 1;
  }
} finally {
  if (sessionId) await call('browz_session_close', { sessionId }).catch((e) => console.error(e.message)); // keeps the profile
  await close();
}
