import { TPQ, BAR, STEP, clamp, stream } from '../core/util.js';
import { parseKey, ROOTS, chordPcs, chordQuality, voice, toIndex, fromIndex, chordName } from './theory.js';
import { PALETTES, PROGRESSIONS, PARTS, sceneOf } from './palettes.js';

export const ENGINE = '1.0', BARS = 8;
const D = { kick: 36, snare: 38, hat: 42, perc: 75 };
export const sortEvents = ev => ev.sort((a, b) => a.tick - b.tick || a.midi - b.midi);

/* ---------- protection and audibility ---------- */
export const barProtected = (track, bar) => track.pinned || !!track.pinBars?.includes(bar);
export const allPinned = p => p.tracks.every(t => t.pinned);

export function sectionAt(p, tick) {
  let at = 0;
  for (const s of p.sections) { at += s.bars * BAR; if (tick < at) return s; }
  return p.sections[p.sections.length - 1];
}
/** Optional hits carry a threshold. Energy opens them, except in pinned parts, which keep the level they were pinned at. */
export function audible(p, track, ev) {
  if (ev.opt == null) return true;
  const e = track.pinned ? track.pinEnergy ?? p.macros.energy : clamp(p.macros.energy + (sectionAt(p, ev.tick).energy - 50), 0, 100);
  return ev.opt <= e;
}
const audCache = new WeakMap();
export function audibleEvents(p, track) {
  let c = audCache.get(track);
  if (c && c.e === p.macros.energy && c.s === p.sections) return c.list;
  const list = track.events.filter(ev => audible(p, track, ev));
  audCache.set(track, { e: p.macros.energy, s: p.sections, list });
  return list;
}

/* ---------- frame and harmony ---------- */
export function title(seed, palette) {
  const r = stream(seed, 'title'), [a, b] = PALETTES[palette].words;
  return `${r.pick(a)} ${r.pick(b)}`;
}
export function frame(seed, palette) {
  const P = PALETTES[palette], r = stream(seed, 'frame');
  const scale = r.weighted(P.scales);
  const root = r.pick(['C', 'D', 'E♭', 'E', 'F', 'G', 'A', 'B♭']);
  return { key: `${root} ${scale}`, tempo: r.int(...P.tempo), swing: Math.round((P.swing[0] + r() * (P.swing[1] - P.swing[0])) * 100) / 100 };
}
function harmony(seed, palette, key, n) {
  const P = PALETTES[palette], r = stream(seed, 'harmony', n);
  const pool = PROGRESSIONS[key.scale].filter(p => p.every(d => chordQuality(key, d) !== 'dim'));
  const prog = r.pick(pool), layout = r.pick(P.layouts), ext = r.weighted(P.ext), alt = r.weighted(P.ext);
  const chords = layout.map(i => ({ degree: prog[i], ext: i % 2 ? alt : ext }));
  if (r.chance(.45)) {
    const turn = [4, 6, 3, 1].find(d => d !== chords[6].degree && d !== chords[0].degree && chordQuality(key, d) !== 'dim');
    if (turn != null) chords[7] = { degree: turn, ext };
  }
  return chords;
}
/** Share of sounding time in which pinned notes belong to the chord (or pass quickly). */
export function fitOf(key, chords, tracks) {
  let good = 0, all = 0;
  for (const t of tracks) for (const e of t.events) {
    if (t.id === 'drums') continue;
    const c = chords[Math.floor(e.tick / BAR) % chords.length], w = e.length * (e.tick % (TPQ * 2) < STEP ? 2 : 1);
    const pcs = chordPcs(key, { ...c, ext: t.id === 'bass' ? 0 : 9 });
    all += w; if (pcs.includes(e.midi % 12)) good += w; else if (e.length <= STEP * 2) good += w * .6;
  }
  return all ? good / all : 1;
}

/* ---------- parts ---------- */
const vel = (r, base, spread) => clamp(Math.round(base + (r() - .5) * 2 * spread), 1, 127);
function timing(ctx, r, step) {
  // Shared swing on alternating sixteenths, then bounded seeded drift. The downbeat never moves.
  const swing = step % 2 ? Math.round(ctx.swing * STEP) : 0;
  return step === 0 ? 0 : swing + Math.round((r() - .5) * 2 * ctx.P.loose);
}
const optOf = (c, r) => c === 'o' ? r.int(32, 60) : c === '-' ? r.int(62, 95) : undefined;

function drums(ctx, r) {
  const { P, palette } = ctx, out = [];
  const pat = { kick: r.pick(P.kick), snare: r.pick(P.snare), hat: r.pick(P.hat), perc: r.pick(P.perc) };
  const alt = { kick: r.pick(P.kick), hat: r.pick(P.hat) };
  const base = { kick: 104, snare: 92, hat: 58, perc: 62 };
  for (let bar = 0; bar < BARS; bar++) for (const v of Object.keys(pat)) {
    const s = (bar === 3 || bar === 7) && alt[v] ? alt[v] : pat[v];
    for (let i = 0; i < 16; i++) {
      const c = s[i]; if (c === '.') continue;
      let opt = optOf(c, r);
      const anchor = c === 'X' || (v === 'kick' && i === 0);
      if (bar === 6 && !anchor) { if (v === 'kick' || r.chance(.55)) continue; }
      if (bar === 0 && v === 'perc') continue;
      const accent = i % 8 === 0 ? 8 : i % 4 === 0 ? 4 : i % 2 ? -10 : 0;
      out.push(ctx.ev(bar, i, 1, D[v], vel(r, base[v] + accent - (c === '-' ? 26 : c === 'o' ? 12 : 0), anchor ? 5 : 9), opt, r));
    }
  }
  // Bar 8 leans into the return.
  const fill = palette === 'still' ? [[14, 'perc', 58]] : r.pick([[[13, 'snare', 50], [14, 'snare', 64], [15, 'snare', 78]], [[11, 'perc', 60], [14, 'snare', 70]], [[14, 'hat', 76], [15, 'kick', 74]], [[10, 'snare', 46], [13, 'perc', 66], [15, 'snare', 72]]]);
  for (const [i, v, ve] of fill) if (!out.some(e => e.bar === 7 && e.step === i && e.midi === D[v])) out.push(ctx.ev(7, i, 1, D[v], vel(r, ve, 5), undefined, r));
  return out;
}

function bass(ctx, r) {
  const { P, key, chords } = ctx, [lo, hi] = P.range.bass, out = [];
  const a = r.pick(P.bass), b = r.pick(P.bass);
  const rootOf = d => { let m = key.pcs[d] + 24; while (m < lo) m += 12; return m; };
  for (let bar = 0; bar < BARS; bar++) {
    const s = bar === 3 || bar === 7 ? b : a, root = rootOf(chords[bar].degree), next = rootOf(chords[(bar + 1) % BARS].degree);
    const fifth = root + (chordQuality(key, chords[bar].degree) === 'dim' ? 6 : 7);
    for (let i = 0; i < 16; i++) {
      const c = s[i], C = c.toUpperCase(); if (c === '.' || c === '_') continue;
      let n = 1; while (s[i + n] === '_') n++;
      if (bar === 6 && i > 3 && r.chance(.6)) continue;
      let m = C === 'F' ? fifth : C === 'O' ? root + 12 : C === 'A' ? fromIndex(toIndex(next, key) + (next > root ? -1 : 1), key) : root;
      while (m > hi) m -= 12; while (m < lo) m += 12;
      out.push(ctx.ev(bar, i, n, m, vel(r, i % 8 === 0 ? 96 : 84, 7), c !== C ? r.int(35, 62) : undefined, r));
    }
  }
  return out;
}

export function voicings(key, chords, palette, prev) {
  const [lo, hi] = PALETTES[palette].range.chords; let last = prev;
  return chords.map(c => (last = voice(last, chordPcs(key, c), lo, hi)));
}
function chordPart(ctx, r) {
  const { P, key, chords, palette } = ctx, out = [], vs = voicings(key, chords, palette);
  const a = r.pick(P.chords), b = r.pick(P.chords);
  for (let bar = 0; bar < BARS; bar++) {
    const s = bar % 4 === 3 ? b : a;
    // A slow pad carries one long breath across repeated chords.
    if (palette === 'still' && bar % 2 && chords[bar].degree === chords[bar - 1].degree) continue;
    for (let i = 0; i < 16; i++) {
      const c = s[i]; if (c === '.' || c === '_') continue;
      let n = 1; while (s[i + n] === '_') n++;
      if (bar === 6 && i > 0 && r.chance(.5)) continue;
      if (palette === 'still' && i === 0 && chords[bar + 1]?.degree === chords[bar].degree) n = 30;
      const opt = c === 'o' ? r.int(40, 70) : undefined, base = (i === 0 ? 82 : 72) - (opt ? 8 : 0), off = timing(ctx, r, i);
      vs[bar].forEach((m, k) => {
        const e = ctx.ev(bar, i, n, m, vel(r, base - k * 2, 5), opt, r);
        e.tick = bar * BAR + i * STEP + off + (P.strum ? k * P.strum : 0); out.push(e);
      });
    }
  }
  return out;
}

const parseMotif = s => { const m = []; for (let i = 0; i < s.length; i++) if (s[i] === 'N') { let n = 1; while (s[i + n] === '_') n++; m.push({ s: i, n }); } return m; };

function melody(ctx, r) {
  const { P, key, chords } = ctx, [lo, hi] = P.range.melody, out = [];
  const L = Math.ceil(toIndex(lo, key)), H = Math.floor(toIndex(hi, key));
  const motif = parseMotif(r.pick(P.melody));
  const home = Math.round((L + H) / 2) - 1 + r.int(-1, 1);
  const nearestTone = (i, bar, ext = 0) => {
    const pcs = chordPcs(key, { ...chords[bar], ext });
    for (const d of [0, 1, -1, 2, -2, 3]) if (pcs.includes(((fromIndex(i + d, key) % 12) + 12) % 12)) return i + d;
    return i;
  };
  // Contour: mostly steps, a leap is answered by a step back.
  let i = nearestTone(home, 0), last = 0; const shape = [i];
  const lean = r.pick([1, 1, -1]);
  for (let k = 1; k < motif.length; k++) {
    let mv = r.weighted([[1, 5], [2, 3], [-1, 4], [-2, 2.4], [0, .8], [3, 1.2], [-3, .8], [4, .7]]) * lean;
    if (Math.abs(last) > 2) mv = -Math.sign(last);
    if (i + mv > home + 5 || i + mv < home - 5) mv = -mv;
    i += mv; last = mv; shape.push(i);
  }
  const place = (barBase, rhythm, idx, v, opt) => rhythm.forEach((m, k) => {
    const bar = barBase + Math.floor(m.s / 16); if (bar >= BARS) return;
    let x = idx[k];
    if (m.s % 8 === 0 || m.n >= 4) x = nearestTone(x, bar, P === PALETTES.still ? 9 : 7);
    while (fromIndex(x, key) > hi) x -= 7; while (fromIndex(x, key) < lo) x += 7;
    out.push(ctx.ev(bar, m.s % 16, m.n, fromIndex(x, key), vel(r, v + (k === 0 ? 5 : 0) + (m.n >= 4 ? 4 : 0), 7), opt, r));
  });
  place(0, motif, shape, 88);
  // The reply keeps the rhythm and closes on a different last interval.
  const reply = shape.slice(), n = reply.length, was = n > 1 ? shape[n - 1] - shape[n - 2] : 0;
  let end = nearestTone(shape[n - 2] ?? home, 3, 0);
  if (end - (reply[n - 2] ?? end) === was) end = nearestTone(end - 3, 3, 0);
  reply[n - 1] = end;
  place(2, motif, reply, 84);
  if (r.chance(.5)) {
    const up = r.pick([2, 3, 4]); place(4, motif, shape.map(x => x + up), 92);
  } else {
    const d = motif[n - 1].s + 2 < 32 ? 2 : -2, shifted = motif.map(m => ({ s: Math.max(0, m.s + d), n: m.n }));
    const li = shifted[n - 1]; li.n = Math.min(li.n, 32 - li.s);
    place(4, shifted, shape.map((x, k) => x + (k === n - 1 ? 1 : 0)), 90);
  }
  place(6, motif.slice(0, 2).filter(m => m.s < 12).map(m => ({ s: m.s, n: Math.min(m.n + 1, 16 - m.s) })), shape, 80);
  // Pick-up into bar one.
  const first = shape[0], from = r.pick([-1, 1]), slow = P === PALETTES.still;
  const steps = slow ? [[8, 6]] : r.pick([[[10, 2], [13, 2]], [[8, 2], [11, 2], [14, 2]], [[12, 3]]]);
  place(7, steps.map(([s, n]) => ({ s, n })), steps.map((_, k) => first + from * (steps.length - k)), 78);
  // Optional glints that answer the keys in the gaps.
  for (const bar of [1, 3, 5]) {
    const s = r.pick([13, 14, 11]), at = bar * 16 + s;
    if (out.some(e => { const a = e.bar * 16 + e.step; return at + 1 >= a && at <= a + e.n; })) continue;
    place(bar, [{ s, n: 1 }], [nearestTone(home + r.pick([4, 5, 3]), bar, 7)], 56, r.int(64, 90));
  }
  return out;
}

function air(ctx, r) {
  const { P, key, chords } = ctx, [lo, hi] = P.range.air, out = [], span = r.pick(P.air) === 'pair' ? 2 : 4;
  let prev = (lo + hi) / 2;
  for (let bar = 0; bar < BARS; bar += span) {
    const pcs = chordPcs(key, { ...chords[bar], ext: 9 }), pc = r.pick([pcs[2], pcs[4], pcs[1]]);
    let m = pc + 60; while (m - prev > 6) m -= 12; while (prev - m > 6) m += 12;
    m = clamp(m, lo, hi); if (m % 12 !== pc) m += m + 12 <= hi ? (pc - m % 12 + 12) % 12 : -((m % 12 - pc + 12) % 12);
    prev = m;
    out.push(ctx.ev(bar, 0, span * 16 - 2, m, vel(r, 70, 8), undefined, r));
    if (r.chance(.6)) { const u = m + 12 <= hi ? m + 12 : m - 12; if (u >= lo) out.push(ctx.ev(bar + span - 1, 0, 14, u, vel(r, 52, 6), r.int(45, 80), r)); }
  }
  return out;
}
const WRITERS = { drums, bass, chords: chordPart, melody, air };

function writePart(id, { seed, palette, key, chords, swing, salt }) {
  const P = PALETTES[palette], rt = stream(seed, id, 'rhythm', salt), rf = stream(seed, id, 'feel', salt);
  const ctx = {
    P, palette, key, chords, swing,
    ev(bar, step, n, midi, velocity, opt) {
      const off = timing(ctx, rf, step), tick = bar * BAR + step * STEP + off;
      const len = id === 'drums' ? STEP / 2 : Math.max(60, n * STEP - (palette === 'transit' && n < 3 ? 50 : 20) - off);
      const e = { tick, length: len, midi, velocity, bar, step, n };
      if (opt != null) e.opt = opt; return e;
    },
  };
  const list = sortEvents(WRITERS[id](ctx, rt)), max = BARS * BAR, seen = new Set();
  const out = [];
  for (const e of list) {
    const k = `${e.bar}:${e.step}:${e.midi}`; if (seen.has(k)) continue; seen.add(k);
    const { tick, midi, velocity, opt } = e, length = Math.min(e.length, max - tick);
    out.push(opt == null ? { id: '', tick, length, midi, velocity } : { id: '', tick, length, midi, velocity, opt });
  }
  if (id === 'melody' || id === 'bass') for (let i = 0; i < out.length - 1; i++) out[i].length = Math.max(60, Math.min(out[i].length, out[i + 1].tick - out[i].tick));
  out.forEach((e, i) => { e.id = `${id[0]}${(seed ^ (salt || 0)).toString(36).replace('-', '')}.${i}`; });
  return out;
}

/* ---------- checks ---------- */
export function polyphony(p) {
  const pts = [];
  for (const t of p.tracks) for (const e of audibleEvents(p, t)) pts.push([e.tick, 1], [e.tick + e.length, -1]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]); let n = 0, m = 0;
  for (const x of pts) m = Math.max(m, n += x[1]);
  return m;
}
export function problems(p) {
  const out = [], max = p.bars * BAR, ids = new Set();
  for (const t of p.tracks) for (const e of t.events) {
    if (!(e.length > 0) || e.tick < 0 || e.tick + e.length > max) out.push(`${t.id} ${e.id} leaves the timeline`);
    if (e.midi < 21 || e.midi > 108 || !Number.isInteger(e.midi)) out.push(`${t.id} ${e.id} is out of range`);
    if (e.velocity < 1 || e.velocity > 127) out.push(`${t.id} ${e.id} has a bad strength`);
    if (ids.has(e.id)) out.push(`duplicate id ${e.id}`); ids.add(e.id);
  }
  if (polyphony(p) > 24) out.push('too many voices');
  return out;
}
const print = p => new Set(p.tracks.filter(t => t.id === 'melody' || t.id === 'drums').flatMap(t => t.events.filter(e => e.opt == null).map(e => `${t.id}${Math.round(e.tick / STEP)}:${e.midi % 12}`)));
export function similarity(a, b) { const A = print(a), B = print(b); let n = 0; for (const x of A) if (B.has(x)) n++; return n / Math.max(1, A.size + B.size - n); }
function clashes(p) {
  const get = id => p.tracks.find(t => t.id === id)?.events ?? [];
  let n = 0;
  for (const m of get('melody')) if (m.length >= STEP * 3) for (const c of get('chords'))
    if (c.tick < m.tick + m.length && m.tick < c.tick + c.length) { const d = Math.abs(m.midi - c.midi) % 12; if (d === 1) n++; }
  return n;
}

/* ---------- public API ---------- */
export const recipeParts = (seed, palette, key, tempo, swing, salt = 0) => {
  const k = parseKey(key), chords = harmony(seed, palette, k, salt);
  return { chords, tracks: Object.fromEntries(PARTS.map(({ id }) => [id, writePart(id, { seed, palette, key: k, chords, swing, salt })])) };
};

export function blank(palette = 'afterglow', seed = 1) {
  const P = PALETTES[palette], f = frame(seed, palette);
  return {
    schema: 1, engine: ENGINE, id: `p${seed.toString(36)}`, title: title(seed, palette), seed, palette, tempo: f.tempo, swing: f.swing,
    meter: [4, 4], ticksPerQuarter: TPQ, bars: BARS, key: f.key, loop: true, take: 1,
    scene: { id: sceneOf(palette, seed), motion: 'gentle', intensity: 70, chosen: false },
    macros: { energy: 55, color: 55, space: 40 },
    chords: Array.from({ length: BARS }, () => ({ degree: 0, ext: 0 })),
    sections: [{ id: 's1', name: 'Loop', bars: BARS, energy: 50 }],
    rings: { kick: 16, snare: 16, hat: 16, perc: 16 }, automation: {},
    tracks: PARTS.map(({ id }) => ({ id, patch: P.patches[id], pinned: false, mute: false, solo: false, gain: P.mix[id][0], pan: P.mix[id][1], events: [] })),
  };
}

export function create({ palette = 'afterglow', seed }) {
  const p = blank(palette, seed);
  let best = null, score = Infinity;
  for (let salt = 0; salt < 4; salt++) {
    const g = recipeParts(seed, palette, p.key, p.tempo, p.swing, salt);
    const q = { ...p, chords: g.chords, tracks: p.tracks.map(t => ({ ...t, events: g.tracks[t.id] })), recipe: { seed, palette, salt } };
    const s = problems(q).length * 100 + clashes(q);
    if (s < score) { score = s; best = q; }
    if (s < 1) break;
  }
  return best;
}

const tile = (list, bars, src = BARS) => {
  if (bars === src) return list;
  const out = [];
  for (let o = 0; o < bars; o += src) for (const e of list) if (e.tick < (bars - o) * BAR) out.push({ ...e, id: o ? `${e.id}~${o}` : e.id, tick: e.tick + o * BAR, length: Math.min(e.length, bars * BAR - e.tick - o * BAR) });
  return out;
};
/** Keep events of protected bars, take fresh material elsewhere. */
function merge(track, fresh, bars, only) {
  const keep = b => barProtected(track, b) || (only && !only.includes(b));
  const barOf = e => Math.min(bars - 1, Math.floor(e.tick / BAR));
  const a = track.events.filter(e => keep(barOf(e))), b = fresh.filter(e => !keep(barOf(e))), ids = new Set(a.map(e => e.id));
  return sortEvents([...a, ...b.map(e => ids.has(e.id) ? { ...e, id: e.id + '+' } : e)]);
}

/** New take: every unpinned part, same key, tempo, scene, mix and locks. */
export function newTake(p, seed) {
  if (allPinned(p)) return { project: p, blocked: true };
  const key = parseKey(p.key), locked = p.tracks.filter(t => t.pinned || t.pinBars?.length), pinnedChords = p.tracks.find(t => t.id === 'chords').pinned;
  let best = null, score = Infinity, note = '';
  for (let salt = 0; salt < 4; salt++) {
    const g = recipeParts(seed, p.palette, p.key, p.tempo, p.swing, salt);
    let chords = tile(g.chords.map((c, i) => ({ ...c, tick: i * BAR, length: BAR })), p.bars).map(({ degree, ext }) => ({ degree, ext })), kept = pinnedChords;
    if (pinnedChords) chords = p.chords;
    else if (locked.some(t => t.id !== 'drums')) {
      const pins = locked.filter(t => t.id !== 'drums').map(t => ({ ...t, events: t.events.filter(e => barProtected(t, Math.floor(e.tick / BAR))) }));
      // Look further through the harmony stream before giving up on new chords.
      let f = fitOf(key, chords, pins);
      for (let n = 4; n < 16 && f < .8; n++) { const c = tile(harmony(seed, p.palette, key, n).map((c, i) => ({ ...c, tick: i * BAR, length: BAR })), p.bars).map(({ degree, ext }) => ({ degree, ext })), g2 = fitOf(key, c, pins); if (g2 > f) { f = g2; chords = c; } }
      if (f < .7 && f < fitOf(key, p.chords, pins) + .02) { chords = p.chords; kept = true; note = 'Kept the old chords. No new progression fit the pinned notes.'; }
    }
    const src8 = chords.slice(0, BARS); while (src8.length < BARS) src8.push(src8[src8.length % chords.length]);
    const tracks = p.tracks.map(t => {
      if (t.pinned) return t;
      const fresh = p.bars === BARS && !kept && chords === g.chords ? g.tracks[t.id] : writePart(t.id, { seed, palette: p.palette, key, chords: src8, swing: p.swing, salt });
      let ev = tile(fresh, p.bars);
      if (p.bars > BARS && t.id !== 'drums' && !sameLoop(chords)) ev = refit({ ...p, chords }, t.id, seed, salt);
      return { ...t, events: merge(t, ev, p.bars) };
    });
    const q = { ...p, chords, tracks, seed, take: (p.take || 1) + 1, recipe: undefined };
    const s = problems(q).length * 100 + clashes(q) + Math.max(0, similarity(p, q) - .5) * 20;
    if (s < score) { score = s; best = q; }
    if (s < 1) break;
  }
  if (problems(best).length) {
    const safe = create({ palette: p.palette, seed: 674921 });
    best = { ...best, tracks: best.tracks.map(t => t.pinned ? t : { ...t, events: merge(t, tile(safe.tracks.find(x => x.id === t.id).events, p.bars), p.bars) }) };
    note = 'Used a tested pattern.';
  }
  return { project: best, note };
}
const sameLoop = c => c.every((x, i) => x.degree === c[i % BARS].degree && x.ext === c[i % BARS].ext);
function refit(p, id, seed, salt) {
  const out = [], key = parseKey(p.key);
  for (let o = 0; o < p.bars; o += BARS) {
    const c = p.chords.slice(o, o + BARS), n = c.length; while (c.length < BARS) c.push(c[c.length % n]);
    for (const e of writePart(id, { seed, palette: p.palette, key, chords: c, swing: p.swing, salt })) if (e.tick < n * BAR) out.push({ ...e, id: `${e.id}~${o}`, tick: e.tick + o * BAR, length: Math.min(e.length, n * BAR - e.tick) });
  }
  return out;
}

/** Replace one part (or some of its bars). wild 0..1 widens the change. */
export function reroll(p, trackId, { seed, wild = .5, bars = null }) {
  const t = p.tracks.find(x => x.id === trackId), key = parseKey(p.key), r = stream(seed, 'reroll', trackId);
  const open = Array.from({ length: p.bars }, (_, b) => b).filter(b => !barProtected(t, b) && (!bars || bars.includes(b)));
  if (!open.length) return { project: p, blocked: true };
  const barOf = e => Math.min(p.bars - 1, Math.floor(e.tick / BAR));
  let events;
  if (wild < .34 && t.events.some(e => open.includes(barOf(e)))) events = nudge(p, t, open, r, wild, seed);
  else {
    const fresh = refit(p, trackId, seed, 0);
    let take = open;
    if (wild < .75) { const reach = .45 + wild * .6; take = open.filter(b => stream(seed, 'bar', b % (wild < .5 ? 2 : 4))() < reach); if (!take.length) take = [open[r.int(0, open.length - 1)]]; }
    events = merge(t, fresh, p.bars, take);
  }
  const q = { ...p, recipe: undefined, tracks: p.tracks.map(x => x === t ? { ...t, events } : x) };
  return problems(q).length ? { project: p, blocked: true } : { project: q };

  function nudge(p, t, open, r, wild, seed) {
    let n = 0;
    const [lo, hi] = PALETTES[p.palette].range[t.id] ?? [0, 127], out = [];
    const target = Math.max(1, Math.round(t.events.length * (.1 + wild * .5)));
    const order = t.events.map((e, i) => [r(), i]).sort((a, b) => a[0] - b[0]).filter(([, i]) => open.includes(barOf(t.events[i]))).slice(0, target).map(x => x[1]);
    const pick = new Set(order);
    t.events.forEach((e, i) => {
      if (!pick.has(i)) return out.push(e);
      n++;
      if (t.id === 'drums') {
        if (e.midi === 36 && e.tick % BAR < 40) return out.push({ ...e, velocity: clamp(e.velocity + r.int(-6, 6), 1, 127) });
        const tick = clamp(e.tick + r.pick([-2, -1, 1, 2]) * STEP, Math.floor(e.tick / BAR) * BAR, (Math.floor(e.tick / BAR) + 1) * BAR - STEP);
        const busy = t.events.some(x => x.midi === e.midi && Math.abs(x.tick - tick) < 60);
        out.push(busy ? { ...e, velocity: clamp(e.velocity + r.int(-18, 14), 20, 120) } : { ...e, tick });
      } else {
        const idx = Math.round(toIndex(e.midi, key)), m = [r.pick([1, -1, 2, -2]), 1, -1].map(d => fromIndex(idx + d, key)).find(m => m >= lo && m <= hi && !t.events.some(x => x !== e && x.tick === e.tick && x.midi === m));
        out.push(m == null ? e : { ...e, midi: m });
      }
    });
    return sortEvents(out);
  }
}

/** Swap palette: bank, registers, rhythm vocabulary, tempo and (unless chosen) scene. Pinned parts stay as they are. */
export function withPalette(p, palette, seed) {
  const P = PALETTES[palette], f = frame(seed, palette);
  const base = { ...p, palette, tempo: f.tempo, swing: f.swing, title: title(seed, palette), scene: { ...p.scene, id: p.scene.chosen ? p.scene.id : sceneOf(palette, seed) },
    key: p.tracks.some(t => t.pinned && t.id !== 'drums') ? p.key : f.key,
    tracks: p.tracks.map(t => t.pinned ? t : { ...t, patch: P.patches[t.id], gain: P.mix[t.id][0], pan: P.mix[t.id][1] }) };
  if (allPinned(p)) return { project: base };
  return newTake(base, seed);
}

/** Move notes to another key by scale position. mode 'keep' leaves pinned parts alone. */
export function withKey(p, name, mode = 'move') {
  const a = parseKey(p.key), b = parseKey(name);
  let shift = (b.root - a.root + 12) % 12; if (shift > 6) shift -= 12;
  const map = m => { const x = toIndex(m, a), i = Math.floor(x), base = fromIndex(i, a); return clamp(fromIndex(i, b) + (m - base) + (shift - (b.root - a.root)), 21, 108); };
  return { ...p, key: name, recipe: undefined, tracks: p.tracks.map(t => t.id === 'drums' || (mode === 'keep' && t.pinned) ? t : { ...t, events: t.events.map(e => ({ ...e, midi: map(e.midi) })) }) };
}

/** Put a chord on a bar: revoice the chord part, let an unpinned bass follow. */
export function setChord(p, bar, chord) {
  const key = parseKey(p.key), chords = p.chords.map((c, i) => i === bar ? chord : c), old = p.chords[bar];
  const inBar = e => e.tick >= bar * BAR && e.tick < (bar + 1) * BAR;
  const ct = p.tracks.find(t => t.id === 'chords');
  const before = ct.events.filter(e => e.tick < bar * BAR), lastTick = before.length ? before[before.length - 1].tick : 0;
  const prev = before.filter(e => lastTick - e.tick < 200).map(e => e.midi);
  const [lo, hi] = PALETTES[p.palette].range.chords, v = voice(prev, chordPcs(key, chord), lo, hi);
  const tracks = p.tracks.map(t => {
    if (t.id === 'chords') {
      const mine = t.events.filter(inBar), rest = t.events.filter(e => !inBar(e));
      const held = rest.map(e => e.tick < bar * BAR && e.tick + e.length > bar * BAR ? { ...e, length: bar * BAR - e.tick } : e);
      const groups = []; for (const e of mine) { const g = groups.find(g => Math.abs(g[0].tick - e.tick) < 200); g ? g.push(e) : groups.push([e]); }
      const g0 = groups.length ? groups : [[{ id: `c${bar}.${chord.degree}${chord.ext}`, tick: bar * BAR, length: BAR - 40, velocity: 80, midi: 60 }]];
      const next = g0.flatMap(g => v.map((m, i) => { const s = g[i] ?? { ...g[g.length - 1], id: `${g[0].id}v${i}` }; return { ...s, midi: m }; }));
      return { ...t, events: sortEvents([...held, ...next]) };
    }
    if (t.id === 'bass' && !barProtected(t, bar)) {
      const d = key.pcs[chord.degree] - key.pcs[old.degree], fresh = chordPcs(key, chord), was = chordPcs(key, { ...old, ext: 0 }), [bl, bh] = PALETTES[p.palette].range.bass;
      return { ...t, events: t.events.map(e => { if (!inBar(e)) return e; const i = was.indexOf(e.midi % 12); let m = i >= 0 ? e.midi - (e.midi % 12) + fresh[i] : e.midi + d; while (m > bh) m -= 12; while (m < bl) m += 12; return { ...e, midi: m }; }) };
    }
    return t;
  });
  return { ...p, chords, tracks, recipe: undefined };
}
export function chordConflicts(p, bar, chord) {
  const key = parseKey(p.key), out = [];
  for (const t of p.tracks) if ((t.id === 'bass' || t.id === 'melody') && barProtected(t, bar)) {
    const pcs = chordPcs(key, { ...chord, ext: t.id === 'bass' ? 0 : 9 });
    if (t.events.some(e => Math.floor(e.tick / BAR) === bar && e.length > STEP && !pcs.includes(e.midi % 12))) out.push(t.id);
  }
  return out;
}
export const chordLabel = (p, bar) => chordName(parseKey(p.key), p.chords[bar]);
