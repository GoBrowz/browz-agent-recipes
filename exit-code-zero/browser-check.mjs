#!/usr/bin/env node
// Fails an unattended agent run when its browser work did not happen. Any client that starts MCP servers itself, any stdio MCP server.
//
// 1. In the client's MCP config, put this in front of the browser server's own command:
//      node /path/browser-check.mjs server /path/run.log -- npx -y @playwright/mcp@latest --headless
//    It passes everything through unchanged and writes down which tool calls came back, and what they said.
//
// 2. In the cron job or CI step, put this in front of the agent's own command:
//      node /path/browser-check.mjs run /path/run.log --saw 'Example Domain' -- claude -p "..."
//    It exits 0 only when the agent did, and one successful tool result contained every --saw text.
//    --saw is a regular expression, may be repeated, and should be something only the finished page shows.
//    --tool narrows it to tools whose name matches; --keep keeps the log, which holds the text of the pages.
//
// Exit codes: the agent's own when that is not 0; 1 when the browser work is not proven; 2 for a wrong command line.
import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { constants } from 'node:os';
import path from 'node:path';

const usage = (why) => { console.error(`browser-check: ${why}. The two commands are at the top of ${process.argv[1]}`); process.exit(2); };
const [mode, log, ...rest] = process.argv.slice(2);
const split = rest.indexOf('--');
const [command, ...args] = split < 0 ? [] : rest.slice(split + 1);
if (!['server', 'run'].includes(mode) || !command) usage('use "server LOG -- COMMAND" or "run LOG --saw TEXT -- COMMAND"');
if (!path.isAbsolute(log)) usage('the log needs a full path, because the client may start the server in another folder');

const start = (stdio) => {
  const child = spawn(command, args, { stdio, shell: process.platform === 'win32' });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal));
  return child;
};
const codeOf = (code, signal) => code ?? 128 + (constants.signals[signal] ?? 0);

if (mode === 'server') {
  const note = (entry) => appendFileSync(log, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
  const child = start(['pipe', 'pipe', 'inherit']);
  const asked = new Map(); // request id -> tool name, or '' for the list of tools
  // Reads complete lines from a stream and leaves the bytes themselves alone.
  const eachMessage = (stream, use) => {
    let rest = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop();
      for (const line of lines) { try { use(JSON.parse(line)); } catch { /* not a message */ } }
    });
  };
  eachMessage(process.stdin, (m) => {
    if (m.method === 'tools/call') asked.set(m.id, m.params?.name);
    if (m.method === 'tools/list') asked.set(m.id, '');
  });
  eachMessage(child.stdout, (m) => {
    if (!asked.has(m.id) || m.method) return;
    const tool = asked.get(m.id);
    asked.delete(m.id);
    if (!tool) return note({ ready: !m.error });
    const text = (m.result?.content ?? []).map((c) => c.text ?? '').join('\n') + (m.error?.message ?? '');
    note({ tool, ok: !m.error && !m.result?.isError, text });
  });
  process.stdin.pipe(child.stdin);
  child.stdout.pipe(process.stdout);
  child.stdin.on('error', () => {});
  child.on('error', (e) => { note({ problem: `the server did not start: ${e.message}` }); process.exit(1); });
  child.on('close', (code, signal) => process.exit(codeOf(code, signal)));
} else {
  const options = rest.slice(0, split);
  const saw = [];
  let tool = /./, keep = false;
  while (options.length) {
    const name = options.shift();
    if (name === '--keep') keep = true;
    else if (name === '--saw' && options.length) saw.push(new RegExp(options.shift()));
    else if (name === '--tool' && options.length) tool = new RegExp(options.shift());
    else usage(`unknown option ${name}`);
  }
  if (!saw.length) usage('--saw is needed: a text that only the finished page shows');
  // An empty file now, so that nothing from an earlier run can count, and a folder we cannot write to stops the job.
  rmSync(log, { force: true });
  writeFileSync(log, '', { mode: 0o600 });
  const child = start(['ignore', 'inherit', 'inherit']);
  child.on('error', (e) => { console.error(`browser-check: ${e.message}`); process.exit(1); });
  child.on('close', (code, signal) => {
    const entries = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
    if (!keep) rmSync(log, { force: true });
    const calls = entries.filter((e) => e.tool && tool.test(e.tool));
    const good = calls.filter((e) => e.ok);
    const missing = saw.filter((text) => !good.some((e) => text.test(e.text)));
    const bad = calls.find((e) => !e.ok);
    const why = !missing.length ? ''
      : !calls.length ? entries.find((e) => e.problem)?.problem ?? (entries.some((e) => e.ready)
        ? 'the server was ready, but no browser call reached it: the client refused it, or the model did not try'
        : 'no browser call, and the server never got as far as listing its tools: not started, or too late')
      : `${good.length} of ${calls.length} browser calls worked, and none showed ${missing.join(' or ')}${bad ? `. First error, from ${bad.tool}: ${bad.text.replace(/\s+/g, ' ').trim().slice(0, 300)}` : ''}`;
    const own = codeOf(code, signal);
    if (why) console.error(`browser-check: FAILED (the agent itself ended with exit code ${own}): ${why}`);
    process.exit(own || (why ? 1 : 0));
  });
}
