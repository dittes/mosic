import { program, grid, camera, Dust, chordNow, NOISE3 } from './gl.js';

const LIFE = 2.2;
/** A glowing body in a cloud of motes. Every melody note pushes a swell out of it; the kick sends a shell through the cloud. */
export class Halo {
  constructor(gl) {
    this.gl = gl; this.hi = grid(gl, 220, 130); this.lo = grid(gl, 120, 72);
    this.body = program(gl, NOISE3 + `
      layout(location=0) in vec2 a;uniform mat4 vp;uniform float t,bass,kick,wind,air;uniform vec4 swell[8];out vec3 p,n;out float h,dir;
      float disp(vec3 q){float d=n3(q*1.35+vec3(0,t*.16,0))*.24+n3(q*2.9-vec3(t*.21,0,t*.07))*.085*(1.+air)+n3(q*6.+t*.12)*.018;d+=bass*(.09+.10*n3(q*1.1-t*.1))+kick*.08-wind*.05;
        for(int i=0;i<8;i++){float c=dot(q,swell[i].xyz),g=acos(clamp(c,-1.,1.));d+=swell[i].w*(exp(-g*g*7.)+.28*sin(g*14.-swell[i].w*9.)*exp(-g*1.9));}return d;}
      vec3 at(vec2 u){float th=u.x*6.2831853,ph=(u.y*.998+.001)*3.14159265;return vec3(sin(ph)*cos(th),cos(ph),sin(ph)*sin(th));}
      void main(){vec3 q=at(a);h=disp(q);vec3 u=normalize(abs(q.y)<.9?cross(q,vec3(0,1,0)):cross(q,vec3(1,0,0))),w=cross(q,u);float e=.018;vec3 qa=normalize(q+u*e),qb=normalize(q+w*e);p=q*(1.+h);vec3 pa=qa*(1.+disp(qa)),pb=qb*(1.+disp(qb));n=normalize(cross(pb-p,pa-p));if(dot(n,q)<0.)n=-n;dir=q.y;gl_Position=vp*vec4(p,1);}`,
      NOISE3 + `in vec3 p,n;in float h,dir;out vec4 o;uniform vec3 eye,ca,cb,cc;uniform float t,gain,bass,mel,kick;
      void main(){vec3 N=normalize(n),V=normalize(eye-p);float nv=max(dot(N,V),0.),f=pow(1.-nv,2.6);vec3 L=normalize(vec3(-.5,.8,.35)),L2=normalize(vec3(.75,-.35,-.5));
        float core=pow(nv,2.2),veins=pow(1.-abs(n3(p*3.2+vec3(0,-t*.22,t*.1))),7.),veil=.5+.5*n3(p*1.7-t*.08);
        vec3 inner=mix(cb,ca,smoothstep(-.7,.8,dir+.4*veil))*(.012+.05*core*(.4+bass*1.6))+ca*veins*(.05+.30*bass+.12*mel)*(.2+core);
        vec3 film=.5+.5*cos(6.2831853*(vec3(0.,.33,.62)+nv*1.15+h*1.7+t*.02));vec3 rim=mix(cb,cc,smoothstep(-.4,.9,N.y+.3*veil))*f*(1.7+kick*1.3+bass*.5);rim+=film*mix(ca,cc,.5)*pow(1.-nv,2.)*.42;
        float s=pow(max(dot(N,normalize(L+V)),0.),46.),s2=pow(max(dot(N,normalize(L2+V)),0.),18.);vec3 c=inner+rim+vec3(1.,.95,.9)*s*.5+cc*s2*.16;c+=mix(cc,vec3(1.,.9,.78),.5)*smoothstep(.30,.75,h)*(.05+.55*mel)*(.4+core);o=vec4(c*gain,1);}`);
    // A shell that thins with distance, plus a flattened belt: the eye reads the body's size against it.
    this.dust = new Dust(gl, 22000, r => { const belt = r() < .55, R = 1.5 + r() ** 1.7 * (belt ? 5.5 : 7), th = r() * 6.2832, z = belt ? (r() - .5) * .34 * (r() + .4) : r() * 2 - 1, s = Math.sqrt(1 - z * z); const x = Math.cos(th) * s * R, y = z * R, w = Math.sin(th) * s * R, k = .42; return [x, y * Math.cos(k) - w * Math.sin(k), y * Math.sin(k) + w * Math.cos(k), r()]; });
  }
  draw(v, H) {
    const gl = this.gl, still = v.motion === 'still', port = v.aspect < 1, a0 = v.t * .05 * v.sway + .4, d = (port ? 6.2 : 4.5) - v.watch * .5, up = .55 + .3 * v.sway * Math.sin(v.t * .07);
    const e = [Math.sin(a0) * d, up, Math.cos(a0) * d], m = camera(e, [0, port ? -.05 : v.watch * .1 - .12, 0], port ? .74 : .62, v.aspect), ca = chordNow(v), cb = [ca[2] * .35 + .08, ca[0] * .18 + .06, .55 + ca[1] * .45], cc = [1, .5 + ca[1] * .2, .42 + ca[2] * .25];
    const kick = still ? 0 : v.kicks[0] ? Math.exp(-v.kicks[0].age * 4.5) * v.kicks[0].s * v.amt : 0, sw = new Float32Array(32);
    const put = (i, x, z, k) => { const th = a0 * -1 + 1.571 + (x - .5) * 2.6, y = (z - .4) * 1.5, r = Math.sqrt(Math.max(.05, 1 - y * y * .5)); const q = [Math.cos(th) * r, y * .7, Math.sin(th) * r], l = Math.hypot(...q); sw.set([q[0] / l, q[1] / l, q[2] / l, k], i * 4); };
    if (v.playing && !still) v.drops.slice(0, 8).forEach((q, i) => put(i, q.u ?? q.x, q.x, .5 * q.s * v.amt * (1 - Math.exp(-q.age * 26)) * Math.exp(-q.age * 2.6) * (q.age < LIFE ? 1 : 0)));
    else v.mel.slice(0, 8).forEach((q, i) => put(i, q.ph, q.y, .2));
    let u = this.body.use(); gl.uniformMatrix4fv(u.vp, false, m); gl.uniform3fv(u.eye, e); gl.uniform1f(u.t, v.t); gl.uniform1f(u.bass, still ? .3 : v.bass.level * (.5 + v.amt * .6)); gl.uniform1f(u.kick, kick); gl.uniform1f(u.wind, still ? 0 : v.wind * v.amt); gl.uniform1f(u.air, still ? .3 : v.air); gl.uniform1f(u.mel, still ? .3 : Math.min(1, v.melody.level)); gl.uniform1f(u.gain, v.gain); gl.uniform4fv(u.swell, sw); gl.uniform3fv(u.ca, ca); gl.uniform3fv(u.cb, cb); gl.uniform3fv(u.cc, cc); (v.tier > 1 ? this.lo : this.hi).draw();
    this.dust.draw(m, v, { focus: d - .2, aper: 1.25, push: kick * .35 - (still ? 0 : v.wind * v.amt * .05), size: .011, ca, cb: ca[0] > ca[2] ? [.34, .42, 1] : cc, gain: 2.6, H });
    this.air = ca.map((x, i) => (x * .03 + cb[i] * .035) * v.gain * (1 + v.bass.level * .5));
  }
}
