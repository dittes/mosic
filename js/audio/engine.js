import { BAR, STEP, TPQ, secondsPerTick, clamp } from '../core/util.js';
import { audibleEvents } from '../music/composer.js';
import { Graph } from './graph.js';
import { play, Singer } from './patches.js';

const AHEAD = .1, WAKE = 25, MAX_VOICES = 24, CHUNK = 60;

export class Engine {
  constructor(store) {
    this.store = store; this.playing = false; this.pos = 0; this.volume = .8; this.offset = 0; this.voices = []; this.ring = []; this.segments = [];
    this.pending = null; this.listeners = new Set(); this.held = new Map(); this.ctx = null; this.loops = 0; this.guest = null; // a guest plays along: { mask, run(tick, end, time, secondsPerTick) }
    store.on(e => this.changed(e));
  }
  on(f) { this.listeners.add(f); return () => this.listeners.delete(f); }
  say(type, data = {}) { for (const f of this.listeners) f({ type, ...data }); }

  /** Build everything before the first gesture so the tap only has to resume. */
  prepare() {
    if (this.ctx) return true;
    const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext; if (!AC) return false;
    try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch { return false; }
    this.ctx.lite = matchMedia('(pointer:coarse)').matches && (navigator.hardwareConcurrency ?? 4) <= 4; this.graph = new Graph(this.ctx); this.an = this.ctx.createAnalyser(); this.an.fftSize = 2048; this.an.smoothingTimeConstant = .72; this.graph.post.connect(this.an); { const sp = this.ctx.createChannelSplitter(2); [this.anL, this.anR] = [0, 1].map(i => { const a = this.ctx.createAnalyser(); a.fftSize = 256; sp.connect(a, i); return a; }); this.graph.post.connect(sp); this.split = sp; }
    this.graph.vol.gain.value = this.volume ** 2; this.graph.mix(this.store.project, 0, 0); this.graph.useWorklet();
    this.ctx.onstatechange = () => { if (this.playing && this.ctx.state !== 'running' && this.ctx.state !== 'closed') { this.halt(); this.say('interrupted'); } };
    return true;
  }
  async unlock() {
    if (!this.prepare()) throw new Error('no-audio');
    if (this.ctx.state !== 'running') {
      const ok = this.ctx.resume(); await Promise.race([ok, new Promise((_, no) => setTimeout(() => no(new Error('blocked')), 2500))]);
    }
  }
  setVolume(v) { this.volume = v; if (this.ctx) this.graph.vol.gain.setTargetAtTime(v ** 2, this.ctx.currentTime, .02); }

  get length() { return this.store.project.bars * BAR; }
  async play(from = this.pos) {
    if (this.playing || this.starting) return this.starting;
    return this.starting = (async () => {
      try { await this.unlock(); } finally { this.starting = null; }
      if (this.playing) return; clearTimeout(this.graph.hushTimer); this.graph.openGate();
      const now = this.ctx.currentTime + .03; this.cursor = Math.floor(clamp(from, 0, this.length - 1)); this.cursorTime = now; this.segments = [{ time: now, tick: this.cursor, tps: this.tps(), loop: 0 }];
      this.playing = true; this.loops = 0; this.ending = 0; this.fill(); clearInterval(this.timer); this.timer = setInterval(() => this.fill(), WAKE); this.say('play');
    })();
  }
  tps() { return 1 / secondsPerTick(this.store.project.tempo); }
  halt() { this.pos = this.position(); this.playing = false; clearInterval(this.timer); this.release(.04); this.ring.length = 0; if (this.pending) this.commitPending(); }
  pause() { if (!this.playing) return; this.halt(); this.say('pause'); }
  stop() { if (this.playing) this.halt(); this.pos = 0; this.release(.03); if (this.ctx) this.graph.hush(); this.say('stop'); }
  seek(tick) { tick = clamp(Math.round(tick), 0, this.length - 1); if (!this.playing) { this.pos = tick; this.say('seek'); return; } const t = this.ctx.currentTime + .03; this.release(.03); this.cursor = tick; this.cursorTime = t; this.segments.push({ time: t, tick, tps: this.tps(), loop: this.loops }); this.say('seek'); }
  release(f = .03, id = null, t = this.ctx?.currentTime) { for (const v of this.voices) if (!id || v.track === id) v.stop(t, f); if (!id) { this.held.clear(); this.voices = []; } if (!id && this.ctx) this.graph.unduck(t); }

  /** The heard moment on the audio clock, from the output timestamp where it is trustworthy. */
  heardTime() {
    const c = this.ctx; if (!c) return 0; let t = c.currentTime - (c.outputLatency || c.baseLatency || 0);
    if (c.getOutputTimestamp) { const s = c.getOutputTimestamp(); if (s.contextTime > 0) { const x = s.contextTime + (performance.now() - s.performanceTime) / 1000; if (x <= c.currentTime + .02 && x > c.currentTime - .6) t = x; } }
    return t - this.offset / 1000;
  }
  position(time = this.heardTime()) {
    if (!this.playing) return this.pos; const S = this.segments; let s = S[0];
    for (let i = S.length - 1; i >= 0; i--) if (S[i].time <= time) { s = S[i]; if (i > 8) S.splice(0, i - 4); break; }
    return clamp(s.tick + Math.max(0, time - s.time) * s.tps, 0, this.length - .001);
  }

  fill() {
    const c = this.ctx, now = c.currentTime; if (c.state !== 'running') return;
    if (this.ending) { if (now > this.ending) { this.halt(); this.pos = 0; this.say('ended'); } return; }
    if (this.cursorTime < now - .02) { // Late wake: skip forward to the music.
      const miss = Math.ceil((now - this.cursorTime) * this.tps()); this.cursor = (this.cursor + miss) % this.length; this.cursorTime = now + .005;
      this.segments.push({ time: this.cursorTime, tick: this.cursor, tps: this.tps(), loop: this.loops });
    }
    while (this.cursorTime < now + AHEAD) {
      if (this.cursor % BAR === 0) this.atBar();
      const p = this.store.project, L = p.bars * BAR; if (this.cursor >= L) this.cursor = 0;
      const spt = secondsPerTick(p.tempo), end = Math.min(this.cursor + CHUNK, L, (Math.floor(this.cursor / BAR) + 1) * BAR);
      if (this.cursor % STEP === 0 || this.cursor === 0) this.graph.automate(p, this.cursor, this.cursorTime);
      for (const tr of p.tracks) if (!this.guest?.mask.has(tr.id)) for (const ev of this.list(p, tr)) { if (ev.tick >= end) break; if (ev.tick >= this.cursor) this.trigger(p, tr, ev, this.cursorTime + (ev.tick - this.cursor) * spt, ev.length * spt); }
      this.guest?.run(this.cursor, end, this.cursorTime, spt);
      this.cursorTime += (end - this.cursor) * spt; this.cursor = end;
      if (end === L) {
        this.cursor = 0; this.loops++;
        if (!p.loop && !this.guest) { this.ending = this.cursorTime + 2.5; this.segments.push({ time: this.cursorTime, tick: L - 1, tps: 0, loop: this.loops }); break; }
        this.segments.push({ time: this.cursorTime, tick: 0, tps: this.tps(), loop: this.loops }); this.say('loop', { loops: this.loops });
      }
    }
    this.voices = this.voices.filter(v => !v.off && v.end > now);
  }
  list(p, tr) { return audibleEvents(p, tr); }
  atBar() {
    if (this.pending?.ready && (this.pending.anyBar || true)) this.commitPending(this.cursorTime);
    this.say('bar', { bar: this.cursor / BAR, time: this.cursorTime });
  }
  trigger(p, tr, ev, time, dur) {
    const v = this.sound(tr, ev.midi, ev.velocity, time, dur); v.ev = ev;
    this.ring.push({ time, track: tr.id, midi: ev.midi, velocity: ev.velocity, dur, id: ev.id, muted: tr.mute || (p.tracks.some(t => t.solo) && !tr.solo) }); if (this.ring.length > 512) this.ring.shift();
  }
  heard(tr) { return !tr.mute && (tr.solo || !this.store.project.tracks.some(t => t.solo)); }
  /** One note from a guest, through its own channel. */
  strike(patch, midi, velocity, time, dur, pan) { this.room(time); const v = play(this.ctx, this.graph.strips.world.in, patch, { time, midi, velocity, dur, pan }); v.track = 'world'; this.voices.push(v); return v; }
  sing(kind, opts) { const v = new Singer(this.ctx, this.graph.strips.world.in, kind, opts); v.track = 'world'; this.voices.push(v); return v; }
  sound(tr, midi, velocity, time, dur) {
    this.room(time);
    const v = play(this.ctx, this.graph.strips[tr.id].in, tr.patch, { time, midi, velocity, dur }); v.track = tr.id; if (tr.id === 'drums' && midi === 36) { v.kick = velocity / 127; if (this.heard(tr)) this.graph.duckAt(time, v.kick); } this.voices.push(v); return v;
  }
  /** Make space for a note: past the limit the oldest voice goes, bass last. */
  room(time) {
    const alive = this.voices.filter(v => v.t <= time && v.end > time + .02 && !v.off);
    if (alive.length >= (this.guest ? MAX_VOICES * 2 : MAX_VOICES)) { const last = v => v.track === 'bass' || v.end === Infinity, old = alive.sort((a, b) => last(a) - last(b) || a.t - b.t)[0]; old.stop(time, .02); this.voices.splice(this.voices.indexOf(old), 1); }
  }

  /* ---------- staged takes ---------- */
  stage(label, make, opts = {}) { // `make(project)` runs again at the bar line so later edits are not lost.
    if (!this.playing) { const next = make(this.store.project); this.pending = null; if (next) this.store.commit(label, next, opts); this.say('pending'); return; }
    const beatLeft = this.cursorTime - this.ctx.currentTime; void beatLeft;
    this.pending = { label, make, opts, ready: true }; this.say('pending');
  }
  cancelPending() { if (this.pending) { this.pending = null; this.say('pending'); } }
  commitPending(time = null) {
    const q = this.pending; this.pending = null; const prev = this.store.project, next = q.make(prev);
    if (next && next !== prev) { if (time != null) for (const t of next.tracks) { const o = prev.tracks.find(x => x.id === t.id); if (o.events !== t.events || o.patch !== t.patch) this.release(.09, t.id, time); } this.keep = true; this.store.commit(q.label, next, q.opts); this.keep = false; }
    this.say('pending', { applied: true });
  }
  /** Beats until the staged take lands. */
  countdown() { if (!this.pending || !this.playing) return 0; const p = this.position(); return Math.max(1, Math.ceil((BAR - p % BAR) / TPQ)); }

  changed({ project: p, prev, kind }) {
    if (!this.ctx) { if (this.pos >= p.bars * BAR) this.pos = 0; return; }
    this.graph.mix(p);
    if (kind === 'load') { this.pending = null; const was = this.playing; if (was) this.halt(); this.pos = 0; this.release(.05); this.graph.hush(); if (was) this.say('pause'); return; }
    if (!this.playing) { if (this.pos >= p.bars * BAR) this.pos = 0; return; }
    if (p.tempo !== prev.tempo) this.segments.push({ time: this.cursorTime, tick: this.cursor, tps: this.tps(), loop: this.loops });
    if (p.bars !== prev.bars && this.cursor >= p.bars * BAR) { this.cursor %= p.bars * BAR; this.segments.push({ time: this.cursorTime, tick: this.cursor, tps: this.tps(), loop: this.loops }); }
    if (this.keep) return;
    // Cancel notes that were queued but have since been edited away.
    const now = this.ctx.currentTime; let kicks = false;
    for (const t of p.tracks) { const o = prev.tracks.find(x => x.id === t.id); if (o?.events === t.events) continue; const alive = new Set(t.events); for (const v of this.voices) if (v.track === t.id && v.ev && v.t > now && !alive.has(v.ev)) { v.stop(0); if (v.kick != null) { kicks = true; v.kick = null; } this.ring = this.ring.filter(r => !(r.id === v.ev.id && r.time > now)); } }
    if (kicks) { this.graph.unduck(now); const t = p.tracks.find(t => t.id === 'drums'); if (this.heard(t)) for (const v of this.voices) if (v.kick != null && v.t > now) this.graph.duckAt(v.t, v.kick); }
  }

  /* ---------- auditions and live playing ---------- */
  async audition(id, midi, velocity = 70, dur = .3) { try { await this.unlock(); } catch { return; } const tr = this.store.track(id), t = this.ctx.currentTime + .004; this.graph.openGate(); this.sound(tr, midi, velocity, t, dur); this.ring.push({ time: t, track: id, midi, velocity, dur, id: null }); }
  async chord(notes, velocity = 66, dur = .9) { for (const n of notes) this.audition('chords', n, velocity, dur); }
  noteOn(key, id, midi, velocity) { if (this.ctx?.state !== 'running') { this.unlock().catch(() => {}); } if (!this.ctx) return; this.noteOff(key); const t = this.ctx.currentTime + .003; const v = this.sound(this.store.track(id), midi, velocity, t, 8); this.held.set(key, v); this.ring.push({ time: t, track: id, midi, velocity, dur: .4, id: null }); return t; }
  noteOff(key) { const v = this.held.get(key); if (v) { v.stop(this.ctx.currentTime + .005, .12); this.held.delete(key); } }
  allNotesOff() { for (const k of [...this.held.keys()]) this.noteOff(k); }
  click(time, strong) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.value = strong ? 1760 : 1175; g.gain.setValueAtTime(0, time); g.gain.linearRampToValueAtTime(.25, time + .002); g.gain.setTargetAtTime(0, time + .004, .018); o.connect(g); g.connect(this.graph.vol); o.start(time); o.stop(time + .15); }

  /** Events that have become audible since the last call. */
  drain() { if (!this.ring.length) return []; const t = this.heardTime(), out = this.ring.filter(r => r.time <= t); if (out.length) this.ring = this.ring.filter(r => r.time > t); return out; }
}
