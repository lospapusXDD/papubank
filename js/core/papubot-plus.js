/* ═══════════════════════════════════════════════════════════════════════
   PapuBot 3.0 — opciones nuevas (dic-2026)
   1. Botones arreglados: [[ir:ID]] solo abre páginas que existen (con alias para los IDs viejos).
   2. Preparar envíos: "mándale 500 a juan" o [[enviar:nick|monto|nota]] abre Transferir
      ya lleno; el envío siempre lo confirma la persona con el botón de siempre.
   3. Resumen de mi mes: números reales del historial + consejos de la IA.
   4. Avisos al abrir: préstamos por vencer, pedidos de PPC, misiones listas y 2FA apagado.
   5. Respuestas sugeridas: chips [[sug:...]] debajo de cada respuesta.
   6. Comandos rápidos sin IA: /ayuda /saldo /ranking /deudas /mes /avisos /enviar /modo /limpiar.
   7. Personalidades nuevas: profe, corto y coach (la lista vive en papubot-guide.js).
   No toca el servidor: usa rutas que ya existen. Si una ruta falla, esa parte se salta.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';
    const NICK_RE = /^[A-Za-z0-9_.\-áéíóúÁÉÍÓÚñÑüÜ]{1,40}$/;
    const H = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const int = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.floor(n) : 0; };
    const ppc = (n) => int(n).toLocaleString('es') + ' PPC';
    const me = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || null;
    const toast = (msg, color) => { if (typeof showToast === 'function') showToast(msg, color); };
    const listOf = (d, key) => Array.isArray(d) ? d : (d && (d[key] || d.items || Object.values(d).find(Array.isArray))) || [];
    const Guide = () => window.PapuBotGuide || null;
    const TZ = 'America/Bogota';

    async function fresh(path) {
        try { delete window._apiCache['GET:' + path]; } catch (e) {}
        return apiFetch('GET', path);
    }

    // ═══════════════ montos: "500", "1.500", "2k", "1,5k", "1m" ═══════════════
    function parseAmount(raw) {
        let s = String(raw || '').toLowerCase().replace(/\s|ppc/g, '');
        const m = s.match(/^(\d+(?:[.,]\d+)*)([km])?$/);
        if (!m) return 0;
        let num = m[1];
        if (m[2]) num = num.replace(',', '.');
        else num = num.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
        let n = parseFloat(num);
        if (!Number.isFinite(n)) return 0;
        if (m[2] === 'k') n *= 1000;
        if (m[2] === 'm') n *= 1000000;
        return Math.floor(n);
    }

    /** "mándale 500 a juan por la pizza" → {nick, amount, note} o null. */
    function parseSendIntent(text) {
        const t = String(text || '').trim();
        const verbs = '(?:m[aá]nd(?:a|ale|ame|ar)|env[ií]a(?:le|r)?|p[aá]ga(?:le|r)?|transfi[eé]re(?:le)?|transferir|deposita(?:le)?|p[aá]sa(?:le)?|dale)';
        let m = t.match(new RegExp('^' + verbs + '\\s+(\\d[\\d.,]*\\s*[km]?)\\s*(?:ppc\\s*)?(?:a|para)\\s+@?([^\\s,;:!?]+)(?:\\s+(?:por|de|para|nota:?)\\s+(.+))?$', 'i'));
        if (m) return clean(m[2], m[1], m[3]);
        m = t.match(new RegExp('^' + verbs + '\\s+(?:a\\s+)?@?([^\\s,;:!?]+)\\s+(\\d[\\d.,]*\\s*[km]?)\\s*(?:ppc)?(?:\\s+(?:por|de|para|nota:?)\\s+(.+))?$', 'i'));
        if (m) return clean(m[1], m[2], m[3]);
        return null;
        function clean(nick, amt, note) {
            const n = String(nick || '').replace(/[.]+$/, '');
            const a = parseAmount(amt);
            if (!NICK_RE.test(n) || a <= 0) return null;
            return { nick: n, amount: a, note: String(note || '').trim().slice(0, 120) };
        }
    }

    // ═══════════════ ir a una página / preparar un envío ═══════════════
    function go(raw) {
        const G = Guide();
        const id = G ? G.pageId(raw) : String(raw || '');
        if (!id) { toast('Esa sección no existe 🤔', 'var(--gold)'); return; }
        if (id === 'chat') { if (typeof toggleChatPanel === 'function') toggleChatPanel(); return; }
        if (typeof showPage === 'function') showPage(id);
    }

    async function prepareSend(nick, amount, note) {
        const n = String(nick || '').replace(/^@/, '');
        if (!NICK_RE.test(n)) { toast('Ese nick no parece válido', 'var(--danger)'); return; }
        if (n === me()) { toast('No te puedes enviar a ti mismo 😅', 'var(--gold)'); return; }
        if (window.PapuPlus && typeof window.PapuPlus.prefillTransfer === 'function') {
            await window.PapuPlus.prefillTransfer(n, int(amount), note || '');
        } else if (typeof showPage === 'function') {
            showPage('transfer');
            toast('Busca a ' + n + ' y escribe ' + ppc(amount), 'var(--primary)');
        }
    }

    function sendCardHTML(p) {
        return '💸 Te dejo listo el envío. <b>Yo no envío nada</b>: revisa y confirma tú en Transferir.' +
            '<div style="margin-top:6px;padding:8px 10px;border:1px solid var(--dark-border);border-radius:10px;">' +
            '<div><b>Para:</b> @' + H(p.nick) + '</div><div><b>Monto:</b> ' + H(ppc(p.amount)) + '</div>' + (p.note ? '<div><b>Nota:</b> ' + H(p.note) + '</div>' : '') +
            '</div>' + sendButton(p.nick, p.amount, p.note);
    }
    function sendButton(nick, amount, note) {
        return '<button type="button" class="btn btn-primary" style="font-size:10px;padding:3px 9px;margin:6px 4px 0 0;border-radius:12px;" data-pb-send="1" data-nick="' + H(nick) + '" data-amt="' + H(int(amount)) + '" data-note="' + H(note || '') + '"><i class="fa-solid fa-paper-plane"></i> Abrir Transferir ya lleno</button>';
    }
    function goButton(id, label) {
        return '<button type="button" class="btn btn-primary" style="font-size:10px;padding:3px 9px;margin:4px 4px 0 0;border-radius:12px;" data-pb-go="' + H(id) + '"><i class="fa-solid fa-arrow-up-right-from-square"></i> ' + H(label) + '</button>';
    }

    /** Pasa los marcadores de la IA a botones. Recibe texto YA escapado. */
    function renderMarkers(escaped) {
        const G = Guide();
        return String(escaped)
            .replace(/\[\[ir:([a-z0-9_-]+)\|([^\]]{1,60})\]\]/gi, (_, page, label) => {
                const id = G ? G.pageId(page) : null;
                return id ? '<button type="button" class="btn btn-primary" style="font-size:10px;padding:3px 9px;margin:4px 4px 0 0;border-radius:12px;" data-pb-go="' + id + '"><i class="fa-solid fa-arrow-up-right-from-square"></i> ' + label + '</button>' : label;
            })
            .replace(/\[\[enviar:([^|\]]{1,45})\|([^|\]]{1,20})(?:\|([^\]]{0,120}))?\]\]/gi, (_, nick, amt, note) => {
                const n = nick.trim().replace(/^@/, '');
                const a = parseAmount(amt);
                if (!NICK_RE.test(n) || a <= 0) return '';
                // nick y nota ya vienen escapados: no volver a escapar
                return '<button type="button" class="btn btn-primary" style="font-size:10px;padding:3px 9px;margin:6px 4px 0 0;border-radius:12px;" data-pb-send="1" data-nick="' + n + '" data-amt="' + a + '" data-note="' + (note || '').trim() + '"><i class="fa-solid fa-paper-plane"></i> Preparar envío de ' + a.toLocaleString('es') + ' PPC a @' + n + '</button>';
            })
            .replace(/\[\[sug:[^\]]*\]\]/gi, '');
    }

    // ═══════════════ chips de respuestas sugeridas ═══════════════
    function clearChips(container) { container.querySelectorAll('.pb3-chips').forEach((x) => x.remove()); }
    function renderChips(container, list) {
        clearChips(container);
        const items = (list || []).filter(Boolean).slice(0, 4);
        if (!items.length) return;
        const row = document.createElement('div');
        row.className = 'pb3-chips';
        row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin:-2px 0 10px 4px;';
        row.innerHTML = items.map((s) => '<button type="button" class="btn btn-secondary" style="font-size:10px;padding:3px 10px;border-radius:14px;" data-pb-ask="' + H(s) + '">' + H(s) + '</button>').join('');
        container.appendChild(row);
        container.scrollTop = container.scrollHeight;
    }

    function ask(text) {
        const input = document.getElementById('papubot-input');
        if (!input || typeof askPapuBot !== 'function') return;
        input.value = text;
        askPapuBot();
    }

    // Un solo oyente para todos los botones del chat (sin onclick en línea)
    function bindContainer() {
        const c = document.getElementById('papubot-content');
        if (!c || c.dataset.pb3) return;
        c.dataset.pb3 = '1';
        c.addEventListener('click', (e) => {
            const b = e.target.closest('button');
            if (!b || !c.contains(b)) return;
            if (b.dataset.pbGo) { go(b.dataset.pbGo); return; }
            if (b.dataset.pbSend) { prepareSend(b.dataset.nick, b.dataset.amt, b.dataset.note); return; }
            if (b.dataset.pbAsk) { ask(b.dataset.pbAsk); return; }
            if (b.dataset.pbCmd) { ask(b.dataset.pbCmd); }
        });
    }

    // ═══════════════ avisos ═══════════════
    async function collectAlerts() {
        const out = [];
        const now = Date.now();
        const fmt = (t) => new Date(t).toLocaleString('es-CO', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
        // préstamos y pagos por vencer (48 h)
        try {
            const d = await fresh('/v4/due-soon');
            listOf(d, 'items').forEach((x) => {
                const due = new Date(x.due_at).getTime();
                if (due > now && due - now <= 48 * 3600000) out.push({ icon: '⏰', text: (x.kind === 'loan' ? 'Tu préstamo de ' : 'Un pago de ') + ppc(x.amount) + ' vence el ' + fmt(due), go: x.kind === 'loan' ? 'deudas' : 'pbx', btn: x.kind === 'loan' ? 'Mis Deudas' : 'Mi Banco+' });
            });
        } catch (e) {
            try {
                const st = await apiFetch('GET', '/v3/loans/state');
                const a = st && st.active;
                if (a && a.dueAt) {
                    const due = new Date(a.dueAt).getTime();
                    if (a.overdue || due < now) out.push({ icon: '🚨', text: 'Tu préstamo ya está vencido', go: 'deudas', btn: 'Mis Deudas' });
                    else if (due - now <= 48 * 3600000) out.push({ icon: '⏰', text: 'Tu préstamo vence el ' + fmt(due), go: 'deudas', btn: 'Mis Deudas' });
                }
            } catch (e2) { /* sin préstamo */ }
        }
        // pedidos de PPC que te hicieron
        try {
            const reqs = listOf(await fresh('/v4/requests?box=in&status=pending'), 'requests').filter((r) => r.status === 'pending' || !r.status);
            if (reqs.length) out.push({ icon: '💸', text: reqs.length === 1 ? '@' + reqs[0].from_nick + ' te pide ' + ppc(reqs[0].amount) : 'Tienes ' + reqs.length + ' pedidos de PPC sin responder', go: 'pbx', btn: 'Ver pedidos' });
        } catch (e) {}
        // misiones de hoy listas para reclamar
        try {
            const ms = listOf(await fresh('/v4/missions'), 'missions');
            const ready = ms.filter((m) => int(m.progress) >= int(m.goal) && !m.claimed);
            const open = ms.filter((m) => !m.claimed && int(m.progress) < int(m.goal));
            if (ready.length) out.push({ icon: '🎯', text: ready.length === 1 ? 'Ya cumpliste la misión «' + ready[0].title + '»: reclama el premio' : 'Tienes ' + ready.length + ' misiones listas para reclamar', go: 'pbw', btn: 'Misiones' });
            else if (open.length) out.push({ icon: '📝', text: 'Hoy hay ' + open.length + ' misión' + (open.length === 1 ? '' : 'es') + ' por cumplir', go: 'pbw', btn: 'Misiones' });
        } catch (e) {}
        // verificación en dos pasos
        if (typeof currentUser !== 'undefined' && currentUser && !currentUser.twofa_enabled) out.push({ icon: '🛡️', text: 'No tienes la verificación en dos pasos activada', go: 'verificacion', btn: 'Activarla' });
        return out;
    }

    let lastAlertsText = '';
    async function alerts(container, opts) {
        const list = await collectAlerts().catch(() => []);
        lastAlertsText = list.map((a) => a.text).join('; ');
        if (!container) return list;
        if (!list.length) {
            if (opts && opts.always) bubble(container, '✅ No tienes avisos pendientes. ¡Todo al día!');
            return list;
        }
        bubble(container, '<b>🔔 Avisos para ti</b>' + list.map((a) => '<div style="margin-top:6px;">' + a.icon + ' ' + H(a.text) + '<br>' + goButton(a.go, a.btn) + '</div>').join(''));
        return list;
    }
    function alertsText() { return lastAlertsText; }

    // ═══════════════ resumen de mi mes ═══════════════
    async function myTx(max) {
        const nick = me();
        if (!nick) return [];
        const out = [];
        for (let off = 0; off < (max || 500); off += 100) {
            const d = await apiFetch('GET', '/transactions?limit=100&offset=' + off);
            const page = listOf(d, 'transactions');
            out.push(...page);
            if (page.length < 100) break;
        }
        const lower = (s) => String(s || '').toLowerCase();
        const n = lower(nick);
        return out.filter((tx) => lower(tx.from_nick ?? tx.from) === n || lower(tx.to_nick ?? tx.to) === n);
    }
    function monthKey(t) {
        const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).formatToParts(new Date(t));
        return p.find((x) => x.type === 'year').value + '-' + p.find((x) => x.type === 'month').value;
    }
    async function monthReport() {
        const txs = await myTx(1000);
        const nick = me();
        const month = monthKey(Date.now());
        const lines = [];
        let s = null;
        if (window.PapuClub && typeof window.PapuClub.monthSummary === 'function') s = window.PapuClub.monthSummary(txs, nick, month);
        if (s) {
            lines.push('Movimientos este mes: ' + s.count);
            lines.push('Te entraron: ' + ppc(s.inT));
            lines.push('Enviaste: ' + ppc(s.outT));
            lines.push('Balance: ' + (s.net >= 0 ? '+' : '-') + ppc(Math.abs(s.net)));
            if (s.top) lines.push('Con quien más te moviste: @' + s.top.nick + ' (' + s.top.count + ' movimientos)');
            if (s.biggestOut) lines.push('Envío más grande: ' + ppc(Math.abs(int(s.biggestOut.amount))) + ' a @' + (s.biggestOut.to_nick ?? s.biggestOut.to));
        }
        if (window.PapuMax && typeof window.PapuMax.insights === 'function') {
            try {
                const ins = window.PapuMax.insights(txs, nick, Date.now()) || {};
                if (ins.outPrev != null) lines.push('Enviaste el mes pasado: ' + ppc(ins.outPrev));
                if (ins.antTotal) lines.push('Gastos hormiga (envíos pequeños): ' + ppc(ins.antTotal) + (ins.antCount ? ' en ' + ins.antCount + ' envíos' : ''));
                if (ins.projNet != null) lines.push('Proyección a fin de mes: ' + (ins.projNet >= 0 ? '+' : '-') + ppc(Math.abs(ins.projNet)));
                if (ins.score != null) lines.push('Puntaje del mes: ' + ins.score + '/100');
                if (Array.isArray(ins.repeated) && ins.repeated.length) lines.push('Pagos que se repiten: ' + ins.repeated.slice(0, 3).map((r) => ppc(r.amount) + ' a @' + r.to).join(', '));
            } catch (e) {}
        }
        try {
            const goals = listOf(await fresh('/v4/goals'), 'goals').filter((g) => !g.closed_at);
            if (goals.length) lines.push('Metas: ' + goals.slice(0, 4).map((g) => (g.emoji || '🎯') + ' ' + g.name + ' ' + int(g.saved ?? g.current ?? g.progress).toLocaleString('es') + '/' + int(g.target).toLocaleString('es')).join(', '));
        } catch (e) {}
        try {
            const b = await fresh('/v4/budget?month=' + month);
            const cats = listOf(b && b.categories, 'categories').filter((c) => int(c.limit) > 0);
            const over = cats.filter((c) => int(c.spent) > int(c.limit));
            if (cats.length) lines.push('Presupuesto: ' + cats.length + ' categorías con límite' + (over.length ? ', te pasaste en ' + over.map((c) => c.category).join(', ') : ', ninguna pasada'));
        } catch (e) {}
        if (typeof bankAccount !== 'undefined' && bankAccount) {
            lines.push('Saldo actual: ' + ppc(bankAccount.balance));
            const loan = parseFloat(bankAccount.loanAmount ?? bankAccount.loan_amount) || 0;
            if (loan > 0) lines.push('Préstamo activo: ' + ppc(loan));
        }
        return { month, lines };
    }

    // ═══════════════ comandos rápidos ═══════════════
    const HELP = [
        ['/saldo', 'tu saldo y multiplicador'],
        ['/mes', 'resumen de tu mes con consejos'],
        ['/avisos', 'lo que tienes pendiente'],
        ['/deudas', 'tus préstamos y pagos por vencer'],
        ['/ranking', 'el top del clan y tu puesto'],
        ['/enviar 500 juan', 'deja listo un envío (lo confirmas tú)'],
        ['/modo profe', 'cambia la personalidad (normal, advisor, otaku, profe, corto, coach, sinfiltro, psicologo)'],
        ['/limpiar', 'borra la conversación']
    ];

    function bubble(container, html, mine) {
        if (typeof _papubotBubble === 'function') return _papubotBubble(container, html, !!mine);
        const el = document.createElement('div');
        el.innerHTML = html;
        container.appendChild(el);
        return el;
    }

    /** Devuelve true si atendió el mensaje sin la IA. */
    async function handle(q, container) {
        const text = String(q || '').trim();
        const intent = text.startsWith('/') ? null : parseSendIntent(text);
        if (intent) {
            bubble(container, H(text), true);
            clearChips(container);
            if (intent.nick === me()) { bubble(container, '😅 No te puedes enviar PPC a ti mismo.'); return true; }
            bubble(container, sendCardHTML(intent));
            return true;
        }
        if (!text.startsWith('/')) return false;
        if (/^\/(mes|resumen)\b/i.test(text)) return false; // lo hace la IA con los números reales
        const [cmdRaw, ...rest] = text.split(/\s+/);
        const cmd = cmdRaw.toLowerCase();
        const arg = rest.join(' ');
        bubble(container, H(text), true);
        clearChips(container);
        switch (cmd) {
            case '/ayuda': case '/help': case '/comandos':
                bubble(container, '<b>⚡ Comandos rápidos</b> (responden al instante, sin IA):' + HELP.map((h) => '<div style="margin-top:4px;"><button type="button" class="btn btn-secondary" style="font-size:10px;padding:2px 8px;border-radius:10px;" data-pb-cmd="' + H(h[0].split(' ')[0]) + '">' + H(h[0]) + '</button> ' + H(h[1]) + '</div>').join('') +
                    '<div style="margin-top:6px;font-size:10px;color:var(--text-muted);">También puedes escribir "mándale 500 a juan" y te dejo el envío listo.</div>');
                return true;
            case '/saldo': {
                const bal = (typeof bankAccount !== 'undefined' && bankAccount) ? bankAccount.balance : 0;
                const pusd = (currentUser && currentUser.pusdBalance != null) ? parseFloat(currentUser.pusdBalance || 0).toFixed(2) : '0.00';
                const mult = (typeof getRankMultiplier === 'function' && currentUser) ? getRankMultiplier(currentUser).toFixed(2) : '1.00';
                bubble(container, '💰 Tienes <b>' + H(ppc(bal)) + '</b> y <b>$' + H(pusd) + ' P-USD</b>.<br>Multiplicador: <b>x' + H(mult) + '</b>' + '<br>' + goButton('history', 'Ver historial'));
                return true;
            }
            case '/ranking': {
                const top = typeof _getPapuBotLiveContext === 'function' ? await _getPapuBotLiveContext() : 'No disponible';
                bubble(container, '🏆 ' + H(top).replace(/, #/g, '<br>#').replace(' | ', '<br><b>') + (top.includes('|') ? '</b>' : '') + '<br>' + goButton('leaderboard', 'Ranking completo'));
                return true;
            }
            case '/deudas': case '/prestamo': case '/préstamo': {
                const loan = (typeof bankAccount !== 'undefined' && bankAccount) ? (parseFloat(bankAccount.loanAmount ?? bankAccount.loan_amount) || 0) : 0;
                const list = (await collectAlerts().catch(() => [])).filter((a) => a.go === 'deudas' || a.icon === '⏰');
                bubble(container, (loan > 0 ? '🏛️ Préstamo activo: <b>' + H(ppc(loan)) + '</b>' : '✅ No tienes préstamo activo.') +
                    (list.length ? list.map((a) => '<br>' + a.icon + ' ' + H(a.text)).join('') : '<br>Nada vence en las próximas 48 horas.') + '<br>' + goButton('deudas', 'Mis Deudas'));
                return true;
            }
            case '/avisos':
                await alerts(container, { always: true });
                return true;
            case '/enviar': case '/mandar': {
                const m = arg.match(/^(\d[\d.,]*\s*[km]?)\s*(?:ppc\s*)?(?:a\s+)?@?([^\s]+)(?:\s+(.+))?$/i) || arg.match(/^(?:a\s+)?@?([^\s\d][^\s]*)\s+(\d[\d.,]*\s*[km]?)(?:\s*ppc)?(?:\s+(.+))?$/i);
                let p = null;
                if (m) {
                    const first = /^\d/.test(m[1]);
                    const nick = (first ? m[2] : m[1]).replace(/^@/, '');
                    const amount = parseAmount(first ? m[1] : m[2]);
                    if (NICK_RE.test(nick) && amount > 0) p = { nick, amount, note: String(m[3] || '').slice(0, 120) };
                }
                if (!p) { bubble(container, 'Escríbelo así: <code>/enviar 500 juan</code> o <code>/enviar 2k @juan por la pizza</code>'); return true; }
                if (p.nick === me()) { bubble(container, '😅 No te puedes enviar PPC a ti mismo.'); return true; }
                bubble(container, sendCardHTML(p));
                return true;
            }
            case '/modo': {
                const G = Guide();
                const key = arg.toLowerCase().trim();
                const alias = { asesor: 'advisor', financiero: 'advisor', meme: 'otaku', profesor: 'profe', breve: 'corto', motivador: 'coach', pana: 'normal' };
                const especial = window.PapuModos ? window.PapuModos.clave(key) : null;
                const k = especial || ((G && G.MODES[key]) ? key : alias[key]);
                if (!k) { bubble(container, 'Modos: ' + (G ? Object.keys(G.MODES).join(', ') : 'normal, advisor, otaku') + '. Ejemplo: <code>/modo profe</code>'); return true; }
                if (typeof setPapuBotMode === 'function' && (await setPapuBotMode(k)) === false) { bubble(container, 'Sigo como estaba.'); return true; }
                bubble(container, '✅ Listo, ahora hablo en modo <b>' + H(G ? G.MODES[k].label : k) + '</b>.');
                return true;
            }
            case '/limpiar': case '/borrar':
                if (typeof clearPapuBotChat === 'function') clearPapuBotChat();
                return true;
            default:
                bubble(container, 'No conozco ese comando. Escribe <code>/ayuda</code> para ver la lista.');
                return true;
        }
    }

    /** Texto para la IA con los números reales del mes (lo que ve el usuario es corto). */
    async function monthPrompt() {
        const r = await monthReport();
        return 'Dame el resumen de mi mes (' + r.month + ') y 3 consejos concretos para ahorrar o mejorar. Mis números reales:\n- ' + (r.lines.length ? r.lines.join('\n- ') : 'sin movimientos este mes');
    }

    window.PapuBotPlus = { parseAmount, parseSendIntent, renderMarkers, renderChips, clearChips, bindContainer, alerts, alertsText, collectAlerts, monthReport, monthPrompt, handle, go, prepareSend, HELP };
})();
