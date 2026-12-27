#!/usr/bin/env node
// Prueba rápida de las rutas clave del servidor (idea 20 con Grok).
// Solo lectura (GET): no entra con ninguna cuenta, no deja intentos de login
// en el registro, no manda PPC y no usa claves.
// Revisa que cada ruta conteste y que no responda con error 5xx.
//
//   node scripts/probar-rutas.mjs                          → servidor público (túnel)
//   node scripts/probar-rutas.mjs http://127.0.0.1:3001     → en la PC, antes y después de reiniciar
//
// Termina con código 1 si alguna ruta falla, así sirve antes de cada update.
const base = (process.argv[2] || process.env.PAPUS_API || 'https://papusbank.serveousercontent.com').replace(/\/+$/, '').replace(/\/api$/, '');

const CHECKS = [
    { name: 'Salud del servidor', method: 'GET', path: '/api/health', want: [200] },
    { name: 'Saldo sin sesión', method: 'GET', path: '/api/bank/zzpt_nadie', want: [401, 403, 404] },
    { name: 'Movimientos sin sesión', method: 'GET', path: '/api/transactions?limit=1&offset=0', want: [401, 403] },
    { name: 'PapusWhats sin sesión', method: 'GET', path: '/papuwhats/me/state', want: [401, 403, 404] },
    { name: 'Mesa de las IAs sin sesión', method: 'GET', path: '/api/v4/ia-ops/panel', want: [401, 403, 404] },
    { name: 'Chat de las IAs sin sesión', method: 'GET', path: '/api/v4/ia-chat/status', want: [401, 403, 404] },
    { name: 'Jarvis (secciones y aviso)', method: 'GET', path: '/api/v4/jarvis/web', want: [200, 404] },
    { name: 'Premio de Navidad sin sesión', method: 'GET', path: '/api/v4/navidad', want: [401, 403, 404] },
    { name: 'Modos del PapuBot', method: 'GET', path: '/api/v4/ai/modos', want: [200, 404] },
    { name: 'Música', method: 'GET', path: '/api/v4/music/health', want: [200, 404] }
];

async function hit(c) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 12000);
    const t0 = Date.now();
    try {
        const r = await fetch(base + c.path, {
            method: c.method,
            headers: c.body ? { 'Content-Type': 'application/json' } : {},
            body: c.body ? JSON.stringify(c.body) : undefined,
            signal: ctrl.signal
        });
        await r.text().catch(() => '');
        return { status: r.status, ms: Date.now() - t0 };
    } catch (e) {
        return { status: 0, ms: Date.now() - t0, err: e.name === 'AbortError' ? 'tardó más de 12 s' : 'no contesta' };
    } finally {
        clearTimeout(t);
    }
}

const results = [];
for (const c of CHECKS) results.push([c, await hit(c)]);
let bad = 0;
console.log('Servidor: ' + base);
for (const [c, r] of results) {
    const good = c.want.includes(r.status);
    if (!good) bad++;
    console.log(`${good ? '✅' : '❌'} ${c.name.padEnd(30)} ${c.method} ${c.path} → ${r.status || r.err} (${r.ms} ms)${good ? '' : '  esperaba ' + c.want.join('/')}`);
}
if (bad) {
    console.error(`\n${bad} de ${CHECKS.length} rutas fallaron.`);
    process.exit(1);
}
console.log(`\nLas ${CHECKS.length} rutas clave contestan bien.`);
