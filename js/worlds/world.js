import { h, fill, btn, select, icon } from '../ui/dom.js';
import { BAR, STEP, clamp, newSeed, stream, uid, plural } from '../core/util.js';
import { parseKey, chordPcs, chordQuality } from '../music/theory.js';
import { sortEvents } from '../music/composer.js';
import { editTrack } from '../core/store.js';
import { warm } from '../audio/struck.js';
import { Light, Plain } from './light.js';
import { Mandala } from './mandala.js';
import { Strings } from './strings.js';
import { Pond } from './pond.js';
import { Aurora } from './aurora.js';

const WORLDS = [Mandala, Strings, Pond, Aurora], SOUNDS = [['harp@1', 'Harp'], ['marimba@1', 'Marimba'], ['crystal@1', 'Crystal']], START = { mandala: 'harp@1', strings: 'marimba@1', pond: 'crystal@1', aurora: 'choir@1' };
const RANGE = { 'harp@1': [48, 89], 'marimba@1': [50, 88], 'crystal@1': [60, 94], 'choir@1': [55, 79], 'bow@1': [52, 81], 'aura@1': [60, 86] };
const BAND = [['full', 'Full band'], ['soft', 'Soft band'], ['none', 'No band']], MASK = { full: ['melody'], soft: ['melody', 'drums', 'air'], none: ['melody', 'drums', 'bass', 'chords', 'air'] };
const KEY = 'mosic-worlds';

/** Playable pictures. Each one is an instrument that follows the piece's key, chords and tempo, and can be kept as its melody. */
export class Worlds {
  constructor(app) {
    this.app = app; this.engine = app.engine; this.store = app.store; this.area = { x: 0, y: .1, w: 1, h: .7, cx: .8, cy: .45, r: .35 }; this.asp = 1.6; this.top = .12; this.erasing = false; this.coarse = matchMedia('(pointer:coarse)').matches; this.segs = []; this.events = []; this.made = {}; this.past = {}; this.next = {}; this.tuned = new Map(); this.on = false; this.cursor = null;
    try { this.kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { this.kept = {}; }
    this.band = MASK[this.kept.band] ? this.kept.band : 'full'; this.kept.sound ??= {}; this.build(); this.pick(WORLDS.some(w => w.id === this.kept.id) ? this.kept.id : 'mandala', true);
    this.engine.on(e => { if (!this.on) return; if (['pause', 'stop', 'interrupted', 'ended'].includes(e.type)) { this.events = []; this.world.cancel(); this.world.hush?.(); this.wt = null; } if (['play', 'pause', 'stop', 'interrupted'].includes(e.type)) this.update(); });
  }

  /* ---------- tuning ---------- */
  /** Notes that always sit well on a bar's chord: its own tones, and the five-note scale without anything that would rub. */
  palette(bar) {
    const p = this.store.project, c = p.chords[((bar % p.bars) + p.bars) % p.bars], id = `${p.key}|${c.degree}|${c.ext}`; let hit = this.tuned.get(id); if (hit) return hit;
    const k = parseKey(p.key), tones = chordPcs(k, c), five = (chordQuality(k, 0) === 'maj' ? [0, 1, 2, 4, 5] : [0, 2, 3, 4, 6]).map(d => k.pcs[d]), own = new Set(tones); for (const q of five) if (!tones.some(t => (q - t + 12) % 12 === 1 || (t - q + 12) % 12 === 1)) own.add(q);
    const all = [], base = []; for (let m = 36; m < 104; m++) { if (own.has(m % 12)) all.push(m); if (tones.slice(0, 4).includes(m % 12)) base.push(m); } this.tuned.set(id, hit = { all, base }); return hit;
  }
  pitch(p, bar) { const [lo, hi] = RANGE[this.sound], want = lo + clamp(p, 0, 1) * (hi - lo); return this.palette(bar).all.reduce((a, m) => Math.abs(m - want) < Math.abs(a - want) ? m : a); }
  under(m, bar, n) { const l = this.palette(bar).base, out = []; let top = m; for (let i = 0; i < n; i++) { const q = l.filter(x => x <= top - 3).at(-1); if (q == null) break; out.push(q); top = q; } return out; }
  bar() { return Math.floor(this.engine.position() / BAR); }

  /* ---------- time ---------- */
  get mask() { return this._mask; }
  /** Called by the engine for each slice it schedules, a tenth of a second ahead of the sound. */
  run(tick, end, time, spt) {
    const L = this.store.project.bars * BAR, n = end - tick; if (this.wt == null) { this.wt = tick; this.world.jump?.(tick); } else if (this.wt % L !== tick) { const skip = (((tick - this.wt) % L) + L) % L; this.wt += skip; if (skip > BAR / 2) this.world.jump?.(this.wt); } // a late wake moves on a little; a seek starts afresh
    const bar = Math.floor(tick / BAR), p = this.store.project; this.segs.push({ time, wt: this.wt, tps: 1 / spt }); if (this.segs.length > 40) this.segs.splice(0, 20); if (tick % BAR === 0) this.world.turn?.(bar);
    this.world.run?.(this.wt, this.wt + n, time, spt, bar);
    for (const q of this.world.notes(this.wt, this.wt + n)) { const at = time + (q.t - this.wt + this.sway(q.t, p)) * spt, midi = this.pitch(q.p, bar); this.engine.strike(this.sound, midi, Math.round(clamp(q.v, .1, 1) * 127), at, q.len * spt, q.pan); this.events.push({ time: at, q }); }
    this.wt += n; if (this.events.length > 300) this.events.splice(0, 100);
  }
  sway(t, p) { return (t / STEP) % 2 === 1 ? Math.round(p.swing * STEP) : 0; }
  /** World time that is being heard right now. */
  now() { if (!this.segs.length) return this.wt ?? 0; const t = this.engine.heardTime(); let s = this.segs[0]; for (let i = this.segs.length - 1; i >= 0; i--) if (this.segs[i].time <= t) { s = this.segs[i]; break; } return s.wt + Math.max(0, Math.min(t - s.time, .5)) * s.tps; }
  async ready() { await this.engine.unlock().catch(() => {}); this.engine.graph?.openGate(); }
  /** Hear a place under the finger straight away. */
  taste(p, v = .55) { const E = this.engine, m = this.pitch(p, this.bar()), t = performance.now(); if (m === this.last?.m && t - this.last.t < 260 || t - (this.last?.t ?? 0) < 45) return; this.last = { m, t }; const go = () => this.engine.strike(this.sound, m, Math.round(v * 110), E.ctx.currentTime + .004, .4); if (E.ctx?.state === 'running') { E.graph.openGate(); go(); } else this.ready().then(() => E.ctx?.state === 'running' && go()); }

  /* ---------- editing ---------- */
  freeze() { return JSON.stringify(this.world.save()); }
  back(s) { this.world.load(JSON.parse(s)); }
  thaw(was, label) { const id = this.world.constructor.id; (this.past[id] ??= []).push(was); if (this.past[id].length > 60) this.past[id].shift(); this.next[id] = []; this.store_(); this.app.say(`${label}. ${plural(this.world.items.length, this.world.constructor.noun)}.`); this.update(); }
  edit(label, fn) { const was = this.freeze(); fn(); this.thaw(was, label); }
  step(from, to) { const id = this.world.constructor.id, s = from[id]?.pop(); if (s == null) return false; (to[id] ??= []).push(this.freeze()); this.world.cancel(); this.back(s); this.store_(); this.update(); return true; }
  undo() { this.app.say(this.step(this.past, this.next) ? 'Undone' : 'Nothing to undo'); }
  redo() { this.app.say(this.step(this.next, this.past) ? 'Redone' : 'Nothing to redo'); }
  get canUndo() { return !!this.past[this.world.constructor.id]?.length; } get canRedo() { return !!this.next[this.world.constructor.id]?.length; }
  store_() { const k = this.kept; k.id = this.world.constructor.id; k.band = this.band; k.sound[k.id] = this.sound; k[k.id] = this.world.save(); try { localStorage.setItem(KEY, JSON.stringify(k)); } catch { /* lasts for this visit */ } }
  surprise() { this.edit('New design', () => { this.world.cancel(); this.world.seed(stream(newSeed(), 'world')); this.world.jump?.(this.wt ?? 0); }); if (!this.engine.playing) this.app.play(); }
  /** Write what the world plays over the whole piece into the melody, with the same instrument. One undo step in the score. */
  keep() {
    const app = this.app, p = this.store.project, L = p.bars * BAR; if (this.store.readonly) { app.toast('This piece was made by a newer Mosic, so it is read-only here.'); return; } const seen = new Set(), list = (this.world.bake?.(L) ?? this.world.notes(0, L)).map(q => { const tick = Math.min(L - 1, Math.round(q.t + this.sway(q.t, p))); return { id: uid('w'), tick, length: Math.round(clamp(q.len, 60, L - tick)), midi: q.midi ?? this.pitch(q.p, Math.floor(q.t / BAR)), velocity: Math.round(clamp(q.v, .1, 1) * 118) }; }).filter(e => { const k = `${e.tick}|${e.midi}`; return !seen.has(k) && seen.add(k); }).slice(0, 6000);
    if (!list.length) { app.toast(`Add a ${this.world.constructor.noun} first, then keep it.`); return; }
    this.store.commit('Keep world as melody', editTrack(p, 'melody', t => ({ ...t, patch: this.sound, events: sortEvents(list), pinned: true, pinEnergy: p.macros.energy, pinBars: undefined, mute: false })), { say: `${plural(list.length, 'note')} kept as the melody` });
    app.toast('Kept as your melody and pinned.', { action: () => app.setView('play'), label: 'Hear it in Play', id: 'kept' });
  }

  /* ---------- choosing ---------- */
  pick(id, quiet = false) {
    const C = WORLDS.find(w => w.id === id); if (this.world) { this.world.cancel(); this.world.hush?.(); if (this.engine.ctx) this.engine.release(.25, 'world'); } this.events = []; const sounds = C.sounds ?? SOUNDS, s = this.kept.sound[id]; this.sound = sounds.some(q => q[0] === s) ? s : START[id]; const fresh = !this.made[id];
    this.world = this.made[id] ??= new C(this, this.app.stage.gl); if (fresh) { if (this.kept[id]) this.world.load(this.kept[id]); else this.unseeded = true; } this.world.jump?.(this.wt ?? 0); this.erasing = false; if (this.engine.ctx) warm(this.engine.ctx, this.sound.replace('@1', '')); if (!quiet) { this.plant(); this.store_(); this.update(); this.app.say(C.title); }
  }
  /** The first design is made once the size of the picture is known. */
  plant() { if (!this.unseeded) return; this.unseeded = false; this.world.seed(stream(this.store.project.seed, 'world', this.world.constructor.id)); this.update(); }
  setSound(v) { this.sound = v; this.world.hush?.(); warm(this.engine.ctx, v.replace('@1', '')); this.store_(); this.update(); }
  setBand(v) { this.band = v; this._mask = new Set(MASK[v]); for (const id of MASK[v]) if (this.engine.ctx) this.engine.release(.25, id); this.store_(); this.update(); }

  /* ---------- in and out ---------- */
  enter() { if (this.on) return; this.on = true; this._mask = new Set(MASK[this.band]); this.engine.guest = this; this.wt = null; this.segs = []; if (this.engine.ctx) { for (const id of MASK[this.band]) this.engine.release(.2, id); warm(this.engine.ctx, this.sound.replace('@1', '')); } this.app.stage.world = this; this.update(); }
  leave() { if (!this.on) return; this.on = false; this.world.cancel(); this.world.hush?.(); this.cursor = null; this.engine.guest = null; if (this.engine.ctx) this.engine.release(.3, 'world'); this.app.stage.world = null; this.app.stage.dirty = true; }
  layout() {
    const W = innerWidth, H = innerHeight, box = this.surface.getBoundingClientRect(), a = this.head.getBoundingClientRect(), d = this.deck.getBoundingClientRect(), land = d.top < a.bottom + 60 || H < 480, top = land ? box.top + 6 : (W < 1000 ? a.bottom + 6 : box.top + 14), bot = land ? H - 10 : d.top - 12, right = document.getElementById('transport').getBoundingClientRect(), w = H < 480 && W > H ? right.left : W;
    this.startBtn.style.bottom = `${H - d.top + 12}px`; this.asp = W / H; this.top = (W < 1000 && !land ? a.bottom + 22 : box.top + 26) / H; const x = 0, y = top / H, hh = Math.max(.3, (bot - top) / H); this.area = { x, y, w: w / H, h: hh, cx: w / H / 2, cy: y + hh / 2, r: Math.min(hh / 2 / 1.09, w / H / 2 * .9), clear: W < 1000 ? w / H : this.menu.getBoundingClientRect().left / H - .04 }; this.plant();
  }

  /* ---------- controls ---------- */
  build() {
    const host = document.getElementById('worlds'); this.surface = h('div', { id: 'touch', tabindex: '0', role: 'application' }); this.title = h('h2'); this.hint = h('p', { class: 'note', id: 'world-hint' }); this.surface.setAttribute('aria-describedby', 'world-hint'); this.head = h('div', { id: 'world-head' }, this.title, this.hint); this.menu = h('div', { id: 'world-menu', role: 'group', 'aria-label': 'Worlds' }); this.deck = h('div', { id: 'world-deck' }); this.startBtn = h('button', { type: 'button', class: 'primary', id: 'world-go', onclick: () => this.app.play() }, icon('play'), 'Play'); host.append(this.surface, this.head, this.menu, this.startBtn, this.deck);
    const S = this.surface, at = e => [e.clientX / innerHeight, e.clientY / innerHeight], live = new Set(), many = () => this.world instanceof Aurora;
    S.addEventListener('pointerdown', e => { if (e.button > 0 || (live.size && !many())) return; e.preventDefault(); S.focus({ preventScroll: true }); S.setPointerCapture(e.pointerId); live.add(e.pointerId); this.cursor = null; if (!this.engine.playing) this.app.play(); this.world.down(...at(e), e.pointerId); });
    S.addEventListener('pointermove', e => { if (!live.has(e.pointerId)) return; const l = e.getCoalescedEvents?.() ?? []; for (const c of l.length ? l : [e]) this.world.move(...at(c), e.pointerId); });
    const up = e => { if (live.delete(e.pointerId)) { if (e.type === 'pointerup') this.world.up(...at(e), e.pointerId); else this.world.cancel(e.pointerId); } }; for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) S.addEventListener(n, up); addEventListener('blur', () => { live.clear(); if (this.on) this.world.cancel(); });
    S.addEventListener('keydown', e => { // arrows steer a ring, Enter presses and lets go: everything a finger can do
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d && e.key !== 'Enter' && e.key !== 'Escape') return; const A = this.area, c = this.cursor ??= { x: A.cx, y: A.cy, down: false }, k = e.shiftKey ? .08 : .02;
      if (e.key === 'Escape') { if (c.down) { c.down = false; this.world.cancel('key'); e.stopPropagation(); } return; } e.preventDefault(); if (d) { c.x = clamp(c.x + d[0] * k, .02, A.w - .02); c.y = clamp(c.y + d[1] * k, A.y, A.y + A.h); if (c.down) this.world.move(c.x, c.y, 'key'); return; } if (e.repeat) return; if (!this.engine.playing) this.app.play(); c.down = !c.down; c.down ? this.world.down(c.x, c.y, 'key') : this.world.up(c.x, c.y, 'key'); this.app.say(c.down ? 'Pressed. Move with the arrows, then press Enter to let go.' : 'Released');
    }); S.addEventListener('blur', () => { if (this.cursor?.down) this.world.cancel('key'); this.cursor = null; });
  }
  update() {
    if (!this.on) return; const C = this.world.constructor, narrow = innerWidth < 1320, phone = innerWidth < 1000 || innerHeight < 480, sounds = C.sounds ?? SOUNDS, extra = this.world.extra?.(), many = this.world.items.length;
    if (this.title.textContent !== C.title) { this.title.textContent = C.title; this.hint.textContent = C.hint; this.surface.setAttribute('aria-label', `${C.title}. Arrow keys move a ring, Enter presses and releases.`); }
    fill(this.menu, WORLDS.map(w => { const b = h('button', { type: 'button', 'aria-pressed': String(w === C), 'data-k': `wd-${w.id}`, onclick: () => { if (w !== C) { this.pick(w.id); requestAnimationFrame(() => { this.layout(); this.plant(); }); } } }), g = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); g.setAttribute('viewBox', '0 0 24 24'); g.setAttribute('class', 'i'); g.setAttribute('aria-hidden', 'true'); g.innerHTML = w.glyph; b.append(g, h('span', {}, w.title)); return b; })); // static markup only
    fill(this.deck, phone && h('i', { class: 'brk' }), narrow ? select('Sound', sounds, this.sound, v => this.setSound(v), { k: 'w-snd' }) : h('div', { class: 'seg', role: 'group', 'aria-label': 'Sound' }, sounds.map(([v, n]) => btn(n, () => this.setSound(v), { pressed: this.sound === v, k: `w-${v}` }))),
      select(C.option.name, C.option.values, this.world.option, v => this.edit(C.option.name, () => { this.world.option = v; }), { k: 'w-opt' }), select('Band', BAND, this.band, v => this.setBand(v), { k: 'w-band' }), extra && btn(extra.name, extra.run, { i: 'plus', icon: phone, k: 'w-ex' }),
      btn('Erase', () => { this.erasing = !this.erasing; this.update(); }, { i: 'erase', pressed: this.erasing, icon: narrow, k: 'w-er' }), btn('Clear', () => this.edit('Cleared', () => { this.world.cancel(); this.world.hush?.(); this.world.load({ ...this.world.save(), s: [], l: [] }); }), { i: 'trash', icon: narrow, disabled: !many, k: 'w-cl' }), btn(phone ? 'Surprise' : 'Surprise me', () => this.surprise(), { i: 'dice', icon: innerWidth < 380 || innerHeight < 480, k: 'w-su' }),
      h('button', { type: 'button', class: 'primary small', 'data-k': 'w-keep', title: 'Write this into the piece as its melody', 'aria-label': 'Keep as melody', onclick: () => this.keep() }, phone ? 'Keep' : 'Keep as melody'));
    this.startBtn.hidden = this.engine.playing; this.surface.classList.toggle('erase', this.erasing); this.app.refresh();
  }

  /* ---------- picture: called by the stage like any scene ---------- */
  prepare(v) {
    if (v.stamp === v.t && v.dt === 0) return; const c = v.chord; v.ca = c.a.map((x, i) => x + (c.b[i] - x) * c.p); v.cb = [v.ca[2], v.ca[0] * .8, v.ca[1] + .25]; v.wt = this.engine.playing ? this.now() : this.wt ?? 0; v.bpm = this.store.project.tempo; const t = this.engine.heardTime(); let n = 0; for (const e of this.events) { if (e.time > t) break; n++; if (t - e.time < .25) this.world.lit(e.q); } if (n) this.events.splice(0, n);
  }
  sim(v) { this.events.sort((a, b) => a.time - b.time); this.prepare(v); if (this.world instanceof Pond) { const gl = this.app.stage.gl; if (this.world.gl !== gl) { this.world.gl = gl; this.world.t = this.world.none = this.world.sim_ = null; } this.world.sim(v); } }
  draw(v, H) { const gl = this.app.stage.gl; if (this.light?.gl !== gl) this.light = new Light(gl); const L = this.light; L.size(this.asp, H); this.world.draw(L, v); this.ring(L, v); L.done(); this.air = v.ca.map(x => x * .012 * v.gain); }
  flat(x, w, h, v) { const L = this.plain ??= new Plain(); this.events.sort((a, b) => a.time - b.time); this.prepare(v); L.begin(x, w, h); this.world.draw(L, v); this.ring(L, v); L.done(); }
  ring(L, v) { if (this.cursor) { L.dot(this.cursor.x, this.cursor.y, this.cursor.down ? .018 : .028, [.9, 1, .45], 1.6 * v.gain, 2); L.dots(); } }
}
