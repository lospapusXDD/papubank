/* PapusBank · Pulido de interfaz (js/core/ui-refresh.js)
   - Saludo del dashboard (según la hora) con acceso rápido a Seguridad.
   - Aviso de Bloq Mayús en el login.
   Solo añade elementos de UI; no toca la lógica de app.js. */
(function () {
    'use strict';

    function greetWord() {
        const h = new Date().getHours();
        return h < 6 ? 'Buenas noches' : h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
    }

    function renderGreeting() {
        const page = document.getElementById('page-dashboard');
        const inner = page && page.querySelector('.page-inner');
        if (!inner) return;
        const nick = (window.currentUser && window.currentUser.nick) || (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || '';
        if (!nick) return;
        let el = document.getElementById('pb-greet');
        if (!el) {
            el = document.createElement('div');
            el.id = 'pb-greet';
            el.className = 'pb-greet';
            inner.insertBefore(el, inner.firstChild);
        }
        let date = new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
        date = date.charAt(0).toUpperCase() + date.slice(1);
        const key = greetWord() + '|' + nick + '|' + date;
        if (el.dataset.key === key) return;
        el.dataset.key = key;
        const safe = (typeof escHTML === 'function') ? escHTML(nick) : nick.replace(/[<>&"]/g, '');
        el.innerHTML =
            '<div><div class="pb-greet-title">' + greetWord() + ', <b>' + safe + '</b></div>' +
            '<div class="pb-greet-sub">' + date + '</div></div>' +
            '<button type="button" class="pb-greet-chip" onclick="showPage(\'verificacion\')" aria-label="Ir a Seguridad y verificación">' +
            '<i class="fa-solid fa-shield-halved"></i><span>Seguridad</span></button>';
    }

    function initCaps() {
        const pass = document.getElementById('login-pass');
        if (!pass || document.getElementById('pb-caps')) return;
        const hint = document.createElement('div');
        hint.id = 'pb-caps'; hint.className = 'pb-caps'; hint.setAttribute('role', 'status');
        hint.innerHTML = '<i class="fa-solid fa-arrow-up"></i> Bloq Mayús está activado';
        const wrap = pass.parentElement; wrap.parentElement.appendChild(hint);
        const upd = (e) => { if (e.getModifierState) hint.classList.toggle('is-on', e.getModifierState('CapsLock')); };
        pass.addEventListener('keydown', upd); pass.addEventListener('keyup', upd);
        pass.addEventListener('blur', () => hint.classList.remove('is-on'));
    }

    function init() {
        initCaps();
        const page = document.getElementById('page-dashboard');
        if (page) {
            new MutationObserver(renderGreeting).observe(page, { attributes: true, attributeFilter: ['class'] });
        }
        const holder = document.getElementById('bank-card-holder');
        if (holder) new MutationObserver(renderGreeting).observe(holder, { childList: true, characterData: true, subtree: true });
        renderGreeting();
        setInterval(renderGreeting, 60000);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
