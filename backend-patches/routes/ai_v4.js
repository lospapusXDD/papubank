/**
 * PapusBank — PapuBot por el servidor  ·  montado en /api/v4/ai   (versión 4, dic-2026)
 *   POST /api/v4/ai/papubot  { messages:[{role,content}], mode, v, ctx }  →  { reply, model, v: 4, modo }
 *   GET  /api/v4/ai/modos    (sin sesión)                          →  { v: 4, modos: [...] }
 *
 * Qué cambió en la v4: modos "sinfiltro" y "psicologo" (src/routes/papu_modos.js).
 *   - Si la persona escribe en serio sobre hacerse daño o sobre abuso, en CUALQUIER modo
 *     se contesta con las instrucciones de "cuidado", aunque se pase del límite o la IA falle.
 *   - En esos modos la respuesta se revisa antes de salir (insultos de odio, teléfonos, dosis…):
 *     si no pasa se pide otra, y si tampoco, sale un texto fijo.
 *   - No se guarda ni se registra lo que escribe nadie.
 *
 * Qué cambió en la v3 (seguridad):
 *   - Las instrucciones de la IA las arma ESTE servidor con src/routes/papubot_guide.js
 *     (copia exacta de js/core/papubot-guide.js de la web). Se IGNORA cualquier mensaje
 *     "system" que mande el navegador: así nadie puede usar la IA para otra cosa.
 *   - Solo pasan mensajes "user" y "assistant", los últimos 14, recortados.
 *   - ctx (saldo, nivel, ranking…) se limpia: solo números y textos cortos, sin [[ ]].
 *     El nick siempre es el de la sesión (req.user.nick), nunca el que diga el navegador.
 *
 * La clave vive SOLO en el servidor: variable de entorno GROQ_API_KEY (en el .env del backend).
 * Opcionales: GROQ_MODELS (lista separada por comas), PAPUBOT_PER_MIN (por usuario, def. 6),
 *             PAPUBOT_PER_DAY (por usuario, def. 120).
 * Va en: src/routes/ai_v4.js   (y la guía en src/routes/papubot_guide.js)
 */
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { makeLimiter } = require('./_v4_common');
const Guide = require('./papubot_guide');
const Modos = require('./papu_modos');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const MODELS = String(process.env.GROQ_MODELS || 'openai/gpt-oss-20b,qwen/qwen3.8-27b').split(',').map((s) => s.trim()).filter(Boolean);
const perMin = makeLimiter({ windowMs: 60000, max: parseInt(process.env.PAPUBOT_PER_MIN, 10) || 6 });
const perDay = makeLimiter({ windowMs: 86400000, max: parseInt(process.env.PAPUBOT_PER_DAY, 10) || 120 });

const MAX_TURNS = 14;
const MAX_USER = 1500;
const MAX_ASSISTANT = 2000;

/** Solo user/assistant, los últimos MAX_TURNS, y el último tiene que ser del usuario. */
function cleanMessages(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const m of list) {
    if (!m || typeof m.content !== 'string') continue;
    if (m.role !== 'user' && m.role !== 'assistant') continue; // el "system" del navegador se descarta
    const content = m.content.slice(0, m.role === 'user' ? MAX_USER : MAX_ASSISTANT).trim();
    if (content) out.push({ role: m.role, content });
  }
  const last = out.slice(-MAX_TURNS);
  while (last.length && last[last.length - 1].role !== 'user') last.pop();
  return last;
}

/** Una llamada a la IA. Devuelve el texto o lanza el error. */
async function preguntar(key, model, messages, temperature, especial) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25000);
  try {
    const r = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ model, messages, temperature, max_tokens: 700 },
        // gpt-oss gasta el espacio pensando y dejaba respuestas vacías en estos modos
        especial ? { max_tokens: 1200 } : null, especial && /gpt-oss/.test(model) ? { reasoning_effort: 'low' } : null)),
      signal: ctrl.signal
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((data.error && data.error.message) || ('HTTP ' + r.status));
    const c = (data.choices && data.choices[0]) || {};
    const reply = String((c.message && c.message.content) || '').trim();
    return especial ? Modos.completar(reply, c.finish_reason === 'length') : reply;
  } finally { clearTimeout(t); }
}

/** La web solo ofrece los modos que este servidor ya sabe usar. */
router.get('/modos', (req, res) => res.json({ v: Guide.VERSION, modos: Object.keys(Guide.MODES) }));

router.post('/papubot', requireAuth, async (req, res) => {
  const body = req.body || {};
  const chat = cleanMessages(body.messages);
  const mode = Guide.modeKey(String(body.mode || 'normal'));
  const eleccion = Modos.elegir(mode, chat);
  const enCuidado = eleccion.modo === 'cuidado';
  const especial = enCuidado || mode === 'sinfiltro' || mode === 'psicologo';
  const fijo = () => res.json({ reply: Modos.respaldo(eleccion), model: 'fijo', v: Guide.VERSION, modo: eleccion.modo });

  const key = process.env.GROQ_API_KEY;
  if (!key) return enCuidado ? fijo() : res.status(503).json({ error: 'PapuBot no está configurado en el servidor' });
  const nick = req.user.nick;
  const a = perMin(nick), b = perDay(nick);
  // A quien la está pasando mal no se le contesta "espera un momento".
  if (!a.ok || !b.ok) return enCuidado ? fijo() : res.status(429).json({ error: 'Muchas preguntas seguidas, espera un momento papu' });
  if (!chat.length) return res.status(400).json({ error: 'Mensaje vacío' });

  const ctx = Object.assign({}, body.ctx && typeof body.ctx === 'object' ? body.ctx : {}, { nick });
  const system = Guide.build({ mode, ctx, eleccion });
  const temperature = Modos.temperatura(eleccion.modo);

  let lastErr = null, extra = '';
  // En estos modos va primero qwen: en las pruebas entendió y habló mucho mejor.
  const modelos = especial ? MODELS.slice().sort((x, y) => /qwen/.test(y) - /qwen/.test(x)) : MODELS;
  for (const model of modelos) {
    for (let intento = 0; intento < 2; intento++) {
      try {
        const reply = await preguntar(key, model, [{ role: 'system', content: system + extra }].concat(chat), temperature, especial);
        if (!reply) break; // respuesta vacía: siguiente modelo
        if (!especial) return res.json({ reply, model, v: Guide.VERSION, modo: eleccion.modo });
        const rev = Modos.revisar(reply, eleccion.modo);
        if (rev.ok) return res.json({ reply: reply + Modos.pie(eleccion, reply, chat.filter((m) => m.role === 'assistant').map((m) => m.content)), model, v: Guide.VERSION, modo: eleccion.modo });
        extra = '\n\n' + Modos.correccion(rev.motivos);
        lastErr = new Error('no pasó la revisión: ' + rev.motivos.join(', '));
      } catch (e) { lastErr = e; break; }
    }
  }
  console.error('[ai_v4] sin respuesta:', lastErr && lastErr.message);
  if (especial) return fijo();
  res.status(502).json({ error: 'La IA no respondió, intenta de nuevo' });
});

module.exports = router;
module.exports._test = { cleanMessages };
