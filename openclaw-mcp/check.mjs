// Checks this folder's OpenClaw setup without a model key.
//
//   node check.mjs        (OpenClaw installed, the Browz app open)
//
// It runs run.mjs, so the real `openclaw agent exec`, against a scripted stand-in for the model: a small
// OpenAI-compatible server on 127.0.0.1 that asks for the same Browz calls a model would and answers with the
// title the snapshot shows. OpenClaw, the MCP server, Browz and the browser are real. OpenClaw gets a throwaway
// home folder, so your own settings and keys are not used.
//
// Prints one JSON line and exits 0 only when the title is "Example Domain" and the browser was wiped.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const result = { client: 'openclaw', mode: 'scripted-model', ok: false, calls: [] };
const text = (c) => (typeof c === 'string' ? c : (c ?? []).map((x) => x.text ?? '').join('\n'));

// The next step, from the outputs of the Browz calls made so far.
function next(outputs) {
  const all = outputs.join('\n');
  const id = all.match(/"profileId"\s*:\s*"([^"]+)"/)?.[1];
  const sessionId = all.match(/"sessionId"\s*:\s*"([^"]+)"/)?.[1];
  if (outputs.length && !sessionId) return { text: `No Browz session: ${all.slice(0, 300)}` };
  result.title = outputs[2]?.match(/Title: (.*)/)?.[1]?.trim();
  const steps = [
    ['browz_session_open', { task: 'OpenClaw check: read the title of example.com' }],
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
    // OpenClaw names an MCP tool <server>__<tool>. With many tools it lists the names only, and the model
    // calls them through dispatch_action.
    const name = `browz__${step.call?.[0]}`;
    const call = result.tools?.includes(name) ? { name, arguments: JSON.stringify(step.call?.[1]) }
      : { name: 'dispatch_action', arguments: JSON.stringify({ id: name, args: step.call?.[1] }) };
    const message = step.call
      ? { role: 'assistant', tool_calls: [{ index: 0, id: `call_${messages.length}`, type: 'function', function: call }] }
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

const root = mkdtempSync(join(tmpdir(), 'browz-openclaw-check-'));
try {
  await new Promise((ok) => model.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${model.address().port}`;
  const override = {
    agents: { defaults: { model: 'scripted/scripted' } },
    models: { providers: { scripted: { baseUrl: `${url}/v1`, api: 'openai-completions', apiKey: 'none', models: [{ id: 'scripted', name: 'Scripted', input: ['text'], contextWindow: 128000, maxTokens: 8192 }] } } },
  };
  const env = { ...process.env, OPENCLAW_STATE_DIR: root, OPENCLAW_CONFIG_PATH: join(root, 'openclaw.json'), BROWZ_RECIPE_OVERRIDE: JSON.stringify(override) };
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
