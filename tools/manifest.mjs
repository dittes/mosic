// Run before publishing: node tools/manifest.mjs. Writes the offline file list and a content version into sw.js.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'; import { createHash } from 'node:crypto'; import { join } from 'node:path';
const root = new URL('..', import.meta.url).pathname, skip = /^(tests|tools|sw\.js|package\.json|README|CNAME|\.|icons\/cover)/, files = [];
const walk = d => { for (const f of readdirSync(join(root, d)).sort()) { const p = d ? `${d}/${f}` : f; if (skip.test(p)) continue; statSync(join(root, p)).isDirectory() ? walk(p) : files.push(p); } }; walk('');
const h = createHash('sha256'); for (const f of files) h.update(f).update(readFileSync(join(root, f))); const v = h.digest('hex').slice(0, 10), sw = join(root, 'sw.js');
writeFileSync(sw, readFileSync(sw, 'utf8').replace(/const VERSION = .*;/, `const VERSION = '${v}';`).replace(/const FILES = .*;/, `const FILES = ${JSON.stringify(['./', ...files])};`)); console.log(v, files.length, 'files');
