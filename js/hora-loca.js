/* PapusBank · La Hora Loca — js/hora-loca.js + css/hora-loca.css
   Multiplicador para todos que cambia cada hora, en misiones y logros. El número, las horas y la meta los dice el servidor
   (GET /api/v4/hora-loca); esta web solo los muestra. Si esa ruta no existe o el evento está apagado, no aparece nada.
   PARA QUITARLA: borrar js/hora-loca.js y css/hora-loca.css y sus 2 líneas en index.html. */
(function () {
    'use strict';
    if (window.HoraLoca) return;
    const RUTA = '/v4/hora-loca', HORA = 3600000;
    const $ = (id) => document.getElementById(id);
    const me = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || null;
    const lite = () => document.documentElement.classList.contains('pb-lite') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    const fmt = (o) => new Intl.DateTimeFormat('es-CO', Object.assign({ timeZone: 'America/Bogota' }, o));
    const enHora = fmt({ hour: 'numeric', minute: '2-digit', hour12: true }), enDia = fmt({ weekday: 'long' }), soloHora = fmt({ hour: 'numeric', hour12: true });
    const hora = (t) => enHora.format(t).replace(/\s*([ap])\.?\s*m\.?/i, (_, x) => ' ' + x.toUpperCase() + 'M');
    const corta = (t) => soloHora.format(t).replace(/\s*([ap])\.?\s*m\.?/i, (_, x) => ' ' + x.toLowerCase() + 'm');
    const reloj = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)), p = (n) => String(n).padStart(2, '0'), h = Math.floor(s / 3600); return (h ? h + ':' : '') + p(Math.floor(s / 60) % 60) + ':' + p(s % 60); };
    const num = (v, a, b) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : null; };

    let st = null, desfase = 0, prox = 0, pidiendo = false, antes = null;
    const ya = () => Date.now() + desfase;

    /** Solo números y fechas: nada de lo que llega se pinta como texto. */
    function limpiar(v) {
        if (!v || !['pronto', 'activo', 'terminado'].includes(v.estado) || !Array.isArray(v.horas)) return null;
        const inicio = Date.parse(v.inicio), fin = Date.parse(v.fin); if (!(fin > inicio)) return null;
        const m = v.meta && num(v.meta.objetivo, 1, 1e6);
        return {
            estado: v.estado, inicio, fin, hasta: Date.parse(v.hasta) || null, mult: v.mult == null ? null : num(v.mult, 1, 5),
            horas: v.horas.slice(0, 24).map((h, i) => ({ desde: inicio + i * HORA, tipo: ['fija', 'final'].includes(h && h.tipo) ? h.tipo : 'azar', mult: h && h.mult != null ? num(h.mult, 1, 5) : null })),
            meta: m ? { objetivo: m, llevan: num(v.meta.llevan, 0, 1e6) || 0, cumplida: v.meta.cumplida === true, horas: num(v.meta.horas, 1, 24) || 3 } : null
        };
    }
    async function pedir() {
        if (pidiendo || !me() || typeof apiFetch !== 'function') return;
        pidiendo = true; prox = Date.now() + 3 * 60000;
        try {
            try { delete window._apiCache['GET:' + RUTA]; } catch (e) {}
            const t0 = Date.now(), v = await apiFetch('GET', RUTA), srv = Date.parse(v && v.ahora);
            if (srv) desfase = srv - (t0 + Date.now()) / 2;
            st = limpiar(v);
            if (!st) prox = Date.now() + 15 * 60000;
        } catch (e) {
            if (e && e.status === 404) { st = null; prox = Date.now() + 15 * 60000; } else prox = Date.now() + 60000; // sin conexión: se queda lo último y reintenta
        } finally { pidiendo = false; pintar(); }
    }

    const visible = () => !!st && !!me() && (st.estado !== 'terminado' || ya() < st.fin + 12 * HORA);
    const indice = () => Math.floor((ya() - st.inicio) / HORA);

    /** La hora que viene solo se adelanta si ya es segura: una fija, o las últimas con el reto cumplido. */
    function sigue() {
        const h = st.horas[indice() + 1];
        if (!h) return 'Es la última hora.';
        return h.tipo === 'fija' || (h.tipo === 'final' && st.meta && st.meta.cumplida) ? 'Después viene x5.' : 'Después sale otro número.';
    }
    function textos() {
        const t = ya();
        if (st.estado === 'pronto') return { n: '?', h: 'Viene La Hora Loca', p: 'Empieza el ' + enDia.format(st.inicio) + ' a las ' + hora(st.inicio) + ' y dura ' + st.horas.length + ' horas. Cada hora sale un multiplicador distinto para todo el clan.', c: 'Empieza en', a: st.inicio };
        if (st.estado === 'terminado') return { n: '', h: 'Se acabó La Hora Loca', p: 'Así salieron las ' + st.horas.length + ' horas. Gracias por el ruido, papus.' };
        if (!st.hasta || t >= st.hasta) return { n: '?', h: 'La Hora Loca', p: 'Está saliendo el número de esta hora…' };
        return { n: 'x' + st.mult, h: 'La Hora Loca', p: 'Las misiones y los logros pagan <b>x' + st.mult + '</b> hasta las ' + hora(st.hasta) + '. ' + sigue(), c: st.hasta >= st.fin ? 'Se acaba en' : 'Cambia en', a: st.hasta };
    }
    function celdas() {
        const k = st.estado === 'activo' ? indice() : st.estado === 'terminado' ? 99 : -1;
        return st.horas.map((h, i) => {
            const on = i === k, paso = i < k, m = on && st.mult ? st.mult : h.mult;
            const que = m ? 'x' + m : paso ? '·' : '?';
            const voz = corta(h.desde) + ': ' + (m ? 'x' + m : paso ? 'sin dato' : h.tipo === 'final' ? 'sorpresa, o x5 si se cumple el reto' : 'sorpresa') + (on ? ', ahora' : '');
            return '<li class="hl-c' + (m ? ' hl-m' + m : '') + (on ? ' hl-on' : paso ? ' hl-paso' : '') + (h.tipo === 'final' ? ' hl-final' : '') + '"' + (on ? ' aria-current="time"' : '') + '><span class="hl-sr">' + voz + '</span><b aria-hidden="true">' + que + '</b><i aria-hidden="true">' + corta(h.desde) + '</i></li>';
        }).join('');
    }
    function reto() {
        const m = st.meta; if (!m) return '';
        const pct = Math.min(100, Math.round(m.llevan * 100 / m.objetivo)), ult = 'las últimas ' + m.horas + ' horas', n = Math.max(0, m.objetivo - m.llevan);
        const txt = st.estado === 'terminado' ? (m.cumplida ? 'El clan lo logró: ' + ult + ' fueron en x5.' : 'Esta vez no se alcanzó.')
            : st.estado === 'pronto' ? 'Si entre todos reclaman ' + m.objetivo + ' misiones, ' + ult + ' van en x5.'
            : m.cumplida ? '¡Cumplido! ' + ult[0].toUpperCase() + ult.slice(1) + ' van en x5.'
            : (n === 1 ? 'Falta 1 misión reclamada' : 'Faltan ' + n + ' misiones reclamadas') + ' para que ' + ult + ' vayan en x5.';
        return '<div class="hl-reto"><div class="hl-reto-t"><strong>Reto de clan</strong><span>' + m.llevan + ' de ' + m.objetivo + '</span></div>' +
            '<div class="hl-barra" role="progressbar" aria-label="Reto de clan" aria-valuemin="0" aria-valuemax="' + m.objetivo + '" aria-valuenow="' + Math.min(m.llevan, m.objetivo) + '"><i style="width:' + pct + '%"></i></div><p>' + txt + '</p></div>';
    }
    function pintar() {
        const host = document.querySelector('#page-dashboard .page-inner'); let el = $('hora-loca');
        if (!host || !visible()) { if (el) el.remove(); antes = null; return; }
        const t = textos(), firma = JSON.stringify([st.estado, t, st.horas, st.meta, st.estado === 'activo' ? indice() : 0]);
        if (!el) { el = document.createElement('section'); el.id = 'hora-loca'; el.setAttribute('aria-labelledby', 'hl-t'); host.insertBefore(el, host.firstChild); }
        else if (host.firstChild !== el && !($('nv-aviso') && host.firstChild === $('nv-aviso'))) host.insertBefore(el, host.firstChild);
        if (el.dataset.firma !== firma) {
            const foco = el.contains(document.activeElement), x = el.querySelector('.hl-horas'), pos = x ? x.scrollLeft : null;
            el.dataset.firma = firma; el.className = 'hl hl-' + st.estado + (t.n && t.n !== '?' ? ' hl-m' + st.mult : '');
            el.innerHTML = '<div class="hl-tope">' + (t.n ? '<div class="hl-n" aria-hidden="true"><span>' + t.n + '</span></div>' : '') +
                '<div class="hl-txt"><h3 id="hl-t">' + t.h + '</h3><p>' + t.p + '</p>' + (t.a ? '<p class="hl-falta">' + t.c + ' <b data-hl-reloj></b></p>' : '') + '</div>' +
                (st.estado === 'activo' ? '<button type="button" class="hl-btn" data-hl-ir>Ver mis misiones</button>' : '') + '</div>' +
                '<ol class="hl-horas" tabindex="0" aria-label="Las horas del evento">' + celdas() + '</ol>' + reto() +
                (st.estado === 'terminado' ? '' : '<p class="hl-nota">Vale en misiones y logros. Si tienes el x3 de Navidad no se suman: cuenta el más alto.</p>') +
                '<div class="hl-sr" role="status" id="hl-voz"></div>';
            const caja = el.querySelector('.hl-horas'), on = el.querySelector('.hl-on');
            if (pos !== null && antes === (st.estado === 'activo' ? indice() : -1)) caja.scrollLeft = pos; else if (on) caja.scrollLeft = Math.max(0, on.offsetLeft - caja.clientWidth / 2 + on.offsetWidth / 2);
            if (foco && el.querySelector('[data-hl-ir]')) el.querySelector('[data-hl-ir]').focus({ preventScroll: true });
        }
        const k = st.estado === 'activo' && t.n !== '?' ? indice() : -1;
        if (k >= 0 && antes !== null && antes !== k) estrena(el);
        if (k >= 0 || antes === null) antes = k;
        tic();
    }
    /** La hora cambió con la web abierta: el número entra girando y, si es x5, cae confeti. */
    function estrena(el) {
        const v = $('hl-voz'); if (v) v.textContent = 'Nueva hora: x' + st.mult;
        if (lite()) return;
        const n = el.querySelector('.hl-n'); if (n) { n.classList.remove('hl-gira'); void n.offsetWidth; n.classList.add('hl-gira'); }
        if (st.mult === 5 && typeof window.confetti === 'function' && !document.hidden && $('page-dashboard').classList.contains('active')) window.confetti({ particleCount: 110, spread: 90, startVelocity: 34, origin: { y: 0.3 }, colors: ['#ff4fa3', '#ffd23f', '#35e0c4'], zIndex: 100001, disableForReducedMotion: true });
    }
    function tic() { const e = document.querySelector('[data-hl-reloj]'); if (!e || !st) return; const a = st.estado === 'pronto' ? st.inicio : st.hasta, d = a - ya(); e.textContent = d > 48 * HORA ? Math.floor(d / (24 * HORA)) + ' días' : reloj(d); }

    let espera = 0;
    function beat() {
        if (!me()) { if (st) { st = null; pintar(); } prox = 0; return; }
        if (document.hidden) return;
        const t = ya(), corte = st && (st.estado === 'pronto' ? st.inicio : st.estado === 'activo' ? st.hasta : null);
        if (corte && t >= corte) { // cambió la hora: pide el número nuevo, con un ratico al azar para no llegar todos a la vez
            if (st.estado === 'activo') pintar();
            if (!espera) espera = Date.now() + 400 + Math.random() * 2200;
            if (Date.now() >= espera && !pidiendo) { espera = Date.now() + 5000; pedir().then(() => { if (st && (!corte || (st.hasta || st.inicio) !== corte)) espera = 0; }); }
            return;
        }
        if (Date.now() >= prox) pedir();
        tic();
    }
    function init() {
        document.addEventListener('click', (e) => {
            if (!e.target.closest) return;
            if (e.target.closest('[data-claim]') && st) prox = Math.min(prox, Date.now() + 2500); // al reclamar una misión, el reto se mueve
            if (!e.target.closest('[data-hl-ir]')) return;
            if (typeof window.showPage === 'function') window.showPage('pbw');
            if (window.PapuMax && PapuMax.openTab) PapuMax.openTab('social');
        });
        document.addEventListener('visibilitychange', () => { if (!document.hidden) beat(); });
        setInterval(beat, 1000); setTimeout(beat, 1500);
    }
    window.HoraLoca = { pedir, get estado() { return st; } };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
