import { STEP, BAR, clamp } from '../core/util.js';
import { hue, mixc } from './light.js';
const LOOP = 4 * BAR, MAX = 5;
const SKY = `uniform vec4 voice[8];uniform vec4 tint[8];uniform float bed;
  float ray(float x,float s){return pow(vn(vec2(x*34.+s*9.,t*.45+s))*.55+vn(vec2(x*88.-t*.5,s*3.+t*.2))*.45,1.6);}
  vec3 band(vec2 p,float x0,float y0,float lv,vec3 c,float s,float wide){float bend=(vn(vec2(p.x*1.7+s*5.+t*.07,t*.09+s))-.5)*.34+(vn(vec2(p.x*4.6-t*.11,s*7.))-.5)*.11;float base=y0+bend+.10,h=base-p.y,far=(p.x-x0)/wide;float env=exp(-far*far);
    float fold=ray(p.x+bend*1.6,s),tall=.17+.30*fold+lv*.16;float v=smoothstep(-.012,.018,h)*exp(-max(h,0.)/tall)*(.35+1.5*fold);float hem=exp(-pow(h/.011,2.))*(.35+fold);vec3 up=mix(c,mix(c.zxy,vec3(.75,.25,1.),.45),smoothstep(.02,.42,h));return (up*v+mix(c,vec3(1),.35)*hem*.6)*env*lv;}
  vec3 heaven(vec2 p){vec3 c=mix(vec3(.004,.007,.022),ca*.030+vec3(.004,.012,.024),smoothstep(.0,.75,p.y));vec2 q=p*46.,k=floor(q);float r=h2(k);if(r>.93){vec2 z=fract(q)-.5-(vec2(h2(k+3.),h2(k+7.))-.5)*.6;c+=vec3(.8,.88,1.)*exp(-dot(z,z)*260.)*(.4+.6*sin(t*(1.+r*3.)+r*90.)*amt+.4)*(r-.9)*13.;}
    c+=band(p,asp*.5,.40,bed*.42,mix(ca,vec3(.15,1.,.6),.55),3.7,asp*.55);c+=band(p,asp*.28,.30,bed*.20,mix(cb,vec3(.3,.5,1.),.4),8.2,asp*.35);
    for(int i=0;i<8;i++){if(voice[i].z<.004)continue;c+=band(p,voice[i].x,voice[i].y,voice[i].z*1.35,tint[i].rgb,float(i)*1.7+.6,.13+.15*voice[i].w);}return c;}
  void main(){vec2 p=uv*vec2(asp,1.);float shore=.69;float hill=shore-.050-.085*vn(vec2(p.x*2.1+4.,1.))-.035*vn(vec2(p.x*7.3,2.))-.008*vn(vec2(p.x*38.,5.));vec3 c;
    if(p.y<shore){c=heaven(p);float in_=smoothstep(hill,hill+.0025,p.y);c=mix(c,vec3(.0028,.004,.010)+ca*.006*(p.y-hill)*8.,in_);}
    else{float d=(p.y-shore)/(1.-shore);vec2 w=vec2(vn(vec2(p.x*9.,p.y*70.-t*.6))-.5,vn(vec2(p.x*5.+3.,p.y*46.+t*.5))-.5)*(.012+.05*d);vec2 q=vec2(p.x+w.x,shore-(p.y-shore)*1.9+w.y*1.6);float hh=shore-.050-.085*vn(vec2(q.x*2.1+4.,1.))-.035*vn(vec2(q.x*7.3,2.));c=q.y<hh?heaven(q)*(.62-.25*d):vec3(.002,.003,.008);c+=ca*exp(-d*20.)*.03;}
    float k=kick.y*exp(-kick.x*3.)*amt;c*=1.+k*.10;o=vec4(c*gain,1);}`;

/** Touch the sky and it sings. Sideways is pitch, upward opens the voice. A held gesture comes back every four bars. */
export class Aurora {
  static id = 'aurora'; static title = 'Aurora Choir'; static hint = 'Hold the sky and glide. It sings with your hand, then keeps singing in a loop.';
  static option = { name: 'Loop', values: [[1, 'Loop on'], [0, 'Loop off']], start: 1 }; static glyph = '<path d="M4 17c2-7 3-11 5-11s1 8 4 8 2-10 4-10 2 6 3 11M4 20.500h16"/>'; static noun = 'voice';
  static sounds = [['choir@1', 'Choir'], ['bow@1', 'Strings'], ['aura@1', 'Aura']];
  constructor(host) { this.host = host; this.layers = []; this.loop = 1; this.hands = new Map(); this.going = new Map(); this.glow = Array.from({ length: 8 }, () => ({ x: .5, y: .4, l: 0, p: .5, on: 0 })); this.motes = []; }
  get items() { return this.layers; }
  save() { return { o: this.loop, l: this.layers.map(l => ({ t: l.t, n: l.n, p: l.p.map(a => a.map((v, i) => i ? +v.toFixed(3) : Math.round(v))) })) }; }
  load(d) { this.hush(); this.loop = d?.o === 0 ? 0 : 1; this.layers = (Array.isArray(d?.l) ? d.l : []).slice(0, MAX).filter(l => Number.isFinite(l?.t) && Number.isFinite(l.n) && Array.isArray(l.p) && l.p.length && l.p.length < 900 && l.p.every(a => a?.length === 3 && a.every(Number.isFinite))).map(l => ({ t: ((l.t % LOOP) + LOOP) % LOOP, n: clamp(l.n, STEP, LOOP), p: l.p.map(([t, x, y]) => [t, clamp(x, 0, 1), clamp(y, 0, 1)]) })); }
  get option() { return this.loop; } set option(v) { this.loop = +v; }
  seed(r) { const A = this.host.area, wave = (t, n, x0, x1, y, b) => { const p = [], hold = [0, 1, 2, 3, 4].map(() => r() * .24 - .12); for (let i = 0; i <= n; i += STEP) { const k = i / n, s = Math.min(3, Math.floor(k * 4)), z = clamp((k * 4 - s - .65) / .35, 0, 1); p.push([i, clamp(x0 + (x1 - x0) * k + hold[s] + (hold[s + 1] - hold[s]) * z * z * (3 - 2 * z), .06, .94), A.y + A.h * clamp(y - b * Math.sin(k * Math.PI), .05, .9)]); } return { t, n, p }; }; this.hush(); this.loop = 1; const a = .3 + r() * .15, b = .62 + r() * .15; this.layers = [wave(0, BAR * 1.75, a, b, .62, .3), wave(BAR * 2, BAR * 1.75, b, a + .06, .55, .35)]; }
  bright(y) { const A = this.host.area; return clamp(1 - (y - A.y) / A.h, 0, 1); }
  /** The lead and two chord notes under it. */
  chord(x, bar) { const top = this.host.pitch(x, bar), low = this.host.under(top, bar, 2); return [top, ...low]; }
  shape(x, y, bar) { const b = this.bright(y); return { notes: this.chord(x, bar), bright: b, level: .55 + .45 * b, pan: clamp((x - .5) * 1.2, -.6, .6) }; }
  begin(time, x, y, bar) { return this.host.engine.sing(this.host.sound.replace('@1', ''), { time, ...this.shape(x, y, bar) }); }
  hush() { for (const g of this.going?.values() ?? []) g.v.stop(); this.going?.clear(); }
  jump() { this.hush(); }
  notes() { return []; }
  /** Loops are continuous, so they are steered here a little ahead of the sound instead of being sent as notes. */
  run(a, b, time, spt, bar) {
    for (const l of [...this.going.keys()]) if (!this.layers.includes(l)) { this.going.get(l).v.stop(time); this.going.delete(l); }
    for (const l of this.layers) for (let q = Math.ceil(a / STEP) * STEP; q < b; q += STEP) {
      const at = (((q - l.t) % LOOP) + LOOP) % LOOP, when = time + (q - a) * spt, g = this.going.get(l); if (at >= l.n) { if (g) { g.v.stop(when); this.going.delete(l); } continue; } if (l.skip && q < l.skip) continue;
      const [, x, y] = this.point(l, at); if (!g || g.v.end < Infinity) { this.going.set(l, { v: this.begin(when, x, y, bar) }); } else g.v.set({ time: when, ...this.shape(x, y, bar) });
    }
  }
  point(l, at) { const p = l.p; let i = 0; while (i < p.length - 1 && p[i + 1][0] <= at) i++; const a = p[i], b = p[i + 1]; if (!b) return a; const k = clamp((at - a[0]) / Math.max(1, b[0] - a[0]), 0, 1); return [at, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
  bake(L) { const out = []; for (const l of this.layers) for (let s = l.t; s < L; s += LOOP) { let cur = null; for (let q = 0; q < l.n && s + q < L; q += STEP) { const [, x, y] = this.point(l, q), m = this.host.pitch(x, Math.floor((s + q) / BAR)); if (cur && cur.midi === m) cur.len += STEP; else { cur = { t: s + q, midi: m, p: x, v: .45 + .4 * this.bright(y), len: STEP }; out.push(cur); } } } return out; }
  async down(x, y, id) { const h = this.host, asp = h.asp, X = x / asp; if (h.erasing) { let best = null, d = .12; for (const l of this.layers) for (const p of l.p) { const q = Math.hypot((p[1] - X) * asp, p[2] - y); if (q < d) { d = q; best = l; } } if (best) h.edit('Voice removed', () => this.layers.splice(this.layers.indexOf(best), 1)); return; }
    const g = { x: X, y, v: null, p: [], t0: null }; this.hands.set(id, g); await h.ready(); if (this.hands.get(id) !== g) return; const E = h.engine; g.v = this.begin(E.ctx.currentTime + .004, g.x, g.y, h.bar()); g.t0 = h.now(); g.p.push([0, g.x, g.y]); }
  move(x, y, id) { const g = this.hands.get(id), h = this.host; if (!g) return; g.x = clamp(x / h.asp, 0, 1); g.y = y; if (!g.v) return; g.v.set({ time: h.engine.ctx.currentTime, ...this.shape(g.x, g.y, h.bar()) }); const t = h.now() - g.t0; if (h.engine.playing && t - g.p.at(-1)[0] >= 60 && t < LOOP) g.p.push([t, g.x, g.y]); }
  up(x, y, id) { const g = this.hands.get(id), h = this.host; this.hands.delete(id); if (!g?.v) return; g.v.stop(); const n = Math.min(LOOP - STEP, Math.round((h.now() - g.t0) / STEP) * STEP); if (!this.loop || !h.engine.playing || n < STEP * 2) return; const start = Math.round(g.t0 / STEP) * STEP; h.edit('Voice looped', () => { this.layers.push({ t: ((start % LOOP) + LOOP) % LOOP, n, p: g.p, skip: start + LOOP - STEP }); if (this.layers.length > MAX) this.layers.shift(); }); }
  cancel(id) { const l = id == null ? [...this.hands.keys()] : [id]; for (const k of l) { this.hands.get(k)?.v?.stop(); this.hands.delete(k); } }
  turn(bar) { for (const g of this.hands.values()) if (g.v) g.v.set({ time: this.host.engine.ctx.currentTime, notes: this.chord(g.x, bar) }); }
  lit() {}
  draw(L, v) {
    const asp = this.host.asp, g = v.gain, still = v.motion === 'still', A = this.host.area, now = []; v.area = [0, 0, 1, 0]; for (const h of this.hands.values()) now.push([h.x, h.y, 1, 1]);
    for (const l of this.layers) { const at = (((v.wt - l.t) % LOOP) + LOOP) % LOOP; if (l.skip && v.wt < l.skip) continue; if (!v.playing || at >= l.n) { now.push(v.playing ? null : [this.point(l, l.n / 2)[1], this.point(l, l.n / 2)[2], .22, 0]); continue; } const [, x, y] = this.point(l, at); now.push([x, y, .8, 0]); }
    this.glow.forEach((q, i) => { const n = now[i], k = still ? 1 : 1 - Math.exp(-v.dt * (n?.[3] ? 16 : 7)); q.l += ((n?.[2] ?? 0) - q.l) * (still ? 1 : 1 - Math.exp(-v.dt * (n ? 7 : 1.8))); if (n) { if (q.l < .05) { q.x = n[0]; q.y = n[1]; } q.x += (n[0] - q.x) * k; q.y += (n[1] - q.y) * k; q.on = n[3]; } });
    L.back('aurora', SKY, v, (gl, u) => { const a = new Float32Array(32), c = new Float32Array(32); this.glow.forEach((q, i) => { a.set([q.x * asp, q.y, q.l * (1 + v.level * .3), this.bright(q.y)], i * 4); c.set([...mixc(hue(.42 + q.x * .55), [.15, 1, .6], .25), 1], i * 4); }); gl.uniform4fv(u.voice, a); gl.uniform4fv(u.tint, c); gl.uniform1f(u.bed, .8 + v.level * .7); });
    for (const q of this.glow) if (q.l > .06) { const c = hue(.42 + q.x * .55); L.dot(q.x * asp, q.y, .05 + .03 * q.l, c, q.l * .9 * g); L.dot(q.x * asp, q.y, .007, [1, 1, 1], q.l * 1.8 * g, 1); if (!still && v.tier < 2 && Math.random() < q.l * v.dt * 34) this.motes.push({ x: q.x * asp + (Math.random() - .5) * .1, y: q.y + (Math.random() - .5) * .05, u: (Math.random() - .5) * .05, w: -.03 - Math.random() * .09, c, a: 0, l: 1 + Math.random() * 1.6 }); }
    for (const l of this.layers) for (let i = 1; i < l.p.length; i++) { const p = l.p[i - 1], q = l.p[i]; L.seg(p[1] * asp, p[2], q[1] * asp, q[2], .0011, .0011, hue(.42 + p[1] * .55), .20); } for (const h of this.hands.values()) for (let i = 1; i < h.p.length; i++) { const p = h.p[i - 1], q = h.p[i]; L.seg(p[1] * asp, p[2], q[1] * asp, q[2], .0014, .0014, [1, 1, .9], .7); } L.lines({ halo: 6, gain: g }); L.wipe();
    for (const m of this.motes) { m.a += v.dt; m.x += m.u * v.dt; m.y += m.w * v.dt; const k = m.a / m.l; L.dot(m.x, m.y, .007, m.c, Math.sin(Math.PI * Math.min(1, k)) * 1.1 * g); } this.motes = this.motes.filter(m => m.a < m.l).slice(-140); L.dots(); void A;
  }
}
