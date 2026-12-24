/**
 * PapusBank — Jarvis: el dueño le habla al PapusBot por WhatsApp y el servidor contesta con datos reales.
 * Montado en /api/v4/jarvis  ·  va en src/routes/jarvis_v4.js  ·  ver docs/jarvis-especificacion-backend.md
 *
 *   POST /ask            { sender, text, msg_id? } → { handled, say?, action?, status? }
 *                        status: ok | fail | confirm | canceled | expired | denied
 *   POST /event          { kind, title, detail? }  → { id }          (caídas, despliegues, errores que ve el bot)
 *   GET  /avisos?after=N → { avisos:[{id, kind, say, created_at}], last_id }
 *   GET  /encargos       → { encargos }     POST /encargos/:id { estado, resultado? } → { ok }
 *   GET  /ordenes        → { ordenes }      (las últimas 50, para revisar qué pidió y qué pasó)
 *   GET  /web            → { apagadas:[pagina], aviso:{id, texto}|null }   (PÚBLICA: la lee la web)
 *
 * Seguridad:
 *  - Todo menos GET /web exige sesión de PapuAdmin (se pregunta a GET /api/control/status, igual que papuadmin_v2).
 *  - /ask compara `sender` (número o ID de WhatsApp, NUNCA el nombre visible) con JARVIS_OWNERS. Sin esa variable, nadie pasa.
 *  - La IA solo elige una acción de la lista. No recibe datos de cuentas ni redacta la respuesta: las respuestas son
 *    plantillas con datos leídos de la base. Lo que devuelva la IA se valida otra vez aquí.
 *  - Toda orden que cambia algo pide "sí" (2 minutos, un solo uso, y cualquier otro mensaje la cancela).
 *  - No hay acciones de PPC, cuentas, claves, SQL ni terminal.
 * Variables: JARVIS_OWNERS (obligatoria), JARVIS_AVISAR_CAIDAS=0, GROQ_API_KEY (la que ya existe), JARVIS_MODELS, JARVIS_PUBLIC_URL, JARVIS_REPO.
 */
'use strict';
const express = require('express');
const http = require('http');
const { makeLimiter, tableColumns, qi, sha256 } = require('./_v4_common');

const TZ = 'America/Bogota';
const TTL_CONFIRM = 2 * 60 * 1000;
const TTL_CTX = 15 * 60 * 1000;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS jarvis_fallos (
  hora timestamptz NOT NULL, metodo text NOT NULL, ruta text NOT NULL, estado int NOT NULL,
  n int NOT NULL DEFAULT 0, ultimo timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (hora, metodo, ruta, estado));
CREATE TABLE IF NOT EXISTS jarvis_eventos (
  id bigserial PRIMARY KEY, kind text NOT NULL, title text NOT NULL, detail text,
  avisar boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS jarvis_eventos_fecha ON jarvis_eventos (created_at DESC);
CREATE TABLE IF NOT EXISTS jarvis_ordenes (
  id bigserial PRIMARY KEY, msg_id text, texto text NOT NULL, accion text, args jsonb, estado text NOT NULL,
  respuesta text, antes jsonb, deshecha boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS jarvis_ordenes_msg ON jarvis_ordenes (msg_id) WHERE msg_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS jarvis_web (
  clave text PRIMARY KEY, valor jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS jarvis_encargos (
  id bigserial PRIMARY KEY, texto text NOT NULL, para text NOT NULL, estado text NOT NULL DEFAULT 'pendiente',
  resultado text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
`;

// ── secciones de la web que se pueden apagar: pagina → [nombre, alias...] ──
const SECCIONES = {
  casino: ['Casino', 'tragaperras', 'tragamonedas'], market: ['Tienda', 'tienda normal'], premiumshop: ['Tienda Premium'],
  exchange: ['Exchange', 'intercambio', 'cambio de p-usd'], stocks: ['Bolsa', 'bolsa de valores', 'acciones'],
  inversiones: ['Inversiones'], loans: ['Préstamos', 'prestamo'], premium: ['Ahorro Premium', 'cuentas premium'],
  gifts: ['Regalos', 'donaciones'], rewards: ['Recompensas'], birthdays: ['Cumpleaños', 'cumples'], leaderboard: ['Ranking'],
  top: ['Top Semanal'], encuestas: ['Encuestas', 'encuesta'], board: ['Board', 'tablon', 'muro'], papubot: ['PapuBot de la web'],
  media: ['Reproductor', 'reproductor de musica'], pareja: ['Parejas', 'pareja'], secrets: ['Logros secretos', 'secretos'], rangos: ['Rangos Olimpo', 'olimpo'],
  jjk: ['Jujutsu Kaisen', 'jujutsu'], nanatsu: ['7 Pecados Capitales', 'nanatsu', 'siete pecados'], frieren: ['Gremio Frieren'],
  ben10: ['Ben 10'], mha: ['My Hero Academia', 'boku no hero'], godzilla: ['Godzilla'], chainsaw: ['Chainsaw Man'], mushoku: ['Mushoku Tensei'],
  deathnote: ['Death Note'], berserk: ['Berserk'], elfen: ['Elfen Lied'], rezero: ['Re:Zero', 're zero'], rimuru: ['Rimuru'],
  bocchi: ['Bocchi the Rock'], vocaloid: ['Vocaloid', 'vocaloids']
};
const BASICAS = /^(inicio|dashboard|transferir|transferencias|envios|historial|perfil|mi perfil|verificacion|login|admin|panel admin|mensajes|saldo|boveda|bovedas|deudas|mis deudas)$/;

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[¿?¡!.,;:"'()*_]+/g, ' ').replace(/\s+/g, ' ').trim();
const corto = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trim() + '…' : s; };
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
const num = (n) => Math.round(Number(n) || 0).toLocaleString('es-CO');
const hora = (d) => new Intl.DateTimeFormat('es-CO', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(d));
const diaHora = (d) => new Intl.DateTimeFormat('es-CO', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(d));

function buscarSeccion(q) {
  const n = norm(q).replace(/^(la |el |los |las )/, '').replace(/^(seccion|pagina|apartado|modulo|parte)( de| del)?( la| el| los| las)? /, '').replace(/ (de|en) (la |el )?(web|pagina|app|papus ?bank)$/, '').trim();
  if (!n) return null;
  for (const [pag, nombres] of Object.entries(SECCIONES)) if (pag === n || nombres.some((x) => norm(x) === n)) return pag;
  return null;
}
const nombreSec = (p) => SECCIONES[p][0];

/** "573001:12@s.whatsapp.net" → "573001@s.whatsapp.net"; solo dígitos → número normal. Grupos y nombres → ''. */
function normSender(s) {
  const m = /^\+?(\d{5,20})(?::\d+)?(@s\.whatsapp\.net|@c\.us|@lid)?$/.exec(String(s || '').trim().toLowerCase().replace(/(?!^)[\s-]/g, ''));
  return m ? m[1] + (m[2] === '@lid' ? '@lid' : '@s.whatsapp.net') : '';
}

// ── rangos de tiempo (día de Bogotá, UTC-5 todo el año) ──
function rango(cual, ahora) {
  const H5 = 5 * 3600000, D = 86400000;
  const hoy = Math.floor((ahora - H5) / D) * D + H5;
  if (cual === 'ayer') return { desde: hoy - D, hasta: hoy, dice: 'ayer' };
  if (cual === 'semana') return { desde: hoy - 6 * D, hasta: ahora + 60000, dice: 'en los últimos 7 días' };
  return { desde: hoy, hasta: ahora + 60000, dice: 'hoy' }; // +1 min: lo que se guarda justo antes de leer también cuenta
}
const cualRango = (t) => /\bayer\b/.test(t) ? 'ayer' : /\bsemana\b|\b7 dias\b|\bsiete dias\b/.test(t) ? 'semana' : 'hoy';

const SI = /^(si|sip|sii+|dale|confirmo|confirmar|hazlo|de una|ok|okey|listo dale|si dale|si hazlo|si confirmo|claro|hagale|hagale pues|sisas|va|bueno)$/;
const NO = /^(no|nop|nel|cancela|cancelar|dejalo|mejor no|no gracias|olvidalo)$/;

/** Reglas rápidas. → { a, args } | { mio:false } | null (que decida la IA) */
function parseLocal(raw) {
  const o = String(raw || '').trim();
  const nombra = /papus ?bank|papu ?bank/.test(norm(o));
  const t = norm(o).replace(/\bq\b/g, 'que').replace(/ (otra vez|de nuevo|ya|ahora)$/, '').replace(/^(pon|activa|prende|muestra) (otra vez|de nuevo) /, '$1 ').replace(/^(oye |hey |ey |hola )?(papus ?bot|papu ?bot|papu|jarvis)\b ?/, '').replace(/^(por favor|porfa) /, '').replace(/ (por favor|porfa)$/, '').trim();
  let m;
  if (!t) return null;
  if (/^(que (puedes|sabes) hacer|que haces|ayuda|comandos)( (en|con|de) papus ?bank)?$/.test(t) && nombra) return { a: 'ayuda', args: {} };

  // avisos en la web (se conserva el texto original)
  if ((m = /^(?:.*?\b)?(?:pon|ponga|ponme|publica|crea|deja)\s+(?:un\s+)?(?:aviso|anuncio|cartel)\b(?:\s+en\s+(?:la\s+)?(?:web|p[aá]gina|papus\s?bank))?\s*(?:que\s+diga|diciendo)?\s*:?\s*([\s\S]+)$/i.exec(o))) {
    const texto = m[1].trim().replace(/^["“'«]+|["”'»]+$/g, '').trim();
    if (texto) return { a: 'poner_aviso', args: { texto } };
  }
  if (/^(quita|borra|saca|elimina|retira) (el |ese |los )?(avisos?|anuncio|cartel)( de (la )?(web|pagina|papus ?bank))?$/.test(t)) return { a: 'quitar_aviso', args: {} };

  if (/^(deshaz|deshacer|devuelve|revierte)( lo( ultimo)?| eso| el ultimo cambio| la ultima| lo que hiciste)?$/.test(t)) return { a: 'deshacer', args: {} };

  if ((m = t.match(/^(quita|quitar|apaga|apagar|oculta|ocultar|esconde|desactiva|desactivar|saca|cierra|pon|poner|prende|prender|activa|activar|muestra|mostrar|abre|devuelve|enciende) (.+)$/))) {
    const pag = buscarSeccion(m[2]);
    const quitar = /^(quit|apag|ocult|escond|desactiv|saca|cierra)/.test(m[1]);
    if (pag) return { a: quitar ? 'quitar_seccion' : 'poner_seccion', args: { seccion: pag } };
    if (quitar && nombra && BASICAS.test(norm(m[2]).replace(/^(la |el |los |las )/, '').replace(/ (de|en) (la )?(web|papus ?bank)$/, ''))) return { a: 'basica', args: {} };
  }

  // plata y cuentas: nunca por aquí
  if (/\b(dale|da|manda|mandale|envia|enviale|regala|regalale|quita|quitale|suma|sumale|resta|restale|acuna|quema|transfiere|transfierele|pon|ponle)\b.*\b(ppc|p-?usd|saldo|plata)\b/.test(t) ||
      /\b(banea|banear|congela|congelar|descongela|desbanea|elimina|borra) (a|la cuenta|al usuario|el usuario)\b/.test(t) ||
      /\b(cambia|cambiar|resetea|dame|dime|cual es)\b.*\b(contrasena|clave|token)\b/.test(t)) return { a: 'fuera', args: {} };

  // cosas de la PC o generales → las sigue atendiendo Papu IA
  if (!nombra && (/\b(clima|temperatura|partidos?|marcador|noticias?|youtube|volumen|brillo|captura|pantallazo|camara|bateria|ventana|escritorio|spotify|google|internet)\b/.test(t) ||
      /^(que hora|la hora|abre|escribe|busca|googlea|reproduce|pausa|bloquea|suspende|instala)\b/.test(t) || /\b(la pc|el pc|el computador|la computadora|mi pc)\b/.test(t))) return { mio: false };
  if (/^(reinicia|reiniciar)\b/.test(t)) return { mio: false }; // Papu IA ya lo hace, con su propia confirmación

  if (/\b(que se (publico|subio|actualizo)|(ultimos?|que) (cambios|despliegues?|updates?|actualizaciones)|que (hay|hubo) de nuevo en (la web|papus ?bank))\b/.test(t)) return { a: 'publicado', args: { cuando: cualRango(t) } };
  if (/\b(que (fallo|fallos|errores|se cayo|se dano|salio mal)|hubo (fallos?|errores)|hay (fallos?|errores)|(los |ultimos )?(fallos|errores) de|muestrame los (fallos|errores))\b/.test(t) || /^(fallos|errores)( de)?( hoy| ayer| la semana)?$/.test(t)) return { a: 'fallos', args: { cuando: cualRango(t) } };
  if (/\b(que (hay|esta|sigue|tengo|queda) pendientes?|pendientes|mis encargos|los encargos|encargos)\b/.test(t) && !/^(anota|agrega)/.test(t)) return { a: 'pendientes', args: {} };
  if (/^(como (esta|va|anda)|estado( de| del)?)( el)?( servidor| papus ?bank| la web| el banco| todo en papus ?bank)( hoy)?$/.test(t)) return { a: 'estado', args: {} };
  if (/^(que (hay|hubo|paso|ha pasado|a pasado|paso de nuevo|tenemos)|resumen|resumeme|como (estuvo|va) (el dia|papus ?bank)|cuentame|novedades)( de| del| en| lo de| que paso)?( papus ?bank)?( de| del| en)?( dia)?( hoy| ayer| (la|esta) semana)( en papus ?bank)?$/.test(t) ||
      /^(que (hay|hubo|paso|ha pasado)|resumen|novedades)( de| en)? papus ?bank$/.test(t) || /^resumen$/.test(t)) return { a: 'resumen', args: { cuando: cualRango(t) } };
  return null;
}
const REPITE = /^(no )?((me ref(eria|iero)|hablo|hablaba|digo|decia|pero)( a| en| de| sobre)?|en|de|sobre|a)( lo de)?( mi)? (papus ?bank|papu ?bank)$/;

const ACCIONES = {
  resumen: 'qué pasó o qué hay (args.cuando: hoy|ayer|semana)', fallos: 'errores, caídas (args.cuando)', estado: 'cómo está el servidor ahora',
  publicado: 'qué cambios se publicaron en la web (args.cuando)', pendientes: 'encargos pendientes', ayuda: 'qué puede hacer Jarvis',
  quitar_seccion: 'apagar una sección de la web (args.seccion)', poner_seccion: 'volver a prender una sección (args.seccion)',
  poner_aviso: 'mostrar un aviso en la web (args.texto, copiado EXACTO del mensaje)', quitar_aviso: 'quitar el aviso', deshacer: 'deshacer la última orden',
  encargo: 'pedir un cambio, arreglo o función nueva que alguien tiene que programar', fuera: 'mover PPC, tocar cuentas, baneos, claves, base de datos o terminal'
};
const esAccion = (a) => typeof a === 'string' && Object.prototype.hasOwnProperty.call(ACCIONES, a);
function promptIA() {
  return 'Clasificas mensajes de WhatsApp de Said, dueño de PapusBank (una web de banco ficticio de su clan, con moneda PPC). Respondes SOLO un JSON: ' +
    '{"mio":true|false,"accion":"nombre o null","args":{}}.\n"mio" es true solo si habla de PapusBank, su web, su servidor, sus cambios o sus encargos. ' +
    'Saludos, charla, clima, deportes, noticias, o controlar la PC (abrir programas, capturas, volumen, reiniciar) son "mio":false.\n' +
    'Si no estás seguro de qué acción es, "accion":null.\nAcciones:\n' + Object.entries(ACCIONES).map(([k, d]) => '- ' + k + ': ' + d).join('\n') +
    '\nSecciones válidas: ' + Object.entries(SECCIONES).map(([k, v]) => k + ' (' + v[0] + ')').join(', ') + '.';
}

module.exports = function crear(deps = {}) {
  const env = deps.env || process.env;
  const pool = deps.pool || require('../config/db');
  const doFetch = deps.fetch || ((...a) => fetch(...a));
  const now = deps.now || Date.now;
  const PORT = env.PORT || 3001;
  const REPO = env.JARVIS_REPO || 'lospapusXDD/papubank';
  const PUBLIC_URL = (env.JARVIS_PUBLIC_URL || 'https://papusbank.serveousercontent.com').replace(/\/+$/, '');
  const MODELS = String(env.JARVIS_MODELS || env.PA_ASSIST_MODELS || env.GROQ_MODELS || 'openai/gpt-oss-20b,llama-3.3-70b-versatile').split(',').map((s) => s.trim()).filter(Boolean);
  const owners = () => String(env.JARVIS_OWNERS || '').split(',').map(normSender).filter(Boolean);

  let ready = null;
  const ensure = () => (ready = ready || pool.query(SCHEMA).then(() => alArrancar().catch((e) => console.error('[jarvis_v4] arranque', e.message))).catch((e) => { ready = null; throw e; }));

  async function evento(kind, title, detail, avisar) {
    const r = await pool.query('INSERT INTO jarvis_eventos (kind, title, detail, avisar) VALUES ($1,$2,$3,$4) RETURNING id', [kind, corto(title, 160), detail ? corto(detail, 500) : null, !!avisar]);
    return Number(r.rows[0].id);
  }

  // ── vigilancia: latido (para saber cuánto estuvo apagado) y enlace público ──
  const AVISAR_CAIDAS = env.JARVIS_AVISAR_CAIDAS !== '0'; // con 0 se callan (si el bot vuelve a tener su propio aviso de caídas)
  const durar = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? plural(m, 'minuto', 'minutos') : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };
  async function latido() {
    await pool.query("INSERT INTO jarvis_web (clave, valor) VALUES ('latido', $1) ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, updated_at = now()", [JSON.stringify({ t: now() })]);
  }
  async function alArrancar() {
    const q = await pool.query("SELECT valor FROM jarvis_web WHERE clave = 'latido'");
    const t = q.rowCount ? Number(q.rows[0].valor.t) : 0, fuera = t ? now() - t : 0;
    await evento('arranque', 'El servidor arrancó');
    if (fuera > 5 * 60000) await evento('caida', 'El servidor estuvo apagado unos ' + durar(fuera), 'Desde ' + diaHora(t), AVISAR_CAIDAS);
    await latido();
  }
  const pub = { malas: 0, desde: 0 };
  async function vigilar() {
    try { await ensure(); await latido(); } catch (_) { return; }
    let ok = false; try { ok = (await pedir(PUBLIC_URL + '/api/health', 8000)).ok; } catch (_) {}
    try {
      if (!ok) { if (!pub.malas++) pub.desde = now(); if (pub.malas === 2) await evento('caida', 'Se cayó el enlace público (el túnel)', 'Desde ' + hora(pub.desde), AVISAR_CAIDAS); }
      else { if (pub.malas >= 2) await evento('vuelta', 'Volvió el enlace público', 'Estuvo caído unos ' + durar(now() - pub.desde), AVISAR_CAIDAS); pub.malas = 0; }
    } catch (e) { console.error('[jarvis_v4] vigilar', e.message); }
  }
  if (!deps.sinReloj) { const v = setInterval(vigilar, 120000); if (v.unref) v.unref(); const i = setTimeout(vigilar, 20000); if (i.unref) i.unref(); }

  // ── registro de errores 5xx (se junta en memoria y se guarda cada minuto) ──
  let buf = new Map();
  function rutaDe(req) {
    if (req.route && typeof req.route.path === 'string') return ((req.baseUrl || '') + (req.route.path === '/' ? '' : req.route.path)).slice(0, 120) || '/';
    return '/' + String(req.originalUrl || '').split('?')[0].split('/').filter(Boolean).slice(0, 3).join('/').slice(0, 80);
  }
  function captura(req, res, next) {
    res.on('finish', () => {
      if (res.statusCode < 500) return;
      const k = JSON.stringify([req.method, rutaDe(req), res.statusCode]);
      if (!buf.has(k) && buf.size >= 200) return;
      buf.set(k, (buf.get(k) || 0) + 1);
    });
    next();
  }
  async function guardarFallos() {
    if (!buf.size) return;
    const lote = buf; buf = new Map();
    try { await ensure(); } catch (e) { return; }
    for (const [k, n] of lote) {
      const [metodo, ruta, estado] = JSON.parse(k);
      try {
        const r = await pool.query(`INSERT INTO jarvis_fallos (hora, metodo, ruta, estado, n) VALUES (date_trunc('hour', now()), $1, $2, $3, $4)
          ON CONFLICT (hora, metodo, ruta, estado) DO UPDATE SET n = jarvis_fallos.n + EXCLUDED.n, ultimo = now() RETURNING n`, [metodo, ruta, estado, n]);
        const total = Number(r.rows[0].n);
        if (total >= 5 && total - n < 5) await evento('repetido', metodo + ' ' + ruta + ' está fallando', 'Va ' + total + ' veces en esta hora (error ' + estado + ').', true);
      } catch (e) { console.error('[jarvis_v4] fallos', e.message); }
    }
  }
  const timer = setInterval(guardarFallos, 60000); if (timer.unref) timer.unref();

  // ── lecturas ──
  async function contar(tabla, r, extra) {
    const cols = await tableColumns(pool, tabla);
    const c = ['created_at', 'timestamp', 'joined_at', 'created'].find((x) => cols.has(x));
    if (!c) throw new Error('sin fecha en ' + tabla);
    const tipo = cols.get(c); let desde, hasta;
    if (/timestamp|date/.test(tipo)) { desde = new Date(r.desde); hasta = new Date(r.hasta); }
    else if (/bigint|numeric|double/.test(tipo)) { desde = r.desde; hasta = r.hasta; }
    else throw new Error('fecha rara en ' + tabla);
    return pool.query(extra.sql.replace(/\{t\}/g, qi(c)), [desde, hasta]);
  }
  const NOTEST = (c) => `lower(${c}) NOT LIKE 'zzpt\\_%'`;

  async function resumen(cuando) {
    const r = rango(cuando, now()); const li = [], mal = [];
    const paso = async (que, fn) => { try { const x = await fn(); if (x) li.push(x); } catch (e) { mal.push(que); console.error('[jarvis_v4] resumen', que, e.message); } };
    await paso('envíos', async () => {
      const q = await contar('transactions', r, { sql: `SELECT count(*)::int AS n, COALESCE(sum(t.amount),0) AS ppc, count(DISTINCT lower(t.from_nick))::int AS gente FROM transactions t
        WHERE t.{t} >= $1 AND t.{t} < $2 AND lower(t.from_nick) <> lower(t.to_nick) AND ${NOTEST('t.from_nick')}
          AND EXISTS (SELECT 1 FROM users u WHERE lower(u.nick) = lower(t.from_nick)) AND EXISTS (SELECT 1 FROM users u WHERE lower(u.nick) = lower(t.to_nick))` });
      const x = q.rows[0];
      return x.n ? '*Envíos:* ' + num(x.n) + ' entre ' + plural(x.gente, 'persona', 'personas') + ', ' + num(x.ppc) + ' PPC en total.' : '*Envíos:* ninguno.';
    });
    await paso('cuentas nuevas', async () => {
      const q = await contar('users', r, { sql: `SELECT nick FROM users WHERE {t} >= $1 AND {t} < $2 AND ${NOTEST('nick')} ORDER BY {t} DESC LIMIT 50` });
      const n = q.rowCount;
      return n ? '*Cuentas nuevas:* ' + n + ' (' + q.rows.slice(0, 5).map((x) => x.nick).join(', ') + (n > 5 ? '…' : '') + ').' : '*Cuentas nuevas:* ninguna.';
    });
    await paso('publicaciones', async () => {
      const q = await contar('board', r, { sql: 'SELECT count(*)::int AS n FROM board WHERE {t} >= $1 AND {t} < $2' });
      return q.rows[0].n ? '*Board:* ' + plural(q.rows[0].n, 'publicación', 'publicaciones') + '.' : null;
    });
    await paso('fallos', async () => {
      const f = await leerFallos(r);
      const caidas = f.eventos.filter((e) => e.kind === 'caida').length;
      if (!f.total && !caidas) return '*Fallos:* ninguno registrado.';
      return '*Fallos:* ' + [f.total && plural(f.total, 'error del servidor', 'errores del servidor'), caidas && plural(caidas, 'caída', 'caídas')].filter(Boolean).join(' y ') + '. Pregúntame "qué falló" y te cuento.';
    });
    await paso('encargos', async () => {
      const q = await pool.query("SELECT count(*)::int AS n FROM jarvis_encargos WHERE estado = 'pendiente'");
      return q.rows[0].n ? '*Pendientes:* ' + plural(q.rows[0].n, 'encargo', 'encargos') + '.' : null;
    });
    if (!li.length) return { ok: false, say: 'No pude leer la base de PapusBank ahora mismo. Pregúntame "cómo está el servidor".' };
    return { ok: true, say: 'Esto pasó ' + r.dice + ' en PapusBank:\n\n' + li.join('\n') + (mal.length ? '\n\nNo pude leer: ' + mal.join(', ') + '.' : '') };
  }

  async function leerFallos(r) {
    await guardarFallos();
    const d = [new Date(r.desde), new Date(r.hasta)];
    const [a, b] = await Promise.all([
      pool.query('SELECT metodo, ruta, estado, sum(n)::int AS n, max(ultimo) AS ultimo FROM jarvis_fallos WHERE ultimo >= $1 AND ultimo < $2 GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 50', d),
      pool.query("SELECT kind, title, detail, created_at FROM jarvis_eventos WHERE kind IN ('caida','vuelta','error','arranque') AND created_at >= $1 AND created_at < $2 ORDER BY id DESC LIMIT 40", d)]);
    return { rutas: a.rows, total: a.rows.reduce((s, x) => s + x.n, 0), eventos: b.rows };
  }
  async function fallos(cuando) {
    const r = rango(cuando, now()); const f = await leerFallos(r); const li = [];
    f.rutas.slice(0, 5).forEach((x) => li.push('- ' + x.metodo + ' ' + x.ruta + ': ' + plural(x.n, 'vez', 'veces') + ', la última ' + (cuando === 'semana' ? diaHora : hora)(x.ultimo) + ' (error ' + x.estado + ').'));
    f.eventos.filter((e) => e.kind !== 'arranque').slice(0, 5).forEach((e) => li.push('- ' + (cuando === 'semana' ? diaHora : hora)(e.created_at) + ': ' + e.title + (e.detail ? ' (' + corto(e.detail, 90) + ')' : '') + '.'));
    const arr = f.eventos.filter((e) => e.kind === 'arranque').length;
    const cola = arr ? '\n\nEl servidor arrancó ' + plural(arr, 'vez', 'veces') + ' ' + r.dice + '.' : '';
    if (!li.length) return { ok: true, say: 'No tengo fallos registrados ' + r.dice + ' en PapusBank.' + cola };
    return { ok: true, say: 'Esto falló ' + r.dice + ':\n\n' + li.join('\n') + (f.rutas.length > 5 ? '\ny ' + plural(f.rutas.length - 5, 'ruta más', 'rutas más') + '.' : '') + cola };
  }

  async function pedir(url, ms, headers) {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
    try { return await doFetch(url, { signal: c.signal, headers: Object.assign({ 'User-Agent': 'papusbank-jarvis' }, headers) }); } finally { clearTimeout(t); }
  }
  async function estado() {
    const t0 = now(); let db = true;
    try { await pool.query('SELECT 1'); } catch (_) { db = false; }
    const ms = now() - t0; let pub = false;
    try { pub = (await pedir(PUBLIC_URL + '/api/health', 5000)).ok; } catch (_) {}
    const up = process.uptime(), hh = Math.floor(up / 3600), mm = Math.floor((up % 3600) / 60);
    const li = ['*Servidor:* encendido hace ' + (hh ? hh + ' h ' : '') + mm + ' min.', '*Base de datos:* ' + (db ? 'responde (' + ms + ' ms).' : 'NO responde.'),
      '*Enlace público:* ' + (pub ? 'funciona, la gente puede entrar.' : 'NO responde. Es el túnel: desde afuera no se puede entrar.')];
    return { ok: db && pub, say: (db && pub ? 'PapusBank está bien.' : 'PapusBank tiene un problema.') + '\n\n' + li.join('\n') };
  }

  const ghCache = { t: 0, k: '', v: null };
  async function publicado(cuando) {
    const r = rango(cuando, now());
    if (ghCache.k !== cuando || now() - ghCache.t > 60000) {
      const H = { Accept: 'application/vnd.github+json' }, b = 'https://api.github.com/repos/' + REPO;
      const [c, a] = await Promise.all([pedir(b + '/commits?per_page=30&since=' + new Date(r.desde).toISOString() + '&until=' + new Date(r.hasta).toISOString(), 5000, H),
        pedir(b + '/actions/runs?branch=main&status=completed&per_page=10', 5000, H).catch(() => null)]);
      if (!c.ok) throw new Error('GitHub ' + c.status);
      ghCache.v = { commits: await c.json(), runs: a && a.ok ? (await a.json()).workflow_runs || [] : [] };
      ghCache.t = now(); ghCache.k = cuando;
    }
    const { commits, runs } = ghCache.v;
    if (!commits.length) return { ok: true, say: 'No se publicó nada en la web de PapusBank ' + r.dice + '.' };
    const li = commits.slice(0, 5).map((x) => '- ' + (cuando === 'semana' ? diaHora : hora)(x.commit.committer.date) + ': ' + corto(x.commit.message.split('\n')[0], 110));
    const pr = runs.find((x) => /prueba/i.test(x.name || '')) || runs[0];
    const prueba = !pr ? '' : pr.conclusion === 'success' ? '\n\nLas últimas pruebas pasaron.' : '\n\nOjo: las últimas pruebas fallaron.';
    return { ok: true, say: plural(commits.length, 'cambio publicado', 'cambios publicados') + ' ' + r.dice + ' en la web:\n\n' + li.join('\n') + (commits.length > 5 ? '\ny ' + (commits.length - 5) + ' más.' : '') + prueba };
  }

  async function pendientes() {
    const q = await pool.query("SELECT id, texto, para, created_at FROM jarvis_encargos WHERE estado = 'pendiente' ORDER BY id LIMIT 15");
    if (!q.rowCount) return { ok: true, say: 'No tienes encargos pendientes.' };
    return { ok: true, say: 'Tienes ' + plural(q.rowCount, 'encargo pendiente', 'encargos pendientes') + ':\n\n' + q.rows.map((x) => '- #' + x.id + ' (' + quien(x.para) + '): ' + corto(x.texto, 100)).join('\n') };
  }
  const quien = (p) => (p === 'grok' ? 'Grok' : 'Claude');

  // ── cambios en la web (sección apagada / aviso) ──
  let webCache = { t: 0, v: null };
  async function leerWeb() {
    const q = await pool.query('SELECT clave, valor FROM jarvis_web');
    const v = { apagadas: [], aviso: null };
    q.rows.forEach((x) => { if (x.clave === 'aviso') v.aviso = x.valor; else if (x.clave.startsWith('sec:') && SECCIONES[x.clave.slice(4)]) v.apagadas.push(x.clave.slice(4)); });
    v.apagadas.sort(); return v;
  }
  /** Cambia una clave y devuelve lo que había. valor null = borrar. */
  async function ponerWeb(clave, valor) {
    const a = await pool.query('SELECT valor FROM jarvis_web WHERE clave = $1', [clave]);
    if (valor === null) await pool.query('DELETE FROM jarvis_web WHERE clave = $1', [clave]);
    else await pool.query('INSERT INTO jarvis_web (clave, valor) VALUES ($1,$2) ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, updated_at = now()', [clave, JSON.stringify(valor)]);
    webCache.t = 0;
    return { clave, valor: a.rowCount ? a.rows[0].valor : null };
  }

  // Cada orden: pregunta(args) → { ask } o { say, status } si no hay nada que hacer; hacer(args) → { ok, say, antes? }
  const ORDENES = {
    quitar_seccion: {
      async pregunta(a) { return (await leerWeb()).apagadas.includes(a.seccion) ? { say: nombreSec(a.seccion) + ' ya está quitado de la web.' } : { ask: '¿Quito *' + nombreSec(a.seccion) + '* de la web de PapusBank? Nadie lo verá hasta que me digas que lo ponga.' }; },
      async hacer(a) { const antes = await ponerWeb('sec:' + a.seccion, { desde: new Date(now()).toISOString() }); return { ok: true, antes, say: 'Listo, quité ' + nombreSec(a.seccion) + ' de la web. En un minuto deja de verse en todas partes.' }; }
    },
    poner_seccion: {
      async pregunta(a) { return !(await leerWeb()).apagadas.includes(a.seccion) ? { say: nombreSec(a.seccion) + ' ya está puesto en la web.' } : { ask: '¿Vuelvo a poner *' + nombreSec(a.seccion) + '* en la web de PapusBank?' }; },
      async hacer(a) { const antes = await ponerWeb('sec:' + a.seccion, null); return { ok: true, antes, say: 'Listo, ' + nombreSec(a.seccion) + ' está otra vez en la web.' }; }
    },
    poner_aviso: {
      async pregunta(a) { return { ask: '¿Pongo este aviso para todos en la web de PapusBank?\n\n"' + a.texto + '"' }; },
      async hacer(a) { const antes = await ponerWeb('aviso', { id: sha256(a.texto + now()).slice(0, 10), texto: a.texto }); return { ok: true, antes, say: 'Listo, el aviso ya está en la web. Para sacarlo dime "quita el aviso".' }; }
    },
    quitar_aviso: {
      async pregunta() { const w = await leerWeb(); return w.aviso ? { ask: '¿Quito el aviso de la web?\n\n"' + w.aviso.texto + '"' } : { say: 'No hay ningún aviso puesto en la web.' }; },
      async hacer() { const antes = await ponerWeb('aviso', null); return { ok: true, antes, say: 'Listo, quité el aviso.' }; }
    },
    encargo: {
      async pregunta(a) { return { ask: '¿Lo dejo como encargo para ' + quien(a.para) + '?\n\n"' + a.texto + '"' }; },
      async hacer(a) { const q = await pool.query('INSERT INTO jarvis_encargos (texto, para) VALUES ($1,$2) RETURNING id', [a.texto, a.para]); return { ok: true, say: 'Anotado: encargo #' + q.rows[0].id + ' para ' + quien(a.para) + '. Todavía no está hecho; te aviso cuando lo terminen.' }; }
    },
    deshacer: {
      async pregunta(a) {
        const q = await pool.query("SELECT id, accion, args, antes FROM jarvis_ordenes WHERE estado = 'ok' AND antes IS NOT NULL AND deshecha = false ORDER BY id DESC LIMIT 1");
        if (!q.rowCount) return { say: 'No tengo ninguna orden que pueda deshacer.' };
        const o = q.rows[0]; a.id = String(o.id);
        const que = { quitar_seccion: () => 'vuelvo a poner ' + nombreSec(o.args.seccion), poner_seccion: () => 'vuelvo a quitar ' + nombreSec(o.args.seccion),
          poner_aviso: () => (o.antes.valor ? 'dejo el aviso que había antes' : 'quito el aviso'), quitar_aviso: () => 'vuelvo a poner el aviso' }[o.accion];
        return { ask: '¿Deshago lo último? O sea, ' + que() + '.' };
      },
      async hacer(a) {
        const q = await pool.query('UPDATE jarvis_ordenes SET deshecha = true WHERE id = $1 AND deshecha = false RETURNING antes', [a.id]);
        if (!q.rowCount) return { ok: false, say: 'Eso ya estaba deshecho.' };
        await ponerWeb(q.rows[0].antes.clave, q.rows[0].antes.valor);
        return { ok: true, say: 'Listo, lo dejé como estaba antes.' };
      }
    }
  };
  const LECTURAS = {
    resumen: (a) => resumen(a.cuando), fallos: (a) => fallos(a.cuando), estado, publicado: (a) => publicado(a.cuando), pendientes,
    ayuda: async () => ({ ok: true, say: 'Sobre PapusBank me puedes preguntar o pedir:\n\n- *Preguntas:* qué hay hoy, qué falló, cómo está, qué se publicó, qué hay pendiente.\n- *Web:* "quita el casino", "pon el casino", "pon un aviso que diga…", "quita el aviso", "deshaz lo último".\n- *Encargos:* "arregla…" o "agrega…" se lo dejo a Grok o a Claude.\n\nAntes de cambiar algo te pido un sí. No muevo PPC ni toco cuentas.' }),
    fuera: async () => ({ ok: false, status: 'denied', say: 'Eso no lo hago por WhatsApp: mover PPC, tocar cuentas o ver claves solo se puede en PapuAdmin.' }),
    basica: async () => ({ ok: false, status: 'denied', say: 'Esa sección es básica y no la quito desde aquí, porque la gente se quedaría sin usar el banco.' })
  };

  /** Limpia lo que venga de las reglas o de la IA. → { a, args } | { say } | null */
  function validar(a, args, raw) {
    args = args && typeof args === 'object' ? args : {};
    if (['resumen', 'fallos', 'publicado'].includes(a)) return { a, args: { cuando: ['hoy', 'ayer', 'semana'].includes(args.cuando) ? args.cuando : 'hoy' } };
    if (LECTURAS[a] || a === 'quitar_aviso' || a === 'deshacer') return { a, args: {} };
    if (a === 'quitar_seccion' || a === 'poner_seccion') {
      const s = Object.prototype.hasOwnProperty.call(SECCIONES, args.seccion) ? args.seccion : buscarSeccion(args.seccion);
      return s ? { a, args: { seccion: s } } : { say: 'No reconocí esa sección. Dime el nombre como sale en el menú de la web, por ejemplo "quita el casino".' };
    }
    if (a === 'poner_aviso') {
      const texto = String(args.texto || '').replace(/\s+/g, ' ').trim();
      if (!texto || !norm(raw).includes(norm(texto))) return { say: 'Dime el aviso así: pon un aviso que diga: y el texto.' }; // nunca un texto que él no escribió
      if (texto.length > 220) return { say: 'Ese aviso es muy largo (' + texto.length + ' letras). Mándamelo de máximo 220.' };
      return { a, args: { texto } };
    }
    if (a === 'encargo') {
      const texto = corto(raw, 500);
      return { a, args: { texto, para: /\b(bot|bots|whatsapp|clan|pc|papuadmin|warn|grupo)\b/.test(norm(raw)) ? 'grok' : 'claude' } };
    }
    return null;
  }

  async function preguntarIA(texto, previos) {
    const key = env.GROQ_API_KEY; if (!key) return null;
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 5000); // en total: el bot espera 8 s
    try {
      for (const model of MODELS) {
        try {
          const r = await doFetch('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', signal: c.signal, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, temperature: 0, max_tokens: 400, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: promptIA() },
              { role: 'user', content: (previos.length ? 'Mensajes anteriores: ' + JSON.stringify(previos) + '\n' : '') + 'Mensaje: ' + JSON.stringify(texto) }] }) });
          if (!r.ok) continue;
          const j = await r.json(); const m = /\{[\s\S]*\}/.exec((((j.choices || [])[0] || {}).message || {}).content || '');
          if (m) return JSON.parse(m[0]);
        } catch (e) { if (c.signal.aborted) return null; }
      }
      return null;
    } finally { clearTimeout(t); }
  }

  // ── conversación (en memoria, por remitente) ──
  const ctxs = new Map();
  function ctxDe(s) {
    let c = ctxs.get(s);
    if (!c || now() - c.t > TTL_CTX) { c = { t: now(), previos: [], pend: null }; ctxs.set(s, c); }
    c.t = now(); return c;
  }
  async function anotar(o) {
    await pool.query('INSERT INTO jarvis_ordenes (msg_id, texto, accion, args, estado, respuesta, antes) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',
      [o.msg_id || null, corto(o.texto, 500), o.accion || null, o.args ? JSON.stringify(o.args) : null, o.estado, o.say || null, o.antes ? JSON.stringify(o.antes) : null]);
  }

  async function decidir(ctx, texto) {
    const n = norm(texto);
    if (REPITE.test(n)) {
      const ant = ctx.previos[ctx.previos.length - 1];
      if (!ant) return { a: 'resumen', args: { cuando: 'hoy' } };
      const p = parseLocal(ant + ' en papusbank') || parseLocal(ant);
      if (p && p.a) return Object.assign({ raw: ant }, p);
      const ia = await preguntarIA(ant + ' (se refiere a PapusBank)', []);
      if (ia && esAccion(ia.accion)) return { a: ia.accion, args: ia.args, raw: ant };
      return { a: 'resumen', args: { cuando: cualRango(norm(ant)) } };
    }
    const l = parseLocal(texto);
    if (l) return l;
    const ia = await preguntarIA(texto, ctx.previos.slice(-3));
    if (ia && ia.mio === true && esAccion(ia.accion)) return { a: ia.accion, args: ia.args };
    if (/papus ?bank|papu ?bank/.test(n)) return { say: 'No entendí qué necesitas de PapusBank. Prueba con "qué hay hoy", "qué falló" o "quita el casino".' };
    return { mio: false };
  }

  async function atender(sender, texto, msg_id) {
    const ctx = ctxDe(sender), n = norm(texto), pend = ctx.pend;
    ctx.pend = null; // cualquier mensaje consume la confirmación: nunca sirve dos veces ni para otra cosa
    if (pend && (SI.test(n) || NO.test(n))) {
      let r;
      if (NO.test(n)) r = { status: 'canceled', say: 'Listo, no hice nada.' };
      else if (now() > pend.hasta) r = { status: 'expired', say: 'Pasaron más de 2 minutos y no hice nada. Pídemelo otra vez.' };
      else {
        try { const x = await ORDENES[pend.a].hacer(pend.args); r = { status: x.ok ? 'ok' : 'fail', say: x.say, antes: x.antes }; }
        catch (e) { console.error('[jarvis_v4]', pend.a, e.message); r = { status: 'fail', say: 'No pude hacerlo: falló al guardar en la base de datos. Pregúntame "cómo está el servidor" antes de repetirlo.' }; }
      }
      await anotar({ msg_id, texto: pend.texto, accion: pend.a, args: pend.args, estado: r.status, say: r.say, antes: r.antes }).catch((e) => console.error('[jarvis_v4] orden', e.message));
      return { handled: true, action: pend.a, status: r.status, say: r.say };
    }

    const d = await decidir(ctx, texto);
    if (!REPITE.test(n)) { ctx.previos.push(corto(texto, 300)); if (ctx.previos.length > 5) ctx.previos.shift(); }
    if (d.mio === false) return { handled: false };
    const v = d.say ? d : validar(d.a, d.args, d.raw || texto);
    if (!v) return { handled: false };
    let r;
    if (v.say) r = { status: 'fail', say: v.say };
    else {
      try {
        if (ORDENES[v.a]) {
          const p = await ORDENES[v.a].pregunta(v.args);
          if (p.ask) { ctx.pend = { a: v.a, args: v.args, texto: corto(d.raw || texto, 500), hasta: now() + TTL_CONFIRM }; r = { status: 'confirm', say: p.ask + '\n\nResponde *sí* o *no*.' }; }
          else r = { status: 'ok', say: p.say };
        } else { const x = await LECTURAS[v.a](v.args); r = { status: x.status || (x.ok ? 'ok' : 'fail'), say: x.say }; }
      } catch (e) { console.error('[jarvis_v4]', v.a, e.message); r = { status: 'fail', say: v.a === 'publicado' ? 'No pude leer los cambios en GitHub ahora. Intenta en un rato.' : 'No pude leer eso de PapusBank ahora. Pregúntame "cómo está el servidor".' }; }
    }
    if (r.status !== 'confirm') await anotar({ msg_id, texto, accion: v.a, args: v.args, estado: r.status === 'ok' ? 'leido' : r.status, say: r.say }).catch((e) => console.error('[jarvis_v4] orden', e.message));
    return { handled: true, action: v.a || null, status: r.status, say: r.say };
  }

  // ── rutas ──
  const router = express.Router();
  router.use(express.json({ limit: '32kb' }));
  router.use((req, res, next) => ensure().then(() => next(), (e) => { console.error('[jarvis_v4] tablas', e.message); res.status(503).json({ error: 'Servicio no disponible' }); }));

  router.get('/web', async (req, res) => {
    try {
      if (!webCache.v || now() - webCache.t > 10000) webCache = { v: await leerWeb(), t: now() };
      res.set('Cache-Control', 'no-store').json(webCache.v);
    } catch (e) { console.error('[jarvis_v4] web', e.message); res.status(500).json({ error: 'Error' }); }
  });

  const okCache = new Map();
  const controlOk = deps.controlOk || function (req) {
    const tok = req.get('x-control-token') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || '', cookie = req.get('cookie') || '';
    if (!tok && !/pb_control=/.test(cookie)) return Promise.resolve(false);
    const k = sha256(tok + '|' + cookie), c = okCache.get(k);
    if (c && c.exp > Date.now()) return Promise.resolve(c.ok);
    return new Promise((resolve) => {
      const r = http.request({ host: '127.0.0.1', port: PORT, path: '/api/control/status', method: 'GET', timeout: 4000, headers: { cookie, 'x-control-token': tok, authorization: tok ? 'Bearer ' + tok : '' } }, (resp) => {
        resp.resume(); const ok = resp.statusCode === 200;
        if (okCache.size > 300) okCache.clear();
        okCache.set(k, { ok, exp: Date.now() + (ok ? 30000 : 5000) }); resolve(ok);
      });
      r.on('error', () => resolve(false)); r.on('timeout', () => { r.destroy(); resolve(false); }); r.end();
    });
  };
  router.use(async (req, res, next) => { try { if (await controlOk(req)) return next(); } catch (_) {} res.status(401).json({ error: 'Clave de control requerida' }); });
  const lim = makeLimiter({ windowMs: 60000, max: deps.maxPorMin || 60 });
  router.use((req, res, next) => (lim('jarvis').ok ? next() : res.status(429).json({ error: 'Muchos mensajes seguidos' })));
  const seguro = (fn) => (req, res) => fn(req, res).catch((e) => { console.error('[jarvis_v4]', req.path, e.message); if (!res.headersSent) res.status(500).json({ error: 'Error' }); });

  const enCurso = new Map(); // un mensaje a la vez por persona
  router.post('/ask', seguro(async (req, res) => {
    const b = req.body || {}, sender = normSender(b.sender), texto = String(b.text || '').trim().slice(0, 1500);
    if (!sender || !owners().includes(sender)) return res.status(403).json({ handled: false, error: 'Solo el dueño puede usar Jarvis' });
    if (!texto) return res.status(400).json({ handled: false, error: 'Mensaje vacío' });
    const msg_id = /^[\w.:@-]{1,120}$/.test(String(b.msg_id || '')) ? String(b.msg_id) : null;
    const turno = (enCurso.get(sender) || Promise.resolve()).catch(() => {}).then(async () => {
      if (msg_id) {
        const q = await pool.query('SELECT accion, estado, respuesta FROM jarvis_ordenes WHERE msg_id = $1', [msg_id]);
        if (q.rowCount) return { handled: true, action: q.rows[0].accion, status: q.rows[0].estado === 'leido' ? 'ok' : q.rows[0].estado, say: q.rows[0].respuesta, duplicate: true };
      }
      return atender(sender, texto, msg_id);
    });
    enCurso.set(sender, turno);
    res.json(await turno);
  }));

  router.post('/event', seguro(async (req, res) => {
    const b = req.body || {};
    if (!['caida', 'vuelta', 'despliegue', 'error'].includes(b.kind) || !String(b.title || '').trim()) return res.status(400).json({ error: 'Datos inválidos' });
    res.status(201).json({ id: await evento(b.kind, String(b.title), b.detail ? String(b.detail) : null) });
  }));

  router.get('/avisos', seguro(async (req, res) => {
    const after = Math.max(0, parseInt(req.query.after, 10) || 0);
    const q = await pool.query('SELECT id, kind, title, detail, created_at FROM jarvis_eventos WHERE avisar AND id > $1 ORDER BY id LIMIT 20', [after]);
    res.json({ avisos: q.rows.map((x) => ({ id: Number(x.id), kind: x.kind, say: x.title + '.' + (x.detail ? ' ' + x.detail : ''), created_at: x.created_at })), last_id: q.rowCount ? Number(q.rows[q.rowCount - 1].id) : after });
  }));

  router.get('/encargos', seguro(async (req, res) => { const q = await pool.query('SELECT * FROM jarvis_encargos ORDER BY id DESC LIMIT 100'); res.json({ encargos: q.rows }); }));
  router.post('/encargos/:id', seguro(async (req, res) => {
    const b = req.body || {}, id = parseInt(req.params.id, 10);
    if (!(id > 0) || !['hecho', 'fallo', 'cancelado'].includes(b.estado)) return res.status(400).json({ error: 'Datos inválidos' });
    const q = await pool.query("UPDATE jarvis_encargos SET estado = $2, resultado = $3, updated_at = now() WHERE id = $1 AND estado = 'pendiente' RETURNING texto, para", [id, b.estado, b.resultado ? corto(b.resultado, 400) : null]);
    if (!q.rowCount) return res.status(404).json({ error: 'No hay un encargo pendiente con ese número' });
    const x = q.rows[0], dice = { hecho: 'terminó', fallo: 'no pudo con', cancelado: 'canceló' }[b.estado];
    await evento('encargo', quien(x.para) + ' ' + dice + ' el encargo #' + id + ': ' + corto(x.texto, 90), b.resultado ? String(b.resultado) : null, true);
    res.json({ ok: true });
  }));
  router.get('/ordenes', seguro(async (req, res) => { const q = await pool.query('SELECT id, texto, accion, args, estado, respuesta, deshecha, created_at FROM jarvis_ordenes ORDER BY id DESC LIMIT 50'); res.json({ ordenes: q.rows }); }));

  return { router, captura, guardarFallos, vigilar, iniciar: ensure };
};
module.exports._test = { parseLocal, buscarSeccion, normSender, rango, REPITE, SECCIONES, norm };
