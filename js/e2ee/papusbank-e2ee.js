/* ═══════════════════════════════════════════════════════════
   Cifrado de extremo a extremo en papusbank: mensajes privados,
   chat de pareja y cartas. El núcleo (papu-e2ee.mjs) es el mismo de PapusWhats.
   Apagado mientras el servidor no lo encienda: en ese caso solo se hace una
   consulta y no se baja nada más. Diseño: docs/e2ee-diseno.md
   ═══════════════════════════════════════════════════════════ */
(function () {
    'use strict';
    const VER = '1';
    const RUTA = 'js/e2ee/';
    let cifrado = null, ventanas = null, api = null, nucleo = null;
    let listoPara = '', enCurso = null, ultimaVez = 0;

    const nick = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || '';
    const avisar = (t, c) => { if (typeof showToast === 'function') showToast(t, c || '#ffaa00'); };

    async function pedir(metodo, ruta, cuerpo) {
        const p = ruta.replace(/^\/api/, '');
        if (metodo === 'GET' && window._apiCache) delete window._apiCache['GET:' + p];
        return window.apiFetch(metodo, p, cuerpo);
    }
    async function hayClaveAqui(n) {
        try {
            if (indexedDB.databases) { const l = await indexedDB.databases(); if (!l.some((d) => d.name === 'papu-e2ee')) return false; }
            const caja = nucleo ? nucleo.almacenIndexedDB() : null;
            return caja ? !!(await caja.leer('identidad', n.toLowerCase())) : true; // hay base: mejor cargar y mirar
        } catch (e) { return false; }
    }
    async function cargar() {
        if (cifrado) return;
        const base = new URL(RUTA, document.baseURI).href;
        const [n, ui, openpgp] = await Promise.all([import(base + 'papu-e2ee.mjs?v=' + VER), import(base + 'papu-e2ee-ui.mjs?v=' + VER), import(new URL('js/vendor/openpgp.min.mjs?v=6.3.3', document.baseURI).href)]);
        nucleo = n; api = n.apiServidor(pedir);
        const c = n.crearCifrado({ openpgp, almacen: n.almacenIndexedDB(), api });
        ventanas = ui.crearVentanas({ cifrado: c, openpgp, api });
        c.alCambiar(() => { pintarTarjeta(); pintarChatAbierto(); });
        cifrado = c;
    }

    /** Deja todo listo para la cuenta que está adentro. Devuelve true si el cifrado está en uso. */
    function listo() {
        const n = nick();
        if (!n || typeof window.apiFetch !== 'function') return Promise.resolve(false);
        if (listoPara === n && Date.now() - ultimaVez < 300000) { pintarTarjeta(); return Promise.resolve(!!cifrado); }
        if (enCurso) return enCurso;
        enCurso = (async () => {
            try {
                if (!cifrado) {
                    let e = null;
                    try { e = await pedir('GET', '/api/v4/e2ee/estado'); } catch (x) { e = null; }
                    if (!(e && (e.encendido || e.clave)) && !(await hayClaveAqui(n))) { if (e) { listoPara = n; ultimaVez = Date.now(); } return false; }
                    await cargar();
                }
                await cifrado.iniciar(n);
                listoPara = n; ultimaVez = Date.now();
                pintarTarjeta();
                return true;
            } catch (x) {
                console.warn('[cifrado]', x && x.message);
                // Si ya hay clave en este equipo no se puede seguir como si nada: cifrar() lo va a frenar.
                return !!cifrado;
            } finally { enCurso = null; }
        })();
        return enCurso;
    }

    /** Cifra si el chat ya puede ir cifrado. Lanza error si algo no cuadra: nunca baja a texto normal. */
    async function paraMandar(con, texto, etiqueta) {
        const activo = await listo();
        if (!activo) {
            if (await hayClaveAqui(nick())) throw new Error('No pude cargar el cifrado. Revisa tu conexión y prueba otra vez.');
            return texto;
        }
        try { return (await cifrado.cifrar({ tipo: 'dm', con }, texto, { etiqueta: etiqueta || '' })).texto; } catch (e) {
            if (e && e.codigo === 'pausado') resolver(e.motivo, (e.quienes || [])[0] || con);
            throw e;
        }
    }
    function resolver(motivo, con) {
        if (!ventanas) return;
        if (motivo === 'cambio') ventanas.abrirContacto(con); else if (motivo === 'yo') ventanas.abrirPanel();
    }

    /** Para mostrar: de un mensaje JSON de PapusWhats saca el texto que se puede leer. */
    function legible(t) {
        if (t.charAt(0) !== '{') return t;
        try {
            const j = JSON.parse(t);
            if (!j || typeof j !== 'object' || typeof j.kind !== 'string') return t;
            const cosa = { image: '📷 Foto', video: '🎬 Video', voice: '🎙️ Nota de voz', file: '📄 Archivo', reaction: '', vote: '', edit: '' }[j.kind];
            if (cosa === '') return '';
            return cosa ? cosa + ' (ábrelo en PapusWhats)' : String(j.body || '');
        } catch (e) { return t; }
    }

    /**
     * Abre lo que venga cifrado. filas: [{ id, de, para, texto, creado }] → el mismo orden,
     * con { texto, estado, cifrado }. Lo que no está cifrado queda igual.
     */
    async function abrir(filas) {
        const yo = nick().toLowerCase();
        const activo = await listo();
        const hay = filas.some((f) => String(f.texto || '').includes('"e2ee"'));
        if (!activo || !cifrado) return filas.map((f) => (hay && String(f.texto || '').includes('"e2ee"') ? { ...f, texto: '🔒 Mensaje cifrado', estado: 'cerrado', cifrado: true } : { ...f, estado: 'normal', cifrado: false }));
        return Promise.all(filas.map(async (f) => {
            const con = String(f.de).toLowerCase() === yo ? f.para : f.de;
            try {
                const r = await cifrado.leer({ tipo: 'dm', con }, f);
                const eraSobre = !!nucleo.verSobre(f.texto);
                return { ...f, texto: r.texto, estado: r.estado, cifrado: eraSobre };
            } catch (e) { return { ...f, texto: '🔒 No pude abrir este mensaje', estado: 'cerrado', cifrado: true }; }
        }));
    }
    const MARCA = { plano: '🔓 Llegó sin cifrar', clave_nueva: '⚠️ Clave nueva sin comprobar' };
    const marca = (estado) => MARCA[estado] || '';

    // ─────────── lo que se ve ───────────
    async function pintarLinea(caja, con) {
        if (!caja) return;
        if (!(await listo())) { caja.replaceChildren(); return; }
        const e = await cifrado.estadoChat({ tipo: 'dm', con });
        if (e.motivo === 'apagado' && !e.fijo) { caja.replaceChildren(); return; }
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'e2-linea is-' + e.modo;
        b.textContent = e.modo === 'cifrado' ? '🔒 Cifrado: lo nuevo solo lo leen ustedes dos' : e.modo === 'pausado' ? '⚠️ En pausa: toca para revisar' : e.motivo === 'yo' ? '🔓 Sin cifrar: toca para activarlo' : `🔓 Sin cifrar: ${con} no lo ha activado`;
        b.onclick = () => (e.modo === 'pausado' ? (e.motivo === 'cambio' ? ventanas.abrirContacto(con) : ventanas.abrirPanel()) : e.motivo === 'yo' ? ventanas.abrirPanel() : ventanas.abrirContacto(con)).then(() => pintarLinea(caja, con));
        caja.replaceChildren(b);
    }
    function cajaLinea(id, antesDe) {
        let c = document.getElementById(id);
        if (!c && antesDe && antesDe.parentNode) { c = document.createElement('div'); c.id = id; c.className = 'e2-caja'; antesDe.parentNode.insertBefore(c, antesDe); }
        return c;
    }
    function pintarChatAbierto() {
        const m = document.getElementById('pm-modal');
        if (m && m.classList.contains('active') && window._pmPartner) pintarLinea(cajaLinea('e2-pm', document.getElementById('pm-modal-body')), window._pmPartner);
    }
    function pintarPareja(con) {
        const caja = document.getElementById('flores-chat-messages');
        if (caja && con) pintarLinea(cajaLinea('e2-pareja', caja), con);
    }
    function pintarTarjeta() {
        const pag = document.querySelector('#page-mensajes .page-inner');
        if (!pag || !cifrado) return;
        const i = cifrado.info();
        let t = document.getElementById('e2-tarjeta');
        if (i.estado === 'apagado') { if (t) t.remove(); return; }
        const admin = typeof checkAdminPermission === 'function' && !!checkAdminPermission();
        const como = i.nick + '|' + i.estado + '|' + admin;
        if (t && t.dataset.como === como) return;
        if (!t) { t = document.createElement('div'); t.id = 'e2-tarjeta'; t.className = 'glass-card e2-tarjeta'; pag.prepend(t); }
        const T = {
            sin_activar: ['Cifra tus chats privados', 'Para que solo los lean tú y con quien hablas.', 'Activar'],
            falta_codigo: ['Este equipo no puede abrir tus chats', 'Escribe tu código de recuperación.', 'Escribir código'],
            otra_clave: ['Cambiaste tu clave en otro equipo', 'Escribe el código nuevo para seguir aquí.', 'Escribir código'],
            activo: ['Tus chats privados van cifrados', 'Con quienes también lo activaron.', 'Ver']
        }[i.estado];
        const d = document.createElement('div');
        const h = document.createElement('strong'); h.textContent = '🔒 ' + T[0];
        const s = document.createElement('span'); s.textContent = T[1];
        d.append(h, s);
        const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + (i.estado === 'activo' ? 'btn-secondary' : 'btn-primary'); b.textContent = T[2];
        b.onclick = () => ventanas.abrirPanel().then(() => { if (typeof loadInbox === 'function' && document.getElementById('page-mensajes')?.classList.contains('active')) loadInbox(); });
        t.dataset.como = como;
        t.replaceChildren(d, b);
        if (admin) {
            const r = document.createElement('button'); r.type = 'button'; r.className = 'btn btn-secondary'; r.textContent = 'Mensajes reportados'; r.onclick = () => ventanas.abrirReportes(); t.append(r);
        }
    }

    window.PBCifrado = { listo, paraMandar, abrir, legible, marca, pintarLinea, cajaLinea, pintarChatAbierto, pintarPareja, avisar, abrirPanel: async () => { if (await listo()) ventanas.abrirPanel(); } };
})();
