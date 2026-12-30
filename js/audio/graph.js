import { clamp, stream, secondsPerTick, BAR, STEP } from '../core/util.js';

/** One room per palette: a small wooden studio, a dense plate, a long hall. Times in seconds, `ear` lists early reflections. */
const ROOMS = {
  afterglow: { rt: 1.15, pre: .012, cut: 190, top: 6200, low: 1500, fade: 2.6, build: .006, ear: 9, span: .034, early: .5, gain: .95, duck: .45 },
  transit: { rt: 1.45, pre: .004, cut: 260, top: 8200, low: 2600, fade: 1.6, build: .002, ear: 0, span: 0, early: 0, gain: .8, duck: 1 },
  still: { rt: 4.8, pre: .032, cut: 170, top: 5200, low: 1100, fade: .8, build: .05, ear: 7, span: .07, early: .22, gain: 1.05, duck: .4 },
};
const irCache = new Map();
/** Seeded diffuse sound that darkens as it fades, with a few discrete early reflections. */
function impulse(ctx, id) {
  const sr = ctx.sampleRate, key = `${id}|${sr}`, R = ROOMS[id]; let ch = irCache.get(key);
  if (!ch) {
    const n = Math.floor(sr * Math.min(4.2, R.rt * 1.05)), hp = 1 - Math.exp(-2 * Math.PI * R.cut / sr), dec = 6.908 / R.rt;
    const unit = d => { let e = 0; for (const v of d) e += v * v; return Math.sqrt(e) || 1; };
    ch = [0, 1].map(c => {
      const r = stream(31, 'room', id, c), d = new Float32Array(n); let y = 0, z = 0, lo = 0, k = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr; if (i % 64 === 0) k = 1 - Math.exp(-2 * Math.PI * (R.low + (R.top - R.low) * Math.exp(-t * R.fade)) / sr);
        y += k * ((r() * 2 - 1) - y); z += k * (y - z); lo += hp * (z - lo); d[i] = (z - lo) * Math.exp(-t * dec) * (1 - Math.exp(-t / R.build)) * Math.min(1, (n - i) / (sr * .05));
      }
      const e = unit(d); for (let i = 0; i < n; i++) d[i] /= e;
      for (let q = 0; q < R.ear; q++) { // each reflection is a short soft tap, never a click
        const at = Math.floor((.003 + R.span * ((q + r() * .8) / R.ear) ** 1.3) * sr), a = R.early * (r() < .5 ? -1 : 1) * (1 - q / R.ear * .7) / Math.sqrt(R.ear) * .5;
        for (let i = 0; i < 9; i++) d[at + i] += a * (.5 - .5 * Math.cos(2 * Math.PI * (i + 1) / 10));
      }
      return d;
    });
    irCache.set(key, ch);
  }
  const b = ctx.createBuffer(2, ch[0].length, sr); b.copyToChannel(ch[0], 0); b.copyToChannel(ch[1], 1); return b;
}
const SENDS = { drums: [0, .1], bass: [0, .02], chords: [.12, .42], melody: [.5, .5], air: [.2, .75], world: [.34, .55] };
const CUT = { drums: 18000, bass: 3000, chords: 6800, melody: 9000, air: 9500, world: 15000 };
const LOW = { drums: 26, bass: 26, chords: 120, melody: 160, air: 380, world: 48 };
/** Gentle tape-like drive per part, and how far each part steps back when the kick lands: depth and recovery. */
const DRIVE = { drums: 1.6, bass: 2, chords: 1.3, melody: 1.2, air: 1, world: 1.1 };
const DUCK = { bass: [.5, .07], chords: [.3, .11], air: [.35, .14] };
/** Slow stereo chorus. Rates are rounded to whole cycles per loop in a render, so the loop point stays seamless. */
const CHORUS = { chords: .36, air: .45 }, SWEEP = [[.011, .31, .0021], [.017, .43, -.0021]];
const curves = new Map();
const curve = (id, f) => { let c = curves.get(id); if (!c) { c = new Float32Array(4097); for (let i = 0; i < 4097; i++) c[i] = f(i / 2048 - 1); curves.set(id, c); } return c; };

/** The whole signal path. The same function builds the live graph and the offline one. */
export class Graph {
  constructor(ctx, dest = ctx.destination, { loop = 0 } = {}) {
    this.ctx = ctx; const G = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
    this.bus = G(1); this.fxGate = G(1);
    // Mid/side width
    const sp = ctx.createChannelSplitter(2), mg = ctx.createChannelMerger(2); this.w = [G(1), G(0), G(0), G(1)];
    this.widthIn = G(1); this.widthIn.channelCount = 2; this.widthIn.channelCountMode = 'explicit'; this.widthIn.connect(sp);
    sp.connect(this.w[0], 0); this.w[0].connect(mg, 0, 0); sp.connect(this.w[1], 1); this.w[1].connect(mg, 0, 0); sp.connect(this.w[2], 0); this.w[2].connect(mg, 0, 1); sp.connect(this.w[3], 1); this.w[3].connect(mg, 0, 1);
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.top = Math.min(19000, ctx.sampleRate * .45); this.tone.frequency.value = this.top; this.tone.Q.value = .3;
    this.auto = G(1); this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16; this.comp.ratio.value = 2.2; this.comp.knee.value = 14; this.comp.attack.value = .025; this.comp.release.value = .18;
    const eq = (type, f, gain, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.gain.value = gain; if (q) b.Q.value = q; return b; }, mud = eq('peaking', 320, -1.8, .8), sheen = eq('highshelf', 7500, 1.5);
    this.pre = G(.86); this.limitIn = G(1); this.post = G(1); this.vol = G(1);
    this.bus.connect(this.widthIn); mg.connect(this.tone); this.tone.connect(mud); mud.connect(sheen); sheen.connect(this.auto); this.auto.connect(this.pre); this.pre.connect(this.comp); this.comp.connect(this.limitIn);
    // Without AudioWorklet: a fast native compressor, then a soft ceiling.
    this.native = ctx.createDynamicsCompressor(); Object.entries({ threshold: -4, knee: 0, ratio: 20, attack: .001, release: .08 }).forEach(([k, v]) => this.native[k].value = v);
    const trim = G(.84), ceil = ctx.createWaveShaper(); ceil.curve = curve('ceiling', x => { const a = Math.abs(x), y = a < .7 ? a : .7 + .17 * Math.tanh((a - .7) / .17); return x < 0 ? -y : y; });
    this.limitIn.connect(this.native); this.native.connect(trim); trim.connect(ceil); ceil.connect(this.post); this.post.connect(this.vol); this.vol.connect(dest); this.ceil = ceil;
    // Returns
    this.delaySend = G(1); this.reverbSend = G(1); this.fxGate.connect(this.bus); this.room = 'afterglow'; this.buildFx();
    this.strips = {};
    for (const id of Object.keys(SENDS)) {
      const s = { in: G(1), f: ctx.createBiquadFilter(), hp: ctx.createBiquadFilter(), g: G(.8), sat: ctx.createWaveShaper(), dc: ctx.createBiquadFilter(), duck: G(1), pan: ctx.createStereoPanner(), d: G(0), r: G(0) }, k = DRIVE[id];
      s.in.channelCount = 2; s.in.channelCountMode = 'explicit'; // a panned note must not change the level of a centred one
      s.f.type = 'lowpass'; s.f.Q.value = .5; s.hp.type = 'highpass'; s.hp.frequency.value = LOW[id]; s.hp.Q.value = .5; s.dc.type = 'highpass'; s.dc.frequency.value = 18; s.dc.Q.value = .5;
      s.sat.curve = curve(id, x => (Math.tanh(k * x + .1) - Math.tanh(.1)) / k); s.sat.oversample = '2x';
      s.in.connect(s.hp); s.hp.connect(s.f); s.f.connect(s.g); s.g.connect(s.sat); s.sat.connect(s.dc); s.dc.connect(s.duck); s.duck.connect(s.pan);
      if (CHORUS[id]) {
        const m = ctx.createChannelMerger(2), wet = G(CHORUS[id]); SWEEP.forEach(([base, rate, depth], c) => { const d = ctx.createDelay(.05), o = ctx.createOscillator(), a = G(depth); d.delayTime.value = base; o.frequency.value = loop ? Math.max(1, Math.round(rate * loop)) / loop : rate; o.connect(a); a.connect(d.delayTime); o.start(); s.duck.connect(d); d.connect(m, 0, c); });
        m.connect(wet); wet.connect(s.pan);
      }
      s.pan.connect(this.bus); s.pan.connect(s.d); s.pan.connect(s.r); s.d.connect(this.delaySend); s.r.connect(this.reverbSend);
      this.strips[id] = s;
    }
    // In a render, an inaudible constant keeps every node awake. Otherwise filters may reset whenever a part falls silent, at a moment that varies from run to run.
    if (typeof ctx.startRendering === 'function') { const k = ctx.createConstantSource(); k.offset.value = 1e-9; for (const s of Object.values(this.strips)) k.connect(s.in); k.start(); }
  }
  async useWorklet() {
    if (!this.ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return false;
    try {
      await this.ctx.audioWorklet.addModule(new URL('./limiter.worklet.js', import.meta.url));
      const n = new AudioWorkletNode(this.ctx, 'mosic-limiter', { outputChannelCount: [2] });
      n.connect(this.post); this.limitIn.disconnect(); this.limitIn.connect(n); this.native.disconnect(); this.ceil.disconnect(); this.limiter = n; return true;
    } catch { return false; }
  }
  buildFx() {
    const c = this.ctx, G = v => { const g = c.createGain(); g.gain.value = v; return g; };
    this.fx?.forEach(n => n.disconnect());
    const dl = c.createDelay(2), dr = c.createDelay(2), fb = G(.36), lp = c.createBiquadFilter(), hp = c.createBiquadFilter(), m = c.createChannelMerger(2), out = G(.6), conv = c.createConvolver(), rv = G(ROOMS[this.room].gain), pd = c.createDelay(.1);
    lp.type = 'lowpass'; lp.frequency.value = 2600; hp.type = 'highpass'; hp.frequency.value = 260; pd.delayTime.value = ROOMS[this.room].pre; dl.delayTime.value = dr.delayTime.value = this.dt ?? .3;
    this.delaySend.disconnect(); this.reverbSend.disconnect();
    this.delaySend.connect(hp); hp.connect(lp); lp.connect(dl); dl.connect(dr); dr.connect(fb); fb.connect(lp); dl.connect(m, 0, 0); dr.connect(m, 0, 1); m.connect(out); out.connect(this.fxGate);
    conv.normalize = false; conv.buffer = impulse(c, this.room); this.reverbSend.connect(pd); pd.connect(conv); conv.connect(rv); rv.connect(this.fxGate);
    this.dl = dl; this.dr = dr; this.fx = [dl, dr, fb, lp, hp, m, out, conv, rv, pd];
  }
  /** Move to another palette's room. The old one keeps ringing until it has faded. */
  enter(id) {
    if (this.room === id || !ROOMS[id]) return; this.room = id; const old = this.fx; this.fx = null; this.buildFx();
    if (this.ctx.currentTime > 0) setTimeout(() => old.forEach(n => n.disconnect()), 6000); else old.forEach(n => n.disconnect());
  }
  /** Let the kick through: bass, chords and air dip for a moment. Taken from the score, never from the sound. */
  duckAt(t, a = 1) {
    a *= ROOMS[this.room].duck; const from = Math.max(this.ctx.currentTime, t - .004);
    for (const id in DUCK) { const p = this.strips[id].duck.gain, [d, back] = DUCK[id]; p.setTargetAtTime(1 - d * a, from, .003); p.setTargetAtTime(1, from + .034, back); }
  }
  unduck(t = this.ctx.currentTime) { for (const id in DUCK) { const p = this.strips[id].duck.gain; p.cancelScheduledValues(t); p.setTargetAtTime(1, t, .03); } }
  /** Silence tails for Stop: close the gate, swap in fresh effects, open again. */
  hush() {
    const t = this.ctx.currentTime, g = this.fxGate.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0, t, .012);
    clearTimeout(this.hushTimer); this.hushTimer = setTimeout(() => { this.buildFx(); this.openGate(); }, 90);
  }
  openGate() { const t = this.ctx.currentTime, g = this.fxGate.gain; g.cancelScheduledValues(t); g.setTargetAtTime(1, t, .01); }
  mix(p, t = this.ctx.currentTime, tau = .03) {
    this.enter(p.palette);
    const set = (a, v) => tau ? a.setTargetAtTime(v, t, tau) : a.setValueAtTime(v, t);
    const solo = p.tracks.some(x => x.solo), col = p.macros.color / 100, sp = p.macros.space / 100;
    for (const tr of p.tracks) {
      const s = this.strips[tr.id], [d, r] = SENDS[tr.id];
      set(s.g.gain, tr.mute || (solo && !tr.solo) ? 0 : tr.gain); set(s.pan.pan, tr.pan);
      set(s.f.frequency, clamp(CUT[tr.id] * 2 ** ((col - .55) * 5 + (tr.cutoff ?? 0) / 40), 120, this.top));
      set(s.d.gain, d * sp * 1.1); set(s.r.gain, r * sp * 1.25);
    }
    { const s = this.strips.world, [d, r] = SENDS.world; set(s.g.gain, .9); set(s.f.frequency, clamp(CUT.world * 2 ** ((col - .55) * 3), 400, this.top)); set(s.d.gain, d * sp * 1.1); set(s.r.gain, (.12 + r * sp) * 1.25); }
    const dt = clamp(secondsPerTick(p.tempo) * STEP * 3, .05, 1.9); if (dt !== this.dt) { this.dt = dt; set(this.dl.delayTime, dt); set(this.dr.delayTime, dt); }
  }
  /** Terrain curves; positions are ticks, values 0..100 with a neutral centre. */
  automate(p, tick, t, tau = .04) {
    const v = k => p.automation[k] ? valueAt(p.automation[k], tick, p.bars * BAR) : null;
    const set = (a, x) => a.setTargetAtTime(x, t, tau), vol = v('volume'), br = v('brightness'), wi = v('width'), de = v('delay'), re = v('reverb');
    set(this.auto.gain, vol == null ? 1 : volumeGain(vol)); set(this.tone.frequency, br == null ? this.top : Math.min(this.top, brightHz(br)));
    const w = wi == null ? 1 : wi / 50; set(this.w[0].gain, (1 + w) / 2); set(this.w[3].gain, (1 + w) / 2); set(this.w[1].gain, (1 - w) / 2); set(this.w[2].gain, (1 - w) / 2);
    set(this.delaySend.gain, de == null ? 1 : de / 40); set(this.reverbSend.gain, re == null ? 1 : re / 40);
  }
}
export const volumeGain = v => v <= 0 ? 0 : 10 ** (((v - 80) * .4) / 20) * (v < 10 ? v / 10 : 1);
export const brightHz = v => 200 * 95 ** (v / 100);
export function valueAt(pts, tick) {
  if (tick <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (tick <= pts[i][0]) { const [a, x] = pts[i - 1], [b, y] = pts[i], k = b === a ? 1 : (tick - a) / (b - a), s = k * k * (3 - 2 * k); return x + (y - x) * s; }
  return pts[pts.length - 1][1];
}
