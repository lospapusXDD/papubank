/**
 * PapusBank — Exchange v3  ·  montado en /api/v3/exchange  (ver backend-v3/DEPLOY.md)
 *   GET  /api/v3/exchange/state   saldos PPC / P-USD, tasa, límites, historial propio
 *   POST /api/v3/exchange/swap    { from: 'PPC'|'PUSD', amount: "123.45" }
 * La tasa es fija (1 P-USD = 10.000 PPC, igual que antes). Toda la aritmética se hace en NUMERIC de Postgres
 * (los saldos de P-USD pasan de 2^53), con las dos filas bloqueadas en la misma transacción.
 * No crea tablas. Usa bank_accounts.balance, users.pusd_balance y transactions (tipo 'Exchange').
 */
const router = require('express').Router();
const pool   = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const RATE = 10000;                 // PPC por 1 P-USD
const MIN_PPC = 100;                // = 0,01 P-USD
const MAX_PPC = '1000000000000000'; // 1e15 PPC por operación
const MAX_PUSD = '100000000000';    // 1e11 P-USD por operación
const CEIL = '999999999999999999';  // NUMERIC(20,2) admite < 1e18

const hits = new Map();
function limit(req, res, next) {
  const k = req.user.nick, now = Date.now();
  const h = (hits.get(k) || []).filter((t) => now - t < 10000);
  if (h.length >= 8) return res.status(429).json({ error: 'Muy rápido. Espera unos segundos.' });
  h.push(now); hits.set(k, h); next();
}

async function history(nick) {
  const r = await pool.query(
    "SELECT id, from_nick, to_nick, amount, note, created_at FROM transactions WHERE type='Exchange' AND (from_nick=$1 OR to_nick=$1) ORDER BY id DESC LIMIT 12", [nick]);
  return r.rows.map((t) => ({ id: String(t.id), dir: t.from_nick === nick ? 'PPC>PUSD' : 'PUSD>PPC', ppc: t.amount, note: t.note, at: t.created_at }));
}

router.get('/state', requireAuth, async (req, res) => {
  try {
    const nick = req.user.nick;
    const [a, u, h] = await Promise.all([
      pool.query('SELECT balance::text AS balance, frozen FROM bank_accounts WHERE nick=$1', [nick]),
      pool.query('SELECT COALESCE(pusd_balance,0)::text AS pusd FROM users WHERE nick=$1', [nick]),
      history(nick),
    ]);
    res.json({
      rate: RATE, minPPC: MIN_PPC, minPUSD: 0.01,
      ppc: a.rows[0] ? a.rows[0].balance : '0', pusd: u.rows[0] ? u.rows[0].pusd : '0',
      frozen: !!(a.rows[0] && a.rows[0].frozen), history: h,
    });
  } catch (e) { console.error('[v3 exchange/state]', e); res.status(500).json({ error: 'Error interno' }); }
});

router.post('/swap', requireAuth, limit, async (req, res) => {
  const nick = req.user.nick;
  const from = String((req.body || {}).from || '').toUpperCase();
  const raw = String((req.body || {}).amount ?? '').trim();
  if (from !== 'PPC' && from !== 'PUSD') return res.status(400).json({ error: 'Moneda inválida' });
  const re = from === 'PPC' ? /^\d{1,16}$/ : /^\d{1,12}(\.\d{1,2})?$/;
  if (!re.test(raw)) return res.status(400).json({ error: from === 'PPC' ? 'Monto inválido (PPC enteros)' : 'Monto inválido (máx. 2 decimales)' });

  const client = await pool.connect();
  try {
    // Validación y conversión exactas en NUMERIC
    const q = await client.query(
      `SELECT ($1::numeric) AS amt,
              (CASE WHEN $2='PPC' THEN floor($1::numeric / 100) / 100 ELSE $1::numeric END)::numeric(20,2) AS pusd,
              (CASE WHEN $2='PPC' THEN floor($1::numeric / 100) * 100 ELSE round($1::numeric * 100) * 100 END)::numeric(20,0) AS ppc`,
      [raw, from]);
    const { pusd, ppc } = q.rows[0];
    const chk = await client.query(
      'SELECT ($1::numeric >= $3::numeric) AS okmin, ($1::numeric <= $4::numeric) AS okmax, ($2::numeric > 0) AS pos, ($5::numeric <= $6::numeric) AS okpmax',
      [ppc, pusd, MIN_PPC, MAX_PPC, pusd, MAX_PUSD]);
    const c = chk.rows[0];
    if (!c.okmin || !c.pos) return res.status(400).json({ error: 'El mínimo es 100 PPC (0,01 P-USD)' });
    if (!c.okmax || !c.okpmax) return res.status(400).json({ error: 'Monto demasiado grande para una sola operación' });

    await client.query('BEGIN');
    const acc = await client.query('SELECT balance, frozen FROM bank_accounts WHERE nick=$1 FOR UPDATE', [nick]);
    const usr = await client.query('SELECT COALESCE(pusd_balance,0) AS pusd FROM users WHERE nick=$1 FOR UPDATE', [nick]);
    if (!acc.rows.length || !usr.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Tu cuenta no existe' }); }
    if (acc.rows[0].frozen) { await client.query('ROLLBACK'); return res.status(403).json({ error: 'Tu cuenta está congelada' }); }

    let upd;
    if (from === 'PPC') {
      const ok = await client.query('SELECT ($1::numeric >= $2::numeric) AS enough, ($3::numeric + $4::numeric <= $5::numeric) AS fits',
        [acc.rows[0].balance, ppc, usr.rows[0].pusd, pusd, CEIL]);
      if (!ok.rows[0].enough) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Saldo de PPC insuficiente' }); }
      if (!ok.rows[0].fits) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Tu saldo de P-USD llegaría al máximo permitido' }); }
      const b = await client.query('UPDATE bank_accounts SET balance=balance-$1::numeric, total_out=total_out+$1::numeric, tx_count=tx_count+1 WHERE nick=$2 RETURNING balance::text', [ppc, nick]);
      const p = await client.query('UPDATE users SET pusd_balance=COALESCE(pusd_balance,0)+$1::numeric WHERE nick=$2 RETURNING pusd_balance::text', [pusd, nick]);
      await client.query("INSERT INTO transactions (type,from_nick,to_nick,amount,note,created_at) VALUES('Exchange',$1,'Exchange',$2::numeric,$3,NOW())",
        [nick, ppc, `Cambio PPC → ${pusd} P-USD`]);
      upd = { ppc: b.rows[0].balance, pusd: p.rows[0].pusd_balance };
    } else {
      const ok = await client.query('SELECT ($1::numeric >= $2::numeric) AS enough, ($3::numeric + $4::numeric <= $5::numeric) AS fits',
        [usr.rows[0].pusd, pusd, acc.rows[0].balance, ppc, CEIL]);
      if (!ok.rows[0].enough) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Saldo de P-USD insuficiente' }); }
      if (!ok.rows[0].fits) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Tu saldo de PPC llegaría al máximo permitido' }); }
      const p = await client.query('UPDATE users SET pusd_balance=pusd_balance-$1::numeric WHERE nick=$2 RETURNING pusd_balance::text', [pusd, nick]);
      const b = await client.query('UPDATE bank_accounts SET balance=balance+$1::numeric, total_in=total_in+$1::numeric, tx_count=tx_count+1 WHERE nick=$2 RETURNING balance::text', [ppc, nick]);
      await client.query("INSERT INTO transactions (type,from_nick,to_nick,amount,note,created_at) VALUES('Exchange','Exchange',$1,$2::numeric,$3,NOW())",
        [nick, ppc, `Cambio ${pusd} P-USD → PPC`]);
      upd = { ppc: b.rows[0].balance, pusd: p.rows[0].pusd_balance };
    }
    await client.query('COMMIT');
    res.json({ ok: true, from, paid: from === 'PPC' ? String(ppc) : String(pusd), got: from === 'PPC' ? String(pusd) : String(ppc), ...upd });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('[v3 exchange/swap]', e); res.status(500).json({ error: 'Error interno' });
  } finally { client.release(); }
});

module.exports = router;
