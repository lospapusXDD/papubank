/* PapusBank · Modo rendimiento (js/core/perf.js)
   Se carga en <head> (sin defer) para poner la clase antes del primer pintado.
   - html.pb-lite (activado por defecto): sin backdrop-filter, sin fondo "fixed"
     que se repinta al hacer scroll, sombras más ligeras, sin animaciones
     infinitas decorativas, sin efecto "spotlight" que sigue al mouse.
   - Imágenes nuevas con loading="lazy" y decoding="async".
   - Se puede apagar en Personalizar → Interfaz → Rendimiento.
   Solo toca apariencia: no cambia ninguna función de la app. */
(function () {
    'use strict';
    var KEY = 'pb_perf';
    var root = document.documentElement;
    function wantLite() {
        try { var v = localStorage.getItem(KEY); return v === null ? true : v === 'lite'; } catch (e) { return true; }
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
        // Rutas relativas → absolutas (si no, se resolverían desde css/ y la imagen no carga)
        bg = bg.replace(/url\((['"]?)([^'")]+)\1\)/g, function (m, q, u) {
            if (/^(data:|blob:|https?:)/i.test(u)) return m;
            try { return 'url("' + new URL(u, document.baseURI).href + '")'; } catch (e) { return m; }
        });
        root.style.setProperty('--pb-wall', bg);
    }
    function apply(lite) {
        root.classList.toggle('pb-lite', !!lite);
        if (window.__pbMotion) window.__pbMotion.lite = !!lite;
        if (lite) syncWall();
    }
    window.pbIsLite = function () { return root.classList.contains('pb-lite'); };
    window.pbSetLite = function (on) {
        try { localStorage.setItem(KEY, on ? 'lite' : 'full'); } catch (e) {}
        apply(on);
        try { window.dispatchEvent(new CustomEvent('pb-perf-change', { detail: { lite: !!on } })); } catch (e) {}
    };
    // Clase inmediata (antes de pintar); el fondo se sincroniza cuando exista <body>.
    root.classList.toggle('pb-lite', wantLite());

    function lazyImgs(scope) {
        var imgs = (scope && scope.querySelectorAll) ? scope.querySelectorAll('img:not([loading])') : [];
        for (var i = 0; i < imgs.length; i++) { imgs[i].loading = 'lazy'; imgs[i].decoding = 'async'; }
    }
    function onReady() {
        apply(wantLite());
        lazyImgs(document);
        // Cambios de fondo (temas / fondo propio) → actualizar la capa fija
        try {
            new MutationObserver(function () { if (window.pbIsLite()) syncWall(); })
                .observe(document.body, { attributes: true, attributeFilter: ['style'] });
        } catch (e) {}
        // Imágenes que se agregan después (listas, perfiles, tienda…). Agrupado por frame.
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

    // Utilidad para el resto de la app: agrupar llamadas seguidas (input, resize, scroll)
    window.pbDebounce = function (fn, ms) {
        var t = 0;
        return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms || 150); };
    };
})();
