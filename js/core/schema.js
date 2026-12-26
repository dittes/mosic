import { BAR, TPQ, clamp } from './util.js';
import { SCALES, parseKey } from '../music/theory.js';
import { PALETTES, PATCHES, PARTS } from '../music/palettes.js';
import { blank, sortEvents, ENGINE } from '../music/composer.js';

export const SCHEMA = 1, MAX_BYTES = 2 * 1024 * 1024;
const MIGRATIONS = {}; // from-version -> (raw) => raw at the next version
const SCENES = ['silk', 'halo', 'ink', 'resonance', 'orrery', 'tide'], MOTION = ['still', 'gentle', 'full'], LANES = ['volume', 'brightness', 'width', 'delay', 'reverb'];
const ID = /^[\w.~+\-]{1,48}$/;
export class ProjectError extends Error {}

const num = (v, lo, hi, d) => typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d;
const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const text = (v, max, d) => typeof v === 'string' && v.trim() ? v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, max) || d : d;
const strict = (v, lo, hi, what) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new ProjectError(`A note has an invalid ${what}.`); return Math.round(v); };

/** Returns a clean project built only from known fields. Throws ProjectError; future schemas come back as { future: true }. */
export function validate(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ProjectError('This is not a Mosic project.');
  if (!Number.isInteger(raw.schema)) throw new ProjectError('This file has no Mosic version.');
  if (raw.schema > SCHEMA) return { future: true, raw };
  while (raw.schema < SCHEMA) { const m = MIGRATIONS[raw.schema]; if (!m) throw new ProjectError('This project version is not supported.'); raw = m(raw); }
  const palette = Object.hasOwn(PALETTES, raw.palette) ? raw.palette : 'afterglow', seed = int(raw.seed, 0, 0xffffffff, 1), p = blank(palette, seed);
  p.engine = text(raw.engine, 12, ENGINE); if (typeof raw.id === 'string' && ID.test(raw.id)) p.id = raw.id;
  p.title = text(raw.title, 80, p.title);
  p.tempo = num(raw.tempo, 40, 200, p.tempo); p.swing = num(raw.swing, 0, .5, 0);
  if (raw.meter && (raw.meter[0] !== 4 || raw.meter[1] !== 4)) throw new ProjectError('Only 4/4 projects are supported.');
  if (raw.ticksPerQuarter != null && raw.ticksPerQuarter !== TPQ) throw new ProjectError('This project uses a different time base.');
  p.bars = int(raw.bars, 1, 64, 8); p.take = int(raw.take, 1, 99999, 1); p.loop = raw.loop !== false;
  if (typeof raw.key === 'string') {
    const [, s] = raw.key.split(' '); if (!SCALES[s] || parseKey(raw.key).name !== raw.key) throw new ProjectError('The key is not recognised.');
    p.key = raw.key;
  }
  const sc = raw.scene ?? {};
  p.scene = { id: SCENES.includes(sc.id) ? sc.id : p.scene.id, motion: MOTION.includes(sc.motion) ? sc.motion : 'gentle', intensity: int(sc.intensity, 0, 100, 70), chosen: sc.chosen === true };
  for (const k of ['energy', 'color', 'space']) p.macros[k] = int(raw.macros?.[k], 0, 100, p.macros[k]);
  p.chords = Array.from({ length: p.bars }, (_, i) => { const c = raw.chords?.[i]; return { degree: int(c?.degree, 0, 6, 0), ext: [7, 9].includes(c?.ext) ? c.ext : 0 }; });
  if (Array.isArray(raw.sections) && raw.sections.length) {
    const used = new Set();
    p.sections = raw.sections.slice(0, 32).map((s, i) => { let id = ID.test(s?.id) ? s.id : `s${i}`; if (used.has(id)) id = `s${i}x`; used.add(id); const o = { id, name: text(s?.name, 24, 'Section'), bars: int(s?.bars, 1, 64, 8), energy: int(s?.energy, 0, 100, 50) }; if (typeof s?.link === 'string' && ID.test(s.link)) o.link = s.link; return o; });
    if (p.sections.reduce((a, s) => a + s.bars, 0) !== p.bars) p.sections = [{ id: 's1', name: 'Loop', bars: p.bars, energy: 50 }];
  } else p.sections = [{ id: 's1', name: 'Loop', bars: p.bars, energy: 50 }];
  for (const k of Object.keys(p.rings)) p.rings[k] = int(raw.rings?.[k], 3, 24, 16);
  for (const k of LANES) if (Array.isArray(raw.automation?.[k])) {
    const pts = raw.automation[k].slice(0, 512).filter(a => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite)).map(([t, v]) => [int(t, 0, p.bars * BAR, 0), int(v, 0, 100, 50)]).sort((a, b) => a[0] - b[0]);
    if (pts.length) p.automation[k] = pts;
  }
  const ids = new Set(), max = p.bars * BAR; let total = 0;
  if (!Array.isArray(raw.tracks)) throw new ProjectError('This project has no tracks.');
  p.tracks = p.tracks.map(d => {
    const t = raw.tracks.find(x => x?.id === d.id); if (!t) return d;
    const o = { ...d, patch: PATCHES[t.patch]?.part === d.id ? t.patch : d.patch, pinned: t.pinned === true, mute: t.mute === true, solo: t.solo === true, gain: num(t.gain, 0, 1.5, d.gain), pan: num(t.pan, -1, 1, d.pan), events: [] };
    if (o.pinned) o.pinEnergy = int(t.pinEnergy, 0, 100, p.macros.energy);
    if (Array.isArray(t.pinBars)) { const b = [...new Set(t.pinBars.filter(b => Number.isInteger(b) && b >= 0 && b < p.bars))]; if (b.length) o.pinBars = b; }
    for (const k of ['cutoff']) if (Number.isFinite(t[k])) o[k] = clamp(t[k], -100, 100);
    if (!Array.isArray(t.events)) return o;
    total += t.events.length; if (total > 12000) throw new ProjectError('This project has too many notes.');
    for (const e of t.events) {
      const id = e?.id; if (typeof id !== 'string' || !ID.test(id)) throw new ProjectError('A note has an invalid ID.');
      if (ids.has(id)) throw new ProjectError('Two notes share an ID.'); ids.add(id);
      const n = { id, tick: strict(e.tick, 0, max - 1, 'position'), length: strict(e.length, 1, max, 'length'), midi: strict(e.midi, 21, 108, 'pitch'), velocity: strict(e.velocity, 1, 127, 'strength') };
      n.length = Math.min(n.length, max - n.tick); if (Number.isFinite(e.opt)) n.opt = int(e.opt, 0, 100, 50); o.events.push(n);
    }
    sortEvents(o.events); return o;
  });
  if (raw.recipe && Number.isInteger(raw.recipe.seed) && Object.hasOwn(PALETTES, raw.recipe.palette)) p.recipe = { seed: raw.recipe.seed >>> 0, palette: raw.recipe.palette, salt: int(raw.recipe.salt, 0, 3, 0) };
  return p;
}
export function parseProject(str) {
  if (str.length > MAX_BYTES) throw new ProjectError('This file is larger than 2 MB.');
  let raw; try { raw = JSON.parse(str); } catch { throw new ProjectError('This file is not readable JSON.'); }
  return validate(raw);
}
export { PARTS };
