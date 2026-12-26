import { program, grid, dataTex, camera, project, Dust, chordNow, NOISE } from './gl.js';
const Z0 = .5, W = 8, NEAR = 1.5, FAR = -9, N = 256;
const VS = NOISE + `
layout(location=0) in vec2 a; uniform mat4 vp; uniform sampler2D curve; uniform float t,fold,open; uniform vec4 ring[4]; out vec3 pos; out vec3 nor; out vec2 uv; out float dseam;
float seam(float x){float f=(x/${W.toFixed(1)}*.5+.5)*${N - 1}.;int i=int(clamp(f,0.,${N - 2}.));return mix(texelFetch(curve,ivec2(i,0),0).r,texelFetch(curve,ivec2(i+1,0),0).r,clamp(f-float(i),0.,1.));}
float hgt(vec2 p){
  float back=smoothstep(0.,4.5,${Z0.toFixed(1)}-p.y), A=(.16+back*.95)*fold;
  float q=p.y*.62+1.15*sin(p.x*.31+t*.11)+.35*sin(p.x*.9-t*.07);
  float h=A*(.62*sin(q*2.1+t*.16+1.3*sin(p.x*.22+p.y*.4))+.3*sin(p.x*.62+q*3.3-t*.13)+.17*sin(p.x*1.7-p.y*2.3+t*.19));
  h+=back*(vn(p*.55+t*.03)-.5)*.6*fold; h-=open*.42*back*(.5+.5*sin(p.x*.8+q*1.4));
  float d=p.y-${Z0.toFixed(1)}, w=d>0.?exp(-d*d*1.2):exp(-d*d*.34);
  float s=seam(p.x); float q2=max(d,0.);h=mix(h,s-q2*(.42+.5*q2)+q2*.42*sin(p.x*1.9+1.5*sin(p.x*.63+.8)+t*.12)+q2*q2*.18*sin(p.x*4.7-t*.09),d>0.?exp(-d*d*.25):w);
  for(int i=0;i<4;i++){float r=distance(p,ring[i].xy),k=(r-ring[i].z*6.5)/.55;h+=ring[i].w*exp(-k*k)*exp(-ring[i].z*2.6)*.42*(1.-w*.8);}
  return h;}
void main(){vec2 p=vec2(mix(-${W}.,${W}.,a.x),mix(${NEAR.toFixed(1)},${FAR.toFixed(1)},pow(a.y,1.25)));
  float h=hgt(p),e=.05,hx=hgt(p+vec2(e,0)),hz=hgt(p+vec2(0,e)); nor=normalize(vec3(h-hx,e,h-hz)); pos=vec3(p.x,h,p.y); uv=a; dseam=p.y-${Z0.toFixed(1)}; gl_Position=vp*vec4(pos,1.);}`;
const FS = NOISE + `
in vec3 pos,nor; in vec2 uv; in float dseam; out vec4 o; uniform vec3 eye,bandA,bandB; uniform float band,hats,air,t,mel,gain,threads; uniform vec2 glowX;
void main(){
  vec3 n=normalize(nor),V=normalize(eye-pos); float face=dot(n,V);
  float c0=uv.y*threads+.35*sin(pos.x*.4)*uv.y, w0=fwidth(c0), lod=clamp(log2(.17/max(w0,1e-4)),0.,3.99), k0=exp2(floor(lod)), fr=fract(lod);
  float c=c0*k0, w=w0*k0*1.1, d=.5-abs(fract(c)-.5), id=floor(c+.5), th=.10; float line=1.-smoothstep(th,th+w,d);
  float db=abs(fract(c)-.5); line=max(line,(1.-smoothstep(th*.7,th*.7+w,db))*fr); line=mix(line,.3,smoothstep(.35,.95,w));
  float c2=pos.x*22., w2=fwidth(c2)*1.1, warp=(1.-smoothstep(.05,.05+w2,abs(fract(c2)-.5)))*(1.-smoothstep(.2,.7,w2))*.16;
  vec3 T=normalize(vec3(n.y,-n.x,0.)),L=normalize(vec3(-.45,.9,.35)),L2=normalize(vec3(.7,.35,-.8)),H=normalize(L+V),H2=normalize(L2+V);
  float s1=pow(max(1.-pow(dot(T,H),2.),0.),40.)*max(dot(n,L),0.), s2=pow(max(1.-pow(dot(T,H2),2.),0.),24.)*smoothstep(-.2,.6,dot(n,L2));
  float depth=smoothstep(0.,1.,uv.y), cross=.5+.5*sin(pos.x*.33+pos.z*.5+t*.06);
  vec3 violet=vec3(.40,.30,1.), blue=vec3(.05,.30,1.), coral=vec3(1.,.32,.2);
  vec3 col=mix(violet,blue,smoothstep(.15,.85,cross*.6+depth*.5));
  float bz=mix(${FAR.toFixed(1)},${NEAR.toFixed(1)},band), bw=exp(-pow(abs(pos.z-bz)/1.7,2.))*smoothstep(0.,.08,band)*(1.-smoothstep(.85,1.,band));
  col=mix(col,mix(bandA,bandB,smoothstep(bz-2.,bz+2.,pos.z)),.22+bw*.6);
  float under=smoothstep(.34,.02,face)+smoothstep(.15,.9,dseam)*.8; col=mix(col,coral,clamp(under,0.,1.)*.85);
  float lit=.06+.30*pow(max(dot(n,L),0.),2.)+1.15*s1*n.y+.55*s2+bw*.5; lit*=mix(1.15,.45,depth);
  float taper=.55+.45*sin(pos.x*(.25+.3*h1(id+3.))+h1(id)*40.); lit*=mix(1.,.45+taper,.8);
  vec3 r=col*lit*(line*1.5+warp*.7);
  float cx=pos.x*18.; float sh=h2(vec2(id,floor(cx))); float bp=1.-abs(fract(cx)*2.-1.); float fl=step(1.-hats*.05-air*.012,fract(sh+floor(t*11.)*.137)); r+=mix(vec3(.75,.8,1.),col,.4)*fl*line*bp*bp*(.7+hats)*(.3+s2+under);
  r+=vec3(.35,.45,1.)*air*.05*line;
  vec3 cit=vec3(.80,1.,.32); float near=exp(-dseam*dseam*9.), trail=smoothstep(glowX.x-.35,glowX.x,pos.x)*(1.-smoothstep(glowX.y,glowX.y+.5,pos.x));
  r+=cit*line*near*(.10+mel*trail*1.1)+cit*exp(-dseam*dseam*1.1)*mel*trail*.16*line;
  float g=h2(floor(gl_FragCoord.xy*.5)+id); float dis=smoothstep(.62,1.,uv.y); r*=1.-smoothstep(g*.9,g*.9+.2,dis*1.05);
  float side=1.-smoothstep(6.,8.,abs(pos.x)); r*=side;
  vec3 body=vec3(.004,.005,.012)+col*.012*max(n.y,0.)*(1.-depth); o=vec4(body*(1.-dis)+r*gain,1.);}`;

export class Silk {
  constructor(gl) {
    this.gl = gl; this.pr = program(gl, VS, FS); this.mesh = grid(gl, 220, 150); this.lo = grid(gl, 130, 90); this.c = new Float32Array(N); this.tex = dataTex(gl, N, 1, this.c);
    this.dust = new Dust(gl, 4200, r => [(r() - .5) * 17, .1 + r() ** 1.5 * 4.4, 2.6 - r() * 12, r()]);
  }
  view(v) {
    const p = v.aspect < 1, s = v.sway, w = v.watch, d = p ? 7.2 : 6.1;
    return { e: [s * .5 * Math.sin(v.t * .09) , 2.75 + w * .35 + s * .16 * Math.sin(v.t * .13), d - w * .5], c: [0, p ? -.15 : .12, -1.5], fov: p ? .82 : .62 };
  }
  draw(v, H) {
    const gl = this.gl, { e, c, fov } = this.view(v), m = camera(e, c, fov, v.aspect);
    // Solve the seam so that it lands exactly under the screen-space line, whatever the camera does.
    for (let i = 0; i < N; i++) {
      const x = -W + 2 * W * i / (N - 1); let y = this.c[i];
      for (let k = 0; k < 2; k++) { const nx = project(m, x, y, Z0)[0], ny = v.curveAt(nx), a = m[1] * x + m[9] * Z0 + m[13], q = m[3] * x + m[11] * Z0 + m[15]; y = (a - ny * q) / (ny * m[7] - m[5]); }
      this.c[i] = Math.max(-3, Math.min(4, y));
    }
    this.tex.set(this.c); const u = this.pr.use(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex.t); gl.uniform1i(u.curve, 0);
    gl.uniformMatrix4fv(u.vp, false, m); gl.uniform3fv(u.eye, e); gl.uniform1f(u.t, v.t); gl.uniform1f(u.fold, .9 + v.bass.level * .3 * v.amt); gl.uniform1f(u.open, v.bass.level * (1.3 - v.bass.pitch) * v.amt);
    const r = new Float32Array(16); v.kicks.slice(0, 4).forEach((k, i) => r.set([k.x * 3, -1.2, k.age, k.s * v.amt * (v.motion === 'still' ? 0 : 1)], i * 4)); gl.uniform4fv(u.ring, r);
    gl.uniform3fv(u.bandA, v.chord.a); gl.uniform3fv(u.bandB, v.chord.b); gl.uniform1f(u.band, v.chord.p); gl.uniform1f(u.hats, v.motion === 'still' ? 0 : v.hats * v.amt); gl.uniform1f(u.air, v.air); gl.uniform1f(u.mel, v.melody.level); gl.uniform1f(u.gain, v.gain); gl.uniform1f(u.threads, v.tier > 1 ? 120 : 190);
    const wx = n => { const a = project(m, -1, 0, Z0)[0], b = project(m, 1, 0, Z0)[0]; return -1 + 2 * (n - a) / (b - a); }; gl.uniform2f(u.glowX, wx(v.melody.x0), wx(v.melody.x1));
    gl.disable(gl.CULL_FACE); (v.tier > 1 ? this.lo : this.mesh).draw();
    const ca = chordNow(v), k = v.kicks[0], push = v.motion === 'still' || !k ? 0 : Math.exp(-k.age * 4) * k.s * v.amt * .05; this.dust.draw(m, v, { focus: e[2] + 1.6, aper: .5, push, size: .010, ca, cb: [.45, .5, 1], gain: 2.6, H }); this.air = ca.map((x, i) => (x * .016 + [.004, .006, .03][i]) * v.gain);
  }
}
