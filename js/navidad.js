/* PapusBank · Navidad Papu (24 dic 2026 → 6 ene 2027) — js/navidad.js + css/navidad.css
   Evento compartido con PapusWhats (allá lo lleva Grok). Se apaga solo el 7 de enero.
   PARA QUITARLO: borrar js/navidad.js y css/navidad.css y sus 2 líneas en index.html.

   La web no mueve PPC: el premio por las 12 lo valida y lo paga el servidor (/api/v4/navidad).
   Compartido con PapusWhats (mismo dominio, mismo localStorage):
     papu_navidad_2026 = { "esferas": ["pb1","pw3"], "nieve": true }
       · pb1–pb6 se esconden aquí, pw1–pw6 en PapusWhats. Cada web agrega las suyas sin borrar las otras.
       · nieve:false la apaga en las dos.
   Solo de esta web:
     papu_navidad_pb = { regalos: ["2026-12-24"], aviso: "2026-12-24", fiesta: ["navidad"] } */
(function () {
    'use strict';
    if (window.NavidadPapu) return;

    const at = (s) => Date.parse(s + '-05:00'); // hora de Bogotá, todo el año
    const START = at('2026-12-24T00:00:00'), END = at('2027-01-07T00:00:00');
    const NAVIDAD = at('2026-12-25T00:00:00'), ANO = at('2027-01-01T00:00:00');
    const now = () => Date.now();
    const active = () => now() >= START && now() < END;
    if (now() >= END) return;

    const KEY = 'papu_navidad_2026', KEY_PB = 'papu_navidad_pb';
    const PW_LISTO = true; // esferas de PapusWhats publicadas por Grok (b08378d)
    const PW_URL = 'https://lospapusxdd.github.io/papuwhats-web/';
    const root = document.documentElement;
    const calm = () => root.classList.contains('pb-lite') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    const me = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || null;
    const $ = (id) => document.getElementById(id);

    // ── lo guardado ──
    function read(k) { try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } }
    function patch(k, p) { const v = Object.assign(read(k), p); try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} return v; }
    const IDS = ['pb1', 'pb2', 'pb3', 'pb4', 'pb5', 'pb6', 'pw1', 'pw2', 'pw3', 'pw4', 'pw5', 'pw6'];
    const found = () => { const l = read(KEY).esferas; return Array.isArray(l) ? IDS.filter((i) => l.includes(i)) : []; };
    const snowOn = () => read(KEY).nieve !== false;
    const mine = (k) => { const l = read(KEY_PB)[k]; return Array.isArray(l) ? l : []; };

    // ── fechas ──
    const dayOf = (t) => new Date(t - 5 * 3600000).toISOString().slice(0, 10);
    const today = () => dayOf(now());
    const DAYS = Array.from({ length: 14 }, (_, i) => dayOf(START + i * 86400000 + 3600000));

    // ── esferas de esta web: sección donde cuelga cada una y su pista ──
    const ESF = {
        pb1: { page: 'history', pos: 'fin', tip: 'Donde queda escrito cada PPC que entra y que sale. Baja hasta el final.' },
        pb2: { page: 'vault', pos: 'fin', tip: 'Está guardada bajo llave, en el fondo.' },
        pb3: { page: 'media', pos: 'fin', tip: 'Sigue la música hasta donde se acaba.' },
        pb4: { page: 'papubot', pos: 'ini', tip: 'Se la dimos a un robot para que la cuidara.' },
        pb5: { page: 'birthdays', pos: 'fin', tip: 'Aquí también hay fiesta, pero con torta y velas.' },
        pb6: { page: 'rangos', pos: 'ini', tip: 'En lo más alto del Olimpo.' }
    };

    const ESF_PW = {
        pw1: 'En la pantalla de entrada, arriba. Cierra sesión en PapusWhats para verla.',
        pw2: 'En la misma pantalla de entrada, abajo.',
        pw3: 'Pegada al título de tus chats.',
        pw4: 'Donde buscas una conversación.',
        pw5: 'Entre las Novedades de los papus.',
        pw6: 'En Ajustes, donde cambias el estilo de la app.'
    };

    // ── un regalo por día ──
    const go = (id) => () => window.showPage && window.showPage(id);
    const GIFTS = {
        '2026-12-24': { t: 'Un mensaje de Nochebuena', x: 'Escríbele hoy a un papu con el que no hablas hace rato. Con un "feliz Navidad" basta.', b: 'Abrir PapusWhats', f: () => window.open(PW_URL, '_blank', 'noopener') },
        '2026-12-25': { t: 'Fuegos artificiales', x: 'Son tuyos todo el día. Lánzalos las veces que quieras.', b: 'Lanzar', f: () => fireworks(3200) },
        '2026-12-26': { t: 'Nieve dorada', x: 'Desde hoy tu nieve cae dorada hasta que termine el evento.', b: 'Ver mi nieve', f: () => { patch(KEY, { nieve: true }); snow.sync(); syncSwitch(); } },
        '2026-12-27': { t: 'La canción de tu diciembre', x: 'Deja en el Board la canción que más te suena a diciembre y mira cuáles ponen los demás.', b: 'Ir al Board', f: go('board') },
        '2026-12-28': { t: 'Un premio enorme', x: '¡Inocente! Hoy es 28 de diciembre y la caja venía vacía. Ahora te toca hacérsela a otro papu.', b: 'Reírme un rato', f: () => rain(['😂', '🤡']) },
        '2026-12-29': { t: 'Gorrito para tu foto', x: 'Tu foto del menú lleva gorrito hasta el 6 de enero.', b: 'Ver mi menú', f: () => { hats(); if (innerWidth <= 768 && window.toggleSidebar) window.toggleSidebar(); } },
        '2026-12-30': { t: 'Tu año en PPC', x: 'Date una vuelta por tu historial. ¿Cuál fue tu mejor movimiento del año?', b: 'Ver mi historial', f: go('history') },
        '2026-12-31': { t: 'Doce uvas, doce deseos', x: 'Toca una uva por cada deseo.', grapes: true },
        '2027-01-01': { t: 'El primer brindis', x: '¡Feliz 2027! Empieza el año con ruido.', b: 'Brindar', f: () => { rain(['🥂', '🎉']); fireworks(2400); } },
        '2027-01-02': { t: 'Lluvia de dulces', x: 'Lo que sobró de la novena. Agarra lo que alcances.', b: 'Que llueva', f: () => rain(['🍬', '🍭', '🍪']) },
        '2027-01-03': { t: 'El próximo cumpleañero', x: 'Mira quién cumple pronto y felicítalo antes que nadie.', b: 'Ver cumpleaños', f: go('birthdays') },
        '2027-01-04': { t: 'Luces de colores', x: 'Las luces de tu árbol ahora cambian de color.', b: 'Ver mi árbol', f: () => { renderTree(); $('nv-tree') && $('nv-tree').scrollIntoView({ block: 'center' }); } },
        '2027-01-05': { t: 'Carta a los Reyes', x: 'Esta noche pasan. Escribe en el Board qué le pides a 2027 para el clan.', b: 'Escribir mi carta', f: go('board') },
        '2027-01-06': { t: 'Día de Reyes', x: 'Última caja. Gracias por pasar esta Navidad con Los Papus.', b: 'Cerrar con fuegos', f: () => fireworks(4000) }
    };
    const opened = (d) => mine('regalos').includes(d);

    // ── dibujos ──
    const HAT = '<svg viewBox="0 0 64 48" aria-hidden="true"><path d="M8 36C12 14 28 3 44 8c9 3 13 12 12 21l-6-1c0-6-3-10-7-11 4 6 5 12 5 19Z" fill="#c8202f"/><path d="M20 32c2-9 8-16 16-19-3 6-4 12-4 19Z" fill="#a31522"/><rect x="3" y="32" width="50" height="12" rx="6" fill="#fff6e4"/><circle cx="54" cy="32" r="7" fill="#fff6e4"/></svg>';
    const COLORS = { pb: ['#d3263a', '#f0bd4a', '#d3263a', '#f0bd4a', '#d3263a', '#f0bd4a'], pw: ['#7cc4e8', '#fff1d6', '#7cc4e8', '#fff1d6', '#7cc4e8', '#fff1d6'] };
    const colorOf = (id) => COLORS[id.slice(0, 2)][Number(id[2]) - 1];
    const ball = (id, cx, cy, r) => '<g><rect x="' + (cx - r * 0.24) + '" y="' + (cy - r * 1.32) + '" width="' + r * 0.48 + '" height="' + r * 0.42 + '" rx="1.5" fill="#e9c97a"/><circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + colorOf(id) + '"/><path d="M' + (cx - r) + ' ' + cy + 'a' + r + ' ' + r + ' 0 0 0 ' + 2 * r + ' 0q-' + r + ' ' + r * 0.55 + ' -' + 2 * r + ' 0Z" fill="#000" opacity=".16"/><ellipse cx="' + (cx - r * 0.36) + '" cy="' + (cy - r * 0.4) + '" rx="' + r * 0.26 + '" ry="' + r * 0.17 + '" fill="#fff" opacity=".75" transform="rotate(-35 ' + (cx - r * 0.36) + ' ' + (cy - r * 0.4) + ')"/></g>';
    const SPOTS = { pb1: [142, 142], pw1: [205, 158], pb2: [118, 214], pw2: [176, 205], pb3: [232, 226], pw3: [96, 292], pb4: [152, 280], pw4: [208, 296], pb5: [262, 300], pw5: [74, 366], pb6: [180, 362], pw6: [284, 372] };

    function treeSvg() {
        const got = found(), done = got.length === IDS.length;
        const lights = [[128, 118], [168, 126], [214, 118], [106, 186], [146, 182], [200, 184], [250, 190], [88, 256], [128, 246], [184, 250], [236, 262], [268, 254], [70, 330], [118, 334], [150, 324], [232, 338], [296, 332], [120, 386], [236, 384]];
        return '<svg viewBox="0 0 360 450" role="img" aria-label="Árbol de los Papus: ' + got.length + ' de 12 esferas" class="nv-tree-svg' + (done ? ' nv-done' : '') + (opened('2027-01-04') ? ' nv-arco' : '') + '">' +
            '<ellipse cx="180" cy="434" rx="118" ry="11" fill="#000" opacity=".28"/>' +
            '<path d="M160 392h40l5 38h-50Z" fill="#6b4226"/><path d="M160 392h40l2 12h-44Z" fill="#4c2d18"/>' +
            '<path d="M180 214 330 396q-24 14-50 3-24 16-50 3-24 15-50 1-26 14-50-1-26 13-50-3-26 11-50-3Z" fill="#14573f"/>' +
            '<path d="M180 128 296 310q-20 13-41 2-19 14-39 2-18 13-36 1-18 12-36-1-20 12-39-2-21 11-41-2Z" fill="#1a6b4d"/>' +
            '<path d="M180 48 258 208q-17 12-34 2-14 12-29 1-8 6-15 0-7 6-15 0-15 11-29-1-17 10-34-2Z" fill="#22805d"/>' +
            '<path d="M121 176q66 34 122 -4M92 262q92 46 172 2M62 352q124 56 232 2" fill="none" stroke="#f0bd4a" stroke-width="3" stroke-linecap="round" opacity=".75"/>' +
            lights.map((p, i) => '<circle class="nv-l nv-l' + (i % 3) + '" cx="' + p[0] + '" cy="' + p[1] + '" r="3.4"/>').join('') +
            '<path class="nv-star" d="m180 8 11.5 24.3 26.7 3.4-19.6 18.5 5 26.4L180 67.7 156.8 80.6l5-26.4-19.6-18.5 26.7-3.4Z"/>' +
            IDS.map((id) => { const p = SPOTS[id]; return got.includes(id) ? ball(id, p[0], p[1], 14) : '<circle class="nv-hueco" cx="' + p[0] + '" cy="' + p[1] + '" r="12"/>'; }).join('') +
            '</svg>';
    }

    // ── nieve: un solo lienzo, sin tocar los clics ──
    const snow = (function () {
        let cv = null, ctx = null, fl = [], w = 0, h = 0, on = false;
        function size() { if (!cv) return; w = cv.width = innerWidth; h = cv.height = innerHeight; const n = Math.round(Math.min(root.classList.contains('pb-rich') ? 80 : 45, w * h / 14000)); fl = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, r: 0.9 + Math.random() * 2.3, v: 14 + Math.random() * 26, a: Math.random() * 6.28 })); }
        function frame(t, dt) {
            if (window.__pbScrolling) return;
            const s = Math.min(dt, 50) / 1000; ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = opened('2026-12-26') ? '#ffd873' : '#ffffff';
            for (const f of fl) { f.a += s * 0.9; f.y += f.v * s; f.x += Math.sin(f.a) * 9 * s; if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; } ctx.globalAlpha = 0.3 + f.r / 7; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.29); ctx.fill(); }
        }
        function sync() {
            const want = active() && !!me() && snowOn() && !calm() && !!window.pbLoop;
            if (want === on) return; on = want;
            if (on) { cv = document.createElement('canvas'); cv.id = 'nv-snow'; cv.setAttribute('aria-hidden', 'true'); document.body.appendChild(cv); ctx = cv.getContext('2d'); size(); addEventListener('resize', size, { passive: true }); window.pbLoop.add(frame); }
            else { window.pbLoop && window.pbLoop.remove(frame); removeEventListener('resize', size); if (cv) cv.remove(); cv = null; }
        }
        return { sync };
    })();

    // ── premio por las 12 esferas: lo decide y lo paga el servidor (/api/v4/navidad) ──
    // Si esa ruta todavía no existe, la web no muestra ni promete ningún premio.
    let srv = null, srvBusy = false, srvNext = 0, claiming = false;
    async function syncServer(force) {
        if (srvBusy || !me() || typeof apiFetch !== 'function' || (!force && now() < srvNext)) return;
        srvBusy = true; srvNext = now() + 5 * 60000;
        try {
            let v = await apiFetch('GET', '/v4/navidad');
            const has = Array.isArray(v && v.esferas) ? v.esferas : null;
            if (!has || !v.premio) { srv = null; srvNext = now() + 15 * 60000; return; }
            const miss = found().filter((i) => !has.includes(i));
            if (miss.length && v.activo) v = await apiFetch('POST', '/v4/navidad/esferas', { ids: miss });
            const cur = found(), all = IDS.filter((i) => cur.includes(i) || (v.esferas || []).includes(i));
            if (all.length > cur.length) { const l = read(KEY).esferas; patch(KEY, { esferas: [...new Set((Array.isArray(l) ? l : []).concat(all))] }); }
            srv = v;
        } catch (e) { if (e && e.status === 404) { srv = null; srvNext = now() + 15 * 60000; } }
        finally { srvBusy = false; banner(); if ($('page-navidad') && $('page-navidad').classList.contains('active')) renderPage(); }
    }
    const num = (n) => Number(n || 0).toLocaleString('es-CO');
    function prizeHtml() {
        if (!srv || !srv.premio) return '';
        const p = srv.premio, what = num(p.ppc) + ' PPC y x' + Number(p.mult) + ' por ' + Number(p.horas) + ' horas';
        const on = srv.boost && Date.parse(srv.boost.ends_at) > now();
        let t;
        if (srv.estado === 'pagado') t = '<b>Premio cobrado: +' + num(p.ppc) + ' PPC</b>' + (on ? '<span>Tu x' + Number(srv.boost.mult) + ' sigue activo <b data-nv-boost></b>. Vale en la recompensa diaria, las misiones y los logros.</span>' : '<span>Tu x' + Number(p.mult) + ' ya terminó.</span>');
        else if (srv.estado === 'revision') t = '<b>Tu premio está en revisión</b><span>Un admin lo mira y te llega aquí.</span>';
        else if (srv.estado === 'rechazado') t = '<b>Este premio no fue aprobado</b><span>Si crees que es un error, habla con un admin del clan.</span>';
        else if (found().length === 12) t = '<b>Ganaste ' + what + '</b><button type="button" class="nv-btn" data-nv-premio' + (claiming ? ' disabled' : '') + '>' + (claiming ? 'Cobrando…' : 'Reclamar mi premio') + '</button>';
        else t = '<b>Premio por las 12</b><span>' + what + ', una vez por cuenta.</span>';
        return '<div class="nv-premio">' + t + '</div>';
    }
    async function claim() {
        if (claiming) return; claiming = true; renderPage();
        const say = (m, bad) => typeof showToast === 'function' && showToast(m, bad ? 'var(--danger)' : 'var(--secondary)');
        try {
            await syncServer(true);
            const v = await apiFetch('POST', '/v4/navidad/reclamar', {});
            srv = Object.assign({}, srv, { estado: v.estado, boost: v.boost || null });
            if (v.estado === 'pagado') { fireworks(4000); say('¡+' + num(v.ppc) + ' PPC! Tu multiplicador ya está activo'); if (typeof refreshBankAccount === 'function') refreshBankAccount(); }
        } catch (e) {
            const st = e && e.status;
            say(st === 410 ? 'El evento ya terminó' : st === 423 ? 'Tu cuenta está congelada, no se puede cobrar' : st === 403 ? 'Al servidor le faltan esferas tuyas. Espera un momento y toca otra vez' : st === 409 ? 'Este premio ya se cobró' : 'No se pudo cobrar. Intenta en un momento', true);
            srvNext = 0; await syncServer(true);
        } finally { claiming = false; renderPage(); }
    }

    // ── fuegos y lluvia (usa canvas-confetti, que la web ya trae) ──
    const RGY = ['#d3263a', '#f0bd4a', '#2fa87a', '#fff1d6'];
    function fireworks(ms) {
        if (!window.confetti) return;
        const end = now() + (calm() ? 1 : ms);
        (function shot() {
            window.confetti({ particleCount: 70, spread: 360, startVelocity: 26, gravity: 0.7, ticks: 90, scalar: 0.85, colors: RGY, zIndex: 100001, disableForReducedMotion: true, origin: { x: 0.15 + Math.random() * 0.7, y: 0.12 + Math.random() * 0.35 } });
            if (now() < end) setTimeout(shot, 330);
        })();
    }
    function rain(list) {
        if (!window.confetti || !window.confetti.shapeFromText) return;
        const shapes = list.map((e) => window.confetti.shapeFromText({ text: e, scalar: 2.4 }));
        for (let i = 0; i < (calm() ? 1 : 6); i++) setTimeout(() => window.confetti({ shapes, scalar: 2.4, particleCount: 12, spread: 160, startVelocity: 18, gravity: 0.75, ticks: 220, zIndex: 100001, disableForReducedMotion: true, origin: { x: Math.random(), y: -0.05 } }), i * 260);
    }

    // ── cuenta regresiva ──
    const two = (n) => String(n).padStart(2, '0');
    function clock(to) { const s = Math.max(0, Math.ceil((to - now()) / 1000)); return two(Math.floor(s / 3600)) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60); }
    function headline() {
        const d = today(), t = now();
        if (t < NAVIDAD) return { h: 'Hoy es Nochebuena', c: NAVIDAD, s: 'para Navidad' };
        if (d === '2026-12-25') return { h: '¡Feliz Navidad, papus!', s: PW_LISTO ? 'Hay esferas escondidas en las dos webs.' : 'Hay esferas escondidas por todo el banco.' };
        if (d === '2026-12-31') return { h: 'Último día del año', c: ANO, s: 'para 2027' };
        if (d === '2027-01-01') return { h: '¡Feliz 2027, papus!', s: 'Las esferas siguen escondidas hasta el 6 de enero.' };
        const left = Math.ceil((END - t) / 86400000);
        return { h: 'Navidad Papu', s: left === 1 ? 'Hoy es el último día.' : 'Quedan ' + left + ' días de esferas y regalos.' };
    }

    // ── aviso en el inicio ──
    function banner() {
        const host = document.querySelector('#page-dashboard .page-inner'); if (!host) return;
        let el = $('nv-aviso');
        if (!active() || read(KEY_PB).aviso === today()) { if (el) el.remove(); return; }
        const h = headline(), n = found().length, gift = !opened(today());
        const sig = h.h + n + gift;
        if (!el) { el = document.createElement('div'); el.id = 'nv-aviso'; el.className = 'nv-aviso'; host.insertBefore(el, host.firstChild); }
        if (el.dataset.sig !== sig) {
            el.dataset.sig = sig;
            el.innerHTML = '<div class="nv-aviso-txt"><strong>' + h.h + '</strong>' +
                (h.c ? '<span class="nv-faltan">Faltan <b data-nv-clock></b> ' + h.s + '</span>' : '<span>' + h.s + '</span>') +
                '<span class="nv-aviso-n">' + (n === 12 ? 'Completaste el árbol' : 'Llevas ' + n + ' de 12 esferas') + '</span></div>' +
                '<button type="button" class="nv-btn" data-nv="abrir">' + (gift ? 'Abrir el regalo de hoy' : 'Ver el árbol') + '</button>' +
                '<button type="button" class="nv-x" data-nv="cerrar" aria-label="Cerrar el aviso por hoy"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>';
        }
        tickClocks();
    }
    function tickClocks() { const h = headline(); if (h.c) document.querySelectorAll('[data-nv-clock]').forEach((e) => { e.textContent = clock(h.c); }); if (srv && srv.boost) document.querySelectorAll('[data-nv-boost]').forEach((e) => { e.textContent = clock(Date.parse(srv.boost.ends_at)); }); }

    // ── la página del árbol ──
    function mountPage() {
        if ($('page-navidad') || !$('page-dashboard')) return;
        const sec = document.createElement('section');
        sec.className = 'page'; sec.id = 'page-navidad';
        sec.innerHTML = '<div class="page-inner"><div class="nv-hero"><div id="nv-tree"></div><div class="nv-hero-side"><div id="nv-head"></div><div id="nv-gift"></div></div></div>' +
            '<div class="glass-card nv-card"><h3>Un regalo por día</h3><div class="nv-cajas" id="nv-cajas"></div></div>' +
            '<div class="glass-card nv-card"><h3>Pistas de las esferas</h3><ul class="nv-pistas" id="nv-pistas"></ul></div>' +
            '<div class="glass-card nv-card nv-pie"><label class="nv-sw"><input type="checkbox" id="nv-nieve"><span>Nieve en PapusBank y PapusWhats</span></label><p>Las esferas y los regalos se guardan en este navegador. Si entras desde otro equipo, empiezas otro árbol.</p></div></div>';
        $('page-dashboard').insertAdjacentElement('afterend', sec);
        const nav = $('nav-dashboard');
        if (nav && !$('nav-navidad')) {
            const a = document.createElement('a'); a.href = '#'; a.className = 'sidebar-link'; a.id = 'nav-navidad';
            a.innerHTML = '<i class="fa-solid fa-tree"></i><span>Navidad Papu</span>';
            a.addEventListener('click', (e) => { e.preventDefault(); window.showPage && window.showPage('navidad'); });
            nav.insertAdjacentElement('afterend', a);
        }
        $('nv-nieve').addEventListener('change', (e) => { patch(KEY, { nieve: e.target.checked }); snow.sync(); });
    }
    function syncSwitch() { const s = $('nv-nieve'); if (s) s.checked = snowOn(); }
    function renderTree() { const t = $('nv-tree'); if (t) t.innerHTML = treeSvg(); }
    let shown = null;
    function renderGift() {
        const box = $('nv-gift'); if (!box) return;
        const d = shown || today(), g = GIFTS[d]; if (!g) { box.innerHTML = ''; return; }
        if (!opened(d)) { box.innerHTML = '<button type="button" class="nv-caja-big" data-nv-open="' + d + '"><span class="nv-lazo" aria-hidden="true"></span><b>' + (d === today() ? 'Tu regalo de hoy' : 'Regalo del ' + label(d)) + '</b><small>Tócalo para abrirlo</small></button>'; return; }
        box.innerHTML = '<div class="nv-abierto"><small>' + label(d) + '</small><h3>' + g.t + '</h3><p>' + g.x + '</p>' +
            (g.grapes ? '<div class="nv-uvas">' + Array.from({ length: 12 }, (_, i) => '<button type="button" data-nv-uva aria-pressed="false" aria-label="Uva ' + (i + 1) + '"></button>').join('') + '</div>' : '<button type="button" class="nv-btn" data-nv-do="' + d + '">' + g.b + '</button>') + '</div>';
    }
    const label = (d) => Number(d.slice(8)) + (d < '2027' ? ' de diciembre' : ' de enero');
    function renderPage() {
        if (!$('page-navidad')) return;
        const got = found(), n = got.length, h = headline(), t = today();
        renderTree(); renderGift(); syncSwitch();
        $('nv-head').innerHTML = '<h2>' + h.h + '</h2>' + (h.c ? '<p class="nv-faltan">Faltan <b data-nv-clock></b> ' + h.s + '</p>' : '') +
            '<p>' + (n === 12 ? '¡Encontraste las 12! La estrella de tu árbol quedó encendida.' : (PW_LISTO ? 'Hay 12 esferas escondidas, 6 aquí y 6 en PapusWhats.' : 'Hay 6 esferas escondidas aquí, y otras 6 llegan pronto a PapusWhats.') + ' Llevas <b>' + n + '</b>. Con las 12 se enciende la estrella.') + '</p>' + prizeHtml();
        const note = document.querySelector('.nv-pie p'); if (note) note.textContent = srv ? 'Las esferas se guardan en tu cuenta. Los regalos abiertos, en este navegador.' : 'Las esferas y los regalos se guardan en este navegador. Si entras desde otro equipo, empiezas otro árbol.';
        $('nv-cajas').innerHTML = DAYS.map((d) => { const o = opened(d), f = d > t; return '<button type="button" class="nv-caja' + (o ? ' nv-o' : '') + (d === t ? ' nv-hoy' : '') + '" data-nv-day="' + d + '"' + (f ? ' disabled' : '') + ' aria-label="' + label(d) + (f ? ', todavía no se abre' : o ? ', abierto' : ', sin abrir') + '"><b>' + Number(d.slice(8)) + '</b><span>' + (d < '2027' ? 'dic' : 'ene') + '</span></button>'; }).join('');
        $('nv-pistas').innerHTML = Object.keys(ESF).map((id) => row(id, got.includes(id), ESF[id].tip)).join('') +
            (PW_LISTO ? Object.keys(ESF_PW).map((id) => row(id, got.includes(id), ESF_PW[id])).join('') : '') +
            '<li class="nv-pw"><span>' + got.filter((i) => i[1] === 'w').length + ' de 6 en PapusWhats</span>' + (PW_LISTO ? '<a class="nv-btn nv-btn2" href="' + PW_URL + '" target="_blank" rel="noopener">Buscar allá</a>' : '<span>Muy pronto</span>') + '</li>';
        tickClocks();
    }
    const row = (id, ok, tip) => '<li class="' + (ok ? 'nv-ok' : '') + '"><svg viewBox="0 0 34 38" aria-hidden="true">' + (ok ? ball(id, 17, 21, 13) : '<circle class="nv-hueco" cx="17" cy="21" r="12"/>') + '</svg><span>' + tip + (ok ? '<em>Encontrada</em>' : '') + '</span></li>';

    // ── esferas escondidas en las secciones ──
    function hang(pageId) {
        const got = found();
        Object.keys(ESF).forEach((id) => {
            const e = ESF[id], old = $('nv-' + id);
            if (got.includes(id)) { if (old && !old.classList.contains('nv-sale')) old.remove(); return; }
            if (e.page !== pageId || old) return;
            const sec = $('page-' + e.page); if (!sec) return;
            const b = document.createElement('button');
            b.type = 'button'; b.id = 'nv-' + id; b.className = 'nv-esfera nv-' + e.pos; b.setAttribute('aria-label', 'Esfera de Navidad: tócala para colgarla en tu árbol');
            b.innerHTML = '<svg viewBox="0 0 40 46" aria-hidden="true"><path d="M20 0v9" stroke="#e9c97a" stroke-width="1.5"/>' + ball(id, 20, 27, 15) + '</svg>';
            b.addEventListener('click', () => take(id, b));
            if (e.pos === 'ini') sec.insertBefore(b, sec.firstChild); else sec.appendChild(b);
        });
    }
    function take(id, btn) {
        const cur = read(KEY).esferas, list = Array.isArray(cur) ? cur.slice() : [];
        if (!list.includes(id)) list.push(id);
        patch(KEY, { esferas: list });
        btn.disabled = true; btn.classList.add('nv-sale'); setTimeout(() => btn.remove(), 450);
        const n = found().length;
        pop('Esfera ' + n + ' de 12', n === 12 ? 'Era la última. Mira tu árbol.' : 'Ya cuelga en tu árbol.');
        if (n === 12) fireworks(3500);
        if (srv) syncServer(true);
        banner(); if ($('page-navidad') && $('page-navidad').classList.contains('active')) renderPage();
    }
    let popT = 0;
    function pop(t, x) {
        let el = $('nv-pop'); if (el) el.remove();
        el = document.createElement('div'); el.id = 'nv-pop'; el.setAttribute('role', 'status');
        el.innerHTML = '<div><b>' + t + '</b><span>' + x + '</span></div><button type="button" class="nv-btn" data-nv="arbol">Ver el árbol</button>';
        document.body.appendChild(el); clearTimeout(popT); popT = setTimeout(() => el.remove(), 7000);
    }

    // ── fiesta de medianoche (Navidad y Año Nuevo): una vez por equipo ──
    function party() {
        const d = today(), id = d === '2026-12-25' ? 'navidad' : d === '2027-01-01' ? 'ano' : null;
        if (!id || !me() || document.hidden || mine('fiesta').includes(id) || $('nv-fiesta')) return;
        patch(KEY_PB, { fiesta: mine('fiesta').concat(id) });
        const el = document.createElement('div'); el.id = 'nv-fiesta'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'nv-fiesta-t');
        el.innerHTML = '<div><div class="nv-fiesta-hat">' + HAT + '</div><h2 id="nv-fiesta-t">' + (id === 'navidad' ? '¡Feliz Navidad, papus!' : '¡Feliz 2027, papus!') + '</h2><p>' + (id === 'navidad' ? 'Gracias por ser parte del clan. Tu regalo de hoy ya se puede abrir.' : 'Que este año el clan crezca todavía más.') + '</p><button type="button" class="nv-btn" data-nv="fiesta-abrir">Abrir mi regalo</button><button type="button" class="nv-link" data-nv="fiesta-cerrar">Seguir en el banco</button></div>';
        document.body.appendChild(el); el.querySelector('.nv-btn').focus();
        fireworks(6000);
    }
    const closeParty = () => { const p = $('nv-fiesta'); if (p) p.remove(); };

    // ── adornos ──
    function hats() {
        const b = document.querySelector('.brand-icon');
        if (b && !b.querySelector('.nv-hat')) b.insertAdjacentHTML('beforeend', '<span class="nv-hat">' + HAT + '</span>');
        const u = document.querySelector('.sidebar-user');
        if (u && opened('2026-12-29') && !u.querySelector('.nv-hat')) u.insertAdjacentHTML('afterbegin', '<span class="nv-hat nv-hat-foto">' + HAT + '</span>');
        const h = $('top-header');
        if (h && !$('nv-luces')) h.insertAdjacentHTML('beforeend', '<div id="nv-luces" aria-hidden="true"><i></i><i></i><i></i></div>');
    }

    function clicks(e) {
        const c = (s) => e.target.closest && e.target.closest(s);
        let b;
        if ((b = c('[data-nv]'))) {
            const a = b.dataset.nv;
            if (a === 'cerrar') { patch(KEY_PB, { aviso: today() }); banner(); }
            else if (a === 'fiesta-cerrar') closeParty();
            else { closeParty(); const p = $('nv-pop'); if (p) p.remove(); shown = null; window.showPage && window.showPage('navidad'); }
        } else if ((b = c('[data-nv-day]'))) { shown = b.dataset.nvDay; renderGift(); const g = $('nv-gift'); g && g.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); }
        else if ((b = c('[data-nv-open]'))) {
            const d = b.dataset.nvOpen; if (d > today()) return;
            if (!opened(d)) patch(KEY_PB, { regalos: mine('regalos').concat(d) });
            shown = d; renderPage(); hats(); banner();
            if (window.confetti) { const r = $('nv-gift').getBoundingClientRect(); window.confetti({ particleCount: 60, spread: 80, startVelocity: 28, colors: RGY, zIndex: 100001, disableForReducedMotion: true, origin: { x: (r.left + r.width / 2) / innerWidth, y: Math.min(0.9, (r.top + r.height / 2) / innerHeight) } }); }
        } else if ((b = c('[data-nv-do]'))) GIFTS[b.dataset.nvDo].f();
        else if (c('[data-nv-premio]')) claim();
        else if ((b = c('[data-nv-uva]'))) {
            b.setAttribute('aria-pressed', 'true');
            if (!document.querySelector('[data-nv-uva][aria-pressed="false"]')) { fireworks(2400); b.closest('.nv-abierto').querySelector('p').textContent = 'Doce deseos pedidos. ¡Que se cumplan!'; }
        }
    }

    function onPage(id) {
        if (!active() || !me()) return;
        mountPage(); hang(id);
        if (id === 'navidad') {
            $('page-navidad').classList.add('active');
            const nav = $('nav-navidad'); if (nav) nav.classList.add('active');
            const t = $('page-header-title'); if (t) t.innerHTML = '<i class="fa-solid fa-tree"></i> Navidad Papu';
            renderPage(); syncServer();
        } else shown = null;
        if (id === 'dashboard') banner();
    }
    function wrap() {
        const orig = window.showPage; if (typeof orig !== 'function' || orig.__navidad) return;
        const w = function (id) { const out = orig.apply(this, arguments); try { onPage(id); } catch (e) { console.warn('[Navidad]', e); } return out; };
        ['__pb5', '__pbx', '__pb4', '__jarvis'].forEach((f) => { if (orig[f]) w[f] = true; });
        w.__navidad = true; window.showPage = w;
    }
    function fromHash() { if (location.hash !== '#navidad' || !me() || !active()) return; try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} window.showPage('navidad'); }

    let started = false, day = '';
    function start() { // con sesión abierta y dentro de las fechas
        started = true; root.classList.add('nv-on'); mountPage(); hats(); snow.sync(); banner();
        const p = document.querySelector('.page.active'); if (p) hang(p.id.replace(/^page-/, ''));
        setTimeout(fromHash, 1200); setTimeout(party, 2500); setTimeout(() => syncServer(true), 4000);
    }
    function stop() { started = false; srv = null; srvNext = 0; root.classList.remove('nv-on'); snow.sync(); ['nv-aviso', 'nv-luces', 'nv-pop', 'nav-navidad'].concat(Object.keys(ESF).map((i) => 'nv-' + i)).forEach((i) => { const e = $(i); if (e) e.remove(); }); document.querySelectorAll('.nv-hat').forEach((e) => e.remove()); const p = $('page-navidad'); if (p) { const on = p.classList.contains('active'); p.remove(); if (on && me() && window.showPage) window.showPage('dashboard'); } }
    function beat() {
        const want = active() && !!me();
        if (want && !started) start(); else if (!want && started) stop();
        if (!started) return;
        tickClocks();
        if (day !== today()) { const first = !day; day = today(); if (!first) { banner(); if ($('page-navidad').classList.contains('active')) { shown = null; renderPage(); } party(); } }
    }
    function init() {
        wrap(); document.addEventListener('click', clicks); addEventListener('hashchange', fromHash);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeParty(); });
        // si se encontró una esfera o se apagó la nieve en la pestaña de PapusWhats
        addEventListener('storage', (e) => { if (e.key !== KEY || !started) return; snow.sync(); if (srv) syncServer(true); banner(); if ($('page-navidad').classList.contains('active')) renderPage(); });
        document.addEventListener('visibilitychange', () => { if (!document.hidden && started) { snow.sync(); party(); } });
        beat(); setInterval(beat, 1000); setInterval(() => started && snow.sync(), 5000);
    }
    window.NavidadPapu = { found, headline, today, active };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true }); else init();
})();
