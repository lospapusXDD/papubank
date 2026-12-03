/**
 * PapusBank — Préstamos v2  ·  montado en /api/v3/loans  (ver backend-v3/DEPLOY.md)
 *   GET  /api/v3/loans/state   límite de crédito, plazos, préstamo activo, historial
 *   POST /api/v3/loans/take    { amount, termDays }
 *   POST /api/v3/loans/pay     { amount } | { full: true }
 * Solo crea la tabla nueva loans_v2; mantiene sincronizados bank_accounts.loan_active/loan_amount/loan_date.
 */
const crypto = require('crypto');
const router = require('express').Router();
const pool   = require('../config/db');
const { requireAuth } = require('../middleware/auth');
let OWNERS = [];
try { OWNERS = require('../config/owners'); } catch (e) { /* opcional */ }

// ───────────────────────── tablas nuevas (idempotente) ─────────────────────────
const ready = (async () => {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS loans_v2 (
      id          BIGSERIAL PRIMARY KEY,
      nick        VARCHAR(50) NOT NULL,
      principal   NUMERIC(20,2) NOT NULL,
      rate        NUMERIC(6,4)  NOT NULL,
      term_days   INTEGER NOT NULL,
      interest    NUMERIC(20,2) NOT NULL,
      total_due   NUMERIC(20,2) NOT NULL,
      paid        NUMERIC(20,2) NOT NULL DEFAULT 0,
      late_fee    NUMERIC(20,2) NOT NULL DEFAULT 0,
      status      VARCHAR(20) NOT NULL DEFAULT 'active',
      taken_at    TIMESTAMPTZ DEFAULT NOW(),
      due_at      TIMESTAMPTZ NOT NULL,
      closed_at   TIMESTAMPTZ
    )`);
    await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS loans_v2_one_active ON loans_v2(nick) WHERE status='active'");
    await pool.query('CREATE INDEX IF NOT EXISTS loans_v2_nick_idx ON loans_v2(nick, id DESC)');
    return true;
  } catch (e) {
    console.error('[v3] no se pudieron crear las tablas:', e.message);
    return false;
  }
})();
async function needReady(req, res, next) {
  if (await ready) return next();
  res.status(503).json({ error: 'Servicio no disponible, intenta de nuevo' });
}
router.use(needReady);

const num = (v) => parseFloat(v) || 0;
const DAY = 86400000;


// ══════════════════════════════ PRÉSTAMOS v2 ══════════════════════════════
const LOAN = Object.freeze({
  MIN: 100,
  TERMS: { 7: 0.03, 14: 0.06, 30: 0.10 },   // días → interés fijo sobre el capital (sin compuesto)
  LATE_DAILY: 0.01,                          // mora: 1 % del capital por día vencido
  LATE_CAP: 0.5,                             // …con tope del 50 % del capital
  HISTORY_BONUS: 0.10,                       // +10 % de límite por cada préstamo pagado (máx. 10)
  DEFAULT_BASE: 10000,
});
// Debe coincidir con RANK_LOAN_MAX de js/core/clan-features.js
const RANK_LOAN_MAX = {
  mortal_m:5000, jason:5000, heracles:7000, teseo:8000, semidios:10000, dionisio:12000, hefesto:14000, hermes_m:16000, ares:18000,
  apolo:25000, poseidon:40000, hades:60000, zeus:100000, orfeo:150000, cronos:250000, urano:500000,
  mortal_f:5000, medusa:5000, ninfa:5000, calipso:7000, circe:8000, andromeda:10000, euridice:12000, hera:14000, demeter:18000,
  persefone:25000, artemisa:40000, atenea:60000, afrodita:100000, hecate:150000, gea:250000, nix:500000,
  owner:999999, admin:500000, mod:50000, helper:20000, mrbeast:500000,
};

// Bono JJK (igual que getRankLoanMax en el cliente): grado 1 ×1.1, grado 2 ×1.2, grado 3 ×1.5, Gojo/Sukuna sin límite práctico
const JJK_TIER = { itadori:1, nobara:1, megumi:2, maki:2, todo:2, nanami:2, meimei:2, shoko:2, yuki:3, yuta:3, rika:3, sukuna:4, gojo:4 };
const JJK_MULT = { 1: 1.1, 2: 1.2, 3: 1.5 };
function jjkKey(user) {
  if (user.jjk_rank && JJK_TIER[user.jjk_rank]) return user.jjk_rank;
  let br = user.bought_ranks;
  if (typeof br === 'string') { try { br = JSON.parse(br); } catch (e) { br = []; } }
  return (Array.isArray(br) ? br : []).find((k) => JJK_TIER[k]) || null;
}
function creditLimit(user) {
  if (!user) return { base: LOAN.DEFAULT_BASE, bonusPct: 0, jjk: null, limit: LOAN.DEFAULT_BASE };
  let base = RANK_LOAN_MAX[user.rank] || LOAN.DEFAULT_BASE;
  if (OWNERS.includes(user.nick)) base = RANK_LOAN_MAX.owner;
  else if (user.is_admin) base = Math.max(base, RANK_LOAN_MAX.admin);
  const jk = jjkKey(user);
  if (jk && JJK_TIER[jk] === 4) return { base: 99999999, bonusPct: 0, jjk: jk, limit: 99999999 };
  if (jk) base = Math.floor(base * JJK_MULT[JJK_TIER[jk]]);
  const bonusPct = Math.min(user.loans_paid || 0, 10) * LOAN.HISTORY_BONUS * 100;
  return { base, bonusPct, jjk: jk, limit: Math.min(Math.floor(base * (1 + bonusPct / 100)), 99999999) };
}

// Estado calculado de un préstamo (determinista: la mora se calcula, no se guarda hasta cerrar)
function loanView(l, at = Date.now()) {
  const principal = num(l.principal), total = num(l.total_due), paid = num(l.paid);
  const dueAt = new Date(l.due_at).getTime();
  const lateDays = l.status === 'active' ? Math.max(0, Math.floor((at - dueAt) / DAY)) : 0;
  const lateFee = l.status === 'active' ? Math.min(Math.floor(principal * LOAN.LATE_DAILY * lateDays), Math.floor(principal * LOAN.LATE_CAP)) : num(l.late_fee);
  const owed = Math.max(0, total + lateFee - paid);
  return {
    id: String(l.id), status: l.status, principal, rate: num(l.rate), termDays: l.term_days,
    interest: num(l.interest), totalDue: total, paid, lateFee, lateDays, owed,
    overdue: l.status === 'active' && at > dueAt,
    takenAt: l.taken_at, dueAt: l.due_at, closedAt: l.closed_at,
    daysLeft: l.status === 'active' ? Math.ceil((dueAt - at) / DAY) : 0,
  };
}

router.get('/state', requireAuth, async (req, res) => {
  try {
    const nick = req.user.nick;
    const [u, acc, act, hist] = await Promise.all([
      pool.query('SELECT nick, rank, is_admin, loans_paid, jjk_rank, bought_ranks FROM users WHERE nick=$1', [nick]),
      pool.query('SELECT balance, frozen, loan_active, loan_amount FROM bank_accounts WHERE nick=$1', [nick]),
      pool.query("SELECT * FROM loans_v2 WHERE nick=$1 AND status='active'", [nick]),
      pool.query("SELECT * FROM loans_v2 WHERE nick=$1 AND status<>'active' ORDER BY id DESC LIMIT 8", [nick]),
    ]);
    const a = acc.rows[0] || {};
    const lim = creditLimit(u.rows[0]);
    const active = act.rows[0] ? loanView(act.rows[0]) : null;
    const legacyOwed = !active && a.loan_active && num(a.loan_amount) > 0 ? num(a.loan_amount) : 0;
    res.json({
      balance: num(a.balance), frozen: !!a.frozen,
      minLoan: LOAN.MIN, limit: lim.limit, baseLimit: lim.base, bonusPct: lim.bonusPct, jjkRank: lim.jjk, loansPaid: (u.rows[0] && u.rows[0].loans_paid) || 0,
      terms: Object.entries(LOAN.TERMS).map(([d, r]) => ({ days: parseInt(d, 10), rate: r })),
      late: { dailyRate: LOAN.LATE_DAILY, capRate: LOAN.LATE_CAP },
      active, legacyOwed, history: hist.rows.map((r) => loanView(r)),
    });
  } catch (e) { console.error('[v3 loans/state]', e); res.status(500).json({ error: 'Error interno' }); }
});

router.post('/take', requireAuth, async (req, res) => {
  const nick = req.user.nick;
  const b = req.body || {};
  const amount = typeof b.amount === 'string' && /^\d{1,9}$/.test(b.amount) ? parseInt(b.amount, 10) : b.amount;
  const termDays = typeof b.termDays === 'string' ? parseInt(b.termDays, 10) : b.termDays;
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0) return res.status(400).json({ error: 'Monto inválido' });
  if (!Object.prototype.hasOwnProperty.call(LOAN.TERMS, termDays)) return res.status(400).json({ error: 'Plazo inválido' });
  if (amount < LOAN.MIN) return res.status(400).json({ error: `El préstamo mínimo es ${LOAN.MIN} PPC` });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const acc = await client.query('SELECT balance, frozen, loan_active, loan_amount FROM bank_accounts WHERE nick=$1 FOR UPDATE', [nick]);
    if (!acc.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Tu cuenta no existe' }); }
    if (acc.rows[0].frozen) { await client.query('ROLLBACK'); return res.status(403).json({ error: 'Tu cuenta está congelada' }); }
    const open = await client.query("SELECT id FROM loans_v2 WHERE nick=$1 AND status='active'", [nick]);
    if (open.rows.length || (acc.rows[0].loan_active && num(acc.rows[0].loan_amount) > 0)) {
      await client.query('ROLLBACK'); return res.status(409).json({ error: 'Ya tienes un préstamo activo. Págalo primero.' });
    }
    const u = await client.query('SELECT nick, rank, is_admin, loans_paid, jjk_rank, bought_ranks FROM users WHERE nick=$1', [nick]);
    const lim = creditLimit(u.rows[0]);
    if (amount > lim.limit) { await client.query('ROLLBACK'); return res.status(400).json({ error: `Tu límite de crédito es ${lim.limit.toLocaleString('en-US')} PPC` }); }

    const rate = LOAN.TERMS[termDays];
    const interest = Math.round(amount * rate);
    const total = amount + interest;
    const ins = await client.query(
      "INSERT INTO loans_v2 (nick, principal, rate, term_days, interest, total_due, due_at) VALUES ($1,$2,$3,$4::integer,$5,$6, NOW() + make_interval(days => $4::integer)) RETURNING *",
      [nick, amount, rate, termDays, interest, total]
    );
    const upd = await client.query(
      'UPDATE bank_accounts SET balance=balance+$1, total_in=total_in+$1, tx_count=tx_count+1, loan_active=TRUE, loan_amount=$2, loan_date=NOW() WHERE nick=$3 RETURNING balance',
      [amount, total, nick]
    );
    await client.query(
      "INSERT INTO transactions (type,from_nick,to_nick,amount,note,created_at) VALUES('Préstamo','Banco',$1,$2,$3,NOW())",
      [nick, amount, `Préstamo a ${termDays} días (devuelves ${total})`]
    );
    await client.query('COMMIT');
    res.status(201).json({ loan: loanView(ins.rows[0]), balance: num(upd.rows[0].balance) });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    if (e && e.code === '23505') return res.status(409).json({ error: 'Ya tienes un préstamo activo. Págalo primero.' });
    console.error('[v3 loans/take]', e);
    res.status(500).json({ error: 'Error interno' });
  } finally { client.release(); }
});

router.post('/pay', requireAuth, async (req, res) => {
  const nick = req.user.nick;
  const b = req.body || {};
  const full = b.full === true;
  let amt = typeof b.amount === 'string' && /^\d{1,12}$/.test(b.amount) ? parseInt(b.amount, 10) : b.amount;
  if (!full && (typeof amt !== 'number' || !Number.isInteger(amt) || amt <= 0)) return res.status(400).json({ error: 'Monto inválido' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const acc = await client.query('SELECT balance, frozen, loan_active, loan_amount FROM bank_accounts WHERE nick=$1 FOR UPDATE', [nick]);
    if (!acc.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Tu cuenta no existe' }); }
    if (acc.rows[0].frozen) { await client.query('ROLLBACK'); return res.status(403).json({ error: 'Tu cuenta está congelada' }); }
    const balance = num(acc.rows[0].balance);
    const lr = await client.query("SELECT * FROM loans_v2 WHERE nick=$1 AND status='active' FOR UPDATE", [nick]);

    let owed, closes, loanRow = lr.rows[0] || null, view = null;
    if (loanRow) {
      view = loanView(loanRow); owed = view.owed;
    } else if (acc.rows[0].loan_active && num(acc.rows[0].loan_amount) > 0) {
      owed = num(acc.rows[0].loan_amount);          // deuda heredada del sistema anterior
    } else { await client.query('ROLLBACK'); return res.status(400).json({ error: 'No tienes un préstamo activo' }); }

    if (full) amt = owed;
    amt = Math.min(amt, owed);
    if (amt <= 0) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Nada que pagar' }); }
    if (balance < amt) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Saldo insuficiente' }); }
    closes = amt >= owed;
    const remaining = owed - amt;

    const upd = await client.query(
      'UPDATE bank_accounts SET balance=balance-$1, total_out=total_out+$1, tx_count=tx_count+1, loan_active=$2, loan_amount=$3 WHERE nick=$4 AND balance >= $1 RETURNING balance',
      [amt, !closes, closes ? 0 : remaining, nick]
    );
    if (!upd.rows.length) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Saldo insuficiente' }); }
    if (loanRow) {
      if (closes) await client.query("UPDATE loans_v2 SET paid=paid+$1, late_fee=$2, status=$3, closed_at=NOW() WHERE id=$4", [amt, view.lateFee, view.overdue ? 'paid_late' : 'paid', loanRow.id]);
      else await client.query('UPDATE loans_v2 SET paid=paid+$1 WHERE id=$2', [amt, loanRow.id]);
    }
    await client.query(
      "INSERT INTO transactions (type,from_nick,to_nick,amount,note,created_at) VALUES('Pago Préstamo',$1,'Banco',$2,$3,NOW())",
      [nick, amt, closes ? 'Préstamo liquidado' : `Abono al préstamo (quedan ${remaining})`]
    );
    if (closes) await client.query('UPDATE users SET loans_paid = COALESCE(loans_paid,0) + 1 WHERE nick=$1', [nick]);
    await client.query('COMMIT');
    res.json({ paid: amt, remaining, closed: closes, balance: num(upd.rows[0].balance) });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('[v3 loans/pay]', e);
    res.status(500).json({ error: 'Error interno' });
  } finally { client.release(); }
});

module.exports = router;
module.exports._internals = { LOAN, creditLimit, loanView };
