// Run: npm test. No packages needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { create, newTake, reroll, problems } from '../js/music/composer.js';
import { PALETTES } from '../js/music/palettes.js';
import { grow, applyQuick, quick, drift } from '../js/music/tools.js';
import { encode, decode } from '../js/io/link.js';
import { parseProject, MAX_BYTES } from '../js/core/schema.js';
import { midiFile } from '../js/io/midi.js';

const make = (palette, seed) => ({ ...create({ palette, seed }), id: 'p-test' });
const notes = p => JSON.stringify(p.tracks.map(t => t.events));

for (const palette of Object.keys(PALETTES)) test(`${palette}: 1,000 seeds are valid and repeatable`, () => {
  for (let i = 1; i <= 1000; i++) {
    const seed = i * 7919, p = make(palette, seed);
    assert.deepEqual(problems(p), [], `seed ${seed}`);
    if (i % 20 === 0) assert.equal(notes(p), notes(make(palette, seed)));
  }
});

test('a pinned melody survives 200 new takes', () => {
  let p = make('afterglow', 42);
  p = { ...p, tracks: p.tracks.map(t => t.id === 'melody' ? { ...t, pinned: true, pinEnergy: p.macros.energy } : t) };
  const before = JSON.stringify(p.tracks.find(t => t.id === 'melody').events), { key, tempo } = p;
  for (let i = 0; i < 200; i++) {
    p = newTake(p, i + 1).project;
    assert.equal(JSON.stringify(p.tracks.find(t => t.id === 'melody').events), before);
    assert.deepEqual([p.key, p.tempo], [key, tempo]);
    assert.deepEqual(problems(p), []);
  }
});

test('reroll changes only the named part', () => {
  const p = make('transit', 7), r = reroll(p, 'bass', { seed: 9, wild: .8 });
  for (const t of p.tracks) if (t.id !== 'bass') assert.deepEqual(r.project.tracks.find(x => x.id === t.id).events, t.events);
});

test('grow makes a valid 32-bar piece and drift changes one part', () => {
  for (let s = 1; s < 60; s++) {
    const p = make('still', s), g = grow(p); assert.equal(g.bars, 32); assert.deepEqual(problems(g), []);
    const d = drift(p, s); if (d) assert.equal(d.project.tracks.filter((t, i) => JSON.stringify(t.events) !== JSON.stringify(p.tracks[i].events)).length <= 1, true);
  }
});

test('remix links round-trip as a separate copy', async () => {
  for (const [k, s] of [['afterglow', 1], ['transit', 2], ['still', 3]]) {
    const p = make(k, s), e = await encode(p), q = await decode(e.code);
    assert.ok(e.code.length < 8192); assert.notEqual(q.id, p.id);
    const f = x => x.tracks.map(t => t.events.map(n => [n.tick, n.length, n.midi, n.velocity]));
    assert.deepEqual(f(q), f(p));
  }
  await assert.rejects(decode('not-a-link'));
});

test('project files are checked before use', () => {
  const good = make('afterglow', 5); assert.equal(notes(parseProject(JSON.stringify(good))), notes(good));
  assert.throws(() => parseProject('{oops')); assert.throws(() => parseProject('{}'));
  assert.throws(() => parseProject(' '.repeat(MAX_BYTES + 1)));
  assert.equal(parseProject(JSON.stringify({ ...good, tempo: 1e9 })).tempo, 200); // out-of-range settings are clamped
  const bad = structuredClone(good); bad.tracks[0].events[0].midi = 400; assert.throws(() => parseProject(JSON.stringify(bad))); // bad notes are refused
  assert.equal(parseProject(JSON.stringify({ ...good, schema: 99 })).future, true);
});

test('MIDI is a type 1 file', async () => {
  const b = new Uint8Array(await midiFile(make('afterglow', 5)).arrayBuffer());
  assert.equal(String.fromCharCode(...b.slice(0, 4)), 'MThd'); assert.equal(b[9], 1);
});

test('quick settings are deterministic', () => {
  const p = make('afterglow', 3), { chips } = quick('slow, warm, no drums');
  assert.ok(chips.length >= 3); assert.equal(JSON.stringify(applyQuick(p, chips, 1)), JSON.stringify(applyQuick(p, chips, 1)));
});
