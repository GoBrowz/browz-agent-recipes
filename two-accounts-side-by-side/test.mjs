// The whole recipe with no person:   npm test              (two plain scripts, no model)
//                                    npm test -- --claude  (two Claude Code sessions instead)
//
// It starts the demo shop itself, so stop yours first. At the end the keys are revoked; the two profiles stay for the next run.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { Browz, localCredentials } from '@browz/sdk';
import { connect } from './browz.mjs';
import { check, overlapped, shopLog } from './check.mjs';
import { PROXIES, SHOP, SHOP_PORT, STATE_FILE, identityOf, keyFile, readState } from './config.mjs';

const withClaude = process.argv.includes('--claude');
const node = (...args) => { const r = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 420_000 }); return { code: r.status, output: r.stdout + r.stderr }; };
const run = (...args) => {
  const r = node('run.mjs', ...(withClaude ? ['--claude'] : []), ...args);
  if (withClaude) console.log(r.output.trimEnd().replace(/^/gm, '    '));
  return r;
};
const step = (text) => console.log(`ok  ${text}`);
const packedBy = (log, account) => log.filter((r) => r.packed && r.account === account).map((r) => r.packed);

const shop = spawn(process.execPath, ['demo-shop.mjs'], { stdio: ['ignore', 'pipe', 'inherit'] });
try {
  await new Promise((resolve, reject) => { shop.stdout.once('data', resolve); shop.once('exit', () => reject(new Error('the demo shop did not start; is yours still running?'))); });
  const setup = node('setup.mjs');
  assert.equal(setup.code, 0, setup.output);
  step('two proxies tested and added, two profiles signed in, two keys');

  const both = run();
  assert.equal(both.code, 0, both.output);
  const log = await shopLog();
  assert.ok(overlapped(log));
  step(`both agents worked at the same time; ${log.length} requests, each through its own account's proxy, no cookie shared`);

  const api = new Browz(await localCredentials());
  const state = readState();
  for (const { keyId } of Object.values(state)) {
    const refused = (await api.agentKeys.audit({ agent: keyId, limit: 500 })).filter((r) => r.outcome === 'refused').map((r) => r.reason);
    assert.ok(refused.includes('profile_out_of_scope'), refused.join());
  }
  assert.ok(!log.some((r) => r.request.includes('/crossed')));
  step("each key was refused on the other agent's profile, it is in Browz's log, and nothing reached the shop");

  // The check has to be able to fail. Spoil a copy of the good log, one way at a time.
  const spoil = (change) => { const copy = structuredClone(log); change(copy.filter((r) => r.account === 'amber'), copy.filter((r) => r.account === 'birch'), copy); return check(copy).problems; };
  assert.deepEqual(check(log).problems, []);
  for (const [what, change] of Object.entries({
    'the wrong proxy': ([a]) => { a.proxy = 'south'; },
    'no proxy': ([a]) => { a.proxy = 'none'; },
    'a crossed browser cookie': ([a], [b]) => { a.browser = b.browser; },
    'a crossed session cookie': ([a], [b]) => { a.session = b.session; },
    'a missing order': (a) => { a.find((r) => r.packed).packed = undefined; },
    'an order of the other account': ([a]) => { a.packed = null; },
  })) assert.ok(spoil(change).length, `the check did not notice ${what}`);
  step('the check notices a wrong proxy, no proxy, a crossed cookie, a missing order');

  const crash = run('--kill', 'amber');
  assert.equal(crash.code, 0, crash.output);
  const before = packedBy(await shopLog(), 'amber');
  assert.equal(packedBy(await shopLog(), 'birch').length, 4);
  assert.ok(before.length < 4, 'amber had finished before it was killed');
  step(`amber's agent was killed after ${before.length} orders; birch's finished all 4`);
  const again = run('amber');
  assert.equal(again.code, 0, again.output);
  assert.match(again.output, /already in open session/);
  assert.equal(packedBy(await shopLog(), 'amber').length, 4);
  step("amber's open session blocked the next run, was resumed, and the rest was packed, nothing twice");

  // The browser gone too, not only the agent.
  assert.equal(node('session.mjs', 'open', 'amber').code, 0);
  const owner = await connect();
  await owner.must('browz_profile_stop', { id: state.amber.profileId });
  assert.match(node('session.mjs', 'open', 'amber').output, /resuming as_/);
  assert.equal(node('agent.mjs', 'amber').code, 0, 'amber is no longer signed in');
  assert.equal(node('session.mjs', 'close', 'amber').code, 0);
  await owner.close();
  step('the same with the browser stopped as well: resumed, still signed in');

  // Two agents that want the same account. The second is refused, and the first goes on as if nothing had happened.
  await fetch(`http://127.0.0.1:${SHOP_PORT}/reset`, { method: 'POST' });
  assert.equal(node('session.mjs', 'open', 'amber').code, 0);
  const first = await connect(keyFile('amber')), second = await connect();
  const id = state.amber.profileId;
  await first.must('browz_navigate', { id, url: `${SHOP}/orders` });
  const refused = await second.call('browz_session_open', { task: 'a second agent', mode: 'persistent', identity: identityOf('amber'), headless: true });
  assert.ok(!refused.ok && /already in open session/.test(refused.text), refused.text);
  assert.match((await first.must('browz_snapshot', { id, mode: 'full' })).text, /Signed in as amber/);
  await first.close(); await second.close();
  assert.equal(node('agent.mjs', 'amber').code, 0);
  assert.equal(packedBy(await shopLog(), 'amber').length, 4);
  assert.equal(node('session.mjs', 'close', 'amber').code, 0);
  step('a second session for the same account is refused; the first is still signed in and packs all 4');

  // What a key for one profile sees of your proxies when you leave the scopes out. The README says it for both versions.
  const { version, close } = await connect();
  await close();
  const number = (v) => v.split('.').reduce((n, part) => n * 1000 + Number(part), 0);
  const ownOnly = number(version) >= number('0.1.14');
  const wider = await api.agentKeys.create({ name: 'two-agents-test', profiles: [state.amber.profileId], days: 1 });
  try {
    const agent = new Browz({ ...(await localCredentials()), token: wider.token });
    const listed = await agent.proxies.list();
    assert.ok(PROXIES.every(({ pass }) => !JSON.stringify(listed).includes(pass)), 'a proxy password was listed');
    if (ownOnly) {
      assert.deepEqual(listed.map((p) => p.name), ['two-agents-north']);
      assert.ok(!/north-user|south/.test(JSON.stringify(listed)), JSON.stringify(listed));
    } else assert.ok(listed.some((p) => p.user === 'south-user'));
  } finally { await api.agentKeys.revoke(wider.agent.id); }
  step(ownOnly
    ? `Browz ${version}: a key with the default scopes, for one profile, lists that profile's proxy only, without its username`
    : `limit of Browz ${version}, gone in 0.1.14: a key with the default scopes, for one profile, still lists every proxy with its host and username`);

  const agent = await connect(keyFile('amber')); // connected before the key is revoked
  assert.equal(node('setup.mjs', 'revoke').code, 0);
  const after = await agent.call('browz_snapshot', { id: state.amber.profileId });
  assert.ok(!after.ok, after.text);
  await agent.close();
  step('keys revoked');
  console.log('PASSED');
} finally {
  if (existsSync(STATE_FILE)) node('setup.mjs', 'revoke');
  shop.kill();
}
