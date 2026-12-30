// Run: npm test. The playable worlds: what they play is repeatable and never depends on how time is sliced.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stream, BAR, STEP } from '../js/core/util.js';
import { Mandala } from '../js/worlds/mandala.js';
import { Strings } from '../js/worlds/strings.js';
import { Pond } from '../js/worlds/pond.js';
import { model } from '../js/audio/struck.js';

const host = asp => ({ asp, top: .12, area: { x: 0, y: .12, w: asp, h: .7, cx: asp / 2, cy: .47, r: Math.min(.32, asp * .45), clear: asp } });
const fresh = (C, h, saved) => { const w = new C(h); w.load(saved); return w; };
const play = (w, n, step) => { const out = []; for (let a = 0; a < n; a += step) out.push(...w.notes(a, a + step)); return out.map(q => `${q.t}|${q.i}|${q.p.toFixed(4)}`).sort(); };

for (const C of [Mandala, Strings, Pond]) for (const asp of [.46, 1.6]) test(`${C.title} at ${asp}: 100 designs play, repeat and stay in range`, () => {
  for (let s = 1; s <= 100; s++) {
    const h = host(asp), w = new C(h); w.seed(stream(s, 'world')); const saved = w.save(), copy = new C(h), third = new C(h); copy.load(JSON.parse(JSON.stringify(saved))); third.load(saved);
    const all = []; for (let a = 0; a < BAR * 4; a += STEP) all.push(...third.notes(a, a + STEP));
    assert.ok(all.length >= 6, `seed ${s}: ${all.length} notes`); for (const q of all) assert.ok(q.p >= 0 && q.p <= 1 && q.v > 0 && q.v <= 1 && q.len > 0 && Number.isFinite(q.t));
    assert.deepEqual(copy.save(), saved); assert.deepEqual(play(copy, BAR * 4, 60), play(fresh(C, h, saved), BAR * 4, 240), `seed ${s}`);
  }
});
test('damaged saves are ignored', () => { for (const C of [Mandala, Strings, Pond]) for (const bad of [null, 5, { s: 4, l: 'x' }, { s: [[1]], l: [null], w: [[NaN, 1]] }]) { const w = new C(host(1.6)); w.load(bad); w.notes(0, BAR); } });
test('modelled notes are finite, centred and die away', () => { for (const k of ['harp', 'marimba', 'crystal']) for (const m of [48, 69, 90]) { const d = model(k, m, 24000)[0]; let a = 0, b = 0, n = d.length >> 2; for (const x of d) assert.ok(Number.isFinite(x)); for (let i = 0; i < n; i++) { a += d[i] ** 2; b += d[d.length - 1 - i] ** 2; } assert.ok(a > 0 && b < a * .05, `${k} ${m}`); } });
