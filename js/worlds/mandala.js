import { STEP, BAR, clamp } from '../core/util.js';
import { hue, dim, mixc } from './light.js';
const REV = 4 * BAR, TAU = Math.PI * 2, IN = .13;
const BACKDROP = `void main(){vec2 p=(uv*vec2(asp,1.)-area.xy)/area.z;float r=length(p),a=atan(p.y,p.x);vec3 c=mix(vec3(.010,.009,.026),ca*.05,exp(-r*r*1.3));
  float n=vn(vec2(a*2.5+sin(a)*2.,r*3.-t*.05))*vn(p*2.2+t*.03);c+=mix(ca,cb,.5+.5*sin(a*2.+t*.1))*n*.16*exp(-r*.7);float rays=pow(.5+.5*cos(a*16.+sin(r*5.-t*.2)*1.2),6.)*smoothstep(.1,.6,r)*exp(-r*1.4);c+=ca*rays*.05;
  float g=0.;for(int i=0;i<3;i++){float f=float(i),k=.5+.5*cos(a*(8.+8.*f)+(f-1.)*t*.05);float q=abs(r-(.98+.05*f+.045*k));g+=exp(-q*q*26000.)*(.5-.13*f);}
  float tick=exp(-pow((r-1.075)*150.,2.))*pow(.5+.5*cos(a*32.),30.);g+=tick*1.5;c+=mix(ca,vec3(1),.35)*g*.35*smoothstep(1.35,1.,r);
  float w=(r-kick.x*.75)*7.;c+=ca*exp(-w*w)*kick.y*exp(-kick.x*2.2)*.16*amt;o=vec4(c*gain,1);}`;

/** Draw one petal. It is mirrored around a circle, and every copy is a phrase. Angle is time, distance from the middle is pitch. */
export class Mandala {
  static id = 'mandala'; static title = 'Mandala'; static hint = 'Draw anywhere. Your line blooms into a pattern, and the pattern is the tune.';
  static option = { name: 'Petals', values: [[4, '4 petals'], [8, '8 petals'], [16, '16 petals']], start: 8 }; static glyph = '<path d="M12 12C8 8 9 4 12 3c3 1 4 5 0 9zM12 12c4-4 8-3 9 0-1 3-5 4-9 0zM12 12c4 4 3 8 0 9-3-1-4-5 0-9zM12 12c-4 4-8 3-9 0 1-3 5-4 9 0z"/>';
  static noun = 'petal line';
  constructor(host) { this.host = host; this.strokes = []; this.n = 8; this.flash = []; this.sparks = []; }
  get items() { return this.strokes; }
  save() { return { n: this.n, s: this.strokes.map(s => s.pts.map(p => p.map(v => Math.round(v * 1e4) / 1e4))) }; }
  load(d) { this.n = [4, 8, 16].includes(d?.n) ? d.n : 8; this.strokes = (Array.isArray(d?.s) ? d.s : []).slice(0, 14).filter(s => Array.isArray(s) && s.every(p => p?.length === 2 && p.every(Number.isFinite))).map(s => this.make(s)); }
  get option() { return this.n; } set option(n) { this.n = +n; this.strokes = this.strokes.map(s => this.make(s.pts)); }
  /** Phrases that suit the shape: an arch, a small wave, a rim. */
  seed(r) {
    const curve = (a0, a1, f, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const k = i / n, a = (a0 + (a1 - a0) * k) * Math.PI / 4, q = f(k); return [Math.cos(a) * q, Math.sin(a) * q]; });
    const arch = .5 + r() * .5, lo = .22 + r() * .1, hi = .62 + r() * .2, w = r.int(1, 2), rim = .8 + r() * .14, b = .3 + r() * .22;
    this.n = r.pick([8, 8, 16]); this.strokes = [curve(.02, .98, k => lo + (hi - lo) * Math.sin(k * Math.PI * arch)), curve(.12, .88, k => rim - .13 * Math.sin(k * Math.PI * w) ** 2), curve(0, 1, k => b + .07 * Math.sin(k * Math.PI)), curve(.35, .65, k => .5 + .3 * k), r() < .6 && curve(0, 1, k => .985 - .05 * Math.sin(k * Math.PI))].filter(Boolean).map(p => this.make(p));
  }
  /** Fold a stroke into one arm and read a note at every sixteenth it crosses. */
  make(pts) {
    const n = this.n, per = REV / n / STEP, sector = TAU / n, cells = Array.from({ length: per }, () => []); let far = 0;
    const read = (x, y) => { const r = Math.hypot(x, y), a = ((Math.atan2(y, x) % TAU) + TAU) % TAU, k = Math.floor(a / sector), f = a / sector - k, u = k % 2 ? 1 - f : f, c = cells[Math.min(per - 1, Math.floor(u * per))], hit = c.find(q => Math.abs(q.r - r) < .09); far = Math.max(far, r); if (hit) { hit.r += (r - hit.r) / ++hit.c; } else if (c.length < 3) c.push({ r, c: 1 }); };
    for (let i = 0; i < pts.length; i++) { const [x, y] = pts[i]; read(x, y); if (i) { const [a, b] = pts[i - 1], d = Math.ceil(Math.hypot(x - a, y - b) / .02); for (let q = 1; q < d; q++) read(a + (x - a) * q / d, b + (y - b) * q / d); } }
    const mean = pts.reduce((a, p) => a + Math.hypot(...p), 0) / pts.length; return { pts, cells, c: hue(clamp((mean - IN) / (1 - IN), 0, 1)), per };
  }
  /** Every note in [a, b), in world ticks. The mirrored arms play the phrase backwards. */
  notes(a, b) {
    const out = [], n = this.n; for (let s = Math.ceil(a / STEP); s * STEP < b; s++) {
      const q = ((s % (REV / STEP)) + REV / STEP) % (REV / STEP), per = REV / n / STEP, arm = Math.floor(q / per), at = q % per, k = arm % 2 ? per - 1 - at : at, here = [];
      this.strokes.forEach((st, i) => { for (const c of st.cells[k] ?? []) { const p = clamp((c.r - IN) / (1 - IN), 0, 1), prev = st.cells[arm % 2 ? k + 1 : k - 1]?.some(z => Math.abs(z.r - c.r) < .02); if (prev && q % 4) continue; here.push({ i, p, r: c.r }); } }); // a flat line is held, not hammered
      here.sort((x, y) => y.p - x.p).filter((x, i, l) => !i || Math.abs(l[i - 1].p - x.p) > .03).slice(0, q % 2 ? 1 : q % 4 ? 2 : 3).forEach(x => out.push({ t: s * STEP, p: x.p, v: (q % 4 === 0 ? .8 : q % 2 === 0 ? .62 : .5) - x.p * .08, len: 420, a: (q + .5) / (REV / STEP) * TAU, r: x.r, i: x.i }));
    } return out;
  }
  lit(n) { this.flash.push({ ...n, age: 0 }); if (this.flash.length > 40) this.flash.shift(); }
  loc(x, y) { const A = this.host.area; return [(x - A.cx) / A.r, (y - A.cy) / A.r]; }
  down(x, y) { const p = this.loc(x, y); if (this.host.erasing) return this.rub(p); this.live = [p]; this.host.taste(clamp((Math.hypot(...p) - IN) / (1 - IN), 0, 1)); }
  move(x, y) { const p = this.loc(x, y); if (this.host.erasing) return this.rub(p); if (!this.live) return; const l = this.live.at(-1); if (Math.hypot(p[0] - l[0], p[1] - l[1]) < .012 || this.live.length > 700) return; const r = Math.hypot(...p); if (r > 1.08) { p[0] *= 1.08 / r; p[1] *= 1.08 / r; } this.live.push(p); this.host.taste(clamp((Math.hypot(...p) - IN) / (1 - IN), 0, 1)); }
  up() { const l = this.live; this.live = null; if (!l) return; if (l.length < 3) { const [x, y] = l[0], a = Math.atan2(y, x), r = Math.hypot(x, y); l.length = 0; for (let i = 0; i <= 10; i++) l.push([Math.cos(a + (i / 10 - .5) * .09) * r, Math.sin(a + (i / 10 - .5) * .09) * r]); } this.host.edit('Petal line added', () => { this.strokes.push(this.make(l)); if (this.strokes.length > 14) this.strokes.shift(); }); }
  cancel() { this.live = null; }
  rub([x, y]) { const n = this.n, S = TAU / n, r = Math.hypot(x, y), fold = (x, y) => { const a = ((Math.atan2(y, x) % TAU) + TAU) % TAU, k = Math.floor(a / S), f = a - k * S; return k % 2 ? S - f : f; }, u = fold(x, y), i = this.strokes.findIndex(s => s.pts.some(p => { const q = Math.hypot(...p), d = fold(...p) - u; return Math.hypot(q - r, d * r) < .05; })); if (i >= 0) this.host.edit('Petal line removed', () => this.strokes.splice(i, 1)); }
  draw(L, v) {
    const A = this.host.area, n = this.n, still = v.motion === 'still', turn = (((v.wt % REV) + REV) % REV) / REV, S = TAU / n; v.area = [A.cx, A.cy, A.r, 0]; L.back('mandala', BACKDROP, v);
    const all = this.live ? [...this.strokes, { pts: this.live, c: [1, 1, .8], live: 1 }] : this.strokes, breathe = still ? 0 : .012 * Math.sin(v.t * .7) + .02 * v.bass.level * v.amt;
    // Each arm shows the whole stroke turned and mirrored, so long lines weave through each other.
    for (const s of all) for (let i = 1; i < s.pts.length; i++) { const p = s.pts[i - 1], q = s.pts[i], w = .0022 + .0034 * Math.sin(i / s.pts.length * Math.PI) ** 1.5; L.seg(p[0], p[1], q[0], q[1], w, w, dim(s.c, s.live ? 1.5 : 1.3), 1); }
    const echo = v.tier > 1 || L.plain ? 1 : v.tier ? 5 : 9;
    for (let e = echo - 1; e >= 0; e--) for (let k = 0; k < n; k += 2) for (const flip of [1, -1]) {
      const twist = e * (still ? .02 : .020 * Math.sin(v.t * .21) + .012);
      L.lines({ x: A.cx, y: A.cy, turn: k * S + twist * flip, flip, scale: A.r * (1 + breathe) * (1 - e * .062), gain: (e ? .55 * (1 - e / echo) ** 1.3 : 1) * v.gain, thin: e ? .28 : 1, halo: e ? 0 : 6, sweep: v.playing ? turn : -99, tail: 14, rest: e ? .6 : .5 });
    }
    L.wipe(); const a = turn * TAU, cx = Math.cos(a), sy = Math.sin(a);
    if (v.playing) { L.seg(cx * IN * .8, sy * IN * .8, cx * 1.05, sy * 1.05, .0012, .0022, [1, 1, .92], .12, .75); L.lines({ x: A.cx, y: A.cy, scale: A.r, halo: 6, gain: v.gain }); L.wipe(); }
    for (const f of this.flash) { f.age += v.dt; const k = Math.exp(-f.age * 5), R = A.r * f.r, x = A.cx + Math.cos(f.a) * R, y = A.cy + Math.sin(f.a) * R, c = this.strokes[f.i]?.c ?? [1, 1, 1]; L.dot(x, y, .034 + .02 * f.v, mixc(c, [1, 1, 1], .2), k * 1.0 * v.gain); L.dot(x, y, .008, [1, 1, .9], k * 2.4 * v.gain); if (!still) { L.dot(x, y, .02 + f.age * .10, c, k * .8 * v.gain, 2); if (!f.done) { f.done = 1; if (v.tier < 2) for (let i = 0; i < 5; i++) { const q = f.a + (Math.random() - .5) * 2.4, s = .06 + Math.random() * .16; this.sparks.push({ x, y, u: Math.cos(q) * s, w: Math.sin(q) * s, c, a: 0, l: .5 + Math.random() * .7 }); } } } }
    this.flash = this.flash.filter(f => f.age < 1.1); for (const s of this.sparks) { s.a += v.dt; s.x += s.u * v.dt; s.y += s.w * v.dt; L.dot(s.x, s.y, .008, s.c, (1 - s.a / s.l) * 1.6 * v.gain); } this.sparks = this.sparks.filter(s => s.a < s.l).slice(-160);
    L.dot(A.cx, A.cy, A.r * (.30 + .05 * v.level), mixc(v.ca, [1, .9, .7], .4), (.35 + v.level * .6) * v.gain); L.dot(A.cx, A.cy, A.r * .045, [1, .95, .8], 1.6 * v.gain); L.dots();
  }
}
