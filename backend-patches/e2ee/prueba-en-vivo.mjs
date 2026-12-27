#!/usr/bin/env node
/**
 * Prueba el cifrado contra el servidor encendido, con DOS CUENTAS DE PRUEBA y nada más.
 *   node backend-patches/e2ee/prueba-en-vivo.mjs /ruta/a/papusbank-api zzpt_e2e_a zzpt_e2e_b
 * Antes: las dos cuentas existen en papus, están en e2ee_config.piloto y ninguna tiene el cifrado activado.
 * Solo acepta nicks que empiecen por zzpt_. No lee mensajes de nadie más y no imprime tokens, códigos ni el secreto.
 * Al final borra lo suyo: los mensajes entre esas dos cuentas que creó esta corrida, sus claves y sus copias.
 */
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const [dir, A, B] = process.argv.slice(2);
if (!dir || !/^zzpt_\w{1,40}$/.test(A || '') || !/^zzpt_\w{1,40}$/.test(B || '') || A === B) { console.error('Uso: node prueba-en-vivo.mjs /ruta/a/papusbank-api zzpt_uno zzpt_dos'); process.exit(2); }
const api = resolve(dir), req = createRequire(join(api, 'package.json')), aqui = fileURLToPath(new URL('../../', import.meta.url));
req('dotenv').config({ path: join(api, '.env'), quiet: true });
const db = req('./src/config/db');
try { req('./src/config/sesion_por_base').activar(); } catch { /* si no existe, los tokens van como siempre */ }
const S = process.env.JWT_SECRET, BASE = 'http://127.0.0.1:' + (process.env.PORT || 3001);
const firmar = (nick) => { const f = () => req('jsonwebtoken').sign({ nick, isAdmin: false }, S, { expiresIn: '10m' }); return db._als ? db._als.run({ clan: 'papus' }, f) : f(); };
const sql = (q, v) => (db._als ? db._als.run({ clan: 'papus' }, () => db.query(q, v)) : db.query(q, v));
const E = await import(pathToFileURL(join(aqui, 'js/e2ee/papu-e2ee.mjs')));
const openpgp = await import(pathToFileURL(join(aqui, 'js/vendor/openpgp.min.mjs')));

let mal = 0; const creados = [], programados = [];
const ver = (bien, t) => { console.log((bien ? 'bien ' : 'MAL  ') + t); if (!bien) mal++; return bien; };
const pedir = (t) => async (m, ruta, cuerpo) => {
  const r = await fetch(BASE + ruta, { method: m, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(15000) });
  const x = await r.text(); let j; try { j = JSON.parse(x); } catch { j = {}; }
  if (!r.ok) throw Object.assign(new Error(ruta.split('?')[0] + ' dio ' + r.status + (j.error ? ': ' + j.error : '')), { status: r.status });
  return j;
};
const SECRETO = 'zzpt prueba ñandú ' + Math.random().toString(36).slice(2);
const ultimo = async (de, para) => (await sql('SELECT id, msg, created_at FROM messages WHERE from_nick = $1 AND to_nick = $2 ORDER BY id DESC LIMIT 1', [de, para])).rows[0];
const intento = async (nombre, f) => { try { await f(); } catch (e) { ver(false, nombre + ' (' + e.message + ')'); } };

async function correr() {
  if (!S) throw new Error('no encontré JWT_SECRET');
  const t = { [A]: firmar(A), [B]: firmar(B) }, p = { [A]: pedir(t[A]), [B]: pedir(t[B]) };
  const equipo = async (n) => { const c = E.crearCifrado({ openpgp, almacen: E.almacenMemoria(), api: E.apiServidor(p[n]) }); await c.iniciar(n); return c; };
  const previo = await sql('SELECT 1 FROM e2ee_claves WHERE nick = ANY($1::text[])', [[A.toLowerCase(), B.toLowerCase()]]);
  if (previo.rowCount) throw new Error('una de las cuentas ya tenía clave: usa dos nuevas');
  for (const n of [A, B]) await p[n]('GET', '/api/v4/e2ee/estado'); // si la ruta no está o no responde, se detiene aquí
  limpiarClaves = true;
  const a = await equipo(A), b = await equipo(B);
  if (!ver(a.info().estado === 'sin_activar' && b.info().estado === 'sin_activar', 'las dos cuentas están en el piloto')) return;
  const cod = {}; for (const [n, c] of [[A, a], [B, b]]) { const { codigo } = await c.prepararActivacion(); await c.confirmarActivacion(codigo); cod[n] = codigo; }
  ver(a.info().estado === 'activo' && b.info().estado === 'activo', 'las dos activaron el cifrado');
  const dm = (con) => ({ tipo: 'dm', con });

  const viaje = (nombre, ruta, cuerpo, claro, o) => intento(nombre, async () => {
    const { texto, cifrado } = await a.cifrar(dm(B), claro, o);
    if (!cifrado) return ver(false, nombre + ': salió sin cifrar');
    const antes = await ultimo(A, B);
    await p[A]('POST', ruta, cuerpo(texto));
    const f = await ultimo(A, B); if (!f || (antes && f.id === antes.id)) return ver(false, nombre + ': no quedó guardado');
    creados.push(f.id);
    ver(f.msg === texto, `${nombre}: quedó entero en la base (${texto.length} letras)`);
    ver(!f.msg.includes(SECRETO), nombre + ': en la base no se lee');
    const r = await b.leer(dm(A), { id: String(f.id), de: A, texto: f.msg, creado: +new Date(f.created_at) });
    ver(r.estado === 'ok' && r.texto === claro, nombre + ': la otra cuenta lo abre y la firma cuadra');
  });
  await viaje('PapusWhats', '/papuwhats/messages', (x) => ({ to: B, text: x }), SECRETO + ' 1');
  await viaje('papusbank', '/api/messages', (x) => ({ to: B, msg: x }), SECRETO + ' 2');
  // Letras al azar para que no se comprima: el sobre pasa de 5.000, el tope viejo de /api/messages.
  const largo = SECRETO + ' ' + Array.from({ length: 3900 }, () => String.fromCharCode(97 + Math.random() * 26)).join('');
  await viaje('papusbank, mensaje largo', '/api/messages', (x) => ({ to: B, msg: x }), largo);
  const par = [A, B].map((n) => n.toLowerCase()).sort().join('_'), et = `[FLORES_CHAT:${par}] `;
  await viaje('chat de pareja', '/api/messages', (x) => ({ to: B, msg: x }), et + SECRETO + ' 3', { etiqueta: et });

  await intento('programado', async () => {
    const { texto } = await a.cifrar(dm(B), 'programado ' + largo);
    const r = await p[A]('POST', '/papuwhats/scheduled', { to: B, msg: texto, send_at: new Date(Date.now() + 3 * 864e5).toISOString() });
    const id = Number(r.id ?? r.scheduled?.id); if (id) programados.push(id);
    const f = (await sql('SELECT msg FROM pw_scheduled_msgs WHERE id = $1 AND from_nick = $2', [id, A])).rows[0];
    ver(!!f && f.msg === texto, 'programado: quedó guardado tal cual, sin envolver ni cortar');
  });
  await intento('vista previa', async () => {
    const j = await p[B]('GET', '/papuwhats/conversations'); const c = (j.conversations || j).find((x) => String(x.contact).toLowerCase() === A.toLowerCase());
    ver(!!c && !String(c.last_message).includes(SECRETO), 'lista de chats: no enseña el texto');
  });
  await intento('celular nuevo', async () => {
    const n = await equipo(B); ver(n.info().estado === 'falta_codigo', 'celular nuevo: pide el código');
    await n.recuperar(cod[B]); const f = await ultimo(A, B);
    const r = await n.leer(dm(A), { id: String(f.id), de: A, texto: f.msg, creado: +new Date(f.created_at) });
    ver(r.estado === 'ok' && r.texto.includes(SECRETO), 'celular nuevo: con el código abre los mensajes de antes');
  });
  await intento('reporte', async () => {
    const f = await ultimo(A, B);
    await p[B]('POST', '/api/v4/e2ee/reportes', { mensaje: Number(f.id), motivo: 'prueba zzpt', prueba: await b.pruebaDeReporte(f.msg) });
    const r = (await sql('SELECT texto, prueba FROM e2ee_reportes WHERE de = $1 ORDER BY id DESC LIMIT 1', [B])).rows[0];
    ver(!!r && r.texto === f.msg && !!r.prueba, 'reporte: llega con la llave de ese mensaje');
    let no = 0; try { await p[B]('GET', '/api/v4/e2ee/reportes'); } catch (e) { no = e.status; } ver(no === 403, 'reporte: quien no es admin no los ve');
  });
  if (a.info().medios) await intento('archivo', async () => {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(5000)), x = await a.cifrarArchivo(new Blob([bytes], { type: 'image/png' }));
    const fd = new FormData(); fd.append('file', x.blob, 'cifrado.bin');
    const s = await fetch(BASE + '/papuwhats/media', { method: 'POST', headers: { Authorization: 'Bearer ' + t[A] }, body: fd }); if (!s.ok) return ver(false, 'archivo: la subida dio ' + s.status);
    const { url } = await s.json(), g = await fetch(BASE + url, { headers: { Authorization: 'Bearer ' + t[B] } });
    ver(/octet-stream/.test(g.headers.get('content-type') || '') && /attachment/.test(g.headers.get('content-disposition') || '') && g.headers.get('x-content-type-options') === 'nosniff', 'archivo: se entrega como descarga, no como imagen');
    const claro = new Uint8Array(await (await b.abrirArchivo(x.direccion(url), new Uint8Array(await g.arrayBuffer()))).arrayBuffer());
    ver(Buffer.compare(Buffer.from(claro), Buffer.from(bytes)) === 0, 'archivo: la otra cuenta lo abre igual');
  }); else console.log('     archivos: apagados (e2ee_config.medios = false), no los probé');
}
let limpiarClaves = false;
async function limpiar() {
  if (creados.length) await sql('DELETE FROM messages WHERE id = ANY($1::bigint[]) AND from_nick = $2 AND to_nick = $3', [creados, A, B]);
  if (programados.length) await sql('DELETE FROM pw_scheduled_msgs WHERE id = ANY($1::bigint[]) AND from_nick = $2', [programados, A]);
  if (!limpiarClaves) return;
  const n = [A.toLowerCase(), B.toLowerCase()];
  await sql('DELETE FROM e2ee_reportes WHERE lower(de) = ANY($1::text[]) AND lower(sobre) = ANY($1::text[])', [n]);
  for (const x of ['e2ee_respaldos', 'e2ee_claves']) await sql(`DELETE FROM ${x} WHERE nick = ANY($1::text[])`, [n]);
}
try { await correr(); } catch (e) { ver(false, 'se detuvo: ' + e.message); }
try { await limpiar(); console.log('     lo de prueba quedó borrado'); } catch (e) { ver(false, 'no pude borrar lo de prueba: ' + e.message); }
console.log(mal ? `\n${mal} MAL` : '\nTodo bien'); process.exit(mal ? 1 : 0);
