// The free answers in the README, checked on your computer:   npm install && npm test   (about two minutes)
//
// Installed Chrome, headless, no model, a made-up site on 127.0.0.1 and temporary folders. Your own browsers and profiles are not used.
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { folderOf } from './add-browser.mjs';
import { pause, startBrowser } from './browser.mjs';
import { startSite } from './demo-site.mjs';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'per-project-')));
const dir = (...parts) => { const made = path.join(root, ...parts); mkdirSync(made, { recursive: true }); return made; };
let failed = 0;
const row = (what, got, want) => { const ok = got === want; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${got}${ok ? '' : ` (expected ${want})`}`); };

const site = await startSite();
const url = `http://127.0.0.1:${site.port}/`;
const [acme, bolt] = [dir('work', 'acme'), dir('work', 'bolt')];
const named = (name) => ['--user-data-dir', folderOf(name, path.join(root, 'browsers'))];

try {
  let a = await startBrowser(acme, named('acme'));
  let b = await startBrowser(bolt, named('bolt'));
  console.log(`Playwright MCP ${a.version}\n\n1. Two projects, a browser folder each, both open`);
  await a.signIn(url, 'amber');
  row('project bolt before its own sign-in', await b.who(url), 'nobody');
  await b.signIn(url, 'birch');
  row('project acme', await a.who(url), 'amber');
  row('project bolt', await b.who(url), 'birch');

  console.log('\n2. Both closed and started again');
  await Promise.all([a.close(), b.close()]); await pause(3000);
  [a, b] = await Promise.all([startBrowser(acme, named('acme')), startBrowser(bolt, named('bolt'))]);
  row('project acme', await a.who(url), 'amber');
  row('project bolt', await b.who(url), 'birch');
  await b.close();

  console.log('\n3. A second task in project acme while the first is still open');
  const second = await startBrowser(acme, named('acme'));
  row('the second task', await second.who(url), 'Browser is already in use');
  row('the first task', await a.who(url), 'amber');
  await a.close(); await pause(3000);
  row('the second task, once the first has closed', await second.who(url), 'amber');
  await second.close(); await pause(1000);

  console.log('\n4. The same, with a signed-in copy for each task (--isolated --storage-state)');
  const outside = dir('browsers'); // Playwright MCP saves only inside the folder it is started in, so start it outside the project
  const state = path.join(outside, 'acme.json');
  const saver = await startBrowser(outside, [...named('acme'), '--caps=storage']);
  await saver.who(url);
  const saved = await saver.call('browser_storage_state', { filename: 'acme.json' });
  if (!existsSync(state)) throw new Error(`the sign-in was not saved: ${saved}`);
  await saver.close();
  const copies = await Promise.all([1, 2].map(() => startBrowser(acme, ['--isolated', `--storage-state=${state}`])));
  row('two tasks at once', (await Promise.all(copies.map((c) => c.who(url)))).join(' and '), 'amber and amber');
  await Promise.all(copies.map((c) => c.close()));

  console.log('\n5. No folder named: Playwright MCP picks one for each project folder');
  // A home of its own, so that this does not add profiles to yours. The npm cache stays where it is.
  const home = dir('home');
  const env = { HOME: home, XDG_CACHE_HOME: path.join(home, '.cache'), LOCALAPPDATA: home, npm_config_cache: process.env.npm_config_cache || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA ?? homedir(), 'npm-cache') : path.join(homedir(), '.npm')) };
  a = await startBrowser(acme, [], env); b = await startBrowser(bolt, [], env);
  await a.signIn(url, 'amber');
  row('project bolt', await b.who(url), 'nobody');
  await Promise.all([a.close(), b.close()]); await pause(3000);
  a = await startBrowser(acme, [], env);
  row('project acme after a restart', await a.who(url), 'amber');
  const worktree = await startBrowser(dir('work', 'acme-worktree'), [], env);
  row('a second worktree of acme', await worktree.who(url), 'nobody');
  await Promise.all([a.close(), worktree.close()]);

  console.log('\n6. Two apps on localhost, in one browser');
  const [one, two] = [await startSite(), await startSite()];
  const names = [['localhost', 'localhost'], ['a.localhost', 'b.localhost']];
  for (const [first, other] of names) {
    const [x, y] = [`http://${first}:${one.port}/`, `http://${other}:${two.port}/`];
    const browser = await startBrowser(acme, ['--isolated']);
    await browser.signIn(x, 'amber');
    await browser.signIn(y, 'birch');
    row(`${first} and ${other}, first app after signing in to the second`, await browser.who(x), first === other ? 'nobody' : 'amber');
    row(`${first} and ${other}, second app`, await browser.who(y), 'birch');
    await browser.close();
  }
  one.close(); two.close();
} catch (e) {
  failed++;
  console.log(`FAIL ${e.message}`);
} finally {
  site.close();
  await pause(1500);
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
console.log(failed ? `\n${failed} FAILED` : '\nAll as described.');
process.exit(failed ? 1 : 0);
