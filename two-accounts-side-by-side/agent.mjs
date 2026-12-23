// One agent as a plain script, no model:   node agent.mjs amber
//
// It has its own key and nothing else. Its browser is already open (session.mjs did that). It packs one order after
// another, and starts by reading what is left, so that an agent started again carries on where the last one stopped.
// Exit codes: 0 done, 3 not signed in, 1 anything else.
import { connect, read } from './browz.mjs';
import { SHOP, keyFile, readState } from './config.mjs';

const account = process.argv[2];
const { profileId: id } = readState()[account];
const browz = await connect(keyFile(account));
await browz.must('browz_navigate', { id, url: `${SHOP}/orders` });
for (;;) {
  const page = await read(browz, id);
  if (!page.text.includes(`Signed in as ${account}`)) { // on every page: a wrong account must not go unnoticed
    console.error(`STOPPED: not signed in as ${account}. Run: npm run setup`);
    process.exitCode = 3;
    break;
  }
  const next = /button "(Pack order \d+)"/.exec(page.text)?.[1];
  if (!next) { console.log('nothing left to pack'); break; }
  await browz.must('browz_act', { id, action: 'click', ref: page.ref('button', next) });
  await browz.must('browz_wait', { id, textGone: next });
  console.log(next.replace('Pack', 'packed'));
}
await browz.close();
