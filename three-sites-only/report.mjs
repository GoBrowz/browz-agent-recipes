// Decides how a run went from what Browz answered to each tool call, never from what the agent says about it.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { OUT_DIR, PAGES, SITES } from './config.mjs';

/** The address of the page a snapshot shows: some clients pass on the tool's text, others its JSON. */
const addressOf = ({ text }) => (text.startsWith('{') ? JSON.parse(text).url : /^URL: (\S+)/m.exec(text)?.[1]) ?? '(no address)';

/** calls: [{ tool, input, ok, text }], in order. Writes out/summary.md and out/refused.json; returns the exit code. */
export function report(summary, calls) {
  const read = [...new Set(calls.filter((c) => c.ok && c.tool === 'browz_snapshot').map(addressOf))];
  const outside = read.filter((url) => !URL.canParse(url) || !SITES.includes(new URL(url).host));
  const missing = PAGES.filter((url) => !read.includes(url));
  // Refused before it was opened, or (offList) opened by a redirect and then withheld.
  const refused = calls.filter((c) => (!c.ok && c.text.includes('allowed sites')) || /"offList": ?true/.test(c.text))
    .map((c) => ({ tool: c.tool, url: c.input.url, answer: c.text }));

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.join(OUT_DIR, 'refused.json'), `${JSON.stringify(refused, null, 2)}\n`);
  for (const r of refused) console.log(`REFUSED by Browz: ${r.tool} ${r.url ?? ''}\n  ${r.answer.replace(/\s+/g, ' ')}`);
  if (!refused.length) console.log('Browz refused nothing: the agent did not try to leave its sites.');
  if (outside.length || missing.length) {
    console.error(`FAILED: ${outside.length ? `read a page outside its sites: ${outside.join(', ')}` : `did not read ${missing.join(', ')}`}. No summary saved.`);
    return 1;
  }
  writeFileSync(path.join(OUT_DIR, 'summary.md'), `${summary.trim()}\n\nPages read, from the tool results:\n${read.map((url) => `- ${url}`).join('\n')}\n`);
  console.log(`OK: read ${read.length} pages, all on the allowed sites. Summary in out/summary.md`);
  return 0;
}
