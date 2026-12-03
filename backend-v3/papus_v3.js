/**
 * PapusBank — v3: Tragaperras (casino) + Préstamos v2
 * Montado en /api/v3  (ver backend-v3/DEPLOY.md)
 *
 *   GET  /api/v3/casino/slots/info   límites, tabla de premios, tus estadísticas, últimos premios gordos
 *   POST /api/v3/casino/slots/spin   { bet }  → tira el servidor, descuenta/abona de forma atómica
 *   GET  /api/v3/loans/state         límite de crédito, plazos, préstamo activo, historial
 *   POST /api/v3/loans/take          { amount, termDays }
 *   POST /api/v3/loans/pay           { amount } | { full: true }
 *
 * Todo el dinero se mueve aquí, en una transacción con la fila de bank_accounts bloqueada (FOR UPDATE).
 * El cliente NUNCA decide saldos ni resultados. Solo se crean tablas nuevas (slot_spins, loans_v2);
 * no se altera ninguna tabla existente.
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
    await pool.query(`CREATE TABLE IF NOT EXISTS slot_spins (
      id         BIGSERIAL PRIMARY KEY,
      nick       VARCHAR(50) NOT NULL,
      bet        NUMERIC(20,2) NOT NULL,
      payout     NUMERIC(20,2) NOT NULL,
      mult       NUMERIC(10,2) NOT NULL DEFAULT 0,
      reels      TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`);
    await pool.query('CREATE INDEX IF NOT EXISTS slot_spins_nick_idx ON slot_spins(nick, id DESC)');
    await pool.query('CREATE INDEX IF NOT EXISTS slot_spins_big_idx ON slot_spins(created_at) WHERE mult >= 9');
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

// ══════════════════════════════ TRAGAPERRAS ══════════════════════════════
const SLOT = Object.freeze({
  MIN_BET: 10,
  MAX_BET: 250000,
  COOLDOWN_MS: Number.isFinite(parseInt(process.env.V3_SLOT_COOLDOWN_MS, 10)) ? parseInt(process.env.V3_SLOT_COOLDOWN_MS, 10) : 700,   // anti-spam por usuario
  // pesos por carrete (los 3 carretes son iguales e independientes)
  WEIGHTS: { cherry: 24, bell: 16, bar: 11, gem: 7, seven: 4, papu: 2 },
  // 3 iguales → apuesta × multiplicador
  PAY3: { papu: 100, seven: 35, gem: 18, bar: 9, bell: 5, cherry: 3 },
  PAY_2_CHERRY: 1.5,   // exactamente dos 🍒 en cualquier posición
  PAY_1_CHERRY: 0.5,   // exactamente una 🍒
});
const SLOT_ORDER = Object.keys(SLOT.WEIGHTS);
const SLOT_TOTAL = SLOT_ORDER.reduce((a, k) => a + SLOT.WEIGHTS[k], 0);

function pickSymbol() {
  let r = crypto.randomInt(SLOT_TOTAL);           // CSPRNG, sin sesgo de módulo
  for (const k of SLOT_ORDER) { r -= SLOT.WEIGHTS[k]; if (r < 0) return k; }
  return SLOT_ORDER[0];
}
function slotMult(reels) {
  const [a, b, c] = reels;
  if (a === b && b === c) return SLOT.PAY3[a];
  const ch = reels.filter((s) => s === 'cherry').length;
  return ch === 2 ? SLOT.PAY_2_CHERRY : ch === 1 ? SLOT.PAY_1_CHERRY : 0;
}
function theoreticalRtp() {
  let rtp = 0;
  for (const a of SLOT_ORDER) for (const b of SLOT_ORDER) for (const c of SLOT_ORDER) {
    const p = (SLOT.WEIGHTS[a] * SLOT.WEIGHTS[b] * SLOT.WEIGHTS[c]) / (SLOT_TOTAL ** 3);
    rtp += p * slotMult([a, b, c]);
  }
  return rtp;
}
const SLOT_RTP = theoreticalRtp();
const lastSpin = new Map();                       // nick → ts (anti-spam)
setInterval(() => { const t = Date.now() - 60000; for (const [k, v] of lastSpin) if (v < t) lastSpin.delete(k); }, 60000).unref();

router.get('/casino/slots/info', requireAuth, async (req, res) => {
  try {
    const nick = req.user.nick;
    const [bal, st, big] = await Promise.all([
      pool.query('SELECT balance FROM bank_accounts WHERE nick=$1', [nick]),
      pool.query('SELECT COUNT(*)::int AS spins, COALESCE(SUM(bet),0) AS wagered, COALESCE(SUM(payout),0) AS won, COALESCE(MAX(payout),0) AS best FROM slot_spins WHERE nick=$1', [nick]),
      pool.query("SELECT nick, bet, payout, mult, reels, created_at FROM slot_spins WHERE mult >= 9 AND created_at > NOW() - INTERVAL '3 days' ORDER BY id DESC LIMIT 8"),
    ]);
    const s = st.rows[0];
    res.json({
      minBet: SLOT.MIN_BET, maxBet: SLOT.MAX_BET, cooldownMs: SLOT.COOLDOWN_MS,
      rtp: Math.round(SLOT_RTP * 10000) / 100,
      paytable: { three: SLOT.PAY3, twoCherry: SLOT.PAY_2_CHERRY, oneCherry: SLOT.PAY_1_CHERRY },
      balance: num(bal.rows[0] && bal.rows[0].balance),
      stats: { spins: s.spins, wagered: num(s.wagered), won: num(s.won), best: num(s.best) },
      recent: big.rows.map((r) => ({ nick: r.nick, bet: num(r.bet), payout: num(r.payout), mult: num(r.mult), reels: r.reels.split(','), at: r.created_at })),
    });
  } catch (e) { console.error('[v3 slots/info]', e); res.status(500).json({ error: 'Error interno' }); }
});

router.post('/casino/slots/spin', requireAuth, async (req, res) => {
  const nick = req.user.nick;
  const raw = req.body && req.body.bet;
  const bet = typeof raw === 'string' && /^\d{1,9}$/.test(raw) ? parseInt(raw, 10) : raw;
  if (typeof bet !== 'number' || !Number.isInteger(bet)) return res.status(400).json({ error: 'La apuesta debe ser un número entero' });
  if (bet < SLOT.MIN_BET) return res.status(400).json({ error: `Apuesta mínima: ${SLOT.MIN_BET} PPC` });
  if (bet > SLOT.MAX_BET) return res.status(400).json({ error: `Apuesta máxima: ${SLOT.MAX_BET.toLocaleString('en-US')} PPC` });

  const now = Date.now();
  if (now - (lastSpin.get(nick) || 0) < SLOT.COOLDOWN_MS) return res.status(429).json({ error: 'Más despacio, papu 😅' });
  lastSpin.set(nick, now);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const acc = await client.query('SELECT balance, frozen FROM bank_accounts WHERE nick=$1 FOR UPDATE', [nick]);
    if (!acc.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Tu cuenta no existe' }); }
    if (acc.rows[0].frozen) { await client.query('ROLLBACK'); return res.status(403).json({ error: 'Tu cuenta está congelada' }); }
    if (num(acc.rows[0].balance) < bet) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Saldo insuficiente' }); }

    const reels = [pickSymbol(), pickSymbol(), pickSymbol()];
    const mult = slotMult(reels);
    const payout = Math.floor(bet * mult);

    const upd = await client.query(
      'UPDATE bank_accounts SET balance = balance - $1 + $2 WHERE nick=$3 AND balance >= $1 RETURNING balance',
      [bet, payout, nick]
    );
    if (!upd.rows.length) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Saldo insuficiente' }); }
    const spin = await client.query(
      'INSERT INTO slot_spins (nick, bet, payout, mult, reels) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [nick, bet, payout, mult, reels.join(',')]
    );
    if (mult >= 9) {   // solo los premios gordos quedan en el historial público (no se llena de ruido)
      await client.query(
        "INSERT INTO transactions (type,from_nick,to_nick,amount,note,created_at) VALUES('Tragaperras','Casino',$1,$2,$3,NOW())",
        [nick, payout, `Premio x${mult} (apuesta ${bet})`]
      );
    }
    await client.query('COMMIT');
    res.json({ id: spin.rows[0].id, reels, mult, bet, payout, net: payout - bet, win: payout > bet, balance: num(upd.rows[0].balance) });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('[v3 slots/spin]', e);
    res.status(500).json({ error: 'Error interno' });
  } finally { client.release(); }
});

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

function creditLimit(user) {
  if (!user) return { base: LOAN.DEFAULT_BASE, bonusPct: 0, limit: LOAN.DEFAULT_BASE };
  let base = RANK_LOAN_MAX[user.rank] || LOAN.DEFAULT_BASE;
  if (OWNERS.includes(user.nick)) base = RANK_LOAN_MAX.owner;
  else if (user.is_admin) base = Math.max(base, RANK_LOAN_MAX.admin);
  const bonusPct = Math.min(user.loans_paid || 0, 10) * LOAN.HISTORY_BONUS * 100;
  return { base, bonusPct, limit: Math.min(Math.floor(base * (1 + bonusPct / 100)), 99999999) };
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

router.get('/loans/state', requireAuth, async (req, res) => {
  try {
    const nick = req.user.nick;
    const [u, acc, act, hist] = await Promise.all([
      pool.query('SELECT nick, rank, is_admin, loans_paid FROM users WHERE nick=$1', [nick]),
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
      minLoan: LOAN.MIN, limit: lim.limit, baseLimit: lim.base, bonusPct: lim.bonusPct, loansPaid: (u.rows[0] && u.rows[0].loans_paid) || 0,
      terms: Object.entries(LOAN.TERMS).map(([d, r]) => ({ days: parseInt(d, 10), rate: r })),
      late: { dailyRate: LOAN.LATE_DAILY, capRate: LOAN.LATE_CAP },
      active, legacyOwed, history: hist.rows.map((r) => loanView(r)),
    });
  } catch (e) { console.error('[v3 loans/state]', e); res.status(500).json({ error: 'Error interno' }); }
});

router.post('/loans/take', requireAuth, async (req, res) => {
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
    const u = await client.query('SELECT nick, rank, is_admin, loans_paid FROM users WHERE nick=$1', [nick]);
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

router.post('/loans/pay', requireAuth, async (req, res) => {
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
module.exports._internals = { SLOT, LOAN, slotMult, SLOT_RTP, creditLimit, loanView };
