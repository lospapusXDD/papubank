/**
 * PapusBank — Sesiones sin hash  ·  montado en /api/v4/auth
 *   POST /api/v4/auth/session          (con JWT)   → { refreshToken }   token de renovación de 60 días
 *   POST /api/v4/auth/refresh          { refreshToken } → { accessToken, refreshToken }  (rota: el viejo deja de valer)
 *   POST /api/v4/auth/logout           { refreshToken } → { ok }
 *   POST /api/v4/auth/change-password  (con JWT) { oldPassword, newPassword } → { ok }
 *   POST /api/v4/auth/admin-reset-password (admin) { nick, password } → { ok }
 *
 * Los tokens de renovación se guardan como SHA-256 en la tabla nueva auth_refresh_tokens
 * (nunca en claro). El navegador ya no guarda el hash de la contraseña.
 *
 * IMPORTANTE (firma del JWT): este módulo necesita firmar JWT igual que src/routes/auth.js.
 * Intenta usar, en orden: una función exportada por ../middleware/auth (signAccessToken,
 * signToken, generateAccessToken o generateToken) y si no existe, jsonwebtoken con
 * process.env.JWT_SECRET y el payload { nick, isAdmin }. Revisa en tu auth.js con
 *   grep -rn "jwt.sign" src/
 * que el payload y la variable del secreto coincidan; si no, ajusta signAccessToken() abajo.
 *
 * Exporta también denyHashLogin(): middleware OPCIONAL que, con DISABLE_HASH_LOGIN=1,
 * rechaza POST /api/auth/login con { nick, hash } sin contraseña (el viejo auto-login).
 * Va en: src/routes/auth_v4.js
 */
const router = require('express').Router();
const pool = require('../config/db');
const authMw = require('../middleware/auth');
const { requireAuth } = authMw;
const { sha256, randomToken, makeLimiter, clientIp, tableColumns, qi, legacyHashPass } = require('./_v4_common');

const REFRESH_DAYS = parseInt(process.env.REFRESH_TOKEN_DAYS, 10) || 60;
const limiter = makeLimiter({ windowMs: 15 * 60 * 1000, max: 20 });

const ready = (async () => {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS auth_refresh_tokens (
      token_hash  CHAR(64) PRIMARY KEY,
      nick        VARCHAR(50) NOT NULL,
      device      VARCHAR(140),
      created_at  TIMESTAMPTZ DEFAULT NOW(),
      expires_at  TIMESTAMPTZ NOT NULL,
      revoked_at  TIMESTAMPTZ
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS auth_refresh_nick_idx ON auth_refresh_tokens(nick)');
    return true;
  } catch (e) { console.error('[auth_v4] tabla:', e.message); return false; }
})();
router.use(async (req, res, next) => (await ready) ? next() : res.status(503).json({ error: 'Servicio no disponible' }));

function signAccessToken(user) {
  for (const fn of ['signAccessToken', 'signToken', 'generateAccessToken', 'generateToken']) {
    if (typeof authMw[fn] === 'function') return authMw[fn](user);
  }
  const jwt = require('jsonwebtoken');
  const secret = process.env.JWT_SECRET || process.env.JWT_ACCESS_SECRET;
  if (!secret) throw new Error('Falta JWT_SECRET');
  return jwt.sign({ nick: user.nick, isAdmin: !!user.isAdmin, is_admin: !!user.isAdmin }, secret, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
}

async function issueRefresh(nick, device) {
  const tok = randomToken(32);
  await pool.query('INSERT INTO auth_refresh_tokens (token_hash, nick, device, expires_at) VALUES ($1, $2, $3, NOW() + ($4 || \' days\')::interval)',
    [sha256(tok), nick, String(device || '').slice(0, 140), String(REFRESH_DAYS)]);
  return tok;
}

router.post('/session', requireAuth, async (req, res) => {
  try { res.json({ refreshToken: await issueRefresh(req.user.nick, (req.body || {}).device) }); }
  catch (e) { console.error('[auth_v4] session', e.message); res.status(500).json({ error: 'No se pudo crear la sesión' }); }
});

router.post('/refresh', async (req, res) => {
  const lim = limiter('refresh|' + clientIp(req));
  if (!lim.ok) return res.status(429).json({ error: 'Demasiados intentos' });
  const tok = String((req.body || {}).refreshToken || '');
  if (tok.length < 20) return res.status(401).json({ error: 'Sesión vencida' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query('SELECT nick FROM auth_refresh_tokens WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() FOR UPDATE', [sha256(tok)]);
    if (!r.rowCount) { await client.query('ROLLBACK'); return res.status(401).json({ error: 'Sesión vencida' }); }
    const nick = r.rows[0].nick;
    const u = await client.query('SELECT nick, is_admin, banned FROM users WHERE nick = $1', [nick]);
    if (!u.rowCount || u.rows[0].banned === true) { await client.query('ROLLBACK'); return res.status(401).json({ error: 'Cuenta no disponible' }); }
    await client.query('UPDATE auth_refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1', [sha256(tok)]);
    await client.query('COMMIT');
    const accessToken = signAccessToken({ nick, isAdmin: u.rows[0].is_admin === true });
    const refreshToken = await issueRefresh(nick, req.get('user-agent'));
    res.json({ accessToken, refreshToken });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[auth_v4] refresh', e.message);
    res.status(500).json({ error: 'No se pudo renovar la sesión' });
  } finally { client.release(); }
});

router.post('/logout', async (req, res) => {
  const tok = String((req.body || {}).refreshToken || '');
  if (tok) await pool.query('UPDATE auth_refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1', [sha256(tok)]).catch(() => {});
  res.json({ ok: true });
});

async function saltColumn() {
  const cols = await tableColumns(pool, 'users');
  return ['hash_salt', 'hashSalt', 'hashsalt'].find((c) => cols.has(c)) || null;
}
async function setPassword(nick, password) {
  const sc = await saltColumn();
  const u = await pool.query('SELECT nick' + (sc ? ', ' + qi(sc) + ' AS salt' : '') + ' FROM users WHERE nick = $1', [nick]);
  if (!u.rowCount) return false;
  const salt = (u.rows[0].salt) || nick;
  await pool.query('UPDATE users SET hash = $1 WHERE nick = $2', [legacyHashPass(password, salt), nick]);
  // Al cambiar la contraseña se cierran las demás sesiones guardadas
  await pool.query('UPDATE auth_refresh_tokens SET revoked_at = NOW() WHERE nick = $1 AND revoked_at IS NULL', [nick]);
  return true;
}

router.post('/change-password', requireAuth, async (req, res) => {
  const nick = req.user.nick;
  const lim = limiter('chpass|' + nick);
  if (!lim.ok) return res.status(429).json({ error: 'Demasiados intentos, espera unos minutos' });
  const { oldPassword, newPassword } = req.body || {};
  if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 200) return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres' });
  try {
    const sc = await saltColumn();
    const u = await pool.query('SELECT hash' + (sc ? ', ' + qi(sc) + ' AS salt' : '') + ' FROM users WHERE nick = $1', [nick]);
    if (!u.rowCount) return res.status(404).json({ error: 'Usuario no encontrado' });
    const salt = u.rows[0].salt || nick;
    if (legacyHashPass(String(oldPassword || ''), salt) !== u.rows[0].hash) return res.status(401).json({ error: 'Contraseña actual incorrecta' });
    await setPassword(nick, newPassword);
    res.json({ ok: true });
  } catch (e) { console.error('[auth_v4] change-password', e.message); res.status(500).json({ error: 'No se pudo cambiar la contraseña' }); }
});

router.post('/admin-reset-password', requireAuth, async (req, res) => {
  if (!req.user.isAdmin) return res.status(403).json({ error: 'Solo admins' });
  const nick = String((req.body || {}).nick || '').trim().toLowerCase();
  const password = (req.body || {}).password;
  if (!nick || typeof password !== 'string' || password.length < 4) return res.status(400).json({ error: 'Datos inválidos' });
  try {
    if (!(await setPassword(nick, password))) return res.status(404).json({ error: 'Usuario no encontrado' });
    console.log('[auth_v4] reset de contraseña', nick, 'por', req.user.nick);
    res.json({ ok: true });
  } catch (e) { console.error('[auth_v4] admin-reset', e.message); res.status(500).json({ error: 'No se pudo resetear' }); }
});

function denyHashLogin(req, res, next) {
  if (process.env.DISABLE_HASH_LOGIN !== '1') return next();
  if (req.method === 'POST' && /\/auth\/login\/?$/.test(req.originalUrl.split('?')[0])) {
    const b = req.body || {};
    if (b.hash && !b.password) return res.status(401).json({ error: 'Inicia sesión con tu contraseña' });
  }
  next();
}

module.exports = router;
module.exports.denyHashLogin = denyHashLogin;
