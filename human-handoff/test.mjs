// Every way a hand-off can end, with a stand-in for the person and no model:   npm test   (about a minute)
//
// Browser windows come to the front while it runs, as they do for a real person, so keep your hands off the keyboard.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect } from './browz.mjs';
import { startShop, ACCOUNT } from './demo-shop.mjs';
import { browz, sleep, submit, waiting } from './stand-in.mjs';

const shop = await startShop();
const env = { ...process.env, WORK_URL: `${shop.url}/orders`, IDENTITY: 'demo-shop/handoff' };

/** Run the agent as its own process, play the person, and check how it ended. */
async function expect(step, { code, says, timeout = 60, person = async () => {} }) {
  const agent = spawn(process.execPath, ['index.mjs', '--timeout', String(timeout)], { env });
  let output = '';
  for (const stream of [agent.stdout, agent.stderr]) stream.on('data', (d) => { output += d; });
  const ended = new Promise((resolve) => agent.on('close', resolve));
  try { await person(); } catch (e) { agent.kill(); throw new Error(`${step}: ${e.message}\n${output}`); }
  const exit = await ended;
  if (process.env.VERBOSE) console.log(output);
  assert.equal(exit, code, `${step}: exit ${exit}\n${output}`);
  assert.match(output, says, step);
  console.log(`ok  ${step}: exit ${code}`);
}
const typeCode = (id, code) => submit(id, shop.url, { code });

try {
  await expect('nobody comes: the call ends by itself', { timeout: 10, code: 3, says: /Nobody finished the .* within 10 s/, person: waiting });
  await expect('the person clicks Cancel', { code: 3, says: /cancelled the handoff without finishing/, async person() {
    await browz('handoff/cancel', { handoffId: (await waiting()).handoffId, by: 'person' });
  } });
  await expect('"I\'m done" too early, at the code: the agent notices', { code: 3, says: /still not signed in/, async person() {
    const { handoffId, profileId } = await waiting();
    await submit(profileId, shop.url, { username: ACCOUNT.username, password: ACCOUNT.password });
    await browz('handoff/complete', { handoffId });
  } });
  await expect('a wrong code, then the right one: carries on in the same tab', { code: 0, says: /the same tab[^]*OK: 3 orders read/, async person() {
    const { profileId } = await waiting();
    // While the person has the window, the agent can neither look nor type.
    const { call, close } = await connect();
    for (const [tool, args] of [['browz_snapshot', {}], ['browz_screenshot', {}], ['browz_act', { action: 'press', key: 'Enter' }]]) {
      const refusal = await call(tool, { id: profileId, ...args }).then(() => null, (e) => e.message);
      assert.ok(refusal, `${tool} worked during the hand-off`);
      if (process.env.VERBOSE) console.log(refusal);
    }
    await close();
    await submit(profileId, shop.url, { username: ACCOUNT.username, password: ACCOUNT.password });
    await typeCode(profileId, '111111');
    await sleep(500);
    assert.equal((await waiting()).profileId, profileId, 'a wrong code ended the hand-off');
    await typeCode(profileId, ACCOUNT.code);
  } });
  await expect('the next run is still signed in and asks nobody', { code: 0, says: /^(?![^]*Asking a person)[^]*OK: 3 orders read/ });

  const { call, close } = await connect();
  const { sessionId, profileId: id } = (await call('browz_session_open', { task: 'no window', mode: 'persistent', identity: env.IDENTITY, headless: true })).data;
  const refusal = await call('browz_request_human', { id, reason: 'nobody can see this' }).then(() => '', (e) => e.message);
  await call('browz_session_close', { sessionId });
  await close();
  assert.match(refusal, /running headless/);
  console.log('ok  a profile without a window: refused at once');
  console.log('PASSED');
} finally { shop.close(); }
