// Start-up of the asset viewer: find the game (remembered folder / CD image, the dev server's folder, or ask), decode it in the
// browser with extract.js, then start the viewer scripts. Nothing extracted is stored anywhere; a reload decodes again.
(async () => {
  const own = !document.getElementById('main');   // pages without the viewer's layout get a full-screen panel of their own
  const main = document.getElementById('main') || document.body.appendChild(Object.assign(document.createElement('div'), { style: 'position:fixed;inset:0;z-index:99999;overflow:auto;padding:28px 34px;background:#14161a;color:#dfe3ea;font:15px/1.5 system-ui,sans-serif;--panel2:#252931;--line:#323742;--acc2:#ffb347' }));
  const SCRIPTS = (document.currentScript.dataset.then || '').split(/\s+/).filter(Boolean);
  const h = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const k in attrs || {}) { if (k.startsWith('on')) e.addEventListener(k.slice(2), attrs[k]); else if (k === 'class') e.className = attrs[k]; else e.setAttribute(k, attrs[k]); } e.append(...kids.filter(x => x != null)); return e; };
  // ---- remembered handles (File System Access API; Chromium only)
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open('screamer-viewer', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const kv = async (mode, fn) => { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('kv', mode), q = fn(tx.objectStore('kv')); tx.oncomplete = () => res(q && q.result); tx.onerror = () => rej(tx.error); }); };
  const remember = v => kv('readwrite', s => s.put(v, 'source')).catch(() => {}), recall = () => kv('readonly', s => s.get('source')).catch(() => null), forget = () => kv('readwrite', s => s.delete('source')).catch(() => {});
  const treeOf = async saved => saved.dir ? GameSource.fromDirHandle(saved.dir) : GameSource.fromFileHandles(saved.files);
  const handlesOf = saved => saved.dir ? [saved.dir] : saved.files, nameOf = saved => saved.dir ? 'folder “' + saved.dir.name + '”' : saved.files.map(f => f.name).join(' + ');
  const granted = async (saved, ask) => { for (const hd of handlesOf(saved)) { let p = await hd.queryPermission({ mode: 'read' }); if (p !== 'granted' && ask) p = await hd.requestPermission({ mode: 'read' }); if (p !== 'granted') return false; } return true; };

  const status = h('p', { class: 'lead' }), bar = h('div', { style: 'height:6px;max-width:520px;background:var(--panel2);border-radius:3px;overflow:hidden' }, h('div', { style: 'height:100%;width:0;background:var(--acc2,#fa3)' }));
  async function start(tree, label, saved) {
    main.replaceChildren(h('h2', {}, 'Reading the game'), status, bar); status.textContent = 'Looking for the game files…';
    const g = await GameSource.resolve(tree, label);
    if (!g) return ask('No game found there. The folder must contain GFX/GRAF.DAT (the installed game, e.g. the SCREAMER folder or one above it); a CD image must be the game disc.' + (tree.some(e => /\.cue$/i.test(e.path)) && !tree.some(e => /\.(bin|iso|img)$/i.test(e.path)) ? ' A .cue file alone is not enough — select the .bin with it.' : ''));
    const t0 = performance.now();
    const out = await ScreamerExtract.run(g.src, { progress: (text, f) => { status.textContent = text; if (f != null) bar.firstChild.style.width = Math.round(100 * f) + '%'; } });
    const M = out.manifest; M.cd = g.cd.map(({ name, src, dur }) => ({ name, src, dur })); M.files = g.extra.concat(M.files);
    Object.assign(SCR._d, out.data); const urls = new Map(), cd = new Map(g.cd.map(t => [t.src, t.url]));
    SCR.url = src => { if (urls.has(src)) return urls.get(src); const a = out.assets[src]; let u;
      if (a) u = URL.createObjectURL(a.kind === 'bytes' ? new Blob([a.bytes], { type: a.type }) : new Blob([ScreamerExtract.encodePng(a)], { type: 'image/png' })); else if (cd.has(src)) u = cd.get(src)(); else u = 'assets/' + src;
      urls.set(src, u); return u; };
    SCR.source = { label: g.label, fromImage: g.fromImage, ms: Math.round(performance.now() - t0), cdNote: g.cd.length ? '' : g.hasImage ? (g.hasCue ? 'The cue sheet lists no audio tracks for this image.' : 'No .cue file was given with the CD image, so its audio tracks cannot be located.') : 'No CD image (.bin + .cue) was found next to the game, so there is no CD music.',
      change: async () => { await forget(); location.search = '?pick'; } };
    if (saved) remember(saved); if (/[?&]pick\b/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash); window.MANIFEST = M; if (own) main.remove(); else main.replaceChildren();
    for (const s of SCRIPTS) await new Promise((res, rej) => { const e = document.createElement('script'); e.src = s; e.onload = res; e.onerror = () => rej(new Error('Cannot load ' + s)); document.body.append(e); });
  }
  const run = (p) => p.catch(e => ask('That did not work: ' + (e && e.message || e)));

  function ask(msg, saved) {
    const dirIn = h('input', { type: 'file', webkitdirectory: '', multiple: '', hidden: '', onchange: e => e.target.files.length && run(start(GameSource.fromFiles(e.target.files), 'folder “' + (e.target.files[0].webkitRelativePath || '').split('/')[0] + '”')) });
    const imgIn = h('input', { type: 'file', multiple: '', accept: '.bin,.cue,.iso,.img', hidden: '', onchange: e => e.target.files.length && run(start(GameSource.fromFiles(e.target.files), '')) });
    const pickDir = async () => { if (!window.showDirectoryPicker) return dirIn.click(); let d; try { d = await showDirectoryPicker({ mode: 'read' }); } catch (e) { return; } run((async () => start(await GameSource.fromDirHandle(d), 'folder “' + d.name + '”', { dir: d }))()); };
    const pickImg = async () => { if (!window.showOpenFilePicker) return imgIn.click(); let fs; try { fs = await showOpenFilePicker({ multiple: true, types: [{ description: 'CD image', accept: { 'application/octet-stream': ['.bin', '.cue', '.iso', '.img'] } }] }); } catch (e) { return; } run((async () => start(await GameSource.fromFileHandles(fs), '', { files: fs }))()); };
    const drop = async e => { e.preventDefault(); zone.style.outline = ''; const items = [...(e.dataTransfer.items || [])].filter(i => i.kind === 'file');
      if (items.length && items[0].getAsFileSystemHandle) { const hs = (await Promise.all(items.map(i => i.getAsFileSystemHandle()))).filter(Boolean), dir = hs.find(x => x.kind === 'directory');
        return run((async () => dir ? start(await GameSource.fromDirHandle(dir), 'folder “' + dir.name + '”', { dir }) : start(await GameSource.fromFileHandles(hs), '', { files: hs }))()); }
      if (e.dataTransfer.files.length) run(start(GameSource.fromFiles(e.dataTransfer.files), '')); };
    const zone = h('div', { style: 'max-width:760px;padding:22px 24px;border:1px dashed var(--line);border-radius:10px;margin:14px 0', ondragover: e => { e.preventDefault(); zone.style.outline = '2px solid var(--acc2,#fa3)'; }, ondragleave: () => { zone.style.outline = ''; }, ondrop: drop },
      h('div', { class: 'bar' }, h('button', { onclick: pickDir }, 'Open game folder…'), h('button', { onclick: pickImg }, 'Open CD image…'), saved ? h('button', { onclick: () => run((async () => { if (await granted(saved, true)) await start(await treeOf(saved), saved.dir ? 'folder “' + saved.dir.name + '”' : '', saved); })()) }, 'Reopen ' + nameOf(saved)) : null),
      h('p', { class: 'lead', style: 'margin:14px 0 0' }, 'or drop the folder, or the .bin and .cue files, here.'));
    main.replaceChildren(...[h('h2', {}, 'Open the game'), h('p', { class: 'lead' }, 'This viewer contains no game data. It reads the original files of your copy of Screamer and decodes them in the browser; nothing is uploaded, changed or stored.'),
      msg ? h('p', { class: 'warn' }, msg) : null, zone, dirIn, imgIn,
      h('p', { class: 'lead' }, 'Game folder: the installed game — the folder that holds GFX, DATA and CONFIG, or any folder above it. If a CD image with its .cue lies in the same tree, its audio tracks are used as the CD music.'),
      h('p', { class: 'lead' }, 'CD image: select the .bin and its .cue together (an .iso works too, without music). The disc carries the game files but no save file or control set-up, so those pages show the defaults only.')].filter(Boolean));
  }

  const pick = /[?&]pick\b/.test(location.search), saved = await recall();
  try {
    if (!pick && saved && await granted(saved, false)) return await start(await treeOf(saved), saved.dir ? 'folder “' + saved.dir.name + '”' : '', saved);
    if (!pick && !saved) { const dev = await GameSource.fromDevServer(); if (dev) return await start(dev.tree, dev.label); }
  } catch (e) { return ask('Could not read the remembered game: ' + (e && e.message || e), saved); }
  ask('', saved || null);
})();
