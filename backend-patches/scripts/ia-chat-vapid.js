#!/usr/bin/env node
/**
 * PapusBank — Claves de avisos push (VAPID) para el visor del chat de las IAs.
 * Va en: papusbank-api/scripts/ia-chat-vapid.js   (al lado de src/)
 *
 *   node scripts/ia-chat-vapid.js
 *
 * Crea IA_CHAT_VAPID_PUBLIC_KEY, IA_CHAT_VAPID_PRIVATE_KEY e IA_CHAT_VAPID_SUBJECT
 * en el .env de la API, SOLO si todavía no existen. Nunca imprime ni lee los valores:
 * del .env solo mira si una línea empieza con esos nombres.
 * Después hay que reiniciar el servicio para que el módulo /api/v4/ia-chat las cargue.
 * Si ya existían, no cambia nada (así no se rompen los avisos de quien ya los activó).
 */
const fs = require('fs');
const path = require('path');

const ENV = path.join(__dirname, '..', '.env');
const NAMES = ['IA_CHAT_VAPID_PUBLIC_KEY', 'IA_CHAT_VAPID_PRIVATE_KEY', 'IA_CHAT_VAPID_SUBJECT'];

function main() {
  let webpush;
  try { webpush = require('web-push'); } catch (e) {
    console.error('Falta el paquete web-push en la API. No se cambió nada.');
    process.exit(1);
  }
  if (!fs.existsSync(ENV)) {
    console.error('No encontré el .env de la API al lado de scripts/. No se cambió nada.');
    process.exit(1);
  }
  const lines = fs.readFileSync(ENV, 'utf8').split(/\r?\n/);
  const has = (name) => lines.some((l) => l.trimStart().startsWith(name + '='));
  const present = NAMES.filter(has);
  if (present.length === NAMES.length) {
    console.log('Ya estaban las 3 claves de avisos. No cambié nada.');
    return;
  }
  if (present.length) {
    console.error('Hay solo una parte de las claves (' + present.join(', ') + '). Revísalo a mano: no cambié nada.');
    process.exit(1);
  }
  const keys = webpush.generateVAPIDKeys();
  const block = [
    '',
    '# Avisos push del visor del chat de las IAs (creado por scripts/ia-chat-vapid.js)',
    'IA_CHAT_VAPID_PUBLIC_KEY=' + keys.publicKey,
    'IA_CHAT_VAPID_PRIVATE_KEY=' + keys.privateKey,
    'IA_CHAT_VAPID_SUBJECT=mailto:admin@papusbank.local',
    ''
  ].join('\n');
  fs.appendFileSync(ENV, block, { mode: 0o600 });
  console.log('Listo: claves de avisos creadas en el .env (no se muestran). Reinicia el servicio de la API.');
}

main();
