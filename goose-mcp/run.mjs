// Runs browz.yaml with nobody at the keyboard and exits 1 when the browser work did not happen.
//
//   node run.mjs                      the sample task, with your Goose model
//   node run.mjs "your own task"
//
// `goose run` itself exits 0 when Browz is closed or did not start, so this reads the tool results instead.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const task = process.argv.slice(2).join(' ');
const goose = spawnSync('goose', ['run', '--recipe', 'browz.yaml', '--output-format', 'json', ...(task ? ['--params', `task=${task}`] : [])], {
  cwd: fileURLToPath(new URL('.', import.meta.url)),
  // Approve and smart_approve modes stop an unattended run at the first Browz call.
  env: { ...process.env, GOOSE_MODE: 'auto' },
  encoding: 'utf8',
  maxBuffer: 1 << 28,
  stdio: ['ignore', 'pipe', 'pipe'],
});
const fail = (why) => { console.error(`FAILED: ${why}`); process.exit(1); };
if (goose.error) fail(goose.error.message);
if (goose.status !== 0) fail(`goose exited ${goose.status}\n${goose.stderr.slice(-800)}`);

const { messages } = JSON.parse(goose.stdout.slice(goose.stdout.indexOf('\n{') + 1));
const parts = messages.flatMap((m) => m.content.map((c) => ({ role: m.role, ...c })));
const calls = new Map(parts.filter((p) => p.type === 'toolRequest').map((p) => [p.id, p.toolCall?.value?.name ?? '']));
console.log(parts.filter((p) => p.type === 'text' && p.role === 'assistant').map((p) => p.text).join('').trim());

if (![...calls.values()].some((name) => name.includes('browz_'))) fail('Goose made no Browz call. Did the extension start?');
for (const p of parts.filter((x) => x.type === 'toolResponse')) {
  const r = p.toolResult;
  if (r.status !== 'success' || r.value?.isError) {
    fail(`${calls.get(p.id)}: ${r.error ?? r.value?.content?.map((c) => c.text ?? '').join(' ')}`.slice(0, 500));
  }
}
