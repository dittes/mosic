import { STEP, BAR, clamp } from '../core/util.js';
import { program, target, drop, QUAD } from '../visual/gl.js';
import { hue, mixc } from './light.js';
const REACH = .92, UNIT = REACH * STEP / BAR; // a ring crosses this much of the picture's height per bar
const WATER = `uniform sampler2D s;uniform vec2 px;uniform vec4 lamp[16];uniform vec4 tint[16];uniform int n;
  vec3 sky(vec2 d){float h=clamp(d.y*.5+.5,0.,1.);vec3 c=mix(mix(ca,vec3(.10,.35,.75),.55)*.10,vec3(.005,.012,.034),smoothstep(.1,.9,h));float b=vn(vec2(d.x*2.2+t*.03,d.y*1.3-t*.02));c+=mix(mix(ca,cb,b),vec3(.1,.4,.9),.45)*pow(b,3.)*.36;float m=length((d-vec2(.05,.62))*vec2(1.,.8));return c+vec3(.8,.86,1.)*(exp(-m*m*22.)*.16+exp(-m*3.)*.07);}
  void main(){vec2 e=px,g=vec2(uv.x,1.-uv.y);float a=texture(s,g+vec2(e.x,0)).r-texture(s,g-vec2(e.x,0)).r,b=texture(s,g+vec2(0,e.y)).r-texture(s,g-vec2(0,e.y)).r,h=texture(s,g).r;
    vec2 p=uv*vec2(asp,1.);vec2 w=vec2(vn(p*7.+t*.25)-vn(p*7.+vec2(3.1,1.7)-t*.21),vn(p*6.+vec2(9.,2.)+t*.2)-vn(p*6.-t*.23))*.035*(.4+amt);vec3 nn=normalize(vec3(-vec2(a,b)*5.-w,1.));
    vec2 q=(uv-.5)*vec2(asp,1.);vec3 c=sky(vec2(q.x*.9,-q.y*1.1)+nn.xy*1.5)*(.55+.45*nn.z);float cau=max(0.,-(texture(s,g+e*2.5).r+texture(s,g-e*2.5).r+texture(s,g+vec2(e.x,-e.y)*2.5).r+texture(s,g+vec2(-e.x,e.y)*2.5).r-4.*h));c+=mix(ca,vec3(1),.45)*cau*1.1;
    vec3 l=normalize(vec3(-.4,.5,.75));c+=vec3(1.,.95,.85)*pow(max(dot(nn,normalize(l+vec3(0,0,1))),0.),260.)*length(nn.xy)*5.;
    for(int i=0;i<16;i++){if(i>=n)break;vec2 d=lamp[i].xy-p;float r=length(d)+1e-4;float f=max(0.,dot(nn.xy*vec2(1.,-1.),d/r));c+=tint[i].rgb*lamp[i].z*(.012/(r*r*9.+.05)+f*1.5*exp(-r*3.2)+exp(-pow((d.x+w.x*.5+a*.10)*(15.+d.y*16.),2.))*exp(d.y*7.)*smoothstep(0.,-.05,d.y)*max(0.,.42+w.y*10.+b*3.));}
    o=vec4(max(c,0.)*gain,1);}`;

/** Lanterns on dark water. A drop sends out a ring; each lantern sings when the ring reaches it, so distance is time. */
export class Pond {
  static id = 'pond'; static title = 'Echo Pond'; static hint = 'Tap the water to float lanterns. Every ripple rings them as it passes.';
  static option = { name: 'Rings', values: [[3840, 'One a bar'], [1920, 'Two a bar'], [960, 'Every beat']], start: 1920 }; static glyph = '<circle cx="12" cy="12" r="2"/><circle cx="12" cy="12" r="5.500"/><circle cx="12" cy="12" r="9"/>';
  static noun = 'lantern';
  constructor(host, gl) { this.host = host; this.gl = gl; this.lamps = []; this.wells = [[.5, .5]]; this.rate = 1920; this.rings = []; this.poke = []; this.acc = 0; }
  get items() { return this.lamps; }
  save() { const f = p => [p[0], p[1]].map(v => +v.toFixed(4)); return { r: this.rate, w: this.wells.map(f), l: this.lamps.map(l => f([l.x, l.y])) }; }
  load(d) { const ok = a => (Array.isArray(a) ? a : []).filter(p => p?.length === 2 && p.every(Number.isFinite)).map(p => p.map(v => clamp(v, 0, 1))); this.rate = [3840, 1920, 960].includes(d?.r) ? d.r : 1920; this.wells = ok(d?.w).slice(0, 3); if (!this.wells.length) this.wells = [[.5, .5]]; this.lamps = ok(d?.l).slice(0, 24).map(([x, y]) => ({ x, y, age: 9 })); }
  get option() { return this.rate; } set option(v) { this.rate = +v; }
  seed(r) {
    const asp = this.host.asp, A = this.host.area, y0 = A.y, y1 = A.y + A.h; this.rate = 1920; this.wells = [[.36 + r() * .28, y0 + (y1 - y0) * (.35 + r() * .3)]]; this.lamps = []; const [wx, wy] = [this.wells[0][0] * asp, this.wells[0][1]], turn = r() * 6.28;
    const steps = r.pick([[2, 3, 5, 6, 8, 10, 11, 13], [2, 4, 5, 7, 8, 10, 12, 14], [3, 4, 6, 7, 9, 11, 12, 15]]);
    steps.forEach((s, i) => { for (let k = 0; k < 90; k++) { const z = Math.max(2, s - Math.floor(k / 18)), a = turn + i * 2.4 + k * .37 + r() * .3, x = wx + Math.cos(a) * z * UNIT, y = wy + Math.sin(a) * z * UNIT; if (x < .075 || x > Math.min(asp - .075, A.clear - .03) || (x < .42 && y < y0 + .16 && A.clear < asp - .05) || y < y0 + .02 || y > y1 - .05 || this.lamps.some(l => Math.hypot(l.x * asp - x, l.y - y) < .085)) continue; this.lamps.push({ x: x / asp, y, age: 9 }); break; } });
  }
  pitch(l) { const A = this.host.area; return clamp(1 - (l.y - A.y) / A.h, 0, 1); }
  steps(l, w) { return Math.max(1, Math.round(Math.hypot((l.x - w[0]) * this.host.asp, l.y - w[1]) / UNIT)); }
  emits(a, b, f) { this.wells.forEach((w, i) => { const off = i * STEP * 3; for (let e = Math.ceil((a - off) / this.rate); e * this.rate + off < b; e++) f(e * this.rate + off, w, i); }); }
  notes(a, b) {
    const out = []; this.wells.forEach((w, wi) => this.lamps.forEach((l, i) => { const s = this.steps(l, w), off = wi * STEP * 3 + s * STEP; if (s > 34) return; for (let e = Math.ceil((a - off) / this.rate); e * this.rate + off < b; e++) { const t = e * this.rate + off; if (out.some(n => n.i === i && n.t === t)) continue; out.push({ t, i, p: this.pitch(l), v: clamp(.86 - s * .02 - this.pitch(l) * .08, .3, .9), len: 700, pan: clamp((l.x - .5) * 1.4, -.75, .75) }); } })); return out;
  }
  lit(n) { const l = this.lamps[n.i]; if (l) { l.age = 0; l.v = n.v; this.poke.push([l.x, l.y, .10, .009]); } }
  near(x, y, rad) { const asp = this.host.asp; let b = -1, d = rad; this.lamps.forEach((l, i) => { const q = Math.hypot(l.x * asp - x, l.y - y); if (q < d) { d = q; b = i; } }); return b; }
  down(x, y) {
    const h = this.host, asp = h.asp, w = this.wells.findIndex(w => Math.hypot(w[0] * asp - x, w[1] - y) < .05); if (h.erasing) return this.rub(x, y);
    const i = this.near(x, y, h.coarse ? .06 : .045); if (i >= 0) { this.drag = { l: this.lamps[i], was: h.freeze() }; h.taste(this.pitch(this.lamps[i]), .8); this.lamps[i].age = 0; return; } if (w >= 0) { this.drag = { w: this.wells[w], was: h.freeze() }; return; }
    this.poke.push([x / asp, y, .4, .014]); this.fresh = { x: x / asp, y, age: 0, v: .8 }; h.taste(this.pitch(this.fresh), .8);
  }
  move(x, y) { const h = this.host, asp = h.asp, A = h.area; if (h.erasing) return this.rub(x, y); x = clamp(x, .03, asp - .03) / asp; y = clamp(y, A.y, A.y + A.h); this.stir = (this.stir ?? 0) + 1; if (this.stir % 3 === 0) this.poke.push([x, y, .14, .011]); const g = this.drag; if (g?.l) { g.moved = true; g.l.x = x; g.l.y = y; h.taste(this.pitch(g.l), .6); } else if (g?.w) { g.moved = true; g.w[0] = x; g.w[1] = y; } else if (this.fresh) { this.fresh.x = x; this.fresh.y = y; h.taste(this.pitch(this.fresh), .6); } }
  up() { const g = this.drag, f = this.fresh; this.drag = this.fresh = null; if (g) { if (g.moved) this.host.thaw(g.was, 'Moved'); return; } if (f) this.host.edit('Lantern added', () => { this.lamps.push(f); if (this.lamps.length > 24) this.lamps.shift(); }); }
  cancel() { if (this.drag) this.host.back(this.drag.was); this.drag = this.fresh = null; }
  rub(x, y) { const i = this.near(x, y, .045); if (i >= 0) return this.host.edit('Lantern removed', () => this.lamps.splice(i, 1)); const w = this.wells.findIndex(w => Math.hypot(w[0] * this.host.asp - x, w[1] - y) < .04); if (w >= 0 && this.wells.length > 1) this.host.edit('Drop removed', () => this.wells.splice(w, 1)); }
  extra() { return this.wells.length < 3 && { name: 'Add a drop', run: () => this.host.edit('Drop added', () => { const A = this.host.area, y = f => A.y + A.h * f; this.wells.push([[.2, y(.7)], [.8, y(.3)], [.5, y(.5)], [.8, y(.75)]].find(([a, b]) => this.wells.every(w => Math.hypot(w[0] - a, w[1] - b) > .2)) ?? [.5, .5]); }) }; }
  /* A height field in a texture: height in red, speed in green. */
  build(asp, tier) {
    const gl = this.gl, h = tier > 1 ? 190 : 300, w = Math.round(h * clamp(asp, .4, 2.6)); this.free(); this.mode = [asp, tier]; this.t = [target(gl, w, h, gl.RG16F), target(gl, w, h, gl.RG16F)]; this.none ??= gl.createVertexArray();
    this.sim_ ??= program(gl, QUAD, `in vec2 uv;out vec4 o;uniform sampler2D s;uniform vec2 px;uniform float k,asp;uniform vec4 at[12];uniform int n;void main(){vec2 c=texture(s,uv).rg;float m=(texture(s,uv+vec2(px.x,0)).r+texture(s,uv-vec2(px.x,0)).r+texture(s,uv+vec2(0,px.y)).r+texture(s,uv-vec2(0,px.y)).r)*.2+(texture(s,uv+px).r+texture(s,uv-px).r+texture(s,uv+vec2(px.x,-px.y)).r+texture(s,uv+vec2(-px.x,px.y)).r)*.05-c.r;
      c.g=(c.g+m*k)*.9975;c.r=(c.r+c.g)*.9992;for(int i=0;i<12;i++){if(i>=n)break;vec2 d=(uv-vec2(at[i].x,1.-at[i].y))*vec2(asp,1.);c.g-=at[i].z*exp(-dot(d,d)/(at[i].w*at[i].w));}vec2 e=smoothstep(vec2(0.),px*6.,uv)*smoothstep(vec2(0.),px*6.,1.-uv);c*=mix(.9,1.,e.x*e.y);o=vec4(clamp(c,-4.,4.),0,1);}`);
  }
  free() { for (const x of this.t ?? []) drop(this.gl, x); this.t = null; }
  sim(v) {
    const gl = this.gl, asp = v.aspect; if (!gl) return; const tier = v.tier > 1 ? 2 : 0; if (!this.t || Math.abs(this.mode[0] - asp) > .02 || this.mode[1] !== tier) this.build(asp, tier); if (v.motion === 'still') return;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(this.none); this.acc = Math.min(8, this.acc + v.dt * 240); let first = true; const H = this.t[0].h, c = REACH * v.bpm / 240 * H / 240, k = clamp(c * c / .3, .02, 2);
    while (this.acc >= 1) { this.acc--; const u = this.sim_.use(), [a, b] = this.t, P = first ? this.poke.splice(0, 12) : [], d = new Float32Array(48); P.forEach((p, i) => d.set([p[0], p[1], p[2] * (.5 + v.amt), p[3]], i * 4)); first = false; gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, b.w, b.h); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a.t); gl.uniform1i(u.s, 0); gl.uniform2f(u.px, 1 / a.w, 1 / a.h); gl.uniform1f(u.k, k); gl.uniform1f(u.asp, asp); gl.uniform4fv(u.at, d); gl.uniform1i(u.n, P.length); gl.drawArrays(gl.TRIANGLES, 0, 3); this.t.reverse(); }
  }
  draw(L, v) {
    const asp = this.host.asp, g = v.gain, still = v.motion === 'still'; v.area = [0, 0, 1, 0]; const all = this.fresh ? [...this.lamps, this.fresh] : this.lamps, pw = l => .30 + 1.5 * (l.v ?? .7) * Math.exp(-l.age * 3.2);
    for (const l of all) l.age += v.dt;
    if (this.t) L.back('pond', WATER, v, (gl, u) => { const a = new Float32Array(64), c = new Float32Array(64); [...all].sort((x, y) => x.age - y.age).slice(0, 16).forEach((l, i) => { a.set([l.x * asp, l.y, pw(l), 0], i * 4); c.set([...hue(this.pitch(l)), 1], i * 4); }); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.t[0].t); gl.uniform1i(u.s, 0); gl.uniform2f(u.px, 1 / this.t[0].w, 1 / this.t[0].h); gl.uniform4fv(u.lamp, a); gl.uniform4fv(u.tint, c); gl.uniform1i(u.n, Math.min(16, all.length)); });
    if (v.playing) {
      if (this.seen == null || v.wt < this.seen || v.wt - this.seen > BAR) this.seen = v.wt; this.emits(this.seen + 1e-6, v.wt + 1e-6, (t, w) => this.poke.push([w[0], w[1], .30, .013])); this.seen = v.wt;
      this.emits(v.wt - BAR * 2.2, v.wt, (t, w) => { const r = (v.wt - t) / BAR * REACH, a = Math.exp(-r * 1.9) * .5; if (a < .03) return; const N = 72, c = mixc(v.ca, [1, 1, 1], .35); for (let i = 0; i < N; i++) { const p = i / N * 6.2832, q = (i + 1) / N * 6.2832, x = w[0] * asp; L.seg(x + Math.cos(p) * r, w[1] + Math.sin(p) * r, x + Math.cos(q) * r, w[1] + Math.sin(q) * r, .0011, .0011, c, a); } }); L.lines({ halo: 8, gain: g }); L.wipe();
    } else this.seen = null;
    this.wells.forEach((w, i) => { const x = w[0] * asp, k = still || !v.playing ? .5 : Math.exp(-((((v.wt - i * STEP * 3) % this.rate) + this.rate) % this.rate) / this.rate * 5); L.dot(x, w[1], .012 + .006 * k, [1, 1, .95], (1 + k) * g, 1); L.dot(x, w[1], .05, [.9, .95, 1], (.3 + .9 * k) * g); L.dot(x, w[1], .028, [.9, .95, 1], .5 * g, 2); });
    all.forEach((l, i) => { const c = hue(this.pitch(l)), k = Math.exp(-l.age * 3.2), x = l.x * asp, y = l.y + (still ? 0 : .0018 * Math.sin(v.t * 1.3 + i * 2)); L.dot(x, y, .040 + .008 * k, mixc(c, [1, 1, 1], .15 + k * .3), (.62 + 1.2 * k) * g, 3); L.dot(x, y, .07 + .06 * k, c, (.16 + 1. * k) * g); }); L.dots();
  }
}
