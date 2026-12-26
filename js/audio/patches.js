import { stream } from '../core/util.js';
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
  'breath@1': airPatch({ a: .35, q: 8, g: 2, tone: .03, mult: [2, 4] }),
  'wire@1': airPatch({ a: .2, q: 26, g: 2.2, tone: .014, mult: [2, 3.01], trem: 5.3 }),
  'mist@1': airPatch({ a: .45, q: 5, g: 1.6, tone: .04, mult: [1, 2, 4] }),
};
function airPatch(P) {
  return (v, m, vel, dur) => {
    const f = hz(m), g = vel / 127, rel = v.t + dur * .8, e = v.env(P.g * g * .62, Math.max(.08, dur * P.a), 4, .8, rel, Math.max(.15, dur * .12));
    P.mult.forEach((k, i) => v.noise(v.filter('bandpass', f * k, P.q, v.gain(1 / (i + 1), e)), 1 - i * .13));
    const top = f * P.mult[P.mult.length > 2 ? 1 : 0]; for (const det of [4, -5]) v.osc('sine', top, v.gain(P.tone / P.g * 3, e), { det });
    if (P.trem) { const l = v.gain(.12 * g, e.gain); v.osc('sine', P.trem, l); }
    return v.done(rel + Math.max(.6, dur * .6));
  };
}

export function play(ctx, out, patch, { time, midi, velocity, dur, phase }) {
  return (BANK[patch] ?? BANK['glass@1'])(new Voice(ctx, out, time, phase, PAN(patch, midi)), midi, velocity, dur);
}

/** Where each note sits. Low notes and the kick stay in the middle. */
const PAN = (patch, m) => {
  if (/felt|clip|bowed/.test(patch)) return Math.max(-.6, Math.min(.6, (m - 63) / 17));
  if (/glass|bell/.test(patch)) return ((m * 7) % 12 - 5.5) / 14;
  if (/brush|metal|stone/.test(patch)) return { 36: null, 38: -.05, 42: .28 }[m] === undefined ? -.35 : { 36: null, 38: -.05, 42: .28 }[m];
  return null;
};
