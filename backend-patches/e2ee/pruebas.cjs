/* Pruebas del cifrado de punta a punta con el servidor de verdad (rutas + Postgres) y cuentas falsas.
 * PG_PRUEBA=postgres://...  NODE_PATH=<carpeta con pg, express y openpgp>  node backend-patches/e2ee/pruebas.cjs
 * La base tiene que ser vacía y de pruebas: borra y crea sus tablas. */
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const { Pool } = require('pg'); const express = require('express');
const URL_PG = process.env.PG_PRUEBA;
if (!/127\.0\.0\.1|localhost/.test(URL_PG || '')) { console.error('Falta PG_PRUEBA local'); process.exit(2); }
const pool = new Pool({ connectionString: URL_PG });
let bien = 0; const malas = [];
const pruebas = []; const prueba = (n, f) => pruebas.push([n, f]);
const falla = async (p, codigo) => { try { await p; } catch (e) { if (codigo) assert.equal(e.codigo || e.status, codigo, e.message); return e; } throw new Error('debía fallar'); };

(async () => {
  const E = await import(path.resolve(__dirname, '../../js/e2ee/papu-e2ee.mjs'));
  const openpgp = require('openpgp');
  await pool.query('DROP TABLE IF EXISTS e2ee_config, e2ee_claves, e2ee_respaldos, e2ee_reportes, messages, pw_group_messages, pw_group_members');
  await pool.query(`CREATE TABLE messages (id bigserial primary key, from_nick varchar(50), to_nick varchar(50), msg text, read boolean default false, created_at timestamptz default now());
    CREATE TABLE pw_group_messages (id bigserial primary key, group_id int, from_nick varchar(64), msg text, created_at timestamptz default now(), deleted_at timestamptz, expires_at timestamptz);
    CREATE TABLE pw_group_members (group_id int, nick text, role text);`);
  const sql = fs.readFileSync(path.join(__dirname, 'tablas.sql'), 'utf8');
  await pool.query(sql); await pool.query(sql); // dos veces, sin daño

  const app = express(); app.use(express.json({ limit: '15mb' }));
  const requireAuth = (req, res, next) => { const n = String(req.headers.authorization || '').replace('Bearer ', ''); if (!n) return res.status(401).json({ error: 'Sin sesión' }); req.user = { nick: decodeURIComponent(n), isAdmin: n === 'jefe' }; next(); };
  app.use('/api/v4/e2ee', require('../routes/e2ee_v4')({ pool, requireAuth, limites: { publicar: 50, respaldo: 50, reportes: 6 } }));
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
  const BASE = 'http://127.0.0.1:' + srv.address().port;
  const pedir = (nick) => async (m, ruta, cuerpo) => {
    const r = await fetch(BASE + ruta, { method: m, headers: { 'Content-Type': 'application/json', ...(nick ? { Authorization: 'Bearer ' + encodeURIComponent(nick) } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const j = await r.json(); if (!r.ok) { const e = new Error(j.error); e.status = r.status; throw e; } return j;
  };
  const sinTope = (o) => o; // legibilidad
  const equipo = async (nick, almacen = E.almacenMemoria(), extra = {}) => { const c = E.crearCifrado({ openpgp, almacen, api: sinTope({ ...E.apiServidor(pedir(nick)), ...extra }), ahora: extra.ahora }); await c.iniciar(nick); return Object.assign(c, { almacen }); };
  const activar = async (c, o) => { const { codigo } = await c.prepararActivacion(o); await c.confirmarActivacion(codigo); return codigo; };
  const guardar = async (de, para, texto) => { const q = await pool.query('INSERT INTO messages (from_nick,to_nick,msg) VALUES ($1,$2,$3) RETURNING id, created_at', [de, para, texto]); return { id: q.rows[0].id, de, texto, creado: +q.rows[0].created_at }; };
  const enGrupo = async (g, de, texto) => { const q = await pool.query('INSERT INTO pw_group_messages (group_id,from_nick,msg) VALUES ($1,$2,$3) RETURNING id, created_at', [g, de, texto]); return { id: q.rows[0].id, de, texto, creado: +q.rows[0].created_at }; };
  const dm = (con) => ({ tipo: 'dm', con });
  const volcado = async () => { let t = ''; for (const n of ['messages', 'pw_group_messages', 'e2ee_claves', 'e2ee_respaldos', 'e2ee_config', 'e2ee_reportes']) t += JSON.stringify((await pool.query('SELECT * FROM ' + n)).rows); return t; };
  const g = {};

  prueba('nace apagado: nadie puede activar y los mensajes salen como hoy', async () => {
    const a = await equipo('zz_ana');
    assert.equal(a.info().estado, 'apagado');
    await falla(a.prepararActivacion(), 'apagado');
    await falla(pedir('zz_ana')('POST', '/api/v4/e2ee/clave', { clave: 'x', huella: 'y', respaldo: 'z' }), 400);
    const r = await a.cifrar(dm('zz_beto'), 'hola'); assert.deepEqual([r.texto, r.cifrado], ['hola', false]);
  });
  prueba('sin sesión todo da 401', async () => { for (const [m, r] of [['GET', '/estado'], ['GET', '/claves?nicks=a'], ['POST', '/clave'], ['GET', '/respaldo'], ['PUT', '/respaldo'], ['POST', '/reportes'], ['GET', '/reportes']]) await falla(pedir('')(m, '/api/v4/e2ee' + r, m === 'GET' ? undefined : {}), 401); });
  prueba('piloto: solo los nicks elegidos', async () => {
    await pool.query("UPDATE e2ee_config SET piloto = '{ZZ_Ana}'");
    assert.equal((await equipo('zz_ana')).info().estado, 'sin_activar'); assert.equal((await equipo('zz_beto')).info().estado, 'apagado');
    await pool.query("UPDATE e2ee_config SET piloto = '{}', encendido = true");
  });
  prueba('activar pide escribir bien el código', async () => {
    g.ana = await equipo('zz_ana'); const { codigo } = await g.ana.prepararActivacion();
    assert.match(codigo, /^([0-9A-HJKMNP-TV-Z]{5}-){4}[0-9A-HJKMNP-TV-Z]{5}$/);
    await falla(g.ana.confirmarActivacion(codigo.slice(0, -1) + (codigo.endsWith('A') ? 'B' : 'A')), 'codigo');
    assert.equal((await pool.query('SELECT 1 FROM e2ee_claves')).rowCount, 0);
    await g.ana.confirmarActivacion(' ' + codigo.toLowerCase().replace(/-/g, ' ')); g.codAna = codigo; assert.equal(g.ana.info().estado, 'activo');
  });
  prueba('si el otro no lo ha activado, el chat sigue como hoy', async () => { const r = await g.ana.cifrar(dm('zz_beto'), 'hola'); assert.equal(r.cifrado, false); assert.equal((await g.ana.estadoChat(dm('zz_beto'))).motivo, 'otro'); });
  prueba('mensaje de ida y vuelta, y el servidor solo tiene texto cifrado', async () => {
    g.beto = await equipo('zz_beto'); g.codBeto = await activar(g.beto);
    g.ana = await equipo('zz_ana', g.ana.almacen); // recarga la página
    const s = await g.ana.cifrar(dm('zz_beto'), 'el SECRETO-uno 🎉 ñandú'); assert.equal(s.cifrado, true);
    g.f1 = await guardar('zz_ana', 'zz_beto', s.texto);
    assert.deepEqual([(await g.beto.leer(dm('zz_ana'), g.f1)).texto, (await g.beto.leer(dm('zz_ana'), g.f1)).estado], ['el SECRETO-uno 🎉 ñandú', 'ok']);
    assert.equal((await g.ana.leer(dm('zz_beto'), g.f1)).texto, 'el SECRETO-uno 🎉 ñandú');
    const s2 = await g.beto.cifrar(dm('ZZ_Ana'), JSON.stringify({ kind: 'text', body: 'SECRETO-dos', fwd: true })); g.f2 = await guardar('zz_beto', 'zz_ana', s2.texto);
    assert.equal(JSON.parse((await g.ana.leer(dm('zz_beto'), g.f2)).texto).body, 'SECRETO-dos');
    const t = await volcado(); assert.ok(!t.includes('SECRETO')); assert.ok(!t.includes('PRIVATE KEY'));
    for (const c of [g.codAna, g.codBeto]) { assert.ok(!t.includes(c)); assert.ok(!t.includes(E.normalizarCodigo(c))); }
  });
  prueba('una app vieja ve un aviso, no basura', async () => { const o = JSON.parse(g.f1.texto); assert.equal(o.kind, 'text'); assert.match(o.body, /Mensaje cifrado/); assert.ok(g.f1.texto.length < 1200, 'pesa ' + g.f1.texto.length); });
  prueba('un tercero con cuenta y clave no lo abre', async () => { g.caro = await equipo('zz_caro'); await activar(g.caro); assert.equal((await g.caro.leer(dm('zz_ana'), g.f1)).estado, 'cerrado'); });
  prueba('el servidor no puede cambiar el autor', async () => { assert.equal((await g.beto.leer(dm('zz_caro'), { ...g.f1, id: 900, de: 'zz_caro' })).estado, 'falso'); });
  prueba('el servidor no puede pasar un mensaje a otro chat', async () => {
    assert.equal((await g.ana.leer(dm('zz_caro'), { ...g.f1, id: 901 })).estado, 'falso');
    assert.equal((await g.beto.leer({ tipo: 'grupo', id: 7, miembros: [] }, { ...g.f1, id: 902 })).estado, 'falso');
  });
  prueba('el servidor no puede repetir un mensaje ni cambiarle una letra', async () => {
    assert.equal((await g.beto.leer(dm('zz_ana'), { ...g.f1, id: 903 })).estado, 'repetido');
    const o = JSON.parse(g.f1.texto); const b = E.deB64(o.c); b[b.length - 9] ^= 1; o.c = E.aB64(b); assert.equal((await g.beto.leer(dm('zz_ana'), { ...g.f1, id: 904, texto: JSON.stringify(o) })).estado, 'falso');
  });
  prueba('cifrado sin firma, hecho por el servidor con la clave pública, no pasa', async () => {
    const k = (await pedir('zz_ana')('GET', '/api/v4/e2ee/claves?nicks=zz_beto')).claves[0]; const pub = await openpgp.readKey({ armoredKey: k.clave });
    const c = await openpgp.encrypt({ message: await openpgp.createMessage({ text: JSON.stringify({ v: 1, a: 'dm', i: 'x', t: 1, p: [], m: 'mentira' }) }), encryptionKeys: pub, format: 'binary' });
    assert.equal((await g.beto.leer(dm('zz_ana'), { id: 905, de: 'zz_ana', creado: Date.now(), texto: JSON.stringify({ kind: 'text', e2ee: 1, c: E.aB64(c) }) })).estado, 'falso');
  });
  prueba('texto normal metido en un chat cifrado queda marcado; lo de antes no', async () => {
    assert.equal((await g.beto.leer(dm('zz_ana'), { id: 906, de: 'zz_ana', texto: 'mándame PPC', creado: Date.now() + 1000 })).estado, 'plano');
    assert.equal((await g.beto.leer(dm('zz_ana'), { id: 1, de: 'zz_ana', texto: 'viejo', creado: Date.now() - 9e7 })).estado, 'normal');
  });
  prueba('un chat cifrado nunca vuelve a texto normal, aunque el servidor diga que no hay clave o se apague', async () => {
    const mentira = await equipo('zz_ana', g.ana.almacen, { claves: async () => [] }); await falla(mentira.cifrar(dm('zz_beto'), 'x'), 'pausado');
    const apagado = await equipo('zz_ana', g.ana.almacen, { estado: async () => ({ encendido: false, medios: false, clave: null, respaldo: false }) });
    assert.equal((await apagado.cifrar(dm('zz_beto'), 'x')).cifrado, true);
    const sin = await equipo('zz_ana', g.ana.almacen, { claves: async () => { throw new Error('red'); } }); assert.equal((await sin.cifrar(dm('zz_beto'), 'x')).cifrado, true);
  });
  prueba('celular nuevo: con el código vuelve todo; con otro código, nada', async () => {
    const n = await equipo('zz_ana'); assert.equal(n.info().estado, 'falta_codigo');
    assert.equal((await n.leer(dm('zz_beto'), g.f2)).estado, 'cerrado');
    await falla(n.recuperar(E.nuevoCodigo()), 'codigo'); await falla(n.recuperar('ABC'), 'codigo');
    await n.recuperar(g.codAna); assert.equal(n.info().estado, 'activo');
    assert.equal(JSON.parse((await n.leer(dm('zz_beto'), g.f2)).texto).body, 'SECRETO-dos'); assert.equal((await n.leer(dm('zz_beto'), g.f1)).texto, 'el SECRETO-uno 🎉 ñandú');
  });
  prueba('equipo sin el código: no manda en texto normal a quien sí tiene clave, y a los demás les escribe como hoy', async () => {
    const n = await equipo('zz_ana'); const e = await falla(n.cifrar(dm('zz_beto'), 'SECRETO'), 'pausado'); assert.equal(e.motivo, 'yo');
    assert.equal((await n.cifrar(dm('zz_sinclave'), 'hola')).cifrado, false);
  });
  prueba('código nuevo: el viejo deja de abrir la copia', async () => {
    const { codigo, confirmar } = await g.ana.prepararCodigoNuevo(); await falla(confirmar('nada'), 'codigo'); await confirmar(codigo);
    const n = await equipo('zz_ana'); await falla(n.recuperar(g.codAna), 'codigo'); await n.recuperar(codigo); g.codAna = codigo;
  });
  prueba('la cuenta que ya tiene clave no se pisa sin querer', async () => { const n = await equipo('zz_ana'); await falla(activar(n), 409); assert.equal(n.info().estado, 'falta_codigo'); assert.equal((await g.ana.almacen.leer('identidad', 'zz_ana')).huella, g.ana.info().huella); });
  prueba('perdió el código: empieza de nuevo, el otro recibe aviso y decide', async () => {
    const vieja = g.beto; const n = await equipo('zz_beto'); await activar(n, { reemplazar: true });
    assert.equal((await n.leer(dm('zz_ana'), g.f1)).estado, 'cerrado');
    const a = await equipo('zz_ana', g.ana.almacen); const e = await falla(a.cifrar(dm('zz_beto'), 'x'), 'pausado'); assert.equal(e.motivo, 'cambio');
    const s = await n.cifrar(dm('zz_ana'), 'soy yo, celular nuevo'); const f = await guardar('zz_beto', 'zz_ana', s.texto);
    assert.equal((await a.leer(dm('zz_beto'), f)).estado, 'clave_nueva');
    await a.aceptarClaveNueva('zz_beto'); assert.equal((await a.leer(dm('zz_beto'), f)).estado, 'ok');
    assert.equal(JSON.parse((await a.leer(dm('zz_beto'), g.f2)).texto).body, 'SECRETO-dos', 'lo viejo se sigue leyendo');
    const s3 = await a.cifrar(dm('zz_beto'), 'dale'); const f3 = await guardar('zz_ana', 'zz_beto', s3.texto); assert.equal((await n.leer(dm('zz_ana'), f3)).texto, 'dale');
    assert.equal((await vieja.iniciar('zz_beto')).estado, 'otra_clave'); await falla(vieja.cifrar(dm('zz_ana'), 'x'), 'pausado');
    g.ana = a; g.beto = n;
  });
  prueba('en un celular nuevo también se comprueba lo que el otro firmó con su clave anterior', async () => {
    const n = await equipo('zz_ana'); await n.recuperar(g.codAna); assert.equal((await n.leer(dm('zz_beto'), g.f2)).estado, 'ok'); assert.equal((await n.leer(dm('zz_beto'), g.f1)).estado, 'ok');
  });
  prueba('el otro cambió de clave dos veces mientras yo no estaba', async () => {
    const h1 = await equipo('zz_hugo'); await activar(h1); const a = await equipo('zz_ana', g.ana.almacen); await a.cifrar(dm('zz_hugo'), 'hola');
    const h2 = await equipo('zz_hugo'); await activar(h2, { reemplazar: true }); const m = await guardar('zz_hugo', 'zz_ana', (await h2.cifrar(dm('zz_ana'), 'del medio')).texto);
    const h3 = await equipo('zz_hugo'); await activar(h3, { reemplazar: true }); const b = await equipo('zz_ana', g.ana.almacen);
    assert.equal((await b.leer(dm('zz_hugo'), m)).estado, 'clave_nueva'); await b.aceptarClaveNueva('zz_hugo'); assert.equal((await b.leer(dm('zz_hugo'), m)).estado, 'ok');
    assert.equal((await h3.leer(dm('zz_ana'), await guardar('zz_ana', 'zz_hugo', (await b.cifrar(dm('zz_hugo'), 'listo')).texto))).texto, 'listo');
  });
  prueba('huellas: las dos personas ven lo mismo y se marca como comprobada', async () => { const f = await g.ana.fichaContacto('zz_beto'); assert.equal(f.huella, g.beto.info().huella); await g.ana.marcarComprobada('zz_beto'); assert.equal((await g.ana.fichaContacto('zz_beto')).comprobada, true); });
  prueba('notas conmigo mismo', async () => { const s = await g.ana.cifrar(dm('zz_ana'), 'nota'); const f = await guardar('zz_ana', 'zz_ana', s.texto); assert.equal((await g.ana.leer(dm('zz_ana'), f)).estado, 'ok'); assert.equal((await g.ana.leer(dm('zz_beto'), { ...f, id: 950 })).estado, 'falso'); });
  prueba('relojes desfasados tres días no rompen nada', async () => {
    const d = await equipo('zz_dani', undefined, { ahora: () => Date.now() - 3 * 864e5 }); await activar(d); const s = await d.cifrar(dm('zz_ana'), 'reloj'); const f = await guardar('zz_dani', 'zz_ana', s.texto);
    assert.equal((await g.ana.leer(dm('zz_dani'), f)).estado, 'ok'); const s2 = await g.ana.cifrar(dm('zz_dani'), 'eco'); assert.equal((await d.leer(dm('zz_ana'), await guardar('zz_ana', 'zz_dani', s2.texto))).texto, 'eco');
  });
  prueba('grupo: empieza cuando todos lo tienen; quien entra después no lee lo de antes', async () => {
    const gr = (m) => ({ tipo: 'grupo', id: 7, miembros: m }); const tres = ['zz_ana', 'zz_beto', 'zz_caro'];
    assert.equal((await g.ana.cifrar(gr([...tres, 'zz_eva']), 'x')).cifrado, false);
    const s = await g.ana.cifrar(gr(tres), 'SECRETO-grupo', { menciones: ['zz_beto'] }); const f = await enGrupo(7, 'zz_ana', s.texto); g.fg = f;
    assert.deepEqual(JSON.parse(s.texto).mentions, ['zz_beto']);
    for (const p of [g.beto, g.caro, g.ana]) assert.equal((await p.leer(gr(tres), f)).texto, 'SECRETO-grupo');
    assert.equal((await g.beto.leer({ ...gr(tres), id: 8 }, { ...f, id: 77 })).estado, 'falso');
    const con4 = await g.ana.cifrar(gr([...tres, 'zz_eva']), 'sigue cifrado'); assert.equal(con4.cifrado, true); assert.deepEqual((await g.ana.estadoChat(gr([...tres, 'zz_eva']))).faltan, ['zz_eva']);
    g.eva = await equipo('zz_eva'); await activar(g.eva); assert.equal((await g.eva.leer(gr(tres), f)).estado, 'cerrado');
    assert.equal((await g.ana.cifrar({ ...gr(tres), canal: true }, 'x')).cifrado, false);
    assert.ok(!(await volcado()).includes('SECRETO'));
  });
  prueba('grupo de 50 cabe en el límite del servidor', async () => {
    const pub = (await pool.query('SELECT clave FROM e2ee_claves LIMIT 1')).rows[0].clave; const k = await openpgp.readKey({ armoredKey: pub }); assert.ok(k);
    const nicks = Array.from({ length: 49 }, (_, i) => 'zz_m' + i); const filas = await Promise.all(nicks.map(async (n) => { const x = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'p' }], format: 'object', config: { aeadProtect: true } }); return { nick: n, huella: x.publicKey.getFingerprint(), clave: x.publicKey.armor() }; }));
    const a = await equipo('zz_ana', g.ana.almacen, { claves: async (n) => filas.filter((f) => n.includes(f.nick)) }); const s = await a.cifrar({ tipo: 'grupo', id: 50, miembros: ['zz_ana', ...nicks] }, 'a'.repeat(4000)); assert.ok(s.cifrado && s.texto.length < 20000, 'pesa ' + s.texto.length); console.log('     50 personas y 4000 letras:', s.texto.length, 'caracteres');
  });
  prueba('reacciones y ediciones salen como control y no dicen qué son', async () => { const s = await g.ana.cifrar(dm('zz_beto'), JSON.stringify({ kind: 'edit', body: 'SECRETO-ed', targetId: '1' }), { control: true }); assert.ok(s.texto.startsWith('{"kind":"reaction","body":""')); assert.ok(!s.texto.includes('edit')); });
  prueba('chat de pareja: la etiqueta queda afuera y no se puede cambiar', async () => {
    const t = '[FLORES_CHAT:zz_ana_zz_beto] '; const s = await g.ana.cifrar(dm('zz_beto'), t + 'te quiero', { etiqueta: t }); assert.ok(s.texto.startsWith(t + '{')); const f = await guardar('zz_ana', 'zz_beto', s.texto);
    assert.equal((await g.beto.leer(dm('zz_ana'), f)).texto, t + 'te quiero');
    assert.equal((await g.beto.leer(dm('zz_ana'), { ...f, id: 960, texto: s.texto.replace('FLORES_CHAT', 'FLORES_LETTER') })).estado, 'falso'); assert.equal((await g.beto.leer(dm('zz_ana'), { ...f, id: 961, texto: s.texto.slice(t.length) })).estado, 'falso');
  });
  prueba('archivos: el servidor guarda ruido y un archivo cambiado no se abre', async () => {
    const original = new Uint8Array(300000).map((_, i) => i * 7); const { blob, direccion } = await g.ana.cifrarArchivo(new Blob([original], { type: 'image/jpeg' })); const subido = new Uint8Array(await blob.arrayBuffer());
    assert.equal(Buffer.from(subido).indexOf(Buffer.from(original.slice(0, 32))), -1);
    const url = direccion('https://x.serveousercontent.com/papuwhats/media/AbCdEf0123456789xyz'); assert.ok(E.verMedio(url)); assert.ok(!url.split('#')[0].includes('e2='));
    const b = await g.beto.abrirArchivo(url, subido); assert.equal(b.type, 'image/jpeg'); assert.deepEqual(new Uint8Array(await b.arrayBuffer()), original);
    const otro = subido.slice(); otro[500] ^= 1; await falla(g.beto.abrirArchivo(url, otro), 'archivo'); assert.equal(E.verMedio('javascript:alert(1)#e2=' + 'a'.repeat(43) + '&h=' + 'a'.repeat(43) + '&m=image/png'), null);
  });
  prueba('reporte: el admin abre solo ese mensaje y comprueba quién lo escribió', async () => {
    const p = await g.ana.pruebaDeReporte(g.f2.texto); await pedir('zz_ana')('POST', '/api/v4/e2ee/reportes', { mensaje: Number(g.f2.id), motivo: 'insulto', prueba: p });
    await falla(pedir('zz_caro')('POST', '/api/v4/e2ee/reportes', { mensaje: Number(g.f2.id), motivo: 'curioso', prueba: p }), 404); await falla(pedir('zz_ana')('GET', '/api/v4/e2ee/reportes'), 403);
    const { reportes } = await pedir('jefe')('GET', '/api/v4/e2ee/reportes'); const r = await E.abrirReporte(openpgp, reportes[0]); assert.deepEqual([r.ok, r.firmado, JSON.parse(r.texto).body], [true, true, 'SECRETO-dos']);
    assert.equal((await E.abrirReporte(openpgp, { ...reportes[0], texto: g.f1.texto })).ok, false, 'no abre otros'); const ajenas = (await pool.query("SELECT clave FROM e2ee_claves WHERE nick='zz_caro'")).rows.map((x) => x.clave); assert.equal((await E.abrirReporte(openpgp, { ...reportes[0], claves: ajenas })).firmado, false);
  });
  prueba('reporte de grupo solo para quien es miembro', async () => { await pool.query("INSERT INTO pw_group_members VALUES (7,'zz_beto','member')"); const p = await g.beto.pruebaDeReporte(g.fg.texto); await pedir('zz_beto')('POST', '/api/v4/e2ee/reportes', { mensaje: Number(g.fg.id), grupo: 7, motivo: 'spam', prueba: p }); await falla(pedir('zz_eva')('POST', '/api/v4/e2ee/reportes', { mensaje: Number(g.fg.id), grupo: 7, motivo: 'spam' }), 404); });
  prueba('el servidor rechaza una clave privada o basura', async () => { const k = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'p' }] }); for (const clave of [k.privateKey, 'hola', k.privateKey + k.publicKey]) await falla(pedir('zz_flor')('POST', '/api/v4/e2ee/clave', { clave, huella: 'a'.repeat(40), respaldo: 'A'.repeat(300) }), 400); });
  prueba('dos equipos activando a la vez: gana uno y el otro lo sabe', async () => { const [a, b] = [await equipo('zz_gus'), await equipo('zz_gus')]; const r = await Promise.allSettled([activar(a), activar(b)]); assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1); assert.equal((await pool.query("SELECT 1 FROM e2ee_claves WHERE nick='zz_gus' AND reemplazada_en IS NULL")).rowCount, 1); });
  prueba('servidor: reconoce los sobres, no los corta y su vista previa no enseña nada', async () => {
    const S = require('./sobre');
    const corto = (await g.ana.cifrar(dm('zz_beto'), 'hola')).texto, carta = (await g.ana.cifrar(dm('zz_beto'), '[FLORES_LETTER:zz_ana_zz_beto] te quiero', { etiqueta: '[FLORES_LETTER:zz_ana_zz_beto] ' })).texto;
    const largo = (await g.ana.cifrar(dm('zz_beto'), 'ñ'.repeat(4000))).texto;
    assert.ok(carta.startsWith('[FLORES_LETTER:')); assert.ok(largo.length > 5000, 'pasa del tope viejo');
    for (const t of [corto, carta, largo]) { assert.equal(S.esSobre(t), true); assert.equal(S.porQueNoCabe(t), ''); assert.equal(S.previa(t), S.PREVIA); }
    // Cortado a 5.000 o envuelto en otro JSON ya no es un sobre: por eso hay que guardarlo tal cual.
    for (const t of [largo.slice(0, 5000), JSON.stringify({ kind: 'text', body: corto }), 'hola', '', null, '{"kind":"text","body":"x"}', '{"e2ee":1,"c":"' + 'A'.repeat(400) + '"}', '{"e2ee":1,"c":"hola a todos"}']) { assert.equal(S.esSobre(t), false); assert.equal(S.previa(t), null); }
    const gigante = (await g.ana.cifrar(dm('zz_beto'), 'x9'.repeat(12000) + Math.random())).texto; assert.notEqual(S.porQueNoCabe(gigante), '');
  });
  prueba('sin tablas responde 503 y la app se queda apagada', async () => { await pool.query('ALTER TABLE e2ee_config RENAME TO x_cfg'); try { await falla(pedir('zz_ana')('GET', '/api/v4/e2ee/estado'), 503); const n = await equipo('zz_nuevo'); assert.equal(n.info().estado, 'apagado'); } finally { await pool.query('ALTER TABLE x_cfg RENAME TO e2ee_config'); } });

  for (const [n, f] of pruebas) { try { await f(); bien++; console.log('  ok  ' + n); } catch (e) { malas.push(n); console.log('  MAL ' + n + '\n      ' + String(e.stack).split('\n').slice(0, 4).join('\n      ')); } }
  console.log(`\n${bien} bien, ${malas.length} mal`); srv.close(); await pool.end(); process.exit(malas.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
