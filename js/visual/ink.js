import { program, target, drop, QUAD, NOISE, chordNow } from './gl.js';

const H2 = 'in vec2 uv;out vec4 o;';
/** Ink in dark water. A small fluid simulation: notes are jets of dye, the kick is a pressure wave, the bass turns the whole body. */
export class Ink {
  constructor(gl) {
    this.gl = gl; this.none = gl.createVertexArray(); const P = f => program(gl, QUAD, H2 + f);
    this.move = P('uniform sampler2D u,s;uniform vec2 px;uniform float dt,keep,asp,thin;void main(){vec2 q=uv-dt*texture(u,uv).xy*vec2(1./asp,1.);vec4 c=texture(s,q);if(!(abs(c.x)+abs(c.y)+abs(c.z)<1e4))c=vec4(0);o=c*keep/(1.+dt*thin*max(abs(c.x),max(abs(c.y),abs(c.z))));}');
    this.splat = P('uniform sampler2D s;uniform vec4 at[16];uniform vec4 val[16];uniform int n;uniform float asp;void main(){vec4 c=texture(s,uv);for(int i=0;i<16;i++){if(i>=n)break;vec2 d=(uv-at[i].xy)*vec2(asp,1.);c.xyz+=val[i].xyz*exp(-dot(d,d)/max(at[i].z,1e-6));}o=c;}');
    this.force = P(NOISE + 'uniform sampler2D u;uniform vec2 px;uniform float asp,dt,bass,air,t,curl;uniform vec4 ring;float c(vec2 p){return texture(u,p+vec2(px.x,0)).y-texture(u,p-vec2(px.x,0)).y-texture(u,p+vec2(0,px.y)).x+texture(u,p-vec2(0,px.y)).x;}void main(){vec2 v=texture(u,uv).xy;float w=c(uv);vec2 g=vec2(abs(c(uv+vec2(0,px.y)))-abs(c(uv-vec2(0,px.y))),abs(c(uv-vec2(px.x,0)))-abs(c(uv+vec2(px.x,0))));g/=length(g)+1e-4;v+=g*w*curl*dt;vec2 p=(uv-vec2(.5,.46))*vec2(asp,1.);float r=length(p)+1e-3;v+=vec2(-p.y,p.x)/r*exp(-pow((r-.34)/.22,2.))*bass*dt;float k=(r-ring.x)/.07;v+=p/r*exp(-k*k)*ring.y*dt;vec2 q=uv*vec2(asp,1.)*2.3;float e=.05,a=vn(q+vec2(0,e)+t*.07)-vn(q-vec2(0,e)+t*.07),b=vn(q+vec2(e,0)+t*.07)-vn(q-vec2(e,0)+t*.07);v+=vec2(a,-b)/e*air*dt;vec2 ed=smoothstep(vec2(0.),px*3.,uv)*smoothstep(vec2(0.),px*3.,1.-uv);o=vec4(clamp(v,-3.,3.)*ed.x*ed.y,0,1);}');
    this.div = P('uniform sampler2D u;uniform vec2 px;void main(){o=vec4(.5*(texture(u,uv+vec2(px.x,0)).x-texture(u,uv-vec2(px.x,0)).x+texture(u,uv+vec2(0,px.y)).y-texture(u,uv-vec2(0,px.y)).y),0,0,1);}');
    this.press = P('uniform sampler2D u,s;uniform vec2 px;void main(){o=vec4((texture(s,uv+vec2(px.x,0)).x+texture(s,uv-vec2(px.x,0)).x+texture(s,uv+vec2(0,px.y)).x+texture(s,uv-vec2(0,px.y)).x-texture(u,uv).x)*.25,0,0,1);}');
    this.grad = P('uniform sampler2D u,s;uniform vec2 px;void main(){o=vec4(texture(u,uv).xy-.5*vec2(texture(s,uv+vec2(px.x,0)).x-texture(s,uv-vec2(px.x,0)).x,texture(s,uv+vec2(0,px.y)).x-texture(s,uv-vec2(0,px.y)).x),0,1);}');
    this.look = P(NOISE + `uniform sampler2D s,u;uniform vec2 px;uniform float gain,t,mel,asp;uniform vec3 ca,cc;vec2 IN(vec2 q){return .5+(q-.5)*.78;}float L(vec2 p){vec3 c=texture(s,p).rgb;return sqrt(dot(c,vec3(.4,.4,.4))+1e-5);}
      void main(){vec2 uv=IN(uv);vec3 d=max(texture(s,uv).rgb,0.);float h=L(uv);vec2 e=px*1.6;vec2 g=vec2(L(uv+vec2(e.x,0))-L(uv-vec2(e.x,0)),L(uv+vec2(0,e.y))-L(uv-vec2(0,e.y)));vec2 e2=px*7.;vec2 G=vec2(L(uv+vec2(e2.x,0))-L(uv-vec2(e2.x,0)),L(uv+vec2(0,e2.y))-L(uv-vec2(0,e2.y)));
        vec3 n=normalize(vec3(-g*2.2-G*2.4,1.));vec3 l=normalize(vec3(-.5,.65,.55));float df=max(dot(n,l),0.),sp=pow(max(dot(n,normalize(l+vec3(0,0,1))),0.),34.),edge=clamp(length(g)*5.,0.,1.);
        float m=max(d.r,max(d.g,d.b));vec3 sat=d/(1.+.55*m)*(.5+.8*smoothstep(0.,2.2,m));vec3 film=.5+.5*cos(6.2831853*(vec3(.02,.36,.66)+h*.9+edge*.35+t*.01));vec3 c=sat*(.34+1.15*df*df*df)+sat*edge*.5+film*mix(ca,vec3(1),.25)*edge*smoothstep(.05,.5,h)*.16+vec3(1.,.96,.92)*sp*smoothstep(.12,.6,h)*(.10+.2*edge);
        float a=vn(uv*vec2(asp,1.)*2.6+t*.02);c+=mix(ca,vec3(.2,.2,1.),.5)*(.02+.05*a*a)*(1.-smoothstep(0.,.4,h));o=vec4(c*gain,1);}`);
    this.last = 0; this.key = '';
  }
  build(asp, tier) {
    const gl = this.gl, sh = tier > 1 ? 88 : 132, dh = tier > 1 ? 380 : 680; this.free(); this.asp = asp; this.tier = tier; const W = h => Math.max(16, Math.round(h * Math.min(2.6, Math.max(.42, asp)))), pair = (h, f) => [target(gl, W(h), h, f), target(gl, W(h), h, f)];
    this.v = pair(sh, gl.RG16F); this.p = pair(sh, gl.R16F); this.d = target(gl, W(sh), sh, gl.R16F); this.ink = pair(dh, gl.RGBA16F); this.key = '';
  }
  free() { for (const x of [...(this.v ?? []), ...(this.p ?? []), ...(this.ink ?? []), this.d]) drop(this.gl, x); }
  pass(pr, dst, tex, set) {
    const gl = this.gl, u = pr.use(); gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h); let i = 0; for (const k in tex) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[k].t); gl.uniform1i(u[k], i++); }
    gl.uniform2f(u.px, 1 / (tex.u ?? tex.s).w, 1 / (tex.u ?? tex.s).h); if (u.asp) gl.uniform1f(u.asp, this.asp); set?.(u); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /** `jets`: [x, y, radius, vx, vy, r, g, b]; velocities in screen heights per second. */
  step(dt, jets, f, rounds) {
    const gl = this.gl; gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(this.none); const swap = a => a.reverse();
    jets = jets.slice(0, 16); if (jets.length) { const put = (list, col) => { const A = new Float32Array(64), B = new Float32Array(64); jets.forEach((j, i) => { A.set([.5 + (j[0] - .5) * .78, .5 + (j[1] - .5) * .78, j[2] * j[2] * (col ? 1 : 1.8)], i * 4); B.set(col ? j.slice(5, 8) : j.slice(3, 5), i * 4); }); this.pass(this.splat, list[1], { s: list[0] }, u => { gl.uniform4fv(u.at, A); gl.uniform4fv(u.val, B); gl.uniform1i(u.n, jets.length); }); swap(list); }; put(this.v, false); put(this.ink, true); }
    this.pass(this.force, this.v[1], { u: this.v[0] }, u => { gl.uniform1f(u.dt, dt); gl.uniform1f(u.bass, f.bass); gl.uniform1f(u.air, f.air); gl.uniform1f(u.t, f.t); gl.uniform1f(u.curl, 3.2); gl.uniform4f(u.ring, f.ring[0], f.ring[1], 0, 0); }); swap(this.v);
    this.pass(this.div, this.d, { u: this.v[0] }); for (let i = 0; i < rounds; i++) { this.pass(this.press, this.p[1], { u: this.d, s: this.p[0] }); swap(this.p); } this.pass(this.grad, this.v[1], { u: this.v[0], s: this.p[0] }); swap(this.v);
    this.pass(this.move, this.v[1], { u: this.v[0], s: this.v[0] }, u => { gl.uniform1f(u.dt, dt); gl.uniform1f(u.keep, Math.exp(-dt * .55)); gl.uniform1f(u.thin, 0); }); swap(this.v); this.pass(this.move, this.ink[1], { u: this.v[0], s: this.ink[0] }, u => { gl.uniform1f(u.dt, dt); gl.uniform1f(u.keep, Math.exp(-dt * f.fade)); gl.uniform1f(u.thin, f.thin ?? 0); }); swap(this.ink);
  }
  /** One jet for a note. The melody leaves its line where the note sits; chords rise from below; hats fall as fine drops. */
  jet(n, v, k = 1, at = 0) { // the flow pulses, which leaves fine bands in the dye
    const c = chordNow(v), s = n.s * k, d = s * (.7 + 2.6 * Math.max(0, Math.sin(at * 19 + n.i * 2.1)) ** 2), y = (v.curveAt(n.x * 2 - 1) + 1) / 2, side = n.i % 2 ? 1 : -1;
    if (n.track === 'melody') { const w = n.i % 3 ? [1, .56, .34] : [1, .78, .52]; return [n.x, y, .034 + .018 * s, side * .5 * s, (n.p > .5 ? 1 : -1) * (.8 + 1.1 * s), w[0] * d * 2.6, w[1] * d * 2.6, w[2] * d * 2.6]; }
    if (n.track === 'chords') { const a = (n.p - .5) * 1.5; return [.5 + (n.p - .5) * .95, .05, .07, -a * .9 + side * .4, 1.7 * s, c[0] * d * 1.7, c[1] * d * 1.7, c[2] * d * 1.7]; }
    if (n.track === 'snare') return [n.i % 2 ? .02 : .98, .55, .075, (n.i % 2 ? 1 : -1) * 2.2 * s, .3, c[2] * .5 * d + .1 * d, c[0] * .3 * d, 1.3 * d];
    if (n.track === 'hat' || n.track === 'perc') return [((n.i * .618) % 1) * .9 + .05, .95, .011, 0, -1.8 * s, .8 * s, .85 * s, s]; return null;
  }
  /** Rebuild the picture from the bar's score, always the same way: used at rest, for stills and when motion is off. */
  *settle(v) {
    const gl = this.gl; for (const x of [...this.v, ...this.p, ...this.ink]) { gl.bindFramebuffer(gl.FRAMEBUFFER, x.f); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    const all = [...v.mel.map((q, i) => ({ track: 'melody', ph: q.ph, x: .08 + q.ph * .84, p: q.y, s: .8, i })), ...[0, .5].flatMap(ph => [.15, .4, .62, .88].map((p, i) => ({ track: 'chords', ph: ph + i * .02, p, x: p, s: .8, i }))), ...v.drums.map((q, i) => ({ track: q.d, ph: q.ph, x: .5, p: .5, s: q.v * .7, i }))], n = 100;
    const room = Math.min(2, .35 + this.asp * .8); for (let q = 0; q < n; q++) { const a = q / n * .86, b = (q + 1) / n * .86, now = all.filter(e => e.ph < b && e.ph + .07 > a), kick = all.filter(e => e.track === 'kick' && e.ph <= a).pop(), age = kick ? (a - kick.ph) * 2.4 : 9; this.step(1 / 32, now.map(e => this.jet(e, v, .26 * room, q * .031)).filter(Boolean), { bass: 1.1, air: .5, t: 4 + q * .025, ring: [age * .8, age < 1 ? 5 * Math.exp(-age * 4) : 0], fade: .06, thin: .25 }, 9); yield; }
  }
  /** Runs before the picture is drawn. */
  sim(v) {
    const asp = v.aspect, tier = v.tier > 1 ? 2 : 0; if (!this.v || Math.abs(asp - this.asp) > .02 || tier !== this.tier) this.build(asp, tier);
    const rest = !v.playing || v.motion === 'still', key = `${v.scoreKey}|${v.bar}|${v.motion === 'still' ? 'still' : ''}`;
    if (!this.key || (rest && key !== this.key && (v.motion === 'still' || !this.lived))) {
      this.key = key; this.pour = this.settle(v); if (v.motion === 'still' || v.frozen) { while (!this.pour.next().done); this.pour = null; return; }
    }
    if (v.motion === 'still' || v.frozen) return;
    if (this.pour && !v.playing) { for (let i = 0; i < 4; i++) if (this.pour.next().done) { this.pour = null; break; } return; } this.pour = null; // at rest the picture pours in over half a second
    if (v.playing) this.lived = true; else if (key !== this.key && v.scoreKey !== this.score) this.lived = false; this.score = v.scoreKey; this.key = key;
    const jets = []; this.on ??= []; if (v.playing) for (const n of v.fresh) this.on.push({ ...n, i: this.count = (this.count ?? 0) + 1, left: n.track === 'melody' ? Math.min(.5, Math.max(.12, n.dur * .6)) : n.track === 'chords' ? .4 : .07 }); else this.on = [];
    const dt = Math.min(1 / 30, v.dt || 1 / 60), room = Math.min(2, .35 + this.asp * .8), k = room * dt * 9 * (.6 + v.amt * .5); for (const n of this.on) { const j = this.jet(n, v, k, v.t); if (j) jets.push(j); n.left -= dt; } this.on = this.on.filter(n => n.left > 0).slice(-16);
    const kk = v.kicks[0], age = kk?.age ?? 9; this.step(dt, jets, { bass: (v.playing ? .10 + v.bass.level * 1.3 * v.amt : .03), air: .3 + v.air * .4, t: v.t, ring: [age * .75, age < 1.2 ? 9 * kk.s * v.amt * Math.exp(-age * 4) : 0], fade: v.playing ? .13 : .012, thin: v.playing ? .4 : 0 }, v.tier ? 8 : 12);
  }
  draw(v) {
    const gl = this.gl, u = this.look.use(); gl.disable(gl.DEPTH_TEST); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.ink[0].t); gl.uniform1i(u.s, 0); gl.uniform2f(u.px, 1 / this.ink[0].w, 1 / this.ink[0].h); gl.uniform1f(u.gain, v.gain * (.62 + .5 * v.watch)); gl.uniform1f(u.t, v.t); gl.uniform1f(u.asp, this.asp); const ca = chordNow(v); gl.uniform3fv(u.ca, ca); gl.bindVertexArray(this.none); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.DEPTH_TEST); this.air = ca.map(x => x * .02 * v.gain);
  }
}
