/**
 * Cómo trata el servidor un mensaje cifrado: que quepa entero, que no se guarde cambiado y que las vistas
 * previas digan "Mensaje cifrado". No abre nada. Va en src/lib/e2ee_sobre.js. Guía: docs/e2ee-especificacion-backend.md
 *
 * Ojo: esto dice que el texto TIENE LA FORMA de un mensaje cifrado, no que lo esté. Sirve para topes y
 * vistas previas; quien comprueba de verdad es la app de quien lo recibe.
 */
const TOPE = 20000; // un texto de 4.000 letras para 50 personas ocupa unas 12.500
const PREVIA = '🔒 Mensaje cifrado';
const RE = /^(\[FLORES_[A-Z_]+:[^\]\n]{1,130}\] )?(\{[\s\S]*\})\s*$/;
// Un mensaje OpenPGP cifrado para alguien empieza por el byte 0xC1: en base64, "w" y luego Q-Z o a-f.
const RE_CAJA = /^w[Q-Za-f][A-Za-z0-9+/]{300,}={0,2}$/;

function esSobre(texto) {
  const t = String(texto == null ? '' : texto);
  if (!t.includes('"e2ee"')) return false;
  const m = RE.exec(t);
  if (!m) return false;
  try { const o = JSON.parse(m[2]); return o.e2ee === 1 && typeof o.c === 'string' && RE_CAJA.test(o.c); } catch { return false; }
}
/** '' si el texto se puede guardar; si no, por qué no. Un sobre nunca se corta: cortado no abre. */
function porQueNoCabe(texto) { return esSobre(texto) && String(texto).length > TOPE ? 'El mensaje es demasiado largo para ir cifrado' : ''; }
/** Texto para notificaciones, listas, fijados y PapuAdmin; null si no es un sobre (seguir como siempre). */
function previa(texto) { return esSobre(texto) ? PREVIA : null; }

module.exports = { esSobre, porQueNoCabe, previa, TOPE, PREVIA };
