import { BAR, STEP, clamp, uid } from '../core/util.js';
import { parseKey, toIndex, fromIndex, noteName, chordPcs, inKey } from '../music/theory.js';
import { PALETTES, partName, PARTS } from '../music/palettes.js';
import { audibleEvents, sortEvents } from '../music/composer.js';
import { editTrack } from '../core/store.js';

const S = 256, SPAN = 1.5; // curve samples across 1.5 screens
export const CIT = '224,255,114';

/* ---------- geometry, shared by the screen, stills and clips ---------- */
export function geometry(p, trackId, rect, win) {
  const key = parseKey(p.key), t = p.tracks.find(x => x.id === trackId), [a, b] = PALETTES[p.palette].range[trackId] ?? [60, 84];
  let lo = Math.floor(toIndex(a, key)), hi = Math.ceil(toIndex(b, key));
  for (const e of t.events) { const i = toIndex(e.midi, key); if (i < lo) lo = Math.floor(i); if (i > hi) hi = Math.ceil(i); }
  const g = { p, t, key, rect, win, lo, hi, notes: trackId === 'drums' ? [] : audibleEvents(p, t) };
  g.x = tick => rect.x + (tick - win.start) / win.len * rect.w; g.tick = x => win.start + (x - rect.x) / rect.w * win.len;
  g.yi = i => rect.y + rect.h * (1 - (i - lo) / (hi - lo)); g.y = m => g.yi(toIndex(m, key)); g.idx = y => clamp(Math.round(lo + (1 - (y - rect.y) / rect.h) * (hi - lo)), lo, hi); g.midi = y => fromIndex(g.idx(y), key);
  return g;
}
/** The line through the beads. Rests let the cloth sag a little. */
export function curveOf(g, out = new Float32Array(S), width = g.rect.w + g.rect.x * 2) {
  const N = g.notes, L = g.p.bars * BAR, base = g.rect.y + g.rect.h * .74; let k = 0;
  for (let i = 0; i < S; i++) {
    const x = ((i / (S - 1) - .5) * SPAN + .5) * width, t = g.tick(x);
    if (!N.length) { out[i] = base; continue; }
    while (k > 0 && N[k].tick > t) k--; while (k < N.length - 1 && N[k + 1].tick <= t) k++;
    let a = N[k], b = N[k + 1], at = a.tick, bt = b?.tick;
    if (t < N[0].tick) { b = N[0]; bt = b.tick; a = N[N.length - 1]; at = a.tick - L; } else if (!b) { b = N[0]; bt = b.tick + L; }
    const gap = bt - at, hold = at + Math.min(a.length * .62, gap * (gap <= STEP * 3 ? .12 : gap <= STEP * 5 ? .3 : .6)), y0 = g.y(a.midi), y1 = g.y(b.midi);
    if (t <= hold) out[i] = y0; else { const q = clamp((t - hold) / Math.max(1, bt - hold), 0, 1), s = q * q * (3 - 2 * q), rest = clamp((bt - at - a.length) / BAR, 0, 1); out[i] = y0 + (y1 - y0) * s + Math.sin(Math.PI * q) * rest * g.rect.h * .16; }
  }
  return out;
}
export const sampleCurve = (c, x, width) => { const f = clamp(((x / width - .5) / SPAN + .5) * (S - 1), 0, S - 1.001), i = f | 0; return c[i] + (c[i + 1] - c[i]) * (f - i); };

const beads = new Map();
function bead(r, vel, lit, hue) {
  const v = Math.round(vel / 16), k = `${Math.round(r)}|${v}|${lit}|${hue}`; if (beads.has(k)) return beads.get(k);
  const d = 3, R = r * d, s = Math.ceil(R * 5.2), c = Object.assign(document.createElement('canvas'), { width: s, height: s }), x = c.getContext('2d'), m = s / 2;
  const G = (r0, r1, st, ox = 0, oy = 0) => { const g = x.createRadialGradient(m + ox, m + oy, r0, m, m, r1); st.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
  x.fillStyle = G(0, R * 2.5, [[0, `rgba(${CIT},${lit ? .55 : .16})`], [.4, `rgba(${CIT},${lit ? .2 : .05})`], [1, `rgba(${CIT},0)`]]); x.fillRect(0, 0, s, s);
  x.beginPath(); x.arc(m, m, R, 0, 7); x.fillStyle = G(0, R, [[0, 'rgba(40,46,60,.62)'], [.72, 'rgba(18,20,34,.66)'], [.93, 'rgba(190,205,235,.42)'], [1, 'rgba(235,242,255,.85)']], 0, R * .1); x.fill();
  const q = R * (.2 + vel / 127 * .42); x.beginPath(); x.arc(m, m, q * 1.7, 0, 7); x.fillStyle = G(0, q * 1.7, [[0, lit ? '#fff' : `rgba(248,255,214,1)`], [.45, `rgba(${CIT},${lit ? 1 : .9})`], [1, `rgba(${CIT},0)`]]); x.fill();
  x.beginPath(); x.ellipse(m - R * .3, m - R * .48, R * .3, R * .15, -.6, 0, 7); x.fillStyle = 'rgba(255,255,255,.8)'; x.fill();
  beads.set(k, c); if (beads.size > 160) beads.delete(beads.keys().next().value); return c;
}
/** Paints line, beads and (while editing) lanes. No state of its own. */
export function paint(ctx, g, o) {
  const { rect, win, p, key } = g, { curve, width, edit = 0, tick = -1, sounding = null, sel = null, ys = null, alpha = 1, scale = 1, drawBeads = true } = o;
  ctx.save(); ctx.globalAlpha = alpha;
  if (edit > .01) {
    ctx.globalAlpha = alpha * edit;
    for (let bar = Math.floor(win.start / BAR); bar * BAR < win.start + win.len; bar++) { const x0 = Math.max(rect.x, g.x(bar * BAR)), x1 = Math.min(rect.x + rect.w, g.x((bar + 1) * BAR)), c = p.chords[bar]; if (!c) continue; const pcs = chordPcs(key, c); for (let i = g.lo; i <= g.hi; i++) if (pcs.includes(((fromIndex(i, key) % 12) + 12) % 12)) { ctx.fillStyle = 'rgba(146,128,255,.10)'; const h = Math.min(rect.h / (g.hi - g.lo) * .8, 18); ctx.fillRect(x0 + 1, g.yi(i) - h / 2, x1 - x0 - 2, h); } }
    ctx.font = `500 ${11 * scale}px "Hanken Grotesk",sans-serif`; ctx.textBaseline = 'middle'; const gap = rect.h / (g.hi - g.lo);
    for (let i = g.lo; i <= g.hi; i++) { const root = ((i % 7) + 7) % 7 === 0, y = Math.round(g.yi(i)) + .5; ctx.strokeStyle = root ? 'rgba(247,246,240,.24)' : 'rgba(247,246,240,.09)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(rect.x, y); ctx.lineTo(rect.x + rect.w, y); ctx.stroke(); if (gap > 13 || root) { ctx.fillStyle = root ? 'rgba(247,246,240,.9)' : 'rgba(247,246,240,.62)'; ctx.fillText(noteName(fromIndex(i, key), key), rect.x - 34, y); } }
    const st = win.len <= BAR * 2 ? STEP : win.len <= BAR * 4 ? STEP * 4 : BAR;
    for (let t = Math.ceil(win.start / st) * st; t <= win.start + win.len; t += st) { const x = Math.round(g.x(t)) + .5; ctx.strokeStyle = t % BAR === 0 ? 'rgba(247,246,240,.34)' : t % (STEP * 4) === 0 ? 'rgba(247,246,240,.17)' : 'rgba(247,246,240,.06)'; ctx.beginPath(); ctx.moveTo(x, rect.y - 8); ctx.lineTo(x, rect.y + rect.h + 8); ctx.stroke(); }
    ctx.globalAlpha = alpha;
  }
  // The seam
  const x0 = edit ? rect.x : 0, x1 = edit ? rect.x + rect.w : width, path = (a, b) => { ctx.beginPath(); for (let x = a; ; x += 4) { const q = Math.min(x, b); ctx.lineTo(q, sampleCurve(curve, q, width)); if (q >= b) break; } };
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; path(x0, x1);
  for (const [w, a] of [[14, .05], [6, .10], [1.6, .62]]) { ctx.lineWidth = w * scale; ctx.strokeStyle = `rgba(${CIT},${a})`; ctx.stroke(); }
  const vis = g.notes.filter(e => e.tick + e.length > win.start && e.tick < win.start + win.len), r = (rect.w / (win.len / STEP) > 26 ? 12 : width < 700 ? 9 : 10.5) * scale;
  for (const e of vis) { const a = clamp(g.x(e.tick), 0, width), b = clamp(g.x(e.tick + e.length) - 3, a + 1, width), on = sounding?.has(e.id); path(a, b); ctx.lineWidth = (on ? 7 : 5) * scale; ctx.strokeStyle = `rgba(${CIT},${on ? .5 : .24})`; ctx.stroke(); ctx.lineWidth = 2.4 * scale; ctx.strokeStyle = `rgba(250,255,225,${on ? 1 : .8})`; ctx.stroke(); }
  if (drawBeads) for (const e of vis) {
    if (e.tick < win.start - 1) continue; const x = g.x(e.tick), y = ys?.get(e.id) ?? g.y(e.midi), on = !!sounding?.has(e.id), R = r * (on ? 1.18 : 1), im = bead(R, e.velocity, on ? 1 : 0, 0), s = R * 5.2;
    ctx.drawImage(im, x - s / 2, y - s / 2, s, s); if (sel?.has(e.id)) { ctx.beginPath(); ctx.arc(x, y, R + 5, 0, 7); ctx.lineWidth = 2; ctx.strokeStyle = '#E0FF72'; ctx.stroke(); }
  }
  if (tick >= win.start && tick < win.start + win.len) { const x = g.x(tick), y = sampleCurve(curve, x, width), gr = ctx.createLinearGradient(0, y - rect.h * .5, 0, y + rect.h * .5); gr.addColorStop(0, 'rgba(247,246,240,0)'); gr.addColorStop(.5, 'rgba(247,246,240,.55)'); gr.addColorStop(1, 'rgba(247,246,240,0)'); ctx.strokeStyle = gr; ctx.lineWidth = 1.25 * scale; ctx.beginPath(); ctx.moveTo(x, y - rect.h * .5); ctx.lineTo(x, y + rect.h * .5); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 3.4 * scale, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); }
  ctx.restore();
}

/* ---------- the instrument ---------- */
export class Ink {
  constructor(canvas, store, engine, hooks) {
    Object.assign(this, { canvas, store, engine, hooks }); this.ctx = canvas.getContext('2d'); this.trackId = 'melody'; this.tool = 'reshape'; this.win = { start: 0, len: BAR * 4 }; this.rect = { x: 40, y: 100, w: 600, h: 260 }; this.sel = new Set(); this.sounding = new Map();
    this.curve = new Float32Array(S); this.goal = new Float32Array(S); this.ys = new Map(); this.edit = 0; this.editGoal = 0; this.strength = 88; this.tie = true; this.visible = true; this.fresh = true; this.trail = []; this.ghosts = null; this.active = true;
    for (const [n, f] of [['pointerdown', 'down'], ['pointermove', 'move'], ['pointerup', 'up'], ['pointercancel', 'cancel'], ['lostpointercapture', 'lost'], ['keydown', 'key']]) canvas.addEventListener(n, e => this[f](e));
    canvas.addEventListener('wheel', e => this.wheel(e), { passive: false }); canvas.addEventListener('contextmenu', e => { if (this.g) e.preventDefault(); });
  }
  geo() { const p = this.store.project; if (this._g && this._g.p === p && this._g.rect === this.rect && this._g.win === this.win && this._g.t.id === this.trackId) return this._g; return this._g = geometry(p, this.trackId, this.rect, this.win); }
  setTrack(id) { if (id === this.trackId) return; this.trackId = id; this.sel.clear(); this.ys.clear(); }
  setWindow(start, len = this.win.len) { const L = this.store.project.bars * BAR; len = Math.min(len, L); start = clamp(Math.round(start / (len < BAR ? len : Math.min(len, BAR))) * (len < BAR ? len : Math.min(len, BAR)), 0, Math.max(0, L - len)); if (start === this.win.start && len === this.win.len) return; this.win = { start, len }; this.hooks.window?.(); }
  get busy() { return !!this.gest; }
  get canEdit() { return this.active && !this.store.readonly && this.trackId !== 'drums'; }

  /* frame */
  update(dt, motion) {
    const g = this.geo(); this.width = this.canvas.clientWidth || 1; curveOf(g, this.goal, this.width);
    const k = this.fresh || this.gest || motion === 'still' ? 1 : 1 - Math.exp(-dt * 9); this.fresh = false;
    for (let i = 0; i < S; i++) this.curve[i] += (this.goal[i] - this.curve[i]) * k;
    for (const e of g.notes) { const y = g.y(e.midi), c = this.ys.get(e.id); this.ys.set(e.id, c == null || k === 1 ? y : c + (y - c) * k); }
    if (this.ys.size > g.notes.length + 200) { const ids = new Set(g.notes.map(e => e.id)); for (const i of this.ys.keys()) if (!ids.has(i)) this.ys.delete(i); }
    const eg = Math.max(this.editGoal, this.gest ? .75 : 0); this.edit += (eg - this.edit) * (motion === 'still' ? 1 : 1 - Math.exp(-dt * 10));
  }
  draw(dpr, tick, alpha = 1) {
    const c = this.canvas, w = c.clientWidth, h = c.clientHeight, W = Math.round(w * dpr), H = Math.round(h * dpr); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const x = this.ctx; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h); if (!this.visible || alpha <= .01) return;
    const g = this.geo(); paint(x, g, { curve: this.curve, width: w, edit: this.edit > .02 ? this.edit : 0, tick, sounding: this.sounding, sel: this.sel, ys: this.ys, alpha });
    if (this.ghosts) this.paintGhosts(x, g);
    if (this.trail.length > 1) { x.beginPath(); for (const [a, b] of this.trail) x.lineTo(a, b); x.lineWidth = 2; x.setLineDash([2, 6]); x.strokeStyle = 'rgba(255,255,255,.6)'; x.stroke(); x.setLineDash([]); }
    if (this.box) { x.strokeStyle = '#E0FF72'; x.fillStyle = `rgba(${CIT},.08)`; const b = this.box; x.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); x.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); }
  }
  paintGhosts(x, g) { x.save(); for (const e of this.ghosts) { const a = g.x(e.tick), y = g.y(e.midi), b = g.x(e.tick + e.length); x.globalAlpha = .75; x.strokeStyle = '#9280FF'; x.lineWidth = 3; x.setLineDash([5, 5]); x.beginPath(); x.moveTo(a, y); x.lineTo(b, y); x.stroke(); x.setLineDash([]); x.beginPath(); x.arc(a, y, 9, 0, 7); x.fillStyle = 'rgba(146,128,255,.4)'; x.fill(); x.lineWidth = 1.5; x.stroke(); } x.restore(); }
  /** Screen height of the cloth for a normalised device x. */
  curveNdc(nx, h = this.canvas.clientHeight || 1) { return 1 - 2 * sampleCurve(this.curve, (nx + 1) / 2 * this.width, this.width) / h; }

  /* hit testing */
  pt(e) { const r = this.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  near(x, y, rad = 26) { const g = this.geo(); let best = null, d = rad; for (const e of g.notes) { if (e.tick < g.win.start - 1 || e.tick >= g.win.start + g.win.len) continue; const q = Math.hypot(g.x(e.tick) - x, g.y(e.midi) - y); if (q < d) { d = q; best = e; } } return best; }
  vel(e) { return e.pointerType === 'pen' && e.pressure ? clamp(Math.round(24 + e.pressure * 103), 1, 127) : this.strength; }
  commitEvents(fn, label = '') { void label; return editTrack(this.gest?.base ?? this.store.project, this.trackId, t => ({ ...t, events: sortEvents(fn(t.events)) })); }

  down(e) {
    if (this.gest || e.button > 0) return; const [x, y] = this.pt(e); this.hooks.touch?.(e); if (!this.canEdit) { this.hooks.blocked?.(); return; }
    const r = this.rect; if (x < r.x - 24 || x > r.x + r.w + 24 || y < r.y - 40 || y > r.y + r.h + 40) return;
    const hit = this.near(x, y, e.pointerType === 'touch' ? 30 : 20); let tool = this.tool;
    if (tool === 'reshape' && !this.geo().notes.length) tool = 'pencil';
    if (tool === 'pencil' && hit) tool = 'move'; if (tool === 'select' && hit) tool = 'move';
    this.canvas.setPointerCapture(e.pointerId); e.preventDefault(); this.canvas.focus({ preventScroll: true });
    this.gest = { id: e.pointerId, tool, base: this.store.project, x, y, sx: x, sy: y, moved: false, hit, map: new Map(), steps: new Map(), last: null, shift: e.shiftKey }; this.trail = tool === 'reshape' || tool === 'pencil' ? [[x, y]] : [];
    if (tool === 'move') { if (!this.sel.has(hit.id)) { if (!e.shiftKey) this.sel.clear(); this.sel.add(hit.id); } else if (e.shiftKey) { this.sel.delete(hit.id); } this.gest.orig = this.geo().t.events; this.engine.audition(this.trackId, hit.midi, 52, .25); this.hooks.select?.(); }
    if (tool === 'select' && !e.shiftKey) { this.sel.clear(); this.hooks.select?.(); }
    this.sweep(x, y, x, y, e);
  }
  move(e) {
    const q = this.gest; if (!q || q.id !== e.pointerId) return; const pts = e.getCoalescedEvents?.() ?? []; 
    for (const c of pts.length ? pts : [e]) { const [x, y] = this.pt(c); if (Math.hypot(x - q.sx, y - q.sy) > 4) q.moved = true; this.sweep(q.x, q.y, x, y, e); q.x = x; q.y = y; }
  }
  sweep(x0, y0, x1, y1, e) {
    const q = this.gest, g = this.geo(), base = q.base.tracks.find(t => t.id === this.trackId).events;
    if (this.trail.length && q.moved) this.trail.push([x1, y1]);
    if (q.tool === 'reshape') { // Rhythm stays, pitches follow the hand.
      const lo = Math.min(x0, x1) - 11, hi = Math.max(x0, x1) + 11; let heard = null;
      for (const n of g.notes) { const nx = g.x(n.tick); if (nx < lo || nx > hi || n.tick < g.win.start - 1 || n.tick >= g.win.start + g.win.len) continue; if (!q.moved && q.hit !== n) continue; const k = Math.abs(x1 - x0) < 1 ? 1 : clamp((nx - x0) / (x1 - x0), 0, 1), m = g.midi(y0 + (y1 - y0) * k); if ((q.map.get(n.id) ?? n.midi) !== m) { q.map.set(n.id, m); heard = [n, m]; } }
      if (heard) { this.engine.audition(this.trackId, heard[1], 48, .22); this.store.preview(this.commitEvents(ev => ev.map(n => q.map.has(n.id) ? strip({ ...n, midi: q.map.get(n.id) }) : n))); this.hooks.edited?.(heard[1]); }
    } else if (q.tool === 'pencil') {
      const w = g.rect.w / (g.win.len / STEP), a = Math.floor((x0 - g.rect.x) / w), b = Math.floor((x1 - g.rect.x) / w), dir = b >= a ? 1 : -1; let fresh = null; const N = g.win.len / STEP;
      for (let s = a; ; s += dir) { if (s >= 0 && s < N) { const cx = g.rect.x + (s + .5) * w, k = Math.abs(x1 - x0) < 1 ? 1 : clamp((cx - x0) / (x1 - x0), 0, 1), m = g.midi(s === b ? y1 : y0 + (y1 - y0) * k), at = Math.round(g.win.start / STEP) + s; if (q.steps.get(at)?.m !== m) { q.steps.set(at, { m, v: this.vel(e) }); fresh = m; } } if (s === b) break; }
      if (fresh != null) { this.engine.audition(this.trackId, fresh, 50, .2); this.store.preview(this.commitEvents(ev => this.inked(ev, q.steps))); this.hooks.edited?.(fresh); }
    } else if (q.tool === 'move' && q.moved) {
      const dt = Math.round((g.tick(x1) - g.tick(q.sx)) / STEP) * STEP, di = g.idx(y1) - g.idx(q.sy), k = `${dt}|${di}`; if (q.last === k) return; q.last = k; const L = g.p.bars * BAR, key = g.key;
      this.store.preview(this.commitEvents(() => base.map(n => { if (!this.sel.has(n.id)) return n; const tick = clamp(n.tick + dt, 0, L - 60), midi = di ? clamp(fromIndex(Math.round(toIndex(n.midi, key)) + di, key), 24, 105) : n.midi; if (n.id === q.hit.id && midi !== q.heard) { q.heard = midi; this.engine.audition(this.trackId, midi, 48, .22); } return strip({ ...n, tick, midi, length: Math.min(n.length, L - tick) }); }))); this.hooks.edited?.();
    } else if (q.tool === 'erase') { const n = 1 + Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 6); let ch = false; for (let i = 0; i <= n; i++) { const h = this.near(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, 17); if (h && !q.map.has(h.id)) { q.map.set(h.id, 1); ch = true; } } if (ch) this.store.preview(this.commitEvents(ev => ev.filter(n => !q.map.has(n.id)))); }
    else if (q.tool === 'select' && q.moved) { this.box = [Math.min(q.sx, x1), Math.min(q.sy, y1), Math.max(q.sx, x1), Math.max(q.sy, y1)]; this.sel.clear(); for (const n of g.notes) { const nx = g.x(n.tick), ny = g.y(n.midi); if (nx >= this.box[0] && nx <= this.box[2] && ny >= this.box[1] && ny <= this.box[3]) this.sel.add(n.id); } this.hooks.select?.(); }
  }
  /** Replace the touched steps; tie equal neighbours when asked. */
  inked(ev, steps) {
    const ks = [...steps.keys()].sort((a, b) => a - b), touched = new Set(ks), out = [], g = this.gest; g.ids ??= new Map();
    for (const n of ev) { const s = Math.round(n.tick / STEP); if (touched.has(s)) continue; const cut = ks.find(k => k > s && k * STEP < n.tick + n.length); out.push(cut != null ? { ...n, length: Math.max(60, cut * STEP - n.tick) } : n); }
    for (let i = 0; i < ks.length;) { let j = i + 1; const { m, v } = steps.get(ks[i]); if (this.tie) while (j < ks.length && ks[j] === ks[j - 1] + 1 && steps.get(ks[j]).m === m) j++; if (!g.ids.has(ks[i])) g.ids.set(ks[i], uid('u')); out.push({ id: g.ids.get(ks[i]), tick: ks[i] * STEP, length: (ks[j - 1] - ks[i] + 1) * STEP - 20, midi: m, velocity: v }); i = j; }
    return out;
  }
  up(e) {
    const q = this.gest; if (!q || q.id !== e.pointerId) return; const wasHit = q.hit; this.gest = null; this.box = null; const raw = this.trail; this.trail = [];
    if (this.store.base) { const p = this.store.project, label = { reshape: 'Reshape', pencil: 'Draw', move: 'Move', erase: 'Erase' }[q.tool]; if (q.tool === 'pencil') { this.sel = new Set([...q.ids.values()].filter(i => p.tracks.find(t => t.id === this.trackId).events.some(n => n.id === i))); }
      this.store.commit(`${label} ${partName(this.trackId).toLowerCase()}`, p, { say: q.tool === 'pencil' ? `${this.sel.size} notes drawn` : `${label} applied` }); this.hooks.committed?.(q.tool, raw, q); }
    else if (q.tool === 'reshape' && !q.moved) { this.sel = new Set(wasHit ? [wasHit.id] : []); if (wasHit) this.engine.audition(this.trackId, wasHit.midi, 52, .25); this.hooks.select?.(); }
    this.hooks.select?.();
  }
  cancel(e) { if (this.gest && (!e || this.gest.id === e.pointerId)) { this.gest = null; this.box = null; this.trail = []; this.store.revert(); } }
  lost(e) { if (this.gest?.id === e.pointerId) this.cancel(e); }

  /* keyboard */
  key(e) {
    if (!this.canEdit || e.metaKey || e.ctrlKey || e.altKey) return; const g = this.geo(), N = g.notes, cur = N.find(n => this.sel.has(n.id)); let used = true;
    const pick = n => { if (!n) return; this.sel = new Set([n.id]); if (n.tick < g.win.start || n.tick >= g.win.start + g.win.len) this.setWindow(Math.floor(n.tick / Math.min(BAR, g.win.len)) * Math.min(BAR, g.win.len)); this.hooks.select?.(true); };
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const d = e.key === 'ArrowRight' ? 1 : -1; if (e.shiftKey && cur) this.nudge(d, 0); else pick(cur ? N[clamp(N.indexOf(cur) + d, 0, N.length - 1)] : N.find(n => n.tick >= g.win.start) ?? N[0]); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { const d = e.key === 'ArrowUp' ? 1 : -1; if (cur) this.nudge(0, d * (e.shiftKey ? 7 : 1)); else pick(N.find(n => n.tick >= g.win.start) ?? N[0]); }
    else if (e.key === 'Enter' && cur) this.engine.audition(this.trackId, cur.midi, cur.velocity, .4);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel.size) this.remove(); else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  }
  nudge(ds, di) {
    const g = this.geo(), L = g.p.bars * BAR, moved = []; const p = this.commitEvents(ev => ev.map(n => { if (!this.sel.has(n.id)) return n; const tick = clamp(n.tick + ds * STEP, 0, L - 60), midi = di ? clamp(fromIndex(Math.round(toIndex(n.midi, g.key)) + di, g.key), 24, 105) : n.midi; const o = strip({ ...n, tick, midi, length: Math.min(n.length, L - tick) }); moved.push(o); return o; }));
    if (!moved.length) return; this.store.commit('Move notes', p, { merge: `nudge-${[...this.sel].join()}`, say: `${noteName(moved[0].midi, g.key)}, bar ${Math.floor(moved[0].tick / BAR) + 1}, step ${Math.floor(moved[0].tick % BAR / STEP) + 1}` }); if (di) this.engine.audition(this.trackId, moved[0].midi, 60, .25); this.hooks.select?.();
  }
  remove() { const n = this.sel.size; this.store.commit('Remove notes', this.commitEvents(ev => ev.filter(x => !this.sel.has(x.id))), { say: `${n} removed` }); this.sel.clear(); this.hooks.select?.(); }
  wheel(e) {
    if (this.tool === 'reshape' || !this.canEdit) return; e.preventDefault(); const now = Date.now(); if (now - (this.wt ?? 0) < 130) return; this.wt = now;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) this.page(Math.sign(e.deltaX)); else this.zoom(e.deltaY > 0 ? 1 : -1);
  }
  page(d) { this.setWindow(this.win.start + d * Math.min(this.win.len, Math.max(BAR, this.win.len / 2) === BAR && this.win.len > BAR ? BAR : this.win.len)); }
  zoom(d) { const Z = [BAR / 2, BAR, BAR * 2, BAR * 4, BAR * 8], i = clamp(Z.indexOf(this.win.len) + d, 0, Z.length - 1); this.setWindow(this.win.start, Z[i]); }
}
/** A touched note is no longer an optional extra. */
export const strip = n => { if (n.opt == null) return n; const { opt, ...r } = n; void opt; return r; };
export const isOff = (m, k) => !inKey(m, k);
export { PARTS };
