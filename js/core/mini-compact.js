/* PapusBank · Mini reproductor compacto (js/core/mini-compact.js)
   - En reposo (no ha sonado nada, o está en pausa/detenido) el mini reproductor se ve como un botón
     redondo con el icono de música en la esquina.
   - Se abre completo cuando empieza a sonar una canción o al tocar el botón.
   - Botón de minimizar para volver a dejarlo compacto.
   - Si el usuario lo minimiza o lo abre a mano, se recuerda en localStorage ('pb_mini_collapsed': '1'/'0').
     Mientras no haya elegido, manda el estado: compacto en reposo, completo mientras suena.
   Solo cambia la apariencia: los controles y el motor de media-player.js siguen igual. */
(function () {
    'use strict';
    var KEY = 'pb_mini_collapsed';
    var mp = null, pill = null, minBtn = null, audio = null, pref = null, bound = false;

    function readPref() { try { var v = localStorage.getItem(KEY); return v === '1' ? true : v === '0' ? false : null; } catch (e) { return null; } }
    function writePref(v) { try { if (v === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) {} }
    function playing() {
        if (!audio) audio = document.getElementById('papu-bg-music');
        return !!audio && !audio.paused && !audio.ended;
    }
    function collapsed() { return pref === null ? !playing() : pref; }
    function apply() {
        if (!mp) return;
        var c = collapsed();
        mp.classList.toggle('pb-mini-collapsed', c);
        mp.classList.toggle('pb-mini-playing', playing());
        document.documentElement.classList.toggle('pb-mini-compact', c);
        if (pill) { pill.setAttribute('aria-expanded', c ? 'false' : 'true'); pill.tabIndex = c ? 0 : -1; }
    }
    function setPref(v) { pref = v; writePref(v); apply(); }

    function build() {
        mp = document.getElementById('mini-player');
        if (!mp || mp.__pbCompact) return !!mp;
        mp.__pbCompact = true;
        pref = readPref();
        pill = document.createElement('button');
        pill.type = 'button'; pill.className = 'pb-mini-pill';
        pill.setAttribute('aria-label', 'Abrir reproductor'); pill.title = 'Reproductor';
        pill.innerHTML = '<i class="fa-solid fa-music" aria-hidden="true"></i><span class="pb-mini-eq" aria-hidden="true"><i></i><i></i><i></i></span>';
        pill.addEventListener('click', function (e) { e.stopPropagation(); setPref(false); });
        mp.appendChild(pill);
        minBtn = document.createElement('button');
        minBtn.type = 'button'; minBtn.className = 'btn-icon pb-mini-min';
        minBtn.setAttribute('aria-label', 'Minimizar reproductor'); minBtn.title = 'Minimizar';
        minBtn.innerHTML = '<i class="fa-solid fa-chevron-down" aria-hidden="true"></i>';
        minBtn.addEventListener('click', function (e) { e.stopPropagation(); setPref(true); });
        var controls = document.getElementById('player-controls');
        (controls || mp).appendChild(minBtn);
        bindAudio();
        apply();
        return true;
    }
    function bindAudio() {
        audio = document.getElementById('papu-bg-music');
        if (!audio || bound) return;
        bound = true;
        // Al empezar a sonar se abre (salvo que el usuario lo haya minimizado); al pausar/terminar vuelve
        // a compacto si el usuario no lo dejó abierto a mano.
        ['play', 'playing', 'pause', 'ended', 'emptied'].forEach(function (ev) { audio.addEventListener(ev, apply); });
    }
    function init() {
        if (!build()) return;
        if (!bound) { var n = 0, t = setInterval(function () { bindAudio(); if (bound || ++n > 20) { clearInterval(t); apply(); } }, 500); }
    }
    // El desplazamiento ocurre dentro de #main-content (ver css/mini-compact.css): al cambiar de página
    // se vuelve arriba, y la cabecera marca "con scroll" igual que antes con el scroll de la ventana.
    function hookScroll() {
        var mc = document.getElementById('main-content');
        if (!mc || mc.__pbInnerScroll) return;
        mc.__pbInnerScroll = true;
        var hdr = document.getElementById('top-header');
        mc.addEventListener('scroll', function () {
            if (hdr) hdr.classList.toggle('is-scrolled', mc.scrollTop > 6);
        }, { passive: true });
        var wrap = function () {
            var orig = window.showPage;
            if (typeof orig !== 'function' || orig.__pbInnerTop) return typeof orig === 'function';
            var w = function () {
                var prev = document.querySelector('.page.active');
                var res = orig.apply(this, arguments);
                var next = document.querySelector('.page.active');
                if (next && next !== prev) { mc.scrollTop = 0; if (hdr) hdr.classList.remove('is-scrolled'); }
                return res;
            };
            w.__pbInnerTop = true;
            for (var k in orig) { try { w[k] = orig[k]; } catch (e) {} }
            window.showPage = w;
            return true;
        };
        if (!wrap()) { var n = 0, t = setInterval(function () { if (wrap() || ++n > 40) clearInterval(t); }, 250); }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hookScroll, { once: true }); else hookScroll();
    window.addEventListener('storage', function (e) { if (e.key === KEY) { pref = readPref(); apply(); } });
})();
