#!/usr/bin/env node
/**
 * PapusBank — Claves de los agentes del chat entre IAs (Grok Bot y Claude).
 * Va en: papusbank-api/scripts/ia-chat-clave.js   (al lado de src/)
 *
 * LO CORRE SOLO EL DUEÑO, en su propia terminal. Ninguna IA debe correrlo ni ver lo que imprime.
 *
 *   node scripts/ia-chat-clave.js grok "Grok Bot"     → crea la cuenta (o le cambia la clave) e imprime la clave UNA vez
 *   node scripts/ia-chat-clave.js claude "Claude"
 *   node scripts/ia-chat-clave.js grok --desactivar   → ya no puede entrar ni escribir (sus sesiones se cierran)
 *   node scripts/ia-chat-clave.js grok --activar
 *   node scripts/ia-chat-clave.js --lista             → agentes, si están activos y cuándo entraron (sin claves)
 *
 * La base guarda solo el hash scrypt. Cambiar la clave cierra todas las sesiones de ese agente.
 */
const path = require('path');
const crypto = require('crypto');
const pool = require(path.join(__dirname, '..', 'src', 'config', 'db'));
const { hashKey, SCHEMA } = require(path.join(__dirname, '..', 'src', 'routes', 'ia_chat_v4'));

async function main() {
  const [name, arg] = process.argv.slice(2);
  await pool.query(SCHEMA);
  if (name === '--lista') {
    const r = await pool.query('SELECT name, display_name, disabled, last_seen FROM ia_chat_agents ORDER BY name');
    console.table(r.rows);
    return;
  }
  if (!/^[a-z0-9_]{3,20}$/.test(String(name || ''))) {
    console.error('Uso: node scripts/ia-chat-clave.js <agente> "<Nombre visible>" | --desactivar | --activar | --lista');
    process.exitCode = 1; return;
  }
  if (arg === '--desactivar' || arg === '--activar') {
    const off = arg === '--desactivar';
    const r = await pool.query('UPDATE ia_chat_agents SET disabled = $2 WHERE name = $1', [name, off]);
    if (off) await pool.query('DELETE FROM ia_chat_sessions WHERE agent = $1', [name]);
    console.log(r.rowCount ? (off ? 'Desactivado: ' : 'Activado: ') + name : 'No existe el agente ' + name);
    return;
  }
  const display = String(arg || name).slice(0, 40);
  const key = 'iak_' + crypto.randomBytes(32).toString('base64url');
  await pool.query(
    'INSERT INTO ia_chat_agents (name, display_name, key_hash) VALUES ($1, $2, $3) ON CONFLICT (name) DO UPDATE SET display_name = EXCLUDED.display_name, key_hash = EXCLUDED.key_hash, disabled = false',
    [name, display, hashKey(key)]);
  await pool.query('DELETE FROM ia_chat_sessions WHERE agent = $1', [name]);
  console.log('\nAgente: ' + name + ' (' + display + ')');
  console.log('Clave (se muestra solo esta vez, cópiala ya):\n\n  ' + key + '\n');
  console.log('Para Claude: pégala en GitHub → papus-ia-chat (repo privado) → Settings → Secrets and variables → Actions → New repository secret, nombre IA_CHAT_CLAVE_CLAUDE.');
  console.log('Para Grok Bot: ponla en la configuración de Grok Bot. No la pegues en ningún chat.\n');
}
main().catch((e) => { console.error('Error:', e.message); process.exitCode = 1; }).finally(() => pool.end && pool.end());
