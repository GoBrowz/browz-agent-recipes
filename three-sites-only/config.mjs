// The one place to change: what the agent is asked, and the only sites it may use.
import path from 'node:path';

const PORT = process.env.PORT || 4210;
const here = import.meta.dirname;

export const QUESTION = 'I want to visit Skerry Point Lighthouse on a winter Saturday. When does it open, when does the boat leave and from where, and what does an adult ticket cost?';
export const SITES = ['lighthouse', 'harbour', 'library'].map((name) => `${name}.localhost:${PORT}`); // what the key allows
export const PAGES = SITES.map((site) => `http://${site}/`); // the pages that must be read
export const PROFILE_NAME = 'three-sites-demo'; // the one profile the key may use; made on first use

export const KEY_DIR = path.resolve(here, process.env.KEY_DIR || '.key');
export const KEY_FILE = path.join(KEY_DIR, 'agent-key');
export const INFO_FILE = path.join(KEY_DIR, 'info.json');
export const OUT_DIR = path.join(here, 'out');
