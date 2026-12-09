// Runs the three workflows in this folder end to end in a throwaway n8n, against the Browz app on this
// computer, and checks what they did through Browz itself.
//
//   node check.mjs --no-llm    # the AI agent workflow gets a scripted stand-in for its model, no API key
//   node check.mjs             # the AI agent workflow uses OpenAI (OPENAI_API_KEY)
//
// Needs: the Browz app open, the Browz MCP server over HTTP (`npx -y @browz/mcp --http`, in another
// terminal; BROWZ_MCP_URL if not on its default port, BROWZ_MCP_TOKEN_FILE for a local agent key), and n8n (N8N_BIN, else `npx --yes n8n@2.50.8`, Node.js 24). The n8n here is a new one in a
// temporary folder: its own database, its own encryption key, deleted at the end. Your own n8n is
// never touched.
//
// The tokens go into that n8n's credentials only, through a temporary file readable by you alone that
// is deleted as soon as n8n has imported it. Nothing is printed but one JSON line; exit 0 only when
// every workflow read "Example Domain" and no profile was left behind.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browz, localCredentials } from '@browz/sdk';

const HERE = dirname(fileURLToPath(import.meta.url));
const NO_LLM = process.argv.includes('--no-llm');
const N8N_VERSION = '2.50.8';
const DATA = process.env.BROWZ_DATA || join(homedir(), '.browz');
const MCP_URL = process.env.BROWZ_MCP_URL || 'http://127.0.0.1:50334/mcp';
const WORKFLOWS = { localApi: 'browz-local-api.json', mcp: 'browz-mcp.json', agent: 'browz-ai-agent.json' };

const creds = await localCredentials();            // the Browz app's Local API: host and token
const browz = new Browz(creds);
const apiUrl = `http://${creds.host}`;
const before = new Set((await browz.profiles.list()).map((p) => p.id));
const result = { ok: false, n8n: N8N_VERSION, model: NO_LLM ? 'scripted' : 'openai' };

const home = mkdtempSync(join(tmpdir(), 'browz-n8n-'));
const env = {
  ...process.env,
  N8N_USER_FOLDER: home,
  N8N_DIAGNOSTICS_ENABLED: 'false',
  N8N_VERSION_NOTIFICATIONS_ENABLED: 'false',
  N8N_TEMPLATES_ENABLED: 'false',
};

function n8n(args) {
  const [cmd, pre] = process.env.N8N_BIN ? [process.env.N8N_BIN, []] : ['npx', ['--yes', `n8n@${N8N_VERSION}`]];
  return new Promise((resolve) => {
    const child = spawn(cmd, [...pre, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('exit', (code) => resolve({ code, out, err }));
  });
}

// `n8n execute --rawOutput` prints a few log lines, then the run as indented JSON (and, when the run
// failed, the error after it): the object runs from the first "{" line to the first "}" line.
function lastOutput(run) {
  const text = run.out.slice(run.out.search(/^\{/m));
  const json = JSON.parse(text.slice(0, text.search(/^\}/m) + 1));
  const nodes = json.data.resultData.runData;
  const last = nodes[json.data.resultData.lastNodeExecuted].at(-1);
  return { status: json.status, error: json.data.resultData.error?.message, out: last.data?.main?.[0]?.[0]?.json };
}

// ── The scripted stand-in for the model: an OpenAI-compatible endpoint on loopback ─────────────────
// It answers each chat completion with the next step a model would take: open a session, open the
// page, read it, close the session, then reply with the title it read. n8n's AI Agent, its OpenAI
// Chat Model node, the MCP Client Tool, the Browz MCP server and the browser are all real.
let scripted;
if (NO_LLM) {
  scripted = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const { messages = [], tools = [] } = JSON.parse(body || '{}');
      const name = (suffix) => tools.map((t) => t.function?.name).find((n) => n?.endsWith(suffix)) || suffix;
      const results = messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
      const parse = (s) => { try { return JSON.parse(s.slice(s.indexOf('{'))); } catch { return {}; } };
      // The session's JSON can come back wrapped in MCP content blocks; find its ids anywhere in the text.
      const opened = results[0] || '';
      const profileId = parse(opened).profileId || /"?profileId"?\\?"?\s*:\s*\\?"([^"\\]+)/.exec(opened)?.[1];
      const sessionId = parse(opened).sessionId || /"?sessionId"?\\?"?\s*:\s*\\?"([^"\\]+)/.exec(opened)?.[1];
      const steps = [
        [name('browz_session_open'), { task: 'n8n page check' }],
        [name('browz_navigate'), { id: profileId, url: 'https://example.com/' }],
        [name('browz_snapshot'), { id: profileId }],
        [name('browz_session_close'), { sessionId }],
      ];
      const step = steps[results.length];
      const title = /Title: ([^\n\\"]*)/.exec(results[2] || '')?.[1]?.trim();
      const message = step
        ? { role: 'assistant', content: null, tool_calls: [{ id: `call_${results.length}`, type: 'function', function: { name: step[0], arguments: JSON.stringify(step[1]) } }] }
        : { role: 'assistant', content: title || 'unknown' };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        id: `chatcmpl-${results.length}`, object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: 'scripted',
        choices: [{ index: 0, message, finish_reason: step ? 'tool_calls' : 'stop' }],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      }));
    });
  });
  await new Promise((r) => scripted.listen(0, '127.0.0.1', r));
}

try {
  // ── Credentials: written to a temporary file only you can read, imported, deleted at once ─────────
  // The MCP server's bearer: a local agent key's file if you give one (BROWZ_MCP_TOKEN_FILE), else the
  // server's own token, which `--http` writes to the data folder.
  const mcpToken = readFileSync(process.env.BROWZ_MCP_TOKEN_FILE || join(DATA, 'mcp-http-token'), 'utf8').trim();
  const openAi = NO_LLM
    ? { apiKey: 'scripted', url: `http://127.0.0.1:${scripted.address().port}/v1` }
    : { apiKey: process.env.OPENAI_API_KEY || '' };
  if (!openAi.apiKey) throw new Error('set OPENAI_API_KEY, or run with --no-llm');
  const credFile = join(home, 'credentials.json');
  writeFileSync(credFile, JSON.stringify([
    { id: 'browzLocalApi', name: 'Browz Local API', type: 'httpHeaderAuth', data: { name: 'Authorization', value: `Bearer ${creds.token}` } },
    { id: 'browzMcp', name: 'Browz MCP', type: 'httpBearerAuth', data: { token: mcpToken } },
    { id: 'openAiApi', name: 'OpenAI', type: 'openAiApi', data: openAi },
  ]), { mode: 0o600 });
  const imported = await n8n(['import:credentials', `--input=${credFile}`]);
  rmSync(credFile, { force: true });
  if (imported.code !== 0) throw new Error('n8n import:credentials failed');

  // ── Workflows: the files in this folder, pointed at this computer's ports, imported and run ────────
  for (const [key, file] of Object.entries(WORKFLOWS)) {
    const wf = readFileSync(join(HERE, file), 'utf8')
      .replaceAll('http://127.0.0.1:50333', apiUrl)
      .replaceAll('http://127.0.0.1:50334/mcp', MCP_URL);
    const path = join(home, file);
    writeFileSync(path, wf);
    if ((await n8n(['import:workflow', `--input=${path}`])).code !== 0) throw new Error(`n8n import:workflow ${file} failed`);
    const run = lastOutput(await n8n(['execute', `--id=${JSON.parse(wf).id}`, '--rawOutput']));
    result[key] = { status: run.status, ...(run.error ? { error: run.error } : {}), ...run.out };
  }
} catch (e) {
  result.error = String(e?.message || e);
} finally {
  scripted?.close();
  rmSync(home, { recursive: true, force: true });
}

const left = (await browz.profiles.list()).filter((p) => !before.has(p.id)).map((p) => p.id);
result.profilesLeft = left.length;
result.ok = result.localApi?.title === 'Example Domain'
  && result.mcp?.title === 'Example Domain' && result.mcp?.closed === 'closed'
  && /Example Domain/.test(result.agent?.output || '')
  && left.length === 0;
console.log(JSON.stringify(result));
process.exitCode = result.ok ? 0 : 1;
