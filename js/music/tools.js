import { BAR, STEP, clamp, stream, uid } from '../core/util.js';
import { parseKey, toIndex, fromIndex, chordPcs, voice } from './theory.js';
import { PALETTES, PARTS, partName } from './palettes.js';
import { reroll, sortEvents, problems, withPalette, barProtected } from './composer.js';

/** A two-bar reply to a phrase, written only into empty space. */
export function answer(p, trackId, ids, seed) {
  const t = p.tracks.find(x => x.id === trackId), key = parseKey(p.key), r = stream(seed, 'answer');
  let ph = t.events.filter(e => ids?.has(e.id)); if (ph.length < 2) ph = t.events.filter(e => e.tick < 2 * BAR && e.opt == null); if (!ph.length) return { why: 'Draw a phrase first.' };
  const b0 = Math.floor(ph[0].tick / BAR), notes = ph.filter(e => e.tick < (b0 + 2) * BAR), free = b => b + 2 <= p.bars && !barProtected(t, b) && !barProtected(t, b + 1) ? t.events.filter(e => e.tick + e.length > b * BAR && e.tick < (b + 2) * BAR).length : 1e9;
  const cand = []; for (let b = 0; b + 2 <= p.bars; b++) if (b >= b0 + 2 || b + 2 <= b0) cand.push([free(b), b < b0 ? b + p.bars : b, b]); cand.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (!cand.length || cand[0][0] >= 1e9) return { why: 'There is no unpinned space for a reply.' };
  const at = cand[0][2], home = toIndex(notes[0].midi, key), flip = r.chance(.5) ? -1 : 1, shift = r.pick([-2, -1, 1, 2]), late = r.pick([0, 0, 2]) * STEP, [lo, hi] = PALETTES[p.palette].range[trackId] ?? [48, 84], out = [];
  notes.forEach((e, i) => {
    let x = Math.round(home + (toIndex(e.midi, key) - home) * flip + shift); const tick = at * BAR + e.tick - b0 * BAR + late, bar = Math.min(p.bars - 1, Math.floor(tick / BAR)); if (tick >= (at + 2) * BAR - 120) return;
    if (i === notes.length - 1 || tick % (BAR / 2) < 40) { const pcs = chordPcs(key, p.chords[bar]); x = [0, 1, -1, 2, -2].map(d => x + d).find(q => pcs.includes(((fromIndex(q, key) % 12) + 12) % 12)) ?? x; }
    while (fromIndex(x, key) > hi) x -= 7; while (fromIndex(x, key) < lo) x += 7;
    out.push({ id: uid('a'), tick, length: Math.min(e.length, (at + 2) * BAR - tick), midi: fromIndex(x, key), velocity: clamp(e.velocity - 6, 1, 127) });
  });
  const events = out.filter(n => !t.events.some(e => e.tick < n.tick + n.length && n.tick < e.tick + e.length));
  return events.length ? { events, bar: at } : { why: 'There is no empty space for a reply. Erase two bars first.' };
}

/* ---------- arrangement ---------- */
export const starts = p => { let t = 0; return p.sections.map(s => { const a = t; t += s.bars; return a; }); };
const INTENT = { build: { name: 'Build', energy: 62 }, break: { name: 'Break', energy: 22, drop: ['drums', 'bass'] }, return: { name: 'Return', energy: 78 } };

/** Rebuild the timeline from pieces of the current one: [{ s: section, from: bar, bars }]. */
export function assemble(p, pieces) {
  const total = pieces.reduce((a, x) => a + x.s.bars, 0); if (total > 64) return null;
  const used = new Set(), ev = Object.fromEntries(p.tracks.map(t => [t.id, []])), chords = [], auto = {}; let at = 0;
  for (const { s, from, src = s.bars, drop = [] } of pieces) {
    for (let b = 0; b < s.bars; b++) chords.push(p.chords[from + b % src]);
    for (let o = 0; o < s.bars; o += src) for (const t of p.tracks) { if (drop.includes(t.id)) continue; const n = Math.min(src, s.bars - o) * BAR; for (const e of t.events) { const q = e.tick - from * BAR; if (q < 0 || q >= n) continue; const id = used.has(e.id) ? uid('d') : e.id; used.add(id); ev[t.id].push({ ...e, id, tick: (at + o) * BAR + q, length: Math.min(e.length, n - q) }); } }
    for (const [k, pts] of Object.entries(p.automation)) for (const [t, v] of pts) { const q = t - from * BAR; if (q >= 0 && (q < src * BAR || (from + src === p.bars && q === src * BAR)) && q <= s.bars * BAR) (auto[k] ??= []).push([at * BAR + q, v]); }
    at += s.bars;
  }
  return { ...p, bars: total, chords, automation: auto, recipe: undefined, sections: pieces.map(x => x.s), tracks: p.tracks.map(t => ({ ...t, events: sortEvents(ev[t.id]), pinBars: undefined })) };
}
const pieces = p => { const a = starts(p); return p.sections.map((s, i) => ({ s, from: a[i] })); };
export const moveSection = (p, i, d) => { const q = pieces(p), j = i + d; if (j < 0 || j >= q.length) return null; [q[i], q[j]] = [q[j], q[i]]; return assemble(p, q); };
export const copySection = (p, i, { link = false } = {}) => { const q = pieces(p), s = q[i].s, L = link ? s.link ?? uid('l') : undefined; if (link) q[i] = { ...q[i], s: { ...s, link: L } }; const c = { ...s, id: uid('s') }; if (link) c.link = L; else delete c.link; q.splice(i + 1, 0, { s: c, from: q[i].from }); return assemble(p, q); };
export const dropSection = (p, i) => { const q = pieces(p); if (q.length < 2) return null; q.splice(i, 1); return assemble(p, q); };
export const sizeSection = (p, i, bars) => { const q = pieces(p), s = q[i].s; bars = clamp(bars, 1, 32); if (bars === s.bars) return null; q[i] = { s: { ...s, bars, link: undefined }, from: q[i].from, src: Math.min(s.bars, bars > s.bars ? s.bars : bars) }; return assemble(p, q); };
export const splitSection = (p, i) => { const q = pieces(p), s = q[i].s; if (s.bars < 2) return null; const a = s.bars >> 1; q.splice(i, 1, { s: { ...s, bars: a, link: undefined }, from: q[i].from }, { s: { ...s, id: uid('s'), bars: s.bars - a, link: undefined }, from: q[i].from + a }); return assemble(p, q); };
export const variant = (p, i, kind) => { const q = pieces(p), I = INTENT[kind], s = q[i].s, bars = kind === 'break' ? Math.min(4, s.bars) : s.bars; q.splice(i + 1, 0, { s: { id: uid('s'), name: I.name, bars, energy: I.energy }, from: q[i].from, src: s.bars, drop: I.drop }); return assemble(p, q); };
export const editSection = (p, i, patch) => ({ ...p, sections: p.sections.map((s, k) => k === i ? { ...s, ...patch } : s) });
/** Copy one section's notes and chords over every repeat linked to it. */
export const syncLinked = (p, i) => { const q = pieces(p), s = q[i].s; return s.link ? assemble(p, q.map((x, k) => k !== i && x.s.link === s.link ? { ...x, s: { ...x.s, bars: s.bars, energy: s.energy }, from: q[i].from, src: s.bars } : x)) : null; };
export const linkedTo = (p, i) => p.sections.map((s, k) => k !== i && s.link && s.link === p.sections[i].link ? k : -1).filter(k => k >= 0);

/** Loop -> 32 bars: motif alone, full rhythm, a sparse break, a return and a resolved last hit. */
export function grow(p) {
  const n = p.bars, S = (name, bars, energy) => ({ id: uid('s'), name, bars, energy }), half = n >= 8 ? 4 : 0;
  let q = assemble(p, [
    { s: S('Intro', 4, 30), from: 0, src: Math.min(4, n), drop: ['drums', 'bass'] }, { s: S('Build', 8, 48), from: 0, src: Math.min(8, n) }, { s: S('Main', 8, 66), from: 0, src: Math.min(8, n) },
    { s: S('Break', 4, 22), from: half, src: Math.min(4, n - half), drop: ['drums', 'bass'] }, { s: S('Return', 7, 78), from: 0, src: Math.min(8, n) }, { s: S('End', 1, 50), from: 0, src: 1, drop: PARTS.map(x => x.id) }]);
  const key = parseKey(p.key), at = 31 * BAR, home = { degree: 0, ext: 0 }, [lo, hi] = PALETTES[p.palette].range.chords, last = q.tracks.find(t => t.id === 'chords').events.slice(-4).map(e => e.midi), len = BAR - 40;
  const root = (a, b) => { let m = key.root + 24; while (m < a) m += 12; return m > b ? m - 12 : m; }, [bl, bh] = PALETTES[p.palette].range.bass, mel = q.tracks.find(t => t.id === 'melody').events.at(-1)?.midi ?? 72, m = [0, 12, -12].map(o => key.root + 60 + o + 12).sort((a, b) => Math.abs(a - mel) - Math.abs(b - mel))[0];
  const hit = { drums: [[36, 110]], bass: [[root(bl, bh), 98]], chords: voice(last, chordPcs(key, home), lo, hi).map(x => [x, 84]), melody: [[m, 92]], air: [[key.root + 72 > 90 ? key.root + 60 : key.root + 72, 60]] };
  const build = q.sections.findIndex(s => s.name === 'Build'), b0 = starts(q)[build] * BAR;
  q = { ...q, loop: false, chords: q.chords.map((c, i) => i === 31 ? home : c), tracks: q.tracks.map(t => ({ ...t, events: sortEvents([...t.events.filter(e => !(t.id === 'melody' && e.tick >= b0 && e.tick < b0 + 4 * BAR)), ...hit[t.id].map(([midi, velocity]) => ({ id: uid('h'), tick: at, length: t.id === 'drums' ? 120 : len, midi, velocity }))]) })) };
  return problems(q).length ? null : q;
}

/** One small change to one unpinned part. */
export function drift(p, seed) { const r = stream(seed, 'drift'), open = p.tracks.filter(t => !t.pinned && t.events.length); if (!open.length) return null; const t = r.pick(open), q = reroll(p, t.id, { seed, wild: .08 }); return q.blocked ? null : { project: q.project, part: t.id }; }

/* ---------- Fit my drawing ---------- */
/** `raw` holds { id, value } with value on the scale ladder before rounding. Tightness 0..1 pulls strong beats to chord tones. */
export function fitDrawing(p, trackId, raw, tight) {
  const key = parseKey(p.key), t = p.tracks.find(x => x.id === trackId), by = new Map(raw.map(x => [x.id, x.value])), mine = t.events.filter(e => by.has(e.id)); let prev = null, pv = null; const next = new Map();
  for (const e of mine) {
    const v = by.get(e.id), pcs = chordPcs(key, p.chords[Math.min(p.bars - 1, Math.floor(e.tick / BAR))]), strong = e.tick % (STEP * 4) < 30, want = pv == null ? 0 : Math.sign(Math.round(v * 2) - Math.round(pv * 2)); let best = Math.round(v), cost = 1e9;
    for (let i = Math.floor(v) - 2; i <= Math.ceil(v) + 2; i++) { const chord = pcs.includes(((fromIndex(i, key) % 12) + 12) % 12); let c = Math.abs(i - v) - (chord ? tight * (strong ? 2.2 : .8) : 0); if (prev != null && want && Math.sign(i - prev) !== want) c += 4; if (c < cost) { cost = c; best = i; } }
    next.set(e.id, fromIndex(best, key)); prev = best; pv = v;
  }
  return { ...p, tracks: p.tracks.map(x => x === t ? { ...t, events: t.events.map(e => next.has(e.id) ? { ...e, midi: next.get(e.id) } : e) } : x) };
}

/* ---------- Quick settings ---------- */
const V = [];
const say = (words, label, apply) => V.push({ words: words.split(','), label, apply });
const mac = (k, v) => p => ({ ...p, macros: { ...p.macros, [k]: v } }), pal = id => (p, seed) => p.palette === id ? p : withPalette({ ...p, scene: { ...p.scene } }, id, seed).project, tmp = f => p => ({ ...p, tempo: clamp(Math.round(f(p)), 40, 200) }), scn = id => p => ({ ...p, scene: { ...p.scene, id, chosen: true } });
say('afterglow,cosy,cozy,evening,keys,lofi,mellow', 'Palette: Afterglow', pal('afterglow')); say('transit,night,club,techno,urban,electronic,dance', 'Palette: Night Transit', pal('transit')); say('still,ambient,meditative,peaceful,floating,sleep,distant', 'Palette: Still Water', pal('still'));
say('slow,slower,lazy,relaxed', 'Tempo: slower', tmp(p => Math.min(p.tempo * .85, 84))); say('fast,faster,quick,driving,upbeat', 'Tempo: faster', tmp(p => Math.max(p.tempo * 1.15, 112)));
say('warm,dark,muffled,dull,soft', 'Color: warm', mac('color', 32)); say('bright,brighter,sharp,crisp,clear,shiny', 'Color: bright', mac('color', 82));
say('busy,dense,energetic,lively,full', 'Energy: busy', mac('energy', 88)); say('calm,sparse,minimal,simple,gentle,quiet,empty', 'Energy: sparse', mac('energy', 20));
say('spacious,space,wide,echo,reverb,wet,huge,roomy,dreamy', 'Space: roomy', mac('space', 80)); say('dry,close,intimate,small,tight', 'Space: close', mac('space', 10));
say('silk', 'Scene: Silk', scn('silk')); say('halo,orb,sphere,glow', 'Scene: Halo', scn('halo')); say('ink,fluid,liquid,smoke', 'Scene: Ink', scn('ink')); say('resonance,sand,cymatic,cymatics,mandala', 'Scene: Resonance', scn('resonance')); say('orrery', 'Scene: Orrery', scn('orrery')); say('tide', 'Scene: Tide', scn('tide'));
const INSTR = { drums: 'drums,drum,beat,percussion,rhythm', bass: 'bass,sub', chords: 'chords,chord,harmony,pads,pad', melody: 'melody,lead,tune', air: 'air,noise,texture' };
const SKIP = new Set('a an the with and but very some please music song sound something more make it me in of to for like really quite is be i want bit piece track kind'.split(' '));
export const VOCAB = V.map(v => ({ label: v.label, words: v.words }));
export function quick(text) {
  const words = (text.toLowerCase().match(/[\p{L}'-]+/gu) ?? []).slice(0, 60), chips = [], miss = []; let neg = null; const add = c => { const g = c.label.split(':')[0]; const i = chips.findIndex(x => x.label.split(':')[0] === g && g !== 'Parts'); if (i >= 0) chips.splice(i, 1); if (!chips.some(x => x.label === c.label)) chips.push(c); };
  for (const w of words) {
    if (['no', 'without', 'minus'].includes(w)) { neg = 'mute'; continue; } if (['only', 'just', 'solo'].includes(w)) { neg = 'solo'; continue; }
    const part = Object.keys(INSTR).find(k => INSTR[k].split(',').includes(w));
    if (part) { if (neg === 'solo') add({ label: `Parts: only ${partName(part)}`, apply: p => ({ ...p, tracks: p.tracks.map(t => ({ ...t, solo: t.id === part || (t.solo && neg === 'solo'), mute: t.id === part ? false : t.mute })) }) }); else { const off = neg === 'mute'; add({ label: `Parts: ${off ? 'no' : 'with'} ${partName(part)}`, apply: p => ({ ...p, tracks: p.tracks.map(t => t.id === part ? { ...t, mute: off } : t) }) }); } continue; }
    const v = V.find(v => v.words.includes(w)); if (v) { add({ label: v.label, apply: v.apply }); neg = null; } else if (!SKIP.has(w)) { miss.push(w); neg = null; }
  }
  return { chips, miss };
}
export const applyQuick = (p, chips, seed) => [...chips].sort((a, b) => b.label.startsWith('Palette') - a.label.startsWith('Palette')).reduce((q, c) => c.apply(q, seed), p);

/* ---------- Rescue this mix ---------- */
export function lowEnergy({ channels: [l], sampleRate }, win = .05) { const k = 1 - Math.exp(-2 * Math.PI * 110 / sampleRate), n = Math.floor(sampleRate * win), out = []; let y = 0, z = 0, s = 0; for (let i = 0; i < l.length; i++) { y += k * (l[i] - y); z += k * (y - z); s += z * z; if (i % n === n - 1) { out.push(Math.sqrt(s / n)); s = 0; } } return out; }
export function advise(p, m) { // m: per-track { peak, rms, low[] } and master { peak, rms }
  const out = [], T = id => p.tracks.find(t => t.id === id), set = (id, x) => q => ({ ...q, tracks: q.tracks.map(t => t.id === id ? { ...t, ...x(t) } : t) }), db = x => 20 * Math.log10(Math.max(1e-6, x));
  const audible = p.tracks.filter(t => m[t.id]?.rms > 1e-4), avg = audible.reduce((a, t) => a + db(m[t.id].rms), 0) / Math.max(1, audible.length);
  if (m.drums && m.bass) { const n = Math.min(m.drums.low.length, m.bass.low.length); let both = 0, hot = 0; for (let i = 0; i < n; i++) { if (m.bass.low[i] > .05) hot++; if (m.bass.low[i] > .05 && m.drums.low[i] > .05) both++; } if (hot && both / n > .14) out.push({ id: 'low', text: `Kick and bass share the low end ${Math.round(both / n * 100)}% of the time.`, fix: 'Lower the bass by 2 dB', apply: set('bass', t => ({ gain: t.gain * .794 })) }); }
  for (const t of audible) { const d = db(m[t.id].rms) - avg; if (d > 7.5) out.push({ id: `loud-${t.id}`, text: `${partName(t.id)} sit${t.id === 'drums' || t.id === 'chords' ? '' : 's'} ${d.toFixed(1)} dB above the average part.`, fix: 'Lower by 3 dB', apply: set(t.id, x => ({ gain: x.gain * .708 })) }); if (t.id !== 'air' && d < -8.5) out.push({ id: `soft-${t.id}`, text: `${partName(t.id)} ${t.id === 'drums' || t.id === 'chords' ? 'are' : 'is'} ${(-d).toFixed(1)} dB below the average part.`, fix: 'Raise by 3 dB', apply: set(t.id, x => ({ gain: Math.min(1.5, x.gain * 1.41) })) }); }
  if (m.chords && m.melody && db(m.chords.rms) - db(m.melody.rms) > 3.5) out.push({ id: 'mask', text: 'Chords cover the melody.', fix: 'Soften the chords’ top end', apply: set('chords', t => ({ cutoff: (t.cutoff ?? 0) - 24 })) });
  if (db(m.master.peak) < -5) out.push({ id: 'room', text: `The mix leaves ${(-db(m.master.peak) - 1).toFixed(1)} dB unused.`, fix: 'Raise every part by 2 dB', apply: q => ({ ...q, tracks: q.tracks.map(t => ({ ...t, gain: Math.min(1.5, t.gain * 1.26) })) }) });
  void T; return out;
}
/** Which scene suits a recording: density of transients and spectral balance decide. */
export const sceneFor = ({ density, low, high }) => density > 2.1 ? low > high ? 'resonance' : 'orrery' : density < .7 || low + high < .5 && density < 1.2 ? 'halo' : 'ink';
