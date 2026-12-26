export function program(gl, vs, fs) {
  const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n' + s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const p = gl.createProgram(), a = mk(gl.VERTEX_SHADER, vs), b = mk(gl.FRAGMENT_SHADER, fs); gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
  gl.deleteShader(a); gl.deleteShader(b); const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
  for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name; u[nm.replace('[0]', '')] = gl.getUniformLocation(p, nm); }
  return { p, u, use() { gl.useProgram(p); return u; } };
}
export function grid(gl, nx, ny) {
  const v = new Float32Array((nx + 1) * (ny + 1) * 2), ix = new Uint32Array(nx * ny * 6); let k = 0;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { v[k++] = i / nx; v[k++] = j / ny; }
  k = 0; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; ix.set([a, b, a + 1, a + 1, b, b + 1], k); k += 6; }
  return mesh(gl, [[v, 2]], ix);
}
export function mesh(gl, attrs, ix) {
  const vao = gl.createVertexArray(), bufs = []; gl.bindVertexArray(vao);
  attrs.forEach(([d, n], i) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0); });
  const e = gl.createBuffer(); bufs.push(e); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); gl.bindVertexArray(null);
  return { vao, n: ix.length, draw() { gl.bindVertexArray(vao); gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_INT, 0); }, many(c) { gl.bindVertexArray(vao); gl.drawElementsInstanced(gl.TRIANGLES, ix.length, gl.UNSIGNED_INT, 0, c); } };
}
export function dataTex(gl, w, h, data = null) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, w, h, 0, gl.RED, gl.FLOAT, data);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return { t, set(d, y = 0, rows = h) { gl.bindTexture(gl.TEXTURE_2D, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, w, rows, gl.RED, gl.FLOAT, d); } };
}
/** Column-major view-projection for a camera at `e` looking at `c`. */
export function camera(e, c, fovy, aspect, near = .1, far = 60) {
  const sub = (a, b) => a.map((v, i) => v - b[i]), nrm = v => { const l = Math.hypot(...v); return v.map(x => x / l); }, cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = nrm(sub(e, c)), x = nrm(cr(Math.abs(z[1]) > .999 ? [0, 0, -1] : [0, 1, 0], z)), y = cr(z, x), f = 1 / Math.tan(fovy / 2), A = (far + near) / (near - far), B = 2 * far * near / (near - far);
  const v = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1], m = new Float32Array(16);
  for (let i = 0; i < 4; i++) { m[i * 4] = f / aspect * v[i * 4]; m[i * 4 + 1] = f * v[i * 4 + 1]; m[i * 4 + 2] = A * v[i * 4 + 2] + B * v[i * 4 + 3]; m[i * 4 + 3] = -v[i * 4 + 2]; }
  return m;
}
export const project = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, w]; };

export const NOISE = `
float h1(float n){return fract(sin(n)*43758.5453);} float h2(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}`;
/** Three-dimensional value noise with a smooth fall-off, -1 to 1. */
export const NOISE3 = `
float h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return 2.*mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z)-1.;}`;

export const QUAD = 'out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}';
/** A half-float colour target. `fmt` picks the channels a simulation needs. */
export function target(gl, w, h, fmt = gl.RGBA16F) {
  const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); return { t, f, w, h };
}
export const drop = (gl, x) => { if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } };
const LEVELS = 6;
/**
 * Light in high dynamic range: MSAA scene, a six-level glow pyramid (tight halo to frame-filling haze),
 * a filmic curve that lets hot colours burn toward white, slight edge dispersion on hits, and fine dither.
 */
export class Post {
  constructor(gl) {
    this.gl = gl; this.float = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float'); gl.getExtension('OES_texture_float_linear'); this.empty = gl.createVertexArray();
    this.fmt = this.float ? gl.RGBA16F : gl.RGBA8; this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0); this.mips = [];
    // First step weighs samples by brightness so single hot pixels do not flicker; broken values never enter the pyramid.
    this.first = program(gl, QUAD, 'in vec2 uv;out vec4 o;uniform sampler2D t;uniform vec2 px;void main(){vec3 c=vec3(0);float n=0.;for(int y=-1;y<=1;y+=2)for(int x=-1;x<=1;x+=2){vec3 s=texture(t,uv+vec2(x,y)*px).rgb;if(!(s.r+s.g+s.b<1e4))continue;s=clamp(s,0.,12.);float l=max(s.r,max(s.g,s.b)),w=1./(1.+l);s*=smoothstep(.12,.9,l);c+=s*w;n+=w;}o=vec4(c/max(n,1e-3),1);}');
    this.down = program(gl, QUAD, 'in vec2 uv;out vec4 o;uniform sampler2D t;uniform vec2 px;void main(){vec3 c=texture(t,uv).rgb*4.;c+=texture(t,uv+px).rgb+texture(t,uv-px).rgb+texture(t,uv+vec2(px.x,-px.y)).rgb+texture(t,uv+vec2(-px.x,px.y)).rgb;o=vec4(c/8.,1);}');
    this.up = program(gl, QUAD, 'in vec2 uv;out vec4 o;uniform sampler2D t;uniform vec2 px;uniform float k;void main(){vec4 d=vec4(px,-px);vec3 c=texture(t,uv).rgb*4.;c+=2.*(texture(t,uv+vec2(d.x,0)).rgb+texture(t,uv+vec2(d.z,0)).rgb+texture(t,uv+vec2(0,d.y)).rgb+texture(t,uv+vec2(0,d.w)).rgb);c+=texture(t,uv+d.xy).rgb+texture(t,uv+d.zw).rgb+texture(t,uv+d.xw).rgb+texture(t,uv+d.zy).rgb;o=vec4(c/16.*k,1);}');
    this.mix = program(gl, QUAD, NOISE + `in vec2 uv;out vec4 o;uniform sampler2D t,b;uniform float glow,seed,fade,split,expo;uniform vec3 air;
      vec3 ok(vec3 s){return s.r+s.g+s.b<1e4?s:vec3(0);}
      vec3 film(vec3 x){vec3 c=1.-exp(-x*1.45);float l=dot(c,vec3(.3,.45,.25));c=max(mix(vec3(l),c,1.16),0.);return mix(c,c*c*(3.-2.*c),.42);}
      void main(){vec2 q=uv-.5;float r2=dot(q,q);vec2 s=q*r2*split;vec3 c=split>0.?vec3(ok(texture(t,uv-s).rgb).r,ok(texture(t,uv).rgb).g,ok(texture(t,uv+s).rgb).b):ok(texture(t,uv).rgb);
        c=(c+texture(b,uv).rgb*glow)*expo;c+=air*(.55+.45*uv.y)*exp(-dot(q*vec2(1.1,1.5),q*vec2(1.1,1.5))*2.2);c*=1.-r2*.85;c=film(c);vec3 ink=vec3(.026,.029,.050)*(1.05-.6*uv.y);c+=ink*(1.-min(c,1.));
        float n=h2(gl_FragCoord.xy+seed)+h2(gl_FragCoord.xy*1.7+seed+9.)-1.;c+=n*.011;o=vec4(c*fade,1);}`);
  }
  size(w, h) {
    if (this.w === w && this.h === h) return; const gl = this.gl; this.free(); this.w = w; this.h = h; this.scene = target(gl, w, h, this.fmt);
    let a = w, b = h; for (let i = 0; i < LEVELS; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.mips.push(target(gl, a, b, this.fmt)); }
    this.ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms); this.rb = [this.fmt, gl.DEPTH_COMPONENT24].map((f, i) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, f, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, i ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, r); return r; });
  }
  free() { const gl = this.gl; for (const x of [this.scene, ...this.mips]) drop(gl, x); this.mips = []; if (this.ms) gl.deleteFramebuffer(this.ms); this.rb?.forEach(r => gl.deleteRenderbuffer(r)); }
  begin(r = .0025, g = .003, b = .0065) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms); gl.viewport(0, 0, this.w, this.h); gl.clearColor(r, g, b, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); }
  /** `low` skips the finest level on slow devices; `split` is edge dispersion; `air` tints the space itself. */
  end({ glow = .9, fade = 1, seed = 0, split = 0, air = [0, 0, 0], expo = 1, low = false, w = this.w, h = this.h }) {
    const gl = this.gl, M = this.mips; gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scene.f); gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(this.empty); gl.activeTexture(gl.TEXTURE0);
    const pass = (pr, src, dst, k) => { gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h); const u = pr.use(); gl.bindTexture(gl.TEXTURE_2D, src.t); gl.uniform1i(u.t, 0); gl.uniform2f(u.px, 1 / src.w, 1 / src.h); if (k != null) gl.uniform1f(u.k, k); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    if (glow > 0) {
      pass(this.first, this.scene, M[0]); for (let i = 1; i < LEVELS; i++) pass(this.down, M[i - 1], M[i]);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let i = LEVELS - 1; i > (low ? 1 : 0); i--) pass(this.up, M[i], M[i - 1], .82); gl.disable(gl.BLEND);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); const u = this.mix.use(); gl.bindTexture(gl.TEXTURE_2D, this.scene.t); gl.uniform1i(u.t, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, M[low ? 1 : 0].t); gl.uniform1i(u.b, 1);
    gl.uniform1f(u.glow, glow / 3.2); gl.uniform1f(u.seed, seed); gl.uniform1f(u.fade, fade); gl.uniform1f(u.split, split); gl.uniform1f(u.expo, expo); gl.uniform3fv(u.air, air); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0);
  }
}

/**
 * Floating motes with depth of field, after the particle shell around HitStudio's Orb: near and far ones open into
 * soft discs, those in focus stay sharp points. Each keeps its light as it grows, so blur never adds brightness.
 */
export class Dust {
  constructor(gl, n, make) {
    this.gl = gl; this.n = n; const d = new Float32Array(n * 4); let s = 7; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 0) / 4294967296; };
    for (let i = 0; i < n; i++) d.set(make(r, i), i * 4); this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
    this.pr = program(gl, NOISE + `layout(location=0) in vec4 a;uniform mat4 vp;uniform float t,H,focus,aper,push,hats,size;uniform vec3 ca,cb;out vec3 col;out float soft;
      void main(){float r=h1(a.w*91.7),q=h1(a.w*37.1);vec3 p=a.xyz+vec3(sin(t*.11+r*40.),sin(t*.09+q*40.),cos(t*.1+r*17.))*.35;p*=1.+push*exp(-dot(p,p)*.05);gl_Position=vp*vec4(p,1);float w=max(gl_Position.w,.05),c=abs(w-focus)/w*aper,px=H*size*(.35+r*r*1.1)/w,disc=px+c*H*.05;
        gl_PointSize=clamp(disc,1.,H*.09);float e=pow(px/gl_PointSize,1.25);soft=smoothstep(.5,3.,gl_PointSize/max(px,.5));float tw=.6+.4*sin(t*(.5+q*1.4)+r*50.)+hats*step(.8,q)*2.5;col=mix(ca,cb,q)*tw*max(e,.03)*smoothstep(.1,1.4,w)*exp(-w*.05);}`,
      `in vec3 col;in float soft;out vec4 o;uniform float gain;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;float a=mix(exp(-d*d*5.),(1.-smoothstep(.82,1.,d))*(.65+.5*smoothstep(.4,.9,d)),soft);o=vec4(col*a*gain,1);}`);
  }
  draw(m, v, { focus, aper = 1, push = 0, size = .006, ca, cb, gain = 1, H }) {
    const gl = this.gl, u = this.pr.use(); gl.uniformMatrix4fv(u.vp, false, m); gl.uniform1f(u.t, v.t); gl.uniform1f(u.H, H); gl.uniform1f(u.focus, focus); gl.uniform1f(u.aper, aper); gl.uniform1f(u.push, push); gl.uniform1f(u.hats, v.motion === 'still' ? 0 : v.hats * v.amt); gl.uniform1f(u.size, size); gl.uniform3fv(u.ca, ca); gl.uniform3fv(u.cb, cb); gl.uniform1f(u.gain, gain * v.gain);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.bindVertexArray(this.vao); gl.drawArrays(gl.POINTS, 0, v.tier > 1 ? this.n >> 1 : this.n); gl.depthMask(true); gl.disable(gl.BLEND);
  }
}
export const chordNow = v => v.chord.a.map((x, i) => x + (v.chord.b[i] - x) * v.chord.p);
