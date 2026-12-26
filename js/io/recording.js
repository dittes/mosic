import { uid } from '../core/util.js';
import { sceneFor } from '../music/tools.js';
/** A local file, played by a media element and heard by an analyser. Playback never depends on the analysis. */
export class Recording {
  constructor(app, blob, meta) { this.app = app; this.blob = blob; this.name = meta?.name ?? blob.name ?? 'Recording'; this.id = meta?.id ?? uid('f'); this.url = URL.createObjectURL(blob); this.el = new Audio(); this.el.preload = 'auto'; this.el.src = this.url; this.peaks = null; }
  get playing() { return !this.el.paused && !this.el.ended; } get time() { return this.el.currentTime; } get length() { return Number.isFinite(this.el.duration) ? this.el.duration : 0; }
  ready() { return new Promise((ok, no) => { if (this.el.readyState >= 1) return ok(); this.el.onloadedmetadata = () => ok(); this.el.onerror = () => no(new Error('unsupported')); setTimeout(() => no(new Error('timeout')), 12000); }); }
  wire() { if (this.src) return; const E = this.app.engine; this.src = E.ctx.createMediaElementSource(this.el); E.recAn ??= Object.assign(E.ctx.createAnalyser(), { fftSize: 2048, smoothingTimeConstant: .72 }); this.src.connect(E.recAn); this.src.connect(E.split); this.src.connect(E.graph.vol); }
  async play() { await this.app.engine.unlock(); this.wire(); await this.el.play(); } pause() { this.el.pause(); } stop() { this.el.pause(); this.el.currentTime = 0; } seek(t) { this.el.currentTime = t; }
  async analyze(onDone) {
    if (this.blob.size > 90e6) return onDone(null); try { const O = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext, c = new O(1, 1, 22050), b = await c.decodeAudioData(await this.blob.arrayBuffer()); if (this.dead) return; const x = b.numberOfChannels > 1 ? b.getChannelData(0).map((v, i) => (v + b.getChannelData(1)[i]) / 2) : b.getChannelData(0).slice(); this.worker = new Worker(new URL('./analyze.worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => { if (data.done) { this.peaks = data.peaks; this.info = data; this.worker.terminate(); onDone(sceneFor(data)); } }; this.worker.onerror = () => onDone(null); this.worker.postMessage({ x, sampleRate: b.sampleRate }, [x.buffer]); } catch { onDone(null); }
  }
  close() { this.dead = true; this.worker?.terminate(); this.el.pause(); this.src?.disconnect(); this.el.removeAttribute('src'); this.el.load(); URL.revokeObjectURL(this.url); }
}
