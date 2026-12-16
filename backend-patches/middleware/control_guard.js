/**
 * PapusBank — Blindaje de PapuAdmin y rutas sensibles  (middleware)
 * Va en: src/middleware/control_guard.js   y se monta ANTES de las rutas existentes
 *        (ver backend-patches/README.md y patch_app_v4.py).
 *
 * No necesita conocer cómo valida la "clave de control" tu backend: para saber si una
 * petición ya tiene sesión válida, pregunta a tu propio GET /api/control/status con las
 * mismas cookies/cabeceras (resultado en caché 60 s).
 *
 * Qué hace:
 *  1. POST /api/control/session: rechaza claves vacías o cortas (< CONTROL_MIN_KEY_LEN, def. 1 = solo vacías),
 *     limita intentos (5 fallos por IP en 15 min → bloqueo 15 min; 30 fallos globales/hora →
 *     bloqueo general 15 min) y, si existe CONTROL_TOTP_SECRET (base32), exige además un
 *     código de 6 dígitos de app autenticadora en body.otp (segundo factor).
 *  2. Lista blanca de IPs opcional (CONTROL_IP_ALLOWLIST="1.2.3.4,10.0.0.") para el panel,
 *     /api/control/*, shell, SQL, archivos, energía, cámara y dispositivos.
 *  3. GET /api/devices y GET /api/video-url (y con CONTROL_PROTECT_DEVICE_DETAIL=1 también
 *     GET /api/devices/:id) exigen sesión de PapuAdmin válida.
 *  4. Registro de auditoría (JSON por línea) de toda petición a rutas sensibles:
 *     CONTROL_AUDIT_FILE (def. ./logs/control-audit.log). Guarda hora, IP, método, ruta,
 *     estado y los primeros 200 caracteres de "command"/"query"/"cmd" (nunca claves).
 *  5. Cabeceras de seguridad en /admin*, /papucontrolxd* y /: no se puede incrustar en
 *     iframes, sin caché, sin Referer.
 *  6. CONTROL_DISALLOW_QUERY_TOKEN=1 rechaza "?token=" en la URL salvo cámara/pantalla
 *     (la clave en la URL queda en historiales y logs del túnel).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');

const PORT = process.env.PORT || 3001;
// Por defecto solo rechaza claves vacías (para no dejarte afuera si tu clave actual es corta).
// Recomendado: clave de 24+ caracteres y CONTROL_MIN_KEY_LEN=16.
const MIN_LEN = parseInt(process.env.CONTROL_MIN_KEY_LEN, 10) || 1;
const INTERNAL = crypto.randomBytes(16).toString('hex'); // marca de las consultas internas
const AUDIT_FILE = process.env.CONTROL_AUDIT_FILE || path.join(process.cwd(), 'logs', 'control-audit.log');
const ALLOW = String(process.env.CONTROL_IP_ALLOWLIST || '').split(',').map((s) => s.trim()).filter(Boolean);

const SENSITIVE = [
  /^\/api\/control\//, /^\/api\/admin\/(system|power|shell|sql|editor|maintenance|reset-password|audit-log|balance|airdrop|ban|freeze)/,
  /^\/api\/devices/, /^\/api\/video-url/, /^\/admin/, /^\/papucontrolxd/, /^\/agent\.(sh|ps1)/
];
const PANEL_PAGES = [/^\/admin/, /^\/papucontrolxd/, /^\/$/, /^\/index\.html$/, /^\/webs\/?/];

function ipOf(req) { return String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.ip || req.socket.remoteAddress || '').trim(); }

// ── límites de intentos ──
const perIp = new Map(); let global = { n: 0, reset: Date.now() + 3600000, blockedUntil: 0 };
function blocked(ip) {
  const now = Date.now();
  if (global.blockedUntil > now) return Math.ceil((global.blockedUntil - now) / 1000);
  const h = perIp.get(ip);
  return h && h.blockedUntil > now ? Math.ceil((h.blockedUntil - now) / 1000) : 0;
}
function fail(ip) {
  const now = Date.now();
  let h = perIp.get(ip);
  if (!h || h.reset < now) { h = { n: 0, reset: now + 900000, blockedUntil: 0 }; perIp.set(ip, h); }
  if (++h.n >= 5) h.blockedUntil = now + 900000;
  if (global.reset < now) global = { n: 0, reset: now + 3600000, blockedUntil: 0 };
  if (++global.n >= 30) global.blockedUntil = now + 900000;
}
const sweep = setInterval(() => { const now = Date.now(); for (const [k, v] of perIp) if (v.reset < now && v.blockedUntil < now) perIp.delete(k); }, 300000);
if (sweep.unref) sweep.unref();

// ── TOTP (RFC 6238) sin dependencias ──
function base32Decode(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '', out = [];
  for (const c of String(s).toUpperCase().replace(/=+$/, '').replace(/\s/g, '')) { const v = A.indexOf(c); if (v < 0) continue; bits += v.toString(2).padStart(5, '0'); }
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
function totpOk(secret, code) {
  code = String(code || '').replace(/\D/g, '');
  if (code.length !== 6) return false;
  const key = base32Decode(secret), step = Math.floor(Date.now() / 30000);
  for (const w of [-1, 0, 1]) {
    const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(step + w));
    const h = crypto.createHmac('sha1', key).update(buf).digest();
    const o = h[h.length - 1] & 15;
    const n = ((h.readUInt32BE(o) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
    if (crypto.timingSafeEqual(Buffer.from(n), Buffer.from(code))) return true;
  }
  return false;
}

// ── ¿la petición ya tiene sesión de PapuAdmin? (pregunta al propio backend) ──
const statusCache = new Map();
function hasControlSession(req) {
  const tok = req.get('x-control-token') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || '';
  const cookie = req.get('cookie') || '';
  if (!tok && !/pb_control=/.test(cookie)) return Promise.resolve(false);
  const ck = crypto.createHash('sha256').update(tok + '|' + cookie).digest('hex');
  const c = statusCache.get(ck);
  if (c && c.exp > Date.now()) return Promise.resolve(c.ok);
  return new Promise((resolve) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: '/api/control/status', method: 'GET',
      headers: { cookie, 'x-control-token': tok, authorization: tok ? 'Bearer ' + tok : '', 'x-control-guard': INTERNAL }, timeout: 4000 }, (resp) => {
      resp.resume();
      const ok = resp.statusCode === 200;
      statusCache.set(ck, { ok, exp: Date.now() + 60000 });
      if (statusCache.size > 500) statusCache.clear();
      resolve(ok);
    });
    r.on('error', () => resolve(false)); r.on('timeout', () => { r.destroy(); resolve(false); });
    r.end();
  });
}

function audit(req, res, startedAt) {
  try {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const detail = String(b.command || b.cmd || b.query || '').slice(0, 200);
    const line = JSON.stringify({ t: new Date(startedAt).toISOString(), ip: ipOf(req), m: req.method, p: req.originalUrl.split('?')[0],
      s: res.statusCode, ms: Date.now() - startedAt, ua: String(req.get('user-agent') || '').slice(0, 80), d: detail || undefined }) + '\n';
    fs.mkdirSync(path.dirname(AUDIT_FILE), { recursive: true });
    fs.appendFile(AUDIT_FILE, line, () => {});
  } catch (e) { /* nunca romper la petición por el log */ }
}

function allowed(ip) {
  if (!ALLOW.length) return true;
  const clean = ip.replace(/^::ffff:/, '');
  if (clean === '127.0.0.1' || clean === '::1') return true;
  return ALLOW.some((a) => a.endsWith('.') ? clean.startsWith(a) : clean === a);
}

module.exports = function controlGuard() {
  return async function (req, res, next) {
    if (req.get('x-control-guard') === INTERNAL) return next(); // consulta interna de hasControlSession (valor secreto por proceso)
    const p = req.path;
    const sensitive = SENSITIVE.some((r) => r.test(p));
    if (!sensitive && !PANEL_PAGES.some((r) => r.test(p))) return next();

    if (PANEL_PAGES.some((r) => r.test(p)) && !p.startsWith('/api/')) {
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
    }
    const ip = ipOf(req);
    if (sensitive) {
      const started = Date.now();
      res.on('finish', () => audit(req, res, started));
      if (!allowed(ip)) return res.status(403).json({ error: 'IP no permitida' });
    }

    if (process.env.CONTROL_DISALLOW_QUERY_TOKEN === '1' && req.query && req.query.token &&
        !/webcam|screen|stream|recordings|video/.test(p)) {
      return res.status(400).json({ error: 'No mandes la clave en la URL' });
    }

    // 1) inicio de sesión de PapuAdmin
    if (req.method === 'POST' && p === '/api/control/session') {
      const wait = blocked(ip);
      if (wait) return res.status(429).json({ error: 'Demasiados intentos. Espera ' + Math.ceil(wait / 60) + ' min.' });
      const tk = String((req.body || {}).token || '');
      if (tk.length < MIN_LEN) { fail(ip); return res.status(401).json({ error: 'Clave de control inválida' }); }
      if (process.env.CONTROL_TOTP_SECRET && !totpOk(process.env.CONTROL_TOTP_SECRET, (req.body || {}).otp)) {
        fail(ip);
        return res.status(401).json({ error: 'Falta el código de 2 pasos', otpRequired: true });
      }
      res.on('finish', () => { if (res.statusCode === 401 || res.statusCode === 403) fail(ip); });
      return next();
    }

    // 3) dispositivos y video-url: solo con sesión de PapuAdmin
    const deviceList = req.method === 'GET' && (/^\/api\/devices\/?$/.test(p) || /^\/api\/video-url/.test(p));
    const deviceDetail = process.env.CONTROL_PROTECT_DEVICE_DETAIL === '1' && req.method === 'GET' && /^\/api\/devices\/[^/]+\/?$/.test(p);
    if (deviceList || deviceDetail) {
      if (!(await hasControlSession(req))) return res.status(401).json({ error: 'Clave de control requerida' });
    }
    next();
  };
};
module.exports.totpOk = totpOk;
