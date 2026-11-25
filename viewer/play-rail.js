(function () {
'use strict';
const M = window.MANIFEST, GLV = window.GLV, SCR = window.SCR;
const $ = id => document.getElementById(id);

// ---- small vec/mat helpers -----------------------------------------------------------------
const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };
const lerp = (a, b, t) => a + (b - a) * t;
function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]; }
function lookAt(e, c, u) { const z = norm(sub(e, c)), x = norm(cross(u, z)), y = cross(z, x);
  return [x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -dot(x,e),-dot(y,e),-dot(z,e),1]; }
function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c*4+r] = a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3]; return o; }

// ---- data loading --------------------------------------------------------------------------
function loadTrack(tr) {
  return Promise.all([
    SCR.load(tr.variants.H.src, 'track:' + tr.key + 'H'),
    SCR.load('data/tex_' + tr.key + '.js', 'tex:' + tr.key),
    SCR.load(tr.data.normal.src, tr.data.normal.key),
    SCR.load(M.models.find(m => m.key === tr.key).src, 'models:' + tr.key),
  ]).then(([geo, traw, td, models]) => {
    const ts = GLV.decodeTexSet(traw);
    // decodeTexSet makes palette index 0 transparent for every texture, but opaque world surfaces
    // (material type 16) use index 0 as a real colour (black); only cut-outs (type 64: trees, fences,
    // signs) should keep it transparent. Force type-16 fully opaque so solid faces don't become holes.
    for (const t of ts.tex) if (t.type === 16) for (const f of t.frames) for (let i = 3; i < f.length; i += 4) f[i] = 255;
    return { geo, ts, td, models };
  });
}

// ---- fix handedness: the data is X-mirrored vs WebGL; negate world X once -----------------
function mirrorData(geo, td) {
  if (!geo._mir) {
    geo._mir = true;
    for (const sec of geo.sections) for (const o of sec) {
      const v = o.v; for (let i = 0; i < v.length; i += 3) v[i] = -v[i];
      if (o.pos) o.pos[0] = -o.pos[0];
    }
    for (const p of geo.place) p[2] = -p[2];
    for (const c of geo.centre || []) { c[1] = -c[1]; c[0] = Math.PI - c[0]; }
    for (const e of geo.edge || []) { e[0] = -e[0]; e[2] = -e[2]; }
  }
  if (td && !td._mir) {
    td._mir = true;
    for (const name in td.splines) for (const sp of td.splines[name])
      for (const k of sp.knots) { k[1] = -k[1]; k[5] = -k[5]; k[8] = -k[8]; }
  }
}

// ---- world mesh + collision ----------------------------------------------------------------
const CELL = 8192;
function buildWorld(geo, ts) {
  const mb = new GLV.MeshBuilder(ts);
  // collision triangles (world space) with surface flag
  let cap = 1 << 16, TP = new Float32Array(cap * 9), TS = new Uint8Array(cap), nT = 0;
  const grid = new Map(); let minX = 1e18, minZ = 1e18, maxX = -1e18, maxZ = -1e18;
  const addTri = (a, b, c, surf) => {
    if (nT >= cap) { cap *= 2; const p = new Float32Array(cap * 9); p.set(TP); TP = p; const s = new Uint8Array(cap); s.set(TS); TS = s; }
    const o = nT * 9; TP[o]=a[0];TP[o+1]=a[1];TP[o+2]=a[2];TP[o+3]=b[0];TP[o+4]=b[1];TP[o+5]=b[2];TP[o+6]=c[0];TP[o+7]=c[1];TP[o+8]=c[2]; TS[nT]=surf; nT++;
  };
  const bbox = { x0: 1e18, z0: 1e18, x1: -1e18, z1: -1e18 };
  for (const p of geo.place) {
    const sec = geo.sections[p[0]]; if (!sec) continue;
    const ox = p[2], oy = p[3], oz = p[4];
    for (const o of sec) {
      if (o.lod !== 0 || o.anim) continue;
      const qx = ox + (o.pos ? o.pos[0] : 0), qy = oy + (o.pos ? o.pos[1] : 0), qz = oz + (o.pos ? o.pos[2] : 0);
      mb.add(o, ox, oy, oz);  // render mesh (keeps wheel-disc etc. simple)
      const v = o.v, surf = o.name && o.name[3] === 'e' ? 1 : 0;
      for (const f of o.f) {
        const idx = f.slice(3), W = idx.map(i => [v[i*3]+qx, v[i*3+1]+qy, v[i*3+2]+qz]);
        const tris = idx.length === 4 ? [[0,1,2],[0,2,3]] : [[0,1,2]];
        for (const t of tris) addTri(W[t[0]], W[t[1]], W[t[2]], surf);
      }
    }
  }
  // spatial grid over collision tris
  for (let i = 0; i < nT; i++) {
    const o = i * 9, x0 = Math.min(TP[o],TP[o+3],TP[o+6]), x1 = Math.max(TP[o],TP[o+3],TP[o+6]),
      z0 = Math.min(TP[o+2],TP[o+5],TP[o+8]), z1 = Math.max(TP[o+2],TP[o+5],TP[o+8]);
    if (x0 < bbox.x0) bbox.x0 = x0; if (z0 < bbox.z0) bbox.z0 = z0; if (x1 > bbox.x1) bbox.x1 = x1; if (z1 > bbox.z1) bbox.z1 = z1;
    for (let cx = Math.floor(x0/CELL); cx <= Math.floor(x1/CELL); cx++)
      for (let cz = Math.floor(z0/CELL); cz <= Math.floor(z1/CELL); cz++) {
        const k = cx + ',' + cz; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i);
      }
  }
  return { mb, TP, TS, nT, grid, bbox };
}

// height / normal / surface at (x,z); prefers the surface nearest refY
function groundAt(world, x, z, refY) {
  const a = world.grid.get(Math.floor(x/CELL) + ',' + Math.floor(z/CELL)); if (!a) return null;
  const TP = world.TP; let best = null, bd = 1e18;
  for (const i of a) {
    const o = i * 9, ax=TP[o],ay=TP[o+1],az=TP[o+2], bx=TP[o+3],by=TP[o+4],bz=TP[o+5], cx=TP[o+6],cy=TP[o+7],cz=TP[o+8];
    const d = (bz-cz)*(ax-cx) + (cx-bx)*(az-cz); if (!d) continue;
    const l1 = ((bz-cz)*(x-cx) + (cx-bx)*(z-cz)) / d, l2 = ((cz-az)*(x-cx) + (ax-cx)*(z-cz)) / d, l3 = 1-l1-l2;
    if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
    const y = l1*ay + l2*by + l3*cy, dd = refY == null ? -y : Math.abs(y - refY);
    if (dd < bd) { bd = dd; best = { y, surf: world.TS[i],
      n: norm(cross([bx-ax,by-ay,bz-az], [cx-ax,cy-ay,cz-az])) }; }
  }
  if (best && best.n[1] < 0) best.n = [-best.n[0], -best.n[1], -best.n[2]];
  return best;
}

// ---- centre-line corridor (keeps the car on the road) --------------------------------------
function buildCorridor(geo) {
  const C = geo.centre || [], E = geo.edge || [];
  const pts = [];
  for (const e of E) { pts.push([e[0], e[1]]); pts.push([e[2], e[3]]); }
  const nodes = C.map(c => {
    let hw = 2600, best = 1e18;
    for (const p of pts) { const d = (p[0]-c[1])**2 + (p[1]-c[2])**2; if (d < best) best = d; }
    if (pts.length) hw = Math.max(1200, Math.min(4200, Math.sqrt(best) - 250));   // keep inside the barrier
    return { h: c[0], x: c[1], z: c[2], hw };
  });
  return nodes;
}
function nearestNode(nodes, x, z) {
  let best = null, bd = 1e18;
  for (const n of nodes) { const d = (n.x-x)**2 + (n.z-z)**2; if (d < bd) { bd = d; best = n; } }
  return best;
}

// ---- opponent racing lines -----------------------------------------------------------------
function sampleLine(sp) {                      // -> {pts:[[x,y,z]...], len:[...], total}
  const K = sp.knots, P = k => [k[1], k[3], k[2]], C1 = k => [k[5], k[7] || k[3], k[6]], C2 = k => [k[8], k[10] || k[3], k[9]];
  const pts = []; if (K.length < 2) return { pts: [P(K[0] || [0,0,0,0])], len: [0], total: 1 };
  let cur = 0, guard = 0;
  do {
    const nx = K[cur][4], a = K[cur], b = K[nx]; if (!b) break;
    const p0 = P(a), p1 = C2(a), p2 = C1(b), p3 = P(b);
    for (let s = 0; s < 8; s++) { const t = s/8, u = 1-t;
      pts.push([u*u*u*p0[0]+3*u*u*t*p1[0]+3*u*t*t*p2[0]+t*t*t*p3[0], u*u*u*p0[1]+3*u*u*t*p1[1]+3*u*t*t*p2[1]+t*t*t*p3[1], u*u*u*p0[2]+3*u*u*t*p1[2]+3*u*t*t*p2[2]+t*t*t*p3[2]]); }
    cur = nx;
  } while (cur !== 0 && ++guard < 4000);
  const len = [0]; let tot = 0;
  for (let i = 1; i < pts.length; i++) { tot += Math.hypot(pts[i][0]-pts[i-1][0], pts[i][2]-pts[i-1][2]); len.push(tot); }
  return { pts, len, total: tot || 1 };
}
function lineHeadingAt(line, x, z) {
  const P = line.pts; let bi = 0, bd = 1e18;
  for (let i = 0; i < P.length; i++) { const d = (P[i][0]-x)**2 + (P[i][2]-z)**2; if (d < bd) { bd = d; bi = i; } }
  const a = P[bi], b = P[Math.min(bi + 1, P.length - 1)] === a ? P[Math.max(0, bi - 1)] : P[Math.min(bi + 1, P.length - 1)];
  return Math.atan2(-(b[2]-a[2]), b[0]-a[0]);
}
function atDist(line, d) {
  const { pts, len, total } = line; d = ((d % total) + total) % total;
  let lo = 0, hi = len.length - 1;
  while (lo < hi - 1) { const m = (lo + hi) >> 1; if (len[m] <= d) lo = m; else hi = m; }
  const a = pts[lo], b = pts[hi], seg = len[hi] - len[lo] || 1, t = (d - len[lo]) / seg;
  const p = [lerp(a[0],b[0],t), lerp(a[1],b[1],t), lerp(a[2],b[2],t)];
  return { p, head: Math.atan2(-(b[2]-a[2]), b[0]-a[0]) };
}

// ---- GL renderer ---------------------------------------------------------------------------
function Renderer(cv) {
  const gl = cv.getContext('webgl2', { antialias: true });
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw gl.getShaderInfoLog(o); return o; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, `#version 300 es
    in vec3 aPos; in vec2 aUv; in float aSh; uniform mat4 uMVP, uModel; out vec2 vUv; out float vSh;
    void main(){ vUv=aUv; vSh=aSh; gl_Position=uMVP*uModel*vec4(aPos,1.0); }`));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `#version 300 es
    precision mediump float; in vec2 vUv; in float vSh; uniform sampler2D uTex; uniform vec4 uCol; uniform float uFog; out vec4 o;
    void main(){ vec4 c = uCol.a > 0.0 ? uCol : texture(uTex, vUv); if (c.a < 0.5) discard; o = vec4(c.rgb * vSh, 1.0); }`));
  gl.linkProgram(prog); gl.useProgram(prog);
  const U = {}; ['uMVP','uModel','uTex','uCol','uFog'].forEach(n => U[n] = gl.getUniformLocation(prog, n));
  const loc = { pos: gl.getAttribLocation(prog, 'aPos'), uv: gl.getAttribLocation(prog, 'aUv'), sh: gl.getAttribLocation(prog, 'aSh') };
  gl.enable(gl.DEPTH_TEST);

  function buildBatches(mb, ts) {
    const out = [];
    for (const [key, arr] of mb.b) {
      const vao = gl.createVertexArray(), buf = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc.pos); gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 36, 0);
      gl.enableVertexAttribArray(loc.uv); gl.vertexAttribPointer(loc.uv, 2, gl.FLOAT, false, 36, 12);
      gl.enableVertexAttribArray(loc.sh); gl.vertexAttribPointer(loc.sh, 1, gl.FLOAT, false, 36, 20);
      let col = null, tex = null;
      if (typeof key === 'string' && key[0] === 'c') { const c = +key.slice(1) * 3, p = ts.pal; col = [p[c]/255, p[c+1]/255, p[c+2]/255, 1]; }
      else { const e = ts.tex[+key]; if (!e || !e.frames.length) continue;
        tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, e.w, e.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(e.frames[0].buffer));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      }
      out.push({ vao, n: arr.length / 9, col, tex });
    }
    return out;
  }
  function carMesh(objs, ts) {
    const mb = new GLV.MeshBuilder(ts);
    for (const o of objs) if (o.lod === 0 && !o.anim) mb.add(o, 0, 0, 0);
    return buildBatches(mb, ts);
  }
  const ident = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
  function drawBatches(batches, mvp, model) {
    gl.uniformMatrix4fv(U.uMVP, false, mvp); gl.uniformMatrix4fv(U.uModel, false, model || ident);
    for (const b of batches) {
      gl.bindVertexArray(b.vao);
      if (b.col) gl.uniform4fv(U.uCol, b.col);
      else { gl.uniform4f(U.uCol, 0,0,0,0); gl.bindTexture(gl.TEXTURE_2D, b.tex); }
      gl.drawArrays(gl.TRIANGLES, 0, b.n);
    }
  }
  function frame(sky) { const w = cv.width, h = cv.height; gl.viewport(0,0,w,h); gl.clearColor(sky[0],sky[1],sky[2],1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); }
  return { gl, buildBatches, carMesh, drawBatches, frame, aspect: () => cv.width / cv.height };
}

// ---- game ----------------------------------------------------------------------------------
let R, game = null;
const keys = new Set();
addEventListener('keydown', e => { const k = e.key.toLowerCase(); keys.add(k); if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)) e.preventDefault();
  if (k === 'escape') toMenu(); if (k === 'r' && game) resetCar(game); });
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));

function flash(txt, ms) { const f = $('flash'); f.textContent = txt; f.style.opacity = 1; clearTimeout(flash._t); flash._t = setTimeout(() => f.style.opacity = 0, ms || 1200); }

function resetCar(g) {
  g.car.lat = 0; g.car.v = 0;
  const sm = atDist(g.ref, g.car.s); g.car.x = sm.p[0]; g.car.z = sm.p[2]; g.car.h = sm.head;
  const gr = groundAt(g.world, g.car.x, g.car.z, null); g.car.y = gr ? gr.y : sm.p[1];
}

function startGame(trackIdx, carId, nOpp) {
  const tr = M.tracks[trackIdx], car = M.cars.rows[carId];
  $('stat').textContent = 'loading ' + tr.name + '…';
  loadTrack(tr).then(data => {
    $('stat').textContent = 'building world…';
    setTimeout(() => {
      mirrorData(data.geo, data.td);
      const world = buildWorld(data.geo, data.ts);
      const batches = R.buildBatches(world.mb, data.ts);
      const oppLines = (data.td.splines.OPP || []).map(sampleLine);
      const line0 = oppLines[0] || sampleLine({ knots: [[0, 0, 0, 0, 0, 0,0,0, 0,0,0]] });
      const nodes = [];
      // meshes: player + distinct opponent models
      const modelOf = id => car.vals[0];
      const playerMesh = R.carMesh(data.models[car.vals[0]] || [], data.ts);
      const oppModelNames = [];
      for (let i = 0; i < nOpp; i++) { let id = 0; const nm = 'AUTO0' + ((carId + 1 + i) % 7); oppModelNames.push(data.models[nm] ? nm : car.vals[0]); }
      const oppMeshCache = {};
      const oppMesh = nm => oppMeshCache[nm] || (oppMeshCache[nm] = R.carMesh(data.models[nm] || [], data.ts));
      const opps = [];
      for (let i = 0; i < nOpp; i++) {
        const line = oppLines[(i + 1) % Math.max(1, oppLines.length)] || line0;
        opps.push({ line, dist: (i + 1) * 2600, v: 0, mesh: oppMesh(oppModelNames[i]), x: 0, y: 0, z: 0, h: 0 });
      }
      const topSpd = +car.vals[2], accel = +car.vals[5], grip = +car.vals[4];
      const start = atDist(line0, 0);
      const g = {
        tr, car: { x: start.p[0], y: start.p[1], z: start.p[2], h: start.head, v: 0, s: 0, lat: 0, lap: 1, bestLap: null, lapStart: 0,
          TOP: topSpd, ACC: topSpd / 5 * (accel / 1000), GRIP: grip },
        ref: line0, mesh: playerMesh, world, batches, nodes, lines: oppLines, line0, opps, ts: data.ts,
        cam: { x: start.p[0], y: start.p[1] + 1500, z: start.p[2] + 4000 }, t0: performance.now(), sky: skyFor(tr) };
      g.car.s = 0; resetCar(g); g.car.lapStart = performance.now();
      game = g; $('menu').hidden = true; $('hud').hidden = false; $('help').hidden = false;
      $('field').textContent = nOpp + 1; $('best').textContent = '—';
      requestAnimationFrame(loop);
    }, 30);
  }).catch(e => { $('stat').textContent = 'error: ' + e.message; console.error(e); });
}

function skyFor(tr) { return tr.key === 'MAP4' ? [0.05, 0.06, 0.12] : tr.key === 'MAP6' ? [0.55, 0.45, 0.4] : [0.42, 0.56, 0.74]; }

function toMenu() { if (!game) return; game = null; $('menu').hidden = false; $('hud').hidden = true; $('help').hidden = true; $('stat').textContent = ''; }

// orientation matrix from heading + ground normal, placed at pos, scaled
function carMatrix(x, y, z, h, n, scale) {
  const F = [Math.cos(h), 0, -Math.sin(h)], up = n || [0,1,0];
  const fwd = norm(sub(F, [up[0]*dot(F,up), up[1]*dot(F,up), up[2]*dot(F,up)]));
  const back = [-fwd[0], -fwd[1], -fwd[2]];
  const right = norm(cross(up, back)), up2 = cross(back, right), s = scale;
  return [right[0]*s,right[1]*s,right[2]*s,0, up2[0]*s,up2[1]*s,up2[2]*s,0, back[0]*s,back[1]*s,back[2]*s,0, x,y,z,1];
}

const CAR_SCALE = 1.9, DT_MAX = 0.05;
let lastT = 0;
function loop(now) {
  if (!game) return;
  let dt = (now - lastT) / 1000; lastT = now; if (!(dt > 0)) dt = 0.016; if (dt > DT_MAX) dt = DT_MAX;
  step(game, dt); render(game); updateHud(game);
  requestAnimationFrame(loop);
}

function step(g, dt) {
  const c = g.car, ref = g.ref;
  const thr = keys.has('arrowup') || keys.has('w'), brk = keys.has('arrowdown') || keys.has('s');
  const steer = (keys.has('arrowleft') || keys.has('a') ? 1 : 0) - (keys.has('arrowright') || keys.has('d') ? 1 : 0);
  // lateral position across the road band (steer picks a line; it eases back to centre when released)
  const HW = 2400;
  c.lat += steer * 3000 * dt;
  if (!steer) c.lat *= Math.pow(0.15, dt);
  if (c.lat > HW) c.lat = HW; else if (c.lat < -HW) c.lat = -HW;
  const offroad = Math.abs(c.lat) > HW * 0.85;
  // longitudinal speed (loose arcade take on the traced accel / brake / drag)
  const topNow = c.TOP * (offroad ? 0.7 : 1);
  if (thr) c.v += c.ACC * dt;
  else c.v -= c.TOP * 0.05 * Math.sqrt(Math.max(c.v, 0) / c.TOP) * dt;
  if (brk) c.v -= c.TOP * 0.6 * dt;
  if (offroad) c.v -= c.TOP * 0.12 * dt;
  if (c.v > topNow) c.v -= c.TOP * 0.4 * dt;
  if (c.v < 0) c.v = 0;
  // advance along the reference racing line (always on the real road)
  c.s += c.v * dt;
  if (c.s >= ref.total) { c.s -= ref.total; c.lap++; const t = performance.now(), lm = t - c.lapStart; c.lapStart = t;
    if (c.bestLap == null || lm < c.bestLap) c.bestLap = lm; flash('LAP ' + c.lap, 1000); }
  const sm = atDist(ref, c.s), hd = sm.head, rx = -Math.sin(hd), rz = -Math.cos(hd);
  c.x = sm.p[0] + rx * c.lat; c.z = sm.p[2] + rz * c.lat; c.h = hd;
  const gr = groundAt(g.world, c.x, c.z, c.y || sm.p[1]);
  if (gr) { c.y = lerp(c.y, gr.y, 1 - Math.pow(0.0002, dt)); c.n = gr.n; }
  else { c.y = lerp(c.y, sm.p[1], 1 - Math.pow(0.05, dt)); c.n = [0,1,0]; }
  // opponents run their own racing lines; race position by lap-fraction completed
  const pf = (c.lap - 1) + c.s / ref.total;
  let ahead = 0;
  for (const o of g.opps) {
    o.v = lerp(o.v, o.line.total / 30, 1 - Math.pow(0.2, dt)); o.dist += o.v * dt;
    const os = atDist(o.line, o.dist); o.x = os.p[0]; o.z = os.p[2]; o.h = os.head;
    const og = groundAt(g.world, o.x, o.z, o.y || os.p[1]); o.y = og ? og.y : os.p[1]; o.n = og ? og.n : [0,1,0];
    if (o.dist / o.line.total > pf) ahead++;
  }
  c.pos = 1 + ahead;
  // chase camera
  const F2x = Math.cos(c.h), F2z = -Math.sin(c.h);
  const want = [c.x - F2x * 5200, c.y + 2300, c.z - F2z * 5200], k = Math.min(1, dt * 5);
  g.cam.x = lerp(g.cam.x, want[0], k); g.cam.y = lerp(g.cam.y, want[1], k); g.cam.z = lerp(g.cam.z, want[2], k);
}

function render(g) {
  const gl = R.gl; R.frame(g.sky);
  const c = g.car, eye = [g.cam.x, g.cam.y, g.cam.z], look = [c.x + Math.cos(c.h)*1400, c.y + 700, c.z - Math.sin(c.h)*1400];
  const proj = persp(0.95, R.aspect(), 200, 700000), view = lookAt(eye, look, [0,1,0]), mvp = mul(proj, view);
  R.drawBatches(g.batches, mvp, null);                                  // world
  R.drawBatches(g.mesh, mvp, carMatrix(c.x, c.y, c.z, c.h, c.n, CAR_SCALE));  // player
  for (const o of g.opps) R.drawBatches(o.mesh, mvp, carMatrix(o.x, o.y, o.z, o.h, o.n, CAR_SCALE));
}

function updateHud(g) {
  const c = g.car;
  $('kmh').textContent = Math.round(Math.max(0, c.v) * 340 / 21000);
  const ms = performance.now() - c.lapStart, m = Math.floor(ms / 60000), s = (ms % 60000) / 1000;
  $('time').textContent = m + ':' + s.toFixed(2).padStart(5, '0');
  $('lap').textContent = c.lap;
  $('best').textContent = c.bestLap == null ? '—' : (Math.floor(c.bestLap/60000) + ':' + ((c.bestLap%60000)/1000).toFixed(2).padStart(5,'0'));
  $('pos').textContent = c.pos || 1;
}

// ---- boot ----------------------------------------------------------------------------------
function resize() { const c = $('cv'), dpr = Math.min(2, window.devicePixelRatio || 1); c.width = innerWidth * dpr; c.height = innerHeight * dpr; }
addEventListener('resize', resize); resize();
R = Renderer($('cv'));

M.tracks.forEach((t, i) => $('selTrack').append(new Option((i + 1) + ' · ' + t.name, i)));
M.cars.rows.filter(c => c.menu).forEach(c => $('selCar').append(new Option(c.menu[0] + ' — ' + c.menu[2] + ' km/h', c.id)));
$('go').onclick = () => { $('go').disabled = true; startGame(+$('selTrack').value, +$('selCar').value, +$('selOpp').value); setTimeout(() => $('go').disabled = false, 1500); };
window.SCRGAME = () => game;   // for debugging
})();
