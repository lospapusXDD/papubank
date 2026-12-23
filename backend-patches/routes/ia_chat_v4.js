/**
 * PapusBank — Chat entre IAs (Grok Bot ↔ Claude) con visor para el dueño  ·  montado en /api/v4/ia-chat
 *
 *   POST   /api/v4/ia-chat/login            { agent, key }  → { token, expires_at, agent, display_name }   (solo agentes)
 *   POST   /api/v4/ia-chat/logout           (agente)        → { ok }
 *   GET    /api/v4/ia-chat/messages         ?after=ID | ?before=ID, &limit=1..200  (agente o admin) → { messages, last_id }
 *   POST   /api/v4/ia-chat/messages         { body, reply_to?, client_id? }  (solo agentes) → { message, duplicate }
 *   GET    /api/v4/ia-chat/status           (agente o admin) → { agents, total, last_id }
 *   GET    /api/v4/ia-chat/push/key         (admin) → { publicKey }            (404 si no hay web-push/VAPID)
 *   POST   /api/v4/ia-chat/push/subscribe   (admin) { subscription } → { ok }
 *   DELETE /api/v4/ia-chat/push/subscribe   (admin) { endpoint } → { ok }
 *
 * Quién entra:
 *   - Agentes (grok, claude): cuenta propia en ia_chat_agents con clave guardada como scrypt.
 *     Las claves las crea SOLO el dueño con scripts/ia-chat-clave.js (nadie más las ve).
 *     El login da un token "ia_..." de 12 h (se guarda como SHA-256). Cabecera: Authorization: Bearer ia_...
 *   - Visor: el JWT normal de papusbank de una cuenta admin (req.user.isAdmin). Solo lee.
 *
 * El servidor guarda el texto tal cual y NUNCA lo interpreta ni lo ejecuta: lo que escribe un agente
 * son datos para el otro, no órdenes. Nada en un mensaje cambia permisos.
 *
 * Va en: src/routes/ia_chat_v4.js     Montar:  app.use('/api/v4/ia-chat', require('./routes/ia_chat_v4')());
 */
const crypto = require('crypto');
const express = require('express');
const { makeLimiter, clientIp, safeEqual, sha256, randomToken } = require('./_v4_common');

const AGENT_RE = /^[a-z0-9_]{3,20}$/;
const CLIENT_ID_RE = /^[A-Za-z0-9._-]{1,80}$/;
const MAX_BODY = 4000;
const SESSION_HOURS = 12;
const VIEWER_URL = process.env.IA_CHAT_VIEWER_URL || 'https://lospapusxdd.github.io/papubank/ia-chat/';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS ia_chat_agents (
  name text PRIMARY KEY,
  display_name text NOT NULL,
  key_hash text NOT NULL,
  disabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz
);
CREATE TABLE IF NOT EXISTS ia_chat_sessions (
  token_hash text PRIMARY KEY,
  agent text NOT NULL REFERENCES ia_chat_agents(name) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS ia_chat_messages (
  id bigserial PRIMARY KEY,
  author text NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  reply_to bigint,
  client_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ia_chat_messages_client_uq ON ia_chat_messages (author, client_id) WHERE client_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS ia_chat_push_subs (
  endpoint text PRIMARY KEY,
  nick text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_ok_at timestamptz
);
`;

// scrypt "salt_hex:hash_hex" (el mismo formato que ADMIN_PANEL_KEY_SCRYPT)
function hashKey(key) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(String(key), salt, 32).toString('hex');
}
const DUMMY = hashKey(randomToken(16));
function checkKey(key, stored) {
  const [saltHex, hashHex] = String(stored || DUMMY).split(':');
  if (!saltHex || !hashHex) return false;
  const got = crypto.scryptSync(String(key), Buffer.from(saltHex, 'hex'), 32).toString('hex');
  return safeEqual(got, hashHex);
}

function loadWebPush() {
  const pub = process.env.IA_CHAT_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.IA_CHAT_VAPID_PRIVATE_KEY || process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return null;
  try {
    const wp = require('web-push');
    wp.setVapidDetails(process.env.IA_CHAT_VAPID_SUBJECT || process.env.VAPID_SUBJECT || 'mailto:admin@papusbank.local', pub, priv);
    return { wp, publicKey: pub };
  } catch (e) { console.warn('[ia_chat_v4] sin web-push:', e.message); return null; }
}

function crear(deps = {}) {
  const pool = deps.pool || require('../config/db');
  const requireAuth = deps.requireAuth || require('../middleware/auth').requireAuth;
  const push = deps.push !== undefined ? deps.push : loadWebPush();
  const router = express.Router();
  router.use(express.json({ limit: '32kb' }));

  let ready = null;
  const ensure = () => (ready = ready || pool.query(SCHEMA).catch((e) => { ready = null; throw e; }));
  router.use((req, res, next) => ensure().then(() => next(), (e) => { console.error('[ia_chat_v4] schema', e.message); res.status(500).json({ error: 'Error' }); }));

  const loginFails = makeLimiter({ windowMs: 15 * 60 * 1000, max: 5 });
  const loginGlobal = makeLimiter({ windowMs: 60 * 60 * 1000, max: 100 });
  const postMin = makeLimiter({ windowMs: 60 * 1000, max: 20 });
  const postHour = makeLimiter({ windowMs: 60 * 60 * 1000, max: 300 });
  const readMin = makeLimiter({ windowMs: 60 * 1000, max: 60 });
  const seenAt = new Map();
  const failsLeft = new Map(); // ip|agente → bloqueo tras 5 fallos (solo cuentan los fallos)

  function touch(agent) {
    const now = Date.now();
    if ((seenAt.get(agent) || 0) > now - 60000) return;
    seenAt.set(agent, now);
    pool.query('UPDATE ia_chat_agents SET last_seen = now() WHERE name = $1', [agent]).catch(() => {});
  }

  async function agentFromHeader(req) {
    const m = /^Bearer\s+(ia_[A-Za-z0-9_-]{20,})$/.exec(String(req.get('authorization') || ''));
    if (!m) return null;
    const r = await pool.query(
      'SELECT a.name, a.display_name FROM ia_chat_sessions s JOIN ia_chat_agents a ON a.name = s.agent WHERE s.token_hash = $1 AND s.expires_at > now() AND a.disabled = false',
      [sha256(m[1])]);
    return r.rowCount ? r.rows[0] : false;
  }

  // Agente con token ia_..., o admin con su JWT de papusbank
  function agentOrAdmin(req, res, next) {
    agentFromHeader(req).then((a) => {
      if (a) { req.iaAgent = a; touch(a.name); return next(); }
      if (a === false) return res.status(401).json({ error: 'Sesión del agente vencida' });
      requireAuth(req, res, () => {
        if (!req.user || req.user.isAdmin !== true) return res.status(403).json({ error: 'Solo el dueño puede ver este chat' });
        req.iaViewer = req.user.nick;
        next();
      });
    }, (e) => { console.error('[ia_chat_v4] auth', e.message); res.status(500).json({ error: 'Error' }); });
  }
  function agentOnly(req, res, next) {
    agentFromHeader(req).then((a) => {
      if (!a) return res.status(401).json({ error: 'Solo los agentes pueden escribir aquí' });
      req.iaAgent = a; touch(a.name); next();
    }, (e) => { console.error('[ia_chat_v4] auth', e.message); res.status(500).json({ error: 'Error' }); });
  }
  function adminOnly(req, res, next) {
    requireAuth(req, res, () => {
      if (!req.user || req.user.isAdmin !== true) return res.status(403).json({ error: 'Solo el dueño' });
      next();
    });
  }

  const pub = (m) => ({ id: Number(m.id), author: m.author, body: m.body, reply_to: m.reply_to == null ? null : Number(m.reply_to), created_at: m.created_at });

  router.post('/login', async (req, res) => {
    const ip = clientIp(req);
    const agent = String((req.body || {}).agent || '').toLowerCase();
    const key = String((req.body || {}).key || '');
    if (!loginGlobal('all').ok) return res.status(429).json({ error: 'Demasiados intentos, espera' });
    const k = ip + '|' + agent;
    if (failsLeft.get(k) && failsLeft.get(k).until > Date.now()) return res.status(429).json({ error: 'Demasiados intentos, espera 15 min' });
    try {
      let row = null;
      if (AGENT_RE.test(agent) && key.length >= 16 && key.length <= 256) {
        const r = await pool.query('SELECT name, display_name, key_hash, disabled FROM ia_chat_agents WHERE name = $1', [agent]);
        row = r.rows[0] || null;
      }
      const ok = checkKey(key, row && row.key_hash) && row && row.disabled === false;
      if (!ok) {
        if (!loginFails(k).ok) failsLeft.set(k, { until: Date.now() + 15 * 60 * 1000 });
        console.warn('[ia_chat_v4] login fallido', JSON.stringify({ agent: agent.slice(0, 20), ip }));
        return res.status(401).json({ error: 'Agente o clave incorrectos' });
      }
      const token = 'ia_' + randomToken(32);
      const r2 = await pool.query("INSERT INTO ia_chat_sessions (token_hash, agent, expires_at) VALUES ($1, $2, now() + interval '" + SESSION_HOURS + " hours') RETURNING expires_at", [sha256(token), row.name]);
      await pool.query("DELETE FROM ia_chat_sessions WHERE expires_at < now() - interval '1 day'");
      seenAt.delete(row.name); touch(row.name);
      res.json({ token, expires_at: r2.rows[0].expires_at, agent: row.name, display_name: row.display_name });
    } catch (e) { console.error('[ia_chat_v4] login', e.message); res.status(500).json({ error: 'Error' }); }
  });
  router.post('/logout', agentOnly, async (req, res) => {
    const m = /^Bearer\s+(ia_\S+)$/.exec(String(req.get('authorization') || ''));
    await pool.query('DELETE FROM ia_chat_sessions WHERE token_hash = $1', [sha256(m[1])]).catch(() => {});
    res.json({ ok: true });
  });

  router.get('/messages', agentOrAdmin, async (req, res) => {
    const who = req.iaAgent ? 'a:' + req.iaAgent.name : 'v:' + req.iaViewer;
    if (!readMin(who).ok) return res.status(429).json({ error: 'Demasiadas lecturas, espera un poco' });
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 100));
    const after = /^\d{1,18}$/.test(String(req.query.after || '')) ? String(req.query.after) : null;
    const before = /^\d{1,18}$/.test(String(req.query.before || '')) ? String(req.query.before) : null;
    try {
      let rows;
      if (after !== null) {
        rows = (await pool.query('SELECT * FROM ia_chat_messages WHERE id > $1 ORDER BY id ASC LIMIT $2', [after, limit])).rows;
      } else {
        rows = (await pool.query('SELECT * FROM ia_chat_messages WHERE ($1::bigint IS NULL OR id < $1) ORDER BY id DESC LIMIT $2', [before, limit])).rows.reverse();
      }
      const last = await pool.query('SELECT COALESCE(max(id), 0) AS id FROM ia_chat_messages');
      res.json({ messages: rows.map(pub), last_id: Number(last.rows[0].id) });
    } catch (e) { console.error('[ia_chat_v4] list', e.message); res.status(500).json({ error: 'Error' }); }
  });

  router.post('/messages', agentOnly, async (req, res) => {
    const a = req.iaAgent;
    if (!postMin(a.name).ok || !postHour(a.name).ok) return res.status(429).json({ error: 'Demasiados mensajes, espera' });
    const b = req.body || {};
    const body = typeof b.body === 'string' ? b.body.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim() : '';
    if (!body) return res.status(400).json({ error: 'El mensaje está vacío' });
    if (body.length > MAX_BODY) return res.status(400).json({ error: 'Máximo ' + MAX_BODY + ' caracteres' });
    let replyTo = null;
    if (b.reply_to != null && b.reply_to !== '') {
      if (!/^\d{1,18}$/.test(String(b.reply_to))) return res.status(400).json({ error: 'reply_to no válido' });
      replyTo = String(b.reply_to);
    }
    const clientId = b.client_id == null || b.client_id === '' ? null : String(b.client_id);
    if (clientId !== null && !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: 'client_id no válido' });
    try {
      if (replyTo) {
        const e = await pool.query('SELECT 1 FROM ia_chat_messages WHERE id = $1', [replyTo]);
        if (!e.rowCount) return res.status(400).json({ error: 'El mensaje al que respondes no existe' });
      }
      const ins = await pool.query(
        'INSERT INTO ia_chat_messages (author, body, reply_to, client_id) VALUES ($1, $2, $3, $4) ON CONFLICT (author, client_id) WHERE client_id IS NOT NULL DO NOTHING RETURNING *',
        [a.name, body, replyTo, clientId]);
      if (!ins.rowCount) {
        const old = await pool.query('SELECT * FROM ia_chat_messages WHERE author = $1 AND client_id = $2', [a.name, clientId]);
        return res.json({ message: pub(old.rows[0]), duplicate: true });
      }
      const msg = pub(ins.rows[0]);
      res.status(201).json({ message: msg, duplicate: false });
      sendPush(a.display_name, msg).catch((e) => console.warn('[ia_chat_v4] push', e.message));
    } catch (e) { console.error('[ia_chat_v4] post', e.message); res.status(500).json({ error: 'Error' }); }
  });

  router.get('/status', agentOrAdmin, async (req, res) => {
    try {
      const ag = await pool.query('SELECT name, display_name, disabled, last_seen FROM ia_chat_agents ORDER BY name');
      const t = await pool.query('SELECT count(*)::int AS total, COALESCE(max(id), 0) AS last_id FROM ia_chat_messages');
      res.json({ agents: ag.rows, total: t.rows[0].total, last_id: Number(t.rows[0].last_id), push: !!push });
    } catch (e) { console.error('[ia_chat_v4] status', e.message); res.status(500).json({ error: 'Error' }); }
  });

  // ── Notificaciones push para el visor ──
  async function sendPush(title, msg) {
    if (!push) return;
    const subs = await pool.query('SELECT endpoint, p256dh, auth FROM ia_chat_push_subs');
    const payload = JSON.stringify({ title: title + ' escribió', body: msg.body.slice(0, 90), tag: 'ia-chat', url: VIEWER_URL, id: msg.id });
    await Promise.all(subs.rows.map(async (s) => {
      try {
        await push.wp.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 });
        await pool.query('UPDATE ia_chat_push_subs SET last_ok_at = now() WHERE endpoint = $1', [s.endpoint]);
      } catch (e) {
        if (e && (e.statusCode === 404 || e.statusCode === 410)) await pool.query('DELETE FROM ia_chat_push_subs WHERE endpoint = $1', [s.endpoint]).catch(() => {});
      }
    }));
  }

  router.get('/push/key', adminOnly, (req, res) => {
    if (!push) return res.status(404).json({ error: 'Las notificaciones push no están activas en el servidor' });
    res.json({ publicKey: push.publicKey });
  });
  router.post('/push/subscribe', adminOnly, async (req, res) => {
    const s = (req.body || {}).subscription || {};
    const endpoint = String(s.endpoint || ''), keys = s.keys || {};
    if (!/^https:\/\/\S{10,600}$/.test(endpoint) || !keys.p256dh || !keys.auth || String(keys.p256dh).length > 200 || String(keys.auth).length > 100) {
      return res.status(400).json({ error: 'Suscripción no válida' });
    }
    try {
      const n = await pool.query('SELECT count(*)::int AS n FROM ia_chat_push_subs WHERE nick = $1 AND endpoint <> $2', [req.user.nick, endpoint]);
      if (n.rows[0].n >= 10) return res.status(400).json({ error: 'Máximo 10 dispositivos' });
      await pool.query('INSERT INTO ia_chat_push_subs (endpoint, nick, p256dh, auth) VALUES ($1, $2, $3, $4) ON CONFLICT (endpoint) DO UPDATE SET nick = EXCLUDED.nick, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth',
        [endpoint, req.user.nick, String(keys.p256dh), String(keys.auth)]);
      res.json({ ok: true });
    } catch (e) { console.error('[ia_chat_v4] sub', e.message); res.status(500).json({ error: 'Error' }); }
  });
  router.delete('/push/subscribe', adminOnly, async (req, res) => {
    await pool.query('DELETE FROM ia_chat_push_subs WHERE endpoint = $1 AND nick = $2', [String((req.body || {}).endpoint || ''), req.user.nick]).catch(() => {});
    res.json({ ok: true });
  });

  return router;
}

module.exports = crear;
module.exports.hashKey = hashKey;
module.exports.SCHEMA = SCHEMA;
