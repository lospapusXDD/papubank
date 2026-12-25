/* PapusBank · Herramientas del Estudio (js/core/personalizar-herramientas.js)
   Parte de Grok en la remodelación del Estudio:
     · Looks listos (Cyber, Aurora, Sakura, Oro, Noche) arriba de Aspecto
     · Barra en la cabecera: Antes / Después, Deshacer último cambio y Restaurar todo
   Se conecta con js/core/personalizar.js mediante window.PBStudioTools, pb-studio-change,
   window.PBStudio.snapshot() y window.PBStudio.restore(). */
(function () {
    'use strict';

    const LOOKS = [
        { k: 'cyber', n: 'Cyber', theme: 'cyber', card: 'cyber', fx: 'rain', fxAmount: 2, radius: 'soft', font: 'orbitron', dim: 78, glass: 10, c: ['#00d4ff', '#00ffaa'] },
        { k: 'aurora', n: 'Aurora', theme: 'abyss', card: 'aurora', fx: 'stars', fxAmount: 2, radius: 'round', font: 'inter', dim: 70, glass: 14, c: ['#00d4ff', '#00ffff'] },
        { k: 'sakura', n: 'Sakura', theme: 'sakura', card: 'sakura', fx: 'sakura', fxAmount: 2, radius: 'round', font: 'inter', dim: 72, glass: 12, c: ['#ff69b4', '#ffb7d5'] },
        { k: 'oro', n: 'Oro', theme: 'gold', card: 'gold', fx: 'fireflies', fxAmount: 1, radius: 'soft', font: 'orbitron', dim: 80, glass: 10, c: ['#fbbf24', '#f59e0b'] },
        { k: 'noche', n: 'Noche', theme: 'dark', card: 'obsidian', fx: 'stars', fxAmount: 3, radius: 'sharp', font: 'mono', dim: 86, glass: 6, c: ['#6b7280', '#9ca3af'] }
    ];

    const BKEY = 'pb_perso_grok_antes_v2';
    const toast = (m, c) => { if (typeof showToast === 'function') showToast(m, c || 'var(--secondary)'); };
    const ls = {
        get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
        set: (k, v) => { try { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
    };
    const clone = (o) => { try { return JSON.parse(JSON.stringify(o)); } catch (e) { return null; } };

    function injectCss() {
        if (document.getElementById('pgk-css')) return;
        const st = document.createElement('style');
        st.id = 'pgk-css';
        st.textContent = [
            '.pgk{position:relative;overflow:hidden;border-color:color-mix(in srgb,var(--primary) 28%,var(--dark-border))}',
            '.pgk-top{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px}',
            '.pgk-top h3{margin-bottom:0}.pgk-sub{font-size:12px;color:var(--text-muted)}',
            '.pgk-looks{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}',
            '.pgk-look{position:relative;display:flex;flex-direction:column;gap:7px;padding:6px 6px 9px;border-radius:14px;cursor:pointer;border:1px solid var(--dark-border);background:rgba(255,255,255,.03);color:var(--text-main);transition:transform .2s,border-color .2s,box-shadow .2s}',
            '.pgk-look:hover{transform:translateY(-3px);border-color:var(--a)}',
            '.pgk-look:focus-visible,.pgk-btn:focus-visible,.pgk-cmp button:focus-visible{outline:2px solid var(--primary);outline-offset:2px}',
            '.pgk-look.on{border-color:var(--a);box-shadow:0 0 0 2px var(--a),0 10px 26px -12px var(--a)}',
            '.pgk-art{position:relative;display:block;height:54px;border-radius:10px;overflow:hidden;background:radial-gradient(circle at 80% 20%,color-mix(in srgb,var(--b) 70%,transparent),transparent 55%),linear-gradient(135deg,color-mix(in srgb,var(--a) 55%,#05070f),#05070f 75%)}',
            '.pgk-art i{position:absolute;left:10%;top:22%;width:46%;height:52%;border-radius:6px;background:linear-gradient(135deg,var(--a),var(--b));opacity:.9;box-shadow:0 0 12px color-mix(in srgb,var(--a) 60%,transparent)}',
            '.pgk-art b{position:absolute;right:9%;bottom:16%;width:26%;height:14%;border-radius:6px;background:var(--b)}',
            '.pgk-n{font-size:12px;font-weight:700;text-align:center;letter-spacing:.3px}',
            '.pgk-ok{position:absolute;top:10px;right:10px;width:20px;height:20px;border-radius:50%;display:grid;place-items:center;font-size:10px;color:#04101a;background:var(--a);box-shadow:0 0 10px var(--a)}',
            '.pgk-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
            '.pgk-cmp{display:inline-flex;padding:3px;gap:2px;border-radius:12px;background:rgba(0,0,0,.35);border:1px solid var(--dark-border)}',
            '.pgk-cmp button{border:none;background:none;color:var(--text-muted);font-weight:600;font-size:12px;padding:7px 11px;border-radius:9px;cursor:pointer;display:inline-flex;gap:5px;align-items:center}',
            '.pgk-cmp button.on{color:#001018;background:linear-gradient(135deg,var(--primary),var(--secondary))}',
            '.pgk-cmp button:disabled{opacity:.45;cursor:not-allowed}',
            '.pgk-btn{display:inline-flex;align-items:center;gap:6px;padding:8px 12px;border-radius:11px;font-size:12px;font-weight:600;cursor:pointer;border:1px solid var(--dark-border);background:rgba(255,255,255,.04);color:var(--text-main);transition:border-color .2s,background .2s}',
            '.pgk-btn:hover:not(:disabled){border-color:var(--primary);background:color-mix(in srgb,var(--primary) 10%,transparent)}',
            '.pgk-btn:disabled{opacity:.45;cursor:not-allowed}',
            '.pgk-danger{color:#ffb4b4;border-color:rgba(255,80,80,.35)}',
            '.pgk-danger:hover{border-color:#ff5c5c!important;background:rgba(255,80,80,.1)!important}',
            '.pgk-note{font-size:12px;color:var(--text-muted);margin:10px 0 0}.pgk-note b{color:var(--text-main)}',
            '.ps-live .pgk-badge{margin-left:auto;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.5px;color:#1a1200;background:#ffd23c;box-shadow:0 4px 14px -4px #ffd23c}',
            '.ps-live.pgk-viewing{outline:2px dashed #ffd23c;outline-offset:4px;border-radius:18px}',
            '@media (max-width:720px){.pgk-looks{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;padding:4px 36px 8px 2px;scroll-padding-right:36px;scrollbar-width:none}.pgk-looks::-webkit-scrollbar{display:none}.pgk-look{flex:0 0 94px;scroll-snap-align:start}}',
            '@media (max-width:560px){.pgk-bar{width:100%;gap:6px}.pgk-cmp{flex:1 1 100%}.pgk-cmp button{flex:1;justify-content:center}.pgk-btn{flex:1 1 calc(50% - 3px);justify-content:center;padding:9px 8px}}',
            '@media (prefers-reduced-motion:reduce){.pgk-look{transition:none}}',
            // El aviso salía arriba y tapaba la cabecera. En Personalizar va abajo, como el resto de la hoja de estilos ya pedía.
            'body:has(#page-themes.active) #toast-container{top:auto!important;justify-content:flex-end}',
            '@media (max-width:720px){body:has(#page-themes.active) #toast-container{top:25px!important;bottom:auto!important;justify-content:flex-start}}'
        ].join('');
        (document.head || document.documentElement).appendChild(st);
    }

    function takeSnap() {
        const base = (window.PBStudio && typeof window.PBStudio.snapshot === 'function')
            ? clone(window.PBStudio.snapshot())
            : { style: (window.PBStudio && window.PBStudio.get ? window.PBStudio.get() : {}), theme: ls.get('papubank_theme') || '' };
        if (base && typeof base === 'object') base.wall = ls.get('papubank_custom_wallpaper') || null;
        return base;
    }

    function applySnap(snap, persist) {
        if (!snap || typeof snap !== 'object') return false;
        const keep = persist ? null : {
            p: ls.get('pb_prefs'),
            t: ls.get('papubank_theme'),
            w: ls.get('papubank_custom_wallpaper'),
            pl: ls.get('pb_prefs_plus'),
            pa: ls.get('pb_prefs_plus_at')
        };
        if ('wall' in snap) ls.set('papubank_custom_wallpaper', snap.wall || null);
        if (window.PBStudio && typeof window.PBStudio.restore === 'function') {
            window.PBStudio.restore(snap);
        } else {
            if (snap.theme && typeof applyTheme === 'function') applyTheme(snap.theme);
            if (snap.style && window.PBStudio && window.PBStudio.set) window.PBStudio.set(snap.style);
        }
        if (!persist && keep) {
            ls.set('pb_prefs', keep.p);
            ls.set('papubank_theme', keep.t);
            ls.set('papubank_custom_wallpaper', keep.w);
            ls.set('pb_prefs_plus', keep.pl);
            ls.set('pb_prefs_plus_at', keep.pa);
        }
        return true;
    }

    let before = null;
    let viewingBefore = false;
    let held = null;

    function rememberBefore() {
        try {
            if (before) sessionStorage.setItem(BKEY, JSON.stringify(before));
            else sessionStorage.removeItem(BKEY);
        } catch (e) {}
    }
    try {
        const saved = JSON.parse(sessionStorage.getItem(BKEY) || 'null');
        if (saved && typeof saved === 'object' && saved.style) before = saved;
    } catch (e) {}

    window.addEventListener('pb-studio-change', (e) => {
        if (viewingBefore) return;
        const d = e && e.detail;
        if (!d || !d.antes) return;
        const prev = clone(d.antes);
        if (prev && !('wall' in prev)) prev.wall = ls.get('papubank_custom_wallpaper') || null;
        before = prev;
        rememberBefore();
    });

    function matchLook() {
        // Mientras se mira "Antes", la marca sigue lo que se está viendo, no el cambio guardado.
        const s = viewingBefore && before ? before : takeSnap();
        if (!s) return null;
        const p = s.style || {};
        const hit = LOOKS.find((l) =>
            (s.theme || 'cyber') === l.theme && !s.wall && !p.accent && !p.accent2 &&
            p.card === l.card && p.fx === l.fx && +p.fxAmount === l.fxAmount &&
            p.radius === l.radius && p.font === l.font && +p.dim === l.dim && +p.glass === l.glass
        );
        return hit ? hit.k : null;
    }

    function applyLook(k, refresh) {
        const l = LOOKS.find((x) => x.k === k);
        if (!l) return;
        if (viewingBefore) leaveBefore(false);
        const prev = takeSnap();
        const DEF = (window.PBStudio && window.PBStudio.DEF) || {};
        const nextStyle = Object.assign({}, DEF, prev && prev.style ? prev.style : {}, {
            accent: null, accent2: null, card: l.card, fx: l.fx, fxAmount: l.fxAmount,
            radius: l.radius, font: l.font, dim: l.dim, glass: l.glass
        });
        const nextSnap = Object.assign({}, prev || {}, { style: nextStyle, theme: l.theme, wall: null });
        before = prev;
        rememberBefore();
        applySnap(nextSnap, true);
        if (typeof refresh === 'function') refresh();
        toast('Look ' + l.n + ' aplicado', 'var(--primary)');
    }

    function showBefore(refresh) {
        if (!before || viewingBefore) return;
        held = takeSnap();
        viewingBefore = true;
        applySnap(before, false);
        if (typeof refresh === 'function') refresh();
    }

    function leaveBefore(shouldRefresh, refresh) {
        if (!viewingBefore) return;
        viewingBefore = false;
        if (held) applySnap(held, false);
        else if (window.PBStudio && window.PBStudio.applyAll) window.PBStudio.applyAll();
        held = null;
        if (shouldRefresh && typeof refresh === 'function') refresh();
    }

    function undo(refresh) {
        if (!before) return;
        const cur = viewingBefore && held ? held : takeSnap();
        viewingBefore = false;
        held = null;
        applySnap(before, true);
        before = cur;
        rememberBefore();
        if (typeof refresh === 'function') refresh();
        toast('Último cambio deshecho');
    }

    async function restoreAll(refresh) {
        if (viewingBefore) leaveBefore(false);
        let ok = true;
        const msg = 'Vuelven a como venían el tema, los colores, el fondo, el ambiente, la interfaz, la tarjeta, el inicio, el menú y los extras.<br><br>Tus <b>estilos guardados</b>, tu foto de la tarjeta y el modo de rendimiento se quedan.';
        if (typeof showConfirm === 'function') ok = await showConfirm('¿Restaurar todo?', msg, 'Sí, restaurar');
        else ok = window.confirm('¿Restaurar todo a los valores iniciales?');
        if (!ok) return;
        const prev = takeSnap();
        const DEF = (window.PBStudio && window.PBStudio.DEF) || {};
        const keepPlus = {};
        if (prev && prev.plus && typeof prev.plus === 'object') {
            if (prev.plus.saved) keepPlus.saved = prev.plus.saved;
            if (prev.plus.cardName) keepPlus.cardName = prev.plus.cardName;
        }
        before = prev;
        rememberBefore();
        applySnap({ style: Object.assign({}, DEF), theme: '', wall: null, plus: keepPlus }, true);
        if (typeof refresh === 'function') refresh();
        toast('Todo volvió a como venía');
    }

    function barra() {
        const dis = before ? '' : ' disabled';
        return '<div class="pgk-bar" id="pgk-bar">' +
            '<div class="pgk-cmp" role="group" aria-label="Comparar antes y después">' +
            '<button type="button" data-pgk="antes" class="' + (viewingBefore ? 'on' : '') + '"' + dis + ' aria-pressed="' + viewingBefore + '"><i class="fa-solid fa-clock-rotate-left"></i> Antes</button>' +
            '<button type="button" data-pgk="despues" class="' + (viewingBefore ? '' : 'on') + '"' + dis + ' aria-pressed="' + (!viewingBefore) + '">Después <i class="fa-solid fa-clock"></i></button></div>' +
            '<button type="button" class="pgk-btn" data-pgk="undo"' + dis + '><i class="fa-solid fa-rotate-left"></i> Deshacer</button>' +
            '<button type="button" class="pgk-btn pgk-danger" data-pgk="restore"><i class="fa-solid fa-arrows-rotate"></i> Restaurar</button>' +
            '</div>';
    }

    function presets() {
        const cur = matchLook();
        return '<section class="ps-card pgk" id="pgk" aria-label="Looks listos">' +
            '<div class="pgk-top"><h3><i class="fa-solid fa-wand-magic-sparkles"></i> Looks listos</h3><span class="pgk-sub">Un toque y queda todo combinado</span></div>' +
            '<div class="pgk-looks" role="list">' + LOOKS.map((l) =>
                '<button type="button" class="pgk-look' + (cur === l.k ? ' on' : '') + '" data-pgk-look="' + l.k + '" role="listitem" aria-pressed="' + (cur === l.k) + '" style="--a:' + l.c[0] + ';--b:' + l.c[1] + '">' +
                '<span class="pgk-art" aria-hidden="true"><i></i><b></b></span><span class="pgk-n">' + l.n + '</span>' +
                (cur === l.k ? '<span class="pgk-ok" aria-hidden="true"><i class="fa-solid fa-check"></i></span>' : '') +
                '</button>'
            ).join('') + '</div>' +
            '<p class="pgk-note">' + (before
                ? (viewingBefore ? 'Estás viendo cómo estaba <b>antes</b> del último cambio.' : 'Usa <b>Antes</b> y <b>Después</b> arriba para comparar tu último cambio.')
                : 'Al cambiar un ajuste, arriba podrás comparar <b>Antes</b> y <b>Después</b> o <b>Deshacer</b>.') + '</p>' +
            '</section>';
    }

    function updatePreviewBadge(el) {
        const live = el && el.querySelector('.ps-live');
        if (!live) return;
        let badge = live.querySelector('.pgk-badge');
        if (viewingBefore && before) {
            live.classList.add('pgk-viewing');
            if (!badge) {
                badge = document.createElement('span');
                badge.className = 'pgk-badge';
                const top = live.querySelector('.ps-live-top');
                if (top) top.insertBefore(badge, top.querySelector('.ps-dev') || null);
                else live.appendChild(badge);
            }
            badge.textContent = 'Antes';
        } else {
            live.classList.remove('pgk-viewing');
            if (badge) badge.remove();
        }
    }

    function wire(el, refresh) {
        injectCss();
        if (!el) return;
        el.querySelectorAll('[data-pgk-look]').forEach((b) => {
            b.onclick = () => applyLook(b.dataset.pgkLook, refresh);
        });
        const on = (k, fn) => {
            const b = el.querySelector('[data-pgk="' + k + '"]');
            if (b) b.onclick = fn;
        };
        on('antes', () => showBefore(refresh));
        on('despues', () => leaveBefore(true, refresh));
        on('undo', () => undo(refresh));
        on('restore', () => restoreAll(refresh));
        updatePreviewBadge(el);
        syncBeforeLabels(el);
    }

    // "Antes" se muestra sin guardar el tema anterior, así que la etiqueta de la vista previa
    // y la tarjeta de tema marcada seguían diciendo el tema de "Después". Se corrigen aquí.
    function syncBeforeLabels(el) {
        if (!el || !viewingBefore || !before) return;
        const key = before.theme || 'cyber';
        const themes = (typeof THEMES !== 'undefined' && Array.isArray(THEMES)) ? THEMES : [];
        const t = themes.find((x) => x.key === key);
        const label = t ? t.label : (key === 'cyber' ? 'Cyber default' : key);
        const meta = el.querySelector('.ps-live-meta span');
        if (meta) {
            const dots = Array.from(meta.querySelectorAll('.ps-dot'));
            meta.textContent = '';
            dots.forEach((d) => meta.appendChild(d));
            meta.appendChild(document.createTextNode(' ' + label));
        }
        el.querySelectorAll('.ps-theme').forEach((b) => b.classList.toggle('on', b.dataset.theme === key));
    }

    window.PBStudioTools = { barra, presets, wire, looks: LOOKS };
    if (window.PBStudio && typeof window.PBStudio.refresh === 'function') {
        try { window.PBStudio.refresh(); } catch (e) {}
    }
})();
