/* PapusBank · Inversiones v4 (js/v4/inversiones-v4.js)
   Abrir, cobrar y retirar lo hace el servidor (/api/v3/invest). Reemplaza loadInvestments, createInvestment y claimInvestment. */
(function () {
    'use strict';
    const { E, esc, f } = V4;
    const API = '/v3/invest';
    const LOOK = { flex: ['fa-water', 190], low_risk: ['fa-shield-halved', 150], medium_risk: ['fa-rocket', 35], high_risk: ['fa-sun', 320] };
    const S = { st: null, plan: 'medium_risk', amount: 0, busy: false, timer: null };
    const plan = (id) => S.st.plans.find((p) => p.id === id);
    const dt = (d) => new Date(d).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
    function left(iso) { let s = Math.max(0, (new Date(iso).getTime() - Date.now()) / 1000); const d = Math.floor(s / 86400); s -= d * 86400; const h = Math.floor(s / 3600); s -= h * 3600; const m = Math.floor(s / 60); return d ? d + 'd ' + h + 'h ' + m + 'm' : h + 'h ' + m + 'm ' + Math.floor(s - m * 60) + 's'; }
    function quote(p, a) { return p.kind === 'flex' ? { get: Math.floor(a * (1 + p.daily * p.maxDays)), days: p.maxDays } : { get: Math.round(a * (1 + p.rate)), days: p.term }; }

    function hero(st) {
        const gain = st.projected - st.invested;
        return '<div class="iv-hero v4-in"><svg class="iv-wave" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true"><path d="M0 100 C60 96 90 70 140 72 S230 40 280 38 S360 12 400 8"/><path class="iv-wave-b" d="M0 100 C60 96 90 70 140 72 S230 40 280 38 S360 12 400 8 L400 120 L0 120Z"/></svg>' +
            '<div class="iv-hero-t"><div class="v4-kicker"><i class="fa-solid fa-seedling"></i> Inversiones Papu</div>' +
            '<h2>Tu dinero trabajando: <span data-count="' + st.invested + '">0</span> PPC</h2>' +
            '<div class="bx-stats"><div><small>Valor proyectado</small><b data-count="' + st.projected + '">0</b></div><div><small>Ganancia esperada</small><b class="up">+<span data-count="' + gain + '">0</span></b></div><div><small>Saldo libre</small><b data-count="' + st.balance + '">0</b></div></div></div></div>';
    }
    function planner(st) {
        const p = plan(S.plan), a = S.amount, q = quote(p, a);
        const pct = st.balance ? Math.min(100, a / st.balance * 100) : 0;
        const err = a < p.min ? 'El mínimo de ' + p.name + ' es ' + f(p.min) + ' PPC' : a > st.balance ? 'No te alcanza el saldo' : '';
        const W = 300, H = 90, pts = [];
        for (let i = 0; i <= 30; i++) { const t = i / 30; const v = p.kind === 'flex' ? a * (1 + p.daily * p.maxDays * t) : a * (1 + p.rate * t); pts.push([t * W, v]); }
        const mn = a, mx = q.get || 1, y = (v) => H - 8 - (mx > mn ? (v - mn) / (mx - mn) : 0) * (H - 20);
        const path = pts.map((x, i) => (i ? 'L' : 'M') + x[0].toFixed(1) + ' ' + y(x[1]).toFixed(1)).join(' ');
        const end = new Date(Date.now() + q.days * 864e5);
        return '<div class="v4-card iv-plan v4-in" id="iv-plan" style="animation-delay:.06s"><h3><span class="v4-n">1</span> Elige un plan</h3>' +
            '<div class="iv-plans">' + st.plans.map((x) => { const L = LOOK[x.id] || ['fa-chart-line', 200]; return '<button class="iv-p' + (x.id === S.plan ? ' on' : '') + '" data-plan="' + x.id + '" style="--h:' + L[1] + '"><i class="fa-solid ' + L[0] + '"></i><b>' + esc(x.name) + '</b><em>' + (x.kind === 'flex' ? (x.daily * 100).toFixed(2) + '%/día' : '+' + Math.round(x.rate * 100) + '%') + '</em><small>' + (x.kind === 'flex' ? 'Retiro libre' : x.term + ' días') + ' · mín ' + V4.compact(x.min) + '</small></button>'; }).join('') + '</div>' +
            '<p class="iv-desc">' + esc(p.desc) + '</p>' +
            '<h3><span class="v4-n">2</span> ¿Cuánto?</h3><div class="pl-amount iv-amount"><input id="iv-amt" inputmode="numeric" value="' + (a || '') + '" placeholder="0"><em>PPC</em></div>' +
            '<input type="range" id="iv-rng" class="iv-rng" min="0" max="1000" value="' + Math.round(pct * 10) + '" style="--p:' + pct + '%">' +
            '<div class="v4-quick iv-quick">' + [25, 50, 75, 100].map((k) => '<button data-p="' + k + '">' + (k === 100 ? 'Máx' : k + '%') + '</button>').join('') + '</div>' +
            '<div class="iv-proj"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none"><path class="iv-proj-l" d="' + path + '"/><circle cx="' + W + '" cy="' + y(q.get).toFixed(1) + '" r="4"/></svg>' +
            '<div class="iv-rcpt"><div><span>Inviertes</span><b>' + f(a) + '</b></div><div><span>' + (p.kind === 'flex' ? 'Valor a 30 días' : 'Recibes al vencer') + '</span><b>' + f(q.get) + '</b></div><div><span>Ganancia</span><b class="up">+' + f(q.get - a) + '</b></div><div><span>' + (p.kind === 'flex' ? 'Retiras cuando quieras' : 'Vence el') + '</span><b>' + (p.kind === 'flex' ? 'Sin plazo' : dt(end)) + '</b></div></div></div>' +
            (err && a ? '<div class="v4-warn"><i class="fa-solid fa-circle-exclamation"></i> ' + esc(err) + '</div>' : '') +
            '<button class="v4-btn" id="iv-go"' + (err || S.busy ? ' disabled' : '') + '>' + (S.busy ? '<i class="fa-solid fa-spinner fa-spin"></i> Invirtiendo…' : '<i class="fa-solid fa-arrow-trend-up"></i> Invertir ' + (a ? f(a) + ' PPC' : '')) + '</button></div>';
    }
    function card(p) {
        const L = LOOK[p.plan] || ['fa-clock-rotate-left', 45];
        const C = 2 * Math.PI * 26, pr = Math.max(0, Math.min(1, p.progress || 0));
        let body, btn = '';
        if (p.kind === 'flex') {
            body = '<b class="iv-val">' + f(p.value) + '</b><small>+' + f(p.interest) + ' PPC en ' + p.days + ' días' + (p.capped ? ' · llegó al tope' : '') + '</small>';
            btn = '<button class="v4-btn-sm iv-act" data-w="' + p.id + '">Retirar todo</button>';
        } else if (!p.valid) {
            body = '<b class="iv-val">' + f(p.amount) + '</b><small class="dn">No se pagó al crearla: no se puede cobrar</small>';
        } else {
            body = '<b class="iv-val">' + f(p.expected) + '</b><small>' + (p.claimable ? '¡Lista para cobrar!' : 'Vence en <span data-left="' + p.maturesAt + '">' + left(p.maturesAt) + '</span>') + '</small>';
            btn = p.claimable ? '<button class="v4-btn-sm iv-act iv-claim" data-c="' + p.id + '"><i class="fa-solid fa-hand-holding-dollar"></i> Cobrar</button>' : (p.withdrawable ? '<button class="v4-btn-sm iv-act ghost" data-w="' + p.id + '" data-brk="' + p.breakValue + '">Romper (−5%)</button>' : '');
        }
        return '<div class="iv-pos' + (p.claimable ? ' ready' : '') + '" style="--h:' + L[1] + '"><div class="iv-ring"><svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="26" class="bg"/><circle cx="30" cy="30" r="26" class="fg" style="stroke-dasharray:' + C + ';stroke-dashoffset:' + (C * (1 - pr)).toFixed(2) + '"/></svg><i class="fa-solid ' + L[0] + '"></i></div>' +
            '<div class="iv-pos-t"><div class="iv-pos-h"><b>' + esc(p.name) + '</b>' + (p.legacy ? '<span class="v4-tag">antigua</span>' : '') + '<small>' + f(p.amount) + ' PPC · desde ' + dt(p.startedAt) + '</small></div>' + body + '</div>' + btn + '</div>';
    }
    function lists(st) {
        const pos = st.positions.length ? st.positions.map(card).join('') : '<div class="v4-empty"><i class="fa-solid fa-seedling"></i> No tienes inversiones abiertas</div>';
        const lab = { claimed: 'Cobrada', withdrawn: 'Retirada', broken: 'Rota' };
        const hist = st.history.length ? st.history.map((h) => '<div class="bx-tr"><span class="bx-badge ' + (h.status === 'broken' ? 'sell' : 'buy') + '">' + (lab[h.status] || h.status) + '</span><b>' + esc(h.name) + '</b><small>' + f(h.amount) + ' →</small><em>' + f(h.paid) + '</em><small>' + (h.closedAt ? dt(h.closedAt) : '') + '</small></div>').join('') : '<div class="v4-empty sm">Aquí verás lo que vayas cobrando</div>';
        return '<div class="iv-side"><div class="v4-card v4-in" style="animation-delay:.12s"><h3><span class="v4-n"><i class="fa-solid fa-hourglass-half"></i></span> Abiertas <small class="v4-muted">' + st.positions.length + '/' + st.maxOpen + '</small></h3><div id="iv-list">' + pos + '</div></div>' +
            '<div class="v4-card v4-in" style="animation-delay:.18s"><h3><span class="v4-n"><i class="fa-solid fa-clock-rotate-left"></i></span> Historial</h3>' + hist + '</div></div>';
    }
    function root() { return E('page-inversiones').querySelector('.page-inner'); }
    function render() {
        const st = S.st, r = root();
        r.innerHTML = '<div class="v4-wrap iv-wrap">' + hero(st) + '<div class="iv-grid">' + planner(st) + lists(st) + '</div></div>';
        V4.countUp(r); bind();
        clearInterval(S.timer); S.timer = setInterval(() => { if (!V4.visible('page-inversiones')) return; document.querySelectorAll('[data-left]').forEach((el) => { el.textContent = left(el.dataset.left); }); }, 1000);
    }
    function rePlan() { const a = document.activeElement && document.activeElement.id === 'iv-amt'; const o = E('iv-plan'), t = document.createElement('div'); t.innerHTML = planner(S.st); const n = t.firstElementChild; n.classList.remove('v4-in'); o.replaceWith(n); bindPlan(); if (a) { const i = E('iv-amt'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
    function bindPlan() {
        document.querySelectorAll('.iv-p').forEach((b) => b.onclick = () => { S.plan = b.dataset.plan; const p = plan(S.plan); if (S.amount < p.min) S.amount = Math.min(S.st.balance, p.min); rePlan(); });
        const i = E('iv-amt'); i.oninput = () => { S.amount = parseInt(i.value.replace(/\D/g, '').slice(0, 14), 10) || 0; rePlan(); };
        const r = E('iv-rng'); r.oninput = () => { S.amount = Math.floor(S.st.balance * r.value / 1000 / 100) * 100; rePlan(); };
        document.querySelectorAll('.iv-quick button').forEach((b) => b.onclick = () => { S.amount = Math.floor(S.st.balance * b.dataset.p / 100); rePlan(); });
        E('iv-go').onclick = open;
    }
    function bind() {
        bindPlan();
        document.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => close('claim', b.dataset.c));
        document.querySelectorAll('[data-w]').forEach((b) => b.onclick = () => close('withdraw', b.dataset.w, b.dataset.brk));
    }
    async function open() {
        const p = plan(S.plan), a = S.amount, q = quote(p, a);
        const ok = await showConfirm('Confirmar inversión', 'Inviertes <b>' + f(a) + ' PPC</b> en <b>' + esc(p.name) + '</b><br>' + (p.kind === 'flex' ? 'Ganas ' + (p.daily * 100).toFixed(2) + '% al día (hasta 30 días). Retiras cuando quieras.' : 'Recibes <b>' + f(q.get) + ' PPC</b> en ' + p.term + ' días.'), 'Invertir');
        if (!ok) return;
        S.busy = true; rePlan();
        try { const r = await apiFetch('POST', API + '/open', { plan: p.id, amount: a }); V4.syncBank(r.balance); V4.toast('¡Inversión abierta en ' + p.name + '!'); S.busy = false; await load(); }
        catch (e) { S.busy = false; rePlan(); V4.toast(V4.err(e), false); }
    }
    async function close(kind, id, brk) {
        const p = S.st.positions.find((x) => x.id === id); if (!p) return;
        if (kind === 'withdraw') {
            const msg = p.kind === 'flex' ? 'Retiras <b>' + f(p.value) + ' PPC</b> (capital + interés).' : 'Rompes la inversión antes de tiempo: recibes <b>' + f(brk) + ' PPC</b> (pierdes el 5% del capital y el interés).';
            if (!(await showConfirm(p.kind === 'flex' ? 'Retirar' : 'Romper inversión', msg, p.kind === 'flex' ? 'Retirar' : 'Romper'))) return;
        }
        try {
            const r = await apiFetch('POST', API + '/' + kind, { id });
            V4.syncBank(r.balance); V4.toast((kind === 'claim' ? '¡Cobraste ' : 'Recibiste ') + f(r.payout) + ' PPC!');
            if (kind === 'claim' && typeof confetti === 'function' && !V4.reduce()) confetti({ particleCount: 90, spread: 70, origin: { y: 0.7 } });
            await load();
        } catch (e) { V4.toast(V4.err(e), false); }
    }
    async function load() {
        const r = root(); if (!r) return;
        if (!S.st) r.innerHTML = '<div class="v4-loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando inversiones…</div>';
        try {
            const st = await (typeof _apiFetchRaw === 'function' ? _apiFetchRaw('GET', API + '/state') : apiFetch('GET', API + '/state'));
            S.st = st; V4.syncBank(st.balance);
            if (!S.amount) S.amount = Math.min(st.balance, Math.max(plan(S.plan).min, Math.floor(st.balance / 4 / 100) * 100));
            render();
        } catch (e) { r.innerHTML = '<div class="v4-card v4-error"><i class="fa-solid fa-plug-circle-xmark"></i> No se pudieron cargar las inversiones: ' + esc(V4.err(e)) + ' <button class="v4-btn-sm" onclick="loadInvestments()">Reintentar</button></div>'; }
    }
    window.loadInvestments = load;
    window.loadMyInvestments = load;
    window.createInvestment = () => open();
    window.claimInvestment = (id) => close('claim', String(id));
})();
