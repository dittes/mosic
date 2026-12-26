import { h, s, icon, btn, fill, slider, select } from './dom.js';
import { BAR, STEP, clamp, newSeed, plural } from '../core/util.js';
import { PARTS, PALETTES, PATCHES, partName } from '../music/palettes.js';
import { parseKey, noteName, fromIndex, toIndex, ROOTS, SCALES, DRUMS, drumOf } from '../music/theory.js';
import { audibleEvents, barProtected } from '../music/composer.js';
import { editTrack, setMix } from '../core/store.js';
import { strip } from './ink.js';

export const LENGTHS = [[240, 'sixteenth note'], [480, 'eighth note'], [720, 'dotted eighth'], [960, 'quarter note'], [1440, 'dotted quarter'], [1920, 'half note'], [2880, 'dotted half'], [3840, 'whole note'], [7680, 'two bars']];
export const lengthName = t => LENGTHS.reduce((a, b) => Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a)[1];
export const where = t => [Math.floor(t / BAR) + 1, Math.floor((t % BAR + 60) / STEP) % 16 + 1];
export const describe = (p, id, e) => { const [b, st] = where(e.tick); return `Bar ${b}, step ${st}, ${id === 'drums' ? drumOf(e.midi).name : `${noteName(e.midi, parseKey(p.key))}, ${lengthName(e.length)}`}`; };

/* ---------- part list and tools ---------- */
export function Parts(app) {
  const host = document.getElementById('parts');
  return { update() {
    const p = app.store.project;
    fill(host, h('div', { class: 'row nowrap fold' }, btn(document.body.classList.contains('fold') ? 'Show part names' : 'Hide part names', () => { document.body.classList.toggle('fold'); app.layout(); app.refresh(); }, { i: 'fold', icon: true, cls: 'flat', k: 'fold' })),
      PARTS.map(({ id, name, hue }) => { const t = p.tracks.find(x => x.id === id), on = app.part === id && !app.tool; return h('div', { class: `part ${on ? 'on' : ''}`, style: `--hue:${hue}` },
        h('button', { class: 'pick', type: 'button', 'data-k': `part-${id}`, 'aria-current': on ? 'true' : null, 'aria-label': `${name}${t.pinned ? ', pinned' : ''}${t.mute ? ', muted' : ''}${t.solo ? ', solo' : ''}`, onclick: () => app.setPart(id) }, icon(id, 'mark'), h('span', {}, name), h('span', { class: 'flags' }, t.pinned && icon('pin'), t.mute && icon('mute'), t.solo && icon('solo'))),
        h('div', { class: 'acts' }, btn(`Pin ${name}`, () => app.pin(id), { i: 'pin', icon: true, pressed: t.pinned, k: `pin-${id}`, title: 'Pin: keep this part when making a new take' }), btn(`Mute ${name}`, () => app.mix(id, { mute: !t.mute }, 'Mute'), { i: 'mute', icon: true, pressed: t.mute, k: `mute-${id}` }), btn(`Solo ${name}`, () => app.mix(id, { solo: !t.solo }, 'Solo'), { i: 'solo', icon: true, pressed: t.solo, k: `solo-${id}` }), btn(`Reroll ${name}`, () => app.reroll(id), { i: 'dice', icon: true, k: `re-${id}`, title: 'Reroll only this part' }))); }),
      h('h2', {}, 'Whole piece'),
      [['terrain', 'Terrain', 'Mix over time'], ['board', 'Storyboard', 'Arrange sections'], ['pads', 'Play surface', 'Improvise']].map(([id, name, tip]) => h('button', { type: 'button', class: 'btn tool', 'aria-pressed': String(app.tool === id), 'data-k': id, title: tip, onclick: () => app.setTool(app.tool === id ? null : id) }, icon(id), h('span', {}, name))));
  } };
}

/* ---------- bar strip ---------- */
export function mini(p, id, from, bars, cls = '') {
  const t = p.tracks.find(x => x.id === id), L = bars * BAR, ev = audibleEvents(p, t).filter(e => e.tick >= from * BAR && e.tick < (from + bars) * BAR), hue = PARTS.find(x => x.id === id).hue; let lo = 127, hi = 0; for (const e of t.events) { lo = Math.min(lo, e.midi); hi = Math.max(hi, e.midi); }
  return s('svg', { viewBox: '0 0 100 30', preserveAspectRatio: 'none', 'aria-hidden': 'true', class: cls }, ev.map(e => s('rect', { x: (e.tick - from * BAR) / L * 100, width: Math.max(1.4, e.length / L * 100 - .6), y: id === 'drums' ? 24 - DRUMS.indexOf(drumOf(e.midi)) * 7.500 : 26 - (e.midi - lo) / Math.max(1, hi - lo) * 24, height: 3, rx: .6, fill: hue })));
}
export function bars(app, { single = true, onpick }) {
  const p = app.store.project, w = app.ink.win, a = single ? app.bar : Math.floor(w.start / BAR), b = single ? app.bar : Math.ceil((w.start + w.len) / BAR) - 1, t = p.tracks.find(x => x.id === app.part);
  return h('div', { class: 'bars', role: 'group', 'aria-label': 'Bars' }, Array.from({ length: p.bars }, (_, i) => h('button', { type: 'button', class: i >= a && i <= b ? 'in' : '', 'data-k': `bar${i}`, 'data-bar': i, 'aria-label': `Bar ${i + 1}${barProtected(t, i) ? ', pinned' : ''}`, 'aria-current': i >= a && i <= b ? 'true' : null, 'aria-pressed': app.marking || app.marked.size ? String(app.marked.has(i)) : null, onclick: e => { if (app.marking || e.shiftKey) { app.marked.has(i) ? app.marked.delete(i) : app.marked.add(i); app.refresh(); } else onpick(i); } }, h('b', {}, i + 1), barProtected(t, i) && h('em', {}, icon('pin')), mini(p, app.part, i, 1))));
}

/* ---------- inspector ---------- */
export function Inspector(app) {
  const host = document.getElementById('inspector'), P = () => app.store.project, T = () => app.store.track(app.part), opened = { note: true, change: true, sound: false, compose: true, piece: false };
  const sec = (id, title, ...kids) => { const d = h('details', { open: opened[id] }, h('summary', { 'data-k': `sum-${id}` }, title), h('div', { class: 'stack' }, kids)); d.addEventListener('toggle', () => { opened[id] = d.open; }); return d; };
  const wild = slider({ label: 'How different', k: 'wild', fmt: v => v < 34 ? `Close, ${v}%` : v > 74 ? `Wild, ${v}%` : `${v}%`, get: () => app.wild, set: v => { app.wild = v; } }),
    gain = slider({ label: 'Level', k: 'gain', max: 150, fmt: v => v ? `${(20 * Math.log10(v / 100)).toFixed(1)} dB` : 'Off', get: () => Math.round(T().gain * 100), set: v => app.mix(app.part, { gain: v / 100 }, 'Level', true) }),
    pan = slider({ label: 'Position', k: 'pan', min: -100, fmt: v => v ? `${Math.abs(v)}% ${v < 0 ? 'left' : 'right'}` : 'Centre', get: () => Math.round(T().pan * 100), set: v => app.mix(app.part, { pan: v / 100 }, 'Position', true) }),
    cut = slider({ label: 'Tone', k: 'cut', min: -100, fmt: v => v ? `${v > 0 ? 'Brighter' : 'Darker'} ${Math.abs(v)}` : 'As designed', get: () => T().cutoff ?? 0, set: v => app.mix(app.part, { cutoff: v }, 'Tone', true) }),
    tempo = slider({ label: 'Tempo', k: 'tempo', min: 50, max: 180, fmt: v => `${v} BPM`, get: () => Math.round(P().tempo), set: v => app.store.commit('Tempo', { ...P(), tempo: v }, { merge: 'tempo' }) });
  const head = h('div'), note = h('div', { class: 'stack' }), change = h('div', { class: 'stack' }), snd = h('div'), compose = h('div', { class: 'stack' }), piece = h('div', { class: 'stack' });
  const grip = h('div', { class: 'grip' }); host.append(grip, head, sec('note', 'Selected note', note), sec('change', 'Change this part', wild, change), sec('sound', 'Sound', snd, gain, pan, cut), sec('compose', 'Compose', compose), sec('piece', 'Piece', piece, tempo)); const noteSec = host.children[2]; 
  sheet(host, grip, app);
  return { sync: [wild, gain, pan, cut, tempo], update() {
    const p = P(), t = T(), key = parseKey(p.key), ids = app.ink.sel, sel = t.events.filter(e => ids.has(e.id)), e = sel[0], marks = [...app.marked].filter(b => b < p.bars).sort((a, b) => a - b);
    fill(grip, h('strong', {}, app.tool ? 'Tools' : partName(app.part)), h('div', { class: 'row nowrap' }, btn('Reroll', () => app.reroll(app.part), { i: 'dice', k: 'g-re' }), btn('Pin', () => app.pin(app.part), { i: 'pin', icon: true, pressed: t.pinned, k: 'g-pin' }), btn(host.dataset.snap === 'full' ? 'Collapse panel' : 'Expand panel', () => host.cycle(), { i: host.dataset.snap === 'full' ? 'down' : 'up', icon: true, k: 'g-up' })));
    noteSec.hidden = !e;
    if (e) { const [b, st] = where(e.tick), upd = (label, x) => app.editNotes(label, n => strip({ ...n, ...x(n) })), lo = Math.floor(toIndex(e.midi, key)), opts = app.part === 'drums' ? DRUMS.map(d => [d.midi, d.name]) : Array.from({ length: 29 }, (_, i) => fromIndex(lo - 14 + i, key)).filter(m => m >= 24 && m <= 105).map(m => [m, noteName(m, key)]); if (!opts.some(o => o[0] === e.midi)) opts.push([e.midi, noteName(e.midi, key)]); opts.sort((a, b) => b[0] - a[0]);
      const len = LENGTHS.map(([v, n]) => [v, n[0].toUpperCase() + n.slice(1)]), near = LENGTHS.reduce((a, b) => Math.abs(b[0] - e.length) < Math.abs(a[0] - e.length) ? b : a)[0];
      fill(note, sel.length > 1 && h('p', { class: 'note' }, `${sel.length} notes selected. Changes move them together.`), h('div', { class: 'pair' }, select('Pitch', opts, e.midi, v => upd('Pitch', n => ({ midi: app.part === 'drums' ? +v : clamp(n.midi + +v - e.midi, 24, 105) })), { k: 'n-pitch', hide: false }), select('Length', len, near, v => upd('Length', n => ({ length: Math.min(+v - 20, p.bars * BAR - n.tick) })), { k: 'n-len', hide: false })),
        h('div', { class: 'pair' }, h('label', { class: 'lab' }, 'Bar', h('input', { class: 'field num', type: 'number', min: 1, max: p.bars, value: b, 'data-k': 'n-bar', onchange: ev => { const d = (clamp(+ev.target.value || b, 1, p.bars) - b) * BAR; upd('Position', n => ({ tick: clamp(n.tick + d, 0, p.bars * BAR - 60) })); } })), h('label', { class: 'lab' }, 'Step', h('input', { class: 'field num', type: 'number', min: 1, max: 16, value: st, 'data-k': 'n-step', onchange: ev => { const d = (clamp(+ev.target.value || st, 1, 16) - st) * STEP; upd('Position', n => ({ tick: clamp(n.tick + d, 0, p.bars * BAR - 60) })); } }))),
        h('label', { class: 'lab' }, 'Strength (1–127)', h('input', { class: 'field num', type: 'number', min: 1, max: 127, value: e.velocity, 'data-k': 'n-vel', onchange: ev => { const d = clamp(+ev.target.value || e.velocity, 1, 127) - e.velocity; upd('Strength', n => ({ velocity: clamp(n.velocity + d, 1, 127) })); } })),
        h('div', { class: 'row' }, btn('Lower', () => app.ink.nudge(0, -1), { i: 'down', icon: true, k: 'n-dn' }), btn('Higher', () => app.ink.nudge(0, 1), { i: 'up', icon: true, k: 'n-up' }), btn('Earlier', () => app.ink.nudge(-1, 0), { i: 'left', icon: true, k: 'n-l' }), btn('Later', () => app.ink.nudge(1, 0), { i: 'right', icon: true, k: 'n-r' }), btn('Remove note', () => app.ink.remove(), { i: 'trash', icon: true, k: 'n-x' }))); }
    fill(change, h('div', { class: 'row' }, btn(app.marking ? 'Done choosing' : 'Choose bars', () => { app.marking = !app.marking; if (!app.marking && !marks.length) app.marked.clear(); app.refresh(); }, { pressed: app.marking, k: 'mark' }), marks.length > 0 && btn('Clear', () => { app.marked.clear(); app.marking = false; app.refresh(); }, { k: 'unmark' })),
      app.marking && !marks.length && h('p', { class: 'note' }, 'Tap the bars you want to change or pin.'),
      h('div', { class: 'row' }, btn(marks.length ? `Reroll ${plural(marks.length, 'bar')}` : 'Reroll part', () => app.reroll(app.part), { i: 'dice', k: 'i-re' }), marks.length > 0 && btn(marks.every(b => t.pinBars?.includes(b)) ? 'Unpin bars' : 'Pin bars', () => app.pinBars(app.part, marks), { i: 'pin', k: 'i-pb' })), t.pinned && h('p', { class: 'note' }, 'This part is pinned. New takes and rerolls leave it alone. You can still edit it by hand.'));
    fill(snd, select('Instrument', Object.entries(PATCHES).filter(([, v]) => v.part === app.part).map(([k, v]) => [k, `${v.name} · ${v.tags}`]), t.patch, v => { app.store.commit('Instrument', editTrack(P(), app.part, x => ({ ...x, patch: v }))); app.demo(); }, { k: 'patch', hide: false }));
    fill(compose, h('div', { class: 'row' }, app.part !== 'drums' && btn('Answer me', () => app.answer(), { k: 'c-an', title: 'Write a two-bar reply in empty space' }), btn('Grow to 32 bars', () => app.grow(), { k: 'c-gr' }), btn(app.drifting ? 'Keep this' : 'Drift', () => app.drift(), { pressed: app.drifting, k: 'c-dr', title: 'Change one small thing every eight bars' })),
      app.drifting && h('p', { class: 'note' }, `Drifting. ${plural(app.drifts.length, 'variation')} so far.`), app.drifts.length > 0 && select('Earlier variations', [['', 'Go back to a variation'], ...app.drifts.map((d, i) => [i, `${d.label}`])], '', v => v !== '' && app.keepDrift(+v), { k: 'c-dh' }),
      h('div', { class: 'row' }, btn('Quick settings', () => app.quick(), { k: 'c-q' }), btn('Rescue this mix', () => app.rescue(), { k: 'c-m' })), app.fit && h('div', { class: 'stack' }, h('p', { class: 'note' }, 'Fit my drawing pulls the notes you just drew toward the chords.'), app.fit.el));
    fill(piece, h('div', { class: 'pair' }, select('Key', ROOTS.map(r => [r, r]), p.key.split(' ')[0], v => app.setKey(`${v} ${key.scale}`), { k: 'key', hide: false }), select('Scale', Object.keys(SCALES).map(x => [x, x[0].toUpperCase() + x.slice(1)]), key.scale, v => app.setKey(`${p.key.split(' ')[0]} ${v}`), { k: 'scale', hide: false })), select('Palette', Object.entries(PALETTES).map(([k, v]) => [k, v.name]), p.palette, v => app.setPalette(v), { k: 'pal', hide: false }), h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: p.loop, 'data-k': 'loop', style: 'width:22px;height:22px;accent-color:#E0FF72', onchange: e => app.store.commit('Loop', { ...P(), loop: e.target.checked }) }), 'Loop the piece'));
    for (const x of this.sync) x.sync();
  } };
}
/** Bottom sheet with three resting heights. The arrow button does the same as the drag. */
function sheet(host, grip, app) {
  const H = () => ({ compact: 60, half: Math.round(innerHeight * .46), full: Math.round(innerHeight - 200) }); const set = n => { host.dataset.snap = n; host.style.setProperty('--sheet', `${H()[n]}px`); if (n === 'compact') host.scrollTop = 0; app.refresh(); };
  host.dataset.snap = 'compact'; host.cycle = () => set({ compact: 'half', half: 'full', full: 'compact' }[host.dataset.snap]); let d = null;
  grip.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; d = { y: e.clientY, h: host.offsetHeight }; grip.setPointerCapture(e.pointerId); host.classList.add('drag'); });
  grip.addEventListener('pointermove', e => { if (d) host.style.setProperty('--sheet', `${clamp(d.h + d.y - e.clientY, 60, innerHeight - 160)}px`); });
  const end = () => { if (!d) return; d = null; host.classList.remove('drag'); const h = host.offsetHeight; set(Object.entries(H()).sort((a, b) => Math.abs(a[1] - h) - Math.abs(b[1] - h))[0][0]); }; grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end); host.setSnap = set;
}

/* ---------- exact step list: the text twin of every canvas ---------- */
export function Detail(app) {
  const p = app.store.project, id = app.part, t = p.tracks.find(x => x.id === id), key = parseKey(p.key), a = app.bar, list = t.events.filter(e => Math.floor(e.tick / BAR) === a), aud = new Set(audibleEvents(p, t));
  const put = (e, x, label) => app.store.commit(label, editTrack(p, id, t => ({ ...t, events: t.events.map(n => n === e ? strip({ ...n, ...x }) : n).sort((a, b) => a.tick - b.tick) }))), num = (e, f, min, max, k, on, label) => h('input', { class: 'field num', type: 'number', min, max, value: f, 'aria-label': `${label}, ${describe(p, id, e)}`, 'data-k': `${e.id}-${k}`, onchange: v => on(clamp(Math.round(+v.target.value) || 0, min, max)) });
  const pitches = id === 'drums' ? DRUMS.map(d => [d.midi, d.name]) : (() => { const o = []; for (let i = 0; i < 80; i++) { const m = fromIndex(i, key); if (m >= 24 && m <= 105) o.push([m, noteName(m, key)]); } return o; })();
  return h('div', { class: 'wrap', tabindex: '0', role: 'region', 'aria-label': `${partName(id)}, bar ${a + 1}, exact notes` }, h('table', { class: 'steps' }, h('thead', {}, h('tr', {}, ['Step', 'Note', 'Length', 'Strength', 'Timing', ''].map(x => h('th', { scope: 'col' }, x || h('span', { class: 'sr' }, 'Remove'))))),
    h('tbody', {}, list.map(e => { const [, st] = where(e.tick), grid = a * BAR + (st - 1) * STEP, opts = pitches.some(x => x[0] === e.midi) ? pitches : [...pitches, [e.midi, noteName(e.midi, key)]].sort((x, y) => x[0] - y[0]); return h('tr', { class: app.ink.sel.has(e.id) ? 'on' : '' }, h('td', {}, num(e, st, 1, 16, 's', v => put(e, { tick: clamp(e.tick + (v - st) * STEP, 0, p.bars * BAR - 60) }, 'Position'), 'Step')), h('td', {}, select(`Note, ${describe(p, id, e)}`, opts, e.midi, v => { put(e, { midi: +v }, 'Pitch'); app.engine.audition(id, +v, e.velocity, .3); }, { k: `${e.id}-m` })), h('td', {}, id === 'drums' ? h('span', { class: 'note' }, 'Hit') : select(`Length, ${describe(p, id, e)}`, LENGTHS.map(([v, n]) => [v, n]), LENGTHS.reduce((q, b) => Math.abs(b[0] - e.length) < Math.abs(q[0] - e.length) ? b : q)[0], v => put(e, { length: Math.min(+v - 20, p.bars * BAR - e.tick) }, 'Length'), { k: `${e.id}-l` })), h('td', {}, num(e, e.velocity, 1, 127, 'v', v => put(e, { velocity: v }, 'Strength'), 'Strength')), h('td', {}, num(e, e.tick - grid, -119, 119, 't', v => put(e, { tick: clamp(grid + v, 0, p.bars * BAR - 60) }, 'Timing'), 'Timing in ticks')), h('td', {}, h('div', { class: 'row nowrap' }, !aud.has(e) && h('span', { class: 'note' }, 'Silent at this energy'), btn(`Remove ${describe(p, id, e)}`, () => app.store.commit('Remove note', editTrack(p, id, t => ({ ...t, events: t.events.filter(n => n !== e) }))), { i: 'trash', icon: true, cls: 'flat', k: `${e.id}-x` })))); }),
      h('tr', {}, h('td', { colSpan: 6 }, h('div', { class: 'row' }, btn('Add a note', () => app.addNote(a), { i: 'plus', k: 'add' }), !list.length && h('span', { class: 'note' }, 'This bar is empty.')))))));
}
export { newSeed };
