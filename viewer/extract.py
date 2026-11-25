#!/usr/bin/env python3
"""Screamer (1995, Graffiti/Milestone) asset extractor.

Reads the original game files (never modifies them) and writes browser-friendly
assets + a manifest for index.html into ./assets.

    python3 extract.py [path/to/game] [--no-cd]

File formats were reverse engineered from the data; see README.md.
"""
import sys, os, struct, zlib, json, base64, hashlib, subprocess, shutil, re

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'assets')

# ---------------------------------------------------------------- containers
def lzw(data):
    """GIF-style LZW: LSB-first codes, 9..12 bits, 256=clear, 257=end."""
    out = bytearray(); pos = 0; nbits = 9
    table = [bytes([i]) for i in range(256)] + [b'', b'']
    prev = None; n = len(data) * 8
    while pos + nbits <= n:
        bi = pos >> 3
        code = (int.from_bytes(data[bi:bi+4], 'little') >> (pos & 7)) & ((1 << nbits) - 1)
        pos += nbits
        if code == 256: del table[258:]; nbits = 9; prev = None; continue
        if code == 257: break
        if prev is None: out += table[code]; prev = table[code]; continue
        if code < len(table): e = table[code]
        elif code == len(table): e = prev + prev[:1]
        else: raise ValueError('bad LZW code')
        out += e
        if len(table) < 4096:
            table.append(prev + e[:1])
            if len(table) >= (1 << nbits) and nbits < 12: nbits += 1
        prev = e
    return bytes(out)

def arc_dir(d):
    """Archive trailer: u32 dirsize at EOF; 32-byte entries: name[16]^0x3A, off, csize, usize, type."""
    if len(d) < 36: return None
    ds = struct.unpack('<I', d[-4:])[0]
    if ds == 0 or ds % 32 or ds + 4 > len(d): return None
    base = len(d) - 4 - ds; ents = []
    for i in range(ds // 32):
        e = d[base + i*32: base + i*32 + 32]
        name = bytes(b ^ 0x3A for b in e[:16]).split(b'\0')[0]
        if not name: break
        if not all(32 < c < 127 for c in name): return None
        off, cs, us, t = struct.unpack('<4I', e[16:])
        if off + cs > base: return None
        ents.append(dict(name=name.decode(), off=off, csize=cs, usize=us, type=t))
    return ents

class Arc:
    def __init__(self, path):
        self.path = path; self.d = open(path, 'rb').read(); self.ents = arc_dir(self.d) or []
        self.by = {e['name']: e for e in self.ents}
    def get(self, name):
        e = self.by[name]; raw = self.d[e['off']: e['off'] + e['csize']]
        if e['type'] == 0: return raw
        o = lzw(raw)
        if len(o) != e['usize']: raise ValueError('%s: size mismatch' % name)
        return o
    def names(self, ext=None):
        return [e['name'] for e in self.ents if ext is None or e['name'].endswith(ext)]

# ---------------------------------------------------------------- images
def _chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
def png_indexed(path, w, h, pix, pal, trans=None):
    raw = b''.join(b'\0' + bytes(pix[y*w:(y+1)*w]) for y in range(h))
    out = b'\x89PNG\r\n\x1a\n' + _chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 3, 0, 0, 0)) + _chunk(b'PLTE', bytes(pal[:768]))
    if trans is not None: out += _chunk(b'tRNS', bytes(0 if i == trans else 255 for i in range(256)))
    out += _chunk(b'IDAT', zlib.compress(raw, 9)) + _chunk(b'IEND', b'')
    open(path, 'wb').write(out)
def png_rgba(path, w, h, rgba):
    raw = b''.join(b'\0' + bytes(rgba[y*w*4:(y+1)*w*4]) for y in range(h))
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + _chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) +
                           _chunk(b'IDAT', zlib.compress(raw, 9)) + _chunk(b'IEND', b''))
def pal8(c): return bytes(min(255, v*4 + (v >> 4)) for v in c[:768])   # 6-bit VGA DAC -> 8-bit

def pcx(d):
    xmin, ymin, xmax, ymax = struct.unpack('<4H', d[4:12]); bpl = struct.unpack('<H', d[66:68])[0]
    w, h = xmax - xmin + 1, ymax - ymin + 1
    out = bytearray(); i = 128; need = bpl * h
    while len(out) < need:
        b = d[i]; i += 1
        if b >= 0xC0: out += bytes([d[i]]) * (b & 0x3F); i += 1
        else: out.append(b)
    pix = b''.join(bytes(out[y*bpl:y*bpl+w]) for y in range(h))
    return w, h, pix, d[-768:]

def spr(d):
    """SPR: u32 count, u32 datasize, count*(i32 xoff, yoff, w, h, dataoff), raw 8-bit pixels."""
    n, size = struct.unpack('<2I', d[:8]); base = 8 + 20*n; res = []
    for i in range(n):
        xo, yo, w, h, o = struct.unpack('<5i', d[8+20*i:28+20*i])
        res.append((xo, yo, w, h, d[base+o: base+o+w*h]))
    return res

def fnt(d):
    """FNT: u8 nfonts-1; fonts*(u32 height, firstchar, nchars); per glyph (u32 width, u32 offset); u32 datasize; 4bpp pixels."""
    n = d[0] + 1
    fonts = [struct.unpack('<3I', d[1+12*i:13+12*i]) for i in range(n)]
    p = 1 + 12*n; tot = sum(f[2] for f in fonts); base = p + 8*tot + 4; res = []   # +4: u32 total pixel bytes
    for (h, first, cnt) in fonts:
        glyphs = []
        for i in range(cnt):
            w, o = struct.unpack('<2I', d[p:p+8]); p += 8
            bpr = (w + 1) // 2; pix = bytearray(w*h)
            for y in range(h):
                row = d[base+o+y*bpr: base+o+(y+1)*bpr]
                for x in range(w):
                    if x//2 < len(row):
                        b = row[x//2]; pix[y*w+x] = (b >> 4) if (x & 1) == FNT_HI_ODD else (b & 15)
            glyphs.append((w, pix))
        res.append((h, first, glyphs))
    return res
FNT_HI_ODD = 0   # high nibble = left pixel

def pkc(d, w, h, pal):
    """PKC: full-screen overlay. Stream of i32: negative = skip -n transparent pixels, positive = n literal pixels follow."""
    rgba = bytearray(w*h*4); p = 0; i = 0
    while i + 4 <= len(d):
        v = struct.unpack('<i', d[i:i+4])[0]; i += 4
        if v < 0: p += -v
        else:
            for b in d[i:i+v]:
                if p < w*h: rgba[p*4:p*4+4] = bytes((pal[b*3], pal[b*3+1], pal[b*3+2], 255))
                p += 1
            i += v
    return rgba

# ---------------------------------------------------------------- 3D
def mlb(d):
    """MLB texture library: 16-byte entries (type, descptr, w, h) until zero entry;
    desc = u32 nframes, u32 colour, u32 pixelptr[nframes]; pixels live in 256-wide pages (stride 256)."""
    ents = []; i = 0
    while True:
        t, p, w, h = struct.unpack('<4I', d[i:i+16]); i += 16
        if t == 0 and p == 0: break
        if p == 0: ents.append(dict(t=t, w=0, h=0, c=0, frames=[], seq=[])); continue
        n, c = struct.unpack('<2I', d[p:p+8]); fr = struct.unpack('<%dI' % n, d[p+8:p+8+4*n])
        uniq = []
        for f in fr:
            if f not in uniq: uniq.append(f)
        ents.append(dict(t=t, w=w, h=h, c=c, n=n, seq=[uniq.index(f) for f in fr],
            frames=[b''.join(d[o+y*256:o+y*256+w] for y in range(h)) for o in uniq]))
    return ents

def obj3d(d, o):
    r, a, b, tr, nv, nf, fl, vp, m1, uvp = struct.unpack('<10i', d[o:o+40])
    if not (0 < nv < 20000 and 0 <= nf < 20000 and o < vp < len(d) and o < uvp <= len(d)): return None
    lists = struct.unpack('<16I', d[o+0x28:o+0x68])
    name = d[o+0x68:o+0x78].split(b'\0')[0].decode('latin1')
    if vp + nv*6 > len(d) or uvp + nv*6 > len(d): return None
    v = list(struct.unpack('<%dh' % (nv*3), d[vp:vp+nv*6]))
    uvraw = struct.unpack('<%dH' % (nv*3), d[uvp:uvp+nv*6]); uv = []
    for i in range(nv): uv += [uvraw[i*3], uvraw[i*3+1]]
    faces = []
    for i in range(nf):
        f = d[o+0x78+i*0x24: o+0x78+(i+1)*0x24]
        a_, col, tex, n = struct.unpack('<4H', f[:8]); idx = struct.unpack('<5H', f[8:18])
        if n not in (3, 4) or any(x % 6 or x//6 >= nv for x in idx[:n]): return None
        faces.append([tex >> 4, col, tex & 15] + [x//6 for x in idx[:n]])
    # end of the 16 depth-sort lists -> where a following LOD block would start
    p = o + max(lists)
    while p + 2 <= len(d) and d[p:p+2] != b'\xff\xff': p += 2
    end = (p + 2 + 3) & ~3
    return dict(name=name, r=r, flags=fl, tr=tr, nrm=m1, v=v, uv=uv, f=faces, end=end)

def model3dx(d):
    """3DX: 0x330-byte header. Three part lists of 0x104 bytes (u32 count, u32 offsets[64]) at 0x14, 0x118, 0x21C = LOD 0, 1, 2;
    the shipped files leave the LOD 1/2 counts at 0 although their offsets are filled in, and the game draws only LOD 0.
    Header +0x32C = draw-order class. Part +0x0C -> transform block: i32 frames, 3 angles, x, y, z (part position)."""
    cnt = struct.unpack('<I', d[0x14:0x18])[0]; objs = []
    for lod, base in enumerate((0x18, 0x11c, 0x220)):
        for k, o in enumerate(struct.unpack('<%dI' % cnt, d[base:base+4*cnt])):
            if o < 0x330 or o + 0x78 > len(d): continue
            ob = obj3d(d, o)
            if ob is None: continue
            ob.pop('end'); ob['lod'] = lod; ob['part'] = k
            t = struct.unpack('<7i', d[ob['tr']:ob['tr']+28]); ob['frames'] = t[0]; trp = ob.pop('tr')
            if any(t[4:7]): ob['pos'] = list(t[4:7])
            if struct.unpack('<i', d[0x10:0x14])[0] > 0 and t[0] > 1:   # one 12-word matrix (and its inverse) per frame after the block; +0x10 = frame count
                p = trp + 0x1c
                ob['anim'] = [list(struct.unpack('<12h', d[p+48*f:p+48*f+24])) for f in range(t[0]) if p+48*f+24 <= len(d)]
            if ob['flags'] & 0x2000:                                     # vertex normals for the reflections
                nc = struct.unpack('<I', d[ob['nrm']:ob['nrm']+4])[0]
                if nc == len(ob['v'])//3: ob['n'] = [round(x, 3) for x in struct.unpack('<%df' % (3*nc), d[ob['nrm']+4:ob['nrm']+4+12*nc])]
            ob.pop('nrm')
            objs.append(ob)
    return objs

def unr(d):
    size, n = struct.unpack('<2I', d[:8]); offs = struct.unpack('<%dI' % n, d[8:8+4*n]); base = 8 + 4*n
    return [model3dx(d[base+o: base+(offs[i+1] if i+1 < n else size)]) for i, o in enumerate(offs)]

def mmp(d):
    """MMP: 256-entry grid of pointers -> 256-entry grids -> cell (ptr A, ptr B, .., count A @+0x14, count B @+0x18) ->
    64-byte placement records (i32 section, flag, x, y, z, 0, angle, ...). The piece is turned by the angle (1/1024 pi) about the vertical axis:
    world = (x cos a - z sin a, y, z cos a + x sin a) + position (from the ground query at 0x11D84)."""
    recs = []
    for a in struct.unpack('<256I', d[:1024]):
        if a == 0xffffffff: continue
        for b in struct.unpack('<256I', d[a:a+1024]):
            if b == 0xffffffff: continue
            hd = struct.unpack('<7I', d[b:b+28])
            for ptr, cnt in ((hd[0], hd[5]), (hd[1], hd[6])):   # solid pieces (collision + drawing), then scenery (drawing only)
                for k in range(cnt):
                    r = struct.unpack('<7i', d[ptr+k*64: ptr+k*64+28])
                    recs.append([r[0], r[1], r[2], r[3], r[4], r[6]])
    return recs

def spl(d):
    """SPL: sequence of splines: u32 nknots, u32 start knot (stored as "flag"; the grid slot on OPP lines), knots of 56 bytes:
    i32 a, P(x, y, third), i32 next-knot index, C1(x,y,z), C2(x,y,z), 12 bytes 0.
    third = flags on OPP lines, obstacle model index on OST/CNG/SLA lines."""
    res = []; p = 0
    while p + 8 <= len(d):
        n, fl = struct.unpack('<2I', d[p:p+8]); p += 8
        if n == 0 or p + n*56 > len(d): break
        kn = []
        for i in range(n):
            k = struct.unpack('<14i', d[p:p+56]); p += 56
            kn.append([k[0], k[1], k[2], k[3], k[4], k[5], k[6], k[7], k[8], k[9], k[10]])
        res.append(dict(flag=fl, knots=kn))
    return res

def mmp_nodes(d):
    """Other lists of an MMP cell: +0x08/+0x1C centre-line nodes (f32 heading, i32 x, z), +0x0C/+0x20 road-edge nodes
    (f32 direction, i32 x, z, x1, z1, x2, z2 - also what the in-game minimap draws), +0x10/+0x24 visibility box."""
    centre, edge, box = [], [], []
    for ci, a in enumerate(struct.unpack('<256I', d[:1024])):
        if a == 0xffffffff: continue
        for cj, b in enumerate(struct.unpack('<256I', d[a:a+1024])):
            if b == 0xffffffff: continue
            h = struct.unpack('<10I', d[b:b+40])
            for k in range(h[7]): t = struct.unpack('<f2i', d[h[2]+12*k:h[2]+12*k+12]); centre.append([round(t[0], 3), t[1], t[2]])
            for k in range(h[8]): edge.append(list(struct.unpack('<4i', d[h[3]+28*k+12:h[3]+28*k+28])))
            if h[9]: t = struct.unpack('<6i', d[h[4]:h[4]+24]); box.append([cj, ci, t[0], t[2], t[3], t[5]])
    return dict(centre=centre, edge=edge, box=box)

def mrk(d):
    """MRK: u32 count, 32-byte records: i32 radius, i32 a, f32 AI speed factor, f32 player skid factor, i32 type (bit 2 = checkpoint; SLA files: bonus seconds), i32 x, y, z.
    MAPn.MRK are the AI speed markers: an opponent passing within `radius` of one takes its speed factor (STARTH.EXE 0x1dc13..0x1dd42)."""
    n = struct.unpack('<I', d[:4])[0]; res = []
    for i in range(n):
        r = d[4+i*32: 36+i*32]
        if len(r) < 32: break
        s, a = struct.unpack('<2i', r[:8]); f1, f2 = struct.unpack('<2f', r[8:16]); t, x, y, z = struct.unpack('<4i', r[16:])
        res.append([s, a, round(f1, 4), round(f2, 4), t, x, y, z])
    return res

# ---------------------------------------------------------------- text tables
def dtr(text):
    """DTR text tables: section name line, '*' comments, TAB-separated typed values (s/f/d/x prefix), END_LIST."""
    secs = []; cur = None
    for line in text.replace('\r', '').split('\n'):
        s = line.strip()
        if not s: continue
        if s.startswith('*'):
            if cur is not None: cur['rows'].append({'c': s[1:].strip()})
            continue
        if s == 'END_LIST': cur = None; continue
        toks = s.split('*')[0].split()
        note = s.split('*', 1)[1].strip() if '*' in s else ''
        if cur is None or (len(toks) == 1 and not re.match(r'^[sfdx][\-\d.A-Za-z_]', toks[0])) or (len(toks) == 1 and toks[0].isupper()):
            cur = dict(name=toks[0], rows=[]); secs.append(cur); continue
        row = {'v': [t[1:] if t[0] in 'sfdx' else t for t in toks], 't': ''.join(t[0] if t[0] in 'sfdx' else '?' for t in toks)}
        if note: row['n'] = note
        cur['rows'].append(row)
    return secs

# ---------------------------------------------------------------- music
def hmp(d):
    """HMI MIDI (HMIMIDIP). Returns (ntracks, [track event lists]) with absolute ticks (120 ticks/s)."""
    ntr = struct.unpack('<I', d[0x30:0x34])[0]
    for start in (0x308, 0x388):
        p = start; ok = True; tracks = []
        for t in range(ntr):
            if p + 12 > len(d): ok = False; break
            num, ln, tid = struct.unpack('<3I', d[p:p+12])
            if num != t or ln < 12 or p + ln > len(d): ok = False; break
            tracks.append(d[p+12:p+ln]); p += ln
        if ok: break
    if not ok: raise ValueError('HMP track chain not found')
    out = []
    for td in tracks:
        ev = []; i = 0; tick = 0
        while i < len(td):
            delta = 0; sh = 0
            while True:
                b = td[i]; i += 1; delta |= (b & 0x7f) << sh; sh += 7
                if b & 0x80: break
            tick += delta; st = td[i]; i += 1
            if st == 0xFF:
                mt = td[i]; ln = td[i+1]; data = td[i+2:i+2+ln]; i += 2 + ln
                ev.append((tick, bytes([0xFF, mt, ln]) + data))
                if mt == 0x2F: break
            elif st >= 0xF0: break
            else:
                n = 1 if (st & 0xF0) in (0xC0, 0xD0) else 2
                ev.append((tick, bytes([st]) + td[i:i+n])); i += n
        out.append(ev)
    return out

def vlq(n):
    b = [n & 0x7f]; n >>= 7
    while n: b.append((n & 0x7f) | 0x80); n >>= 7
    return bytes(reversed(b))

def hmp_to_mid(tracks):
    # 192 PPQN with tempo 1.6 s per quarter note -> 120 ticks per second, the HMP time base
    out = b'MThd' + struct.pack('>IHHH', 6, 1, len(tracks) + 1, 192)
    t0 = b'\x00\xFF\x51\x03\x18\x6A\x00\x00\xFF\x2F\x00'
    out += b'MTrk' + struct.pack('>I', len(t0)) + t0
    for ev in tracks:
        body = b''; last = 0; ended = False
        for tick, e in ev:
            if e[0] == 0xFF and e[1] == 0x51: continue
            body += vlq(tick - last) + e; last = tick
            if e[0] == 0xFF and e[1] == 0x2F: ended = True
        if not ended: body += b'\x00\xFF\x2F\x00'
        out += b'MTrk' + struct.pack('>I', len(body)) + body
    return out

def hmp_notes(tracks):
    """Flatten to [start_s, dur_s, channel, note, velocity, program] for the in-browser preview synth."""
    notes = []; end = 0
    for ev in tracks:
        on = {}; prog = {}
        for tick, e in ev:
            st = e[0] & 0xF0; ch = e[0] & 15
            if st == 0xC0: prog[ch] = e[1]
            elif st == 0x90 and e[2] > 0: on.setdefault((ch, e[1]), []).append((tick, e[2], prog.get(ch, 0)))
            elif st == 0x80 or (st == 0x90 and e[2] == 0):
                q = on.get((ch, e[1]))
                if q:
                    t0, vel, pg = q.pop(0)
                    notes.append([round(t0/120, 3), round(max(tick - t0, 6)/120, 3), ch, e[1], vel, pg])
            end = max(end, tick)
    notes.sort()
    return notes, round(end/120, 2)

# ---------------------------------------------------------------- output helpers
MAN = dict(images=[], fonts=[], sounds=[], music=[], cd=[], tables=[], texts=[], models=[], tracks=[], texsets=[], files=[], notes=[], ai=[])
def outp(*p):
    path = os.path.join(OUT, *p); os.makedirs(os.path.dirname(path), exist_ok=True); return path
def put_js(rel, key, obj):
    with open(outp(rel), 'w') as f:
        f.write('SCR.put(%s,' % json.dumps(key)); json.dump(obj, f, separators=(',', ':')); f.write(');\n')
def b64(b): return base64.b64encode(bytes(b)).decode()
def bnk(b):
    """AdLib .BNK: 'ADLIB-' header, 12-byte name records (u16 data index, u8, char[9]), 30-byte OPL2 records."""
    used, total, noff, doff = struct.unpack_from('<HHII', b, 8); out = []
    for i in range(total + 1):
        o = noff + 12*i
        if o + 12 > doff: break
        idx, key = struct.unpack_from('<HB', b, o); d = doff + 30*idx
        out.append(dict(n=i, key=key, name=b[o+3:o+12].split(b'\0')[0].decode('cp437'), data=list(b[d:d+30])))
    return out

def choice_dat(b):
    """CONFIG/CHOICE.DAT, 0x460 bytes (image of 0x1203C4..)."""
    i = lambda o: struct.unpack_from('<i', b, o)[0]
    z = lambda o: b[o:o+4].split(b'\0')[0].decode('cp437')
    tabs = []
    for base, kind in ((0x6c, 'A'), (0x24c, 'B')):
        for t in range(6):
            o = base + 80*t
            tabs.append(dict(kind=kind, track=t, times=list(struct.unpack_from('<5f', b, o)), names=[z(o+20+4*k) for k in range(5)],
                             ints=list(struct.unpack_from('<10i', b, o+40))))
    return dict(car=i(0), track=i(4), name=z(8), stage=i(0x18), resume=i(0x1c), points=i(0x20), pos=list(struct.unpack_from('<6i', b, 0x3c)),
                bullet=i(0x42c), tracks=i(0x454), maxdiff=i(0x45c), records=tabs)

def controls_cfg(b):
    """CONTROLS.CFG / DEFCTRL.CFG: 6 bindings (7 i32), 40 axis calibrations (4 axes x 10 joysticks, 7 fields), 10 button ports."""
    acts = ['throttle', 'brake', 'steer left', 'steer right', 'gear up', 'gear down']; dev = {0: 'joystick', 1: 'keyboard', 2: 'joypad'}
    v = struct.unpack('<326I', b[:1304]); ports = struct.unpack('<%dI' % ((len(b) - 1288)//4), b[1288:])
    bind = [dict(action=acts[i], used=v[7*i], axis=v[7*i+1], device=dev.get(v[7*i+2], v[7*i+2]), stick=v[7*i+3], index=v[7*i+4], sign=struct.unpack('<i', struct.pack('<I', v[7*i+5]))[0], code=v[7*i+6]) for i in range(6)]
    cal = []
    for a in range(4):
        for j in range(10):
            o = 168 + 28*(10*a + j); u, c, x, div, port = struct.unpack_from('<5I', b, o); f = struct.unpack_from('<2f', b, o + 20)
            if port: cal.append(dict(axis=a, stick=j, present=u, center=c, raw=x, divisor=div, port=port, scalePos=round(f[0], 3), scaleNeg=round(f[1], 3)))
    return dict(bindings=bind, calibration=cal, ports=list(ports[:10]))

def setup_cfg(b):
    i = lambda o: struct.unpack_from('<I', b, o)[0]
    return [['0x00', 'digital sound driver id (0 = off)', hex(i(0))], ['0x04', 'index of that card in the setup menu', i(4)], ['0x08', 'sound port', hex(i(8))], ['0x0C', 'sound IRQ', i(12)], ['0x10', 'sound DMA', i(16)],
            ['0x18', 'music (MIDI) driver id (0 = off)', hex(i(0x18))], ['0x1C', 'music card menu index', i(0x1c)], ['0x20', 'music port', hex(i(0x20))],
            ['0x30', 'serial link port setting (unused by the game)', i(0x30)], ['0x34', 'serial link baud setting (unused by the game)', i(0x34)], ['0x38', 'modem port setting (unused by the game)', i(0x38)], ['0x3C', 'modem baud setting (unused by the game)', i(0x3c)],
            ['0x40', 'modem type (index into SETUP.EXE list; 9 = GENERIC; unused by the game)', i(0x40)], ['0x44', 'modem init string (unused by the game)', b[0x44:0x84].split(b'\0')[0].decode('cp437')],
            ['0x84', 'network driver found (shown as NETWORK: FOUND / NOT FOUND); unused by the game', i(0x84)], ['0x88', 'network socket (unused by the game)', i(0x88)], ['0x8C', 'input devices used: 1 keyboard, 2 joystick, 4 joypad', i(0x8c)]]

def wav(path, pcm, rate=11025):
    hdr = b'RIFF' + struct.pack('<I', 36 + len(pcm)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, rate, rate, 1, 8) + b'data' + struct.pack('<I', len(pcm))
    open(path, 'wb').write(hdr + pcm)

def add_image(group, arcname, name, w, h, rel, **kw):
    MAN['images'].append(dict(group=group, arc=arcname, name=name, w=w, h=h, src=rel, **kw))

# ---------------------------------------------------------------- main passes
def do_pcx_archive(a, arcname, group):
    pal = None
    for n in a.names('.PCX'):
        w, h, pix, p = pcx(a.get(n)); rel = 'img/%s/%s.png' % (arcname, n[:-4])
        png_indexed(outp(rel), w, h, pix, p); add_image(group, arcname, n, w, h, rel)
    return pal

def do_spr(a, arcname, n, pal, palname, group='Sprites'):
    for i, (xo, yo, w, h, pix) in enumerate(spr(a.get(n))):
        if w <= 0 or h <= 0: continue
        rel = 'img/%s/%s_%02d.png' % (arcname, n.replace('.', '_'), i)
        png_indexed(outp(rel), w, h, pix, pal, 0)
        add_image(group, arcname, '%s #%d' % (n, i), w, h, rel, sheet=n, pal=palname, off=[xo, yo])

HUDF = []
def do_fnt(a, arcname, n):
    gray = bytes(sum(([i*17]*3 for i in range(16)), [])).ljust(768, b'\0')
    for fi, (h, first, glyphs) in enumerate(fnt(a.get(n))):
        cols = 16; cw = max(g[0] for g in glyphs) + 2; rows = (len(glyphs) + cols - 1)//cols
        W, H = cols*cw, rows*(h+2); sheet = bytearray(W*H)
        for gi, (w, pix) in enumerate(glyphs):
            x0, y0 = (gi % cols)*cw + 1, (gi//cols)*(h+2) + 1
            for y in range(h): sheet[(y0+y)*W+x0:(y0+y)*W+x0+w] = pix[y*w:(y+1)*w]
        rel = 'img/%s/%s_font%d.png' % (arcname, n.replace('.', '_'), fi)
        png_indexed(outp(rel), W, H, sheet, gray)
        MAN['fonts'].append(dict(arc=arcname, name='%s font %d' % (n, fi), src=rel, w=W, h=H, height=h, first=first, count=len(glyphs), widths=[g[0] for g in glyphs],
                                 chars=''.join(chr(first+i) for i in range(len(glyphs)) if 32 <= first+i < 127)))
        if n == 'GAMEH.FNT':   # play.html draws its HUD with these: embedded so the pixels can be recoloured from file://
            HUDF.append(dict(png='data:image/png;base64,' + base64.b64encode(open(outp(rel), 'rb').read()).decode(), w=W, h=H, height=h, first=first, widths=[g[0] for g in glyphs]))
    if n == 'GAMEH.FNT': put_js('data/hud.js', 'hud', dict(fonts=HUDF))

def export_models(a, names):
    res = {}
    for n in names:
        try: res[n[:-4]] = model3dx(a.get(n))
        except Exception as e: MAN['notes'].append('3DX %s: %s' % (n, e))
    return res

def texset(a, mlbname, colname, key):
    d = a.get(mlbname); ents = mlb(d); pal = pal8(a.get(colname))
    put_js('data/tex_%s.js' % key, 'tex:' + key, dict(pal=b64(pal), tex=[dict(t=e['t'], w=e['w'], h=e['h'], c=e['c'], f=[b64(f) for f in e['frames']], **({'q': e['seq']} if len(e['frames']) > 1 else {})) for e in ents]))
    MAN['texsets'].append(dict(key=key, name='%s (%s)' % (mlbname, key), count=len(ents), src='data/tex_%s.js' % key))
    return ents

def texdiff(a, mlbname, key, hi):
    """Low-detail archives carry their own MLB that differs from the high-detail one in a few slots: store only those."""
    lo = mlb(a.get(mlbname)); diff = {}
    for i, e in enumerate(lo):
        h = hi[i] if i < len(hi) else None
        if h is None or (e['w'], e['h'], e['frames'], e['seq']) != (h['w'], h['h'], h['frames'], h['seq']):
            diff[i] = dict(t=e['t'], w=e['w'], h=e['h'], c=e['c'], f=[b64(f) for f in e['frames']], **({'q': e['seq']} if len(e['frames']) > 1 else {}))
    put_js('data/tex_%sL.js' % key, 'texL:' + key, diff)
    return len(diff)

def main():
    args = [x for x in sys.argv[1:] if not x.startswith('--')]
    game = args[0] if args else os.path.join(HERE, '..', 'game')
    root = os.path.join(game, 'SCREAMER')
    if not os.path.isdir(root): sys.exit('game folder not found: ' + root)
    if os.path.isdir(OUT): shutil.rmtree(OUT)
    A = lambda *p: Arc(os.path.join(root, *p))

    # ---- inventory of every file / archive entry
    for sub, dirs, files in os.walk(game):
        for fn in sorted(files):
            if fn.startswith('.'): continue
            p = os.path.join(sub, fn); rel = os.path.relpath(p, game); size = os.path.getsize(p)
            ent = dict(path=rel, size=size)
            if size < 300*1024*1024:
                d = open(p, 'rb').read(); ents = arc_dir(d) if fn.upper().endswith('.DAT') else None
                if ents: ent['entries'] = [[e['name'], e['usize'], e['csize'], e['type']] for e in ents]
                elif size <= 4096: ent['b64'] = b64(d)
            MAN['files'].append(ent)

    # ---- text tables
    gen = A('DATA', 'GEN.DAT'); loc = A('DATA', 'LOCAL.DAT')
    def add_text(a, arcname, n, kind):
        t = a.get(n).decode('cp437'); e = dict(arc=arcname, name=n, text=t)
        if kind == 'dtr': e['sections'] = dtr(t)
        MAN['tables' if kind == 'dtr' else 'texts'].append(e); return e
    for n in gen.names(): add_text(gen, 'GEN.DAT', n, 'dtr')
    for n in loc.names(): add_text(loc, 'LOCAL.DAT', n, 'txt')
    # friendly car table: CARS.DTR (physics) joined with CARDAT.TXT (menu names/stats)
    cars = []; lines = [l.strip() for l in gen.get('CARS.DTR').decode('cp437').replace('\r', '').split('\n')]
    i = 0
    while i < len(lines) and lines[i] != 'END_LIST':
        m = re.match(r'^\*\s*(\d+):(.*)$', lines[i])
        if m:
            vals = []; j = i + 1
            while len(vals) < 14 and j < len(lines):
                if lines[j] and not lines[j].startswith('*'): vals += lines[j].split()
                j += 1
            cars.append(dict(id=int(m.group(1)), comment=m.group(2).strip(), vals=[v[1:] for v in vals])); i = j
        else: i += 1
    cd = [l.strip() for l in loc.get('CARDAT.TXT').decode('cp437').replace('\r', '').split('\n') if l.strip() and not l.startswith('*')]
    for k, c in enumerate(cars):
        if k*6 + 5 < len(cd): c['menu'] = cd[k*6:k*6+6]
    MAN['cars'] = dict(cols=['model', 'animation', 'maxspd', 'maxrpm', 'grip', 'accel', 'shiftmode', 'n_shifts', 'sh_rap0', 'sh_rap1', 'sh_rap2', 'sh_rap3', 'sh_rap4', 'sh_rap5'], rows=cars)
    tnames = [l.strip() for l in loc.get('TRACKDAT.TXT').decode('cp437').replace('\r', '').split('\n') if l.strip()]
    tnames = [tnames[i] for i in range(0, len(tnames), 4)]

    # ---- 2D graphics
    graf = A('GFX', 'GRAF.DAT'); gamea = A('GFX', 'GAME.DAT'); setup = A('CONFIG', 'SETUP.DAT'); map1 = A('GFX', 'MAP1H.DAT')
    do_pcx_archive(graf, 'GRAF.DAT', 'Screens'); do_pcx_archive(setup, 'SETUP.DAT', 'Setup screens')
    gpal = pal8(map1.get('MAP1.COL'))
    menupal = pcx(graf.get('MENU1H.PCX'))[3]; setuppal = pcx(setup.get('MAIN.PCX'))[3]
    for n in graf.names('.SPR'):   # the LOGO sheets are only used in the intro race, over the track palette
        lg = n.startswith('LOGO'); do_spr(graf, 'GRAF.DAT', n, gpal if lg else menupal, 'MAP1.COL' if lg else 'MENU1H.PCX')
    for n in gamea.names('.SPR'): do_spr(gamea, 'GAME.DAT', n, gpal, 'MAP1.COL')
    for n in setup.names('.SPR'): do_spr(setup, 'SETUP.DAT', n, setuppal, 'MAIN.PCX')
    for a, an in ((graf, 'GRAF.DAT'), (gamea, 'GAME.DAT'), (setup, 'SETUP.DAT')):
        for n in a.names('.FNT'): do_fnt(a, an, n)
    for n in gamea.names('.PKC'):
        hi = n[:-4].endswith('H'); w, h = (640, 400) if hi else (320, 200)
        rel = 'img/GAME.DAT/%s.png' % n[:-4]; png_rgba(outp(rel), w, h, pkc(gamea.get(n), w, h, gpal))
        add_image('Cockpits & overlays', 'GAME.DAT', n, w, h, rel, pal='MAP1.COL')

    # ---- sounds
    snd = A('DATA', 'SOUND.DAT')
    for n in snd.names('.RAW'):
        d = snd.get(n); rel = 'snd/%s.wav' % n[:-4]; wav(outp(rel), d)
        MAN['sounds'].append(dict(name=n, src=rel, bytes=len(d), arc='SOUND.DAT'))
    d = setup.get('FX_TEST.RAW'); wav(outp('snd/_FX_TEST.wav'), d)
    MAN['sounds'].append(dict(name='FX_TEST.RAW', src='snd/_FX_TEST.wav', bytes=len(d), arc='SETUP.DAT'))

    # ---- music (HMI MIDI for AdLib/GM cards)
    mus = A('DATA', 'MUSIC.DAT')
    for a, an in ((mus, 'MUSIC.DAT'), (setup, 'SETUP.DAT')):
        for n in a.names('.HMP'):
            try:
                tr = hmp(a.get(n)); notes, dur = hmp_notes(tr); rel = 'music/%s.mid' % n[:-4]
                open(outp(rel), 'wb').write(hmp_to_mid(tr)); key = 'hmp:' + n[:-4]
                put_js('data/hmp_%s.js' % n[:-4], key, dict(notes=notes, dur=dur))
                MAN['music'].append(dict(name=n, arc=an, mid=rel, src='data/hmp_%s.js' % n[:-4], key=key, dur=dur, notes=len(notes), tracks=len(tr)))
            except Exception as e: MAN['notes'].append('HMP %s: %s' % (n, e))

    MAN['bnk'] = [dict(name=n, inst=bnk(mus.get(n))) for n in mus.names('.BNK')]
    cp = os.path.join(game, 'SCREAMER', 'CONFIG', 'CHOICE.DAT')
    if os.path.exists(cp):
        cb = open(cp, 'rb').read()
        if len(cb) == 0x460: MAN['choice'] = choice_dat(cb)

    MAN['cfg'] = {}
    for n in ('CONTROLS', 'DEFCTRL'):
        q = os.path.join(game, 'SCREAMER', 'CONFIG', n + '.CFG')
        if os.path.exists(q) and os.path.getsize(q) == 1328: MAN['cfg'][n] = controls_cfg(open(q, 'rb').read())
    q = os.path.join(game, 'SCREAMER', 'CONFIG', 'SETUP.CFG')
    if os.path.exists(q) and os.path.getsize(q) == 144: MAN['cfg']['SETUP'] = setup_cfg(open(q, 'rb').read())

    # ---- 3D: menu models, per-track models, track geometry
    menu = A('GFX', 'MENU.DAT'); texset(menu, 'MENU.MLB', 'MENU.COL', 'MENU')
    put_js('data/models_MENU.js', 'models:MENU', export_models(menu, menu.names('.3DX')))
    MAN['models'].append(dict(key='MENU', name='MENU.DAT (menu cars, track previews)', tex='MENU', src='data/models_MENU.js', names=[n[:-4] for n in menu.names('.3DX')]))
    for t in range(1, 7):
        key = 'MAP%d' % t; ah = A('GFX', key + 'H.DAT'); al = A('GFX', key + 'L.DAT')
        lowdiff = texdiff(al, key + '.MLB', key, texset(ah, key + '.MLB', key + '.COL', key))
        put_js('data/models_%s.js' % key, 'models:' + key, export_models(ah, ah.names('.3DX')))
        MAN['models'].append(dict(key=key, name='%sH.DAT (%s)' % (key, tnames[t-1]), tex=key, src='data/models_%s.js' % key, names=[n[:-4] for n in ah.names('.3DX')]))
        w, h, pix, p = pcx(ah.get(key + '.BCK')); rel = 'img/%sH.DAT/%s_BCK.png' % (key, key)
        png_indexed(outp(rel), w, h, pix, p); add_image('Track backgrounds', key + 'H.DAT', key + '.BCK', w, h, rel)
        smg = ah.get(key + '.SMG'); rel = 'img/%sH.DAT/%s_SMG.png' % (key, key)
        png_indexed(outp(rel), 256, len(smg)//256, smg, pal8(ah.get(key + '.COL'))); add_image('Palettes & shade tables', key + 'H.DAT', key + '.SMG', 256, len(smg)//256, rel)
        tr = dict(name=tnames[t-1], key=key, bck='img/%sH.DAT/%s_BCK.png' % (key, key), variants={})
        for v, a in (('H', ah), ('L', al)):
            secs = unr(a.get(key + '.UNR')); pl = mmp(a.get(key + '.MMP'))
            put_js('data/track_%s%s.js' % (key, v), 'track:%s%s' % (key, v), dict(sections=secs, place=pl, **mmp_nodes(a.get(key + '.MMP'))))
            tr['variants'][v] = dict(src='data/track_%s%s.js' % (key, v), sections=len(secs), placed=len(pl), faces=sum(len(o['f']) for s in secs for o in s))
        tr['lowTexDiff'] = dict(src='data/tex_%sL.js' % key, key='texL:' + key, slots=lowdiff)
        # gameplay data: normal + mirrored ("I") layouts
        tr['data'] = {}
        for suffix, label in (('', 'normal'), ('I', 'mirrored')):
            da = A('DATA', key + suffix + '.DAT'); dd = dict(splines={}, markers={}, tables=[])
            for n in da.names():
                if n.endswith('.SPL'): dd['splines'][n[len(key):-4]] = spl(da.get(n))
                elif n.endswith('.MRK'): dd['markers'][n[:-4]] = mrk(da.get(n))
                elif n.endswith('.DTR'):
                    tx = da.get(n).decode('cp437'); dd['tables'].append(dict(name=n, text=tx, sections=dtr(tx)))
            put_js('data/trackdata_%s%s.js' % (key, suffix), 'trackdata:%s%s' % (key, suffix), dd)
            tr['data'][label] = dict(src='data/trackdata_%s%s.js' % (key, suffix), key='trackdata:%s%s' % (key, suffix),
                                     name=tnames[t-1 + (6 if suffix else 0)] if len(tnames) >= 12 else label)
        # opponent AI tables: one .DTR per game mode (A..E)
        for v in 'ABCDE':
            try:
                secs = {x['name']: x for x in dtr(A('DATA', key + '.DAT').get(key + v + '.DTR').decode('cp437'))}
                MAN['ai'].append(dict(track=tnames[t-1], file=key + v + '.DTR', mode=v,
                                      trackdata=[r['v'] for r in secs['TRACK_DATA']['rows'] if 'v' in r][0],
                                      opp=[r['v'] for r in secs['OPPONENTS']['rows'] if 'v' in r]))
            except Exception as e: MAN['notes'].append('AI table %s%s: %s' % (key, v, e))
        MAN['tracks'].append(tr)

    # ---- CD audio (Red Book tracks 2..n of the BIN/CUE image)
    cue = os.path.join(game, 'cd', 'Screamer.cue'); binf = os.path.join(game, 'cd', 'Screamer.bin')
    if '--no-cd' not in sys.argv and os.path.exists(cue) and shutil.which('ffmpeg'):
        tracks = []; cur = None
        for line in open(cue):
            m = re.match(r'\s*TRACK (\d+) (\S+)', line)
            if m: cur = dict(n=int(m.group(1)), mode=m.group(2)); tracks.append(cur)
            m = re.match(r'\s*INDEX 01 (\d+):(\d+):(\d+)', line)
            if m and cur: cur['lba'] = (int(m.group(1))*60 + int(m.group(2)))*75 + int(m.group(3))
        total = os.path.getsize(binf)//2352
        for i, t in enumerate(tracks):
            if t['mode'] != 'AUDIO': continue
            end = tracks[i+1]['lba'] if i+1 < len(tracks) else total; rel = 'music/cd_track%02d.mp3' % t['n']
            with open(binf, 'rb') as f:
                f.seek(t['lba']*2352); pcm = f.read((end - t['lba'])*2352)
            subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', '44100', '-ac', '2', '-i', 'pipe:0', '-codec:a', 'libmp3lame', '-q:a', '3', outp(rel)], input=pcm, check=True)
            MAN['cd'].append(dict(name='CD track %d' % t['n'], src=rel, dur=round((end - t['lba'])/75, 1)))

    # CD_TRACKS (MENU.DTR): intro, menu, then one per race track; CD track = number + 1; the MIDI file uses the number itself
    m = re.search(r'CD_TRACKS\s+((?:d\d+\s+)+)', gen.get('MENU.DTR').decode('cp437'))
    if m:
        nums = [int(x[1:]) for x in m.group(1).split()]; use = ['intro', 'menu'] + tnames[:6]
        MAN['musicUse'] = {}
        for n, u in zip(nums, use): MAN['musicUse'].setdefault(str(n), []).append(u)

    with open(outp('manifest.js'), 'w') as f:
        f.write('window.MANIFEST='); json.dump(MAN, f, separators=(',', ':')); f.write(';\n')
    tot = sum(os.path.getsize(os.path.join(dp, fn)) for dp, _, fs in os.walk(OUT) for fn in fs)
    print('images %d, fonts %d, sounds %d, hmp %d, cd %d, texsets %d, model sets %d, tracks %d -> %.1f MB' % (
        len(MAN['images']), len(MAN['fonts']), len(MAN['sounds']), len(MAN['music']), len(MAN['cd']), len(MAN['texsets']), len(MAN['models']), len(MAN['tracks']), tot/1e6))
    for n in MAN['notes']: print('NOTE', n)

if __name__ == '__main__':
    main()
