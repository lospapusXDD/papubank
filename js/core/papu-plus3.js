/* ═══════════════════════════════════════════════════════════════════════
   PapuPlus 3 — reto 3 (dic-2026): 10 funciones nuevas para PapusBank
   1. Pagar por @nick                         (GET /bank/:nick)
   2. Metas de ahorro unidas a la alcancía    /v4/goals
   3. Historial con buscador y filtros        (GET /transactions)
   4. Aviso de préstamo por vencer            /v4/due-soon (+ /v3/loans/state)
   5. Tu mes en PPC (resumen tipo Wrapped)    (GET /transactions)
   6. Logros e insignias del banco            (GET /transactions + /v4/goals)
   7. Ranking semanal del clan (opcional)     /v4/weekly-rank
   8. Cobrar a un grupo de PapusWhats         /v4/pw-groups
   9. Verificación en dos pasos para todos    (recordatorio en el inicio)
  10. Mensaje con el envío (emoji)            (va en la nota: "[:fiesta:] texto")

   Página nueva «Papu Club» (page-pbz). Si una ruta todavía no existe en el
   servidor (404 de Express), la pantalla lo dice y no rompe nada.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    // ─────────────── utilidades ───────────────
    const NICK_RE = /^[A-Za-z0-9_.\-áéíóúÁÉÍÓÚñÑüÜ]{1,40}$/;
    const H = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const int = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.floor(n) : 0; };
    const ppc = (n) => int(n).toLocaleString('es') + ' PPC';
    const me = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || null;
    const toast = (msg, color) => { if (typeof showToast === 'function') showToast(msg, color); };
    const OK = 'var(--secondary)', BAD = 'var(--danger)';
    const TZ = 'America/Bogota';
    const txFrom = (tx) => tx.from_nick ?? tx.from;
    const txTo = (tx) => tx.to_nick ?? tx.to;
    const txTime = (tx) => { const t = new Date(tx.created_at ?? tx.timestamp).getTime(); return isNaN(t) ? 0 : t; };
    const txAmount = (tx) => Math.abs(int(tx.amount));
    const lower = (s) => String(s || '').toLowerCase();
    const listOf = (d, key) => Array.isArray(d) ? d : (d && (d[key] || d.items || Object.values(d).find(Array.isArray))) || [];
    const fmtDate = (v, withTime) => {
        const d = new Date(v);
        if (isNaN(d)) return '';
        const o = { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' };
        if (withTime) { o.hour = '2-digit'; o.minute = '2-digit'; }
        return d.toLocaleString('es-CO', o);
    };
    const ymd = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
    const monthOf = (t) => ymd(t).slice(0, 7);
    const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    function fresh(path) {
        try { delete window._apiCache['GET:' + path]; } catch (e) {}
        return api('GET', path);
    }
    async function busy(btn, fn) {
        if (btn && btn.disabled) return;
        if (btn) btn.disabled = true;
        try { return await fn(); } finally { if (btn) btn.disabled = false; }
    }
    const store = {
        get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
        set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
    };

    // ─────────────── movimientos (compartido) ───────────────
    /** Trae hasta `max` movimientos míos (páginas de 100). */
    async function allMyTx(max) {
        const nick = me();
        if (!nick) return [];
        const out = [];
        for (let off = 0; off < (max || 500); off += 100) {
            const d = await api('GET', '/transactions?limit=100&offset=' + off);
            const page = listOf(d, 'transactions');
            out.push(...page);
            if (page.length < 100) break;
        }
        const seen = new Set();
        return out.filter((tx) => {
            const k = tx.id != null ? 'i' + tx.id : txTime(tx) + '|' + txFrom(tx) + '|' + txTo(tx) + '|' + tx.amount;
            if (seen.has(k)) return false;
            seen.add(k);
            return lower(txFrom(tx)) === lower(nick) || lower(txTo(tx)) === lower(nick);
        }).sort((a, b) => txTime(b) - txTime(a));
    }

    // ═══════════════ 10. EMOJI EN LA NOTA ═══════════════
    const EMOJI_RE = /^\[([^\]\s]{1,16})\]\s?/;
    // La nota viaja con un código de solo letras ("[:pizza:]") porque la transferencia
    // normal del servidor no guarda bien los emojis; aquí se vuelve a pintar el emoji.
    const EMOJI_CODES = [['fiesta', '🎉'], ['pizza', '🍕'], ['regalo', '🎁'], ['amor', '💖'], ['risa', '😂'], ['fuego', '🔥'],
        ['trato', '🤝'], ['gracias', '🙏'], ['plata', '💸'], ['brindis', '🍻'], ['juego', '🎮'], ['copa', '🏆'], ['meta', '🎯']];
    const SEND_EMOJIS = EMOJI_CODES.slice(0, 12).map((x) => x[1]);
    const codeOf = (emoji) => (EMOJI_CODES.find((x) => x[1] === emoji) || [''])[0];
    /** Separa "[:pizza:] texto" (o "[🍕] texto") en { emoji, text }. */
    function splitNote(note) {
        const s = String(note || '');
        const m = EMOJI_RE.exec(s);
        if (!m) return { emoji: '', text: s };
        const code = /^:([a-z]{2,12}):$/.exec(m[1]);
        const emoji = code ? (EMOJI_CODES.find((x) => x[0] === code[1]) || [, ''])[1] : (/\p{Extended_Pictographic}/u.test(m[1]) ? m[1] : '');
        if (!emoji) return { emoji: '', text: s };
        return { emoji, text: s.slice(m[0].length) };
    }
    let pickedEmoji = '';
    function decorateTransferPage() {
        const note = document.getElementById('transfer-note');
        if (!note || document.getElementById('pbz-emoji-row')) return;
        const row = document.createElement('div');
        row.className = 'form-group pbz-emoji-group';
        row.id = 'pbz-emoji-row';
        row.innerHTML = '<label class="form-label"><i class="fa-solid fa-face-smile"></i> Mensaje con emoji (lo ve quien recibe)</label>' +
            '<div class="pbz-emojis" role="radiogroup" aria-label="Emoji del envío">' +
            '<button type="button" class="pbz-em on" data-em="" role="radio" aria-checked="true">Ninguno</button>' +
            SEND_EMOJIS.map((e) => '<button type="button" class="pbz-em" data-em="' + e + '" role="radio" aria-checked="false">' + e + '</button>').join('') + '</div>';
        note.closest('.form-group').insertAdjacentElement('afterend', row);
        row.addEventListener('click', (ev) => {
            const b = ev.target.closest('[data-em]');
            if (!b) return;
            pickedEmoji = b.dataset.em;
            row.querySelectorAll('[data-em]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
        });
        // 1. @nick: escribir "@nick" + Enter en el buscador elige a esa persona.
        const search = document.getElementById('transfer-search');
        if (search && !search.dataset.pbz) {
            search.dataset.pbz = '1';
            search.setAttribute('placeholder', 'Buscar miembro o escribe @nick y Enter');
            search.addEventListener('keydown', (ev) => {
                if (ev.key !== 'Enter') return;
                const v = search.value.trim();
                if (!v.startsWith('@')) return;
                ev.preventDefault();
                payByNick(v);
            });
        }
    }
    /** Busca @nick y lo deja elegido en Enviar. */
    async function payByNick(raw, amount) {
        const nick = String(raw || '').trim().replace(/^@/, '');
        if (!NICK_RE.test(nick)) { toast('Escribe un @nick válido', BAD); return false; }
        if (lower(nick) === lower(me())) { toast('Ese eres tú 😅', BAD); return false; }
        try {
            const acc = await fresh('/bank/' + encodeURIComponent(nick));
            const real = (acc && (acc.nick || acc.user || acc.owner)) || nick;
            if (typeof showPage === 'function') showPage('transfer');
            setTimeout(() => {
                const card = [...document.querySelectorAll('#transfer-users-grid .user-select-card')].find((c) => lower(c.querySelector('.user-select-name')?.textContent) === lower(real)) || null;
                if (typeof selectTransferRecipient === 'function') selectTransferRecipient(real, card);
                const sel = document.getElementById('transfer-to');
                if (sel && ![...sel.options].some((o) => o.value === real)) sel.insertAdjacentHTML('beforeend', '<option value="' + H(real) + '">' + H(real) + '</option>');
                if (sel) sel.value = real;
                const banner = document.getElementById('transfer-recipient-banner');
                const name = document.getElementById('transfer-recipient-name');
                if (banner && name) { banner.style.display = ''; name.textContent = real; }
                if (amount) { const a = document.getElementById('transfer-amount'); if (a) a.value = String(int(amount)); }
                document.getElementById('transfer-amount')?.focus();
            }, 250);
            return true;
        } catch (e) {
            toast(e && e.status === 404 && !notReady(e) ? 'No existe @' + nick : errMsg(e), BAD);
            return false;
        }
    }
    function wrapTransfer() {
        const orig = window.doTransfer;
        if (typeof orig !== 'function' || orig.__pbz) return;
        const wrapped = async function () {
            const noteEl = document.getElementById('transfer-note');
            const emoji = pickedEmoji;
            const before = noteEl ? noteEl.value : '';
            if (noteEl && emoji && codeOf(emoji) && !EMOJI_RE.test(before)) noteEl.value = '[:' + codeOf(emoji) + ':] ' + before.trim();
            const amtEl = document.getElementById('transfer-amount');
            const amtBefore = amtEl ? amtEl.value : '';
            try {
                return await orig.apply(this, arguments);
            } finally {
                const sent = amtEl && amtBefore && !amtEl.value; // doTransfer limpia el monto solo si salió bien
                if (noteEl && !sent) noteEl.value = before;
                if (sent) {
                    if (window.PBStudioPlus) window.PBStudioPlus.celebrate('send', emoji);
                    pickedEmoji = '';
                    document.querySelectorAll('#pbz-emoji-row [data-em]').forEach((x) => { const on = x.dataset.em === ''; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
                }
            }
        };
        wrapped.__pbz = true;
        window.doTransfer = wrapped;
    }
    /** Pinta el emoji de la nota en las filas del historial. */
    function decorateNotes(root) {
        (root || document).querySelectorAll('.tx-meta:not([data-pbz])').forEach((el) => {
            el.dataset.pbz = '1';
            const { emoji, text } = splitNote(el.textContent);
            if (!emoji) return;
            el.textContent = text || 'Transferencia';
            const big = document.createElement('span');
            big.className = 'pbz-tx-emoji';
            big.textContent = emoji;
            big.setAttribute('aria-label', 'Emoji ' + emoji);
            el.prepend(big);
        });
    }
    // Llegó PPC con emoji: lo mostramos grande (mismo GET que el aviso de PPC, cacheado 60 s).
    const seenIn = new Set();
    let seededIn = false;
    async function watchIncomingEmoji() {
        const nick = me();
        if (!nick) return;
        try {
            const txs = listOf(await api('GET', '/transactions?limit=30&offset=0'), 'transactions');
            const fresh = [];
            txs.forEach((tx) => {
                const k = tx.id != null ? 'i' + tx.id : txTime(tx) + '|' + txFrom(tx) + '|' + tx.amount;
                if (seenIn.has(k)) return;
                seenIn.add(k);
                if (seededIn && lower(txTo(tx)) === lower(nick) && lower(txFrom(tx)) !== lower(nick)) fresh.push(tx);
            });
            seededIn = true;
            if (!fresh.length) return;
            const withEmoji = fresh.map((tx) => splitNote(tx.note).emoji).find(Boolean) || '';
            if (window.PBStudioPlus) window.PBStudioPlus.celebrate('recv', withEmoji);
        } catch (e) { /* se reintenta */ }
    }

    // ═══════════════ 3. HISTORIAL CON BUSCADOR Y FILTROS ═══════════════
    let histCache = null;
    function mountHistoryFilters() {
        const list = document.getElementById('history-tx-list');
        if (!list || document.getElementById('pbz-hf')) return;
        const box = document.createElement('div');
        box.id = 'pbz-hf';
        box.className = 'glass-card pbz-hf';
        box.innerHTML =
            '<div class="pbz-hf-row"><input class="form-control" id="pbz-hf-q" placeholder="Buscar persona o nota" aria-label="Buscar en el historial">' +
            '<select class="form-control" id="pbz-hf-dir" aria-label="Tipo"><option value="">Todo</option><option value="in">Lo que entró</option><option value="out">Lo que salió</option></select></div>' +
            '<div class="pbz-hf-row"><input class="form-control" id="pbz-hf-min" type="number" min="0" inputmode="numeric" placeholder="Monto desde" aria-label="Monto mínimo">' +
            '<input class="form-control" id="pbz-hf-max" type="number" min="0" inputmode="numeric" placeholder="hasta" aria-label="Monto máximo"></div>' +
            '<div class="pbz-hf-row"><label class="pbz-hf-l">Desde<input class="form-control" id="pbz-hf-from" type="date"></label>' +
            '<label class="pbz-hf-l">Hasta<input class="form-control" id="pbz-hf-to" type="date"></label></div>' +
            '<div class="pbz-hf-row pbz-hf-foot"><span id="pbz-hf-count" class="pbz-sub"></span><button type="button" class="btn btn-secondary btn-sm" id="pbz-hf-clear">Limpiar</button></div>';
        list.insertAdjacentElement('beforebegin', box);
        let t = null;
        const run = () => { clearTimeout(t); t = setTimeout(applyHistoryFilters, 250); };
        box.querySelectorAll('input,select').forEach((el) => el.addEventListener('input', run));
        box.querySelector('#pbz-hf-clear').addEventListener('click', () => {
            box.querySelectorAll('input').forEach((el) => { el.value = ''; });
            box.querySelector('#pbz-hf-dir').value = '';
            applyHistoryFilters();
        });
    }
    function readFilters() {
        const v = (id) => (document.getElementById(id)?.value || '').trim();
        return { q: lower(v('pbz-hf-q')).replace(/^@/, ''), dir: v('pbz-hf-dir'), min: v('pbz-hf-min'), max: v('pbz-hf-max'), from: v('pbz-hf-from'), to: v('pbz-hf-to') };
    }
    /** Filtro puro (también lo usan las pruebas). */
    function filterTx(txs, f, nick) {
        const n = lower(nick);
        const min = f.min === '' ? null : Number(f.min);
        const max = f.max === '' ? null : Number(f.max);
        return txs.filter((tx) => {
            const isIn = lower(txTo(tx)) === n && lower(txFrom(tx)) !== n;
            if (f.dir === 'in' && !isIn) return false;
            if (f.dir === 'out' && isIn) return false;
            const amt = txAmount(tx);
            if (min != null && amt < min) return false;
            if (max != null && amt > max) return false;
            const day = ymd(txTime(tx));
            if (f.from && day < f.from) return false;
            if (f.to && day > f.to) return false;
            if (f.q) {
                const other = isIn ? txFrom(tx) : txTo(tx);
                const hay = lower(other) + ' ' + lower(splitNote(tx.note).text) + ' ' + lower(tx.type) + ' ' + lower(tx.category);
                if (!hay.includes(f.q)) return false;
            }
            return true;
        });
    }
    const active = (f) => !!(f.q || f.dir || f.min || f.max || f.from || f.to);
    async function applyHistoryFilters() {
        const list = document.getElementById('history-tx-list');
        const count = document.getElementById('pbz-hf-count');
        const more = document.getElementById('load-more-tx-btn');
        const f = readFilters();
        if (!active(f)) {
            if (count) count.textContent = '';
            if (more) more.style.display = '';
            if (typeof loadRecentTx === 'function') loadRecentTx();
            return;
        }
        if (!list) return;
        if (count) count.textContent = 'Buscando…';
        try {
            if (!histCache || Date.now() - histCache.at > 60000) histCache = { at: Date.now(), txs: await allMyTx(500) };
            const out = filterTx(histCache.txs, f, me());
            if (typeof renderHistoryTx === 'function') renderHistoryTx(list, out.slice(0, 200));
            if (more) more.style.display = 'none';
            const total = out.reduce((a, tx) => a + txAmount(tx), 0);
            if (count) count.textContent = out.length + ' movimiento' + (out.length === 1 ? '' : 's') + ' · ' + ppc(total) + (out.length > 200 ? ' (se ven los 200 más nuevos)' : '');
        } catch (e) {
            if (count) count.textContent = errMsg(e);
        }
    }

    // ═══════════════ 4. AVISO DE PRÉSTAMO POR VENCER ═══════════════
    async function dueSoon() {
        const items = [];
        try {
            const d = await fresh('/v4/due-soon');
            listOf(d, 'items').forEach((x) => items.push({ kind: x.kind, ref: String(x.ref_id ?? ''), amount: int(x.amount), due: new Date(x.due_at).getTime(), to: x.to_nick }));
        } catch (e) {
            // Sin la ruta nueva: miramos el préstamo del banco.
            try {
                const st = await api('GET', '/v3/loans/state');
                const a = st && st.active;
                if (a && !a.overdue && a.dueAt) items.push({ kind: 'loan', ref: String(a.id ?? 'loan'), amount: int(a.total ?? a.remaining ?? (int(a.principal) + int(a.interest) + int(a.lateFee))), due: new Date(a.dueAt).getTime() });
            } catch (e2) { /* sin préstamo */ }
        }
        const now = Date.now();
        return items.filter((x) => x.due > now && x.due - now <= 48 * 3600000).sort((a, b) => a.due - b.due);
    }
    async function renderDueBanner() {
        const page = document.querySelector('#page-dashboard .page-inner');
        if (!page || !me()) return;
        let el = document.getElementById('pbz-due');
        if (!el) {
            el = document.createElement('div');
            el.id = 'pbz-due';
            el.className = 'pbz-due';
            el.dataset.pbBlock = 'vence';
            const anchor = document.getElementById('dash-loan-alert');
            if (anchor) anchor.insertAdjacentElement('afterend', el); else page.prepend(el);
        }
        const items = await dueSoon();
        if (!items.length) { el.hidden = true; el.innerHTML = ''; return; }
        el.hidden = false;
        el.innerHTML = items.map((x) => {
            const hours = Math.max(1, Math.round((x.due - Date.now()) / 3600000));
            const when = hours <= 24 ? 'vence en ' + hours + ' h' : 'vence ' + fmtDate(x.due, true);
            const what = x.kind === 'debt' ? 'Le debes ' + ppc(x.amount) + (x.to ? ' a ' + H(x.to) : '') : 'Tu préstamo de ' + ppc(x.amount);
            return '<div class="pbz-due-row"><i class="fa-solid fa-hourglass-half"></i><span><b>' + what + '</b> ' + when + '.</span>' +
                '<button type="button" class="btn btn-secondary btn-sm" data-go="' + (x.kind === 'debt' ? 'deudas' : 'loans') + '">Pagar</button></div>';
        }).join('');
        el.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { if (typeof showPage === 'function') showPage(b.dataset.go); }));
        // Un aviso por préstamo, una sola vez, aunque abras la app muchas veces.
        const told = store.get('pbz_due_told', {});
        items.filter((x) => x.due - Date.now() <= 24 * 3600000).forEach((x) => {
            const k = x.kind + ':' + x.ref + ':' + x.due;
            if (told[k]) return;
            told[k] = Date.now();
            toast('⏳ ' + (x.kind === 'debt' ? 'Una deuda' : 'Tu préstamo') + ' vence mañana', 'var(--gold)');
            if (document.hidden && typeof _sendNativeOSNotif === 'function') _sendNativeOSNotif('PapusBank', 'Tu préstamo vence en menos de 24 h');
        });
        store.set('pbz_due_told', told);
    }

    // ═══════════════ 9. RECORDATORIO DE VERIFICACIÓN EN 2 PASOS ═══════════════
    function renderTwofaNudge() {
        const page = document.querySelector('#page-dashboard .page-inner');
        if (!page || !me()) return;
        const on = !!(currentUser.twofa_enabled || currentUser.twofaEnabled || currentUser.twofa === true);
        let el = document.getElementById('pbz-2fa');
        const later = store.get('pbz_2fa_later', 0);
        if (on || Date.now() - later < 7 * 86400000) { if (el) el.remove(); return; }
        if (el) return;
        el = document.createElement('div');
        el.id = 'pbz-2fa';
        el.className = 'glass-card pbz-2fa';
        el.innerHTML = '<i class="fa-solid fa-shield-halved"></i><div><b>Protege tu cuenta</b><div class="pbz-sub">Activa la verificación en 2 pasos. Toma 1 minuto y es para todos.</div></div>' +
            '<button type="button" class="btn btn-primary btn-sm" id="pbz-2fa-go">Activar</button><button type="button" class="btn-icon" id="pbz-2fa-x" aria-label="Recordar después"><i class="fa-solid fa-xmark"></i></button>';
        const anchor = document.querySelector('#page-dashboard .quick-actions');
        if (anchor) anchor.insertAdjacentElement('beforebegin', el); else page.appendChild(el);
        el.querySelector('#pbz-2fa-go').addEventListener('click', () => { if (typeof showPage === 'function') showPage('verificacion'); });
        el.querySelector('#pbz-2fa-x').addEventListener('click', () => { store.set('pbz_2fa_later', Date.now()); el.remove(); });
    }

    // ═══════════════ PÁGINA «PAPU CLUB» ═══════════════
    const TABS = [
        ['metas', 'fa-bullseye', 'Metas'],
        ['mes', 'fa-calendar-days', 'Tu mes'],
        ['logros', 'fa-medal', 'Logros'],
        ['ranking', 'fa-ranking-star', 'Ranking semanal'],
        ['grupo', 'fa-users', 'Cobrar a un grupo'],
        ['nick', 'fa-at', 'Pagar por @nick']
    ];
    let currentTab = 'metas';
    function mountPage() {
        if (document.getElementById('page-pbz')) return;
        const after = document.getElementById('page-pbx') || document.getElementById('page-history');
        if (!after) return;
        const sec = document.createElement('section');
        sec.className = 'page';
        sec.id = 'page-pbz';
        sec.innerHTML = '<div class="page-inner"><h2 class="section-title"><i class="fa-solid fa-crown"></i> Papu Club</h2>' +
            '<div class="pbx-tabs pbz-tabs" role="tablist">' + TABS.map(([id, ic, label]) =>
                '<button type="button" role="tab" class="pbx-tab" data-tab="' + id + '" aria-selected="false"><i class="fa-solid ' + ic + '"></i> ' + label + '</button>').join('') +
            '</div><div id="pbz-body" class="pbx-body"></div></div>';
        after.insertAdjacentElement('afterend', sec);
        sec.querySelector('.pbz-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) openTab(b.dataset.tab); });
        const navAfter = document.getElementById('nav-pbx') || document.getElementById('nav-history');
        if (navAfter && !document.getElementById('nav-pbz')) {
            const a = document.createElement('a');
            a.href = '#';
            a.className = 'sidebar-link';
            a.id = 'nav-pbz';
            a.innerHTML = '<i class="fa-solid fa-crown"></i><span>Papu Club</span>';
            a.addEventListener('click', (e) => { e.preventDefault(); if (typeof showPage === 'function') showPage('pbz'); });
            navAfter.insertAdjacentElement('afterend', a);
        }
    }
    function openTab(id) {
        if (!TABS.some((t) => t[0] === id)) id = 'metas';
        currentTab = id;
        document.querySelectorAll('#page-pbz .pbx-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
        const old = document.getElementById('pbz-body');
        if (!old) return;
        const body = old.cloneNode(false);
        old.replaceWith(body);
        body.innerHTML = '<div class="pbx-loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando…</div>';
        Promise.resolve(RENDER[id](body)).catch((e) => { body.innerHTML = '<div class="pbx-empty">' + H(errMsg(e)) + '</div>'; });
    }
    function card(title, inner, icon) {
        return '<div class="glass-card pbx-card"><h3 class="pbx-h"><i class="fa-solid ' + (icon || 'fa-circle') + '"></i> ' + title + '</h3>' + inner + '</div>';
    }
    const field = (label, input) => '<div class="form-group"><label class="form-label">' + label + '</label>' + input + '</div>';
    const amountInput = (id, ph) => '<input class="form-control" id="' + id + '" type="number" min="1" step="1" inputmode="numeric" placeholder="' + H(ph || 'Monto') + '">';
    function askAmount(title, max) {
        return new Promise((resolve) => {
            const wrap = document.createElement('div');
            wrap.className = 'pbp-modal';
            wrap.innerHTML = '<div class="pbp-modal-card glass-card" role="dialog" aria-modal="true" aria-label="' + H(title) + '"><div class="pbp-modal-head"><h3>' + H(title) + '</h3></div>' +
                amountInput('pbz-ask-amt', max ? 'Hasta ' + ppc(max) : 'Monto') +
                '<div class="pbx-btns" style="margin-top:12px"><button type="button" class="btn btn-secondary" data-x>Cancelar</button><button type="button" class="btn btn-primary" data-ok>Confirmar</button></div></div>';
            document.body.appendChild(wrap);
            const inp = wrap.querySelector('input');
            setTimeout(() => inp.focus(), 50);
            const done = (v) => { wrap.remove(); resolve(v); };
            wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-x]')) done(null); });
            wrap.querySelector('[data-ok]').addEventListener('click', () => { const n = int(inp.value); if (n < 1) { inp.focus(); return; } done(n); });
            inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') wrap.querySelector('[data-ok]').click(); if (e.key === 'Escape') done(null); });
        });
    }
    function refreshBalance() { try { if (typeof refreshBankAccount === 'function') refreshBankAccount(); } catch (e) {} }

    // ═══════════════ 2. METAS DE AHORRO ═══════════════
    const GOAL_EMOJIS = ['🎯', '🎮', '📱', '👟', '🎧', '✈️', '🎂', '🏍️', '💻', '🎁', '🐷', '💎'];
    async function renderGoals(body) {
        const goals = listOf(await fresh('/v4/goals'), 'goals');
        let roundup = null;
        try { roundup = await api('GET', '/v4/roundup'); } catch (e) {}
        const open = goals.filter((g) => !g.closed_at).sort((a, b) => (b.from_roundup ? 1 : 0) - (a.from_roundup ? 1 : 0));
        body.innerHTML =
            card('Nueva meta',
                '<div class="pbx-grid">' + field('¿Para qué ahorras?', '<input class="form-control" id="pbz-g-name" maxlength="40" placeholder="Ej: audífonos nuevos">') +
                field('Cuánto necesitas', amountInput('pbz-g-target', 'Objetivo en PPC')) + '</div>' +
                field('Emoji', '<div class="pbz-emojis" id="pbz-g-emojis">' + GOAL_EMOJIS.map((e, i) => '<button type="button" class="pbz-em' + (i === 0 ? ' on' : '') + '" data-em="' + e + '">' + e + '</button>').join('') + '</div>') +
                '<div class="pbx-grid">' + field('Fecha límite (opcional)', '<input class="form-control" id="pbz-g-date" type="date">') +
                '<label class="pbx-check" style="align-self:end"><input type="checkbox" id="pbz-g-ru"> Es mi meta principal 🐷</label></div>' +
                '<button type="button" class="btn btn-primary" id="pbz-g-go"><i class="fa-solid fa-bullseye"></i> Crear meta</button>', 'fa-plus') +
            card('Tus metas', open.length ? open.map((g) => {
                const pct = int(g.target) > 0 ? Math.min(100, Math.round(int(g.saved) * 100 / int(g.target))) : 0;
                const left = Math.max(0, int(g.target) - int(g.saved));
                const days = g.deadline ? Math.ceil((new Date(g.deadline + 'T23:59:59-05:00').getTime() - Date.now()) / 86400000) : null;
                const perDay = days && days > 0 && left > 0 ? Math.ceil(left / days) : 0;
                return '<div class="pbz-goal' + (g.reached_at ? ' done' : '') + '">' +
                    '<div class="pbz-goal-top"><span class="pbz-goal-em">' + H(g.emoji || '🎯') + '</span><div><b>' + H(g.name) + '</b>' +
                    (g.from_roundup ? ' <span class="pbx-pill ok">🐷 principal</span>' : '') + (g.reached_at ? ' <span class="pbx-pill ok">¡Cumplida!</span>' : '') +
                    '<div class="pbz-sub">' + ppc(g.saved) + ' de ' + ppc(g.target) + (left && !g.reached_at ? ' · faltan ' + ppc(left) : '') +
                    (days != null ? ' · ' + (days >= 0 ? 'quedan ' + days + ' días' : 'la fecha pasó') : '') + (perDay ? ' · ~' + ppc(perDay) + '/día' : '') + '</div></div>' +
                    '<b class="pbz-goal-pct">' + pct + '%</b></div>' +
                    '<div class="pbx-bar pbz-bar"><span style="width:' + pct + '%"></span></div>' +
                    '<div class="pbx-btns"><button type="button" class="btn btn-primary btn-sm" data-dep="' + int(g.id) + '"><i class="fa-solid fa-plus"></i> Guardar PPC</button>' +
                    (int(g.saved) > 0 ? '<button type="button" class="btn btn-secondary btn-sm" data-wd="' + int(g.id) + '" data-max="' + int(g.saved) + '">Sacar</button>' : '') +
                    (!g.from_roundup ? '<button type="button" class="btn btn-secondary btn-sm" data-ru="' + int(g.id) + '">🐷 Hacer principal</button>' : '') +
                    '<button type="button" class="btn btn-secondary btn-sm pbz-danger" data-close="' + int(g.id) + '">Cerrar meta</button></div></div>';
            }).join('') : '<div class="pbx-empty">Todavía no tienes metas. Crea la primera arriba.</div>', 'fa-bullseye') +
            (roundup ? card('Alcancía', '<p class="pbp-muted">' + (roundup.enabled
                ? 'Tu alcancía lleva ' + ppc(roundup.total_saved) + ' ahorrados con redondeo, guardados en tu bóveda.' + (open.some((g) => g.from_roundup) ? ' Cuando quieras, pásalos a tu meta principal 🐷 con Guardar PPC.' : ' Marca una meta como principal 🐷 para tenerla siempre arriba.')
                : 'Tu alcancía está apagada. Actívala en Mi Banco+ → Alcancía y ahorra en cada envío.') + '</p>', 'fa-piggy-bank') : '');

        let emoji = GOAL_EMOJIS[0];
        body.querySelector('#pbz-g-emojis').addEventListener('click', (e) => {
            const b = e.target.closest('[data-em]');
            if (!b) return;
            emoji = b.dataset.em;
            body.querySelectorAll('#pbz-g-emojis [data-em]').forEach((x) => x.classList.toggle('on', x === b));
        });
        body.querySelector('#pbz-g-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const name = body.querySelector('#pbz-g-name').value.trim();
            const target = int(body.querySelector('#pbz-g-target').value);
            const deadline = body.querySelector('#pbz-g-date').value || null;
            if (name.length < 2) return toast('Ponle nombre a la meta', BAD);
            if (target < 1) return toast('Escribe cuánto necesitas', BAD);
            try { await api('POST', '/v4/goals', { name, emoji, target, deadline, from_roundup: body.querySelector('#pbz-g-ru').checked }); toast('Meta creada 🎯', OK); openTab('metas'); }
            catch (err) { toast(errMsg(err), BAD); }
        }));
        body.addEventListener('click', async (e) => {
            const dep = e.target.closest('[data-dep]'), wd = e.target.closest('[data-wd]'), ru = e.target.closest('[data-ru]'), cl = e.target.closest('[data-close]');
            try {
                if (dep) {
                    const n = await askAmount('¿Cuánto guardas en la meta?', typeof bankAccount !== 'undefined' && bankAccount ? int(bankAccount.balance) : 0);
                    if (!n) return;
                    const r = await api('POST', '/v4/goals/' + int(dep.dataset.dep) + '/deposit', { amount: n });
                    toast(r && r.reached_at ? '¡Cumpliste tu meta! 🎉' : ppc(n) + ' guardados 🐷', OK);
                    if (r && r.reached_at && window.PBStudioPlus) window.PBStudioPlus.celebrate('send', '🎯');
                    refreshBalance(); openTab('metas');
                } else if (wd) {
                    const n = await askAmount('¿Cuánto sacas de la meta?', int(wd.dataset.max));
                    if (!n) return;
                    await api('POST', '/v4/goals/' + int(wd.dataset.wd) + '/withdraw', { amount: n });
                    toast(ppc(n) + ' volvieron a tu saldo', OK); refreshBalance(); openTab('metas');
                } else if (ru) {
                    await api('PATCH', '/v4/goals/' + int(ru.dataset.ru), { from_roundup: true });
                    toast('Ahora es tu meta principal 🐷', OK); openTab('metas');
                } else if (cl) {
                    const ok = typeof showConfirm === 'function' ? await showConfirm('Cerrar meta', 'Lo que ahorraste en esta meta vuelve a tu saldo.', 'Cerrar meta') : confirm('¿Cerrar la meta? Lo ahorrado vuelve a tu saldo.');
                    if (!ok) return;
                    await api('DELETE', '/v4/goals/' + int(cl.dataset.close));
                    toast('Meta cerrada. El dinero volvió a tu saldo.', OK); refreshBalance(); openTab('metas');
                }
            } catch (err) { toast(errMsg(err), BAD); }
        });
    }

    // ═══════════════ 5. TU MES EN PPC ═══════════════
    /** Resumen puro de un mes (también lo usan las pruebas). */
    function monthSummary(txs, nick, month) {
        const n = lower(nick);
        const mine = txs.filter((tx) => monthOf(txTime(tx)) === month);
        let inT = 0, outT = 0, biggestOut = null, biggestIn = null;
        const people = new Map(), days = new Map(), emojis = new Map();
        for (const tx of mine) {
            const isIn = lower(txTo(tx)) === n && lower(txFrom(tx)) !== n;
            const amt = txAmount(tx);
            const other = isIn ? txFrom(tx) : txTo(tx);
            if (isIn) { inT += amt; if (!biggestIn || amt > txAmount(biggestIn)) biggestIn = tx; }
            else { outT += amt; if (!biggestOut || amt > txAmount(biggestOut)) biggestOut = tx; }
            if (other && lower(other) !== n) {
                const p = people.get(lower(other)) || { nick: other, count: 0, total: 0 };
                p.count += 1; p.total += amt; people.set(lower(other), p);
            }
            const d = ymd(txTime(tx));
            days.set(d, (days.get(d) || 0) + 1);
            const em = splitNote(tx.note).emoji;
            if (em) emojis.set(em, (emojis.get(em) || 0) + 1);
        }
        const top = [...people.values()].sort((a, b) => b.count - a.count || b.total - a.total)[0] || null;
        const busiest = [...days.entries()].sort((a, b) => b[1] - a[1])[0] || null;
        const emoji = [...emojis.entries()].sort((a, b) => b[1] - a[1])[0] || null;
        return { month, count: mine.length, inT, outT, net: inT - outT, people: people.size, top, busiest, biggestOut, biggestIn, emoji: emoji ? emoji[0] : '' };
    }
    function monthName(m) {
        const [y, mo] = m.split('-').map(Number);
        return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    }
    async function renderMonth(body) {
        const txs = await allMyTx(1000);
        const months = [...new Set(txs.map((tx) => monthOf(txTime(tx))))].sort().reverse().slice(0, 12);
        const now = monthOf(Date.now());
        if (!months.includes(now)) months.unshift(now);
        let sel = months[0];
        const draw = () => {
            const s = monthSummary(txs, me(), sel);
            const slides = [
                ['fa-calendar', 'Tu ' + monthName(sel), s.count ? s.count + ' movimientos' : 'Sin movimientos todavía'],
                ['fa-arrow-down', 'Te entraron', ppc(s.inT)],
                ['fa-arrow-up', 'Enviaste', ppc(s.outT)],
                ['fa-scale-balanced', s.net >= 0 ? 'Quedaste arriba' : 'Gastaste de más', (s.net >= 0 ? '+' : '−') + ppc(Math.abs(s.net))],
                ['fa-user-group', 'Tu papu del mes', s.top ? '@' + H(s.top.nick) + ' · ' + s.top.count + ' movimientos' : 'Nadie aún'],
                ['fa-fire', 'Tu día más movido', s.busiest ? fmtDate(s.busiest[0] + 'T12:00:00-05:00') + ' · ' + s.busiest[1] + ' movimientos' : '—'],
                ['fa-trophy', 'Tu envío más grande', s.biggestOut ? ppc(s.biggestOut.amount) + ' a @' + H(txTo(s.biggestOut)) : '—'],
                ['fa-face-smile', 'Tu emoji del mes', s.emoji || 'Prueba mandar PPC con emoji 😉']
            ];
            body.innerHTML = '<div class="pbz-month-pick">' + months.map((m) => '<button type="button" class="pbz-chip' + (m === sel ? ' on' : '') + '" data-m="' + m + '">' + H(monthName(m)) + '</button>').join('') + '</div>' +
                '<div class="pbz-wrapped" id="pbz-wrapped">' + slides.map((x, i) => '<div class="pbz-slide" style="--i:' + i + '"><i class="fa-solid ' + x[0] + '"></i><span>' + x[1] + '</span><b>' + x[2] + '</b></div>').join('') + '</div>' +
                '<div class="pbx-btns"><button type="button" class="btn btn-secondary" id="pbz-wr-copy"><i class="fa-solid fa-copy"></i> Copiar resumen</button></div>';
            body.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => { sel = b.dataset.m; draw(); }));
            body.querySelector('#pbz-wr-copy').addEventListener('click', () => {
                const txt = '💰 Mi ' + monthName(sel) + ' en PapusBank\n' + '⬇️ Me entraron ' + ppc(s.inT) + '\n⬆️ Envié ' + ppc(s.outT) + '\n' +
                    (s.top ? '👑 Mi papu del mes: @' + s.top.nick + '\n' : '') + (s.emoji ? 'Mi emoji: ' + s.emoji + '\n' : '') + '#PapusBank';
                navigator.clipboard?.writeText(txt).then(() => toast('Resumen copiado 📋', OK), () => toast('No pude copiar', BAD));
            });
        };
        draw();
    }

    // ═══════════════ 6. LOGROS E INSIGNIAS ═══════════════
    /** Calcula las insignias (también lo usan las pruebas). */
    function computeBadges(txs, nick, goals) {
        const n = lower(nick);
        const sent = txs.filter((tx) => lower(txFrom(tx)) === n && lower(txTo(tx)) !== n);
        const got = txs.filter((tx) => lower(txTo(tx)) === n && lower(txFrom(tx)) !== n);
        const people = new Set(sent.map((tx) => lower(txTo(tx))));
        const days = [...new Set(txs.map((tx) => ymd(txTime(tx))))].sort();
        let streak = 0, best = 0, prev = null;
        for (const d of days) {
            const cur = new Date(d + 'T00:00:00Z').getTime();
            streak = prev != null && cur - prev === 86400000 ? streak + 1 : 1;
            best = Math.max(best, streak);
            prev = cur;
        }
        const emojiSends = sent.filter((tx) => splitNote(tx.note).emoji).length;
        const reached = (goals || []).filter((g) => g.reached_at).length;
        const saved = (goals || []).reduce((a, g) => a + int(g.saved), 0);
        const big = sent.reduce((m, tx) => Math.max(m, txAmount(tx)), 0);
        const B = (id, icon, name, how, cur, goal) => ({ id, icon, name, how, cur: Math.min(cur, goal), goal, done: cur >= goal });
        return [
            B('primer', '🚀', 'Primer envío', 'Envía PPC por primera vez', sent.length, 1),
            B('diez', '💸', 'Envíos x10', 'Haz 10 envíos', sent.length, 10),
            B('cien', '👑', 'Leyenda del envío', 'Haz 100 envíos', sent.length, 100),
            B('recibe', '🧲', 'Imán de PPC', 'Recibe 10 pagos', got.length, 10),
            B('social', '🫂', 'Papu social', 'Envía a 10 personas distintas', people.size, 10),
            B('racha3', '🔥', 'Racha de 3', 'Muévete 3 días seguidos', best, 3),
            B('racha7', '⚡', 'Racha de 7', 'Muévete 7 días seguidos', best, 7),
            B('emoji', '😜', 'Con estilo', 'Manda 5 envíos con emoji', emojiSends, 5),
            B('meta', '🎯', 'Meta cumplida', 'Cumple una meta de ahorro', reached, 1),
            B('ahorro', '🐷', 'Ahorrador', 'Junta 10.000 PPC en metas', saved, 10000),
            B('ballena', '🐋', 'Ballena', 'Haz un envío de 50.000 PPC o más', big >= 50000 ? 1 : 0, 1)
        ];
    }
    async function renderBadges(body) {
        const txs = await allMyTx(1000);
        let goals = [];
        try { goals = listOf(await api('GET', '/v4/goals'), 'goals'); } catch (e) {}
        const badges = computeBadges(txs, me(), goals);
        const done = badges.filter((b) => b.done).length;
        const known = new Set(store.get('pbz_badges_' + me(), []));
        const fresh = badges.filter((b) => b.done && !known.has(b.id));
        store.set('pbz_badges_' + me(), badges.filter((b) => b.done).map((b) => b.id));
        body.innerHTML = card('Tus insignias · ' + done + ' de ' + badges.length,
            '<div class="pbz-badges">' + badges.map((b) => '<div class="pbz-badge' + (b.done ? ' on' : '') + (fresh.some((f) => f.id === b.id) && known.size ? ' new' : '') + '">' +
                '<span class="pbz-badge-ic">' + b.icon + '</span><b>' + H(b.name) + '</b><span class="pbz-sub">' + H(b.how) + '</span>' +
                (b.done ? '<span class="pbx-pill ok">Lograda</span>' : '<div class="pbx-bar"><span style="width:' + Math.round(b.cur * 100 / b.goal) + '%"></span></div><span class="pbz-sub">' + b.cur.toLocaleString('es') + ' / ' + b.goal.toLocaleString('es') + '</span>') +
                '</div>').join('') + '</div><p class="pbp-muted">Se calculan con tus últimos movimientos. Las de ahorro necesitan las metas.</p>', 'fa-medal');
        if (fresh.length && known.size && window.PBStudioPlus) window.PBStudioPlus.celebrate('send', fresh[0].icon);
    }

    // ═══════════════ 7. RANKING SEMANAL ═══════════════
    async function renderRanking(body) {
        const d = await fresh('/v4/weekly-rank');
        const boards = d.boards || {};
        const opted = !!d.opted_in;
        const B = [['activos', '🔥 Más activos', (v) => v + ' envíos'], ['generosos', '💝 Más generosos', ppc], ['ahorradores', '🐷 Mejores ahorradores', ppc]];
        body.innerHTML = card('Ranking de la semana',
            '<p class="pbp-muted">Solo sale quien se apunta. Nunca se muestran saldos. Empieza cada lunes.</p>' +
            '<label class="pbx-switch"><input type="checkbox" id="pbz-rk-on"' + (opted ? ' checked' : '') + '> <span>Quiero salir en el ranking</span></label>', 'fa-ranking-star') +
            B.map(([k, title, f]) => {
                const rows = listOf(boards[k], k);
                return card(title, rows.length ? '<ol class="pbz-rank">' + rows.map((r, i) =>
                    '<li class="' + (lower(r.nick) === lower(me()) ? 'me' : '') + '"><span class="pbz-pos">' + (['🥇', '🥈', '🥉'][i] || (i + 1)) + '</span><b>@' + H(r.nick) + '</b><span>' + f(int(r.value)) + '</span></li>').join('') + '</ol>'
                    : '<div class="pbx-empty">Nadie todavía esta semana.</div>', 'fa-list-ol');
            }).join('');
        body.querySelector('#pbz-rk-on').addEventListener('change', async (e) => {
            const on = e.currentTarget.checked;
            try { await api('PUT', '/v4/weekly-rank/optin', { opt_in: on }); toast(on ? 'Ya sales en el ranking 🏆' : 'Ya no sales en el ranking', OK); openTab('ranking'); }
            catch (err) { e.currentTarget.checked = !on; toast(errMsg(err), BAD); }
        });
    }

    // ═══════════════ 8. COBRAR A UN GRUPO DE PAPUSWHATS ═══════════════
    async function renderGroupCharge(body) {
        const groups = listOf(await fresh('/v4/pw-groups'), 'groups').filter((g) => g && g.id != null);
        if (!groups.length) {
            body.innerHTML = card('Cobrar a un grupo', '<div class="pbx-empty">No estás en grupos de PapusWhats todavía.</div>', 'fa-users');
            return;
        }
        body.innerHTML = card('Cobrar a un grupo de PapusWhats',
            field('Grupo', '<select class="form-control" id="pbz-gc-g">' + groups.map((g) => '<option value="' + int(g.id) + '">' + H(g.name) + ' (' + listOf(g.members, 'members').length + ')</option>').join('') + '</select>') +
            '<div class="pbx-grid">' + field('Qué fue', '<input class="form-control" id="pbz-gc-t" maxlength="60" placeholder="Ej: la vaca del asado">') + field('Total', amountInput('pbz-gc-total', 'Total en PPC')) + '</div>' +
            '<label class="pbx-check"><input type="checkbox" id="pbz-gc-me" checked> Yo también pongo mi parte</label>' +
            '<div class="pbx-preview" id="pbz-gc-prev"></div>' +
            '<p class="pbp-muted">A cada uno le llega su parte en Mi Banco+ → Pedir PPC, y sale un aviso en el grupo.</p>' +
            '<button type="button" class="btn btn-primary" id="pbz-gc-go"><i class="fa-solid fa-users"></i> Cobrar al grupo</button>', 'fa-users');
        const prev = () => {
            const g = groups.find((x) => String(x.id) === body.querySelector('#pbz-gc-g').value);
            const others = listOf(g && g.members, 'members').filter((m) => lower(m) !== lower(me()));
            const total = int(body.querySelector('#pbz-gc-total').value);
            const parts = others.length + (body.querySelector('#pbz-gc-me').checked ? 1 : 0);
            const each = parts ? Math.ceil(total / parts) : 0;
            body.querySelector('#pbz-gc-prev').innerHTML = total > 0 && others.length ? 'Cada uno paga <b>' + ppc(each) + '</b> · ' + others.length + ' personas' : '';
            return { g, others, total };
        };
        body.querySelectorAll('input,select').forEach((el) => el.addEventListener('input', prev));
        body.querySelector('#pbz-gc-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const { g, others, total } = prev();
            const title = body.querySelector('#pbz-gc-t').value.trim();
            if (!g || !others.length) return toast('Ese grupo no tiene a nadie más', BAD);
            if (title.length < 2) return toast('Escribe qué fue', BAD);
            if (total < 1) return toast('Escribe el total', BAD);
            try {
                await api('POST', '/v4/pw-groups/' + int(g.id) + '/charge', { title, total, include_me: body.querySelector('#pbz-gc-me').checked });
                toast('Cobro enviado al grupo ✅', OK);
                if (window.MiBancoPlus && typeof showPage === 'function') { showPage('pbx'); window.MiBancoPlus.openTab('split'); }
            } catch (err) { toast(errMsg(err), BAD); }
        }));
    }

    // ═══════════════ 1. PAGAR POR @NICK (pestaña) ═══════════════
    async function renderNick(body) {
        body.innerHTML = card('Pagar por @nick',
            '<p class="pbp-muted">Escribe el @nick de la persona y el monto. Te llevo a Enviar con todo listo para confirmar.</p>' +
            '<div class="pbx-grid">' + field('A quién', '<input class="form-control" id="pbz-pn-n" maxlength="41" placeholder="@nick" autocomplete="off">') + field('Monto', amountInput('pbz-pn-a', 'PPC')) + '</div>' +
            '<button type="button" class="btn btn-primary" id="pbz-pn-go"><i class="fa-solid fa-at"></i> Continuar</button>', 'fa-at');
        const go = (e) => busy(e && e.currentTarget, () => payByNick(body.querySelector('#pbz-pn-n').value, int(body.querySelector('#pbz-pn-a').value)));
        body.querySelector('#pbz-pn-go').addEventListener('click', go);
        body.querySelector('#pbz-pn-n').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    }

    const RENDER = { metas: renderGoals, mes: renderMonth, logros: renderBadges, ranking: renderRanking, grupo: renderGroupCharge, nick: renderNick };

    // ═══════════════ ARRANQUE ═══════════════
    function wrapGlobal(name, after) {
        const orig = window[name];
        if (typeof orig !== 'function' || orig.__pbz) return;
        const wrapped = function () {
            const out = orig.apply(this, arguments);
            const args = arguments;
            try {
                if (out && typeof out.then === 'function') out.then(() => after.apply(null, args), () => {});
                else after.apply(null, args);
            } catch (e) { console.warn('[PapuClub]', name, e); }
            return out;
        };
        wrapped.__pbz = true;
        window[name] = wrapped;
    }
    function onPage(id) {
        if (!me()) return;
        mountPage();
        if (id === 'pbz') {
            document.getElementById('page-pbz')?.classList.add('active');
            const t = document.getElementById('page-header-title');
            if (t) t.innerHTML = '<i class="fa-solid fa-crown"></i> Papu Club';
            document.getElementById('nav-pbz')?.classList.add('active');
            openTab(currentTab);
        }
        if (id === 'transfer') decorateTransferPage();
        if (id === 'history') { mountHistoryFilters(); }
        if (id === 'dashboard') { renderDueBanner(); renderTwofaNudge(); }
    }
    function install() {
        wrapGlobal('showPage', onPage);
        wrapGlobal('renderHistoryTx', (c) => decorateNotes(c));
        wrapGlobal('renderRecentTx', (c) => decorateNotes(c));
        const t = setInterval(() => {
            if (!me()) return;
            clearInterval(t);
            mountPage();
            wrapTransfer();
            decorateTransferPage();
            mountHistoryFilters();
            decorateNotes();
            renderDueBanner();
            renderTwofaNudge();
            watchIncomingEmoji();
            setInterval(() => { if (!document.hidden) watchIncomingEmoji(); }, 60000);
            setInterval(() => { if (!document.hidden) renderDueBanner(); }, 15 * 60000);
        }, 700);
    }

    window.PapuClub = { splitNote, filterTx, monthSummary, computeBadges, payByNick, openTab, SEND_EMOJIS };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
    else install();
})();
