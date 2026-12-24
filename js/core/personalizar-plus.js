/* PapusBank · Personalización del reto 3 (js/core/personalizar-plus.js)
   Pestañas nuevas en el Estudio (Personalizar):
     Inicio  → ordenar, ocultar y fijar los bloques del inicio + 4 accesos rápidos
     Menú    → ordenar y ocultar secciones del menú
     Extras  → tamaño de letra, efecto al enviar/recibir, sonidos, tema de día y de noche
     Estilos → guardar hasta 5 estilos, compartir con un código y sincronizar con la cuenta
   Y en la pestaña Tarjeta: tu foto en la tarjeta y el nombre que quieras grabado.
   Se guarda en este dispositivo y en tu cuenta (/v4/me/prefs). */
(function () {
    'use strict';
    const KEY = 'pb_prefs_plus';
    const H = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const toast = (m, c) => { if (typeof showToast === 'function') showToast(m, c); };
    const me = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || null;
    const E = (id) => document.getElementById(id);
    const root = document.documentElement;
    const reduced = () => (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) || (window.PBStudio && window.PBStudio.get().motion === 'off');

    // ── Bloques del inicio y accesos ──
    const BLOCKS = [
        ['hero', 'Tarjeta y resumen', '.dash-hero'],
        ['atajos', 'Accesos rápidos', '#pbz-atajos'],
        ['vence', 'Préstamos por vencer', '#pbz-due'],
        ['acciones', 'Botones de siempre', '.quick-actions'],
        ['columnas', 'Movimientos y rango', '.dash-cols']
    ];
    const SUBS = [
        ['stats', 'Números del resumen', '.quick-stats-grid'],
        ['movs', 'Transacciones recientes', '.dash-tx-card'],
        ['rango', 'Rango actual', '.dash-rank'],
        ['flujo', 'Entrada y salida', '#dash-flow'],
        ['seguridad', 'Seguridad de la cuenta', '.dash-sec']
    ];
    const SHORTCUTS = [
        ['transfer', 'fa-paper-plane', 'Enviar'], ['qr', 'fa-qrcode', 'Cobrar QR'], ['nick', 'fa-at', '@nick'], ['alcancia', 'fa-piggy-bank', 'Alcancía'],
        ['metas', 'fa-bullseye', 'Metas'], ['pedir', 'fa-hand-holding-dollar', 'Pedir PPC'], ['dividir', 'fa-people-group', 'Dividir'],
        ['history', 'fa-clock-rotate-left', 'Historial'], ['mes', 'fa-calendar-days', 'Tu mes'], ['vault', 'fa-vault', 'Bóveda'],
        ['loans', 'fa-building-columns', 'Préstamo'], ['market', 'fa-shop', 'Tienda']
    ];
    const FX = [['none', 'Nada'], ['coins', 'Monedas'], ['confetti', 'Confeti'], ['bolt', 'Rayo']];
    const SOUNDS = [['none', 'Silencio'], ['caja', 'Caja registradora'], ['moneda', 'Moneda'], ['campana', 'Campana'], ['laser', 'Láser']];
    const FONTS = [['s', 'Chica'], ['m', 'Normal'], ['l', 'Grande']];
    const DEF = {
        order: BLOCKS.map((b) => b[0]), hidden: [], pinned: '', shortcuts: ['transfer', 'qr', 'nick', 'metas'],
        menuOrder: [], menuHidden: [], font: 'm', fxSend: 'coins', fxRecv: 'confetti', sndSend: 'moneda', sndRecv: 'caja', vol: 70,
        auto: false, dayTheme: 'ice', nightTheme: 'cyber', saved: [], cardName: ''
    };
    const safe = (s) => { try { return JSON.parse(s) || {}; } catch (e) { return {}; } };
    const ids = (list) => list.map((x) => x[0]);
    function clean(raw) {
        const r = raw && typeof raw === 'object' ? raw : {};
        const pick = (v, list, d) => (list.includes(v) ? v : d);
        const arr = (v, allowed, max) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && (!allowed || allowed.includes(x))))].slice(0, max || 60) : []);
        const themes = (typeof THEMES !== 'undefined' ? THEMES : []).map((t) => t.key);
        const order = arr(r.order, ids(BLOCKS));
        ids(BLOCKS).forEach((b) => { if (!order.includes(b)) order.push(b); });
        const sc = arr(r.shortcuts, ids(SHORTCUTS), 4);
        return {
            order, hidden: arr(r.hidden, ids(BLOCKS).concat(ids(SUBS))), pinned: pick(r.pinned, ids(BLOCKS), ''),
            shortcuts: sc.length ? sc : DEF.shortcuts.slice(),
            menuOrder: arr(r.menuOrder, null, 80).filter((x) => /^nav-[a-z0-9-]{1,30}$/.test(x)),
            menuHidden: arr(r.menuHidden, null, 80).filter((x) => /^nav-[a-z0-9-]{1,30}$/.test(x) && x !== 'nav-dashboard' && x !== 'nav-themes'),
            font: pick(r.font, ids(FONTS), 'm'), fxSend: pick(r.fxSend, ids(FX), DEF.fxSend), fxRecv: pick(r.fxRecv, ids(FX), DEF.fxRecv),
            sndSend: pick(r.sndSend, ids(SOUNDS), DEF.sndSend), sndRecv: pick(r.sndRecv, ids(SOUNDS), DEF.sndRecv),
            vol: Number.isFinite(+r.vol) ? Math.max(0, Math.min(100, Math.round(+r.vol))) : DEF.vol,
            auto: r.auto === true, dayTheme: themes.length ? pick(r.dayTheme, themes, themes.includes('ice') ? 'ice' : themes[0]) : DEF.dayTheme,
            nightTheme: themes.length ? pick(r.nightTheme, themes, 'cyber') : DEF.nightTheme,
            saved: (Array.isArray(r.saved) ? r.saved : []).filter((s) => s && typeof s.name === 'string' && s.style && typeof s.style === 'object').slice(0, 5)
                .map((s) => ({ name: s.name.slice(0, 24), style: s.style })),
            cardName: typeof r.cardName === 'string' ? r.cardName.replace(/[<>]/g, '').slice(0, 22) : ''
        };
    }
    let X = clean(Object.assign({}, DEF, safe(localStorage.getItem(KEY))));
    let at = +localStorage.getItem(KEY + '_at') || 0;
    function persist(sync) {
        at = Date.now();
        try { localStorage.setItem(KEY, JSON.stringify(X)); localStorage.setItem(KEY + '_at', String(at)); } catch (e) {}
        if (sync !== false) schedulePush();
        if (window.PBStudio && window.PBStudio.emit) window.PBStudio.emit(sync === false ? 'cuenta' : 'estudio');
    }

    // ── Aplicar ──
    function applyFont() { root.dataset.pbFont = X.font; }
    function applyHome() {
        const page = document.querySelector('#page-dashboard .page-inner');
        if (!page) return;
        renderShortcuts(page);
        const order = X.pinned ? [X.pinned].concat(X.order.filter((b) => b !== X.pinned)) : X.order;
        let anchor = page.querySelector('#dash-birthday-banner');
        order.forEach((k) => {
            const def = BLOCKS.find((b) => b[0] === k);
            const el = def && page.querySelector(def[2]);
            if (!el) return;
            if (anchor) anchor.insertAdjacentElement('afterend', el); else page.prepend(el);
            anchor = el;
            el.classList.toggle('pbz-hide', X.hidden.includes(k));
            el.classList.toggle('pbz-pinned', X.pinned === k);
        });
        SUBS.forEach(([k, , sel]) => { const el = page.querySelector(sel); if (el) el.classList.toggle('pbz-hide', X.hidden.includes(k)); });
    }
    function renderShortcuts(page) {
        let box = page.querySelector('#pbz-atajos');
        if (!box) {
            box = document.createElement('div');
            box.id = 'pbz-atajos';
            box.className = 'pbz-atajos';
            const hero = page.querySelector('.dash-hero');
            if (hero) hero.insertAdjacentElement('afterend', box); else page.prepend(box);
            box.addEventListener('click', (e) => { const b = e.target.closest('[data-sc]'); if (b) runShortcut(b.dataset.sc); });
        }
        box.innerHTML = X.shortcuts.map((k) => { const s = SHORTCUTS.find((x) => x[0] === k); return s ? '<button type="button" class="pbz-sc" data-sc="' + s[0] + '"><i class="fa-solid ' + s[1] + '"></i><span>' + s[2] + '</span></button>' : ''; }).join('');
    }
    function runShortcut(k) {
        const go = (p) => { if (typeof showPage === 'function') showPage(p); };
        const tab = (page, t, api) => { go(page); setTimeout(() => { const o = window[api]; if (o && o.openTab) o.openTab(t); }, 120); };
        if (k === 'qr') { if (window.PapuPlus && window.PapuPlus.openChargeModal) window.PapuPlus.openChargeModal(); else go('transfer'); }
        else if (k === 'nick') tab('pbz', 'nick', 'PapuClub');
        else if (k === 'metas') tab('pbz', 'metas', 'PapuClub');
        else if (k === 'mes') tab('pbz', 'mes', 'PapuClub');
        else if (k === 'alcancia') tab('pbx', 'roundup', 'MiBancoPlus');
        else if (k === 'pedir') tab('pbx', 'requests', 'MiBancoPlus');
        else if (k === 'dividir') tab('pbx', 'split', 'MiBancoPlus');
        else go(k);
    }
    function menuLinks() { return [...document.querySelectorAll('.sidebar-nav > a.sidebar-link[id^="nav-"]')]; }
    function applyMenu() {
        const nav = document.querySelector('.sidebar-nav');
        if (!nav) return;
        const links = menuLinks();
        if (X.menuOrder.length) {
            const byId = new Map(links.map((a) => [a.id, a]));
            const first = links[0];
            let anchor = null;
            X.menuOrder.forEach((id) => {
                const a = byId.get(id);
                if (!a) return;
                if (anchor) anchor.insertAdjacentElement('afterend', a); else if (first) first.insertAdjacentElement('beforebegin', a);
                anchor = a;
            });
        }
        links.forEach((a) => a.classList.toggle('pbz-hide', X.menuHidden.includes(a.id)));
    }
    function dayNow() { const h = new Date().getHours(); return h >= 7 && h < 19; }
    let lastAuto = null;
    function applyAuto(force) {
        if (!X.auto || typeof applyTheme !== 'function') return;
        const want = dayNow() ? X.dayTheme : X.nightTheme;
        if (!force && want === lastAuto) return;
        lastAuto = want;
        if (localStorage.getItem('papubank_theme') !== want || force) applyTheme(want);
    }
    function applyCard() {
        const photo = cardPhoto;
        document.querySelectorAll('.bank-card, .ps-cc').forEach((el) => {
            if (photo) { el.style.setProperty('--pbz-card-photo', 'url("' + photo.replace(/["\\]/g, '') + '")'); el.classList.add('pbz-has-photo'); }
            else { el.style.removeProperty('--pbz-card-photo'); el.classList.remove('pbz-has-photo'); }
        });
        const holder = E('bank-card-holder');
        if (holder && X.cardName) holder.textContent = X.cardName.toUpperCase();
        else if (holder && me() && holder.textContent !== String(me()).toUpperCase()) holder.textContent = String(me()).toUpperCase();
    }
    function applyAll() { applyFont(); applyHome(); applyMenu(); applyAuto(); applyCard(); }

    // ── Efectos y sonidos ──
    let ctx = null;
    function tone(f, t, d, type, g) {
        try {
            ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
            if (ctx.state === 'suspended') ctx.resume();
            const o = ctx.createOscillator(), gn = ctx.createGain(), at0 = ctx.currentTime + t;
            o.type = type; o.frequency.value = f;
            gn.gain.setValueAtTime(0.0001, at0);
            gn.gain.exponentialRampToValueAtTime(Math.max(0.0002, g * (X.vol / 100)), at0 + 0.01);
            gn.gain.exponentialRampToValueAtTime(0.0001, at0 + d);
            o.connect(gn); gn.connect(ctx.destination); o.start(at0); o.stop(at0 + d + 0.02);
        } catch (e) {}
    }
    function playSound(id) {
        if (!id || id === 'none' || X.vol <= 0) return;
        if (id === 'caja') { tone(1568, 0, 0.08, 'square', 0.03); tone(2093, 0.08, 0.25, 'triangle', 0.05); tone(2637, 0.12, 0.35, 'sine', 0.04); }
        else if (id === 'moneda') { tone(988, 0, 0.07, 'square', 0.03); tone(1319, 0.07, 0.3, 'square', 0.03); }
        else if (id === 'campana') { tone(1047, 0, 0.6, 'sine', 0.06); tone(2093, 0, 0.3, 'sine', 0.015); }
        else if (id === 'laser') { for (let i = 0; i < 6; i++) tone(1800 - i * 220, i * 0.03, 0.05, 'sawtooth', 0.02); }
    }
    function playFx(id, emoji) {
        if (!id || id === 'none' || reduced()) { if (emoji) popEmoji(emoji, true); return; }
        if (id === 'confetti' && typeof window.confetti === 'function') {
            window.confetti({ particleCount: 90, spread: 75, origin: { y: 0.7 }, disableForReducedMotion: true });
        } else if (id === 'bolt') {
            const f = document.createElement('div');
            f.className = 'pbz-bolt';
            f.innerHTML = '<span>⚡</span>';
            document.body.appendChild(f);
            setTimeout(() => f.remove(), 900);
        } else {
            const host = document.createElement('div');
            host.className = 'pbz-rain';
            host.setAttribute('aria-hidden', 'true');
            for (let i = 0; i < 18; i++) {
                const s = document.createElement('span');
                s.textContent = i % 3 ? '🪙' : '💰';
                s.style.left = Math.round(Math.random() * 96) + '%';
                s.style.animationDelay = (Math.random() * 0.5).toFixed(2) + 's';
                s.style.fontSize = (18 + Math.random() * 18).toFixed(0) + 'px';
                host.appendChild(s);
            }
            document.body.appendChild(host);
            setTimeout(() => host.remove(), 2200);
        }
        if (emoji) popEmoji(emoji);
    }
    function popEmoji(emoji, still) {
        const el = document.createElement('div');
        el.className = 'pbz-pop' + (still ? ' still' : '');
        el.setAttribute('role', 'img');
        el.setAttribute('aria-label', 'Emoji ' + emoji);
        el.textContent = emoji;
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 1600);
    }
    /** kind: 'send' (enviaste) o 'recv' (te llegó). */
    function celebrate(kind, emoji) {
        playSound(kind === 'recv' ? X.sndRecv : X.sndSend);
        playFx(kind === 'recv' ? X.fxRecv : X.fxSend, emoji);
    }

    // ── Tarjeta con foto (en la cuenta; copia local) ──
    let cardPhoto = localStorage.getItem('pb_card_photo') || '';
    async function loadCardPhoto() {
        try {
            const r = await apiFetch('GET', '/v4/me/card-image');
            const d = r && typeof r.data_url === 'string' && /^data:image\/(jpeg|webp);base64,/.test(r.data_url) ? r.data_url : '';
            cardPhoto = d;
            try { if (d) localStorage.setItem('pb_card_photo', d); else localStorage.removeItem('pb_card_photo'); } catch (e) {}
            applyCard();
        } catch (e) { /* sin ruta: se queda la copia local */ }
    }
    function shrinkPhoto(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                const W = 640, Hh = 400, c = document.createElement('canvas');
                c.width = W; c.height = Hh;
                const g = c.getContext('2d');
                const scale = Math.max(W / img.width, Hh / img.height);
                const w = img.width * scale, h = img.height * scale;
                g.drawImage(img, (W - w) / 2, (Hh - h) / 2, w, h);
                let q = 0.82, out = c.toDataURL('image/jpeg', q);
                while (out.length > 290000 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
                resolve(out);
            };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No pude abrir la foto')); };
            img.src = url;
        });
    }

    // ── Sincronizar con la cuenta ──
    let pushT = null, synced = null;
    function snapshot() {
        return { style: window.PBStudio ? window.PBStudio.get() : {}, theme: localStorage.getItem('papubank_theme') || '', plus: X };
    }
    function schedulePush() {
        clearTimeout(pushT);
        pushT = setTimeout(async () => {
            if (!me() || typeof apiFetch !== 'function') return;
            try { await apiFetch('PUT', '/v4/me/prefs', { prefs: Object.assign(snapshot(), { at }) }); synced = true; }
            catch (e) { synced = e && e.status === 404 ? false : synced; }
        }, 1500);
    }
    function applySnapshot(snap) {
        if (!snap || typeof snap !== 'object') return;
        if (snap.theme && typeof applyTheme === 'function' && (typeof THEMES === 'undefined' || THEMES.some((t) => t.key === snap.theme))) applyTheme(snap.theme);
        if (snap.style && window.PBStudio) window.PBStudio.set(snap.style);
        if (snap.plus) { const keepSaved = X.saved; X = clean(snap.plus); if (!snap.plus.saved) X.saved = keepSaved; }
        applyAll();
    }
    async function pull() {
        if (!me() || typeof apiFetch !== 'function') return;
        try {
            const r = await apiFetch('GET', '/v4/me/prefs');
            synced = true;
            const p = r && r.prefs && typeof r.prefs === 'object' ? r.prefs : null;
            const remoteAt = p ? +p.at || 0 : 0;
            if (p && remoteAt > at) { applySnapshot(p); at = remoteAt; persist(false); localStorage.setItem(KEY + '_at', String(remoteAt)); }
            else if (at > remoteAt) schedulePush();
        } catch (e) { synced = e && e.status === 404 ? false : null; }
    }

    // ── Pestañas del Estudio ──
    const seg = (name, opts, val) => '<div class="ps-seg" data-pbz-pref="' + name + '">' + opts.map(([k, l]) => '<button data-v="' + k + '" class="' + (String(val) === String(k) ? 'on' : '') + '">' + l + '</button>').join('') + '</div>';
    const TABS = [['inicio', 'fa-house', 'Inicio'], ['menu', 'fa-bars', 'Menú'], ['extras', 'fa-bolt', 'Extras'], ['estilos', 'fa-floppy-disk', 'Estilos']];
    function panel(tab) {
        if (tab === 'inicio') {
            const order = X.order;
            return '<div class="ps-card"><h3><i class="fa-solid fa-house"></i> Tu inicio</h3><p class="ps-hint">Sube, baja, oculta o fija arriba cada bloque.</p>' +
                order.map((k, i) => { const b = BLOCKS.find((x) => x[0] === k); return '<div class="pbz-li"><span>' + b[1] + (X.pinned === k ? ' <b class="pbz-pin">📌 fijado</b>' : '') + '</span><span class="pbz-li-b">' +
                    '<button class="ps-ghost" data-home-up="' + k + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Subir"><i class="fa-solid fa-arrow-up"></i></button>' +
                    '<button class="ps-ghost" data-home-down="' + k + '"' + (i === order.length - 1 ? ' disabled' : '') + ' aria-label="Bajar"><i class="fa-solid fa-arrow-down"></i></button>' +
                    '<button class="ps-ghost" data-home-pin="' + k + '" aria-label="Fijar arriba"><i class="fa-solid fa-thumbtack"></i></button>' +
                    '<label class="pbz-tog"><input type="checkbox" data-home-show="' + k + '"' + (X.hidden.includes(k) ? '' : ' checked') + '> Ver</label></span></div>'; }).join('') +
                '<h3 style="margin-top:16px"><i class="fa-solid fa-eye"></i> Partes de los bloques</h3>' +
                SUBS.map(([k, n]) => '<label class="pbz-li"><span>' + n + '</span><span class="pbz-tog"><input type="checkbox" data-home-show="' + k + '"' + (X.hidden.includes(k) ? '' : ' checked') + '> Ver</span></label>').join('') + '</div>' +
                '<div class="ps-card"><h3><i class="fa-solid fa-bolt"></i> Accesos rápidos</h3><p class="ps-hint">Elige 4. Salen en tu inicio, debajo de la tarjeta.</p><div class="pbz-sc-grid">' +
                SHORTCUTS.map(([k, ic, n]) => '<button class="pbz-sc-opt' + (X.shortcuts.includes(k) ? ' on' : '') + '" data-sc-pick="' + k + '"><i class="fa-solid ' + ic + '"></i><span>' + n + '</span>' + (X.shortcuts.includes(k) ? '<b>' + (X.shortcuts.indexOf(k) + 1) + '</b>' : '') + '</button>').join('') + '</div></div>';
        }
        if (tab === 'menu') {
            const links = menuLinks();
            return '<div class="ps-card"><h3><i class="fa-solid fa-bars"></i> Tu menú</h3><p class="ps-hint">Ordena y oculta secciones. Inicio y Personalizar siempre se quedan.</p>' +
                links.map((a, i) => { const lock = a.id === 'nav-dashboard' || a.id === 'nav-themes'; const label = (a.querySelector('span') || a).textContent.trim();
                    return '<div class="pbz-li' + (X.menuHidden.includes(a.id) ? ' off' : '') + '"><span>' + H(label) + '</span><span class="pbz-li-b">' +
                        '<button class="ps-ghost" data-menu-up="' + a.id + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Subir"><i class="fa-solid fa-arrow-up"></i></button>' +
                        '<button class="ps-ghost" data-menu-down="' + a.id + '"' + (i === links.length - 1 ? ' disabled' : '') + ' aria-label="Bajar"><i class="fa-solid fa-arrow-down"></i></button>' +
                        (lock ? '<span class="pbz-tog">Siempre</span>' : '<label class="pbz-tog"><input type="checkbox" data-menu-show="' + a.id + '"' + (X.menuHidden.includes(a.id) ? '' : ' checked') + '> Ver</label>') + '</span></div>'; }).join('') +
                '<button class="ps-ghost" id="pbz-menu-reset"><i class="fa-solid fa-rotate-left"></i> Menú de siempre</button></div>';
        }
        if (tab === 'extras') {
            const themes = typeof THEMES !== 'undefined' ? THEMES : [];
            const opt = (sel) => themes.map((t) => '<option value="' + H(t.key) + '"' + (t.key === sel ? ' selected' : '') + '>' + H(t.label) + '</option>').join('');
            return '<div class="ps-card"><h3><i class="fa-solid fa-text-height"></i> Tamaño de letra</h3><div class="ps-row"><span>Letra</span>' + seg('font', FONTS, X.font) + '</div></div>' +
                '<div class="ps-card"><h3><i class="fa-solid fa-wand-sparkles"></i> Efecto al enviar y recibir</h3>' +
                '<div class="ps-row"><span>Al enviar</span>' + seg('fxSend', FX, X.fxSend) + '</div><div class="ps-row"><span>Al recibir</span>' + seg('fxRecv', FX, X.fxRecv) + '</div>' +
                '<button class="ps-ghost" id="pbz-fx-try"><i class="fa-solid fa-play"></i> Probar</button></div>' +
                '<div class="ps-card"><h3><i class="fa-solid fa-volume-high"></i> Sonidos del banco</h3>' +
                '<div class="ps-row"><span>Al enviar</span><select class="form-control pbz-sel" data-pbz-sel="sndSend">' + SOUNDS.map(([k, n]) => '<option value="' + k + '"' + (k === X.sndSend ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></div>' +
                '<div class="ps-row"><span>Aviso de PPC</span><select class="form-control pbz-sel" data-pbz-sel="sndRecv">' + SOUNDS.map(([k, n]) => '<option value="' + k + '"' + (k === X.sndRecv ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></div>' +
                '<div class="ps-row"><span>Volumen</span><input type="range" min="0" max="100" value="' + X.vol + '" id="pbz-vol"><b>' + X.vol + '%</b></div></div>' +
                '<div class="ps-card"><h3><i class="fa-solid fa-circle-half-stroke"></i> Tema de día y de noche</h3><p class="ps-hint">Cambia solo: el de día de 7 a. m. a 7 p. m.</p>' +
                '<label class="pbz-li"><span>Cambiar solo con la hora</span><span class="pbz-tog"><input type="checkbox" id="pbz-auto"' + (X.auto ? ' checked' : '') + '> Activo</span></label>' +
                '<div class="ps-row"><span>☀️ De día</span><select class="form-control pbz-sel" data-pbz-sel="dayTheme">' + opt(X.dayTheme) + '</select></div>' +
                '<div class="ps-row"><span>🌙 De noche</span><select class="form-control pbz-sel" data-pbz-sel="nightTheme">' + opt(X.nightTheme) + '</select></div></div>';
        }
        if (tab === 'estilos') {
            return '<div class="ps-card"><h3><i class="fa-solid fa-floppy-disk"></i> Estilos guardados</h3><p class="ps-hint">Guarda hasta 5 combinaciones de tema, colores, fondo y tarjeta.</p>' +
                (X.saved.length ? X.saved.map((s, i) => '<div class="pbz-li"><span>' + H(s.name) + '</span><span class="pbz-li-b"><button class="ps-ghost" data-st-use="' + i + '">Usar</button><button class="ps-ghost" data-st-share="' + i + '"><i class="fa-solid fa-share-nodes"></i> Código</button><button class="ps-ghost" data-st-del="' + i + '" aria-label="Borrar"><i class="fa-solid fa-trash"></i></button></span></div>').join('') : '<p class="ps-hint">Todavía no guardaste ninguno.</p>') +
                '<div class="ps-btns"><input class="form-control" id="pbz-st-name" maxlength="24" placeholder="Nombre del estilo"><button class="ps-main" id="pbz-st-save"' + (X.saved.length >= 5 ? ' disabled' : '') + '><i class="fa-solid fa-plus"></i> Guardar el actual</button></div></div>' +
                '<div class="ps-card"><h3><i class="fa-solid fa-ticket"></i> Usar el estilo de un amigo</h3><div class="ps-btns"><input class="form-control" id="pbz-st-code" maxlength="8" placeholder="Código de 8 letras" style="text-transform:uppercase"><button class="ps-main" id="pbz-st-get">Aplicar</button></div></div>' +
                '<div class="ps-card"><h3><i class="fa-solid fa-cloud"></i> Tu cuenta</h3><p class="ps-hint">' + (synced === true ? '✅ Tu estilo está guardado en tu cuenta y te sigue en todos tus dispositivos.' : synced === false ? 'Se guarda en este dispositivo. Guardarlo en la cuenta se activa pronto.' : 'Tu estilo se guarda en tu cuenta cuando inicias sesión.') + '</p><button class="ps-ghost" id="pbz-sync">Sincronizar ahora</button></div>';
        }
        return '';
    }
    function extra(tab) {
        if (tab !== 'tarjeta') return '';
        return '<div class="ps-card"><h3><i class="fa-solid fa-camera"></i> Tu foto y tu nombre</h3><p class="ps-hint">Pon una foto de fondo en tu tarjeta y graba el nombre que quieras.</p>' +
            '<div class="ps-btns"><input type="file" id="pbz-card-file" accept="image/*" hidden><button class="ps-main" id="pbz-card-up"><i class="fa-solid fa-upload"></i> Subir foto</button>' +
            (cardPhoto ? '<button class="ps-ghost" id="pbz-card-del"><i class="fa-solid fa-xmark"></i> Quitar foto</button>' : '') + '</div>' +
            '<div class="ps-row"><span>Nombre grabado</span><input class="form-control" id="pbz-card-name" maxlength="22" value="' + H(X.cardName) + '" placeholder="' + H(String(me() || 'Tu nick').toUpperCase()) + '"></div></div>';
    }
    function move(list, k, d) { const i = list.indexOf(k), j = i + d; if (i < 0 || j < 0 || j >= list.length) return list; const c = list.slice(); [c[i], c[j]] = [c[j], c[i]]; return c; }
    function wire(el, tab, refresh) {
        const done = (sync) => { persist(sync); applyAll(); refresh(); };
        if (tab === 'inicio') {
            el.querySelectorAll('[data-home-up]').forEach((b) => b.onclick = () => { X.order = move(X.order, b.dataset.homeUp, -1); if (X.pinned === b.dataset.homeUp) X.pinned = ''; done(); });
            el.querySelectorAll('[data-home-down]').forEach((b) => b.onclick = () => { X.order = move(X.order, b.dataset.homeDown, 1); if (X.pinned === b.dataset.homeDown) X.pinned = ''; done(); });
            el.querySelectorAll('[data-home-pin]').forEach((b) => b.onclick = () => { const k = b.dataset.homePin; X.pinned = X.pinned === k ? '' : k; if (X.pinned) X.order = [k].concat(X.order.filter((x) => x !== k)); done(); });
            el.querySelectorAll('[data-home-show]').forEach((c) => c.onchange = () => { const k = c.dataset.homeShow; X.hidden = c.checked ? X.hidden.filter((x) => x !== k) : X.hidden.concat(k); done(); });
            el.querySelectorAll('[data-sc-pick]').forEach((b) => b.onclick = () => {
                const k = b.dataset.scPick;
                if (X.shortcuts.includes(k)) { if (X.shortcuts.length > 1) X.shortcuts = X.shortcuts.filter((x) => x !== k); }
                else X.shortcuts = X.shortcuts.length >= 4 ? X.shortcuts.slice(1).concat(k) : X.shortcuts.concat(k);
                done();
            });
        }
        if (tab === 'menu') {
            const ensureOrder = () => { if (!X.menuOrder.length) X.menuOrder = menuLinks().map((a) => a.id); };
            el.querySelectorAll('[data-menu-up]').forEach((b) => b.onclick = () => { ensureOrder(); X.menuOrder = move(X.menuOrder, b.dataset.menuUp, -1); done(); });
            el.querySelectorAll('[data-menu-down]').forEach((b) => b.onclick = () => { ensureOrder(); X.menuOrder = move(X.menuOrder, b.dataset.menuDown, 1); done(); });
            el.querySelectorAll('[data-menu-show]').forEach((c) => c.onchange = () => { const k = c.dataset.menuShow; X.menuHidden = c.checked ? X.menuHidden.filter((x) => x !== k) : X.menuHidden.concat(k); done(); });
            const r = E('pbz-menu-reset'); if (r) r.onclick = () => { X.menuOrder = []; X.menuHidden = []; persist(); toast('Menú de siempre. Recarga para ver el orden original.', 'var(--secondary)'); applyMenu(); refresh(); };
        }
        if (tab === 'extras') {
            el.querySelectorAll('[data-pbz-pref] button').forEach((b) => b.onclick = () => { X[b.parentElement.dataset.pbzPref] = b.dataset.v; done(); if (b.parentElement.dataset.pbzPref !== 'font') playFx(b.dataset.v); });
            el.querySelectorAll('[data-pbz-sel]').forEach((s) => s.onchange = () => { X[s.dataset.pbzSel] = s.value; if (s.dataset.pbzSel.startsWith('snd')) playSound(s.value); if (s.dataset.pbzSel.endsWith('Theme')) applyAuto(true); done(); });
            const v = E('pbz-vol'); if (v) { v.oninput = () => { X.vol = +v.value; v.nextElementSibling.textContent = v.value + '%'; }; v.onchange = () => { persist(); playSound(X.sndRecv); }; }
            const a = E('pbz-auto'); if (a) a.onchange = () => { X.auto = a.checked; lastAuto = null; persist(); applyAuto(true); refresh(); };
            const t = E('pbz-fx-try'); if (t) t.onclick = () => celebrate('recv', '🎉');
        }
        if (tab === 'estilos') {
            const sv = E('pbz-st-save'); if (sv) sv.onclick = () => {
                const name = (E('pbz-st-name').value || '').trim() || 'Estilo ' + (X.saved.length + 1);
                const snap = snapshot();
                X.saved = X.saved.concat({ name, style: { style: snap.style, theme: snap.theme, cardName: X.cardName } }).slice(0, 5);
                done(); toast('Estilo guardado ✅', 'var(--secondary)');
            };
            el.querySelectorAll('[data-st-use]').forEach((b) => b.onclick = () => { const s = X.saved[+b.dataset.stUse]; if (!s) return; applySnapshot({ style: s.style.style, theme: s.style.theme }); if (typeof s.style.cardName === 'string') X.cardName = s.style.cardName.slice(0, 22); done(); toast('Estilo aplicado 🎨', 'var(--secondary)'); });
            el.querySelectorAll('[data-st-del]').forEach((b) => b.onclick = () => { X.saved = X.saved.filter((_, i) => i !== +b.dataset.stDel); done(); });
            el.querySelectorAll('[data-st-share]').forEach((b) => b.onclick = async () => {
                const s = X.saved[+b.dataset.stShare]; if (!s) return;
                try {
                    const r = await apiFetch('POST', '/v4/styles/share', { prefs: { style: s.style.style, theme: s.style.theme } });
                    const code = r && r.code ? String(r.code) : '';
                    if (!code) throw new Error('No llegó el código');
                    try { await navigator.clipboard.writeText(code); } catch (e) {}
                    if (typeof showConfirm === 'function') showConfirm('Tu código', 'Comparte este código: <b style="font-size:20px;letter-spacing:3px">' + H(code) + '</b><br>Ya lo copié para ti.', 'Listo');
                    else toast('Código: ' + code, 'var(--secondary)');
                } catch (e) { toast(e && e.status === 404 ? 'Compartir estilos se está activando en el servidor.' : (e.message || 'No pude crear el código'), 'var(--danger)'); }
            });
            const g = E('pbz-st-get'); if (g) g.onclick = async () => {
                const code = (E('pbz-st-code').value || '').trim().toUpperCase();
                if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) return toast('El código tiene 8 letras y números', 'var(--danger)');
                try {
                    const r = await apiFetch('GET', '/v4/styles/' + code);
                    if (!r || !r.prefs) throw new Error('No existe ese código');
                    applySnapshot({ style: r.prefs.style, theme: r.prefs.theme }); persist(); refresh();
                    toast('Estilo de ' + H(r.created_by || 'un amigo') + ' aplicado 🎨', 'var(--secondary)');
                } catch (e) { toast(e && e.status === 404 ? 'Ese código no existe' : (e.message || 'Falló'), 'var(--danger)'); }
            };
            const sy = E('pbz-sync'); if (sy) sy.onclick = async () => { await pull(); schedulePush(); setTimeout(refresh, 1800); };
        }
        if (tab === 'tarjeta') {
            const up = E('pbz-card-up'), f = E('pbz-card-file');
            if (up && f) { up.onclick = () => f.click(); f.onchange = async () => {
                const file = f.files && f.files[0]; f.value = ''; if (!file) return;
                try {
                    const data = await shrinkPhoto(file);
                    cardPhoto = data;
                    try { localStorage.setItem('pb_card_photo', data); } catch (e) {}
                    applyCard(); refresh();
                    try { await apiFetch('PUT', '/v4/me/card-image', { data_url: data }); toast('Foto puesta en tu tarjeta 💳', 'var(--secondary)'); }
                    catch (e) { toast(e && e.status === 404 ? 'Foto guardada en este dispositivo (la cuenta se activa pronto)' : (e.message || 'No pude guardarla en la cuenta'), 'var(--gold)'); }
                } catch (e) { toast(e.message || 'No pude usar esa foto', 'var(--danger)'); }
            }; }
            const del = E('pbz-card-del'); if (del) del.onclick = async () => { cardPhoto = ''; try { localStorage.removeItem('pb_card_photo'); } catch (e) {} applyCard(); refresh(); try { await apiFetch('DELETE', '/v4/me/card-image'); } catch (e) {} };
            const nm = E('pbz-card-name'); if (nm) { nm.oninput = () => { X.cardName = nm.value.replace(/[<>]/g, '').slice(0, 22); applyCard(); }; nm.onchange = () => persist(); }
            applyCard();
        }
    }

    window.PBStudioPlus = { snapshot: () => snapshot(), restore: (snap) => { applySnapshot(snap); persist(); }, has: (t) => TABS.some((x) => x[0] === t), tabs: () => TABS, panel, extra, wire, celebrate, clean, applyAll, playSound };

    // ── Arranque ──
    function wrapAfter(name, after) {
        const orig = window[name];
        if (typeof orig !== 'function' || orig.__pbzs) return;
        const w = function () { const out = orig.apply(this, arguments); try { if (out && out.then) out.then(after, () => {}); else after(); } catch (e) {} return out; };
        w.__pbzs = true;
        window[name] = w;
    }
    function start() {
        applyFont();
        wrapAfter('loadDashboard', () => { applyHome(); applyCard(); });
        wrapAfter('applyTheme', () => schedulePush());
        const prevShow = window.showPage;
        if (typeof prevShow === 'function' && !prevShow.__pbzs) {
            const w = function (id) { const out = prevShow.apply(this, arguments); try { if (id === 'dashboard') { applyHome(); applyCard(); } } catch (e) {} return out; };
            w.__pbzs = true;
            window.showPage = w;
        }
        const t = setInterval(() => {
            if (!me()) return;
            clearInterval(t);
            applyAll();
            pull();
            loadCardPhoto();
            setTimeout(applyMenu, 1500); // otros módulos añaden enlaces al menú al arrancar
        }, 700);
        setInterval(() => applyAuto(), 60000);
        // Cambios del Estudio (tema, colores) también van a la cuenta.
        window.addEventListener('storage', (e) => { if (e.key === 'pb_prefs') schedulePush(); });
        document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#page-themes')) schedulePush(); }, true);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
