import { stream } from '../core/util.js';
/**
 * Struck and plucked instruments, computed once from a physical model and then played back.
 * Harp: two slightly detuned strings (a tuned delay line that loses its brightness as it rings) in a small wooden body.
 * Marimba and crystal: the ringing modes of a tuned bar and of a glass bowl, each with its own decay.
 */
const hz = m => 440 * 2 ** ((m - 69) / 12), ZONE = 3;
const secs = (kind, m) => ({ harp: 4.2, marimba: 1.9, crystal: 4.6 }[kind]) * Math.min(1.15, Math.max(.42, 2 ** ((62 - m) / 34)));

/** One string. The loop is exactly one period long: whole samples, the damping filter's own delay, and a fine-tuning allpass. */
function string(out, sr, f, { t60, damp, pick, hard, r }) {
  const P = sr / f, S = damp, N = Math.floor(P - S - .2), frac = P - S - N, C = (1 - frac) / (1 + frac), g = 10 ** (-3 / (t60 * f)), line = new Float32Array(N);
  // The finger pulls the string into a triangle, rounded by the fingertip, with a little skin noise.
  let y = 0, mean = 0; const k = hard, at = Math.max(1, Math.round(N * pick));
  for (let i = 0; i < N; i++) { const tri = i < at ? i / at : (N - i) / (N - at); y += k * (tri - .5 + (r() - .5) * .34 - y); line[i] = y; }
  for (const v of line) mean += v / N; for (let i = 0; i < N; i++) line[i] -= mean;
  let i = 0, last = 0, ax = 0, ay = 0;
  for (let n = 0; n < out.length; n++) { const x = line[i], lp = (1 - S) * x + S * last; last = x; const a = C * (lp - ay) + ax; ax = lp; ay = a; line[i] = a * g; out[n] += x; if (++i === N) i = 0; }
}
/** A few ringing modes added in place: [ratio, level, decay seconds, detune in Hz]. */
function modes(out, sr, f, list, attack = .0015) {
  for (const [ratio, a, tau, det = 0, ph = 0] of list) {
    const w = 2 * Math.PI * (f * ratio + det) / sr; if (w > 2.6) continue;
    const c = 2 * Math.cos(w), d = Math.exp(-1 / (tau * sr)); let s1 = Math.sin(ph - w), s2 = Math.sin(ph - 2 * w), e = a;
    for (let n = 0; n < out.length; n++) { const s = c * s1 - s2; s2 = s1; s1 = s; out[n] += s * e * (1 - Math.exp(-n / (attack * sr))); e *= d; if (e < 1e-6) break; }
  }
}
function resonate(x, sr, f, q, gain) { // a body mode, mixed back into the string
  const w = 2 * Math.PI * f / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al, b = al / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0; const o = new Float32Array(x.length);
  for (let n = 0; n < x.length; n++) { const v = x[n], y = b * v - b * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; o[n] = y * gain; } return o;
}
/** Two channels of one note. Always the same for the same note, so a render never differs. */
export function model(kind, m, sr) {
  const f = hz(m), n = Math.floor(sr * secs(kind, m)), hi = Math.max(0, (m - 60) / 36), ch = [0, 1].map(c => {
    const o = new Float32Array(n), r = stream(41, kind, m, c), side = c ? 1 : -1;
    if (kind === 'harp') {
      const t60 = 6.2 * 2 ** ((55 - m) / 22), damp = Math.max(.02, Math.min(.42, 62 / f)); // a fixed loss per second, so high strings still ring
      string(o, sr, f * 2 ** (side * 1.3 / 1200), { t60, damp, pick: .27, hard: Math.min(.85, .34 + f / 1500), r });
      const twin = new Float32Array(n); string(twin, sr, f * 2 ** (-side * 1.7 / 1200), { t60: t60 * .8, damp, pick: .36, hard: Math.min(.8, .28 + f / 1800), r }); for (let i = 0; i < n; i++) o[i] = o[i] + twin[i] * .55;
      const body = [[104, 6, .7], [212, 9, .8], [405, 11, .5]].map(([a, q, g]) => resonate(o, sr, a * (1 + side * .012), q, g)); for (const b of body) for (let i = 0; i < n; i++) o[i] += b[i];
      modes(o, sr, 1, [[196, .10, .03], [331, .06, .018]]);
    } else if (kind === 'marimba') {
      const d = 2 ** ((60 - m) / 26); modes(o, sr, f, [[1, 1, .42 * d, side * .18], [1, .22, .75 * d, side * .5], [3.932, .20, .11 * d, 0, .4], [9.24, .07 * (1 - hi * .6), .035 * d, 0, 1], [16.1, .02, .014, 0, 2]], .0011);
      let y = 0, e = .16; const k = 1 - Math.exp(-2 * Math.PI * 1400 / sr), dd = Math.exp(-1 / (.006 * sr)); for (let i = 0; i < Math.min(n, sr * .06); i++) { y += k * ((r() * 2 - 1) - y); o[i] += y * e * (1 - Math.exp(-i / 30)); e *= dd; }
    } else {
      const d = 2 ** ((70 - m) / 40), b = 1 - hi * .4; modes(o, sr, f, [[1, 1, 1.15 * d, side * .32], [1, .30, 1.6 * d, side * .85, 1], [2.003, .24, .62 * d, side * .5], [2.74, .17 * b, .42 * d, side * .9, .6], [4.08, .10 * b, .22 * d, -side * 1.1], [5.43, .07 * b, .13 * d, side, 2], [8.21, .035 * b, .05 * d], [11.3, .02 * b, .025 * d]], .0022);
      let e = .05, x1 = 0; const dd = Math.exp(-1 / (.004 * sr)); for (let i = 0; i < Math.min(n, sr * .03); i++) { const x = r() * 2 - 1; o[i] += (x - x1) * e * .5; x1 = x; e *= dd; }
    }
    return o;
  });
  // The same loudness for every note, judged over its first third of a second.
  let e = 0; const q = Math.min(n, Math.floor(sr * .3)); for (const o of ch) for (let i = 0; i < q; i++) e += o[i] * o[i]; const g = .2 / Math.sqrt(e / q / 2 || 1), end = Math.floor(sr * .06);
  for (const o of ch) for (let i = 0; i < n; i++) o[i] *= g * Math.min(1, i / 40, (n - i) / end); return ch;
}
const store = new WeakMap(), raw = new Map();
export function sample(ctx, kind, midi) {
  const z = Math.round(midi / ZONE) * ZONE, sr = ctx.sampleRate; let mine = store.get(ctx); if (!mine) store.set(ctx, mine = new Map());
  const id = `${kind}${z}`; let b = mine.get(id); if (!b) { const key = `${id}|${sr}`, ch = raw.get(key) ?? model(kind, z, sr); raw.set(key, ch); b = ctx.createBuffer(2, ch[0].length, sr); ch.forEach((d, i) => b.copyToChannel(d, i)); mine.set(id, b); }
  return { buffer: b, rate: 2 ** ((midi - z) / 12) };
}
/** Compute an instrument's notes a few at a time, so the first touch never waits. */
export function warm(ctx, kind, lo = 42, hi = 96) { if (!['harp', 'marimba', 'crystal'].includes(kind)) return; const list = []; for (let m = lo; m <= hi; m += ZONE) list.push(m); list.sort((a, b) => Math.abs(a - 66) - Math.abs(b - 66)); const go = () => { const t = performance.now(); while (list.length && performance.now() - t < 6) sample(ctx, kind, list.shift()); if (list.length) setTimeout(go, 12); }; go(); }
