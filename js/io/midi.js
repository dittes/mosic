import { audibleEvents } from '../music/composer.js';
import { TPQ, BAR } from '../core/util.js';
import { partName } from '../music/palettes.js';
const PROGRAM = { 'muted@1': 32, 'sub@1': 38, 'hull@1': 43, 'felt@1': 4, 'clip@1': 81, 'bowed@1': 92, 'glass@1': 11, 'neon@1': 80, 'bell@1': 14, 'breath@1': 91, 'wire@1': 99, 'mist@1': 94 };
const CH = { drums: 9, bass: 0, chords: 1, melody: 2, air: 3 };
const vlq = n => { const o = [n & 127]; while (n >>= 7) o.unshift((n & 127) | 128); return o; };
const str = s => [...new TextEncoder().encode(s)];
const chunk = (id, data) => [...str(id), data.length >>> 24, (data.length >> 16) & 255, (data.length >> 8) & 255, data.length & 255, ...data];
const meta = (t, d) => [0, 255, t, ...vlq(d.length), ...d];

/** Type 1 standard MIDI file: a tempo track, then one track per part. */
export function midiFile(p) {
  const us = Math.round(6e7 / p.tempo), end = p.bars * BAR;
  const head = [...meta(3, str(p.title)), ...meta(0x51, [us >> 16, (us >> 8) & 255, us & 255]), ...meta(0x58, [4, 2, 24, 8]), ...vlq(end), 255, 0x2f, 0];
  const tracks = p.tracks.map(t => {
    const ch = CH[t.id], ev = [];
    for (const e of audibleEvents(p, t)) ev.push([e.tick, 1, 0x90 | ch, e.midi, e.velocity], [e.tick + e.length, 0, 0x80 | ch, e.midi, 64]);
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const d = [...meta(3, str(partName(t.id)))]; if (ch !== 9) d.push(0, 0xc0 | ch, PROGRAM[t.patch] ?? 0);
    let last = 0; for (const [tick, , s, n, v] of ev) { d.push(...vlq(tick - last), s, n, v); last = tick; }
    d.push(...vlq(Math.max(0, end - last)), 255, 0x2f, 0); return d;
  });
  return new Blob([new Uint8Array([...chunk('MThd', [0, 1, 0, tracks.length + 1, TPQ >> 8, TPQ & 255]), ...chunk('MTrk', head), ...tracks.flatMap(t => chunk('MTrk', t))])], { type: 'audio/midi' });
}
