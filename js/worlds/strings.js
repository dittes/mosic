import { STEP, BAR, TPQ, clamp } from '../core/util.js';
import { hue, mixc } from './light.js';
const G = .52, BOUNCE = .84, LIFT = .30, HITS = 13, LIFE = 14; // lengths are picture heights, times are beats
const BACKDROP = `void main(){vec2 p=uv*vec2(asp,1.);vec3 c=mix(vec3(.004,.006,.018),mix(ca,vec3(.1,.12,.5),.5)*.15,pow(uv.y,1.8));
  float f=vn(p*1.7+vec2(t*.02,-t*.015))*.6+vn(p*4.1-vec2(t*.03,t*.01))*.4;c+=mix(ca,cb,f)*pow(f,3.)*.26*(.4+.6*uv.y);
  for(int i=0;i<3;i++){float s=24.+18.*float(i);vec2 q=p*vec2(s,s*.22)+vec2(float(i)*7.3,-t*(.55+.3*float(i)));vec2 k=floor(q),z=fract(q)-.5;float r=h2(k+float(i)*13.);if(r>.86)c+=mix(ca,vec3(.7,.8,1.),.5)*exp(-z.x*z.x*160.)*smoothstep(.5,-.4,z.y)*smoothstep(-.5,-.4,z.y)*.12*(1.-.25*float(i))*amt;}
  c+=ca*exp(-abs(1.-uv.y)*(7.-3.*kick.y*exp(-kick.x*3.)))*.16;o=vec4(c*gain,1);}`;

/** Stretch strings in the air. Drops of light fall, bounce and pluck them. Short strings are high, long strings are low. */
export class Strings {
  static id = 'strings'; static title = 'Rain Harp'; static hint = 'Draw strings. Falling light bounces off them and plucks each one.';
  static option = { name: 'Rain', values: [[1920, 'Light rain'], [960, 'Steady rain'], [480, 'Heavy rain']], start: 960 }; static glyph = '<path d="M4 9l9 3M11 18l9-4M12 2.500v3M7 4v2M17 5v3"/><circle cx="16" cy="11.500" r="1.600"/>';
  static noun = 'string';
  constructor(host) { this.host = host; this.bars = []; this.taps = [.5]; this.rate = 960; this.balls = []; this.ring = []; this.sparks = []; this.at = 0; }
  get items() { return this.bars; }
  save() { return { r: this.rate, t: this.taps.map(x => +x.toFixed(4)), s: this.bars.map(b => [b.a, b.b, b.c, b.d].map(v => +v.toFixed(4))) }; }
  load(d) { this.rate = [1920, 960, 480].includes(d?.r) ? d.r : 960; this.taps = (Array.isArray(d?.t) ? d.t : [.5]).filter(Number.isFinite).slice(0, 3).map(x => clamp(x, .04, .96)); if (!this.taps.length) this.taps = [.5]; this.bars = (Array.isArray(d?.s) ? d.s : []).slice(0, 24).filter(s => s?.length === 4 && s.every(Number.isFinite)).map(([a, b, c, d]) => ({ a, b, c, d, amp: 0, t: 9, at: .5 })); this.replan(); }
  get option() { return this.rate; } set option(v) { this.rate = +v; }
  /** Strings that hand a falling drop from one to the next, down through the picture. Tried until the drop plays a good few of them. */
  seed(r) {
    const asp = this.host.asp, A = this.host.area, top = this.host.top + .09, room = (A.y + A.h - .04 - top) / 6; let best = null, score = -1; this.rate = 960;
    for (let k = 0; k < 24; k++) {
      const x0 = .34 + r() * .32, bars = []; let side = r() < .5 ? 1 : -1, cx = x0 * asp;
      for (let i = 0; i < 6; i++) { const y = top + i * room + r() * room * .4, len = r.pick([.09, .13, .18, .25, .34, .44]), a = side * (.12 + r() * .30), c = Math.cos(a) * len / 2, s = Math.sin(a) * len / 2; cx = clamp(cx, len / 2 + .03, asp - len / 2 - .03); bars.push({ a: (cx - c) / asp, b: y - s, c: (cx + c) / asp, d: y + s, amp: 0, t: 9, at: .5 }); cx += side * (.10 + r() * .16); side = r() < .75 ? -side : side; }
      this.bars = bars; this.taps = [x0]; const used = new Set(); let hits = 0; for (let e = 0; e < 4; e++) for (const l of this.plan(this.born(0, e)).legs) if (l.hit != null) { used.add(l.hit); hits++; } const q = used.size * 3 + Math.min(hits, 26) * .3; if (q > score) { score = q; best = [bars, [x0]]; }
    } [this.bars, this.taps] = best; this.balls = [];
  }
  pitch(b) { const L = Math.hypot((b.c - b.a) * this.host.asp, b.d - b.b); return 1 - clamp(Math.log(Math.max(.05, L) / .05) / Math.log(1 / .05), 0, 1); }
  born(s, e) { const drift = [.05, -.075, .11, -.03][e & 3]; return { x: this.taps[s] * this.host.asp, y: this.host.top, u: drift, w: 0, t: 0, src: s }; }
  /** The whole flight, worked out ahead. Each bounce then moves to the nearest sixteenth, and the arc between two bounces stretches to fit, so what you see is exactly what you hear. */
  plan(o, hits = 0) {
    let { x, y, u, w, t } = o, last = null; const legs = [], asp = this.host.asp, S = STEP / TPQ, first = o.q ?? t; let q0 = first, played = hits;
    const lines = this.bars.map((b, i) => { const ax = b.a * asp, cx = b.c * asp, dx = cx - ax, dy = b.d - b.b, L = Math.hypot(dx, dy) || 1; return { i, ax, ay: b.b, tx: dx / L, ty: dy / L, nx: -dy / L, ny: dx / L, L }; });
    while (played < HITS && t < LIFE) {
      let hit = null, best = Infinity; for (const l of lines) { const d = (x - l.ax) * l.nx + (y - l.ay) * l.ny, v = u * l.nx + w * l.ny, g = .5 * G * l.ny; let roots = []; if (Math.abs(g) < 1e-7) roots = Math.abs(v) > 1e-9 ? [-d / v] : []; else { const z = v * v - 4 * g * d; if (z >= 0) { const s = Math.sqrt(z); roots = [(-v - s) / (2 * g), (-v + s) / (2 * g)]; } }
        for (const s of roots) { if (s < (l.i === last ? .06 : 1e-4) || s >= best) continue; const k = (x + u * s - l.ax) * l.tx + (y + w * s + .5 * G * s * s - l.ay) * l.ty; if (k < -.004 || k > l.L + .004) continue; best = s; hit = { l, k: k / l.L }; } }
      const out = (-w + Math.sqrt(Math.max(0, w * w + 2 * G * (1.15 - y)))) / G; if (!hit || best > out) { legs.push({ x, y, u, w, t0: t, t1: t + out, q0, q1: q0 + out, hit: null }); break; }
      const t1 = t + best, q1 = Math.max((Math.floor(q0 / S + 1e-6) + 1) * S, Math.round(t1 / S) * S), l = hit.l; legs.push({ x, y, u, w, t0: t, t1, q0, q1, hit: l.i, k: hit.k });
      x += u * best; y += w * best + .5 * G * best * best; w += G * best; const vn = u * l.nx + w * l.ny, n = Math.max(LIFT, Math.abs(vn) * BOUNCE); legs.at(-1).v = Math.abs(vn); u -= vn * l.nx; w -= vn * l.ny; u = u * .99 - Math.sign(vn) * n * l.nx; w = w * .99 - Math.sign(vn) * n * l.ny; t = t1; q0 = q1; last = l.i; played++;
    }
    return { ...o, legs, tail: [] };
  }
  where(b, wt) { const q = (wt - b.e) / TPQ, l = b.legs.find(l => q < l.q1); if (!l || q < l.q0) return null; const s = (q - l.q0) / Math.max(1e-6, l.q1 - l.q0) * (l.t1 - l.t0); return { x: l.x + l.u * s, y: l.y + l.w * s + .5 * G * s * s, u: l.u, w: l.w + G * s, t: l.t0 + s, q, l }; }
  /** The strings changed: every drop in the air continues from where it is. */
  replan() { this.balls = this.balls.map(b => { const p = this.where(b, this.at); if (!p) return null; const past = b.legs.filter(l => l.q1 <= p.q), cut = { ...p.l, t1: p.t, q1: p.q, hit: null }, n = this.plan({ x: p.x, y: p.y, u: p.u, w: p.w, t: p.t, q: p.q }, past.length); return { ...b, legs: [...past, cut, ...n.legs] }; }).filter(Boolean); }
  jump(wt) { this.balls = []; this.at = wt; }
  notes(a, b, live = true) {
    this.at = b; const out = []; this.taps.forEach((_, s) => { const off = s * STEP * 3 % this.rate; for (let e = Math.ceil((a - off) / this.rate); e * this.rate + off < b; e++) { const n = this.plan(this.born(s, ((e % 4) + 4) % 4)); n.e = e * this.rate + off; this.balls.push(n); } });
    for (const o of this.balls) for (const l of o.legs) { if (l.hit == null) continue; const t = Math.round(o.e + l.q1 * TPQ); if (t < a || t >= b) continue; const s = this.bars[l.hit]; if (!s) continue; const p = this.pitch(s); if (out.some(n => n.t === t && n.i === l.hit)) continue; out.push({ t, p, v: clamp(.34 + l.v * .62 - p * .05, .25, .95), len: 460, i: l.hit, k: l.k, pan: clamp(((s.a + s.c) / 2 - .5) * 1.3, -.7, .7) }); }
    const gone = (live ? this.at - BAR : this.at); this.balls = this.balls.filter(o => o.e + (o.legs.at(-1)?.q1 ?? 0) * TPQ > gone).slice(-64); return out;
  }
  bake(L) { const c = new Strings(this.host), out = []; c.load(this.save()); for (let a = -4 * BAR; a < L; a += STEP) { const n = c.notes(a, a + STEP, false); if (a >= 0) out.push(...n); } return out; }
  lit(n) { const b = this.bars[n.i]; if (!b) return; b.amp = Math.min(1, .35 + n.v * .7); b.t = 0; b.at = n.k; this.ring.push({ i: n.i, k: n.k, age: 0, v: n.v }); }
  near(x, y, rad = .04) { const asp = this.host.asp; let best = null, d = rad; this.bars.forEach((b, i) => { const ax = b.a * asp, dx = b.c * asp - ax, dy = b.d - b.b, k = clamp(((x - ax) * dx + (y - b.b) * dy) / (dx * dx + dy * dy || 1), 0, 1), q = Math.hypot(x - ax - dx * k, y - b.b - dy * k); if (q < d) { d = q; best = { i, k }; } }); return best; }
  down(x, y) {
    const h = this.host, asp = h.asp, s = this.taps.findIndex(t => Math.hypot(t * asp - x, h.top - y) < .055); if (h.erasing) return this.rub(x, y);
    if (s >= 0) { this.drag = { tap: s, was: h.freeze() }; return; } const n = this.near(x, y, h.coarse ? .045 : .028);
    if (n) { const b = this.bars[n.i], end = n.k < .22 ? 0 : n.k > .78 ? 1 : 2; this.drag = { b, end, x, y, o: { ...b }, was: h.freeze() }; h.taste(this.pitch(b), .7); this.lit({ i: n.i, k: n.k, v: .7 }); return; } this.live = { a: x / asp, b: y, c: x / asp, d: y };
  }
  move(x, y) {
    const h = this.host, asp = h.asp; if (h.erasing) return this.rub(x, y); const g = this.drag; x = clamp(x, .01, asp - .01); y = clamp(y, h.top, .985);
    if (g?.tap != null) { this.taps[g.tap] = clamp(x / asp, .04, .96); g.moved = true; return; }
    if (g) { if (!g.moved && Math.hypot(x - g.x, y - g.y) < .008) return; g.moved = true; const b = g.b; if (g.end === 0) { b.a = x / asp; b.b = y; } else if (g.end === 1) { b.c = x / asp; b.d = y; } else { const dx = (x - g.x) / asp, dy = y - g.y; b.a = g.o.a + dx; b.c = g.o.c + dx; b.b = g.o.b + dy; b.d = g.o.d + dy; } this.replan(); if (g.end < 2) h.taste(this.pitch(b), .5); return; }
    if (this.live) { this.live.c = x / asp; this.live.d = y; if (Math.hypot((this.live.c - this.live.a) * asp, this.live.d - this.live.b) > .05) h.taste(this.pitch(this.live), .5); }
  }
  up() { const g = this.drag, l = this.live; this.drag = this.live = null; if (g) { if (g.moved) this.host.thaw(g.was, 'Moved'); return; } if (!l) return; const asp = this.host.asp; if (Math.hypot((l.c - l.a) * asp, l.d - l.b) < .035) { l.a = l.a - .055 / asp; l.c = l.a + .11 / asp; l.b -= .012; l.d = l.b + .024; } this.host.edit('String added', () => { this.bars.push({ ...l, amp: 1, t: 0, at: .5 }); if (this.bars.length > 24) this.bars.shift(); this.replan(); }); }
  cancel() { if (this.drag) { this.host.back(this.drag.was); } this.drag = this.live = null; }
  rub(x, y) { const n = this.near(x, y, .035); if (n) return this.host.edit('String removed', () => { this.bars.splice(n.i, 1); for (const b of this.balls) for (const l of b.legs) if (l.hit != null) l.hit = l.hit === n.i ? null : l.hit > n.i ? l.hit - 1 : l.hit; this.replan(); }); const s = this.taps.findIndex(t => Math.hypot(t * this.host.asp - x, this.host.top - y) < .05); if (s >= 0 && this.taps.length > 1) this.host.edit('Light removed', () => { this.taps.splice(s, 1); this.balls = this.balls.filter(b => b.src !== s); }); }
  extra() { return this.taps.length < 3 && { name: 'Add a light', run: () => this.host.edit('Light added', () => { const n = this.taps.length; this.taps.push([.5, .28, .74].find(x => this.taps.every(t => Math.abs(t - x) > .12)) ?? .1 + n * .2); }) }; }
  draw(L, v) {
    const asp = this.host.asp, still = v.motion === 'still', g = v.gain; v.area = [0, 0, 1, 0]; L.back('strings', BACKDROP, v);
    const wire = (b, live) => {
      const ax = b.a * asp, ay = b.b, dx = b.c * asp - ax, dy = b.d - b.b, len = Math.hypot(dx, dy) || .001, nx = -dy / len, ny = dx / len, c = live ? [1, 1, .85] : hue(this.pitch(b)), amp = still ? 0 : (b.amp ?? 0) * Math.min(.028, len * .10), N = 26, lit = (b.amp ?? 0);
      for (let s = 0; s < (amp > .001 ? 3 : 1); s++) { let px, py; for (let i = 0; i <= N; i++) { const k = i / N, tent = k < b.at ? k / Math.max(.05, b.at) : (1 - k) / Math.max(.05, 1 - b.at), shape = Math.sin(Math.PI * k) * .7 + tent * .3 * Math.exp(-(b.t ?? 9) * 6) + .35 * Math.sin(2 * Math.PI * k) * Math.cos(v.t * 47), y = amp * shape * Math.cos((b.t ?? 0) * 62 + s * 1.05) * (1 - s * .28), x1 = ax + dx * k + nx * y, y1 = ay + dy * k + ny * y; if (i) L.seg(px, py, x1, y1, (.0011 + (1 - this.pitch(b)) * .0014), (.0011 + (1 - this.pitch(b)) * .0014), mixc(c, [1, 1, 1], lit * .35), (s ? .4 : .85) + lit * 1.5); px = x1; py = y1; } }
      L.dot(ax, ay, .0075, mixc(c, [1, 1, 1], .3), 1.1 * g, 1); L.dot(ax + dx, ay + dy, .0075, mixc(c, [1, 1, 1], .3), 1.1 * g, 1);
    };
    for (const b of this.bars) { b.t += v.dt; b.amp *= Math.exp(-v.dt * 3.1); wire(b); } if (this.live) wire(this.live, 1); L.lines({ halo: 7, gain: g }); L.wipe();
    if (v.playing) for (const o of this.balls) {
      const p = this.where(o, v.wt); if (!p) continue; const c = mixc([1, .92, .72], v.ca, .25), T = []; if (!still) for (let i = 0; i <= 14; i++) { const q = this.where(o, v.wt - i * 26); if (!q) break; T.push(q); }
      for (let i = 1; i < T.length; i++) L.seg(T[i - 1].x, T[i - 1].y, T[i].x, T[i].y, .0062 * (1 - i / 15), .0062 * (1 - (i + 1) / 16), c, .8 * (1 - i / 15), .8 * (1 - (i + 1) / 15)); L.dot(p.x, p.y, .036, c, 1.0 * g); L.dot(p.x, p.y, .0085, [1, 1, .95], 2.4 * g, 1);
    } L.lines({ halo: 3, gain: g }); L.wipe();
    for (const r of this.ring) { const b = this.bars[r.i], first = !r.age; r.age += v.dt; if (!b) { r.age = 9; continue; } const x = (b.a + (b.c - b.a) * r.k) * asp, y = b.b + (b.d - b.b) * r.k, c = hue(this.pitch(b)), k = Math.exp(-r.age * 5); L.dot(x, y, .07 + .05 * r.v, c, k * 1.3 * g); if (!still) { L.dot(x, y, .02 + r.age * .16, c, k * .9 * g, 2); if (first && v.tier < 2) for (let i = 0; i < 8; i++) { const a = -Math.PI * Math.random(), s = .1 + Math.random() * .3 * r.v; this.sparks.push({ x, y, u: Math.cos(a) * s, w: Math.sin(a) * s, c: mixc(c, [1, 1, 1], .3), a: 0, l: .4 + Math.random() * .6 }); } } }
    this.ring = this.ring.filter(r => r.age < 1.2); for (const s of this.sparks) { s.a += v.dt; s.w += v.dt * .5; s.x += s.u * v.dt; s.y += s.w * v.dt; L.dot(s.x, s.y, .007, s.c, 1.7 * (1 - s.a / s.l) * g); } this.sparks = this.sparks.filter(s => s.a < s.l).slice(-200);
    for (const t of this.taps) { const x = t * asp, y = this.host.top, beat = still ? .5 : Math.exp(-((v.wt % this.rate) + this.rate) % this.rate / this.rate * 4); L.dot(x, y, .075, [1, .88, .6], (.45 + .5 * beat) * g); L.dot(x, y, .019, [1, .93, .7], 1.4 * g, 1); L.dot(x, y, .034, [1, .9, .6], .5 * g, 2); } L.dots();
  }
}
