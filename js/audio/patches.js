import { stream } from '../core/util.js';
import { sample } from './struck.js';
const hz = m => 440 * 2 ** ((m - 69) / 12);

const noiseCache = new WeakMap();
export function noise(ctx) {
  let b = noiseCache.get(ctx); if (b) return b;
  const n = Math.floor(ctx.sampleRate * 2), r = stream(7, 'noise'); b = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
  noiseCache.set(ctx, b); return b;
}

/** Collects a voice's nodes so it can be faded, stolen or cancelled as one thing. */
class Voice {
  constructor(ctx, out, t, phase, pan = null) { if (pan != null) { const q = ctx.createStereoPanner(); q.pan.value = pan; q.connect(out); this.pan = out = q; } this.ctx = ctx; this.t = t; this.phase = phase ?? t; this.src = []; this.kill = ctx.createGain(); this.kill.connect(out); this.end = t; this.off = false; }
  gain(v, to = this.kill) { const g = this.ctx.createGain(); g.gain.value = v; g.connect(to); return g; }
  /** Attack, exponential fall toward `sus`, release at `rel`. */
  env(peak, a, tau, sus, rel, rTau, to = this.kill) {
    const g = this.gain(0, to), t = this.t, p = g.gain; p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + a);
    p.setTargetAtTime(peak * sus, t + a, tau); if (rel != null) p.setTargetAtTime(0, Math.max(t + a, rel), rTau);
    return g;
  }
  osc(type, f, to, { det = 0, from = 0, glide = .03 } = {}) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det;
    if (from) { o.frequency.value = from; o.frequency.setValueAtTime(from, this.t); o.frequency.exponentialRampToValueAtTime(f, this.t + glide); }
    o.connect(to); o.start(this.t); this.src.push(o); return o;
  }
  noise(to, rate = 1) { const s = this.ctx.createBufferSource(); s.buffer = noise(this.ctx); s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(this.t, (this.phase * 7.13) % 1.7); this.src.push(s); return s; }
  filter(type, f, q, to = this.kill) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = Math.min(f, this.ctx.sampleRate * .45); b.Q.value = q; b.connect(to); return b; }
  sweep(param, from, to, tau) { param.value = from; param.setValueAtTime(from, this.t); param.setTargetAtTime(to, this.t, tau); }
  done(end) { // Silent before it is taken apart, so when that happens can never be heard or change a render.
    this.end = end; const k = this.kill.gain, f = Math.max(this.t, end - .015); k.setValueAtTime(1, f); k.linearRampToValueAtTime(0, end); for (const s of this.src) s.stop(end); if (this.src[0]) this.src[0].onended = () => { this.kill.disconnect(); this.pan?.disconnect(); this.off = true; this.onend?.(); }; return this; }
  stop(t = this.ctx.currentTime, fade = .03) {
    if (this.off || t >= this.end) return; const k = this.kill.gain;
    if (t <= this.t) { k.cancelScheduledValues(0); k.setValueAtTime(0, 0); t = Math.max(this.t, this.ctx.currentTime); fade = 0; }
    else { k.cancelScheduledValues(t); k.setValueAtTime(1, t); k.linearRampToValueAtTime(0, t + fade); }
    this.end = t + fade; for (const s of this.src) try { s.stop(this.end + .005); } catch { /* already ended */ }
  }
}

/** Inharmonic partials of a struck plate, shared with HitStudio's drum synth. */
const METAL = [1, 1.4471, 1.617, 1.9265, 2.5028, 2.6637];
const drumKit = K => (v, m, vel) => {
  const g = vel / 127, a = g * g * .6 + g * .4;
  if (m === 36) {
    const e = v.env(K.kick.g * a, .002, K.kick.tau, 0); const o = v.osc('sine', K.kick.f, e, { from: K.kick.from, glide: K.kick.glide });
    if (K.kick.click) { const c = v.env(K.kick.click * a, .001, .006, 0); v.noise(v.filter('highpass', 2500, .5, c)); }
    void o; return v.done(v.t + K.kick.tau * 7);
  }
  if (m === 38) {
    const s = K.snare, e = v.env(s.g * a, s.a, s.tau, .0); v.noise(v.filter('bandpass', s.f, s.q, e));
    if (s.body) { v.osc('triangle', s.bf, v.env(s.body * a, .002, .055, 0), { from: s.bf * 1.5, glide: .03 }); v.osc('sine', s.bf * 1.78, v.env(s.body * .5 * a, .001, .035, 0)); }
    if (s.air) v.noise(v.filter('highpass', 5200, .5, v.env(s.air * a, s.a, s.tau * .7, 0)), 1.2);
    if (s.clap) for (const d of [.011, .022]) { const c = v.gain(0); c.gain.setValueAtTime(0, v.t + d); c.gain.linearRampToValueAtTime(s.g * a * .8, v.t + d + .001); c.gain.setTargetAtTime(0, v.t + d + .001, .007); v.noise(v.filter('bandpass', s.f * 1.2, 1.2, c), 1.1); }
    return v.done(v.t + s.tau * 8);
  }
  if (m === 42) {
    const h = K.hat, e = v.env(h.g * a, h.a, h.tau, 0), f = v.filter('highpass', h.f * (1.12 - .24 * g + .1 * Math.sin(v.phase * 37)), .7, v.filter('lowpass', h.top, .5, e)); v.noise(f, h.rate);
    if (h.metal) { const bp = v.filter('bandpass', 8200, .8, v.gain(1, e)); for (const r of METAL) v.osc('square', 330 * r * 4.1, v.gain(h.metal, bp)); }
    return v.done(v.t + h.a + h.tau * 7);
  }
  const p = K.perc, e = v.env(p.g * a, p.a, p.tau, 0); 
  if (p.tone) { v.osc('sine', p.tone, e, { from: p.tone * 1.3, glide: .015 }); if (p.over) v.osc('sine', p.tone * p.over, v.gain(.35, e)); }
  if (p.noise) v.noise(v.filter('bandpass', p.f, p.q, v.gain(p.noise, e)), .9);
  return v.done(v.t + p.a + p.tau * 7);
};

export const BANK = {
  'brush@1': drumKit({
    kick: { g: .58, f: 50, from: 150, glide: .045, tau: .12, click: .1 }, snare: { g: .92, f: 2300, q: .45, a: .003, tau: .08, body: .3, bf: 178, air: .16 },
    hat: { g: .62, f: 6400, top: 13000, a: .003, tau: .03, rate: 1 }, perc: { g: .62, a: .012, tau: .035, f: 3000, q: 1.1, noise: 1 },
  }),
  'metal@1': drumKit({
    kick: { g: .68, f: 50, from: 230, glide: .045, tau: .125, click: .2 }, snare: { g: .95, f: 1750, q: .7, a: .001, tau: .075, clap: true, air: .18 },
    hat: { g: .6, f: 7000, top: 14000, a: .001, tau: .024, rate: 1.3, metal: .11 }, perc: { g: .5, a: .001, tau: .05, tone: 820, over: 1.51, noise: .25, f: 5200, q: 3 },
  }),
  'stone@1': drumKit({
    kick: { g: .56, f: 46, from: 92, glide: .07, tau: .21, click: .03 }, snare: { g: .42, f: 900, q: .8, a: .008, tau: .12, body: .38, bf: 132 },
    hat: { g: .5, f: 4800, top: 10000, a: .012, tau: .055, rate: .8 }, perc: { g: .36, a: .002, tau: .08, tone: 610, over: 2.4 },
  }),
  'muted@1'(v, m, vel, dur) {
    const f = hz(m), g = vel / 127, rel = v.t + dur, e = v.env(.5 * g, .005, .5, .25, rel, .035), lp = v.filter('lowpass', 900, 1.4, e);
    v.sweep(lp.frequency, 900 + 2600 * g, 380 + f * 2.5, .12); v.noise(v.filter('bandpass', 1700, .8, v.env(.22 * g, .001, .012, 0))); v.osc('triangle', f, lp); v.osc('sine', f, v.gain(.4, lp)); v.osc('sawtooth', f, v.gain(.5, lp), { det: 3 });
    return v.done(rel + .25);
  },
  'sub@1'(v, m, vel, dur) {
    const f = hz(m), g = vel / 127, rel = v.t + dur, e = v.env(.48 * g, .004, .35, .55, rel, .028), lp = v.filter('lowpass', 700, 4, e);
    v.sweep(lp.frequency, 700 + 3200 * g, 320, .1); v.osc('sine', f, v.gain(.62, e)); v.osc('sawtooth', f, v.gain(.46, lp), { det: -5 }); v.osc('square', f, v.gain(.22, lp), { det: 6 });
    return v.done(rel + .2);
  },
  'hull@1'(v, m, vel, dur) {
    const f = hz(m), g = vel / 127, rel = v.t + dur, a = Math.min(.45, dur * .3), e = v.env(.36 * g, a, 2, .8, rel, .4), lp = v.filter('lowpass', 480 + f * 3, .8, e);
    v.osc('triangle', f, lp); v.osc('sawtooth', f, v.gain(.3, lp), { det: 5 }); v.osc('sawtooth', f, v.gain(.3, lp), { det: -6 });
    return v.done(rel + 2);
  },
  'felt@1'(v, m, vel, dur) {
    const f = hz(m), g = vel / 127, rel = v.t + Math.max(dur, .12), e = v.env(.25 * g, .007, .95 - (m - 50) * .008, .06, rel, .14), lp = v.filter('lowpass', 1800, .4, e);
    v.sweep(lp.frequency, 1800 + 5200 * g * g, 900 + f * 2.2, .35);
    const ks = Math.max(.35, 1 - (m - 52) * .018), c1 = v.osc('sine', f, v.gain(.9, lp), { det: 2 }), c2 = v.osc('sine', f, v.gain(.4, e), { det: -3 });
    v.osc('sine', f, v.env(f * (.5 + 1.5 * g) * ks, .001, .32, .18, null, 0, c1.frequency)); v.osc('sine', f * 14, v.env(f * 14 * .42 * (.3 + .7 * g) * ks, .001, .1, 0, null, 0, c2.frequency));
    v.noise(v.filter('lowpass', 900, .5, v.env(.09 * g, .002, .018, 0)));
    return v.done(rel + .9);
  },
  'clip@1'(v, m, vel, dur) {
    const f = hz(m), g = vel / 127, rel = v.t + Math.max(.07, Math.min(dur, .32)), e = v.env(.24 * g, .003, .2, .35, rel, .045), lp = v.filter('lowpass', 2000, 2.2, e);
    v.sweep(lp.frequency, 1600 + 6500 * g, 700 + f * 1.5, .09); for (const [d, a] of v.ctx.lite ? [[-15, .5], [-4, .6], [4, .6], [15, .5]] : [[-19, .3], [-11, .4], [-3, .55], [3, .55], [11, .4], [19, .3]]) v.osc('sawtooth', f, v.gain(a, lp), { det: d }); v.osc('square', f / 2, v.gain(.25, lp));
    return v.done(rel + .32);
  },
  'bowed@1'(v, m, vel, dur) {
    const f = hz(m), g = vel / 127, rel = v.t + dur, a = Math.min(1.1, dur * .35), e = v.env(.13 * g, a, 3, .85, rel, .6), lp = v.filter('lowpass', 500, .7, e);
    lp.frequency.setValueAtTime(320 + f * .6, v.t); lp.frequency.linearRampToValueAtTime(1600 + f * 3, v.t + a * 1.6); lp.frequency.setTargetAtTime(900 + f * 2, v.t + a * 1.6, 1.8);
    const o = [v.osc('sawtooth', f, lp, { det: 7 }), v.osc('sawtooth', f, lp, { det: -7 })]; v.osc('sine', f * 2, v.gain(.5, lp));
    const d = v.gain(0, o[0].detune); d.connect(o[1].detune); d.gain.setValueAtTime(0, v.t); d.gain.linearRampToValueAtTime(5, v.t + 1.6); v.osc('sine', 4.4 + (m % 5) * .13, d);
    return v.done(rel + 3);
  },
  'glass@1'(v, m, vel, dur) {
    const f = hz(m), g = vel / 127, rel = v.t + Math.max(dur, .25), e = v.env(.46 * g, .002, .42, .04, rel, .22), c = v.osc('sine', f, e);
    v.osc('sine', f * 3.007, v.env(f * 1.5 * g, .001, .085, .05, null, 0, c.frequency));
    v.osc('sine', f * 2.001, v.env(.1 * g, .002, .2, 0)); v.osc('sine', f * 5.41, v.env(.045 * g, .001, .06, 0));
    v.noise(v.filter('bandpass', Math.min(f * 4, 5200), 1.2, v.env(.16 * g, .001, .005, 0)));
    return v.done(rel + 1.3);
  },
  'neon@1'(v, m, vel, dur) {
    const f = hz(m), g = vel / 127, rel = v.t + Math.max(.09, dur * .85), e = v.env(.26 * g, .004, .3, .3, rel, .07), lp = v.filter('lowpass', 2000, 7, e);
    v.sweep(lp.frequency, 900 + 3800 * g, 620 + f * .9, .11); v.osc('sawtooth', f, lp, { det: 5 }); v.osc('square', f, v.gain(.5, lp), { det: -5 }); v.osc('sine', f, v.gain(.5, e));
    return v.done(rel + .5);
  },
  'bell@1'(v, m, vel, dur) {
    const f = hz(m), g = vel / 127, ks = Math.min(1, 700 / f); let end = v.t;
    for (const [r, a, tau] of [[1, .3, 1.3], [2.76, .085, .5], [5.4, .035 * ks, .18], [8.93, .014 * ks, .07], [.5, .06, 1.3]]) {
      const o = v.osc('sine', f * r, v.env(a * g, .003, tau, 0), { det: r > 1 ? 2 : 0 }); end = Math.max(end, v.t + tau * 5.5);
      if (r === 1) v.osc('sine', f * 1.4, v.env(f * 1.4 * 1.1 * g * ks, .001, .16, 0, null, 0, o.frequency));
    }
    void dur; return v.done(end);
  },
  'harp@1': struck('harp', .54, 900, 9), 'marimba@1': struck('marimba', .60, 1100, 8), 'crystal@1': struck('crystal', .42, 2200, 6),
  'choir@1': sung('choir'), 'bow@1': sung('bow'), 'aura@1': sung('aura'),
  'breath@1': airPatch({ a: .35, q: 8, g: 2, tone: .03, mult: [2, 4] }),
  'wire@1': airPatch({ a: .2, q: 26, g: 2.2, tone: .014, mult: [2, 3.01], trem: 5.3 }),
  'mist@1': airPatch({ a: .45, q: 5, g: 1.6, tone: .04, mult: [1, 2, 4] }),
};
/** A modelled note: a softer touch is also a darker one. It rings on after a short note, as strings and bars do. */
function struck(kind, level, dark, open) {
  return (v, m, vel, dur) => {
    const { buffer, rate } = sample(v.ctx, kind, m), g = vel / 127, out = v.gain(level * (g * g * .7 + g * .3)), lp = v.filter('lowpass', dark * 2 ** (g * open * .55), .3, out), s = v.ctx.createBufferSource();
    s.buffer = buffer; s.playbackRate.value = rate; s.connect(lp); s.start(v.t); v.src.push(s); void dur; return v.done(v.t + buffer.duration / rate);
  };
}
/** Bodies for held sounds. `at(b)` gives [frequency, sharpness, level] of each resonance for a brightness from 0 to 1. */
const BODY = {
  choir: { waves: [['sawtooth', 1, .5, -7], ['sawtooth', 1, .5, 8], ['sine', 1, .5, 0]], breath: .05, vib: [5.1, 9], level: .60, at: b => [[330 + 430 * b, 5, 1], [820 + 420 * b, 8, .62], [2350 + 350 * b, 9, .10 + .34 * b], [3250, 9, .04 + .2 * b]], through: .10, cut: b => 900 + 3000 * b },
  bow: { waves: [['sawtooth', 1, .42, -9], ['sawtooth', 1, .42, 5], ['sawtooth', 1, .3, 14]], breath: .025, vib: [5.6, 11], level: .52, at: b => [[290, 3, .5], [560, 3, .42], [1250, 2.4, .2 + .3 * b], [2900, 2.5, .05 + .32 * b]], through: .30, cut: b => 700 + 5200 * b * b },
  aura: { waves: [['sine', 1, .8, -3], ['sine', 2.002, .3, 3], ['triangle', 1, .3, 5], ['sine', 3.01, .12, 0]], breath: .07, vib: [4.2, 5], level: .30, at: b => [[1400 + 1800 * b, 3, .4]], through: .62, cut: b => 900 + 5200 * b },
};
/** Sources, resonances and vibrato of a held sound. Used by notes in a score and by a hand in the Worlds view. */
class Held {
  constructor(ctx, out, kind, t, b) {
    const K = this.K = BODY[kind]; this.ctx = ctx; this.nodes = []; this.src = []; const N = n => (this.nodes.push(n), n), G = (v, to) => { const g = N(ctx.createGain()); g.gain.value = v; g.connect(to); return g; };
    this.in = N(ctx.createGain()); this.bands = K.at(b).map(([f, q, g]) => { const p = N(ctx.createBiquadFilter()), a = G(g, out); p.type = 'bandpass'; p.frequency.value = f; p.Q.value = q; this.in.connect(p); p.connect(a); return [p.frequency, a.gain]; });
    this.lp = N(ctx.createBiquadFilter()); this.lp.type = 'lowpass'; this.lp.Q.value = .4; this.lp.frequency.value = K.cut(b); this.in.connect(this.lp); this.lp.connect(G(K.through, out));
    this.lfo = ctx.createOscillator(); this.lfo.frequency.value = K.vib[0]; this.depth = N(ctx.createGain()); this.depth.gain.setValueAtTime(0, t); this.depth.gain.setTargetAtTime(K.vib[1], t + .25, .5); this.lfo.connect(this.depth); this.lfo.start(t); this.src.push(this.lfo);
    const n = ctx.createBufferSource(); n.buffer = noise(ctx); n.loop = true; n.connect(G(K.breath, this.in)); n.start(t, (t * 3.1) % 1.6); this.src.push(n); this.G = G;
  }
  tone(m, level, t) { const g = this.G(level, this.in), o = this.K.waves.map(([type, r, a, det]) => { const x = this.ctx.createOscillator(); x.type = type; x.frequency.value = hz(m) * r; x.detune.value = det; this.depth.connect(x.detune); x.connect(this.G(a, g)); x.start(t); this.src.push(x); return [x.frequency, r]; }); return { level: g.gain, to: (n, at, glide) => o.forEach(([f, r]) => f.setTargetAtTime(hz(n) * r, at, glide)) }; }
  bright(b, t, tau = .06) { this.K.at(b).forEach(([f, , g], i) => { this.bands[i][0].setTargetAtTime(f, t, tau); this.bands[i][1].setTargetAtTime(g, t, tau); }); this.lp.frequency.setTargetAtTime(this.K.cut(b), t, tau); }
  free() { for (const n of this.nodes) n.disconnect(); }
}
function sung(kind) {
  return (v, m, vel, dur) => {
    const g = vel / 127, rel = v.t + Math.max(.16, dur), b = .2 + g * .55, a = Math.min(.16, .05 + dur * .12), e = v.env(BODY[kind].level * (.3 + .7 * g), a, 2, .9, rel, .22), x = new Held(v.ctx, e, kind, v.t, b);
    x.tone(m, 1, v.t); v.src.push(...x.src); v.done(rel + 1.4); v.onend = () => x.free(); return v;
  };
}
/** A held voice under a hand: a lead with quieter notes beneath it, all free to glide. Looks like any other voice to the engine. */
export class Singer {
  constructor(ctx, out, kind, { time, notes, bright, level, pan = 0 }) {
    this.t = time; this.end = Infinity; this.off = false; this.ctx = ctx; this.pan = ctx.createStereoPanner(); this.pan.pan.value = pan; this.pan.connect(out); this.g = ctx.createGain(); this.g.gain.value = 0; this.g.connect(this.pan); this.k = BODY[kind].level;
    this.x = new Held(ctx, this.g, kind, time, bright); this.tones = notes.map((m, i) => this.x.tone(m, i ? .42 : .8, time)); this.g.gain.setValueAtTime(0, time); this.g.gain.setTargetAtTime(this.k * level, time, .055);
  }
  set({ time, notes, bright, level, pan }, glide = .045) { if (this.end < Infinity) return; notes?.forEach((m, i) => this.tones[i]?.to(m, time, i ? .09 : glide)); if (bright != null) this.x.bright(bright, time); if (level != null) this.g.gain.setTargetAtTime(this.k * level, time, .06); if (pan != null) this.pan.pan.setTargetAtTime(pan, time, .06); }
  stop(t = this.ctx.currentTime, fade = .35) { if (this.end < Infinity) return; t = Math.max(t, this.t); this.end = t + fade * 5; this.g.gain.cancelScheduledValues(t); this.g.gain.setTargetAtTime(0, t, fade); for (const s of this.x.src) s.stop(this.end); this.x.src[0].onended = () => { this.x.free(); this.g.disconnect(); this.pan.disconnect(); this.off = true; }; }
}
function airPatch(P) {
  return (v, m, vel, dur) => {
    const f = hz(m), g = vel / 127, rel = v.t + dur * .8, e = v.env(P.g * g * .62, Math.max(.08, dur * P.a), 4, .8, rel, Math.max(.15, dur * .12));
    P.mult.forEach((k, i) => v.noise(v.filter('bandpass', f * k, P.q, v.gain(1 / (i + 1), e)), 1 - i * .13));
    const top = f * P.mult[P.mult.length > 2 ? 1 : 0]; for (const det of [4, -5]) v.osc('sine', top, v.gain(P.tone / P.g * 3, e), { det });
    if (P.trem) { const l = v.gain(.12 * g, e.gain); v.osc('sine', P.trem, l); }
    return v.done(rel + Math.max(.6, dur * .6));
  };
}

export function play(ctx, out, patch, { time, midi, velocity, dur, phase, pan }) {
  return (BANK[patch] ?? BANK['glass@1'])(new Voice(ctx, out, time, phase, pan ?? PAN(patch, midi)), midi, velocity, dur);
}

/** Where each note sits. Low notes and the kick stay in the middle. */
const PAN = (patch, m) => {
  if (/felt|clip|bowed/.test(patch)) return Math.max(-.6, Math.min(.6, (m - 63) / 17));
  if (/glass|bell|marimba|crystal|harp/.test(patch)) return ((m * 7) % 12 - 5.5) / 14;
  if (/brush|metal|stone/.test(patch)) return { 36: null, 38: -.05, 42: .28 }[m] === undefined ? -.35 : { 36: null, 38: -.05, 42: .28 }[m];
  return null;
};
