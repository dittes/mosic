/* Offline summary of a recording: loudness outline, transient density and spectral balance. Works in chunks so it can be cancelled. */
let job = 0;
onmessage = async ({ data }) => {
  if (data.cancel) { job++; return; } const my = ++job, { x, sampleRate: sr } = data, hop = Math.floor(sr * .023), n = Math.floor(x.length / hop), peaks = new Float32Array(400); let lp = 0, hp = 0, last = 0, mean = 0, on = 0, gap = 9; const kl = 1 - Math.exp(-2 * Math.PI * 180 / sr), kh = 1 - Math.exp(-2 * Math.PI * 3200 / sr); let El = 0, Eh = 0, Ea = 0;
  for (let f = 0; f < n; f++) {
    let e = 0; for (let i = f * hop; i < (f + 1) * hop; i++) { const v = x[i]; lp += kl * (v - lp); hp += kh * (v - hp); const h = v - hp; El += lp * lp; Eh += h * h; Ea += v * v; e += lp * lp * 2 + h * h; const b = Math.min(399, Math.floor(i / x.length * 400)), a = Math.abs(v); if (a > peaks[b]) peaks[b] = a; }
    e = Math.sqrt(e / hop); const flux = e - last; last = e; mean += (Math.max(0, flux) - mean) * .03; gap += hop / sr; if (flux > mean * 3 + .012 && gap > .11) { on++; gap = 0; }
    if (f % 600 === 599) { await new Promise(r => setTimeout(r)); if (my !== job) return; postMessage({ progress: f / n }); }
  }
  postMessage({ done: true, peaks, density: on / (x.length / sr), low: El / (Ea || 1), high: Eh / (Ea || 1) });
};
