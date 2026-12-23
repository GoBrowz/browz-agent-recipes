// Both agents at the same time, then the check of the shop's log.
//
//   node run.mjs                 # two plain scripts, no model
//   node run.mjs --claude        # two Claude Code sessions over MCP
//   node run.mjs --kill amber    # ends amber's agent after its second order, as a crash would
//   node run.mjs amber           # only amber: recovers it, and leaves the shop as it is
//
// Exit codes: 0 all as it should be, 1 anything else.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { connect } from './browz.mjs';
import { check, overlapped, shopLog } from './check.mjs';
import { ACCOUNTS, SHOP, SHOP_PORT, keyFile, mcpFile, readState } from './config.mjs';
import { closeSession, openSession } from './session.mjs';

const args = process.argv.slice(2);
const victim = args.includes('--kill') ? args.splice(args.indexOf('--kill'), 2)[1] : undefined;
const withClaude = args.includes('--claude');
const everyone = ACCOUNTS.map((a) => a.name);
const accounts = args.filter((a) => a !== '--claude');
if ([...accounts, ...(victim ? [victim] : [])].some((a) => !everyone.includes(a))) { console.error('node run.mjs [--claude] [--kill amber|birch] [amber|birch]'); process.exit(2); }
const alone = accounts.length > 0;
if (!alone) accounts.push(...everyone);
const state = readState();

/** One agent, as a program of its own. It gets its own key and its own profile id, and nothing about the other. */
function startAgent(account) {
  const rules = () => readFileSync(`${import.meta.dirname}/claude-code/rules.md`, 'utf8');
  const [command, ...rest] = withClaude
    ? ['claude', '-p', `Account: ${account}\nBrowz profile id: ${state[account].profileId}\nPage: ${SHOP}/orders\nPack every open order.`,
      '--append-system-prompt', rules(), '--mcp-config', mcpFile(account), '--strict-mcp-config', '--tools', '',
      '--allowedTools', ['navigate', 'snapshot', 'act', 'wait'].map((t) => `mcp__browz__browz_${t}`).join(',')]
    : [process.execPath, 'agent.mjs', account];
  // detached: a process group of its own, so that --kill ends the agent and its MCP server together
  const child = spawn(command, rest, { cwd: import.meta.dirname, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on('line', (line) => line && console.log(`[${account}] ${line}`));
  let running = true;
  const kill = () => { if (running) try { if (process.platform === 'win32') child.kill('SIGKILL'); else process.kill(-child.pid, 'SIGKILL'); } catch { /* it had ended */ } };
  const timer = setTimeout(() => { console.log(`[${account}] stopped after 5 minutes`); kill(); }, 300_000);
  const ended = new Promise((resolve) => {
    child.on('error', (e) => { console.log(`[${account}] could not start: ${e.message}`); resolve(1); });
    child.on('close', (code) => resolve(code ?? 1));
  }).finally(() => { running = false; clearTimeout(timer); });
  return { kill, ended };
}

/** Each agent's key against the other agent's open browser. Every call has to be refused. */
async function tryTheOther(account, other) {
  const agent = await connect(keyFile(account));
  const { profileId: id } = state[other];
  for (const [tool, input] of [['browz_navigate', { id, url: `${SHOP}/crossed` }], ['browz_snapshot', { id }], ['browz_profile_start', { id }], ['browz_proxy_list', {}]]) {
    const { ok, text } = await agent.call(tool, input);
    if (ok) throw new Error(`the key of ${account} was allowed: ${tool} on the profile of ${other}`);
    if (tool === 'browz_navigate') console.log(`the key of ${account} on the profile of ${other}: ${text}`);
  }
  await agent.close();
}

if (!alone) await fetch(`http://127.0.0.1:${SHOP_PORT}/reset`, { method: 'POST' }).catch(() => { console.error('The demo shop is not running: npm run shop'); process.exit(1); });
const owner = await connect();
const left = [];
let agents = {};
const killAll = () => Object.values(agents).forEach((agent) => agent.kill());
process.on('SIGINT', () => { killAll(); process.exit(1); }); // the sessions stay open; the next run resumes them
let failed = false;
try {
  for (const account of accounts) await openSession(owner, account);
  if (!alone) for (const [a, b] of [everyone, everyone.toReversed()]) await tryTheOther(a, b);

  agents = Object.fromEntries(accounts.map((account) => [account, startAgent(account)]));
  if (victim) {
    const over = agents[victim].ended.then(() => true);
    while ((await shopLog()).filter((r) => r.packed && r.account === victim).length < 2) {
      if (await Promise.race([over, new Promise((r) => setTimeout(r, 50))])) throw new Error(`${victim} ended before it could be killed`);
    }
    agents[victim].kill();
    left.push(victim);
    console.log(`[${victim}] KILLED. Its session is still open in Browz.`);
  }
  for (const account of accounts) if ((await agents[account].ended) !== 0 && account !== victim) { failed = true; console.log(`[${account}] FAILED`); }
} finally {
  killAll(); // only those still running, after an error
  for (const account of accounts) if (!left.includes(account)) await closeSession(owner, account);
  await owner.close();
}

const log = await shopLog();
const { problems, lines } = check(log, everyone.filter((a) => a !== victim && (accounts.includes(a) || !alone)));
console.log(`\nWhat the shop saw:\n${lines.join('\n')}`);
if (!alone && !overlapped(log)) problems.push('the two agents did not work at the same time');
for (const problem of problems) console.error(`PROBLEM: ${problem}`);
if (problems.length || failed) { console.error('FAILED'); process.exitCode = 1; } else {
  console.log(`OK: ${log.length} requests, each through its own account's proxy, no cookie shared.`);
  if (victim) console.log(`${victim} is not finished. Carry on with: node run.mjs ${withClaude ? '--claude ' : ''}${victim}`);
}
