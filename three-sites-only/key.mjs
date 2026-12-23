// Your side: the agent's key. The agent never runs this.
//
//   node key.mjs create   # a key for one profile and three sites, for one day
//   node key.mjs log      # what the agent did with it, refused calls included
//   node key.mjs revoke   # the key stops working at once
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { agentToken, connect } from './browz.mjs';
import { INFO_FILE, KEY_DIR, KEY_FILE, PROFILE_NAME, SITES } from './config.mjs';

const info = () => JSON.parse(readFileSync(INFO_FILE, 'utf8'));
const actions = {
  async create() {
    if (existsSync(INFO_FILE)) actions.revoke(); // never leave an older key working
    const { call, close } = await connect();
    const list = await call('browz_profile_list', {});
    let profile = list.ok && JSON.parse(list.text).find((p) => p.name === PROFILE_NAME);
    if (!profile) {
      const made = await call('browz_profile_create', { name: PROFILE_NAME });
      if (!made.ok) throw new Error(made.text);
      profile = JSON.parse(made.text);
    }
    await close();

    const options = ['--name', PROFILE_NAME, '--profiles', profile.id, '--sites', SITES.join(','), '--scopes', 'browz:browser', '--days', '1'];
    const { stdout: key, stderr } = agentToken('create', ...options); // the key is on stdout, its details on stderr
    const keyId = /la_\w+/.exec(stderr)[0];
    mkdirSync(KEY_DIR, { recursive: true, mode: 0o700 });
    writeFileSync(KEY_FILE, key, { mode: 0o600 });
    writeFileSync(INFO_FILE, JSON.stringify({ keyId, profileId: profile.id }));
    console.log(`browz agent-token create ${options.join(' ')}\nkey ${keyId} saved in ${KEY_FILE}`);
  },
  log() { console.log(agentToken('log', '--agent', info().keyId).stdout.trimEnd()); },
  revoke() {
    agentToken('revoke', info().keyId);
    console.log(`revoked ${info().keyId}`);
    rmSync(KEY_DIR, { recursive: true });
  },
};
const action = actions[process.argv[2]];
if (!action) { console.error('node key.mjs create | log | revoke'); process.exit(2); }
await action();
