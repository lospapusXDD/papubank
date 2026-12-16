/**
 * PapusBank — Música servida desde la PC  ·  montado en /api/v4/music
 *
 *   GET /api/v4/music/catalog          → lista de canciones (requiere sesión, JWT en Authorization)
 *                                        devuelve además un "mediaToken" (?mt=) de corta duración
 *   GET /api/v4/music/file/<ruta>      → audio / .lrc / portada, con Range (206), ETag y caché larga
 *                                        auth: ?mt=<mediaToken>  o  Authorization: Bearer <JWT>
 *   GET /api/v4/music/health           → estado (sin auth): cuántas canciones hay
 *
 * Variables de entorno:
 *   MUSIC_DIR          carpeta de la música (por defecto /home/mmmmmm/papusbank-media/music)
 *                      estructura: catalog.json, audio/, lyrics/, covers/
 *   MUSIC_PUBLIC=1     no pide sesión (cualquiera puede escuchar)
 *   MUSIC_TOKEN_HOURS  duración del mediaToken (por defecto 6)
 *   MUSIC_SECRET       (opcional) secreto para firmar el mediaToken; si falta usa JWT_SECRET
 *
 * Va en: src/routes/music_v4.js
 */
const router = require('express').Router();
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { requireAuth } = require('../middleware/auth');

let common = {};
try { common = require('./_v4_common'); } catch (e) { common = {}; }
function makeLimiter(opts) {
  if (typeof common.makeLimiter === 'function') return common.makeLimiter(opts);
  const hits = new Map();
  const t = setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, 60000);
  if (t.unref) t.unref();
  return (key) => {
    const now = Date.now(); let h = hits.get(key);
    if (!h || h.reset < now) { h = { n: 0, reset: now + opts.windowMs }; hits.set(key, h); }
    h.n++; return { ok: h.n <= opts.max, retryMs: h.reset - now };
  };
}
const ipOf = (req) => (typeof common.clientIp === 'function' ? common.clientIp(req) : String(req.ip || req.socket?.remoteAddress || ''));

const MUSIC_DIR = path.resolve(process.env.MUSIC_DIR || '/home/mmmmmm/papusbank-media/music');
const isPublic = () => process.env.MUSIC_PUBLIC === '1';
const TOKEN_MS = () => (parseFloat(process.env.MUSIC_TOKEN_HOURS) || 6) * 3600 * 1000;

const AUDIO_EXT = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4', '.aac': 'audio/aac', '.opus': 'audio/ogg', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.webm': 'audio/webm', '.flac': 'audio/flac', '.wav': 'audio/wav' };
const OTHER_EXT = { '.lrc': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const TYPES = Object.assign({}, AUDIO_EXT, OTHER_EXT);

// Límites: el catálogo es barato pero pide sesión; los archivos reciben muchas peticiones Range
// (cada salto en la barra de progreso abre una nueva), por eso el límite de archivos es alto.
const limCatalog = makeLimiter({ windowMs: 60 * 1000, max: 60 });
const limFile = makeLimiter({ windowMs: 60 * 1000, max: 1500 });
const limBadAuth = makeLimiter({ windowMs: 10 * 60 * 1000, max: 60 });

function limited(lim, req, res) {
  const r = lim(ipOf(req) || 'x');
  if (!r.ok) { res.set('Retry-After', String(Math.ceil(r.retryMs / 1000))); res.status(429).json({ error: 'Demasiadas peticiones, espera un momento' }); return true; }
  return false;
}

// ── mediaToken: v1.<expiraMs>.<nickB64url>.<hmac> ───────────────────────────
function secret() {
  const s = process.env.MUSIC_SECRET || process.env.JWT_SECRET || process.env.JWT_ACCESS_SECRET;
  if (s) return 'papusbank-music-v1:' + s;
  if (!global.__papuMusicSecret) {
    global.__papuMusicSecret = crypto.randomBytes(32).toString('hex');
    console.warn('[music_v4] No hay JWT_SECRET: se usa un secreto temporal (los enlaces de audio caducan al reiniciar).');
  }
  return 'papusbank-music-v1:' + global.__papuMusicSecret;
}
function sign(payload) { return crypto.createHmac('sha256', secret()).update(payload).digest('base64url'); }
function issueMediaToken(nick) {
  const exp = Date.now() + TOKEN_MS();
  const body = 'v1.' + exp + '.' + Buffer.from(String(nick || ''), 'utf8').toString('base64url');
  return { token: body + '.' + sign(body), expires: exp };
}
function verifyMediaToken(tok) {
  if (typeof tok !== 'string' || tok.length > 400) return false;
  const p = tok.split('.');
  if (p.length !== 4 || p[0] !== 'v1') return false;
  const exp = Number(p[1]);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const want = Buffer.from(sign(p[0] + '.' + p[1] + '.' + p[2]));
  const got = Buffer.from(p[3]);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

// Ejecuta requireAuth sin dejar que responda, para aceptar también el JWT por cabecera.
function tryJwt(req) {
  return new Promise((resolve) => {
    if (!req.headers.authorization) return resolve(false);
    let done = false;
    const fakeRes = { status() { return this; }, json() { if (!done) { done = true; resolve(false); } return this; }, send() { if (!done) { done = true; resolve(false); } return this; }, set() { return this; }, setHeader() { return this; }, end() { if (!done) { done = true; resolve(false); } return this; } };
    try { requireAuth(req, fakeRes, () => { if (!done) { done = true; resolve(true); } }); } catch (e) { if (!done) { done = true; resolve(false); } }
  });
}

function catalogAuth(req, res, next) {
  if (isPublic()) return next();
  return requireAuth(req, res, next);
}

// ── Catálogo ────────────────────────────────────────────────────────────────
let cache = { key: '', data: null };

async function statSafe(p) { try { return await fsp.stat(p); } catch (e) { return null; } }

function fileUrl(rel) {
  return '/v4/music/file/' + String(rel).split('/').map(encodeURIComponent).join('/');
}

function slugify(x) {
  return String(x).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || 'cancion';
}

async function scanFallback() {
  const tracks = [];
  async function walk(dir, rel) {
    let ents = [];
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name), r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { if (r.split('/').length < 3) await walk(full, r); continue; }
      if (!AUDIO_EXT[path.extname(e.name).toLowerCase()]) continue;
      const stem = e.name.replace(/\.[^.]+$/, '');
      let lrc = null, m0;
      const cands = ['lyrics/' + stem + '.lrc', r.replace(/\.[^.]+$/, '.lrc'), 'lyrics/' + stem + '.txt'];
      // letras de la migración: lyrics/<id>.lrc (el id sale de artista-título)
      if (m0 = stem.match(/^(.+?)\s+-\s+(.+)$/)) cands.push('lyrics/' + slugify(m0[1] + '-' + m0[2]) + '.lrc');
      cands.push('lyrics/' + slugify(stem) + '.lrc');
      for (const cand of cands) {
        if (await statSafe(path.join(MUSIC_DIR, cand))) { lrc = cand; break; }
      }
      let cover = null;
      for (const ext of ['.jpg', '.png', '.webp']) {
        const cand = 'covers/' + stem + ext;
        if (await statSafe(path.join(MUSIC_DIR, cand))) { cover = cand; break; }
      }
      let title = stem, artist = 'Desconocido';
      const m = stem.match(/^(.+?)\s+-\s+(.+)$/);
      if (m) { artist = m[1].trim(); title = m[2].trim(); }
      tracks.push({ id: stem, file: e.name, title, artist, album: '', duration: null, audio: r, lrc, cover, lyricsSynced: !!lrc });
    }
  }
  const audioDir = path.join(MUSIC_DIR, 'audio');
  if (await statSafe(audioDir)) await walk(audioDir, 'audio'); else await walk(MUSIC_DIR, '');
  tracks.sort((a, b) => (a.artist + a.title).localeCompare(b.artist + b.title, 'es'));
  return { version: 1, generated: 'scan', tracks };
}

async function loadCatalog() {
  const cp = path.join(MUSIC_DIR, 'catalog.json');
  const st = await statSafe(cp);
  if (st) {
    const key = st.mtimeMs + ':' + st.size;
    if (cache.key === key && cache.data) return cache.data;
    try {
      const raw = JSON.parse(await fsp.readFile(cp, 'utf8'));
      const list = Array.isArray(raw) ? raw : (raw.tracks || []);
      const data = { version: raw.version || 1, generated: 'catalog', tracks: list };
      cache = { key, data };
      return data;
    } catch (e) {
      console.error('[music_v4] catalog.json inválido:', e.message, '— se usa el escaneo de archivos');
    }
  }
  const dst = await statSafe(MUSIC_DIR);
  const key = 'scan:' + (dst ? dst.mtimeMs : 0);
  if (cache.key === key && cache.data) return cache.data;
  const data = await scanFallback();
  cache = { key, data };
  return data;
}

router.get('/health', async (req, res) => {
  const c = await loadCatalog();
  res.json({ ok: true, dir: fs.existsSync(MUSIC_DIR), tracks: c.tracks.length, source: c.generated, auth: !isPublic() });
});

router.get('/catalog', (req, res, next) => { if (limited(limCatalog, req, res)) return; next(); }, catalogAuth, async (req, res) => {
  try {
    const c = await loadCatalog();
    const mt = isPublic() ? null : issueMediaToken(req.user && req.user.nick);
    const tracks = [];
    for (const t of c.tracks) {
      if (!t || !t.audio) continue;
      if (!(await statSafe(path.join(MUSIC_DIR, t.audio)))) continue; // no listar canciones cuyo archivo falta
      tracks.push({
        id: t.id || t.file, file: t.file || path.basename(t.audio),
        title: t.title || t.file || path.basename(t.audio), artist: t.artist || 'Desconocido', album: t.album || '',
        duration: t.duration == null ? null : Number(t.duration),
        audio: fileUrl(t.audio),
        lrc: t.lrc && (await statSafe(path.join(MUSIC_DIR, t.lrc))) ? fileUrl(t.lrc) : null,
        cover: t.cover && (await statSafe(path.join(MUSIC_DIR, t.cover))) ? fileUrl(t.cover) : null,
        lyricsSynced: !!t.lyricsSynced,
        lyricOffset: typeof t.lyricOffset === 'number' ? t.lyricOffset : undefined,
      });
    }
    res.set('Cache-Control', 'private, no-cache');
    res.json({ ok: true, count: tracks.length, mediaToken: mt ? mt.token : null, mediaTokenExpires: mt ? mt.expires : null, public: isPublic(), tracks });
  } catch (e) {
    console.error('[music_v4] catalog', e.message);
    res.status(500).json({ error: 'No se pudo leer el catálogo de música' });
  }
});

// ── Archivos ────────────────────────────────────────────────────────────────
function safeResolve(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 512) return null;
  if (rel.includes('\0') || rel.includes('\\')) return null;
  const parts = rel.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..' || p.startsWith('.'))) return null;
  if (path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) return null;
  if (!TYPES[path.extname(rel).toLowerCase()]) return null;
  const full = path.resolve(MUSIC_DIR, rel);
  if (full !== MUSIC_DIR && !full.startsWith(MUSIC_DIR + path.sep)) return null;
  return full;
}

function parseRange(h, size) {
  if (!h) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(h).trim());
  if (!m || (m[1] === '' && m[2] === '')) return { invalid: true };
  let start, end;
  if (m[1] === '') { // sufijo: últimos N bytes
    const n = parseInt(m[2], 10);
    if (n === 0) return { unsatisfiable: true };
    start = Math.max(0, size - n); end = size - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
  }
  if (start >= size || start > end) return { unsatisfiable: true };
  return { start, end };
}

async function serveFile(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).json({ error: 'Método no permitido' });
  if (limited(limFile, req, res)) return;

  if (!isPublic()) {
    const mt = req.query && req.query.mt;
    let ok = mt ? verifyMediaToken(Array.isArray(mt) ? mt[0] : mt) : false;
    if (!ok) ok = await tryJwt(req);
    if (!ok) {
      if (limited(limBadAuth, req, res)) return;
      res.set('Cache-Control', 'no-store');
      return res.status(401).json({ error: 'Sesión de música no válida o caducada' });
    }
  }

  let rel = req.path.replace(/^\/file\//, '');
  try { rel = decodeURIComponent(rel); } catch (e) { return res.status(400).json({ error: 'Ruta inválida' }); }
  const full = safeResolve(rel);
  if (!full) return res.status(404).json({ error: 'No encontrado' });

  let real;
  try { real = await fsp.realpath(full); } catch (e) { return res.status(404).json({ error: 'No encontrado' }); }
  let realRoot;
  try { realRoot = await fsp.realpath(MUSIC_DIR); } catch (e) { return res.status(404).json({ error: 'No encontrado' }); }
  if (!real.startsWith(realRoot + path.sep)) return res.status(404).json({ error: 'No encontrado' }); // enlace simbólico fuera de la carpeta
  let st;
  try { st = await fsp.stat(real); } catch (e) { return res.status(404).json({ error: 'No encontrado' }); }
  if (!st.isFile()) return res.status(404).json({ error: 'No encontrado' });

  const type = TYPES[path.extname(real).toLowerCase()];
  const etag = 'W/"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
  res.set({
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'ETag': etag,
    'Last-Modified': st.mtime.toUTCString(),
    'Cache-Control': (isPublic() ? 'public' : 'private') + ', max-age=604800',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });

  const inm = req.headers['if-none-match'];
  if (inm && inm.split(',').map((s) => s.trim()).includes(etag) && !req.headers.range) return res.status(304).end();

  let range = parseRange(req.headers.range, st.size);
  // If-Range: si el archivo cambió, se manda entero
  if (range && req.headers['if-range'] && req.headers['if-range'] !== etag && req.headers['if-range'] !== st.mtime.toUTCString()) range = null;
  if (range && range.invalid) range = null; // rangos múltiples u otros formatos: se manda entero

  let start = 0, end = st.size - 1, status = 200;
  if (range && range.unsatisfiable) {
    res.set('Content-Range', 'bytes */' + st.size);
    return res.status(416).end();
  }
  if (range) { start = range.start; end = range.end; status = 206; res.set('Content-Range', 'bytes ' + start + '-' + end + '/' + st.size); }
  const len = st.size === 0 ? 0 : end - start + 1;
  res.set('Content-Length', String(len));
  res.status(status);
  if (req.method === 'HEAD' || len === 0) return res.end();

  const stream = fs.createReadStream(real, { start, end });
  stream.on('error', () => { if (!res.headersSent) res.status(500); res.end(); });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

// Compatible con Express 4 y 5: se captura todo lo que cuelgue de /file/
router.use((req, res, next) => {
  if (req.path === '/file' || req.path.startsWith('/file/')) return serveFile(req, res).catch((e) => { console.error('[music_v4] file', e.message); if (!res.headersSent) res.status(500).json({ error: 'Error' }); });
  next();
});

module.exports = router;
module.exports._test = { issueMediaToken, verifyMediaToken, safeResolve, parseRange };
