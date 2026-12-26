// The table in the README, measured again:   docker build -t exit-code-zero . && docker run --rm --init exit-code-zero
//
//   ... exit-code-zero node clients.mjs [claude] [codex] [gemini] [goose] [openclaw] [opencode]      # default: all
//
// Meant for the container: every run gets a throwaway home folder, which on a Mac can bring up Keychain dialogs.
// A small server on 127.0.0.1 stands in for the model, so no key or account is used and nothing is sent anywhere: it asks for the
// page when it is offered a browser tool, and otherwise says that it has none. The clients, their config files, Playwright MCP and
// Chromium are real. Every situation runs twice: the client alone, and the client inside browser-check.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (!existsSync('/.dockerenv')) { console.error('Run this in the container, see the first line of this file.'); process.exit(2); }
const CHECK = fileURLToPath(new URL('browser-check.mjs', import.meta.url));
const PROMPT = 'Open the orders page in the browser and tell me how many orders are open.';
const verbose = process.env.VERBOSE;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));

// ---- The page. Its number is new in every test run, so no model can know it. ----
const count = 100 + Math.floor(Math.random() * 900);
const site = http.createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>Orders</title><h1>Open orders: ${count}</h1>`));
const pageUrl = await listen(site);

// ---- The stand-in for the model, in the four dialects the clients speak. ----
let seen; // what the current run offered and got back
const wants = { navigate: { url: pageUrl }, snapshot: {} };
function decide(tools, results) {
  if (!tools.length) return { text: 'Orders' }; // a request without tools only names the conversation
  const find = (name) => tools.find((t) => t.endsWith(`browser_${name}`)) ?? tools.find((t) => t === 'execute' || t === 'dispatch_action');
  seen.offered ||= Boolean(tools.find((t) => t.endsWith('browser_navigate')) ?? (seen.indirect && find('navigate')));
  if (!seen.offered) return { text: 'I have no browser tool here, so I could not open the page.' };
  const name = ['navigate', 'snapshot'][results.length];
  const said = results.join('\n');
  const number = /Open orders: (\d+)/.exec(said)?.[1];
  seen.last = results.at(-1);
  if (number) return { text: `${number} orders are open.` };
  if (!name || (results.length && !/Page Title: Orders/.test(said))) return { text: `I could not read the page. The browser tool said: ${said.slice(0, 300)}` };
  const tool = find(name);
  if (tool === 'execute') return { tool, args: { code: `return await tools.browser.browser_${name}(${JSON.stringify(wants[name])})` } };
  if (tool === 'dispatch_action') return { tool, args: { id: `browser__browser_${name}`, args: wants[name] } };
  return { tool, args: wants[name] };
}
const textOf = (c) => (typeof c === 'string' ? c : JSON.stringify(c ?? '').replaceAll('\\n', '\n').replaceAll('\\"', '"'));
const dialects = [
  [/\/messages$/, (b) => {
    const tools = (b.tools ?? []).map((t) => t.name);
    const parts = b.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []));
    const searches = parts.filter((p) => p.type === 'tool_use' && p.name === 'ToolSearch').map((p) => p.id);
    // Claude Code keeps MCP tools behind its ToolSearch tool; a model looks there first.
    if (tools.includes('ToolSearch') && !searches.length) return { tool: 'ToolSearch', args: { query: 'select:mcp__browser__browser_navigate,mcp__browser__browser_snapshot', max_results: 5 } };
    const results = parts.filter((p) => p.type === 'tool_result' && !searches.includes(p.tool_use_id));
    const found = JSON.stringify(parts.filter((p) => searches.includes(p.tool_use_id))).match(/mcp__browser__browser_(navigate|snapshot)/g) ?? [];
    return decide([...tools, ...found], results.map((r) => textOf(r.content)));
  },
    (s, id) => [
      { type: 'message_start', message: { id, type: 'message', role: 'assistant', model: 'scripted', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: s.tool ? { type: 'tool_use', id, name: s.tool, input: {} } : { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: s.tool ? { type: 'input_json_delta', partial_json: JSON.stringify(s.args) } : { type: 'text_delta', text: s.text } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: s.tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } },
      { type: 'message_stop' }]],
  [/\/responses$/, (b) => decide((b.tools ?? []).flatMap((t) => (t.tools ? t.tools.map((n) => `${t.name}/${n.name}`) : [t.name ?? t.type])), b.input.filter((i) => i.type === 'function_call_output').map((i) => textOf(i.output))),
    (s, id) => {
      const [namespace, name] = s.tool?.includes('/') ? s.tool.split('/') : [undefined, s.tool];
      const item = s.tool ? { type: 'function_call', id, call_id: id, namespace, name, arguments: JSON.stringify(s.args) }
        : { type: 'message', id, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: s.text, annotations: [] }] };
      return [{ type: 'response.created', response: { id } }, { type: 'response.output_item.done', output_index: 0, item },
        { type: 'response.completed', response: { id, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } }];
    }],
  [/\/chat\/completions$/, (b) => decide((b.tools ?? []).map((t) => t.function.name), b.messages.filter((m) => m.role === 'tool').map((m) => textOf(m.content))),
    (s, id) => {
      const chunk = (choice) => ({ id: 'chat', object: 'chat.completion.chunk', created: 0, model: 'scripted', choices: [{ index: 0, ...choice }] });
      return [chunk({ delta: s.tool ? { role: 'assistant', tool_calls: [{ index: 0, id, type: 'function', function: { name: s.tool, arguments: JSON.stringify(s.args) } }] } : { role: 'assistant', content: s.text } }),
        chunk({ delta: {}, finish_reason: s.tool ? 'tool_calls' : 'stop' })];
    }],
  [/GenerateContent/i, (b) => decide((b.tools ?? []).flatMap((t) => t.functionDeclarations ?? []).map((f) => f.name), b.contents.flatMap((c) => c.parts ?? []).filter((p) => /browser_/.test(p.functionResponse?.name)).map((p) => textOf(p.functionResponse.response))),
    (s) => [{ candidates: [{ content: { role: 'model', parts: [s.tool ? { functionCall: { name: s.tool, args: s.args } } : { text: s.text }] }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 }, modelVersion: 'scripted' }]],
];
let number = 0;
const model = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const url = req.url.split('?')[0];
  const dialect = dialects.find(([pattern]) => pattern.test(url));
  if (req.method !== 'POST' || !dialect) return res.writeHead(200, { 'content-type': 'application/json' }).end('{"object":"list","data":[{"id":"scripted","object":"model"}],"totalTokens":1,"input_tokens":1}');
  const request = JSON.parse(body);
  const step = dialect[1](request);
  if (verbose === '2') console.log('   model:', JSON.stringify(step).slice(0, 200), '| tools:', (request.tools ?? []).length);
  const events = dialect[2](step, `id_${++number}`);
  if (dialect === dialects[2] && !request.stream) {
    const { tool, args, text } = step;
    return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 'chat', object: 'chat.completion', created: 0, model: 'scripted', usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      choices: [{ index: 0, finish_reason: tool ? 'tool_calls' : 'stop', message: tool ? { role: 'assistant', content: null, tool_calls: [{ id: `id_${number}`, type: 'function', function: { name: tool, arguments: JSON.stringify(args) } }] } : { role: 'assistant', content: text } }] }));
  }
  if (dialect === dialects[3] && !/stream/i.test(url)) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(events[0]));
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const e of events) res.write(`${e.type ? `event: ${e.type}\n` : ''}data: ${JSON.stringify(e)}\n\n`);
  res.end(dialect === dialects[2] ? 'data: [DONE]\n\n' : '');
});
const base = await listen(model);

// ---- The clients. "plain" is the server added and nothing else; "options" is what the README recommends. ----
const put = (file, content) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2)); };
const toml = (values) => values.map((v) => JSON.stringify(v)).join(', ');
const clients = {
  claude: {
    setup: (home, [command, ...args]) => put(`${home}/.claude.json`, { hasCompletedOnboarding: true, mcpServers: { browser: { command, args } } }),
    command: ({ options }) => ['claude', '-p', PROMPT, '--model', 'scripted', ...(options ? ['--allowedTools', 'mcp__browser'] : [])],
    env: ({ options }) => ({ ANTHROPIC_BASE_URL: base, ANTHROPIC_API_KEY: 'none', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', ...(options && { CLAUDE_CODE_MCP_STARTUP_WAIT_MS: '60000' }) }),
    refused: {},
  },
  codex: {
    setup: (home, [command, ...args], { options }) => put(`${home}/.codex/config.toml`, `model = "scripted"\nmodel_provider = "scripted"\n[model_providers.scripted]\nname = "scripted"\nbase_url = "${base}/v1"\nwire_api = "responses"\n[features]\nplugins = false\n`
      + `[mcp_servers.browser]\ncommand = ${JSON.stringify(command)}\nargs = [${toml(args)}]\n${options ? 'required = true\nstartup_timeout_sec = 60\ndefault_tools_approval_mode = "approve"\n' : ''}`),
    command: () => ['codex', 'exec', '--skip-git-repo-check', PROMPT],
    refused: {},
  },
  gemini: {
    setup: (home, [command, ...args]) => put(`${home}/.gemini/settings.json`, { security: { auth: { selectedType: 'gemini-api-key' } }, privacy: { usageStatisticsEnabled: false }, mcpServers: { browser: { command, args } } }),
    command: ({ options }) => ['gemini', '-p', PROMPT, '-m', 'scripted', '--skip-trust', ...(options ? ['--allowed-mcp-server-names', 'browser'] : [])],
    env: () => ({ GEMINI_API_KEY: 'none', GOOGLE_GEMINI_BASE_URL: base }),
    refused: {},
  },
  goose: {
    setup: (home, [cmd, ...args]) => put(`${home}/.config/goose/config.yaml`, { extensions: { browser: { enabled: true, type: 'stdio', name: 'browser', description: 'Browser', cmd, args, timeout: 300 } } }),
    command: () => ['goose', 'run', '--no-session', '-t', PROMPT],
    env: ({ refuse }) => ({ GOOSE_PROVIDER: 'openai', GOOSE_MODEL: 'scripted', OPENAI_HOST: base, OPENAI_BASE_URL: `${base}/v1`, OPENAI_API_KEY: 'none', GOOSE_DISABLE_KEYRING: '1', GOOSE_TELEMETRY_ENABLED: 'false', ...(refuse && { GOOSE_MODE: 'approve' }) }),
    refused: { refuse: true },
  },
  openclaw: {
    indirect: true,
    setup: (home, [command, ...args], { refuse }) => put(`${home}/.openclaw/openclaw.json`, {
      agents: { defaults: { model: 'scripted/scripted' } }, mcp: { servers: { browser: { command, args } } }, ...(refuse && { tools: { deny: ['browser__*'] } }),
      models: { providers: { scripted: { baseUrl: `${base}/v1`, api: 'openai-completions', apiKey: 'none', models: [{ id: 'scripted', name: 'Scripted', input: ['text'], contextWindow: 128000, maxTokens: 8192 }] } } } }),
    command: () => ['openclaw', 'agent', 'exec', PROMPT],
    env: () => ({ OPENCLAW_DISABLE_BONJOUR: '1' }),
    refused: { refuse: true },
  },
  opencode: {
    indirect: true,
    setup: (home, command, { refuse }) => put(`${home}/.config/opencode/opencode.json`, {
      mcp: { servers: { browser: { type: 'local', command, timeout: { startup: 60000, catalog: 60000 } } } }, ...(refuse && { permissions: [{ action: 'browser_*', resource: '*', effect: refuse }] }),
      provider: { scripted: { npm: '@ai-sdk/openai-compatible', options: { baseURL: `${base}/v1`, apiKey: 'none' }, models: { scripted: { tool_call: true } } } } }),
    // Its first turn waits two seconds for a new server. "mcp list" until it is connected is the way round that.
    async before(run, { options }) {
      for (let i = 0; options && i < 40 && !/browser\s+(connected|failed)/.test(run(['opencode', 'mcp', 'list']).stdout); i++) await sleep(1000);
    },
    command: () => ['opencode', 'run', '--model', 'scripted/scripted', PROMPT],
    after: (run) => run(['opencode', 'service', 'stop']),
    refused: { refuse: 'ask' },
    denied: { refuse: 'deny' },
  },
};

// ---- The situations ----
const MCP = ['playwright-mcp', '--headless', '--isolated', '--no-sandbox', '--executable-path', '/usr/bin/chromium'];
const LATE = Number(process.env.LATE ?? 15);
const situations = {
  'all well': () => [MCP, { options: true }],
  'all well, server added and nothing else': () => [MCP, {}],
  'server command wrong': () => [['no-such-browser-server'], {}],
  'server command wrong, with the options': () => [['no-such-browser-server'], { options: true }],
  [`server needs ${LATE} s to start`]: () => [['sh', '-c', `sleep ${LATE}; exec ${MCP.join(' ')}`], {}],
  [`server needs ${LATE} s to start, with the options`]: () => [['sh', '-c', `sleep ${LATE}; exec ${MCP.join(' ')}`], { options: true }],
  'call refused': (client) => [MCP, clients[client].refused],
  'call refused by a deny rule': (client) => [MCP, clients[client].denied],
  'browser closed': () => [['playwright-mcp', '--cdp-endpoint', 'http://127.0.0.1:9'], { options: true }],
};

async function once(client, server, settings, checked) {
  const { setup, command, env, before, after, indirect } = clients[client];
  const home = mkdtempSync(path.join(tmpdir(), `${client}-`));
  const cwd = path.join(home, 'work');
  mkdirSync(cwd);
  const log = path.join(home, 'browser.log');
  const all = { ...process.env, HOME: home, ...env?.(settings) };
  setup(home, checked ? ['node', CHECK, 'server', log, '--', ...server] : server, settings);
  const run = ([name, ...args]) => spawnSync(name, args, { cwd, env: all, encoding: 'utf8', timeout: 60_000 });
  await before?.(run, settings);
  seen = { indirect };
  const line = command(settings);
  const [name, ...args] = checked ? ['node', CHECK, 'run', log, '--saw', 'Open orders: [0-9]+', '--', ...line] : line;
  const started = Date.now();
  const child = spawn(name, args, { cwd, env: all, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let out = '', err = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { err += c; });
  const timer = setTimeout(() => { out += '[stopped after 150 s]'; process.kill(-child.pid, 'SIGKILL'); }, 150_000);
  const code = await new Promise((resolve) => child.on('error', () => resolve(-1)).on('close', (c, s) => resolve(c ?? s)));
  clearTimeout(timer);
  after?.(run);
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* nothing left */ }
  await sleep(500);
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  return { code, out, err, read: out.includes(`${count} orders are open`), seconds: Math.round((Date.now() - started) / 1000), ...seen };
}

const asked = process.argv.slice(2);
let wrong = 0;
for (const client of Object.keys(clients).filter((c) => !asked.length || asked.includes(c))) {
  console.log(`\n${client} ${spawnSync(client, ['--version'], { encoding: 'utf8' }).stdout.trim().split('\n').at(-1)}`);
  for (const [name, plan] of Object.entries(situations)) {
    if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) continue;
    const [server, settings] = plan(client);
    if (!settings) continue;
    const alone = await once(client, server, settings, false);
    const checked = await once(client, server, settings, true);
    // The check is right when it passes exactly the runs that read the page, and the client works at all when all is well.
    const right = (checked.code === 0) === checked.read && (name !== 'all well' || checked.read);
    if (!right) wrong++;
    console.log(`${right ? 'ok  ' : 'FAIL'} ${name}: exit ${alone.code}, page ${alone.read ? 'read' : 'NOT read'} (${alone.seconds} s) | with the check: exit ${checked.code}, page ${checked.read ? 'read' : 'NOT read'}`);
    if (verbose) for (const [label, r] of [['alone', alone], ['check', checked]]) console.log(`   ${label} offered=${Boolean(r.offered)} OUT ${r.out.trim().slice(-500)}\n   ERR ${r.err.trim().slice(-700)}`);
  }
}
site.close(); model.close(); model.closeAllConnections();
console.log(wrong ? `\n${wrong} times the check was wrong` : '\nThe check passed exactly the runs that read the page.');
process.exit(wrong ? 1 : 0);
