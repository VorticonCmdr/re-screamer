// Minimal WebGL2 renderer for Screamer 3DX geometry: textured tris/quads, alpha test, orbit/fly camera.
(function () {
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// ---- texture sets -------------------------------------------------------------------------
// SCR 'tex:KEY' = {pal: base64 768 RGB, tex: [{t,w,h,c,f:[base64 indexed pixels...]}]}
function decodeTexSet(raw, overrides) {   // overrides: {slot: entry} replacing some slots (low-detail variant)
  if (overrides) { if (!overrides._dec) overrides._dec = decodeTexSet({ pal: raw.pal, tex: raw.tex.map((t, i) => overrides[i] || t) }); return overrides._dec; }
  if (raw._dec) return raw._dec;
  const pal = b64(raw.pal);
  const tex = raw.tex.map(t => ({ type: t.t, w: t.w, h: t.h, c: t.c, seq: t.q, frames: t.f.map(f => {
    const src = b64(f), out = new Uint8ClampedArray(t.w * t.h * 4);
    for (let i = 0; i < src.length; i++) { const p = src[i] * 3; out[i*4] = pal[p]; out[i*4+1] = pal[p+1]; out[i*4+2] = pal[p+2]; out[i*4+3] = src[i] ? 255 : 0; }
    return out;
  }) }));
  return raw._dec = { pal, tex };
}

// ---- matrices -----------------------------------------------------------------------------
function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]; }
function lookAt(e, c, u) {
  let z = norm(sub(e, c)), x = norm(cross(u, z)), y = cross(z, x);
  return [x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -dot(x,e),-dot(y,e),-dot(z,e),1];
}
function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3]; return o; }
const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]], dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };

// ---- mesh builder -------------------------------------------------------------------------
// Collects faces of 3DX objects into per-texture batches. Vertex = x,y,z,u,v,shade
class MeshBuilder {
  constructor(texset) { this.ts = texset; this.b = new Map(); this.min = [1e9,1e9,1e9]; this.max = [-1e9,-1e9,-1e9]; this.faces = 0; }
  add(obj, ox = 0, oy = 0, oz = 0, ang = 0) {   // ang: the placement's rotation about the vertical axis (radians)
    const anim = obj.anim ? { m: obj.anim, off: [ox, oy, oz], ang } : null, q = obj.pos && !anim ? obj.pos : [0, 0, 0];   // part position from its transform block
    const ca = Math.cos(ang), sa = Math.sin(ang), px = ox, py = oy, pz = oz;
    if (anim) { this.animId = (this.animId || 0) + 1; (this.anims || (this.anims = [])).push(anim); ox = oy = oz = 0; }   // moving part: kept in its own batch, placed by a matrix per frame
    const A0 = anim && anim.m[0], v = obj.v, uv = obj.uv, N = obj.n, L = [0.35, 0.8, 0.48];
    const at = i => { const x = v[i*3] + q[0], y = v[i*3+1] + q[1], z = v[i*3+2] + q[2]; return anim ? [x, y, z] : [x*ca - z*sa + px, y + py, z*ca + x*sa + pz]; };   // local -> world: turn by the angle, then move
    for (const f of obj.f) {
      const ti = f[0], t = this.ts.tex[ti], textured = t && t.frames.length > 0, key = (textured ? ti : 'c' + f[1]) + (anim ? '|' + (this.animId - 1) : '');
      let arr = this.b.get(key); if (!arr) this.b.set(key, arr = []);
      const idx = f.slice(3), P = idx.map(at);
      const n = norm(cross(sub(P[1], P[0]), sub(P[2], P[0]))), sh = 0.62 + 0.38 * Math.abs(dot(n, L));
      const tri = idx.length === 4 ? [0,1,2, 0,2,3] : [0,1,2];
      for (const k of tri) {
        const p = P[k], i = idx[k];
        arr.push(p[0], p[1], p[2], textured ? uv[i*2] / 256 : 0, textured ? uv[i*2+1] / 256 : 0, sh, N ? (anim ? N[i*3] : N[i*3]*ca - N[i*3+2]*sa) : 0, N ? N[i*3+1] : 0, N ? (anim ? N[i*3+2] : N[i*3+2]*ca + N[i*3]*sa) : 0);   // UVs are 0..255 across the whole texture, whatever its size
        const w = A0 ? [0, 1, 2].map(a => (p[0]*A0[a] + p[1]*A0[3+a] + p[2]*A0[6+a]) / 16383 + A0[9+a] + anim.off[a]) : p;
        for (let a = 0; a < 3; a++) { if (w[a] < this.min[a]) this.min[a] = w[a]; if (w[a] > this.max[a]) this.max[a] = w[a]; }
      }
      this.faces++;
    }
  }
}

// ---- scene --------------------------------------------------------------------------------
class Scene {
  constructor(canvas, hud) {
    this.cv = canvas; this.hud = hud;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: true });
    if (!gl) { hud.textContent = 'WebGL2 is not available in this browser.'; return; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); return p; };
    this.pMesh = prog(`#version 300 es
      in vec3 aPos; in vec2 aUv; in float aSh; in vec3 aNrm; uniform mat4 uMVP, uView, uModel; uniform float uEnv; out vec2 vUv; out float vSh;
      void main(){ vec4 w = uModel*vec4(aPos,1.0); vUv=aUv; vSh=aSh;
        if (uEnv > 0.5) { vec3 v = normalize((uView*w).xyz), n = mat3(uView)*mat3(uModel)*aNrm, r = 2.0*dot(n,v)*n - v; vUv = (r.xz*127.0 + 127.0)/256.0; vSh = 1.0; }  // same formula as the game (0xC24E0)
        gl_Position=uMVP*w; }`, `#version 300 es
      precision mediump float; in vec2 vUv; in float vSh; uniform sampler2D uTex; uniform vec4 uCol; uniform float uShade; uniform float uCut; out vec4 o;
      void main(){ vec4 c = uCol.a > 0.0 ? uCol : texture(uTex, vUv); if (c.a < uCut) discard; o = vec4(c.rgb * mix(1.0, vSh, uShade), 1.0); }`);
    this.pLine = prog(`#version 300 es
      in vec3 aPos; uniform mat4 uMVP; void main(){ gl_Position=uMVP*vec4(aPos,1.0); gl_PointSize=7.0; }`, `#version 300 es
      precision mediump float; uniform vec4 uCol; out vec4 o; void main(){ o=uCol; }`);
    this.batches = []; this.lines = []; this.texCache = new Map(); this.ts = null;
    this.cam = { t: [0,0,0], yaw: 0.6, pitch: 0.45, dist: 1000 }; this.opts = { shade: true, alpha: true, wire: false, filter: false, bg: [0.33, 0.45, 0.62], anim: true }; this.carPhase = null; this.envPhase = 0;
    this.keys = new Set(); this.dirty = true; this.alive = true;
    this._bind(); const loop = () => { if (!this.alive) return; this._tick(); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  }
  destroy() { this.alive = false; window.removeEventListener('keydown', this._kd); window.removeEventListener('keyup', this._ku); const e = this.gl && this.gl.getExtension('WEBGL_lose_context'); if (e) e.loseContext(); }
  _bind() {
    const cv = this.cv, cam = this.cam; cv.tabIndex = 0; let drag = null;
    cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, pan: e.button !== 0 || e.shiftKey }; cv.setPointerCapture(e.pointerId); cv.focus(); });
    cv.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (drag.pan) this._pan(-dx * cam.dist / 600, dy * cam.dist / 600, 0);
      else { cam.yaw -= dx * 0.006; cam.pitch = Math.max(-1.55, Math.min(1.55, cam.pitch + dy * 0.006)); }
      this.dirty = true; });
    cv.addEventListener('pointerup', () => drag = null);
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('wheel', e => { e.preventDefault(); cam.dist *= Math.exp(e.deltaY * 0.0012); this.dirty = true; }, { passive: false });
    this._kd = e => { if (document.activeElement === cv) { this.keys.add(e.key.toLowerCase()); if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault(); } };
    this._ku = e => this.keys.delete(e.key.toLowerCase());
    window.addEventListener('keydown', this._kd); window.addEventListener('keyup', this._ku);
  }
  _basis() { const c = this.cam, cp = Math.cos(c.pitch); const back = [Math.sin(c.yaw) * cp, Math.sin(c.pitch), Math.cos(c.yaw) * cp]; const right = norm(cross([0,1,0], back)); return { back, right, up: cross(back, right) }; }
  _pan(r, u, f) { const b = this._basis(), t = this.cam.t; for (let i = 0; i < 3; i++) t[i] += b.right[i]*r + b.up[i]*u - b.back[i]*f; }
  _tick() {
    const k = this.keys, s = this.cam.dist * 0.02 * (k.has('shift') ? 3 : 1); let r = 0, u = 0, f = 0;
    if (k.has('a') || k.has('arrowleft')) r -= s; if (k.has('d') || k.has('arrowright')) r += s;
    if (k.has('w') || k.has('arrowup')) f += s; if (k.has('s') || k.has('arrowdown')) f -= s;
    if (k.has('q')) u -= s; if (k.has('e')) u += s;
    if (r || u || f) { // W/S move along the ground plane
      const b = this._basis(), fl = norm([-b.back[0], 0, -b.back[2]]), t = this.cam.t;
      t[0] += b.right[0]*r + fl[0]*f; t[2] += b.right[2]*r + fl[2]*f; t[1] += u; this.dirty = true;
    }
    if (this.hasAnim && this.opts.anim) this.dirty = true;
    if (this.dirty) { this.dirty = false; this.render(); }
  }
  clear() { const gl = this.gl; for (const b of this.batches) { gl.deleteBuffer(b.buf); gl.deleteVertexArray(b.vao); } for (const l of this.lines) { gl.deleteBuffer(l.buf); gl.deleteVertexArray(l.vao); } this.batches = []; this.lines = []; }
  setTexSet(ts) { if (this.ts === ts) return; for (const t of this.texCache.values()) this.gl.deleteTexture(t); this.texCache.clear(); this.ts = ts; }
  // frame choice as in the game: n * phase; scenery loops 4 times per 3.33 s cycle, cars use a fixed phase (paint scheme, brake lights, wheels)
  _frame(e) { if (!e.seq) return 0; const now = this.opts.anim ? (performance.now() / 1000 * 0.3) % 1 : 0, ph = e.type === 160 ? this.envPhase : this.carPhase != null ? this.carPhase : (now * 4) % 1; return e.seq[Math.min(e.seq.length - 1, Math.floor(e.seq.length * ph))]; }
  _tex(i) {
    const gl = this.gl, e = this.ts.tex[i], fr = this._frame(e), ck = i + '/' + fr; let t = this.texCache.get(ck); if (t) return t; t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, e.w, e.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(e.frames[fr].buffer));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    this.texCache.set(ck, t); return t;
  }
  setMesh(mb) {
    const gl = this.gl; this.setTexSet(mb.ts); this.hasAnim = false;
    for (const [full, arr] of mb.b) {
      const [ks, aid] = String(full).split('|'), key = ks[0] === 'c' ? ks : +ks, anim = aid != null ? mb.anims[+aid] : null;
      const vao = gl.createVertexArray(), buf = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      [['aPos', 3, 0], ['aUv', 2, 12], ['aSh', 1, 20], ['aNrm', 3, 24]].forEach(([n, s, o]) => { const l = gl.getAttribLocation(this.pMesh, n); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, s, gl.FLOAT, false, 36, o); });
      let col = null; if (typeof key === 'string') { const c = +key.slice(1) * 3, p = mb.ts.pal; col = [p[c]/255, p[c+1]/255, p[c+2]/255, 1]; }
      this.batches.push({ vao, buf, n: arr.length / 9, tex: col ? null : key, col, anim, env: !col && mb.ts.tex[key].type === 160 });
      if (anim || (!col && mb.ts.tex[key].seq && this.carPhase == null && mb.ts.tex[key].type !== 160)) this.hasAnim = true;
    }
    this.dirty = true;
  }
  addLines(points, color, mode) { // points: flat xyz; mode 'strip' | 'lines' | 'points'
    const gl = this.gl, vao = gl.createVertexArray(), buf = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
    const l = gl.getAttribLocation(this.pLine, 'aPos'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 0, 0);
    const o = { vao, buf, n: points.length / 3, color, mode: { strip: gl.LINE_STRIP, lines: gl.LINES, points: gl.POINTS }[mode || 'strip'], on: true };
    this.lines.push(o); this.dirty = true; return o;
  }
  frame(min, max, top) {
    const c = this.cam; c.t = [(min[0]+max[0])/2, (min[1]+max[1])/2, (min[2]+max[2])/2];
    c.dist = Math.max(max[0]-min[0], max[1]-min[1], max[2]-min[2], 1) * (top ? 0.95 : 1.5); c.yaw = top ? 0 : 0.7; c.pitch = top ? 1.25 : 0.35; this.dirty = true;
  }
  render() {
    const gl = this.gl, cv = this.cv, dpr = window.devicePixelRatio || 1, w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(...this.opts.bg, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const c = this.cam, b = this._basis(), eye = [c.t[0] + b.back[0]*c.dist, c.t[1] + b.back[1]*c.dist, c.t[2] + b.back[2]*c.dist];
    const view = lookAt(eye, c.t, [0,1,0]), mvp = mul(persp(0.9, w / Math.max(h, 1), c.dist * 0.02, c.dist * 60), view), ident = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1], mph = this.opts.anim ? (performance.now() / 1000 * 0.3) % 1 : 0;
    gl.useProgram(this.pMesh); const U = n => gl.getUniformLocation(this.pMesh, n);
    gl.uniformMatrix4fv(U('uMVP'), false, mvp); gl.uniformMatrix4fv(U('uView'), false, view); gl.uniform1f(U('uShade'), this.opts.shade ? 1 : 0); gl.uniform1f(U('uCut'), this.opts.alpha ? 0.5 : -1); gl.uniform1i(U('uTex'), 0);
    const filt = this.opts.filter ? gl.LINEAR : gl.NEAREST;
    for (const bt of this.batches) {
      gl.bindVertexArray(bt.vao); let mm = ident;
      if (bt.anim) { const a = bt.anim.m[Math.min(bt.anim.m.length - 1, Math.floor(bt.anim.m.length * mph))], o = bt.anim.off, q = 16383; const ca = Math.cos(bt.anim.ang || 0), sa = Math.sin(bt.anim.ang || 0), r = (x, y, z, s) => [(x*ca - z*sa) / s, y / s, (z*ca + x*sa) / s], c0 = r(a[0], a[1], a[2], q), c1 = r(a[3], a[4], a[5], q), c2 = r(a[6], a[7], a[8], q), t = r(a[9], a[10], a[11], 1); mm = [...c0,0, ...c1,0, ...c2,0, t[0]+o[0],t[1]+o[1],t[2]+o[2],1]; }
      gl.uniformMatrix4fv(U('uModel'), false, mm); gl.uniform1f(U('uEnv'), bt.env ? 1 : 0);
      if (bt.col) gl.uniform4fv(U('uCol'), bt.col);
      else { gl.uniform4f(U('uCol'), 0, 0, 0, 0); gl.bindTexture(gl.TEXTURE_2D, this._tex(bt.tex)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt); }
      if (this.opts.wire) { gl.uniform4f(U('uCol'), 1, 1, 1, 1); gl.drawArrays(gl.LINES, 0, bt.n); } else gl.drawArrays(gl.TRIANGLES, 0, bt.n);
    }
    gl.useProgram(this.pLine); gl.uniformMatrix4fv(gl.getUniformLocation(this.pLine, 'uMVP'), false, mvp); gl.disable(gl.DEPTH_TEST);
    for (const l of this.lines) if (l.on) { gl.bindVertexArray(l.vao); gl.uniform4fv(gl.getUniformLocation(this.pLine, 'uCol'), l.color); gl.drawArrays(l.mode, 0, l.n); }
    gl.bindVertexArray(null);
    if (this.hud) this.hud.textContent = (this.info || '') + '\ndrag: rotate · shift/right-drag: pan · wheel: zoom · WASD/arrows: move · Q/E: down/up';
  }
}
window.GLV = { Scene, MeshBuilder, decodeTexSet };
})();
