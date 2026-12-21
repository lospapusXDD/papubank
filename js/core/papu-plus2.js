/* ═══════════════════════════════════════════════════════════════════════
   PapuPlus 2 — «Mi Banco+»: 10 funciones nuevas para PapusBank (dic-2026)
   1. Pedir PPC (solicitudes de pago)          /v4/requests
   2. Dividir una cuenta entre varios          /v4/splits
   3. Pagos programados y recurrentes          /v4/scheduled-transfers
   4. Alcancía por redondeo                    /v4/roundup
   5. Categorías y presupuesto del mes         /v4/tx/:id/category, /v4/budget
   6. Extracto del mes (CSV y PDF)             /v4/statement
   7. Comprobante verificable (?recibo=CODE)   /v4/receipts
   8. Sesiones abiertas                        /v4/auth/sessions
   9. PIN para envíos grandes + límite diario  /v4/security (+ reintento con PIN)
  10. Reembolsos                               /v4/refunds

   Las reglas de dinero viven en el servidor (ver la especificación del reto 2).
   Si una ruta todavía no existe (404 de Express) la pantalla lo dice y no rompe nada.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    // ─────────────── utilidades ───────────────
    const NICK_RE = /^[A-Za-z0-9_.\-áéíóúÁÉÍÓÚñÑüÜ]{1,40}$/;
    const CODE_RE = /^[A-HJ-NP-Z2-9]{10}$/;
    const H = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const int = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.floor(n) : 0; };
    const ppc = (n) => int(n).toLocaleString('es') + ' PPC';
    const me = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || null;
    const toast = (msg, color) => { if (typeof showToast === 'function') showToast(msg, color); };
    const OK = 'var(--secondary)', BAD = 'var(--danger)', WARN = 'var(--gold)';
    const TZ = 'America/Bogota';
    const fmtDate = (v, withTime) => {
        const d = new Date(v);
        if (isNaN(d)) return '';
        const o = { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' };
        if (withTime !== false) { o.hour = '2-digit'; o.minute = '2-digit'; }
        return d.toLocaleString('es-CO', o);
    };
    const monthNow = () => {
        const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).formatToParts(new Date());
        return p.find((x) => x.type === 'year').value + '-' + p.find((x) => x.type === 'month').value;
    };
    const txFrom = (tx) => tx.from_nick ?? tx.from;
    const txTo = (tx) => tx.to_nick ?? tx.to;
    const txTime = (tx) => { const t = new Date(tx.created_at ?? tx.timestamp).getTime(); return isNaN(t) ? 0 : t; };
    const isTransfer = (tx) => String(tx.type || 'Transferencia').toLowerCase().startsWith('transfer');
    const listOf = (d, key) => Array.isArray(d) ? d : (d && (d[key] || d.items || Object.values(d).find(Array.isArray))) || [];

    const CATEGORIES = [
        ['comida', '🍔 Comida'], ['juegos', '🎮 Juegos'], ['tienda', '🛍️ Tienda'], ['regalos', '🎁 Regalos'],
        ['deudas', '💳 Deudas'], ['ahorro', '🐷 Ahorro'], ['pareja', '💞 Pareja'], ['otros', '📦 Otros']
    ];
    const catLabel = (c) => (CATEGORIES.find((x) => x[0] === c) || [c, '🏷️ ' + c])[1];

    // Errores: el 404 HTML de Express (ruta inexistente) llega como «API error 404»
    function notReady(e) { return !!(e && e.status === 404 && /API error 404/.test(String(e.message))); }
    function errMsg(e) {
        if (notReady(e)) return 'Esta función se está activando en el servidor. Prueba en un rato.';
        if (e && e.status === 0) return 'Sin conexión al servidor';
        return (e && e.message) || 'Algo falló';
    }
    async function api(method, path, body) {
        if (typeof apiFetch !== 'function') throw new Error('Sin conexión al servidor');
        return apiFetch(method, path, body);
    }
    // GET sin la caché de 60 s del puente (las listas tienen que verse al día)
    function fresh(path) {
        try { delete window._apiCache['GET:' + path]; } catch (e) {}
        return api('GET', path);
    }

    // Evita dobles clics: el botón queda desactivado mientras corre su propia petición
    async function busy(btn, fn) {
        if (btn && btn.disabled) return;
        if (btn) btn.disabled = true;
        try { return await fn(); }
        finally { if (btn) btn.disabled = false; }
    }

    // ─────────────── ventanas (confirmar, PIN) ───────────────
    function modal(html, label) {
        const wrap = document.createElement('div');
        wrap.className = 'pbp-modal pbx-modal';
        wrap.innerHTML = '<div class="pbp-modal-card glass-card" role="dialog" aria-modal="true" aria-label="' + H(label || 'Ventana') + '">' + html + '</div>';
        document.body.appendChild(wrap);
        return wrap;
    }
    function ask(text, okLabel) {
        return new Promise((resolve) => {
            const w = modal('<p class="pbx-ask">' + text + '</p><div class="pbp-actions">' +
                '<button type="button" class="btn btn-primary" data-ok>' + H(okLabel || 'Confirmar') + '</button>' +
                '<button type="button" class="btn btn-secondary" data-no>Cancelar</button></div>', 'Confirmar');
            const done = (v) => { w.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
            const onKey = (e) => { if (e.key === 'Escape') done(false); };
            document.addEventListener('keydown', onKey);
            w.addEventListener('click', (e) => {
                if (e.target === w || e.target.closest('[data-no]')) done(false);
                else if (e.target.closest('[data-ok]')) done(true);
            });
            setTimeout(() => w.querySelector('[data-ok]').focus(), 30);
        });
    }
    function askPin(message) {
        return new Promise((resolve) => {
            const w = modal('<div class="pbp-modal-head"><h3><i class="fa-solid fa-key"></i> PIN de seguridad</h3></div>' +
                '<p class="pbp-muted">' + H(message) + '</p>' +
                '<input class="form-control pbx-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="••••" aria-label="PIN">' +
                '<div class="pbp-actions"><button type="button" class="btn btn-primary" data-ok>Confirmar</button>' +
                '<button type="button" class="btn btn-secondary" data-no>Cancelar</button></div>', 'PIN de seguridad');
            const input = w.querySelector('input');
            const done = (v) => { w.remove(); resolve(v); };
            const submit = () => {
                const v = input.value.trim();
                if (!/^\d{4,6}$/.test(v)) { input.classList.add('pbx-bad'); input.focus(); return; }
                done(v);
            };
            input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') done(null); });
            w.addEventListener('click', (e) => {
                if (e.target === w || e.target.closest('[data-no]')) done(null);
                else if (e.target.closest('[data-ok]')) submit();
            });
            setTimeout(() => input.focus(), 30);
        });
    }

    // ═══════════════ 9. PIN: reintento automático en cualquier envío ═══════════════
    // Si el servidor responde 403 {pin_required:true}, se pide el PIN y se repite la
    // misma petición con {pin}. Funciona para la transferencia normal y para Mi Banco+.
    function installPinRetry() {
        const orig = window.apiFetch;
        if (typeof orig !== 'function' || orig.__pbx) return;
        const wrapped = async function (method, path, body) {
            try { return await orig(method, path, body); }
            catch (e) {
                const needsPin = (x) => x && x.status === 403 && x.data && x.data.pin_required;
                if (!needsPin(e) || method === 'GET' || !body || typeof body !== 'object') throw e;
                let err = e;
                for (let i = 0; i < 5; i++) {
                    if (err.data && err.data.locked_until) { toast('PIN bloqueado hasta ' + fmtDate(err.data.locked_until), BAD); throw err; }
                    const first = i === 0 && !('pin' in body);
                    const pin = await askPin(first ? 'Este envío necesita tu PIN.' : (err.message || 'PIN incorrecto') + '. Intenta otra vez.');
                    if (!pin) { const c = new Error('Envío cancelado'); c.status = 499; c.canceled = true; throw c; }
                    try { return await orig(method, path, Object.assign({}, body, { pin })); }
                    catch (e2) { if (!needsPin(e2)) throw e2; err = e2; }
                }
                throw err;
            }
        };
        wrapped.__pbx = true;
        window.apiFetch = wrapped;
    }

    // ─────────────── nicks para autocompletar ───────────────
    let nickCache = null;
    async function loadNicks() {
        if (nickCache) return nickCache;
        try {
            const d = await api('GET', '/users');
            const arr = listOf(d, 'users');
            nickCache = arr.map((u) => u.nick || u.id).filter((n) => n && NICK_RE.test(n) && n !== me()).sort((a, b) => a.localeCompare(b));
        } catch (e) { nickCache = []; }
        return nickCache;
    }
    async function fillDatalist() {
        let dl = document.getElementById('pbx-nicks');
        if (!dl) { dl = document.createElement('datalist'); dl.id = 'pbx-nicks'; document.body.appendChild(dl); }
        if (dl.childElementCount) return;
        const nicks = await loadNicks();
        dl.innerHTML = nicks.map((n) => '<option value="' + H(n) + '">').join('');
    }
    function cleanNick(v) {
        const n = String(v || '').trim().replace(/^@/, '');
        return NICK_RE.test(n) ? n : null;
    }

    // ═══════════════ PÁGINA «MI BANCO+» ═══════════════
    const TABS = [
        ['requests', 'fa-hand-holding-dollar', 'Pedir PPC'],
        ['split', 'fa-people-group', 'Dividir'],
        ['scheduled', 'fa-calendar-check', 'Programados'],
        ['roundup', 'fa-piggy-bank', 'Alcancía'],
        ['budget', 'fa-chart-simple', 'Presupuesto'],
        ['statement', 'fa-file-invoice', 'Extracto'],
        ['refunds', 'fa-rotate-left', 'Reembolsos'],
        ['security', 'fa-shield-halved', 'Seguridad']
    ];
    let currentTab = 'requests';

    function mountPage() {
        if (document.getElementById('page-pbx')) return;
        const hist = document.getElementById('page-history');
        if (!hist) return;
        const sec = document.createElement('section');
        sec.className = 'page';
        sec.id = 'page-pbx';
        sec.innerHTML = '<div class="page-inner"><h2 class="section-title"><i class="fa-solid fa-wand-magic-sparkles"></i> Mi Banco+</h2>' +
            '<div class="pbx-tabs" role="tablist">' + TABS.map(([id, ic, label]) =>
                '<button type="button" role="tab" class="pbx-tab" data-tab="' + id + '" aria-selected="false"><i class="fa-solid ' + ic + '"></i> ' + label +
                (id === 'requests' || id === 'refunds' ? ' <span class="pbx-badge" data-badge="' + id + '" hidden></span>' : '') + '</button>').join('') +
            '</div><div id="pbx-body" class="pbx-body"></div></div>';
        hist.insertAdjacentElement('afterend', sec);
        sec.querySelector('.pbx-tabs').addEventListener('click', (e) => {
            const b = e.target.closest('[data-tab]');
            if (b) openTab(b.dataset.tab);
        });
        const navHist = document.getElementById('nav-history');
        if (navHist && !document.getElementById('nav-pbx')) {
            const a = document.createElement('a');
            a.href = '#';
            a.className = 'sidebar-link';
            a.id = 'nav-pbx';
            a.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i><span>Mi Banco+</span><span class="pbx-badge" data-badge="nav" hidden></span>';
            a.addEventListener('click', (e) => { e.preventDefault(); if (typeof showPage === 'function') showPage('pbx'); });
            navHist.insertAdjacentElement('afterend', a);
        }
    }

    function openTab(id) {
        if (!TABS.some((t) => t[0] === id)) id = 'requests';
        currentTab = id;
        document.querySelectorAll('#page-pbx .pbx-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
        const old = document.getElementById('pbx-body');
        if (!old) return;
        // Cuerpo nuevo en cada pestaña: así los oyentes de clic no se acumulan
        const body = old.cloneNode(false);
        old.replaceWith(body);
        body.innerHTML = '<div class="pbx-loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando…</div>';
        const fn = RENDER[id];
        Promise.resolve(fn(body)).catch((e) => { body.innerHTML = '<div class="pbx-empty">' + H(errMsg(e)) + '</div>'; });
    }

    function card(title, inner, icon) {
        return '<div class="glass-card pbx-card"><h3 class="pbx-h"><i class="fa-solid ' + (icon || 'fa-circle') + '"></i> ' + title + '</h3>' + inner + '</div>';
    }
    const field = (label, input) => '<div class="form-group"><label class="form-label">' + label + '</label>' + input + '</div>';
    const nickInput = (id, ph) => '<input class="form-control" id="' + id + '" list="pbx-nicks" autocomplete="off" maxlength="40" placeholder="' + H(ph || 'Nick') + '">';
    const amountInput = (id, ph) => '<input class="form-control" id="' + id + '" type="number" min="1" step="1" inputmode="numeric" placeholder="' + H(ph || 'Monto') + '">';
    const STATUS = {
        pending: ['Pendiente', 'warn'], paid: ['Pagada', 'ok'], declined: ['Rechazada', 'bad'], canceled: ['Cancelada', 'mute'],
        expired: ['Vencida', 'mute'], active: ['Activo', 'ok'], paused: ['En pausa', 'warn'], done: ['Terminado', 'mute'],
        failed: ['Falló', 'bad'], refunded: ['Devuelto', 'ok'], open: ['Abierta', 'warn'], closed: ['Cerrada', 'mute']
    };
    const pill = (s) => { const x = STATUS[s] || [s, 'mute']; return '<span class="pbx-pill ' + x[1] + '">' + H(x[0]) + '</span>'; };

    // ═══════════════ 1. PEDIR PPC ═══════════════
    async function renderRequests(body) {
        fillDatalist();
        const [inc, out] = await Promise.all([fresh('/v4/requests?box=in&status=pending'), fresh('/v4/requests?box=out')]);
        const incoming = listOf(inc, 'requests');
        const outgoing = listOf(out, 'requests').slice(0, 30);
        body.innerHTML =
            card('Pedirle PPC a alguien',
                '<div class="pbx-grid">' + field('A quién', nickInput('pbx-rq-to')) + field('Monto', amountInput('pbx-rq-amount')) + '</div>' +
                field('Concepto (opcional)', '<input class="form-control" id="pbx-rq-note" maxlength="140" placeholder="Ej: la entrada del cine">') +
                '<button type="button" class="btn btn-primary" id="pbx-rq-send"><i class="fa-solid fa-paper-plane"></i> Enviar solicitud</button>', 'fa-hand-holding-dollar') +
            card('Te piden', incoming.length ? incoming.map((r) =>
                '<div class="pbx-row"><div><b>' + H(r.from_nick) + '</b> te pide <b>' + ppc(r.amount) + '</b>' +
                (r.note ? '<div class="pbx-sub">' + H(r.note) + '</div>' : '') + '<div class="pbx-sub">' + fmtDate(r.created_at) + '</div></div>' +
                '<div class="pbx-btns"><button type="button" class="btn btn-primary btn-sm" data-pay="' + int(r.id) + '" data-amount="' + int(r.amount) + '" data-who="' + H(r.from_nick) + '">Pagar</button>' +
                '<button type="button" class="btn btn-secondary btn-sm" data-decline="' + int(r.id) + '">Rechazar</button></div></div>').join('')
                : '<div class="pbx-empty">Nadie te está pidiendo PPC.</div>', 'fa-inbox') +
            card('Lo que pediste', outgoing.length ? outgoing.map((r) =>
                '<div class="pbx-row"><div>A <b>' + H(r.to_nick) + '</b>: ' + ppc(r.amount) + ' ' + pill(r.status) +
                (r.note ? '<div class="pbx-sub">' + H(r.note) + '</div>' : '') + '<div class="pbx-sub">' + fmtDate(r.created_at) + '</div></div>' +
                (r.status === 'pending' ? '<div class="pbx-btns"><button type="button" class="btn btn-secondary btn-sm" data-cancel="' + int(r.id) + '">Cancelar</button></div>' : '') +
                '</div>').join('') : '<div class="pbx-empty">Todavía no has pedido nada.</div>', 'fa-paper-plane');

        body.querySelector('#pbx-rq-send').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const to = cleanNick(body.querySelector('#pbx-rq-to').value);
            const amount = int(body.querySelector('#pbx-rq-amount').value);
            const note = body.querySelector('#pbx-rq-note').value.trim().slice(0, 140);
            if (!to) return toast('Escribe un nick válido', BAD);
            if (to.toLowerCase() === String(me()).toLowerCase()) return toast('No te puedes pedir PPC a ti mismo', BAD);
            if (amount <= 0) return toast('El monto tiene que ser mayor que 0', BAD);
            try { await api('POST', '/v4/requests', { to, amount, note }); toast('Solicitud enviada a ' + to + ' ✅', OK); openTab('requests'); }
            catch (err) { toast(errMsg(err), BAD); }
        }));
        body.addEventListener('click', (e) => {
            const pay = e.target.closest('[data-pay]'), dec = e.target.closest('[data-decline]'), can = e.target.closest('[data-cancel]');
            if (pay) busy(pay, async () => {
                if (!(await ask('¿Pagarle <b>' + ppc(pay.dataset.amount) + '</b> a <b>' + H(pay.dataset.who) + '</b>?', 'Pagar'))) return;
                try { await api('POST', '/v4/requests/' + int(pay.dataset.pay) + '/pay', {}); toast('Pagado ✅', OK); refreshBalance(); openTab('requests'); }
                catch (err) { if (!err.canceled) toast(errMsg(err), BAD); }
            });
            if (dec) busy(dec, async () => {
                try { await api('POST', '/v4/requests/' + int(dec.dataset.decline) + '/decline', {}); toast('Solicitud rechazada', OK); openTab('requests'); }
                catch (err) { toast(errMsg(err), BAD); }
            });
            if (can) busy(can, async () => {
                try { await api('POST', '/v4/requests/' + int(can.dataset.cancel) + '/cancel', {}); toast('Solicitud cancelada', OK); openTab('requests'); }
                catch (err) { toast(errMsg(err), BAD); }
            });
        });
    }

    // ═══════════════ 2. DIVIDIR ═══════════════
    // Reparto igual: floor(total / n); el sobrante lo pone quien crea la división.
    function splitShares(total, people, includeMe) {
        const n = people.length + (includeMe ? 1 : 0);
        if (!n || total <= 0) return {};
        const each = Math.floor(total / n);
        const out = {};
        people.forEach((p) => { out[p] = each; });
        return out;
    }
    async function renderSplit(body) {
        fillDatalist();
        let people = [];
        const d = await fresh('/v4/splits');
        const splits = listOf(d, 'splits');
        body.innerHTML =
            card('Dividir un gasto',
                '<div class="pbx-grid">' + field('Qué fue', '<input class="form-control" id="pbx-sp-title" maxlength="60" placeholder="Ej: pizzas del sábado">') +
                field('Total', amountInput('pbx-sp-total', 'Total en PPC')) + '</div>' +
                field('Con quién', '<div class="pbx-inline">' + nickInput('pbx-sp-nick', 'Añade un nick y Enter') +
                    '<button type="button" class="btn btn-secondary" id="pbx-sp-add">Añadir</button></div><div class="pbx-chips" id="pbx-sp-people"></div>') +
                '<label class="pbx-check"><input type="checkbox" id="pbx-sp-me" checked> Yo también pongo mi parte</label>' +
                '<div class="pbx-preview" id="pbx-sp-preview"></div>' +
                '<button type="button" class="btn btn-primary" id="pbx-sp-go"><i class="fa-solid fa-people-group"></i> Pedir a cada uno</button>', 'fa-people-group') +
            card('Tus divisiones', splits.length ? splits.slice(0, 20).map((s) => {
                const reqs = listOf(s.requests, 'requests');
                const paid = int(s.paid_total);
                const total = int(s.total);
                const pct = total > 0 ? Math.min(100, Math.round(paid * 100 / total)) : 0;
                return '<div class="pbx-row pbx-col"><div><b>' + H(s.title) + '</b> · ' + ppc(total) + ' ' + pill(s.status) + '</div>' +
                    '<div class="pbx-bar"><span style="width:' + pct + '%"></span></div><div class="pbx-sub">Pagado ' + ppc(paid) + '</div>' +
                    '<div class="pbx-chips">' + reqs.map((r) => '<span class="pbx-chip-s">' + H(r.to_nick) + ' ' + ppc(r.amount) + ' ' + pill(r.status) + '</span>').join('') + '</div>' +
                    (s.status === 'open' && String(s.creator).toLowerCase() === String(me()).toLowerCase() ? '<div class="pbx-btns"><button type="button" class="btn btn-secondary btn-sm" data-close-split="' + int(s.id) + '">Cerrar división</button></div>' : '') +
                    '</div>';
            }).join('') : '<div class="pbx-empty">No tienes divisiones todavía.</div>', 'fa-list');

        const nickEl = body.querySelector('#pbx-sp-nick');
        const draw = () => {
            body.querySelector('#pbx-sp-people').innerHTML = people.map((p) =>
                '<span class="pbx-chip-s">' + H(p) + ' <button type="button" data-rm="' + H(p) + '" aria-label="Quitar ' + H(p) + '">×</button></span>').join('');
            const total = int(body.querySelector('#pbx-sp-total').value);
            const incl = body.querySelector('#pbx-sp-me').checked;
            const shares = splitShares(total, people, incl);
            const n = people.length + (incl ? 1 : 0);
            body.querySelector('#pbx-sp-preview').textContent = people.length && total > 0
                ? 'A cada uno le llega una solicitud de ' + ppc(Object.values(shares)[0]) + (incl ? '. Tu parte: ' + ppc(total - Object.values(shares)[0] * (n - 1)) : '') + '.'
                : '';
        };
        const add = () => {
            const n = cleanNick(nickEl.value);
            if (!n) return toast('Nick no válido', BAD);
            if (n.toLowerCase() === String(me()).toLowerCase()) return toast('Tú ya cuentas con la casilla de abajo', WARN);
            if (people.some((p) => p.toLowerCase() === n.toLowerCase())) { nickEl.value = ''; return; }
            if (people.length >= 20) return toast('Máximo 20 personas', BAD);
            people.push(n); nickEl.value = ''; draw();
        };
        body.querySelector('#pbx-sp-add').addEventListener('click', add);
        nickEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
        body.querySelector('#pbx-sp-people').addEventListener('click', (e) => {
            const b = e.target.closest('[data-rm]');
            if (b) { people = people.filter((p) => p !== b.dataset.rm); draw(); }
        });
        body.querySelector('#pbx-sp-total').addEventListener('input', draw);
        body.querySelector('#pbx-sp-me').addEventListener('change', draw);
        body.querySelector('#pbx-sp-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const title = body.querySelector('#pbx-sp-title').value.trim().slice(0, 60);
            const total = int(body.querySelector('#pbx-sp-total').value);
            const includeMe = body.querySelector('#pbx-sp-me').checked;
            if (!title) return toast('Ponle un nombre al gasto', BAD);
            if (total <= 0) return toast('El total tiene que ser mayor que 0', BAD);
            if (!people.length) return toast('Añade al menos una persona', BAD);
            if (Math.floor(total / (people.length + (includeMe ? 1 : 0))) < 1) return toast('El total es muy pequeño para tanta gente', BAD);
            try {
                await api('POST', '/v4/splits', { title, total, participants: people, include_me: includeMe, mode: 'equal' });
                toast('Listo: le llegó la solicitud a cada uno ✅', OK); openTab('split');
            } catch (err) { toast(errMsg(err), BAD); }
        }));
        body.addEventListener('click', (e) => {
            const b = e.target.closest('[data-close-split]');
            if (b) busy(b, async () => {
                if (!(await ask('¿Cerrar la división? Las solicitudes que falten se cancelan.', 'Cerrar'))) return;
                try { await api('POST', '/v4/splits/' + int(b.dataset.closeSplit) + '/close', {}); toast('División cerrada', OK); openTab('split'); }
                catch (err) { toast(errMsg(err), BAD); }
            });
        });
    }

    // ═══════════════ 3. PROGRAMADOS ═══════════════
    const FREQ = { once: 'Una vez', daily: 'Cada día', weekly: 'Cada semana', monthly: 'Cada mes' };
    function localInputValue(date) {
        const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
        return d.toISOString().slice(0, 16);
    }
    async function renderScheduled(body) {
        fillDatalist();
        const d = await fresh('/v4/scheduled-transfers');
        const items = listOf(d, 'items');
        const start = new Date(Date.now() + 10 * 60000);
        body.innerHTML =
            card('Programar un envío',
                '<div class="pbx-grid">' + field('A quién', nickInput('pbx-sc-to')) + field('Monto', amountInput('pbx-sc-amount')) + '</div>' +
                '<div class="pbx-grid">' + field('Cada cuánto', '<select class="form-control" id="pbx-sc-freq">' +
                    Object.entries(FREQ).map(([k, v]) => '<option value="' + k + '">' + v + '</option>').join('') + '</select>') +
                field('Primer envío', '<input class="form-control" id="pbx-sc-start" type="datetime-local" value="' + localInputValue(start) + '">') + '</div>' +
                '<div class="pbx-grid">' + field('Cuántas veces (opcional)', '<input class="form-control" id="pbx-sc-runs" type="number" min="1" max="1000" step="1" placeholder="Sin fin">') +
                field('Concepto (opcional)', '<input class="form-control" id="pbx-sc-note" maxlength="140" placeholder="Ej: mesada">') + '</div>' +
                '<button type="button" class="btn btn-primary" id="pbx-sc-go"><i class="fa-solid fa-calendar-plus"></i> Programar</button>', 'fa-calendar-plus') +
            card('Tus envíos programados', items.length ? items.map((it) =>
                '<div class="pbx-row"><div><b>' + ppc(it.amount) + '</b> a <b>' + H(it.to_nick) + '</b> · ' + H(FREQ[it.freq] || it.freq) + ' ' + pill(it.status) +
                (it.note ? '<div class="pbx-sub">' + H(it.note) + '</div>' : '') +
                (it.status === 'active' || it.status === 'paused' ? '<div class="pbx-sub">Próximo: ' + fmtDate(it.next_run_at) + (it.runs_left != null ? ' · quedan ' + int(it.runs_left) : '') + '</div>' : '') +
                (it.last_error ? '<div class="pbx-sub pbx-warn">' + H(it.last_error) + '</div>' : '') + '</div>' +
                '<div class="pbx-btns">' +
                (it.status === 'active' ? '<button type="button" class="btn btn-secondary btn-sm" data-sc-pause="' + int(it.id) + '">Pausar</button>' : '') +
                (it.status === 'paused' ? '<button type="button" class="btn btn-secondary btn-sm" data-sc-resume="' + int(it.id) + '">Reanudar</button>' : '') +
                (it.status === 'active' || it.status === 'paused' ? '<button type="button" class="btn btn-secondary btn-sm" data-sc-cancel="' + int(it.id) + '">Cancelar</button>' : '') +
                '</div></div>').join('') : '<div class="pbx-empty">No tienes envíos programados.</div>', 'fa-calendar-check');

        body.querySelector('#pbx-sc-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const to = cleanNick(body.querySelector('#pbx-sc-to').value);
            const amount = int(body.querySelector('#pbx-sc-amount').value);
            const freq = body.querySelector('#pbx-sc-freq').value;
            const startVal = body.querySelector('#pbx-sc-start').value;
            const runsRaw = body.querySelector('#pbx-sc-runs').value.trim();
            const note = body.querySelector('#pbx-sc-note').value.trim().slice(0, 140);
            const startAt = new Date(startVal);
            if (!to) return toast('Escribe un nick válido', BAD);
            if (to.toLowerCase() === String(me()).toLowerCase()) return toast('No te puedes enviar a ti mismo', BAD);
            if (amount <= 0) return toast('El monto tiene que ser mayor que 0', BAD);
            if (!FREQ[freq]) return toast('Elige cada cuánto', BAD);
            if (isNaN(startAt) || startAt.getTime() < Date.now() + 60000) return toast('El primer envío tiene que ser al menos en 1 minuto', BAD);
            if (startAt.getTime() > Date.now() + 365 * 864e5) return toast('Máximo un año hacia adelante', BAD);
            const runs = runsRaw ? int(runsRaw) : null;
            if (runsRaw && (runs < 1 || runs > 1000)) return toast('Las veces tienen que ser entre 1 y 1000', BAD);
            const payload = { to, amount, note, freq, start_at: startAt.toISOString() };
            if (runs && freq !== 'once') payload.runs = runs;
            if (!(await ask('Vas a programar <b>' + ppc(amount) + '</b> a <b>' + H(to) + '</b>, ' + H(FREQ[freq].toLowerCase()) + ', desde el ' + H(fmtDate(startAt)) + '. El dinero sale solo en cada fecha.', 'Programar'))) return;
            try { await api('POST', '/v4/scheduled-transfers', payload); toast('Envío programado ✅', OK); openTab('scheduled'); }
            catch (err) { if (!err.canceled) toast(errMsg(err), BAD); }
        }));
        body.addEventListener('click', (e) => {
            const p = e.target.closest('[data-sc-pause]'), r = e.target.closest('[data-sc-resume]'), c = e.target.closest('[data-sc-cancel]');
            const act = (btn, id, method, data, msg) => busy(btn, async () => {
                try { await api(method, '/v4/scheduled-transfers/' + int(id), data); toast(msg, OK); openTab('scheduled'); }
                catch (err) { toast(errMsg(err), BAD); }
            });
            if (p) act(p, p.dataset.scPause, 'PATCH', { status: 'paused' }, 'En pausa');
            if (r) act(r, r.dataset.scResume, 'PATCH', { status: 'active' }, 'Reanudado');
            if (c) busy(c, async () => {
                if (!(await ask('¿Cancelar este envío programado?', 'Cancelar envío'))) return;
                try { await api('DELETE', '/v4/scheduled-transfers/' + int(c.dataset.scCancel)); toast('Cancelado', OK); openTab('scheduled'); }
                catch (err) { toast(errMsg(err), BAD); }
            });
        });
    }

    // ═══════════════ 4. ALCANCÍA POR REDONDEO ═══════════════
    function roundupExtra(amount, step) {
        const a = int(amount), s = int(step);
        if (a <= 0 || s <= 0) return 0;
        return Math.ceil(a / s) * s - a;
    }
    async function renderRoundup(body) {
        const d = await fresh('/v4/roundup');
        const on = !!d.enabled;
        const step = [10, 100, 1000].includes(int(d.step)) ? int(d.step) : 100;
        const recent = listOf(d.recent, 'recent');
        body.innerHTML = card('Alcancía por redondeo',
            '<p class="pbp-muted">Cada vez que envías PPC, el monto se redondea hacia arriba y la diferencia va a tu bóveda. Ej: envías 1.230 con redondeo a 100 → 70 PPC a la bóveda.</p>' +
            '<label class="pbx-switch"><input type="checkbox" id="pbx-ru-on"' + (on ? ' checked' : '') + '> <span>Alcancía activa</span></label>' +
            field('Redondear a', '<select class="form-control" id="pbx-ru-step">' + [10, 100, 1000].map((s) =>
                '<option value="' + s + '"' + (s === step ? ' selected' : '') + '>' + s.toLocaleString('es') + ' PPC</option>').join('') + '</select>') +
            '<div class="pbx-big">' + ppc(d.total_saved) + '<small>ahorrados con redondeo</small></div>' +
            '<button type="button" class="btn btn-primary" id="pbx-ru-save">Guardar</button>', 'fa-piggy-bank') +
            card('Últimos redondeos', recent.length ? recent.map((r) =>
                '<div class="pbx-row"><div>+' + ppc(r.amount) + '<div class="pbx-sub">' + fmtDate(r.created_at) + '</div></div></div>').join('')
                : '<div class="pbx-empty">Todavía no hay redondeos.</div>', 'fa-coins');
        body.querySelector('#pbx-ru-save').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const enabled = body.querySelector('#pbx-ru-on').checked;
            const s = int(body.querySelector('#pbx-ru-step').value);
            try { await api('PUT', '/v4/roundup', { enabled, step: s }); toast(enabled ? 'Alcancía activa 🐷' : 'Alcancía apagada', OK); openTab('roundup'); }
            catch (err) { toast(errMsg(err), BAD); }
        }));
    }

    // ═══════════════ 5. PRESUPUESTO ═══════════════
    async function renderBudget(body) {
        const month = body.dataset.month || monthNow();
        const d = await fresh('/v4/budget?month=' + encodeURIComponent(month));
        const cats = listOf(d.categories, 'categories');
        body.innerHTML = card('Presupuesto del mes',
            field('Mes', '<input class="form-control" type="month" id="pbx-bg-month" value="' + H(month) + '" max="' + monthNow() + '">') +
            (cats.length ? cats.map((c) => {
                const lim = int(c.limit), sp = int(c.spent);
                const pct = lim > 0 ? Math.round(sp * 100 / lim) : 0;
                const cls = pct >= 100 ? 'bad' : pct >= 80 ? 'warn' : 'ok';
                return '<div class="pbx-row pbx-col"><div><b>' + H(catLabel(c.category)) + '</b> · ' + ppc(sp) + (lim > 0 ? ' de ' + ppc(lim) : '') + '</div>' +
                    (lim > 0 ? '<div class="pbx-bar ' + cls + '"><span style="width:' + Math.min(100, pct) + '%"></span></div><div class="pbx-sub">' + pct + '% usado' + (pct >= 100 ? ' · te pasaste' : '') + '</div>' : '') + '</div>';
            }).join('') : '<div class="pbx-empty">Ponle categoría a tus movimientos en el Historial para verlos aquí.</div>') +
            '<div class="pbx-sub">Sin categoría: ' + ppc(d.uncategorized_spent) + '</div>', 'fa-chart-simple') +
            card('Poner un límite',
                '<div class="pbx-grid">' + field('Categoría', '<select class="form-control" id="pbx-bg-cat">' + CATEGORIES.map(([k, v]) => '<option value="' + k + '">' + v + '</option>').join('') + '</select>') +
                field('Límite al mes', amountInput('pbx-bg-limit', '0 = sin límite')) + '</div>' +
                '<button type="button" class="btn btn-primary" id="pbx-bg-save">Guardar límite</button><p class="pbp-muted">Te aviso al llegar al 80 % y al 100 %.</p>', 'fa-sliders');
        body.querySelector('#pbx-bg-month').addEventListener('change', (e) => {
            if (/^\d{4}-\d{2}$/.test(e.target.value)) { body.dataset.month = e.target.value; openTab('budget'); }
        });
        body.querySelector('#pbx-bg-save').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const category = body.querySelector('#pbx-bg-cat').value;
            const raw = body.querySelector('#pbx-bg-limit').value.trim();
            const monthly_limit = int(raw);
            if (raw === '' || monthly_limit < 0) return toast('Escribe un límite (0 lo quita)', BAD);
            try { await api('PUT', '/v4/budget', { category, monthly_limit }); toast(monthly_limit ? 'Límite guardado ✅' : 'Límite quitado', OK); openTab('budget'); }
            catch (err) { toast(errMsg(err), BAD); }
        }));
    }

    // ═══════════════ 6. EXTRACTO ═══════════════
    // CSV seguro para Excel: comillas escapadas y sin fórmulas (=, +, -, @ al inicio)
    function csvCell(v) {
        let s = String(v ?? '');
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return '"' + s.replace(/"/g, '""') + '"';
    }
    function statementCsv(st) {
        const rows = [['Fecha', 'Tipo', 'De', 'Para', 'Monto', 'Comisión', 'Nota', 'ID']];
        listOf(st.transactions, 'transactions').forEach((t) => rows.push([fmtDate(t.created_at), t.type || 'Transferencia', txFrom(t) || '', txTo(t) || '', int(t.amount), int(t.fee), t.note || '', t.id ?? '']));
        return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    }
    function download(name, text, type) {
        const blob = new Blob([text], { type });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
    function printStatement(st) {
        const nick = me();
        const txs = listOf(st.transactions, 'transactions');
        const w = window.open('', '_blank');
        if (!w) { toast('Tu navegador bloqueó la ventana. Permite ventanas emergentes para guardar el PDF.', WARN); return; }
        w.opener = null;
        w.document.write('<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Extracto ' + H(st.month) + ' · ' + H(nick) + '</title>' +
            '<style>body{font-family:system-ui,sans-serif;color:#111;margin:32px}h1{font-size:20px;margin:0}.s{color:#555;font-size:12px}' +
            'table{width:100%;border-collapse:collapse;margin-top:16px;font-size:11px}th,td{border-bottom:1px solid #ddd;padding:6px;text-align:left}' +
            'td.n{text-align:right;white-space:nowrap}.k{display:flex;gap:24px;margin-top:14px}.k div{font-size:12px}.k b{display:block;font-size:16px}</style></head><body>' +
            '<h1>PapusBank · Extracto ' + H(st.month) + '</h1><div class="s">Cuenta: ' + H(nick) + ' · Generado ' + H(fmtDate(new Date())) + '</div>' +
            '<div class="k"><div>Entró<b>' + ppc(st.total_in) + '</b></div><div>Salió<b>' + ppc(st.total_out) + '</b></div><div>Comisiones<b>' + ppc(st.fees) + '</b></div><div>Movimientos<b>' + int(st.count || txs.length) + '</b></div>' +
            (st.closing_balance != null ? '<div>Saldo actual<b>' + ppc(st.closing_balance) + '</b></div>' : '') + '</div>' +
            '<table><thead><tr><th>Fecha</th><th>Tipo</th><th>De</th><th>Para</th><th>Nota</th><th>Monto</th></tr></thead><tbody>' +
            txs.map((t) => { const out = txFrom(t) === nick; return '<tr><td>' + H(fmtDate(t.created_at)) + '</td><td>' + H(t.type || 'Transferencia') + '</td><td>' + H(txFrom(t)) + '</td><td>' + H(txTo(t)) + '</td><td>' + H(t.note || '') + '</td><td class="n">' + (out ? '-' : '+') + ppc(t.amount) + '</td></tr>'; }).join('') +
            '</tbody></table></body></html>');
        w.document.close();
        setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 300);
    }
    async function renderStatement(body) {
        const month = body.dataset.smonth || monthNow();
        body.innerHTML = card('Extracto del mes',
            '<div class="pbx-inline">' + '<input class="form-control" type="month" id="pbx-st-month" value="' + H(month) + '" max="' + monthNow() + '">' +
            '<button type="button" class="btn btn-primary" id="pbx-st-load">Ver</button></div><div id="pbx-st-out"></div>', 'fa-file-invoice');
        const out = body.querySelector('#pbx-st-out');
        const load = async () => {
            const m = body.querySelector('#pbx-st-month').value;
            if (!/^\d{4}-\d{2}$/.test(m)) return toast('Elige un mes', BAD);
            body.dataset.smonth = m;
            out.innerHTML = '<div class="pbx-loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando…</div>';
            try {
                const st = await fresh('/v4/statement?month=' + encodeURIComponent(m));
                st.month = st.month || m;
                const txs = listOf(st.transactions, 'transactions');
                out.innerHTML = '<div class="pbx-kpis"><div>Entró<b>' + ppc(st.total_in) + '</b></div><div>Salió<b>' + ppc(st.total_out) + '</b></div><div>Comisiones<b>' + ppc(st.fees) + '</b></div><div>Movimientos<b>' + int(st.count || txs.length) + '</b></div></div>' +
                    (txs.length ? '<div class="pbp-actions"><button type="button" class="btn btn-secondary" id="pbx-st-csv"><i class="fa-solid fa-file-csv"></i> Descargar CSV</button>' +
                        '<button type="button" class="btn btn-secondary" id="pbx-st-pdf"><i class="fa-solid fa-file-pdf"></i> Guardar PDF</button></div>' : '<div class="pbx-empty">No hubo movimientos ese mes.</div>');
                const csvB = out.querySelector('#pbx-st-csv'), pdfB = out.querySelector('#pbx-st-pdf');
                if (csvB) csvB.addEventListener('click', () => download('extracto-' + me() + '-' + st.month + '.csv', statementCsv(st), 'text/csv;charset=utf-8'));
                if (pdfB) pdfB.addEventListener('click', () => printStatement(st));
            } catch (err) { out.innerHTML = '<div class="pbx-empty">' + H(errMsg(err)) + '</div>'; }
        };
        body.querySelector('#pbx-st-load').addEventListener('click', (e) => busy(e.currentTarget, load));
        load();
    }

    // ═══════════════ 10. REEMBOLSOS ═══════════════
    async function renderRefunds(body) {
        const [inc, out] = await Promise.all([fresh('/v4/refunds?box=in'), fresh('/v4/refunds?box=out')]);
        const incoming = listOf(inc, 'refunds');
        const outgoing = listOf(out, 'refunds');
        const row = (r, side) => '<div class="pbx-row"><div>' +
            (side === 'in' ? '<b>' + H(r.requester) + '</b> te pide que le devuelvas ' : 'Le pediste a <b>' + H(r.recipient) + '</b> que te devuelva ') +
            '<b>' + ppc(r.amount) + '</b> ' + pill(r.status) + (r.reason ? '<div class="pbx-sub">' + H(r.reason) + '</div>' : '') +
            '<div class="pbx-sub">' + fmtDate(r.created_at) + '</div></div>' +
            (r.status === 'pending' ? '<div class="pbx-btns">' + (side === 'in'
                ? '<button type="button" class="btn btn-primary btn-sm" data-rf-accept="' + int(r.id) + '" data-amount="' + int(r.amount) + '" data-who="' + H(r.requester) + '">Devolver</button><button type="button" class="btn btn-secondary btn-sm" data-rf-decline="' + int(r.id) + '">Rechazar</button>'
                : '<button type="button" class="btn btn-secondary btn-sm" data-rf-cancel="' + int(r.id) + '">Cancelar</button>') + '</div>' : '') + '</div>';
        body.innerHTML =
            '<p class="pbp-muted pbx-pad">Para pedir que te devuelvan un envío, o para devolver uno que recibiste, toca el botón en ese movimiento del Historial.</p>' +
            card('Te piden devolver', incoming.length ? incoming.map((r) => row(r, 'in')).join('') : '<div class="pbx-empty">Nada pendiente.</div>', 'fa-inbox') +
            card('Lo que pediste', outgoing.length ? outgoing.map((r) => row(r, 'out')).join('') : '<div class="pbx-empty">No has pedido reembolsos.</div>', 'fa-rotate-left');
        body.addEventListener('click', (e) => {
            const a = e.target.closest('[data-rf-accept]'), d = e.target.closest('[data-rf-decline]'), c = e.target.closest('[data-rf-cancel]');
            if (a) busy(a, async () => {
                if (!(await ask('¿Devolverle <b>' + ppc(a.dataset.amount) + '</b> a <b>' + H(a.dataset.who) + '</b>?', 'Devolver'))) return;
                try { await api('POST', '/v4/refunds/' + int(a.dataset.rfAccept) + '/accept', {}); toast('Devuelto ✅', OK); refreshBalance(); openTab('refunds'); }
                catch (err) { if (!err.canceled) toast(errMsg(err), BAD); }
            });
            if (d) busy(d, async () => {
                try { await api('POST', '/v4/refunds/' + int(d.dataset.rfDecline) + '/decline', {}); toast('Rechazado', OK); openTab('refunds'); }
                catch (err) { toast(errMsg(err), BAD); }
            });
            if (c) busy(c, async () => {
                try { await api('POST', '/v4/refunds/' + int(c.dataset.rfCancel) + '/cancel', {}); toast('Cancelado', OK); openTab('refunds'); }
                catch (err) { toast(errMsg(err), BAD); }
            });
        });
    }
    async function requestRefund(tx) {
        const w = modal('<div class="pbp-modal-head"><h3><i class="fa-solid fa-rotate-left"></i> Pedir reembolso</h3></div>' +
            '<p class="pbp-muted">Le pides a <b>' + H(txTo(tx)) + '</b> que te devuelva <b>' + ppc(tx.amount) + '</b>. Esa persona decide si acepta.</p>' +
            '<input class="form-control" maxlength="140" placeholder="¿Por qué? (ej: me equivoqué de persona)" aria-label="Motivo">' +
            '<div class="pbp-actions"><button type="button" class="btn btn-primary" data-ok>Pedir</button><button type="button" class="btn btn-secondary" data-no>Cancelar</button></div>', 'Pedir reembolso');
        const input = w.querySelector('input');
        setTimeout(() => input.focus(), 30);
        w.addEventListener('click', (e) => {
            if (e.target === w || e.target.closest('[data-no]')) w.remove();
            const ok = e.target.closest('[data-ok]');
            if (ok) busy(ok, async () => {
                const reason = input.value.trim().slice(0, 140);
                if (!reason) { input.classList.add('pbx-bad'); return; }
                try { await api('POST', '/v4/refunds', { tx_id: tx.id, reason }); w.remove(); toast('Solicitud de reembolso enviada ✅', OK); }
                catch (err) { toast(errMsg(err), BAD); }
            });
        });
    }
    async function giveBack(tx) {
        if (!(await ask('¿Devolverle <b>' + ppc(tx.amount) + '</b> a <b>' + H(txFrom(tx)) + '</b>? El dinero sale de tu cuenta ahora.', 'Devolver'))) return;
        try { await api('POST', '/v4/refunds/give', { tx_id: tx.id }); toast('Devuelto ✅', OK); refreshBalance(); }
        catch (err) { if (!err.canceled) toast(errMsg(err), BAD); }
    }

    // ═══════════════ 8 + 9. SEGURIDAD ═══════════════
    async function sessionsFetch(method, path) {
        const headers = { 'Content-Type': 'application/json' };
        if (window._apiToken) headers.Authorization = 'Bearer ' + window._apiToken;
        try { const r = localStorage.getItem('papubank_refresh'); if (r) headers['X-Refresh-Token'] = r; } catch (e) {}
        let res;
        try { res = await fetch(API_BASE + path, { method, headers }); }
        catch (e) { const ne = new Error('Sin conexión al servidor'); ne.status = 0; throw ne; }
        const txt = await res.text();
        let data = {};
        try { data = txt ? JSON.parse(txt) : {}; } catch (e) { data = { error: txt }; }
        if (!res.ok) {
            const msg = (res.status === 404 && /<html|Cannot (GET|POST|PUT|DELETE|PATCH)/i.test(String(data.error || ''))) ? 'API error 404' : (data.error || 'API error ' + res.status);
            const err = new Error(msg); err.status = res.status; err.data = data; throw err;
        }
        return data;
    }
    function deviceName(s) {
        const ua = String(s.user_agent || s.device || '');
        const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone/iPad' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : '';
        const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
        return [br, os].filter(Boolean).join(' en ') || (s.device ? String(s.device).slice(0, 40) : 'Dispositivo');
    }
    async function renderSecurity(body) {
        const [sec, sess] = await Promise.all([
            fresh('/v4/security').catch((e) => ({ __err: e })),
            sessionsFetch('GET', '/v4/auth/sessions').catch((e) => ({ __err: e }))
        ]);
        const sessions = sess.__err ? null : listOf(sess, 'sessions');
        const hasPin = !sec.__err && !!sec.has_pin;
        body.innerHTML =
            card('PIN para envíos grandes', sec.__err ? '<div class="pbx-empty">' + H(errMsg(sec.__err)) + '</div>' :
                '<p class="pbp-muted">' + (hasPin ? 'Tu PIN está activo para envíos desde <b>' + ppc(sec.pin_threshold) + '</b>.' : 'Con un PIN, nadie puede mandar PPC grandes desde tu cuenta aunque tenga tu sesión abierta.') + '</p>' +
                (sec.locked_until && new Date(sec.locked_until) > new Date() ? '<p class="pbx-warn">PIN bloqueado hasta ' + H(fmtDate(sec.locked_until)) + ' por intentos fallidos.</p>' : '') +
                '<div class="pbx-grid">' +
                (hasPin ? field('PIN actual', '<input class="form-control" id="pbx-pin-cur" type="password" inputmode="numeric" maxlength="6" autocomplete="off">') : '') +
                field(hasPin ? 'PIN nuevo' : 'PIN (4 a 6 dígitos)', '<input class="form-control" id="pbx-pin-new" type="password" inputmode="numeric" maxlength="6" autocomplete="off">') +
                field('Pedir PIN desde', amountInput('pbx-pin-th', 'Ej: 10000')) + '</div>' +
                '<div class="pbp-actions"><button type="button" class="btn btn-primary" id="pbx-pin-save">' + (hasPin ? 'Cambiar PIN' : 'Activar PIN') + '</button>' +
                (hasPin ? '<button type="button" class="btn btn-secondary" id="pbx-pin-off">Quitar PIN</button>' : '') + '</div>' +
                '<p class="pbp-muted">¿Olvidaste el PIN? Un admin te lo puede quitar.</p>', 'fa-key') +
            card('Límite de envío por día', sec.__err ? '<div class="pbx-empty">' + H(errMsg(sec.__err)) + '</div>' :
                '<p class="pbp-muted">' + (sec.daily_limit ? 'Hoy llevas ' + ppc(sec.sent_today) + ' de ' + ppc(sec.daily_limit) + '.' : 'Sin límite diario. Hoy llevas ' + ppc(sec.sent_today) + '.') + '</p>' +
                field('Límite (vacío = sin límite)', amountInput('pbx-dl', 'Ej: 50000')) +
                '<button type="button" class="btn btn-primary" id="pbx-dl-save">Guardar límite</button>' +
                (hasPin ? '<p class="pbp-muted">Subir o quitar el límite te pide el PIN.</p>' : ''), 'fa-gauge') +
            card('Sesiones abiertas', sessions == null ? '<div class="pbx-empty">' + H(errMsg(sess.__err)) + '</div>' :
                (sessions.length ? sessions.map((s) => '<div class="pbx-row"><div><b>' + H(deviceName(s)) + '</b>' + (s.current ? ' <span class="pbx-pill ok">Esta</span>' : '') +
                    '<div class="pbx-sub">Desde ' + fmtDate(s.created_at) + (s.last_used_at ? ' · usada ' + fmtDate(s.last_used_at) : '') + '</div></div>' +
                    (s.current ? '' : '<div class="pbx-btns"><button type="button" class="btn btn-secondary btn-sm" data-ses="' + H(s.id) + '">Cerrar</button></div>') + '</div>').join('') +
                    (sessions.some((s) => !s.current) ? '<button type="button" class="btn btn-secondary" id="pbx-ses-others"><i class="fa-solid fa-right-from-bracket"></i> Cerrar todas las demás</button>' : '') +
                    (sess.access_ttl_seconds ? '<p class="pbp-muted">Una sesión cerrada puede seguir activa hasta ' + Math.ceil(int(sess.access_ttl_seconds) / 60) + ' min más.</p>' : '')
                    : '<div class="pbx-empty">No hay sesiones guardadas.</div>'), 'fa-laptop');

        const pinSave = body.querySelector('#pbx-pin-save');
        if (pinSave) pinSave.addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const pin = body.querySelector('#pbx-pin-new').value.trim();
            const cur = body.querySelector('#pbx-pin-cur');
            const th = int(body.querySelector('#pbx-pin-th').value);
            if (!/^\d{4,6}$/.test(pin)) return toast('El PIN tiene que ser de 4 a 6 dígitos', BAD);
            if (/^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) return toast('Ese PIN es muy fácil de adivinar', BAD);
            if (th <= 0) return toast('Escribe desde qué monto pedir el PIN', BAD);
            const payload = { pin, pin_threshold: th };
            if (cur) { if (!/^\d{4,6}$/.test(cur.value.trim())) return toast('Escribe tu PIN actual', BAD); payload.current_pin = cur.value.trim(); }
            try { await api('PUT', '/v4/security/pin', payload); toast('PIN guardado 🔐', OK); openTab('security'); }
            catch (err) { toast(errMsg(err), BAD); }
        }));
        const pinOff = body.querySelector('#pbx-pin-off');
        if (pinOff) pinOff.addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const pin = await askPin('Escribe tu PIN para quitarlo.');
            if (!pin) return;
            try { await api('DELETE', '/v4/security/pin', { pin }); toast('PIN quitado', OK); openTab('security'); }
            catch (err) { toast(errMsg(err), BAD); }
        }));
        const dl = body.querySelector('#pbx-dl-save');
        if (dl) dl.addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const raw = body.querySelector('#pbx-dl').value.trim();
            const daily_limit = raw === '' ? null : int(raw);
            if (daily_limit !== null && daily_limit <= 0) return toast('El límite tiene que ser mayor que 0', BAD);
            const payload = { daily_limit };
            const raising = daily_limit === null || !sec.daily_limit || daily_limit > int(sec.daily_limit);
            if (hasPin && raising) { const pin = await askPin('Subir o quitar el límite necesita tu PIN.'); if (!pin) return; payload.pin = pin; }
            try { await api('PUT', '/v4/security/daily-limit', payload); toast('Límite guardado ✅', OK); openTab('security'); }
            catch (err) { if (!err.canceled) toast(errMsg(err), BAD); }
        }));
        body.addEventListener('click', (e) => {
            const s = e.target.closest('[data-ses]');
            if (s) busy(s, async () => {
                try { await sessionsFetch('DELETE', '/v4/auth/sessions/' + encodeURIComponent(s.dataset.ses)); toast('Sesión cerrada', OK); openTab('security'); }
                catch (err) { toast(errMsg(err), BAD); }
            });
            const o = e.target.closest('#pbx-ses-others');
            if (o) busy(o, async () => {
                if (!(await ask('¿Cerrar la sesión en todos los demás dispositivos?', 'Cerrar las demás'))) return;
                try { await sessionsFetch('POST', '/v4/auth/sessions/revoke-others'); toast('Listo: solo queda esta sesión', OK); openTab('security'); }
                catch (err) { toast(errMsg(err), BAD); }
            });
        });
    }

    const RENDER = {
        requests: renderRequests, split: renderSplit, scheduled: renderScheduled, roundup: renderRoundup,
        budget: renderBudget, statement: renderStatement, refunds: renderRefunds, security: renderSecurity
    };

    // ═══════════════ HISTORIAL: comprobante, categoría, reembolso ═══════════════
    async function receiptFor(tx) {
        try {
            const r = await api('POST', '/v4/receipts', { tx_id: tx.id });
            const code = String(r.code || '');
            if (!CODE_RE.test(code)) throw new Error('El servidor no devolvió un código válido');
            const link = location.origin + location.pathname + '?recibo=' + code;
            const w = modal('<div class="pbp-modal-head"><h3><i class="fa-solid fa-receipt"></i> Comprobante</h3>' +
                '<button type="button" class="btn-icon" data-close aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button></div>' +
                '<p class="pbp-muted">Cualquiera con este link puede comprobar que la transferencia de <b>' + ppc(tx.amount) + '</b> existe (no ve la nota).</p>' +
                '<div class="pbx-code">' + H(code) + '</div><div class="pbp-link">' + H(link) + '</div>' +
                '<div class="pbp-actions"><button type="button" class="btn btn-primary" data-copy><i class="fa-solid fa-link"></i> Copiar link</button>' +
                (navigator.share ? '<button type="button" class="btn btn-secondary" data-share><i class="fa-solid fa-share-nodes"></i> Compartir</button>' : '') + '</div>', 'Comprobante');
            w.addEventListener('click', async (e) => {
                if (e.target === w || e.target.closest('[data-close]')) w.remove();
                if (e.target.closest('[data-copy]')) { try { await navigator.clipboard.writeText(link); toast('Link copiado ✅', OK); } catch (er) { toast('Mantén presionado el link para copiarlo', WARN); } }
                if (e.target.closest('[data-share]')) { try { await navigator.share({ title: 'Comprobante PapusBank', url: link }); } catch (er) {} }
            });
        } catch (err) { toast(errMsg(err), BAD); }
    }
    function categoryMenu(tx, btn) {
        document.querySelectorAll('.pbx-catmenu').forEach((m) => m.remove());
        const m = document.createElement('div');
        m.className = 'pbx-catmenu';
        m.innerHTML = CATEGORIES.map(([k, v]) => '<button type="button" data-cat="' + k + '">' + v + '</button>').join('') + '<button type="button" data-cat="">✖ Sin categoría</button>';
        btn.insertAdjacentElement('afterend', m);
        m.addEventListener('click', async (e) => {
            const b = e.target.closest('[data-cat]');
            if (!b) return;
            const category = b.dataset.cat || null;
            m.remove();
            try {
                await api('PUT', '/v4/tx/' + encodeURIComponent(tx.id) + '/category', { category });
                btn.innerHTML = category ? H(catLabel(category)) : '<i class="fa-solid fa-tag"></i> Categoría';
                btn.classList.toggle('set', !!category);
            } catch (err) { toast(errMsg(err), BAD); }
        });
    }
    async function decorateHistory(container, txs) {
        const nick = me();
        if (!container || !Array.isArray(txs) || !nick) return;
        const rows = [...container.querySelectorAll('.tx-row')];
        const ids = txs.map((t) => t && t.id).filter((id) => id != null && /^\d+$/.test(String(id)));
        let cats = {};
        if (ids.length) { try { cats = (await api('GET', '/v4/tx/categories?ids=' + ids.slice(0, 200).join(','))) || {}; } catch (e) { cats = {}; } }
        const now = Date.now();
        rows.forEach((row, i) => {
            const tx = txs[i];
            if (!tx || tx.id == null || !/^\d+$/.test(String(tx.id)) || row.querySelector('.pbx-txbar')) return;
            const from = txFrom(tx), to = txTo(tx);
            const out = from === nick, inc = to === nick && from !== nick;
            const bar = document.createElement('div');
            bar.className = 'pbx-txbar';
            const mk = (html, cls, fn, label) => {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'pbx-txbtn ' + (cls || ''); b.innerHTML = html;
                if (label) b.setAttribute('aria-label', label);
                b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); });
                bar.appendChild(b);
                return b;
            };
            mk('<i class="fa-solid fa-receipt"></i> Comprobante', '', () => receiptFor(tx), 'Comprobante de este movimiento');
            if (out) {
                const c = cats[tx.id] || cats[String(tx.id)];
                mk(c ? H(catLabel(c)) : '<i class="fa-solid fa-tag"></i> Categoría', c ? 'set' : '', (b) => categoryMenu(tx, b), 'Categoría');
            }
            const age = now - txTime(tx);
            if (out && isTransfer(tx) && to && to !== nick && NICK_RE.test(to) && age <= 7 * 864e5)
                mk('<i class="fa-solid fa-rotate-left"></i> Pedir reembolso', '', () => requestRefund(tx));
            if (inc && isTransfer(tx) && from && NICK_RE.test(from) && !/^sistema$/i.test(from) && age <= 30 * 864e5)
                mk('<i class="fa-solid fa-hand-holding-heart"></i> Devolver', '', () => giveBack(tx));
            (row.querySelector('.tx-details') || row).appendChild(bar);
        });
    }
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.pbx-catmenu') && !e.target.closest('.pbx-txbtn')) document.querySelectorAll('.pbx-catmenu').forEach((m) => m.remove());
    });

    // ═══════════════ 7. VERIFICAR COMPROBANTE (?recibo=CODE, sin sesión) ═══════════════
    (function captureReceipt() {
        try {
            const p = new URLSearchParams(location.search);
            const code = String(p.get('recibo') || '').toUpperCase();
            if (!p.has('recibo')) return;
            p.delete('recibo');
            const q = p.toString();
            history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
            const show = () => verifyReceipt(code);
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
        } catch (e) {}
    })();
    async function verifyReceipt(code) {
        const w = modal('<div class="pbp-modal-head"><h3><i class="fa-solid fa-receipt"></i> Verificar comprobante</h3>' +
            '<button type="button" class="btn-icon" data-close aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button></div><div class="pbx-verify">Comprobando…</div>', 'Verificar comprobante');
        w.addEventListener('click', (e) => { if (e.target === w || e.target.closest('[data-close]')) w.remove(); });
        const box = w.querySelector('.pbx-verify');
        if (!CODE_RE.test(code)) { box.innerHTML = '<p class="pbx-warn"><i class="fa-solid fa-circle-xmark"></i> Ese código no es válido.</p>'; return; }
        try {
            const r = await sessionsFetchPublic('/v4/receipts/' + code);
            const t = r.tx || {};
            if (!r.valid) throw Object.assign(new Error('no'), { status: 404 });
            box.innerHTML = '<p class="pbx-ok"><i class="fa-solid fa-circle-check"></i> Transferencia real en PapusBank</p>' +
                '<div class="pbx-kpis"><div>Monto<b>' + ppc(t.amount) + '</b></div><div>De<b>' + H(t.from) + '</b></div><div>Para<b>' + H(t.to) + '</b></div></div>' +
                '<p class="pbp-muted">' + H(t.type || 'Transferencia') + ' · ' + H(fmtDate(t.created_at)) + ' · código ' + H(code) + '</p>';
        } catch (err) {
            box.innerHTML = err.status === 404 && !notReady(err)
                ? '<p class="pbx-warn"><i class="fa-solid fa-circle-xmark"></i> No existe ningún comprobante con ese código. Puede ser falso.</p>'
                : '<p class="pbx-warn">' + H(errMsg(err)) + '</p>';
        }
    }
    async function sessionsFetchPublic(path) {
        let res;
        try { res = await fetch(API_BASE + path); }
        catch (e) { const ne = new Error('Sin conexión al servidor'); ne.status = 0; throw ne; }
        const txt = await res.text();
        let data = {};
        try { data = txt ? JSON.parse(txt) : {}; } catch (e) { data = { error: txt }; }
        if (!res.ok) {
            const msg = (res.status === 404 && /<html|Cannot GET/i.test(String(data.error || ''))) ? 'API error 404' : (data.error || 'API error ' + res.status);
            throw Object.assign(new Error(msg), { status: res.status, data });
        }
        return data;
    }

    // ═══════════════ AVISOS: solicitudes y reembolsos pendientes ═══════════════
    let seenPending = null;
    async function checkPending() {
        if (!me()) return;
        let reqs = [], refs = [];
        try { reqs = listOf(await fresh('/v4/requests?box=in&status=pending'), 'requests').filter((r) => r.status === 'pending' || !r.status); } catch (e) { if (notReady(e)) return; }
        try { refs = listOf(await fresh('/v4/refunds?box=in'), 'refunds').filter((r) => r.status === 'pending'); } catch (e) {}
        const set = (k, n) => document.querySelectorAll('[data-badge="' + k + '"]').forEach((b) => { b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n); });
        set('requests', reqs.length); set('refunds', refs.length); set('nav', reqs.length + refs.length);
        const ids = new Set([...reqs.map((r) => 'q' + r.id), ...refs.map((r) => 'f' + r.id)]);
        if (seenPending) {
            const nq = reqs.filter((r) => !seenPending.has('q' + r.id));
            if (nq.length) toast('💸 ' + nq[0].from_nick + ' te pide ' + ppc(nq[0].amount) + (nq.length > 1 ? ' (y ' + (nq.length - 1) + ' más)' : ''), 'var(--primary)');
            const fr = refs.filter((r) => !seenPending.has('f' + r.id));
            if (fr.length) toast('↩️ ' + fr[0].requester + ' te pide un reembolso de ' + ppc(fr[0].amount), 'var(--primary)');
        }
        seenPending = ids;
    }
    let pendingTimer = null;
    function startPendingWatch() {
        if (pendingTimer) return;
        checkPending();
        pendingTimer = setInterval(() => { if (!document.hidden) checkPending(); }, 90000);
    }

    function refreshBalance() { try { if (typeof refreshBankAccount === 'function') refreshBankAccount(); } catch (e) {} }

    // ═══════════════ ARRANQUE ═══════════════
    function wrapGlobal(name, after) {
        const orig = window[name];
        if (typeof orig !== 'function' || orig.__pbx) return;
        const wrapped = function () {
            const out = orig.apply(this, arguments);
            const args = arguments;
            try {
                if (out && typeof out.then === 'function') out.then(() => after.apply(null, args), () => {});
                else after.apply(null, args);
            } catch (e) { console.warn('[MiBanco+]', name, e); }
            return out;
        };
        wrapped.__pbx = true;
        window[name] = wrapped;
    }
    function onPage(id) {
        if (!me()) return;
        mountPage();
        startPendingWatch();
        if (id === 'pbx') {
            // Si la sección se creó en esta misma llamada, showPage no la pudo marcar como abierta
            document.getElementById('page-pbx')?.classList.add('active');
            const t = document.getElementById('page-header-title');
            if (t) t.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> Mi Banco+';
            document.getElementById('nav-pbx')?.classList.add('active');
            openTab(currentTab);
        }
    }
    function install() {
        installPinRetry();
        wrapGlobal('showPage', onPage);
        wrapGlobal('renderHistoryTx', decorateHistory);
        const t = setInterval(() => {
            if (!me()) return;
            clearInterval(t);
            mountPage();
            startPendingWatch();
        }, 700);
    }

    window.MiBancoPlus = { splitShares, roundupExtra, csvCell, statementCsv, openTab, verifyReceipt, checkPending, decorateHistory, CATEGORIES };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
    else install();
})();
