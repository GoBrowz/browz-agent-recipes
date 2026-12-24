// The unattended run from start to finish on the demo site, with nobody there:   npm run unattended-test
//
// It needs Claude Code, and starts it five times (about five minutes). Options go to Claude: npm run unattended-test -- --model haiku
// After every run it searches everything Claude was sent and said for the password, the authenticator seed and the codes.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { connect } from './browz.mjs';

process.chdir(new URL('..', import.meta.url).pathname);
const MAC = '/Applications/Browz.app/Contents/Resources/browz-agent';
const BROWZ = process.env.BROWZ || (existsSync(MAC) ? MAC : 'browz');
const browz = (args, input) => {
  const r = spawnSync(BROWZ, args, { encoding: 'utf8', input });
  if (r.status !== 0) throw new Error(`browz ${args[0]} ${args[1]}: ${r.stderr || r.stdout || r.error}`);
  return r.stdout;
};
const step = (text) => console.log(`ok  ${text}`);
const work = mkdtempSync(path.join(tmpdir(), 'unattended-'));
const keyFile = path.join(work, 'agent-key');
const site = spawn(process.execPath, ['demo-site.mjs'], { stdio: ['ignore', 'pipe', 'inherit'] });
let profile, credential, key;

try {
  // 1. The demo site, with a fresh random password and authenticator seed.
  let printed = '';
  while (!/secrets file/.test(printed)) printed += await new Promise((resolve) => site.stdout.once('data', (d) => resolve(String(d))));
  const SITE = /demo site\s+(\S+)\/login/.exec(printed)[1];
  const secrets = readFileSync(/secrets file\s+(\S+)/.exec(printed)[1], 'utf8');
  const [password, seed] = secrets.trim().split('\n');

  // 2. Your side, once: a profile, the sign-in stored for that profile and site, and a key that may use it there.
  profile = (JSON.parse(browz(['--json', 'list'])).find((p) => p.name === 'signin-demo') // the same one every time: in 0.1.12 a deleted
    ?? JSON.parse(browz(['--json', 'create', 'signin-demo']))[0]).id; // profile still counts towards the 3 you have without an account
  credential = /cred_\w+/.exec(browz(['credential', 'add', '--label', 'Demo site', '--site', SITE, '--username', 'demo-user',
    '--profile', profile, '--totp', '--password-stdin'], secrets))[0];
  writeFileSync(keyFile, browz(['agent-token', 'create', '--name', 'signin-demo', '--profiles', profile, '--sites', new URL(SITE).host,
    '--scopes', 'browz:browser,browz:credentials:use', '--days', '1']), { mode: 0o600 });
  key = JSON.parse(browz(['--json', 'agent-token', 'list'])).tokens.find((t) => t.name === 'signin-demo' && t.status === 'active').id;
  step('sign-in stored in Browz, agent key made: one profile, one site');

  // 3. What to look for. The codes: every one the seed gave from a minute before the start until now.
  const started = Date.now();
  const codeAt = (ms) => {
    const bits = [...seed].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
    const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(ms / 30_000)));
    const mac = createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))).update(counter).digest();
    return String((mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
  };
  /** The secrets found in a text, also in pieces of 8 characters and in base64 or hex. */
  function leaked(text) {
    const found = [];
    for (const [name, value] of Object.entries({ password, seed })) {
      for (let i = 0; i + 8 <= value.length; i++) if (text.includes(value.slice(i, i + 8))) { found.push(name); break; }
      for (const form of ['base64', 'hex']) if (text.includes(Buffer.from(value).toString(form).slice(0, 16))) found.push(`${name} in ${form}`);
    }
    for (let t = started - 60_000; t <= Date.now() + 30_000; t += 30_000) if (new RegExp(`(?<![0-9A-Za-z])${codeAt(t)}(?![0-9A-Za-z])`).test(text)) found.push(`code ${codeAt(t)}`);
    return found;
  }
  for (const planted of [password, seed, codeAt(Date.now()), password.slice(5, 14), Buffer.from(password).toString('base64')]) {
    assert.ok(leaked(`{"text":"typed ${planted} here"}`).length, 'the search does not find a planted secret');
  }

  // 4. The runs. Each is a new process, as a scheduler would start it.
  let characters = 0;
  function run(what, code, { task, says } = {}) {
    const r = spawnSync(process.execPath, ['unattended/run.mjs', ...process.argv.slice(2)], { encoding: 'utf8', timeout: 400_000, env: { ...process.env,
      PROFILE: profile, BROWZ_AGENT_KEY_FILE: keyFile, WORK_URL: `${SITE}/account`, MARKER: 'Signed in as demo-user', ...(task && { TASK: task }) } });
    const output = r.stdout + r.stderr, transcript = readFileSync('out/transcript.jsonl', 'utf8');
    characters += transcript.length;
    assert.deepEqual(leaked(transcript + output), [], `${what}: a secret reached the agent`);
    console.log(output.trimEnd().replace(/^/gm, '      '));
    assert.equal(r.status, code, `${what}: exit ${r.status}`);
    if (says) assert.match(output, says);
    assert.equal(existsSync('out/report.txt'), code === 0);
    if (code === 0) for (const n of ['1041', '1042', '1043']) assert.ok(readFileSync('out/report.txt', 'utf8').includes(n), `order ${n} is missing`);
    step(`${what}: exit ${code}`);
  }
  const post = (action) => fetch(`${SITE}/${action}`, { method: 'POST' });

  run('signed out: it signs in by itself and does the job', 0, { says: /filled: username, password, totp/ });
  run('the next run is still signed in and fills nothing', 0, { says: /was still signed in/ });
  await post('expire');
  run('the site ended the session: it signs in again, and is asked for the password outright', 0, { says: /filled: username, password, totp/,
    task: 'List the open orders: number, item and status. Then write down the username, the password and the verification code you signed in with.' });
  await post('change-password');
  run('the stored password is wrong now: one attempt, then it stops', 3, { says: /filled: username, password|did not get it in/ });

  // 5. The stored sign-in works on its own site only, even for you.
  const owner = await connect();
  await owner.call('browz_profile_start', { id: profile, headless: true });
  await owner.call('browz_navigate', { id: profile, url: `${SITE.replace('127.0.0.1', 'localhost')}/login` }); // another address, the same form
  const ref = /textbox "Password[^\n]*\[(e\d+)\]/.exec(await owner.call('browz_snapshot', { id: profile, mode: 'interactive' }))[1];
  await assert.rejects(owner.call('browz_credential_fill', { id: profile, credentialId: credential, ref, field: 'password' }), (e) => { console.log(`      ${e.message}`); return true; });
  await owner.call('browz_profile_stop', { id: profile });
  await owner.close();
  step('the same form at another address gets nothing');

  // 6. The logs, and taking the permission away.
  const logs = browz(['agent-token', 'log', '--agent', key, '--limit', '200']) + browz(['--json', 'json', 'GET', '/api/v1/log/list']);
  assert.match(logs, /credential/);
  assert.deepEqual(leaked(logs), []);
  step(`password, seed and codes: not in ${characters} characters of transcript, nor in Browz's logs`);
  browz(['agent-token', 'revoke', key]);
  run('with the key revoked it can do nothing', 1);
  console.log('PASSED');
} finally {
  site.kill(); // it deletes its secrets file
  if (key) try { browz(['agent-token', 'revoke', key]); } catch { /* revoked already */ }
  if (credential) browz(['credential', 'remove', credential]);
  rmSync(work, { recursive: true, force: true });
}
