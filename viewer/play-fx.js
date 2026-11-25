// Enhanced race graphics for play.html. Nothing in this file comes from the game's code: it is an optional renderer beside the
// traced one in play.js, which stays untouched and is used whenever the switch (V) is on "classic".
// Draw calls of a frame are collected (add), then drawn by flush: sky, opaque, see-through - for a far and a near depth range.
(function () {
'use strict';
const LIST = [['filter', 'Texture filtering'], ['depth', 'Depth precision'], ['sky', 'WebGL sky'], ['order', 'Transparency order'], ['smoke', 'World smoke'],
  ['skid', 'Skid marks'], ['speed', 'Sense of speed'], ['light', 'Track lighting'], ['night', 'Night lights'], ['lane', 'Smooth lane changes'],
  ['glass', 'Real reflections']];
// ---- switches: one for everything and one per feature, kept in the browser
const S = { on: true }; for (const [k] of LIST) S[k] = true;
if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) S.speed = false;
try { const sv = JSON.parse(localStorage.getItem('screamer-gfx') || 'null'); if (sv) for (const k in S) if (typeof sv[k] === 'boolean') S[k] = sv[k]; } catch (e) {}
const save = () => { try { localStorage.setItem('screamer-gfx', JSON.stringify(S)); } catch (e) {} };
const has = k => S.on && S[k];

// ---- light per circuit: direction to the sun, its colour, the light from above and from below (multiplied with the textures)
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };
const sun = (dir, col, up, down) => ({ dir: norm(dir), col, up, down, night: false });
const LIGHTS = {
  MAP1: sun([0.45, 0.75, 0.50], [0.42, 0.39, 0.32], [0.82, 0.84, 0.88], [0.66, 0.64, 0.62]),   // clear noon
  MAP2: sun([-0.60, 0.60, 0.35], [0.36, 0.36, 0.34], [0.82, 0.87, 0.92], [0.62, 0.67, 0.64]),  // cool mountain morning
  MAP3: sun([0.55, 0.50, -0.55], [0.36, 0.31, 0.24], [0.84, 0.83, 0.85], [0.68, 0.63, 0.59]),  // mild afternoon
  MAP4: Object.assign(sun([-0.40, 0.80, -0.30], [0.10, 0.13, 0.20], [0.56, 0.62, 0.80], [0.40, 0.42, 0.52]), { night: true }),   // moon
  MAP5: sun([0.70, 0.40, 0.30], [0.52, 0.40, 0.22], [0.84, 0.80, 0.78], [0.70, 0.62, 0.54]),   // low golden sun
  MAP6: sun([-0.35, 0.80, 0.45], [0.46, 0.38, 0.26], [0.84, 0.80, 0.74], [0.76, 0.64, 0.54]),  // desert
};
const DEFAULT = sun([0.35, 0.8, 0.48], [0.38, 0.38, 0.36], [0.80, 0.82, 0.85], [0.66, 0.66, 0.66]);
const MAXL = 6, SPLIT = 4000, FAR = 1200000;

function create(gl, loc) {
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  function program(vs, fs, attr, names) { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    for (const n in attr) if (attr[n] >= 0) gl.bindAttribLocation(p, attr[n], n);
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (const n of names) u[n] = gl.getUniformLocation(p, n); return { p, u }; }

  const mesh = program(`#version 300 es
    in vec3 aPos; in vec2 aUv; in float aSh; in vec3 aN; uniform mat4 uMVP, uModel, uView; uniform vec3 uEnv, uEye; out vec2 vUv; out float vSh; out vec3 vRel; out vec3 vWN;
    void main(){ vec4 w = uModel*vec4(aPos,1.0); vUv = aUv; vSh = aSh; vRel = w.xyz - uEye; vWN = mat3(uModel)*aN;
      if (uEnv.x > 0.5) { vec3 e = normalize((uView*w).xyz), n = mat3(uView)*mat3(uModel)*aN, r = 2.0*dot(e,n)*n - e; vUv = (vec2(127.0*r.x, 127.0*r.z) + 127.0 - uEnv.yz) / 256.0; }
      gl_Position = uMVP*w; }`, `#version 300 es
    precision highp float; in vec2 vUv; in float vSh; in vec3 vRel; in vec3 vWN; uniform sampler2D uTex; uniform vec4 uCol; uniform float uShade, uHi, uLit, uNight, uGlow; uniform int uN;
    uniform vec3 uSun, uSunC, uUp, uDown, uLP[${MAXL}], uLD[${MAXL}]; out vec4 o;
    uniform samplerCube uProbe; uniform sampler2D uSky2; uniform float uReflect, uHasProbe, uHasSky; uniform vec3 uGround;   // real reflections
    void main(){ vec4 c = uCol.a > 0.0 ? uCol : texture(uTex, vUv);
      if (uShade > 0.5) { o = c; return; }
      if (uReflect > 0.5) {                                   // car glass: reflect the live cube probe, falling back to the sky, plus a sun glint
        vec3 Vd = normalize(vRel), N = dot(vWN, vWN) > 1e-6 ? normalize(vWN) : normalize(cross(dFdx(vRel), dFdy(vRel))); if (dot(N, Vd) > 0.0) N = -N;
        vec3 R = reflect(Vd, N), sky = uGround;
        if (uHasSky > 0.5) { float su = atan(R.x, R.z)*0.1591549 + 0.5, sv = 0.92*(1.0 - clamp(R.y, 0.0, 1.0));
          sky = mix(uGround, texture(uSky2, vec2(su, sv)).rgb, clamp(R.y*4.0, 0.0, 1.0)); }
        vec4 pr = uHasProbe > 0.5 ? texture(uProbe, R) : vec4(0.0);
        vec3 refl = mix(sky, pr.rgb, pr.a); float fr = pow(1.0 - max(dot(N, -Vd), 0.0), 3.0);
        o = vec4(refl*(0.82 + 0.5*fr) + uSunC*2.2*pow(max(dot(R, uSun), 0.0), 90.0), 1.0); return; }
      float a = c.a;
      if (uHi > 0.5) { vec2 s = vec2(textureSize(uTex, 0)), dx = dFdx(vUv)*s, dy = dFdy(vUv)*s; a *= 1.0 + 0.25*max(0.0, 0.5*log2(max(max(dot(dx,dx), dot(dy,dy)), 1e-6))); }   // smaller mip levels thin cut-outs; keep their coverage
      if (uCol.a <= 0.0 && a < 0.5) discard;
      vec3 l = vec3(vSh);
      if (uLit + uNight > 0.5) {
        vec3 n = cross(dFdx(vRel), dFdy(vRel)); float nl = length(n); n = nl > 0.0 ? n/nl : vec3(0.0,1.0,0.0); if (dot(n, vRel) > 0.0) n = -n;   // face normal, towards the viewer
        if (uLit > 0.5) l = mix(uDown, uUp, 0.5 + 0.5*n.y) + uSunC*max(dot(n, uSun), 0.0);
        if (uGlow < -0.5) { float q = c.g/max(c.r, 0.01); l = mix(l, max(l, vec3(1.0)), smoothstep(0.55, 0.75, c.r)*smoothstep(0.22, 0.32, q)*(1.0 - smoothstep(0.60, 0.70, q))*(1.0 - smoothstep(0.35, 0.5, c.b)));  }   // lit lamps of cars (orange) keep their brightness
        if (uNight > 0.5) {
          float m = max(c.r, max(c.g, c.b)), lamp = smoothstep(0.50, 0.85, m)*smoothstep(0.05, 0.35, (c.r - c.b)/max(m, 0.01));   // lit windows and warm signs
          l = mix(l, vec3(1.12), lamp*max(uGlow, 0.0));
          for (int i = 0; i < uN; i++) { vec3 d = vRel - uLP[i]; float r = length(d), k = dot(d, uLD[i])/max(r, 1.0);   // headlights
            float cone = smoothstep(0.87, 0.98, k), fall = 1.0/(1.0 + r*r/2.2e7) * (1.0 - smoothstep(9000.0, 15000.0, r));
            l += vec3(2.0, 1.85, 1.5)*cone*fall*(0.5 + 0.5*max(dot(n, -d/max(r, 1.0)), 0.0)); } } }
      o = vec4(c.rgb*l, 1.0); }`, { aPos: loc.pos, aUv: loc.uv, aSh: loc.sh, aN: loc.n },
    ['uMVP', 'uModel', 'uView', 'uEnv', 'uEye', 'uTex', 'uCol', 'uShade', 'uHi', 'uLit', 'uNight', 'uGlow', 'uN', 'uSun', 'uSunC', 'uUp', 'uDown', 'uLP', 'uLD',
     'uProbe', 'uSky2', 'uReflect', 'uHasProbe', 'uHasSky', 'uGround']);

  // the sky uses the same flat mapping as the classic one, turned by the camera's roll about the middle of the view
  const skyP = program(`#version 300 es
    in vec2 aP; void main(){ gl_Position = vec4(aP, 1.0, 1.0); }`, `#version 300 es
    precision highp float; uniform sampler2D uTex; uniform vec2 uRes, uMid, uSize, uPos, uRot; uniform vec3 uBase; uniform float uFade; out vec4 o;
    void main(){ vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) - uMid; p = vec2(p.x*uRot.x + p.y*uRot.y, p.y*uRot.x - p.x*uRot.y) + uMid;
      vec2 t = (p - uPos)/uSize; float below = smoothstep(1.0 - uFade, 1.0, t.y);
      vec3 c = textureGrad(uTex, vec2(t.x, clamp(t.y, 0.002, 0.998)), vec2(0.0), vec2(0.0)).rgb; o = vec4(mix(c, uBase, below), 1.0); }`, { aP: 0 }, ['uTex', 'uRes', 'uMid', 'uSize', 'uPos', 'uRot', 'uBase', 'uFade']);
  const skyVao = gl.createVertexArray(), skyBuf = gl.createBuffer(); gl.bindVertexArray(skyVao); gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // soft quads: skid marks (kind 0, soft sides), smoke (1, round), glow (2, round and added)
  const quad = program(`#version 300 es
    in vec3 aP; in vec3 aT; in vec4 aC; uniform mat4 uMVP; out vec3 vT; out vec4 vC; void main(){ vT = aT; vC = aC; gl_Position = uMVP*vec4(aP,1.0); }`, `#version 300 es
    precision highp float; in vec3 vT; in vec4 vC; out vec4 o;
    void main(){ float a = vC.a;
      if (vT.z < 0.5) a *= 1.0 - smoothstep(0.55, 1.0, abs(vT.x)); else { float r = length(vT.xy); a *= vT.z < 1.5 ? 1.0 - smoothstep(0.1, 1.0, r) : pow(max(0.0, 1.0 - r), 2.2); }
      o = vec4(vC.rgb*a, vT.z > 1.5 ? 0.0 : a); }`, { aP: 0, aT: 1, aC: 2 }, ['uMVP']);
  const MAXQ = 1400, QF = 60;                                            // floats in a quad: 6 corners x 10
  const qv = gl.createVertexArray(), qb = gl.createBuffer(), qd = new Float32Array(MAXQ * QF); gl.bindVertexArray(qv); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.bufferData(gl.ARRAY_BUFFER, qd.byteLength, gl.DYNAMIC_DRAW);
  [[0, 3, 0], [1, 3, 12], [2, 4, 24]].forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, o); });
  gl.bindVertexArray(null);
  let nq = 0;
  const CORNER = [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]];
  function put(kind, P, cols) { if (nq >= MAXQ) return; let o = nq++ * QF;  // P: the corners (-1,-1) (1,-1) (1,1) (-1,1)
    for (let k = 0; k < 6; k++) { const i = [0,1,2,0,2,3][k], p = P[i], c = cols.length === 4 ? cols[i] : cols[0];
      qd[o++] = p[0]; qd[o++] = p[1]; qd[o++] = p[2]; qd[o++] = CORNER[k][0]; qd[o++] = CORNER[k][1]; qd[o++] = kind; qd[o++] = c[0]; qd[o++] = c[1]; qd[o++] = c[2]; qd[o++] = c[3]; } }

  // ---- textures: the enhanced sampler needs mip levels; cut-outs get a copy whose hidden texels carry a plausible colour
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic'), sampler = gl.createSampler();
  gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, gl.REPEAT);
  if (aniso) gl.samplerParameterf(sampler, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  function mipTex(w, h, px) { let d = px, hole = false, n = 0; const av = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) if (px[i+3]) { n++; av[0] += px[i]; av[1] += px[i+1]; av[2] += px[i+2]; } else hole = true;
    if (hole && n) { d = new Uint8Array(px); const solid = new Uint8Array(w * h); for (let i = 0; i < solid.length; i++) solid[i] = px[i*4+3] ? 1 : 0;
      for (let i = 0; i < solid.length; i++) if (!solid[i]) for (let k = 0; k < 3; k++) d[i*4+k] = av[k] / n;
      for (let pass = 0; pass < 3; pass++) { const was = solid.slice();
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y*w + x; if (was[i]) continue; let m = 0; const s = [0, 0, 0];
          for (const [a, b] of [[1,0],[-1,0],[0,1],[0,-1]]) { const j = ((y+b+h)%h)*w + (x+a+w)%w; if (was[j]) { m++; for (let k = 0; k < 3; k++) s[k] += d[j*4+k]; } }
          if (m) { solid[i] = 1; for (let k = 0; k < 3; k++) d[i*4+k] = s[k] / m; } } } }
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, d); gl.generateMipmap(gl.TEXTURE_2D); return t; }

  let skyTex = null, skyTok = 0, skyBase = [0, 0, 0], skyW = 1, skyH = 1;
  function setSky(url, base) { const tok = ++skyTok; skyBase = base; if (skyTex) gl.deleteTexture(skyTex); skyTex = null; if (!url) return;
    const im = new Image(); im.onload = () => { if (tok !== skyTok) return; skyTex = gl.createTexture(); skyW = im.naturalWidth; skyH = im.naturalHeight; gl.bindTexture(gl.TEXTURE_2D, skyTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v); };
    im.src = url; }

  // ---- real reflections: a small cube probe of the scene around the player's car, and a blank texture so unused samplers stay complete
  const blank2D = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, blank2D); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([120, 130, 150, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const CUBE = 128; let cube = null, cubeFbo = null, cubeDepth = null, pframe = 0;
  function initCube() { if (cube) return true; try {
    cube = gl.createTexture(); gl.bindTexture(gl.TEXTURE_CUBE_MAP, cube);
    for (let i = 0; i < 6; i++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGBA, CUBE, CUBE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, k, v);
    cubeDepth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, cubeDepth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, CUBE, CUBE);
    cubeFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, cubeFbo); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, cubeDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_CUBE_MAP, null); gl.bindRenderbuffer(gl.RENDERBUFFER, null); return true;
  } catch (e) { cube = null; return false; } }

  let items = []; const ident = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
  function begin() { items = []; nq = 0; }
  function add(batches, model, phase, envPhase, envOff) { for (const b of batches) items.push({ b, model, phase, envPhase, envOff, decal: !!batches.decal, car: !!batches.car, player: !!batches.player, d: 0 }); }

  // f: { proj(near, far), near, view, mul, eye, light, lights, sky, quadsAt (first quad drawn after the decals) }
  function flush(f) {
    const L = f.light || DEFAULT, solid = items.filter(i => !i.b.shade); let soft = items.filter(i => i.b.shade);
    if (S.order) { for (const i of soft) i.d = i.model ? Math.hypot(i.model[12] - f.eye[0], i.model[13] - f.eye[1], i.model[14] - f.eye[2]) : 1e9;
      const rank = i => !i.model ? 0 : i.decal ? 1 : 2; soft.sort((a, b) => rank(a) - rank(b) || b.d - a.d); }
    gl.bindVertexArray(qv); gl.bindBuffer(gl.ARRAY_BUFFER, qb); if (nq) gl.bufferSubData(gl.ARRAY_BUFFER, 0, qd, 0, nq * QF);
    // [enhanced] real reflections: draw the scene (minus the car glass and the player's own car) into a cube around the car, every other frame
    const reflectOn = has('glass') && f.probe && initCube();
    if (reflectOn && (pframe++ & 1) === 0) { const um = mesh.u, pit = solid.filter(i => !i.b.env && !i.player);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_CUBE_MAP, null); gl.activeTexture(gl.TEXTURE0);   // the cube is the render target now: keep it off its own sampler
      gl.bindFramebuffer(gl.FRAMEBUFFER, cubeFbo); gl.viewport(0, 0, CUBE, CUBE); gl.depthRange(0, 1);
      gl.useProgram(mesh.p); gl.bindSampler(0, null); gl.uniform1i(um.uTex, 0); gl.uniform1i(um.uProbe, 1); gl.uniform1i(um.uSky2, 2); gl.uniform3fv(um.uEye, f.probe.center);
      gl.uniform1f(um.uShade, 0); gl.uniform1f(um.uHi, 0); gl.uniform1f(um.uReflect, 0); gl.uniform1f(um.uHasProbe, 0); gl.uniform1f(um.uHasSky, 0);
      gl.uniform1f(um.uLit, S.light ? 1 : 0); gl.uniform1f(um.uNight, 0); gl.uniform1i(um.uN, 0);
      gl.uniform3fv(um.uSun, L.dir); gl.uniform3fv(um.uSunC, L.col); gl.uniform3fv(um.uUp, L.up); gl.uniform3fv(um.uDown, L.down);
      gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
      for (let fi = 0; fi < 6; fi++) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + fi, cube, 0);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(um.uMVP, false, f.probe.mvp[fi]);
        for (const i of pit) { const b = i.b; gl.bindVertexArray(b.vao); gl.uniformMatrix4fv(um.uModel, false, i.model || ident); gl.uniform1f(um.uGlow, i.car ? -1 : i.model ? 0 : 1);
          if (b.col) gl.uniform4fv(um.uCol, b.col);
          else { const T = b.texs, m = b.seq ? b.seq.length : T.length, k = Math.min(m - 1, Math.floor(m * (i.phase || 0))), ti = b.seq ? b.seq[k] : k;
            gl.uniform4f(um.uCol, 0, 0, 0, 0); gl.uniform3f(um.uEnv, 0, 0, 0); gl.bindTexture(gl.TEXTURE_2D, T[Math.min(T.length - 1, ti)]); }
          gl.drawArrays(gl.TRIANGLES, 0, b.n); } }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
      gl.enable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.depthRange(0, 1); }
    if (S.sky && skyTex) { const k = f.sky, u = skyP.u; gl.useProgram(skyP.p); gl.bindSampler(0, null); gl.bindVertexArray(skyVao); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.bindTexture(gl.TEXTURE_2D, skyTex);
      gl.uniform1i(u.uTex, 0); gl.uniform2fv(u.uRes, k.res); gl.uniform2fv(u.uMid, k.mid); gl.uniform2fv(u.uSize, k.size); gl.uniform2fv(u.uPos, k.pos); gl.uniform2fv(u.uRot, [Math.cos(k.roll), Math.sin(k.roll)]);
      gl.uniform3fv(u.uBase, skyBase); gl.uniform1f(u.uFade, 8 / skyH); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); }
    const u = mesh.u, night = S.night && L.night, n = night ? Math.min(MAXL, f.lights.length) : 0;
    gl.useProgram(mesh.p); gl.uniform1i(u.uTex, 0); gl.uniformMatrix4fv(u.uView, false, f.view); gl.uniform3fv(u.uEye, f.eye); gl.uniform1f(u.uLit, S.light ? 1 : 0); gl.uniform1f(u.uNight, night ? 1 : 0); gl.uniform1i(u.uN, n);
    gl.uniform3fv(u.uSun, L.dir); gl.uniform3fv(u.uSunC, L.col); gl.uniform3fv(u.uUp, L.up); gl.uniform3fv(u.uDown, L.down);
    gl.uniform1i(u.uProbe, 1); gl.uniform1i(u.uSky2, 2); gl.uniform1f(u.uReflect, 0); gl.uniform1f(u.uHasProbe, reflectOn ? 1 : 0); gl.uniform1f(u.uHasSky, skyTex ? 1 : 0); gl.uniform3fv(u.uGround, L.down);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_CUBE_MAP, cube); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, skyTex || blank2D); gl.activeTexture(gl.TEXTURE0);
    if (n) { const P = [], D = []; for (const l of f.lights.slice(0, n)) { P.push(l.p[0] - f.eye[0], l.p[1] - f.eye[1], l.p[2] - f.eye[2]); D.push(...l.d); } gl.uniform3fv(u.uLP, P); gl.uniform3fv(u.uLD, D); }
    const draw = i => { const b = i.b, hi = S.filter && !b.shade; gl.bindVertexArray(b.vao); gl.uniformMatrix4fv(u.uModel, false, i.model || ident); gl.uniform1f(u.uGlow, i.car ? -1 : i.model ? 0 : 1);
      gl.uniform1f(u.uReflect, reflectOn && b.env ? 1 : 0);
      if (b.col) gl.uniform4fv(u.uCol, b.col);
      else { const T = hi ? b.mips : b.texs, m = b.seq ? b.seq.length : T.length, k = Math.min(m - 1, Math.floor(m * ((b.env ? i.envPhase : i.phase) || 0))), fi = b.seq ? b.seq[k] : k;
        gl.uniform4f(u.uCol, 0, 0, 0, 0); gl.uniform3f(u.uEnv, b.env ? 1 : 0, i.envOff ? i.envOff[0] : 0, i.envOff ? i.envOff[1] : 0); gl.bindSampler(0, hi ? sampler : null); gl.bindTexture(gl.TEXTURE_2D, T[Math.min(T.length - 1, fi)]); }
      gl.uniform1f(u.uHi, hi && !b.col ? 1 : 0); gl.drawArrays(gl.TRIANGLES, 0, b.n); };
    // Two depth ranges share the depth buffer: everything beyond SPLIT first, then what is nearer. The near range reaches a little
    // further for solid faces so that no gap shows between them.
    const ranges = S.depth ? [[SPLIT, FAR, 0.5, 1], [f.near, SPLIT, 0, 0.5]] : [[f.near, FAR, 0, 1]];
    for (const [a, b, d0, d1] of ranges) {
      gl.depthRange(d0, d1);
      const last = b === FAR, pv = f.mul(f.proj(a, b), f.view), ps = last ? pv : f.mul(f.proj(a, b * 1.02), f.view);
      const blendOn = fn => { gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.depthMask(false); gl.blendFuncSeparate(gl.ONE, fn, gl.ZERO, gl.ONE); };
      const blendOff = () => { gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true); };
      const shades = (list) => { if (!list.length) return; gl.useProgram(mesh.p); gl.uniformMatrix4fv(u.uMVP, false, pv); gl.uniform1f(u.uShade, 1); blendOn(gl.SRC_ALPHA);
        for (const i of list) { if (S.depth && i.decal) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -2); } draw(i); gl.disable(gl.POLYGON_OFFSET_FILL); } blendOff(); gl.uniform1f(u.uShade, 0); };
      const quads = (from, to, decal) => { if (to <= from) return; gl.useProgram(quad.p); gl.uniformMatrix4fv(quad.u.uMVP, false, pv); gl.bindVertexArray(qv); blendOn(gl.ONE_MINUS_SRC_ALPHA);
        if (decal) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -4); } gl.drawArrays(gl.TRIANGLES, from * 6, (to - from) * 6); gl.disable(gl.POLYGON_OFFSET_FILL); blendOff(); };
      gl.useProgram(mesh.p); gl.uniform1f(u.uShade, 0); gl.uniformMatrix4fv(u.uMVP, false, ps);
      if (S.order) { for (const i of solid) draw(i); quads(0, f.quadsAt, true); shades(soft); }
      else { for (const i of items) if (i.b.shade) { shades([i]); gl.useProgram(mesh.p); gl.uniformMatrix4fv(u.uMVP, false, ps); } else draw(i); quads(0, f.quadsAt, true); }
      quads(f.quadsAt, nq, false);
    }
    gl.depthRange(0, 1); gl.bindSampler(0, null); gl.bindVertexArray(null);
  }
  return { begin, add, flush, put, mipTex, setSky, count: () => nq, skySize: () => [skyW, skyH] };
}

// ---- effects that live in the world: smoke and skid marks. Visual only: nothing here is read by the driving code.
function fresh() { return { puffs: [], marks: [], last: [null, null, null, null], jolt: 0, speed: 0, emit: 0, t: 0 }; }
const MARKS = 900, HALF = 62;
function tick(g, dt, groundAt) {
  const e = g.fx, c = g.car, h = c.h + c.slideVis, fx = Math.cos(h), fz = -Math.sin(h), rx = Math.sin(h), rz = Math.cos(h), tx = Math.cos(c.h), tz = -Math.sin(c.h), at = w => [c.x + rx * w.lx - fx * w.lz, c.z + rz * w.lx - fz * w.lz];
  lanes(g, dt); e.jolt *= Math.pow(0.02, dt); if (e.jolt < 0.01) e.jolt = 0;
  e.speed += (Math.min(1, c.v / c.MAXSPD) - e.speed) * Math.min(1, dt * 2.5);
  for (const p of e.puffs) { p.t += dt / p.life; const k = Math.pow(0.25, dt); p.vx *= k; p.vz *= k; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; } e.puffs = e.puffs.filter(p => p.t < 1);
  for (const m of e.marks) m.age += dt; while (e.marks.length && e.marks[0].age > 45) e.marks.shift();
  const spin = c.state === 5, slide = c.state === 0 && c.v > 100 && (c.bskid !== 0 || Math.abs(c.slideVis) > 0.23);
  e.emit += dt;
  if ((spin || slide) && e.emit > 0.025) { e.emit = 0;
    for (const i of [1, 3]) { const [x, z] = at(c.wheels[i]), sg = groundAt(g.world, x, z, c.wheels[i].h), R = () => Math.random() * 2 - 1; if (e.puffs.length > 140) e.puffs.shift();
      e.puffs.push({ x: x + R() * 50, y: c.wheels[i].h + 70, z: z + R() * 50, vx: tx * c.v * 0.85 + R() * 180, vy: 140 + Math.random() * 160, vz: tz * c.v * 0.85 + R() * 180, t: 0, life: 0.9 + Math.random() * 0.7, size: 130 + Math.random() * 70, dirt: !!sg && sg.surf === 1 }); } }
  for (let i = 0; i < 4; i++) { const w = c.wheels[i], rear = i & 1, on = (slide && (rear || c.bskid !== 0) || (spin && rear)) && !w.off && c.yoff <= 0;
    if (!on) { e.last[i] = null; continue; }
    const [x, z] = at(w), L = e.last[i];
    if (!L) { e.last[i] = { x, y: w.h, z, l: null, r: null, a: 0 }; continue; }
    const dx = x - L.x, dz = z - L.z, d = Math.hypot(dx, dz); if (d < 70) continue;
    if (d > 2500) { e.last[i] = null; continue; }                        // put back on the track
    const gr = groundAt(g.world, x, z, w.h); if (!gr || gr.surf === 1) { e.last[i] = null; continue; }   // no rubber on grass
    const y = gr.y, nx = -dz / d * HALF, nz = dx / d * HALF;
    const l = [x + nx, y + 5, z + nz], r = [x - nx, y + 5, z - nz], a = Math.min(0.6, 0.25 + Math.abs(c.slideVis) * 0.5 + (c.bskid ? 0.15 : 0));
    e.marks.push({ P: [L.l || [L.x + nx, L.y + 5, L.z + nz], L.r || [L.x - nx, L.y + 5, L.z - nz], r, l], a0: L.a, a1: a, age: 0 }); if (e.marks.length > MARKS) e.marks.shift();
    e.last[i] = { x, y, z, l, r, a }; }
}
// Rivals are moved aside in jumps (the whole overlap within one tick). The drawn car follows its offset as a damped spring and
// points its nose into the move; the position the rules work with stays as it is.
const OMEGA = 11, LAG = 600;                                            // the spring gets stiffer the further the drawn car is behind
function lanes(g, dt) { for (const o of g.opps) {
  let w = o.vis; if (!w || Math.hypot(o.offX - w.x, o.offZ - w.z) > 2000) w = o.vis = { x: o.offX, z: o.offZ, vx: 0, vz: 0, yaw: 0 };
  const W = OMEGA + 0.03 * Math.min(400, Math.hypot(o.offX - w.x, o.offZ - w.z)), step = (p, v, t) => { const e = p - t, k = Math.exp(-W * dt), q = (v + W * e) * dt; return [t + (e + q) * k, (v - W * q) * k]; };   // critically damped, exact
  [w.x, w.vx] = step(w.x, w.vx, o.offX); [w.z, w.vz] = step(w.z, w.vz, o.offZ);
  const dx = w.x - o.offX, dz = w.z - o.offZ, d = Math.hypot(dx, dz); if (d > LAG) { w.x = o.offX + dx / d * LAG; w.z = o.offZ + dz / d * LAG; }
  const lat = w.vx * Math.sin(o.h) + w.vz * Math.cos(o.h), want = o.state === 0 ? -Math.max(-0.16, Math.min(0.16, Math.atan2(lat, Math.max(o.v, 4000)))) : 0;
  w.yaw += (want - w.yaw) * (1 - Math.exp(-10 * dt)); } }
function pose(o) { const w = o.vis; if (!has("lane") || !w) return { x: o.x, y: o.y, z: o.z, yaw: 0 };
  const dx = w.x - o.offX, dz = w.z - o.offZ, n = o.n; return { x: o.x + dx, y: o.y - (n[0] * dx + n[2] * dz) / Math.max(0.5, n[1]), z: o.z + dz, yaw: w.yaw }; }
function quads(g, fx, eye, right, up, carLights) {
  const e = g.fx;
  if (S.skid) for (let i = 0; i < e.marks.length; i++) { const m = e.marks[i], k = Math.min(1, (45 - m.age) / 8, (i + 900 - e.marks.length + 1) / 60), A = [0.02, 0.02, 0.025, m.a0 * k], B = [0.02, 0.02, 0.025, m.a1 * k]; fx.put(0, m.P, [A, A, B, B]); }
  const first = fx.count(), bill = (kind, p, s, col) => { const R = right.map(v => v * s), U = up.map(v => v * s), q = (a, b) => [0, 1, 2].map(i => p[i] + R[i] * a + U[i] * b); fx.put(kind, [q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)], [col]); };
  if (S.smoke) { const P = e.puffs.map(p => ({ p, d: Math.hypot(p.x - eye[0], p.y - eye[1], p.z - eye[2]) })).sort((a, b) => b.d - a.d), dim = g.gfxLight && g.gfxLight.night ? 0.5 : 1;
    for (const { p, d } of P) { const near = Math.max(0, Math.min(1, (d - 200) / 700)), a = 0.4 * (1 - p.t) * (1 - p.t) * Math.min(1, p.t * 10) * near, c = p.dirt ? [0.50 * dim, 0.42 * dim, 0.30 * dim, a] : [0.86 * dim, 0.86 * dim, 0.88 * dim, a];
      if (a > 0.004) { const s = p.size * (1 + p.t * 2.6), k = Math.min(0.5, s * 0.9 / d); bill(1, [p.x + (eye[0] - p.x) * k, p.y + s * 0.45 + (eye[1] - p.y) * k, p.z + (eye[2] - p.z) * k], s * (1 - k), c); } }   // pulled forward so that the road does not cut it
    }
  if (S.night && g.gfxLight && g.gfxLight.night) for (const l of carLights) { const v = [eye[0] - l.p[0], eye[1] - l.p[1], eye[2] - l.p[2]], d = Math.hypot(...v) || 1, f = Math.max(0, (v[0] * l.d[0] + v[1] * l.d[1] + v[2] * l.d[2]) / d); if (f < 0.05 || d > 45000) continue;
    const pull = Math.min(60, d * 0.1); bill(2, l.p.map((x, i) => x + v[i] / d * pull), l.size + d * 0.004, [l.col[0], l.col[1], l.col[2], l.a * f]); }
  return first;
}
// where a car's lamps are: the ends of the body, without its see-through faces (headlight beam) and wheels
function lamps(objs, ts) {
  let z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9, x1 = 0; const each = fn => { for (const o of objs || []) { if (o.lod !== 0 || o.anim || !/auto/i.test(o.name || '')) continue; const q = o.pos || [0, 0, 0];
    for (const f of o.f) { const t = ts.tex[f[0]]; if (t && t.type === 224) continue; for (const i of f.slice(3)) fn(o.v[i*3] + q[0], o.v[i*3+1] + q[1], o.v[i*3+2] + q[2]); } } };
  each((x, y, z) => { z0 = Math.min(z0, z); z1 = Math.max(z1, z); y0 = Math.min(y0, y); y1 = Math.max(y1, y); x1 = Math.max(x1, Math.abs(x)); });
  if (x1 === 0) return null; const y = y0 + (y1 - y0) * 0.52; const out = { front: z0, rear: z1, y, x: x1 * 0.72, ry: y, rx: x1 * 0.72 };
  // tail lamps: the texels that differ between the braking and the normal picture of the car (both paint schemes keep the same layout)
  let n = 0, sx = 0, sy = 0, sz = 0;
  for (const o of objs) { if (o.lod !== 0 || o.anim || !o.uv) continue; const q = o.pos || [0, 0, 0];
    for (const f of o.f) { const t = ts.tex[f[0]]; if (!t || !t.seq || t.type === 224 || t.type === 160 || t.seq.length < 8) continue;
      const on = t.frames[t.seq[0]], off = t.frames[t.seq[Math.floor(t.seq.length / 4)]]; if (!on || !off || on === off) continue;
      const id = f.slice(3); for (const T of id.length === 4 ? [[0,1,2],[0,2,3]] : [[0,1,2]]) for (let a = 0; a <= 12; a++) for (let b = 0; a + b <= 12; b++) {
        const w = [a / 12, b / 12, (12 - a - b) / 12], at = (arr, st, k, add) => T.reduce((s, v, i) => s + w[i] * (arr[id[v] * st + k] + add), 0);
        const u = Math.min(t.w - 1, Math.floor(at(o.uv, 2, 0, 0) / 256 * t.w)), v = Math.min(t.h - 1, Math.floor(at(o.uv, 2, 1, 0) / 256 * t.h)), p = (v * t.w + u) * 4;
        if (!(on[p] > off[p] + 40)) continue; const z = at(o.v, 3, 2, q[2]), x = Math.abs(at(o.v, 3, 0, q[0])); if (z < z1 * 0.6 || x < x1 * 0.2) continue;
        n++; sx += x; sy += at(o.v, 3, 1, q[1]); sz += z; } } }
  if (n > 3) { out.rx = sx / n; out.ry = sy / n; out.rear = sz / n + 15; }
  return out;
}
// the lamps of one car with model matrix m: glow sprites, and one lit cone for its headlights
function carLamps(L, m, braking, own, glow, cones) {
  if (!L) return; const at = (x, y, z) => [0, 1, 2].map(i => m[i] * x + m[4+i] * y + m[8+i] * z + m[12+i]), bk = [m[8], m[9], m[10]], fw = bk.map(v => -v);
  for (const s of [-1, 1]) { glow.push({ p: at(s * L.rx, L.ry, L.rear), d: bk, size: braking ? 210 : 130, a: braking ? 0.95 : 0.4, col: [1, 0.10, 0.06] });
    if (!own) glow.push({ p: at(s * L.x, L.y, L.front), d: fw, size: 170, a: 0.8, col: [1, 0.95, 0.8] }); }
  cones.push({ p: at(0, L.y + 60, L.front), d: norm([fw[0], fw[1] - 0.05, fw[2]]) });
}
window.PLAYFX = { S, LIST, LIGHTS, DEFAULT, MAXL, has, save, create, fresh, tick, quads, pose, lamps, carLamps };
})();
