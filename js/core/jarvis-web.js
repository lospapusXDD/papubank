/* PapusBank · Lo que el dueño cambia hablándole al PapusBot (js/core/jarvis-web.js)
   Lee GET /api/v4/jarvis/web cada minuto → { apagadas: ['casino'], aviso: { id, texto } | null }
     · apagadas: esas secciones no se ven en el menú ni se abren (se vuelven a ver cuando él dice "pon el casino")
     · aviso: una barra arriba de la sección, que cada persona puede cerrar
   Solo muestra y esconde: no cambia datos. Si el servidor no contesta o la ruta no existe, todo queda como siempre.
   Servidor: backend-patches/routes/jarvis_v4.js · docs/jarvis-especificacion-backend.md */
(function () {
    'use strict';
    const FIJAS = ['dashboard', 'transfer', 'history', 'perfil', 'verificacion', 'admin', 'vault', 'mensajes', 'deudas'];
    const base = () => (typeof API_BASE !== 'undefined' ? API_BASE : 'https://papusbank.serveousercontent.com/api');
    let off = new Set(), aviso = null, timer = null;

    function estilo() {
        let el = document.getElementById('pb-jarvis-css');
        if (!el) { el = document.createElement('style'); el.id = 'pb-jarvis-css'; document.head.appendChild(el); }
        const css = [...off].map((p) => `#nav-${p},[data-go="${p}"],[onclick*="showPage('${p}')"]{display:none !important}`).join('\n');
        if (el.textContent !== css) el.textContent = css;
    }
    function barra() {
        let el = document.getElementById('pb-jarvis-aviso');
        let cerrado = null; try { cerrado = localStorage.getItem('pb_jarvis_aviso'); } catch (e) {}
        const page = document.querySelector('.page');
        if (!aviso || cerrado === aviso.id || !page) { if (el) el.remove(); return; }
        if (el && el.dataset.id === aviso.id) return;
        if (el) el.remove();
        el = document.createElement('div');
        el.id = 'pb-jarvis-aviso'; el.dataset.id = aviso.id; el.setAttribute('role', 'status');
        el.style.cssText = 'display:flex;align-items:center;gap:12px;margin:12px 16px;padding:12px 14px;border-radius:14px;border:1px solid var(--secondary);background:rgba(0,0,0,.35);font-size:14px;line-height:1.45';
        const i = document.createElement('i'); i.className = 'fa-solid fa-bullhorn'; i.setAttribute('aria-hidden', 'true'); i.style.color = 'var(--secondary)';
        const t = document.createElement('span'); t.textContent = aviso.texto; t.style.cssText = 'flex:1;min-width:0;overflow-wrap:anywhere';
        const b = document.createElement('button'); b.type = 'button'; b.className = 'btn-icon'; b.setAttribute('aria-label', 'Cerrar aviso'); b.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        b.addEventListener('click', () => { try { localStorage.setItem('pb_jarvis_aviso', el.dataset.id); } catch (e) {} el.remove(); });
        el.append(i, t, b);
        page.parentNode.insertBefore(el, page);
    }
    function aplicar(v) {
        const lista = Array.isArray(v && v.apagadas) ? v.apagadas : [];
        off = new Set(lista.filter((p) => typeof p === 'string' && /^[a-z0-9]{2,24}$/.test(p) && !FIJAS.includes(p)));
        const a = v && v.aviso;
        aviso = a && typeof a.texto === 'string' && a.texto.trim() && a.id ? { id: String(a.id), texto: a.texto.slice(0, 220) } : null;
        estilo(); barra();
        const act = document.querySelector('.page.active');
        if (act && off.has(act.id.replace(/^page-/, ''))) window.showPage('dashboard');
    }
    function envolver() {
        const orig = window.showPage;
        if (typeof orig !== 'function' || orig.__jarvis) return;
        const w = function (id) {
            if (off.has(id)) {
                if (typeof showToast === 'function') showToast('Esta sección está apagada por ahora', 'var(--danger)');
                if (document.querySelector('.page.active')) return;
                id = 'dashboard';
            }
            return orig.apply(this, [id].concat([].slice.call(arguments, 1)));
        };
        w.__jarvis = true; window.showPage = w;
    }
    async function leer() {
        clearTimeout(timer);
        let espera = 60000;
        if (!document.hidden) {
            try {
                const c = new AbortController(); const t = setTimeout(() => c.abort(), 10000);
                const r = await fetch(base() + '/v4/jarvis/web', { signal: c.signal, cache: 'no-store' }); 
                if (r.ok) aplicar(await r.json()); else if (r.status === 404) espera = 15 * 60000;
                clearTimeout(t);
            } catch (e) { /* sin conexión: se queda lo último que se supo */ }
        }
        timer = setTimeout(leer, espera);
    }
    function init() { envolver(); leer(); document.addEventListener('visibilitychange', () => { if (!document.hidden) leer(); }); }
    window.PBJarvis = { aplicar, leer };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true }); else init();
})();
