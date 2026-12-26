import { program, grid, camera, Dust, chordNow, NOISE } from './gl.js';

/** Folds, scale and phase of the standing wave for each chord degree: related chords share a symmetry. */
const FIGURES = [[6, 5.2, 0], [5, 5.8, .35], [8, 5.0, .2], [6, 6.4, .5], [5, 4.9, .1], [7, 5.4, .3], [8, 6.1, .55]];
const N = 130000;
const FIELD = `uniform vec3 fa,fb;uniform float mixf,pitch,t;
  vec3 wave(vec2 p,vec3 f){p*=1.12;vec3 s=vec3(0);for(int k=0;k<8;k++){if(float(k)>=f.x)break;float a=6.2831853*float(k)/f.x+.1;vec2 d=vec2(cos(a),sin(a));float q=dot(p,d)*f.y+f.z*3.;s+=vec3(cos(q),-sin(q)*d*f.y);}return s/f.x*2.*vec3(1,1.12,1.12);}
  vec3 field(vec2 p){vec3 a=mix(wave(p,fa),wave(p,fb),mixf);float r=length(p)+1e-3,k=3.4+pitch*3.4,q=r*k;a+=.55*vec3(cos(q),-sin(q)*k*p/r);return a;}`;
/** Sand on a sounding plate. Each chord has a figure; the melody tightens or opens it; the kick throws the grains. */
export class Resonance {
  constructor(gl) {
    this.gl = gl; this.quad = grid(gl, 1, 1); this.none = gl.createVertexArray(); this.pitch = .4;
    this.sand = program(gl, NOISE + FIELD + `uniform mat4 vp;uniform float H,focus,hop,hats,mel;uniform vec4 kk[4];uniform vec3 ca,cc;uniform vec4 nt[8];out vec3 col;out float soft;
      void main(){float i=float(gl_VertexID);vec2 h=vec2(fract(i*.7548776662+.13),fract(i*.5698402910+.37));float r1=h1(i*.0137+3.),r2=h1(i*.0211+7.);vec2 p=(h-.5)*vec2(13.,13.);vec2 s=p;
        for(int k=0;k<7;k++){vec3 f=field(p);p-=f.x*f.yz/(dot(f.yz,f.yz)+2.4)*.95;}
        vec3 f=field(p);float on=exp(-f.x*f.x*9.);p+=(vec2(r1,r2)-.5)*(.05+.10*r1*r2);float lift=0.;
        for(int k=0;k<4;k++){float d=length(p)-kk[k].x*9.;float w=exp(-d*d*1.8)*kk[k].y;lift+=w*(.25+r1*r1*1.5);p=mix(p,s,w*.10*r2);}
        lift+=hop*r1*r1*r1*.12;float lit=0.;for(int k=0;k<8;k++){vec2 d=p-nt[k].xy;float q=length(d)-nt[k].z*3.4;lit+=nt[k].w*(exp(-dot(d,d)*1.1)*.9+exp(-q*q*7.));}
        gl_Position=vp*vec4(p.x,lift+.01,p.y,1);float w=max(gl_Position.w,.1),px=H*.0040*(.55+r2*.9)/w*3.,c=abs(w-focus)/w*H*.012;gl_PointSize=clamp(px+c,1.,H*.05);float e=px*px/(gl_PointSize*gl_PointSize);soft=smoothstep(1.2,3.,gl_PointSize/max(px,.5));
        float glint=pow(h1(i*.031),18.),far=exp(-dot(p,p)*.024);vec3 base=mix(mix(cc,ca,smoothstep(.4,4.2,length(p)+r1*.8)),vec3(1.,.92,.82),.10+.45*r1*r1);col=base*(.10+.95*on+glint*3.)*far*max(e,.02);col+=mix(cc,vec3(1.,.95,.85),.4)*lit*(.7+r1)*max(e,.02)*1.25;col+=base*lift*.7*max(e,.02);col*=1.+hats*step(.9,r2)*3.;}`,
      `in vec3 col;in float soft;out vec4 o;uniform float gain;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;o=vec4(col*mix(exp(-d*d*2.2),1.-smoothstep(.7,1.,d),soft)*gain*1.7,1);}`);
    this.plate = program(gl, `layout(location=0) in vec2 a;uniform mat4 vp;out vec2 p;void main(){p=(a-.5)*34.;gl_Position=vp*vec4(p.x,0,p.y,1);}`,
      NOISE + FIELD + `in vec2 p;out vec4 o;uniform vec3 eye,ca,cb;uniform float gain,bass;uniform vec4 nt[8];uniform vec4 kk[4];void main(){vec3 f=field(p);float r=dot(p,p),amp=.05+.09*bass;vec3 n=normalize(vec3(-f.y*amp,1.,-f.z*amp)),V=normalize(eye-vec3(p.x,0,p.y)),R=reflect(-V,n);
        float sky=pow(max(1.-abs(R.y-.42)*1.6,0.),3.),side=smoothstep(-.8,.9,R.x);vec3 c=mix(cb,ca,side)*sky*(.17+.14*bass)*exp(-r*.014);c+=ca*exp(-r*.09)*(.06+.20*bass)*(.25+.75*smoothstep(0.,1.6,abs(f.x)));float q=0.;for(int k=0;k<8;k++){vec2 d=p-nt[k].xy;q+=nt[k].w*exp(-dot(d,d)*.5);}c+=ca*q*.22;for(int k=0;k<4;k++){float d=sqrt(r)-kk[k].x*9.;c+=ca*exp(-d*d*3.)*kk[k].y*.12;}o=vec4(c*gain,1);}`);
    this.dust = new Dust(gl, 1600, r => [(r() - .5) * 12, .2 + r() * 3.4, (r() - .5) * 11, r()]);
  }
  draw(v, H) {
    const gl = this.gl, still = v.motion === 'still', port = v.aspect < 1, a0 = v.t * .03 * v.sway + .3, tilt = v.watch * .5, R = port ? 8.4 : 6.6, y = 3.7 + tilt * 1.6 + .25 * v.sway * Math.sin(v.t * .09), e = [Math.sin(a0) * R, y, Math.cos(a0) * R], m = camera(e, [0, 0, 0], port ? .8 : .64, v.aspect), focus = Math.hypot(R, y) - .4;
    const goal = still ? .4 : v.pitch; this.pitch += (goal - this.pitch) * (still ? 1 : 1 - Math.exp(-v.dt * 1.4)); const ca = chordNow(v), cb = [ca[2] * .3, ca[0] * .2 + .08, .7], cc = [1, .52, .34], K = new Float32Array(16), T = new Float32Array(32), s = v.chord.p, ease = s * s * s * (s * (s * 6 - 15) + 10);
    if (!still) v.kicks.slice(0, 4).forEach((k, i) => K.set([k.age * .62, k.s * v.amt * Math.exp(-k.age * 2.3) * (1 - Math.exp(-k.age * 30)), 0, 0], i * 4));
    const spot = (i, ph, y, age, k) => { const th = ph * 6.2832 - a0, r = 1.1 + y * 2.3; T.set([Math.sin(th) * r, -Math.cos(th) * r, age, k], i * 4); };
    if (v.playing && !still) v.drops.slice(0, 8).forEach((q, i) => spot(i, q.ph ?? q.z, q.x, q.age, q.s * v.amt * Math.exp(-q.age * 2))); else v.mel.slice(0, 8).forEach((q, i) => spot(i, q.ph, q.y, .0, .28));
    const set = u => { gl.uniformMatrix4fv(u.vp, false, m); gl.uniform3fv(u.fa, FIGURES[v.degree?.[0] ?? 0]); gl.uniform3fv(u.fb, FIGURES[v.degree?.[1] ?? 0]); gl.uniform1f(u.mixf, ease); gl.uniform1f(u.pitch, this.pitch); gl.uniform1f(u.t, v.t); gl.uniform4fv(u.nt, T); gl.uniform4fv(u.kk, K); gl.uniform3fv(u.ca, ca); gl.uniform1f(u.gain, v.gain); };
    let u = this.plate.use(); set(u); gl.uniform3fv(u.eye, e); gl.uniform3fv(u.cb, cb); gl.uniform1f(u.bass, still ? .3 : v.bass.level * (.5 + v.amt * .5)); this.quad.draw();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); u = this.sand.use(); set(u); gl.uniform1f(u.H, H); gl.uniform1f(u.focus, focus); gl.uniform1f(u.hop, still ? 0 : v.bass.level * v.amt); gl.uniform1f(u.hats, still ? 0 : v.hats * v.amt); gl.uniform3fv(u.cc, cc); gl.bindVertexArray(this.none); gl.drawArrays(gl.POINTS, 0, v.tier > 2 ? N / 4 : v.tier > 0 ? N / 2 : N); gl.depthMask(true); gl.disable(gl.BLEND);
    this.dust.draw(m, v, { focus, aper: 1.1, size: .009, ca, cb: cc, gain: 1.6, H }); this.air = ca.map((x, i) => (x * .02 + cb[i] * .03) * v.gain);
  }
}
