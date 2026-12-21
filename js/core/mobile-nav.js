/* PapusBank · Barra de navegación inferior para celular (js/core/mobile-nav.js + css/mobile.css)
   Solo se ve en pantallas de 768 px o menos. Cada botón llama a las mismas funciones de siempre
   (showPage / toggleSidebar): no cambia lo que hace ninguna sección. */
(function () {
    'use strict';
    var ITEMS = [
        ['dashboard', 'fa-house', 'Inicio'],
        ['transfer', 'fa-paper-plane', 'Enviar'],
        ['history', 'fa-clock-rotate-left', 'Historial'],
        ['pbx', 'fa-wand-magic-sparkles', 'Mi Banco+'],
        ['menu', 'fa-bars', 'Menú']
    ];
    var nav = null;

    function activePage() {
        var p = document.querySelector('.page.active');
        return p && p.id ? p.id.replace(/^page-/, '') : '';
    }
    function sync() {
        if (!nav) return;
        var cur = activePage();
        var btns = nav.querySelectorAll('[data-go]');
        for (var i = 0; i < btns.length; i++) {
            var on = btns[i].getAttribute('data-go') === cur;
            if (on) btns[i].setAttribute('aria-current', 'page'); else btns[i].removeAttribute('aria-current');
        }
    }
    function go(id) {
        if (id === 'menu') { if (typeof window.toggleSidebar === 'function') window.toggleSidebar(); return; }
        if (typeof window.closeMobileSidebar === 'function') window.closeMobileSidebar();
        if (typeof window.showPage === 'function') window.showPage(id);
        sync();
    }
    function build() {
        if (nav || !document.getElementById('app-shell')) return;
        nav = document.createElement('nav');
        nav.className = 'pb-bnav';
        nav.setAttribute('aria-label', 'Navegación principal');
        nav.innerHTML = ITEMS.map(function (it) {
            return '<button type="button" class="pb-bnav-btn" data-go="' + it[0] + '"' + (it[0] === 'menu' ? ' aria-label="Abrir menú"' : '') + '>' +
                '<i class="fa-solid ' + it[1] + '" aria-hidden="true"></i><span>' + it[2] + '</span>' +
                (it[0] === 'pbx' ? '<span class="pbx-badge" data-badge="bnav" hidden></span>' : '') + '</button>';
        }).join('');
        nav.addEventListener('click', function (e) {
            var b = e.target.closest('[data-go]');
            if (b) go(b.getAttribute('data-go'));
        });
        document.getElementById('app-shell').appendChild(nav);
        // Marca la sección abierta cuando cambia (por la barra, el menú o cualquier botón de la app)
        try {
            var pages = document.querySelectorAll('.page');
            var mo = new MutationObserver(sync);
            for (var i = 0; i < pages.length; i++) mo.observe(pages[i], { attributes: true, attributeFilter: ['class'] });
            // Mi Banco+ se crea después: observar también las secciones nuevas
            var host = pages[0] && pages[0].parentNode;
            if (host) new MutationObserver(function (list) {
                list.forEach(function (m) {
                    m.addedNodes.forEach(function (n) {
                        if (n.nodeType === 1 && n.classList.contains('page')) mo.observe(n, { attributes: true, attributeFilter: ['class'] });
                    });
                });
                sync();
            }).observe(host, { childList: true });
        } catch (e) {}
        // El aviso de solicitudes pendientes de Mi Banco+ también en la barra
        try {
            var src = null, badge = nav.querySelector('[data-badge="bnav"]');
            var copy = function () {
                src = src || document.querySelector('#nav-pbx .pbx-badge');
                if (!src || !badge) return;
                badge.textContent = src.textContent;
                badge.hidden = src.hidden;
            };
            setInterval(copy, 3000);
        } catch (e) {}
        sync();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build, { once: true });
    else build();
})();
