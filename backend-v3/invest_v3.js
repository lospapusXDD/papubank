/**
 * PapusBank — Inversiones v3  ·  montado en /api/v3/invest  (ver backend-v3/DEPLOY.md)
 *   GET  /api/v3/invest/state      planes, posiciones abiertas (valor al momento), historial, saldo
 *   POST /api/v3/invest/open       { plan, amount }
 *   POST /api/v3/invest/claim      { id }   cobra una inversión a plazo ya vencida (o una vieja vencida)
 *   POST /api/v3/invest/withdraw   { id }   Flex: retira capital + interés · plazo fijo: ruptura anticipada (-5 % del capital, sin interés)
 * Usa la tabla existente `investments` (no la altera). Las filas nuevas llevan type='v3'.
 * Las inversiones viejas que existían al desplegar se marcan una sola vez con data.legacy=true y se pueden cobrar
 * al vencer por su expected_return. Las que se creen después por la ruta vieja (sin pagar) no se reconocen.
 */
const router = require('express').Router();
const pool   = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const DAY = 86400000;
const PLANS = [
  { id: 'flex',        name: 'Flex',        kind: 'flex',  daily: 0.0025, maxDays: 30, min: 100,  desc: 'Retiras cuando quieras. Interés diario, se acumula hasta 30 días.' },
  { id: 'low_risk',    name: 'Escudo',      kind: 'fixed', term: 7,  rate: 0.05, min: 200,  desc: 'Plazo fijo de 7 días. Retorno seguro.' },
  { id: 'medium_risk', name: 'Cohete',      kind: 'fixed', term: 14, rate: 0.15, min: 1000, desc: 'Plazo fijo de 14 días. Más retorno.' },
  { id: 'high_risk',   name: 'Supernova',   kind: 'fixed', term: 30, rate: 0.45, min: 5000, desc: 'Plazo fijo de 30 días. El máximo retorno.' },
];
const BY_ID = Object.fromEntries(PLANS.map((p) => [p.id, p]));
const MAX_OPEN = 8;
const MAX_AMOUNT = 1e13;
const BREAK_FEE = 0.05;

const withRetry = async (fn) => { for (let i = 0; i < 4; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 400 * (i + 1))); } return false; }; // el arranque de varios módulos v3 a la vez puede chocar al crear v3_meta
const ready = withRetry(async () => {
  try {
    await pool.query('CREATE TABLE IF NOT EXISTS v3_meta (key VARCHAR(64) PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW())');
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query("SELECT pg_advisory_xact_lock(hashtext('v3_invest_migrate'))");
      const done = await c.query("SELECT 1 FROM v3_meta WHERE key='invest_legacy_marked'");
      if (!done.rows.length) {
        const r = await c.query("UPDATE investments SET data = COALESCE(data,'{}'::jsonb) || '{\"legacy\":true}'::jsonb WHERE COALESCE(type,'') <> 'v3' AND COALESCE(status,'active')='active' RETURNING id");
        await c.query("INSERT INTO v3_meta (key, value) VALUES ('invest_legacy_marked', $1)", [JSON.stringify({ rows: r.rowCount, at: new Date().toISOString() })]);
      }
      await c.query('COMMIT');
    } catch (e) { try { await c.query('ROLLBACK'); } catch (_) {} throw e; } finally { c.release(); }
    return true;
  } catch (e) { console.error('[v3 invest] no se pudo preparar:', e.message); return false; }
});
router.use(async (req, res, next) => (await ready) ? next() : res.status(503).json({ error: 'Inversiones no disponibles, intenta de nuevo' }));

const num = (v) => parseFloat(v) || 0;
// Vista calculada de una fila de investments
function view(r, at = Date.now()) {
  const amount = num(r.amount), start = new Date(r.start_date || r.created_at).getTime();
  const isV3 = r.type === 'v3', legacy = !!(r.data && r.data.legacy);
  const p = BY_ID[r.plan_id];
  const base = { id: String(r.id), plan: r.plan_id, name: p ? p.name : (r.plan_id || 'Inversión'), amount, status: r.status, startedAt: new Date(start).toISOString(), closedAt: (r.data && r.data.closedAt) || null, paid: num(r.returns) };
  if (isV3 && p && p.kind === 'flex') {
    const days = Math.min(p.maxDays, Math.max(0, (at - start) / DAY));
    const value = Math.floor(amount * (1 + p.daily * days));
    return { ...base, kind: 'flex', daily: p.daily, value, interest: value - amount, days: Math.floor(days * 10) / 10, capped: days >= p.maxDays, progress: days / p.maxDays, withdrawable: true, claimable: false };
  }
  const term = parseInt(r.term, 10) || 0;
  const end = start + term * DAY;
  let expected = num(r.expected_return);
  if (!(expected > 0)) { const rt = num(r.rate); expected = Math.round(amount * (1 + (rt >= 1 ? rt / 100 : rt))); }
  const valid = isV3 || legacy;
  const matured = at >= end;
  return { ...base, kind: 'fixed', legacy, valid, term, rate: expected / amount - 1, expected, maturesAt: new Date(end).toISOString(), progress: term ? Math.min(1, (at - start) / (term * DAY)) : 1,
    claimable: valid && r.status === 'active' && matured, withdrawable: isV3 && r.status === 'active' && !matured, breakValue: Math.floor(amount * (1 - BREAK_FEE)) };
}

router.get('/state', requireAuth, async (req, res) => {
  try {
    const nick = req.user.nick;
    const [a, open, hist] = await Promise.all([
      pool.query('SELECT balance FROM bank_accounts WHERE nick=$1', [nick]),
      pool.query("SELECT * FROM investments WHERE nick=$1 AND COALESCE(status,'active')='active' ORDER BY id DESC", [nick]),
      pool.query("SELECT * FROM investments WHERE nick=$1 AND type='v3' AND status<>'active' ORDER BY id DESC LIMIT 10", [nick]),
    ]);
    const at = Date.now();
    const positions = open.rows.map((r) => view(r, at));
    const live = positions.filter((p) => p.kind === 'flex' || p.valid);
    res.json({
      balance: a.rows[0] ? num(a.rows[0].balance) : 0, plans: PLANS, maxOpen: MAX_OPEN, breakFee: BREAK_FEE,
      invested: live.reduce((s, p) => s + p.amount, 0),
      projected: live.reduce((s, p) => s + (p.kind === 'flex' ? p.value : p.expected), 0),
      positions, history: hist.rows.map((r) => view(r, at)),
    });
  } catch (e) { console.error('[v3 invest/state]', e); res.status(500).json({ error: 'Error interno' }); }
});

router.post('/open', requireAuth, async (req, res) => {
  const nick = req.user.nick, b = req.body || {};
  const p = BY_ID[String(b.plan || '')];
  const amount = typeof b.amount === 'string' && /^\d{1,14}$/.test(b.amount) ? parseInt(b.amount, 10) : b.amount;
  if (!p) return res.status(400).json({ error: 'Plan inválido' });
  if (!Number.isInteger(amount) || amount < p.min) return res.status(400).json({ error: `El mínimo de ${p.name} es ${p.min.toLocaleString('en-US')} PPC` });
  if (amount > MAX_AMOUNT) return res.status(400).json({ error: 'Monto demasiado grande' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const acc = await client.query('SELECT balance, frozen FROM bank_accounts WHERE nick=$1 FOR UPDATE', [nick]);
    if (!acc.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Tu cuenta no existe' }); }
    if (acc.rows[0].frozen) { await client.query('ROLLBACK'); return res.status(403).json({ error: 'Tu cuenta está congelada' }); }
    const cnt = await client.query("SELECT count(*)::int n FROM investments WHERE nick=$1 AND type='v3' AND status='active'", [nick]);
    if (cnt.rows[0].n >= MAX_OPEN) { await client.query('ROLLBACK'); return res.status(400).json({ error: `Máximo ${MAX_OPEN} inversiones abiertas` }); }
    const upd = await client.query('UPDATE bank_accounts SET balance=balance-$1, total_out=total_out+$1, tx_count=tx_count+1 WHERE nick=$2 AND balance >= $1 RETURNING balance', [amount, nick]);
    if (!upd.rows.length) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Saldo insuficiente' }); }
    const expected = p.kind === 'fixed' ? Math.round(amount * (1 + p.rate)) : amount;
    const ins = await client.query(
      `INSERT INTO investments (nick, type, plan_id, amount, rate, term, expected_return, start_date, expires_at, status, data)
       VALUES ($1,'v3',$2,$3,$4,$5,$6,NOW(), NOW() + make_interval(days => $5::integer), 'active', '{"v3":true}'::jsonb) RETURNING *`,
      [nick, p.id, amount, p.kind === 'fixed' ? p.rate : p.daily, p.kind === 'fixed' ? p.term : p.maxDays, expected]);
    await client.query("INSERT INTO transactions (type,from_nick,to_nick,amount,note,created_at) VALUES('Inversión',$1,'Inversiones',$2,$3,NOW())",
      [nick, amount, p.kind === 'fixed' ? `Inversión ${p.name}: ${p.term} días al ${Math.round(p.rate * 100)}%` : `Depósito en ${p.name}`]);
    await client.query('COMMIT');
    res.status(201).json({ position: view(ins.rows[0]), balance: num(upd.rows[0].balance) });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('[v3 invest/open]', e); res.status(500).json({ error: 'Error interno' });
  } finally { client.release(); }
});

async function close(req, res, mode) {
  const nick = req.user.nick, id = String((req.body || {}).id || '');
  if (!/^\d{1,18}$/.test(id)) return res.status(400).json({ error: 'Inversión inválida' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const acc = await client.query('SELECT balance, frozen FROM bank_accounts WHERE nick=$1 FOR UPDATE', [nick]);
    if (!acc.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Tu cuenta no existe' }); }
    if (acc.rows[0].frozen) { await client.query('ROLLBACK'); return res.status(403).json({ error: 'Tu cuenta está congelada' }); }
    const r = await client.query("SELECT * FROM investments WHERE id=$1 AND nick=$2 AND COALESCE(status,'active')='active' FOR UPDATE", [id, nick]);
    if (!r.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Esa inversión ya se cerró o no existe' }); }
    const v = view(r.rows[0]);
    let payout, status, note;
    if (mode === 'claim') {
      if (!v.claimable) { await client.query('ROLLBACK'); return res.status(400).json({ error: v.kind === 'fixed' && v.valid === false ? 'Esta inversión no se pagó al crearla y no se puede cobrar' : 'Todavía no vence' }); }
      payout = v.expected; status = 'claimed'; note = `Cobro inversión ${v.name}${v.legacy ? ' (antigua)' : ''}`;
    } else {
      if (!v.withdrawable) { await client.query('ROLLBACK'); return res.status(400).json({ error: v.claimable ? 'Ya venció: cóbrala' : 'Esta inversión no se puede retirar' }); }
      if (v.kind === 'flex') { payout = v.value; status = 'withdrawn'; note = `Retiro de ${v.name} (${v.days} días)`; }
      else { payout = v.breakValue; status = 'broken'; note = `Ruptura anticipada de ${v.name} (-${Math.round(BREAK_FEE * 100)}%)`; }
    }
    await client.query("UPDATE investments SET status=$1, returns=$2, data=COALESCE(data,'{}'::jsonb) || jsonb_build_object('closedAt', NOW()) WHERE id=$3", [status, payout, id]);
    const upd = await client.query('UPDATE bank_accounts SET balance=balance+$1, total_in=total_in+$1, tx_count=tx_count+1 WHERE nick=$2 RETURNING balance', [payout, nick]);
    await client.query("INSERT INTO transactions (type,from_nick,to_nick,amount,note,created_at) VALUES('Cobro Inversión','Inversiones',$1,$2,$3,NOW())", [nick, payout, note]);
    await client.query('COMMIT');
    res.json({ ok: true, payout, status, balance: num(upd.rows[0].balance) });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('[v3 invest/' + mode + ']', e); res.status(500).json({ error: 'Error interno' });
  } finally { client.release(); }
}
router.post('/claim', requireAuth, (req, res) => close(req, res, 'claim'));
router.post('/withdraw', requireAuth, (req, res) => close(req, res, 'withdraw'));

module.exports = router;
