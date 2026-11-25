// Screamer (1995) asset decoder for the browser: a port of extract.py.
// Reads the original game files through a caller-supplied file source and returns
// { manifest, data, assets } equivalent to what extract.py writes into ./assets.
// Classic script; defines globalThis.ScreamerExtract = { run, encodePng }.
(function () {
  'use strict';

  // ------------------------------------------------------------ basic helpers
  function err(msg) { return new Error(msg); }
  function u8(b) {
    if (b instanceof Uint8Array && b.constructor === Uint8Array) return b;
    if (ArrayBuffer.isView(b)) return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    if (b instanceof ArrayBuffer) return new Uint8Array(b);
    throw err('expected bytes');
  }
  function dv(b) { return new DataView(b.buffer, b.byteOffset, b.byteLength); }
  // Python bytes slice semantics (negative indices wrap, bounds clamp)
  function pySlice(d, a, b) {
    const L = d.length;
    if (a < 0) { a += L; if (a < 0) a = 0; } else if (a > L) a = L;
    if (b < 0) { b += L; if (b < 0) b = 0; } else if (b > L) b = L;
    return b <= a ? d.subarray(0, 0) : d.subarray(a, b);
  }
  // Python d[i] (raises IndexError instead of returning undefined)
  function at(d, i) {
    if (i < 0) i += d.length;
    if (i < 0 || i >= d.length) throw err('index out of range');
    return d[i];
  }
  // struct.unpack('<N?', d[a:b]) of a Python slice that must have exactly the right size
  function unpackSlice(d, a, count, size, fn) {
    const s = pySlice(d, a, a + count * size);
    if (s.length !== count * size) throw err('unpack requires a buffer of ' + count * size + ' bytes');
    const v = dv(s), out = new Array(count);
    for (let i = 0; i < count; i++) out[i] = fn(v, i * size);
    return out;
  }
  const rI32 = (v, o) => v.getInt32(o, true), rU32 = (v, o) => v.getUint32(o, true), rF32 = (v, o) => v.getFloat32(o, true);
  function concatBytes(parts, total) {
    if (total === undefined) { total = 0; for (const p of parts) total += p.length; }
    const out = new Uint8Array(total); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  function bytesEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  const tick = () => new Promise(r => setTimeout(r, 0));

  // Python round(x, n) on a float: correctly rounded, ties to even.
  function pyRound(x, n) {
    if (!isFinite(x)) return x;
    if (x === 0) return x;                       // keeps -0.0
    const z = x * Math.pow(2, n + 1);            // exact (power-of-two scaling)
    let r;
    if (Number.isInteger(z) && Math.abs(z) % 2 === 1 && Math.abs(z) < 9007199254740992) {
      // exact tie: x has exactly n+1 decimals ending in 5
      const s = Math.abs(x).toFixed(n + 1), digits = s.replace('.', '');
      let m = BigInt(digits.slice(0, -1));
      if (m % 2n === 1n) m += 1n;
      let ms = m.toString();
      if (n > 0) { ms = ms.padStart(n + 1, '0'); ms = ms.slice(0, ms.length - n) + '.' + ms.slice(ms.length - n); }
      r = Number(ms);
      if (x < 0) r = -r;
    } else {
      r = Number(x.toFixed(n));
    }
    if (r === 0 && x < 0) return -0;
    return r;
  }

  // ------------------------------------------------------------ text (cp437, Python str helpers)
  const CP437_HI = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
  const CP437 = new Uint16Array(256);
  for (let i = 0; i < 128; i++) CP437[i] = i;
  for (let i = 0; i < 128; i++) CP437[128 + i] = CP437_HI.charCodeAt(i);
  function codesToString(codes) {
    let s = '';
    for (let i = 0; i < codes.length; i += 8192) s += String.fromCharCode.apply(null, codes.subarray(i, i + 8192));
    return s;
  }
  function cp437(b) {
    const c = new Uint16Array(b.length);
    for (let i = 0; i < b.length; i++) c[i] = CP437[b[i]];
    return codesToString(c);
  }
  function latin1(b) { return codesToString(Uint16Array.from(b)); }
  function cstr(b) { const z = b.indexOf(0); return z < 0 ? b : b.subarray(0, z); }   // bytes.split(b'\0')[0]

  // Python str.isspace() set
  function isWs(c) {
    return (c >= 9 && c <= 13) || (c >= 0x1c && c <= 0x20) || c === 0x85 || c === 0xa0 || c === 0x1680 ||
      (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000;
  }
  const WSC = '\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
  function strip(s) {
    let a = 0, b = s.length;
    while (a < b && isWs(s.charCodeAt(a))) a++;
    while (b > a && isWs(s.charCodeAt(b - 1))) b--;
    return a === 0 && b === s.length ? s : s.slice(a, b);
  }
  function wsplit(s) {      // str.split() with no arguments
    const out = []; let i = 0; const L = s.length;
    while (i < L) {
      while (i < L && isWs(s.charCodeAt(i))) i++;
      if (i >= L) break;
      const st = i;
      while (i < L && !isWs(s.charCodeAt(i))) i++;
      out.push(s.slice(st, i));
    }
    return out;
  }
  const reLower = /[\p{Lowercase}\p{Lt}]/u, reUpper = /\p{Uppercase}/u;
  function isupper(s) {
    let cased = false;
    for (const ch of s) {
      if (reLower.test(ch)) return false;
      if (!cased && reUpper.test(ch)) cased = true;
    }
    return cased;
  }
  function pySorted(arr) { return arr.slice().sort((a, b) => a < b ? -1 : a > b ? 1 : 0); }  // BMP: code unit = code point

  // ------------------------------------------------------------ base64, CRC32, Adler32, PNG
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const B64C = new Uint8Array(64); for (let i = 0; i < 64; i++) B64C[i] = B64.charCodeAt(i);
  function b64(b) {
    const n = b.length, out = new Uint8Array(4 * Math.ceil(n / 3)); let o = 0, i = 0;
    for (; i + 2 < n; i += 3) {
      const v = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
      out[o++] = B64C[v >> 18]; out[o++] = B64C[(v >> 12) & 63]; out[o++] = B64C[(v >> 6) & 63]; out[o++] = B64C[v & 63];
    }
    if (i < n) {
      const v = (b[i] << 16) | ((i + 1 < n ? b[i + 1] : 0) << 8);
      out[o++] = B64C[v >> 18]; out[o++] = B64C[(v >> 12) & 63];
      out[o++] = i + 1 < n ? B64C[(v >> 6) & 63] : 61; out[o++] = 61;
    }
    let s = '';
    for (let k = 0; k < out.length; k += 8192) s += String.fromCharCode.apply(null, out.subarray(k, k + 8192));
    return s;
  }
  const CRC = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c; }
  function crc32(parts) {
    let c = -1;
    for (const b of parts) for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }
  function adler32(b) {
    let a = 1, s = 0;
    for (let i = 0; i < b.length;) {
      const end = Math.min(b.length, i + 3800);
      for (; i < end; i++) { a += b[i]; s += a; }
      a %= 65521; s %= 65521;
    }
    return ((s << 16) | a) >>> 0;
  }
  function be32(n) { return new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]); }
  function ascii(s) { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
  function chunk(type, data) { const t = ascii(type); return [be32(data.length), t, data, be32(crc32([t, data]))]; }
  function zlibStored(raw) {
    const nb = Math.max(1, Math.ceil(raw.length / 65535)), out = new Uint8Array(2 + raw.length + 5 * nb + 4);
    out[0] = 0x78; out[1] = 0x01; let o = 2;
    for (let k = 0; k < nb; k++) {
      const st = k * 65535, len = Math.min(65535, raw.length - st);
      out[o++] = k === nb - 1 ? 1 : 0; out[o++] = len & 255; out[o++] = len >> 8; out[o++] = ~len & 255; out[o++] = (~len >> 8) & 255;
      out.set(raw.subarray(st, st + len), o); o += len;
    }
    out.set(be32(adler32(raw)), o);
    return out;
  }
  function encodePng(a) {
    const w = a.w, h = a.h; let bpp, ctype, src;
    if (a.kind === 'indexed') { bpp = 1; ctype = 3; src = a.pix; }
    else if (a.kind === 'rgba') { bpp = 4; ctype = 6; src = a.rgba; }
    else throw err('encodePng: not an image asset');
    const stride = w * bpp, raw = new Uint8Array((stride + 1) * h);
    for (let y = 0; y < h; y++) raw.set(pySlice(src, y * stride, (y + 1) * stride), y * (stride + 1) + 1);
    const ihdr = new Uint8Array(13); const v = dv(ihdr);
    v.setUint32(0, w); v.setUint32(4, h); ihdr[8] = 8; ihdr[9] = ctype;
    const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])].concat(chunk('IHDR', ihdr));
    if (ctype === 3) {
      parts.push.apply(parts, chunk('PLTE', a.pal.subarray(0, 768)));
      if (a.trans !== null && a.trans !== undefined) {
        const t = new Uint8Array(256); for (let i = 0; i < 256; i++) t[i] = i === a.trans ? 0 : 255;
        parts.push.apply(parts, chunk('tRNS', t));
      }
    }
    parts.push.apply(parts, chunk('IDAT', zlibStored(raw)));
    parts.push.apply(parts, chunk('IEND', new Uint8Array(0)));
    return concatBytes(parts);
  }

  // ------------------------------------------------------------ containers
  // GIF-style LZW, LSB-first 9..12 bit codes, 256 = clear, 257 = end. Table entries are
  // (offset, length) references into the output already written.
  function lzw(data, usize, name) {
    const out = new Uint8Array(usize), toff = new Int32Array(4096), tlen = new Int32Array(4096);
    const n = data.length * 8, L = data.length;
    let pos = 0, nbits = 9, size = 258, used = 0, pOff = -1, pLen = 0;
    const mismatch = () => err(name + ': size mismatch');
    while (pos + nbits <= n) {
      const bi = pos >> 3;
      const word = data[bi] | (bi + 1 < L ? data[bi + 1] << 8 : 0) | (bi + 2 < L ? data[bi + 2] << 16 : 0);
      const code = (word >>> (pos & 7)) & ((1 << nbits) - 1);
      pos += nbits;
      if (code === 256) { size = 258; nbits = 9; pOff = -1; continue; }
      if (code === 257) break;
      let eOff = used, eLen;
      if (code < 256) {
        if (used >= usize) throw mismatch();
        out[used++] = code; eLen = 1;
      } else if (code < size) {
        if (pOff < 0) {                         // first code after a clear must be a literal
          throw err('list index out of range');
        }
        const o = toff[code]; eLen = tlen[code];
        if (used + eLen > usize) throw mismatch();
        if (eLen < 16) { for (let k = 0; k < eLen; k++) out[used + k] = out[o + k]; } else out.copyWithin(used, o, o + eLen);
        used += eLen;
      } else if (code === size && pOff >= 0) {
        eLen = pLen + 1;
        if (used + eLen > usize) throw mismatch();
        for (let k = 0; k < pLen; k++) out[used + k] = out[pOff + k];
        out[used + pLen] = out[pOff];
        used += eLen;
      } else {
        throw err(pOff < 0 ? 'list index out of range' : 'bad LZW code');
      }
      if (pOff >= 0 && size < 4096) {
        toff[size] = pOff; tlen[size] = pLen + 1; size++;
        if (size >= (1 << nbits) && nbits < 12) nbits++;
      }
      pOff = eOff; pLen = eLen;
    }
    if (used !== usize) throw mismatch();
    return out;
  }

  function arcDir(d) {
    if (d.length < 36) return null;
    const v = dv(d), ds = v.getUint32(d.length - 4, true);
    if (ds === 0 || ds % 32 || ds + 4 > d.length) return null;
    const base = d.length - 4 - ds, ents = [];
    for (let i = 0; i < ds / 32; i++) {
      const p = base + i * 32, nb = [];
      for (let k = 0; k < 16; k++) { const c = d[p + k] ^ 0x3a; if (c === 0) break; nb.push(c); }
      if (!nb.length) break;
      for (const c of nb) if (!(c > 32 && c < 127)) return null;
      const off = v.getUint32(p + 16, true), cs = v.getUint32(p + 20, true), us = v.getUint32(p + 24, true), t = v.getUint32(p + 28, true);
      if (off + cs > base) return null;
      ents.push({ name: String.fromCharCode.apply(null, nb), off: off, csize: cs, usize: us, type: t });
    }
    return ents;
  }
  function Arc(d) {
    this.d = d; this.ents = arcDir(d) || []; this.by = new Map();
    for (const e of this.ents) this.by.set(e.name, e);
  }
  Arc.prototype.get = function (name) {
    const e = this.by.get(name);
    if (!e) throw err("'" + name + "'");
    const raw = pySlice(this.d, e.off, e.off + e.csize);
    if (e.type === 0) return raw;
    return lzw(raw, e.usize, name);
  };
  Arc.prototype.names = function (ext) {
    const r = [];
    for (const e of this.ents) if (ext === undefined || e.name.endsWith(ext)) r.push(e.name);
    return r;
  };

  // ------------------------------------------------------------ images
  function pal8(c) {
    const n = Math.min(c.length, 768), o = new Uint8Array(n);
    for (let i = 0; i < n; i++) o[i] = Math.min(255, c[i] * 4 + (c[i] >> 4));
    return o;
  }
  function pcx(d) {
    const v = dv(d), xmin = v.getUint16(4, true), ymin = v.getUint16(6, true), xmax = v.getUint16(8, true), ymax = v.getUint16(10, true);
    const bpl = v.getUint16(66, true), w = xmax - xmin + 1, h = ymax - ymin + 1, need = bpl * h;
    let out = new Uint8Array(Math.max(0, need) + 64), n = 0, i = 128;
    while (n < need) {
      const b = at(d, i); i++;
      if (b >= 0xc0) { const c = at(d, i), k = b & 0x3f; out.fill(c, n, n + k); n += k; i++; }
      else out[n++] = b;
    }
    const pix = new Uint8Array(Math.max(0, w) * Math.max(0, h));
    if (w > 0) for (let y = 0; y < h; y++) {
      const a = y * bpl, e = Math.min(a + w, n);
      if (e > a) pix.set(out.subarray(a, e), y * w);
    }
    return [w, h, pix, d.slice(Math.max(0, d.length - 768))];
  }
  function spr(d) {
    const v = dv(d), n = v.getUint32(0, true), base = 8 + 20 * n, res = [];
    v.getUint32(4, true);
    for (let i = 0; i < n; i++) {
      const o0 = 8 + 20 * i;
      const xo = v.getInt32(o0, true), yo = v.getInt32(o0 + 4, true), w = v.getInt32(o0 + 8, true), h = v.getInt32(o0 + 12, true), o = v.getInt32(o0 + 16, true);
      res.push([xo, yo, w, h, pySlice(d, base + o, base + o + w * h)]);
    }
    return res;
  }
  function fnt(d) {
    const v = dv(d), n = at(d, 0) + 1, fonts = [];
    for (let i = 0; i < n; i++) fonts.push([v.getUint32(1 + 12 * i, true), v.getUint32(5 + 12 * i, true), v.getUint32(9 + 12 * i, true)]);
    let p = 1 + 12 * n, tot = 0;
    for (const f of fonts) tot += f[2];
    const base = p + 8 * tot + 4, res = [];
    for (const [h, first, cnt] of fonts) {
      const glyphs = [];
      for (let i = 0; i < cnt; i++) {
        const w = v.getUint32(p, true), o = v.getUint32(p + 4, true); p += 8;
        const bpr = Math.floor((w + 1) / 2), pix = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) {
          const rs = base + o + y * bpr, rl = Math.max(0, Math.min(d.length, rs + bpr) - Math.max(0, Math.min(d.length, rs)));
          for (let x = 0; x < w; x++) {
            const xi = x >> 1;
            if (xi < rl) { const b = d[rs + xi]; pix[y * w + x] = (x & 1) === 0 ? (b >> 4) : (b & 15); }
          }
        }
        glyphs.push([w, pix]);
      }
      res.push([h, first, glyphs]);
    }
    return res;
  }
  function pkc(d, w, h, pal) {
    const rgba = new Uint8Array(w * h * 4), v = dv(d), N = w * h;
    let p = 0, i = 0;
    while (i + 4 <= d.length) {
      const val = v.getInt32(i, true); i += 4;
      if (val < 0) p += -val;
      else {
        const e = Math.min(d.length, i + val);
        for (let k = i; k < e; k++) {
          if (p < N) {
            const b = d[k];
            if (b * 3 + 2 >= pal.length) throw err('index out of range');
            rgba[p * 4] = pal[b * 3]; rgba[p * 4 + 1] = pal[b * 3 + 1]; rgba[p * 4 + 2] = pal[b * 3 + 2]; rgba[p * 4 + 3] = 255;
          }
          p++;
        }
        i += val;
      }
    }
    return rgba;
  }

  // ------------------------------------------------------------ 3D
  function mlb(d) {
    const v = dv(d), ents = []; let i = 0;
    for (;;) {
      const t = v.getUint32(i, true), p = v.getUint32(i + 4, true), w = v.getUint32(i + 8, true), h = v.getUint32(i + 12, true); i += 16;
      if (t === 0 && p === 0) break;
      if (p === 0) { ents.push({ t: t, w: 0, h: 0, c: 0, frames: [], seq: [] }); continue; }
      const n = v.getUint32(p, true), c = v.getUint32(p + 4, true);
      const fr = unpackSlice(d, p + 8, n, 4, rU32);
      const uniq = [];
      for (const f of fr) if (uniq.indexOf(f) < 0) uniq.push(f);
      const frames = uniq.map(o => {
        const rows = []; let tot = 0;
        for (let y = 0; y < h; y++) { const r = pySlice(d, o + y * 256, o + y * 256 + w); rows.push(r); tot += r.length; }
        return concatBytes(rows, tot);
      });
      ents.push({ t: t, w: w, h: h, c: c, n: n, seq: fr.map(f => uniq.indexOf(f)), frames: frames });
    }
    return ents;
  }

  function obj3d(d, o) {
    const v = dv(d);
    const r = v.getInt32(o, true), tr = v.getInt32(o + 12, true), nv = v.getInt32(o + 16, true), nf = v.getInt32(o + 20, true);
    const fl = v.getInt32(o + 24, true), vp = v.getInt32(o + 28, true), m1 = v.getInt32(o + 32, true), uvp = v.getInt32(o + 36, true);
    if (!(0 < nv && nv < 20000 && 0 <= nf && nf < 20000 && o < vp && vp < d.length && o < uvp && uvp <= d.length)) return null;
    if (o + 0x68 > d.length) throw err('unpack requires a buffer of 64 bytes');
    const name = latin1(cstr(pySlice(d, o + 0x68, o + 0x78)));
    if (vp + nv * 6 > d.length || uvp + nv * 6 > d.length) return null;
    const vv = new Array(nv * 3);
    for (let i = 0; i < nv * 3; i++) vv[i] = v.getInt16(vp + 2 * i, true);
    const uv = new Array(nv * 2);
    for (let i = 0; i < nv; i++) { uv[2 * i] = v.getUint16(uvp + 6 * i, true); uv[2 * i + 1] = v.getUint16(uvp + 6 * i + 2, true); }
    const faces = [];
    for (let i = 0; i < nf; i++) {
      const fo = o + 0x78 + i * 0x24;
      const col = v.getUint16(fo + 2, true), tex = v.getUint16(fo + 4, true), n = v.getUint16(fo + 6, true);
      const idx = [];
      for (let k = 0; k < 5; k++) idx.push(v.getUint16(fo + 8 + 2 * k, true));
      if (n !== 3 && n !== 4) return null;
      for (let k = 0; k < n; k++) if (idx[k] % 6 || Math.floor(idx[k] / 6) >= nv) return null;
      const f = [tex >> 4, col, tex & 15];
      for (let k = 0; k < n; k++) f.push(Math.floor(idx[k] / 6));
      faces.push(f);
    }
    return { name: name, r: r, flags: fl, tr: tr, nrm: m1, v: vv, uv: uv, f: faces };
  }

  function model3dx(d) {
    const v = dv(d), cnt = v.getUint32(0x14, true), objs = [];
    const bases = [0x18, 0x11c, 0x220];
    for (let lod = 0; lod < 3; lod++) {
      const offs = unpackSlice(d, bases[lod], cnt, 4, rU32);
      for (let k = 0; k < offs.length; k++) {
        const o = offs[k];
        if (o < 0x330 || o + 0x78 > d.length) continue;
        const ob = obj3d(d, o);
        if (ob === null) continue;
        const t = unpackSlice(d, ob.tr, 7, 4, rI32), trp = ob.tr;
        const res = { name: ob.name, r: ob.r, flags: ob.flags, v: ob.v, uv: ob.uv, f: ob.f, lod: lod, part: k, frames: t[0] };
        if (t[4] || t[5] || t[6]) res.pos = [t[4], t[5], t[6]];
        if (v.getInt32(0x10, true) > 0 && t[0] > 1) {
          const p = trp + 0x1c, anim = [];
          for (let f = 0; f < t[0]; f++) {
            if (!(p + 48 * f + 24 <= d.length)) break;     // monotone: every later frame fails too
            anim.push(unpackSlice(d, p + 48 * f, 12, 2, (vw, x) => vw.getInt16(x, true)));
          }
          res.anim = anim;
        }
        if (ob.flags & 0x2000) {
          const nc = unpackSlice(d, ob.nrm, 1, 4, rU32)[0];
          if (nc === Math.floor(ob.v.length / 3)) res.n = unpackSlice(d, ob.nrm + 4, 3 * nc, 4, rF32).map(x => pyRound(x, 3));
        }
        objs.push(res);
      }
    }
    return objs;
  }

  function unr(d) {
    const v = dv(d), size = v.getUint32(0, true), n = v.getUint32(4, true);
    const offs = unpackSlice(d, 8, n, 4, rU32), base = 8 + 4 * n;
    return offs.map((o, i) => model3dx(pySlice(d, base + o, base + (i + 1 < n ? offs[i + 1] : size))));
  }

  function mmp(d) {
    const v = dv(d), recs = [];
    const A = unpackSlice(d, 0, 256, 4, rU32);
    for (const a of A) {
      if (a === 0xffffffff) continue;
      const B = unpackSlice(d, a, 256, 4, rU32);
      for (const b of B) {
        if (b === 0xffffffff) continue;
        const hd = unpackSlice(d, b, 7, 4, rU32);
        for (const [ptr, cnt] of [[hd[0], hd[5]], [hd[1], hd[6]]]) {
          for (let k = 0; k < cnt; k++) {
            const q = ptr + k * 64;
            if (q + 28 > d.length) throw err('unpack requires a buffer of 28 bytes');
            recs.push([v.getInt32(q, true), v.getInt32(q + 4, true), v.getInt32(q + 8, true), v.getInt32(q + 12, true), v.getInt32(q + 16, true), v.getInt32(q + 24, true)]);
          }
        }
      }
    }
    return recs;
  }

  function spl(d) {
    const v = dv(d), res = []; let p = 0;
    while (p + 8 <= d.length) {
      const n = v.getUint32(p, true), fl = v.getUint32(p + 4, true); p += 8;
      if (n === 0 || p + n * 56 > d.length) break;
      const kn = [];
      for (let i = 0; i < n; i++) {
        const k = new Array(11);
        for (let j = 0; j < 11; j++) k[j] = v.getInt32(p + 4 * j, true);
        kn.push(k); p += 56;
      }
      res.push({ flag: fl, knots: kn });
    }
    return res;
  }

  function mmpNodes(d) {
    const v = dv(d), centre = [], edge = [], box = [];
    const A = unpackSlice(d, 0, 256, 4, rU32);
    for (let ci = 0; ci < 256; ci++) {
      const a = A[ci];
      if (a === 0xffffffff) continue;
      const B = unpackSlice(d, a, 256, 4, rU32);
      for (let cj = 0; cj < 256; cj++) {
        const b = B[cj];
        if (b === 0xffffffff) continue;
        const h = unpackSlice(d, b, 10, 4, rU32);
        for (let k = 0; k < h[7]; k++) {
          const q = h[2] + 12 * k;
          if (q + 12 > d.length) throw err('unpack requires a buffer of 12 bytes');
          centre.push([pyRound(v.getFloat32(q, true), 3), v.getInt32(q + 4, true), v.getInt32(q + 8, true)]);
        }
        for (let k = 0; k < h[8]; k++) edge.push(unpackSlice(d, h[3] + 28 * k + 12, 4, 4, rI32));
        if (h[9]) { const t = unpackSlice(d, h[4], 6, 4, rI32); box.push([cj, ci, t[0], t[2], t[3], t[5]]); }
      }
    }
    return { centre: centre, edge: edge, box: box };
  }

  function mrk(d) {
    const v = dv(d), n = v.getUint32(0, true), res = [];
    for (let i = 0; i < n; i++) {
      const o = 4 + i * 32;
      if (o + 32 > d.length) break;
      res.push([v.getInt32(o, true), v.getInt32(o + 4, true), pyRound(v.getFloat32(o + 8, true), 4), pyRound(v.getFloat32(o + 12, true), 4),
        v.getInt32(o + 16, true), v.getInt32(o + 20, true), v.getInt32(o + 24, true), v.getInt32(o + 28, true)]);
    }
    return res;
  }

  // ------------------------------------------------------------ text tables
  const reTyped = /^[sfdx][\-0-9.A-Za-z_]/;
  function dtr(text) {
    const secs = []; let cur = null;
    for (const line of text.replace(/\r/g, '').split('\n')) {
      const s = strip(line);
      if (!s) continue;
      if (s.startsWith('*')) {
        if (cur !== null) cur.rows.push({ c: strip(s.slice(1)) });
        continue;
      }
      if (s === 'END_LIST') { cur = null; continue; }
      const star = s.indexOf('*');
      const toks = wsplit(star < 0 ? s : s.slice(0, star));
      const note = star >= 0 ? strip(s.slice(star + 1)) : '';
      if (cur === null || (toks.length === 1 && !reTyped.test(toks[0])) || (toks.length === 1 && isupper(toks[0]))) {
        cur = { name: toks[0], rows: [] }; secs.push(cur); continue;
      }
      const row = { v: toks.map(t => 'sfdx'.includes(t[0]) ? t.slice(1) : t), t: toks.map(t => 'sfdx'.includes(t[0]) ? t[0] : '?').join('') };
      if (note) row.n = note;
      cur.rows.push(row);
    }
    return secs;
  }

  // ------------------------------------------------------------ music
  function hmp(d) {
    const v = dv(d), ntr = unpackSlice(d, 0x30, 1, 4, rU32)[0];
    let ok = true, tracks = [];
    for (const start of [0x308, 0x388]) {
      let p = start; ok = true; tracks = [];
      for (let t = 0; t < ntr; t++) {
        if (p + 12 > d.length) { ok = false; break; }
        const num = v.getUint32(p, true), ln = v.getUint32(p + 4, true);
        if (num !== t || ln < 12 || p + ln > d.length) { ok = false; break; }
        tracks.push(d.subarray(p + 12, p + ln)); p += ln;
      }
      if (ok) break;
    }
    if (!ok) throw err('HMP track chain not found');
    const out = [];
    for (const td of tracks) {
      const ev = []; let i = 0, tk = 0;
      while (i < td.length) {
        let delta = 0, sh = 0;
        for (;;) { const b = at(td, i); i++; delta += (b & 0x7f) * Math.pow(2, sh); sh += 7; if (b & 0x80) break; }
        tk += delta; const st = at(td, i); i++;
        if (st === 0xff) {
          const mt = at(td, i), ln = at(td, i + 1), data = pySlice(td, i + 2, i + 2 + ln); i += 2 + ln;
          const e = new Uint8Array(3 + data.length); e[0] = 0xff; e[1] = mt; e[2] = ln; e.set(data, 3);
          ev.push([tk, e]);
          if (mt === 0x2f) break;
        } else if (st >= 0xf0) break;
        else {
          const n = ((st & 0xf0) === 0xc0 || (st & 0xf0) === 0xd0) ? 1 : 2;
          const data = pySlice(td, i, i + n), e = new Uint8Array(1 + data.length); e[0] = st; e.set(data, 1);
          ev.push([tk, e]); i += n;
        }
      }
      out.push(ev);
    }
    return out;
  }
  function vlqPush(arr, n) {
    const b = [n % 128]; n = Math.floor(n / 128);
    while (n) { b.push((n % 128) | 0x80); n = Math.floor(n / 128); }
    for (let k = b.length - 1; k >= 0; k--) arr.push(b[k]);
  }
  function hmpToMid(tracks) {
    const parts = [];
    const hdr = new Uint8Array(14), hv = dv(hdr);
    hdr.set(ascii('MThd')); hv.setUint32(4, 6); hv.setUint16(8, 1); hv.setUint16(10, tracks.length + 1); hv.setUint16(12, 192);
    parts.push(hdr);
    const t0 = new Uint8Array([0x00, 0xff, 0x51, 0x03, 0x18, 0x6a, 0x00, 0x00, 0xff, 0x2f, 0x00]);
    parts.push(ascii('MTrk'), be32(t0.length), t0);
    for (const ev of tracks) {
      const body = []; let last = 0, ended = false;
      for (const [tk, e] of ev) {
        if (e[0] === 0xff && e[1] === 0x51) continue;
        vlqPush(body, tk - last); for (let k = 0; k < e.length; k++) body.push(e[k]); last = tk;
        if (e[0] === 0xff && e[1] === 0x2f) ended = true;
      }
      if (!ended) body.push(0x00, 0xff, 0x2f, 0x00);
      parts.push(ascii('MTrk'), be32(body.length), Uint8Array.from(body));
    }
    return concatBytes(parts);
  }
  function hmpNotes(tracks) {
    const notes = []; let end = 0;
    for (const ev of tracks) {
      const on = new Map(), prog = new Map();
      for (const [tk, e] of ev) {
        const st = e[0] & 0xf0, ch = e[0] & 15;
        if (st === 0xc0) prog.set(ch, at(e, 1));
        else if (st === 0x90 && at(e, 2) > 0) {
          const key = ch * 256 + at(e, 1);
          if (!on.has(key)) on.set(key, []);
          on.get(key).push([tk, e[2], prog.has(ch) ? prog.get(ch) : 0]);
        } else if (st === 0x80 || (st === 0x90 && at(e, 2) === 0)) {
          const q = on.get(ch * 256 + at(e, 1));
          if (q && q.length) {
            const [t0, vel, pg] = q.shift();
            notes.push([pyRound(t0 / 120, 3), pyRound(Math.max(tk - t0, 6) / 120, 3), ch, e[1], vel, pg]);
          }
        }
        end = Math.max(end, tk);
      }
    }
    notes.sort((a, b) => { for (let i = 0; i < 6; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; });
    return [notes, pyRound(end / 120, 2)];
  }

  // ------------------------------------------------------------ misc formats
  function bnk(b) {
    const v = dv(b), total = v.getUint16(10, true), noff = v.getUint32(12, true), doff = v.getUint32(16, true), out = [];
    v.getUint16(8, true);
    for (let i = 0; i < total + 1; i++) {
      const o = noff + 12 * i;
      if (o + 12 > doff) break;
      const idx = v.getUint16(o, true), key = v.getUint8(o + 2), d = doff + 30 * idx;
      out.push({ n: i, key: key, name: cp437(cstr(pySlice(b, o + 3, o + 12))), data: Array.from(pySlice(b, d, d + 30)) });
    }
    return out;
  }
  function choiceDat(b) {
    const v = dv(b), i = o => v.getInt32(o, true), z = o => cp437(cstr(pySlice(b, o, o + 4)));
    const ints = (o, n) => { const r = []; for (let k = 0; k < n; k++) r.push(v.getInt32(o + 4 * k, true)); return r; };
    const tabs = [];
    for (const [base, kind] of [[0x6c, 'A'], [0x24c, 'B']]) {
      for (let t = 0; t < 6; t++) {
        const o = base + 80 * t, times = [], names = [];
        for (let k = 0; k < 5; k++) times.push(v.getFloat32(o + 4 * k, true));
        for (let k = 0; k < 5; k++) names.push(z(o + 20 + 4 * k));
        tabs.push({ kind: kind, track: t, times: times, names: names, ints: ints(o + 40, 10) });
      }
    }
    return { car: i(0), track: i(4), name: z(8), stage: i(0x18), resume: i(0x1c), points: i(0x20), pos: ints(0x3c, 6),
      bullet: i(0x42c), tracks: i(0x454), maxdiff: i(0x45c), records: tabs };
  }
  function controlsCfg(b) {
    const acts = ['throttle', 'brake', 'steer left', 'steer right', 'gear up', 'gear down'], dev = { 0: 'joystick', 1: 'keyboard', 2: 'joypad' };
    const vw = dv(b), V = unpackSlice(b, 0, 326, 4, rU32);
    const np = Math.floor((b.length - 1288) / 4), ports = unpackSlice(b, 1288, np, 4, rU32);
    const bind = [];
    for (let i = 0; i < 6; i++) bind.push({ action: acts[i], used: V[7 * i], axis: V[7 * i + 1], device: (V[7 * i + 2] in dev) ? dev[V[7 * i + 2]] : V[7 * i + 2],
      stick: V[7 * i + 3], index: V[7 * i + 4], sign: V[7 * i + 5] | 0, code: V[7 * i + 6] });
    const cal = [];
    for (let a = 0; a < 4; a++) for (let j = 0; j < 10; j++) {
      const o = 168 + 28 * (10 * a + j);
      const u = vw.getUint32(o, true), c = vw.getUint32(o + 4, true), x = vw.getUint32(o + 8, true), div = vw.getUint32(o + 12, true), port = vw.getUint32(o + 16, true);
      const f0 = vw.getFloat32(o + 20, true), f1 = vw.getFloat32(o + 24, true);
      if (port) cal.push({ axis: a, stick: j, present: u, center: c, raw: x, divisor: div, port: port, scalePos: pyRound(f0, 3), scaleNeg: pyRound(f1, 3) });
    }
    return { bindings: bind, calibration: cal, ports: ports.slice(0, 10) };
  }
  function setupCfg(b) {
    const v = dv(b), i = o => v.getUint32(o, true), hex = n => (n < 0 ? '-0x' + (-n).toString(16) : '0x' + n.toString(16));
    return [['0x00', 'digital sound driver id (0 = off)', hex(i(0))], ['0x04', 'index of that card in the setup menu', i(4)], ['0x08', 'sound port', hex(i(8))], ['0x0C', 'sound IRQ', i(12)], ['0x10', 'sound DMA', i(16)],
      ['0x18', 'music (MIDI) driver id (0 = off)', hex(i(0x18))], ['0x1C', 'music card menu index', i(0x1c)], ['0x20', 'music port', hex(i(0x20))],
      ['0x30', 'serial link port setting (unused by the game)', i(0x30)], ['0x34', 'serial link baud setting (unused by the game)', i(0x34)], ['0x38', 'modem port setting (unused by the game)', i(0x38)], ['0x3C', 'modem baud setting (unused by the game)', i(0x3c)],
      ['0x40', 'modem type (index into SETUP.EXE list; 9 = GENERIC; unused by the game)', i(0x40)], ['0x44', 'modem init string (unused by the game)', cp437(cstr(pySlice(b, 0x44, 0x84)))],
      ['0x84', 'network driver found (shown as NETWORK: FOUND / NOT FOUND); unused by the game', i(0x84)], ['0x88', 'network socket (unused by the game)', i(0x88)], ['0x8C', 'input devices used: 1 keyboard, 2 joystick, 4 joypad', i(0x8c)]];
  }
  function wav(pcm, rate) {
    rate = rate || 11025;
    const out = new Uint8Array(44 + pcm.length), v = dv(out);
    out.set(ascii('RIFF'), 0); v.setUint32(4, 36 + pcm.length, true); out.set(ascii('WAVEfmt '), 8);
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate, true);
    v.setUint16(32, 1, true); v.setUint16(34, 8, true); out.set(ascii('data'), 36); v.setUint32(40, pcm.length, true);
    out.set(pcm, 44);
    return out;
  }
  function pad2(i) { return i < 10 && i >= 0 ? '0' + i : String(i); }

  // ------------------------------------------------------------ file listing (os.walk order)
  // Files of a directory sorted by code point, then its subdirectories depth first. os.walk visits
  // subdirectories in raw directory-listing order, which a path list cannot know: we take the
  // order in which each directory first appears in src.files.
  function walkOrder(files) {
    const mk = () => ({ files: [], dirs: new Map() }), root = mk();
    for (const f of files) {
      const parts = f.path.split('/').filter(x => x !== '');
      let node = root;
      for (let k = 0; k < parts.length - 1; k++) {
        if (!node.dirs.has(parts[k])) node.dirs.set(parts[k], mk());
        node = node.dirs.get(parts[k]);
      }
      node.files.push({ name: parts[parts.length - 1], f: f, path: parts.join('/') });
    }
    const out = [];
    (function rec(node) {
      const byName = node.files.slice().sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      for (const x of byName) if (!x.name.startsWith('.')) out.push(x);
      for (const sub of node.dirs.values()) rec(sub);
    })(root);
    return out;
  }

  // ------------------------------------------------------------ main
  async function run(src, opts) {
    opts = opts || {};
    const progress = typeof opts.progress === 'function' ? opts.progress : () => {};
    const MAN = { images: [], fonts: [], sounds: [], music: [], cd: [], tables: [], texts: [], models: [], tracks: [], texsets: [], files: [], notes: [], ai: [] };
    const DATA = {}, ASSETS = {};
    const putJs = (key, obj) => { DATA[key] = obj; };

    const lower = new Map();
    for (const f of src.files) lower.set(f.path.replace(/^\/+/, '').toLowerCase(), f);
    const cache = new Map();
    const find = rel => lower.get(rel.toLowerCase());
    async function read(rel) {
      const f = find(rel);
      if (!f) throw err('No such file or directory: ' + rel);
      const k = f.path;
      if (!cache.has(k)) cache.set(k, u8(await src.read(f.path)));
      return cache.get(k);
    }
    const arcs = new Map();
    async function A(...p) {
      const rel = ['SCREAMER'].concat(p).join('/'), k = rel.toLowerCase();
      if (!arcs.has(k)) arcs.set(k, new Arc(await read(rel)));
      return arcs.get(k);
    }
    let steps = 0; const TOTAL = 21;
    async function step(text) { progress(text, Math.min(1, steps++ / TOTAL)); await tick(); }

    // ---- inventory of every file / archive entry
    await step('Listing files');
    for (const x of walkOrder(src.files)) {
      const size = x.f.size, ent = { path: x.path, size: size };
      const isDat = x.name.toUpperCase().endsWith('.DAT');
      if (size < 300 * 1024 * 1024 && (isDat || size <= 4096)) {
        let d;
        if (isDat) d = await read(x.path);
        else d = u8(await src.read(x.f.path));
        const ents = isDat ? arcDir(d) : null;
        if (ents && ents.length) ent.entries = ents.map(e => [e.name, e.usize, e.csize, e.type]);
        else if (size <= 4096) ent.b64 = b64(d);
      }
      MAN.files.push(ent);
    }

    // ---- text tables
    await step('Text tables');
    const gen = await A('DATA', 'GEN.DAT'), loc = await A('DATA', 'LOCAL.DAT');
    function addText(a, arcname, n, kind) {
      const t = cp437(a.get(n)), e = { arc: arcname, name: n, text: t };
      if (kind === 'dtr') e.sections = dtr(t);
      MAN[kind === 'dtr' ? 'tables' : 'texts'].push(e); return e;
    }
    for (const n of gen.names()) addText(gen, 'GEN.DAT', n, 'dtr');
    for (const n of loc.names()) addText(loc, 'LOCAL.DAT', n, 'txt');
    const cars = [], lines = cp437(gen.get('CARS.DTR')).replace(/\r/g, '').split('\n').map(strip);
    const reCar = new RegExp('^\\*[' + WSC + ']*([0-9]+):([\\s\\S]*)$');
    let i = 0;
    while (i < lines.length && lines[i] !== 'END_LIST') {
      const m = reCar.exec(lines[i]);
      if (m) {
        let vals = [], j = i + 1;
        while (vals.length < 14 && j < lines.length) {
          if (lines[j] && !lines[j].startsWith('*')) vals = vals.concat(wsplit(lines[j]));
          j++;
        }
        cars.push({ id: parseInt(m[1], 10), comment: strip(m[2]), vals: vals.map(x => x.slice(1)) }); i = j;
      } else i++;
    }
    const cdl = cp437(loc.get('CARDAT.TXT')).replace(/\r/g, '').split('\n').filter(l => strip(l) && !l.startsWith('*')).map(strip);
    cars.forEach((c, k) => { if (k * 6 + 5 < cdl.length) c.menu = cdl.slice(k * 6, k * 6 + 6); });
    MAN.cars = { cols: ['model', 'animation', 'maxspd', 'maxrpm', 'grip', 'accel', 'shiftmode', 'n_shifts', 'sh_rap0', 'sh_rap1', 'sh_rap2', 'sh_rap3', 'sh_rap4', 'sh_rap5'], rows: cars };
    let tnames = cp437(loc.get('TRACKDAT.TXT')).replace(/\r/g, '').split('\n').map(strip).filter(l => l);
    tnames = tnames.filter((_, k) => k % 4 === 0);
    const tn = k => { if (k < 0) k += tnames.length; if (k < 0 || k >= tnames.length) throw err('list index out of range'); return tnames[k]; };

    // ---- 2D graphics
    await step('Screens');
    const graf = await A('GFX', 'GRAF.DAT'), gamea = await A('GFX', 'GAME.DAT'), setup = await A('CONFIG', 'SETUP.DAT'), map1 = await A('GFX', 'MAP1H.DAT');
    function addImage(group, arcname, name, w, h, rel, kw) {
      const e = { group: group, arc: arcname, name: name, w: w, h: h, src: rel };
      if (kw) for (const k in kw) e[k] = kw[k];
      MAN.images.push(e);
    }
    function doPcxArchive(a, arcname, group) {
      for (const n of a.names('.PCX')) {
        const [w, h, pix, p] = pcx(a.get(n)), rel = 'img/' + arcname + '/' + n.slice(0, -4) + '.png';
        ASSETS[rel] = { kind: 'indexed', w: w, h: h, pix: pix, pal: p, trans: null };
        addImage(group, arcname, n, w, h, rel);
      }
    }
    function doSpr(a, arcname, n, pal, palname, group) {
      group = group || 'Sprites';
      spr(a.get(n)).forEach(([xo, yo, w, h, pix], i) => {
        if (w <= 0 || h <= 0) return;
        const rel = 'img/' + arcname + '/' + n.replaceAll('.', '_') + '_' + pad2(i) + '.png';
        let px = pix;
        if (px.length !== w * h) { px = new Uint8Array(w * h); px.set(pix.subarray(0, w * h)); } else px = px.slice();
        ASSETS[rel] = { kind: 'indexed', w: w, h: h, pix: px, pal: pal, trans: 0 };
        addImage(group, arcname, n + ' #' + i, w, h, rel, { sheet: n, pal: palname, off: [xo, yo] });
      });
    }
    const HUDF = [];
    function doFnt(a, arcname, n) {
      const gray = new Uint8Array(768);
      for (let k = 0; k < 16; k++) gray[3 * k] = gray[3 * k + 1] = gray[3 * k + 2] = k * 17;
      fnt(a.get(n)).forEach(([h, first, glyphs], fi) => {
        if (!glyphs.length) throw err('max() arg is an empty sequence');
        let cw = 0;
        for (const g of glyphs) if (g[0] > cw) cw = g[0];
        const cols = 16; cw += 2;
        const rows = Math.floor((glyphs.length + cols - 1) / cols), W = cols * cw, H = rows * (h + 2), sheet = new Uint8Array(W * H);
        glyphs.forEach(([w, pix], gi) => {
          const x0 = (gi % cols) * cw + 1, y0 = Math.floor(gi / cols) * (h + 2) + 1;
          for (let y = 0; y < h; y++) sheet.set(pix.subarray(y * w, (y + 1) * w), (y0 + y) * W + x0);
        });
        const rel = 'img/' + arcname + '/' + n.replaceAll('.', '_') + '_font' + fi + '.png';
        const asset = { kind: 'indexed', w: W, h: H, pix: sheet, pal: gray, trans: null };
        ASSETS[rel] = asset;
        let chars = '';
        for (let k = 0; k < glyphs.length; k++) if (first + k >= 32 && first + k < 127) chars += String.fromCharCode(first + k);
        MAN.fonts.push({ arc: arcname, name: n + ' font ' + fi, src: rel, w: W, h: H, height: h, first: first, count: glyphs.length, widths: glyphs.map(g => g[0]), chars: chars });
        if (n === 'GAMEH.FNT')
          HUDF.push({ png: 'data:image/png;base64,' + b64(encodePng(asset)), w: W, h: H, height: h, first: first, widths: glyphs.map(g => g[0]) });
      });
      if (n === 'GAMEH.FNT') putJs('hud', { fonts: HUDF.slice() });
    }
    doPcxArchive(graf, 'GRAF.DAT', 'Screens'); doPcxArchive(setup, 'SETUP.DAT', 'Setup screens');
    const gpal = pal8(map1.get('MAP1.COL'));
    const menupal = pcx(graf.get('MENU1H.PCX'))[3], setuppal = pcx(setup.get('MAIN.PCX'))[3];
    await step('Sprites');
    for (const n of graf.names('.SPR')) { const lg = n.startsWith('LOGO'); doSpr(graf, 'GRAF.DAT', n, lg ? gpal : menupal, lg ? 'MAP1.COL' : 'MENU1H.PCX'); }
    for (const n of gamea.names('.SPR')) doSpr(gamea, 'GAME.DAT', n, gpal, 'MAP1.COL');
    for (const n of setup.names('.SPR')) doSpr(setup, 'SETUP.DAT', n, setuppal, 'MAIN.PCX');
    await step('Fonts');
    for (const [a, an] of [[graf, 'GRAF.DAT'], [gamea, 'GAME.DAT'], [setup, 'SETUP.DAT']]) for (const n of a.names('.FNT')) doFnt(a, an, n);
    await step('Overlays');
    for (const n of gamea.names('.PKC')) {
      const hi = n.slice(0, -4).endsWith('H'), w = hi ? 640 : 320, h = hi ? 400 : 200;
      const rel = 'img/GAME.DAT/' + n.slice(0, -4) + '.png';
      ASSETS[rel] = { kind: 'rgba', w: w, h: h, rgba: pkc(gamea.get(n), w, h, gpal) };
      addImage('Cockpits & overlays', 'GAME.DAT', n, w, h, rel, { pal: 'MAP1.COL' });
    }

    // ---- sounds
    await step('Sounds');
    const snd = await A('DATA', 'SOUND.DAT');
    for (const n of snd.names('.RAW')) {
      const d = snd.get(n), rel = 'snd/' + n.slice(0, -4) + '.wav';
      ASSETS[rel] = { kind: 'bytes', type: 'audio/wav', bytes: wav(d) };
      MAN.sounds.push({ name: n, src: rel, bytes: d.length, arc: 'SOUND.DAT' });
    }
    {
      const d = setup.get('FX_TEST.RAW');
      ASSETS['snd/_FX_TEST.wav'] = { kind: 'bytes', type: 'audio/wav', bytes: wav(d) };
      MAN.sounds.push({ name: 'FX_TEST.RAW', src: 'snd/_FX_TEST.wav', bytes: d.length, arc: 'SETUP.DAT' });
    }

    // ---- music
    await step('Music');
    const mus = await A('DATA', 'MUSIC.DAT');
    for (const [a, an] of [[mus, 'MUSIC.DAT'], [setup, 'SETUP.DAT']]) {
      for (const n of a.names('.HMP')) {
        try {
          const tr = hmp(a.get(n)), [notes, dur] = hmpNotes(tr), base = n.slice(0, -4), rel = 'music/' + base + '.mid';
          ASSETS[rel] = { kind: 'bytes', type: 'audio/midi', bytes: hmpToMid(tr) };
          const key = 'hmp:' + base;
          putJs(key, { notes: notes, dur: dur });
          MAN.music.push({ name: n, arc: an, mid: rel, src: 'data/hmp_' + base + '.js', key: key, dur: dur, notes: notes.length, tracks: tr.length });
        } catch (e) { MAN.notes.push('HMP ' + n + ': ' + (e && e.message)); }
      }
    }
    MAN.bnk = mus.names('.BNK').map(n => ({ name: n, inst: bnk(mus.get(n)) }));
    if (find('SCREAMER/CONFIG/CHOICE.DAT')) {
      const cb = await read('SCREAMER/CONFIG/CHOICE.DAT');
      if (cb.length === 0x460) MAN.choice = choiceDat(cb);
    }
    MAN.cfg = {};
    for (const n of ['CONTROLS', 'DEFCTRL']) {
      const q = 'SCREAMER/CONFIG/' + n + '.CFG', f = find(q);
      if (f && f.size === 1328) MAN.cfg[n] = controlsCfg(await read(q));
    }
    {
      const q = 'SCREAMER/CONFIG/SETUP.CFG', f = find(q);
      if (f && f.size === 144) MAN.cfg.SETUP = setupCfg(await read(q));
    }

    // ---- 3D
    function texEntry(e) {
      const o = { t: e.t, w: e.w, h: e.h, c: e.c, f: e.frames.map(b64) };
      if (e.frames.length > 1) o.q = e.seq;
      return o;
    }
    function texset(a, mlbname, colname, key) {
      const ents = mlb(a.get(mlbname)), pal = pal8(a.get(colname));
      putJs('tex:' + key, { pal: b64(pal), tex: ents.map(texEntry) });
      MAN.texsets.push({ key: key, name: mlbname + ' (' + key + ')', count: ents.length, src: 'data/tex_' + key + '.js' });
      return ents;
    }
    function texdiff(a, mlbname, key, hi) {
      const lo = mlb(a.get(mlbname)), diff = {};
      let cnt = 0;
      lo.forEach((e, k) => {
        const h = k < hi.length ? hi[k] : null;
        let same = h !== null && e.w === h.w && e.h === h.h && e.frames.length === h.frames.length && e.seq.length === h.seq.length;
        if (same) for (let q = 0; q < e.frames.length && same; q++) same = bytesEqual(e.frames[q], h.frames[q]);
        if (same) for (let q = 0; q < e.seq.length && same; q++) same = e.seq[q] === h.seq[q];
        if (!same) { diff[k] = texEntry(e); cnt++; }
      });
      putJs('texL:' + key, diff);
      return cnt;
    }
    function exportModels(a, names) {
      const res = {};
      for (const n of names) {
        try { res[n.slice(0, -4)] = model3dx(a.get(n)); }
        catch (e) { MAN.notes.push('3DX ' + n + ': ' + (e && e.message)); }
      }
      return res;
    }
    await step('Menu models');
    const menu = await A('GFX', 'MENU.DAT'); texset(menu, 'MENU.MLB', 'MENU.COL', 'MENU');
    putJs('models:MENU', exportModels(menu, menu.names('.3DX')));
    MAN.models.push({ key: 'MENU', name: 'MENU.DAT (menu cars, track previews)', tex: 'MENU', src: 'data/models_MENU.js', names: menu.names('.3DX').map(n => n.slice(0, -4)) });
    for (let t = 1; t <= 6; t++) {
      const key = 'MAP' + t;
      await step('Track ' + t + ': models and textures');
      const ah = await A('GFX', key + 'H.DAT'), al = await A('GFX', key + 'L.DAT');
      const lowdiff = texdiff(al, key + '.MLB', key, texset(ah, key + '.MLB', key + '.COL', key));
      putJs('models:' + key, exportModels(ah, ah.names('.3DX')));
      MAN.models.push({ key: key, name: key + 'H.DAT (' + tn(t - 1) + ')', tex: key, src: 'data/models_' + key + '.js', names: ah.names('.3DX').map(n => n.slice(0, -4)) });
      {
        const [w, h, pix, p] = pcx(ah.get(key + '.BCK')), rel = 'img/' + key + 'H.DAT/' + key + '_BCK.png';
        ASSETS[rel] = { kind: 'indexed', w: w, h: h, pix: pix, pal: p, trans: null };
        addImage('Track backgrounds', key + 'H.DAT', key + '.BCK', w, h, rel);
      }
      {
        const smg = ah.get(key + '.SMG'), rel = 'img/' + key + 'H.DAT/' + key + '_SMG.png', sh = Math.floor(smg.length / 256);
        ASSETS[rel] = { kind: 'indexed', w: 256, h: sh, pix: smg.slice(0, 256 * sh), pal: pal8(ah.get(key + '.COL')), trans: null };
        addImage('Palettes & shade tables', key + 'H.DAT', key + '.SMG', 256, sh, rel);
      }
      const tr = { name: tn(t - 1), key: key, bck: 'img/' + key + 'H.DAT/' + key + '_BCK.png', variants: {} };
      await step('Track ' + t + ': geometry');
      for (const [vn, a] of [['H', ah], ['L', al]]) {
        const secs = unr(a.get(key + '.UNR')), mm = a.get(key + '.MMP'), pl = mmp(mm), nodes = mmpNodes(mm);
        putJs('track:' + key + vn, { sections: secs, place: pl, centre: nodes.centre, edge: nodes.edge, box: nodes.box });
        let faces = 0;
        for (const s of secs) for (const o of s) faces += o.f.length;
        tr.variants[vn] = { src: 'data/track_' + key + vn + '.js', sections: secs.length, placed: pl.length, faces: faces };
        await tick();
      }
      tr.lowTexDiff = { src: 'data/tex_' + key + 'L.js', key: 'texL:' + key, slots: lowdiff };
      tr.data = {};
      for (const [suffix, label] of [['', 'normal'], ['I', 'mirrored']]) {
        const da = await A('DATA', key + suffix + '.DAT'), dd = { splines: {}, markers: {}, tables: [] };
        for (const n of da.names()) {
          if (n.endsWith('.SPL')) dd.splines[n.slice(key.length, -4)] = spl(da.get(n));
          else if (n.endsWith('.MRK')) dd.markers[n.slice(0, -4)] = mrk(da.get(n));
          else if (n.endsWith('.DTR')) { const tx = cp437(da.get(n)); dd.tables.push({ name: n, text: tx, sections: dtr(tx) }); }
        }
        putJs('trackdata:' + key + suffix, dd);
        tr.data[label] = { src: 'data/trackdata_' + key + suffix + '.js', key: 'trackdata:' + key + suffix,
          name: tnames.length >= 12 ? tn(t - 1 + (suffix ? 6 : 0)) : label };
      }
      for (const v of 'ABCDE') {
        try {
          const secs = {};
          for (const x of dtr(cp437((await A('DATA', key + '.DAT')).get(key + v + '.DTR')))) secs[x.name] = x;
          if (!Object.prototype.hasOwnProperty.call(secs, 'TRACK_DATA')) throw err("'TRACK_DATA'");
          if (!Object.prototype.hasOwnProperty.call(secs, 'OPPONENTS')) throw err("'OPPONENTS'");
          const td = secs.TRACK_DATA.rows.filter(r => 'v' in r).map(r => r.v);
          if (!td.length) throw err('list index out of range');
          MAN.ai.push({ track: tn(t - 1), file: key + v + '.DTR', mode: v, trackdata: td[0], opp: secs.OPPONENTS.rows.filter(r => 'v' in r).map(r => r.v) });
        } catch (e) { MAN.notes.push('AI table ' + key + v + ': ' + (e && e.message)); }
      }
      MAN.tracks.push(tr);
    }

    // ---- CD audio: handled by the caller (MAN.cd stays [])
    // CD_TRACKS (MENU.DTR): intro, menu, then one per race track
    const reCd = new RegExp('CD_TRACKS[' + WSC + ']+((?:d[0-9]+[' + WSC + ']+)+)');
    const m = reCd.exec(cp437(gen.get('MENU.DTR')));
    if (m) {
      const nums = wsplit(m[1]).map(x => parseInt(x.slice(1), 10)), use = ['intro', 'menu'].concat(tnames.slice(0, 6));
      MAN.musicUse = {};
      for (let k = 0; k < Math.min(nums.length, use.length); k++) {
        const s = String(nums[k]);
        if (!Object.prototype.hasOwnProperty.call(MAN.musicUse, s)) MAN.musicUse[s] = [];
        MAN.musicUse[s].push(use[k]);
      }
    }
    progress('Done', 1);
    return { manifest: MAN, data: DATA, assets: ASSETS };
  }

  globalThis.ScreamerExtract = { run: run, encodePng: encodePng };
})();
