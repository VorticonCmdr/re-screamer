// Dev server for the viewer. Optionally exposes one game folder read-only under /game/, so the viewer opens it without asking:
//   SCREAMER_GAME=/path/to/game npm run dev      (default: ../game if it exists)
// The folder may hold the installed game (…/SCREAMER/GFX …) and, for the CD music, the CD image with its .cue.
import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const gameDir = (() => { const p = process.env.SCREAMER_GAME ? path.resolve(process.env.SCREAMER_GAME) : path.resolve(import.meta.dirname, '../game'); return fs.existsSync(p) && fs.statSync(p).isDirectory() ? p : null; })();

function walk(dir, prefix = '', out = [], depth = 0) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name.startsWith('.')) continue;
    if (e.isDirectory()) { if (depth < 8) walk(path.join(dir, e.name), prefix + e.name + '/', out, depth + 1); } else if (e.isFile()) out.push({ path: prefix + e.name, size: fs.statSync(path.join(dir, e.name)).size }); }
  return out;
}
// Send bytes [a, b) of a file, honouring a Range header relative to that window; `head` is put in front (WAV header).
function send(req, res, file, a, b, type, head = Buffer.alloc(0)) {
  const total = head.length + (b - a); let s = 0, e = total - 1; const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) { if (m[1]) { s = +m[1]; if (m[2]) e = Math.min(+m[2], total - 1); } else s = Math.max(0, total - +m[2]);
    if (s > e || s >= total) { res.writeHead(416, { 'Content-Range': 'bytes */' + total }); return res.end(); }
    res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': e - s + 1, 'Content-Range': `bytes ${s}-${e}/${total}`, 'Cache-Control': 'no-store' }); }
  else res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': total, 'Cache-Control': 'no-store' });
  if (req.method === 'HEAD') return res.end();
  if (s < head.length) res.write(head.subarray(s, Math.min(head.length, e + 1)));
  const fa = a + Math.max(0, s - head.length), fb = a + (e - head.length); if (fb < fa) return res.end();
  fs.createReadStream(file, { start: fa, end: fb }).on('error', () => res.destroy()).pipe(res);
}
function wavHeader(n) { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + n, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(44100, 24); h.writeUInt32LE(176400, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(n, 40); return h; }

const game = () => ({ name: 'screamer-game-folder', configureServer(server) {
  server.middlewares.use('/game', (req, res, next) => {
    if (!gameDir || (req.method !== 'GET' && req.method !== 'HEAD')) { res.statusCode = 404; return res.end(); }
    const url = new URL(req.url, 'http://x'); let rel;
    const inside = r => { const p = path.resolve(gameDir, r); return p.startsWith(gameDir + path.sep) && fs.existsSync(p) && fs.statSync(p).isFile() ? p : null; };
    if (url.pathname === '/__list') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ label: 'folder “' + path.basename(gameDir) + '” (dev server)', files: walk(gameDir) })); }
    if (url.pathname === '/__wav') { const p = inside(url.searchParams.get('path') || ''), a = +url.searchParams.get('a'), b = +url.searchParams.get('b');
      if (!p || !(a >= 0) || !(b > a) || b > fs.statSync(p).size) { res.statusCode = 404; return res.end(); } return send(req, res, p, a, b, 'audio/wav', wavHeader(b - a)); }
    try { rel = decodeURIComponent(url.pathname.slice(1)); } catch (e) { res.statusCode = 400; return res.end(); }
    const p = inside(rel); if (!p) { res.statusCode = 404; return res.end(); }
    send(req, res, p, 0, fs.statSync(p).size, 'application/octet-stream');
  });
} });

export default defineConfig({ plugins: [game()], server: { port: 5173, host: 'localhost', watch: { ignored: ['**/assets/**'] } }, appType: 'mpa' });
