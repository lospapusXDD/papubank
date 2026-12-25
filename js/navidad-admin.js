/* PapusBank · Navidad Papu: premios en revisión, dentro del Panel de Control.
   Solo pinta y manda la decisión del admin. Quién puede y cuánto se paga lo decide el servidor.
   No se apaga el 7 de enero: puede quedar algún premio por resolver.
   PARA QUITARLO: borrar este archivo y su línea en index.html (los estilos van en css/navidad.css). */
(function () {
    'use strict';
    if (window.NavidadAdmin) return;
    const SEC = 'navidad', PATH = '/v4/navidad/admin';
    const dash = () => document.getElementById('god-mode-dashboard');
    const box = () => document.getElementById('nv-adm');
    const H = (v) => admEsc(v);
    const say = (m, bad) => typeof showToast === 'function' && showToast(m, bad ? 'var(--danger)' : 'var(--secondary)');
    const num = (n) => Number(n || 0).toLocaleString('es-CO');
    const when = (v) => { const d = new Date(v); return !v || isNaN(d) ? '' : d.toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };
    const why = (e) => {
        const st = e && e.status;
        if (st === 403) return 'Tu cuenta no tiene permiso para ver los premios';
        if (st === 423) return 'Esa cuenta está congelada. Descongélala y vuelve a aprobar';
        if (st === 0 || !st) return 'Sin conexión al servidor';
        return /^API error/.test(String(e.message)) ? 'El servidor no pudo hacerlo. Intenta en un momento' : e.message;
    };

    function mount() {
        const d = dash(); if (!d || box()) return;
        const nav = d.querySelector('.adm-nav-item[data-sec="moderation"]'), last = d.querySelector('.adm-section[data-sec="moderation"]');
        if (!nav || !last || typeof ADM_SECTIONS !== 'object') return;
        ADM_SECTIONS[SEC] = 'Premios de Navidad';
        const b = document.createElement('button');
        b.className = 'adm-nav-item'; b.dataset.sec = SEC;
        b.innerHTML = '<i class="fa-solid fa-gift"></i><span>Premios</span><em class="adm-nav-count" id="nv-adm-n" hidden></em>';
        b.addEventListener('click', () => admShowSection(SEC));
        nav.insertAdjacentElement('afterend', b);
        const s = document.createElement('section');
        s.className = 'adm-section'; s.dataset.sec = SEC; s.innerHTML = '<div id="nv-adm" aria-live="polite"></div>';
        last.insertAdjacentElement('afterend', s);
    }

    let list = null, loading = false;
    async function load() {
        if (loading || !box()) return; loading = true;
        if (!list) box().innerHTML = '<div class="adm-card"><div class="adm-empty">Cargando los premios…</div></div>';
        try {
            try { delete window._apiCache['GET:' + PATH]; } catch (e) {}
            const v = await apiFetch('GET', PATH);
            if (!v || !Array.isArray(v.premios)) throw new Error('API error');
            list = v.premios; render();
        } catch (e) {
            list = null;
            box().innerHTML = '<div class="adm-card"><div class="adm-empty">' + H(why(e)) + '.</div><button type="button" class="adm-btn adm-btn-ghost" data-nva="recargar">Reintentar</button></div>';
        } finally { loading = false; }
    }
    function render() {
        const wait = list.filter((p) => p.estado === 'revision').reverse(), done = list.filter((p) => p.estado !== 'revision'); // primero el que lleva más tiempo esperando
        const n = document.getElementById('nv-adm-n'); if (n) { n.textContent = wait.length; n.hidden = !wait.length; }
        box().innerHTML =
            '<div class="adm-card"><div class="adm-card-head"><h3><i class="fa-solid fa-hourglass-half"></i> En revisión</h3></div>' +
            (wait.length ? '<ul class="nv-adm-l">' + wait.map((p) => '<li><div><b>' + H(p.nick) + '</b><span>' + H(p.motivo ? String(p.motivo).charAt(0).toUpperCase() + String(p.motivo).slice(1) : 'Sin motivo anotado') + '</span><small>Lo pidió el ' + H(when(p.created_at)) + '</small></div>' +
                '<div class="nv-adm-b"><button type="button" class="adm-btn adm-btn-primary" data-nva="aprobar" data-nick="' + H(p.nick) + '">Aprobar y pagar</button><button type="button" class="adm-btn adm-btn-danger-outline" data-nva="rechazar" data-nick="' + H(p.nick) + '">Rechazar</button></div></li>').join('') + '</ul>'
                : '<div class="adm-empty">Nadie está esperando. Los premios que el servidor no paga solo aparecen aquí.</div>') + '</div>' +
            '<div class="adm-card"><div class="adm-card-head"><h3><i class="fa-solid fa-gift"></i> Resueltos</h3></div>' +
            (done.length ? '<ul class="nv-adm-l">' + done.map((p) => '<li><div><b>' + H(p.nick) + '</b><span>' + (p.estado === 'pagado' ? 'Pagado: ' + num(p.ppc) + ' PPC' : 'Rechazado') + (p.resuelto_por ? ' por ' + H(p.resuelto_por) : p.estado === 'pagado' ? ' automáticamente' : '') + '</span></div><small>' + H(when(p.resuelto_at || p.created_at)) + '</small></li>').join('') + '</ul>'
                : '<div class="adm-empty">Todavía no se ha pagado ni rechazado ninguno.</div>') + '</div>';
    }
    async function decide(act, nick, btn) {
        const p = (list || []).find((x) => x.nick === nick); if (!p || btn.disabled) return;
        const pay = act === 'aprobar';
        const ok = await showConfirm(pay ? 'Aprobar premio' : 'Rechazar premio',
            pay ? 'Se le pagan <strong>' + num(p.ppc) + ' PPC</strong> a <strong>' + H(nick) + '</strong> y empieza su x3 de 24 horas.'
                : '<strong>' + H(nick) + '</strong> no recibe el premio y no puede volver a pedirlo.', pay ? 'Aprobar y pagar' : 'Rechazar');
        if (!ok) return;
        const all = box().querySelectorAll('[data-nva]'); all.forEach((b) => { b.disabled = true; });
        try { await apiFetch('POST', PATH + '/' + encodeURIComponent(nick) + '/' + act, {}); say(pay ? 'Premio pagado a ' + nick : 'Premio de ' + nick + ' rechazado'); }
        catch (e) { say(e && e.status === 404 ? 'Ese premio ya estaba resuelto' : why(e), true); }
        await load();
        if (box()) box().querySelectorAll('[data-nva]').forEach((b) => { b.disabled = false; });
    }
    document.addEventListener('click', (e) => {
        const b = e.target.closest && e.target.closest('[data-nva]'); if (!b) return;
        if (b.dataset.nva === 'recargar') load(); else decide(b.dataset.nva, b.dataset.nick, b);
    });

    function after(name, fn) {
        const o = window[name]; if (typeof o !== 'function') return;
        window[name] = function () { const r = o.apply(this, arguments); try { fn.apply(null, arguments); } catch (e) { console.warn('[Navidad admin]', e); } return r; };
    }
    mount();
    after('admShowSection', (s) => { if (s === SEC) load(); });
    after('admRefreshAll', () => load());
    window.NavidadAdmin = { load };
})();
