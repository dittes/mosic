import { BAR, STEP, secondsPerTick } from '../core/util.js';
import { audibleEvents } from '../music/composer.js';
import { Graph } from './graph.js';
import { play } from './patches.js';

export const loopFrames = (p, sr = 48000) => Math.round(p.bars * 4 * 60 / p.tempo * sr);
const MAX_BYTES = 260e6, TAIL = 4.8;
const lags = new Map();
/** How many frames the signal path delays a sound (look-ahead, oversampling), measured with one click, so bar lines land on the frame in every browser. */
async function latency(OC, sr) {
  if (!lags.has(sr)) lags.set(sr, (async () => {
    const at = 1024, ctx = new OC(2, 4096, sr), g = new Graph(ctx); await g.useWorklet(); for (const s of Object.values(g.strips)) { s.d.gain.value = s.r.gain.value = 0; s.f.frequency.value = g.top; }
    const b = ctx.createBuffer(1, 1, sr), n = ctx.createBufferSource(); b.getChannelData(0)[0] = .2; n.buffer = b; n.connect(g.strips.melody.in); n.start(at / sr);
    const d = (await ctx.startRendering()).getChannelData(0); let m = 0, k = at; for (let i = at; i < 4096; i++) if (Math.abs(d[i]) > m) { m = Math.abs(d[i]); k = i; } return k - at;
  })().catch(() => { lags.delete(sr); return Math.round(sr * .009); }));
  return lags.get(sr);
}
/** Whole bars played before a loop starts: long enough for tails, and for any held note that crosses the loop point. */
function warmUp(p, start, len, spt) {
  let s = 6; for (const t of p.tracks) for (const e of audibleEvents(p, t)) { const left = start + len - e.tick; if (left > 0 && left <= len && e.length > left - .5 / spt) s = Math.max(s, left * spt + .5); }
  return Math.min(Math.ceil(len / BAR), Math.max(1, Math.ceil(s / (BAR * spt) - 1e-9)));
}
export function budget(p, mode, sr) { const s = p.bars * 240 / p.tempo + (mode === 'loop' ? 14 : 6); return { seconds: s, bytes: s * sr * 8, ok: s * sr * 8 < MAX_BYTES }; }

/** Offline render through the live patch graph. Loop mode warms the effects, then trims to the exact bar line. */
export async function render(p, { mode = 'loop', sampleRate = 48000, only = null, onProgress, signal, from = 0, bars = null } = {}) {
  const spt = secondsPerTick(p.tempo), start = from * BAR, len = (bars ?? p.bars - from) * BAR, L = p.bars * BAR;
  const frames = Math.round(len * spt * sampleRate), warmBars = mode === 'loop' ? warmUp(p, start, len, spt) : 0, warm = warmBars * BAR, warmF = Math.round(warm * spt * sampleRate), tail = mode === 'song' ? Math.round(TAIL * sampleRate) : 0;
  const OC = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext, ctx = new OC(2, warmF + frames + tail + 4096, sampleRate), g = new Graph(ctx, undefined, { loop: mode === 'loop' ? frames / sampleRate : 0 });
  const solo = p.tracks.some(t => t.solo), kit = p.tracks.find(t => t.id === 'drums'), kicks = kit && !kit.mute && (kit.solo || !solo);
  const [lag] = await Promise.all([latency(OC, sampleRate), g.useWorklet()]); g.mix(only ? { ...p, tracks: p.tracks.map(t => ({ ...t, mute: !only.includes(t.id), solo: false })) } : p, 0, 0);
  const put = (a, b) => { // song ticks relative to the start; negative is warm-up
    for (let k = Math.ceil(a / STEP) * STEP; k < b; k += STEP) g.automate(p, ((start + k) % L + L) % L, Math.max(0, (k + warm) * spt), k === -warm ? .001 : .04);
    for (const t of p.tracks) { const mine = !only || only.includes(t.id), duck = t === kit && kicks; if (!mine && !duck) continue; const list = audibleEvents(p, t);
      for (let k = a; k < b;) { const at = mode === 'loop' ? start + (((k % len) + len) % len) : start + k, end = Math.min(b, k + (start + len - at)); if (end <= k) break;
        for (const e of list) if (e.tick >= at && e.tick < at + (end - k)) { const time = (k + e.tick - at + warm) * spt; if (duck && e.midi === 36) g.duckAt(time, e.velocity / 127); if (mine) play(ctx, g.strips[t.id].in, t.patch, { time, midi: e.midi, velocity: e.velocity, dur: e.length * spt, phase: e.tick * spt }); } k = end; } }
  };
  // A loop also hears the first notes of its next pass, because the compressor and limiter look ahead.
  const total = (warm + len) * spt, slice = BAR, stop = mode === 'loop' ? len + Math.ceil(.06 / spt) : len;
  if (typeof ctx.suspend === 'function') {
    put(-warm, -warm + slice * 2);
    for (let k = -warm + slice * 2; k < stop; k += slice) { const at = (k + warm) * spt - .25; ctx.suspend(at).then(() => { if (!signal?.aborted) put(k, Math.min(stop, k + slice)); onProgress?.(at / total); ctx.resume(); }); }
  } else put(-warm, stop);
  const buf = await ctx.startRendering(); if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const n = frames + tail, fade = tail ? Math.round(sampleRate * .8) : 0, out = [0, 1].map(c => { const o = buf.getChannelData(c).slice(warmF + lag, warmF + lag + n); for (let i = 0; i < fade; i++) { const x = i / fade; o[n - 1 - i] *= x * x; } return o; });
  return { channels: out, sampleRate, frames: n };
}
export function wav({ channels: [l, r], sampleRate: sr, frames: n }) {
  const b = new DataView(new ArrayBuffer(44 + n * 4)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 2, true); b.setUint32(24, sr, true); b.setUint32(28, sr * 4, true); b.setUint16(32, 4, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 4, true);
  const o = new Int16Array(b.buffer, 44); let seed = 1;
  const dither = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 1) / 2147483648 - .5; };
  for (let i = 0; i < n; i++) { o[i * 2] = Math.max(-32768, Math.min(32767, Math.round(l[i] * 32767 + dither()))); o[i * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round(r[i] * 32767 + dither()))); }
  return new Blob([b.buffer], { type: 'audio/wav' });
}
export const peaks = ({ channels: [l, r] }) => { let pk = 0, e = 0; for (let i = 0; i < l.length; i++) { const a = Math.max(Math.abs(l[i]), Math.abs(r[i])); if (a > pk) pk = a; e += (l[i] ** 2 + r[i] ** 2) / 2; } return { peak: pk, rms: Math.sqrt(e / l.length) }; };
