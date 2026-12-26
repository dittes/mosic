import { h, s, fill, btn, select } from './dom.js';
import { BAR } from '../core/util.js';
import { parseKey, chordName, mood, ROMAN, chordPcs, voice } from '../music/theory.js';
import { PALETTES, partName } from '../music/palettes.js';
import { setChord, chordConflicts } from '../music/composer.js';
const ORDER = [0, 2, 4, 6, 1, 3, 5], C = ['#9280FF', '#6FA8FF', '#FF8067', '#7FA0FF', '#B58CFF', '#FF9C7A', '#5CC3DA'], RAD = 88;
/** Seven chords of the key; neighbours share two tones. Pull a petal outward to add colour tones. */
export function Garden(app) {
  const el = h('div', { class: 'garden' }), svg = s('svg', { class: 'g', viewBox: '-128 -112 256 224', role: 'group', 'aria-label': 'Chords in this key' }), foot = h('div', { class: 'pane-card stack' }); el.append(svg, foot); let pick = null, drag = null;
  const P = () => app.store.project; const cur = () => pick ?? P().chords[app.bar];
  const sound = c => { const p = P(), k = parseKey(p.key), [lo, hi] = PALETTES[p.palette].range.chords; app.engine.chord(voice(null, chordPcs(k, c), lo, hi)); };
  const place = (bar, c) => { const p = P(); app.bar = bar; app.store.commit(`Chord in bar ${bar + 1}`, setChord(p, bar, c), { say: `${chordName(parseKey(p.key), c)} placed in bar ${bar + 1}` }); pick = null; app.refresh(); };
  const choose = c => { pick = c; sound(c); app.refresh(); };
  const down = d => e => { if (drag) return; drag = { id: e.pointerId, d, x: e.clientX, y: e.clientY, ext: 0, moved: false }; svg.setPointerCapture(e.pointerId); e.preventDefault(); };
  svg.addEventListener('pointermove', e => { if (!drag || e.pointerId !== drag.id) return; const r = svg.getBoundingClientRect(), q = 224 / Math.min(r.height, r.width * .875), dist = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) * q; if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) drag.moved = true; const bar = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.dataset?.bar)?.dataset.bar; app.dropBar(bar); drag.bar = bar; const ext = dist > 122 ? 9 : dist > 106 ? 7 : 0; if (drag.moved && ext !== drag.ext) { drag.ext = ext; pick = { degree: drag.d, ext }; draw(); } });
  const end = e => { if (!drag || e.pointerId !== drag.id) return; const g = drag; drag = null; app.dropBar(null); if (e.type === 'pointercancel') { pick = null; app.refresh(); return; } const c = { degree: g.d, ext: g.moved ? g.ext : P().chords[app.bar].ext }; if (g.bar != null) place(+g.bar, { ...c, ext: P().chords[+g.bar].ext }); else choose(c); };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  function draw() {
    const p = P(), k = parseKey(p.key), now = cur(), base = p.chords[app.bar];
    const lead = pick && pick.degree !== base.degree ? (() => { const a = ORDER.indexOf(base.degree), b = ORDER.indexOf(pick.degree), q = i => { const t = i / 7 * Math.PI * 2; return [Math.sin(t) * 50, -Math.cos(t) * 50]; }; const [x, y] = q(a), [u, v] = q(b); return [s('path', { class: 'lead', d: `M${x} ${y}Q0 0 ${u} ${v}` })]; })() : [];
    const kids = ORDER.map((d, i) => { const a = i / 7 * 360, c = { degree: d, ext: now.degree === d ? now.ext : base.ext }, on = now.degree === d, bad = chordConflicts(p, app.bar, c).length > 0, t = a / 180 * Math.PI, len = on && c.ext ? RAD + (c.ext === 9 ? 18 : 9) : RAD, x = Math.sin(t) * 68, y = -Math.cos(t) * 68; const pressDown = down(d);
      return s('g', { class: `petal ${on ? 'on' : ''} ${bad ? 'bad' : ''}`, tabindex: 0, role: 'button', 'aria-pressed': String(on), 'aria-label': `${chordName(k, c)}, ${mood(k, d)}${bad ? ', clashes with a pinned part' : ''}`, 'data-k': `pet${d}`, style: `--c:${C[d]}`, onpointerdown: pressDown, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); choose(c); } } }, s('path', { transform: `rotate(${a})`, d: `M0 -22C-34 -44 -32 -${len} 0 -${len + 12}C32 -${len} 34 -44 0 -22Z` }), s('text', { class: 'n', x, y: y - 2 }, chordName(k, c)), s('text', { class: 'm', x, y: y + 9 }, mood(k, d))); });
    fill(svg, kids, lead, s('circle', { r: 17, fill: '#12131e', stroke: 'rgba(247,246,240,.3)' }), s('text', { class: 'm', 'text-anchor': 'middle', y: 3, fill: '#F7F6F0', style: 'font-size:9px;font-weight:650' }, `Bar ${app.bar + 1}`));
  }
  return { el, update() {
    const p = P(), k = parseKey(p.key), c = cur(), base = p.chords[app.bar], bad = chordConflicts(p, app.bar, c), same = c.degree === base.degree && c.ext === base.ext; draw();
    const prev = p.tracks[2].events.filter(e => e.tick < app.bar * BAR).slice(-4).map(e => e.midi), [lo, hi] = PALETTES[p.palette].range.chords, v = voice(prev, chordPcs(k, c), lo, hi), a = [...new Set(prev)].sort((x, y) => x - y), Y = m => 34 - (m - lo) / (hi - lo) * 30;
    fill(foot, h('div', { class: 'row' }, h('strong', { style: 'font-size:1.25rem' }, chordName(k, c)), h('span', { class: 'note' }, `${ROMAN(k, c.degree)} · ${mood(k, c.degree)}`), a.length > 0 && s('svg', { viewBox: '0 0 70 38', width: 84, height: 44, role: 'img', 'aria-label': 'Nearest voicing from the previous chord' }, v.map(m => { const q = a.reduce((x, y) => Math.abs(y - m) < Math.abs(x - m) ? y : x); return s('line', { x1: 6, x2: 64, y1: Y(q), y2: Y(m), stroke: '#9280FF', 'stroke-width': 1.4 }); }), a.map(m => s('circle', { cx: 6, cy: Y(m), r: 2.6, fill: '#F7F6F0' })), v.map(m => s('circle', { cx: 64, cy: Y(m), r: 2.6, fill: '#E0FF72' })))),
      bad.length > 0 && h('p', { class: 'note', style: 'color:#FF9C88' }, `Clashes with the pinned ${bad.map(x => partName(x).toLowerCase()).join(' and ')}. ${bad.includes('bass') ? 'The bass stays as it is.' : ''}`),
      h('div', { class: 'row' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'Added tones' }, [[0, 'Plain'], [7, 'Seventh'], [9, 'Ninth']].map(([x, t]) => btn(t, () => choose({ degree: c.degree, ext: x }), { pressed: c.ext === x, k: `ext${x}` }))), h('button', { type: 'button', class: 'primary small', disabled: same, 'data-k': 'use', onclick: () => place(app.bar, c) }, same ? `In bar ${app.bar + 1}` : `Use in bar ${app.bar + 1}`)));
  }, reset() { pick = null; } };
}
export { select };
