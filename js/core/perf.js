/* PapusBank · Rendimiento: 3 modos (js/core/perf.js)
   Se carga en <head> (sin defer) para poner la clase antes del primer pintado.

   Personalizar → Interfaz → Rendimiento:
   - "Mega optimizado" → html.pb-lite : casi sin animación, sin desenfoque, sombras baratas.
   - "Intermedio"      → html.pb-mid  : vidrio/desenfoque + animaciones y transiciones, cuidando
                                        celulares de gama media (desenfoque reducido al hacer scroll,
                                        efectos en pausa con la pestaña oculta).
   - "Máximo"          → html.pb-rich : lo más rico y pesado (vidrio fuerte, fondos animados,
                                        entradas, hover/pulsar, partículas…).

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
    var MODES = ['lite', 'mid', 'rich'];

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
    function wantMode() {
        try {
            var v = localStorage.getItem(KEY);
            if (v === 'lite') return 'lite';
            if (v === 'mid') return 'mid';
            if (v === 'full' || v === 'rich' || v === 'max') return 'rich';
        } catch (e) {}
        return autoMode();
    }
    function syncWall() {
        // El fondo pasa a una capa fija propia (body::before) para que el scroll no repinte todo.
        var b = document.body; if (!b) return;
        var bg = b.style.backgroundImage;
        if (!bg) {
            var had = root.classList.contains('pb-lite');
            if (had) root.classList.remove('pb-lite');
            bg = getComputedStyle(b).backgroundImage;
            if (had) root.classList.add('pb-lite');
        }
        if (!bg || bg === 'none') return;
        bg = bg.replace(/url\((['"]?)([^'")]+)\1\)/g, function (m, q, u) {
            if (/^(data:|blob:|https?:)/i.test(u)) return m;
            try { return 'url("' + new URL(u, document.baseURI).href + '")'; } catch (e) { return m; }
        });
        root.style.setProperty('--pb-wall', bg);
    }
    var current = null;
    function apply(mode) {
        if (MODES.indexOf(mode) < 0) mode = 'mid';
        current = mode;
        root.classList.toggle('pb-lite', mode === 'lite');
        root.classList.toggle('pb-mid', mode === 'mid');
        root.classList.toggle('pb-rich', mode === 'rich');
        root.setAttribute('data-pb-mode', mode);
        if (window.__pbMotion) window.__pbMotion.lite = mode === 'lite';
        if (mode === 'lite') syncWall();
        try { window.dispatchEvent(new CustomEvent('pb-perf-change', { detail: { mode: mode, lite: mode === 'lite' } })); } catch (e) {}
    }
    window.pbMode = function () { return current || wantMode(); };
    window.pbIsLite = function () { return root.classList.contains('pb-lite'); };
    window.pbAutoMode = autoMode;
    window.pbSetMode = function (mode) {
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
                if (p) requestAnimationFrame(function () { animatePage(p); });
            } catch (e) {}
            return r;
        };
        for (var k in orig) { try { wrapped[k] = orig[k]; } catch (e) {} }
        wrapped.__pbRich = true;
        window.showPage = wrapped;
    }

    /* ── Pausa de efectos: pestaña oculta, y (Intermedio) mientras se hace scroll ── */
    function watchActivity() {
        document.addEventListener('visibilitychange', function () {
            root.classList.toggle('pb-hidden', document.hidden);
        });
        var t = 0;
        window.addEventListener('scroll', function () {
            if (!root.classList.contains('pb-mid')) return;
            if (!root.classList.contains('pb-scrolling')) root.classList.add('pb-scrolling');
            clearTimeout(t);
            t = setTimeout(function () { root.classList.remove('pb-scrolling'); }, 160);
        }, { passive: true, capture: true });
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
        watchActivity();
        try {
            new MutationObserver(function () { if (window.pbIsLite()) syncWall(); })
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
