import { create } from '../music/composer.js';
import { validate, MAX_BYTES, ProjectError } from '../core/schema.js';
import { newSeed } from '../core/util.js';
export const LINK_LIMIT = 8192;
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const pack = async s => new Uint8Array(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
async function unpack(u) { // Stops as soon as the expanded data passes the cap.
  const r = new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), out = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > MAX_BYTES) { r.cancel(); throw new ProjectError('This link expands past 2 MB.'); } out.push(value); } return new Response(new Blob(out)).text();
}
const flat = ev => { const o = []; let t = 0; for (const e of ev) { o.push(e.tick - t, e.length, e.midi, e.velocity, e.opt ?? -1); t = e.tick; } return o; };
const deep = (id, a) => { if (!Array.isArray(a) || a.length % 5 || a.length > 60000) throw new ProjectError('This link is damaged.'); const o = []; let t = 0; for (let i = 0; i < a.length; i += 5) { t += a[i]; const e = { id: `${id[0]}${i / 5}`, tick: t, length: a[i + 1], midi: a[i + 2], velocity: a[i + 3] }; if (a[i + 4] >= 0) e.opt = a[i + 4]; o.push(e); } return o; };
const same = (a, b) => a.length === b.length && a.every((e, i) => { const f = b[i]; return e.tick === f.tick && e.length === f.length && e.midi === f.midi && e.velocity === f.velocity && e.opt === f.opt; });
/** What two copies must share for the link to be honest. */
export const essence = p => JSON.stringify([p.title, p.seed, p.palette, p.tempo, p.swing, p.bars, p.key, p.loop, p.scene.id, p.scene.intensity, p.macros, p.chords, p.sections.map(s => [s.name, s.bars, s.energy]), p.rings, p.automation, p.tracks.map(t => [t.id, t.patch, t.pinned, t.pinBars ?? null, t.mute, t.solo, t.gain, t.pan, t.cutoff ?? 0, flat(t.events)])]);

export async function encode(p) {
  if (typeof CompressionStream === 'undefined') return { unsupported: true };
  // If this generator can rebuild a part exactly, the seed is enough for it.
  let g = null; if (p.recipe) { g = create(p.recipe); if (g.recipe.salt !== p.recipe.salt) g = null; }
  const { recipe, tracks, id, ...rest } = p; void id;
  const body = { v: 1, ...rest, r: g ? recipe : 0, tracks: tracks.map(t => { const { events, ...m } = t, o = g?.tracks.find(x => x.id === t.id); return o && same(o.events, events) ? { ...m, g: 1 } : { ...m, e: flat(events) }; }) };
  const code = '1' + b64(await pack(JSON.stringify(body)));
  if (essence(await decode(code)) !== essence(p)) throw new Error('round-trip'); // never offer a link that changes the piece
  return { code, size: code.length, tooLong: code.length > LINK_LIMIT };
}
export async function decode(code) {
  if (typeof code !== 'string' || code[0] !== '1' || code.length > LINK_LIMIT * 4) throw new ProjectError('This remix link is not supported.');
  let raw; try { raw = JSON.parse(await unpack(un64(code.slice(1)))); } catch (e) { throw e instanceof ProjectError ? e : new ProjectError('This remix link is damaged.'); }
  if (raw?.v !== 1 || !Array.isArray(raw.tracks)) throw new ProjectError('This remix link is damaged.'); let g = null;
  if (raw.r) { if (!Number.isInteger(raw.r.seed) || !['afterglow', 'transit', 'still'].includes(raw.r.palette)) throw new ProjectError('This remix link is damaged.'); g = create(raw.r); }
  const tracks = raw.tracks.map(t => ({ ...t, events: t.g ? (g ?? bad()).tracks.find(x => x.id === t.id)?.events ?? bad() : deep(String(t.id || 'x'), t.e) }));
  const p = validate({ ...raw, id: `r${newSeed().toString(36)}`, tracks }); if (p.future) throw new ProjectError('This link was made by a newer Mosic.'); return p;
}
const bad = () => { throw new ProjectError('This remix link is damaged.'); };
