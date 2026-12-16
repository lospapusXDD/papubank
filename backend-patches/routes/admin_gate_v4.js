/**
 * PapusBank — Clave maestra del panel admin de la app (God Mode)  ·  montado en /api/v4/admin-gate
 *   POST /api/v4/admin-gate/unlock { key }  → { ok:true, token, expiresIn }   (solo cuentas admin)
 *   POST /api/v4/admin-gate/lock            → { ok:true }
 * La clave NO está en el código. Configurar en el .env UNA de estas:
 *   ADMIN_PANEL_KEY_SCRYPT = "<salt_hex>:<hash_hex>"   (recomendado; ver README para generarla)
 *   ADMIN_PANEL_KEY        = "<frase larga>"           (más simple)
 * Límite: 5 intentos fallidos por cuenta+IP → bloqueo de 15 min. Cada intento queda en el log.
 *
 * Además exporta requireAdminPanel(): middleware OPCIONAL para exigir la cabecera
 * X-Admin-Panel (token de este módulo) en las rutas de admin de la app. Ver README
 * (variable ADMIN_PANEL_ENFORCE=1). Las peticiones de PapuAdmin (X-Control-Token) no se tocan.
 * Va en: src/routes/admin_gate_v4.js
 */
const crypto = require('crypto');
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { makeLimiter, clientIp, safeEqual, randomToken } = require('./_v4_common');

const TTL_MS = 30 * 60 * 1000;
const tokens = new Map(); // token → { nick, exp }
const fails = makeLimiter({ windowMs: 15 * 60 * 1000, max: 5 });
const sweep = setInterval(() => { const now = Date.now(); for (const [k, v] of tokens) if (v.exp < now) tokens.delete(k); }, 60000);
if (sweep.unref) sweep.unref();

function checkKey(key) {
  key = String(key || '');
  if (key.length < 8 || key.length > 256) return false;
  const sc = process.env.ADMIN_PANEL_KEY_SCRYPT;
  if (sc && sc.includes(':')) {
    const [saltHex, hashHex] = sc.split(':');
    const got = crypto.scryptSync(key, Buffer.from(saltHex, 'hex'), 32).toString('hex');
    return safeEqual(got, hashHex);
  }
  const plain = process.env.ADMIN_PANEL_KEY;
  if (plain) return safeEqual(key, plain);
  return false;
}

router.post('/unlock', requireAuth, (req, res) => {
  if (!req.user.isAdmin) return res.status(403).json({ error: 'Solo admins' });
  if (!process.env.ADMIN_PANEL_KEY_SCRYPT && !process.env.ADMIN_PANEL_KEY)
    return res.status(503).json({ error: 'Falta configurar ADMIN_PANEL_KEY en el servidor' });
  const k = req.user.nick + '|' + clientIp(req);
  const ok = checkKey((req.body || {}).key);
  console.log('[admin-gate]', new Date().toISOString(), req.user.nick, clientIp(req), ok ? 'OK' : 'FALLO');
  if (!ok) {
    const lim = fails(k);
    if (!lim.ok) return res.status(429).json({ error: 'Demasiados intentos. Espera ' + Math.ceil(lim.retryMs / 60000) + ' min.' });
    return res.status(401).json({ ok: false, error: 'Clave incorrecta.' });
  }
  const token = randomToken(24);
  tokens.set(token, { nick: req.user.nick, exp: Date.now() + TTL_MS });
  res.json({ ok: true, token, expiresIn: TTL_MS / 1000 });
});

router.post('/lock', requireAuth, (req, res) => {
  const t = req.get('X-Admin-Panel');
  if (t) tokens.delete(t);
  res.json({ ok: true });
});

function requireAdminPanel(req, res, next) {
  if (process.env.ADMIN_PANEL_ENFORCE !== '1') return next();
  if (req.get('X-Control-Token')) return next(); // PapuAdmin: lo valida su propia lógica
  const t = req.get('X-Admin-Panel');
  const s = t && tokens.get(t);
  if (!s || s.exp < Date.now()) return res.status(401).json({ error: 'Desbloquea el panel con la clave maestra' });
  if (req.user && req.user.nick && s.nick !== req.user.nick) return res.status(401).json({ error: 'Token de panel de otra cuenta' });
  s.exp = Date.now() + TTL_MS; // renovación por uso
  next();
}

module.exports = router;
module.exports.requireAdminPanel = requireAdminPanel;
