// The whole life of a sign-in, with no person and no model:   npm test
//
// Every run of agent.mjs below is a new process. Only the person is played by this file: it types the
// made-up account into the demo site's form. The hand-off itself (agent.mjs sign-in) needs a window and
// someone at it, so try that one yourself. The test uses the demo's own profile, and signs it out of the demo.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { connect } from './browz.mjs';

const PORT = '4181', SITE = `http://127.0.0.1:${PORT}`, IDENTITY = 'demo-shop/demo-seller';
const env = { ...process.env, PORT, IDENTITY, WORK_URL: `${SITE}/orders`, SIGN_IN_URL: `${SITE}/sign-in` };

const runAgent = () => new Promise((resolve) => {
  rmSync('out/orders.json', { force: true });
  const child = spawn(process.execPath, ['agent.mjs'], { env });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { output += d; });
  child.on('close', (code) => resolve({ code, output, profile: /profile (\w+)/.exec(output)?.[1] }));
});
/** Open the test's profile, do something in it, and close it again. */
async function inProfile(work) {
  const { call, close } = await connect();
  const { sessionId, profileId: id } = (await call('browz_session_open', { task: 'recipe test', mode: 'persistent', identity: IDENTITY })).data;
  try { return await work(call, id); } finally {
    await call('browz_session_close', { sessionId }).catch(() => {});
    await close();
  }
}
const personSignsIn = () => inProfile(async (call, id) => {
  await call('browz_navigate', { id, url: `${SITE}/sign-in` });
  const { snapshot } = (await call('browz_snapshot', { id })).data;
  const ref = (name) => new RegExp(`"${name}" \\[(e\\d+)\\]`).exec(snapshot)[1];
  await call('browz_act', { id, action: 'fill', ref: ref('Username'), text: 'demo-seller' });
  await call('browz_act', { id, action: 'fill', ref: ref('Password'), text: 'demo-password' });
  await call('browz_act', { id, action: 'press', ref: ref('Password'), key: 'Enter' });
  assert.ok((await call('browz_wait', { id, text: 'Signed in as demo-seller' })).data.matched, 'the demo sign-in did not work');
});

let profile;
async function expect(step, code) {
  const run = await runAgent();
  assert.equal(run.code, code, `${step}: exit ${run.code}\n${run.output}`);
  assert.equal(run.profile, profile ??= run.profile, 'a different profile was opened');
  if (code === 0) assert.equal(JSON.parse(readFileSync('out/orders.json', 'utf8')).length, 3);
  else assert.ok(!existsSync('out/orders.json'), 'saved orders while signed out');
  console.log(`ok  ${step}: exit ${code}`);
}

const site = spawn(process.execPath, ['demo-site.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
try {
  await new Promise((resolve, reject) => { site.stdout.once('data', resolve); site.once('exit', () => reject(new Error('the demo site did not start'))); });
  await expect('before anyone signed in, it stops', 3);
  await personSignsIn();
  await expect('after the sign-in, it works', 0);
  await expect('a new run is still signed in', 0);
  await fetch(`${SITE}/expire`, { method: 'POST' });
  await expect('after the session expired, it stops', 3);
  await personSignsIn();
  await expect('after signing in again, it works', 0);
  console.log('PASSED');
} finally {
  site.kill();
}
