// Gives one project its own browser: a "browser" MCP server whose sign-ins live in a folder with a name you choose.
//
//   node add-browser.mjs ~/work/acme acme            # show what would be written
//   node add-browser.mjs ~/work/acme acme --write    # write it, for Claude Code, Codex, OpenCode 2 and Cursor
//   node add-browser.mjs ~/work/acme acme --write --only claude,codex
//
// Other settings in those files are kept. A "browser" entry that is already there, or a file this script cannot read safely
// (one with comments, say), is left alone and named. Add --headless for a computer without a screen.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** Where the sign-ins of a browser with this name are kept. */
export const folderOf = (name, base = path.join(homedir(), '.agent-browsers')) => path.join(base, name);

/** The project files, by client: [file, what to add, how]. */
export function configs(folder, { headless = false } = {}) {
  const args = ['-y', '@playwright/mcp@latest', '--user-data-dir', folder, ...(headless ? ['--headless'] : [])];
  const entry = { type: 'stdio', command: 'npx', args };
  return {
    // VS Code's Copilot agents read the same file, says its documentation
    claude: { file: '.mcp.json', at: ['mcpServers'], entry },
    cursor: { file: '.cursor/mcp.json', at: ['mcpServers'], entry },
    // OpenCode 2; version 1 has the servers directly under "mcp"
    opencode: { file: 'opencode.json', at: ['mcp', 'servers'], entry: { type: 'local', command: ['npx', ...args] } },
    codex: {
      file: '.codex/config.toml',
      // "required": wait for the browser before the first turn, and stop if it does not start
      toml: `[mcp_servers.browser]\ncommand = "npx"\nargs = ${JSON.stringify(args)}\nstartup_timeout_sec = 60\nrequired = true\n`,
    },
  };
}

export function addBrowser(project, folder, { write = false, only, headless } = {}) {
  const report = [];
  for (const [client, { file, at, entry, toml }] of Object.entries(configs(folder, { headless }))) {
    if (only && !only.includes(client)) continue;
    const target = path.join(project, file);
    const before = existsSync(target) ? readFileSync(target, 'utf8') : '';
    let after;
    if (toml) {
      if (/^\s*\[mcp_servers\.["']?browser["']?[.\]]/m.test(before)) { report.push({ client, file, skipped: 'it already has a "browser" server' }); continue; }
      after = `${before}${before && !before.endsWith('\n') ? '\n' : ''}${before ? '\n' : ''}${toml}`;
    } else {
      if (client === 'opencode' && existsSync(path.join(project, 'opencode.jsonc'))) { report.push({ client, file, skipped: 'this project uses opencode.jsonc: add it by hand' }); continue; }
      let settings;
      try { settings = before.trim() ? JSON.parse(before) : {}; } catch { report.push({ client, file, skipped: 'not plain JSON: add it by hand' }); continue; }
      let place = settings;
      for (const key of at) place = place[key] ??= {};
      if (place.browser) { report.push({ client, file, skipped: 'it already has a "browser" server' }); continue; }
      place.browser = entry;
      after = `${JSON.stringify(settings, null, 2)}\n`;
    }
    if (write) { mkdirSync(path.dirname(target), { recursive: true }); writeFileSync(target, after); }
    report.push({ client, file, text: toml ?? after });
  }
  return report;
}

if (import.meta.filename === process.argv[1]) {
  const args = process.argv.slice(2);
  const only = args.includes('--only') ? args.splice(args.indexOf('--only'), 2)[1]?.split(',') : undefined;
  const flags = args.filter((a) => a.startsWith('--'));
  const [project, name] = args.filter((a) => !a.startsWith('--'));
  const known = Object.keys(configs(''));
  if (!project || !/^[\w.-]+$/.test(name ?? '') || /^\.+$/.test(name) || flags.some((f) => !['--write', '--headless'].includes(f)) || only?.some((c) => !known.includes(c))) {
    console.error(`node add-browser.mjs <project folder> <name> [--write] [--headless] [--only ${known.join(',')}]\nThe name may have letters, digits, ".", "-" and "_".`);
    process.exit(2);
  }
  if (!existsSync(project)) { console.error(`There is no folder ${project}`); process.exit(2); }
  const write = flags.includes('--write');
  const folder = folderOf(name);
  for (const { client, file, text, skipped } of addBrowser(path.resolve(project), folder, { write, only, headless: flags.includes('--headless') })) {
    if (skipped) console.log(`${client}: ${file} left alone, ${skipped}`);
    else console.log(write ? `${client}: ${file} written` : `--- ${client}: ${file}\n${text}`);
  }
  console.log(write
    ? `\nSign-ins are kept in ${folder}. Keep that folder private, and never put it inside the project.\nThe files hold a path from this computer, so leave them out of a repository you share.`
    : '\nNothing was written. Add --write to do it.');
}
