import { program, mesh, grid, camera, Dust, chordNow, NOISE } from './gl.js';
export const RADII = [1.05, 1.6, 2.15, 2.7];
const COL = { kick: [1, .42, .30], snare: [.95, .92, .84], hat: [.52, .44, 1], perc: [.25, .55, 1] };
const LIGHT = `vec3 L1=normalize(vec3(-.5,.85,.4)),L2=normalize(vec3(.8,.25,-.6));`;
export class Orrery {
  constructor(gl) {
    this.gl = gl;
    this.track = program(gl, `layout(location=0) in vec2 a;uniform mat4 vp;uniform float R,rip,ang;out vec3 p,n,tg;out float an;const float PI=3.14159265;
      void main(){float th=a.x*2.*PI,ph=a.y*2.*PI;vec2 c=vec2(cos(ph)*.075,sin(ph)*.022);c.x=sign(c.x)*pow(abs(c.x)/.075,.35)*.075;float r=R+c.x;vec3 rd=vec3(sin(th),0,-cos(th));p=rd*r+vec3(0,c.y-.02,0);n=normalize(rd*cos(ph)*.25+vec3(0,sin(ph),0));tg=vec3(cos(th),0,sin(th));an=th;gl_Position=vp*vec4(p,1);}`,
      NOISE + `in vec3 p,n,tg;in float an;out vec4 o;uniform vec3 eye,tint;uniform float ang,gain,hot,R;void main(){${LIGHT}vec3 V=normalize(eye-p),N=normalize(n),T=normalize(tg);float br=vn(vec2(length(p.xz)*140.,an*1.2))*.5+vn(vec2(length(p.xz)*420.,an*3.))*.5;
      float s=pow(max(1.-pow(dot(T,normalize(L1+V)),2.),0.),26.)*1.0+pow(max(1.-pow(dot(T,normalize(L2+V)),2.),0.),14.)*.35;float d=mod(ang-an,6.2831853);float sweep=exp(-d*2.4);
      vec3 c=vec3(.10,.11,.16)*(.6+.8*br)+vec3(.7,.75,1.)*s*(.35+.65*br)*1.1*max(N.y,.1);c+=tint*(sweep*.6+hot*.25+.07)*(.5+.5*br);o=vec4(c*gain,1);}`);
    this.ball = program(gl, `layout(location=0) in vec3 a;layout(location=1) in vec2 z;uniform mat4 vp;uniform vec4 b[96];uniform vec4 k[96];out vec3 p,n;flat out vec4 kk;void main(){vec4 q=b[gl_InstanceID];kk=k[gl_InstanceID];n=a;p=q.xyz+a*q.w*vec3(1.,kk.w>1.5?1.:.82,1.);gl_Position=vp*vec4(p,1);}`,
      `in vec3 p,n;flat in vec4 kk;out vec4 o;uniform vec3 eye;uniform float gain;void main(){${LIGHT}vec3 N=normalize(n),V=normalize(eye-p);float hot=fract(kk.w)*1.02,glass=step(1.5,kk.w);float wrap=max((dot(N,L1)+.35)/1.35,0.),sp=pow(max(dot(N,normalize(L1+V)),0.),90.),fr=pow(max(1.-max(dot(N,V),0.),0.),3.);
      vec3 c=kk.rgb*(.09+1.05*wrap*wrap)+vec3(.35,.4,.8)*max(dot(N,L2),0.)*.12+vec3(1)*sp*.9+fr*mix(vec3(.2,.22,.5),kk.rgb,.4)*.5;vec3 gl=kk.rgb*(.10+.7*fr)+vec3(1)*sp*1.4+kk.rgb*pow(max(dot(-N,L1),0.),2.)*.6;c=mix(c,gl,glass);c+=kk.rgb*hot*2.2;o=vec4(c*gain,1);}`);
    this.floor = program(gl, `layout(location=0) in vec2 a;uniform mat4 vp;out vec3 p;void main(){p=vec3((a.x-.5)*24.,-.32,(a.y-.5)*24.);gl_Position=vp*vec4(p,1);}`,
      NOISE + `in vec3 p;out vec4 o;uniform float ang,gain,bass,pulse;uniform vec3 ca;void main(){float r=length(p.xz),an=atan(p.x,-p.z);float d=mod(ang-an,6.2831853);vec3 c=vec3(.006,.008,.02)*exp(-r*.12);c+=ca*exp(-pow(r*.34,2.))*(.10+.16*bass);c+=vec3(.12,.16,.5)*exp(-d*1.6)*exp(-r*.3)*.42;float tk=abs(fract(an/6.2831853*16.+.5)-.5)/16.*6.2831853*r;float major=step(abs(fract(an/6.2831853*4.+.5)-.5),.06);c+=vec3(.5,.55,.9)*(1.-smoothstep(.008,.022,tk))*(.05+.12*major)*smoothstep(.8,1.,r)*(1.-smoothstep(3.,3.2,r));c+=vec3(.6,.65,1.)*(1.-smoothstep(.01,.03,abs(r-3.3)))*.10;float w=(r-pulse*7.)/.35;c+=vec3(1.,.4,.28)*exp(-w*w)*exp(-pulse*4.)*.28*step(pulse,2.);for(int i=0;i<4;i++){float R=1.05+.55*float(i);c*=1.-.45*exp(-pow(abs(r-R)/.1,2.));}o=vec4(c*gain*(1.-smoothstep(6.,11.,r)),1);}`);
    this.arm = program(gl, `layout(location=0) in vec2 a;uniform mat4 vp;uniform float ang,len;out vec2 q;void main(){q=a;float r=a.x*len,w=(a.y-.5)*mix(.05,.13,a.x);vec3 f=vec3(sin(ang),0,-cos(ang)),s=vec3(cos(ang),0,sin(ang));gl_Position=vp*vec4(f*r+s*w+vec3(0,.16,0),1);}`,
      `in vec2 q;out vec4 o;uniform float gain;void main(){float e=1.-abs(q.y-.5)*2.;float i=pow(e,2.5);o=vec4(vec3(.75,.85,1.)*i*(.25+1.1*q.x)*gain,i);}`);
    this.dust = new Dust(gl, 5200, r => { const a = r() * 6.2832, R = 1 + r() ** .7 * 7; return [Math.sin(a) * R, -.2 + r() ** 1.8 * 3.6, Math.cos(a) * R, r()]; });
    this.torus = grid(gl, 160, 14); this.quad = grid(gl, 1, 1);
    const v = [], ix = [], A = 26, B = 16; for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) { const p = Math.PI * j / B, t = 2 * Math.PI * i / A; v.push(Math.sin(p) * Math.cos(t), Math.cos(p), Math.sin(p) * Math.sin(t)); }
    for (let j = 0; j < B; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i, b = a + A + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
    this.sphere = mesh(gl, [[new Float32Array(v), 3], [new Float32Array(v.length / 3 * 2), 2]], new Uint32Array(ix));
  }
  draw(v, H) {
    const gl = this.gl, w = v.obl, port = v.aspect < 1, D = (port ? 1.16 / Math.max(.45, v.aspect) : 1) * (1.02 - v.watch * .14), a0 = v.t * .035 * v.sway;
    const e = [Math.sin(a0) * 6.2 * w * D, (10.4 - w * 6.9) * D, .01 + Math.cos(a0) * 7.4 * w * D], c = [0, -.1, port ? .5 * w : .25 * w], m = camera(e, c, .66, v.aspect), ang = v.barPhase * Math.PI * 2;
    let u = this.floor.use(); gl.uniformMatrix4fv(u.vp, false, m); gl.uniform1f(u.ang, ang); gl.uniform1f(u.gain, v.gain); gl.uniform1f(u.bass, v.bass.level); gl.uniform1f(u.pulse, v.motion === 'still' ? 9 : v.kicks[0]?.age ?? 9); gl.uniform3fv(u.ca, v.chord.p < 1 ? v.chord.b.map((x, i) => v.chord.a[i] + (x - v.chord.a[i]) * v.chord.p) : v.chord.b); this.quad.draw();
    const ids = ['kick', 'snare', 'hat', 'perc'];
    u = this.track.use(); gl.uniformMatrix4fv(u.vp, false, m); gl.uniform3fv(u.eye, e); gl.uniform1f(u.ang, ang); gl.uniform1f(u.gain, v.gain);
    ids.forEach((id, i) => { gl.uniform1f(u.R, RADII[i]); gl.uniform3fv(u.tint, COL[id]); gl.uniform1f(u.hot, v.hits[id] < 9 ? Math.exp(-v.hits[id] * 5) : 0); this.torus.draw(); });
    const B = new Float32Array(96 * 4), K = new Float32Array(96 * 4); let n = 0;
    const put = (x, y, z, r, col, hot, glass = 0) => { if (n >= 96) return; B.set([x, y, z, r], n * 4); K.set([...col, glass * 2 + Math.min(.97, hot)], n * 4); n++; };
    put(0, .06, 0, .3 + v.bass.level * .06 * v.amt, [.13, .14, .22], v.bass.level * .12);
    for (const h of v.drums) {
      const i = ids.indexOf(h.d), R = RADII[i], th = h.ph * Math.PI * 2, age = ((v.barPhase - h.ph + 1) % 1) * 4, hot = v.playing && age < 1.2 ? Math.exp(-age * 5) : 0;
      let y = .07; if (v.motion !== 'still' && v.playing) { y += hot * .26 * v.amt; for (const o of v.drums) if (o !== h && o.d === h.d) { const g = ((v.barPhase - o.ph + 1) % 1) * 4, q = Math.abs(((h.ph - o.ph + 1.5) % 1) - .5) * 16; if (g < 1 && q < 4) y += .07 * v.amt * Math.exp(-g * 4) * Math.sin(Math.max(0, g * 14 - q * 1.2)) * Math.exp(-q * .5); } }
      put(Math.sin(th) * R, y, -Math.cos(th) * R, .075 + h.v * .075, COL[h.d], hot);
    }
    for (const q of v.mel) { const th = q.ph * Math.PI * 2, R = 3.3; put(Math.sin(th) * R, .14 + q.y * .8, -Math.cos(th) * R, .1, [.78, .98, .36], q.on ? .75 : .06, 1); }
    u = this.ball.use(); gl.uniformMatrix4fv(u.vp, false, m); gl.uniform3fv(u.eye, e); gl.uniform1f(u.gain, v.gain); gl.uniform4fv(u.b, B); gl.uniform4fv(u.k, K); this.sphere.many(n);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); u = this.arm.use(); gl.uniformMatrix4fv(u.vp, false, m); gl.uniform1f(u.ang, ang); gl.uniform1f(u.len, 3.05); gl.uniform1f(u.gain, v.gain * (v.playing ? 1 : .55)); this.quad.draw(); gl.depthMask(true); gl.disable(gl.BLEND);
    const ca = chordNow(v), k = v.kicks[0]; this.dust.draw(m, v, { focus: Math.hypot(...e) - .3, aper: .55, push: v.motion === 'still' || !k ? 0 : Math.exp(-k.age * 4) * k.s * v.amt * .07, size: .009, ca, cb: [.5, .55, 1], gain: 2.4, H }); this.air = ca.map((x, i) => (x * .02 + [.004, .006, .026][i]) * v.gain);
  }
}
