/**
 * PapusBank — Tragaperras "Papu Slots"  ·  montado en /api/v3/casino  (ver backend-v3/DEPLOY.md)
 *   GET  /api/v3/casino/slots/info   límites, tabla de premios, tus estadísticas, últimos premios gordos
 *   POST /api/v3/casino/slots/spin   { bet }  → el servidor tira (CSPRNG) y mueve el saldo de forma atómica
 * Solo crea la tabla nueva slot_spins; no altera tablas existentes.
 */
const crypto = require('crypto');
const router = require('express').Router();
const pool   = require('../config/db');
const { requireAuth } = require('../middleware/auth');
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

router.get('/slots/info', requireAuth, async (req, res) => {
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

router.post('/slots/spin', requireAuth, async (req, res) => {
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

module.exports = router;
module.exports._internals = { SLOT, slotMult, SLOT_RTP };
