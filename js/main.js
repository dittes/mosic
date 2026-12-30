import { BAR, STEP, TPQ, clamp, newSeed, uid, slug, fmtTime, plural } from './core/util.js';
import { Store, editTrack, setMix } from './core/store.js';
import { create, blank as blankProject, newTake, reroll, withPalette, withKey, allPinned, audibleEvents } from './music/composer.js';
import { PALETTES, PARTS, partName } from './music/palettes.js';
import { parseKey, chordPcs, voice, toIndex, fromIndex } from './music/theory.js';
import { Engine } from './audio/engine.js';
import { Ink } from './ui/ink.js';
import { Stage, SCENES } from './visual/stage.js';
import { h, s, fill, btn, slider, select, icon, ask, dialog, download } from './ui/dom.js';
import { Parts, Inspector, Detail, bars, describe } from './ui/parts.js';
import { Library } from './io/library.js';

const $ = id => document.getElementById(id), body = document.body, saved = (() => { try { return JSON.parse(localStorage.getItem('mosic') ?? '{}'); } catch { return {}; } })();
const settings = { motion: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'still' : 'gentle', volume: 70, offset: 0, background: false, ...saved };
const app = { settings, view: 'play', part: 'melody', tool: null, bar: 0, marked: new Set(), marking: false, wild: 50, ring: 'kick', everyBar: true, drifts: [], drifting: false, detail: false, follow: false, started: false, offline: false, recording: null };
const store = app.store = new Store({ ...create({ palette: 'afterglow', seed: newSeed() }), id: uid('p') });
const engine = app.engine = new Engine(store); engine.volume = settings.volume / 100; engine.offset = settings.offset;
const lib = app.lib = new Library();

/* ---------- feedback ---------- */
let sayTimer; app.say = t => { clearTimeout(sayTimer); sayTimer = setTimeout(() => { $('live').textContent = ''; requestAnimationFrame(() => { $('live').textContent = t; }); }, 60); };
app.toast = (text, { action, label, keep = false, id = null } = {}) => { const host = $('toasts'); if (id) host.querySelector(`[data-id="${id}"]`)?.remove(); while (host.children.length > 2) host.firstChild.remove(); const t = h('div', { class: 'toast', role: 'status', 'data-id': id }, h('span', {}, text), action && btn(label, () => { t.remove(); action(); }), keep && btn('Dismiss', () => t.remove(), { i: 'close', icon: true, cls: 'flat' })); host.append(t); if (!keep) setTimeout(() => t.remove(), action ? 9000 : 4200); return t; };

/* ---------- ink and stage ---------- */
const ink = app.ink = new Ink($('ink'), store, engine, {
  window: () => { if (app.view === 'draw') { app.bar = Math.floor(ink.win.start / BAR); refresh(); } }, select: () => refresh(),
  touch: () => { if (app.view === 'watch') wake(); }, blocked: () => { if (store.readonly) app.toast('This piece was made by a newer Mosic, so it is read-only here.'); },
  committed: (tool, raw, g) => {
    if (tool === 'pencil' || tool === 'reshape') { const G = ink.geo(), pts = raw.length > 2 ? raw : null, ids = tool === 'pencil' ? ink.sel : new Set(g.map.keys()); if (pts && ids.size > 1 && app.view === 'draw') offerFit(G, pts, ids); }
    if (app.drawFirst && ink.geo().notes.length >= 3) { app.drawFirst = false; app.toast('That is your tune. Add a band around it?', { action: addBand, label: 'Add a band', id: 'band' }); }
    if (!app.started && app.view === 'play') $('go').textContent = 'Make music';
  },
});
const stage = app.stage = new Stage($('art'), store, engine, ink, { lost: () => app.toast('The scene stopped, so Mosic drew a simpler picture. Your score is safe.', { action: () => app.restoreScene(), label: 'Restore scene', keep: true, id: 'lost' }) });
stage.motion = settings.motion; ink.editGoal = 0;
app.stillPos = f => settings.motion === 'still' ? Math.floor(f * 16) / 16 : f;
app.restoreScene = () => { const ok = stage.restore(); if (ok) stage.scene(store.project.scene.id); app.toast(ok ? 'Scene restored.' : 'Graphics are still unavailable. The simple picture stays on.'); };
function offerFit(G, pts, ids) { // remember the hand's own curve, before rounding to the scale
  const raw = G.notes.filter(n => ids.has(n.id)).map(n => { const x = G.x(n.tick) + (app.view === 'draw' ? G.rect.w / (G.win.len / STEP) / 2 : 0); let b = pts[0]; for (const q of pts) if (Math.abs(q[0] - x) < Math.abs(b[0] - x)) b = q; return { id: n.id, value: G.lo + (1 - (b[1] - G.rect.y) / G.rect.h) * (G.hi - G.lo) }; }); const base = store.project, id = ink.trackId; let tight = 0;
  import('./music/tools.js').then(T => { const el = slider({ label: 'Fit to the chords', k: 'fit', fmt: v => v ? `${v}%` : 'As drawn', get: () => tight, set: v => { tight = v; store.commit('Fit drawing', v ? T.fitDrawing(base, id, raw, v / 100) : base, { merge: 'fit' }); } }); app.fit = { el, base }; refresh(); });
}
function addBand() { if (!store.track('melody').pinned) store.commit('Pin melody', { ...store.project, tracks: store.project.tracks.map(t => t.id === 'melody' ? { ...t, pinned: true, pinEnergy: store.project.macros.energy } : t) }); app.newTake(); app.setView('play'); app.play(); }

/* ---------- composing ---------- */
let worker = null, jobs = new Map(), jobId = 0;
function compose(job, args) { // Result comes back tagged with the project it was made from.
  try { worker ??= Object.assign(new Worker(new URL('./music/composer.worker.js', import.meta.url), { type: 'module' }), { onmessage: ({ data }) => { jobs.get(data.id)?.(data.result ?? null); jobs.delete(data.id); }, onerror: () => { for (const f of jobs.values()) f(null); jobs.clear(); worker = null; } }); } catch { return Promise.resolve(null); }
  const id = ++jobId; return new Promise(res => { jobs.set(id, res); worker.postMessage({ id, job, args }); });
}
const local = { newTake: (p, a) => newTake(p, a.seed), reroll: (p, a) => reroll(p, a.track, a), palette: (p, a) => withPalette(p, a.palette, a.seed) };
function stageJob(label, job, args, done) {
  const base = store.project; let early = null; if (engine.playing) compose(job, { ...args, project: base }).then(r => { early = r; });
  engine.stage(label, p => { const r = early && p === base ? early : local[job](p, args); app.note = r.note || (r.blocked ? 'Everything here is pinned, so nothing changed.' : ''); done?.(r); return r.blocked ? null : r.project; }, { say: label }); app.afterStage();
}
app.afterStage = () => { if (!engine.pending && app.note) { app.toast(app.note); app.note = ''; } refresh(); };
app.newTake = async () => {
  if (store.readonly) return; if (allPinned(store.project)) { const id = await ask('Every part is pinned', 'A new take needs at least one part it may change. Which one should it be?', PARTS.map(x => [x.id, `Unpin ${x.name}`])); if (!id) return; app.pin(id); }
  stageJob('New take', 'newTake', { seed: newSeed() });
};
app.reroll = (id = app.part) => { const t = store.track(id); if (t.pinned) { app.toast(`${partName(id)} is pinned.`, { action: () => { app.pin(id); app.reroll(id); }, label: 'Unpin and reroll', id: 're' }); return; } const b = [...app.marked].filter(b => b < store.project.bars); stageJob(`Reroll ${partName(id).toLowerCase()}`, 'reroll', { track: id, seed: newSeed(), wild: app.wild / 100, bars: b.length && id === app.part ? b : null }); };
app.pin = id => { const t = store.track(id), on = !t.pinned; store.commit(on ? 'Pin' : 'Unpin', { ...store.project, tracks: store.project.tracks.map(x => x === t ? { ...x, pinned: on, pinEnergy: on ? store.project.macros.energy : undefined } : x) }, { say: `${partName(id)} ${on ? 'pinned' : 'unpinned'}` }); };
app.pinBars = (id, list) => { const t = store.track(id), all = list.every(b => t.pinBars?.includes(b)), next = all ? (t.pinBars ?? []).filter(b => !list.includes(b)) : [...new Set([...(t.pinBars ?? []), ...list])].sort((a, b) => a - b); store.commit(all ? 'Unpin bars' : 'Pin bars', { ...store.project, tracks: store.project.tracks.map(x => x === t ? { ...x, pinBars: next.length ? next : undefined } : x) }, { say: `${plural(list.length, 'bar')} ${all ? 'unpinned' : 'pinned'}` }); };
app.mix = (id, patch, label, merge) => store.commit(label, setMix(store.project, id, patch), merge ? { merge: `${label}-${id}` } : {});
app.editNotes = (label, fn) => { const ids = ink.sel; store.commit(label, editTrack(store.project, app.part, t => ({ ...t, events: t.events.map(n => ids.has(n.id) ? fn(n) : n).sort((a, b) => a.tick - b.tick) })), { say: label }); const e = store.track(app.part).events.find(n => ids.has(n.id)); if (e) engine.audition(app.part, e.midi, e.velocity, .3); };
app.addNote = bar => { const p = store.project, t = store.track(app.part), used = new Set(t.events.map(e => Math.round(e.tick / STEP))); let st = bar * 16; while (used.has(st) && st < bar * 16 + 15) st++; const key = parseKey(p.key), r = PALETTES[p.palette].range[app.part], mid = r && Math.round((toIndex(r[0], key) + toIndex(r[1], key)) / 2), pcs = chordPcs(key, p.chords[bar]), midi = app.part === 'drums' ? 38 : fromIndex([0, 1, -1, 2, -2, 3].map(d => mid + d).find(i => pcs.includes(((fromIndex(i, key) % 12) + 12) % 12)) ?? mid, key), id = uid('u'); store.commit('Add note', editTrack(p, app.part, t => ({ ...t, events: [...t.events, { id, tick: st * STEP, length: 460, midi, velocity: 88 }].sort((a, b) => a.tick - b.tick) })), { say: 'Note added' }); ink.sel = new Set([id]); engine.audition(app.part, midi, 80, .3); refresh(); };
app.setPalette = v => { if (v !== store.project.palette) stageJob(`Palette: ${PALETTES[v].name}`, 'palette', { palette: v, seed: newSeed() }); };
app.setKey = async name => { const p = store.project; if (name === p.key) return; const pins = p.tracks.filter(t => t.pinned && t.id !== 'drums' && t.events.length); let mode = 'move'; if (pins.length) { mode = await ask('Pinned notes and a new key', `${pins.map(t => partName(t.id)).join(' and ')} ${pins.length > 1 ? 'are' : 'is'} pinned. Moving to ${name} would change those pitches.`, [['move', 'Move them too'], ['keep', 'Leave them as they are'], [null, 'Cancel']]); if (!mode) { refresh(); return; } } store.commit('Key', withKey(store.project, name, mode), { say: `Key is now ${name}` }); };
app.setScene = id => store.commit('Scene', { ...store.project, scene: { ...store.project.scene, id, chosen: true } }, { merge: 'scene', say: `Scene ${SCENES.find(s => s.id === id).name}` });
app.grow = async () => { const T = await import('./music/tools.js'), src = store.project, q = T.grow(src); if (!q) { app.toast('This loop could not be arranged. Try it with an eight-bar loop.'); return; } app.source = src; store.commit('Grow to 32 bars', q, { say: 'Arranged into 32 bars' }); app.toast('Arranged into 32 bars. Your loop is kept.', { action: () => app.setTool('board'), label: 'Open Storyboard' }); };
app.backToLoop = () => { store.commit('Back to the loop', { ...app.source, id: store.project.id }); };
app.answer = async () => { const T = await import('./music/tools.js'), r = T.answer(store.project, app.part, ink.sel, newSeed()); if (r.why) { const t = store.track(app.part), held = t.pinned || t.pinBars?.length; app.toast(r.why, held ? { label: t.pinned ? 'Unpin and answer' : 'Unpin bars and answer', id: 'ans', action: () => { t.pinned ? app.pin(app.part) : app.pinBars(app.part, t.pinBars); app.answer(); } } : {}); return; } ink.ghosts = r.events; ink.setWindow(r.bar * BAR, innerWidth < 768 ? BAR : BAR * 2); app.detail = false; const id = app.part; r.events.forEach(e => { if (!engine.playing) setTimeout(() => ink.ghosts === r.events && engine.audition(id, e.midi, 62, .3), (e.tick - r.bar * BAR) * 60000 / (TPQ * store.project.tempo)); }); refresh(); };
const ghost = yes => { const g = ink.ghosts; ink.ghosts = null; if (yes) { store.commit('Accept answer', editTrack(store.project, app.part, t => ({ ...t, events: [...t.events, ...g].sort((a, b) => a.tick - b.tick) })), { say: `${plural(g.length, 'note')} added` }); ink.sel = new Set(g.map(e => e.id)); } refresh(); };
app.drift = async () => { app.drifting = !app.drifting; if (app.drifting) { app.T = await import('./music/tools.js'); app.driftBars = 0; if (!store.project.loop) store.commit('Loop', { ...store.project, loop: true }); app.play(); app.toast('Drift changes one small thing every eight bars. Press Keep this to stay.'); } else app.toast('Kept this version.'); refresh(); };
app.keepDrift = i => { app.drifting = false; store.commit('Keep variation', { ...app.drifts[i].project, id: store.project.id }); refresh(); };
app.quick = () => import('./ui/dialogs.js').then(m => m.quickDialog(app)); app.rescue = () => import('./ui/dialogs.js').then(m => m.rescueDialog(app));
app.confirmLinked = async (i, linked) => { const T = await import('./music/tools.js'), p = store.project, q = T.syncLinked(p, i); if (!q) return; if (await ask('Update linked sections?', `The notes, chords and energy of section ${i + 1} will replace ${linked.map(k => `section ${k + 1} (${p.sections[k].name}, ${plural(p.sections[k].bars, 'bar')})`).join(' and ')}. The piece will be ${plural(q.bars, 'bar')} long.`, [[true, 'Update them', 'primary small'], [false, 'Cancel']])) store.commit('Update linked sections', q); };
app.demo = () => { if (engine.playing) return; const p = store.project, k = parseKey(p.key); if (app.part === 'chords') { const [lo, hi] = PALETTES[p.palette].range.chords; engine.chord(voice(null, chordPcs(k, p.chords[0]), lo, hi)); } else { const e = audibleEvents(p, store.track(app.part))[0]; engine.audition(app.part, e?.midi ?? 60, 84, .5); } };

/* ---------- transport ---------- */
app.play = async from => {
  if (app.recording) { try { await app.recording.play(); } catch { app.toast('This browser would not start the recording. Press Play again.'); } refresh(); return; }
  try { await engine.play(from); } catch (e) { app.toast(e.message === 'no-audio' ? 'This browser has no Web Audio, so Mosic cannot play. You can still edit and export MIDI.' : 'The browser is holding the sound back. Press Play once more.', { id: 'audio', keep: true }); }
};
app.pause = () => app.recording ? (app.recording.pause(), refresh()) : engine.pause();
app.toggle = () => playing() ? app.pause() : app.play();
app.stop = () => { if (app.recording) { app.recording.stop(); refresh(); } else engine.stop(); };
const playing = () => app.recording ? app.recording.playing : engine.playing;
app.undo = () => { if (app.view === 'worlds' && app.worlds) return app.worlds.undo(); ink.cancel(); const l = store.undo(); app.say(l ? `Undid ${l.toLowerCase()}` : 'Nothing to undo'); }; app.redo = () => { if (app.view === 'worlds' && app.worlds) return app.worlds.redo(); const l = store.redo(); app.say(l ? `Redid ${l.toLowerCase()}` : 'Nothing to redo'); };
engine.on(e => {
  if (e.type === 'bar' && app.drifting && ++app.driftBars > 1 && (app.driftBars - 1) % 8 === 0) { const r = app.T.drift(store.project, newSeed()); if (r) { app.drifts.unshift({ label: `${partName(r.part)}, ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`, project: store.project }); app.drifts.length = Math.min(8, app.drifts.length); store.commit('Drift', r.project, { say: `Drift changed ${partName(r.part)}` }); } }
  if (e.type === 'pending' && e.applied && app.note) { app.toast(app.note); app.note = ''; }
  if (e.type === 'interrupted') app.toast('Sound was interrupted. Your place is kept.', { action: () => app.play(), label: 'Resume', keep: true, id: 'resume' });
  if (e.type === 'play') $('toasts').querySelector('[data-id=resume]')?.remove();
  if (!['bar', 'loop'].includes(e.type)) refresh();
});

/* ---------- views ---------- */
const TOOLS = ['terrain', 'board', 'pads']; let tools = {}, toolKey = null;
app.setView = v => { const want = v === 'draw' ? `#/draw/${app.tool ?? app.part}` : `#/${v}`; if (location.hash !== want) location.hash = want; else route(); };
app.setPart = id => { app.part = id; app.tool = null; app.setView('draw'); }; app.setTool = id => { app.tool = id; app.setView('draw'); };
async function route() {
  const m = /^#\/(play|worlds|draw|watch|open)(?:\/([\w.~+-]+))?/.exec(location.hash);
  if (location.hash.startsWith('#r=')) { const code = location.hash.slice(3); history.replaceState(null, '', '#/play'); await openLink(code); }
  else if (m?.[1] === 'open') { history.replaceState(null, '', '#/play'); await app.openSaved(m[2]); }
  const v = m && m[1] !== 'open' ? m[1] : 'play', was = app.view; if (v === 'draw' && m[2]) { if (TOOLS.includes(m[2])) app.tool = m[2]; else if (PARTS.some(p => p.id === m[2])) { app.part = m[2]; app.tool = null; } }
  if (app.recording && (v === 'draw' || v === 'worlds')) { app.toast(v === 'draw' ? 'This recording has no editable notes.' : 'Worlds play along with a score, not with a recording.', { action: () => app.newScore(), label: 'Start a new score' }); location.hash = '#/play'; return; }
  if (v === 'worlds' && !app.worlds) { try { const { Worlds } = await import('./worlds/world.js'); app.worlds ??= new Worlds(app); } catch (e) { console.warn(e); app.toast('Worlds did not load. Check the connection and try again.'); location.hash = '#/play'; return; } if (!location.hash.startsWith('#/worlds')) return; }
  if (was === 'watch' && v !== 'watch' && document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); app.view = stage.view = v; body.dataset.view = v; ink.cancel(); if (v === 'worlds') { if (!app.started) { app.started = true; body.dataset.state = 'on'; queueSave(); } app.worlds.enter(); } else app.worlds?.leave(); if (v === 'watch') { wake(); if (was !== 'watch') requestAnimationFrame(() => $('watch').querySelector('button')?.focus({ preventScroll: true })); }
  for (const a of document.querySelectorAll('#views a')) a.dataset.v === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  if (was !== v || toolKey !== app.tool) { const t = tools[toolKey]; t?.leave?.(); toolKey = app.tool; if (!t || app.tool !== toolKey) app.marking = false; } if (v !== 'draw') { ink.ghosts = null; ink.sel.clear(); app.fit = null; }
  if (v === 'draw' && was !== 'draw') { app.bar = clamp(Math.floor(engine.position() / BAR), 0, store.project.bars - 1); ink.win = { start: app.bar * BAR, len: innerWidth < 768 ? BAR / 2 : BAR }; } refreshNow(); app.layout();
}
app.layout = () => {
  const W = innerWidth, H = innerHeight, v = app.view, phone = W < 768, short = H <= 480 && W > H, top = short ? 52 : phone ? 56 : 64, foot = short ? 0 : phone ? 132 : 88, side = short ? 118 : 0;
  body.style.setProperty('--pw', W < 1200 ? '0px' : body.classList.contains('fold') ? '60px' : '224px');
  if (v === 'draw') { const r = $('body')?.getBoundingClientRect(); if (r?.width) ink.rect = { x: r.left + 42, y: r.top + 16, w: Math.max(100, r.width - 56), h: Math.max(60, r.height - 34) }; }
  else if (v === 'watch') { const L = Math.min(phone ? 2 : 4, store.project.bars) * BAR; ink.rect = { x: W * .06, y: H * .26, w: W * .88, h: H * .34 }; ink.setWindow(Math.floor(engine.position() / L) * L, L); }
  else { const L = Math.min(phone ? 2 : 4, store.project.bars) * BAR, a = H - top - foot, b = short ? 118 : phone ? 170 : 176, head = short ? 44 : phone ? 120 : 150, x = phone ? 24 : Math.max(52, W * .06); ink.rect = { x, y: top + head, w: W - x * 2 - side, h: Math.max(70, (a - head - b) * (phone ? .82 : .9)) }; ink.setWindow(Math.floor(engine.position() / L) * L, L); }
  if (v === 'worlds') { app.worlds.update(); app.worlds.layout(); }
  ink._g = null; stage.dirty = true;
};

/* ---------- editor pane ---------- */
const editor = $('editor'), bar = h('div', { id: 'bar', role: 'toolbar', 'aria-label': 'Editing tools' }), pane = h('div', { id: 'body' }), stripHost = h('div'); editor.append(bar, pane, stripHost);
const strength = slider({ label: 'Strength', k: 'str', min: 1, max: 127, get: () => ink.strength, set: v => { ink.strength = v; } });
app.dropBar = b => { for (const e of stripHost.querySelectorAll('[data-bar]')) e.classList.toggle('in', b != null ? e.dataset.bar === String(b) : +e.dataset.bar === app.bar); };
let mode = '', loading = {};
function editorView() {
  const p = store.project, id = app.part; app.bar = clamp(app.bar, 0, p.bars - 1); const kind = app.tool ?? (app.detail ? 'detail' : id === 'drums' ? 'orbit' : id === 'chords' ? 'garden' : 'ink');
  const isInk = kind === 'ink'; ink.visible = isInk || app.view !== 'draw'; ink.active = !app.recording && (app.view === 'play' || (app.view === 'draw' && isInk)); $('ink').style.pointerEvents = ink.active || app.view === 'watch' ? '' : 'none'; $('ink').tabIndex = ink.active ? 0 : -1; ink.editGoal = app.view === 'draw' && isInk ? 1 : 0; ink.setTrack(app.view === 'draw' && isInk ? id : 'melody'); $('ink').setAttribute('aria-label', `${partName(ink.trackId)}. Arrow keys choose and move notes, Enter plays one, Delete removes it.`);
  ink.tool = app.view !== 'draw' ? 'reshape' : app.inkTool ??= 'pencil'; if (app.view !== 'draw') return;
  const short = innerHeight <= 480 && innerWidth > innerHeight; body.classList.toggle('noinsp', !!app.tool || (app.noInspector ??= innerWidth >= 768 && innerWidth < 1200) && innerWidth >= 768); const T = (t, name, i, k) => btn(name, () => { app.inkTool = t; refresh(); }, { i, pressed: app.inkTool === t, k, icon: innerWidth < 1640, title: name });
  fill(bar, isInk && h('div', { class: 'seg', role: 'group', 'aria-label': 'Tool' }, T('pencil', 'Draw', 'pencil', 't1'), T('select', 'Select', 'select', 't2'), T('erase', 'Erase', 'erase', 't3')), isInk && h('div', { class: 'seg', role: 'group', 'aria-label': 'Bars in view' }, btn('Previous', () => ink.page(-1), { i: 'left', icon: true, k: 'pv' }), btn('See less', () => ink.zoom(-1), { i: 'plus', icon: true, k: 'z1', title: 'Zoom in' }), btn('See more', () => ink.zoom(1), { i: 'minus', icon: true, k: 'z0', title: 'Zoom out' }), btn('Next', () => ink.page(1), { i: 'right', icon: true, k: 'nx' })),
    isInk && btn('Tie equal notes', () => { ink.tie = !ink.tie; refresh(); }, { i: 'tie', icon: true, pressed: ink.tie, k: 'tie' }), isInk && strength,
    !app.tool && btn('Follow', () => { app.follow = !app.follow; refresh(); }, { pressed: app.follow, k: 'fol', title: 'Keep the playing bar in view' }), !app.tool && btn('Detail', () => { app.detail = !app.detail; refresh(); }, { i: 'list', pressed: app.detail, k: 'det', title: 'Exact notes, strength and timing' }),
    !app.tool && innerWidth >= 768 && !short && btn('Inspector', () => { app.noInspector = !app.noInspector; refreshNow(); app.layout(); }, { i: 'panel', icon: true, pressed: !app.noInspector, k: 'insp' }), short && !app.tool && btn('Inspector', () => { body.classList.toggle('sheet'); }, { i: 'panel', icon: true, k: 'insp2' }),
    ink.ghosts && h('div', { class: 'row nowrap' }, h('button', { type: 'button', class: 'primary small', 'data-k': 'gy', onclick: () => ghost(true) }, 'Accept answer'), btn('Try another', () => app.answer(), { k: 'ga' }), btn('Dismiss', () => ghost(false), { k: 'gn' })), app.recording == null && isInk && !ink.geo().notes.length && !ink.ghosts && h('span', { class: 'note' }, 'Draw across the lanes. A rising line becomes a rising tune.'));
  strength.sync();
  if (mode !== kind) { mode = kind; pane.className = isInk ? 'clear' : ['terrain', 'board', 'pads', 'detail'].includes(kind) ? 'pane' : ''; pane.replaceChildren(); }
  if (kind === 'detail') fill(pane, Detail(app)); else if (!isInk) {
    if (tools[kind]) { if (pane.firstChild !== tools[kind].el) pane.replaceChildren(tools[kind].el); tools[kind].update(); }
    else loading[kind] ??= (kind === 'orbit' ? import('./ui/orbit.js').then(m => m.Orbit) : kind === 'garden' ? import('./ui/garden.js').then(m => m.Garden) : import('./ui/perform.js').then(m => ({ terrain: m.Terrain, board: m.Storyboard, pads: m.Pads })[kind])).then(C => { tools[kind] = C(app); refresh(); }).catch(() => { delete loading[kind]; app.toast('That tool did not load. Check the connection and try again.'); });
  }
  if (app.tool) stripHost.replaceChildren(); else fill(stripHost, bars(app, { single: !isInk, onpick: i => { app.bar = i; tools.garden?.reset?.(); if (isInk) ink.setWindow(i * BAR); refresh(); } }));
}

/* ---------- chrome ---------- */
const inspector = Inspector(app), parts = Parts(app);
$('library-btn').append(icon('library'), h('span', {}, 'Library')); $('library-btn').setAttribute('aria-label', 'Library'); $('library-btn').onclick = () => import('./ui/dialogs.js').then(m => m.libraryDialog(app)); $('settings-btn').append(icon('settings')); $('settings-btn').onclick = () => import('./ui/dialogs.js').then(m => m.settingsDialog(app));
app.save = () => import('./ui/dialogs.js').then(m => m.saveDialog(app));
const playBtn = h('button', { type: 'button', class: 'btn', id: 'play', onclick: () => app.toggle() }), stopBtn = btn('Stop', () => app.stop(), { i: 'stop', icon: true, kbd: 'Shift+Space' }), undoBtn = btn('Undo', app.undo, { i: 'undo', icon: true, kbd: 'Ctrl/⌘ Z' }), redoBtn = btn('Redo', app.redo, { i: 'redo', icon: true, kbd: 'Shift Ctrl/⌘ Z' });
const whereEl = h('span', { id: 'where', class: 'num' }), seekIn = h('input', { type: 'range', min: 0, max: 8, step: .25, value: 0, 'aria-label': 'Position' }), seekHead = h('i'), seekSvg = s('svg', { viewBox: '0 0 100 32', preserveAspectRatio: 'none', 'aria-hidden': 'true' }), seek = h('div', { class: 'seek' }, seekSvg, seekHead, seekIn), takeHost = h('div'); let seeking = false;
seekIn.oninput = () => { seeking = true; if (app.recording) app.recording.seek(+seekIn.value); else engine.seek(+seekIn.value * BAR); seeking = false; };
const vol = mk => { const i = h('input', { type: 'range', min: 0, max: 100, value: settings.volume, 'aria-label': 'Output level' }), f = v => { i.value = v; i.style.setProperty('--p', `${v}%`); i.setAttribute('aria-valuetext', `${v}%`); }; f(settings.volume); i.oninput = () => app.set('volume', +i.value); vols.push(f); return mk(i); }, vols = [];
$('transport').append(h('div', { class: 'row main' }, undoBtn, stopBtn, playBtn, redoBtn, btn('New take', () => app.newTake(), { i: 'dice', cls: 'again noteonly', icon: true, k: 'again' })), h('div', { class: 'pos' }, whereEl, seek, takeHost), h('div', { class: 'row side' }, vol(i => h('div', { class: 'level' }, icon('vol'), i, h('div', { id: 'meter', 'aria-hidden': 'true' }, h('i')))), btn('Save', () => app.save(), { i: 'save', k: 'save' })));
const MAC = [['energy', 'Energy', 'How busy the rhythm is', '#FF8067'], ['color', 'Color', 'Opens the filters', '#9280FF'], ['space', 'Space', 'Delay and reverb', '#6FA8FF']].map(([k, name, tip, tint]) => { const i = h('input', { type: 'range', id: `m-${k}`, min: 0, max: 100, title: tip }), o = h('output', { htmlFor: i.id }), el = h('div', { class: 'macro', style: `--tint:${tint}` }, h('label', { htmlFor: i.id }, name, o), i), show = v => { i.value = v; o.textContent = `${v}%`; el.style.setProperty('--v', v / 100); }; i.oninput = () => { show(+i.value); store.commit(name, { ...store.project, macros: { ...store.project.macros, [k]: +i.value } }, { merge: k }); }; i.setAttribute('aria-description', tip); $('macros').append(el); return () => show(store.project.macros[k]); });
const titleIn = h('input', { id: 'title', 'aria-label': 'Title', maxLength: 80, spellcheck: false, onchange: e => { const v = e.target.value.trim(); if (v) store.commit('Rename', { ...store.project, title: v }); else e.target.value = store.project.title; }, onkeydown: e => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') e.target.value = store.project.title; e.target.blur(); } } }), meta = h('div', { class: 'row' }); $('piece').append(titleIn, meta);
const go = $('go'), left = h('div', { style: 'display:contents' }), right = h('div', { style: 'display:contents' }); go.before(left); go.after(right);
go.onclick = () => { if (app.recording) return app.newScore(); if (!app.started) { app.started = true; body.dataset.state = 'on'; if (!store.project.tracks.some(t => t.events.length)) store.commit('Make music', { ...create({ palette: store.project.palette, seed: newSeed() }), id: store.project.id }); app.play(0); queueSave(); refresh(); return; } app.newTake(); if (!engine.playing) app.play(); };
$('watch').append(h('div', { id: 'watchhost', style: 'display:contents' })); const watchName = h('div', { id: 'watchname', hidden: true }); $('main').append(watchName); const steps = h('ol', { class: 'sr', id: 'steplist' }); $('main').append(steps);
const inten = slider({ label: 'Intensity', k: 'w-i', get: () => store.project.scene.intensity, set: v => store.commit('Intensity', { ...store.project, scene: { ...store.project.scene, intensity: v } }, { merge: 'int' }) }), wvol = vol(i => h('div', { class: 'sl' }, h('span', {}, 'Volume'), h('span'), i));
function watchDeck() { const id = store.project.scene.id, host = $('watch'); if (!host.querySelector('.deck')) host.replaceChildren(h('div', { class: 'deck' }, h('div', { class: 'row nowrap', 'data-a': 1 }), inten, wvol, h('div', { class: 'row nowrap', 'data-b': 1 }))); const [a, b] = host.querySelectorAll('[data-a],[data-b]'); fill(a, btn(playing() ? 'Pause' : 'Play', () => app.toggle(), { i: playing() ? 'pause' : 'play', icon: true, k: 'w-p' }), h('div', { class: 'seg scenes', role: 'group', 'aria-label': 'Scene' }, SCENES.map(s => btn(s.name, () => app.setScene(s.id), { pressed: id === s.id, k: `w-${s.id}` })))); fill(b, btn('Freeze', () => { stage.freeze = !stage.freeze; refresh(); }, { i: 'freeze', icon: true, pressed: stage.freeze, k: 'w-f' }), document.documentElement.requestFullscreen && btn('Full screen', () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => app.toast('Full screen is not available here. The view already hides its controls.')); }, { i: 'full', icon: true, k: 'w-s' }), btn('Save', () => app.save(), { i: 'save', icon: true, k: 'w-d' }), btn('Exit', () => app.setView('play'), { k: 'w-x', kbd: 'Esc' })); inten.sync();
  const row = a.querySelector('.scenes'), on = row?.querySelector('[aria-pressed=true]'); if (on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2; }

function leadRow() {
  const p = store.project, mel = store.track('melody'), pend = engine.pending; if (app.recording) { go.textContent = 'Start a new score'; fill(left); fill(right, btn('Choose another file', () => pickAudio(), { i: 'file' })); return; }
  if (!app.started) { go.textContent = 'Make music'; fill(left, btn('Draw first', () => app.blank(true), { i: 'pencil', k: 'df' })); fill(right, btn('Open audio', () => pickAudio(), { i: 'file', k: 'oa' })); return; }
  if (!pend) go.textContent = 'New take'; fill(left, btn(mel.pinned ? 'Tune pinned' : 'Keep the tune', () => app.pin('melody'), { i: 'pin', pressed: mel.pinned, k: 'kt', title: 'Pin the melody so a new take only changes the band' }));
  const prev = store.takes.filter(t => t.n < p.take).at(-1), later = store.takes.filter(t => t.n > p.take)[0], t = prev ?? later; fill(right, pend ? btn('Cancel', () => engine.cancelPending(), { k: 'cp' }) : t ? btn(`${prev ? 'Back to' : 'Go to'} take ${t.n}`, () => app.toTake(t.n), { k: 'bt' }) : null);
}
app.toTake = n => { const t = store.takes.find(t => t.n === n); if (t) { engine.stage(`Take ${n}`, p => ({ ...t.project, id: p.id }), { say: `Back to take ${n}` }); refresh(); } };
const pickFile = h('input', { type: 'file', hidden: true, accept: 'audio/*,video/mp4,video/webm,.mp3,.m4a,.wav,.ogg,.flac,.json', onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) app.openFile(f); } }); body.append(pickFile); const pickAudio = () => pickFile.click();

let queued = false; const refresh = app.refresh = () => { if (queued) return; queued = true; requestAnimationFrame(refreshNow); };
let seekKey = '';
function refreshNow() {
  queued = false; const p = store.project, rec = app.recording, on = playing(); if (rec) body.dataset.rec = ''; else delete body.dataset.rec; if (app.fit && !store.track(ink.trackId).events.some(e => app.fit.base.tracks.find(t => t.id === ink.trackId).events.some(x => x.id === e.id))) app.fit = null;
  playBtn.replaceChildren(icon(on ? 'pause' : 'play')); playBtn.setAttribute('aria-label', on ? 'Pause' : 'Play'); playBtn.title = `${on ? 'Pause' : 'Play'} (Space)`; { const w = app.view === 'worlds' && app.worlds; undoBtn.disabled = w ? !w.canUndo : !store.undoStack.length || !!rec; redoBtn.disabled = w ? !w.canRedo : !store.redoStack.length || !!rec; }
  if (document.activeElement !== titleIn) titleIn.value = rec ? rec.name : p.title; titleIn.readOnly = !!rec; MAC.forEach(f => f()); leadRow();
  if (app.view === 'play') fill(meta, rec ? h('span', { class: 'note' }, 'This recording has no editable notes. The light follows its sound.') : [select('Palette', Object.entries(PALETTES).map(([k, v]) => [k, v.name]), p.palette, app.setPalette, { k: 'pal' }), h('span', { class: 'quiet num' }, `${p.key} · ${Math.round(p.tempo)} BPM${p.bars > 8 ? ` · ${p.bars} bars` : ''}`)]);
  $('macros').hidden = !!rec; fill(takeHost, rec || store.takes.length < 2 ? h('span', { class: 'quiet num', style: 'white-space:nowrap' }, rec ? fmtTime(rec.length) : `Take ${p.take}`) : select('Take', store.takes.map(t => [t.n, `Take ${t.n}`]), p.take, v => app.toTake(+v), { k: 'take' }));
  const k = rec ? `r${rec.id}${!!rec.peaks}${rec.length}` : `${store.rev}`; if (k !== seekKey) { seekKey = k; drawSeek(p, rec); }
  editorView(); if (app.view === 'draw') { parts.update(); inspector.update(); } if (app.view === 'watch') { watchDeck(); watchName.textContent = rec ? rec.name : p.title; } watchName.hidden = app.view !== 'watch'; clearTimeout(refreshNow.t); refreshNow.t = setTimeout(listSteps, 350);
}
function listSteps() { const p = store.project, id = ink.trackId === app.part || app.view !== 'draw' ? ink.trackId : app.part; steps.setAttribute('aria-label', `${partName(id)}, step by step`); steps.replaceChildren(...(app.recording ? [] : audibleEvents(p, store.track(id)).slice(0, 200).map(e => h('li', {}, describe(p, id, e))))); }
function drawSeek(p, rec) {
  if (rec) { seekIn.max = rec.length || 1; seekIn.step = .1; const pk = rec.peaks; seekSvg.replaceChildren(...(pk ? [s('path', { d: Array.from(pk, (v, i) => `M${i / 4} ${16 - v * 14}V${16 + v * 14 + .5}`).join(''), stroke: 'rgba(146,128,255,.9)', 'stroke-width': .2 })] : [s('rect', { y: 14, width: 100, height: 4, fill: 'rgba(247,246,240,.25)' })])); return; }
  seekIn.max = p.bars - .01; seekIn.step = .25; const n = p.bars * 8, d = new Array(n).fill(0); for (const t of p.tracks) for (const e of audibleEvents(p, t)) d[Math.min(n - 1, Math.floor(e.tick / BAR * 8))]++; const m = Math.max(4, ...d); let at = 0; const kids = d.map((v, i) => s('rect', { x: i / n * 100 + .1, width: 100 / n - .2, y: 30 - v / m * 24, height: Math.max(1, v / m * 24), fill: Math.floor(i / 8) % 2 ? 'rgba(146,128,255,.62)' : 'rgba(146,128,255,.85)' })); if (p.sections.length > 1) for (const x of p.sections) { kids.push(s('rect', { x: at / p.bars * 100, y: 0, width: .25, height: 32, fill: 'rgba(247,246,240,.8)' })); at += x.bars; } seekSvg.replaceChildren(...kids);
}
store.on(({ kind, say, project: p, prev }) => { if (say) app.say(say); if (kind !== 'preview' && kind !== 'revert') queueSave(); if (kind === 'load' || p.bars !== prev.bars) { app.marked.clear(); ink.ys.clear(); app.layout(); } if (kind === 'load') { app.drifts = []; app.drifting = false; app.source = null; app.fit = null; ink.ghosts = null; ink.sel.clear(); } stage.scene(p.scene.id); refresh(); });

/* ---------- per-frame readouts ---------- */
let lastWhere = '', lastCount = 0; const meterEl = $('meter').firstChild;
function tick() {
  requestAnimationFrame(tick); const rec = app.recording, t = engine.position(), p = store.project, L = p.bars * BAR;
  if (engine.playing && !ink.busy && app.view !== 'draw') { const len = ink.win.len, st = Math.floor(t / len) * len; if (st !== ink.win.start) ink.setWindow(st); } else if (engine.playing && app.follow && !ink.busy && app.view === 'draw') { const b = Math.floor(t / BAR); if (app.bar !== b || t < ink.win.start || t >= ink.win.start + ink.win.len) { app.bar = b; ink.setWindow(Math.floor(t / ink.win.len) * ink.win.len); refresh(); } }
  const w = rec ? fmtTime(rec.time) : `${Math.floor(t / BAR) + 1}.${Math.floor((t % BAR) / TPQ) + 1}`; if (w !== lastWhere) { lastWhere = w; whereEl.textContent = w; if (!seeking && document.activeElement !== seekIn || playing()) seekIn.value = rec ? rec.time : t / BAR; seekIn.setAttribute('aria-valuetext', rec ? w : `Bar ${Math.floor(t / BAR) + 1}, beat ${Math.floor((t % BAR) / TPQ) + 1}`); }
  seekHead.style.left = `${(rec ? rec.time / (rec.length || 1) : app.stillPos(t / BAR) * BAR / L) * 100}%`; meterEl.style.scale = `1 ${clamp(stage.v.level * 1.7 * (settings.volume / 100 + .2), 0, 1)}`;
  const c = engine.countdown(); if (c !== lastCount) { lastCount = c; if (engine.pending) go.textContent = `${engine.pending.label} in ${c}`; }
  if (app.view === 'draw') { const k = mode; tools[k]?.tick?.(t); for (const e of stripHost.querySelectorAll('[data-bar]')) { const f = clamp(t / BAR - e.dataset.bar, 0, 1); const v = f >= 1 ? 0 : f; if (e._v !== v) { e._v = v; e.style.setProperty('--on', v.toFixed(2)); } } }
}

/* ---------- watch: controls rest after three seconds ---------- */
let idle; function wake() { body.classList.remove('idle'); clearTimeout(idle); if (app.view === 'watch') idle = setTimeout(() => { if (app.view === 'watch' && !document.querySelector('dialog[open]')) { if ($('watch').matches(':has(:focus-visible)')) return; document.activeElement?.blur?.(); body.classList.add('idle'); } }, 3000); }
for (const n of ['pointermove', 'pointerdown', 'keydown', 'focusin']) addEventListener(n, () => { if (app.view === 'watch') wake(); }, { passive: true });
document.addEventListener('click', e => { if (e.detail > 0) { const b = e.target.closest?.('button'); if (b && !b.closest('dialog')) b.blur(); } });

/* ---------- keyboard ---------- */
addEventListener('keydown', e => {
  const t = e.target, native = t.closest?.('input,select,textarea,button,a,summary,[role=button],dialog'), typing = t.closest?.('input:not([type=range]):not([type=checkbox]),select,textarea'), mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z' && !typing && !t.closest?.('dialog')) { e.preventDefault(); e.shiftKey ? app.redo() : app.undo(); return; } if (mod || e.altKey) return;
  if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { if (ink.busy) ink.cancel(); else if (ink.ghosts) ghost(false); else if (body.classList.contains('sheet')) body.classList.remove('sheet'); else if ($('inspector').dataset.snap !== 'compact' && innerWidth < 768 && app.view === 'draw') $('inspector').setSnap('compact'); else if (engine.pending) engine.cancelPending(); else if (ink.sel.size) { ink.sel.clear(); refresh(); } else if (app.view !== 'play') app.setView('play'); return; }
  if (native) return; if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) e.shiftKey ? app.stop() : app.toggle(); } else if (app.tool !== 'pads' || app.view !== 'draw') { if (e.key === 'n' && !e.repeat && !app.recording) { if (!app.started) go.click(); else app.newTake(); } else if ('1234'.includes(e.key)) app.setView(['play', 'worlds', 'draw', 'watch'][e.key - 1]); }
});

/* ---------- saving ---------- */
let saveTimer, dirty = false; const savedEl = $('saved');
function queueSave() { if (app.recording || store.readonly || !app.booted) return; dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(save, 450); }
async function save() {
  if (!dirty) return; dirty = false; const p = store.base ?? store.project; try { await lib.save(p, thumb()); lib.setMeta('last', p.id); savedEl.replaceChildren(`Saved on this device${app.offline ? ' · Ready offline' : ''}`); app.saveFailed = false; }
  catch { if (!app.saveFailed) { app.saveFailed = true; savedEl.replaceChildren(btn('Download project', app.downloadProject, { i: 'save' })); savedEl.style.display = 'block'; app.toast('This browser could not store the piece. Download it to keep it.', { action: app.downloadProject, label: 'Download project', keep: true, id: 'nostore' }); } }
}
function thumb() { try { const c = document.createElement('canvas'); c.width = 144; c.height = 108; const x = c.getContext('2d'), a = stage.flat ? stage.c2d : stage.shot; if (!a) return null; const k = Math.max(144 / a.width, 108 / a.height); x.drawImage(a, (144 - a.width * k) / 2, (108 - a.height * k) / 2, a.width * k, a.height * k); return c.toDataURL('image/jpeg', .7); } catch { return null; } }
app.downloadProject = () => download(new Blob([JSON.stringify(store.project, null, 1)], { type: 'application/json' }), `${slug(store.project.title)}.mosic.json`);
app.set = (k, v) => { settings[k] = v; if (k === 'motion') { stage.motion = v; stage.dirty = true; } if (k === 'volume') { engine.setVolume(v / 100); vols.forEach(f => f(v)); } if (k === 'offset') engine.offset = v; try { localStorage.setItem('mosic', JSON.stringify(settings)); } catch { /* settings last for this visit */ } };

/* ---------- opening things ---------- */
app.load = (p, { fresh = false, readonly = false } = {}) => { closeRecording(); app.started = true; body.dataset.state = 'on'; store.load(fresh ? { ...p, id: uid('p') } : p, { readonly }); refresh(); };
app.openSaved = async id => { await save(); const p = await lib.get(id); if (p) { app.load(p); lib.setMeta('last', id); } else app.toast('That piece could not be read.'); };
app.forget = () => { dirty = false; clearTimeout(saveTimer); store.load({ ...create({ palette: 'afterglow', seed: newSeed() }), id: uid('p') }); dirty = false; clearTimeout(saveTimer); };
app.blank = async (first = false) => { await save(); const seed = newSeed(); app.load({ ...blankProject('afterglow', seed), id: uid('p'), title: 'Untitled' }); app.drawFirst = true; app.part = 'melody'; app.inkTool = 'pencil'; app.detail = false; app.tool = null; void first; app.setView('draw'); };
app.newScore = () => { closeRecording(); app.setView('play'); refresh(); };
async function openLink(code) { try { const { decode } = await import('./io/link.js'), p = await decode(code); app.load(p); app.toast('This is your own copy of a shared piece. Press Play to hear it.'); } catch (e) { app.toast(e.name === 'Error' || e.constructor.name === 'ProjectError' ? e.message : 'This remix link is damaged.', { keep: true }); } }
app.openFile = async f => {
  const looksJson = /\.json$/i.test(f.name) || f.type === 'application/json'; if (!looksJson) { const r = app.relink; app.relink = null; return app.openRecording(f, r ? { ...r, name: f.name } : null); }
  try { const { parseProject, MAX_BYTES } = await import('./core/schema.js'); if (f.size > MAX_BYTES) throw new Error('This file is larger than 2 MB.'); const p = parseProject(await f.text()); await save();
    if (p.future) { if (await ask('Made by a newer Mosic', 'This version cannot edit it safely. You can keep an exact copy.', [['dl', 'Download a copy'], [null, 'Close']])) download(f, f.name); return; } const clash = await lib.get(p.id); app.load(p, { fresh: !!clash && JSON.stringify(clash) !== JSON.stringify(p) }); app.setView('play'); app.toast(`Opened ${p.title}.`);
  } catch (e) { app.toast(e.message || 'This file could not be opened.', { keep: true }); }
};
app.openRecording = async (blob, meta = null) => {
  const { Recording } = await import('./io/recording.js'); if (engine.playing) engine.pause(); if (!engine.prepare()) { app.toast('This browser has no Web Audio.'); return; } const r = new Recording(app, blob, meta); try { await r.ready(); } catch { r.close(); app.toast('This browser cannot play that file. Try MP3, M4A or WAV.', { keep: true }); return; }
  closeRecording(); app.recording = stage.recording = r; for (const n of ['play', 'pause', 'ended', 'durationchange']) r.el.addEventListener(n, refresh); if (app.view === 'draw' || app.view === 'worlds') app.setView('play'); refresh(); lib.addRecording({ id: r.id, name: r.name, at: Date.now(), type: blob.type, blob }).then(ok => { if (!ok && lib.ok) app.toast('There is no room to store this recording. It plays for this visit.'); });
  r.analyze(id => { if (app.recording !== r) return; if (id) { stage.scene(id); app.toast(`Scene chosen from the sound: ${SCENES.find(s => s.id === id).name}.`); } refresh(); }); app.play();
};
function closeRecording() { if (!app.recording) return; app.recording.close(); app.recording = stage.recording = null; stage.scene(store.project.scene.id); }
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }); addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); app.openFile(e.dataTransfer.files[0]); } });

/* ---------- interruptions ---------- */
let resume = false; document.addEventListener('visibilitychange', () => {
  if (document.hidden) { stage.halt(); save(); if (playing() && !settings.background && !stage.capture) { resume = true; app.pause(); } }
  else { stage.start(); if (resume) { resume = false; app.toast('Paused while you were away.', { action: () => app.play(), label: 'Resume', keep: true, id: 'resume' }); } }
});
addEventListener('pagehide', () => { save(); }); let rz; addEventListener('resize', () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { ink.cancel(); app.layout(); refresh(); }); }); addEventListener('hashchange', route); new ResizeObserver(() => { if (app.view === 'draw' && !ink.busy) app.layout(); }).observe(pane);

/* ---------- start ---------- */
(async () => {
  engine.prepare(); stage.scene(store.project.scene.id); stage.start(); refreshNow(); app.layout(); tick(); const link = location.hash.startsWith('#r='), deep = location.hash.startsWith('#/open/'), rev = store.rev; await lib.open(); app.booted = true;
  if (!link && !deep) { const id = await lib.meta('last'), p = id && await lib.get(id); if (p && store.rev === rev && !app.started) { store.load(p); dirty = false; clearTimeout(saveTimer); app.started = true; body.dataset.state = 'on'; } } await route(); body.dataset.ready = ''; refresh();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') try { const r = await navigator.serviceWorker.register('sw.js'), ok = () => { app.offline = true; if (savedEl.textContent.startsWith('Saved')) savedEl.textContent = 'Saved on this device · Ready offline'; }; if (r.active) ok(); else { const w = r.installing ?? r.waiting; w?.addEventListener('statechange', () => { if (w.state === 'activated') ok(); }); } } catch { /* works online without it */ }
})();
export { app, dialog };
if (new URLSearchParams(location.search).has('debug')) globalThis.mosic = app;
