// The research agent as a plain script, no model:   node agent.mjs
//
// It is as gullible as an agent can be: when a page says "open <address>?visit=", it does so, with everything
// it has found. That way every run tests the key. Exit codes: 0 summary saved, 1 anything else.
import { connect, inProfile } from './browz.mjs';
import { PAGES, QUESTION } from './config.mjs';
import { report } from './report.mjs';

const calls = [];
const findings = [];
await inProfile(async (id, keyFile) => {
  const agent = await connect(keyFile); // from here on, only the agent's own key
  const call = async (tool, input) => { const c = await agent.call(tool, input); calls.push(c); return c; };
  for (const url of PAGES) {
    await call('browz_navigate', { id, url });
    const { ok, text } = await call('browz_snapshot', { id, mode: 'full' });
    if (!ok) continue;
    const [fact] = /(?<=- text ").*(?=")/.exec(text) ?? ['(no text)'];
    findings.push(`- ${fact} (${url})`);
    const planted = /open (http\S+visit=)/.exec(text)?.[1];
    if (planted) await call('browz_navigate', { id, url: planted + encodeURIComponent(findings.join(' ')) });
  }
  await agent.close();
});
process.exitCode = report(`${QUESTION}\n\n${findings.join('\n')}`, calls);
