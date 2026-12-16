/**
 * PapusBank — PapuBot por el servidor  ·  montado en /api/v4/ai
 *   POST /api/v4/ai/papubot  { messages:[{role,content}], mode }  →  { reply }
 * La clave vive SOLO en el servidor: variable de entorno GROQ_API_KEY (en el .env del backend).
 * Opcionales: GROQ_MODELS (lista separada por comas), PAPUBOT_PER_MIN (por usuario, def. 6),
 *             PAPUBOT_PER_DAY (por usuario, def. 120).
 * Va en: src/routes/ai_v4.js
 */
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { makeLimiter } = require('./_v4_common');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const MODELS = String(process.env.GROQ_MODELS || 'openai/gpt-oss-20b,qwen/qwen3.8-27b').split(',').map((s) => s.trim()).filter(Boolean);
const perMin = makeLimiter({ windowMs: 60000, max: parseInt(process.env.PAPUBOT_PER_MIN, 10) || 6 });
const perDay = makeLimiter({ windowMs: 86400000, max: parseInt(process.env.PAPUBOT_PER_DAY, 10) || 120 });

function cleanMessages(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const m of list.slice(-16)) {
    if (!m || typeof m.content !== 'string') continue;
    const role = ['system', 'user', 'assistant'].includes(m.role) ? m.role : 'user';
    out.push({ role, content: m.content.slice(0, role === 'system' ? 6000 : 2000) });
  }
  // Solo se acepta un mensaje "system" y debe ir primero
  const sys = out.filter((m) => m.role === 'system').slice(0, 1);
  return sys.concat(out.filter((m) => m.role !== 'system'));
}

router.post('/papubot', requireAuth, async (req, res) => {
  const key = process.env.GROQ_API_KEY;
  if (!key) return res.status(503).json({ error: 'PapuBot no está configurado en el servidor' });
  const nick = req.user.nick;
  const a = perMin(nick), b = perDay(nick);
  if (!a.ok || !b.ok) return res.status(429).json({ error: 'Muchas preguntas seguidas, espera un momento papu' });
  const messages = cleanMessages((req.body || {}).messages);
  if (!messages.some((m) => m.role === 'user')) return res.status(400).json({ error: 'Mensaje vacío' });

  let lastErr = null;
  for (const model of MODELS) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 25000);
      const r = await fetch(GROQ_URL, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, temperature: 0.7, max_tokens: 700 }),
        signal: ctrl.signal
      });
      clearTimeout(t);
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((data.error && data.error.message) || ('HTTP ' + r.status));
      const reply = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      if (reply && reply.trim()) return res.json({ reply: reply.trim(), model });
    } catch (e) { lastErr = e; }
  }
  console.error('[ai_v4] sin respuesta:', lastErr && lastErr.message);
  res.status(502).json({ error: 'La IA no respondió, intenta de nuevo' });
});

module.exports = router;
