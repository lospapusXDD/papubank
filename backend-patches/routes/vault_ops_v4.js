/**
 * PapusBank — Historial de bóvedas  ·  montado en /api/v4/vault-ops
 *   GET  /api/v4/vault-ops?scope=personal|clan|shared&vaultId=...&limit=30
 *   POST /api/v4/vault-ops { scope, vaultId, type, to, amount, note }
 * El frontend hablaba de una tabla vault_ops que nunca existió (el historial salía vacío).
 * Esta crea la tabla y solo deja ver/escribir el historial de bóvedas tuyas:
 *  - personal: vaultId = tu nick · clan: cualquiera lo ve, escribe cualquiera (depósitos)
 *  - shared: debes estar en vaults.members
 * Va en: src/routes/vault_ops_v4.js
 */
const router = require('express').Router();
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const ready = (async () => {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS vault_ops (
      id BIGSERIAL PRIMARY KEY, scope VARCHAR(12) NOT NULL, vault_id VARCHAR(80) NOT NULL,
      type VARCHAR(24) NOT NULL, by_nick VARCHAR(50) NOT NULL, to_nick VARCHAR(80),
      amount NUMERIC(20,2) NOT NULL DEFAULT 0, note VARCHAR(200), created_at TIMESTAMPTZ DEFAULT NOW())`);
    await pool.query('CREATE INDEX IF NOT EXISTS vault_ops_idx ON vault_ops(scope, vault_id, id DESC)');
    return true;
  } catch (e) { console.error('[vault_ops_v4] tabla:', e.message); return false; }
})();
router.use(async (req, res, next) => (await ready) ? next() : res.status(503).json({ error: 'Servicio no disponible' }));

async function canSee(user, scope, vaultId) {
  if (user.isAdmin) return true;
  if (scope === 'personal') return vaultId === user.nick;
  if (scope === 'clan') return vaultId === 'clan';
  if (scope === 'shared') {
    const r = await pool.query('SELECT members FROM vaults WHERE id = $1', [vaultId]);
    let m = r.rowCount ? r.rows[0].members : [];
    if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { m = []; } }
    return Array.isArray(m) && m.map(String).includes(user.nick);
  }
  return false;
}

router.get('/', requireAuth, async (req, res) => {
  const scope = String(req.query.scope || ''), vaultId = String(req.query.vaultId || '');
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
  try {
    if (!(await canSee(req.user, scope, vaultId))) return res.status(403).json({ error: 'Sin acceso a esa bóveda' });
    const r = await pool.query('SELECT id, scope, vault_id, type, by_nick, to_nick, amount, note, created_at FROM vault_ops WHERE scope = $1 AND vault_id = $2 ORDER BY id DESC LIMIT $3', [scope, vaultId, limit]);
    res.json(r.rows.map((o) => ({ id: o.id, scope: o.scope, vaultId: o.vault_id, type: o.type, by: o.by_nick, to: o.to_nick, amount: Number(o.amount), note: o.note, timestamp: o.created_at })));
  } catch (e) { console.error('[vault_ops_v4] get', e.message); res.status(500).json({ error: 'Error' }); }
});

router.post('/', requireAuth, async (req, res) => {
  const b = req.body || {};
  const scope = String(b.scope || ''), vaultId = String(b.vaultId || '').slice(0, 80);
  if (!['personal', 'clan', 'shared'].includes(scope) || !vaultId) return res.status(400).json({ error: 'Datos inválidos' });
  try {
    if (!(await canSee(req.user, scope, vaultId))) return res.status(403).json({ error: 'Sin acceso a esa bóveda' });
    const amount = Math.max(0, Math.min(1e12, Number(b.amount) || 0));
    await pool.query('INSERT INTO vault_ops (scope, vault_id, type, by_nick, to_nick, amount, note) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [scope, vaultId, String(b.type || 'op').slice(0, 24), req.user.nick, String(b.to || '').slice(0, 80), amount, String(b.note || '').slice(0, 200)]);
    res.json({ ok: true });
  } catch (e) { console.error('[vault_ops_v4] post', e.message); res.status(500).json({ error: 'Error' }); }
});

module.exports = router;
