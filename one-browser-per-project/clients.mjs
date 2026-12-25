// The config files of add-browser.mjs, read by the real clients:   npm install && npm run test:clients
//
//   node clients.mjs [claude] [codex] [opencode]      # default: those that are installed
//
// Each client starts in two made-up projects at once and opens the page it is told to. A small server on 127.0.0.1 stands in for the
// model, so no model, key or account is used; the clients get throwaway settings folders. Everything else is real: the client,
// its config file, Playwright MCP and installed Chrome (headless). The site decides who was signed in, not the client.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { addBrowser, folderOf } from './add-browser.mjs';
import { pause, startBrowser } from './browser.mjs';
import { startSite } from './demo-site.mjs';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'per-project-')));
const dir = (...parts) => { const made = path.join(root, ...parts); mkdirSync(made, { recursive: true }); return made; };

// ---- The stand-in for the model. Each run has its own address, /<run>/v1, and one step: open the page. ----
const runs = new Map();
const reply = {
  // Claude Code
  messages(res, { call, text }) {
    const send = (e) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    const block = call ? { type: 'tool_use', id: 'toolu_1', name: 'mcp__browser__browser_navigate', input: {} } : { type: 'text', text: '' };
    send({ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'scripted', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
    send({ type: 'content_block_start', index: 0, content_block: block });
    send({ type: 'content_block_delta', index: 0, delta: call ? { type: 'input_json_delta', partial_json: JSON.stringify(call) } : { type: 'text_delta', text } });
    send({ type: 'content_block_stop', index: 0 });
    send({ type: 'message_delta', delta: { stop_reason: call ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } });
    send({ type: 'message_stop' });
  },
  // Codex
  responses(res, { call, text }) {
    const send = (e) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    const item = call
      ? { type: 'function_call', id: 'fc_1', call_id: 'call_1', namespace: 'mcp__browser', name: 'browser_navigate', arguments: JSON.stringify(call) }
      : { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] };
    send({ type: 'response.created', response: { id: 'resp_1' } });
    send({ type: 'response.output_item.done', output_index: 0, item });
    send({ type: 'response.completed', response: { id: 'resp_1', usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } } });
  },
  // OpenCode: it offers MCP tools through one tool, "execute", unless that is turned off
  completions(res, { call, text }, tools) {
    const direct = tools.includes('browser_browser_navigate');
    const fn = direct ? { name: 'browser_browser_navigate', arguments: JSON.stringify(call) }
      : { name: 'execute', arguments: JSON.stringify({ code: `return await tools.browser.browser_navigate(${JSON.stringify(call)})` }) };
    const chunk = (choice) => res.write(`data: ${JSON.stringify({ id: 'chat', object: 'chat.completion.chunk', created: 0, model: 'scripted', choices: [{ index: 0, ...choice }] })}\n\n`);
    chunk({ delta: call ? { role: 'assistant', tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: fn }] } : { role: 'assistant', content: text } });
    chunk({ delta: {}, finish_reason: call ? 'tool_calls' : 'stop' });
    res.write('data: [DONE]\n\n');
  },
};
const model = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const [, id, , ...rest] = new URL(req.url, 'http://x').pathname.split('/');
  const run = runs.get(id);
  const kind = rest.at(-1);
  if (req.method !== 'POST' || !run || !reply[kind]) return res.writeHead(404, { 'content-type': 'application/json' }).end('{}');
  const { tools = [], messages, input } = JSON.parse(body);
  const names = tools.flatMap((t) => [t.function?.name ?? t.name, ...(t.tools ?? []).map((n) => `${t.name}__${n.name}`)]).filter(Boolean);
  const results = (input ?? messages).flatMap((m) => (m.type === 'function_call_output' || m.role === 'tool' ? [m] : Array.isArray(m.content) ? m.content.filter((c) => c.type === 'tool_result') : []));
  let step = { text: 'A title' }; // a request without tools only names the conversation
  if (tools.length) {
    run.tools = names;
    if (!results.length) step = names.some((n) => /browser_navigate|^execute$/.test(n)) ? { call: { url: run.url } } : { text: 'NO BROWSER TOOL' };
    else {
      const text = JSON.stringify(results);
      run.saw = /Signed in as (\w+)/.exec(text)?.[1] ?? /Browser is already in use/.exec(text)?.[0] ?? `? ${text.slice(0, 300)}`;
      // Keep this browser open until the other run has had its answer too, so that both are open at the same time.
      for (let i = 0; i < 400 && run.group.some((r) => !r.saw && !r.ended); i++) await pause(100);
      step = { text: `The page says: ${run.saw}` };
    }
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  reply[kind](res, step, names);
  res.end();
});
await new Promise((resolve) => model.listen(0, '127.0.0.1', resolve));

// ---- The clients: how each starts one unattended run, with nothing but its project's own files. ----
const PROMPT = 'Open the page and tell me who is signed in.';
const clients = {
  claude: {
    version: ['claude', '--version'],
    // A person approves the project's .mcp.json once, in a dialog. An unattended run gets the same from these two options.
    start: (base) => ({ command: 'claude', args: ['-p', PROMPT, '--model', 'scripted', '--allowedTools', 'mcp__browser', '--settings', '{"enableAllProjectMcpServers":true}'],
      env: { ANTHROPIC_BASE_URL: base, ANTHROPIC_API_KEY: 'none', CLAUDE_CODE_OAUTH_TOKEN: undefined, ANTHROPIC_AUTH_TOKEN: undefined, ENABLE_TOOL_SEARCH: 'false', CLAUDE_CODE_MCP_STARTUP_WAIT_MS: '60000', CLAUDE_CONFIG_DIR: dir('settings', 'claude'), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' } }),
  },
  codex: {
    version: ['codex', '--version'],
    // codex exec cannot ask, and cancels the call without this line. Leave it out when you sit at the screen.
    prepare: (project) => appendFileSync(path.join(project, '.codex', 'config.toml'), 'default_tools_approval_mode = "approve"\n'),
    start(base, project, id) {
      const home = dir('settings', `codex-${id}`);
      writeFileSync(path.join(home, 'config.toml'), `model = "scripted"\nmodel_provider = "scripted"\n[model_providers.scripted]\nname = "scripted"\nbase_url = "${base}/v1"\nwire_api = "responses"\n[features]\nplugins = false\n[projects.${JSON.stringify(project)}]\ntrust_level = "trusted"\n`);
      return { command: 'codex', args: ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', PROMPT], env: { CODEX_HOME: home } };
    },
  },
  opencode: {
    version: ['opencode', '--version'],
    env: (project) => Object.fromEntries(['CONFIG', 'DATA', 'STATE', 'CACHE'].map((kind) => [`XDG_${kind}_HOME`, dir('settings', `opencode-${path.basename(project)}`, kind.toLowerCase())])),
    // OpenCode 2 gives a new server two seconds before the first turn starts without it. Once it has connected in this project,
    // its tools are remembered. "mcp list" starts OpenCode's background service, which is stopped again here.
    async prepare(project) {
      const run = (...args) => spawnSync('opencode', args, { cwd: project, env: { ...process.env, ...this.env(project) }, encoding: 'utf8', shell: process.platform === 'win32' }).stdout;
      let list = '';
      for (let i = 0; i < 60 && !/browser\s+connected/.test(list); i++) { list = run('mcp', 'list'); await pause(1000); }
      run('service', 'stop');
      if (!/browser\s+connected/.test(list)) throw new Error(`OpenCode did not connect: ${list}`);
    },
    start(base, project) {
      const env = { ...this.env(project), OPENCODE_CONFIG_CONTENT: JSON.stringify({ provider: { scripted: { npm: '@ai-sdk/openai-compatible', options: { baseURL: `${base}/v1`, apiKey: 'none' }, models: { scripted: { tool_call: true } } } } }) };
      return { command: 'opencode', args: ['run', '--model', 'scripted/scripted', PROMPT], env };
    },
  },
};
let count = 0;
async function together(client, jobs) {
  const group = jobs.map(({ url }) => ({ url }));
  await Promise.all(group.map(async (run, i) => {
    const id = `run${++count}`;
    run.group = group;
    runs.set(id, run);
    const { command, args, env } = clients[client].start(`http://127.0.0.1:${model.address().port}/${id}`, jobs[i].project, id);
    const child = spawn(command, args, { cwd: jobs[i].project, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
    let out = '';
    child.stdout.on('data', (c) => { out += c; }); child.stderr.on('data', (c) => { out += c; });
    const timer = setTimeout(() => child.kill(), 150_000);
    run.code = await new Promise((resolve) => child.on('error', () => resolve(-1)).on('close', resolve));
    clearTimeout(timer);
    run.ended = true;
    run.out = out.trim();
  }));
  await pause(2000);
  return group;
}

// ---- The test ----
let failed = 0;
const row = (what, got, want, run) => {
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${got}${ok ? '' : ` (expected ${want})\n     exit ${run?.code}; ${run?.out?.slice(-600)}\n     tools: ${run?.tools?.slice(0, 60)}`}`);
};
const asked = process.argv.slice(2);
const chosen = Object.keys(clients).filter((c) => !asked.length || asked.includes(c));
const site = await startSite();
try {
  for (const client of chosen) {
    const found = spawnSync(clients[client].version[0], clients[client].version.slice(1), { encoding: 'utf8', shell: process.platform === 'win32' });
    if (found.status !== 0) { console.log(`\n${client}: not installed, skipped`); if (asked.length) failed++; continue; }
    console.log(`\n${client} (${found.stdout.trim()})`);
    const projects = {};
    for (const [name, account] of [['acme', 'amber'], ['bolt', 'birch']]) {
      const folder = folderOf(name, path.join(root, `browsers-${client}`));
      const project = projects[name] = dir(client, name);
      addBrowser(project, folder, { write: true, only: [client], headless: true });
      await clients[client].prepare?.(project);
      // Your side, once: sign in to this project's browser.
      const you = await startBrowser(project, ['--user-data-dir', folder]);
      await you.signIn(`http://127.0.0.1:${site.port}/`, account);
      await you.close();
    }
    await pause(2000);
    const page = (tag) => `http://127.0.0.1:${site.port}/?${client}-${tag}`;
    const [acme, bolt] = await together(client, [{ project: projects.acme, url: page('acme') }, { project: projects.bolt, url: page('bolt') }]);
    const seen = (tag) => [...new Set(site.log.filter((l) => l.url.endsWith(`${client}-${tag}`)).map((l) => l.account))].join('+') || 'no request';
    row('two projects at once, the site saw from acme', seen('acme'), 'amber', acme);
    row('two projects at once, the site saw from bolt', seen('bolt'), 'birch', bolt);
    const tasks = await together(client, [{ project: projects.acme, url: page('task1') }, { project: projects.acme, url: page('task2') }]);
    row('two tasks in one project', tasks.map((t) => t.saw ?? 'no answer').sort().join(' and '), 'Browser is already in use and amber', tasks.find((t) => t.saw !== 'amber'));
  }
} catch (e) {
  failed++;
  console.log(`FAIL ${e.stack}`);
} finally {
  site.close();
  model.close();
  model.closeAllConnections();
  await pause(1500);
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
console.log(failed ? `\n${failed} FAILED` : '\nAll as described.');
process.exit(failed ? 1 : 0);
