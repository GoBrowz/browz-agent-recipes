// Checks this folder's Goose setup without a model key.
//
//   node check.mjs        (Goose installed, the Browz app open)
//
// It runs run.mjs, so the real `goose run` with browz.yaml, against a scripted stand-in for the model: a small
// OpenAI-compatible server on 127.0.0.1 that asks for the same Browz calls a model would and answers with the
// title the snapshot shows. Goose, the MCP server, Browz and the browser are real. Goose gets a throwaway
// config folder, so your own settings and keys are not used.
//
// Prints one JSON line and exits 0 only when the title is "Example Domain" and the browser was wiped.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const result = { client: 'goose', mode: 'scripted-model', ok: false, calls: [] };
const text = (c) => (typeof c === 'string' ? c : (c ?? []).map((x) => x.text ?? '').join('\n'));

// The next step, from the outputs of the Browz calls made so far.
function next(outputs) {
  const all = outputs.join('\n');
  const id = all.match(/"profileId"\s*:\s*"([^"]+)"/)?.[1];
  const sessionId = all.match(/"sessionId"\s*:\s*"([^"]+)"/)?.[1];
  if (outputs.length && !sessionId) return { text: `No Browz session: ${all.slice(0, 300)}` };
  result.title = outputs[2]?.match(/Title: (.*)/)?.[1]?.trim();
  const steps = [
    ['browz_session_open', { task: 'Goose check: read the title of example.com' }],
    ['browz_navigate', { id, url: 'https://example.com/' }],
    ['browz_snapshot', { id }],
    ['browz_session_close', { sessionId }],
  ];
  if (outputs.length < steps.length) return { call: steps[outputs.length] };
  result.cleanup = outputs.at(-1).match(/"cleanup"\s*:\s*"([^"]+)"/)?.[1];
  return { text: `The page title is ${result.title}.` };
}

const model = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; }).on('end', () => {
    if (!req.url.endsWith('/chat/completions')) {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"object":"list","data":[{"id":"scripted","object":"model"}]}');
      return;
    }
    const { messages, tools, stream } = JSON.parse(body);
    let step = { text: 'Browz check' };              // a request without tools only names the session
    if (tools?.length) {
      result.tools = tools.map((t) => t.function.name).sort();
      step = next(messages.filter((m) => m.role === 'tool').map((m) => text(m.content)));
    }
    // Goose names an MCP tool <extension>__<tool>.
    const message = step.call
      ? { role: 'assistant', tool_calls: [{ index: 0, id: `call_${messages.length}`, type: 'function', function: { name: `browz__${step.call[0]}`, arguments: JSON.stringify(step.call[1]) } }] }
      : { role: 'assistant', content: step.text };
    if (step.call) result.calls.push(step.call[0]);
    const finish_reason = step.call ? 'tool_calls' : 'stop';
    const head = { id: 'chat', created: 0, model: 'scripted' };
    if (!stream) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ...head, object: 'chat.completion', choices: [{ index: 0, message, finish_reason }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
      return;
    }
    const chunk = (choice) => `data: ${JSON.stringify({ ...head, object: 'chat.completion.chunk', choices: [{ index: 0, ...choice }] })}\n\n`;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`${chunk({ delta: message })}${chunk({ delta: {}, finish_reason })}data: [DONE]\n\n`);
  });
});

const root = mkdtempSync(join(tmpdir(), 'browz-goose-check-'));
try {
  await new Promise((ok) => model.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${model.address().port}`;
  const env = {
    ...process.env, GOOSE_PATH_ROOT: root, GOOSE_DISABLE_KEYRING: '1', GOOSE_TELEMETRY_ENABLED: 'false',
    GOOSE_PROVIDER: 'openai', GOOSE_MODEL: 'scripted', OPENAI_HOST: url, OPENAI_BASE_URL: `${url}/v1`, OPENAI_API_KEY: 'none',
  };
  const run = spawn(process.execPath, [fileURLToPath(new URL('run.mjs', import.meta.url))], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  run.stdout.on('data', (c) => { out += c; });
  run.stderr.on('data', (c) => { err += c; });
  const timer = setTimeout(() => run.kill(), 180_000);
  const code = await new Promise((ok, fail) => run.on('error', fail).on('close', ok));
  clearTimeout(timer);
  result.answer = out.trim();
  if (code !== 0) result.error = err.trim().slice(-500);
} catch (e) {
  result.error = `${e?.name ?? 'Error'}: ${e?.message ?? e}`;
} finally {
  model.close();
  rmSync(root, { recursive: true, force: true });
}
result.ok = !result.error && result.title === 'Example Domain' && result.answer.includes('Example Domain') && result.cleanup === 'cleaned';
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
