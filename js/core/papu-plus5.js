/* ═══════════════════════════════════════════════════════════════════════
   PapuPlus 5 — ideas 11-20 acordadas con Grok (23-dic-2026)
   Página nueva «Centro Papu» (page-pb5) con pestañas: Novedades, Estado,
   Accesibilidad y Atajos. Además, en toda la app:
     11 · entrar no falla si dos equipos entran con el mismo nick a la vez (reintento)
     12 · aviso y página de estado cuando el servidor o el túnel están caídos
     14 · recorrido guiado para los nuevos del clan
     15 · letra más grande y alto contraste
     16 · saldo e historial guardados para verlos con el servidor caído
     17 · novedades dentro de la app
     18 · buscador de toda la app con Ctrl K (o el botón 🔍)
     19 · atajos en el ícono de la app del celular (?go=pagina)
   (13 avisos del visor y 20 pruebas automáticas viven en ia-chat/ y scripts/.)
   Nada de esto necesita rutas nuevas del servidor.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    const H = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const me = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || null;
    const toast = (msg, color) => { if (typeof showToast === 'function') showToast(msg, color); };
    const OK = 'var(--secondary)', BAD = 'var(--danger)';
    const TZ = 'America/Bogota';
    const lower = (s) => String(s || '').toLowerCase();
    const local = {
        get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
        set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
        del(k) { try { localStorage.removeItem(k); } catch (e) {} }
    };
    const apiBase = () => (typeof API_BASE !== 'undefined' ? API_BASE : 'https://papusbank.serveousercontent.com/api');
    const fmtWhen = (t) => new Date(t).toLocaleString('es-CO', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const isTransient = (e) => !!e && !e.canceled && (e.status === 0 || (e.status >= 500 && e.status < 600 && e.status !== 501));

    // ═══════════════ 16 · saldo e historial guardados ═══════════════
    const OFF_KEY = 'pb5_offline_v1';
    const MAX_TX = 100;
    function offRead() {
        const v = local.get(OFF_KEY, null);
        const nick = me();
        if (!v || !nick || lower(v.nick) !== lower(nick)) return null;
        if (Date.now() - (v.ts || 0) > 30 * 86400000) return null;
        return v;
    }
    function offSave(patch) {
        const nick = me();
        if (!nick) return;
        const cur = offRead() || { nick, tx: {} };
        const next = Object.assign({}, cur, patch, { nick, ts: Date.now() });
        try {
            const json = JSON.stringify(next);
            if (json.length < 250000) localStorage.setItem(OFF_KEY, json);
        } catch (e) {}
    }
    function trimTx(data) {
        if (Array.isArray(data)) return data.slice(0, MAX_TX);
        if (data && Array.isArray(data.transactions)) return Object.assign({}, data, { transactions: data.transactions.slice(0, MAX_TX) });
        return data;
    }
    const txFirstPage = (path) => /^\/transactions\?/.test(path) && /[?&]offset=0(\D|$)/.test(path);
    const bankPath = (path) => { const n = me(); return !!n && (path === '/bank/' + n || path === '/bank/' + encodeURIComponent(n)); };
    let showingCopy = 0; // momento de la copia que se está mostrando (0 = datos frescos)

    function installOfflineCache() {
        const orig = window.apiFetch;
        if (typeof orig !== 'function' || orig.__pb5) return;
        const wrapped = async function (method, path, body) {
            try {
                const out = await orig.apply(this, arguments);
                if (method === 'GET' && !body) {
                    if (txFirstPage(path)) { const c = offRead(); const tx = Object.assign({}, c && c.tx); tx[path] = trimTx(out); const keys = Object.keys(tx); if (keys.length > 4) delete tx[keys[0]]; offSave({ tx }); }
                    else if (bankPath(path)) offSave({ bank: out });
                }
                netOk();
                return out;
            } catch (e) {
                if (isTransient(e)) {
                    netDown(e.status);
                    if (method === 'GET' && !body) {
                        const c = offRead();
                        if (c) {
                            let hit = null;
                            if (txFirstPage(path)) hit = (c.tx && (c.tx[path] || c.tx[Object.keys(c.tx).pop()])) || null;
                            else if (bankPath(path)) hit = c.bank || null;
                            if (hit) { showingCopy = c.ts; renderNetBar(); return hit; }
                        }
                    }
                }
                throw e;
            }
        };
        wrapped.__pb5 = true;
        ['__pbx', '__pb4'].forEach((f) => { if (orig[f]) wrapped[f] = true; });
        window.apiFetch = wrapped;
    }

    // ═══════════════ 11 · entrar sin choque de dos equipos ═══════════════
    // Si dos equipos entran con el mismo nick en el mismo segundo, el servidor podía responder 500.
    // La web reintenta una vez, con una espera al azar, antes de mostrar el error.
    function installLoginRetry() {
        const orig = window.apiFetch;
        if (typeof orig !== 'function' || orig.__pb5login) return;
        const wrapped = async function (method, path, body) {
            const isLogin = method === 'POST' && (path === '/auth/login' || path === '/v4/auth/session');
            if (!isLogin) return orig.apply(this, arguments);
            try {
                return await orig.apply(this, arguments);
            } catch (e) {
                if (!(e && e.status >= 500 && e.status < 600)) throw e;
                await new Promise((r) => setTimeout(r, 700 + Math.floor(Math.random() * 900)));
                return orig.apply(this, arguments);
            }
        };
        wrapped.__pb5login = true;
        ['__pbx', '__pb4', '__pb5'].forEach((f) => { if (orig[f]) wrapped[f] = true; });
        window.apiFetch = wrapped;
    }

    // ═══════════════ 12 · estado del servidor ═══════════════
    const NET = { state: 'ok', since: Date.now(), status: 200, ms: 0 };
    const HIST_KEY = 'pb5_health_hist';
    function netOk() {
        if (NET.state !== 'ok') { const was = NET.state; NET.state = 'ok'; NET.since = Date.now(); showingCopy = 0; renderNetBar(); if (was !== 'ok') toast('✅ El servidor volvió', OK); }
    }
    function netDown(status) {
        const st = !navigator.onLine ? 'offline' : 'server';
        NET.status = status || 0;
        if (NET.state !== st) { NET.state = st; NET.since = Date.now(); renderNetBar(); scheduleCheck(8000); }
    }
    async function checkHealth() {
        const t0 = performance.now();
        let status = 0;
        if (navigator.onLine !== false) {
            const ctrl = new AbortController();
            const tm = setTimeout(() => ctrl.abort(), 8000);
            try { const r = await fetch(apiBase() + '/health', { cache: 'no-store', signal: ctrl.signal }); status = r.status; } catch (e) { status = 0; }
            // /health pudo fallar solo por CORS: se confirma con una ruta que la web ya usa.
            if (status === 0) { try { const r2 = await fetch(apiBase() + '/config/bank', { cache: 'no-store', signal: ctrl.signal }); status = r2.status; } catch (e) { status = 0; } }
            clearTimeout(tm);
        }
        NET.ms = Math.round(performance.now() - t0);
        const hist = local.get(HIST_KEY, []);
        hist.push({ t: Date.now(), s: status, ms: NET.ms });
        local.set(HIST_KEY, hist.slice(-30));
        if (status >= 200 && status < 500) netOk(); else netDown(status);
        return status;
    }
    let checkTimer = null;
    function scheduleCheck(ms) {
        clearTimeout(checkTimer);
        checkTimer = setTimeout(async () => {
            if (!document.hidden) await checkHealth();
            scheduleCheck(NET.state === 'ok' ? 60000 : 15000);
        }, ms);
    }
    function renderNetBar() {
        let bar = document.getElementById('pb5-net');
        if (NET.state === 'ok' && !showingCopy) { if (bar) bar.remove(); return; }
        if (NET.state === 'ok' && showingCopy) showingCopy = 0;
        if (NET.state === 'ok') { if (bar) bar.remove(); return; }
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'pb5-net';
            bar.className = 'pb5-net';
            bar.setAttribute('role', 'alert');
            document.body.appendChild(bar);
            bar.addEventListener('click', (e) => {
                const b = e.target.closest('[data-act]');
                if (!b) return;
                if (b.dataset.act === 'retry') { b.disabled = true; checkHealth().finally(() => { b.disabled = false; }); }
                if (b.dataset.act === 'status') openCenter('estado');
            });
        }
        const what = NET.state === 'offline' ? '📵 No tienes internet.' : '🔌 El servidor de PapusBank no responde (la PC o el túnel pueden estar apagados).';
        const copy = showingCopy ? ' Estás viendo tu saldo e historial guardados del <b>' + H(fmtWhen(showingCopy)) + '</b>.' : '';
        bar.innerHTML = '<span>' + what + copy + ' Enviar, comprar y jugar no funciona hasta que vuelva.</span>' +
            '<span class="pb5-net-btns"><button type="button" class="btn btn-secondary" data-act="retry">Reintentar</button><button type="button" class="btn btn-secondary" data-act="status">Ver estado</button></span>';
    }

    // ═══════════════ 15 · accesibilidad ═══════════════
    const A11Y_KEY = 'pb5_a11y';
    const A11Y_DEFAULT = { size: 'normal', contrast: false, motion: false };
    function a11y() { return Object.assign({}, A11Y_DEFAULT, local.get(A11Y_KEY, {})); }
    function applyA11y() {
        const v = a11y();
        const root = document.documentElement;
        root.classList.toggle('pb5-big', v.size === 'grande');
        root.classList.toggle('pb5-huge', v.size === 'enorme');
        root.classList.toggle('pb5-contrast', !!v.contrast);
        root.classList.toggle('pb5-still', !!v.motion);
    }
    function setA11y(patch) { local.set(A11Y_KEY, Object.assign(a11y(), patch)); applyA11y(); }

    // ═══════════════ 17 · novedades ═══════════════
    const NEWS = [
        { v: 5, d: '2026-12-23', t: 'Ideas con Grok', items: ['🔎 Buscador de toda la app con Ctrl K', '🧭 Recorrido guiado para los nuevos', '🔠 Letra grande y alto contraste', '📶 Saldo e historial guardados si el servidor se cae', '🚦 Página de estado del servidor y el túnel', '📲 Atajos en el ícono de la app', '🔑 Entrar ya no falla si entras desde dos equipos a la vez'] },
        { v: 4, d: '2026-12-23', t: 'Papu Max', items: ['🧧 Sobres y lluvia de PPC', '🎁 Regalos con fecha', '↩️ Deshacer envío en 10 s', '🏁 Retos de ahorro y ahorro automático', '🐜 Gastos hormiga, mes contra mes y puntaje', '🎯 Misiones diarias y duelos de ahorro', '🧊 Congelar tu cuenta y frase anti estafa'] },
        { v: 3.5, d: '2026-12-23', t: 'PapuBot 3.0', items: ['🤖 PapuBot con 7 opciones nuevas'] },
        { v: 3, d: '2026-12-22', t: 'Papu Club', items: ['@ Pagos con @nick', '🎯 Metas', '🔍 Historial con buscador', '🔐 Verificación en dos pasos', '🎨 Personalización'] },
        { v: 2, d: '2026-12-21', t: 'Mi Banco+', items: ['🙏 Pedir y dividir', '📅 Pagos programados', '🐷 Alcancía y presupuesto', '🧾 Extracto y comprobantes', '🔒 PIN y límite'] },
        { v: 1, d: '2026-12-20', t: 'Primeras mejoras', items: ['📈 Gráfica', '📷 QR de cobro', '⭐ Favoritos y repetir', '🙈 Modo privado'] }
    ];
    const NEWS_SEEN = 'pb5_news_seen';
    const newsUnseen = () => Number(local.get(NEWS_SEEN, 0)) < NEWS[0].v;
    function markNewsSeen() { local.set(NEWS_SEEN, NEWS[0].v); updateBadge(); }
    function updateBadge() {
        const b = document.getElementById('pb5-badge');
        if (b) b.hidden = !newsUnseen();
    }

    // ═══════════════ 18 · buscador Ctrl K ═══════════════
    const EXTRA_ACTIONS = [
        { label: 'Novedades', icon: 'fa-wand-magic-sparkles', run: () => openCenter('novedades'), words: 'nuevo cambios update' },
        { label: 'Estado del servidor', icon: 'fa-signal', run: () => openCenter('estado'), words: 'caido tunel servidor conexion' },
        { label: 'Letra grande y contraste', icon: 'fa-universal-access', run: () => openCenter('acceso'), words: 'accesibilidad tamaño ver' },
        { label: 'Atajos', icon: 'fa-keyboard', run: () => openCenter('atajos'), words: 'teclado icono celular' },
        { label: 'Ver el recorrido guiado', icon: 'fa-route', run: () => startTour(true), words: 'ayuda tutorial guia nuevo' }
    ];
    function navEntries() {
        const out = [];
        const seen = new Set();
        document.querySelectorAll('#sidebar a.sidebar-link[id^="nav-"], a.sidebar-link[id^="nav-"]').forEach((a) => {
            const id = a.id.slice(4);
            if (!id || seen.has(id) || a.closest('[hidden]')) return;
            if (a.offsetParent === null && getComputedStyle(a).display === 'none') return;
            seen.add(id);
            const label = (a.textContent || '').replace(/\s+/g, ' ').trim();
            const icon = (a.querySelector('i') && a.querySelector('i').className.match(/fa-[a-z0-9-]+/g) || []).filter((c) => c !== 'fa-solid' && c !== 'fa-regular').pop() || 'fa-circle';
            if (label) out.push({ label, icon, run: () => { if (typeof showPage === 'function') showPage(id); }, words: id });
        });
        return out;
    }
    const norm = (s) => lower(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    function searchItems(q) {
        const all = navEntries().concat(EXTRA_ACTIONS);
        const n = norm(q).trim();
        if (!n) return all.slice(0, 12);
        const scored = [];
        for (const it of all) {
            const hay = norm(it.label + ' ' + (it.words || ''));
            const lab = norm(it.label);
            let s = -1;
            if (lab.startsWith(n)) s = 0;
            else if (lab.split(' ').some((w) => w.startsWith(n))) s = 1;
            else if (hay.includes(n)) s = 2;
            else if (fuzzy(lab, n)) s = 3;
            if (s >= 0) scored.push([s, it]);
        }
        return scored.sort((a, b) => a[0] - b[0]).map((x) => x[1]).slice(0, 12);
    }
    function fuzzy(text, q) { let i = 0; for (const c of text) if (c === q[i]) i++; return i === q.length && q.length >= 3; }
    function openPalette() {
        if (!me()) return;
        let ov = document.getElementById('pb5-k');
        if (ov) { ov.querySelector('input').focus(); return; }
        ov = document.createElement('div');
        ov.id = 'pb5-k';
        ov.className = 'pb5-overlay';
        ov.innerHTML = '<div class="glass-card pb5-k" role="dialog" aria-modal="true" aria-label="Buscar en PapusBank">' +
            '<label class="pb5-k-in"><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="Buscar páginas y acciones…" aria-label="Buscar" autocomplete="off"></label>' +
            '<div class="pb5-k-list" role="listbox"></div><p class="pb5-k-foot">↑ ↓ para moverte · Enter para abrir · Esc para cerrar</p></div>';
        document.body.appendChild(ov);
        const input = ov.querySelector('input');
        const list = ov.querySelector('.pb5-k-list');
        let items = [];
        let sel = 0;
        const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); };
        const draw = () => {
            items = searchItems(input.value);
            sel = Math.min(sel, Math.max(0, items.length - 1));
            list.innerHTML = items.length ? items.map((it, i) => '<button type="button" role="option" class="pb5-k-item' + (i === sel ? ' on' : '') + '" aria-selected="' + (i === sel) + '" data-i="' + i + '"><i class="fa-solid ' + H(it.icon) + '"></i><span>' + H(it.label) + '</span></button>').join('') : '<p class="pb5-k-empty">No encontré nada con «' + H(input.value) + '»</p>';
            const on = list.querySelector('.on');
            if (on) on.scrollIntoView({ block: 'nearest' });
        };
        const go = (i) => { const it = items[i]; if (!it) return; close(); try { it.run(); } catch (e) { console.warn('[pb5]', e); } };
        function onKey(e) {
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); draw(); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
            else if (e.key === 'Enter' && document.activeElement === input) { e.preventDefault(); go(sel); }
        }
        document.addEventListener('keydown', onKey, true);
        input.addEventListener('input', () => { sel = 0; draw(); });
        list.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) go(Number(b.dataset.i)); });
        ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
        draw();
        input.focus();
    }
    function installPaletteKeys() {
        document.addEventListener('keydown', (e) => {
            const k = lower(e.key);
            if ((e.ctrlKey || e.metaKey) && k === 'k') { e.preventDefault(); openPalette(); }
            else if (k === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                const t = e.target;
                if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
                e.preventDefault();
                openPalette();
            }
        });
        const right = document.querySelector('#top-header .header-right');
        if (right && !document.getElementById('pb5-k-btn')) {
            const b = document.createElement('button');
            b.type = 'button';
            b.id = 'pb5-k-btn';
            b.className = 'btn-icon';
            b.title = 'Buscar (Ctrl K)';
            b.setAttribute('aria-label', 'Buscar en la app');
            b.innerHTML = '<i class="fa-solid fa-magnifying-glass" style="font-size:17px;color:var(--text-main);"></i>';
            b.addEventListener('click', openPalette);
            right.insertBefore(b, right.firstChild);
        }
    }

    // ═══════════════ 14 · recorrido guiado ═══════════════
    const TOUR = [
        { sel: null, t: '👋 ¡Bienvenido al clan!', x: 'Te muestro lo básico de PapusBank en 7 pasos. Puedes saltarlo y verlo cuando quieras desde el buscador 🔍.' },
        { sel: '#header-user-balance', t: '💰 Tu saldo', x: 'Aquí ves cuántos PPC tienes. Se actualiza solo.' },
        { sel: '#nav-transfer', t: '📤 Enviar PPC', x: 'Para mandarle PPC a otro papu. Siempre revisa el nick antes de enviar: tienes 10 segundos para deshacer.' },
        { sel: '#nav-history', t: '🧾 Historial', x: 'Todo lo que entra y sale de tu cuenta, con buscador y comprobantes.' },
        { sel: '#nav-market', t: '🛍️ Tienda', x: 'Rangos, aros y cosas del clan para comprar con tus PPC.' },
        { sel: '#nav-mensajes', t: '💬 Mensajes', x: 'Habla con los del clan. Para chatear en serio está PapusWhats.' },
        { sel: '#nav-papubot', t: '🤖 PapuBot', x: 'Pregúntale lo que quieras sobre el banco: él te explica.' },
        { sel: '#pb5-k-btn', t: '🔍 Buscar todo', x: 'Toca aquí (o Ctrl K en el PC) para ir a cualquier parte de la app.' },
        { sel: '#nav-pb5', t: '✨ Centro Papu', x: 'Novedades, estado del servidor, letra más grande y atajos. ¡Listo, a disfrutar!' }
    ];
    const tourKey = () => 'pb5_tour_' + lower(me());
    function visible(el) {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
    }
    function startTour(manual) {
        if (!me() || document.getElementById('pb5-tour')) return;
        if (!manual && local.get(tourKey(), false)) return;
        local.set(tourKey(), true);
        let i = 0;
        const ov = document.createElement('div');
        ov.id = 'pb5-tour';
        ov.className = 'pb5-tour';
        ov.innerHTML = '<div class="pb5-tour-hole" aria-hidden="true"></div><div class="glass-card pb5-tour-card" role="dialog" aria-modal="true" aria-live="polite"></div>';
        document.body.appendChild(ov);
        const hole = ov.querySelector('.pb5-tour-hole');
        const card = ov.querySelector('.pb5-tour-card');
        const close = () => { ov.remove(); window.removeEventListener('resize', draw); document.removeEventListener('keydown', onKey, true); };
        function draw() {
            const s = TOUR[i];
            const el = s.sel ? document.querySelector(s.sel) : null;
            if (el && !visible(el)) el.scrollIntoView({ block: 'center' });
            const show = el && visible(el);
            if (show) {
                const r = el.getBoundingClientRect();
                Object.assign(hole.style, { display: 'block', left: (r.left - 6) + 'px', top: (r.top - 6) + 'px', width: (r.width + 12) + 'px', height: (r.height + 12) + 'px' });
                const below = r.bottom + 220 < innerHeight;
                Object.assign(card.style, { top: below ? (r.bottom + 14) + 'px' : 'auto', bottom: below ? 'auto' : (innerHeight - r.top + 14) + 'px', left: Math.max(12, Math.min(innerWidth - 332, r.left)) + 'px', transform: 'none' });
            } else {
                hole.style.display = 'none';
                Object.assign(card.style, { top: '50%', bottom: 'auto', left: '50%', transform: 'translate(-50%,-50%)' });
            }
            card.innerHTML = '<p class="pb5-tour-step">Paso ' + (i + 1) + ' de ' + TOUR.length + '</p><h3>' + H(s.t) + '</h3><p>' + H(s.x) + '</p>' +
                (s.sel && !show ? '<p class="pb5-tour-note">Lo encuentras en el menú ☰.</p>' : '') +
                '<div class="pb5-tour-btns"><button type="button" class="btn btn-secondary" data-t="skip">Saltar</button>' +
                (i > 0 ? '<button type="button" class="btn btn-secondary" data-t="back">Atrás</button>' : '') +
                '<button type="button" class="btn btn-primary" data-t="next">' + (i === TOUR.length - 1 ? '¡Listo!' : 'Siguiente') + '</button></div>';
            card.querySelector('[data-t="next"]').focus();
        }
        function onKey(e) {
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
            if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); i--; draw(); }
        }
        function next() { if (i >= TOUR.length - 1) { close(); toast('🎉 Ya conoces lo básico. Ctrl K o 🔍 para buscar cualquier cosa.', OK); } else { i++; draw(); } }
        card.addEventListener('click', (e) => {
            const b = e.target.closest('[data-t]');
            if (!b) return;
            if (b.dataset.t === 'skip') close();
            else if (b.dataset.t === 'back') { i = Math.max(0, i - 1); draw(); }
            else next();
        });
        window.addEventListener('resize', draw);
        document.addEventListener('keydown', onKey, true);
        draw();
    }
    /** Nuevo = cuenta creada hace menos de 30 días, o sin ningún movimiento. */
    async function maybeAutoTour() {
        if (local.get(tourKey(), false)) return;
        const u = (typeof currentUser !== 'undefined' && currentUser) || {};
        const created = new Date(u.created_at || u.createdAt || 0).getTime();
        let isNew = created > 0 && Date.now() - created < 30 * 86400000;
        if (!isNew && !created) {
            try {
                const d = await apiFetch('GET', '/transactions?limit=10&offset=0');
                const list = Array.isArray(d) ? d : (d && d.transactions) || [];
                isNew = list.length === 0;
            } catch (e) { return; }
        }
        if (isNew) setTimeout(() => startTour(false), 1200);
        else local.set(tourKey(), true);
    }

    // ═══════════════ 19 · atajos del ícono (?go=) ═══════════════
    const GO_OK = new Set(['dashboard', 'transfer', 'history', 'mensajes', 'papubot', 'market', 'pb5', 'pbw', 'perfil']);
    function handleGo() {
        let go = null;
        try { go = new URLSearchParams(location.search).get('go'); } catch (e) {}
        if (!go || !GO_OK.has(go)) return;
        try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
        if (typeof showPage === 'function') showPage(go);
    }

    // ═══════════════ página «Centro Papu» ═══════════════
    const TABS = [
        ['novedades', 'fa-wand-magic-sparkles', 'Novedades'],
        ['estado', 'fa-signal', 'Estado'],
        ['acceso', 'fa-universal-access', 'Letra y contraste'],
        ['atajos', 'fa-keyboard', 'Atajos']
    ];
    let currentTab = 'novedades';
    function mountPage() {
        if (document.getElementById('page-pb5')) return;
        const after = document.getElementById('page-pbw') || document.getElementById('page-history');
        if (!after) return;
        const sec = document.createElement('section');
        sec.className = 'page';
        sec.id = 'page-pb5';
        sec.innerHTML = '<div class="page-inner"><h2 class="section-title"><i class="fa-solid fa-star"></i> Centro Papu</h2>' +
            '<div class="pbx-tabs pb5-tabs" role="tablist">' + TABS.map(([id, ic, label]) =>
                '<button type="button" role="tab" class="pbx-tab" data-tab="' + id + '" aria-selected="false"><i class="fa-solid ' + ic + '"></i> ' + label + '</button>').join('') +
            '</div><div id="pb5-body" class="pbx-body"></div></div>';
        after.insertAdjacentElement('afterend', sec);
        sec.querySelector('.pb5-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) openTab(b.dataset.tab); });
        const navAfter = document.getElementById('nav-pbw') || document.getElementById('nav-history');
        if (navAfter && !document.getElementById('nav-pb5')) {
            const a = document.createElement('a');
            a.href = '#';
            a.className = 'sidebar-link';
            a.id = 'nav-pb5';
            a.innerHTML = '<i class="fa-solid fa-star"></i><span>Centro Papu</span><span class="pb4-badge" id="pb5-badge" hidden>Nuevo</span>';
            a.addEventListener('click', (e) => { e.preventDefault(); if (typeof showPage === 'function') showPage('pb5'); });
            navAfter.insertAdjacentElement('afterend', a);
        }
        updateBadge();
    }
    function openCenter(tab) {
        if (tab) currentTab = tab;
        if (typeof showPage === 'function') showPage('pb5');
    }
    function openTab(id) {
        if (!TABS.some((t) => t[0] === id)) id = 'novedades';
        currentTab = id;
        document.querySelectorAll('#page-pb5 .pbx-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
        const body = document.getElementById('pb5-body');
        if (!body) return;
        if (id === 'novedades') { body.innerHTML = renderNews(); markNewsSeen(); }
        else if (id === 'estado') renderStatus(body);
        else if (id === 'acceso') renderA11y(body);
        else body.innerHTML = renderShortcuts();
    }
    function renderNews() {
        return NEWS.map((n, i) => '<div class="glass-card pb5-news' + (i === 0 ? ' pb5-news-new' : '') + '"><div class="pb5-news-head"><b>' + H(n.t) + '</b><small>' + H(new Date(n.d + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })) + '</small></div>' +
            '<ul>' + n.items.map((x) => '<li>' + H(x) + '</li>').join('') + '</ul></div>').join('') +
            '<div class="glass-card"><button type="button" class="btn btn-secondary" id="pb5-tour-again"><i class="fa-solid fa-route"></i> Ver el recorrido guiado</button></div>';
    }
    async function renderStatus(body) {
        const row = (name, st, extra) => '<div class="pb4-row"><span class="pb4-grow"><b>' + H(name) + '</b><br><small style="color:var(--text-muted)">' + extra + '</small></span><span class="pb5-dot pb5-' + st + '">' + (st === 'ok' ? 'Funciona' : st === 'warn' ? 'Lento' : st === 'wait' ? 'Revisando…' : 'Caído') + '</span></div>';
        body.innerHTML = '<div class="glass-card">' + row('Servidor de PapusBank', 'wait', 'Revisando…') + '</div>';
        const status = await checkHealth();
        if (currentTab !== 'estado' || !document.getElementById('pb5-body')) return;
        const ok = status >= 200 && status < 500;
        const st = !ok ? 'bad' : NET.ms > 3000 ? 'warn' : 'ok';
        const why = navigator.onLine === false ? 'Tu celular o PC no tiene internet.'
            : ok ? 'Respondió en ' + NET.ms + ' ms.'
                : status === 0 ? 'No contesta nadie: la PC del servidor o el túnel están apagados.'
                    : 'El túnel contesta, pero el servidor no (error ' + status + ').';
        const hist = local.get(HIST_KEY, []).slice(-20);
        const bars = hist.map((h) => '<span class="' + (h.s >= 200 && h.s < 500 ? (h.ms > 3000 ? 'warn' : 'ok') : 'bad') + '" title="' + H(fmtWhen(h.t)) + '"></span>').join('');
        body.innerHTML = '<div class="glass-card">' +
            row('Esta web (GitHub Pages)', 'ok', 'Si ves esto, la web carga bien.') +
            row('Servidor de PapusBank', st, H(why)) +
            '<p class="pb4-sub">Últimos chequeos de este equipo</p><div class="pb5-bars">' + (bars || '<small>Todavía no hay</small>') + '</div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button type="button" class="btn btn-primary" id="pb5-recheck">Revisar otra vez</button>' +
            '<a class="btn btn-secondary" href="estado/" target="_blank" rel="noopener">Abrir la página de estado</a></div>' +
            '<p style="margin-top:10px;font-size:12px;color:var(--text-muted)">La página de estado abre aunque el banco no cargue. Guárdala para revisar si es tu internet o el servidor.</p></div>';
    }
    function renderA11y(body) {
        const v = a11y();
        const opt = (id, label) => '<button type="button" class="pbx-tab" data-size="' + id + '" aria-pressed="' + (v.size === id) + '"' + (v.size === id ? ' aria-selected="true"' : '') + '>' + label + '</button>';
        body.innerHTML = '<div class="glass-card"><p class="pb4-sub" style="margin-top:0">Tamaño de la letra</p><div class="pbx-tabs" style="flex-wrap:wrap">' +
            opt('normal', 'Normal') + opt('grande', 'Grande') + opt('enorme', 'Muy grande') + '</div>' +
            '<label class="pb4-row pb4-sw"><span class="pb4-grow"><b>Alto contraste</b><br><small>Textos blancos, bordes marcados y botones más visibles</small></span><input type="checkbox" id="pb5-contrast"' + (v.contrast ? ' checked' : '') + '></label>' +
            '<label class="pb4-row pb4-sw"><span class="pb4-grow"><b>Menos animaciones</b><br><small>Quita movimientos y efectos que distraen</small></span><input type="checkbox" id="pb5-still"' + (v.motion ? ' checked' : '') + '></label>' +
            '<p style="margin-top:8px;font-size:12px;color:var(--text-muted)">Se guarda en este equipo.</p></div>';
        body.querySelectorAll('[data-size]').forEach((b) => b.addEventListener('click', () => { setA11y({ size: b.dataset.size }); renderA11y(body); }));
        body.querySelector('#pb5-contrast').addEventListener('change', (e) => setA11y({ contrast: e.target.checked }));
        body.querySelector('#pb5-still').addEventListener('change', (e) => setA11y({ motion: e.target.checked }));
    }
    function renderShortcuts() {
        const k = (x) => '<kbd class="pb5-kbd">' + H(x) + '</kbd>';
        return '<div class="glass-card"><p class="pb4-sub" style="margin-top:0">En el PC</p>' +
            '<div class="pb4-row"><span>' + k('Ctrl') + ' + ' + k('K') + ' o ' + k('/') + '</span><span>Buscar cualquier página</span></div>' +
            '<div class="pb4-row"><span>' + k('↑') + ' ' + k('↓') + ' ' + k('Enter') + '</span><span>Moverte y abrir en el buscador</span></div>' +
            '<div class="pb4-row"><span>' + k('Esc') + '</span><span>Cerrar</span></div></div>' +
            '<div class="glass-card"><p class="pb4-sub" style="margin-top:0">En el celular</p>' +
            '<p style="font-size:13px;line-height:1.6">Si instalaste PapusBank como app (menú ⋮ → <b>Instalar app</b> o <b>Agregar a pantalla de inicio</b>), deja presionado el ícono y salen atajos a <b>Enviar PPC</b>, <b>Historial</b>, <b>Mensajes</b> y <b>PapuBot</b>.</p>' +
            '<p style="font-size:12px;color:var(--text-muted)">Si ya la tenías instalada, los atajos aparecen cuando el celular actualice la app (puede tardar un día). Quitarla y volverla a instalar lo hace al tiro.</p></div>';
    }

    // ═══════════════ arranque ═══════════════
    function wrapGlobal(name, after) {
        const orig = window[name];
        if (typeof orig !== 'function' || orig.__pb5) return;
        const wrapped = function () {
            const out = orig.apply(this, arguments);
            const args = arguments;
            try {
                if (out && typeof out.then === 'function') out.then(() => after.apply(null, args), () => {});
                else after.apply(null, args);
            } catch (e) { console.warn('[CentroPapu]', name, e); }
            return out;
        };
        wrapped.__pb5 = true;
        window[name] = wrapped;
    }
    function onPage(id) {
        if (!me()) return;
        mountPage();
        if (id === 'pb5') {
            document.getElementById('page-pb5')?.classList.add('active');
            const t = document.getElementById('page-header-title');
            if (t) t.innerHTML = '<i class="fa-solid fa-star"></i> Centro Papu';
            document.getElementById('nav-pb5')?.classList.add('active');
            openTab(currentTab);
        }
    }
    function install() {
        applyA11y();
        installOfflineCache();
        installLoginRetry();
        wrapGlobal('showPage', onPage);
        wrapGlobal('doLogout', () => { local.del(OFF_KEY); showingCopy = 0; renderNetBar(); });
        document.addEventListener('click', (e) => {
            if (e.target.closest('#pb5-tour-again')) startTour(true);
            if (e.target.closest('#pb5-recheck')) { const b = document.getElementById('pb5-body'); if (b) renderStatus(b); }
        });
        window.addEventListener('online', () => checkHealth());
        window.addEventListener('offline', () => netDown(0));
        document.addEventListener('visibilitychange', () => { if (!document.hidden) checkHealth(); });
        scheduleCheck(20000);
        const t = setInterval(() => {
            if (!me()) return;
            clearInterval(t);
            mountPage();
            installPaletteKeys();
            setTimeout(handleGo, 1800);
            maybeAutoTour();
        }, 700);
    }

    window.CentroPapu = { openPalette, startTour, openCenter, searchItems, checkHealth, a11y, setA11y, NEWS, _net: NET };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
    else install();
})();
