// Your side, once: proxies, profiles, sign-ins and keys. The agents never run this. Running it again is safe.
//
//   node setup.mjs            # test the proxies, add them to Browz, sign both accounts in, make a key for each agent
//   node setup.mjs proxies    # only test the proxies: do this first with real ones
//   node setup.mjs revoke     # the agents' keys stop working at once
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { Browz, localCredentials } from '@browz/sdk';
import { connect, read, server } from './browz.mjs';
import { ACCOUNTS, PASSWORD, PROXIES, SHOP, STATE_DIR, STATE_FILE, identityOf, keyFile, mcpFile, readState } from './config.mjs';
import { closeSession } from './session.mjs';

const api = new Browz(await localCredentials()); // you, the owner of this Browz

async function testProxies() {
  const exits = [];
  for (const { name, ...proxy } of PROXIES) {
    const result = await api.proxies.check(proxy);
    if (!result.reachable || !result.exitIp) throw new Error(`proxy ${name} does not work: ${Object.values(result.errors ?? {}).join('; ') || 'no answer'}`);
    console.log(`proxy ${name}: works, exit address ${result.exitIp} (${result.geo?.city ?? 'place unknown'})`);
    exits.push(result.exitIp);
  }
  if (new Set(exits).size < exits.length) console.log('Both leave from the same address. Right for the test proxies, wrong for two real ones.');
}

/** Real sites: sign in yourself instead, in the Browz window. This types into the made-up shop only. */
async function signIn(owner, id, account) {
  await owner.must('browz_navigate', { id, url: `${SHOP}/orders` });
  const page = await read(owner, id);
  if (page.text.includes(`Signed in as ${account}`)) return;
  await owner.must('browz_act', { id, action: 'fill', ref: page.ref('textbox', 'Account'), text: account });
  await owner.must('browz_act', { id, action: 'fill', ref: page.ref('textbox', 'Password'), text: PASSWORD });
  await owner.must('browz_act', { id, action: 'click', ref: page.ref('button', 'Sign in') });
  await owner.must('browz_wait', { id, text: `Signed in as ${account}` });
  if (!(await read(owner, id)).text.includes(`Signed in as ${account}`)) throw new Error(`could not sign ${account} in`);
}

async function revoke() {
  if (!existsSync(STATE_FILE)) return;
  for (const { keyId } of Object.values(readState())) await api.agentKeys.revoke(keyId);
  rmSync(STATE_DIR, { recursive: true });
}

async function setup() {
  await testProxies();
  await revoke(); // never leave an older key working
  const saved = await api.proxies.list();
  const owner = await connect();
  const state = {};
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  for (const { name: account, proxy } of ACCOUNTS) {
    // 1. The proxy, in Browz's list. Its password is stored there and never shown to an agent.
    const name = `two-agents-${proxy}`;
    const { id: proxyId } = await api.proxies.create({ ...PROXIES.find((p) => p.name === proxy), name, id: saved.find((p) => p.name === name)?.id });
    // 2. The profile, tied to that proxy, signed in.
    await closeSession(owner, account); // one left open by an earlier run
    const { profileId, sessionId } = JSON.parse(await owner.must('browz_session_open', {
      task: `Set up ${account}`, mode: 'persistent', identity: identityOf(account), proxy: { proxyId }, launch: false,
    }));
    await api.profiles.update(profileId, { proxyId }); // a profile keeps a copy of its proxy: this refreshes it after a change
    await owner.must('browz_session_resume', { sessionId, headless: true });
    await signIn(owner, profileId, account);
    await closeSession(owner, account);
    // 3. The agent's key: this one profile, and nothing but opening pages, reading them and clicking.
    const key = await api.agentKeys.create({ name: `two-agents-${account}`, profiles: [profileId], scopes: ['browz:browser'], days: 1 });
    writeFileSync(keyFile(account), key.token, { mode: 0o600 });
    writeFileSync(mcpFile(account), JSON.stringify({ mcpServers: { browz: server(keyFile(account)) } }, null, 2));
    state[account] = { profileId, keyId: key.agent.id };
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    console.log(`${account}: profile ${profileId}, proxy ${proxy}, signed in, key ${key.agent.id}`);
  }
  await owner.close();
}

const action = { undefined: setup, proxies: testProxies, revoke }[process.argv[2]];
if (!action) { console.error('node setup.mjs [proxies|revoke]'); process.exit(2); }
try { await action(); } catch (e) { console.error(`FAILED: ${e.message}`); process.exit(1); }
