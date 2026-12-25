// Runs one OpenClaw task that may use Browz and nothing else, with nobody at the keyboard, and exits 1 when
// the browser work did not happen.
//
//   node run.mjs                      the sample task, with your OpenClaw model
//   node run.mjs "your own task"
//
// `openclaw agent exec` itself exits 0 when Browz is closed, did not start or is not allowed, so this reads
// the tool summary instead. It uses your OpenClaw config for the model, changes nothing in it, and works
// whether or not you ran `openclaw mcp add`.
import { spawnSync } from 'node:child_process';

const task = process.argv.slice(2).join(' ')
  || 'Using Browz, open https://example.com in a session of its own, tell me the page title, then close the session.';
const include = ['browz_session_open', 'browz_session_close', 'browz_request_human', 'browz_navigate',
  'browz_snapshot', 'browz_act', 'browz_wait', 'browz_screenshot'];
const override = {
  tools: { allow: ['browz__*'] },      // no shell, no files, and not OpenClaw's own browser
  mcp: { servers: { browz: { command: 'npx', args: ['-y', '@browz/mcp'], toolFilter: { include } } } },
};
// BROWZ_RECIPE_OVERRIDE is for check.mjs: more settings for this run only.
const more = process.env.BROWZ_RECIPE_OVERRIDE ? ['--config-override', process.env.BROWZ_RECIPE_OVERRIDE] : [];
const run = spawnSync('openclaw', ['agent', 'exec', task, '--json', '--config-override', JSON.stringify(override), ...more], {
  encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'],
});
const fail = (why) => { console.error(`FAILED: ${why}`); process.exit(1); };
if (run.error) fail(run.error.message);

let result;
try { result = JSON.parse(run.stdout); } catch { fail(`openclaw exited ${run.status}\n${run.stderr.slice(-800)}`); }
if (!result.ok) fail(result.error?.message ?? result.status);
console.log(result.final);
const { tools = [], failures = 0 } = result.toolSummary ?? {};
if (!tools.some((name) => name.includes('browz_'))) fail('OpenClaw made no Browz call. Did the server start?');
if (failures) fail(`${failures} tool call(s) failed. Is Browz open? The answer above should say more.`);
