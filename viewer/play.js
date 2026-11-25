(function () {
'use strict';
const M = window.MANIFEST, GLV = window.GLV, SCR = window.SCR, FX = window.PLAYFX;
const $ = id => document.getElementById(id);
const DEG = Math.PI / 180;

// ---- small vec/mat helpers -----------------------------------------------------------------
const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const dot = (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
function persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2); return [t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]; }
function lookAt(e, c, u) { const z = norm(sub(e, c)), x = norm(cross(u, z)), y = cross(z, x);
  return [x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -dot(x,e),-dot(y,e),-dot(z,e),1]; }
function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c*4+r] = a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3]; return o; }
// the six cube-map face directions and up vectors (GL order +X -X +Y -Y +Z -Z), for the reflection probe
const PROBE_FACES = [{ d: [1,0,0], u: [0,-1,0] }, { d: [-1,0,0], u: [0,-1,0] }, { d: [0,1,0], u: [0,0,1] }, { d: [0,-1,0], u: [0,0,-1] }, { d: [0,0,1], u: [0,-1,0] }, { d: [0,0,-1], u: [0,-1,0] }];

// ---- data loading --------------------------------------------------------------------------
function loadTrack(tr) {
  return Promise.all([
    SCR.load(tr.variants.H.src, 'track:' + tr.key + 'H'),
    SCR.load('data/tex_' + tr.key + '.js', 'tex:' + tr.key),
    SCR.load(tr.data.normal.src, tr.data.normal.key),
    SCR.load(M.models.find(m => m.key === tr.key).src, 'models:' + tr.key),
  ]).then(([geo, traw, td, models]) => {
    const ts = GLV.decodeTexSet(traw); ts.raw = traw;
    // decodeTexSet makes palette index 0 transparent for every texture, but opaque world surfaces
    // (material type 16) use index 0 as a real colour (black); only cut-outs (type 64: trees, fences,
    // signs) should keep it transparent. Force type-16 fully opaque so solid faces don't become holes.
    for (const t of ts.tex) if (t.type === 16) for (const f of t.frames) for (let i = 3; i < f.length; i += 4) f[i] = 255;
    return { geo, ts, td, models };
  });
}

// ---- fix handedness: the data is X-mirrored vs WebGL; negate world X once -----------------
function mirrorData(geo, td, models) {
  if (models && !Object.prototype.hasOwnProperty.call(models, '_mir')) {      // car, obstacle and traffic models too
    Object.defineProperty(models, '_mir', { value: true });
    for (const k in models) for (const o of models[k]) { const v = o.v; for (let i = 0; i < v.length; i += 3) v[i] = -v[i]; if (o.pos) o.pos[0] = -o.pos[0];
      if (o.n) for (let i = 0; i < o.n.length; i += 3) o.n[i] = -o.n[i];
      if (o.anim) for (const a of o.anim) { a[1] = -a[1]; a[2] = -a[2]; a[3] = -a[3]; a[6] = -a[6]; a[9] = -a[9]; } }
  }
  if (!geo._mir) {
    geo._mir = true;
    for (const sec of geo.sections) for (const o of sec) {
      const v = o.v; for (let i = 0; i < v.length; i += 3) v[i] = -v[i];
      if (o.pos) o.pos[0] = -o.pos[0];
      if (o.anim) for (const a of o.anim) { a[1] = -a[1]; a[2] = -a[2]; a[3] = -a[3]; a[6] = -a[6]; a[9] = -a[9]; }   // frame matrices: S M S
    }
    for (const p of geo.place) { p[2] = -p[2]; p[5] = -p[5]; }        // mirrored world: the turn direction flips too
    for (const c of geo.centre || []) { c[1] = -c[1]; c[0] = -c[0]; }
    for (const e of geo.edge || []) { e[0] = -e[0]; e[2] = -e[2]; }   // walls: [x1,z1,x2,z2]
  }
  if (td && !td._mir) {
    td._mir = true;
    for (const name in td.splines) for (const sp of td.splines[name])
      for (const k of sp.knots) { k[1] = -k[1]; k[5] = -k[5]; k[8] = -k[8]; }
    for (const n in td.markers || {}) for (const m of td.markers[n]) m[5] = -m[5];
  }
}

// ---- world mesh + ground collision ---------------------------------------------------------
const CELL = 8192;
function buildWorld(geo, ts) {
  const mb = new GLV.MeshBuilder(ts);
  let cap = 1 << 16, TP = new Float32Array(cap * 9), TS = new Uint8Array(cap), nT = 0;
  const grid = new Map(), anims = [];
  const addTri = (a, b, c, surf) => {
    // drop near-vertical triangles: they are walls/billboards, not drivable ground
    const n = cross([b[0]-a[0],b[1]-a[1],b[2]-a[2]], [c[0]-a[0],c[1]-a[1],c[2]-a[2]]);
    const nl = Math.hypot(n[0],n[1],n[2]) || 1; if (Math.abs(n[1]/nl) < 0.35) return;
    if (nT >= cap) { cap *= 2; const p = new Float32Array(cap * 9); p.set(TP); TP = p; const s = new Uint8Array(cap); s.set(TS); TS = s; }
    const o = nT * 9; TP[o]=a[0];TP[o+1]=a[1];TP[o+2]=a[2];TP[o+3]=b[0];TP[o+4]=b[1];TP[o+5]=b[2];TP[o+6]=c[0];TP[o+7]=c[1];TP[o+8]=c[2]; TS[nT]=surf; nT++;
  };
  for (const p of geo.place) {
    const sec = geo.sections[p[0]]; if (!sec) continue;
    const ox = p[2], oy = p[3], oz = p[4], ang = p[5] * Math.PI / 1024, ca = Math.cos(ang), sa = Math.sin(ang);
    for (const o of sec) {
      if (o.lod !== 0) continue;
      if (o.anim) { anims.push({ o, ox, oy, oz, ang }); continue; }   // moving part: drawn with a matrix per frame
      mb.add(o, ox, oy, oz, ang);                                  // each piece is turned by its angle, then moved
      if (p[1] !== 1) continue;                                    // only the cell's first list (flag 1) is ground; the rest is scenery
      const q = o.pos || [0, 0, 0], v = o.v, surf = o.name && o.name[3] === 'e' ? 1 : 0;   // 4th letter 'e' = off-road code 0x65
      for (const f of o.f) {
        const idx = f.slice(3), W = idx.map(i => { const x = v[i*3] + q[0], z = v[i*3+2] + q[2]; return [x*ca - z*sa + ox, v[i*3+1] + q[1] + oy, z*ca + x*sa + oz]; });
        const tris = idx.length === 4 ? [[0,1,2],[0,2,3]] : [[0,1,2]];
        for (const t of tris) addTri(W[t[0]], W[t[1]], W[t[2]], surf);
      }
    }
  }
  for (let i = 0; i < nT; i++) {
    const o = i * 9, x0 = Math.min(TP[o],TP[o+3],TP[o+6]), x1 = Math.max(TP[o],TP[o+3],TP[o+6]),
      z0 = Math.min(TP[o+2],TP[o+5],TP[o+8]), z1 = Math.max(TP[o+2],TP[o+5],TP[o+8]);
    for (let cx = Math.floor(x0/CELL); cx <= Math.floor(x1/CELL); cx++)
      for (let cz = Math.floor(z0/CELL); cz <= Math.floor(z1/CELL); cz++) {
        const k = cx + ',' + cz; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i);
      }
  }
  return { mb, TP, TS, nT, grid, anims };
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

// ---- road-edge walls (containment) ---------------------------------------------------------
// geo.edge entries are [x1,z1,x2,z2] wall segments that chain head-to-tail along both track sides.
function buildWalls(geo) {
  const segs = [], grid = new Map();
  for (const e of geo.edge || []) {
    const s = { ax: e[0], az: e[1], bx: e[2], bz: e[3] }; const i = segs.length; segs.push(s);
    const L = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1; s.mx = (s.ax + s.bx) / 2; s.mz = (s.az + s.bz) / 2; s.nx = (s.bz - s.az) / L; s.nz = -(s.bx - s.ax) / L;   // edge node = the middle; normal of its line
    const x0 = Math.min(s.ax, s.bx), x1 = Math.max(s.ax, s.bx), z0 = Math.min(s.az, s.bz), z1 = Math.max(s.az, s.bz);
    for (let cx = Math.floor(x0/CELL); cx <= Math.floor(x1/CELL); cx++)
      for (let cz = Math.floor(z0/CELL); cz <= Math.floor(z1/CELL); cz++) {
        const k = cx + ',' + cz; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i);
      }
  }
  return { segs, grid };
}
// nearest edge node (segment middle) in the 3 x 3 map cells around a point [code 0x120C0]
function nearestEdge(walls, x, z) {
  let best = null, bd = 1e18;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const a = walls.grid.get((Math.floor(x/CELL)+dx) + ',' + (Math.floor(z/CELL)+dz)); if (!a) continue;
    for (const i of a) { const s = walls.segs[i], d = (s.mx - x) ** 2 + (s.mz - z) ** 2; if (d < bd) { bd = d; best = s; } }
  }
  return best;
}
// push the car circle (x,z,R) out of any wall it overlaps; returns {hit, nx, nz} of the deepest push
function wallPush(walls, x, z, R) {
  let out = null, worst = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const a = walls.grid.get((Math.floor(x/CELL)+dx) + ',' + (Math.floor(z/CELL)+dz)); if (!a) continue;
    for (const i of a) {
      const s = walls.segs[i], ex = s.bx - s.ax, ez = s.bz - s.az, L2 = ex*ex + ez*ez || 1;
      let t = ((x - s.ax)*ex + (z - s.az)*ez) / L2; t = clamp(t, 0, 1);
      const px = s.ax + ex*t, pz = s.az + ez*t, dx2 = x - px, dz2 = z - pz, d = Math.hypot(dx2, dz2);
      if (d < R) { const pen = R - d; if (pen > worst) { worst = pen; const n = d > 1e-3 ? [dx2/d, dz2/d] : [ez, -ex];
        const nl = Math.hypot(n[0], n[1]) || 1; out = { pen, nx: n[0]/nl, nz: n[1]/nl }; } }
    }
  }
  return out;
}

// ---- reference / opponent racing lines -----------------------------------------------------
function sampleLine(sp) {                      // -> {pts, len, total, kf}
  // [code 0x1D55C, 0x22378, 0x1E7B4] the lines are quadratic B-splines over the knots' two control points: from knot A to the
  // next knot B there are two halves, with control points C1(A), C2(A), C1(B) and then C2(A), C1(B), C2(B);
  // point = 0.5(1-t)^2 p0 + (1 - that - 0.5 t^2) p1 + 0.5 t^2 p2. The knot's own point is not used for the position (it lies
  // about midway between its two control points). Height runs evenly from A's third value to B's.
  const K = sp.knots, pts = []; if (K.length < 2) { const k = K[0] || [0,0,0,0]; return { pts: [[k[1], k[3], k[2]]], len: [0], total: 1, kf: [0] }; }
  const start = sp.flag < K.length ? sp.flag : 0;   // the header's second word is the knot the line starts on (the grid)
  let cur = start, guard = 0; const HALF = 16, kf = [];
  do {
    const nx = K[cur][4], a = K[cur], b = K[nx]; if (!b) break;
    kf.push(a[3] & 1);   // [code 0x1D4BD] the knot's third value: bit 0 = cars lean on this stretch
    const cp = [[a[5], a[6]], [a[8], a[9]], [b[5], b[6]], [b[8], b[9]]];
    for (let h = 0; h < 2; h++) for (let q = 0; q < HALF; q++) { const t = q / HALF, b0 = 0.5 * (1 - t) * (1 - t), b2 = 0.5 * t * t, b1 = 1 - b0 - b2;
      pts.push([b0 * cp[h][0] + b1 * cp[h + 1][0] + b2 * cp[h + 2][0], a[3] + (b[3] - a[3]) * (h + t) * 0.5, b0 * cp[h][1] + b1 * cp[h + 1][1] + b2 * cp[h + 2][1]]); }
    cur = nx;
  } while (cur !== start && ++guard < 4000);
  pts.push(pts[0].slice());                     // close the loop so atDist doesn't jump across the last chord
  const len = [0]; let tot = 0;
  for (let i = 1; i < pts.length; i++) { tot += Math.hypot(pts[i][0]-pts[i-1][0], pts[i][2]-pts[i-1][2]); len.push(tot); }
  return { pts, len, total: tot || 1, kf };
}
function atDist(line, d) {
  const { pts, len, total } = line; d = ((d % total) + total) % total;
  let lo = 0, hi = len.length - 1;
  while (lo < hi - 1) { const m = (lo + hi) >> 1; if (len[m] <= d) lo = m; else hi = m; }
  const a = pts[lo], b = pts[hi], seg = len[hi] - len[lo] || 1, t = (d - len[lo]) / seg;
  const p = [lerp(a[0],b[0],t), lerp(a[1],b[1],t), lerp(a[2],b[2],t)];
  return { p, head: Math.atan2(-(b[2]-a[2]), b[0]-a[0]), i: lo };
}
// windowed nearest index on a line (tracks progress without global jumps at crossovers).
// Window is in samples; with 32 samples/segment (~190 units each) this covers a wide arc both ways.
function nearestIdx(line, x, z, from) {
  const P = line.pts, n = P.length; let bi = from, bd = 1e18;
  for (let j = -40; j <= 220; j++) { const i = ((from + j) % n + n) % n;
    const d = (P[i][0]-x)**2 + (P[i][2]-z)**2; if (d < bd) { bd = d; bi = i; } }
  return bi;
}
// full search — used when (re)placing the car, where there is no previous index to window around
function nearestIdxAll(line, x, z) {
  const P = line.pts; let bi = 0, bd = 1e18;
  for (let i = 0; i < P.length; i++) { const d = (P[i][0]-x)**2 + (P[i][2]-z)**2; if (d < bd) { bd = d; bi = i; } }
  return bi;
}

// ---- GL renderer ---------------------------------------------------------------------------
function Renderer(cv) {
  const gl = cv.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false });
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw gl.getShaderInfoLog(o); return o; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, `#version 300 es
    in vec3 aPos; in vec2 aUv; in float aSh; in vec3 aN; uniform mat4 uMVP, uModel, uView; uniform vec3 uEnv; out vec2 vUv; out float vSh;
    void main(){ vec4 w = uModel*vec4(aPos,1.0); vUv=aUv; vSh=aSh;
      if (uEnv.x > 0.5) {            // reflection texture: mirror the line of sight on the vertex normal, in camera space; side and depth parts pick the texel
        vec3 e = normalize((uView*w).xyz), n = mat3(uView)*mat3(uModel)*aN, r = 2.0*dot(e,n)*n - e;
        vUv = (vec2(127.0*r.x, 127.0*r.z) + 127.0 - uEnv.yz) / 256.0; }
      gl_Position=uMVP*w; }`));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `#version 300 es
    precision mediump float; in vec2 vUv; in float vSh; uniform sampler2D uTex; uniform vec4 uCol; uniform float uShade; out vec4 o;
    void main(){ vec4 c = uCol.a > 0.0 ? uCol : texture(uTex, vUv); if (uShade < 0.5 && c.a < 0.5) discard;
      o = uShade > 0.5 ? c : vec4(c.rgb * vSh, 1.0); }`));            // no distance fog — the whole track draws (the user asked not to cap depth)
  gl.linkProgram(prog); gl.useProgram(prog);
  const U = {}; ['uMVP','uModel','uTex','uCol','uShade','uView','uEnv'].forEach(n => U[n] = gl.getUniformLocation(prog, n));
  const loc = { n: gl.getAttribLocation(prog, 'aN'), pos: gl.getAttribLocation(prog, 'aPos'), uv: gl.getAttribLocation(prog, 'aUv'), sh: gl.getAttribLocation(prog, 'aSh') };
  const fx = FX.create(gl, loc);
  gl.enable(gl.DEPTH_TEST);
  // Faces are one-sided: signs carry a second, mirrored face for their back. Drawing both made them flicker.
  // The data is mirrored in X for display, which reverses the winding, so the faces to drop are GL's "front" ones.
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);

  // [code] type-224 textures (car shadow, tyre smoke) hold shade-table rows, not colours. Read from the .SMG tables (the same on
  // every track): a row mixes what is behind it with one colour. Rows 0-31 go to white (31 = all white), rows 32-47 to black
  // (47 = black), rows 48-63 to an orange (255, 203, 40). Rows 0, 32 and 48 change nothing.
  const shadeMix = r => r >= 48 ? [(r - 48) / 15, 255, 203, 40] : r >= 32 ? [(r - 32) / 15, 0, 0, 0] : [r / 31, 255, 255, 255];
  function mkTex(w, h, px, smooth) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, smooth ? gl.CLAMP_TO_EDGE : gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, smooth ? gl.CLAMP_TO_EDGE : gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST); return t; }
  function buildBatches(mb, ts) {
    const out = [];
    for (const [key, arr] of mb.b) {
      const vao = gl.createVertexArray(), buf = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc.pos); gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 36, 0);
      gl.enableVertexAttribArray(loc.uv); gl.vertexAttribPointer(loc.uv, 2, gl.FLOAT, false, 36, 12);
      gl.enableVertexAttribArray(loc.sh); gl.vertexAttribPointer(loc.sh, 1, gl.FLOAT, false, 36, 20);
      if (loc.n >= 0) { gl.enableVertexAttribArray(loc.n); gl.vertexAttribPointer(loc.n, 3, gl.FLOAT, false, 36, 24); }
      let col = null, texs = null, mips = null, seq = null, shade = 0;
      if (typeof key === 'string' && key[0] === 'c') { const c = +key.slice(1) * 3, p = ts.pal; col = [p[c]/255, p[c+1]/255, p[c+2]/255, 1]; }
      else { const e = ts.tex[+key]; if (!e || !e.frames.length) continue; seq = e.seq || null;
        if (e.type === 224 && ts.raw) {            // shade texture: the pixels are shade-table rows, turned into a brightness factor
          const raws = ts.raw.tex[+key].f.map(f => atob(f)); shade = 1;
          texs = raws.map(src => { const px = new Uint8Array(e.w * e.h * 4);     // colour x amount, and how much of the background stays
            for (let i = 0; i < src.length; i++) { const [t, r, g, b] = shadeMix(src.charCodeAt(i) & 63);
              px[i*4] = Math.round(r * t); px[i*4+1] = Math.round(g * t); px[i*4+2] = Math.round(b * t); px[i*4+3] = Math.round(255 * (1 - t)); }
            return mkTex(e.w, e.h, px, true); });
        } else { texs = e.frames.map(fr => mkTex(e.w, e.h, new Uint8Array(fr.buffer), false)); mips = e.frames.map(fr => fx.mipTex(e.w, e.h, new Uint8Array(fr.buffer))); }
      }
      out.push({ vao, n: arr.length / 9, col, texs, mips, seq, shade, env: !col && ts.tex[+key].type === 160 });
    }
    return out;
  }
  function carMesh(objs, ts) {
    const mb = new GLV.MeshBuilder(ts);
    for (const o of objs) if (o.lod === 0 && !o.anim) mb.add(o, 0, 0, 0);
    return buildBatches(mb, ts);
  }
  // animated scenery parts: own batches plus a model matrix per frame (frame matrix, then the placement's turn and position)
  function animMeshes(list, ts) {
    return list.map(a => { const mb = new GLV.MeshBuilder(ts); mb.add(Object.assign({}, a.o, { anim: null, pos: null }), 0, 0, 0);
      const F = a.o.anim, ca = Math.cos(a.ang), sa = Math.sin(a.ang), q = 16383, r = (x, y, z, s) => [(x*ca - z*sa) / s, y / s, (z*ca + x*sa) / s];
      return { batches: buildBatches(mb, ts), matrix: ph => { const m = F[Math.min(F.length - 1, Math.floor(F.length * ph))], t = r(m[9], m[10], m[11], 1);
        return [...r(m[0], m[1], m[2], q), 0, ...r(m[3], m[4], m[5], q), 0, ...r(m[6], m[7], m[8], q), 0, t[0] + a.ox, t[1] + a.oy, t[2] + a.oz, 1]; } }; });
  }
  const ident = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
  // phase 0..1 picks the texture frame (n x phase, as in the game): scenery runs 4 loops per 3.33 s, cars use a fixed phase
  // reflection textures (type 160) take their own phase: the marker zone's reflection picture
  let viewM = null; function setView(v) { viewM = v; }
  function drawBatches(batches, mvp, model, phase, envPhase, envOff) {
    if (FX.S.on) { fx.add(batches, model, phase, envPhase, envOff); return; }   // enhanced graphics: collected, drawn by fx.flush
    gl.useProgram(prog);
    if (viewM) gl.uniformMatrix4fv(U.uView, false, viewM);
    gl.uniformMatrix4fv(U.uMVP, false, mvp); gl.uniformMatrix4fv(U.uModel, false, model || ident);
    for (let pass = 0; pass < 2; pass++) for (const b of batches) {
      if ((b.shade ? 1 : 0) !== pass) continue;
      gl.bindVertexArray(b.vao);
      if (b.col) gl.uniform4fv(U.uCol, b.col);
      else { const n = b.seq ? b.seq.length : b.texs.length, k = Math.min(n - 1, Math.floor(n * ((b.env ? envPhase : phase) || 0))), fi = b.seq ? b.seq[k] : k;
        gl.uniform4f(U.uCol, 0,0,0,0); gl.uniform3f(U.uEnv, b.env && viewM ? 1 : 0, envOff ? envOff[0] : 0, envOff ? envOff[1] : 0); gl.bindTexture(gl.TEXTURE_2D, b.texs[Math.min(b.texs.length - 1, fi)]); }
      if (b.shade) { gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false); gl.uniform1f(U.uShade, b.shade); }
      gl.drawArrays(gl.TRIANGLES, 0, b.n);
      if (b.shade) { gl.enable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true); gl.uniform1f(U.uShade, 0); }
    }
  }
  function frame() { gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); }
  return { gl, fx, buildBatches, carMesh, animMeshes, drawBatches, setView, frame, aspect: () => cv.width / cv.height };
}

// ---- game ----------------------------------------------------------------------------------
// Constants below marked [code] are read from STARTH.EXE (addresses in README.md).
const TICK = 1 / 60;                 // fixed physics step (the game uses the frame time, capped at 50 fps tables)
const REF_FPS = 30;                  // per-tick effects in the code (not scaled by dt) are applied as if at this rate
const GEAR_FACTOR = [5, 3.5, 2, 0.95, 0.78, 0.72];                       // [code] 0x101D8C
const CAMS = [ { dist: 1300, up: 300, pitch: -0.18850 },                 // [code] F3 close chase
               { dist: 1700, up: 300, pitch: -0.12566 },                 // [code] F4 far chase
               { incar: true },                                          // [code] F1 in-car, full screen
               { incar: true, cockpit: true } ];                         // [code] F2 in-car with the cockpit: the view is the top 264 of 400 rows
// [code] 0x15720: smoothing table, factor = (0.5 + 0.005 i)^(50/fps); x = (x - target) * factor + target
const ease = (x, t, i, dt) => (x - t) * Math.pow(0.5 + 0.005 * i, 50 * dt) + t;
const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const easeAng = (x, t, i, dt) => t + wrapPi(x - t) * Math.pow(0.5 + 0.005 * i, 50 * dt);

let R, game = null, lastT = 0, acc = 0, cheatBuf = '';
const keys = new Set();
// ---- controls: six actions as in the game's CONTROLS.CFG (throttle, brake, left, right, gear up, gear down), each bound to a
// key, a pad button or half of a pad axis. The game's own default gear keys are Alt and Ctrl; A and Z are used here because
// Ctrl with the arrow keys belongs to the system on a Mac.
const ACTIONS = [['thr', 'Throttle'], ['brk', 'Brake'], ['left', 'Steer left'], ['right', 'Steer right'], ['up', 'Gear up'], ['down', 'Gear down']];
const DEF_BIND = { thr: { k: 'ArrowUp' }, brk: { k: 'ArrowDown' }, left: { k: 'ArrowLeft' }, right: { k: 'ArrowRight' }, up: { k: 'KeyA' }, down: { k: 'KeyZ' } };
const PAD_DEF = { thr: { b: 7 }, brk: { b: 6 }, left: { a: 0, s: -1 }, right: { a: 0, s: 1 }, up: { b: 5 }, down: { b: 4 } };   // standard pad: triggers, left stick, shoulders
let BIND = JSON.parse(JSON.stringify(DEF_BIND)), rebinding = null;
try { const sv = JSON.parse(localStorage.getItem('screamer-controls') || 'null'); if (sv) for (const [a] of ACTIONS) if (sv[a]) BIND[a] = sv[a]; } catch (e) {}
const pad = () => { try { for (const p of navigator.getGamepads ? navigator.getGamepads() : []) if (p && p.connected) return p; } catch (e) {} return null; };
function bindVal(b, p) { if (!b) return 0; if (b.k) return keys.has(b.k) ? 1 : 0; if (!p) return 0;
  if (b.b != null) { const q = p.buttons[b.b]; return q ? (q.value || (q.pressed ? 1 : 0)) : 0; }
  const v = (p.axes[b.a] || 0) * b.s; return v > 0.08 ? Math.min(1, (v - 0.08) / 0.92) : 0; }
function ctl(a, p) { const v = bindVal(BIND[a], p); return p && BIND[a].k ? Math.max(v, bindVal(PAD_DEF[a], p)) : v; }   // a connected pad works without set-up
const bindName = b => b.k ? b.k.replace(/^Key|^Digit/, '').replace('Arrow', 'Arrow ') : b.b != null ? 'Pad button ' + b.b : 'Pad axis ' + b.a + (b.s > 0 ? ' +' : ' −');
function ctlPanel() { const box = $('ctlRows'); box.innerHTML = '';
  for (const [a, label] of ACTIONS) { const bt = document.createElement('button'); bt.type = 'button';
    bt.style.cssText = 'padding:6px;border-radius:6px;border:1px solid #ffffff22;background:' + (rebinding === a ? '#ff6a3d' : '#151a24') + ';color:#e8edf5;cursor:pointer;text-align:left';
    bt.textContent = label + ': ' + (rebinding === a ? 'press…' : bindName(BIND[a])); bt.onclick = () => { rebinding = a; padBase = null; ctlPanel(); requestAnimationFrame(padListen); }; box.append(bt); }
  $('padStat').textContent = pad() ? 'Pad connected.' : 'No pad seen yet (press a button on it).'; }
function setBind(a, b) { BIND[a] = b; rebinding = null; try { localStorage.setItem('screamer-controls', JSON.stringify(BIND)); } catch (e) {} ctlPanel(); }
let padBase = null;
function padListen() { if (!rebinding) return; const p = pad();
  if (p) { if (!padBase) padBase = { b: p.buttons.map(q => q.value), a: p.axes.slice() };
    for (let i = 0; i < p.buttons.length; i++) if (p.buttons[i].value > 0.6 && padBase.b[i] < 0.3) return setBind(rebinding, { b: i });
    for (let i = 0; i < p.axes.length; i++) if (Math.abs(p.axes[i]) > 0.6 && Math.abs(padBase.a[i]) < 0.3) return setBind(rebinding, { a: i, s: Math.sign(p.axes[i]) }); }
  requestAnimationFrame(padListen); }
addEventListener('gamepadconnected', () => { if (!$('ctl').hidden) ctlPanel(); });

addEventListener('keydown', e => { const k = e.code;
  if (rebinding) { e.preventDefault(); if (k === 'Escape') { rebinding = null; ctlPanel(); } else setBind(rebinding, { k }); return; }
  if (!e.repeat) keys.add(k);
  if (!game) return; const g = game;
  if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !ACTIONS.some(([a]) => BIND[a].k === k) && gfxKey(k)) { e.preventDefault(); return; }
  if (k.startsWith('Arrow') || k === 'Space' || k.startsWith('Alt') || ACTIONS.some(([a]) => BIND[a].k === k)) e.preventDefault();
  if (e.repeat) return;
  if (g.state === 'again') {                                             // [code 0x21B04] PLAY AGAIN?: up/left = yes, down/right = no, Enter takes it, Esc = no
    const was = g.sel; if (k === 'ArrowUp' || k === 'ArrowLeft') g.sel = 0; if (k === 'ArrowDown' || k === 'ArrowRight') g.sel = 1;
    if (g.sel !== was) play('CLICK');
    if (k === 'Escape') g.sel = 1;
    if (k === 'Enter' || k === 'NumpadEnter' || k === 'Escape') { if (g.sel === 0) { const p = g.params; game = null; stopSounds(); startGame(...p); } else toMenu(); }
    return; }
  if (g.state === 'standings') { const s = g.stand, was = s.sel;
    if (k === 'ArrowLeft' || k === 'ArrowUp') s.sel = Math.max(0, s.sel - 1);
    else if (k === 'ArrowRight' || k === 'ArrowDown') s.sel = Math.min(s.opts.length - 1, s.sel + 1);
    if (s.sel !== was) play('CLICK');
    if (k === 'Enter' || k === 'NumpadEnter') standChoose(g);
    else if (k === 'Escape') { s.sel = s.opts.length - 1; standChoose(g); }
    return; }
  if (g.paused) { cdKey(g, k); return; }                                 // the CD player grabs the keys while it is open
  if (k === 'Escape') { g.state = 'again'; g.sel = 0; return; }           // [code 0x212BE] Esc ends the race and brings up the question
  if (k === 'KeyP') { g.paused = true; g.cd = g.cd || { sel: 0, mode: 0, disc: true, pressUntil: 0 }; }   // [code 0x2124F] P opens the CD player
  if (k === 'KeyM') g.mapZoom = (g.mapZoom + 1) % 4;                     // [code 0x2126D] M steps the map through off and three sizes
  if (k === 'KeyR') respawn(g); if (k === 'KeyC') g.camMode = (g.camMode + 1) % CAMS.length; });
addEventListener('keyup', e => keys.delete(e.code));
// ---- graphics switch (not part of the game): V changes between classic and enhanced, 1-9 and 0 switch single enhancements
function gfxSet(k, v) { FX.S[k] = v; FX.save(); gfxPanel(); }
function gfxToast(text) { const e = $('cheat'); e.textContent = text; e.style.opacity = '1'; clearTimeout(e._t); e._t = setTimeout(() => { e.style.opacity = '0'; }, 1800); }
function gfxKey(k) {
  if (k === 'KeyV') { gfxSet('on', !FX.S.on); gfxToast('Graphics: ' + (FX.S.on ? 'enhanced' : 'classic')); return true; }
  const m = /^Digit([0-9])$/.exec(k), it = m ? FX.LIST[(+m[1] + 9) % 10] : k === 'KeyG' ? FX.LIST.find(x => x[0] === 'glass') : null; if (!it) return false;
  if (!FX.S.on) { gfxToast('Press V for enhanced graphics first'); return true; }
  gfxSet(it[0], !FX.S[it[0]]); gfxToast((m ? m[1] : 'G') + ' · ' + it[1] + ': ' + (FX.S[it[0]] ? 'on' : 'off')); return true; }
function gfxPanel() { $('selGfx').value = FX.S.on ? '1' : '0'; const box = $('gfxRows'); box.replaceChildren();
  FX.LIST.forEach(([k, name], i) => { const l = document.createElement('label'), c = document.createElement('input'); c.type = 'checkbox'; c.checked = FX.S[k]; c.disabled = !FX.S.on; c.onchange = () => gfxSet(k, c.checked);
    l.append(c, ' ' + (k === 'glass' ? 'G' : (i + 1) % 10) + ' · ' + name); box.append(l); }); }
$('selGfx').onchange = () => gfxSet('on', $('selGfx').value === '1'); gfxPanel();
addEventListener('blur', () => keys.clear());



// ---- sound: samples from SOUND.DAT; which effect is which comes from SFXSBASE.DTR (index order) and the calls in the code
const SND = { on: true, a: {}, q: [], cur: null, quiet: 0, n: {}, opp: [], spot: [], vol: { CD: 14, FX: 31, MU: 16 } };   // [CD player] volumes 0..31; CD 14 = the old 0.45 music level
const VOL = { SKIDFX: 0.5625, CRASH: 1, AUTOMOTO: 0.5, AUTOGALL: 0.617, WALLH1: 1, HIT_0: 1, DENTONE: 1, CLICK: 1 };   // [SFXSBASE.DTR] volume column / 0x7fff; nothing in the code changes them
function snd(name, loop) { if (!SND.a[name]) { const a = new Audio(SCR.url('snd/' + name + '.wav')); a.loop = !!loop; a.preservesPitch = false; SND.a[name] = a; } return SND.a[name]; }
function play(name, vol) { if (!SND.on) return null; try { const a = snd(name); a.currentTime = 0; a.volume = (vol == null ? (VOL[name] || 0.9) : vol) * SND.vol.FX / 31; a.play().catch(() => {}); return a; } catch (e) { return null; } }
function loopSnd(name, on, vol, rate) { const a = snd(name, true);
  if (!SND.on || !on) { if (!a.paused) a.pause(); return; }
  a.volume = vol * SND.vol.FX / 31; if (rate) a.playbackRate = clamp(rate, 0.25, 4); if (a.paused) a.play().catch(() => {}); }
function stopSounds() { for (const k in SND.a) SND.a[k].pause(); for (const v of SND.opp) { v.a.pause(); v.o = null; } for (const a of SND.spot) a.pause(); SND.spot.length = 0; SND.q.length = 0; SND.cur = null; if (SND.music) { SND.music.pause(); SND.music = null; } }
// [code] speech queue: a line plays when nothing is speaking and the silence has lasted its gap; smallest gap first; no duplicates
const SPEECH_N = { CONES: 3, ALL: 3, CHECK: 1, LAP: 1, NEWLAP: 3, LEAD: 3, LOSLEA: 3, BAD: 3, HURRY: 3, NOTIME: 2, BEND: 3, CRASH: 3, WIN: 3, LOSE: 3, BACK: 2, STOP: 2, SKID: 2, HITCAR: 2, LAPPED: 1 };
// [code 0x247FC] a line is dropped if the same one is waiting or being spoken; otherwise it joins the end of the queue.
// gap = the silence that must follow the previous line before this one may start.
function say(base, gap, fixed) { if (!SND.on || SND.curBase === base || SND.q.some(x => x.base === base)) return;
  let name = base; if (fixed == null && SPEECH_N[base]) { const i = SND.n[base] = ((SND.n[base] == null ? (Math.random() * 3 | 0) : SND.n[base]) + 1) % SPEECH_N[base]; name = base + i; } else if (fixed != null) name = base + fixed;
  SND.q.push({ base, name, gap }); }
// [code 0x24880] one line at a time; lines with no gap jump the queue, the rest keep their order
function speech(dt) { if (SND.cur && !SND.cur.ended && !SND.cur.paused) return;
  if (SND.cur) { SND.cur = null; SND.curBase = null; SND.quiet = 0; }
  SND.quiet += dt; if (!SND.q.length) return;
  let k = -1; SND.q.forEach((e, i) => { if (e.gap < 0.01 && (k < 0 || e.gap < SND.q[k].gap)) k = i; }); if (k > 0) { const e = SND.q[k]; SND.q[k] = SND.q[0]; SND.q[0] = e; }
  if (SND.quiet < SND.q[0].gap) return; const e = SND.q.shift(); SND.cur = play(e.name, 1); SND.curBase = e.base; }
// [code 0x24C4C, 0x24CC8] remark timers: "held" fires once after the condition has lasted and re-arms when it ends; "every" repeats
function held(T, cond, ev, hold, dt) { if (!cond) { T[ev] = 0; return false; } if (T[ev] == null) T[ev] = 0; if (T[ev] < 0) return false;
  T[ev] += dt; if (T[ev] >= hold) { say(ev, 0.7); T[ev] = -1; return true; } return false; }
function every(T, cond, ev, period, dt) { if (!cond) { T[ev] = 0; return; } T[ev] = (T[ev] || 0) + dt; if (T[ev] >= period) { say(ev, 0.7); T[ev] = 0; } }
// [code 0x1821C, 0x195B7, 0x1DEEA] progress = 100 x lap + number of the last marker + how far towards the next one (whole steps of 20 units)
function progOf(Mk, lap, i, x, z) { const n = Mk.length; if (!n) return 0; const a = Mk[i % n], b = Mk[(i + 1) % n];
  const den = Math.trunc(Math.hypot(b[5] - a[5], b[7] - a[7]) * 0.05), num = Math.trunc(Math.hypot(x - a[5], z - a[7]) * 0.05);
  return 100 * lap + i + (den ? num / den : 0); }

// ---- race setup ---------------------------------------------------------------------------
function startGame(trackIdx, carId, nOpp, nLaps, diff, mode, champ) {
  const tr = M.tracks[trackIdx], car = M.cars.rows[carId];
  $('stat').textContent = 'loading ' + tr.name + '…';
  loadTrack(tr).then(data => {
    $('stat').textContent = 'building world…';
    setTimeout(() => {
      try { build(data, tr, trackIdx, car, nOpp, nLaps, diff || 'B', mode || 'race', champ || null); }
      catch (e) { $('stat').textContent = 'error: ' + e.message; console.error(e); $('go').disabled = false; }
    }, 30);
  }).catch(e => { $('stat').textContent = 'error: ' + e.message; console.error(e); $('go').disabled = false; });
}

// [code 0x13C41] wheel slots (front left, rear left, front right, rear right), wheelbase, track width and the
// body rectangle, all taken from the model. Model axes: x to the right, z to the back.
function carGeom(objs) {
  let zf = -445, zr = 490, tx = 226;
  for (const o of objs || []) { if (o.lod !== 0) continue;
    if (o.pos && /^f[lr]/.test(o.name)) { zf = o.pos[2]; tx = Math.abs(o.pos[0]); }
    else if (o.pos && /^[rb][lr]/.test(o.name)) zr = o.pos[2]; }
  const wheels = [[-tx, zf], [-tx, zr], [tx, zf], [tx, zr]].map(w => ({ lx: w[0], lz: w[1], h: 0, off: false, s38: 0, s40: 0, t: 0, s: 0 }));
  // [code 0x139B2, 0x13C10, 0x1449A, 0x146B6] the body corners are the wheel positions moved 250 forward (front) or 150 back (rear);
  // the two collision circles sit a quarter of that length in from each end, and their radius is a quarter of it
  const z0 = zf - 250, z1 = zr + 150, q = Math.trunc((z1 - z0) / 4);
  const corners = [[-tx, z0], [-tx, z1], [tx, z0], [tx, z1]];
  return { wheels, corners, WB: zr - zf, TRACK: 2 * tx, cOffs: [-(z0 + q), -(z1 - q)], cR: q };   // circle centres as distances ahead of the car's origin
}

function tableRows(td, tr, name) { const t = (td.tables || []).find(t => t.name === tr.key + 'DAT.DTR'), s = t && (t.sections || []).find(s => s.name === name);
  return s ? s.rows.filter(r => r.v).map(r => r.v) : []; }

// Time Attack ghosts [code 0x1B974, 0x1BA4C]: the game keeps one file per circuit (replays\MAPn.ATK); here one entry per circuit in the browser's storage
const ATK = {};
function atkLoad(key) { if (ATK[key] !== undefined) return ATK[key]; try { ATK[key] = JSON.parse(localStorage.getItem('screamer-atk-' + key) || 'null'); } catch (e) { ATK[key] = null; } return ATK[key]; }
function atkSave(key, gh) { ATK[key] = gh; try { localStorage.setItem('screamer-atk-' + key, JSON.stringify(gh)); } catch (e) {} }
// [code 0x22744] ghost position between samples: a cubic Bezier from p1 to p2 whose inner points lie a third of the way along the neighbours' directions
function ghostSpline(p0, p1, p2, p3, u) { const out = [0, 0, 0], d = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]) / 3;
  const la = Math.hypot(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]), lb = Math.hypot(p1[0] - p3[0], p1[1] - p3[1], p1[2] - p3[2]);
  for (let k = 0; k < 3; k++) { const B = p1[k] + (la ? Math.trunc((p2[k] - p0[k]) * d / la) : 0), C = p2[k] + (lb ? Math.trunc((p1[k] - p3[k]) * d / lb) : 0);
    out[k] = Math.trunc((p2[k] - 3 * C + 3 * B - p1[k]) * u * u * u + (3 * C - 6 * B + 3 * p1[k]) * u * u + (3 * B - 3 * p1[k]) * u + p1[k]); }
  return out; }
// ---- championship -------------------------------------------------------------------------
// [code 0x1022BC, 0x1021F0, 0x29BAC, 0x293A8] four leagues, each the six circuits in order over three laps; places 1-3 score
// 9 / 7 / 5; a league is won with 42 / 46 / 50 / 54 points and a top-three finish in every race; the Bullet league needs every race
// won and gives the rivals car 12. A lost race is retried with RESUME. Progress is kept in the browser like the game's saved stage.
const LEAGUES = [{ name: 'ROOKIE', table: 'A', need: 42 }, { name: 'AMATEUR', table: 'B', need: 46 }, { name: 'PRO', table: 'C', need: 50 }, { name: 'BULLET', table: 'D', need: 54, bullet: true }];
const CH_PTS = [0, 9, 7, 5];                                             // [code 0x1021F0] points for places 1, 2, 3; 0 otherwise
const CH = (() => {                                                      // CHAMP.TXT: strings in groups separated by '#', comment lines (*...) dropped
  const t = (M.texts || []).find(t => t.name === 'CHAMP.TXT'), out = []; let cur = [];
  for (const ln of (t ? t.text.split(/\r?\n/) : [])) { if (ln === '#') { out.push(cur.filter(Boolean)); cur = []; } else if (ln[0] !== '*') cur.push(ln); }
  if (cur.length) out.push(cur.filter(Boolean)); return out;
})();   // CH[4]=QUALIFY CH[5]=TOTAL SCORE CH[14..16]=promotion CH[18]=champion CH[19]=loser
function loadChamp() { try { return JSON.parse(localStorage.getItem('screamer-champ') || 'null'); } catch (e) { return null; } }
function saveChamp() { try { CHAMP ? localStorage.setItem('screamer-champ', JSON.stringify(CHAMP)) : localStorage.removeItem('screamer-champ'); } catch (e) {} }
let CHAMP = loadChamp();
function champBtn() { const b = $('champResume'); if (!b) return; if (CHAMP) { b.hidden = false; b.textContent = 'Resume championship — ' + LEAGUES[CHAMP.league].name + ' league, race ' + (CHAMP.race + 1); } else b.hidden = true; }
function champBegin() { CHAMP = { league: 0, race: 0, points: 0, results: [] }; saveChamp(); champRace(); }
function champRace() { const L = LEAGUES[CHAMP.league];                   // the race car is the one chosen in the menu; the league fixes track, rivals and laps
  startGame(CHAMP.race, +$('selCar').value, 9, 3, L.table, 'race', { league: CHAMP.league, race: CHAMP.race, bullet: !!L.bullet, pointsBefore: CHAMP.points, results: CHAMP.results.slice(0, CHAMP.race) }); }
function enterStandings(g) {                                             // [code 0x293A8] decide the outcome and the options after a championship race
  const champ = g.champ, L = LEAGUES[champ.league], pos = g.finalPos || g.car.pos, score = CH_PTS[pos] || 0;
  const results = champ.results.slice(0, champ.race); results[champ.race] = { trackIdx: g.params[0], pos, time: g.total, score, timeOut: g.timeOver };
  const total = champ.pointsBefore + score, racesLeft = 5 - champ.race, maxReach = total + 9 * racesLeft;
  const lost = pos >= 4 || g.timeOver || maxReach < L.need || (L.bullet && pos !== 1);
  const lastRace = champ.race === 5, leagueDone = !lost && lastRace && total >= L.need, champion = leagueDone && champ.league === 3;
  let opts, msg = null;
  if (champion) { opts = ['FINISH']; msg = CH[18]; }
  else if (leagueDone) { opts = ['CONTINUE', 'QUIT']; msg = CH[14 + champ.league]; }   // promotion message for this league
  else if (lost) { opts = ['RESUME', 'QUIT']; msg = CH[19]; }
  else opts = ['CONTINUE', 'QUIT'];
  g.stand = { L, results, total, need: L.need, qualify: Math.max(0, L.need - total), lost, leagueDone, champion, opts, sel: 0, msg };
  g.state = 'standings';
}
function standChoose(g) { const s = g.stand, champ = g.champ, opt = s.opts[s.sel];
  if (opt === 'QUIT') { toMenu(); return; }
  if (opt === 'FINISH') { CHAMP = null; saveChamp(); toMenu(); return; }
  if (opt === 'RESUME') { game = null; stopSounds(); champRace(); return; }     // retry the same race, points unchanged
  if (s.leagueDone) { CHAMP.league++; CHAMP.race = 0; CHAMP.points = 0; CHAMP.results = []; }   // promoted: next league from the start
  else { CHAMP.points = s.total; CHAMP.results = s.results; CHAMP.race = champ.race + 1; }
  saveChamp(); game = null; stopSounds(); champRace();
}

// ---- cheats -------------------------------------------------------------------------------
// [code 0x289BC] typed in the menu, five letters, counted on key release; Q cannot be typed. Nine codes; the in-race ones set the
// flag word 0x11D274 (MONTY / JOINT also clear the other three, as the game assigns the whole word).
const CHEAT = { clock: false, mirror: false, updown: false, obst: 0 };
const CHEATS = {
  TAZOR() { if (![...$('selCar').options].some(o => +o.value === 12)) $('selCar').append(new Option('BULLET · automatic — 357 km/h', 12)); $('selCar').value = '12'; },   // Bullet selectable
  VTELO() {},                                                           // all six circuits are already selectable in this reconstruction
  INVER() {},                                                           // the twelve reversed circuits are not built here
  ABURN() { if (![...$('selDiff').options].some(o => o.value === 'E')) $('selDiff').append(new Option('Afterburner', 'E')); $('selDiff').value = 'E'; },
  MONTY() { CHEAT.obst = 1; CHEAT.clock = CHEAT.mirror = CHEAT.updown = false; },
  JOINT() { CHEAT.obst = 2; CHEAT.clock = CHEAT.mirror = CHEAT.updown = false; },
  CLOCK() { CHEAT.clock = !CHEAT.clock; },                               // xor 4: the clock stands still
  MIRRO() { CHEAT.mirror = !CHEAT.mirror; },                            // xor 0x10: mirrored picture, reversed steering
  UPDOW() { CHEAT.updown = !CHEAT.updown; },                            // xor 0x20: picture upside down
};
function flashCheat(name) { const e = $('cheat'); if (!e) return;
  const d = { TAZOR: 'BULLET UNLOCKED', VTELO: 'ALL CIRCUITS', INVER: 'REVERSED CIRCUITS (not built)', ABURN: 'AFTERBURNER', MONTY: 'OBSTACLES I', JOINT: 'OBSTACLES II',
    CLOCK: 'CLOCK ' + (CHEAT.clock ? 'OFF' : 'ON'), MIRRO: 'MIRROR ' + (CHEAT.mirror ? 'ON' : 'OFF'), UPDOW: 'UPSIDE DOWN ' + (CHEAT.updown ? 'ON' : 'OFF') };
  e.textContent = name + ' — ' + (d[name] || ''); e.style.opacity = '1'; clearTimeout(e._t); e._t = setTimeout(() => { e.style.opacity = '0'; }, 1800); }
// mirror / upside-down: flip every layer of the picture, as the game does
function applyView(g) { const t = (g && g.mirror ? ' scaleX(-1)' : '') + (g && g.updown ? ' scaleY(-1)' : ''); for (const id of ['sky', 'cv', 'cock', 'hudc']) { const e = $(id); if (e) e.style.transform = t; } }

// ---- CD player ----------------------------------------------------------------------------
// [code 0x21338] seven buttons: play (close), eject, previous, next, volume -, volume +, MODE (which volume: CD / FX / MU).
const CD_BTNS = ['play', 'eject', 'prev', 'next', 'vdn', 'vup', 'mode'];
function cdKey(g, k) { const cd = g.cd;
  if (k === 'KeyP' || k === 'Escape') { g.paused = false; return; }
  if (k === 'ArrowLeft') { cd.sel = (cd.sel + 6) % 7; play('CLICK'); }
  else if (k === 'ArrowRight') { cd.sel = (cd.sel + 1) % 7; play('CLICK'); }
  else if (k === 'Enter' || k === 'NumpadEnter') { cd.pressUntil = performance.now() + 500; cdAct(g, CD_BTNS[cd.sel]); }
}
function cdAct(g, b) { const cd = g.cd;
  if (b === 'play') { g.paused = false; return; }                        // play leaves the screen
  if (b === 'eject') { cd.disc = !cd.disc; if (!cd.disc) { if (SND.music) SND.music.pause(); } else if (g.cdIdx >= 0 && $('selMus').value === '1') cdPlay(g); play('CLICK'); return; }
  if (!cd.disc || !(M.cd || []).length) { play('CLICK'); return; }
  if (b === 'prev') cdStep(g, -1); else if (b === 'next') cdStep(g, 1);
  else if (b === 'mode') { cd.mode = (cd.mode + 1) % 3; play('CLICK'); }
  else if (b === 'vdn' || b === 'vup') { const key = ['CD', 'FX', 'MU'][cd.mode]; SND.vol[key] = clamp(SND.vol[key] + (b === 'vup' ? 1 : -1), 0, 31);
    if (key === 'CD' && SND.music) SND.music.volume = SND.vol.CD / 31; play('CLICK'); }
}

function build(data, tr, trackIdx, car, nOpp, nLaps, diff, mode, champ) {
  const special = mode !== 'race';
  if (special) { nOpp = 0; nLaps = 1; }                                  // [code 0x2A316, 0x12E18, 0x130A0, 0x13120] the three extra games: alone, one lap
  mirrorData(data.geo, data.td, data.models);
  const world = buildWorld(data.geo, data.ts), walls = buildWalls(data.geo);
  const batches = R.buildBatches(world.mb, data.ts), anims = R.animMeshes(world.anims, data.ts);
  const oppLines = (data.td.splines.OPP || []).map(sampleLine);
  const ref = oppLines[0] || sampleLine({ knots: [[0,0,0,0,0,0,0,0,0,0,0]] });
  const marks = (data.td.markers || {})[tr.key] || [];
  const ai = (M.ai || []).find(a => a.track === tr.name && a.mode === diff) || (M.ai || []).find(a => a.track === tr.name) || { opp: [], trackdata: [0, 300, 40, 15] };
  const bullet = !!(champ && champ.bullet);                               // [code 0x14377] the Bullet league fills the grid with car 12
  nOpp = Math.min(nOpp, bullet ? Math.max(0, oppLines.length - 1) : Math.min(ai.opp.length, Math.max(0, oppLines.length - 1)));
  const mesh = {}, modelMesh = nm => mesh[nm] || (mesh[nm] = R.carMesh(data.models[nm] || [], data.ts));

  // CARS.DTR: model, anim, maxspd, maxrpm, grip, accel, shiftmode, n_shifts, gear ratios
  const v = car.vals, MAXSPD = +v[2], MAXRPM = +v[3], GRIP = +v[4], ACC = +v[5], AUTO = v[6] === '1', nG = +v[7];
  const ratios = []; for (let i = 0; i < nG; i++) ratios.push(+v[8 + i]);
  const geom = carGeom(data.models[v[0]]);
  const lineZero = line => marks.length ? line.len[nearestIdxAll(line, marks[0][5], marks[0][7])] : 0;   // finish line = marker 0

  // opponents: opponent n drives OPP line n and starts on its start knot (the lines start on the grid)
  // [code 0x14310] rival cars: the car numbers in order from 0, leaving out the player's own (both paint schemes of each model)
  const opps = [], NC = M.cars.rows.length; let nextCar = 0;
  for (let i = 0; i < nOpp; i++) {
    let oc; if (bullet) oc = M.cars.rows.find(r => r.id === 12) || car;
    else { if (nextCar >= NC) nextCar = 0; if (nextCar === car.id) nextCar++; if (nextCar >= NC) nextCar = 0; oc = M.cars.rows.find(r => r.id === nextCar) || car; nextCar++; }
    const line = oppLines[i], row = ai.opp[i] || ai.opp[ai.opp.length - 1] || [14000, 1000, 2000, 3500, 0.0003], nm = oc.vals[0], og = carGeom(data.models[nm]);
    const s = atDist(line, 0), gr = groundAt(world, s.p[0], s.p[2], null);
    opps.push({ line, mesh: modelMesh(nm), carId: oc.id, paint: (parseInt(oc.vals[1], 16) || 0) / 65536, cOffs: og.cOffs, cR: og.cR, top: +row[0], accel: +row[1], brakes: +row[2], skill: +row[3], sband: +row[4] || 0,
      state: 0, lap: 0, pg: 0, vPrev: 0, vy: 0, bn: 0, rP: 0, rY: 0, rR: 0, aP: 0, aY: 0, aR: 0, slide: 0, bRoll: 0, bPitch: 0, offSX: 0, offSZ: 0, active: true, rev: 0, dPl: 0, dPrev: 0,
      dist: 0, d0: lineZero(line), prog: 0, v: 0, zone: 1, mk: 0, offX: 0, offZ: 0, offT: 0, push: 0, pushX: 0, pushZ: 0, lean: 0, hitCd: 0, pos: i + 1,
      x: s.p[0], y: gr ? gr.y : s.p[1], z: s.p[2], h: s.head, n: gr ? gr.n : [0, 1, 0] });
  }

  // obstacles [code 0x1517C]: one per knot of OST.SPL; the knot's third value picks the model (first column of OSTACLES)
  const obstCol = mode === 'race' ? CHEAT.obst : 0;                      // [cheat 0x289BC] MONTY / JOINT swap the obstacle model column in a normal race
  const ostNames = tableRows(data.td, tr, 'OSTACLES').map(r => (r[obstCol] || r[0] || '').toUpperCase()), obst = [];
  // [code 0x1501C] which obstacles stand on the track depends on the game: cones for Cone Carnage, gate poles for Slalom
  for (const sp of data.td.splines[mode === 'carnage' ? 'CNG' : mode === 'slalom' ? 'SLA' : 'OST'] || []) for (const k of sp.knots) { const nm = ostNames[k[3]] || ostNames[0], objs = data.models[nm]; if (!objs) continue;
    const gr = groundAt(world, k[1], k[2], null); if (!gr) continue;
    obst.push({ mesh: modelMesh(nm), r: objs[0].r || 200, x: k[1], y: gr.y, z: k[2], h: atDist(ref, ref.len[nearestIdxAll(ref, k[1], k[2])]).head,
      vx: 0, vy: 0, vz: 0, v: 0, tum: 0, fly: false, gone: false, hit: false }); }
  // [code 0x15116] Slalom gates: MAPnSLA.MRK - a point between two poles, a radius (1024) and the seconds it is worth
  const gates = mode === 'slalom' ? ((data.td.markers || {})[tr.key + 'SLA'] || []).map(m => ({ r: m[0], sec: m[4], x: m[5], z: m[7], done: false })) : [];
  const ghost = mode === 'attack' ? atkLoad(tr.key) : null;
  // traffic [code]: ANIMATIONS rows = model, speed, ANM.SPL line; drawn within 52000 units, no collisions
  const sfx = tableRows(data.td, tr, 'SOUND_FX');
  const traffic = tableRows(data.td, tr, 'ANIMATIONS').map(r => { const sp = (data.td.splines.ANM || [])[+r[2]], nm = (r[0] || '').toUpperCase(), fx = sfx[+r[3]];
    if (!sp) return null; const line = sampleLine(sp), s0 = atDist(line, 0);
    return { mesh: data.models[nm] ? modelMesh(nm) : null, line, v: +r[1], dist: 0, x: s0.p[0], z: s0.p[2], snd: fx ? (fx[0] || '').toUpperCase() : null, d: 1e9 }; }).filter(Boolean);


  // [code 0x13DF1] grid: behind the rivals in a race; alone, the last rival's place - and next to the ghost's place in Time Attack
  const slot = special ? Math.max(0, ai.opp.length - 1) + (ghost ? (ghost.slot ^ 1) : 0) : nOpp;
  const grid = atDist(oppLines[Math.min(slot, oppLines.length - 1)] || ref, 0);
  const c = Object.assign(geom, { MAXSPD, MAXRPM, GRIP, ACC, AUTO, nG, ratios,
    K: 0.02223 * MAXRPM / MAXSPD,                        // [code] rpm per unit of speed and gear ratio
    DRAG: 0.03 * MAXSPD, BRAKE: 0.3 * MAXSPD, CRASH: 0.3 * MAXSPD,
    L_SLIDE: GRIP * 16000, L_SPIN: GRIP * 26000, L_SHIFT: GRIP * 16000, L_BRAKE: GRIP * 11500,
    x: grid.p[0], y: 0, z: grid.p[2], h: grid.head, n: [0, 1, 0], sinP: 0, pitch: 0, rollG: 0, pitchB: 0, rollB: 0, susp: 0, vPrev: 0,
    v: 0, rpm: 0, gear: 0, thr: 0, brk: 0, steer: 0, ys: 0, radius: 0, shiftReq: 0,
    state: 0,                                            // 0 driving, 1 crash flip, 5 wheelspin
    bskid: 0, slideAng: 0, slideVis: 0, driftT: 0, drift: 0, driftX: 0, driftZ: 0, spin: 0,
    reb: 0, rebX: 0, rebZ: 0, spinImp: 0, wallCd: 0, hitCd: 0, offroad: false,
    yoff: 0, vy: 0, roll: 0, rollRate: 0, bounces: 0,
    skidK: 0, mk: 0, seen: marks.map(() => 0), nSeen: 0, clockOn: false, hurried: false,
    lapsDone: 0, laps: [], lapT: 0, bestLap: null, prog: 0, pf: 0, idx: 0, pos: nOpp + 1, posT: 0, wasLead: false, offMesh: 0, wrong: 0 });
  const gr0 = groundAt(world, c.x, c.z, null); c.y = gr0 ? gr0.y : grid.p[1]; for (const w of c.wheels) w.h = c.y;
  c.idx = nearestIdxAll(ref, c.x, c.z); c.pf = ref.len[c.idx] / ref.total;
  const z0 = lineZero(ref) / ref.total; let p0 = c.pf - z0; p0 -= Math.round(p0); c.prog = p0;   // behind the line = negative
  for (const o of opps) o.prog = -o.d0 / o.line.total;

  const pal = data.ts.pal, ci = (+ai.trackdata[0] || 0) * 3;
  const g = { tr, world, walls, batches, anims, ref, opps, obst, traffic, marks, nLaps, playerMesh: modelMesh(v[0]), shadow: modelMesh('SHADOW'), smokeMesh: modelMesh('SMOKE'), smoke: [], car: c,
    cock: SCR.url('img/GAME.DAT/COCK' + (v[0].match(/\d\d$/) || ['00'])[0] + (AUTO ? 'A' : 'B') + 'H.png'), paint: AUTO ? 0 : 0.5,
    mode, gates, ghost, gSlot: ghost ? (ghost.slot ^ 1) : 0, rec: [], recFull: false, gi: 0, gPose: null, ghostMesh: ghost ? modelMesh((M.cars.rows.find(r => r.id === ghost.car) || car).vals[0]) : null,
    made: false, perfect: false, cones: 0, lastCones: 0, nGates: 0,
    bonus: +ai.trackdata[mode === 'carnage' || mode === 'slalom' ? 3 : 2] || 40,   // [code 0x194A0] the two cone games use the table's "carnage" seconds at checkpoints
    camHi: +ai.trackdata[1] || 300, timeLeft: 15,          // [code] countdown starts at 15 s
    noClock: $('selClock').value === '0' || CHEAT.clock, state: 'countdown', lightT: 0, light: 0, lightSaid: -1, camMode: 1, time: 0, total: 0,
    doneT: 0, timeOver: false, envGain: 0.008, spT: {}, hadLead: false, tick: 0, sel: 0, paused: false, mapZoom: 1, ndSpd: 0, ndRpm: 0, dial: dialRows(v[0]), pal: data.ts.pal, params: [trackIdx, car.id, nOpp, nLaps, diff, mode, champ], cdIdx: -1, champ, mirror: CHEAT.mirror, updown: CHEAT.updown, obstCol,
    cam: { x: c.x - Math.cos(c.h) * 1700, y: c.y + 500, z: c.z + Math.sin(c.h) * 1700, yaw: c.h, pitch: -0.12, roll: 0 } };
  g.fx = FX.fresh(); g.gfxLight = FX.LIGHTS[tr.key] || FX.DEFAULT; g.shadow.decal = true; for (const m of [g.playerMesh, g.ghostMesh, ...opps.map(o => o.mesh)]) if (m) m.car = true;
  if (g.playerMesh) g.playerMesh.player = true;                          // the probe reflects everything but the player's own car
  g.lamps = FX.lamps(data.models[v[0]], data.ts); for (const o of opps) o.lamps = FX.lamps(data.models[(M.cars.rows.find(r => r.id === o.carId) || car).vals[0]], data.ts);
  game = g; acc = 0; lastT = performance.now(); SND.q.length = 0; SND.quiet = 0.7; SND.cur = null; SND.curBase = null;
  $('menu').hidden = true; $('hudc').hidden = false; HUD.tint = {};

  $('sky').style.backgroundImage = tr.bck ? 'url("' + SCR.url(tr.bck) + '")' : 'none';
  $('sky').style.backgroundColor = 'rgb(' + pal[ci] + ',' + pal[ci + 1] + ',' + pal[ci + 2] + ')';   // [code] the screen below the picture is filled with TRACK_DATA "color"
  R.fx.setSky(tr.bck ? SCR.url(tr.bck) : null, [pal[ci] / 255, pal[ci + 1] / 255, pal[ci + 2] / 255]);
  // music [CD_TRACKS]: one tune per circuit; CD track = its number + 1
  const mu = Object.keys(M.musicUse || {}).find(k => M.musicUse[k].includes(tr.name)), cd = mu && (M.cd || []).find(x => x.name === 'CD track ' + (+mu + 1));
  if (SND.music) { SND.music.pause(); SND.music = null; }
  g.cdIdx = cd ? M.cd.indexOf(cd) : -1; if (cd && $('selMus').value === '1') cdPlay(g);

  applyView(g);
  requestAnimationFrame(loop);
}

// [code 0x1376C] CARS.DTR, list COCKnnH: needle length and first gear picture, the two needle pivots (in 320 x 200 steps), a place for each gear lamp
function dialRows(model) { const t = (M.tables || []).find(t => t.name === 'CARS.DTR'), s = t && (t.sections || []).find(s => s.name === 'COCK' + (model.match(/\d\d$/) || ['00'])[0] + 'H');
  return s ? s.rows.map(r => r.v.map(Number)) : null; }
function toMenu() { if (!game) return; game = null; stopSounds(); applyView(null);
  for (const id of ['hudc', 'help', 'cock']) $(id).hidden = true; $('menu').hidden = false;
  $('stat').textContent = ''; $('go').disabled = false; champBtn(); }

// put the car back on the racing line at its current progress (not part of the game)
function respawn(g) { const c = g.car, sm = atDist(g.ref, g.ref.len[c.idx] || 0);
  c.x = sm.p[0]; c.z = sm.p[2]; c.h = sm.head; c.v = 0; c.rpm = 0; c.gear = 0; c.state = 0; c.spin = 0; c.bskid = 0;
  c.slideAng = c.slideVis = c.drift = c.driftT = c.reb = c.spinImp = c.steer = c.yoff = c.roll = 0; c.offMesh = 0;
  const gr = groundAt(g.world, c.x, c.z, null); if (gr) { c.y = gr.y; for (const w of c.wheels) w.h = gr.y; } }

// ---- main loop -----------------------------------------------------------------------------
function loop(now) {
  if (!game) return;
  if (game._manual) { requestAnimationFrame(loop); return; }            // headless tests call step() themselves
  const fdt = Math.min(0.1, Math.max(0, (now - lastT) / 1000)); acc += fdt; lastT = now;
  const g = game;
  if (g.paused || g.state === 'again' || g.state === 'standings') acc = 0;   // [code] the CD player, the question and the standings all stop the game
  else { let n = 0; while (acc >= TICK && n++ < 6) { step(g, TICK); acc -= TICK; if (game !== g) return; } }
  render(g); drawHud(g); sounds(g, fdt); speech(fdt);
  requestAnimationFrame(loop);
}

function readInput(g) {
  const live = g.state === 'race' && g.timeLeft > 0, p = pad(), c = g.car;
  const up = ctl('up', p) > 0.5, down = ctl('down', p) > 0.5;             // gear changes act once per press
  if (live) { if (up && !g.wasUp) c.shiftReq = 1; if (down && !g.wasDown) c.shiftReq = -1; } g.wasUp = up; g.wasDown = down;
  return { thr: live || g.state === 'countdown' ? ctl('thr', p) : 0,
    brk: g.state === 'done' || (g.state === 'race' && g.timeLeft <= 0) ? 1 : (live ? ctl('brk', p) : 0),
    steer: live ? (g.mirror ? -1 : 1) * (ctl('left', p) - ctl('right', p)) : 0, live };
}

function step(g, dt) {
  const c = g.car, inp = readInput(g); g.time += dt;
  // [code 0x20D20] start lights: the picture changes every 2 s (dark, one red, two red, green); green starts the race and
  // the lights stay for 2 s more. A spoken number goes with each change.
  if (g.light >= 0) { g.lightT += dt; const idx = Math.floor(g.lightT) >> 1;
    if (idx !== g.lightSaid && idx <= 3) { g.lightSaid = idx; play(['THREE', 'TWO', 'ONE', 'GO'][idx], 0.9); }
    if (idx >= 3 && g.state === 'countdown') g.state = 'race';
    g.light = idx >= 4 ? -1 : idx; }
  g.ndSpd = ease(g.ndSpd, c.v / c.MAXSPD, 0x5a, dt); g.ndRpm = ease(g.ndRpm, Math.min(1, c.rpm / c.MAXRPM), 0x5a, dt);   // [code 0x2373E] dial needles lag a little
  if (g.state === 'done') { g.doneT += dt;                               // [code 0x210EC] the result stays 5 s, and until the voice has finished
    if (g.doneT >= 5 && !(SND.cur && !SND.cur.ended && !SND.cur.paused) && !SND.q.length) { if (g.champ) enterStandings(g); else { g.state = 'again'; g.sel = 0; } } }
  drive(g, c, dt, inp);
  if (g.state !== 'countdown') { tickOpponents(g, dt); modeRules(g, c); tickObstacles(g, c, dt); markers(g, c); }
  for (const t of g.traffic) { if (Math.abs(t.x - c.x) >= 52000 || Math.abs(t.z - c.z) >= 52000) continue;   // [code 0x20954] it only moves near the player
    t.dist += t.v * dt; const s = atDist(t.line, t.dist); t.x = s.p[0]; t.z = s.p[2]; }
  if (g.state === 'race') {
    if (!g.noClock) g.timeLeft -= dt; if (c.clockOn) { c.lapT += dt; g.total += dt; }       // [code] 0x18AE9

    if (g.timeLeft <= 0) { g.timeLeft = 0; if (c.v < 1) { say('NOTIME', 0); finish(g, 'TIME OUT'); } }
  }
  // progress along the reference line (for race order and the wrong-way sign)
  c.idx = nearestIdx(g.ref, c.x, c.z, c.idx);
  const f = g.ref.len[c.idx] / g.ref.total; let df = f - c.pf; df -= Math.round(df); c.prog += df; c.pf = f;
  const tang = atDist(g.ref, g.ref.len[c.idx]).head;
  c.wrong = c.v > 1500 && Math.cos(c.h - tang) < -0.2 ? c.wrong + dt : 0;
  const Mk = g.marks, T = g.spT;
  // [code 0x20428] race order: once the clock runs, the player changes place with the first rival whose order disagrees with
  // their progress - one swap a frame. Rivals never change places among themselves.
  if (g.mode === 'attack') ghostTick(g, c);
  if (g.state === 'race' && c.clockOn) for (const o of g.opps) if ((o.pos - c.pos) * ((c.pg || 0) - (o.pg || 0)) < 0) { const t = o.pos; o.pos = c.pos; c.pos = t; break; }
  c.pg = progOf(Mk, c.lapsDone, c.mk, c.x, c.z); for (const o of g.opps) o.pg = progOf(Mk, o.lap, o.mk, o.x, o.z);
  if (g.state === 'race') {                                              // [code 0x242BC] remarks, from the green light on
    const wrongWay = Math.cos(c.h - tang) <= -Math.SQRT1_2;              // within 45 degrees of straight back
    if (g.mode === 'carnage' && c.clockOn && T.CONES !== -1) { say('CONES', 0.7); T.CONES = -1; }               // [code 0x245EC] once, after the start line
    if (T.ALL !== -1 && ((g.mode === 'carnage' && g.obst.length && g.cones === g.obst.length) || (g.mode === 'slalom' && g.gates.length && g.nGates === g.gates.length && g.cones === 0))) { say('ALL', 0.7); T.ALL = -1; }
    every(T, wrongWay, 'BACK', 5, dt); every(T, c.v < 1000, 'STOP', 8, dt);
    if (!g.noClock && (g.mode === 'race' || g.mode === 'attack') && g.timeLeft <= 5 && T.HURRY !== -1) { say('HURRY', 0.7); T.HURRY = -1; }       // once per stretch: a checkpoint re-arms it
    if (g.opps.length) {
      if (held(T, c.pos === 1, 'LEAD', 5, dt)) g.hadLead = true;
      if (held(T, g.hadLead && c.pos > 1, 'LOSLEA', 5, dt)) g.hadLead = false;
      held(T, c.pos > Math.max(g.opps.length, 2), 'BAD', 8, dt);         // last
      held(T, g.opps.some(o => { const d = c.lapsDone - o.lap; return d > 1 || (d === 1 && o.pg - 100 * o.lap < c.pg - 100 * c.lapsDone); }), 'LAPPED', 2, dt); }
    if (!wrongWay) held(T, !!(Mk[c.mk] && (Mk[c.mk][4] & 4)), 'BEND', 0, dt);
    held(T, Math.abs(c.drift) >= 1, 'SKID', c.GRIP * 2.9, dt);           // a slide kept up for grip x 2.9 s
    c.hitE = ease(c.hitE || 0, c.hitNow ? 1 : 0, 0x32, dt); c.hitNow = false; every(T, c.hitE > 0.8, 'HITCAR', 0, dt); }
  FX.tick(g, dt, groundAt); camera(g, dt);
}

// ---- the player's car ----------------------------------------------------------------------
function drive(g, c, dt, inp) {
  const Fx = Math.cos(c.h), Fz = -Math.sin(c.h), Rx = Math.sin(c.h), Rz = Math.cos(c.h);
  // [code 0x11A30, 0x166B0] the four wheels: ground height and surface code under each; height, pitch and roll of the car follow
  let got = 0, sum = 0; const W = c.wheels;
  for (const w of W) { const wx = c.x + Rx * w.lx - Fx * w.lz, wz = c.z + Rz * w.lx - Fz * w.lz, gr = groundAt(g.world, wx, wz, c.y);
    if (gr) { got++; w.off = gr.surf === 1; w.h = gr.y;
      if (w.off && c.v > 0) { const q = Math.abs(Math.round(wx)) + Math.abs(Math.round(wz)); w.h += ((q & 2) ? -1 : 1) * (q & 15); } }   // rough ground
    sum += w.h; }
  if (got) c.offMesh = 0; else { c.offMesh += dt; if (c.offMesh > 1.2) { respawn(g); return; } }
  c.y = sum / 4;
  const hf = (W[0].h + W[2].h) / 2, hr = (W[1].h + W[3].h) / 2, hl = (W[0].h + W[1].h) / 2, hrt = (W[2].h + W[3].h) / 2;
  c.pitch = Math.atan((hf - hr) / c.WB); c.rollG = Math.atan((hrt - hl) / c.TRACK); c.sinP = clamp(Math.sin(c.pitch), -0.6, 0.6);
  const cp0 = Math.cos(c.pitch), cr0 = Math.cos(c.rollG);
  c.n = norm(cross([Rx * cr0, Math.sin(c.rollG), Rz * cr0], [Fx * cp0, Math.sin(c.pitch), Fz * cp0]));
  const offroad = c.offroad = W[0].off || W[2].off;                     // only the front wheels set the off-road flag
  const vf = clamp(c.v / c.MAXSPD, 0, 1);

  // throttle is cut while sliding, skidding, spinning or crashed [code 0x160A8]
  c.thr = (c.driftT === 0 && c.state === 0 && c.bskid === 0 && c.spin === 0) ? inp.thr : 0;

  // brakes [code 0x16150]: constant 0.3 x maxspd, only while the slide angle is small
  c.brk = inp.brk;
  if (c.slideVis < 0.1 && c.brk) { c.v -= c.BRAKE * dt * c.brk; if (c.v < 0) c.v = 0; }
  if (c.brk * c.v > c.L_BRAKE && c.spin === 0 && c.state === 0) { if (offroad) c.spin = 1; else c.bskid = c.brk; }

  // steering [code 0x1629F]: limit 1 deg + 17 deg x (1 - sqrt(v / maxspd)), smoothed
  const limit = (1 + 17 * (1 - Math.sqrt(vf))) * DEG;
  const sIdx = c.state === 5 ? 0x58 : (c.bskid !== 0 || c.driftT !== 0 || c.spin !== 0) ? 0x55 : 0x50;
  c.steer = ease(c.steer, inp.steer * limit, sIdx, dt); if (Math.abs(c.steer) < 1e-5) c.steer = 0;
  if (offroad && c.v > 0) {                                              // [code 0x16468] off-road wobble
    const q = (Math.abs(Math.round(c.x)) + Math.abs(Math.round(c.z)));
    c.steer += ((q & 1) ? -1 : 1) * (q & 63) * 0.0008 * Math.sqrt(1 - vf) * REF_FPS * dt;
    c.steer = clamp(c.steer, -limit, limit); }
  c.ys = 0; c.radius = 0;
  if (c.steer !== 0 && c.state !== 1) {                                  // bicycle model: radius = wheelbase / tan(angle)
    c.radius = c.WB / Math.tan(c.steer); c.ys = dt * c.v / c.radius; c.h += c.ys; }

  engine(g, c, dt, inp);
  suspension(c, dt);

  // skid and slide [code 0x17D14]
  if (c.spin === 0 && c.state === 0) {
    if (c.bskid !== 0) {                                                 // brake-drift: the car turns in while skidding
      c.bskid *= Math.pow(0.99, 50 * dt); if (c.bskid * c.v < 2000) c.bskid = 0;
      const sg = c.ys < 0 ? -1 : 1;
      c.slideAng = ease(c.slideAng, sg * c.bskid * vf * dt * 7, 7, dt);
      c.h += c.slideAng * 0.2;
    } else {
      // cornering load: speed^2 x yaw rate x the zone's skid factor, plus 1000 per front and 600 per rear wheel off the road
      const sg = c.ys < 0 ? -1 : 1, offTerm = 1000 * ((W[0].off ? 1 : 0) + (W[2].off ? 1 : 0)) + 600 * ((W[1].off ? 1 : 0) + (W[3].off ? 1 : 0));
      const load = c.ys === 0 ? 0 : sg * offTerm + c.v * c.v * c.ys * 1e-4 / dt * c.skidK;
      if (Math.abs(load) > c.L_SLIDE) {
        if ((c.brk + 0.5) * Math.abs(load) > c.L_SPIN) c.spin = 1;
        else { const ex = load - Math.sign(load) * c.L_SLIDE;
          c.slideAng = clamp(ex * 0.00015, -1.53938, 1.53938);
          c.driftT = Math.abs(c.v * c.v / c.radius * c.skidK * 0.2);     // drifts outwards
          const s = c.ys > 0 ? 1 : -1; c.driftX = Rx * s; c.driftZ = Rz * s; }
      } else { c.driftT = 0; c.slideAng = 0; }
    }
    c.slideVis = easeAng(c.slideVis, c.slideAng * Math.sqrt(2 * Math.abs(Math.cos(c.rollG))), 0x5a, dt);
  }
  c.drift = ease(c.drift, c.driftT, 0x50, dt); if (c.drift < 10) c.drift = 0;
  if (c.state === 5 || ((c.bskid !== 0 || Math.abs(c.slideVis) > 0.23) && c.state === 0 && c.v > 100)) puff(g, c, dt);
  for (const p of g.smoke) p.t += 1.5 * dt; g.smoke = g.smoke.filter(p => p.t < 1);

  // spin-out [code 0x188BC]: a full turn that unwinds
  if (c.spin === 1) { const s = c.ys < 0 ? 1 : -1; c.spin = s + 3; c.slideVis += s * 2 * Math.PI; c.driftT = 0; c.slideAng = 0; }
  else if (c.spin > 1) { const s = c.spin - 3, rate = (Math.abs(c.slideVis) + 0.2) / Math.PI * 3 * dt;
    c.slideVis -= s * rate; if (s * c.slideVis <= 0) { c.slideVis = 0; c.spin = 0; } }

  // crash flip [code 0x18528]: thrown up at 3000, gravity 6000, four landings at 40 %
  if (c.state === 1) {
    c.yoff += c.vy * dt; c.vy -= 6000 * dt; c.rollRate *= Math.pow(0.985, 50 * dt); c.roll += c.rollRate * dt;
    if (c.yoff <= 0) { c.bounces++; g.fx.jolt = Math.max(g.fx.jolt, 0.5); c.yoff = 0; c.vy = -c.vy * 0.4; c.roll = 0; c.rollRate = (c.bounces & 1) ? -0.6 : 0.6; c.smokeT = 1; puff(g, c, dt);   // a landing raises smoke, no sound
      if (c.bounces > 3) { c.state = 0; c.vy = 0; } }
  }

  // move [code 0x16F38]: along the heading (shortened on slopes), plus edge rebound and slide drift
  const cosP = Math.sqrt(1 - c.sinP * c.sinP), dk = Math.sqrt(2 * Math.abs(Math.cos(c.rollG)));
  const dx = Fx * c.v * dt * cosP + c.rebX * c.reb * dt + c.driftX * c.drift * dk * dt;
  const dz = Fz * c.v * dt * cosP + c.rebZ * c.reb * dt + c.driftZ * c.drift * dk * dt;
  c.h += c.spinImp * dt; c.spinImp *= Math.pow(0.9, 50 * dt); if (Math.abs(c.spinImp) < 1e-3) c.spinImp = 0;
  c.reb *= Math.pow(0.955, 50 * dt); if (c.reb < 250) c.reb = 0;
  const dist = Math.hypot(dx, dz), subs = Math.max(1, Math.ceil(dist / 150)); let hit = null;
  for (let s = 0; s < subs; s++) { c.x += dx / subs; c.z += dz / subs; const e = edgeTest(g, c); if (e) hit = e; }
  c.wallCd -= dt;
  if (hit && c.state === 0 && c.wallCd <= 0) edgeHit(g, c, hit);
}

// [code 0x19828] tyre smoke: every 0.05 s a puff at each rear wheel (eight at most), offset a little; a puff lasts 1/1.5 s
// and stays in place relative to the car
function puff(g, c, dt) { c.smokeT = (c.smokeT || 0) + dt; if (c.smokeT < 0.05) return; c.smokeT = 0;
  const tk = Math.floor(g.time * 100), j = tk & 63, jx = j * (Math.abs(Math.round(c.x)) & 7), jz = j * (Math.abs(Math.round(c.z)) & 7);
  for (const [i, sg] of [[1, 1], [3, (tk & 2) ? -1 : 1]]) if (g.smoke.length < 8) { const w = c.wheels[i];
    g.smoke.push({ lx: w.lx - sg * jx, lz: w.lz + jz, t: 0 }); } }


// [code 0x18DB0] gearbox and engine. Speed is rpm / (K x gear ratio); gear 0 is neutral.
function engine(g, c, dt, inp) {
  const raw = inp.thr, tgt = c.thr * c.MAXRPM;
  if (g.state === 'countdown') { c.gear = 0; c.rpm = ease(c.rpm, raw * c.MAXRPM, 0x4b, dt); c.shiftReq = 0; return; }
  if (c.AUTO) { if (c.rpm > 8500 + c.gear && c.gear < c.nG) c.gear++; else if (c.rpm < 4000 - c.gear && c.gear > 1) c.gear--; }
  else if (c.shiftReq) { c.gear = clamp(c.gear + c.shiftReq, 0, c.nG); }
  c.shiftReq = 0;
  if (c.state === 5) c.gear = 1;
  if (c.gear === 0) { c.v = Math.max(0, c.v - 500 * dt); c.rpm = ease(c.rpm, (c.state === 0 ? raw : 0) * c.MAXRPM, 0x4b, dt); }
  else {
    const kr = c.K * c.ratios[c.gear - 1], top = c.MAXRPM / kr, v0 = c.v;
    const cap = c.MAXSPD - 1000 * (1 + 4 * c.sinP);                      // 1000 short on the flat, less uphill
    if (c.GRIP * 6000 < c.rpm && c.v < 2000 && raw > 0.2 && (c.state === 0 || c.state === 5)) { c.state = 5; c.rpm -= 500 * dt; }   // wheelspin
    else { c.rpm = c.v * kr; if (c.state === 5) c.state = 0; }
    let tq, rate;
    if (c.nG !== 1) { let cc = 2 * c.v / top - 1; if (c.gear === 1 && cc < 0) cc = 0.2;
      tq = (1 + Math.sin(cc * Math.PI / 2)) / 2; rate = c.ACC * GEAR_FACTOR[c.gear - 1]; }
    else { tq = Math.sqrt(Math.max(0, (top - c.v) / top)); rate = c.ACC; }
    if (c.rpm < tgt) c.rpm += (c.thr * rate * tq - 100 * c.sinP) * dt;
    if (c.rpm > c.MAXRPM) { c.rpm -= (4000 + 100 * c.sinP + 2 * (c.rpm - c.MAXRPM)) * dt; if (c.rpm < tgt) c.rpm = tgt; }
    else if (tgt < c.rpm) { c.rpm -= Math.sqrt(Math.max(0, c.rpm) / c.MAXRPM) * c.DRAG * dt; if (c.rpm < tgt) c.rpm = tgt; }
    c.v = c.state === 5 ? c.v + 1000 * dt : Math.max(0, c.rpm / kr);
    if (c.v > cap) c.v = cap;
    if (v0 - c.v > c.L_SHIFT * dt && c.state === 0) c.bskid = 1;          // a downshift that brakes too hard locks the wheels
    if (c.state === 5) c.h += c.steer * 0.3 * REF_FPS * dt;              // doughnut: steering turns the car on the spot
  }
  if (c.v < 500 * dt && c.state !== 5) c.gear = 0;
}

// [code 0x168BC] suspension: each wheel gets a kick from acceleration and cornering that rings at 2 Hz and dies away
// (at most 18 units); the differences give the body's own pitch and roll. Purely visual.
function suspension(c, dt) {
  const a = (c.v - c.vPrev) * 0.00175 / dt, b = c.v * c.v * 1.5e-9 * (c.ys / dt) * REF_FPS; c.vPrev = c.v;
  c.wheels.forEach((w, i) => { const lg = (i & 1) ? 3 * a : -a, lt = (i & 2) ? b : -b;
    if (Math.abs(w.s38) < Math.abs(lg)) { w.t = 0; w.s38 = lg; }
    if (Math.abs(w.s40) < Math.abs(lt)) { w.t = 0; w.s40 = ease(w.s40, lt, 0x3d, dt); }
    w.s = clamp(Math.round(-Math.cos(w.t * 4 * Math.PI) * (w.s38 + w.s40)), -18, 18);
    w.s38 *= Math.pow(0.805, 50 * dt); if (Math.abs(w.s38) < 2) w.s38 = 0;
    w.s40 *= Math.pow(0.855, 50 * dt); if (Math.abs(w.s40) < 2) w.s40 = 0; w.t += dt; });
  const W = c.wheels; c.susp = (W[0].s + W[1].s + W[2].s + W[3].s) / 4;
  c.rollB = Math.atan((W[2].s - W[0].s) / c.TRACK); c.pitchB = Math.atan((W[2].s - W[3].s) / c.WB);
}

// [code 0x11E74, 0x11F98, 0x16B98] the four body corners: one with no ground under it is "out". The nearest edge node
// (middle of an edge segment, with its direction) says where the edge is; the corner is put 30 units across it and
// the car takes the largest correction on each axis.
function edgeTest(g, c) {
  const Fx = Math.cos(c.h), Fz = -Math.sin(c.h), Rx = Math.sin(c.h), Rz = Math.cos(c.h);
  let mx = 0, mz = 0, seg = null, outL = false, outR = false;
  for (let k = 0; k < 4; k++) { const cn = c.corners[k], px = c.x + Rx * cn[0] - Fx * cn[1], pz = c.z + Rz * cn[0] - Fz * cn[1];
    if (groundAt(g.world, px, pz, c.y)) continue;
    const s = nearestEdge(g.walls, px, pz); if (!s) continue;
    const d = (px - s.mx) * s.nx + (pz - s.mz) * s.nz, corr = -(d < 0 ? -1 : 1) * 30 - d; if (Math.abs(corr) > 900) continue;
    const cx = s.nx * corr, cz = s.nz * corr;
    if (Math.abs(cx) > Math.abs(mx)) { mx = cx; seg = s; } if (Math.abs(cz) > Math.abs(mz)) { mz = cz; seg = s; }
    if (k === 0) outL = true; if (k === 2) outR = true; }
  if (!seg) return null;
  c.x += mx; c.z += mz;
  return { mx, mz, seg, outL, outR };
}

// [code 0x16CA0] hitting the edge of the track
function edgeHit(g, c, hit) {
  const Fx = Math.cos(c.h), Fz = -Math.sin(c.h), l = Math.hypot(hit.mx, hit.mz) || 1;
  const impact = Math.abs(Fx * hit.seg.nx + Fz * hit.seg.nz);            // 0 sliding along it, 1 head-on
  const tang = atDist(g.ref, g.ref.len[c.idx]).head;
  let mis = Math.abs(wrapPi(c.h - tang)); if (mis > Math.PI / 2) mis = Math.PI - mis; mis /= Math.PI / 2;
  c.wallCd = 0.05;
  if (c.v * mis > c.CRASH && !c.env) {                                    // [code 0x16D8B] and only outside the reflection zones                                             // crash: flip, 60 % speed, heading back to the track direction
    c.state = 1; c.v *= 0.6; c.h = tang + Math.round(wrapPi(c.h - tang) / (2 * Math.PI)) * 2 * Math.PI;
    c.vy = 3000; c.yoff = 0; c.bounces = 0; c.roll = 0; c.rollRate = 12; c.slideVis = c.slideAng = c.driftT = c.bskid = 0; c.spin = 0;
    g.fx.jolt = 1; play('DENTONE'); say('CRASH', 0.5); return; }
  c.rebX = hit.mx / l; c.rebZ = hit.mz / l; c.reb = Math.min(5000, 2 * c.v * impact * impact + 2000);
  if (impact > 0.03) g.fx.jolt = Math.max(g.fx.jolt, Math.min(1, 0.15 + impact * c.v / c.MAXSPD * 2));
  c.v = Math.max(0, c.v - c.v * 0.9 * impact);
  c.spinImp = ((hit.outR ? 1 : 0) - (hit.outL ? 1 : 0)) * impact * 5;    // front right corner out: turn left, and the reverse
  c.bskid = 0; c.slideAng = 0; c.driftT = 0; if (c.spin === 0) c.slideVis = 0;
  if (impact > 0.03) play('WALLH1');
}

// [code 0x1821C / 0x194A0] markers: skid zones, checkpoints and laps
function markers(g, c) {
  const Mk = g.marks, n = Mk.length; if (!n) return;
  let got = -1;
  for (let k = 0; k < 3; k++) { const i = (c.mk + k) % n, m = Mk[i], dx = Math.abs(c.x - m[5]), dz = Math.abs(c.z - m[7]);
    if (dx < m[0] && dz < m[0] && Math.hypot(dx, dz) <= m[0]) got = i; }
  if (got < 0) return;
  for (let i = c.mk; i !== got; i = (i + 1) % n) if (!c.seen[i]) { c.seen[i] = 1; c.nSeen++; }   // tolerate a skipped marker
  c.mk = got; c.skidK = Mk[got][3]; if (c.state === 0) g.envGain = Mk[got][1] ? 0.03 : 0.002; c.env = Mk[got][1] === 1 ? 0.5 : Mk[got][1] === 2 ? 0.996 : 0;   // column a: reflection picture on the car
  if (!c.seen[got]) { c.seen[got] = 1; c.nSeen++;
    if (Mk[got][4] & 2) { if (c.clockOn && g.state === 'race') say('CHECK', 0, g.timeLeft < 3 ? 2 : g.timeLeft > 15 ? 1 : 0); c.clockOn = true; bonus(g); } }
  else if (got === 0 && c.nSeen >= n && g.state === 'race') {
    const rec = c.bestLap != null && c.lapT < c.bestLap;
    c.laps.push(c.lapT); if (c.bestLap == null || c.lapT < c.bestLap) c.bestLap = c.lapT; c.lapT = 0;
    c.lapsDone++; c.seen.fill(0); c.seen[0] = 1; c.nSeen = 1; c.hurried = false;
    if (c.lapsDone >= g.nLaps) { finish(g, c.pos === 1 ? 'WINNER' : 'FINISH'); return; }
    bonus(g); say('LAP', 0, c.lapsDone === g.nLaps - 1 ? 2 : rec ? 1 : 0); if (rec) say('NEWLAP', 0.2);
    
  }
}
function bonus(g) { if (g.state === 'race') g.timeLeft = g.timeLeft / 5 + g.bonus; g.spT.HURRY = 0; }   // [code 0x1960C]

// ---- opponents [code 0x1CEE0, 0x1D30C, 0x1DC13] ---------------------------------------------
function tickOpponents(g, dt) {
  const c = g.car, Mk = g.marks, n = Mk.length, O = g.opps, F50 = 50 * dt;
  const Fx = Math.cos(c.h), Fz = -Math.sin(c.h), Rx = Math.sin(c.h), Rz = Math.cos(c.h);
  for (const o of O) {
    // [code 0x1D6BC] the sideways offset: moved by the push, back to the line once nothing has changed it for 3 s
    o.offX += o.pushX * o.push * dt; o.offZ += o.pushZ * o.push * dt; o.push *= Math.pow(0.895, F50); if (o.push < 10) o.push = 0;
    if (o.offX === o.offSX && o.offZ === o.offSZ) { o.offT += dt; if (o.offT >= 3) { const k = Math.pow(0.98, F50); o.offX *= k; o.offZ *= k; } } else o.offT = 0;
    o.offSX = o.offX; o.offSZ = o.offZ; o.vPrev = o.v;                    // [code 0x1CCD8] remembered for the next frame
    o.dPrev = o.dPl; o.dPl = Math.hypot(o.x - c.x, o.z - c.z); o.active = o.dPl < 35000;        // [code 0x1E30C]
    if (o.state === 0) {                                                 // [code 0x1C774] a crashing car keeps its speed
      const target = (o.top + (c.pos < o.pos ? o.skill : 0)) * o.zone;   // catch-up only when the player is ahead
      if (o.v < target) o.v += o.accel * dt; else o.v -= o.brakes * dt; }
    o.dist += o.v * dt; o.prog = (o.dist - o.d0) / o.line.total;
    const s = atDist(o.line, o.dist), hPrev = o.h;
    o.x = s.p[0] + o.offX; o.z = s.p[2] + o.offZ; o.h = s.head;
    // [code 0x1DF34] lean: (speed x sband)^2 x the heading change of one frame, on stretches whose knot is flagged;
    // half of it turns the car into the bend, 2 % of it rolls and dips the body
    let L = 0; if (o.active && o.line.kf[(s.i / 32) | 0]) L = clamp((o.v * o.sband) ** 2 * wrapPi(o.h - hPrev) / (REF_FPS * dt), -2, 2);
    o.slide = ease(o.slide, L * 0.5, 0x4f, dt); o.bRoll = ease(o.bRoll, -L * 0.02, 0x4c, dt); o.bPitch = ease(o.bPitch, -Math.abs(L * 0.02), 0x4c, dt);
    // [code 0x1D834] crash states: 2 -> 1 flip (thrown up at 3000, gravity 6000, four landings at 40 %), 3 -> 4 spin (24 rad/s, two turns)
    const f = Math.pow(0.985, F50);
    if (o.state === 2) { o.state = 1; o.vy = 3000; o.bn = 0; o.rP = 12; o.rY = 12; o.rR = 0; }
    if (o.state === 1) { o.y += o.vy * dt; o.rP *= f; o.aP += o.rP * dt; o.rY *= f; o.aY += o.rY * dt; o.rR *= f; o.aR += o.rR * dt; o.vy -= 6000 * dt;
      if (o.y <= o.gy) { o.bn++; o.y = o.gy; o.vy *= -0.4; o.aP = o.aY = o.aR = 0; o.rR = (o.bn & 1) ? -0.6 : 0.6; o.rP = -1; o.rY = 0; }
      if (o.bn > 3) { o.aP = o.aY = o.aR = 0; o.state = 0; } }
    if (o.state === 3) { o.state = 4; o.rY = 24; }
    if (o.state === 4) { o.rY *= f; o.aY += o.rY * dt; if (o.aY >= 4 * Math.PI) { o.aY = 0; o.state = 0; } }
    // [code 0x1DC13, 0x1CBAC] markers give the speed zone; the ground gives height and tilt; off the ground above 3000 the car stops dead
    if (n) for (let k = 0; k < 2; k++) { const i = (o.mk + k) % n, m = Mk[i];
      if (Math.hypot(o.x - m[5], o.z - m[7]) <= m[0]) { if (i === 0 && o.mk === n - 1) o.lap++; o.mk = i; o.zone = m[2]; } }
    const og = groundAt(g.world, o.x, o.z, o.gy == null ? o.y : o.gy);
    if (og) { o.gy = og.y; o.n = og.n; if (o.state === 0) o.y = og.y; }
    else if (o.v > 3000) o.v = 0;
    o.lean *= Math.pow(0.9, F50); o.hitCd -= dt;
    const fx = Math.cos(o.h), fz = -Math.sin(o.h);
    o.circ = o.cOffs.map(a => [o.x + fx * a, o.z + fz * a]);
  }
  // [code 0x126E4, 0x1D00C, 0x1D200] rival against rival (two circles each, only pairs within 1500 units): the faster one
  // drops to the average speed and the later car of the pair is moved out of the overlap
  for (let i = 0; i < O.length; i++) { const A = O[i]; if (A.state !== 0 || !A.active) continue;
    for (let j = i + 1; j < O.length; j++) { const B = O[j]; if (!B.active || Math.abs(A.x - B.x) >= 1500 || Math.abs(A.z - B.z) >= 1500) continue;
      const RR = A.cR + B.cR;
      for (const a of A.circ) for (const b of B.circ) { const dx = a[0] - b[0], dz = a[1] - b[1], d = Math.max(1, Math.hypot(dx, dz)); if (d >= RR) continue;
        const m = (A.v + B.v) / 2; if (A.v < B.v) B.v = m; else A.v = m;
        B.offX -= RR * dx / d - dx; B.offZ -= RR * dz / d - dz; } } }
  for (const o of O) {
    if (o.state !== 0 || !o.active) continue;                            // [code 0x1759D] a crashing rival is not hit
    if (c.state !== 1 && Math.abs(o.x - c.x) + Math.abs(o.z - c.z) <= 4000) playerHitsOpp(g, c, o, dt, Fx, Fz, Rx, Rz);
    // [code 0x1E414] a faster rival whose nose (three radii ahead) reaches the player's circles steers its line aside
    const qx = o.x + Math.cos(o.h) * 3 * o.cR, qz = o.z - Math.sin(o.h) * 3 * o.cR;
    if (Math.abs(qx - c.x) < 5000 && Math.abs(qz - c.z) < 5000) { const RR = 2 * o.cR + c.cR;
      for (const a of c.cOffs) { const dx = qx - (c.x + Fx * a), dz = qz - (c.z + Fz * a), d = Math.hypot(dx, dz);
        if (d < RR && o.v > c.v) { o.offX += RR * dx / (d + 1) - dx; o.offZ += RR * dz / (d + 1) - dz; } } }
    // [code 0x1D1A5] more than 5000 of speed lost within the frame: flip or spin (which one depends on where it happens)
    if (o.vPrev - o.v > 5000) o.state = 2 + (((Math.round(o.x) + Math.round(o.z)) >> 2) & 1);
  }

}
// [code 0x17408, 0x17828, 0x224DC] the player against a rival: two circles per car. For each of the player's circles the first
// rival circle it overlaps gives one response. The crash sample starts on every one of them in the game; here at most 4 a second.
function playerHitsOpp(g, c, o, dt, Fx, Fz, Rx, Rz) {
  const ox = Math.cos(o.h), oz = -Math.sin(o.h), RR = c.cR + o.cR;
  for (const a of c.cOffs) for (const b of o.cOffs) {
    const ddx = (c.x + Fx * a) - (o.x + ox * b), ddz = (c.z + Fz * a) - (o.z + oz * b), d = Math.max(1, Math.trunc(Math.hypot(ddx, ddz)));
    if (d >= RR) continue;
    c.hitNow = true; g.fx.jolt = Math.max(g.fx.jolt, Math.min(0.7, 0.15 + Math.abs(c.v - o.v) / c.MAXSPD)); if (o.hitCd <= 0) { o.hitCd = 0.25; play('CRASH'); }
    const nx = ddx / d, nz = ddz / d, ov = RR - d;                       // from the rival towards the player
    if (groundAt(g.world, o.x - nx * ov, o.z - nz * ov, o.y)) {          // the rival gives way if it has ground there
      const rx = c.x - o.x, rz = c.z - o.z;
      if (-(rx * Fx + rz * Fz) < 0) {                                    // the rival is behind the player: it ran into him and loses 30 %
        if (g.time - (o.ramAt == null ? -1 : o.ramAt) >= 1 / REF_FPS - 1e-6) { o.v *= 0.7; o.ramAt = g.time; } }   // once a game frame
      else {                                                             // the player ran into the rival
        const k = Math.min(c.v * 1e-4, Math.PI / 2), sL = (rx * Math.sin(o.h) + rz * Math.cos(o.h)) < 0 ? 1 : -1, sB = (rx * ox + rz * oz) < 0 ? 1 : -1;   // player on the rival's left / behind its middle
        o.push = 0.5 * c.v; o.slide = sB * sL * k;                       // shoved, and its nose kicked round: towards the player's side when hit behind the middle
        c.reb = 0.21 * c.v; c.rebX = nx; c.rebZ = nz; c.spinImp = sL * 0.0002 * c.v;   // the player bounces off and turns away from the rival
        c.v *= Math.pow(0.95, 50 * dt); }
      o.pushX = -nx; o.pushZ = -nz; o.offX -= nx * ov; o.offZ -= nz * ov;
    } else { c.x += nx * ov; c.z += nz * ov; }
    break; }
}

// ---- obstacles [code 0x124C0, 0x205C4]: hit = launched at 1.4 x the car's speed, no effect on the car --------------
// [code 0x18B60, 0x18BA8] Cone Carnage: a second on the clock whenever the count of cones has gone up (two in one frame still give
// one). Slalom: a gate counts once, in any order, when the car is within its radius; it adds its seconds and plays the door sample.
function modeRules(g, c) {
  if (g.state !== 'race') return;
  if (g.mode === 'carnage' && g.cones > g.lastCones) { g.timeLeft += 1; g.lastCones = g.cones; }
  if (g.mode === 'slalom') for (const gt of g.gates) { if (gt.done) continue; const dx = Math.abs(c.x - gt.x), dz = Math.abs(c.z - gt.z);
    if (dx < gt.r && dz < gt.r && Math.hypot(dx, dz) <= gt.r) { gt.done = true; g.nGates++; g.timeLeft += gt.sec; play('DOOR'); } }
}
// [code 0x231F0, 0x23038, 0x2055C] Time Attack: the run is recorded (place, angles, progress, time since the race was set up);
// the best run so far drives beside you. Ahead of it = 1, behind = 2; once its recording has ended, the total time decides.
function ghostTick(g, c) {
  if (!g.recFull && (g.rec.length === 0 || g.time - g.rec[g.rec.length - 1][10] >= 1 / 30 - 1e-6)) {
    g.rec.push([Math.round(c.x), Math.round(c.y + c.susp + c.yoff), Math.round(c.z), +(c.h + c.slideVis).toFixed(4), +c.n[0].toFixed(3), +c.n[1].toFixed(3), +c.n[2].toFixed(3), +(c.roll + c.rollB).toFixed(3), c.env || 0, +(c.pg || 0).toFixed(4), +g.time.toFixed(4), c.v > 4000 ? 1 : 0]);
    if (g.rec.length >= 20000) g.recFull = true; }                       // a full buffer cannot become a ghost
  const gh = g.ghost; if (!gh) return; const S = gh.s, T = g.time;
  while (g.gi < S.length && T > S[g.gi][10]) g.gi++;
  const ended = g.gi >= S.length, i = Math.max(0, Math.min(S.length - 1, g.gi - 1)), a = S[i];
  let p = [a[0], a[1], a[2]];
  if (!ended && i > 1 && S.length - i > 2) p = ghostSpline(S[i - 1], a, S[i + 1], S[i + 2], (T - a[10]) / ((S[g.gi][10] - a[10]) || 1));
  g.gPose = { x: p[0], y: p[1], z: p[2], a, ended };                     // angles are taken from the sample, not blended
  if (g.state === 'race' && c.clockOn) c.pos = ended ? (g.total >= gh.best ? 2 : 1) : ((c.pg || 0) <= a[9] ? 2 : 1);
}
function tickObstacles(g, c, dt) {
  const Fx = Math.cos(c.h), Fz = -Math.sin(c.h);
  for (const o of g.obst) { if (o.gone) continue;
    if (!o.fly) { let hit = false;                                       // [code 0x124C0] within 1500 on each axis, then either body circle within its radius + 200
      if (Math.abs(c.x - o.x) < 1500 && Math.abs(c.z - o.z) < 1500 && Math.abs(c.y - o.y) < 1500)
        for (const a of c.cOffs) if (Math.hypot(c.x + Fx * a - o.x, c.z + Fz * a - o.z) - (c.cR + 100) < 100) hit = true;
      if (hit) { o.fly = true; o.v = 1.4 * c.v; o.vx = Fx; o.vz = Fz; o.vy = 0.02 * c.v; play('HIT_0');   // effect 5 = hit_0
        if (!o.hit) { o.hit = true; g.cones++; } }                       // each obstacle counts once
      continue; }

    // the height changes by vy every tick and vy drops by 500 per second; it tumbles at 0.008 x speed
    o.x += o.vx * o.v * dt; o.z += o.vz * o.v * dt; o.y += o.vy * REF_FPS * dt; o.vy -= 500 * dt; o.tum += o.v * 0.008 * dt;
    o.v = Math.max(0, o.v - 2000 * dt);                                  // slows by 2000 per second
    const gr = groundAt(g.world, o.x, o.z, o.y);
    if (!gr) { if (o.v === 0 && o.vy === 0) { o.gone = true; continue; } o.vx = -o.vx; o.vz = -o.vz; o.v *= 0.3; o.x += o.vx * 60; o.z += o.vz * 60; continue; }   // edge: back at 30 %
    if (o.y <= gr.y) { o.y = gr.y; o.vy = -o.vy * 0.8; if (Math.abs(o.vy) < 50) { o.vy = 0; if (o.v === 0) { o.fly = false; o.tum = 0; } } }   // ground: 80 %
  }
}

function finish(g, title) {
  if (g.state !== 'race' && g.state !== 'countdown') return; g.state = 'done'; g.doneT = 0; g.timeOver = title === 'TIME OUT';
  const c = g.car;
  if (!g.timeOver) {
    if (g.mode === 'carnage') { g.made = true; g.perfect = g.obst.length > 0 && g.cones === g.obst.length; c.pos = 1; }                    // [code 0x2401C]
    if (g.mode === 'slalom') { g.made = true; g.perfect = g.gates.length > 0 && g.nGates === g.gates.length && g.cones === 0; c.pos = 1; } // [code 0x23FC8]
    if (g.mode === 'attack') { if (g.ghost) c.pos = g.total >= g.ghost.best ? 2 : 1; g.made = c.pos === 1;                                // [code 0x23F50]
      if (g.made && !g.recFull) atkSave(g.tr.key, { car: g.params[1], paint: g.paint, slot: g.gSlot, best: g.total, s: g.rec }); }                             // [code 0x1FDC5] a winning run becomes the ghost
  } else if (g.mode === 'attack') c.pos = 2;                             // [code 0x24080]
  g.finalPos = c.pos;
  if (!g.timeOver) say(c.pos === 1 ? 'WIN' : 'LOSE', 0);   // [code 0x23ED8]
}

// ---- camera ---------------------------------------------------------------------------------
function camera(g, dt) {
  const c = g.car, k = CAMS[g.camMode], cm = g.cam;
  if (k.incar) {                                                         // [code 0x1A2C0] hangs on the suspension: body pitch, 3 x body roll, yaw with the slide
    cm.yaw = c.h + c.slideVis; cm.pitch = c.pitch + c.pitchB; cm.roll = 3 * c.rollB + c.rollG;
    g.tick ^= 31; cm.x = c.x + (c.state === 5 && c.gear ? g.tick : 0); cm.z = c.z; cm.y = c.y + c.yoff + c.susp + g.camHi; return; }       // camera_hi from TRACK_DATA
  cm.yaw = easeAng(cm.yaw, c.h, 0x51, dt);                               // [code 0x1A3F0] chase camera eases to the car's heading,
  cm.roll = easeAng(cm.roll, c.rollG + c.rollB, 0x51, dt);               // its roll and its pitch
  cm.pitch = ease(cm.pitch, c.pitch + c.pitchB + k.pitch, 0x51, dt);
  const cp = Math.cos(cm.pitch);
  cm.x = c.x - Math.cos(cm.yaw) * k.dist * cp; cm.z = c.z + Math.sin(cm.yaw) * k.dist * cp;
  cm.y = ease(cm.y, c.y + k.up - Math.sin(cm.pitch) * k.dist, 0, dt);    // the height uses table entry 0: it follows almost at once
}

// model matrix: heading, ground normal, then the body's own roll and pitch
function carMatrix(x, y, z, h, n, roll, pitch) {
  const F = [Math.cos(h), 0, -Math.sin(h)], up = n || [0, 1, 0], d = dot(F, up);
  let fwd = norm([F[0] - up[0] * d, F[1] - up[1] * d, F[2] - up[2] * d]);
  let right = norm(cross(fwd, up)), up2 = cross(right, fwd);
  const rot = (a, b, t) => { const ct = Math.cos(t), st = Math.sin(t); return [[a[0]*ct + b[0]*st, a[1]*ct + b[1]*st, a[2]*ct + b[2]*st], [b[0]*ct - a[0]*st, b[1]*ct - a[1]*st, b[2]*ct - a[2]*st]]; };
  if (roll) [right, up2] = rot(right, up2, roll);
  if (pitch) [fwd, up2] = rot(fwd, up2, pitch);
  return [right[0],right[1],right[2],0, up2[0],up2[1],up2[2],0, -fwd[0],-fwd[1],-fwd[2],0, x,y,z,1];
}

const TAN_H = 0.625;       // [VIS.TAB / projection] half the 640-pixel screen over a focal length of 512
function render(g) {
  R.frame(); R.fx.begin(); let cm = g.cam;
  const c = g.car, asp = R.aspect(), incar = !!CAMS[g.camMode].incar;
  let tanV = asp >= 4 / 3 ? TAN_H * 0.75 : TAN_H / asp;
  if (FX.has('speed')) { const e = g.fx, T = g.time;                     // [enhanced] wider view at speed, shake off the road and after a hit; the camera's own state is left alone
    if (!CAMS[g.camMode].cockpit) tanV *= 1 + 0.16 * Math.pow(e.speed, 2.2);
    const amp = e.jolt + (c.offroad && c.yoff <= 0 ? 0.35 * Math.min(1, c.v / 6000) : 0) + 0.05 * Math.pow(e.speed, 4), k = amp * (incar ? 0.5 : 1);
    if (k > 0.001) { const w = (a, b) => Math.sin(T * a) * 0.6 + Math.sin(T * b + 1.7) * 0.4;
      cm = Object.assign({}, cm, { y: cm.y + 22 * k * w(71, 113), yaw: cm.yaw + 0.006 * k * w(59, 97), pitch: cm.pitch + 0.008 * k * w(67, 103), roll: cm.roll + 0.012 * k * w(41, 83) }); } }
  const fovY = 2 * Math.atan(tanV);
  const cp = Math.cos(cm.pitch), dir = [Math.cos(cm.yaw) * cp, Math.sin(cm.pitch), -Math.sin(cm.yaw) * cp];
  const eye = [cm.x, cm.y, cm.z], rt = [Math.sin(cm.yaw), 0, Math.cos(cm.yaw)], sr = Math.sin(cm.roll), cr = Math.cos(cm.roll);
  const cockpit = !!CAMS[g.camMode].cockpit, proj = persp(fovY, asp, incar ? 30 : 60, 1200000), vOff = cockpit ? (200 - 132) / 200 : 0;
  proj[9] = -vOff;                                                       // cockpit view: the picture's centre is row 132 of 400
  const ck = $('cock'); if (ck.hidden === cockpit) { ck.hidden = !cockpit; if (cockpit) ck.src = g.cock; }
  const glow = [], cones = [], lit = FX.S.on && g.gfxLight.night;
  const view = lookAt(eye, [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]], [-rt[0] * sr, cr, -rt[2] * sr]), mvp = mul(proj, view); R.setView(view);
  // [code 0xC2270] the reflection slides with each car's movement as seen from the camera: movement x gain is added up and
  // its whole part, modulo 256, shifts the picture. The gain is 0.002 in the open and 0.03 in the reflection zones [0x1814C].
  const envOf = (o, x, y, z) => { if (o.ex == null) { o.ex = x; o.ey = y; o.ez = z; o.eu = 0; o.ev = 0; }
    const dx = x - o.ex, dy = y - o.ey, dz = z - o.ez; o.ex = x; o.ey = y; o.ez = z;
    o.eu += (view[0] * dx + view[4] * dy + view[8] * dz) * g.envGain; o.ev += (view[2] * dx + view[6] * dy + view[10] * dz) * g.envGain;
    return [Math.round(o.eu) & 255, Math.round(o.ev) & 255]; };
  const ph = (g.time * 0.3) % 1, tph = (ph * 4) % 1;                    // [code 0x1FCD0] scenery phase advances 0.3 per second; textures loop 4 times in it
  const carPh = (paint, brk, v) => paint + (brk ? 0 : 0.25) + (v > 4000 ? 0 : 0.125);   // [code 0x173A4] paint scheme, brake lights, wheel blur
  R.drawBatches(g.batches, mvp, null, tph);
  for (const a of g.anims) R.drawBatches(a.batches, mvp, a.matrix(ph), tph);
  if (g.gPose && g.ghostMesh) { const q = g.gPose, a = q.a; R.drawBatches(g.shadow, mvp, carMatrix(q.x, q.y + 6, q.z, a[3], [a[4], a[5], a[6]], 0, 0));
    R.drawBatches(g.ghostMesh, mvp, carMatrix(q.x, q.y, q.z, a[3], [a[4], a[5], a[6]], a[7], 0), carPh(g.ghost.paint || 0, false, a[11] ? 5000 : 0), a[8], envOf(q, q.x, q.y, q.z)); }
  for (const o of g.obst) if (!o.gone) R.drawBatches(o.mesh, mvp, carMatrix(o.x, o.y, o.z, o.h, null, o.tum, o.tum * 0.5));
  for (const t of g.traffic) { if (!t.mesh) continue; const s = atDist(t.line, t.dist); if (Math.hypot(s.p[0] - cm.x, s.p[2] - cm.z) < 52000) R.drawBatches(t.mesh, mvp, carMatrix(s.p[0], s.p[1], s.p[2], s.head, null, 0, 0)); }
  for (const o of g.opps) { const q = FX.pose(o); R.drawBatches(g.shadow, mvp, carMatrix(q.x, q.y + 6, q.z, o.h + q.yaw, o.n, 0, 0)); const om = carMatrix(q.x, q.y + (o.state === 1 ? 250 * Math.abs(Math.sin(o.aR + o.aP)) : 0), q.z, o.h + q.yaw + o.slide + o.aY, o.n, o.lean + o.bRoll + o.aR, o.bPitch + o.aP); if (lit) FX.carLamps(o.lamps, om, o.v < (o.gfxV || 0) - 20, false, glow, cones); o.gfxV = o.v; R.drawBatches(o.mesh, mvp, om, carPh(o.paint, false, o.v), c.env || 0, envOf(o, o.x, o.y, o.z)); }
  const pm = carMatrix(c.x, c.y + c.susp + c.yoff + (c.state === 1 ? 250 * Math.abs(Math.sin(c.roll)) : 0), c.z, c.h + c.slideVis, c.n, c.roll + c.rollB, c.pitchB); if (lit) { const og = []; FX.carLamps(g.lamps, pm, c.brk > 0, true, og, cones); if (!incar) glow.push(...og); }
  if (!incar) {
    R.drawBatches(g.shadow, mvp, carMatrix(c.x, c.y + 6, c.z, c.h + c.slideVis, c.n, 0, 0));
    R.drawBatches(g.playerMesh, mvp, pm, carPh(g.paint, c.brk > 0, c.v), c.env || 0, envOf(c, c.x, c.y, c.z));
  }
  if (!FX.has('smoke')) { const hh = c.h + c.slideVis, fx = Math.cos(hh), fz = -Math.sin(hh), rx = Math.sin(hh), rz = Math.cos(hh);   // smoke puffs
    for (const p of g.smoke) R.drawBatches(g.smokeMesh, mvp, carMatrix(c.x + rx * p.lx - fx * p.lz, c.y + 284, c.z + rz * p.lx - fz * p.lz, hh, null, 0, 0), p.t); }
  // [code 0x83CA8] sky picture: drawn at twice its size, its bottom 42 rows below the horizon, moved one screen pixel per
  // 1/2048 of a turn (so it repeats every half turn); the rest of the screen below it is one flat colour
  const sky = $('sky'), W = innerWidth, H = innerHeight, Fpx = (H / 2) / tanV, sh = asp >= 4 / 3 ? (H * 4 / 3) / 640 : W / 640, sv = sh * 1.2;
  const hy = H / 2 + Math.tan(cm.pitch) * Fpx - vOff * H / 2;
  sky.style.backgroundSize = (1024 * sh) + 'px ' + (512 * sv) + 'px';
  const skyX = (cm.yaw - Math.PI / 2) * 1024 / Math.PI * sh, skyY = hy + 42 * sv - 512 * sv;
  sky.style.backgroundPosition = ((cm.yaw - Math.PI / 2) * 1024 / Math.PI * sh) + 'px ' + (hy + 42 * sv - 512 * sv) + 'px';
  if (!FX.S.on) return;
  // [enhanced] everything collected above is drawn here
  const dp = $('cv').width / W, dpy = $('cv').height / H, cpr = [view[0], view[4], view[8]], cup = [view[1], view[5], view[9]], own = cones.pop();
  cones.sort((a, b) => Math.hypot(a.p[0] - cm.x, a.p[2] - cm.z) - Math.hypot(b.p[0] - cm.x, b.p[2] - cm.z)); if (own) cones.unshift(own);
  const quadsAt = FX.quads(g, R.fx, eye, cpr, cup, glow);
  // [enhanced] real reflections: six 90° views from the car for the cube probe (window height; the whole scene, near to far)
  let probe = null;
  if (FX.has('glass')) { const pc = [c.x, c.y + c.susp + 300, c.z], pp = persp(Math.PI / 2, 1, 80, 1200000);
    probe = { center: pc, mvp: PROBE_FACES.map(F => mul(pp, lookAt(pc, [pc[0] + F.d[0], pc[1] + F.d[1], pc[2] + F.d[2]], F.u))) }; }
  R.fx.flush({ near: incar ? 30 : 60, view, mul, eye, light: g.gfxLight, lights: cones, quadsAt, probe,
    proj: (n, f) => { const p = persp(fovY, asp, n, f); p[9] = -vOff; return p; },
    sky: { res: [W * dp, H * dpy], mid: [W * dp / 2, (H / 2 - vOff * H / 2) * dpy], size: [1024 * sh * dp, 512 * sv * dpy], pos: [skyX * dp, skyY * dpy], roll: cm.roll } });
}

// ---- HUD [code 0x23420, 0x23A94, 0x20D20, 0x21058, 0x219EC]: the game's fonts and pictures at the game's own places on its
// 640 x 400 screen. A text pixel is the font's 4-bit value plus 16 x the colour number, looked up in the track's palette.
const HUD = { fonts: [], tint: {}, spr: [], cd: null, txt: [] };
function hudInit() {
  SCR.load('data/hud.js', 'hud').then(h => { HUD.fonts = h.fonts; for (const f of h.fonts) { f.img = new Image(); f.img.src = f.png; f.cell = Math.max(...f.widths) + 2; } }).catch(() => {});
  for (const im of M.images) { const m = /^GAMEH\.SPR #(\d+)$/.exec(im.name); if (m) { const e = HUD.spr[+m[1]] = { img: new Image(), off: im.off || [0, 0], w: im.w, h: im.h }; e.img.src = SCR.url(im.src); } }
  for (const [k, re] of [['cd', /^CDFRONTH/], ['let', /^IMPLET_H/], ['res', /^IMPRES_H/]]) { const im = M.images.find(im => re.test(im.name)); if (im) { HUD[k] = new Image(); HUD[k].src = SCR.url(im.src); } }
  const t = (M.texts || []).find(t => t.name === 'GAME.TXT'); HUD.txt = t ? t.text.split(/\r?\n/) : [];
}
function fontSheet(fi, col, pal) {
  const key = fi + ':' + col; if (HUD.tint[key]) return HUD.tint[key];
  const f = HUD.fonts[fi]; if (!f || !f.img.complete || !f.img.naturalWidth) return null;
  const cv = document.createElement('canvas'); cv.width = f.w; cv.height = f.h; const x = cv.getContext('2d'); x.drawImage(f.img, 0, 0);
  const d = x.getImageData(0, 0, f.w, f.h), p = d.data;
  for (let i = 0; i < p.length; i += 4) { const v = Math.round(p[i] / 17); if (!v) p[i + 3] = 0; else { const q = (col * 16 + v) * 3; p[i] = pal[q]; p[i + 1] = pal[q + 1]; p[i + 2] = pal[q + 2]; p[i + 3] = 255; } }
  x.putImageData(d, 0, 0); return HUD.tint[key] = cv;
}
// width of a text: every letter advances by its own width + 1 [code 0x25020]
const hudWidth = (fi, str) => { const f = HUD.fonts[fi]; let w = 0; if (f) for (const ch of str) { const gi = ch.charCodeAt(0) - f.first; if (gi >= 0 && gi < f.widths.length) w += f.widths[gi] + 1; } return w; };
const hms = t => { const s = Math.floor(t); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') + ':' + String(Math.floor((t - s) * 100)).padStart(2, '0'); };

function drawHud(g) {
  const cv = $('hudc'); if (cv.width !== $('cv').width || cv.height !== $('cv').height) { cv.width = $('cv').width; cv.height = $('cv').height; }
  const x = cv.getContext('2d'), W = cv.width, H = cv.height, c = g.car; x.clearRect(0, 0, W, H); x.imageSmoothingEnabled = false;
  if (!HUD.fonts.length) return;
  const asp = W / H, cockpit = !!CAMS[g.camMode].cockpit;
  let sh = asp >= 4 / 3 ? (H * 4 / 3) / 640 : W / 640, sv = asp >= 4 / 3 ? H / 400 : sh * 1.2;
  if (cockpit) { sh = W / 640; sv = H / 400; }                           // the cockpit picture is stretched over the window, so its dials are too
  const OX = { l: 0, c: (W - 640 * sh) / 2, r: W - 640 * sh }, OY = { t: 0, m: (H - 400 * sv) / 2, b: H - 400 * sv };
  const text = (fi, col, X, Y, str, ax, ay, fixed, sc = 1) => { const f = HUD.fonts[fi], sheet = fontSheet(fi, col, g.pal); if (!sheet) return;
    const cw = f.w / 16; let px = X;
    for (const ch of String(str)) { const gi = ch.charCodeAt(0) - f.first; if (gi < 0 || gi >= f.widths.length) continue; const w = f.widths[gi], dx = fixed ? px + ((f.cell - w - 1) >> 1) : px;
      x.drawImage(sheet, (gi % 16) * cw + 1, ((gi / 16) | 0) * (f.height + 2) + 1, w, f.height, OX[ax] + dx * sh, OY[ay] + Y * sv, w * sh * sc, f.height * sv * sc); px += (fixed ? f.cell : w + 1) * sc; } };
  const centre = (fi, col, Y, str) => text(fi, col, 320 - hudWidth(fi, str) / 2, Y, str, 'c', 'm');     // [code 0x2E7CC]
  const sprite = (n, X, Y, ax, ay) => { const e = HUD.spr[n]; if (e && e.img.complete && e.img.naturalWidth) x.drawImage(e.img, OX[ax] + (X + e.off[0]) * sh, OY[ay] + (Y + e.off[1]) * sv, e.w * sh, e.h * sv); };
  const dark = (X, Y, w, h, ax, ay) => { x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(OX[ax] + X * sh, OY[ay] + Y * sv, w * sh, h * sv); };
  const palCol = i => 'rgb(' + g.pal[i * 3] + ',' + g.pal[i * 3 + 1] + ',' + g.pal[i * 3 + 2] + ')';

  // a full-screen picture: on a wide window its left and right halves go to the window's edges
  const overlay = im => { if (!im || !im.complete || !im.naturalWidth) return;
    for (const [ax, u] of [['l', 0], ['r', 320]]) for (const [ay, v] of [['t', 0], ['b', 200]]) x.drawImage(im, u, v, 320, 200, OX[ax] + u * sh, OY[ay] + v * sv, 320 * sh, 200 * sv); };
  // [code 0x2392C] a needle: three lines from the pivot and from one pixel either side of it to the tip; its angle starts 2 radians back
  const needle = (cx, cy, L, val, col, ax, ay) => { const a = val - 2, tx = cx + Math.sin(a) * L, ty = cy - Math.cos(a) * L; x.strokeStyle = palCol(col); x.lineWidth = Math.max(1.5, sv); x.beginPath();
    for (const o of [null, Math.PI / 2, -Math.PI / 2]) { x.moveTo(OX[ax] + (cx + (o == null ? 0 : Math.sin(a + o))) * sh, OY[ay] + (cy - (o == null ? 0 : Math.cos(a + o))) * sv); x.lineTo(OX[ax] + tx * sh, OY[ay] + ty * sv); }
    x.stroke(); };
  if (g.state === 'standings') {                                         // [code 0x2CF68] the championship standings: a screen of its own, not an overlay
    const s = g.stand, blink = (performance.now() / 160 | 0) & 1;        // font 0 is the only HUD font with letters, so the whole screen is drawn in it, scaled
    const SC = 0.42, cen = (col, Y, str, sc) => text(0, col, 320 - hudWidth(0, str) * sc / 2, Y, str, 'c', 'm', false, sc);
    x.fillStyle = '#05070c'; x.fillRect(0, 0, W, H);
    cen(2, 22, s.L.name + ' LEAGUE', 0.8);
    const cols = [['TRACK', 40], ['POS', 300], ['TIME', 390], ['SCORE', 540]];   // x 56 / 176 / 340 / 492 in the game
    for (const [t, cx] of cols) text(0, 5, cx, 86, t, 'c', 'm', false, SC);
    s.results.forEach((r, i) => { const y = 112 + 22 * i;
      text(0, 2, cols[0][1], y, (r.trackIdx + 1) + ' ' + (M.tracks[r.trackIdx] ? M.tracks[r.trackIdx].name : '').slice(0, 10), 'c', 'm', false, SC);
      text(0, 2, cols[1][1], y, r.timeOut ? 'OUT' : (HUD.txt[r.pos] || String(r.pos)), 'c', 'm', false, SC);
      text(0, 2, cols[2][1], y, hms(r.time), 'c', 'm', false, SC); text(0, 2, cols[3][1], y, String(r.score), 'c', 'm', false, SC); });
    text(0, 5, cols[0][1], 258, (CH[5] && CH[5][0] || 'TOTAL SCORE') + '  ' + s.total, 'c', 'm', false, SC);
    text(0, 5, cols[2][1], 258, (CH[4] && CH[4][0] || 'QUALIFY') + ' ' + s.qualify, 'c', 'm', false, SC);
    if (s.msg) s.msg.forEach((m, i) => cen(s.lost ? 14 : 2, 288 + 20 * i, m, SC));
    let bw = s.opts.reduce((w, o) => w + hudWidth(0, o) * 0.7 + 40, 0) - 40, bx = 320 - bw / 2;
    s.opts.forEach((o, i) => { text(0, i === s.sel && blink ? 2 : 14, bx, 360, o, 'c', 'm', false, 0.7); bx += hudWidth(0, o) * 0.7 + 40; });
    return; }
  overlay(HUD.let);                                                      // [code 0x236B6] the labels: LAP, POSITION, TOTAL, LAP TIME, BEST LAP
  if (cockpit) { const D = g.dial;                                       // [code 0x236FC] dashboard: speed needle 234 degrees at maxspd, revs 207 at maxrpm, a lamp for the gear
    if (D) { needle(D[1][0] * 2, D[1][1] * 2, D[0][0] * 2, g.ndSpd * 4.08407, 255, 'l', 't'); needle(D[2][0] * 2, D[2][1] * 2, D[0][0] * 2, g.ndRpm * 3.61283, 255, 'l', 't');
      const gp = D[3 + c.gear]; if (gp) sprite(D[0][1] + c.gear, gp[0], gp[1], 'l', 't'); } }
  else {                                                                 // [code 0x2381C] outside views: the rev counter picture, speed (units x 0.017) and gear in its windows
    overlay(HUD.res); text(2, 7, 542, 374, String(Math.floor(c.v * 0.017)).padStart(3, '0'), 'r', 'b', true); text(2, 1, 608, 374, c.gear, 'r', 'b', true);
    needle(542, 336, 60, g.ndRpm * Math.PI, 0x75, 'r', 'b'); }

  if (!g.noClock) centre(6, 2, 32, String(Math.floor(g.timeLeft)));       // the countdown, top centre
  const lapStr = Math.min(c.lapsDone + 1, g.nLaps) + ':';                // in this font ':' is the slash
  text(1, 5, 16, 22, lapStr, 'l', 't'); text(4, 5, 16 + hudWidth(1, lapStr) + 10, 40, g.nLaps, 'l', 't');
  text(1, 5, 552, 22, c.pos, 'r', 't');                                  // position
  text(3, 2, 16, 112, hms(g.total), 'l', 't'); text(3, 2, 16, 144, hms(c.lapT), 'l', 't'); text(3, 2, 16, 176, c.bestLap == null ? '00:00:00' : hms(c.bestLap), 'l', 't');

  // [code 0x23A94] map: a darkened 144 x 144 window, the road edges turned so that ahead is up, rivals as dots
  if (g.mapZoom) { const s = [0, 0x30, 0x60, 0x90][g.mapZoom] / 65536, Fx = Math.cos(c.h), Fz = -Math.sin(c.h), Rx = Math.sin(c.h), Rz = Math.cos(c.h);
    const mx = (px, pz) => OX.l + (39 + ((px - c.x) * Rx + (pz - c.z) * Rz) * s) * 2 * sh, my = (px, pz) => OY.b + (159 - ((px - c.x) * Fx + (pz - c.z) * Fz) * s) * 2 * sv;
    dark(8, 248, 144, 144, 'l', 'b'); x.save(); x.beginPath(); x.rect(OX.l + 8 * sh, OY.b + 248 * sv, 144 * sh, 144 * sv); x.clip();
    const R2 = (110 / s) ** 2; x.strokeStyle = palCol(255); x.lineWidth = Math.max(1, sh); x.beginPath();
    for (const e of g.walls.segs) { if ((e.mx - c.x) ** 2 + (e.mz - c.z) ** 2 > R2) continue; x.moveTo(mx(e.ax, e.az), my(e.ax, e.az)); x.lineTo(mx(e.bx, e.bz), my(e.bx, e.bz)); }
    x.stroke();
    if (g.gPose) { const e = HUD.spr[6]; if (e && e.img.complete) x.drawImage(e.img, mx(g.gPose.x, g.gPose.z) + e.off[0] * sh, my(g.gPose.x, g.gPose.z) + e.off[1] * sv, e.w * sh, e.h * sv); }   // the ghost
    for (const o of g.opps) { const e = HUD.spr[5]; if (e && e.img.complete) x.drawImage(e.img, mx(o.x, o.z) + e.off[0] * sh, my(o.x, o.z) + e.off[1] * sv, e.w * sh, e.h * sv); }
    x.restore(); sprite(4, 76, 316, 'l', 'b'); }

  if (g.light >= 0) sprite(g.light, 240, 108, 'c', 'm');                  // start lights
  if (g.state === 'done') {                                              // [code 0x21058, 0x240C4] result lines
    if (g.timeOver) centre(0, 2, 180, HUD.txt[22] || 'TIME OVER');
    else if (g.mode !== 'race') { centre(0, 2, 180, g.made ? (HUD.txt[14] || 'YOU MADE IT!') : (HUD.txt[13] || 'TRY AGAIN'));   // [code 0x241D4, 0x2420C, 0x24264]
      if (g.perfect) centre(0, 2, 240, HUD.txt[15] || 'PERFECT!'); }
    else { if (g.finalPos === 1) centre(0, 2, 124, HUD.txt[11] || 'GREAT!');
      centre(0, 2, 180, (HUD.txt[g.finalPos] || g.finalPos) + ' ' + (HUD.txt[0] || 'POSITION')); centre(0, 2, 240, hms(g.total)); } }
  if (g.paused) {                                                        // [code 0x21338] the CD player: the picture behind is darkened twice, then CDFRONT
    const cd = g.cd || (g.cd = { sel: 0, mode: 0, disc: true, pressUntil: 0 });
    x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(0, 0, W, H); x.fillRect(0, 0, W, H);
    if (HUD.cd && HUD.cd.complete && HUD.cd.naturalWidth) overlay(HUD.cd);
    const nTr = (M.cd || []).length, cur = g.cdIdx < 0 ? 0 : g.cdIdx, blink = (performance.now() / 300 | 0) & 1;
    for (let i = 0; i < nTr; i++) { const tx = 128 + 26 * (i % 7), ty = 156 + (i < 7 ? 0 : 14); text(5, i === cur ? (blink ? 3 : 7) : 5, tx, ty, String(i + 2), 'c', 'm'); }   // [code 0x23E44] track numbers, the current one blinking
    const msg = !nTr ? (HUD.txt[16] || 'NO DISK') : !cd.disc ? (HUD.txt[18] || 'PLEASE INSERT DISK') : 'TRACK ' + (cur + 2) + '   ' + ['CD', 'FX', 'MU'][cd.mode];
    text(5, 3, 128, 138, msg, 'c', 'm');                                 // [code] the message line at (128,140)
    if (cd.disc && nTr) { const lv = SND.vol[['CD', 'FX', 'MU'][cd.mode]]; x.strokeStyle = palCol(255); x.lineWidth = Math.max(1, sh);   // the volume: up to 31 lines from x 170
      for (let i = 0; i < lv; i++) { const vx = OX.c + (170 + i * 2) * sh; x.beginPath(); x.moveTo(vx, OY.m + 176 * sv); x.lineTo(vx, OY.m + 186 * sv); x.stroke(); } }
    const bx = [118, 166, 226, 274, 326, 350, 434], pressed = performance.now() < cd.pressUntil;   // [code] the seven buttons along y 194
    const mx = OX.c + (bx[cd.sel] + 8) * sh, my = OY.m + (pressed ? 206 : 190) * sv;
    x.fillStyle = pressed ? palCol(255) : '#ff6a3d'; x.beginPath(); x.moveTo(mx, my); x.lineTo(mx - 6 * sh, my - 8 * sv); x.lineTo(mx + 6 * sh, my - 8 * sv); x.closePath(); x.fill();
    const labels = ['PLAY', 'EJECT', 'PREV', 'NEXT', 'VOL-', 'VOL+', 'MODE']; text(3, 5, 320 - hudWidth(3, labels[cd.sel]) / 2, 214, labels[cd.sel], 'c', 'm'); }
  if (g.state === 'again') {                                             // [code 0x219EC] darkened three times, then the question
    x.fillStyle = 'rgba(0,0,0,0.3)'; for (let i = 0; i < 3; i++) x.fillRect(0, 0, W, H);
    const blink = (performance.now() / 160 | 0) & 1;
    centre(0, 2, 104, HUD.txt[19] || 'PLAY AGAIN?'); centre(0, g.sel === 0 && blink ? 2 : 14, 184, HUD.txt[20] || 'YES'); centre(0, g.sel === 1 && blink ? 2 : 14, 244, HUD.txt[21] || 'NO'); }
}
// CD player: the circuit's tune, or another track with the arrow keys while paused
function cdPlay(g) { if (SND.music) { SND.music.pause(); SND.music = null; } const cd = M.cd[g.cdIdx]; if (!cd || !SND.on) return;
  SND.music = new Audio(SCR.url(cd.src)); SND.music.loop = true; SND.music.volume = SND.vol.CD / 31; SND.music.play().catch(() => {}); }
function cdStep(g, d) { const n = (M.cd || []).length; if (!n) return; g.cdIdx = ((g.cdIdx < 0 ? 0 : g.cdIdx + d) % n + n) % n; play('CLICK'); cdPlay(g); }

function sounds(g, fdt) {
  const c = g.car, run = !g.paused && g.state !== 'again';
  const eng = c.env === 0.5 ? 'AUTOGALL' : 'AUTOMOTO', engOn = run && (g.state !== 'done' || c.v > 50);       // [code 0x1820F] the tunnel zones have their own engine sample
  loopSnd(eng, engOn, VOL[eng], 0.5 + c.rpm * 14 / 65536); loopSnd(eng === 'AUTOMOTO' ? 'AUTOGALL' : 'AUTOMOTO', false);
  // [code 0x21B9C] traffic and fixed sound sources: heard within 40000 units, loudness (1 - d / 40000) squared, pitch moved by the closing speed
  for (const t of g.traffic) { if (!t.snd) continue; const d = Math.hypot(t.x - c.x, t.z - c.z), on = run && SND.on && d < 40000;
    if (!t.a) { if (!on) continue; t.a = new Audio(SCR.url('snd/' + t.snd + '.wav')); SND.spot.push(t.a); t.a.loop = true; t.a.preservesPitch = false; t.d = d; }
    if (!on) { if (!t.a.paused) t.a.pause(); t.d = d; continue; }
    t.a.volume = clamp(((40000 - d) / 40000) ** 2, 0, 1); t.a.playbackRate = clamp(1 + 9 * (fdt > 0 ? (t.d - d) / (fdt * REF_FPS) : 0) / 65536, 0.25, 4); t.d = d;
    if (t.a.paused) t.a.play().catch(() => {}); }     // [code 0x19442] engine pitch
  const squeal = c.state === 5 || Math.abs(c.slideVis) > 0.23 || c.bskid !== 0;                    // [code 0x180C6]
  loopSnd('SKIDFX', run && squeal && c.state !== 1, VOL.SKIDFX, 1);
  // [code 0x1E00C] rival engines: three voices at most, for the nearest rivals within 35000 units. Pitch = 13568 + 2.4 x speed
  // + 9 x the distance closed in a frame, out of 65536; loudness falls with the square of (1 - distance / 35000).
  // On the grid the rivals rev: sin(number x 0.5 x time) x 15000 stands in for the speed [code 0x20E87].
  while (SND.opp.length < 3) { const a = new Audio(SCR.url('snd/OPPMOTOR.wav')); a.loop = true; a.preservesPitch = false; SND.opp.push({ a, o: null, d: 0 }); }
  const near = run && SND.on ? g.opps.map((o, i) => ({ o, i, d: Math.hypot(o.x - c.x, o.z - c.z) })).filter(e => e.d < 35000).sort((a, b) => a.d - b.d).slice(0, 3) : [];
  for (const v of SND.opp) if (v.o && !near.some(e => e.o === v.o)) v.o = null;
  for (const e of near) if (!SND.opp.some(v => v.o === e.o)) { const v = SND.opp.find(v => !v.o); if (v) { v.o = e.o; v.d = e.d; } }
  for (const v of SND.opp) { if (!v.o) { if (!v.a.paused) v.a.pause(); continue; }
    const e = near.find(e => e.o === v.o), spd = g.state === 'countdown' ? Math.abs(Math.sin(e.i * 0.5 * g.lightT)) * 15000 : v.o.v;
    const closing = fdt > 0 ? (v.d - e.d) / (fdt * REF_FPS) : 0; v.d = e.d;
    v.a.playbackRate = clamp((13568 + 2.4 * spd + 9 * closing) / 65536, 0.1, 4); v.a.volume = clamp(((35000 - e.d) / 35000) ** 2 * 23552 / 32767, 0, 1);
    if (v.a.paused) v.a.play().catch(() => {}); }
}

// ---- boot ----------------------------------------------------------------------------------
function resize() { const cv = $('cv'), dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; }
addEventListener('resize', resize); resize();
R = Renderer($('cv'));

M.tracks.forEach((t, i) => $('selTrack').append(new Option((i + 1) + ' · ' + t.name, i)));
M.cars.rows.filter(c => c.menu).forEach(c => $('selCar').append(new Option(c.menu[0] + (c.vals[6] === '1' ? ' · automatic' : ' · manual') + ' — ' + c.menu[2] + ' km/h', c.id)));
hudInit();
$('ctlBtn').onclick = () => { $('ctl').hidden = !$('ctl').hidden; ctlPanel(); };
$('ctlReset').onclick = () => { BIND = JSON.parse(JSON.stringify(DEF_BIND)); try { localStorage.removeItem('screamer-controls'); } catch (e) {} rebinding = null; ctlPanel(); };
$('go').onclick = () => { $('go').disabled = true; SND.on = $('selSnd').value === '1';
  if ($('selMode').value === 'champ') champBegin();
  else startGame(+$('selTrack').value, +$('selCar').value, +$('selOpp').value, +$('selLaps').value, $('selDiff').value, $('selMode').value); };
$('selMode').onchange = () => { const v = $('selMode').value, sp = v !== 'race' && v !== 'champ', ch = v === 'champ';
  $('selOpp').disabled = sp || ch; $('selLaps').disabled = sp || ch; $('selTrack').disabled = ch; $('selDiff').disabled = ch; };
if ($('champResume')) $('champResume').onclick = () => { if (CHAMP) { SND.on = $('selSnd').value === '1'; champRace(); } };
champBtn();
// [cheat 0x289BC] five-letter codes typed in the menu; letters count on key release, Q cannot be typed
addEventListener('keyup', e => { if (game || $('menu').hidden) return; const c = e.key && e.key.length === 1 ? e.key.toUpperCase() : '';
  if (!/[A-Z]/.test(c) || c === 'Q') return; cheatBuf = (cheatBuf + c).slice(-5);
  if (CHEATS[cheatBuf]) { CHEATS[cheatBuf](); play('CLICK'); flashCheat(cheatBuf); cheatBuf = ''; } });
window.SCRGAME = () => game;
window.SCRCH = { champBegin, champRace, enterStandings, standChoose, cdAct, CHEATS, CHEAT, LEAGUES, CH, get CHAMP() { return CHAMP; } };
window.SCRTEST = { start: startGame, step, render: g => { render(g); drawHud(g); }, g: () => game, atDist, keys, respawn, groundAt };   // headless driving tests
})();
