/* Look-ahead true-peak limiter. 3 ms delay, linked stereo, 4x oversampled detection, ceiling just under -1 dBTP. */
const TAPS = 12, PHASES = [1, 2, 3].map(p => { // windowed-sinc quarter-sample interpolators
  const h = new Float32Array(TAPS); let sum = 0;
  for (let i = 0; i < TAPS; i++) { const x = i - TAPS / 2 + 1 - p / 4, w = .5 + .5 * Math.cos(Math.PI * x / (TAPS / 2 + .5)); h[i] = (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w; sum += h[i]; }
  return h.map(v => v / sum);
});
class MosicLimiter extends AudioWorkletProcessor {
  constructor() {
    super(); this.n = Math.max(128, Math.round(sampleRate * .003)); this.buf = [new Float32Array(this.n), new Float32Array(this.n)]; this.his = [new Float32Array(TAPS * 2), new Float32Array(TAPS * 2)];
    this.i = 0; this.k = 0; this.gain = 1; this.hold = 0; this.target = 1; this.rel = 1 - Math.exp(-1 / (sampleRate * .12)); this.att = 1 - Math.exp(-5.5 / (this.n - TAPS / 2));
  }
  /** Largest value on or between the last few samples of one channel. */
  peak(h, k, x) {
    h[k] = h[k + TAPS] = x; let m = Math.abs(x); if (m < .5 && Math.abs(h[k + TAPS - 1]) < .5 && Math.abs(h[k + TAPS / 2]) < .5) return m;
    for (const f of PHASES) { let y = 0; for (let i = 0; i < TAPS; i++) y += f[i] * h[k + 1 + i]; if (y < 0) y = -y; if (y > m) m = y; } return m;
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0], C = .87; if (!out.length) return true;
    const L = inp[0], R = inp[1] ?? inp[0], n = out[0].length;
    for (let s = 0; s < n; s++) {
      const l = L ? L[s] : 0, r = R ? R[s] : 0, pk = Math.max(this.peak(this.his[0], this.k, l), this.peak(this.his[1], this.k, r)), want = pk > C ? C / pk : 1; this.k = (this.k + 1) % TAPS;
      if (want <= this.target) { this.target = want; this.hold = this.n; } else if (this.hold > 0) this.hold--; else this.target = want;
      this.gain += (this.target - this.gain) * (this.target < this.gain ? this.att : this.rel);
      const a = this.buf[0][this.i] * this.gain, b = this.buf[1][this.i] * this.gain;
      out[0][s] = a > .95 ? .95 : a < -.95 ? -.95 : a; if (out[1]) out[1][s] = b > .95 ? .95 : b < -.95 ? -.95 : b;
      this.buf[0][this.i] = l; this.buf[1][this.i] = r; this.i = (this.i + 1) % this.n;
    }
    return true;
  }
}
registerProcessor('mosic-limiter', MosicLimiter);
