// Stagehand 3 driving a Browz profile over CDP.
//
//   npm start               # with a model: ANTHROPIC_API_KEY or OPENAI_API_KEY in .env
//   npm run check           # the Browz wiring only: Stagehand's page calls, no model, no key
//
// 1. A profile: BROWZ_PROFILE_ID (one of yours, with its own proxy and sign-ins; started and
//    stopped, never deleted), or a throwaway profile, behind BROWZ_PROXY_ID if you set it (a proxy
//    from your Browz pool), deleted again at the end.
// 2. Browz starts it through the Local API (@browz/sdk) and answers with its DevTools endpoint.
// 3. stagehandOptions(session) gives Stagehand env 'LOCAL' and localBrowserLaunchOptions.cdpUrl, so
//    Stagehand attaches to that browser instead of launching its own.
// 4. extract() and observe() run with the model; the title is read from the page itself.
// 5. stagehand.close() detaches; the profile is stopped through Browz, which saves its cookies and
//    storage, and a throwaway one is deleted and purged.
//
// Prints one JSON line and exits 0 only when the title is "Example Domain", the model's answer (with
// a model) names it, and no throwaway profile is left.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stagehand } from '@browserbasehq/stagehand';
import { Browz, localCredentials, stagehandOptions } from '@browz/sdk';
import { z } from 'zod';

const HERE = dirname(fileURLToPath(import.meta.url));
const URL_TO_OPEN = process.env.BROWZ_TEST_URL || 'https://example.com/';
const NO_LLM = process.argv.includes('--no-llm');

/** KEY=value lines from .env into process.env; variables already set win. */
function loadEnv(file = join(HERE, '.env')) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && m[2] && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

/** Stagehand's model as "provider/model": LLM_MODEL if set, else by the key that is set. */
function model() {
  const e = process.env;
  const name = e.LLM_MODEL
    || (e.ANTHROPIC_API_KEY ? 'anthropic/claude-haiku-5-5' : e.OPENAI_API_KEY ? 'openai/gpt-5.4-mini' : null);
  if (!name) throw new Error('set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env, or run npm run check');
  const apiKey = name.startsWith('anthropic/') ? e.ANTHROPIC_API_KEY : name.startsWith('openai/') ? e.OPENAI_API_KEY : undefined;
  return { modelName: name, ...(apiKey ? { apiKey } : {}) };
}

loadEnv();
const browz = new Browz(await localCredentials());   // BROWZ_TOKEN, else the app's own token file
const result = { framework: 'stagehand', mode: NO_LLM ? 'no-llm' : 'llm', ok: false };

// ── 1. A profile: yours, or a throwaway one ─────────────────────────────────────────────────────────
const own = process.env.BROWZ_PROFILE_ID;
const proxyId = process.env.BROWZ_PROXY_ID;
const profileId = own
  || (await browz.profiles.create({ name: `recipe-stagehand-${Date.now()}`, ...(proxyId ? { proxyId } : {}) })).id;
result.profileId = profileId;

let started = false;
try {
  // ── 2. Start it through Browz ──────────────────────────────────────────────────────────────────────
  const session = await browz.browser.start(profileId);
  started = true;

  // ── 3. Attach Stagehand to it ──────────────────────────────────────────────────────────────────────
  const stagehand = new Stagehand(stagehandOptions(session, {
    verbose: 0,
    ...(NO_LLM ? {} : { model: model() }),
  }));
  await stagehand.init();
  try {
    // The profile's own context: its cookies and storage.
    const page = stagehand.context.pages()[0] ?? await stagehand.context.newPage();
    await page.goto(URL_TO_OPEN);

    // ── 4. The model reads the page ──────────────────────────────────────────────────────────────────
    if (!NO_LLM) {
      result.model = model().modelName;
      const data = await stagehand.extract('the exact title of this page', z.object({ title: z.string() }));
      result.answer = data.title;
      result.observed = (await stagehand.observe('find the main link on the page')).length;
    }
    result.title = await page.title();                // read from the page, not taken from the model
  } finally {
    await stagehand.close();                          // detaches; the browser stays Browz's
  }
} catch (e) {
  result.error = String(e?.message || e);
} finally {
  // ── 5. Stop through Browz; remove a throwaway profile ──────────────────────────────────────────────
  if (started) await browz.browser.stop(profileId);
  if (!own) {
    await browz.profiles.delete(profileId);
    await browz.profiles.purge(profileId);
  }
}
result.profileLeft = !own && (await browz.profiles.list()).some((p) => p.id === profileId);
result.ok = result.title === 'Example Domain' && !result.profileLeft
  && (NO_LLM || String(result.answer).includes('Example Domain'));
console.log(JSON.stringify(result));
process.exitCode = result.ok ? 0 : 1;
