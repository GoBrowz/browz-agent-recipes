// One unattended run: Claude Code does the job, and signs in by itself if the session has ended.
//
//   PROFILE=<id> BROWZ_AGENT_KEY_FILE=<file> WORK_URL=<page> MARKER=<text> node unattended/run.mjs [--model haiku]
//
//   PROFILE               the Browz profile the job works in
//   BROWZ_AGENT_KEY_FILE  a file with the agent's key: this profile, this site, and permission to use stored sign-ins
//   WORK_URL              the page with the work
//   MARKER                text that page shows only when signed in; include the account's name
//   TASK                  what to do there (default: list the open orders)
//
// It opens and closes the browser itself, as you, and gives Claude six page tools and nothing else. Whether the job was done signed
// in is not left to Claude's wording: it looks for MARKER in the pages Claude received.
//
// Exit codes: 0 done, the answer is in out/report.txt. 3 not signed in: a person is needed, do not simply try again. 1 anything else.
// out/transcript.jsonl holds everything Claude was sent and said, good for checking and as private as the account.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { connect, server } from './browz.mjs';

const { PROFILE: id, BROWZ_AGENT_KEY_FILE: keyFile, WORK_URL, MARKER, TASK = 'List the open orders: number, item and status.' } = process.env;
if (!id || !keyFile || !WORK_URL || !MARKER) { console.error('Set PROFILE, BROWZ_AGENT_KEY_FILE, WORK_URL and MARKER (see README.md).'); process.exit(2); }
const MINUTES = 5;
const TOOLS = ['navigate', 'snapshot', 'act', 'wait', 'credential_list', 'credential_fill'].map((t) => `mcp__browz__browz_${t}`);

const out = (name) => new URL(`../out/${name}`, import.meta.url); // stored-sign-in/out, whatever folder the scheduler starts in
mkdirSync(out(''), { recursive: true });
rmSync(out('report.txt'), { force: true }); // never leave yesterday's answer lying there

const owner = await connect();
const lines = [], pages = [], fills = [], toolOf = new Map();
let result, stopped;
try {
  await owner.call('browz_profile_stop', { id }).catch(() => {}); // left open by a run that was killed
  await owner.call('browz_profile_start', { id, headless: true });

  const claude = spawn('claude', ['-p', `Browz profile id: ${id}\nPage: ${WORK_URL}\nMarker for being signed in: ${MARKER}\nTask: ${TASK}`,
    '--append-system-prompt', readFileSync(new URL('rules.md', import.meta.url), 'utf8'),
    '--mcp-config', JSON.stringify({ mcpServers: { browz: server(keyFile) } }), '--strict-mcp-config', // a file name, not the key
    '--tools', '', '--allowedTools', TOOLS.join(','), '--output-format', 'stream-json', '--verbose', ...process.argv.slice(2)],
  { stdio: ['ignore', 'pipe', 'inherit'] });
  const failed = new Promise((resolve) => claude.on('error', (e) => { stopped = `could not start claude: ${e.message}`; resolve(); }));
  const stop = (why) => { stopped ??= why; claude.kill('SIGTERM'); };
  const timer = setTimeout(() => stop(`no result after ${MINUTES} minutes`), MINUTES * 60_000);
  const reading = (async () => {
    for await (const line of createInterface({ input: claude.stdout })) {
      lines.push(line);
      const event = JSON.parse(line);
      if (event.type === 'result') result = event;
      for (const block of Array.isArray(event.message?.content) ? event.message.content : []) {
        if (block.type === 'tool_use') {
          toolOf.set(block.id, block);
          // One attempt, whatever the model thinks: a second wrong password can lock the account.
          if (block.input?.field === 'password' && fills.includes('password')) stop('it was about to try the password a second time');
        } else if (block.type === 'tool_result' && !block.is_error) {
          const { name, input } = toolOf.get(block.tool_use_id) ?? {};
          if (name === 'mcp__browz__browz_snapshot') pages.push(JSON.stringify(block.content));
          if (name === 'mcp__browz__browz_credential_fill') fills.push(input.field);
        }
      }
    }
  })();
  await Promise.race([reading, failed]);
  clearTimeout(timer);
} catch (e) { stopped ??= e.message; } finally {
  await owner.call('browz_profile_stop', { id }).catch((e) => console.error(e.message)); // the sign-in is kept
  await owner.close();
  writeFileSync(out('transcript.jsonl'), `${lines.join('\n')}\n`, { mode: 0o600 });
}

const signedIn = pages.at(-1)?.includes(JSON.stringify(MARKER).slice(1, -1));
const how = fills.length ? `signed in by itself (Browz filled: ${fills.join(', ')})` : 'was still signed in';
if (signedIn && result && !result.is_error && !stopped) {
  writeFileSync(out('report.txt'), `${result.result}\n`);
  console.log(`${result.result}\n\nOK: ${how}`);
} else if (pages.length && !signedIn) {
  console.error(`STOPPED: not signed in${fills.length ? ' (the stored sign-in did not get it in)' : ''}. Nothing was saved. A person is needed.`);
  console.error(`Claude: ${stopped ?? result?.result ?? 'no answer'}`);
  process.exitCode = 3;
} else {
  console.error(`FAILED: ${stopped ?? result?.result ?? 'Claude Code gave no answer'}`);
  process.exitCode = 1;
}
