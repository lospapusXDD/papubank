/**
 * PapusBank — Notificaciones solo del destinatario  ·  montado en /api/v4/notifications
 *   GET /api/v4/notifications/mine  → las notificaciones dirigidas a tu nick (+ las globales)
 * Antes GET /api/notifications devolvía la bandeja de TODOS (incluidos códigos de verificación
 * de otros usuarios) y el navegador filtraba. Aquí filtra el servidor.
 * Detecta la columna del destinatario entre: nick, to_nick, to, recipient, user_nick.
 *
 * Exporta restrictLegacyList(): middleware OPCIONAL (RESTRICT_NOTIFICATIONS=1) que deja
 * GET /api/notifications (lista completa) solo a admins.
 * Va en: src/routes/notifications_v4.js
 */
const router = require('express').Router();
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { tableColumns, qi } = require('./_v4_common');

router.get('/mine', requireAuth, async (req, res) => {
  try {
    const cols = await tableColumns(pool, 'notifications');
    const rc = ['nick', 'to_nick', 'to', 'recipient', 'user_nick'].find((c) => cols.has(c));
    if (!rc) return res.status(500).json({ error: 'La tabla notifications no tiene columna de destinatario' });
    const order = cols.has('created_at') ? 'created_at' : (cols.has('timestamp') ? 'timestamp' : 'id');
    const r = await pool.query('SELECT * FROM notifications WHERE lower(' + qi(rc) + '::text) = lower($1) OR ' + qi(rc) + "::text = '*' ORDER BY " + qi(order) + ' DESC LIMIT 100', [req.user.nick]);
    res.json(r.rows);
  } catch (e) { console.error('[notifications_v4]', e.message); res.status(500).json({ error: 'Error' }); }
});

function restrictLegacyList(req, res, next) {
  if (process.env.RESTRICT_NOTIFICATIONS !== '1') return next();
  if (req.method === 'GET' && (req.path === '/' || req.path === '')) {
    return requireAuth(req, res, () => req.user && req.user.isAdmin ? next() : res.status(403).json({ error: 'Usa /api/v4/notifications/mine' }));
  }
  next();
}

module.exports = router;
module.exports.restrictLegacyList = restrictLegacyList;
