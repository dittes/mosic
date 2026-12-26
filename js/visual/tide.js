import { program, grid, dataTex, camera, Dust, NOISE } from './gl.js';
const COLS = 96, ROWS = 64;
export class Tide {
  constructor(gl) {
    this.gl = gl; this.data = new Float32Array(COLS * ROWS); this.tex = dataTex(gl, COLS, ROWS, this.data); this.head = 0; this.acc = 0; this.key = '';
    this.ridge = program(gl, NOISE + `layout(location=0) in vec2 a;uniform mat4 vp;uniform sampler2D f;uniform float head,flip,shift,calm,t;out vec2 uv;out float hh,dd;
      float T(int c,int r){return texelFetch(f,ivec2(clamp(c,0,${COLS - 1}),(int(head)-r+${ROWS * 4})%${ROWS}),0).x;}
      float row(float x,int r){int i=int(floor(x));float q=x-float(i),a=1.-q;return (a*a*a*T(i-1,r)+(3.*q*q*q-6.*q*q+4.)*T(i,r)+(3.*a*a*a-6.*a*a+4.)*T(i+1,r)+q*q*q*T(i+2,r))/6.;}
      float at(vec2 p){float x=clamp(p.x,0.,1.)*${COLS - 1}.,y=clamp(p.y,0.,1.)*${ROWS - 2}.;int j=int(floor(y));float q=y-float(j);q=q*q*(3.-2.*q);return mix(row(x,j),row(x,j+1),q);}
      void main(){uv=a;float z=mix(1.6,-10.,pow(a.y,1.15)),e=smoothstep(0.,.13,a.x)*(1.-smoothstep(.87,1.,a.x));hh=at(a)*e;float x=(a.x-.5)*mix(8.5,15.,a.y);dd=(at(a+vec2(.012,0))-at(a-vec2(.012,0)))*e;
        float sw=.05*sin(x*.7+z*.9+t*.4)*calm;float y=hh*1.25*(1.-a.y*.25)+sw;if(flip>0.5){y=-y*.7-.02;x+=shift*(.2+hh*1.4)+.05*sin(z*9.+t*1.3)*calm;}gl_Position=vp*vec4(x,y,z,1);}`,
      NOISE + `in vec2 uv;in float hh,dd;out vec4 o;uniform float flip,gain,lines,t,live;uniform vec3 ca;void main(){float c=uv.y*lines,w=fwidth(c)*1.15,d=abs(fract(c)-.5),id=floor(c);float l=1.-smoothstep(.055,.055+w,d);l=mix(l,.2,smoothstep(.4,1.,w));
        vec3 teal=vec3(.10,.62,.72),deep=vec3(.12,.22,.95),pale=vec3(.88,.97,.94);vec3 col=mix(deep,teal,smoothstep(.0,.5,hh+.25*sin(id*.4)));col=mix(col,ca,.22);col=mix(col,pale,smoothstep(.35,1.05,hh));
        float lit=.16+hh*1.35+abs(dd)*1.6;lit*=mix(1.15,.16,uv.y);float front=exp(-uv.y*lines*.9);col=mix(col,vec3(.82,1.,.45),front*.75);lit+=front*.35;
        float edge=smoothstep(0.,.1,uv.x)*(1.-smoothstep(.9,1.,uv.x));vec3 body=mix(vec3(.004,.008,.018),col*.05,clamp(hh*.7,0.,1.));
        if(flip>.5){o=vec4(col*l*lit*.30*edge*gain,1);}else o=vec4((body+col*l*lit*1.25)*mix(.3,1.,edge)*gain,1);}`);
    this.water = program(gl, `layout(location=0) in vec2 a;uniform mat4 vp;out vec2 p;void main(){p=vec2((a.x-.5)*34.,mix(4.,-16.,a.y));gl_Position=vp*vec4(p.x,-.012,p.y,1);}`,
      NOISE + `in vec2 p;out vec4 o;uniform vec4 dr[8];uniform float t,gain,calm;uniform vec3 ca;void main(){vec3 c=vec3(0);for(int i=0;i<8;i++){if(dr[i].w<=0.)continue;vec2 q=(p-dr[i].xy)*vec2(1.,1.9)+1e-4;float r=length(q),a=dr[i].z,k=(r-a*2.1);float ring=exp(-k*k*26.)+.5*exp(-(k+.32)*(k+.32)*40.);float ca2=pow(max(1.-abs(sin(atan(q.y,q.x)*4.+vn(q*3.+a)*5.)),0.),5.);c+=vec3(.72,1.,.62)*dr[i].w*exp(-a*2.2)*(ring*.32+ca2*exp(-r*2.6)*.5*exp(-a*3.));}
        float g=vn(vec2(p.x*1.2,p.y*7.)+vec2(t*.12*calm,t*.5*calm));c+=ca*pow(g,7.)*.10*exp(-abs(p.y)*.12);o=vec4(c*gain,1);}`);
    this.dust = new Dust(gl, 3600, r => [(r() - .5) * 18, .05 + r() ** 1.7 * 4.6, 2.5 - r() * 13, r()]);
    this.mesh = grid(gl, 190, 230); this.lo = grid(gl, 120, 130); this.quad = grid(gl, 1, 1);
  }
  push(row) { this.head = (this.head + 1) % ROWS; this.data.set(row, this.head * COLS); }
  /** At rest the ridges are the score: one group of rows per bar, one hill per note at its pitch. */
  settle(v) {
    for (let r = 0; r < ROWS; r++) { const q = v.scoreRow((r + .5) / ROWS); for (let c = 0; c < COLS; c++) this.data[((this.head - r + ROWS * 2) % ROWS) * COLS + c] = q[c]; }
    this.tex.set(this.data);
  }
  draw(v, H) {
    const gl = this.gl;
    if (v.scoreKey !== this.key && !v.live) { this.key = v.scoreKey; this.settle(v); }
    if (v.live && v.motion !== 'still') { this.key = ''; this.acc += v.dt * (v.motion === 'full' ? 15 : 10); let n = 0; while (this.acc >= 1 && n++ < 4) { this.acc -= 1; this.push(v.ridge(COLS)); } if (n) this.tex.set(this.data); }
    const port = v.aspect < 1, e = [v.sway * .5 * Math.sin(v.t * .07), 1.95 + v.watch * .25, port ? 7.6 : 6.3], m = camera(e, [0, port ? .1 : .35, -2.4], port ? .84 : .62, v.aspect), calm = v.motion === 'still' ? 0 : Math.min(1, v.level * 5 + .15), ca = v.chord.b;
    const M = v.tier > 1 ? this.lo : this.mesh, lines = v.tier > 1 ? 34 : 54;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
    let u = this.ridge.use(); const set = f => { gl.uniformMatrix4fv(u.vp, false, m); gl.uniform1i(u.f, 0); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex.t); gl.uniform1f(u.head, this.head); gl.uniform1f(u.flip, f); gl.uniform1f(u.shift, v.balance * 2.2); gl.uniform1f(u.calm, calm); gl.uniform1f(u.t, v.t); gl.uniform1f(u.gain, v.gain); gl.uniform1f(u.lines, lines); gl.uniform3fv(u.ca, ca); };
    set(1); M.draw();
    u = this.water.use(); gl.uniformMatrix4fv(u.vp, false, m); const d = new Float32Array(32); if (v.motion !== 'still') v.drops.slice(0, 8).forEach((q, i) => d.set([(q.x - .5) * 7, 2.0 - q.z * .8, q.age, q.s], i * 4)); gl.uniform4fv(u.dr, d); gl.uniform1f(u.t, v.t); gl.uniform1f(u.gain, v.gain); gl.uniform1f(u.calm, calm); gl.uniform3fv(u.ca, ca); this.quad.draw();
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); u = this.ridge.use(); set(0); M.draw();
    this.dust.draw(m, v, { focus: e[2] + 1.8, aper: .5, size: .009, ca: [.35, .85, .9], cb: ca, gain: 2.4, H }); this.air = [.006 + ca[0] * .008, .022 + ca[1] * .01, .034 + ca[2] * .01].map(x => x * v.gain);
  }
}
export const TIDE_COLS = COLS;
