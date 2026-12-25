// Checks this folder's OpenCode setup without a model key.
//
//   node check.mjs        (OpenCode 2 installed, the Browz app open)
//
// It runs the real `opencode run` with opencode.json and AGENTS.md as they are, and a scripted stand-in for
// the model: a small OpenAI-compatible server on 127.0.0.1 that asks for the same Browz calls a model would
// and answers with the title the snapshot shows. OpenCode's own loop, the MCP server, Browz and the browser
// are real. OpenCode gets throwaway config and data folders, so your own settings and keys are not used.
//
// Prints one JSON line and exits 0 only when the title is "Example Domain" and the browser was wiped.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '');
const result = { client: 'opencode', mode: 'scripted-model', ok: false, calls: [] };

// The next step, from the outputs of the Browz calls made so far.
function next(outputs) {
  const all = outputs.join('\n');
  const id = all.match(/"profileId"\s*:\s*"([^"]+)"/)?.[1];
  const sessionId = all.match(/"sessionId"\s*:\s*"([^"]+)"/)?.[1];
  if (outputs.length && !sessionId) return { text: `No Browz session: ${all.slice(0, 300)}` };
  result.profileId = id;
  result.title = outputs[2]?.match(/Title: (.*)/)?.[1]?.trim();
  const steps = [
    ['browz_session_open', { task: 'OpenCode check: read the title of example.com' }],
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
    if (!req.url.endsWith('/chat/completions')) { res.writeHead(404).end('{}'); return; }
    const { messages, tools } = JSON.parse(body);
    let step = { text: 'Browz check' };              // a request without tools only names the session
    if (tools?.length) {
      result.tools = tools.map((t) => t.function.name).sort();
      step = next(messages.filter((m) => m.role === 'tool').map((m) => (typeof m.content === 'string' ? m.content : m.content.map((c) => c.text ?? '').join('\n'))));
    }
    // OpenCode names an MCP tool <server>_<tool>, so browz_navigate of the server "browz" is browz_browz_navigate.
    const delta = step.call
      ? { role: 'assistant', tool_calls: [{ index: 0, id: `call_${messages.length}`, type: 'function', function: { name: `browz_${step.call[0]}`, arguments: JSON.stringify(step.call[1]) } }] }
      : { role: 'assistant', content: step.text };
    if (step.call) result.calls.push(step.call[0]);
    const chunk = (choice) => `data: ${JSON.stringify({ id: 'chat', object: 'chat.completion.chunk', created: 0, model: 'scripted', choices: [{ index: 0, ...choice }] })}\n\n`;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`${chunk({ delta })}${chunk({ delta: {}, finish_reason: step.call ? 'tool_calls' : 'stop' })}data: [DONE]\n\n`);
  });
});

const home = mkdtempSync(join(tmpdir(), 'browz-opencode-check-'));
try {
  await new Promise((ok) => model.listen(0, '127.0.0.1', ok));
  // Added on top of this folder's opencode.json, for this run only.
  const provider = {
    provider: {
      scripted: {
        npm: '@ai-sdk/openai-compatible',
        options: { baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'none' },
        models: { scripted: { tool_call: true } },
      },
    },
  };
  const env = { ...process.env, OPENCODE_CONFIG_CONTENT: JSON.stringify(provider) };
  for (const kind of ['CONFIG', 'DATA', 'STATE', 'CACHE']) env[`XDG_${kind}_HOME`] = join(home, kind.toLowerCase());
  // OpenCode 2 starts the first turn after two seconds, with or without the server. Once Browz has connected in a project, its tools
  // are remembered, so wait for that first. "mcp list" starts OpenCode's background service; it is stopped again.
  const opencodeNow = (...args) => spawnSync('opencode', args, { cwd: here, env, encoding: 'utf8' }).stdout ?? '';
  let list = '';
  for (let i = 0; i < 60 && !/browz\s+connected/.test(list); i++) {
    if (i) await new Promise((ok) => setTimeout(ok, 1000));
    list = opencodeNow('mcp', 'list');
  }
  opencodeNow('service', 'stop');
  if (!/browz\s+connected/.test(list)) throw new Error(`Browz did not connect: ${list.trim()}`);
  const prompt = readFileSync(join(here, 'prompt.txt'), 'utf8').trim();
  const opencode = spawn('opencode', ['run', '--model', 'scripted/scripted', prompt], { cwd: here, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  opencode.stdout.on('data', (c) => { out += c; });
  opencode.stderr.on('data', (c) => { err += c; });
  const timer = setTimeout(() => opencode.kill(), 180_000);
  const code = await new Promise((ok, fail) => opencode.on('error', fail).on('close', ok));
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
