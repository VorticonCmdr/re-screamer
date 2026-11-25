// Where the viewer gets the game from: a folder with the installed game, a CD image (.bin + .cue, or .iso), or — under the
// Vite dev server — the folder the server was pointed at. Nothing is copied: files are read where they are, on demand.
// A "tree" is a list of { path, size, read(a, b) -> Promise<Uint8Array>, blob?(a, b) -> Blob, http? }.
const GameSource = (() => {
  const SECTOR = 2352, FRAMES = 75;
  const fileEntry = (path, f) => ({ path, size: f.size, read: async (a = 0, b = f.size) => new Uint8Array(await f.slice(a, b).arrayBuffer()), blob: (a = 0, b = f.size) => f.slice(a, b) });
  const httpEntry = (base, path, size) => ({ path, size, http: base + path.split('/').map(encodeURIComponent).join('/'),
    async read(a = 0, b = size) { if (b <= a) return new Uint8Array(0); const whole = a === 0 && b >= size, r = await fetch(this.http, whole ? {} : { headers: { Range: 'bytes=' + a + '-' + (b - 1) } });
      if (!r.ok) throw new Error('Cannot read ' + path + ' (' + r.status + ')'); const u = new Uint8Array(await r.arrayBuffer()); return !whole && r.status === 200 ? u.subarray(a, b) : u; } });

  // ---- trees from the different pickers
  const fromFiles = files => [...files].map(f => fileEntry(f.webkitRelativePath || f.name, f));
  async function fromDirHandle(dir, prefix = dir.name + '/') { const out = [];
    for await (const [name, h] of dir.entries()) { if (name.startsWith('.')) continue; if (h.kind === 'directory') out.push(...await fromDirHandle(h, prefix + name + '/')); else out.push(fileEntry(prefix + name, await h.getFile())); }
    return out; }
  const fromFileHandles = async hs => Promise.all(hs.map(async h => fileEntry(h.name, await h.getFile())));
  async function fromDevServer() { try { const r = await fetch('/game/__list'); if (!r.ok) return null; const j = await r.json(); if (!j || !Array.isArray(j.files) || !j.files.length) return null;
    return { label: j.label, tree: j.files.map(f => httpEntry('/game/', f.path, f.size)) }; } catch (e) { return null; } }

  // ---- ISO 9660 in a raw (2352-byte sector) or cooked (2048) image
  async function openIso(ent) {
    const probe = async (sec, off) => { const p = 16 * sec + off; if (p + 6 > ent.size) return false; const b = await ent.read(p, p + 6); return b[0] === 1 && String.fromCharCode(...b.subarray(1, 6)) === 'CD001'; };
    let sec = 0, off = 0;
    if (await probe(2048, 0)) { sec = 2048; off = 0; } else if (await probe(SECTOR, 16)) { sec = SECTOR; off = 16; } else if (await probe(SECTOR, 24)) { sec = SECTOR; off = 24; } else return null;
    const sectors = async (lba, n) => { const raw = await ent.read(lba * sec, (lba + n) * sec); if (sec === 2048) return raw; const out = new Uint8Array(n * 2048); for (let i = 0; i < n; i++) out.set(raw.subarray(i * sec + off, i * sec + off + 2048), i * 2048); return out; };
    const pvd = await sectors(16, 1), dv = b => new DataView(b.buffer, b.byteOffset, b.byteLength), files = [];
    const walk = async (lba, size, prefix, depth) => { const d = await sectors(lba, Math.ceil(size / 2048)), v = dv(d); let p = 0;
      while (p < size) { const len = d[p]; if (!len) { p = (Math.floor(p / 2048) + 1) * 2048; continue; }
        const l = v.getUint32(p + 2, true), s = v.getUint32(p + 10, true), fl = d[p + 25], nl = d[p + 32]; let name = String.fromCharCode(...d.subarray(p + 33, p + 33 + nl)); p += len;
        if (nl === 1 && (name === '\0' || name === '\x01')) continue; name = name.replace(/;\d+$/, '').replace(/\.$/, '');
        if (fl & 2) { if (depth < 8) await walk(l, s, prefix + name + '/', depth + 1); }
        else files.push({ path: prefix + name, size: s, read: async (a = 0, b = s) => { const s0 = Math.floor(a / 2048), s1 = Math.ceil(b / 2048); return b <= a ? new Uint8Array(0) : (await sectors(l + s0, s1 - s0)).subarray(a - s0 * 2048, b - s0 * 2048); } }); } };
    await walk(dv(pvd).getUint32(158, true), dv(pvd).getUint32(166, true), '', 0);
    return { files, raw: sec === SECTOR, volume: String.fromCharCode(...pvd.subarray(40, 72)).trim() };
  }
  // Red Book tracks from a cue sheet: [{ n, a, b }] byte ranges in the image named `binName`.
  function cueTracks(text, binName, binSize) { const tr = []; let file = null, cur = null;
    for (const line of text.split(/\r?\n/)) { let m = /^\s*FILE\s+"?(.+?)"?\s+\w+\s*$/i.exec(line); if (m) { file = m[1].replace(/^.*[\\/]/, ''); continue; }
      m = /^\s*TRACK\s+(\d+)\s+(\S+)/i.exec(line); if (m) { cur = { n: +m[1], mode: m[2].toUpperCase(), file }; tr.push(cur); continue; }
      m = /^\s*INDEX\s+01\s+(\d+):(\d+):(\d+)/i.exec(line); if (m && cur) cur.lba = (+m[1] * 60 + +m[2]) * FRAMES + +m[3]; }
    const names = new Set(tr.map(t => (t.file || '').toLowerCase())), mine = names.size <= 1 ? tr : tr.filter(t => (t.file || '').toLowerCase() === binName.toLowerCase());
    return mine.map((t, i) => ({ n: t.n, mode: t.mode, a: t.lba * SECTOR, b: i + 1 < mine.length ? mine[i + 1].lba * SECTOR : Math.floor(binSize / SECTOR) * SECTOR })).filter(t => t.mode === 'AUDIO' && t.a != null && t.b > t.a && t.b <= binSize); }
  function wavHeader(bytes) { const h = new DataView(new ArrayBuffer(44)), s = (o, t) => [...t].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
    s(0, 'RIFF'); h.setUint32(4, 36 + bytes, true); s(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 2, true); h.setUint32(24, 44100, true); h.setUint32(28, 176400, true); h.setUint16(32, 4, true); h.setUint16(34, 16, true); s(36, 'data'); h.setUint32(40, bytes, true); return h.buffer; }

  // ---- turn a tree into what the extractor wants: the game files under "SCREAMER/", plus the CD audio tracks if an image with a cue is there
  async function resolve(tree, label) {
    const base = p => p.replace(/^.*\//, ''), ext = p => (/\.([^./]+)$/.exec(p) || ['', ''])[1].toLowerCase();
    let game = null, isoName = null; const marker = tree.find(e => /(^|\/)GFX\/GRAF\.DAT$/i.test(e.path));
    const images = tree.filter(e => ['bin', 'iso', 'img'].includes(ext(e.path)) && e.size > 1 << 20).sort((a, b) => b.size - a.size), cues = tree.filter(e => ext(e.path) === 'cue');
    if (marker) { const root = marker.path.slice(0, marker.path.length - 'GFX/GRAF.DAT'.length); game = tree.filter(e => e.path.startsWith(root) && !/(^|\/)\./.test(e.path.slice(root.length))).map(e => ({ ...e, path: 'SCREAMER/' + e.path.slice(root.length) })); }
    let cd = [];
    for (const img of images) { let iso = null; try { iso = await openIso(img); } catch (e) {}
      if (!game && iso && iso.files.some(f => /^GFX\/GRAF\.DAT$/i.test(f.path))) { game = iso.files.map(f => ({ ...f, path: 'SCREAMER/' + f.path })); isoName = base(img.path); }
      if (!cd.length && (!iso || iso.raw)) for (const c of cues) { let text; try { text = new TextDecoder('latin1').decode(await c.read()); } catch (e) { continue; }
        const tr = cueTracks(text, base(img.path), img.size); if (!tr.length) continue;
        cd = tr.map(t => ({ name: 'CD track ' + t.n, src: 'music/cd_track' + String(t.n).padStart(2, '0') + '.wav', dur: Math.round((t.b - t.a) / SECTOR / FRAMES * 10) / 10,
          url: () => img.http ? '/game/__wav?path=' + encodeURIComponent(img.path) + '&a=' + t.a + '&b=' + t.b : URL.createObjectURL(new Blob([wavHeader(t.b - t.a), img.blob(t.a, t.b)], { type: 'audio/wav' })) })); break; } }
    if (!game) return null;
    const extra = tree.filter(e => !marker || !e.path.startsWith(marker.path.slice(0, marker.path.length - 12))).filter(e => !/(^|\/)\./.test(e.path)).map(e => ({ path: e.path, size: e.size }));
    const byPath = new Map(game.map(e => [e.path.toUpperCase(), e]));
    return { label: (label || '') + (isoName ? (label ? ' — ' : '') + 'CD image ' + isoName : ''), fromImage: !!isoName, cd, extra, hasImage: images.length > 0, hasCue: cues.length > 0,
      src: { files: game.map(e => ({ path: e.path, size: e.size })), read: p => { const e = byPath.get(p.toUpperCase()); if (!e) return Promise.reject(new Error('No such file: ' + p)); return e.read(); } } };
  }
  return { fromFiles, fromDirHandle, fromFileHandles, fromDevServer, resolve, openIso, cueTracks };
})();
