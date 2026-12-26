import { validate } from '../core/schema.js';
const DB = 'mosic', V = 1;
/** IndexedDB with an in-memory stand-in, so a blocked or full disk never costs the session. */
export class Library {
  constructor() { this.mem = new Map(); this.ok = false; this.failed = false; }
  async open() {
    try {
      this.db = await new Promise((res, rej) => { const q = indexedDB.open(DB, V); q.onupgradeneeded = () => { const d = q.result; d.createObjectStore('projects', { keyPath: 'id' }); d.createObjectStore('previous', { keyPath: 'id' }); d.createObjectStore('recordings', { keyPath: 'id' }); d.createObjectStore('meta', { keyPath: 'id' }); }; q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); q.onblocked = () => rej(new Error('blocked')); setTimeout(() => rej(new Error('timeout')), 3000); });
      this.db.onversionchange = () => this.db.close(); this.ok = true;
    } catch { this.ok = false; } return this.ok;
  }
  tx(stores, mode, fn) { return new Promise((res, rej) => { const t = this.db.transaction(stores, mode); let out; t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error ?? new Error('aborted')); out = fn(t); }); }
  /** Resolves only once the transaction has completed. The replaced version is kept as the last good revision. */
  async save(p, thumb = null) {
    const row = { id: p.id, project: p, title: p.title, palette: p.palette, at: Date.now(), thumb }; this.mem.set(p.id, row);
    if (!this.ok) throw new Error('no-storage');
    await this.tx(['projects', 'previous'], 'readwrite', t => { const s = t.objectStore('projects'), g = s.get(p.id); g.onsuccess = () => { if (g.result) t.objectStore('previous').put(g.result); s.put({ ...row, thumb: thumb ?? g.result?.thumb ?? null }); }; });
  }
  async list() { const a = this.ok ? await this.tx('projects', 'readonly', t => t.objectStore('projects').getAll()).catch(() => []) : [...this.mem.values()]; return a.sort((x, y) => y.at - x.at); }
  async get(id) {
    const row = this.ok ? await this.tx('projects', 'readonly', t => t.objectStore('projects').get(id)).catch(() => null) : this.mem.get(id); if (!row?.project) return null;
    try { const p = validate(row.project); return p.future ? null : p; } catch { const b = await this.tx('previous', 'readonly', t => t.objectStore('previous').get(id)).catch(() => null); try { const p = validate(b?.project); return p.future ? null : p; } catch { return null; } }
  }
  async remove(id) { this.mem.delete(id); if (this.ok) await this.tx(['projects', 'previous'], 'readwrite', t => { t.objectStore('projects').delete(id); t.objectStore('previous').delete(id); }); }
  async addRecording(r) { if (!this.ok) return false; try { await this.tx('recordings', 'readwrite', t => { t.objectStore('recordings').put(r); }); return true; } catch { const { blob, ...m } = r; void blob; try { await this.tx('recordings', 'readwrite', t => { t.objectStore('recordings').put(m); }); } catch { /* listed for this session only */ } return false; } }
  async recordings() { return this.ok ? (await this.tx('recordings', 'readonly', t => t.objectStore('recordings').getAll()).catch(() => [])).sort((a, b) => b.at - a.at) : []; }
  async dropRecording(id) { if (this.ok) await this.tx('recordings', 'readwrite', t => { t.objectStore('recordings').delete(id); }); }
  async setMeta(id, value) { if (this.ok) await this.tx('meta', 'readwrite', t => { t.objectStore('meta').put({ id, value }); }).catch(() => {}); }
  async meta(id) { return this.ok ? (await this.tx('meta', 'readonly', t => t.objectStore('meta').get(id)).catch(() => null))?.value : null; }
}
