/**
 * PapusBank v4 — utilidades compartidas por los módulos de backend-patches.
 * Va en: src/routes/_v4_common.js   (ver backend-patches/README.md)
 */
const crypto = require('crypto');

// Límite simple en memoria: key → { n, reset }
function makeLimiter({ windowMs, max }) {
  const hits = new Map();
  const t = setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, 60000);
  if (t.unref) t.unref();
  return function take(key) {
    const now = Date.now();
    let h = hits.get(key);
    if (!h || h.reset < now) { h = { n: 0, reset: now + windowMs }; hits.set(key, h); }
    h.n++;
    return { ok: h.n <= max, retryMs: Math.max(0, h.reset - now) };
  };
}

function clientIp(req) {
  // Detrás de Serveo la IP real llega en X-Forwarded-For (usar app.set('trust proxy', 1))
  return String(req.ip || (req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket?.remoteAddress || '').trim();
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8'), y = Buffer.from(String(b || ''), 'utf8');
  if (x.length !== y.length) { crypto.timingSafeEqual(x, x); return false; }
  return crypto.timingSafeEqual(x, y);
}

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

// Columnas reales de una tabla (para no adivinar camelCase vs snake_case)
const _colsCache = new Map();
async function tableColumns(pool, table) {
  if (_colsCache.has(table)) return _colsCache.get(table);
  const r = await pool.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1", [table]);
  const map = new Map(r.rows.map((x) => [x.column_name, x.data_type]));
  _colsCache.set(table, map);
  return map;
}
const qi = (name) => '"' + String(name).replace(/"/g, '""') + '"';

// Hash heredado del frontend (banking.js → hashPass). Se usa SOLO para seguir siendo
// compatible con el login actual; ver README (recomendación de migrar a scrypt/argon2).
function legacyHashPass(p, salt) {
  salt = salt || '';
  const salted = salt + p + salt.split('').reverse().join('');
  let h = 5381;
  for (let i = 0; i < salted.length; i++) h = ((h << 5) + h) ^ salted.charCodeAt(i);
  let h2 = 0x811c9dc5;
  for (let i = 0; i < salted.length; i++) h2 = Math.imul(h2 ^ salted.charCodeAt(i), 0x01000193);
  return 's2_' + (h >>> 0).toString(36) + (h2 >>> 0).toString(36) + salted.length.toString(36);
}

module.exports = { makeLimiter, clientIp, safeEqual, sha256, randomToken, tableColumns, qi, legacyHashPass };
