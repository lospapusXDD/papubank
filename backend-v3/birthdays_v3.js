/**
 * PapusBank — Cumpleaños v3  ·  montado en /api/v3/birthdays  (ver backend-v3/DEPLOY.md)
 *   GET  /api/v3/birthdays/state          lista del clan (solo día y mes, sin año), el tuyo, bono, felicitaciones
 *   POST /api/v3/birthdays/set            { date: 'YYYY-MM-DD' }   tu fecha (cambiarla: 1 vez cada 30 días)
 *   POST /api/v3/birthdays/claim          bono de cumpleaños (1 vez por año, el día de tu cumple, hora de Colombia)
 *   POST /api/v3/birthdays/wish           { to, msg }   felicitar (el día del cumple o el siguiente; 1 por persona y año)
 *   POST /api/v3/birthdays/admin/set      { nick, date|null }   (admin)
 * Tablas nuevas: birthday_meta, birthday_claims, birthday_wishes. Mantiene users.birthday sincronizado.
 * El bono solo se paga si la fecha se puso por esta ruta hace 30+ días (o la puso un admin, o ya existía al desplegar):
 * cambiar users.birthday por el PUT viejo no sirve para cobrar.
 */
const router = require('express').Router();
const pool   = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const BONUS = 50000;
const COOLDOWN_DAYS = 30;
const DAY = 86400000;
const TZ_OFFSET = -5 * 3600000; // America/Bogota (sin horario de verano)

const withRetry = async (fn) => { for (let i = 0; i < 4; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 400 * (i + 1))); } return false; }; // el arranque de varios módulos v3 a la vez puede chocar al crear v3_meta
const ready = withRetry(async () => {
  try {
    await pool.query('CREATE TABLE IF NOT EXISTS v3_meta (key VARCHAR(64) PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW())');
    await pool.query(`CREATE TABLE IF NOT EXISTS birthday_meta (
      nick VARCHAR(50) PRIMARY KEY, bday VARCHAR(10) NOT NULL, set_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), set_by VARCHAR(50) NOT NULL)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS birthday_claims (
      nick VARCHAR(50) NOT NULL, year INTEGER NOT NULL, amount NUMERIC(20,2) NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW(), PRIMARY KEY (nick, year))`);
    await pool.query(`CREATE TABLE IF NOT EXISTS birthday_wishes (
      id BIGSERIAL PRIMARY KEY, to_nick VARCHAR(50) NOT NULL, from_nick VARCHAR(50) NOT NULL, year INTEGER NOT NULL,
      msg VARCHAR(140) NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW(), UNIQUE (to_nick, from_nick, year))`);
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query("SELECT pg_advisory_xact_lock(hashtext('v3_bday_migrate'))");
      if (!(await c.query("SELECT 1 FROM v3_meta WHERE key='bday_migrated'")).rows.length) {
        const r = await c.query(`INSERT INTO birthday_meta (nick, bday, set_at, set_by)
          SELECT nick, birthday, '2000-01-01', 'legacy' FROM users WHERE birthday ~ '^\\d{4}-\\d{2}-\\d{2}$' ON CONFLICT (nick) DO NOTHING`);
        await c.query("INSERT INTO v3_meta (key, value) VALUES ('bday_migrated', $1)", [JSON.stringify({ rows: r.rowCount, at: new Date().toISOString() })]);
      }
      await c.query('COMMIT');
    } catch (e) { try { await c.query('ROLLBACK'); } catch (_) {} throw e; } finally { c.release(); }
    return true;
  } catch (e) { console.error('[v3 birthdays] no se pudo preparar:', e.message); return false; }
});
router.use(async (req, res, next) => (await ready) ? next() : res.status(503).json({ error: 'Cumpleaños no disponible, intenta de nuevo' }));

// Fecha de hoy en Colombia
function today(at = Date.now()) { const d = new Date(at + TZ_OFFSET); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; }
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
// Día del cumple en el año y (29-feb → 28-feb en años no bisiestos)
function bdayIn(y, m, d) { if (m === 2 && d === 29 && !leap(y)) d = 28; return Date.UTC(y, m - 1, d); }
function parse(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}
function info(b, at = Date.now()) {
  const t = today(at), T = Date.UTC(t.y, t.m - 1, t.d);
  let next = bdayIn(t.y, b.m, b.d);
  const isToday = next === T, wasYesterday = next === T - DAY || (bdayIn(t.y - 1, b.m, b.d) === T - DAY);
  if (next < T) next = bdayIn(t.y + 1, b.m, b.d);
  return { month: b.m, day: b.d, isToday, wasYesterday, daysUntil: Math.round((next - T) / DAY), nextDate: new Date(next).toISOString().slice(0, 10) };
}
const eligibleAt = (row) => (row.set_by === 'legacy' || row.set_by === 'admin') ? 0 : new Date(row.set_at).getTime() + COOLDOWN_DAYS * DAY;

router.get('/state', requireAuth, async (req, res) => {
  try {
    const nick = req.user.nick, t = today();
    const [all, claim, wishes] = await Promise.all([
      pool.query('SELECT m.nick, m.bday, m.set_at, m.set_by FROM birthday_meta m JOIN users u ON u.nick=m.nick ORDER BY m.nick'),
      pool.query('SELECT year, amount, created_at FROM birthday_claims WHERE nick=$1 ORDER BY year DESC LIMIT 5', [nick]),
      pool.query('SELECT to_nick, from_nick, msg, created_at FROM birthday_wishes WHERE year=$1 ORDER BY id DESC LIMIT 300', [t.y]),
    ]);
    const list = []; let mine = null;
    for (const r of all.rows) {
      const b = parse(r.bday); if (!b) continue;
      const i = info(b);
      const w = wishes.rows.filter((x) => x.to_nick === r.nick);
      list.push({ nick: r.nick, ...i, wishes: (i.isToday || i.wasYesterday) ? w.map((x) => ({ from: x.from_nick, msg: x.msg, at: x.created_at })) : [], wished: w.some((x) => x.from_nick === nick) });
      if (r.nick === nick) {
        const el = eligibleAt(r), claimed = claim.rows.some((c) => c.year === t.y);
        mine = { date: r.bday, ...i, setBy: r.set_by, setAt: r.set_at, eligibleAt: el ? new Date(el).toISOString() : null,
          claimedThisYear: claimed, canClaim: i.isToday && !claimed && Date.now() >= el,
          canChangeAt: r.set_by === 'admin' ? null : new Date(new Date(r.set_at).getTime() + COOLDOWN_DAYS * DAY).toISOString() };
      }
    }
    list.sort((a, b) => a.daysUntil - b.daysUntil || a.nick.localeCompare(b.nick));
    res.json({ bonus: BONUS, cooldownDays: COOLDOWN_DAYS, today: `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`,
      mine, list, claims: claim.rows.map((c) => ({ year: c.year, amount: Number(c.amount), at: c.created_at })) });
  } catch (e) { console.error('[v3 birthdays/state]', e); res.status(500).json({ error: 'Error interno' }); }
});

async function setDate(nick, date, by, enforceCooldown) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const u = await c.query('SELECT nick FROM users WHERE nick=$1 FOR UPDATE', [nick]);
    if (!u.rows.length) { await c.query('ROLLBACK'); return [404, { error: 'Usuario no encontrado' }]; }
    const cur = await c.query('SELECT bday, set_at, set_by FROM birthday_meta WHERE nick=$1 FOR UPDATE', [nick]);
    if (date === null) {
      await c.query('DELETE FROM birthday_meta WHERE nick=$1', [nick]);
      await c.query('UPDATE users SET birthday=NULL WHERE nick=$1', [nick]);
      await c.query('COMMIT'); return [200, { ok: true, date: null }];
    }
    if (cur.rows.length && cur.rows[0].bday === date) { await c.query('ROLLBACK'); return [200, { ok: true, date, unchanged: true }]; }
    if (enforceCooldown && cur.rows.length && cur.rows[0].set_by !== 'legacy') {
      const next = new Date(cur.rows[0].set_at).getTime() + COOLDOWN_DAYS * DAY;
      if (cur.rows[0].set_by === 'admin') { await c.query('ROLLBACK'); return [403, { error: 'Tu fecha la fijó un admin. Pídele que la cambie.' }]; }
      if (Date.now() < next) { await c.query('ROLLBACK'); return [429, { error: `Puedes cambiarla de nuevo el ${new Date(next).toLocaleDateString('es-CO', { timeZone: 'America/Bogota' })}` }]; }
    }
    await c.query(`INSERT INTO birthday_meta (nick, bday, set_at, set_by) VALUES ($1,$2,NOW(),$3)
      ON CONFLICT (nick) DO UPDATE SET bday=EXCLUDED.bday, set_at=NOW(), set_by=EXCLUDED.set_by`, [nick, date, by]);
    await c.query('UPDATE users SET birthday=$1 WHERE nick=$2', [date, nick]);
    await c.query('COMMIT');
    return [200, { ok: true, date }];
  } catch (e) { try { await c.query('ROLLBACK'); } catch (_) {} throw e; } finally { c.release(); }
}
function validDate(s) {
  const b = parse(s); if (!b) return null;
  const t = today(); if (b.y < 1900 || Date.UTC(b.y, b.m - 1, b.d) > Date.UTC(t.y, t.m - 1, t.d)) return null;
  return s;
}

router.post('/set', requireAuth, async (req, res) => {
  try {
    const d = validDate((req.body || {}).date);
    if (!d) return res.status(400).json({ error: 'Fecha inválida' });
    const [s, body] = await setDate(req.user.nick, d, 'self', true);
    res.status(s).json(body);
  } catch (e) { console.error('[v3 birthdays/set]', e); res.status(500).json({ error: 'Error interno' }); }
});

router.post('/admin/set', requireAuth, async (req, res) => {
  try {
    if (!req.user.isAdmin) return res.status(403).json({ error: 'Solo admins' });
    const b = req.body || {}; const nick = String(b.nick || '').trim();
    if (!nick) return res.status(400).json({ error: 'Falta el nick' });
    const d = b.date === null || b.date === '' ? null : validDate(b.date);
    if (d === null && !(b.date === null || b.date === '')) return res.status(400).json({ error: 'Fecha inválida' });
    const real = await pool.query('SELECT nick FROM users WHERE LOWER(nick)=LOWER($1)', [nick]);
    if (!real.rows.length) return res.status(404).json({ error: 'Usuario no encontrado' });
    const [s, body] = await setDate(real.rows[0].nick, d, 'admin', false);
    res.status(s).json(body);
  } catch (e) { console.error('[v3 birthdays/admin/set]', e); res.status(500).json({ error: 'Error interno' }); }
});

router.post('/claim', requireAuth, async (req, res) => {
  const nick = req.user.nick, t = today();
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const acc = await c.query('SELECT balance, frozen FROM bank_accounts WHERE nick=$1 FOR UPDATE', [nick]);
    if (!acc.rows.length) { await c.query('ROLLBACK'); return res.status(404).json({ error: 'Tu cuenta no existe' }); }
    if (acc.rows[0].frozen) { await c.query('ROLLBACK'); return res.status(403).json({ error: 'Tu cuenta está congelada' }); }
    const m = await c.query('SELECT bday, set_at, set_by FROM birthday_meta WHERE nick=$1', [nick]);
    const b = m.rows.length && parse(m.rows[0].bday);
    if (!b) { await c.query('ROLLBACK'); return res.status(400).json({ error: 'Primero guarda tu fecha de cumpleaños' }); }
    if (!info(b).isToday) { await c.query('ROLLBACK'); return res.status(400).json({ error: 'Hoy no es tu cumpleaños' }); }
    if (Date.now() < eligibleAt(m.rows[0])) { await c.query('ROLLBACK'); return res.status(403).json({ error: `Cambiaste tu fecha hace poco: el bono se activa ${COOLDOWN_DAYS} días después de guardarla` }); }
    const ins = await c.query('INSERT INTO birthday_claims (nick, year, amount) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING year', [nick, t.y, BONUS]);
    if (!ins.rows.length) { await c.query('ROLLBACK'); return res.status(409).json({ error: 'Ya cobraste tu bono de este año' }); }
    const upd = await c.query('UPDATE bank_accounts SET balance=balance+$1, total_in=total_in+$1, tx_count=tx_count+1 WHERE nick=$2 RETURNING balance', [BONUS, nick]);
    await c.query("INSERT INTO transactions (type,from_nick,to_nick,amount,note,created_at) VALUES('Cumpleaños','Banco',$1,$2,$3,NOW())", [nick, BONUS, `Bono de cumpleaños ${t.y}`]);
    await c.query('COMMIT');
    res.json({ ok: true, amount: BONUS, balance: Number(upd.rows[0].balance) });
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch (_) {}
    console.error('[v3 birthdays/claim]', e); res.status(500).json({ error: 'Error interno' });
  } finally { c.release(); }
});

router.post('/wish', requireAuth, async (req, res) => {
  try {
    const nick = req.user.nick, b = req.body || {};
    const to = String(b.to || '').trim();
    const msg = String(b.msg || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
    if (!to || to.toLowerCase() === nick.toLowerCase()) return res.status(400).json({ error: 'Elige a otra persona' });
    if (msg.length < 2) return res.status(400).json({ error: 'Escribe un mensaje' });
    const m = await pool.query('SELECT m.nick, m.bday FROM birthday_meta m WHERE LOWER(m.nick)=LOWER($1)', [to]);
    const bd = m.rows.length && parse(m.rows[0].bday);
    if (!bd) return res.status(404).json({ error: 'Esa persona no tiene cumpleaños guardado' });
    const i = info(bd);
    if (!i.isToday && !i.wasYesterday) return res.status(400).json({ error: 'Solo puedes felicitar el día del cumple (o el día siguiente)' });
    const t = today(); const year = i.isToday ? t.y : (bd.m === 12 && bd.d === 31 && t.m === 1 ? t.y - 1 : t.y);
    const r = await pool.query('INSERT INTO birthday_wishes (to_nick, from_nick, year, msg) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id', [m.rows[0].nick, nick, year, msg]);
    if (!r.rows.length) return res.status(409).json({ error: 'Ya la felicitaste este año' });
    res.status(201).json({ ok: true });
  } catch (e) { console.error('[v3 birthdays/wish]', e); res.status(500).json({ error: 'Error interno' }); }
});

router._test = { today, info, parse };
module.exports = router;
