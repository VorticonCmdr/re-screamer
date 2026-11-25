(function () {
const M = window.MANIFEST, main = document.getElementById('main'), nav = document.getElementById('navlist');
const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const k in (attrs || {})) { const v = attrs[k]; if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v); } for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c)); return e; };
const fmt = n => n.toLocaleString('en-US'), dur = s => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
if (!M) { main.append(el('h2', {}, 'No game loaded'), el('p', { class: 'lead' }, 'Reload the page and open your game folder or CD image.')); return; }
let scene = null, stopAudio = () => {};
const cleanup = () => { if (scene) { scene.destroy(); scene = null; } stopAudio(); stopAudio = () => {}; main.className = ''; main.replaceChildren(); };
const select = (opts, on, cur) => { const s = el('select', { onchange: () => on(s.value) }, opts.map(o => el('option', { value: o[0], selected: o[0] === cur }, o[1]))); return s; };

// ------------------------------------------------------------------ images
let bgMode = 'checker';
const bgPick = redraw => el('label', {}, 'Background', select([['checker', 'checker'], ['black', 'black'], ['magenta', 'magenta']], v => { bgMode = v; redraw(); }, bgMode));
function lightbox(src, title, w, h) {
  const lb = document.getElementById('lightbox'), img = document.getElementById('lbimg'), bar = document.getElementById('lbbar'); let z = Math.max(1, Math.min(4, Math.floor(Math.min((innerWidth - 40) / w, (innerHeight - 90) / h))));
  const apply = () => { img.style.width = w * z + 'px'; zl.textContent = z + '×'; }; const zl = el('span', {});
  img.src = src; document.getElementById('lbwrap').className = bgMode;
  bar.replaceChildren(el('b', {}, title), el('span', { class: 'tag' }, w + '×' + h), el('button', { class: 'btn', onclick: () => { z = Math.max(1, z - 1); apply(); } }, '−'), zl, el('button', { class: 'btn', onclick: () => { z = Math.min(12, z + 1); apply(); } }, '+'),
    el('a', { href: src, download: '', class: 'btn', style: 'text-decoration:none;color:inherit;border:1px solid var(--line);border-radius:6px;padding:4px 10px' }, 'Save PNG'), el('button', { class: 'btn', style: 'margin-left:auto', onclick: () => lb.hidden = true }, 'Close (Esc)'));
  apply(); lb.hidden = false;
}
addEventListener('keydown', e => { if (e.key === 'Escape') document.getElementById('lightbox').hidden = true; });
function viewImages(group) {
  const all = M.images.filter(i => i.group === group); let arc = '', q = '';
  const grid = el('div', {});
  const draw = () => { grid.className = 'grid ' + bgMode; grid.replaceChildren(...all.filter(i => (!arc || i.arc === arc) && i.name.toLowerCase().includes(q)).map(i =>
    el('div', { class: 'tile', onclick: () => lightbox(SCR.url(i.src), i.arc + ' / ' + i.name, i.w, i.h) }, el('div', { class: 'pic' }, el('img', { src: SCR.url(i.src), loading: 'lazy', width: Math.min(i.w, 320), alt: i.name })), el('div', { class: 'cap' }, el('b', {}, i.name), ' ', i.w + '×' + i.h, (u => u ? el('div', { style: 'opacity:.75;max-width:320px;white-space:normal' }, u) : '')(i.sheet ? SPRITE_USE(i.sheet, +(/#(\d+)$/.exec(i.name) || [0, -1])[1]) : ''))))); };
  const arcs = [...new Set(all.map(i => i.arc))];
  const pals = [...new Set(all.map(i => i.pal).filter(Boolean))];
  main.append(el('h2', {}, group), el('p', { class: 'lead' }, IMG_NOTES[group] || '', pals.length ? ' Palette used: ' + pals.join(', ') + '.' : ''),
    el('div', { class: 'bar' }, el('label', {}, 'Archive', select([['', 'all (' + all.length + ')']].concat(arcs.map(a => [a, a])), v => { arc = v; draw(); }, '')),
      el('input', { type: 'search', placeholder: 'filter by name…', oninput: e => { q = e.target.value.toLowerCase(); draw(); } }), bgPick(draw)), grid);
  draw();
}
// Where the game draws each sprite (from the drawing code; index within the sheet)
const SPRITE_USE = (sheet, i) => {
  if (/^GAME[HL]\.SPR$/.test(sheet)) return i <= 3 ? 'start lights, step ' + i + ' (one step every 2 s; step 3 = green) — drawn at (240,108)' : i === 4 ? 'map: the player (76,316)' : i === 5 ? 'map: a rival' : i === 6 ? 'map: the Time Attack ghost'
    : i <= 10 ? 'CD player button, lit (play, eject, previous, next)' : i <= 14 ? 'CD player button, unlit' : i === 15 ? 'unused / blank' : i <= 22 ? 'gear lamp ' + (i === 16 ? 'N' : i - 16) + ' for one dashboard style (first sprite = "sprite" column of CARS.DTR COCKnn)'
    : i <= 54 ? 'gear lamps of the other dashboard styles (sets start at 23, 30, 37, 43, 49)' : i === 55 ? '"ENGINE ON"' : i === 56 ? '"AFTERBURNER"' : i <= 60 ? 'CD player volume −/+ states' : 'CD player MODE button';
  if (/^MENU[HL]\.SPR$/.test(sheet)) return i <= 1 ? 'left / right arrow on the car and track screens at (16,200) and (476,200)' : i <= 3 ? 'the same arrows while the picture is moving' : i <= 8 ? 'GRIP bar, value ' + (i - 4) : i <= 13 ? 'ACCELERATION bar, value ' + (i - 9)
    : i === 14 ? 'striped title behind the menu list, slides in to y 32' : i === 15 ? 'title on the menu list, slides in to x 86' : 'car side view ' + (i - 16) + ' (network player list)';
  if (/^LOGO[HL]\.SPR$/.test(sheet)) return ['intro credits page 1, y 8', 'intro credits page 2, y 56', 'intro credits pages 3–19, y 8'][i] || '';
  return ''; };
const IMG_NOTES = {
  'Screens': 'Full-screen PCX pictures (menus, loading screens, championship). “H” = 640×400 SVGA, “L” = 320×200 VGA.',
  'Setup screens': 'PCX pictures used by SETUP.EXE.',
  'Sprites': 'Frames from .SPR sheets (raw 8-bit, palette index 0 shown as transparent). Sprites carry no palette of their own, so each sheet is shown with the palette active where the game draws it.',
  'Cockpits & overlays': '.PKC files: full-screen run-length overlays (cockpit dashboards A/B per car, CD front, impact letters). Rendered with the track 1 palette.',
  'Track backgrounds': 'Horizon panorama (.BCK = PCX) of each track.',
  'Palettes & shade tables': '.SMG: 256-wide colour remap tables (64 light levels × 256 colours), drawn through the track palette.'
};
function viewFonts() {
  const grid = el('div', { class: 'grid black' });
  // Text tester: draws a line the way the game's text routine does (code 0x25020): every letter advances by its own width + 1;
  // a pixel is the font's 4-bit value + 16 x the colour number, looked up in the palette that is active.
  const withW = M.fonts.filter(f => f.widths), cv = el('canvas', { width: 900, height: 140, style: 'background:#123;max-width:100%;image-rendering:pixelated' }), note = el('span', { class: 'tag' });
  let fi = Math.max(0, withW.findIndex(f => /GAMEH\.FNT font 0/.test(f.name))), txt = 'PLAY AGAIN? 01:23:45', col = 2, palKey = (M.texsets.find(t => t.key === 'MAP1') || M.texsets[0]).key, pal = null, fixed = false;
  const imgs = {}; const img = f => imgs[f.src] || (imgs[f.src] = Object.assign(new Image(), { src: SCR.url(f.src), onload: () => drawT() }));
  const drawT = () => { const f = withW[fi]; if (!f) return; const im = img(f); if (!im.complete || !im.naturalWidth) return;
    const cw = f.w / 16, cell = Math.max(...f.widths) + 2, x = cv.getContext('2d'); let W = 8; const glyphs = [];
    for (const ch of txt) { const gi = ch.charCodeAt(0) - f.first; if (gi < 0 || gi >= f.widths.length) continue; const w = f.widths[gi]; glyphs.push([gi, w, fixed ? W + ((cell - w - 1) >> 1) : W]); W += fixed ? cell : w + 1; }
    cv.width = Math.max(300, W + 8); cv.height = f.height + 16; x.imageSmoothingEnabled = false;
    for (const [gi, w, px] of glyphs) x.drawImage(im, (gi % 16) * cw + 1, ((gi / 16) | 0) * (f.height + 2) + 1, w, f.height, px, 8, w, f.height);
    let tinted = false;
    if (pal) try { const d = x.getImageData(0, 0, cv.width, cv.height), p = d.data; for (let i = 0; i < p.length; i += 4) { const v = Math.round(p[i] / 17); if (!v || !p[i + 3]) { p[i + 3] = 0; continue; } const q = (col * 16 + v) * 3; p[i] = pal[q]; p[i + 1] = pal[q + 1]; p[i + 2] = pal[q + 2]; } x.putImageData(d, 0, 0); tinted = true; } catch (e) {}
    note.textContent = (W - 8) + ' px wide · ' + (tinted ? 'colour ' + col + ' = palette entries ' + col * 16 + '–' + (col * 16 + 15) : 'shown as grey coverage (colouring needs the page served over http, not opened as a file)'); };
  const loadPal = async () => { const set = M.texsets.find(t => t.key === palKey); try { const raw = await SCR.load(set.src, 'tex:' + palKey), b = atob(raw.pal); pal = new Uint8Array(768); for (let i = 0; i < 768; i++) pal[i] = b.charCodeAt(i); } catch (e) { pal = null; } drawT(); };
  main.append(el('h2', {}, 'Fonts'), el('p', { class: 'lead' }, '.FNT files hold several fonts each; glyphs are 4-bit (16 level) anti-aliased coverage masks, coloured by the game at draw time: pixel = glyph value + 16 × colour number in the active palette. Each letter advances by its width + 1; a control character switches to fixed width (widest glyph + 2), which the game uses for numbers.'),
    el('h3', {}, 'Text tester'),
    el('div', { class: 'bar' }, el('label', {}, 'Font', select(withW.map((f, i) => [String(i), f.arc + ' / ' + f.name + ' (' + f.height + ' px)']), v => { fi = +v; drawT(); }, String(fi))),
      el('input', { type: 'text', value: txt, style: 'min-width:260px', oninput: e => { txt = e.target.value.toUpperCase(); drawT(); } }),
      el('label', {}, 'Colour', select(Array.from({ length: 16 }, (_, i) => [String(i), String(i)]), v => { col = +v; drawT(); }, String(col))),
      el('label', {}, 'Palette', select(M.texsets.map(t => [t.key, t.name]), v => { palKey = v; loadPal(); }, palKey)),
      el('label', {}, el('input', { type: 'checkbox', onchange: e => { fixed = e.target.checked; drawT(); } }), ' fixed width'), note),
    el('div', {}, cv), el('h3', {}, 'All fonts'), grid);
  for (const f of M.fonts) grid.append(el('div', { class: 'tile', onclick: () => lightbox(SCR.url(f.src), f.arc + ' / ' + f.name, f.w, f.h) }, el('div', { class: 'pic' }, el('img', { src: SCR.url(f.src), loading: 'lazy', alt: f.name })),
    el('div', { class: 'cap' }, el('b', {}, f.name), ` height ${f.height}px · ${f.count} glyphs from chr ${f.first}`)));
  loadPal();
}

// ------------------------------------------------------------------ textures
let texKey = 'MAP1';
async function viewTextures() {
  const grid = el('div', {}), info = el('span', { class: 'tag' }); let token = {};
  const draw = async () => { const my = token = {}; grid.replaceChildren('loading…'); const set = M.texsets.find(t => t.key === texKey); const ts = GLV.decodeTexSet(await SCR.load(set.src, 'tex:' + texKey)); if (my !== token) return;
    grid.className = 'grid ' + bgMode; grid.replaceChildren(); let n = 0;
    ts.tex.forEach((t, i) => { if (!t.frames.length) return; n++; const cv = el('canvas', { width: t.w, height: t.h }); const ctx = cv.getContext('2d'); let fr = 0; const put = () => ctx.putImageData(new ImageData(t.frames[fr], t.w, t.h), 0, 0); put();
      const cap = el('div', { class: 'cap' }, el('b', {}, '#' + i), ` ${t.w}×${t.h}` + (t.frames.length > 1 ? ` · ${t.frames.length} frames (click)` : ''));
      grid.append(el('div', { class: 'tile', title: 'type ' + t.type + ', colour ' + t.c, onclick: () => { if (t.frames.length > 1) { fr = (fr + 1) % t.frames.length; put(); } } }, el('div', { class: 'pic' }, cv), cap)); });
    info.textContent = n + ' textures, ' + (ts.tex.length - n) + ' empty slots'; };
  main.append(el('h2', {}, 'Textures'), el('p', { class: 'lead' }, '.MLB texture libraries (one per track plus the menu). Faces of 3D models reference these by slot number. Palette index 0 is shown as transparent.'),
    el('div', { class: 'bar' }, el('label', {}, 'Library', select(M.texsets.map(t => [t.key, t.name]), v => { texKey = v; draw(); }, texKey)), bgPick(draw), info), grid);
  draw();
}

// ------------------------------------------------------------------ 3D helpers
function glPage(title, barKids) {
  main.className = 'full'; const cv = el('canvas', {}), hud = el('div', { class: 'hud' }), side = el('div', { class: 'side' });
  const bar = el('div', { class: 'bar' }, el('b', {}, title), barKids);
  main.append(bar, el('div', { class: 'glwrap' }, cv, hud, side)); scene = new GLV.Scene(cv, hud); window.SCRV_scene = scene;  // handy for the console
  const tog = (label, key, def) => { scene.opts[key] = def; return el('label', {}, el('input', { type: 'checkbox', checked: def, onchange: e => { scene.opts[key] = e.target.checked; scene.dirty = true; } }), label); };
  bar.append(tog('shading', 'shade', true), tog('transparency', 'alpha', true), tog('smooth textures', 'filter', false), tog('wireframe', 'wire', false), tog('animate', 'anim', true));
  new ResizeObserver(() => { if (scene) scene.dirty = true; }).observe(cv);
  return { side, bar };
}
let mdlSet = 'MAP1', mdlName = null;
async function viewModels() {
  const pick = el('span', {}); const { side } = glPage('3D models', pick); const sc = scene; let token = {};
  const show = async () => { const my = token = {}; const set = M.models.find(m => m.key === mdlSet); if (!set.names.includes(mdlName)) mdlName = set.names.find(n => n.includes('AUTO')) || set.names[0];
    pick.replaceChildren(el('label', {}, 'Set', select(M.models.map(m => [m.key, m.name]), v => { mdlSet = v; show(); }, mdlSet)), ' ', el('label', {}, 'Model', select(set.names.map(n => [n, n + '.3DX']), v => { mdlName = v; show(); }, mdlName)));
    const [models, traw] = await Promise.all([SCR.load(set.src, 'models:' + set.key), SCR.load('data/tex_' + set.tex + '.js', 'tex:' + set.tex)]); if (my !== token || sc !== scene) return;
    const ts = GLV.decodeTexSet(traw), objs = models[mdlName] || [], isWheel = o => /^[fbr][lr][ix]$/.test(o.name), on = objs.map(o => o.lod === 0), isCar = /^A?AUTO\d\d$/.test(mdlName); let first = true;
    const car = { paint: 0, brake: false, fast: false, env: 0 }, setCar = () => { sc.carPhase = isCar ? car.paint * 0.5 + (car.brake ? 0 : 0.25) + (car.fast ? 0 : 0.125) : null; sc.envPhase = car.env; sc.dirty = true; }; setCar();
    const build = () => { sc.clear(); const mb = new GLV.MeshBuilder(ts); objs.forEach((o, i) => { if (on[i]) mb.add(o, isWheel(o) && o.name[2] === 'x' ? Math.sign(o.pos ? o.pos[0] : 0) * 16 : 0); }); /* wheel discs lie just inside the body's dark arch faces; the game paints them over, a depth buffer would hide them */ sc.setMesh(mb); if (first && mb.faces) { sc.frame(mb.min, mb.max); first = false; }
      sc.info = `${mdlName}.3DX — ${mb.faces} faces shown`; sc.dirty = true; };
    const chk = (label, key) => el('label', {}, el('input', { type: 'checkbox', onchange: e => { car[key] = e.target.checked; setCar(); } }), label);
    const carUI = !isCar ? [] : [el('h4', {}, 'Car state'), el('label', {}, 'Paint scheme', select([['0', '1 (automatic)'], ['1', '2 (manual)']], v => { car.paint = +v; setCar(); }, '0')), chk('brake lights', 'brake'), chk('wheels blurred (speed > 4000)', 'fast'), el('label', {}, 'Reflections', select([['0', 'normal'], ['0.5', 'zone 1'], ['0.996', 'zone 2']], v => { car.env = +v; setCar(); }, '0'))];
    side.replaceChildren(...carUI, el('h4', {}, 'Objects in file'), ...objs.map((o, i) => el('label', { title: `${o.v.length / 3} vertices, radius ${o.r}, flags 0x${o.flags.toString(16)}` }, el('input', { type: 'checkbox', checked: on[i], onchange: e => { on[i] = e.target.checked; build(); } }), `${o.name || '(unnamed)'}${o.lod ? ' · LOD ' + o.lod : ''}${isWheel(o) ? ' · wheel' : ''}`, el('span', { class: 'tag' }, o.f.length + 'f'))),
      el('h4', {}, 'Textures used'), el('div', {}, [...new Set(objs.flatMap(o => o.f.map(f => f[0])))].sort((a, b) => a - b).map(t => '#' + t).join(' ')));
    build(); };
  show();
}

const SPL_INFO = { OPP: ['opponent racing lines (one per opponent)', [1, .85, .2, 1]], CAM: ['replay cameras', [.3, .8, 1, 1]], RPL: ['replay path', [.5, .6, 1, 1]], ANM: ['animated objects (traffic, planes…)', [1, .4, .9, 1]], OST: ['obstacle positions (normal modes)', [1, .3, .2, 1]], CNG: ['cone positions (Cone Carnage)', [.4, 1, .5, 1]], SLA: ['cone positions (Slalom)', [.9, .9, .9, 1]] };
function bezier(sp, out) { // knots: [a, Px,Py,P3, next, C1x,C1y,C1z, C2x,C2y,C2z]; x and z are the first two of each triple
  // The game does not run a cubic through the knot points. Each knot-to-next-knot stretch is two halves of a uniform quadratic
  // B-spline over the control points C1(A), C2(A), C1(B), C2(B):  point = 0.5(1-t)^2 p0 + (1 - 0.5(1-t)^2 - 0.5t^2) p1 + 0.5t^2 p2
  // (code 0x1D55C / 0x22378 / 0x1E7B4). The knot's own point lies about midway between its two control points and is not used.
  // The third value of the knot is a height on traffic lines and a flag on rival lines; it runs evenly from A to B.
  const K = sp.knots, N = 8;
  for (let i = 0; i < K.length && K.length > 1; i++) { const a = K[i], b = K[a[4]]; if (!b) continue;
    const cp = [[a[5], a[6]], [a[8], a[9]], [b[5], b[6]], [b[8], b[9]]];
    const at = (h, s) => { const t = s / N, b0 = 0.5 * (1 - t) * (1 - t), b2 = 0.5 * t * t, b1 = 1 - b0 - b2;
      out.push(b0 * cp[h][0] + b1 * cp[h + 1][0] + b2 * cp[h + 2][0], a[3] + (b[3] - a[3]) * (h + t) * 0.5, b0 * cp[h][1] + b1 * cp[h + 1][1] + b2 * cp[h + 2][1]); };
    for (let h = 0; h < 2; h++) for (let q = 0; q < N; q++) { at(h, q); at(h, q + 1); } }
  if (K.length === 1) out.push(K[0][1], K[0][3], K[0][2]);
}
let trkIdx = 0, trkVar = 'H', trkLay = 'normal';
async function viewTracks() {
  const pick = el('span', {}); const { side } = glPage('Race tracks', pick); const sc = scene; let token = {};
  const show = async (keepCam) => { const my = token = {}; const tr = M.tracks[trkIdx], v = tr.variants[trkVar], lay = tr.data[trkLay];
    pick.replaceChildren(el('label', {}, 'Track', select(M.tracks.map((t, i) => [String(i), `${i + 1} · ${t.name}`]), x => { trkIdx = +x; show(); }, String(trkIdx))), ' ',
      el('label', {}, 'Detail', select([['H', 'high (SVGA)'], ['L', 'low (VGA)']], x => { trkVar = x; show(true); }, trkVar)), ' ',
      el('label', {}, 'Gameplay data', select([['normal', 'normal'], ['mirrored', 'reverse direction (“' + tr.data.mirrored.name + '”)']], x => { trkLay = x; show(true); }, trkLay)));
    sc.info = 'loading…'; sc.dirty = true;
    const [geo, traw, td, ldiff] = await Promise.all([SCR.load(v.src, 'track:' + tr.key + trkVar), SCR.load('data/tex_' + tr.key + '.js', 'tex:' + tr.key), SCR.load(lay.src, lay.key), trkVar === 'L' ? SCR.load(tr.lowTexDiff.src, tr.lowTexDiff.key) : null]); if (my !== token || sc !== scene) return;
    const ts = ldiff ? GLV.decodeTexSet(traw, ldiff) : GLV.decodeTexSet(traw); sc.clear(); const mb = new GLV.MeshBuilder(ts);
    for (const p of geo.place) { const sec = geo.sections[p[0]]; if (!sec) continue; for (const o of sec) if (o.lod === 0) mb.add(o, p[2], p[3], p[4], p[5] * Math.PI / 1024); }   // each piece is turned by its angle (1/1024 pi) about the vertical axis
    sc.setMesh(mb); if (!keepCam) sc.frame(mb.min, mb.max, true);
    sc.info = `${tr.name} — ${geo.place.length} placed pieces from ${geo.sections.length} section models, ${fmt(mb.faces)} faces`;
    const rows = [el('h4', {}, 'Overlays (' + (trkLay === 'mirrored' ? 'reverse' : 'normal') + ')')];
    for (const [name, list] of Object.entries(td.splines)) { const inf = SPL_INFO[name] || [name, [1, 1, 1, 1]]; const objs = [];
      if (name === 'OST') { const pts = []; list.forEach(s => s.knots.forEach(k => pts.push(k[1], k[3], k[2]))); objs.push(sc.addLines(pts, inf[1], 'points')); }
      else list.forEach(s => { const pts = []; bezier(s, pts); objs.push(sc.addLines(pts, inf[1], pts.length > 3 ? 'lines' : 'points')); });
      const def = name === 'OPP'; objs.forEach(o => o.on = def);
      rows.push(el('label', {}, el('input', { type: 'checkbox', checked: def, onchange: e => { objs.forEach(o => o.on = e.target.checked); sc.dirty = true; } }), el('span', { class: 'sw', style: `background:rgb(${inf[1].slice(0, 3).map(c => c * 255 | 0)})` }), `${name}.SPL — ${inf[0]} (${list.length})`)); }
    for (const [name, list] of Object.entries(td.markers)) { const pts = []; list.forEach(m => pts.push(m[5], m[6], m[7], m[5], m[6] + 6000, m[7])); const o = sc.addLines(pts, [1, 1, 1, 1], 'lines'); o.on = false;
      rows.push(el('label', {}, el('input', { type: 'checkbox', onchange: e => { o.on = e.target.checked; sc.dirty = true; } }), `${name}.MRK — ${name.endsWith('SLA') ? 'slalom gates (time bonus)' : 'AI speed / skid / checkpoint markers'} (${list.length})`)); }
    { const solid = geo.place.filter(p => p[1] === 1), yAt = (x, z) => { let b = 1e18, y = 0; for (const p of solid) { const d = (p[2]-x)**2 + (p[4]-z)**2; if (d < b) { b = d; y = p[3]; } } return y + 60; };
      const ov = (label, pts, col, n) => { if (!n) return; const o = sc.addLines(pts, col, 'lines'); o.on = false; rows.push(el('label', {}, el('input', { type: 'checkbox', onchange: e => { o.on = e.target.checked; sc.dirty = true; } }), el('span', { class: 'sw', style: `background:rgb(${col.slice(0, 3).map(c => c * 255 | 0)})` }), `${label} (${n})`)); };
      const pe = []; for (const e of geo.edge || []) pe.push(e[0], yAt(e[0], e[1]), e[1], e[2], yAt(e[2], e[3]), e[3]); ov('MMP — road edge (barrier and minimap lines)', pe, [1, 1, 1, 1], (geo.edge || []).length);
      const pc = []; for (const c of geo.centre || []) { const y = yAt(c[1], c[2]); pc.push(c[1], y, c[2], c[1] + 900 * Math.cos(c[0]), y, c[2] - 900 * Math.sin(c[0])); } ov('MMP — centre line with driving direction', pc, [.4, .8, 1, 1], (geo.centre || []).length);
      const pb = []; for (const b of geo.box || []) { const y = 3000, q = [[b[2], b[3]], [b[4], b[3]], [b[4], b[5]], [b[2], b[5]]]; q.forEach((a, i) => { const c = q[(i + 1) % 4]; pb.push(a[0], y, a[1], c[0], y, c[1]); }); } ov('MMP — per-cell visibility boxes', pb, [1, .5, .9, 1], (geo.box || []).length); }
    { const pts = []; let n = 0; for (const p of geo.place) { const o = (geo.sections[p[0]] || [])[0]; if (!o || o.name[3] !== 'e' || o.lod) continue; n++; const q = o.pos || [0, 0, 0], ca = Math.cos(p[5] * Math.PI / 1024), sa = Math.sin(p[5] * Math.PI / 1024);
        for (const f of o.f) { const ix = f.slice(3); ix.forEach((a, k) => { const b = ix[(k + 1) % ix.length]; for (const i of [a, b]) { const x = o.v[i*3] + q[0], z = o.v[i*3+2] + q[2]; pts.push(x*ca - z*sa + p[2], o.v[i*3+1] + p[3] + q[1] + 40, z*ca + x*sa + p[4]); } }); } }
      if (n) { const o = sc.addLines(pts, [.4, 1, .3, 1], 'lines'); o.on = false; rows.push(el('label', { title: 'pieces whose name has “e” as fourth letter' }, el('input', { type: 'checkbox', onchange: e => { o.on = e.target.checked; sc.dirty = true; } }), el('span', { class: 'sw', style: 'background:rgb(102,255,77)' }), `off-road surface code 0x65 (${n} pieces)`)); } }
    rows.push(el('h4', {}, 'Track tables'));
    for (const t of td.tables) rows.push(el('details', {}, el('summary', {}, t.name), el('pre', { style: 'font-size:10.5px;padding:6px;tab-size:8' }, t.text.trim())));
    rows.push(el('h4', {}, 'Markers (raw)'));
    for (const [name, list] of Object.entries(td.markers)) rows.push(el('details', {}, el('summary', {}, name + '.MRK'), el('pre', { style: 'font-size:10.5px;padding:6px' }, 'radius a AIspeed playerSkid type x y z\n' + list.map(m => m.join(' ')).join('\n'))));
    side.replaceChildren(...rows); sc.dirty = true; };
  show();
}

// ------------------------------------------------------------------ audio
function viewSounds() {
  let rate = 11025, curBtn = null; const audio = new Audio(); audio.preservesPitch = false;
  stopAudio = () => audio.pause(); audio.onended = audio.onpause = () => { if (curBtn) curBtn.classList.remove('playing'); };
  const grid = el('div', { class: 'snd' });
  for (const s of M.sounds) { const b = el('button', { onclick: () => { if (curBtn) curBtn.classList.remove('playing'); audio.src = SCR.url(s.src); audio.playbackRate = rate / 11025; audio.preservesPitch = false; audio.play(); curBtn = b; b.classList.add('playing'); } }, s.name.replace('.RAW', ''), el('small', {}, (s.bytes / rate).toFixed(2) + ' s · ' + fmt(s.bytes) + ' B'));
    b.dataset.bytes = s.bytes; grid.append(b); }
  main.append(el('h2', {}, 'Sound effects & speech'), el('p', { class: 'lead' }, 'SOUND.DAT: raw unsigned 8-bit mono PCM without headers. ', 'The sample rate is not stored in the files; 11025 Hz is the rate the program opens the sound driver with.', ' WAV copies are in assets/snd/.'),
    el('div', { class: 'bar' }, el('label', {}, 'Playback rate', select([['8000', '8000 Hz'], ['11025', '11025 Hz'], ['16000', '16000 Hz'], ['22050', '22050 Hz']], v => { rate = +v; grid.querySelectorAll('button').forEach(b => b.lastChild.textContent = (b.dataset.bytes / rate).toFixed(2) + ' s · ' + fmt(+b.dataset.bytes) + ' B'); }, '11025')),
      el('input', { type: 'search', placeholder: 'filter…', oninput: e => { const q = e.target.value.toLowerCase(); grid.querySelectorAll('button').forEach(b => b.hidden = !b.firstChild.textContent.toLowerCase().includes(q)); } })), grid);
}
function viewMusic() {
  main.append(el('h2', {}, 'Music'), el('h3', {}, 'CD audio (Red Book tracks of the game CD)'));
  if (!M.cd.length) main.append(el('p', { class: 'lead' }, (SCR.source && SCR.source.cdNote) || 'No CD audio tracks.'));
  const audios = [];
  for (const t of M.cd) { const a = el('audio', { controls: true, preload: 'none', src: SCR.url(t.src) }); audios.push(a); a.addEventListener('play', () => { audios.forEach(o => o !== a && o.pause()); synthStop(); }); main.append(el('div', { class: 'trk' }, el('b', {}, t.name), el('span', { class: 'meta' }, dur(t.dur) + (u => u ? ' · ' + u.join(', ') : '')((M.musicUse || {})[+t.name.replace(/\D/g, '') - 1])), a)); }
  main.append(el('h3', {}, 'HMI MIDI (MUSIC.DAT — for AdLib / General MIDI sound cards)'), el('p', { class: 'lead' }, 'Converted to standard .mid files in the browser. ', el('span', { class: 'warn' }, 'The built-in player is a rough oscillator preview, not the original OPL/GM instruments.')));
  let ctx = null, timer = null, playing = null;
  const synthStop = () => { if (timer) clearInterval(timer); timer = null; if (ctx) { ctx.close(); ctx = null; } if (playing) { playing.btn.textContent = '▶ Preview'; playing.bar.value = 0; playing = null; } };
  stopAudio = () => { synthStop(); audios.forEach(a => a.pause()); };
  const play = async (m, btn, bar) => { const same = playing && playing.m === m; synthStop(); if (same) return; audios.forEach(a => a.pause());
    const data = await SCR.load(m.src, m.key); ctx = new AudioContext(); const out = ctx.createGain(); out.gain.value = 0.25; const comp = ctx.createDynamicsCompressor(); out.connect(comp).connect(ctx.destination);
    const noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate); const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const t0 = ctx.currentTime + 0.15; let i = 0; playing = { m, btn, bar }; btn.textContent = '■ Stop'; const myCtx = ctx;
    const pump = () => { if (ctx !== myCtx) return; const now = ctx.currentTime - t0; bar.value = now / data.dur;
      while (i < data.notes.length && data.notes[i][0] < now + 0.6) { const [st, du, ch, note, vel, pg] = data.notes[i++]; const at = t0 + st, g = ctx.createGain(), v = vel / 127;
        if (ch === 9) { const s = ctx.createBufferSource(); s.buffer = noise; const f = ctx.createBiquadFilter(); const kick = note < 37, snare = note === 38 || note === 40; f.type = kick ? 'lowpass' : 'highpass'; f.frequency.value = kick ? 150 : snare ? 1500 : 6000;
          const d = kick ? 0.12 : snare ? 0.14 : 0.05; g.gain.setValueAtTime(v * (kick ? 2.2 : 0.7), at); g.gain.exponentialRampToValueAtTime(0.001, at + d); s.connect(f).connect(g).connect(out); s.start(at); s.stop(at + d + 0.02); }
        else { const o = ctx.createOscillator(); o.type = pg >= 32 && pg < 40 ? 'triangle' : pg >= 80 ? 'square' : 'sawtooth'; o.frequency.value = 440 * Math.pow(2, (note - 69) / 12); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
          g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v * 0.5, at + 0.01); g.gain.setValueAtTime(v * 0.4, at + Math.max(du - 0.02, 0.01)); g.gain.linearRampToValueAtTime(0, at + du + 0.05); o.connect(f).connect(g).connect(out); o.start(at); o.stop(at + du + 0.08); } }
      if (now > data.dur + 0.5) synthStop(); };
    pump(); timer = setInterval(pump, 100); };
  for (const m of M.music) { const bar = el('progress', { max: 1, value: 0 }); const btn = el('button', { class: 'btn', onclick: () => play(m, btn, bar) }, '▶ Preview');
    main.append(el('div', { class: 'trk' }, el('b', {}, m.name), el('span', { class: 'meta' }, `${dur(m.dur)} · ${m.tracks} tracks · ${fmt(m.notes)} notes`), btn, bar, el('a', { href: SCR.url(m.mid), download: '', style: 'color:var(--acc2)' }, '.mid'), el('span', { class: 'tag' }, m.arc))); }
}

// ------------------------------------------------------------------ data
function viewCars() {
  const C = M.cars, lab = { maxspd: 'max speed (int.)', maxrpm: 'max rpm', n_shifts: 'gears', shiftmode: 'shift mode', animation: 'anim (hex)' };
  const t = el('table', {}, el('thead', {}, el('tr', {}, ['#', 'menu name', 'top speed', 'menu stats'].concat(C.cols.map(c => lab[c] || c), ['developer note']).map(h => el('th', {}, h)))),
    el('tbody', {}, C.rows.map(r => el('tr', {}, el('td', { class: 'num' }, r.id), el('td', {}, el('b', {}, r.menu ? r.menu[0] : '?')), el('td', { class: 'num' }, r.menu ? r.menu[2] + ' km/h' : ''), el('td', {}, r.menu ? [r.menu[1], r.menu[3], r.menu[4], r.menu[5]].join(' / ') : ''), r.vals.map((v, i) => el('td', { class: i ? 'num' : '' }, v)), el('td', { class: 'note' }, r.comment)))));
  main.append(el('h2', {}, 'Car configuration'), el('p', { class: 'lead' }, 'Physics values from GEN.DAT / CARS.DTR joined with the menu names from LOCAL.DAT / CARDAT.TXT. Column names are the developers’ own (from the file’s comment header); sh_rap0–5 are the gear ratios. “Menu stats” are the four unlabeled numbers of CARDAT.TXT, shown raw. Developer notes are the original Italian comments.'), el('div', { class: 'scroll' }, t));
}
function sectionTable(s) {
  const rows = s.rows.filter(r => r.v), width = Math.max(0, ...rows.map(r => r.v.length)); const head = s.rows.filter(r => r.c && !r.v);
  let cols = null; for (const h of head) { const c = h.c.split(/\s+/); if (c.length === width) { cols = c; break; } }
  return el('div', {}, el('h3', {}, s.name), head.length ? el('div', { style: 'color:var(--dim);margin:0 0 6px;white-space:pre-wrap' }, head.map(h => '* ' + h.c).join('\n')) : null,
    rows.length ? el('div', { class: 'scroll' }, el('table', {}, cols ? el('thead', {}, el('tr', {}, cols.map(c => el('th', {}, c)), el('th', {}, ''))) : null, el('tbody', {}, rows.map(r => el('tr', {}, Array.from({ length: width }, (_, i) => el('td', { class: r.t[i] === 's' ? '' : 'num' }, r.v[i] == null ? '' : (r.t[i] === 'x' ? '0x' : '') + r.v[i])), el('td', { class: 'note' }, r.n || '')))))) : null);
}
let tblIdx = 0;
function viewTables() {
  const all = M.tables.map(t => ({ label: t.arc + ' / ' + t.name, t })); M.tracks.forEach(tr => { for (const lay of ['normal', 'mirrored']) all.push({ label: `${tr.key}${lay === 'mirrored' ? 'I' : ''}.DAT (${tr.data[lay].name}) — all tables`, lazy: tr.data[lay] }); });
  const body = el('div', {}); const draw = async () => { const it = all[tblIdx]; body.replaceChildren('loading…'); let tabs = it.t ? [it.t] : (await SCR.load(it.lazy.src, it.lazy.key)).tables;
    body.replaceChildren(...tabs.flatMap(t => [it.t ? null : el('h2', { style: 'margin-top:26px;font-size:15px' }, t.name), ...t.sections.map(sectionTable), el('details', {}, el('summary', {}, 'raw text of ' + t.name), el('pre', {}, t.text))]).filter(Boolean)); };
  main.append(el('h2', {}, 'Data tables'), el('p', { class: 'lead' }, '.DTR files are the game’s plain-text configuration tables (stored LZW-compressed inside the archives): cars, cockpit gauge positions, sound-effect lists, per-track opponents, obstacles and animated objects. Values carry a type prefix in the file (s string, d int, f float, x hex).'),
    el('div', { class: 'bar' }, el('label', {}, 'File', select(all.map((a, i) => [String(i), a.label]), v => { tblIdx = +v; draw(); }, String(tblIdx)))), body); draw();
}
function viewAI() {
  const MODES = { A: 'A — Rookie', B: 'B — Normal', C: 'C — Pro', D: 'D — Bullet league (championship, 1 rival)', E: 'E — Afterburner difficulty' };
  const rng = (rows, i) => { const c = rows.map(r => +r[i]), lo = Math.min(...c), hi = Math.max(...c); return lo === hi ? String(lo) : lo + ' – ' + hi; };
  main.append(el('h2', {}, 'Opponent AI'), el('p', { class: 'lead' }, 'Each track has five opponent tables (MAPnA–E.DTR), picked by game mode. The numbers below are straight from those files; the behaviour notes come from disassembling STARTH.EXE.'),
    el('h3', {}, 'How opponents drive (from the game code)'),
    el('pre', { style: 'white-space:pre-wrap;max-width:940px;font-family:inherit' }, AI_NOTES),
    el('h3', {}, 'Tables per track and mode'),
    el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['track', 'mode', 'opponents', 'max_spd', 'skill (catch-up bonus)', 'bonus as % of max_spd', 'accel', 'brakes', 'sband', 'bonus_time', 'carnage'].map(h => el('th', {}, h)))),
      el('tbody', {}, M.ai.map(r => { const pct = r.opp.map(o => 100 * o[3] / o[0]); return el('tr', {}, el('td', {}, r.mode === 'A' ? el('b', {}, r.track) : ''), el('td', {}, MODES[r.mode]), el('td', { class: 'num' }, r.opp.length), el('td', { class: 'num' }, rng(r.opp, 0)), el('td', { class: 'num' }, rng(r.opp, 3)), el('td', { class: 'num' }, Math.round(Math.min(...pct)) + ' – ' + Math.round(Math.max(...pct)) + ' %'), el('td', { class: 'num' }, rng(r.opp, 1)), el('td', { class: 'num' }, rng(r.opp, 2)), el('td', { class: 'num' }, rng(r.opp, 4)), el('td', { class: 'num' }, r.trackdata[2]), el('td', { class: 'num' }, r.trackdata[3])); })))),
    el('p', { class: 'lead', style: 'margin-top:10px' }, 'Player cars for comparison (CARS.DTR maxspd, apparently the same unit): ' + M.cars.rows.map(c => (c.menu ? c.menu[0] : c.id) + ' ' + c.vals[2]).filter((x, i, a) => a.indexOf(x) === i).join(' · ') + '. Full per-opponent rows are under Data tables.'));
}
const AI_NOTES = `All of this is read from the disassembled game code (STARTH.EXE); addresses are in README.md.

RUBBER BANDING
 • target speed = max_spd × zone factor.  If the player is ahead of this opponent in the race order: (max_spd + skill) × zone factor.
 • below target: speed += accel × dt.  Above: speed −= brakes × dt.
 So "skill" is a catch-up bonus. It is one-way and on/off: opponents behind you get faster; opponents ahead never slow down.
 • Race order: each opponent stores a position; it is swapped with the player's whenever one passes the other on track progress.

RACING LINES — opponents run on rails
 • Opponent n always drives OPP.SPL line n (ten lines, nine opponents). It never changes line. Each line's header names its start knot; the ten start knots
   are the start grid, and the player gets the slot after the last opponent (heading taken from the nearest centre-line node).
 • It advances along the Bezier line by speed × dt; each knot stores the index of the next knot, so the line is a loop.
 • There is no steering, overtaking or avoidance logic. An opponent's real position is "point on its line + a sideways offset".
   Collisions change the offset; after 3 seconds without change the offset shrinks back and the car returns to its line.
 • Opponents further than 35000 units from the player are "inactive": they keep moving, but collisions, lean and sound are skipped.
 • If an opponent ends up off the drivable surface while faster than 3000, its speed is set to 0.

COLLISIONS (every car is two circles, front and rear)
 • Opponent vs opponent: both are pushed apart by the overlap and their speeds are averaged.
   An opponent that loses more than 5000 speed in one tick crashes; which way is picked from its position (effectively random):
     – flip: thrown up at 3000 with gravity 6000, tumbling; each landing bounces at 40 % and after the 4th landing it is back to normal.
     – spin: yaw rate 24 rad/s that decays; ends after two full turns.
   While crashed it keeps travelling along its line at its current speed, but speed control and collisions are off.
 • Opponent catching the player from behind (it is faster): the opponent is simply shifted out of the way — this is how it "overtakes".
 • Player hitting an opponent: a crash sound plays; in one geometry case the opponent just loses 30 % speed, otherwise it is knocked sideways
   with a push of half the player's speed, the opponent leans (up to 90°), and the player gets a spin/bounce impulse and loses speed.

MARKERS (MAPn.MRK) — columns: radius, a, AI speed factor, player skid factor, type, x, y, z
 • AI speed factor: taken by an opponent passing within the radius, kept until the next marker (0.8 before a bend, 1.0 on straights).
 • Player skid factor (the "second float"): scales the cornering-force term of the PLAYER's skid check in that zone and the sideways slide speed.
   0 = you cannot be thrown into a slide by speed there (only by steering); 0.6–1.0 = bends where the car breaks away.
 • type bit 2 = time checkpoint.  Column "a" (1 or 2) selects the reflection picture on the car body (see Physics & rules).

TIMER, bonus_time and carnage
 • The countdown starts at 15 s. At each checkpoint marker and at each completed lap (not the last): time = time ÷ 5 + bonus.
   Only a fifth of the remaining time is carried over. bonus = bonus_time in normal play, and the "carnage" column in Cone Carnage and Slalom.
 • Cone Carnage: +1 s for every cone hit.  Slalom: each gate in MAPnSLA.MRK adds the seconds in its "type" column the first time you pass it.
 • The checkpoint speech sample depends on time left (under 3 s / over 15 s / in between). At 0 the race ends once the car has almost stopped.

WHICH TABLE IS USED (traced through the menu code)
 • Options → difficulty: Rookie = A, Normal = B, Pro = C. A fourth, normally locked value "AFTERBURNER" is remapped to E.
 • Championship: Rookie / Amateur / Pro / Bullet league use A / B / C / D on tracks 1–6. D has a single rival.
 • In D and E every opponent drives car 12, the Bullet. Otherwise opponent cars are dealt in order, skipping the player's car.
 • The intro sequence that runs before the menu (credits over a track with AI cars, game mode 0x100, a different track each time) always uses table B.

sband — cornering lean: (speed × sband)² × change of heading, clamped to ±2, drives the car body's lean/slide angles (Italian "sbandare" = to skid).

PLAYER vs TRACK EDGE — there are no wall polygons
 • The drivable area is the collision mesh itself. Each tick the four body corners are tested; a corner with no ground under it is "out".
 • For an out corner the nearest edge node (a point with a direction, kept per map cell) says which way is back; the car is moved back by the largest correction.
 • Then, with impact = how square the car is to the edge (0 = sliding along it, 1 = head-on):
     – speed loses 90 % × impact; the car is thrown back off the edge at 2 × speed × impact² + 2000 (max 5000) and gets a spin impulse
       towards the side that touched; any slide is cancelled and a scrape sound plays.
     – if speed × (angle between the car and the track direction, 0–1) exceeds the car's crash threshold, it is a crash instead:
       crash sound and speech, speed × 0.6, heading snapped to the track direction, then the same flip as the opponents (4 bounces).
 • Off-road: each wheel reads a surface code from the piece it stands on. With a front wheel on code 0x65 the steering gets a random wobble
   (stronger at low speed) and a skid starts as soon as cornering load passes the limit. No direct speed penalty was found.
   Which pieces carry it is under Physics & rules (surface code).
 • A nearest centre-line node gives the track direction used above (reversed for the reverse layouts).

OBSTACLES (cones, barrels, bunnies …)
 • One obstacle is placed on every knot of the mode's obstacle spline (OST normally, CNG in Cone Carnage, SLA in Slalom);
   the knot's third value picks the model from the track's OSTACLES list. It is dropped onto the ground and aligned with the track.
 • Hitting one (either of the player's two circles within its radius + 100) costs the player nothing — no speed loss, just a sound.
 • The obstacle is launched along the player's heading at 1.4 × the player's speed with an upward kick of 0.02 × speed, and tumbles.
   It slows by 2000 per second, bounces on the ground at 80 %, and bounces back at 30 % speed if it reaches the edge of the track.
   Once it has stopped it can be hit again; one that ends up off the track is removed.
 • The first hit on each obstacle raises the counter that pays +1 s in Cone Carnage.

PLAYER STATES 5 AND 6 — wheelspin
 • These belong to the gearbox/engine routine, not to collisions. With the engine revving past a limit, speed under 2000 and the
   throttle held, the car enters state 5: first gear is forced, a tyre-squeal sample loops, the body shakes, and steering turns the
   car on the spot (heading += steering × 0.3 per tick) — a burnout / doughnut. State 6 is the one-tick exit once the wheels grip.
 • Same routine: automatic gearboxes shift up above about 8500 rpm and down below about 4000; manual shifting is one gear per key press.

NETWORK / SERIAL GAMES
 • No AI cars at all — only the human players (the opponent setup is skipped).
 • Every frame each machine packs its own car (position, three angles, lap, race position, progress, car model, time, state flags)
   into a 116-byte packet and sends it to every other player. It then waits until it has this frame's packet from everyone before
   going on, re-sending on a timeout and dropping players who stop answering. So the game runs in lockstep at the pace of the slowest machine.
 • Other players' cars are drawn exactly where their last packet put them; there is no prediction or smoothing.
 • Race position is simply 1 + the number of players with more track progress than you.
 • Car-to-car contact: each machine tests its own car (two circles) against the others. Whoever detects the overlap is pushed out and
   bounced away at a fixed speed of 5000, and flags the hit in its packet; the other machine sees the flag and bounces the opposite way.
 • Network rubber banding: the distance your car actually covers each tick is multiplied by
       (position ÷ players) × k + (1 − k),   k = (√(0.1 × players) − 0.3) × 0.7
   Last place moves at full rate; the leader is slowed — about 5 % with 2 players, up to roughly 36 % with 8. The change is eased in.
   The speedometer is not affected. Outside network games this factor is always 1.

REPLAYS (.RPL) — recorded inputs, not positions
 • While racing, every tick stores 20 bytes: the two time steps of that tick and six 16-bit control values (throttle, steering/brake axes, gear up, gear down).
   The buffer takes whatever memory is free (at least 200 ticks); when it is full, recording stops.
 • A replay re-runs the whole race from those inputs with the same time steps — possible because opponents are on rails and nothing is random.
 • A saved .RPL is: the control setup (same 1328 bytes as CONTROLS.CFG), a 24-byte header (tick count, car, laps, table letter, game mode, flags), then the ticks.
 • Replay cameras: CAM.SPL and RPL.SPL are lists of fixed trackside camera positions. The camera nearest to the watched car is used and turns to
   follow it; the last digit of a camera's height value selects when it should track (always / while the car approaches / while it leaves).

TIME ATTACK GHOST (.ATK, one file per track)
 • The ghost is a list of timestamped 40-byte samples (position, angles, time). Two lists share the buffer: the lap being driven and the best lap.
 • On playback the sample for the current race time is found and the ghost is placed with a 4-point spline between samples, so it moves smoothly.
 • File: 36-byte header (sample count, valid flag, slot, reverse-layout flag, best time) followed by the samples. With no file there is no ghost.
 • Race position in this mode is 1 or 2, by comparing your time with the ghost's.

CAR LIMITS (set per car at race start from CARS.DTR)
 • grip × 16000 = load at which a slide starts; grip × 26000 = load at which the slide becomes a crash; grip × 11500 = off-road skid limit;
   30 % of top speed (scaled by misalignment) = wall crash threshold.`;
function viewPhys() {
  const C = M.cars.rows, K = 340 / 21000, num = v => Number(v).toFixed(0);
  const rows = C.map(r => { const v = r.vals, max = +v[2], n = +v[7]; return el('tr', {}, el('td', { class: 'num' }, r.id), el('td', {}, el('b', {}, r.menu ? r.menu[0] : '?'), v[6] === '0' ? ' manual' : ' auto'), [0, 1, 2, 3, 4, 5].map(g => el('td', { class: 'num' }, g < n ? num(Math.min(max / (0.02223 * +v[8 + g]), max - 1000) * K) : '')), el('td', { class: 'num' }, num((max - 1000) * K)), el('td', { class: 'num' }, num(max * 0.3 * K)), el('td', { class: 'num' }, num(+v[4] * 16000)), el('td', { class: 'num' }, num(+v[4] * 26000)), el('td', { class: 'num' }, num(+v[4] * 6000))); });
  main.append(el('h2', {}, 'Physics & rules'), el('p', { class: 'lead' }, 'How the player’s car, the championship, cheats, cameras, sound and saves work.'), el('pre', { style: 'white-space:pre-wrap;max-width:940px;font-family:inherit' }, PHYS_NOTES),
    el('h3', {}, 'Derived per car'), el('p', { class: 'lead' }, 'Calculated from CARS.DTR with the formulas above. Speeds are km/h on the scale 21000 = 340 (taken from the developers’ notes). Gear columns: speed at max rpm, limited to the flat-road cap.'),
    el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['#', 'car', '1st', '2nd', '3rd', '4th', '5th', '6th', 'flat-road cap', 'braking km/h per s', 'slide limit', 'spin limit', 'wheelspin rpm'].map(h => el('th', {}, h)))), el('tbody', {}, rows))));
  const c = M.choice;
  if (c) { const T = t => { const m = Math.floor(t / 60); return m + ':' + (t - m * 60).toFixed(2).padStart(5, '0'); };
    main.append(el('h3', {}, 'This installation’s saved state (CHOICE.DAT)'), el('p', { class: 'lead' }, 'Last name ' + c.name + ', car ' + c.car + ', track ' + c.track + '; Bullet unlocked: ' + (c.bullet ? 'yes' : 'no') + '; selectable tracks: ' + (3 + c.tracks) + '; championship stage ' + c.stage + ', ' + c.points + ' points. Record tables:'),
      el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['table', 'track', '1', '2', '3', '4', '5'].map(h => el('th', {}, h)))), el('tbody', {}, c.records.map(r => el('tr', {}, el('td', {}, r.kind === 'A' ? 'first (best laps)' : 'second (total times)'), el('td', { class: 'num' }, r.track + 1), r.times.map((t, i) => el('td', {}, r.names[i] + ' ' + T(t))))))))); }
  const tab = (h, r) => el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, h.map(x => el('th', {}, x)))), el('tbody', {}, r.map(x => el('tr', {}, x.map(y => el('td', {}, String(y))))))));
  const cf = M.cfg || {}; if (cf.SETUP) main.append(el('h3', {}, 'SETUP.CFG'), tab(['offset', 'meaning', 'value'], cf.SETUP));
  for (const n of ['CONTROLS', 'DEFCTRL']) if (cf[n]) main.append(el('h3', {}, n + '.CFG'), tab(['action', 'used', 'axis?', 'device', 'stick', 'axis / button', 'direction', 'scan code / mask'], cf[n].bindings.map(b => [b.action, b.used, b.axis, b.device, b.stick, b.index, b.sign, '0x' + b.code.toString(16)])), tab(['axis', 'stick', 'present', 'centre', 'reading', 'divisor', 'port', 'scale +', 'scale −'], cf[n].calibration.map(c => [c.axis, c.stick, c.present, c.center, c.raw, c.divisor, '0x' + c.port.toString(16), c.scalePos, c.scaleNeg])));
  if (M.bnk) for (const b of M.bnk) main.append(el('h3', {}, b.name + ' — AdLib instruments'), el('p', { class: 'lead' }, b.inst.filter(i => !/^blank/i.test(i.name)).map(i => i.n + ' ' + i.name).join(' · ')));
}
const PHYS_NOTES = `All of this is read from the disassembled game code (STARTH.EXE) and the data files, not checked against the running game; addresses are in README.md.

ENGINE AND SPEED
 • The car has no mass and no aerodynamic drag. The only state is engine rpm; speed follows directly from it:
       speed = rpm ÷ (0.02223 × maxrpm ÷ maxspd × gear ratio)
 • While rpm is below throttle × maxrpm:   rpm += (accel × gear factor × torque − 100·slope) × dt
       gear factor = 5, 3.5, 2, 0.95, 0.78, 0.72 for gears 1–6 (fixed in the program, the same for every car)
       torque = (1 + sin(c × 90°)) ÷ 2 with c = 2 × speed ÷ (gear's top speed) − 1: zero at the bottom of a gear, half in mid-gear, full at its top. In first gear c is at least 0.2.
       rpm is recomputed from speed every tick, so braking and collisions feed straight back into the engine.
 • Standing start: below 500 × dt of speed the gearbox drops to neutral, where rpm simply follows the throttle; an automatic engages first above 8500 rpm, which
   puts the car straight into wheelspin (speed += 1000 per second until 2000) — every launch begins with about two seconds of it.
   The one-gear Bullet uses √(1 − speed ÷ gear top speed) instead, without gear factors.
 • Off the throttle: rpm −= 0.03 × maxspd × √(rpm ÷ maxrpm) × dt.  Above maxrpm (after a downshift): rpm −= (4000 + 2 × excess) × dt.
 • Top speed is capped at maxspd − 1000 × (1 + 4 × slope): every car falls 1000 units short of its table value on the flat, less uphill, more downhill.
 • Losing more speed in a tick than grip × 16000 × dt through a downshift locks the car into a skid.
 • shiftmode 1 = automatic, 0 = manual. Each model exists in both; the manual version has the higher maxspd.
 • Wheelspin start: rpm above grip × 6000 with speed under 2000 on the throttle. The Bullet (grip 2 → 12000 rpm) can never do it.

BRAKES AND STEERING
 • Braking is constant: 0.3 × maxspd per second, so a full stop from table top speed takes 3.3 s in every car.
 • Steering angle limit = 1° + 17° × (1 − √(speed ÷ maxspd)). The car follows a bicycle-model circle: radius = wheelbase ÷ tan(angle),
   heading += speed × dt ÷ radius. The wheelbase is measured from the car model's wheel positions.
 • Steering, slide angles and the cameras are smoothed with one table: x = (x − target) × b^(50 ÷ fps) + target, b = 0.5 + 0.005 × index (steering uses index 80, i.e. b = 0.9).
 • Brakes only work while the slide angle is under 0.1 rad. Braking with brake × speed above grip × 11500 starts a brake-skid: the throttle is cut and the car
   turns in at about 1.4 × skid × speed ÷ maxspd rad/s (the skid value decays by 1 % per 1/50 s); off-road the same thing is an immediate spin.
 • While the car is sliding, skidding or spinning the throttle is ignored.
 • Cornering does not slow the car down; only braking, collisions and engine drag do.
 • Cornering load = 1000 per front wheel and 600 per rear wheel standing on off-road ground + speed² × yaw rate × 0.0001 × the zone's player skid factor.
   (An earlier reading called the first term a suspension difference; the values added are the wheels' off-road flags.)
       above grip × 16000: the body turns by 0.00015 rad per unit of excess (max 88°) and the car drifts outwards at 0.2 × speed² ÷ radius × skid factor
       load × (0.5 + brake) above grip × 26000: the car spins (the sign is not stripped here, so as coded only one turn direction can trigger it)

CHEAT CODES (GEN.DAT / MENU.DTR "CHEATS"; the codes are in the data, their effects in the program)
 • Typed in the menus; a menu sound confirms. MONTY and JOINT overwrite the whole flag word, so they also switch the three toggles off.
       TAZOR — Bullet selectable                         VTELO — all 6 tracks
       INVER — all 12 tracks (6 + 6 reversed)            ABURN — difficulty AFTERBURNER
       MONTY — obstacles use the 1st alternative set (bunnies …)   JOINT — 2nd alternative set (skittles, TNT …)
       CLOCK — toggle: countdown stopped                 MIRRO — toggle: picture mirrored left–right, steering swapped to match
       UPDOW — toggle: picture upside down (cockpit view is replaced by the full-screen one)
 • The key table has no entry for Q (none of the codes needs it).

CHAMPIONSHIP
 • Four leagues of six races: Rookie, Amateur, Pro, Bullet. Points: 9 / 7 / 5 for 1st / 2nd / 3rd, otherwise 0. 54 is the maximum.
 • To go on after a race: finish in the top 3 and don't retire. In the Bullet league you must win.
 • To pass a league: 42 / 46 / 50 / 54 points after race 6. So the Bullet league needs six wins. If the target can no longer be reached
   even with 9 points in every remaining race, the game declares you out immediately.
 • The "you lose" screen keeps your stage, so RESUME starts again at the race you failed.
 • Unlocks: 3 tracks at first; passing Rookie, Amateur and Pro adds one each. Finishing the Bullet league unlocks the Bullet car,
   all reversed tracks and the AFTERBURNER difficulty.

CAMERAS
 • F1–F4 select: F1 in-car full screen, F2 in-car with the cockpit (view height 264 of 400), F3 close chase (1300 behind, 300 up), F4 far chase (1700 behind, 300 up).
 • The in-car view hangs on the suspension: it takes the body's pitch and 3 × its roll, and yaws with the slide angle.
 • Scenery animation: one phase for the whole track, advancing 0.3 per second (0x1FCD0); a part shows frame n × phase, animated textures run four loops in it.
 • Textures of type 224 (car shadow, tyre smoke) are not pictures: each pixel names a shade-table row that is applied to what is behind it —
   rows 32–47 darken (the shadow's middle is row 41, about 39 % brightness), rows 0–31 brighten (smoke).
 • Tyre smoke (0x19828): while skidding, in wheelspin and at each landing of a crash, a puff at each rear wheel every 0.05 s, eight at most; a puff lasts 0.67 s
   and stays in place relative to the car. A landing makes no sound.
 • Obstacles in flight (0x205C4): height changes by vy each tick, vy drops by 500 per second and reverses at 80 % on the ground; they tumble at 0.008 × speed;
   hitting one plays effect 5 (hit_0).
 • The in-car eye is at the car's position, raised by TRACK_DATA camera_hi (300).
 • Suspension is visual: acceleration and cornering kick each wheel, the kick rings at 2 Hz and dies away, at most 18 units; the differences tilt the body.
 • Sky: the 512 × 256 picture is drawn at twice its size with its bottom edge 42 rows below the horizon and moves one pixel per 1/2048 turn, so it
   repeats every half turn; the screen below it is filled with TRACK_DATA colour.
 • Effects are numbered in SFXSBASE.DTR order: 0 skid, 1 car contact (crash), 2 opponent engine, 3 own engine, 4 scraping the edge (wallh1), 5 hit_0,
   8 the crash flip (dentone).
 • Chase cameras ease towards the car's heading instead of being fixed to it; they look 10.8° (close) or 7.2° (far) below the car's pitch.
 • Field of view: VIS.TAB widens by 0.633 per unit of depth = 324 ÷ 512, i.e. a focal length of 512 on the 640-pixel screen (64° across). Trackside and opponent-follow cameras exist for replays and the intro.

SOUND
 • The digital driver is opened at 11025 Hz and samples carry only a pitch factor (65536 = original), which settles the sample rate.
 • Engine: one looping sample, pitch factor = 0.5 + rpm × 14 ÷ 65536 — 0.5× at 0 rpm, 2.4× at 9000.
 • Opponents: pitch = 13568 + 2.4 × speed + 9 × the change in distance per tick (a Doppler effect); volume falls with
   ((35000 − distance) ÷ 35000)²; pan = √(sideways share of the distance).
 • The .BNK files are standard AdLib banks: 128 melodic and 128 drum OPL2 instruments, 30 bytes each, used by the HMI driver on FM cards.

SAVED DATA
 • CONFIG/CHOICE.DAT (1120 bytes): last car, track and name, options, championship stage / positions / times / points, two record tables
   per track (five times, names; defaults GRA with 3:00 and 15:00), unlock state. Records of the second table can carry a replay.
   Which table is laps and which totals is inferred from the default times.
 • CONFIG/CONTROLS.CFG and DEFCTRL.CFG (1328 bytes): six bindings (used, is-axis, device, stick, axis/button, direction, key or button mask),
   40 axis calibrations (4 axes × 10 joystick slots: present, centre, last reading, divisor, port, two scales), 10 button ports. Axis values are
   scaled to ±1023 with a 10 % dead zone; a joypad snaps to full beyond half. Decoded below.
 • CONFIG/SETUP.CFG (144 bytes): sound and music card, serial and modem settings. STARTH.EXE reads only the sound and music fields
   (checked against every relocated address in the program). Serial, modem and network-socket settings are stored by SETUP.EXE and never used:
   the NETWORK / SERIAL GAME submenu still exists in the program, but nothing opens it and SERIAL GAME has no handler. NETWORK GAME in
   the main menu goes straight to IPX with a socket number fixed in the program (0x4545, up to 8 players). The flag at 0x84 records whether SETUP found a network. Decoded below.

3D ENGINE
 • Draw distance has two limits. Objects further than about 52,000 units are never considered; and a far plane rejects anything beyond
   27,808 units (LOW and MID detail) or 43,808 (HI). The far plane is on the bounding sphere, so pieces pop in whole: there is no fog or fade.
   LOW loads the L graphics set (MAPnL.DAT), MID and HI the H set; MID is therefore H graphics with the short distance.
 • The world is a 256 × 256 grid of 8192-unit cells. Each frame takes the cells overlapping the view triangle (about 91° wide, deliberately wider
   than the screen), limited by an optional hand-made box per cell that says what can be seen from there; then distance, then screen edges.
 • Drawing order: everything is sorted by distance and painted back to front. A class in each model shifts it: class 3 (6000 further) is
   drawn earliest, then 1 (1500), 2 (800), 4 (200, the car shadow); movable objects are pulled 800 nearer. Inside a model one of 16
   ready-made face orders is chosen by the direction the camera sees it from.
 • Level of detail: model files have room for three part lists and most contain a second, simpler model, but the second list's
   counter is 0 in all 4083 models of the game and the renderer reads only the first list. So the feature is dormant in this version. The viewer's "LOD 1" objects are those.
 • PERSP01.TAB: 65664 i32, 2^23 ÷ (i − 65664), for perspective-correct texturing. VIS.TAB (40256 i32) rejects polygons outside the view cone: entry = half-width of the cone at that depth (0.633 × depth + 81, about 65° in all); a face is
   kept if any vertex lies within it plus a per-face margin (face +0x20). Entries are counted backwards from the end of the table.
 • Sky: the track's .BCK picture, 512 pixels wide, every pixel doubled. Its position follows heading (it repeats twice per full turn) and camera pitch;
   the area below it is filled with one colour (TRACK_DATA's first value). It does not roll with the camera.
 • Palette: one palette per track for the whole race, no fades or cycling found in the race loop. Shade tables come from the .SMG file.
   Menu and loading screens compute their own tables that darken the picture to 75 %, 60 % and 50 % by nearest-colour search.
 • The frame time is smoothed (new = 0.9 × old + 0.1 × measured) and limited to 0.02–0.2 s, so physics runs slow below 5 frames per second.

MODEL FIELDS
 • Part flags list the kinds of material in the part: 0x200 opaque texture, 0x800 see-through texture, 0x01 plain colour, 0x10 and 0x20 the two special
   fills of material types 192 and 224 (0x20: car shadow, smoke), 0x2000 reflections. 0x2000 also makes the renderer run its reflection code.
 • Per-face colour = palette index of plain-colour faces (material types 128 and 192); textured faces ignore it and hold 0.
 • 0x4000: no instruction in the renderer tests it.
 • Texture frames: frame = count × phase. Scenery runs through all frames in 0.83 s. A car holds a phase instead: + ½ for the second paint scheme,
   + ¼ while not braking, + ⅛ below speed 4000 (sharp instead of blurred wheels) — eight frames per car texture.
 • Moving scenery (Ferris wheel, mill, pumps, helicopter rotor …): one 12-word matrix and its inverse per frame and part, one cycle in 3.33 s. These models
   are built with z up; the matrix turns them upright, which is why the renderer reverses its back-face test for them.
 • Reflections: a sphere map. Per vertex, r = 2(n·v)n − v in camera space with stored normals; texture position = (r.x, r.z) × 127 + 127, shifted by the
   car's distance travelled. Marker column a (MAPn.MRK) picks the reflection picture: 0 normal, 1 and 2 the other two (and slows the sliding differently).
 • MMP record flag: always 1 on solid pieces and 0 on scenery. The renderer overwrites the field with 0 before drawing, so it carries no extra meaning.

KEYS, HUD AND MINIMAP
 • In a race: F1–F4 cameras, P pause (not in network games), M minimap: off and three zoom levels (remembered in CHOICE.DAT), Esc leaves.
 • The minimap turns with the car and draws the road edges stored in the .MMP file — the same segments the car bounces off. It shows the opponents,
   other players, or the Time Attack ghost.
 • The pause screen is also a CD player: play / stop, previous / next track, track list, and the three volume controls.
 • Speedometer needle: 234° at maxspd; rev counter: 207° at maxrpm.
 • The two executables are the same program: STARTL is 320 × 200 (mode 13h, L graphics), STARTH 640 × 400 inside VESA 640 × 480. I compared the
   first part of the code; differences there are screen sizes.

MUSIC AND DISC
 • CD_TRACKS assigns the music: intro, menu, then one tune per race track; CD track = number + 1, MUSICn.HMP uses the number. Intro and Sandrock share one.
 • At the first start after the intro the disc's volume descriptor is checked: system id PC, volume SCREAMER, publisher VIE, application SCREAMER.

TRAFFIC AND EFFECTS
 • Trucks, buses, planes (ANIMATIONS table) follow ANM.SPL lines at their fixed speed, only while within 52,000 units of the camera. No collision
   routine refers to them: you can drive through them. Their sound has the same Doppler rule, up to 40,000 units.
 • Tyre smoke: every 0.05 s of skidding a puff at each rear wheel, with a pseudo-random offset taken from the clock; each lasts under a second.

RECORDS
 • Best laps are entered from any race; total times only from 3-lap races. Races you quit or fail are not entered. This confirms which record table is which.

SURFACE CODE 0x65
 • The "surface byte" is the fourth letter of the piece's name: 0x65 = "e". Pieces such as ax1ec or ax2ee are off-road, and so is any other name
   with e in that place. Only the two front wheels are tested: the wheel slots are filled
   from a name table in the order front left, rear left, front right, rear right, and only slots 0 and 2 set the off-road flag. Race tracks → overlay "off-road surface code".

SPEECH
 • A queue: a line is spoken when nothing else is playing and the silence has lasted the line's minimum gap (0.7 s for most state lines; 0 for checkpoints,
   laps and the finish; 0.2 s for a lap record; 0.5 s for a crash). The line with the smallest gap goes first; the same event is never queued twice.
 • With plenty of memory (over 1.9 MB free) the full set is loaded and most events cycle through up to three recordings; with less, only the base set
   plays; below 0.4 MB (3 MB in Time Attack) speech is off.
       three / two / one / go      start countdown
       check0–2                    checkpoint: normal / more than 15 s left / less than 3 s left
       lap0, lap1, lap2            lap: normal / new lap record / final lap
       newlap0–2                   additionally, when a lap beats the best lap
       lead0–2                     5 s in first place        loslea0–2   5 s after losing it
       bad0–2                      8 s in last place (needs at least two rivals; never in the Bullet league, Time Attack or the cone modes)
       lapped0                     2 s with a full lap's lead over an opponent
       hurry0–2                    5 s left (once per lap)   notime0, 1  time is up
       bend0–2                     entering a marker of type bit 4, not while driving the wrong way
       skid0, 1                    sliding for 2.9 s × grip  crash0–2    the flip crash
       hitcar0, 1                  sustained contact with another car
       back0, 1                    driving the wrong way, every 5 s      stop0, 1   under 1000 speed, every 8 s
       cones0–2                    Cone Carnage, once        all0–2      every cone or slalom gate done
       win0–2 / lose0–2            finishing 1st (always in Cone Carnage and Slalom) / otherwise
   well0–1 and beat0–1 have table entries, but I found no place that triggers them.

SPRITE PALETTES
 • LOGO sheets are used only in the intro race, GAME sheets only in races: both use the track palette. MENU sheets are drawn over the menu pictures.

CAR PARTS
 • Every model part has a transform block (frame count, three angles, x, y, z). That is where the wheels are mounted; the viewer now places them.`;
function viewTexts() {
  main.append(el('h2', {}, 'Game texts'), el('p', { class: 'lead' }, 'LOCAL.DAT: localisable strings (car names, track names, menu and HUD texts).'));
  for (const t of M.texts) main.append(el('h3', {}, t.name), el('pre', {}, t.text));
}
function hexdump(bytes) { let o = ''; for (let i = 0; i < bytes.length; i += 16) { const row = [...bytes.slice(i, i + 16)]; o += i.toString(16).padStart(6, '0') + '  ' + row.map(b => b.toString(16).padStart(2, '0')).join(' ').padEnd(49) + row.map(b => b > 31 && b < 127 ? String.fromCharCode(b) : '.').join('') + '\n'; } return o; }
function viewFiles() {
  main.append(el('h2', {}, 'Files & archives'), el('p', { class: 'lead' }, 'Every file of the installation. .DAT archives keep their directory at the end of the file (file names XOR 0x3A); entries are stored raw (type 0) or LZW-compressed (types 2/3). Small files that are not archives can be inspected as hex.'));
  for (const f of M.files) { const d = el('details', {}, el('summary', {}, el('b', { style: 'color:var(--fg)' }, f.path), '  ', fmt(f.size) + ' bytes', f.entries ? ` · archive, ${f.entries.length} entries` : ''));
    if (f.entries) d.append(el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['name', 'size', 'stored', 'type'].map(h => el('th', {}, h)))), el('tbody', {}, f.entries.map(e => el('tr', {}, el('td', {}, e[0]), el('td', { class: 'num' }, fmt(e[1])), el('td', { class: 'num' }, fmt(e[2])), el('td', {}, e[3] ? 'LZW (' + e[3] + ')' : 'raw')))))));
    else if (f.b64) d.addEventListener('toggle', () => { if (d.open && d.children.length < 2) d.append(el('div', { class: 'hex' }, hexdump(Uint8Array.from(atob(f.b64), c => c.charCodeAt(0))))); });
    else d.append(el('div', { style: 'color:var(--dim);padding:4px 16px' }, 'not an archive; too large for the inline hex view'));
    main.append(d); }
}
// ------------------------------------------------------------------ menus, modes and the race screen (reference)
function viewScreens() {
  const table = (head, rows) => el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, head.map(h => el('th', {}, h)))), el('tbody', {}, rows.map(r => el('tr', {}, r.map(c => el('td', { style: 'white-space:normal;vertical-align:top' }, String(c))))))));
  // schematic of the 640 x 400 race screen: boxes only, at the places the drawing code uses
  const B = [[16, 22, 110, 56, 'LAP  n / total', 'fonts 1 + 4, colour 5'], [552, 22, 72, 56, 'POSITION', 'font 1, colour 5'], [270, 32, 100, 56, 'CLOCK', 'font 6, colour 2, centred'],
    [16, 112, 120, 14, 'TOTAL time', 'font 3, colour 2'], [16, 144, 120, 14, 'LAP TIME', ''], [16, 176, 120, 14, 'BEST LAP', ''], [8, 248, 144, 144, 'MAP', 'ahead is up; zoom 48 / 96 / 144 ÷ 65536; key M'],
    [240, 108, 192, 62, 'START LIGHTS', 'sprite 0–3'], [470, 250, 165, 145, 'REV COUNTER', 'needle pivot (542,336), length 60'], [542, 374, 48, 18, 'km/h', 'font 2, colour 7'], [608, 374, 16, 18, 'G', 'gear, font 2, colour 1'],
    [140, 180, 360, 60, 'RESULT LINE', 'font 0, colour 2, y 124 / 180 / 240']];
  const svg = '<svg viewBox="0 0 640 400" style="width:100%;max-width:760px;background:#182030;border:1px solid #445" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif">' +
    B.map(b => `<g><title>${b[4]} — at (${b[0]},${b[1]})${b[5] ? ', ' + b[5] : ''}</title><rect x="${b[0]}" y="${b[1]}" width="${b[2]}" height="${b[3]}" fill="#4fd1ff22" stroke="#4fd1ff"/><text x="${b[0] + 3}" y="${b[1] + Math.min(12, b[3] - 2)}" font-size="9" fill="#dfe8f5">${b[4]}</text></g>`).join('') + '</svg>';
  const fig = el('div', {}); fig.innerHTML = svg;
  main.append(el('h2', {}, 'Menus, modes & screen'), el('p', { class: 'lead' }, 'Reference notes read from the game program (STARTH.EXE). Positions are on the game’s 640 × 400 screen. Nothing here was checked against the running game.'),
    el('h3', {}, 'The race screen'), el('p', { class: 'lead' }, 'Where each element is drawn (routine 0x23420 and helpers). Hover a box for its position and font. Text pixels are the font’s 4-bit value + 16 × the colour number in the track palette.'), fig,
    table(['element', 'where', 'how'], [
      ['labels LAP, POSITION, TOTAL, LAP TIME, BEST LAP', 'full-screen overlay IMPLET', 'drawn first in every view'],
      ['lap', '(16,22) and after it at y 40', '“n/” in font 1, the total in font 4; in this font “:” is the slash'],
      ['position', '(552,22)', 'font 1; always 1 in Cone Carnage and Slalom, 1 or 2 in Time Attack'],
      ['countdown clock', 'centred, y 32', 'whole seconds, font 6'],
      ['times', 'x 16, y 112 / 144 / 176', 'total, lap, best lap as MM:SS:hh, font 3'],
      ['map', 'window (8,248) 144 × 144, darkened', 'road edges turned so ahead is up; rivals sprite 5, player sprite 4 at (76,316), ghost sprite 6; M steps off / three sizes'],
      ['outside views', 'overlay IMPRES', 'speed = units × 0.017 at (542,374), gear at (608,374), rev needle of half a turn at maxrpm from (542,336)'],
      ['dashboard view', 'picture COCKnnA/B, 3-D view in the top 264 rows', 'needles 234° at maxspd and 207° at maxrpm, pivots and gear lamp places from CARS.DTR list COCKnnH'],
      ['start lights', 'sprite at (240,108)', 'steps every 2 s: dark, one red, two red, green (race starts), then 2 s more'],
      ['result', 'centred at y 124 / 180 / 240', 'GREAT! (if first), “nTH POSITION”, total time — shown 5 s; TIME OVER alone at y 180'],
      ['PLAY AGAIN?', 'y 104, YES y 184, NO y 244', 'over a frame darkened three times; Esc during a race leads here too'],
      ['CD player (key P)', 'overlay CDFRONT', 'over a frame darkened twice; the game stands still'] ]),
    el('h3', {}, 'Program flow'), el('p', { class: 'lead' }, 'The program alternates between a demo and the menu: demo → menu → (30 s without a key on the top menu) → demo … There are no splash screens. The demo is a race of the rivals alone seen through the track-side cameras, on a different circuit each time, with the credits (ATTR.TXT) sliding in page by page — 4 s each — and three logo sprites above them. Space, Enter or Esc fade it out.'),
    el('h3', {}, 'Menu tree'), el('p', { class: 'lead' }, 'Table at 0x102DE8; each entry is {text line, action, value, highest value}. The lines are not flat text: every character is a textured cube (model ALETTER) and the selected line’s cubes face the viewer while the others are turned away. Up / Down do not wrap; there is no key repeat.'),
    table(['menu', 'entries', 'what they do'], [
      ['main', 'NORMAL GAME · CHAMPIONSHIP · SPECIAL MODES · NETWORK GAME · OPTIONS', 'start a race, or open the menus below'],
      ['options', 'detail (LOW / MID / HI) · difficulty (ROOKIE / NORMAL / PRO / AFTERBURNER once unlocked) · LAP NUMBER 3 / 5 / 10 / 25 · SPEECH · MUSIC · VIEW RECORDS', 'Enter steps a value; detail sets the far plane (LOW and MID are the same); difficulty picks the rival table A / B / C / E'],
      ['special modes', 'TIME ATTACK · CONE CARNAGE · SLALOM', 'Time Attack needs 8 MB and offers NEW (no ghost) / RESUME (with the saved ghost)'],
      ['championship', 'NEW · RESUME', ''],
      ['records', 'the six circuits', 'opens that circuit’s two tables'] ]),
    el('h3', {}, 'Screens after the menu'), table(['screen', 'what it shows', 'keys'], [
      ['ENTER YOUR NAME', '26 letter cubes on a ring that drop in and bounce; the name and a cursor in font 2', 'Left / Right pick the letter, Up / Down the position (three letters)'],
      ['TRACK SELECTION', 'the circuit’s model turning at 45°/s, its name; “NEW TRACK AVAILABLE” blinks after an unlock', 'Left / Right; three circuits at first, up to twelve (six reversed)'],
      ['CAR SELECTION', 'the car turning at 90°/s; name, AUTOMATIC / MANUAL TRANSMISSION, MAX SPEED n KMH, GRIP and ACCELERATION bars', 'Left / Right over cars 0–11 (two per model: automatic and manual), the Bullet once unlocked; Enter starts'],
      ['loading', 'picture LOADn and LOADING', ''],
      ['records', 'BEST TOTAL TIME and BEST LAP TIME, five lines each, over picture LOADn', 'Up / Down, Enter plays the stored replay of a line marked R'] ]),
    el('h3', {}, 'The games'), table(['game', 'rules'], [
      ['race', 'against up to nine rivals; clock starts at 15 s, each checkpoint sets it to clock ÷ 5 + the circuit’s bonus; position = lap + last marker + distance from it, swapped with one rival per frame'],
      ['championship', 'a list of stages through the leagues; see the README for what is known'],
      ['Time Attack', 'one lap alone; the run is recorded every frame and the best one drives along as a ghost that cannot be touched; beating its time shows YOU MADE IT! and replaces it'],
      ['Cone Carnage', 'one lap alone among cones (line CNG); the clock gains a second whenever the count of cones hit has risen; checkpoints use the “carnage” seconds; PERFECT! for every cone'],
      ['Slalom', 'one lap alone through gates of two poles (line SLA, gates in MAPnSLA.MRK); a gate adds its 2–4 s once, in any order; a hit pole only spoils PERFECT!'] ]),
    el('h3', {}, 'Championship'), el('p', { class: 'lead' }, 'Four leagues of six 3-lap races on the six circuits in order. You must finish in the top three of every race and reach the league’s points; in the last league you must win every race, and every rival drives the Bullet. A lost race can be retried with RESUME.'),
    table(['league', 'rival table', 'points needed (of 54)', 'what winning it opens'], [['ROOKIE', 'A', 42, 'PALM TOWN NIGHT'], ['AMATEUR', 'B', 46, 'SUNBEACH HILL'], ['PRO', 'C', 50, 'SANDROCK'], ['BULLET', 'D', '54 — six wins', 'the Bullet car, the six reversed circuits, AFTERBURNER']]),
    el('p', { class: 'lead' }, 'Points: 9 for first, 7 for second, 5 for third, nothing below. Only your own points are kept; the rivals have no scores.'),
    el('h3', {}, 'Cheats'), el('p', { class: 'lead' }, 'Typed in the menus (never during a race): five letters, counted when each key is released; a sound confirms. The names are in MENU.DTR.'),
    table(['word', 'effect'], [['TAZOR', 'the Bullet can be chosen'], ['VTELO', 'all six circuits'], ['INVER', 'all twelve, including the reversed ones'], ['ABURN', 'difficulty AFTERBURNER'], ['MONTY, JOINT', 'the obstacles become the second or third model of each row of the OSTACLES table; typing one switches the next three off'], ['CLOCK', 'the countdown clock stands still (type again to undo)'], ['MIRRO', 'mirrored picture and reversed steering'], ['UPDOW', 'picture upside down']]),
    el('h3', {}, 'Keys in a race'), table(['key', 'what it does'], [['F1 / F2 / F3 / F4', 'camera (F2 = dashboard, F3 = the default outside view)'], ['M', 'map: off and three sizes'], ['P', 'CD player — the game stands still; play, eject, previous, next, volume − / +, MODE (CD, effects or music volume). The door is unlocked so another audio CD can be played'], ['Esc', 'end the race → PLAY AGAIN?']]),
    el('h3', {}, 'Replays'), el('p', { class: 'lead' }, 'A replay stores no positions. It is the list of frames — two frame times and the six control values each — and playback runs the whole race again from them, rivals included. A finished single race is replayed at once through the track-side cameras; the replay of a new best total time is kept as REPLAY<track><n>.RPL and can be played from the records screen.'),
    el('h3', {}, 'Network game'), el('p', { class: 'lead' }, 'IPX, up to eight players. The machines sort their addresses so that all number the players alike; the lowest is the master and picks at random who chooses the circuit. During the race every machine sends its car’s state each frame and waits for all the others; a player whose packets stay away for about three resends is dropped. The game program contains no serial or modem code although the menu text and SETUP mention it.'));
}

// ------------------------------------------------------------------ save file
// CONFIG\CHOICE.DAT: 0x460 bytes, a copy of the game's memory from 0x1203C4 (load 0x1BBC8, save 0x1BE6C; written at the end of every
// race and on leaving the game).
function decodeChoice(buf) {
  const dv = new DataView(buf), i32 = o => dv.getInt32(o, true), f32 = o => dv.getFloat32(o, true), str = (o, n) => { let s = ''; for (let k = 0; k < n; k++) { const c = dv.getUint8(o + k); if (!c) break; s += String.fromCharCode(c); } return s; };
  if (buf.byteLength < 0x460) throw new Error('CHOICE.DAT has 1120 bytes; this file has ' + buf.byteLength);
  const tab = base => Array.from({ length: 6 }, (_, t) => { const o = base + 80 * t; return Array.from({ length: 5 }, (_, r) => ({ time: f32(o + 4 * r), name: str(o + 20 + 4 * r, 4), a: i32(o + 40 + 4 * r), b: i32(o + 60 + 4 * r) })); });
  return { car: i32(0), track: i32(4), name: str(8, 4), detail: i32(0xC), diff: i32(0x10), laps: i32(0x14), stage: i32(0x18), resume: i32(0x1C), points: i32(0x20),
    cTimes: Array.from({ length: 6 }, (_, k) => f32(0x24 + 4 * k)), cPos: Array.from({ length: 6 }, (_, k) => i32(0x3C + 4 * k)), cPts: Array.from({ length: 6 }, (_, k) => i32(0x54 + 4 * k)),
    lapTab: tab(0x6C), totTab: tab(0x24C), bullet: i32(0x42C), introTrack: i32(0x434), speech: i32(0x438), music: i32(0x43C), tracks: i32(0x454), seen: i32(0x458), maxdiff: i32(0x45C) };
}
function viewSave() {
  const out = el('div', {}), TR = M.tracks.map(t => t.name), tm = t => { const s = Math.floor(t); return String(Math.floor(s / 60)).padStart(2, '0') + '.' + String(s % 60).padStart(2, '0') + '.' + String(Math.floor((t - s) * 100)).padStart(2, '0'); };
  const table = (head, rows) => el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, head.map(h => el('th', {}, h)))), el('tbody', {}, rows.map(r => el('tr', {}, r.map(c => el('td', {}, c instanceof Node ? c : String(c))))))));
  const show = (c, label) => { const car = M.cars.rows.find(r => r.id === c.car), MODES = { 1: 'race', 2: 'championship' };
    out.replaceChildren(el('h3', {}, label),
      table(['field', 'offset', 'value', 'meaning'], [
        ['last car', '+0x00', c.car, car && car.menu ? car.menu[0] + (car.vals[6] === '1' ? ' (automatic)' : ' (manual)') : '?'],
        ['last track', '+0x04', c.track, c.track < 6 ? TR[c.track] : (TR[c.track - 6] || '?') + ' reversed'],
        ['name', '+0x08', c.name, 'three letters; "GRA" when no file exists'],
        ['detail', '+0x0C', c.detail, ['LOW', 'MID', 'HI'][c.detail] || '?'],
        ['difficulty', '+0x10', c.diff, ['ROOKIE (table A)', 'NORMAL (table B)', 'PRO (table C)', 'AFTERBURNER (table E)'][c.diff] || '?'],
        ['lap number', '+0x14', c.laps, ([3, 5, 10, 25][c.laps] || '?') + ' laps'],
        ['championship stage', '+0x18', c.stage, 'position in the stage list (0 = not started)'],
        ['championship resume', '+0x1C', c.resume, 'stage that RESUME continues from'],
        ['championship points', '+0x20', c.points, ''],
        ['Bullet unlocked', '+0x42C', c.bullet, c.bullet ? 'yes — car 12 can be chosen' : 'no'],
        ['intro track', '+0x434', c.introTrack, 'the demo before the menu runs on MAP' + (c.introTrack + 1) + '; steps on every visit to the menu'],
        ['speech', '+0x438', c.speech, c.speech ? 'on' : 'off'], ['music', '+0x43C', c.music, c.music ? 'on' : 'off'],
        ['tracks unlocked', '+0x454', c.tracks, 'selectable: ' + Math.min(12, c.tracks + 3) + ' of 12 (' + TR.slice(0, Math.min(6, c.tracks + 3)).join(', ') + (c.tracks > 3 ? ' + ' + Math.min(6, c.tracks - 3) + ' reversed' : '') + ')'],
        ['tracks seen', '+0x458', c.seen, c.seen < c.tracks ? '"NEW TRACK AVAILABLE" still blinks on the track screen' : 'no new-track notice pending'],
        ['highest difficulty', '+0x45C', c.maxdiff, c.maxdiff >= 3 ? 'AFTERBURNER is offered' : 'up to PRO'] ]),
      el('h3', {}, 'Championship (current run)'), table(['race', 'time (+0x24)', 'position (+0x3C)', 'points (+0x54)'], c.cPos.map((p, k) => [k + 1, p < 0 ? '—' : tm(c.cTimes[k]), p < 0 ? '—' : p, p < 0 ? '—' : c.cPts[k]])),
      el('h3', {}, 'Records'), el('p', { class: 'lead' }, 'Two tables of five per track. A new time goes in above the first slower entry and the rest move down (code 0x2E82C). Only normal races write them; total times only count for 3-lap races. “R” = a replay file REPLAY<track><n>.RPL belongs to the entry (Enter on the records screen plays it). Reversed tracks share the tables of the forward ones.'),
      ...TR.map((nm, t) => el('div', {}, el('h4', {}, (t + 1) + ' · ' + nm),
        table(['', 'BEST TOTAL TIME (+0x' + (0x24C + 80 * t).toString(16).toUpperCase() + ')', 'replay', 'set in', '', 'BEST LAP TIME (+0x' + (0x6C + 80 * t).toString(16).toUpperCase() + ')', 'set by a player'],
          c.totTab[t].map((r, k) => [(k + 1) + '.', r.name + ' ' + tm(r.time), r.a ? 'R ' + r.a : '', r.a || r.b ? (MODES[r.b & 0x7F] || 'mode ' + r.b) : 'default', '', c.lapTab[t][k].name + ' ' + tm(c.lapTab[t][k].time), c.lapTab[t][k].a ? 'yes' : 'default'])))));
  };
  const own = (M.files || []).find(f => /CONFIG\/CHOICE\.DAT$/i.test(f.path || '') && f.b64);
  const fromB64 = b => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };
  main.append(el('h2', {}, 'Save file'), el('p', { class: 'lead' }, 'CONFIG\\CHOICE.DAT holds everything the game remembers: the last car, track and name, the options, championship progress, what is unlocked and the record tables. It is 1120 bytes, a straight copy of the game’s memory. Unlocks come only from the championship: its stages open tracks 4–6, and the final win gives the Bullet, the six reversed tracks and the AFTERBURNER difficulty.'),
    el('div', { class: 'bar' }, el('label', {}, 'Open another CHOICE.DAT ', el('input', { type: 'file', onchange: e => { const f = e.target.files[0]; if (!f) return; f.arrayBuffer().then(b => { try { show(decodeChoice(b), f.name); } catch (er) { out.replaceChildren(el('pre', {}, String(er.message || er))); } }); } })), el('span', { class: 'tag' }, 'read in the browser only; nothing is uploaded or changed')), out);
  if (own) { try { show(decodeChoice(fromB64(own.b64)), 'This installation'); } catch (e) { out.append(el('pre', {}, String(e.message || e))); } } else out.append(el('p', { class: 'lead' }, 'No CHOICE.DAT was found in this installation; open one with the button above.'));
}

// ------------------------------------------------------------------ control set-up and replay files
// CONFIG\CONTROLS.CFG (and DEFCTRL.CFG, the defaults): 1328 bytes = 6 bindings of 28 bytes (memory 0x1197D8), 40 calibration records
// of 28 bytes (0x1192A4, index axis*10 + stick) and 10 button ports (0x119704). Read by 0x24DA0 every frame.
const CTL_ACTIONS = ['throttle', 'brake', 'steer left', 'steer right', 'gear up', 'gear down'];
const SCAN = { 1: 'Esc', 14: 'Backspace', 15: 'Tab', 28: 'Enter', 29: 'Ctrl', 42: 'Left Shift', 54: 'Right Shift', 56: 'Alt', 57: 'Space', 58: 'Caps Lock', 69: 'Num Lock', 70: 'Scroll Lock', 71: 'Home / keypad 7', 72: 'Up / keypad 8', 73: 'Page Up / keypad 9', 74: 'keypad −', 75: 'Left / keypad 4', 76: 'keypad 5', 77: 'Right / keypad 6', 78: 'keypad +', 79: 'End / keypad 1', 80: 'Down / keypad 2', 81: 'Page Down / keypad 3', 82: 'Insert / keypad 0', 83: 'Delete / keypad .', 87: 'F11', 88: 'F12', 12: '-', 13: '=', 26: '[', 27: ']', 39: ';', 40: '\'', 41: '`', 43: '\\', 51: ',', 52: '.', 53: '/', 55: 'keypad *' };
'1234567890'.split('').forEach((c, i) => SCAN[2 + i] = c); 'QWERTYUIOP'.split('').forEach((c, i) => SCAN[16 + i] = c); 'ASDFGHJKL'.split('').forEach((c, i) => SCAN[30 + i] = c); 'ZXCVBNM'.split('').forEach((c, i) => SCAN[44 + i] = c); for (let i = 0; i < 10; i++) SCAN[59 + i] = 'F' + (i + 1);
function decodeControls(buf, off = 0) {
  if (buf.byteLength < off + 1328) throw new Error('A control set-up has 1328 bytes; this file has ' + (buf.byteLength - off));
  const dv = new DataView(buf, off, 1328), i32 = o => dv.getInt32(o, true), u32 = o => dv.getUint32(o, true), f32 = o => dv.getFloat32(o, true);
  const bind = CTL_ACTIONS.map((action, k) => { const o = 28 * k; return { action, o, used: i32(o), analogue: i32(o + 4), device: i32(o + 8), stick: i32(o + 12), axis: i32(o + 16), sign: i32(o + 20), code: u32(o + 24) }; });
  const cal = []; for (let a = 0; a < 4; a++) for (let j = 0; j < 10; j++) { const o = 168 + 28 * (10 * a + j); cal.push({ o, axis: a, stick: j, present: i32(o), centre: i32(o + 4), raw: i32(o + 8), div: i32(o + 12), port: u32(o + 16), pos: f32(o + 20), neg: f32(o + 24) }); }
  return { bind, cal, ports: Array.from({ length: 10 }, (_, k) => u32(1288 + 4 * k)) };
}
const ctlHex = (v, n = 2) => '0x' + v.toString(16).toUpperCase().padStart(n, '0');
const ctlTable = (head, rows) => el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, head.map(h => el('th', {}, h)))), el('tbody', {}, rows.map(r => el('tr', {}, r.map(c => el('td', {}, c instanceof Node ? c : String(c))))))));
const ctlB64 = b => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };
const ctlOwn = name => { const f = (M.files || []).find(f => new RegExp('CONFIG/' + name + '$', 'i').test(f.path || '') && f.b64); return f ? ctlB64(f.b64) : null; };
// What one binding means, in words (after the reader 0x24DA0).
function ctlDescribe(b, c) {
  if (b.used !== 1) return 'not set — the action keeps its last value';
  const joy = b.device === 0 || b.device === 2, dev = b.device === 2 ? 'joypad' : 'joystick';
  if (!joy) return 'key ' + (SCAN[b.code] || '?') + ' (scan code ' + ctlHex(b.code) + ') → 1023 while held';
  if (b.analogue !== 1) return dev + ' ' + (b.stick + 1) + ', buttons ' + ctlHex(b.code) + ' on port ' + ctlHex(c.ports[b.stick] || 0, 3) + ' → 1023 while pressed';
  const first = c.bind.find(x => x.used === 1 && x.analogue === 1 && (x.device === 0 || x.device === 2) && x.axis === b.axis && x.stick === b.stick);
  const r = c.cal[10 * b.axis + b.stick];
  return dev + ' ' + (b.stick + 1) + ', axis ' + b.axis + (first && first !== b ? ' — takes the value already read for “' + first.action + '”' : r ? ': (reading ÷ ' + r.div + ' − ' + r.centre + ') × ' + r.pos.toFixed(2) + ' above centre, × ' + r.neg.toFixed(2) + ' below' + (b.device === 2 ? '; a pad snaps to ±1023 beyond 511' : '') : '');
}
function ctlRender(c, base) {
  const dif = (k, f) => base && base.bind[k][f] !== c.bind[k][f];
  const mark = (k, f, v) => dif(k, f) ? el('b', { style: 'color:var(--acc2)', title: 'differs from DEFCTRL.CFG' }, String(v)) : String(v);
  const cal = c.cal.filter(r => r.present || r.port || r.centre || r.div);
  return el('div', {},
    el('h4', {}, 'Bindings (6 × 28 bytes at +0x000)'),
    ctlTable(['action', 'offset', 'used +0', 'analogue +4', 'device +8', 'stick +12', 'axis +16', 'sign +20', 'code / mask +24', 'meaning'], c.bind.map((b, k) => [b.action, ctlHex(b.o, 3), mark(k, 'used', b.used), mark(k, 'analogue', b.analogue), mark(k, 'device', b.device + ' ' + (b.device === 0 ? 'joystick' : b.device === 2 ? 'joypad' : 'keyboard')), mark(k, 'stick', b.stick), mark(k, 'axis', b.axis), mark(k, 'sign', b.sign), mark(k, 'code', ctlHex(b.code)), ctlDescribe(b, c)])),
    el('h4', {}, 'Axis calibration (40 × 28 bytes at +0x0A8; ' + cal.length + ' filled)'),
    cal.length ? ctlTable(['axis', 'stick', 'offset', 'flag +0', 'centre +4', 'reading +8', 'divisor +12', 'port +16', 'scale above centre +20', 'scale below +24', 'range'], cal.map(r => [r.axis, r.stick + 1, ctlHex(r.o, 3), r.present, r.centre, r.raw, r.div, ctlHex(r.port, 3), r.pos.toFixed(3), r.neg.toFixed(3), r.pos > 0 ? 'full deflection ' + Math.round(1023 / r.pos) + ' steps from centre; dead zone ' + Math.ceil(102 / r.pos) + ' steps' : 'not calibrated'])) : el('p', { class: 'lead' }, 'No calibration records.'),
    el('p', { class: 'lead' }, 'The reader uses only centre, divisor, port and the two scales. The flag at +0 and the reading at +8 are set by the calibration screen; their exact meaning has not been traced.'),
    el('h4', {}, 'Button ports (10 × 4 bytes at +0x508)'),
    el('p', { class: 'lead' }, c.ports.map((p, k) => 'stick ' + (k + 1) + ': ' + (p ? ctlHex(p, 3) : '—')).join(' · ')));
}
function viewControls() {
  const out = el('div', {}), defBuf = ctlOwn('DEFCTRL\\.CFG'), ownBuf = ctlOwn('CONTROLS\\.CFG'); let def = null; try { if (defBuf) def = decodeControls(defBuf); } catch (e) {}
  const show = (buf, label) => { try { const c = decodeControls(buf); out.replaceChildren(el('h3', {}, label), def ? el('p', { class: 'lead' }, 'Values that differ from DEFCTRL.CFG are highlighted.') : null, ctlRender(c, def)); } catch (er) { out.replaceChildren(el('pre', {}, String(er.message || er))); } };
  main.append(el('h2', {}, 'Control set-up'), el('p', { class: 'lead' }, 'CONFIG\\CONTROLS.CFG holds the six bindings, the joystick calibration and the button ports: 1328 bytes, a straight copy of three tables in the game’s memory. DEFCTRL.CFG is the same layout with the defaults. Every replay file starts with a copy of it.'),
    el('div', { class: 'bar' }, el('label', {}, 'Open another CONTROLS.CFG ', el('input', { type: 'file', onchange: e => { const f = e.target.files[0]; if (f) f.arrayBuffer().then(b => show(b, f.name)); } })), ownBuf ? el('button', { onclick: () => show(ownBuf, 'This installation — CONTROLS.CFG') }, 'CONTROLS.CFG') : null, defBuf ? el('button', { onclick: () => show(defBuf, 'This installation — DEFCTRL.CFG (defaults)') }, 'DEFCTRL.CFG') : null, el('span', { class: 'tag' }, 'read in the browser only; nothing is uploaded or changed')), out,
    el('h3', {}, 'How the game reads it'), el('pre', { style: 'white-space:pre-wrap;max-width:940px;font-family:inherit' }, `Once per frame (code 0x24DA0) each used binding yields one value from −1023 to 1023, stored in order at 0x119880: throttle, brake, steer left, steer right, gear up, gear down.
 • Keyboard (device 1): 1023 while the key with that scan code is down, else 0.
 • Joystick or pad button (device 0 or 2, analogue 0): the stick’s button port is read and masked; 1023 while any masked button is down.
 • Joystick or pad axis (analogue 1): reading (12 bits) ÷ divisor − centre, times the scale for that side, limited to ±1023; under 102 counts as 0. A pad (device 2) jumps to ±1023 beyond 511. If an earlier action uses the same axis of the same stick, its value is reused, so the axis is read once.
 • Calibration records are indexed axis × 10 + stick; the scale is 1023 ÷ the travel measured on that side during calibration.
Then: throttle = value ÷ 1023; an analogue brake is used directly and a key is eased towards 1; an analogue stick sets the steering angle directly and keys ease towards it.
Read from the program only — not checked against the running game or a real joystick.`));
  if (ownBuf) show(ownBuf, 'This installation — CONTROLS.CFG'); else if (defBuf) show(defBuf, 'This installation — DEFCTRL.CFG (defaults)'); else out.append(el('p', { class: 'lead' }, 'No CONTROLS.CFG was found in this installation; open one with the button above.'));
}

// REPLAYS\*.RPL (save 0x1B738, load 0x1B840): the 1328-byte control set-up, a 24-byte header and one 20-byte record per frame
// (written by 0x22F54, played back by 0x22E94). REPLAYS\MAPn.ATK (save 0x1B974, load 0x1BA4C): 36-byte header, 40-byte samples.
function decodeReplay(buf) {
  if (buf.byteLength < 1352) throw new Error('A replay starts with 1352 bytes of set-up and header; this file has ' + buf.byteLength);
  const dv = new DataView(buf), i32 = o => dv.getInt32(o, true), H = 1328, n = i32(H), have = Math.max(0, Math.min(n, Math.floor((buf.byteLength - 1352) / 20)));
  const fr = { n: have, dt: new Float32Array(have), t2: new Float32Array(have), inp: Array.from({ length: 6 }, () => new Int16Array(have)) };
  for (let k = 0; k < have; k++) { const o = 1352 + 20 * k; fr.dt[k] = dv.getFloat32(o, true); fr.t2[k] = dv.getFloat32(o + 4, true); for (let a = 0; a < 6; a++) fr.inp[a][k] = dv.getInt16(o + 8 + 2 * a, true); }
  return { controls: decodeControls(buf, 0), ticks: n, car: i32(H + 4), laps: i32(H + 8), table: i32(H + 12), mode: i32(H + 16), flags: i32(H + 20), fr, extra: buf.byteLength - 1352 - 20 * n };
}
function decodeGhost(buf) {
  if (buf.byteLength < 36) throw new Error('A ghost file starts with a 36-byte header; this file has ' + buf.byteLength);
  const dv = new DataView(buf), i32 = o => dv.getInt32(o, true), n = i32(8), valid = i32(12), have = valid ? Math.max(0, Math.min(n, Math.floor((buf.byteLength - 36) / 40))) : 0;
  return { cap: i32(0), count: i32(4), saved: n, valid, slot: i32(16), flags: i32(20), w18: i32(24), best: dv.getFloat32(28, true), ptr: dv.getUint32(32, true), have, rows: Array.from({ length: have }, (_, k) => Array.from({ length: 10 }, (_, c) => dv.getFloat32(36 + 40 * k + 4 * c, true))), extra: buf.byteLength - 36 - 40 * (valid ? n : 0) };
}
const RPL_MODES = [[1, 'normal race'], [2, 'championship'], [4, 'time attack'], [0x10, 'network'], [0x20, 'Cone Carnage'], [0x40, 'Slalom']], RPL_FLAGS = [[3, 'obstacle set'], [4, 'clock stopped'], [8, 'reversed track'], [0x10, 'mirrored'], [0x20, 'upside down']];
const rplBits = (v, list) => { const s = []; let rest = v; for (const [m, n] of list) if ((v & m) === m || (m === 3 && (v & 3))) { s.push(m === 3 ? n + ' ' + (v & 3) : n); rest &= ~m; } if (rest) s.push('other bits ' + ctlHex(rest)); return s.join(', ') || 'none'; };
const rplClock = t => { const s = Math.floor(t); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + '.' + String(Math.floor((t - s) * 100)).padStart(2, '0'); };
// Six strips, one per action, over the summed frame time.
function rplChart(fr) {
  const W = 920, RH = 46, L = 86, cv = el('canvas', { width: W, height: 6 * RH + 22, style: 'max-width:100%;background:var(--panel,#111);border:1px solid var(--line,#333);border-radius:6px' }), g = cv.getContext('2d'), cs = getComputedStyle(document.documentElement);
  const fg = cs.getPropertyValue('--fg').trim() || '#ddd', acc = cs.getPropertyValue('--acc2').trim() || '#6cf', T = new Float64Array(fr.n + 1); for (let k = 0; k < fr.n; k++) T[k + 1] = T[k] + (isFinite(fr.dt[k]) && fr.dt[k] > 0 ? fr.dt[k] : 0);
  const tot = T[fr.n] || 1, X = t => L + (W - L - 8) * t / tot; g.font = '11px system-ui, sans-serif'; g.textBaseline = 'middle';
  for (let a = 0; a < 6; a++) { const y0 = a * RH + RH / 2, h = RH / 2 - 5; g.fillStyle = fg; g.globalAlpha = 0.85; g.fillText(CTL_ACTIONS[a], 6, y0); g.globalAlpha = 0.25; g.fillRect(L, y0, W - L - 8, 1); g.globalAlpha = 1;
    g.strokeStyle = acc; g.lineWidth = 1; g.beginPath(); const px = W - L - 8, step = Math.max(1, Math.floor(fr.n / (px * 2)));
    for (let k = 0; k < fr.n; k += step) { let lo = 1023, hi = -1023; for (let j = k; j < Math.min(fr.n, k + step); j++) { const v = fr.inp[a][j]; if (v < lo) lo = v; if (v > hi) hi = v; } const x = X(T[k]); g.moveTo(x, y0 - h * hi / 1023); g.lineTo(x, y0 - h * lo / 1023 + 0.5); if (step === 1) { g.lineTo(X(T[k + 1]), y0 - h * lo / 1023); } }
    g.stroke(); }
  g.fillStyle = fg; g.globalAlpha = 0.7; const tick = [1, 2, 5, 10, 20, 30, 60, 120, 300].find(s => tot / s <= 12) || 600; for (let t = 0; t <= tot; t += tick) { g.fillRect(X(t), 6 * RH, 1, 5); g.fillText(rplClock(t).slice(0, -3), Math.min(X(t) - 8, W - 30), 6 * RH + 13); } g.globalAlpha = 1;
  return cv;
}
function viewReplay() {
  const out = el('div', {});
  const dl = (name, text) => { const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const showRpl = (r, name) => { const fr = r.fr, car = M.cars.rows.find(c => c.id === r.car); let tot = 0, mn = Infinity, mx = 0; for (let k = 0; k < fr.n; k++) { const d = fr.dt[k]; if (d > 0 && isFinite(d)) { tot += d; if (d < mn) mn = d; if (d > mx) mx = d; } }
    const act = a => { let on = 0, press = 0, prev = 0; for (let k = 0; k < fr.n; k++) { const v = fr.inp[a][k] !== 0; if (v) on++; if (v && !prev) press++; prev = v; } return [on, press]; };
    const tm = /REPLAY(\d)(\d)\.RPL$/i.exec(name), trk = tm ? (M.tracks[+tm[1] - 1] || M.tracks[+tm[1]] || {}).name : null;
    let page = 0; const PER = 200, tbl = el('div', {}), pager = el('span', { class: 'tag' }), T = new Float64Array(fr.n + 1); for (let k = 0; k < fr.n; k++) T[k + 1] = T[k] + (fr.dt[k] > 0 && isFinite(fr.dt[k]) ? fr.dt[k] : 0);
    const draw = () => { const a = page * PER, rows = []; for (let k = a; k < Math.min(fr.n, a + PER); k++) rows.push([k, T[k].toFixed(3), fr.dt[k].toFixed(5), fr.t2[k].toFixed(5), ...fr.inp.map(x => x[k])]); tbl.replaceChildren(ctlTable(['frame', 'time s', 'frame time +0', 'second value +4', ...CTL_ACTIONS.map((n, i) => n + ' +' + (8 + 2 * i))], rows)); pager.textContent = fr.n ? 'frames ' + a + '–' + (Math.min(fr.n, a + PER) - 1) + ' of ' + fr.n : 'no frames'; };
    out.replaceChildren(el('h3', {}, name),
      ctlTable(['field', 'offset', 'value', 'meaning'], [
        ['frames', '+0x530', r.ticks, fr.n < r.ticks ? 'the file holds only ' + fr.n + ' of them — it is cut short' : r.extra > 0 ? r.extra + ' extra bytes follow the last frame' : 'matches the file size'],
        ['car', '+0x534', r.car, car && car.menu ? car.menu[0] + (car.vals[6] === '1' ? ' (automatic)' : ' (manual)') : '?'],
        ['laps', '+0x538', r.laps, (r.laps + 1) + (r.laps ? ' laps' : ' lap') + ' (stored as laps − 1)'],
        ['rival table', '+0x53C', r.table, 'MAPn' + String.fromCharCode(65 + r.table) + ' — ' + ({ 0: 'ROOKIE', 1: 'NORMAL', 2: 'PRO', 4: 'AFTERBURNER' }[r.table] || 'championship or special set')],
        ['game', '+0x540', ctlHex(r.mode), rplBits(r.mode, RPL_MODES)],
        ['flags', '+0x544', ctlHex(r.flags), rplBits(r.flags, RPL_FLAGS)],
        ['track', 'file name', tm ? tm[1] : '—', tm ? 'REPLAY<track><slot>: track digit ' + tm[1] + (trk ? ' (' + trk + ', if the digit counts from 1)' : '') + ', record slot ' + tm[2] : 'not stored in the file; only the name REPLAY<track><slot>.RPL tells'] ]),
      el('h4', {}, 'Summary'), ctlTable(['', ''], [['length', rplClock(tot) + ' (sum of the frame times; includes the start lights)'], ['frame rate', fr.n && tot ? (fr.n / tot).toFixed(1) + ' frames per second on average; frame time ' + (mn * 1000).toFixed(1) + '–' + (mx * 1000).toFixed(1) + ' ms' : '—'],
        ...CTL_ACTIONS.map((n, a) => { const [on, press] = act(a); return [n, fr.n ? (100 * on / fr.n).toFixed(1) + ' % of frames, ' + press + ' separate uses' : '—']; })]),
      el('h4', {}, 'Control values over time'), el('p', { class: 'lead' }, 'Each strip runs from −1023 (bottom) to 1023 (top); keys and buttons give 0 or 1023, an analogue axis anything between.'), rplChart(fr),
      el('h4', {}, 'Frames'), el('div', { class: 'bar' }, el('button', { onclick: () => { if (page > 0) { page--; draw(); } } }, '◀'), el('button', { onclick: () => { if ((page + 1) * PER < fr.n) { page++; draw(); } } }, '▶'), pager,
        el('button', { onclick: () => { const L = ['frame,time,dt,dt2,' + CTL_ACTIONS.map(s => s.replace(/ /g, '_')).join(',')]; for (let k = 0; k < fr.n; k++) L.push([k, T[k].toFixed(4), fr.dt[k], fr.t2[k], ...fr.inp.map(x => x[k])].join(',')); dl(name.replace(/\.[^.]*$/, '') + '.csv', L.join('\n')); } }, 'Save as CSV')), tbl,
      el('details', {}, el('summary', {}, 'Control set-up stored in the replay (+0x000, 1328 bytes)'), ctlRender(r.controls, null)));
    draw(); };
  const showAtk = (a, name) => out.replaceChildren(el('h3', {}, name),
    ctlTable(['field', 'offset', 'value', 'meaning'], [['capacity', '+0x00', a.cap, 'size of the game’s buffer when saved (not used on loading)'], ['samples recorded', '+0x04', a.count, ''], ['samples saved', '+0x08', a.saved, a.have < a.saved && a.valid ? 'the file holds only ' + a.have : ''], ['valid', '+0x0C', a.valid, a.valid ? 'samples follow' : 'no samples in the file'], ['buffer', '+0x10', a.slot, 'which of the game’s two ghost buffers this was (it then records into the other)'], ['flags', '+0x14', ctlHex(a.flags), rplBits(a.flags, RPL_FLAGS)], ['?', '+0x18', a.w18, 'kept on loading; purpose not traced'], ['best time', '+0x1C', a.best.toFixed(3), rplClock(a.best) + ' — the time to beat'], ['pointer', '+0x20', ctlHex(a.ptr, 8), 'memory address when saved; meaningless in the file']]),
    el('h4', {}, 'Samples (40 bytes each)'), el('p', { class: 'lead' }, 'Shown as ten 32-bit floats. The save code only fixes the record size and the time at +0x24; the other columns are position and angles of the ghost car and their order has not been confirmed.'),
    ctlTable(['#', ...Array.from({ length: 10 }, (_, c) => '+0x' + (4 * c).toString(16).toUpperCase().padStart(2, '0') + (c === 9 ? ' time' : ''))], a.rows.slice(0, 400).map((r, k) => [k, ...r.map(v => Math.abs(v) < 1e7 && isFinite(v) ? +v.toFixed(3) : String(v))])), a.have > 400 ? el('p', { class: 'lead' }, 'First 400 of ' + a.have + ' samples.') : null);
  const open = f => f.arrayBuffer().then(b => { try { if (/\.atk$/i.test(f.name)) showAtk(decodeGhost(b), f.name); else showRpl(decodeReplay(b), f.name); } catch (er) { out.replaceChildren(el('pre', {}, String(er.message || er))); } });
  // A made-up file in the real layout, so the page can be tried without the game: this installation's CONTROLS.CFG plus invented frames.
  const sample = () => { const ctl = ctlOwn('CONTROLS\\.CFG') || ctlOwn('DEFCTRL\\.CFG') || new ArrayBuffer(1328), n = 1800, b = new ArrayBuffer(1352 + 20 * n), dv = new DataView(b); new Uint8Array(b).set(new Uint8Array(ctl).subarray(0, 1328));
    [n, 0, 2, 1, 1, 0].forEach((v, k) => dv.setInt32(1328 + 4 * k, v, true));
    for (let k = 0; k < n; k++) { const o = 1352 + 20 * k, t = k / 30; dv.setFloat32(o, 1 / 30, true); dv.setFloat32(o + 4, 1 / 30, true); const s = Math.sin(t * 0.9) + 0.4 * Math.sin(t * 2.3);
      [t > 6 && Math.abs(s) < 1.1 ? 1023 : 0, t > 6 && Math.abs(s) >= 1.1 ? 1023 : 0, s > 0.5 ? 1023 : 0, s < -0.5 ? 1023 : 0, k % 240 === 200 ? 1023 : 0, k % 480 === 440 ? 1023 : 0].forEach((v, a) => dv.setInt16(o + 8 + 2 * a, v, true)); }
    showRpl(decodeReplay(b), 'made-up example (not from the game)'); };
  main.append(el('h2', {}, 'Replay files'), el('p', { class: 'lead' }, 'A replay (REPLAYS\\*.RPL) holds no car positions. It is the control set-up, a 24-byte header and, for every frame, the frame time and the six control values; the game plays it back by running the whole race again from them. The time-attack ghost (REPLAYS\\MAPn.ATK) is different: sampled positions of the car. This installation has neither kind of file, so both layouts come from the save and load code alone and no real file has been decoded yet.'),
    el('div', { class: 'bar' }, el('label', {}, 'Open a .RPL or .ATK file ', el('input', { type: 'file', accept: '.rpl,.atk,.RPL,.ATK', onchange: e => { const f = e.target.files[0]; if (f) open(f); } })), el('button', { onclick: sample }, 'Show a made-up example'), el('span', { class: 'tag' }, 'read in the browser only; nothing is uploaded or changed')), out,
    el('h3', {}, 'Layout'), ctlTable(['offset', 'size', 'content'], [['0x000', '1328', 'control set-up, exactly as CONTROLS.CFG (loaded for playback, restored afterwards)'], ['0x530', '4', 'number of frames'], ['0x534', '4', 'car'], ['0x538', '4', 'laps − 1'], ['0x53C', '4', 'rival table (0 = A …)'], ['0x540', '4', 'game mode word'], ['0x544', '4', 'flag word (obstacle set, reversed, mirrored, upside down …)'], ['0x548', '20 × frames', 'float frame time, float second timing value, six 16-bit control values: throttle, brake, steer left, steer right, gear up, gear down']]),
    el('p', { class: 'lead' }, 'The track is not in the file. The second float is a timing value the game keeps beside the frame time (0x118E08); playback restores both. Files are written as TEMP.RPL after a race and renamed REPLAY<track><slot>.RPL when the race sets a new best total time.'));
}

function viewOverview() {
  const c = (n, l) => el('div', { class: 'tile', style: 'cursor:default;min-width:120px' }, el('div', { style: 'font-size:24px;font-weight:700;color:var(--acc2)' }, fmt(n)), el('div', { class: 'cap' }, l));
  main.append(el('h2', {}, 'Screamer (1995) — game data'), el('p', { class: 'lead' }, 'Everything here is decoded in the browser from the original game files' + (SCR.source ? ' (' + SCR.source.label + ')' : '') + '; the originals are untouched and nothing is stored. Pick a category on the left.'),
    el('div', { class: 'grid' }, c(M.images.length, 'images & sprites'), c(M.fonts.length, 'fonts'), c(M.texsets.reduce((a, t) => a + t.count, 0), 'texture slots'), c(M.models.reduce((a, t) => a + t.names.length, 0), '3D model files'), c(M.tracks.length, 'race tracks'), c(M.sounds.length, 'sounds'), c(M.cd.length + M.music.length, 'music tracks'), c(M.cars.rows.length, 'car configs')),
    el('h3', {}, 'What is identified, and what is not'),
    el('pre', { style: 'white-space:pre-wrap;max-width:900px;font-family:inherit' }, FORMATS));
}
const FORMATS = `Decoded
 • .DAT archives, LZW compression — all ${M.files.reduce((a, f) => a + (f.entries ? f.entries.length : 0), 0)} entries unpack to their recorded size
 • .PCX / .BCK pictures, .SPR sprite sheets, .PKC overlays, .FNT fonts (4-bit)
 • .MLB texture libraries + .COL palettes, .SMG shade tables
 • .3DX models (vertices, UVs, faces, texture slots, LOD variants) and .UNR track section libraries
 • .MMP track layout (which section model sits where)
 • .SPL splines (Bezier knots) and .MRK markers — coordinates decoded, but only some fields are understood
 • .RAW sounds, .HMP music, CD audio, .DTR / .TXT tables, .BNK instrument banks, CHOICE.DAT

Guessed or partial
 • 3DX part flag 0x4000 (set on all cars and one helicopter part) has no known effect

How the viewer differs from the game
 • A depth buffer replaces the models' 16 pre-sorted face lists
 • Reflections are computed as in the game but stand still with the camera; in the game they also slide with the car's movement

Not decoded: executables and drivers; parts of SETUP.CFG are read from SETUP.EXE only.`;

// ------------------------------------------------------------------ navigation
const groups = [...new Set(M.images.map(i => i.group))];
const NAV = [['', [['overview', 'Overview', null, viewOverview]]],
  ['2D graphics', groups.map(g => ['img:' + g, g, M.images.filter(i => i.group === g).length, () => viewImages(g)]).concat([['fonts', 'Fonts', M.fonts.length, viewFonts], ['textures', 'Textures', M.texsets.length + ' sets', viewTextures]])],
  ['3D', [['tracks', 'Race tracks', M.tracks.length, viewTracks], ['models', 'Models', M.models.reduce((a, t) => a + t.names.length, 0), viewModels]]],
  ['Audio', [['sounds', 'Sounds', M.sounds.length, viewSounds], ['music', 'Music', M.cd.length + M.music.length, viewMusic]]],
  ['Data', [['cars', 'Car configs', M.cars.rows.length, viewCars], ['save', 'Save file', null, viewSave], ['controls', 'Control set-up', null, viewControls], ['replay', 'Replay files', null, viewReplay], ['screens', 'Menus, modes & screen', null, viewScreens], ['ai', 'Opponent AI', M.ai.length, viewAI], ['phys', 'Physics & rules', null, viewPhys], ['tables', 'Data tables', M.tables.length + M.tracks.length * 2, viewTables], ['texts', 'Game texts', M.texts.length, viewTexts], ['files', 'Files & archives', M.files.length, viewFiles]]]];
const routes = {};
for (const [g, items] of NAV) { if (g) nav.append(el('div', { class: 'grp' }, g)); for (const [id, label, count, fn] of items) { const b = el('button', { onclick: () => { location.hash = encodeURIComponent(id); } }, label, count != null ? el('span', {}, String(count)) : null); routes[id] = { fn, b }; nav.append(b); } }
function go() { const id = decodeURIComponent(location.hash.slice(1)) || 'overview', r = routes[id] || routes.overview; cleanup(); Object.values(routes).forEach(x => x.b.classList.toggle('on', x === r)); try { r.fn(); } catch (e) { main.append(el('pre', {}, String(e.stack || e))); } }
addEventListener('hashchange', go); go();
{ const nf = document.getElementById('navfoot'), so = SCR.source; nf.replaceChildren(so ? 'Read from ' + so.label + ' in ' + (so.ms / 1000).toFixed(1) + ' s. ' : 'Read from the original game data. ', so ? el('a', { href: '#', onclick: e => { e.preventDefault(); so.change(); } }, 'Open another…') : ''); }
})();
