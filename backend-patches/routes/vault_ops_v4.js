/**
 * PapusBank — Historial de bóvedas  ·  montado en /api/v4/vault-ops
 *   GET  /api/v4/vault-ops?scope=personal|clan|shared&vaultId=...&limit=30
 *   POST /api/v4/vault-ops { scope, vaultId, type, to, amount, note }
 *
 * Versión 3 (22-dic-2026). Usa la tabla vault_ops QUE YA EXISTE
 *   (id, vault_id, nick, type, amount, note, created_at), la misma que llenan
 *   vault.js, core_plus.js, bridge.js, flores_plus.js y el redondeo.
 *  - No crea, no altera y no indexa nada: solo SELECT (e INSERT si hace falta).
 *    Así no hace falta ser dueño de la tabla.
 *  - Si la tabla no se puede leer, reintenta cada 30 s en vez de quedarse en 503.
 * Va en: src/routes/vault_ops_v4.js
 */
const router = require('express').Router();
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');

// El servidor guarda vault_ops.vault_id tal cual: personal = nick del dueño,
// clan = 'clan', shared = vaults.id. canSee ya valida el vaultId, así que se usa igual.
function dbVaultId(scope, vaultId) {
  if (scope === 'clan') return 'clan';
  return vaultId;
}

// Las rutas del servidor (vault.js, core_plus.js, bridge.js) ya insertan cada
// depósito y retiro en vault_ops. El POST de la web no inserta, para no duplicar.
const POST_INSERTS = false;

let ok = false, pending = null, lastTry = 0;
function ready() {
  if (ok) return Promise.resolve(true);
  if (pending) return pending;
  if (lastTry && Date.now() - lastTry < 30000) return Promise.resolve(false);
  lastTry = Date.now();
  pending = pool.query('SELECT id, vault_id, nick, type, amount, note, created_at FROM vault_ops LIMIT 0')
    .then(() => { ok = true; console.log('[vault_ops_v4] tabla lista'); return true; })
    .catch((e) => { console.error('[vault_ops_v4] tabla:', e.code || '', e.message); return false; })
    .finally(() => { pending = null; });
  return pending;
}
ready();
router.use(async (req, res, next) => (await ready()) ? next() : res.status(503).json({ error: 'Servicio no disponible' }));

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
  const scope = String(req.query.scope || ''), vaultId = String(req.query.vaultId || req.query.vault_id || '');
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
  if (!['personal', 'clan', 'shared'].includes(scope) || !vaultId) return res.status(400).json({ error: 'Datos inválidos' });
  try {
    if (!(await canSee(req.user, scope, vaultId))) return res.status(403).json({ error: 'Sin acceso a esa bóveda' });
    const r = await pool.query('SELECT id, vault_id, nick, type, amount, note, created_at FROM vault_ops WHERE vault_id = $1 ORDER BY id DESC LIMIT $2', [dbVaultId(scope, vaultId), limit]);
    res.json(r.rows.map((o) => ({ id: o.id, scope, vaultId, type: o.type, by: o.nick, to: null, amount: Number(o.amount), note: o.note, timestamp: o.created_at })));
  } catch (e) { console.error('[vault_ops_v4] get', e.code || '', e.message); res.status(500).json({ error: 'Error' }); }
});

router.post('/', requireAuth, async (req, res) => {
  const b = req.body || {};
  const scope = String(b.scope || ''), vaultId = String(b.vaultId || b.vault_id || '').slice(0, 80);
  if (!['personal', 'clan', 'shared'].includes(scope) || !vaultId) return res.status(400).json({ error: 'Datos inválidos' });
  try {
    if (!(await canSee(req.user, scope, vaultId))) return res.status(403).json({ error: 'Sin acceso a esa bóveda' });
    if (!POST_INSERTS) return res.json({ ok: true, stored: false });
    const amount = Math.max(0, Math.min(1e12, Number(b.amount) || 0));
    await pool.query('INSERT INTO vault_ops (vault_id, nick, type, amount, note, created_at) VALUES ($1,$2,$3,$4,$5,NOW())',
      [dbVaultId(scope, vaultId), req.user.nick, String(b.type || 'op').slice(0, 24), amount, String(b.note || '').slice(0, 200)]);
    res.json({ ok: true, stored: true });
  } catch (e) { console.error('[vault_ops_v4] post', e.code || '', e.message); res.status(500).json({ error: 'Error' }); }
});

module.exports = router;
