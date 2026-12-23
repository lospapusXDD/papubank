/**
 * PapusBank — PapuBot por el servidor  ·  montado en /api/v4/ai   (versión 3, dic-2026)
 *   POST /api/v4/ai/papubot  { messages:[{role,content}], mode, v, ctx }  →  { reply, model, v: 3 }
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

router.post('/papubot', requireAuth, async (req, res) => {
  const key = process.env.GROQ_API_KEY;
  if (!key) return res.status(503).json({ error: 'PapuBot no está configurado en el servidor' });
  const nick = req.user.nick;
  const a = perMin(nick), b = perDay(nick);
  if (!a.ok || !b.ok) return res.status(429).json({ error: 'Muchas preguntas seguidas, espera un momento papu' });

  const body = req.body || {};
  const chat = cleanMessages(body.messages);
  if (!chat.length) return res.status(400).json({ error: 'Mensaje vacío' });

  const ctx = Object.assign({}, body.ctx && typeof body.ctx === 'object' ? body.ctx : {}, { nick });
  const system = Guide.build({ mode: Guide.modeKey(String(body.mode || 'normal')), ctx });
  const messages = [{ role: 'system', content: system }].concat(chat);

  let lastErr = null;
  for (const model of MODELS) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 25000);
      const r = await fetch(GROQ_URL, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, temperature: 0.6, max_tokens: 700 }),
        signal: ctrl.signal
      });
      clearTimeout(t);
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((data.error && data.error.message) || ('HTTP ' + r.status));
      const reply = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      if (reply && reply.trim()) return res.json({ reply: reply.trim(), model, v: Guide.VERSION });
    } catch (e) { lastErr = e; }
  }
  console.error('[ai_v4] sin respuesta:', lastErr && lastErr.message);
  res.status(502).json({ error: 'La IA no respondió, intenta de nuevo' });
});

module.exports = router;
module.exports._test = { cleanMessages };
