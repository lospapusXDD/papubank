/**
 * PapusBank — Movimientos de dinero atómicos  ·  montado en /api/v4/atomic
 *   POST /api/v4/atomic/batch { ops:[{ col, id, inc:{ campo: delta } }], reason }
 *
 * Reemplaza el "leer → sumar en el navegador → PUT" del puente viejo. Todo el lote va en
 * UNA transacción: o se aplican todos los cambios o ninguno, sin saldo negativo.
 *
 * Reglas (para que nadie pueda inventarse plata desde la consola del navegador):
 *  - Tablas/campos permitidos: ver ALLOWED. Los campos que no existan en tu BD se rechazan.
 *  - Dinero (PPC: balance, vault_balance, vaults.balance · P-USD: pusd_balance, balance_usd):
 *      · Solo puedes RESTAR de tu propia cuenta o de una bóveda de la que eres miembro
 *        (la bóveda "clan" solo la vacían admins).
 *      · Puedes SUMAR a otros solo si en el mismo lote sale la misma plata de lo tuyo
 *        (por moneda, la suma total del lote debe ser <= 0).
 *      · Si el lote CREA dinero (recompensas, bonos, logros…), solo puede ir a tu propia
 *        cuenta y tiene un tope diario por usuario (V4_SELF_REWARD_DAILY_CAP PPC, def. 250000;
 *        V4_SELF_REWARD_DAILY_CAP_USD P-USD, def. 50). Queda registrado en money_audit.
 *  - Contadores (xp, total_in, pm_sent…): solo en tus propios documentos, |delta| <= 1000.
 *  - Admins: pueden todo (igual atómico y sin saldos negativos).
 *  - Cuenta congelada (bank_accounts.frozen) no puede pagar.
 *  - V4_ATOMIC_STRICT=0 desactiva la regla "no restar de otros" (modo compatibilidad para
 *    funciones viejas como el split de cuentas o préstamos P2P; NO recomendado).
 * Va en: src/routes/atomic_v4.js
 */
const router = require('express').Router();
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { tableColumns, qi } = require('./_v4_common');

const MONEY = {
  bank_accounts: { balance: 'PPC', vault_balance: 'PPC', balance_usd: 'USD' },
  users: { pusd_balance: 'USD' },
  vaults: { balance: 'PPC' }
};
const COUNTERS = {
  bank_accounts: ['total_in', 'total_out', 'tx_count', 'totalIn', 'totalOut', 'txCount'],
  users: ['xp', 'level', 'board_posts', 'pm_sent', 'comments_written', 'jjk_wins', 'login_count', 'loansPaid', 'loans_paid',
          'mgWins', 'mgStreak', 'votedPolls', 'failedTransferStreak', 'karma'],
  vaults: []
};
const KEY = { bank_accounts: 'nick', users: 'nick', vaults: 'id' };
const CAP = { PPC: Number(process.env.V4_SELF_REWARD_DAILY_CAP) || 250000, USD: Number(process.env.V4_SELF_REWARD_DAILY_CAP_USD) || 50 };
const STRICT = process.env.V4_ATOMIC_STRICT !== '0';

const ready = (async () => {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS money_audit (
      id BIGSERIAL PRIMARY KEY, nick VARCHAR(50) NOT NULL, reason VARCHAR(120),
      ops JSONB NOT NULL, minted_ppc NUMERIC(20,2) DEFAULT 0, minted_usd NUMERIC(20,2) DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW())`);
    await pool.query('CREATE INDEX IF NOT EXISTS money_audit_nick_idx ON money_audit(nick, created_at DESC)');
    return true;
  } catch (e) { console.error('[atomic_v4] tabla:', e.message); return false; }
})();

/**
 * Valida un lote SIN tocar la BD (función pura, se puede probar aparte).
 * ctx: { nick, isAdmin, vaultMembers: { [vaultId]: [nicks] } }
 * → { ok:true, minted:{PPC,USD} } | { ok:false, status, error }
 */
function planBatch(ops, ctx) {
  if (!Array.isArray(ops) || !ops.length || ops.length > 6) return { ok: false, status: 400, error: 'Lote inválido' };
  const net = { PPC: 0, USD: 0 };
  const creditsToOthers = { PPC: 0, USD: 0 };
  for (const op of ops) {
    const col = op && op.col, id = String((op && op.id) || '');
    if (!MONEY[col] || !id || id.length > 80) return { ok: false, status: 400, error: 'Destino inválido' };
    const inc = (op && op.inc) || {};
    const fields = Object.keys(inc);
    if (!fields.length || fields.length > 6) return { ok: false, status: 400, error: 'Sin cambios' };
    const own = (col === 'vaults') ? false : id === ctx.nick;
    const member = col === 'vaults' && Array.isArray(ctx.vaultMembers[id]) && ctx.vaultMembers[id].includes(ctx.nick);
    for (const f of fields) {
      const d = Number(inc[f]);
      if (!Number.isFinite(d) || d === 0 || Math.abs(d) > 1e12) return { ok: false, status: 400, error: 'Monto inválido' };
      const cur = MONEY[col][f];
      if (cur) {
        net[cur] += d;
        if (d < 0 && !ctx.isAdmin) {
          if (col === 'vaults') {
            if (id === 'clan' || !member) return { ok: false, status: 403, error: 'No puedes sacar de esa bóveda' };
          } else if (!own && STRICT) return { ok: false, status: 403, error: 'Solo puedes pagar con tu propia cuenta' };
        }
        if (d > 0 && !own) creditsToOthers[cur] += d;
      } else if ((COUNTERS[col] || []).includes(f)) {
        // total_in / tx_count del que RECIBE plata en el mismo op (p. ej. retiro de bóveda hacia otro)
        const creditInSameOp = Object.entries(inc).some(([g, v]) => MONEY[col][g] && Number(v) > 0);
        if (!own && creditInSameOp && ['total_in', 'totalIn', 'tx_count', 'txCount'].includes(f) && d > 0) continue;
        if (!ctx.isAdmin && (!own || Math.abs(d) > 1000)) {
          // Única excepción: dar ±1 de karma a otro usuario
          if (!(col === 'users' && f === 'karma' && Math.abs(d) === 1)) return { ok: false, status: 403, error: 'Campo no permitido' };
        }
      } else return { ok: false, status: 400, error: 'Campo no permitido: ' + f };
    }
  }
  const minted = { PPC: Math.max(0, net.PPC), USD: Math.max(0, net.USD) };
  if (!ctx.isAdmin) {
    for (const cur of ['PPC', 'USD']) {
      // Si el lote crea dinero, no puede ir a otros (solo a tu propia cuenta)
      if (minted[cur] > 0 && creditsToOthers[cur] > 0 && net[cur] > 0) return { ok: false, status: 403, error: 'No puedes crear dinero para otros' };
      if (minted[cur] > CAP[cur]) return { ok: false, status: 403, error: 'Recompensa por encima del tope diario' };
    }
  }
  return { ok: true, minted };
}

router.post('/batch', requireAuth, async (req, res) => {
  if (!(await ready)) return res.status(503).json({ error: 'Servicio no disponible' });
  const nick = req.user.nick, isAdmin = !!req.user.isAdmin;
  const body = req.body || {};
  const ops = Array.isArray(body.ops) ? body.ops : [];
  const client = await pool.connect();
  try {
    // Miembros de las bóvedas involucradas
    const vaultIds = [...new Set(ops.filter((o) => o && o.col === 'vaults').map((o) => String(o.id)))];
    const vaultMembers = {};
    for (const vid of vaultIds) {
      const r = await client.query('SELECT members FROM vaults WHERE id = $1', [vid]);
      let m = r.rowCount ? r.rows[0].members : [];
      if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { m = m.replace(/[{}"]/g, '').split(','); } }
      vaultMembers[vid] = Array.isArray(m) ? m.map(String) : [];
    }
    const plan = planBatch(ops, { nick, isAdmin, vaultMembers });
    if (!plan.ok) return res.status(plan.status).json({ error: plan.error });

    await client.query('BEGIN');
    // Tope diario de dinero creado (recompensas) por usuario
    if (!isAdmin && (plan.minted.PPC > 0 || plan.minted.USD > 0)) {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['money_audit:' + nick]);
      const s = await client.query("SELECT COALESCE(SUM(minted_ppc),0) AS p, COALESCE(SUM(minted_usd),0) AS u FROM money_audit WHERE nick = $1 AND created_at > NOW() - INTERVAL '24 hours'", [nick]);
      if (Number(s.rows[0].p) + plan.minted.PPC > CAP.PPC || Number(s.rows[0].u) + plan.minted.USD > CAP.USD) {
        await client.query('ROLLBACK');
        return res.status(429).json({ error: 'Llegaste al tope diario de recompensas' });
      }
    }
    // Orden fijo para evitar bloqueos cruzados entre dos lotes
    const sorted = ops.slice().sort((a, b) => (a.col + '/' + a.id).localeCompare(b.col + '/' + b.id));
    const result = {};
    for (const op of sorted) {
      const cols = await tableColumns(pool, op.col);
      const key = KEY[op.col];
      const incs = Object.entries(op.inc).filter(([f]) => cols.has(f));
      if (incs.length !== Object.keys(op.inc).length) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Campo inexistente en ' + op.col }); }
      // Cuenta congelada no puede pagar
      if (op.col === 'bank_accounts' && cols.has('frozen') && incs.some(([f, d]) => MONEY.bank_accounts[f] && Number(d) < 0)) {
        const fz = await client.query('SELECT frozen FROM bank_accounts WHERE nick = $1 FOR UPDATE', [op.id]);
        if (fz.rowCount && fz.rows[0].frozen === true && !isAdmin) { await client.query('ROLLBACK'); return res.status(423).json({ error: 'Cuenta congelada' }); }
      }
      const sets = [], conds = [], params = [String(op.id)];
      for (const [f, d] of incs) {
        params.push(Number(d));
        const p = '$' + params.length;
        sets.push(qi(f) + ' = COALESCE(' + qi(f) + ', 0) + ' + p);
        if (MONEY[op.col][f] && Number(d) < 0) conds.push('COALESCE(' + qi(f) + ', 0) + ' + p + ' >= 0');
      }
      const sql = 'UPDATE ' + qi(op.col) + ' SET ' + sets.join(', ') + ' WHERE ' + qi(key) + ' = $1' + (conds.length ? ' AND ' + conds.join(' AND ') : '') +
                  ' RETURNING ' + incs.map(([f]) => qi(f)).join(', ');
      const r = await client.query(sql, params);
      if (!r.rowCount) {
        await client.query('ROLLBACK');
        const exists = await pool.query('SELECT 1 FROM ' + qi(op.col) + ' WHERE ' + qi(key) + ' = $1', [String(op.id)]);
        return res.status(exists.rowCount ? 409 : 404).json({ error: exists.rowCount ? 'Saldo insuficiente' : 'No existe ' + op.col + '/' + op.id });
      }
      result[op.col + '/' + op.id] = r.rows[0];
    }
    await client.query('INSERT INTO money_audit (nick, reason, ops, minted_ppc, minted_usd) VALUES ($1, $2, $3, $4, $5)',
      [nick, String(body.reason || '').slice(0, 120), JSON.stringify(ops), plan.minted.PPC, plan.minted.USD]);
    await client.query('COMMIT');
    res.json({ ok: true, result });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[atomic_v4]', e.message);
    res.status(500).json({ error: 'No se pudo completar la operación' });
  } finally { client.release(); }
});

module.exports = router;
module.exports.planBatch = planBatch;
