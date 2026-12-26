import { h, s, fill, btn, slider } from './dom.js';
import { BAR, clamp, uid } from '../core/util.js';
import { DRUMS } from '../music/theory.js';
import { audible, barProtected, sortEvents } from '../music/composer.js';
import { editTrack } from '../core/store.js';
import { strip } from './ink.js';
const HUE = { kick: '#FF8067', snare: '#F2EADB', hat: '#A596FF', perc: '#6FA8FF' }, R = [38, 56, 74, 92];
const pt = (r, f) => [Math.sin(f * Math.PI * 2) * r, -Math.cos(f * Math.PI * 2) * r];
export const spread = (k, n) => Array.from({ length: n }, (_, i) => (i * k) % n < k); // evenly spaced, first hit on one

/** One revolution is one bar. The rings and the pad row edit the same events. */
export function Orbit(app) {
  const host = h('div', { class: 'orbit' }), svg = s('svg', { class: 'o', viewBox: '-104 -104 208 208', role: 'img', 'aria-label': 'Four rings: kick, snare, hat and percussion. The pads below edit the chosen ring.' }), pads = h('div', { class: 'stack' }); host.append(svg, pads); let spoke, drag = null, nodes = [], lastStep = -1;
  const P = () => app.store.project, D = p => p.tracks.find(t => t.id === 'drums'), n = (p, id) => p.rings[id], pos = (k, n) => Math.round(k * BAR / n);
  const targets = (p, t) => app.everyBar ? Array.from({ length: p.bars }, (_, b) => b).filter(b => b === app.bar || !barProtected(t, b)) : [app.bar];
  const slotOf = (e, N) => Math.round((e.tick % BAR) / BAR * N) % N;
  function toggle(id, k) {
    const p = P(), t = D(p), N = n(p, id), midi = DRUMS.find(d => d.id === id).midi, at = pos(k, N), here = t.events.find(e => Math.floor(e.tick / BAR) === app.bar && e.midi === midi && slotOf(e, N) === k), on = here && audible(p, t, here), bars = targets(p, t);
    const next = editTrack(p, 'drums', t => { let ev = t.events; for (const b of bars) { const has = ev.filter(e => Math.floor(e.tick / BAR) === b && e.midi === midi && slotOf(e, N) === k); if (on) ev = ev.filter(e => !has.includes(e)); else if (has.length) ev = ev.map(e => has.includes(e) ? strip(e) : e); else ev = [...ev, { id: uid('u'), tick: b * BAR + at, length: 120, midi, velocity: k ? 88 : 102 }]; } return { ...t, events: sortEvents([...ev]) }; });
    app.store.commit(on ? 'Remove hit' : 'Add hit', next, { say: `${DRUMS.find(d => d.id === id).name} step ${k + 1} ${on ? 'off' : 'on'}${bars.length > 1 ? ' in every bar' : ''}` }); if (!on) app.engine.audition('drums', midi, 80, .1);
  }
  function rotated(base, id, by) { const t = D(base), N = n(base, id), midi = DRUMS.find(d => d.id === id).midi, bars = new Set(targets(base, t)); return editTrack(base, 'drums', t => ({ ...t, events: sortEvents(t.events.map(e => { const b = Math.floor(e.tick / BAR); if (e.midi !== midi || !bars.has(b)) return e; const x = (((e.tick % BAR) + Math.round(by * BAR / N)) % BAR + BAR) % BAR; return { ...e, tick: b * BAR + Math.min(x, BAR - 1) }; })) })); }
  const rotate = by => app.store.commit('Rotate ring', rotated(P(), app.ring, by), { say: `Rotated ${by > 0 ? 'later' : 'earlier'}` });
  function doSpread(k, N) { const p = P(), id = app.ring, midi = DRUMS.find(d => d.id === id).midi, bars = targets(p, D(p)), set = new Set(bars), hits = spread(k, N); app.store.commit('Spread hits', { ...editTrack(p, 'drums', t => ({ ...t, events: sortEvents([...t.events.filter(e => e.midi !== midi || !set.has(Math.floor(e.tick / BAR))), ...bars.flatMap(b => hits.flatMap((on, i) => on ? [{ id: uid('u'), tick: b * BAR + pos(i, N), length: 120, midi, velocity: i ? 84 : 100 }] : []))]) })), rings: { ...p.rings, [id]: N } }, { merge: 'spread', say: `${k} hits over ${N} steps` }); }
  const at = e => { const r = svg.getBoundingClientRect(), q = 208 / Math.min(r.width, r.height), x = (e.clientX - r.left - r.width / 2) * q, y = (e.clientY - r.top - r.height / 2) * q; return { r: Math.hypot(x, y), f: ((Math.atan2(x, -y) / Math.PI / 2) + 1) % 1 }; };
  svg.addEventListener('pointerdown', e => { const q = at(e), i = R.reduce((a, r, i) => Math.abs(r - q.r) < Math.abs(R[a] - q.r) ? i : a, 0); if (Math.abs(R[i] - q.r) > 11 || drag) return; const id = DRUMS[i].id, N = n(P(), id); app.ring = id; drag = { id: e.pointerId, ring: id, f: q.f, slot: Math.round(q.f * N) % N, base: P(), by: 0, moved: false }; svg.setPointerCapture(e.pointerId); e.preventDefault(); });
  svg.addEventListener('pointermove', e => { if (!drag || drag.id !== e.pointerId) return; let d = at(e).f - drag.f; d -= Math.round(d); const by = Math.round(d * n(drag.base, drag.ring)); if (by !== drag.by && (drag.moved || Math.abs(d) > .03)) { drag.moved = true; drag.by = by; app.store.preview(rotated(drag.base, drag.ring, by)); } });
  svg.addEventListener('pointerup', e => { if (!drag || drag.id !== e.pointerId) return; const d = drag; drag = null; if (d.moved) app.store.commit('Rotate ring', P(), { say: 'Ring rotated' }); else toggle(d.ring, d.slot); app.refresh(); }); svg.addEventListener('pointercancel', () => { if (drag) { drag = null; app.store.revert(); } });
  let count = 4; const hits = slider({ label: 'Hits', k: 'o-h', min: 1, max: 24, get: () => count, set: v => { count = Math.min(v, n(P(), app.ring)); } }), steps = slider({ label: 'Steps', k: 'o-n', min: 3, max: 24, get: () => n(P(), app.ring), set: v => app.store.commit('Ring steps', { ...P(), rings: { ...P().rings, [app.ring]: v } }, { merge: 'steps' }) });
  const tools = h('div', { class: 'pane-card row', hidden: true }); tools.append(hits, steps, btn('Spread evenly', () => doSpread(Math.min(count, n(P(), app.ring)), n(P(), app.ring)), { k: 'o-s' })); for (const x of [hits, steps]) x.style.width = '160px';
  const rings = h('div', { class: 'row' }), grid = h('div', { class: 'pads', role: 'group' }); pads.append(rings, tools, grid);
  return { el: host, update() {
    const p = P(), t = D(p), parts = []; nodes = [];
    DRUMS.forEach((d, i) => { const N = n(p, d.id); parts.push(s('circle', { class: `ring ${app.ring === d.id ? 'on' : ''}`, r: R[i], style: `--h:${HUE[d.id]}` }), s('circle', { class: 'band', r: R[i] })); for (let k = 0; k < N; k++) { const [x, y] = pt(R[i], k / N); parts.push(s('circle', { class: `slot ${k % (N / 4) === 0 ? 'b' : ''}`, cx: x, cy: y, r: k % (N / 4) === 0 ? 1.7 : 1.1 })); }
      for (const e of t.events) if (e.midi === d.midi && Math.floor(e.tick / BAR) === app.bar) { const [x, y] = pt(R[i], (e.tick % BAR) / BAR), c = s('circle', { class: `hit ${audible(p, t, e) ? '' : 'q'}`, cx: x, cy: y, r: 3.2 + e.velocity / 127 * 3.4, style: `--h:${HUE[d.id]}` }); parts.push(c); } });
    spoke = s('line', { class: 'spoke', x1: 0, y1: -14, x2: 0, y2: -99 }); parts.push(spoke, s('text', { y: 0 }, `Bar ${app.bar + 1}`)); svg.replaceChildren(...parts);
    const N = n(p, app.ring), midi = DRUMS.find(d => d.id === app.ring).midi, here = t.events.filter(e => e.midi === midi && Math.floor(e.tick / BAR) === app.bar);
    fill(rings, h('div', { class: 'seg', role: 'group', 'aria-label': 'Ring' }, DRUMS.map(d => btn(d.id === 'perc' ? 'Perc' : d.name, () => { app.ring = d.id; app.refresh(); }, { pressed: app.ring === d.id, k: `r-${d.id}` }))), btn('Rotate earlier', () => rotate(-1), { i: 'left', icon: true, k: 'r-l' }), btn('Rotate later', () => rotate(1), { i: 'right', icon: true, k: 'r-r' }), btn('Every bar', () => { app.everyBar = !app.everyBar; app.refresh(); }, { pressed: app.everyBar, k: 'every', title: 'Edit the same step in every unpinned bar' }), btn('Spread', () => { tools.hidden = !tools.hidden; app.refresh(); }, { pressed: !tools.hidden, k: 'sp' })); hits.sync(); steps.sync();
    grid.style.setProperty('--n', N > 16 ? 12 : N); grid.style.setProperty('--h', HUE[app.ring]); grid.setAttribute('aria-label', `${DRUMS.find(d => d.id === app.ring).name}, bar ${app.bar + 1}`);
    fill(grid, Array.from({ length: N }, (_, k) => { const e = here.find(e => slotOf(e, N) === k), on = e && audible(p, t, e); return h('button', { type: 'button', class: `${k % 4 === 0 && N % 4 === 0 ? 'beat' : ''} ${e?.opt != null ? 'opt' : ''}`, 'aria-pressed': String(!!on), 'aria-label': `Step ${k + 1}`, 'data-k': `pad${k}`, onclick: () => toggle(app.ring, k) }, k + 1); })); lastStep = -1;
  }, tick(tick) { spoke?.setAttribute('transform', `rotate(${app.stillPos((tick % BAR) / BAR) * 360})`); const N = grid.children.length, k = app.engine.playing && Math.floor(tick / BAR) === app.bar ? Math.floor((tick % BAR) / BAR * N) : -1; if (k !== lastStep) { grid.children[lastStep]?.classList.remove('now'); grid.children[k]?.classList.add('now'); lastStep = k; } } };
}
export { clamp };
