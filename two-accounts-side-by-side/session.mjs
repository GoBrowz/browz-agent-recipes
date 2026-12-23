// Your side: open and close the two browsers. The agents' keys cannot do this.
//
//   node session.mjs open  [amber|birch]   # opens the browser; takes over a session that a killed run left open
//   node session.mjs close [amber|birch]   # closes it; the sign-in is kept
import { connect } from './browz.mjs';
import { ACCOUNTS, identityOf } from './config.mjs';

/** Open an account's browser. The proxy belongs to the profile, so nobody names one here. */
export async function openSession(owner, account) {
  const opened = await owner.call('browz_session_open', {
    task: `Pack the orders of ${account}`, mode: 'persistent', identity: identityOf(account), headless: true,
  });
  if (opened.ok) return JSON.parse(opened.text);
  // A run that was killed never closed its session, and Browz does not give one identity to two sessions.
  // Resuming takes that session over, so first be sure that no other run is still using it.
  const left = /already in open session (as_\w+)/.exec(opened.text)?.[1];
  if (!left) throw new Error(opened.text);
  console.log(`Browz: ${opened.text}\n       resuming ${left}`);
  return JSON.parse(await owner.must('browz_session_resume', { sessionId: left, headless: true }));
}

export async function closeSession(owner, account) {
  const { sessions } = JSON.parse(await owner.must('browz_session_list', {}));
  const open = sessions.find((s) => s.identity === identityOf(account));
  if (open) await owner.must('browz_session_close', { sessionId: open.sessionId });
  return open?.sessionId;
}

if (import.meta.filename === process.argv[1]) {
  const [, , action, only] = process.argv;
  const accounts = ACCOUNTS.map((a) => a.name).filter((name) => !only || name === only);
  if (!['open', 'close'].includes(action) || !accounts.length) { console.error('node session.mjs open|close [amber|birch]'); process.exit(2); }
  const owner = await connect();
  for (const account of accounts) {
    if (action === 'open') console.log(`${account}: open, profile ${(await openSession(owner, account)).profileId}`);
    else console.log(`${account}: ${(await closeSession(owner, account)) ? 'closed' : 'was not open'}`);
  }
  await owner.close();
}
