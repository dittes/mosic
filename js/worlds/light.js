import { program, NOISE } from '../visual/gl.js';
/**
 * Lines and points of light for the playable worlds. One unit is the height of the picture; y points down.
 * Lines blend by maximum, so the joints of a stroke never burn; points add up, so sparks do.
 */
const PLACE = 'uniform vec4 at;uniform vec3 turn;uniform float asp;vec2 put(vec2 p){p=vec2(p.x,p.y*turn.z)*at.z;return at.xy+vec2(p.x*turn.x-p.y*turn.y,p.x*turn.y+p.y*turn.x);}vec4 clip(vec2 q){return vec4(q.x/asp*2.-1.,1.-q.y*2.,0,1);}';
const BACK = 'out vec4 o;in vec2 uv;uniform float t,asp,amt,gain;uniform vec3 ca,cb;uniform vec2 kick;uniform vec4 area;';
class Batch { constructor(n) { this.n = n; this.d = new Float32Array(n * 1024); this.c = 0; this.fresh = false; } push(...a) { if ((this.c + 1) * this.n > this.d.length) { if (this.c > 24000) return; const d = new Float32Array(this.d.length * 2); d.set(this.d); this.d = d; } this.d.set(a, this.c++ * this.n); this.fresh = true; } }

export class Light {
  constructor(gl) {
    this.gl = gl; this.L = new Batch(11); this.D = new Batch(8); this.backs = {}; this.none = gl.createVertexArray();
    this.lp = program(gl, `layout(location=0) in vec4 a;layout(location=1) in vec2 w;layout(location=2) in vec3 c;layout(location=3) in vec2 k;${PLACE}uniform float halo,px,thin;out vec2 q;flat out vec4 e;flat out vec2 ww;flat out vec3 col;flat out vec2 kk;
      void main(){vec2 A=put(a.xy),B=put(a.zw),d=B-A;float l=length(d);d=l>1e-6?d/l:vec2(1,0);vec2 n=vec2(-d.y,d.x);float r=max(w.x,w.y)*thin*(1.+halo)+px*2.;vec2 s=vec2(gl_VertexID==1||gl_VertexID==2||gl_VertexID==4?1.:0.,gl_VertexID==2||gl_VertexID==4||gl_VertexID==5?1.:-1.);q=mix(A,B,s.x)+d*(s.x*2.-1.)*r+n*s.y*r;e=vec4(A,B);ww=w*thin;col=c;kk=k;gl_Position=clip(q);}`,
      `in vec2 q;flat in vec4 e;flat in vec2 ww;flat in vec3 col;flat in vec2 kk;out vec4 o;uniform vec4 at;uniform float halo,px,gain,sweep,tail,rest;
      void main(){vec2 d=e.zw-e.xy;float s=clamp(dot(q-e.xy,d)/max(dot(d,d),1e-9),0.,1.),D=length(q-e.xy-d*s),w=mix(ww.x,ww.y,s),core=1.-smoothstep(w-px*.6,w+px*.6,D),x=D/max(w,px),h=halo>0.?exp(-x*x/(halo*halo)*3.)*.30:0.;
        vec2 m=q-at.xy;float since=fract(sweep-atan(m.y,m.x)/6.2831853),lit=sweep>-9.?rest+(exp(-since*tail)+exp((since-1.)*400.))*(1.-rest)*2.4:1.; // lit where the hand has just passed
       o=vec4(col*mix(kk.x,kk.y,s)*(core+h)*lit*gain,1);}`);
    this.dp = program(gl, `layout(location=0) in vec4 a;layout(location=1) in vec4 c;${PLACE}out vec2 q;out vec3 col;flat out float kind;void main(){vec2 s=vec2(gl_VertexID==1||gl_VertexID==2||gl_VertexID==4?1.:-1.,gl_VertexID==2||gl_VertexID==4||gl_VertexID==5?1.:-1.);q=s;col=c.rgb;kind=a.w;gl_Position=clip(put(a.xy)+s*a.z);}`,
      `in vec2 q;in vec3 col;flat in float kind;out vec4 o;uniform float gain;void main(){float d=length(q);if(d>1.)discard;float a=0.;vec3 c=col;
        if(kind<.5)a=exp(-d*d*6.)-.0025;
        else if(kind<1.5){float z=sqrt(max(0.,1.-d*d));a=smoothstep(1.,.93,d)*(.16+.5*pow(1.-z,2.)+.4*z*z);c=mix(col,vec3(1.6),pow(max(dot(vec3(q.x,q.y,z),normalize(vec3(-.45,-.6,.7))),0.),40.)*.8);}
        else if(kind<2.5)a=exp(-pow((d-.86)/.06,2.));
        else if(kind<3.5){float f=atan(q.y,q.x);for(int i=0;i<3;i++){float z=float(i),n=8.-z*1.,u=abs(fract(f/6.2831853*n+z*.5)-.5)*2.,R=.92-.27*z,p=R*(1.-pow(u,2.6)*.42),e=smoothstep(p+.02,p-.02,d);a=mix(a,(.10+.12*z)+.62*pow(d/p,3.)*(1.-u*.55)+.16*smoothstep(.10,.0,u),e);}a+=exp(-d*d*30.)*1.5;c=mix(col,vec3(1.,.92,.7),exp(-d*d*9.)*.6);}
        else {float s=exp(-abs(q.x)*26.)*exp(-abs(q.y)*3.4)+exp(-abs(q.y)*26.)*exp(-abs(q.x)*3.4);a=s*(1.-d)+exp(-d*d*40.);}
        o=vec4(c*max(a,0.)*gain,1);}`);
    this.lv = this.buffer(this.L, [[4, 0], [2, 4], [3, 6], [2, 9]]); this.dv = this.buffer(this.D, [[4, 0], [4, 4]]);
  }
  buffer(b, parts) { const gl = this.gl, vao = gl.createVertexArray(), buf = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); parts.forEach(([n, at], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, b.n * 4, at * 4); gl.vertexAttribDivisor(i, 1); }); gl.bindVertexArray(null); return { vao, buf }; }
  size(asp, H) { this.asp = asp; this.px = 1 / H; const gl = this.gl; gl.disable(gl.DEPTH_TEST); gl.depthMask(false); }
  done() { const gl = this.gl; gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); }
  /** A full-screen backdrop written as a fragment body. */
  back(id, code, v, set) {
    const gl = this.gl, p = this.backs[id] ??= program(gl, 'out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0.,1.);}', NOISE + BACK + code), u = p.use(), k = v.kicks[0];
    gl.uniform1f(u.t, v.t); gl.uniform1f(u.asp, this.asp); gl.uniform1f(u.amt, v.amt); gl.uniform1f(u.gain, v.gain); gl.uniform3fv(u.ca, v.ca); gl.uniform3fv(u.cb, v.cb); gl.uniform2f(u.kick, k?.age ?? 9, v.motion === 'still' ? 0 : k?.s ?? 0); gl.uniform4fv(u.area, v.area); set?.(gl, u); gl.disable(gl.BLEND); gl.bindVertexArray(this.none); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  seg(x0, y0, x1, y1, w0, w1, c, a0 = 1, a1 = a0) { this.L.push(x0, y0, x1, y1, w0, w1, c[0], c[1], c[2], a0, a1); }
  dot(x, y, r, c, a = 1, kind = 0) { this.D.push(x, y, r, kind, c[0] * a, c[1] * a, c[2] * a, 1); }
  draw(b, v, pr, { x = 0, y = 0, turn = 0, flip = 1, scale = 1, gain = 1, halo = 3.5, sweep = -99, tail = 6, rest = .3, thin = 1 } = {}) {
    if (!b.c) return; const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, v.buf); if (b.fresh) { gl.bufferData(gl.ARRAY_BUFFER, b.d.subarray(0, b.c * b.n), gl.DYNAMIC_DRAW); b.fresh = false; }
    const u = pr.use(); gl.uniform4f(u.at, x, y, scale, 0); gl.uniform3f(u.turn, Math.cos(turn), Math.sin(turn), flip); gl.uniform1f(u.asp, this.asp); gl.uniform1f(u.gain, gain); if (u.halo) { gl.uniform1f(u.halo, halo); gl.uniform1f(u.px, this.px); gl.uniform1f(u.sweep, sweep); gl.uniform1f(u.tail, tail); gl.uniform1f(u.rest, rest); gl.uniform1f(u.thin, thin); }
    gl.enable(gl.BLEND); gl.blendEquation(u.halo ? gl.MAX : gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(v.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, b.c);
  }
  /** Draw the lines as they are placed; they stay until `wipe`, so one drawing can appear many times. */
  lines(o) { this.draw(this.L, this.lv, this.lp, o); }
  wipe() { this.L.c = 0; this.L.fresh = true; }
  dots(o) { this.draw(this.D, this.dv, this.dp, o); this.D.c = 0; this.D.fresh = true; }
}

/** The same calls on a 2D canvas, for browsers without WebGL. */
export class Plain {
  constructor() { this.L = []; this.D = []; this.plain = true; }
  begin(x, w, h) { this.x = x; this.h = h; x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#090A10'); g.addColorStop(1, '#141230'); x.fillStyle = g; x.fillRect(0, 0, w, h); }
  back() {} done() { this.x.globalAlpha = 1; }
  seg(...a) { this.L.push(a); } dot(...a) { this.D.push(a); }
  ink(c, a) { return `rgba(${c.map(v => Math.round(Math.min(1, v) * 255)).join()},${Math.min(1, Math.max(0, a))})`; }
  put(o, x, y) { const { x: cx = 0, y: cy = 0, turn = 0, flip = 1, scale = 1 } = o, a = x * scale, b = y * flip * scale, c = Math.cos(turn), s = Math.sin(turn); return [(cx + a * c - b * s) * this.h, (cy + a * s + b * c) * this.h]; }
  lines(o = {}) { const X = this.x, { gain = 1, sweep = -99, tail = 6, rest = .3 } = o; if (gain < .12) return; X.lineCap = 'round'; for (const [x0, y0, x1, y1, w0, , c, a0 = 1] of this.L) { const [px, py] = this.put(o, x0, y0), d = sweep - Math.atan2(py - (o.y ?? 0) * this.h, px - (o.x ?? 0) * this.h) / 6.2831853, lit = sweep > -9 ? rest + Math.exp(-(d - Math.floor(d)) * tail) : 1; X.strokeStyle = this.ink(c, a0 * gain * lit); X.lineWidth = Math.max(1, w0 * 2 * this.h); X.beginPath(); X.moveTo(...this.put(o, x0, y0)); X.lineTo(...this.put(o, x1, y1)); X.stroke(); } }
  wipe() { this.L = []; }
  dots(o = {}) { const X = this.x; for (const [x, y, r, c, a = 1, kind = 0] of this.D) { const [p, q] = this.put(o, x, y); X.beginPath(); X.arc(p, q, Math.max(1, r * this.h * (kind ? .8 : .4)), 0, 7); if (kind === 2) { X.strokeStyle = this.ink(c, a); X.stroke(); } else { X.fillStyle = this.ink(c, a * .8); X.fill(); } } this.D = []; }
}
export const mixc = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
export const dim = (c, k) => c.map(v => v * k);
/** Pitch to colour: warm and low to cool and high. */
export const hue = p => { const S = [[1, .30, .22], [1, .52, .28], [.95, .85, .42], [.45, .95, .72], [.36, .66, 1], [.60, .44, 1], [.98, .52, .95]], x = Math.min(.999, Math.max(0, p)) * (S.length - 1), i = Math.floor(x); return mixc(S[i], S[i + 1], x - i); };
