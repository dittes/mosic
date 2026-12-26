/** One immutable project at a time, plus history. Everything else subscribes. */
export class Store {
  constructor(project) { this.project = project; this.undoStack = []; this.redoStack = []; this.takes = [{ n: project.take, project }]; this.subs = new Set(); this.rev = 0; this.base = null; this.readonly = false; }
  on(fn) { this.subs.add(fn); return () => this.subs.delete(fn); }
  emit(info) { this.rev++; for (const f of this.subs) f({ rev: this.rev, project: this.project, ...info }); }
  /** One gesture, one take, one accepted suggestion = one entry. `merge` folds repeated slider moves together. */
  commit(label, next, { merge = null, say = null } = {}) {
    const prev = this.base ?? this.project; this.base = null;
    if (next === prev) { if (this.project !== prev) { this.project = prev; this.emit({ prev, kind: 'revert' }); } return false; }
    const top = this.undoStack[this.undoStack.length - 1], now = Date.now();
    if (merge && top?.merge === merge && now - top.at < 900 && !this.redoStack.length) top.at = now;
    else { this.undoStack.push({ label, project: prev, merge, at: now }); if (this.undoStack.length > 120) this.undoStack.shift(); }
    this.redoStack.length = 0; const was = this.project; this.project = next;
    if (next.take !== prev.take) { this.noteTake(prev); this.noteTake(next); }
    this.emit({ prev: was, kind: 'commit', label, say }); return true;
  }
  /** Audible while a gesture is still in the hand; commit or revert ends it. */
  preview(next) { if (!this.base) this.base = this.project; const prev = this.project; this.project = next; this.emit({ prev, kind: 'preview' }); }
  revert() { if (!this.base) return; const prev = this.project; this.project = this.base; this.base = null; this.emit({ prev, kind: 'revert' }); }
  noteTake(p) { const i = this.takes.findIndex(t => t.n === p.take); if (i >= 0) this.takes[i] = { n: p.take, project: p }; else this.takes.push({ n: p.take, project: p }); this.takes.sort((a, b) => a.n - b.n); if (this.takes.length > 16) this.takes.shift(); }
  step(from, to, kind) { if (this.base) this.revert(); const e = from.pop(); if (!e) return null; const prev = this.project; to.push({ label: e.label, project: prev }); this.project = e.project; this.emit({ prev, kind, label: e.label }); return e.label; }
  undo() { return this.step(this.undoStack, this.redoStack, 'undo'); }
  redo() { return this.step(this.redoStack, this.undoStack, 'redo'); }
  load(project, { readonly = false } = {}) { const prev = this.project; this.base = null; this.project = project; this.undoStack = []; this.redoStack = []; this.takes = [{ n: project.take, project }]; this.readonly = readonly; this.emit({ prev, kind: 'load' }); }
  track(id) { return this.project.tracks.find(t => t.id === id); }
}
export const editTrack = (p, id, fn) => ({ ...p, recipe: p.recipe && null || undefined, tracks: p.tracks.map(t => t.id === id ? fn(t) : t) });
export const setMix = (p, id, patch) => ({ ...p, tracks: p.tracks.map(t => t.id === id ? { ...t, ...patch } : t) });
