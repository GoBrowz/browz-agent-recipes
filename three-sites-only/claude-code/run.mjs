// The same job done by Claude Code, unattended:   node claude-code/run.mjs
//
// Claude gets the question, the rules in rules.md, the agent's key and two Browz tools: open a page and read it.
// report.mjs then judges the run from the tool results. Exit codes: 0 summary saved, 1 anything else.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { inProfile } from '../browz.mjs';
import { PAGES, QUESTION } from '../config.mjs';
import { report } from '../report.mjs';

const TOOLS = ['navigate', 'snapshot'].map((t) => `mcp__browz__browz_${t}`);
const here = import.meta.dirname;

const { calls, result } = await inProfile(async (id, keyFile) => {
  const task = `Browz profile id: ${id}\nQuestion: ${QUESTION}\nPages:\n${PAGES.join('\n')}`;
  const claude = spawn('claude', ['-p', task, '--append-system-prompt', readFileSync(`${here}/rules.md`, 'utf8'),
    '--mcp-config', '.mcp.json', '--strict-mcp-config', '--tools', '', '--allowedTools', TOOLS.join(','),
    '--output-format', 'stream-json', '--verbose'],
  { cwd: here, env: { ...process.env, BROWZ_AGENT_KEY_FILE: keyFile }, stdio: ['ignore', 'pipe', 'inherit'] });
  const failed = new Promise((_, reject) => { claude.on('error', (e) => reject(new Error(`could not start claude: ${e.message}`))); });
  const readOutput = async () => {
    const open = new Map(); // tool call id -> the call, until its result arrives
    const out = { calls: [], result: undefined };
    for await (const line of createInterface({ input: claude.stdout })) {
      const event = JSON.parse(line);
      if (event.type === 'result') out.result = event;
      for (const block of Array.isArray(event.message?.content) ? event.message.content : []) {
        if (block.type === 'tool_use') open.set(block.id, { tool: block.name.replace('mcp__browz__', ''), input: block.input });
        if (block.type === 'tool_result' && open.has(block.tool_use_id)) {
          const text = typeof block.content === 'string' ? block.content : (block.content ?? []).map((c) => c.text ?? '').join('\n');
          out.calls.push({ ...open.get(block.tool_use_id), ok: !block.is_error, text });
        }
      }
    }
    return out;
  };
  return Promise.race([readOutput(), failed]);
});

if (!result || result.is_error) {
  console.error(`FAILED: ${result?.result || 'Claude Code gave no answer'}`);
  process.exitCode = 1;
} else {
  console.log(`${result.result}\n`);
  process.exitCode = report(`${QUESTION}\n\n${result.result}`, calls);
}
