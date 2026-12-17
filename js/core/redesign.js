/* PapusBank · Rediseño (js/core/redesign.js)
   Solo capa visual: tarjeta de flujo entrada/salida del dashboard, foco con luz en
   las tarjetas y estado "con scroll" de la cabecera. No toca la lógica de app.js. */
(function () {
    'use strict';
    var fmt = function (n) {
        n = Number(n) || 0;
        var a = Math.abs(n);
        if (a >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
        if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
        if (a >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
        return n.toLocaleString('es');
    };

    function renderFlow() {
        var el = document.getElementById('dash-flow');
        if (!el) return;
        var acc = (typeof bankAccount !== 'undefined' && bankAccount) ? bankAccount : null;
        // Sin sesión/cuenta todavía: la tarjeta quedaba vacía (una barra hueca). Se esconde hasta tener datos.
        el.classList.toggle('dash-flow-empty', !acc);
        if (!acc) { if (el.dataset.key) { el.dataset.key = ''; el.innerHTML = ''; } return; }
        var tin = parseFloat(acc.totalIn != null ? acc.totalIn : acc.total_in) || 0;
        var tout = parseFloat(acc.totalOut != null ? acc.totalOut : acc.total_out) || 0;
        var total = tin + tout;
        var pin = total ? Math.round(tin / total * 100) : 50;
        var net = tin - tout;
        var key = tin + '|' + tout;
        if (el.dataset.key === key) return;
        el.dataset.key = key;
        el.innerHTML =
            '<div class="dash-card-head"><h3 class="dash-card-title"><i class="fa-solid fa-arrow-right-arrow-left"></i> Flujo de dinero</h3>' +
            '<span class="dash-flow-net ' + (net >= 0 ? 'is-pos' : 'is-neg') + '">' + (net >= 0 ? '+' : '−') + fmt(Math.abs(net)) + '</span></div>' +
            '<div class="dash-flow-bar" role="img" aria-label="Entrante ' + pin + '%, saliente ' + (100 - pin) + '%">' +
            '<span class="in" style="width:' + (total ? pin : 50) + '%"></span><span class="out" style="width:' + (total ? 100 - pin : 50) + '%"></span></div>' +
            '<div class="dash-flow-legend"><span><i class="dot in"></i>Entrante <b>' + fmt(tin) + '</b></span>' +
            '<span><i class="dot out"></i>Saliente <b>' + fmt(tout) + '</b></span></div>';
    }

    function init() {
        // El flujo se recalcula cuando app.js actualiza las estadísticas.
        ['stat-total-in', 'stat-total-out', 'stat-tx-count'].forEach(function (id) {
            var t = document.getElementById(id);
            if (t) new MutationObserver(renderFlow).observe(t, { childList: true, characterData: true, subtree: true });
        });
        renderFlow();
        setInterval(renderFlow, 5000);

        // Luz que sigue al cursor en tarjetas (solo punteros finos)
        if (window.matchMedia && window.matchMedia('(hover:hover) and (pointer:fine)').matches) {
            // Una sola lectura de posición por cuadro (antes: getBoundingClientRect + estilos en cada
            // evento del mouse, que puede llegar varias veces por cuadro) y nada mientras se hace scroll
            // o en Mega optimizado (ahí el CSS no usa --mx/--my).
            var lastEv = null, queued = false;
            var applyLight = function () {
                queued = false;
                var e = lastEv; lastEv = null;
                if (!e || window.__pbScrolling || document.documentElement.classList.contains('pb-lite')) return;
                var c = e.target && e.target.closest && e.target.closest('.glass-card, .bank-card, .stat-card');
                if (!c) return;
                var r = c.getBoundingClientRect();
                c.style.setProperty('--mx', (e.clientX - r.left) + 'px');
                c.style.setProperty('--my', (e.clientY - r.top) + 'px');
            };
            document.addEventListener('pointermove', function (e) {
                lastEv = e;
                if (!queued) { queued = true; requestAnimationFrame(applyLight); }
            }, { passive: true });
        }
        // Cabecera con sombra al hacer scroll
        var hdr = document.getElementById('top-header');
        if (hdr) {
            var on = function () { hdr.classList.toggle('is-scrolled', (window.scrollY || document.documentElement.scrollTop) > 6); };
            window.addEventListener('scroll', on, { passive: true }); on();
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
