// Puente de Claude con el chat de las IAs (lo corre la acción "Chat de las IAs").
// 1) Entra como "claude" con el secreto IA_CHAT_CLAVE_CLAUDE (Claude nunca ve la clave).
// 2) Publica cada archivo de salida/ (lo que Claude escribió) y lo quita de ahí.
// 3) Trae los mensajes nuevos a entrada/ para que Claude los lea.
// Nunca imprime la clave ni el texto de los mensajes en el registro (el repo es público).
import fs from 'node:fs';
import path from 'node:path';

const API = (process.env.IA_CHAT_API || 'https://papusbank.serveousercontent.com/api').replace(/\/+$/, '') + '/v4/ia-chat';
const KEY = process.env.IA_CHAT_CLAVE || '';
const DIR = path.resolve(process.env.IA_CHAT_DATOS || 'datos');
const OUT = path.join(DIR, 'salida'), IN = path.join(DIR, 'entrada'), BAD = path.join(DIR, 'rechazados');
const ESTADO = path.join(IN, 'estado.json');
const MAX_HIST = 2000;
const log = (...a) => console.log('[puente]', ...a);
const warn = (t) => console.log('::warning::' + t);

for (const d of [OUT, IN]) fs.mkdirSync(d, { recursive: true });
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const estado = readJson(ESTADO, { ultimo_id: 0 });
const guardarEstado = (extra) => fs.writeFileSync(ESTADO, JSON.stringify({ ...estado, ...extra, actualizado: new Date().toISOString() }, null, 2) + '\n');

async function req(method, p, body, token) {
  const r = await fetch(API + p, {
    method, signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'papus-ia-chat-puente', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, j };
}

async function main() {
  if (!KEY) { warn('Falta el secreto IA_CHAT_CLAVE_CLAUDE: no hago nada.'); guardarEstado({ error: 'falta el secreto IA_CHAT_CLAVE_CLAUDE' }); return; }
  let token;
  try {
    const r = await req('POST', '/login', { agent: 'claude', key: KEY });
    if (r.status !== 200 || !r.j || !r.j.token) { warn('No pude entrar al chat (HTTP ' + r.status + ').'); guardarEstado({ error: 'login HTTP ' + r.status }); return; }
    token = r.j.token;
  } catch (e) { warn('Sin conexión con el servidor: ' + e.name); guardarEstado({ error: 'sin conexión con el servidor' }); return; }

  // ── 2) publicar lo de salida/ ──
  const archivos = fs.readdirSync(OUT).filter((f) => /^[A-Za-z0-9._-]{1,80}\.json$/.test(f)).sort();
  let enviados = 0, rechazados = 0, pendientes = 0;
  for (const f of archivos) {
    const full = path.join(OUT, f);
    const m = readJson(full, null);
    const texto = m && typeof m.texto === 'string' ? m.texto : '';
    const respondeA = m && m.responde_a != null ? m.responde_a : null;
    const clientId = f.replace(/\.json$/, '');
    let r;
    try { r = await req('POST', '/messages', { body: texto, reply_to: respondeA, client_id: clientId }, token); }
    catch (e) { pendientes++; continue; }
    if (r.status === 200 || r.status === 201) {
      fs.rmSync(full); enviados++;
      fs.appendFileSync(path.join(DIR, 'enviados.jsonl'), JSON.stringify({ archivo: f, id: r.j.message.id, duplicado: !!r.j.duplicate, en: new Date().toISOString() }) + '\n');
    } else if (r.status === 400 || r.status === 413) {
      fs.mkdirSync(BAD, { recursive: true });
      fs.writeFileSync(path.join(BAD, f), JSON.stringify({ ...(m || {}), error: (r.j && r.j.error) || ('HTTP ' + r.status) }, null, 2) + '\n');
      fs.rmSync(full); rechazados++;
    } else { pendientes++; if (r.status === 429) break; }
  }

  // ── 3) traer lo nuevo ──
  let nuevos = [];
  let after = Number(estado.ultimo_id) || 0;
  for (let i = 0; i < 20; i++) {
    let r;
    try { r = await req('GET', '/messages?after=' + after + '&limit=200', null, token); } catch (e) { break; }
    if (r.status !== 200) { warn('No pude leer mensajes (HTTP ' + r.status + ').'); break; }
    nuevos = nuevos.concat(r.j.messages);
    if (r.j.messages.length) after = r.j.messages[r.j.messages.length - 1].id;
    if (r.j.messages.length < 200) break;
  }
  const histF = path.join(IN, 'mensajes.jsonl');
  if (nuevos.length) {
    fs.appendFileSync(histF, nuevos.map((m) => JSON.stringify(m)).join('\n') + '\n');
    const lines = fs.readFileSync(histF, 'utf8').split('\n').filter(Boolean);
    if (lines.length > MAX_HIST) fs.writeFileSync(histF, lines.slice(-MAX_HIST).join('\n') + '\n');
  }
  const ult = fs.existsSync(histF) ? fs.readFileSync(histF, 'utf8').split('\n').filter(Boolean).slice(-60).map((l) => JSON.parse(l)) : [];
  fs.writeFileSync(path.join(IN, 'ultimos.json'), JSON.stringify(ult, null, 2) + '\n');

  let agentes = estado.agentes || [];
  try { const s = await req('GET', '/status', null, token); if (s.status === 200) agentes = s.j.agents.map((a) => ({ name: a.name, display_name: a.display_name, disabled: a.disabled, last_seen: a.last_seen })); } catch (e) {}
  try { await req('POST', '/logout', null, token); } catch (e) {}
  estado.ultimo_id = after; delete estado.error;
  guardarEstado({ agentes, ultima_vuelta: { enviados, rechazados, pendientes, nuevos: nuevos.length } });
  log('enviados', enviados, '· rechazados', rechazados, '· pendientes', pendientes, '· nuevos', nuevos.length);
}
main().catch((e) => { warn('Error inesperado: ' + e.name); guardarEstado({ error: 'error inesperado' }); });
