/**
 * PapusBank — Claves del cifrado de extremo a extremo  ·  se monta en /api/v4/e2ee
 *
 * Aquí NO se cifra ni se descifra nada. El servidor solo guarda:
 *   - la clave pública de cada cuenta (y las anteriores, para comprobar mensajes viejos),
 *   - una copia de la clave privada cifrada con un código que el servidor nunca recibe,
 *   - los reportes: la llave de UN mensaje, entregada por quien lo reporta.
 *
 *   GET  /estado              { encendido, medios, clave: {huella}|null, respaldo: bool }
 *   GET  /claves?nicks=a,b    { claves: [{ nick, huella, clave, anteriores }] } (máx. 60)
 *   POST /clave               { clave, huella, respaldo, reemplazar? }
 *   GET  /respaldo            { respaldo, huella }            solo la mía
 *   PUT  /respaldo            { respaldo, huella }            código nuevo, misma clave
 *   POST /reportes            { nick, mensaje, grupo?, motivo, prueba }
 *   GET  /reportes            solo admins
 *
 * Nace apagado: e2ee_config.encendido = false. Los nicks de e2ee_config.piloto lo pueden probar antes.
 * Uso en src/app.js:
 *   app.use('/api/v4/e2ee', require('./routes/e2ee_v4')({ pool: require('./config/db'), requireAuth }));
 * `pool` tiene que ser el de siempre (el que elige papus o sunlit según la dirección).
 * Va en: src/routes/e2ee_v4.js. Tablas: backend-patches/e2ee/tablas.sql
 */
const express = require('express');
const { makeLimiter } = require('./_v4_common');

const RE_HUELLA = /^[0-9a-f]{40}$/;
const RE_NICK = /^[^,<>"'`\\/\n]{1,50}$/;
const RE_PUBLICA = /^-----BEGIN PGP PUBLIC KEY BLOCK-----\r?\n[\s\S]{100,4000}-----END PGP PUBLIC KEY BLOCK-----\s*$/;
const RE_B64 = /^[A-Za-z0-9+/]+={0,2}$/;

module.exports = function crear({ pool, requireAuth, limites = {} }) {
  const r = express.Router();
  const limClaves = makeLimiter({ windowMs: 60000, max: limites.claves || 120 });
  const limPublicar = makeLimiter({ windowMs: 86400000, max: limites.publicar || 5 });
  const limRespaldo = makeLimiter({ windowMs: 3600000, max: limites.respaldo || 20 });
  const limReporte = makeLimiter({ windowMs: 86400000, max: limites.reportes || 10 });

  r.use(requireAuth);
  r.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  const seguro = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) {
      if (e && e.code === '42P01') return res.status(503).json({ error: 'El cifrado todavía no está instalado' });
      console.error('[e2ee_v4]', req.method, req.path, e.code || '', e.message);
      res.status(500).json({ error: 'No se pudo completar. Prueba otra vez.' });
    }
  };
  const con = (lim, texto) => (req, res, next) => (lim(req.user.nick).ok ? next() : res.status(429).json({ error: texto }));

  async function ajustes(nick) {
    const q = await pool.query('SELECT encendido, medios, piloto FROM e2ee_config WHERE id = 1');
    const c = q.rows[0] || { encendido: false, medios: false, piloto: [] };
    const enPiloto = (c.piloto || []).some((n) => String(n).toLowerCase() === String(nick).toLowerCase());
    return { encendido: c.encendido === true || enPiloto, medios: c.medios === true };
  }

  r.get('/estado', seguro(async (req, res) => {
    const a = await ajustes(req.user.nick);
    const k = await pool.query('SELECT huella FROM e2ee_claves WHERE nick = lower($1) AND reemplazada_en IS NULL', [req.user.nick]);
    const b = await pool.query('SELECT 1 FROM e2ee_respaldos WHERE nick = lower($1)', [req.user.nick]);
    res.json({ ...a, clave: k.rowCount ? { huella: k.rows[0].huella } : null, respaldo: b.rowCount > 0 });
  }));

  r.get('/claves', con(limClaves, 'Espera un momento'), seguro(async (req, res) => {
    const nicks = [...new Set(String(req.query.nicks || '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => RE_NICK.test(s)))].slice(0, 60);
    if (!nicks.length) return res.status(400).json({ error: 'Faltan nicks' });
    const q = await pool.query('SELECT nick, huella, clave, reemplazada_en IS NULL AS activa FROM e2ee_claves WHERE nick = ANY($1::text[]) ORDER BY id DESC', [nicks]);
    const salida = q.rows.filter((x) => x.activa).map((x) => ({ nick: x.nick, huella: x.huella, clave: x.clave,
      anteriores: q.rows.filter((y) => !y.activa && y.nick === x.nick).slice(0, 11).map((y) => ({ huella: y.huella, clave: y.clave })) }));
    res.json({ claves: salida });
  }));

  function revisarRespaldo(t) { return typeof t === 'string' && t.length >= 200 && t.length <= 60000 && RE_B64.test(t); }

  r.post('/clave', con(limPublicar, 'Cambiaste la clave demasiadas veces hoy'), seguro(async (req, res) => {
    const b = req.body || {};
    const huella = String(b.huella || '').toLowerCase();
    if (!RE_HUELLA.test(huella) || !RE_PUBLICA.test(String(b.clave || '')) || /PRIVATE KEY/.test(String(b.clave))) return res.status(400).json({ error: 'Clave no válida' });
    if (!revisarRespaldo(b.respaldo)) return res.status(400).json({ error: 'Falta la copia cifrada' });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      // Una sola publicación a la vez por cuenta (dos pestañas activando al mismo tiempo).
      await c.query("SELECT pg_advisory_xact_lock(hashtext('e2ee:' || lower($1)))", [req.user.nick]);
      const actual = await c.query('SELECT id FROM e2ee_claves WHERE nick = lower($1) AND reemplazada_en IS NULL', [req.user.nick]);
      if (actual.rowCount && b.reemplazar !== true) { await c.query('ROLLBACK'); return res.status(409).json({ error: 'Tu cuenta ya tiene una clave. Usa tu código de recuperación.' }); }
      if (!actual.rowCount && !(await ajustes(req.user.nick)).encendido) { await c.query('ROLLBACK'); return res.status(403).json({ error: 'El cifrado todavía no está encendido' }); }
      await c.query('UPDATE e2ee_claves SET reemplazada_en = now() WHERE nick = lower($1) AND reemplazada_en IS NULL', [req.user.nick]);
      await c.query('INSERT INTO e2ee_claves (nick, huella, clave) VALUES (lower($1), $2, $3)', [req.user.nick, huella, b.clave]);
      await c.query('INSERT INTO e2ee_respaldos (nick, huella, caja) VALUES (lower($1), $2, $3) ON CONFLICT (nick) DO UPDATE SET huella = $2, caja = $3, actualizado_en = now()', [req.user.nick, huella, b.respaldo]);
      await c.query('COMMIT');
      res.json({ ok: true });
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      if (e.code === '23505') return res.status(409).json({ error: 'Esa clave ya está en uso' });
      throw e;
    } finally { c.release(); }
  }));

  r.get('/respaldo', con(limRespaldo, 'Demasiados intentos. Espera una hora.'), seguro(async (req, res) => {
    const q = await pool.query('SELECT caja, huella FROM e2ee_respaldos WHERE nick = lower($1)', [req.user.nick]);
    if (!q.rowCount) return res.status(404).json({ error: 'No hay copia guardada' });
    res.json({ respaldo: q.rows[0].caja, huella: q.rows[0].huella });
  }));

  r.put('/respaldo', con(limRespaldo, 'Demasiados intentos. Espera una hora.'), seguro(async (req, res) => {
    const b = req.body || {};
    const huella = String(b.huella || '').toLowerCase();
    if (!RE_HUELLA.test(huella) || !revisarRespaldo(b.respaldo)) return res.status(400).json({ error: 'Datos no válidos' });
    // Solo para la clave que está activa: una copia de otra clave dejaría a la persona sin sus chats.
    const q = await pool.query(`UPDATE e2ee_respaldos b SET caja = $3, actualizado_en = now()
      FROM e2ee_claves k WHERE b.nick = lower($1) AND k.nick = b.nick AND k.reemplazada_en IS NULL AND k.huella = $2 AND b.huella = $2`, [req.user.nick, huella, b.respaldo]);
    if (!q.rowCount) return res.status(409).json({ error: 'Tu clave cambió en otro equipo' });
    res.json({ ok: true });
  }));

  r.post('/reportes', con(limReporte, 'Ya enviaste muchos reportes hoy'), seguro(async (req, res) => {
    const b = req.body || {};
    const id = Number(b.mensaje), grupo = b.grupo == null ? null : Number(b.grupo), motivo = String(b.motivo || '').trim().slice(0, 300);
    if (!Number.isSafeInteger(id) || id < 1 || (grupo !== null && (!Number.isSafeInteger(grupo) || grupo < 1)) || motivo.length < 3) return res.status(400).json({ error: 'Datos no válidos' });
    let prueba = null;
    if (b.prueba != null) {
      let p = null; try { p = JSON.parse(String(b.prueba)); } catch (e) { p = null; }
      if (!p || typeof p.d !== 'string' || p.d.length > 100 || !RE_B64.test(p.d) || !/^aes(128|192|256)$/.test(p.a) || !(p.e == null || /^[a-z]{3}$/.test(p.e))) return res.status(400).json({ error: 'La prueba no es válida' });
      prueba = JSON.stringify({ d: p.d, a: p.a, e: p.e || null });
    }
    // Solo mensajes que quien reporta puede ver, y escritos por otra persona. Se guarda una foto del texto
    // tal como está en la base (cifrado): si después lo borran o vence, el reporte sigue sirviendo.
    const q = grupo === null
      ? await pool.query('SELECT from_nick, msg, created_at FROM messages WHERE id = $1 AND lower(to_nick) = lower($2) AND lower(from_nick) <> lower($2)', [id, req.user.nick])
      : await pool.query('SELECT m.from_nick, m.msg, m.created_at FROM pw_group_messages m JOIN pw_group_members g ON g.group_id = m.group_id AND lower(g.nick) = lower($2) WHERE m.id = $1 AND m.group_id = $3 AND lower(m.from_nick) <> lower($2)', [id, req.user.nick, grupo]);
    if (!q.rowCount) return res.status(404).json({ error: 'No encontré ese mensaje' });
    const m = q.rows[0];
    await pool.query('INSERT INTO e2ee_reportes (de, sobre, mensaje_id, grupo_id, texto, escrito_en, motivo, prueba) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [req.user.nick, m.from_nick, id, grupo, String(m.msg).slice(0, 60000), m.created_at, motivo, prueba]);
    res.status(201).json({ ok: true });
  }));

  r.get('/reportes', seguro(async (req, res) => {
    if (!req.user.isAdmin) return res.status(403).json({ error: 'Solo administradores' });
    const q = await pool.query('SELECT id, de, sobre, mensaje_id, grupo_id, texto, escrito_en, motivo, prueba, creado_en FROM e2ee_reportes ORDER BY id DESC LIMIT 100');
    const nicks = [...new Set(q.rows.map((x) => x.sobre.toLowerCase()))];
    const k = await pool.query('SELECT nick, clave FROM e2ee_claves WHERE nick = ANY($1::text[]) ORDER BY id DESC', [nicks]);
    const claves = {};
    for (const x of k.rows) (claves[x.nick] ||= []).push(x.clave);
    res.json({ reportes: q.rows.map((x) => ({ ...x, claves: claves[x.sobre.toLowerCase()] || [] })) });
  }));

  return r;
};
