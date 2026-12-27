#!/usr/bin/env node
// Pruebas automáticas de la web de PapusBank (idea 20 con Grok).
// Corren solas en GitHub antes de publicar (ver .github/workflows/probar-web.yml)
// y también a mano:  node scripts/probar-web.mjs
// Solo leen archivos del repo: no llaman al servidor ni usan claves.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fails = [];
const notes = [];
let checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) fails.push(msg); };
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

function walk(dir, out = []) {
    for (const name of readdirSync(join(ROOT, dir))) {
        const p = join(dir, name);
        const st = statSync(join(ROOT, p));
        if (st.isDirectory()) { if (!/^(node_modules|vendor|\.git)$/.test(name)) walk(p, out); }
        else out.push(p);
    }
    return out;
}

// 1 · Todos los .js de la web tienen sintaxis válida
const jsFiles = ['sw.js', ...walk('js'), ...walk('ia-chat'), ...walk('estado')].filter((f) => f.endsWith('.js'));
for (const f of jsFiles) {
    const r = spawnSync(process.execPath, ['--check', join(ROOT, f)], { encoding: 'utf8' });
    ok(r.status === 0, `Sintaxis rota en ${f}: ${(r.stderr || '').split('\n').find((l) => /Error/.test(l)) || r.stderr}`);
}

// 2 · Lo que carga index.html existe
const html = read('index.html');
const localRefs = [...html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]+)"/g)].map((m) => m[1])
    .filter((u) => !/^(https?:)?\/\//.test(u) && !u.startsWith('#') && !u.startsWith('data:') && !u.startsWith('mailto:'));
for (const u of localRefs) {
    const path = u.split(/[?#]/)[0].replace(/^\.\//, '');
    if (!path) continue;
    ok(existsSync(join(ROOT, path)), `index.html carga ${u} pero el archivo no existe`);
}

// 3 · Cada showPage('x') tiene su página
const pageIds = new Set([...html.matchAll(/id="page-([a-z0-9_-]+)"/g)].map((m) => m[1]));
for (const f of walk('js')) {
    if (!f.endsWith('.js')) continue;
    for (const m of read(f).matchAll(/\.id\s*=\s*'page-([a-z0-9_-]+)'/g)) pageIds.add(m[1]);
}
const ALIAS = new Set(['flores']);
const used = new Set();
for (const src of [html, ...walk('js').filter((f) => f.endsWith('.js')).map(read)]) {
    for (const m of src.matchAll(/showPage\(\s*'([a-z0-9_-]+)'\s*\)/g)) used.add(m[1]);
}
for (const id of used) ok(pageIds.has(id) || ALIAS.has(id), `showPage('${id}') no tiene sección page-${id}`);

// 4 · manifest válido, íconos y atajos
let manifest = null;
try { manifest = JSON.parse(read('manifest.json')); } catch (e) { ok(false, 'manifest.json no es JSON válido: ' + e.message); }
if (manifest) {
    for (const ic of manifest.icons || []) ok(existsSync(join(ROOT, ic.src)), `Ícono del manifest no existe: ${ic.src}`);
    const goOk = (read('js/core/papu-plus5.js').match(/GO_OK = new Set\(\[([^\]]+)\]/) || [])[1] || '';
    for (const sc of manifest.shortcuts || []) {
        const go = (sc.url.match(/[?&]go=([a-z0-9_-]+)/) || [])[1];
        ok(!!go && goOk.includes(`'${go}'`), `Atajo «${sc.name}» apunta a ?go=${go} que la app no acepta`);
        ok(pageIds.has(go), `Atajo «${sc.name}» apunta a una página que no existe: ${go}`);
        for (const ic of sc.icons || []) ok(existsSync(join(ROOT, ic.src)), `Ícono del atajo no existe: ${ic.src}`);
    }
}

// 5 · Páginas sueltas que la gente abre directo
for (const p of ['privacidad/index.html', 'terminos/index.html', 'estado/index.html', 'estado/estado.js', 'ia-chat/index.html', 'ia-chat/visor.js', 'ia-chat/sw.js', 'ia-chat/mesa.html', 'ia-chat/mesa.js', 'ia-chat/mesa.css']) ok(existsSync(join(ROOT, p)), `Falta ${p}`);
for (const dir of ['estado', 'ia-chat', 'privacidad', 'terminos']) {
    const page = read(dir + '/index.html');
    for (const m of page.matchAll(/(?:src|href)="([^"#?]+)[^"]*"/g)) {
        const u = m[1];
        if (/^(https?:)?\/\//.test(u) || u === '../' || u.endsWith('/')) continue;
        ok(existsSync(resolve(ROOT, dir, u)), `${dir}/index.html usa ${u} y no existe`);
    }
}

// 5b · Lo que revisan los informes de accesibilidad y de Google (ver AGENTS.md, informe Wakaris)
const imgsSinAlt = [...html.matchAll(/<img\b[^>]*>/g)].filter((m) => !/\balt="/.test(m[0]));
ok(imgsSinAlt.length === 0, `${imgsSinAlt.length} imágenes de index.html sin alt: ${(imgsSinAlt[0] || [''])[0].slice(0, 120)}`);
ok((html.match(/<h1\b/g) || []).length === 1, 'index.html debe tener un solo <h1>');
ok(!/<h[1-6][^>]*>\s*<\/h[1-6]>/.test(html), 'Hay un encabezado vacío en index.html');
ok(/href="privacidad\/"/.test(html), 'Falta el enlace a privacidad/ en index.html');
ok(/href="terminos\/"/.test(html), 'Falta el enlace a terminos/ en index.html');
const pacto = (html.match(/<input[^>]*id="register-terms"[^>]*>/) || [''])[0];
ok(!!pacto && !/\bchecked\b/.test(pacto), 'El Pacto Papu del registro debe existir y venir sin marcar');
const sinDefer = [...html.matchAll(/<script\b[^>]*src="js\/[^"]*"[^>]*>/g)].filter((m) => !/\bdefer\b/.test(m[0]) && !m[0].includes('js/core/perf.js'));
ok(sinDefer.length === 0, `Falta defer en ${(sinDefer[0] || [''])[0]} (los scripts van con defer para no frenar el login)`);

// 6 · Ningún secreto subido por error
const SECRET = /(ia_[A-Za-z0-9_-]{32,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|ghp_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9]{32,})/;
for (const f of [...walk('js'), ...walk('ia-chat'), ...walk('estado'), 'index.html', 'sw.js']) {
    if (!/\.(js|html|json|css)$/.test(f)) continue;
    const m = read(f).match(SECRET);
    ok(!m, `Parece una clave en ${relative(ROOT, join(ROOT, f))} (empieza por ${m ? m[0].slice(0, 6) : ''}…)`);
}

notes.push(`${jsFiles.length} archivos JS, ${localRefs.length} archivos de index.html, ${used.size} páginas usadas`);
if (fails.length) {
    console.error(`❌ ${fails.length} de ${checks} pruebas fallaron:\n- ` + fails.join('\n- '));
    process.exit(1);
}
console.log(`✅ ${checks} pruebas de la web pasaron (${notes.join('; ')}).`);
