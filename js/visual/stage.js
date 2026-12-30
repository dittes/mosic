import { BAR, TPQ, clamp, stream, hash32 } from '../core/util.js';
import { audibleEvents } from '../music/composer.js';
import { drumOf } from '../music/theory.js';
import { geometry, curveOf, sampleCurve, paint } from '../ui/ink.js';
import { Post } from './gl.js';

export const SCENES = [
  { id: 'silk', name: 'Silk', note: 'A loom of light' }, { id: 'halo', name: 'Halo', note: 'A body that swells with each note' }, { id: 'ink', name: 'Ink', note: 'Notes as jets of dye in dark water' },
  { id: 'resonance', name: 'Resonance', note: 'Sand on a sounding plate' }, { id: 'orrery', name: 'Orrery', note: 'The beat as sculpture' }, { id: 'tide', name: 'Tide', note: 'Ridges over black water' },
];
const LOAD = {
  silk: () => import('./silk.js').then(m => m.Silk), halo: () => import('./halo.js').then(m => m.Halo), ink: () => import('./ink.js').then(m => m.Ink),
  resonance: () => import('./resonance.js').then(m => m.Resonance), orrery: () => import('./orrery.js').then(m => m.Orrery), tide: () => import('./tide.js').then(m => m.Tide),
};
/** One picture: simulation first, then the scene in high dynamic range, then glow and grade. */
function compose(gl, post, s, v, w, h, { fade = 1, seed = 0, glow = 1 } = {}) {
  s.sim?.(v); post.size(w, h); post.begin(); s.draw(v, h); const k = v.kicks[0], hit = v.motion === 'still' || !k ? 0 : Math.exp(-k.age * 6) * k.s * v.amt;
  post.end({ glow: v.tier > 2 ? 0 : glow, low: v.tier > 1, fade, seed, split: v.tier > 1 ? 0 : .004 + hit * .02, air: s.air, expo: 1 + hit * .05, w, h }); v.fresh = [];
}
const HUES = [[.50, .40, 1], [.12, .42, 1], [1, .42, .32], [.30, .62, 1], [.70, .36, 1], [1, .56, .40], [.16, .66, .86]];

export class Stage {
  constructor(canvas, store, engine, ink, hooks = {}) {
    Object.assign(this, { canvas, store, engine, ink, hooks }); this.view = 'play'; this.tier = 0; this.bad = 0; this.good = 0; this.wait = 10; this.win = []; this.fade = 0; this.scenes = {}; this.cls = {}; this.recording = null; this.freeze = false; this.flat = false;
    this.v = fresh(); this.last = 0; this.dim = 1; this.spec = null; this.motion = 'gentle';
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; this.flat = true; this.scenes = {}; this.post = null; this.swap2d(); hooks.lost?.(); });
    this.initGL(); store.on(({ kind }) => { this.drumKey = null; this.dirty = true; if (kind === 'load') this.v.kicks = []; });
  }
  initGL() {
    try { this.gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' }); if (!this.gl) throw 0; this.post = new Post(this.gl); this.flat = false; }
    catch { this.gl = null; this.flat = true; this.swap2d(); }
  }
  swap2d() { if (!this.c2d) { this.c2d = document.createElement('canvas'); this.c2d.className = 'art'; this.c2d.setAttribute('aria-hidden', 'true'); this.canvas.after(this.c2d); } this.c2d.hidden = false; this.canvas.hidden = true; }
  /** After a context loss: a fresh canvas, because a lost one may never come back. */
  restore() { const n = this.canvas.cloneNode(); this.canvas.replaceWith(n); this.canvas = n; n.hidden = false; n.addEventListener('webglcontextlost', e => { e.preventDefault(); this.flat = true; this.scenes = {}; this.post = null; this.swap2d(); this.hooks.lost?.(); }); this.scenes = {}; this.initGL(); if (!this.flat && this.c2d) this.c2d.hidden = true; this.want = null; return !this.flat; }
  async scene(id) {
    if (this.want === id) return; const first = !this.want; this.want = id; if (this.flat) { this.id = id; return; }
    if (id === 'ink' && !this.post.float) return this.scene('silk'); // the fluid needs float targets
    try { this.cls[id] ??= await LOAD[id](); if (this.want !== id) return; this.scenes[id] ??= new this.cls[id](this.gl); } catch (e) { console.warn('Scene unavailable', e); if (!this.gl?.isContextLost()) { this.flat = true; this.swap2d(); this.hooks.lost?.(); } this.id = id; return; }
    if (first || this.motion === 'still') this.id = id; else this.next = id; this.dirty = true;
  }
  start() { if (this.raf) return; this.last = performance.now(); const f = n => { this.raf = requestAnimationFrame(f); this.frame(n); }; this.raf = requestAnimationFrame(f); }
  halt() { cancelAnimationFrame(this.raf); this.raf = 0; }

  frame(now) {
    const ms = now - this.last; this.last = now; const dt = clamp(ms / 1000, 0, .1); this.adapt(ms, now); this.n = (this.n ?? 0) + 1;
    const p = this.store.project, tick = this.engine.position(), v = this.v, still = this.motion === 'still';
    this.absorb(p, dt, tick);
    if (!this.freeze) this.ink.update(dt, this.motion);
    const showTick = this.recording ? -1 : still ? Math.floor(tick / 240) * 240 : tick;
    const line = this.recording || this.world ? 0 : this.view === 'watch' ? (this.id === 'silk' ? 1 : 0) : 1; this.lineA = (this.lineA ?? line) + (line - (this.lineA ?? line)) * Math.min(1, dt * 5);
    this.ink.draw(Math.min(devicePixelRatio || 1, 2), showTick, this.lineA); if (this.recording) this.trace(this.ink.ctx, this.ink.canvas.clientWidth, this.ink.canvas.clientHeight);
    const idle = !this.engine.playing && !this.recording?.playing;
    if (this.freeze || (still && !this.dirty && this.n % 12) || (idle && this.n % 2 && !this.ink.busy)) return; this.dirty = false;
    if (this.next) { this.fade -= dt * (still ? 99 : p.tempo / 60 * 2); if (this.fade <= 0) { this.id = this.next; this.next = null; } } else if (this.fade < 1) this.fade = Math.min(1, this.fade + dt * p.tempo / 60 * 2);
    this.render(v, dt);
  }
  render(v) {
    const c = this.flat ? this.c2d : this.canvas, w = c.clientWidth, h = c.clientHeight; if (!w || !h) return; const d = Math.min(devicePixelRatio || 1, 1.5) * [1, 1, .8, .6][this.tier], W = Math.round(w * d), H = Math.round(h * d);
    const cap = this.capture; if (cap && !this.flat) return this.film(cap, v);
    v.aspect = w / h; v.tier = this.tier; v.curveAt = nx => this.ink.curveNdc(nx, h);
    if (this.flat) { if (c.width !== W) c.width = W; if (c.height !== H) c.height = H; if (this.world) this.world.flat(c.getContext('2d'), W, H, v); else flat(c.getContext('2d'), W, H, v, this.fade); return; }
    const s = this.world ?? this.scenes[this.id]; if (!s || this.gl.isContextLost()) return; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    compose(this.gl, this.post, s, v, W, H, { fade: this.world ? 1 : this.fade, seed: this.motion === 'still' ? 1 : this.n % 61 });
    if (!this.shot || now2() - this.shotAt > 1500) { this.shotAt = now2(); this.shot ??= Object.assign(document.createElement('canvas'), { width: 192, height: 144 }); const k = Math.max(192 / W, 144 / H), x = this.shot.getContext('2d'); x.drawImage(c, (192 - W * k) / 2, (144 - H * k) / 2, W * k, H * k); }
  }
  /** One frame for the clip recorder: the scene and the line composed for the clip's own shape. */
  film(cap, v) {
    const { w, h, ctx } = cap, p = this.store.project, len = Math.min(p.bars, w > h ? 4 : 2) * BAR, start = Math.floor(v.tick / len) * len, rect = { x: w * .08, y: h * .26, w: w * .84, h: h * (w > h ? .32 : .2) }, g = geometry(p, 'melody', rect, { start, len }), goal = curveOf(g, undefined, w); cap.curve ??= goal.slice(); for (let i = 0; i < goal.length; i++) cap.curve[i] += (goal[i] - cap.curve[i]) * .2;
    v.aspect = w / h; v.tier = 0; v.curveAt = nx => 1 - 2 * sampleCurve(cap.curve, (nx + 1) / 2 * w, w) / h; const c = this.canvas, s = this.scenes[this.id]; if (!s) return; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } compose(this.gl, this.post, s, v, w, h, { fade: this.fade, seed: this.n % 61 });
    ctx.drawImage(c, 0, 0); const k = Math.min(w, h) / 760; if (this.id === 'silk') paint(ctx, g, { curve: cap.curve, width: w, scale: k, sounding: this.ink.sounding, tick: v.tick }); ctx.fillStyle = '#F7F6F0'; ctx.font = `italic 400 ${40 * k}px Fraunces, serif`; ctx.fillText(cap.title, w * .06, h * .94, w * .6); ctx.font = `500 ${16 * k}px "Hanken Grotesk", sans-serif`; ctx.textAlign = 'right'; ctx.fillText('mosic.org', w * .94, h * .94); ctx.textAlign = 'left';
  }
  /** Two-second windows. Over budget twice drops a tier; ten good seconds restore one. */
  adapt(ms, now) {
    if (ms > 400) { this.win = []; return; } this.win.push(ms); this.w0 ??= now; if (now - this.w0 < 2000) return; this.w0 = now;
    const s = this.win.sort((a, b) => a - b), p95 = s[Math.floor(s.length * .95)] ?? 0; this.p95 = p95; this.win = []; const lim = matchMedia('(pointer:coarse)').matches ? 34 : 24;
    if (p95 > lim) { this.good = 0; if (++this.bad >= 2 && this.tier < 3) { this.tier++; this.bad = 0; if (this.restored && now - this.restored < 15000) this.wait = Math.min(160, this.wait * 2); } } else { this.bad = 0; this.good += 2; if (this.good >= this.wait && this.tier > 0) { this.tier--; this.good = 0; this.restored = now; } }
  }

  /** Turn what has just become audible into light. */
  absorb(p, dt, tick) {
    const v = this.v, E = this.engine, amt = { still: 0, gentle: .6, full: 1 }[this.motion], bps = p.tempo / 60, rec = this.recording; v.motion = this.motion; v.dt = dt; v.playing = E.playing || !!rec?.playing; v.live = v.playing;
    v.t += dt * (this.motion === 'still' ? 0 : this.motion === 'full' ? 1.6 : .8) * (this.ink.busy || this.view === 'draw' ? .25 : 1); v.amt = amt * (.5 + p.scene.intensity / 140);
    const ease = (k, to, r) => { v[k] += (to - v[k]) * (this.motion === 'still' ? 1 : 1 - Math.exp(-dt * r)); };
    ease('watch', this.view === 'watch' ? 1 : 0, 1.6); ease('obl', this.view === 'watch' ? 1 : this.view === 'draw' ? 0 : .82, 1.8); ease('sway', this.ink.busy || this.view === 'draw' ? 0 : amt, 2);
    ease('gain', (this.view === 'draw' ? .34 : 1) * (.55 + p.scene.intensity / 140), 6); v.barPhase = (tick % BAR) / BAR; v.tick = tick;
    for (const k of v.kicks) k.age += dt * bps; v.kicks = v.kicks.filter(k => k.age < 2); for (const d of v.drops) d.age += dt; v.drops = v.drops.filter(d => d.age < 2.2); for (const k in v.hits) v.hits[k] += dt * bps;
    v.hats *= Math.exp(-dt * 9); const now = E.heardTime();
    for (const [id, end] of this.ink.sounding) if (end < now || !v.playing) this.ink.sounding.delete(id);
    this.bassEnd ??= 0; this.airEnd ??= 0; this.melEnd ??= 0; if (!E.playing && !E.held.size) { this.bassEnd = this.airEnd = this.melEnd = Math.min(now, this.bassEnd); }
    for (const n of E.drain()) {
      if (n.muted) continue; const s = n.velocity / 127, seen = { track: n.track === 'drums' ? drumOf(n.midi).id : n.track, s, dur: n.dur, x: .5, p: clamp((n.midi - 48) / 40, 0, 1) }; if (v.fresh.length < 32) v.fresh.push(seen);
      if (n.track === this.ink.trackId && n.id) this.ink.sounding.set(n.id, n.time + n.dur);
      if (n.track === 'drums') { const d = drumOf(n.midi).id; v.hits[d] = 0; if (d === 'kick') { v.kicks.unshift({ age: 0, s, x: (hash32(Math.round(n.time * 50)) % 200) / 100 - 1 }); v.kicks.length = Math.min(4, v.kicks.length); } else v.hats = Math.min(1, v.hats + s * (d === 'hat' ? .5 : .35)); }
      if (n.track === 'bass') { this.bassEnd = n.time + n.dur; this.bassV = s; this.bassP = clamp((n.midi - 28) / 24, 0, 1); }
      if (n.track === 'air') { this.airEnd = n.time + n.dur * .8; }
      if (n.track === 'melody') { this.melEnd = n.time + n.dur; this.melV = s; v.drops.unshift({ age: 0, s, x: clamp((n.midi - 60) / 34, 0, 1), z: (n.midi % 5) / 5, ph: v.barPhase }); this.mark(p, n); const m = v.drops[0]; m.u = seen.x = clamp((v.melody.x0 + 1) / 2, .04, .96); v.pitch = m.x; }
      if (n.track === 'chords' && n.id) { const b = Math.floor(tick / BAR), c = p.chords[clamp(b, 0, p.bars - 1)]; if (this.chordBar !== `${b}|${c.degree}`) { this.chordBar = `${b}|${c.degree}`; v.chord = { a: mixHue(v.chord), b: HUES[c.degree], p: 0 }; v.degree = [v.degree[1], c.degree]; } }
    }
    if (!v.playing && !E.held.size) { const c = p.chords[clamp(Math.floor(tick / BAR), 0, p.bars - 1)]; if (c && this.restKey !== c.degree) { this.restKey = c.degree; this.chordBar = ''; v.chord = { a: mixHue(v.chord), b: HUES[c.degree], p: this.motion === 'still' ? 1 : 0 }; v.degree = [v.degree[1], c.degree]; } } else this.restKey = null;
    v.chord.p = this.motion === 'still' ? 1 : Math.min(1, v.chord.p + dt * bps / (v.playing ? 4 : 1.5));
    const go = (o, k, to, tau) => { o[k] += (to - o[k]) * (1 - Math.exp(-dt / tau)); };
    if (rec) this.listen(dt); else {
      go(v.bass, 'level', now < this.bassEnd ? this.bassV : 0, .08); go(v.bass, 'pitch', this.bassP ?? .5, .08); go(v, 'air', now < this.airEnd ? 1 : 0, .5); go(v.melody, 'level', now < this.melEnd ? this.melV * 1.2 : 0, now < this.melEnd ? .03 : .22); this.meter();
      if (v.tier > 1) v.hats *= .5;
    }
    v.bar = Math.floor(tick / BAR); const bar = v.bar, k = bar; if (this.drumKey !== k) { this.drumKey = k; Object.assign(v, scoreParts(p, bar)); } for (const m of v.mel) m.on = this.engine.playing && tick >= m.tick && tick < m.tick + m.len;
    // Lean in before the kick: the score says when it comes, so the picture can prepare for it.
    { let next = 9; if (v.playing && !rec) for (const d of v.drums) if (d.d === 'kick') { const q = ((d.ph - v.barPhase + 1) % 1) * 4 / bps; if (q < next) next = q; } v.wind = next < .16 ? Math.sin((1 - next / .16) * Math.PI / 2) : 0; }
    if (rec) { v.drums = []; v.mel = []; for (let i = 0; i < 64; i++) { const e = this.spec ? this.spec[Math.floor(i * 1.4)] : 0; v.drums.push({ d: ['kick', 'snare', 'hat', 'perc'][i >> 4], ph: (i % 16) / 16, v: clamp(e * 1.5, 0, 1) }); } v.barPhase = (rec.time / 2) % 1; }
    v.scoreKey = rec ? `r${rec.id}` : `${p.id}|${p.take}|${p.bars}|${this.store.rev}`; v.scoreRow ??= f => scoreRow(this.store.project, f);
  }
  mark(p, n) { const g = this.ink.geo(), w = this.ink.width || 1, e = n.id && g.notes.find(x => x.id === n.id); if (!e || g.t.id !== 'melody') { this.v.melody.x0 = -.2; this.v.melody.x1 = .2; return; } this.v.melody.x0 = g.x(e.tick) / w * 2 - 1; this.v.melody.x1 = Math.max(this.v.melody.x0 + .02, g.x(e.tick + e.length) / w * 2 - 1); }
  meter() {
    const E = this.engine; if (!E.an) return; const an = this.recording ? E.recAn : E.an, v = this.v; this.fd ??= new Uint8Array(an.frequencyBinCount); an.getByteFrequencyData(this.fd); this.spec ??= new Float32Array(96); const sr = E.ctx.sampleRate / 2, n = this.fd.length; let all = 0, num = 0;
    for (let i = 0; i < 96; i++) { const f0 = 45 * 2 ** (i / 96 * 7.6), f1 = 45 * 2 ** ((i + 1) / 96 * 7.6), a = Math.floor(f0 / sr * n), b = Math.max(a + 1, Math.ceil(f1 / sr * n)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, this.fd[k] ?? 0); m = (m / 255) ** 1.5 * (.75 + i / 96 * .8); this.spec[i] = m; all += m; num += m * i; }
    v.level = all / 96; v.centroid = all ? num / all / 96 : 0; v.ridge = cols => ridge(this.spec, cols, v.t);
    if (E.anL) { this.lb ??= new Float32Array(256); const e = [E.anL, E.anR].map(a => { a.getFloatTimeDomainData(this.lb); let s = 0; for (const x of this.lb) s += x * x; return Math.sqrt(s / 256); }); v.balance += ((e[1] - e[0]) / (e[0] + e[1] + .02) - v.balance) * .12; }
  }
  /** Recordings: measured energy, centroid and transients only. */
  listen(dt) {
    this.meter(); const v = this.v, s = this.spec; if (!s) return; const avg = (a, b) => { let m = 0; for (let i = a; i < b; i++) m += s[i]; return m / (b - a); }, on = this.recording.playing; const lo = avg(0, 26), mid = avg(26, 62), hi = avg(62, 96); this.pl ??= 0; this.ph ??= 0; this.mean ??= 0; this.mean += (lo - this.mean) * .02;
    const go = (o, k, to, tau) => { o[k] += (to - o[k]) * (1 - Math.exp(-dt / tau)); }; go(v.bass, 'level', on ? lo * 1.5 : 0, .08); go(v.bass, 'pitch', .4, .2); go(v.melody, 'level', on ? mid * 1.3 : 0, .08); go(v, 'air', on ? hi : 0, .3); v.melody.x0 = v.centroid * 2 - 1.2; v.melody.x1 = v.centroid * 2 - .8;
    if (on && lo - this.pl > .07 && lo > this.mean * 1.12 && (v.kicks[0]?.age ?? 9) > .3) { v.kicks.unshift({ age: 0, s: clamp(lo * 1.6, 0, 1), x: Math.sin(v.t * 3) }); v.kicks.length = Math.min(4, v.kicks.length); v.hits.kick = 0; v.fresh.push({ track: 'chords', s: clamp(lo * 1.4, 0, 1), dur: .4, x: .5, p: clamp(v.centroid * 1.6, 0, 1) }); if (v.chord.p >= 1) v.chord = { a: v.chord.b, b: HUES[Math.floor(v.centroid * 6.9)], p: 0 }, v.degree = [v.degree[1], Math.floor(v.centroid * 6.9)]; }
    if (on && hi - this.ph > .06) { v.hats = Math.min(1, v.hats + .4); v.drops.unshift({ age: 0, s: clamp(hi * 2, 0, 1), x: clamp(v.centroid * 1.4, 0, 1), z: .5, u: (v.t * .37) % 1, ph: v.barPhase }); v.fresh.push({ track: 'melody', s: clamp(hi * 2, 0, 1), dur: .25, x: .1 + (v.t * .37) % 1 * .8, p: v.drops[0].x }); v.pitch = v.drops[0].x; v.drops.length = Math.min(8, v.drops.length); } this.pl = lo; this.ph = hi;
  }
  /** The spectral trace that replaces the note line for a recording. */
  trace(ctx, w, h) { const s = this.spec; if (!s) return; ctx.beginPath(); for (let i = 0; i < 96; i++) { const x = (i + .5) / 96 * w, y = h * .5 - s[i] * h * .26; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } for (const [lw, a] of [[8, .08], [1.8, .8]]) { ctx.lineWidth = lw; ctx.strokeStyle = `rgba(224,255,114,${a})`; ctx.stroke(); } }

  /** A composed picture at any size, drawn on its own surface so the live view never stutters or resizes. */
  async still(w, h, { title = true } = {}) {
    const p = this.store.project, id = this.want ?? p.scene.id, v = { ...this.v, kicks: this.v.kicks.slice(), fresh: [], aspect: w / h, tier: 0, gain: .55 + p.scene.intensity / 140 + .1, watch: 1, obl: 1 }, scale = Math.min(w, h) / 760, out = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = out.getContext('2d');
    const len = Math.min(p.bars, w > h ? 4 : 2) * BAR, start = clamp(Math.floor(v.tick / len) * len, 0, p.bars * BAR - len), rect = w > h ? { x: w * .07, y: h * .24, w: w * .86, h: h * .34 } : { x: w * .1, y: h * .3, w: w * .8, h: h * .2 }, g = geometry(p, 'melody', rect, { start, len }), curve = curveOf(g, undefined, w);
    v.curveAt = nx => 1 - 2 * sampleCurve(curve, (nx + 1) / 2 * w, w) / h; if (this.recording) v.curveAt = nx => .25 + .1 * Math.sin(nx * 2.4);
    let ok = false;
    try { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), gl = c.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true }); if (gl) { const C = await LOAD[id](), post = new Post(gl), s = new C(gl); if (id === 'tide' && this.scenes.tide && v.live) { s.data.set(this.scenes.tide.data); s.head = this.scenes.tide.head; s.tex.set(s.data); s.key = v.scoreKey; v.live = false; } v.frozen = true; compose(gl, post, s, v, w, h, { seed: 3 }); x.drawImage(c, 0, 0); ok = !gl.isContextLost(); gl.getExtension('WEBGL_lose_context')?.loseContext(); } } catch (e) { console.warn(e); }
    if (!ok) flat(x, w, h, v, 1);
    if (id === 'silk' && !this.recording) paint(x, g, { curve, width: w, scale, sounding: this.ink.sounding });
    if (title) { await document.fonts?.load('italic 400 40px Fraunces').catch(() => {}); x.fillStyle = '#F7F6F0'; x.textBaseline = 'alphabetic'; x.font = `italic 400 ${54 * scale}px Fraunces, serif`; x.fillText(this.recording ? this.recording.name.replace(/\.\w+$/, '').slice(0, 40) : p.title, w * .06, h * .93, w * .7); x.font = `500 ${17 * scale}px "Hanken Grotesk", sans-serif`; x.globalAlpha = .75; x.textAlign = 'right'; x.fillText('mosic.org', w * .94, h * .93); }
    return out;
  }
}
const now2 = () => performance.now();
const mixHue = c => c.a.map((x, i) => x + (c.b[i] - x) * c.p);
function fresh() { return { t: 40, dt: 0, watch: 0, obl: .82, sway: .6, gain: 1, amt: .6, motion: 'gentle', kicks: [], drops: [], hats: 0, air: 0, level: 0, centroid: 0, balance: 0, bass: { level: 0, pitch: .5 }, melody: { level: 0, x0: 0, x1: 0 }, chord: { a: HUES[0], b: HUES[0], p: 1 }, hits: { kick: 9, snare: 9, hat: 9, perc: 9 }, drums: [], mel: [], fresh: [], wind: 0, pitch: .4, degree: [0, 0], bar: 0, barPhase: 0, tick: 0, playing: false, ridge: c => new Float32Array(c), curveAt: () => 0 }; }
function scoreParts(p, bar) {
  const inBar = e => Math.floor(e.tick / BAR) === bar, tr = id => p.tracks.find(t => t.id === id), solo = p.tracks.some(t => t.solo), off = t => t.mute || (solo && !t.solo), D = tr('drums'), M = tr('melody');
  return { drums: off(D) ? [] : audibleEvents(p, D).filter(inBar).map(e => ({ d: drumOf(e.midi).id, ph: (e.tick % BAR) / BAR, v: e.velocity / 127 })), mel: off(M) ? [] : audibleEvents(p, M).filter(inBar).map(e => ({ ph: (e.tick % BAR) / BAR, y: clamp((e.midi - 60) / 34, 0, 1), tick: e.tick, len: e.length, on: false })) };
}
/** One row of the resting landscape: hills at the pitches of a bar's notes. */
function scoreRow(p, f) {
  const n = Math.min(p.bars, 8), b = Math.min(n - 1, Math.floor(f * n)), q = f * n - b, out = new Float32Array(96), sw = .45 + .55 * Math.sin(Math.PI * clamp(q, 0.05, 1)), r = stream(p.seed, 'row', Math.floor(f * 64)), w0 = r();
  for (const [id, h, s, a, z] of [['bass', .5, 7, 28, 24], ['chords', .28, 4, 48, 34], ['melody', .85, 3.4, 58, 38]]) { const t = p.tracks.find(t => t.id === id); for (const e of audibleEvents(p, t)) { if (Math.floor(e.tick / BAR) !== b) continue; const c = ({ bass: 16, chords: 44, melody: 62 }[id]) + ((e.midi - a) / z - .5) * 34, k = h * e.velocity / 127 * sw; for (let i = 0; i < 96; i++) { const d = (i - c) / s; if (d > -3.5 && d < 3.5) out[i] = Math.max(out[i], k * Math.exp(-d * d) + out[i] * .35); } } }
  for (let i = 0; i < 96; i++) out[i] = out[i] + .025 * Math.sin(i * .35 + w0 * 6) + .02; return out;
}
function ridge(s, cols, t) { const o = new Float32Array(cols); for (let i = 0; i < cols; i++) { const a = s[Math.max(0, i - 1)], b = s[i], c = s[Math.min(95, i + 1)]; o[i] = Math.max(0, (a + b * 2 + c) / 4 * 1.35 - .05) + .012 * Math.sin(i * .4 + t * 2); } return o; }

/** Canvas 2D version of the same score: used without WebGL and after a context loss. */
function flat(x, w, h, v, fade) {
  x.globalAlpha = 1; x.fillStyle = '#090A10'; x.fillRect(0, 0, w, h); x.globalAlpha = fade * Math.min(1, v.gain); const N = 30, kick = v.kicks[0];
  for (let j = N; j >= 0; j--) { const d = j / N, z = d ** .8; x.beginPath(); for (let i = 0; i <= 90; i++) { const u = i / 90, nx = u * 2 - 1, seam = (1 - v.curveAt(nx * (1 - z * .3))) / 2 * h, base = h * (.60 - z * .34), k = Math.exp(-((d * 3.2) ** 2)); let y = base * (1 - k) + (seam + d * h * .05) * k; y += (1 - k) * h * .05 * (Math.sin(u * 7 + d * 9 + v.t * .3) + .6 * Math.sin(u * 13 - d * 14 - v.t * .2)) * (1 + v.bass.level); if (kick) y -= Math.exp(-(((Math.hypot(nx, d) - kick.age) / .2) ** 2)) * Math.exp(-kick.age * 3) * h * .04 * v.amt; i ? x.lineTo(u * w, y) : x.moveTo(u * w, y); }
    const c = j < 2 ? '224,255,114' : v.chord.b.map((q, i) => Math.round((q * .5 + [.5, .4, 1][i] * .5) * 255)).join(); x.lineTo(w, h); x.lineTo(0, h); x.fillStyle = 'rgba(9,10,16,.55)'; x.fill(); x.lineWidth = Math.max(1, w / 1100); x.strokeStyle = `rgba(${c},${(1 - d) * .75 + .08})`; x.stroke(); }
  x.globalAlpha = 1;
}
export { TPQ };
