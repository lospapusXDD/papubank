/**
 * PapusBank — Bolsa v3  ·  montado en /api/v3/stocks  (ver backend-v3/DEPLOY.md)
 *   GET  /api/v3/stocks/quotes              precios, bid/ask, cambio 24 h, minigráfica 1 h, últimas operaciones del clan
 *   GET  /api/v3/stocks/candles?sym&range   velas OHLC (range: 1h | 1d | 1w | 1m)
 *   GET  /api/v3/stocks/portfolio           posiciones, costo medio, P/L, historial propio
 *   GET  /api/v3/stocks/top                 top 5 carteras del clan
 *   POST /api/v3/stocks/trade               { sym, side: 'buy'|'sell', shares, limit }  (limit = peor precio aceptado)
 *
 * Precio: función determinista del tiempo (ruido suave de varias escalas, de minutos a un mes) con una semilla
 * secreta guardada en v3_meta. Nadie puede adelantarse al precio desde el navegador. Se compra al ask y se vende
 * al bid (±0,5 %), así que el scalping no da dinero.
 * Tablas nuevas: v3_meta, stock_holdings, stock_trades. La primera vez copia users.stocks (JSON viejo) a
 * stock_holdings con costo = acciones × precio base, y luego mantiene users.stocks sincronizado.
 */
const crypto = require('crypto');
const router = require('express').Router();
const pool   = require('../config/db');
const { requireAuth } = require('../middleware/auth');

const SYMBOLS = [
  // key (compatible con users.stocks)  ticker  nombre            base    volatilidad
  { key: 'papu_coin',   tk: 'PAPU', name: 'PapuCoin',         base: 1000,  vol: 1.0,  icon: 'fa-coins',        sector: 'Cripto' },
  { key: 'meme_token',  tk: 'MEME', name: 'MemeToken',        base: 500,   vol: 1.7,  icon: 'fa-face-laugh',   sector: 'Cripto' },
  { key: 'clan_fund',   tk: 'CLAN', name: 'Clan Fund',        base: 5000,  vol: 0.55, icon: 'fa-building',     sector: 'Fondos' },
  { key: 'rare_gem',    tk: 'GEMS', name: 'Rare Gem',         base: 10000, vol: 1.15, icon: 'fa-gem',          sector: 'Materias' },
  { key: 'nft_art',     tk: 'NFTA', name: 'NFT Art',          base: 2000,  vol: 1.9,  icon: 'fa-palette',      sector: 'Arte' },
  { key: 'cursed_tech', tk: 'CRSD', name: 'Cursed Tech',      base: 3500,  vol: 1.35, icon: 'fa-hand-sparkles', sector: 'Tecnología' },
  { key: 'otaku_media', tk: 'OTKU', name: 'Otaku Media',      base: 1500,  vol: 0.9,  icon: 'fa-film',         sector: 'Medios' },
  { key: 'papu_energy', tk: 'PWR',  name: 'Papu Energy',      base: 800,   vol: 0.75, icon: 'fa-bolt',         sector: 'Energía' },
];
const BY_KEY = Object.fromEntries(SYMBOLS.map((s, i) => [s.key, { ...s, idx: i }]));
const SPREAD = 0.005;
const MAX_SHARES = 1000000;
const OCT = [ // periodo (ms), amplitud en log-precio con vol = 1
  [5e3, 0.0012], [6e4, 0.004], [6e5, 0.012], [36e5, 0.03], [864e5, 0.075], [6048e5, 0.13], [2592e6, 0.2],
];
const RANGES = { '1h': [36e5, 60], '1d': [864e5, 72], '1w': [6048e5, 84], '1m': [2592e6, 90] };

let SEED = null;
const withRetry = async (fn) => { for (let i = 0; i < 4; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 400 * (i + 1))); } return false; }; // el arranque de varios módulos v3 a la vez puede chocar al crear v3_meta
const ready = withRetry(async () => {
  try {
    await pool.query('CREATE TABLE IF NOT EXISTS v3_meta (key VARCHAR(64) PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW())');
    await pool.query(`CREATE TABLE IF NOT EXISTS stock_holdings (
      nick VARCHAR(50) NOT NULL, sym VARCHAR(32) NOT NULL, shares BIGINT NOT NULL DEFAULT 0, cost NUMERIC(20,2) NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ DEFAULT NOW(), PRIMARY KEY (nick, sym), CHECK (shares >= 0))`);
    await pool.query(`CREATE TABLE IF NOT EXISTS stock_trades (
      id BIGSERIAL PRIMARY KEY, nick VARCHAR(50) NOT NULL, sym VARCHAR(32) NOT NULL, side VARCHAR(4) NOT NULL,
      shares BIGINT NOT NULL, price NUMERIC(20,4) NOT NULL, total NUMERIC(20,2) NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())`);
    await pool.query('CREATE INDEX IF NOT EXISTS stock_trades_nick_idx ON stock_trades(nick, id DESC)');
    await pool.query("INSERT INTO v3_meta (key, value) VALUES ('stocks_seed', $1) ON CONFLICT (key) DO NOTHING", [crypto.randomBytes(32).toString('hex')]);
    SEED = Buffer.from((await pool.query("SELECT value FROM v3_meta WHERE key='stocks_seed'")).rows[0].value, 'hex');
    await migrateLegacy();
    return true;
  } catch (e) { console.error('[v3 stocks] no se pudo preparar:', e.message); return false; }
});

// Copia única de users.stocks → stock_holdings (no pierde a nadie; costo = acciones × base)
async function migrateLegacy() {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT pg_advisory_xact_lock(hashtext('v3_stocks_migrate'))");
    const done = await c.query("SELECT 1 FROM v3_meta WHERE key='stocks_migrated'");
    if (done.rows.length) { await c.query('ROLLBACK'); return; }
    const rows = await c.query("SELECT nick, stocks FROM users WHERE stocks IS NOT NULL AND jsonb_typeof(stocks)='object' AND stocks <> '{}'::jsonb");
    let n = 0;
    for (const r of rows.rows) {
      for (const [k, v] of Object.entries(r.stocks || {})) {
        const sh = Math.floor(Number(v));
        if (!BY_KEY[k] || !(sh > 0)) continue;
        await c.query('INSERT INTO stock_holdings (nick, sym, shares, cost) VALUES ($1,$2,$3,$4) ON CONFLICT (nick, sym) DO NOTHING', [r.nick, k, sh, sh * BY_KEY[k].base]);
        n++;
      }
    }
    await c.query("INSERT INTO v3_meta (key, value) VALUES ('stocks_migrated', $1)", [JSON.stringify({ positions: n, at: new Date().toISOString() })]);
    await c.query('COMMIT');
    if (n) console.log('[v3 stocks] migradas', n, 'posiciones de users.stocks');
  } catch (e) { try { await c.query('ROLLBACK'); } catch (_) {} throw e; } finally { c.release(); }
}

router.use(async (req, res, next) => (await ready) ? next() : res.status(503).json({ error: 'Bolsa no disponible, intenta de nuevo' }));

// ───────── motor de precios ─────────
const lat = new Map();
function lattice(si, o, i) {
  const k = si + ':' + o + ':' + i;
  let v = lat.get(k);
  if (v === undefined) {
    const h = crypto.createHmac('sha256', SEED).update(k).digest();
    v = h.readUInt32BE(0) / 2147483647.5 - 1;
    if (lat.size > 200000) lat.clear();
    lat.set(k, v);
  }
  return v;
}
function priceAt(sym, t) {
  const s = BY_KEY[sym];
  let lp = 0;
  for (let o = 0; o < OCT.length; o++) {
    const x = t / OCT[o][0], i = Math.floor(x), f = x - i, w = f * f * (3 - 2 * f);
    lp += OCT[o][1] * (lattice(s.idx, o, i) * (1 - w) + lattice(s.idx, o, i + 1) * w);
  }
  return Math.max(1, Math.round(s.base * Math.exp(lp * s.vol * 1.6) * 100) / 100);
}
const r2 = (n) => Math.round(n * 100) / 100;
function quote(sym, t = Date.now()) {
  const p = priceAt(sym, t), p24 = priceAt(sym, t - 864e5);
  return { price: p, bid: r2(p * (1 - SPREAD)), ask: r2(p * (1 + SPREAD)), change24: r2((p / p24 - 1) * 100), open24: p24 };
}
function candles(sym, range, t = Date.now()) {
  const [span, n] = RANGES[range] || RANGES['1d'];
  const step = span / n, out = [], SUB = 8;
  const t0 = Math.floor(t / step) * step - (n - 1) * step; // la última vela es la actual (parcial)
  for (let b = 0; b < n; b++) {
    const a = t0 + b * step + step; const st = a - step; let o, h = -Infinity, l = Infinity, c;
    for (let k = 0; k <= SUB; k++) {
      const tt = Math.min(t, st + (step * k) / SUB), p = priceAt(sym, tt);
      if (k === 0) o = p; c = p; if (p > h) h = p; if (p < l) l = p;
    }
    out.push({ t: st, o, h, l, c });
  }
  return out;
}
const meta = (s) => ({ sym: s.key, tk: s.tk, name: s.name, icon: s.icon, sector: s.sector, base: s.base });

router.get('/quotes', requireAuth, async (req, res) => {
  try {
    const t = Date.now();
    const list = SYMBOLS.map((s) => {
      const spark = []; for (let k = 30; k >= 0; k--) spark.push(priceAt(s.key, t - k * 120000));
      return { ...meta(s), ...quote(s.key, t), spark };
    });
    const feed = await pool.query('SELECT nick, sym, side, shares, created_at FROM stock_trades ORDER BY id DESC LIMIT 8');
    res.json({ t, spread: SPREAD, list, feed: feed.rows.map((r) => ({ nick: r.nick, sym: r.sym, side: r.side, shares: Number(r.shares), at: r.created_at })) });
  } catch (e) { console.error('[v3 stocks/quotes]', e); res.status(500).json({ error: 'Error interno' }); }
});

router.get('/candles', requireAuth, (req, res) => {
  const sym = String(req.query.sym || ''), range = String(req.query.range || '1d');
  if (!BY_KEY[sym]) return res.status(400).json({ error: 'Acción desconocida' });
  if (!RANGES[range]) return res.status(400).json({ error: 'Rango inválido' });
  res.json({ sym, range, candles: candles(sym, range), quote: quote(sym) });
});

async function portfolio(nick, q = pool) {
  const [h, a, tr] = await Promise.all([
    q.query('SELECT sym, shares, cost FROM stock_holdings WHERE nick=$1 AND shares > 0 ORDER BY sym', [nick]),
    q.query('SELECT balance FROM bank_accounts WHERE nick=$1', [nick]),
    q.query('SELECT id, sym, side, shares, price, total, created_at FROM stock_trades WHERE nick=$1 ORDER BY id DESC LIMIT 15', [nick]),
  ]);
  const t = Date.now(); let value = 0, cost = 0;
  const positions = h.rows.filter((r) => BY_KEY[r.sym]).map((r) => {
    const qq = quote(r.sym, t), sh = Number(r.shares), c = Number(r.cost), v = Math.floor(qq.bid * sh);
    value += v; cost += c;
    return { sym: r.sym, tk: BY_KEY[r.sym].tk, name: BY_KEY[r.sym].name, shares: sh, avg: r2(c / sh), cost: c, bid: qq.bid, value: v, pl: r2(v - c), plPct: c ? r2((v / c - 1) * 100) : 0 };
  });
  return {
    balance: a.rows[0] ? Number(a.rows[0].balance) : 0, value, cost, pl: r2(value - cost), plPct: cost ? r2((value / cost - 1) * 100) : 0, positions,
    trades: tr.rows.map((x) => ({ id: String(x.id), sym: x.sym, tk: BY_KEY[x.sym] ? BY_KEY[x.sym].tk : x.sym, side: x.side, shares: Number(x.shares), price: Number(x.price), total: Number(x.total), at: x.created_at })),
  };
}
router.get('/portfolio', requireAuth, async (req, res) => {
  try { res.json(await portfolio(req.user.nick)); } catch (e) { console.error('[v3 stocks/portfolio]', e); res.status(500).json({ error: 'Error interno' }); }
});

router.get('/top', requireAuth, async (req, res) => {
  try {
    const r = await pool.query('SELECT nick, sym, shares FROM stock_holdings WHERE shares > 0');
    const t = Date.now(), q = {}, tot = {};
    for (const x of r.rows) { if (!BY_KEY[x.sym]) continue; q[x.sym] = q[x.sym] || quote(x.sym, t).bid; tot[x.nick] = (tot[x.nick] || 0) + q[x.sym] * Number(x.shares); }
    res.json({ top: Object.entries(tot).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([nick, v]) => ({ nick, value: Math.floor(v) })) });
  } catch (e) { console.error('[v3 stocks/top]', e); res.status(500).json({ error: 'Error interno' }); }
});

const hits = new Map();
router.post('/trade', requireAuth, async (req, res) => {
  const nick = req.user.nick, b = req.body || {};
  const now = Date.now(), hh = (hits.get(nick) || []).filter((x) => now - x < 10000);
  if (hh.length >= 10) return res.status(429).json({ error: 'Muchas órdenes seguidas. Espera unos segundos.' });
  hh.push(now); hits.set(nick, hh);

  const sym = String(b.sym || ''), side = String(b.side || '');
  const shares = typeof b.shares === 'string' && /^\d{1,7}$/.test(b.shares) ? parseInt(b.shares, 10) : b.shares;
  const lim = b.limit == null ? null : Number(b.limit);
  if (!BY_KEY[sym]) return res.status(400).json({ error: 'Acción desconocida' });
  if (side !== 'buy' && side !== 'sell') return res.status(400).json({ error: 'Orden inválida' });
  if (!Number.isInteger(shares) || shares < 1 || shares > MAX_SHARES) return res.status(400).json({ error: `Acciones: entre 1 y ${MAX_SHARES.toLocaleString('en-US')}` });
  if (lim != null && !(lim > 0)) return res.status(400).json({ error: 'Precio límite inválido' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const acc = await client.query('SELECT balance, frozen FROM bank_accounts WHERE nick=$1 FOR UPDATE', [nick]);
    if (!acc.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Tu cuenta no existe' }); }
    if (acc.rows[0].frozen) { await client.query('ROLLBACK'); return res.status(403).json({ error: 'Tu cuenta está congelada' }); }
    await client.query('INSERT INTO stock_holdings (nick, sym) VALUES ($1,$2) ON CONFLICT DO NOTHING', [nick, sym]);
    const hold = await client.query('SELECT shares, cost FROM stock_holdings WHERE nick=$1 AND sym=$2 FOR UPDATE', [nick, sym]);
    const have = Number(hold.rows[0].shares), cost = Number(hold.rows[0].cost);
    const q = quote(sym);
    const px = side === 'buy' ? q.ask : q.bid;
    if (lim != null && (side === 'buy' ? px > lim : px < lim)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'El precio se movió. Revisa la nueva cotización.', quote: q });
    }
    let total, newShares, newCost, upd;
    if (side === 'buy') {
      total = Math.ceil(px * shares);
      if (Number(acc.rows[0].balance) < total) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Saldo insuficiente' }); }
      newShares = have + shares; newCost = r2(cost + total);
      upd = await client.query('UPDATE bank_accounts SET balance=balance-$1, total_out=total_out+$1, tx_count=tx_count+1 WHERE nick=$2 AND balance >= $1 RETURNING balance', [total, nick]);
      if (!upd.rows.length) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Saldo insuficiente' }); }
    } else {
      if (have < shares) { await client.query('ROLLBACK'); return res.status(400).json({ error: `Solo tienes ${have} acciones` }); }
      total = Math.floor(px * shares);
      newShares = have - shares; newCost = newShares ? r2(cost * (newShares / have)) : 0;
      upd = await client.query('UPDATE bank_accounts SET balance=balance+$1, total_in=total_in+$1, tx_count=tx_count+1 WHERE nick=$2 RETURNING balance', [total, nick]);
    }
    await client.query('UPDATE stock_holdings SET shares=$1, cost=$2, updated_at=NOW() WHERE nick=$3 AND sym=$4', [newShares, newCost, nick, sym]);
    // users.stocks (JSON viejo) queda igual a stock_holdings
    await client.query(
      `UPDATE users SET stocks = (CASE WHEN jsonb_typeof(stocks)='object' THEN stocks ELSE '{}'::jsonb END) - $2::text
         || CASE WHEN $3::bigint > 0 THEN jsonb_build_object($2::text, $3::bigint) ELSE '{}'::jsonb END WHERE nick=$1`, [nick, sym, newShares]);
    await client.query('INSERT INTO stock_trades (nick, sym, side, shares, price, total) VALUES ($1,$2,$3,$4,$5,$6)', [nick, sym, side, shares, px, total]);
    await client.query("INSERT INTO transactions (type,from_nick,to_nick,amount,note,created_at) VALUES('Bolsa',$1,$2,$3,$4,NOW())",
      side === 'buy' ? [nick, 'Bolsa', total, `Compra ${shares} ${BY_KEY[sym].tk} a ${px}`] : ['Bolsa', nick, total, `Venta ${shares} ${BY_KEY[sym].tk} a ${px}`]);
    await client.query('COMMIT');
    res.json({ ok: true, side, sym, shares, price: px, total, balance: Number(upd.rows[0].balance), holding: { shares: newShares, cost: newCost } });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('[v3 stocks/trade]', e); res.status(500).json({ error: 'Error interno' });
  } finally { client.release(); }
});

router._test = { priceAt, quote, candles, SYMBOLS };
module.exports = router;
