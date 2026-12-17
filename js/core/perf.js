/* PapusBank · Rendimiento: 4 modos (js/core/perf.js)
   Se carga en <head> (sin defer) para poner la clase antes del primer pintado.

   Personalizar → Interfaz → Rendimiento:
   - "Mega optimizado" → html.pb-lite : casi sin animación, sin desenfoque, sombras baratas.
   - "Intermedio"      → html.pb-mid  : vidrio (sin desenfoque en vivo en lo que se desplaza) + animaciones
                                        y transiciones, cuidando celulares de gama media (efectos en pausa
                                        con la pestaña oculta).
   - "Máximo"          → html.pb-rich : lo más rico (vidrio fuerte, fondos animados,
                                        entradas, hover/pulsar, partículas…).
   - "Modo RTX"        → html.pb-rich.pb-rtx : todo lo de Máximo + cielo animado en lienzo (auroras,
                                        partículas con brillo, parallax), lluvia mejorada y aparición al
                                        hacer scroll. Calidad adaptativa (js/core/rtx.js) para que vaya
                                        fluido también en PCs de gama media/baja. Solo si el usuario lo elige.

   Scroll fluido en todos los modos:
   - El fondo de pantalla va en una capa fija propia (#pb-bg) en vez de background-attachment:fixed,
     que obligaba a repintar toda la pantalla en cada paso del scroll.
   - html.pb-scrolling mientras se hace scroll (window.__pbScrolling) para pausar/aligerar efectos.
   - window.pbLoop: un solo requestAnimationFrame compartido para los efectos (lluvia, RTX…), que se
     detiene con la pestaña oculta o cuando nadie lo usa.

   Si el usuario no eligió (localStorage 'pb_perf' vacío) se escoge solo según el equipo:
   - "reducir movimiento", ahorro de datos, ≤ 4 núcleos o ≤ 2 GB → Mega optimizado
   - gráfica potente (NVIDIA GTX/RTX, AMD RX, Apple M…) o PC con ≥ 8 núcleos y ≥ 8 GB → Máximo
   - lo demás (celulares y PCs de gama media) → Intermedio
   La elección del usuario se guarda y manda siempre.

   Imágenes nuevas con loading="lazy" y decoding="async" (en todos los modos).
   Solo toca apariencia: no cambia ninguna función de la app. */
(function () {
    'use strict';
    var KEY = 'pb_perf';
    var root = document.documentElement;
    var MODES = ['lite', 'mid', 'rich', 'rtx'];

    function gpuName() {
        try {
            var c = document.createElement('canvas');
            var gl = c.getContext('webgl') || c.getContext('experimental-webgl');
            if (!gl) return '';
            var ext = gl.getExtension('WEBGL_debug_renderer_info');
            return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
        } catch (e) { return ''; }
    }
    function autoMode() {
        try {
            var n = navigator;
            if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 'lite';
            if (n.connection && n.connection.saveData) return 'lite';
            var cores = n.hardwareConcurrency || 0, mem = n.deviceMemory || 0;
            if ((cores && cores <= 4) || (mem && mem <= 2)) return 'lite';
            var g = gpuName();
            var strong = /(nvidia|geforce|rtx|gtx|quadro)|radeon\s*(rx|\(tm\)\s*rx)|apple\s*m\d|intel.*arc/i.test(g);
            var mobileGpu = /mali|adreno|powervr|apple a\d/i.test(g);
            var mobile = mobileGpu || /android|iphone|ipad|mobile/i.test(n.userAgent || '');
            if (strong && !mobile) return 'rich';
            if (!mobile && cores >= 8 && (!mem || mem >= 8) && !/swiftshader|llvmpipe|software/i.test(g)) return 'rich';
            return 'mid';
        } catch (e) { return 'mid'; }
    }
    // Modo RTX es para PC (gama media/baja en adelante): en celulares/tablets táctiles no se ofrece
    // y si quedó guardado se usa Máximo en su lugar.
    function rtxAllowed() {
        try {
            var mm = window.matchMedia;
            var touchOnly = mm && mm('(pointer: coarse)').matches && !mm('(any-pointer: fine)').matches;
            var small = Math.min(screen.width || 0, screen.height || 0) < 600;
            var mobileUa = /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '');
            return !(touchOnly || small || mobileUa);
        } catch (e) { return true; }
    }
    function wantMode() {
        try {
            var v = localStorage.getItem(KEY);
            if (v === 'lite') return 'lite';
            if (v === 'mid') return 'mid';
            if (v === 'full' || v === 'rich' || v === 'max') return 'rich';
            if (v === 'rtx') return rtxAllowed() ? 'rtx' : 'rich';
        } catch (e) {}
        return autoMode();
    }
    function syncWall() {
        // El fondo pasa a una capa fija propia (#pb-bg) para que el scroll no repinte todo
        // (background-attachment:fixed repinta la pantalla entera en cada paso del scroll).
        var b = document.body; if (!b) return;
        var bg = b.style.backgroundImage;
        if (!bg) {
            var had = root.classList.contains('pb-wallfix');
            if (had) root.classList.remove('pb-wallfix');
            bg = getComputedStyle(b).backgroundImage;
            if (had) root.classList.add('pb-wallfix');
        }
        if (!bg || bg === 'none') { root.classList.remove('pb-wallfix'); return; }
        bg = bg.replace(/url\((['"]?)([^'")]+)\1\)/g, function (m, q, u) {
            if (/^(data:|blob:|https?:)/i.test(u)) return m;
            try { return 'url("' + new URL(u, document.baseURI).href + '")'; } catch (e) { return m; }
        });
        if (bg === lastWall) return;
        lastWall = bg;
        root.style.setProperty('--pb-wall', bg);
        if (!document.getElementById('pb-bg')) {
            var layer = document.createElement('div');
            layer.id = 'pb-bg'; layer.setAttribute('aria-hidden', 'true');
            b.insertBefore(layer, b.firstChild);
        }
        root.classList.add('pb-wallfix');
    }
    var lastWall = '';
    var current = null;
    function apply(mode) {
        if (MODES.indexOf(mode) < 0) mode = 'mid';
        current = mode;
        root.classList.toggle('pb-lite', mode === 'lite');
        root.classList.toggle('pb-mid', mode === 'mid');
        root.classList.toggle('pb-rich', mode === 'rich' || mode === 'rtx');
        root.classList.toggle('pb-rtx', mode === 'rtx');
        root.setAttribute('data-pb-mode', mode);
        if (window.__pbMotion) window.__pbMotion.lite = mode === 'lite';
        syncWall();
        try { window.dispatchEvent(new CustomEvent('pb-perf-change', { detail: { mode: mode, lite: mode === 'lite' } })); } catch (e) {}
    }
    window.pbMode = function () { return current || wantMode(); };
    window.pbIsLite = function () { return root.classList.contains('pb-lite'); };
    window.pbAutoMode = autoMode;
    window.pbRtxAllowed = rtxAllowed;
    window.pbSetMode = function (mode) {
        if (MODES.indexOf(mode) < 0) mode = 'mid';
        if (mode === 'rtx' && !rtxAllowed()) mode = 'rich';
        try { localStorage.setItem(KEY, mode === 'rich' ? 'full' : mode); } catch (e) {}
        apply(mode);
    };
    // Compatibilidad con el interruptor anterior (Fluido / Bonito)
    window.pbSetLite = function (on) { window.pbSetMode(on ? 'lite' : 'rich'); };
    apply(wantMode());

    function lazyImgs(scope) {
        var imgs = (scope && scope.querySelectorAll) ? scope.querySelectorAll('img:not([loading])') : [];
        for (var i = 0; i < imgs.length; i++) { imgs[i].loading = 'lazy'; imgs[i].decoding = 'async'; }
    }

    /* ── Intermedio / Máximo: entrada animada de las tarjetas de la página que se abre ── */
    function animOk() {
        return (root.classList.contains('pb-rich') || root.classList.contains('pb-mid')) &&
            !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
    function animatePage(page) {
        if (!page || !animOk()) return;
        var items = page.querySelectorAll('.glass-card, .stat-card, .bank-card, .quick-action-btn, .pl-card, .ps-card, .v4-card');
        var n = Math.min(items.length, 14);
        for (var i = 0; i < items.length; i++) items[i].classList.remove('pb-enter');
        void page.offsetWidth;
        for (var j = 0; j < n; j++) {
            items[j].style.setProperty('--pb-i', j);
            items[j].classList.add('pb-enter');
        }
    }
    function hookPages() {
        if (typeof window.showPage !== 'function' || window.showPage.__pbRich) return;
        var orig = window.showPage;
        var wrapped = function () {
            var r = orig.apply(this, arguments);
            try {
                var p = document.querySelector('.page.active');
                if (p) requestAnimationFrame(function () { animatePage(p); try { window.dispatchEvent(new CustomEvent('pb-page-shown', { detail: { page: p } })); } catch (e) {} });
            } catch (e) {}
            return r;
        };
        for (var k in orig) { try { wrapped[k] = orig[k]; } catch (e) {} }
        wrapped.__pbRich = true;
        window.showPage = wrapped;
    }

    /* ── Pausa de efectos: pestaña oculta, y mientras se hace scroll ──
       window.__pbScrolling vale para todos los modos (los efectos en lienzo bajan su ritmo);
       la clase html.pb-scrolling solo se pone fuera de Mega optimizado (ahí no hace falta). */
    window.__pbScrolling = false;
    function watchActivity() {
        document.addEventListener('visibilitychange', function () {
            root.classList.toggle('pb-hidden', document.hidden);
        });
        var t = 0;
        function end() {
            window.__pbScrolling = false;
            root.classList.remove('pb-scrolling');
        }
        window.addEventListener('scroll', function () {
            if (!window.__pbScrolling) {
                window.__pbScrolling = true;
                if (!root.classList.contains('pb-lite')) root.classList.add('pb-scrolling');
            }
            clearTimeout(t);
            t = setTimeout(end, 180);
        }, { passive: true, capture: true });
    }

    /* ── Bucle compartido de animación (un solo requestAnimationFrame para todos los efectos) ──
       pbLoop.add(fn) → fn(t, dt) en cada cuadro; pbLoop.remove(fn). Se detiene solo con la
       pestaña oculta o cuando no queda nadie. pbLoop.fps() = cuadros por segundo reales del navegador. */
    (function () {
        var subs = [], raf = 0, last = 0, avg = 16.7;
        function tick(t) {
            raf = 0;
            var dt = last ? Math.min(100, t - last) : 16.7; last = t;
            avg += (dt - avg) * 0.05;
            var list = subs.slice();
            for (var i = 0; i < list.length; i++) { try { list[i](t, dt); } catch (e) { setTimeout(function (err) { throw err; }.bind(null, e)); } }
            if (subs.length && !document.hidden) raf = requestAnimationFrame(tick);
        }
        function kick() { if (!raf && subs.length && !document.hidden) { last = 0; raf = requestAnimationFrame(tick); } }
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else kick();
        });
        window.pbLoop = {
            add: function (fn) { if (subs.indexOf(fn) < 0) subs.push(fn); kick(); },
            remove: function (fn) { var i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); if (!subs.length) { cancelAnimationFrame(raf); raf = 0; } },
            fps: function () { return 1000 / avg; },
            active: function () { return subs.length; }
        };
    })();

    /* ── Espacio para el mini reproductor (fijo abajo a la derecha) ──
       #main-content reserva abajo el alto del reproductor + margen, así el contenido (p. ej. la tarjeta
       "Seguridad de la cuenta") se puede desplazar por encima y no queda tapado. Vale en todos los modos y anchos. */
    function reservePlayerSpace() {
        var mp = document.getElementById('mini-player');
        if (!mp) return;
        var apply = function () {
            var cs = getComputedStyle(mp);
            var vis = cs.display !== 'none' && cs.visibility !== 'hidden' && mp.offsetHeight > 0;
            // alto del reproductor (compacto o completo) + su separación del borde inferior (incluye safe-area) + margen
            var h = vis ? Math.ceil(mp.getBoundingClientRect().height + Math.max(0, parseFloat(cs.bottom) || 0)) + 24 : 0;
            root.style.setProperty('--pb-player-space', h + 'px');
            root.classList.toggle('pb-has-player', vis);
        };
        apply();
        try { new ResizeObserver(apply).observe(mp); } catch (e) {}
        try { new MutationObserver(apply).observe(mp, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] }); } catch (e) {}
        addEventListener('resize', apply, { passive: true });
    }

    function onReady() {
        apply(wantMode());
        lazyImgs(document);
        // Partículas flotantes del modo Máximo (el CSS solo las muestra en html.pb-rich)
        try {
            if (!document.querySelector('.pb-max-particles')) {
                var box = document.createElement('div');
                box.className = 'pb-max-particles'; box.setAttribute('aria-hidden', 'true');
                var html = '';
                for (var pi = 0; pi < 18; pi++) {
                    var sz = (2 + Math.random() * 3).toFixed(1);
                    html += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;width:' + sz + 'px;height:' + sz + 'px;--dx:' + ((Math.random() - .5) * 80).toFixed(0) + 'px;animation-duration:' + (9 + Math.random() * 10).toFixed(1) + 's;animation-delay:-' + (Math.random() * 14).toFixed(1) + 's"></i>';
                }
                box.innerHTML = html;
                document.body.insertBefore(box, document.body.firstChild);
            }
        } catch (e) {}
        hookPages();
        setTimeout(hookPages, 1500);
        setTimeout(function () { animatePage(document.querySelector('.page.active')); }, 300);
        reservePlayerSpace();
        watchActivity();
        // El borde de luz que gira en la tarjeta de saldo (Máximo/RTX) anima una propiedad CSS que
        // recalcula estilos en cada cuadro: se pausa cuando la tarjeta no está en pantalla.
        try {
            if ('IntersectionObserver' in window) {
                var cardIo = new IntersectionObserver(function (es) {
                    for (var i = 0; i < es.length; i++) es[i].target.classList.toggle('pb-off', !es[i].isIntersecting);
                });
                var cards = document.querySelectorAll('.bank-card');
                for (var ci = 0; ci < cards.length; ci++) cardIo.observe(cards[ci]);
            }
        } catch (e) {}
        try {
            new MutationObserver(function () { syncWall(); })
                .observe(document.body, { attributes: true, attributeFilter: ['style'] });
        } catch (e) {}
        var pending = [], scheduled = false;
        try {
            new MutationObserver(function (muts) {
                for (var i = 0; i < muts.length; i++) {
                    var add = muts[i].addedNodes;
                    for (var j = 0; j < add.length; j++) if (add[j].nodeType === 1) pending.push(add[j]);
                }
                if (scheduled || !pending.length) return;
                scheduled = true;
                requestAnimationFrame(function () {
                    scheduled = false;
                    var list = pending; pending = [];
                    for (var k = 0; k < list.length; k++) {
                        var n = list[k];
                        if (n.tagName === 'IMG') { if (!n.hasAttribute('loading')) { n.loading = 'lazy'; n.decoding = 'async'; } }
                        else lazyImgs(n);
                    }
                });
            }).observe(document.body, { childList: true, subtree: true });
        } catch (e) {}
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady, { once: true });
    else onReady();

    window.pbDebounce = function (fn, ms) {
        var t = 0;
        return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms || 150); };
    };
})();
