// Checks this folder's Codex setup without an OpenAI account or key.
//
//   node check.mjs        (Codex CLI installed, the Browz app open)
//
// It runs the real `codex exec` in this folder, with .codex/config.toml and AGENTS.md as they are, and a
// scripted stand-in for the model: a small Responses API server on 127.0.0.1 that asks for the same Browz
// calls a model would and answers with the title the snapshot shows. Codex's own loop, the MCP server, Browz
// and the browser are real. Codex gets a throwaway CODEX_HOME, so your own settings and sign-in are not used.
//
// Prints one JSON line and exits 0 only when the title is "Example Domain" and the browser was wiped.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '');
const result = { client: 'codex', mode: 'scripted-model', ok: false, calls: [] };

// The next step, from the outputs of the Browz calls made so far.
function next(outputs) {
  const all = outputs.join('\n').replaceAll('\\"', '"');
  const id = all.match(/"profileId"\s*:\s*"([^"]+)"/)?.[1];
  const sessionId = all.match(/"sessionId"\s*:\s*"([^"]+)"/)?.[1];
  // Codex hands the model a tool's structured content, so the snapshot (third call) is {"title": ..., ...}.
  result.title = outputs[2]?.replaceAll('\\"', '"').match(/"title"\s*:\s*"([^"]*)"/)?.[1];
  if (outputs.length && !sessionId) return { text: `No Browz session: ${all.slice(0, 300)}` };
  result.profileId = id;
  const steps = [
    ['browz_session_open', { task: 'Codex check: read the title of example.com' }],
    ['browz_navigate', { id, url: 'https://example.com/' }],
    ['browz_snapshot', { id }],
    ['browz_session_close', { sessionId }],
  ];
  if (outputs.length < steps.length) return { call: steps[outputs.length] };
  result.cleanup = outputs.at(-1).replaceAll('\\"', '"').match(/"cleanup"\s*:\s*"([^"]+)"/)?.[1];
  return { text: `The page title is ${result.title}.` };
}

const model = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; }).on('end', () => {
    if (!req.url.endsWith('/responses')) { res.writeHead(404).end('{}'); return; }
    const { input, tools } = JSON.parse(body);
    result.tools = tools.find((t) => t.name === 'mcp__browz')?.tools.map((t) => t.name).sort();
    const outputs = input.filter((i) => i.type === 'function_call_output').map((i) => JSON.stringify(i.output));
    const step = next(outputs);
    const n = outputs.length + 1;
    const item = step.call
      ? { type: 'function_call', id: `fc_${n}`, call_id: `call_${n}`, namespace: 'mcp__browz', name: step.call[0], arguments: JSON.stringify(step.call[1]) }
      : { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: step.text, annotations: [] }] };
    if (step.call) result.calls.push(step.call[0]);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (e) => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    send({ type: 'response.created', response: { id: `resp_${n}` } });
    send({ type: 'response.output_item.done', output_index: 0, item });
    send({ type: 'response.completed', response: { id: `resp_${n}`, usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } } });
    res.end();
  });
});

const home = mkdtempSync(join(tmpdir(), 'browz-codex-check-'));
try {
  await new Promise((ok) => model.listen(0, '127.0.0.1', ok));
  writeFileSync(join(home, 'config.toml'), `model = "scripted"
model_provider = "scripted"
approval_policy = "never"
[model_providers.scripted]
name = "scripted"
base_url = "http://127.0.0.1:${model.address().port}/v1"
wire_api = "responses"
[projects.${JSON.stringify(here)}]
trust_level = "trusted"
`);
  const prompt = readFileSync(join(here, 'prompt.txt'), 'utf8').trim();
  const codex = spawn('codex', ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', prompt], {
    cwd: here, env: { ...process.env, CODEX_HOME: home }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  codex.stdout.on('data', (c) => { out += c; });
  codex.stderr.on('data', (c) => { err += c; });
  const timer = setTimeout(() => codex.kill(), 180_000);
  const code = await new Promise((ok, fail) => codex.on('error', fail).on('close', ok));
  clearTimeout(timer);
  result.answer = out.trim();
  if (code !== 0) result.error = err.trim().slice(-500);
} catch (e) {
  result.error = `${e?.name ?? 'Error'}: ${e?.message ?? e}`;
} finally {
  model.close();
  rmSync(home, { recursive: true, force: true });
}
result.ok = result.title === 'Example Domain' && result.answer?.includes('Example Domain') === true && result.cleanup === 'cleaned';
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
