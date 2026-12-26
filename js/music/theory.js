import { clamp } from '../core/util.js';

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11], phrygian: [0, 1, 3, 5, 7, 8, 10],
};
const LETTERS = 'CDEFGAB', NATURAL = [0, 2, 4, 5, 7, 9, 11];
export const ROOTS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const pcOf = n => {
  let v = NATURAL[LETTERS.indexOf(n[0])];
  for (const c of n.slice(1)) v += c === '♯' || c === '#' ? 1 : c === '♭' || c === 'b' ? -1 : 0;
  return (v + 12) % 12;
};
const cache = new Map();

/** "D minor" -> { root, scale, pcs, spell } */
export function parseKey(name) {
  const hit = cache.get(name); if (hit) return hit;
  const m = /^([A-G][♯♭#b]?) (\w+)$/.exec(name || '');
  if (!m || !SCALES[m[2]]) return parseKey('D minor');
  const root = pcOf(m[1]), intervals = SCALES[m[2]];
  const pcs = intervals.map(i => (root + i) % 12);
  const spell = {}, start = LETTERS.indexOf(m[1][0]);
  pcs.forEach((pc, i) => {
    const L = (start + i) % 7; let d = ((pc - NATURAL[L]) % 12 + 12) % 12; if (d > 6) d -= 12;
    spell[pc] = LETTERS[L] + (d > 0 ? '♯'.repeat(d) : '♭'.repeat(-d));
  });
  const key = { name, root, scale: m[2], intervals, pcs, spell };
  cache.set(name, key); return key;
}
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
export const pcName = (pc, key) => key.spell[pc] ?? FLAT[pc];
export const noteName = (midi, key) => {
  const n = pcName(midi % 12, key);
  let o = Math.floor(midi / 12) - 1;
  if (n.startsWith('C♭')) o++; if (n.startsWith('B♯')) o--;
  return n + o;
};
export const DRUMS = [
  { id: 'kick', name: 'Kick', midi: 36 }, { id: 'snare', name: 'Snare', midi: 38 },
  { id: 'hat', name: 'Hat', midi: 42 }, { id: 'perc', name: 'Percussion', midi: 75 },
];
export const drumOf = midi => DRUMS.find(d => d.midi === midi) ?? DRUMS[3];

/** Position on the endless scale ladder; off-scale notes get a fractional index. */
export function toIndex(midi, key) {
  const rel = midi - key.root, oct = Math.floor(rel / 12), pc = rel - oct * 12;
  for (let i = 6; i >= 0; i--) if (key.intervals[i] <= pc) {
    const next = i === 6 ? 12 : key.intervals[i + 1];
    return oct * 7 + i + (pc - key.intervals[i]) / (next - key.intervals[i]);
  }
  return oct * 7;
}
export const fromIndex = (i, key) => key.root + 12 * Math.floor(i / 7) + key.intervals[((i % 7) + 7) % 7];
export const snap = (midi, key) => fromIndex(Math.round(toIndex(midi, key)), key);
export const inKey = (midi, key) => key.pcs.includes(((midi % 12) + 12) % 12);

export function chordPcs(key, chord) {
  const n = chord.ext === 9 ? 5 : chord.ext === 7 ? 4 : 3, out = [];
  for (let i = 0; i < n; i++) out.push(key.pcs[(chord.degree + i * 2) % 7]);
  return out;
}
export function chordQuality(key, degree) {
  const [r, t, f] = chordPcs(key, { degree }).map(Number), a = (t - r + 12) % 12, b = (f - r + 12) % 12;
  return b === 6 ? 'dim' : b === 8 ? 'aug' : a === 3 ? 'min' : 'maj';
}
export function chordName(key, chord) {
  const pcs = chordPcs(key, chord), q = chordQuality(key, chord.degree);
  let s = pcName(pcs[0], key) + { maj: '', min: 'm', dim: '°', aug: '+' }[q];
  if (chord.ext) {
    const sev = (pcs[3] - pcs[0] + 12) % 12;
    if (q === 'dim') s = pcName(pcs[0], key) + (sev === 10 ? 'm7♭5' : '°7');
    else s += (sev === 11 ? 'maj' : '') + chord.ext;
    if (chord.ext === 9) {
      const nine = (pcs[4] - pcs[0] + 12) % 12;
      if (nine === 1) s = s.replace(/9$/, '7♭9');
    }
  }
  return s;
}
export const ROMAN = (key, d) => {
  const q = chordQuality(key, d), r = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'][d];
  return q === 'min' ? r.toLowerCase() : q === 'dim' ? r.toLowerCase() + '°' : r;
};
const MOOD_MAJ = ['Home', 'Leaning', 'Tender', 'Open', 'Bright pull', 'Wistful', 'On edge'];
const MOOD_MIN = ['Home', 'Uneasy', 'Hopeful', 'Drifting', 'Tense', 'Warm', 'Rising'];
export const mood = (key, d) => (chordQuality(key, 0) === 'min' ? MOOD_MIN : MOOD_MAJ)[d];

/** Closest voicing to `prev`: little movement, no muddy low intervals. */
export function voice(prev, pcs, lo = 52, hi = 76, want = 4) {
  // With more tones than voices the fifth goes first, then the root (the bass has it).
  let set = pcs.slice();
  if (set.length > want) set.splice(2, 1);
  if (set.length > want) set.splice(0, 1);
  const target = prev?.length ? prev.reduce((a, b) => a + b, 0) / prev.length : (lo + hi) / 2 - 1;
  let best = null, bestCost = Infinity;
  for (let inv = 0; inv < set.length; inv++) for (let oct = 3; oct <= 6; oct++) {
    const v = []; let last = -1;
    for (let i = 0; i < set.length; i++) {
      let m = set[(inv + i) % set.length] + oct * 12;
      while (m <= last) m += 12;
      v.push(m); last = m;
    }
    for (const w of [v, drop2(v)]) {
      if (w[0] < lo || w[w.length - 1] > hi) continue;
      let cost = Math.abs(w.reduce((a, b) => a + b, 0) / w.length - target) * .6;
      if (prev?.length) for (const n of w) cost += Math.min(...prev.map(p => Math.abs(p - n)));
      for (let i = 1; i < w.length; i++) {
        const gap = w[i] - w[i - 1];
        if (w[i - 1] < 55 && gap < 5) cost += 6;
        if (gap === 1) cost += 3;
      }
      if (cost < bestCost) { bestCost = cost; best = w; }
    }
  }
  return best ?? set.map(p => clamp(p + 60, lo, hi)).sort((a, b) => a - b);
}
const drop2 = v => v.length < 4 ? v : [v[v.length - 2] - 12, ...v.slice(0, -2), v[v.length - 1]].sort((a, b) => a - b);
