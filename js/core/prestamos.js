/* PapusBank · Préstamos v2 (js/core/prestamos.js)
   Todo el dinero lo mueve el servidor (/api/v3/loans). Reemplaza el flujo viejo de Préstamos y Mis Deudas. */
(function () {
    'use strict';
    const API = '/v3/loans';
    const E = (id) => document.getElementById(id);
    const f = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
    const esc = (s) => (typeof escHTML === 'function' ? escHTML(s) : String(s));
    const S = { st: null, amount: 0, term: 14, busy: false };
    const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function countUp(root) {
        (root || document).querySelectorAll('[data-count]').forEach((el) => {
            const to = Number(el.dataset.count) || 0, suf = el.dataset.suf || '';
            if (reduce()) { el.textContent = f(to) + suf; return; }
            const t0 = performance.now(), D = 700;
            (function step(t) { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); el.textContent = f(to * e) + suf; if (k < 1) requestAnimationFrame(step); })(t0);
        });
    }
    const dateStr = (d) => new Date(d).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
    function syncBank(balance, st) {
        try {
            if (typeof bankAccount !== 'undefined' && bankAccount) {
                if (balance != null) bankAccount.balance = balance;
                if (st) {
                    const owed = st.active ? st.active.owed : st.legacyOwed || 0;
                    bankAccount.loan_active = owed > 0; bankAccount.loanActive = owed > 0;
                    bankAccount.loan_amount = owed; bankAccount.loanAmount = owed;
                }
                if (typeof updateBalanceDisplays === 'function') updateBalanceDisplays();
            }
        } catch (e) {}
    }
    async function fetchState() {
        const st = await apiFetch('GET', API + '/state');
        S.st = st; syncBank(st.balance, st);
        if (!S.amount) S.amount = Math.min(st.limit, Math.max(st.minLoan, Math.round(st.limit / 2 / 100) * 100));
        S.amount = Math.min(S.amount, st.limit);
        return st;
    }

    // ── Bloques ──
    function creditHero(st) {
        const used = st.active ? st.active.principal : 0;
        const pct = st.limit ? Math.min(1, used / st.limit) : 0;
        const C = 2 * Math.PI * 52;
        const chips = ['<span class="pl-chip">Base por rango <b>' + f(st.baseLimit) + '</b></span>'];
        if (st.jjkRank) chips.push('<span class="pl-chip pl-chip-jjk">Bono JJK <b>' + esc(st.jjkRank) + '</b></span>');
        chips.push('<span class="pl-chip">Historial <b>+' + st.bonusPct + '%</b> · ' + st.loansPaid + ' pagados</span>');
        return '<div class="pl-hero pl-in">' +
            '<div class="pl-ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" class="pl-ring-bg"/><circle cx="60" cy="60" r="52" class="pl-ring-fg" style="stroke-dasharray:' + C + ';stroke-dashoffset:' + C + '" data-off="' + (C * (1 - (st.active ? pct : 1))) + '"/></svg>' +
            '<div class="pl-ring-c"><small>' + (st.active ? 'EN USO' : 'DISPONIBLE') + '</small><b data-count="' + (st.active ? used : st.limit) + '">0</b><small>PPC</small></div></div>' +
            '<div class="pl-hero-t"><div class="pl-kicker"><i class="fa-solid fa-building-columns"></i> Banco Papu · Línea de crédito</div>' +
            '<h2>Tu límite: <span data-count="' + st.limit + '">0</span> PPC</h2>' +
            '<p>Sin letra pequeña: interés fijo desde el primer día, sin intereses compuestos. Paga antes y listo.</p>' +
            '<div class="pl-chips">' + chips.join('') + '</div></div></div>';
    }
    function calcBlock(st) {
        const plans = (st.terms || []).map((t) => {
            const it = Math.round(S.amount * t.rate);
            return '<button class="pl-plan' + (t.days === S.term ? ' on' : '') + '" data-term="' + t.days + '">' +
                '<span class="pl-plan-d">' + t.days + '<small>días</small></span><span class="pl-plan-r">' + Math.round(t.rate * 100) + '% fijo</span>' +
                '<span class="pl-plan-i">+' + f(it) + ' PPC</span><span class="pl-plan-tag">' + (t.days === 7 ? 'Más barato' : t.days === 14 ? 'Equilibrado' : 'Más tiempo') + '</span></button>';
        }).join('');
        const t = st.terms.find((x) => x.days === S.term) || st.terms[0];
        const interest = Math.round(S.amount * t.rate), total = S.amount + interest;
        const due = new Date(Date.now() + t.days * 86400000);
        const blocked = st.frozen || st.legacyOwed > 0;
        return '<div class="pl-grid pl-in">' +
            '<div class="pl-card pl-calc"><h3><span>1</span> ¿Cuánto necesitas?</h3>' +
              '<div class="pl-amount"><input id="pl-amt" inputmode="numeric" value="' + S.amount + '" aria-label="Monto"><em>PPC</em></div>' +
              '<input type="range" id="pl-range" min="' + st.minLoan + '" max="' + Math.max(st.minLoan, st.limit) + '" step="' + (st.limit > 100000 ? 1000 : st.limit > 10000 ? 100 : 50) + '" value="' + S.amount + '" style="--p:' + (((S.amount - st.minLoan) / Math.max(1, st.limit - st.minLoan)) * 100) + '%">' +
              '<div class="pl-quick">' + [25, 50, 75, 100].map((p) => '<button data-p="' + p + '">' + (p === 100 ? 'Máx' : p + '%') + '</button>').join('') + '</div>' +
              '<h3 style="margin-top:18px"><span>2</span> Elige tu plazo</h3><div class="pl-plans">' + plans + '</div></div>' +
            '<div class="pl-card pl-receipt"><h3><span>3</span> Resumen</h3>' +
              '<div class="pl-row"><span>Recibes hoy</span><b class="pl-green">' + f(S.amount) + ' PPC</b></div>' +
              '<div class="pl-row"><span>Interés (' + Math.round(t.rate * 100) + '% fijo)</span><b>+' + f(interest) + ' PPC</b></div>' +
              '<div class="pl-row pl-total"><span>Total a devolver</span><b>' + f(total) + ' PPC</b></div>' +
              '<div class="pl-row"><span>Fecha límite</span><b>' + dateStr(due) + '</b></div>' +
              '<div class="pl-note"><i class="fa-solid fa-circle-info"></i> Puedes abonar cuando quieras. Si se vence, la mora es de ' + Math.round(st.late.dailyRate * 100) + '% del capital por día (máx. ' + Math.round(st.late.capRate * 100) + '%).</div>' +
              (blocked ? '<div class="pl-warn">' + (st.frozen ? 'Tu cuenta está congelada.' : 'Tienes una deuda del sistema anterior de ' + f(st.legacyOwed) + ' PPC. Págala en Mis Deudas.') + '</div>' : '') +
              '<button class="pl-cta" id="pl-take"' + (blocked || st.limit < st.minLoan ? ' disabled' : '') + '><i class="fa-solid fa-hand-holding-dollar"></i> Pedir ' + f(S.amount) + ' PPC</button></div></div>';
    }
    function activeBlock(st, compact) {
        const a = st.active;
        if (!a && st.legacyOwed > 0) {
            return '<div class="pl-card pl-active pl-in"><div class="pl-active-h"><div><div class="pl-kicker">Deuda del sistema anterior</div><h3 class="pl-big" data-count="' + st.legacyOwed + '" data-suf=" PPC">0</h3></div></div>' + payBlock(st.legacyOwed, st.balance) + '</div>';
        }
        if (!a) return '';
        const pct = Math.min(100, (a.paid / Math.max(1, a.totalDue + a.lateFee)) * 100);
        const status = a.overdue ? '<span class="pl-badge pl-bad"><i class="fa-solid fa-triangle-exclamation"></i> Vencido hace ' + a.lateDays + ' d</span>'
            : '<span class="pl-badge ' + (a.daysLeft <= 2 ? 'pl-warnb' : 'pl-ok') + '"><i class="fa-regular fa-clock"></i> ' + (a.daysLeft <= 0 ? 'Vence hoy' : 'Quedan ' + a.daysLeft + ' días') + '</span>';
        return '<div class="pl-card pl-active pl-in' + (a.overdue ? ' overdue' : '') + '">' +
            '<div class="pl-active-h"><div><div class="pl-kicker">Préstamo activo · ' + a.termDays + ' días al ' + Math.round(a.rate * 100) + '%</div>' +
            '<h3 class="pl-big"><span data-count="' + a.owed + '">0</span> <small>PPC por pagar</small></h3></div>' + status + '</div>' +
            '<div class="pl-bar"><i style="--w:' + pct + '%"></i></div><div class="pl-bar-l"><span>Pagado ' + f(a.paid) + '</span><span>' + Math.round(pct) + '%</span></div>' +
            (compact ? '' : '<div class="pl-break"><div><span>Capital</span><b>' + f(a.principal) + '</b></div><div><span>Interés</span><b>+' + f(a.interest) + '</b></div><div><span>Mora</span><b class="' + (a.lateFee ? 'pl-red' : '') + '">+' + f(a.lateFee) + '</b></div><div><span>Vence</span><b>' + dateStr(a.dueAt) + '</b></div></div>') +
            payBlock(a.owed, st.balance) + '</div>';
    }
    function payBlock(owed, balance) {
        const opts = [[0.25, '25%'], [0.5, '50%'], [1, 'Todo']].map(([k, l]) => { const v = k === 1 ? owed : Math.max(1, Math.round(owed * k)); return '<button class="pl-pay" data-v="' + v + '"' + (v > balance ? ' disabled' : '') + '>' + l + '<small>' + f(v) + '</small></button>'; }).join('');
        return '<div class="pl-paybox"><div class="pl-pays">' + opts + '</div><div class="pl-custom"><input class="pl-pay-amt" inputmode="numeric" placeholder="Otro monto" aria-label="Otro monto"><button class="pl-pay-go">Abonar</button></div>' +
            '<div class="pl-sub">Tu saldo: ' + f(balance) + ' PPC</div></div>';
    }
    function historyBlock(st) {
        if (!(st.history || []).length) return '';
        return '<div class="pl-card pl-in"><h3><i class="fa-solid fa-clock-rotate-left"></i> Historial</h3><div class="pl-hist">' + st.history.map((h) =>
            '<div class="pl-h"><div><b>' + f(h.principal) + ' PPC</b><small>' + h.termDays + ' días · ' + dateStr(h.takenAt) + '</small></div><div class="pl-h-r"><b>' + f(h.paid) + '</b><span class="pl-badge ' + (h.status === 'paid' ? 'pl-ok' : 'pl-warnb') + '">' + (h.status === 'paid' ? 'Pagado' : 'Pagado con mora') + '</span></div></div>').join('') + '</div></div>';
    }

    function animateIn(root) {
        countUp(root);
        root.querySelectorAll('.pl-in').forEach((el, i) => { el.style.animationDelay = (i * 70) + 'ms'; });
        const ring = root.querySelector('.pl-ring-fg'); if (ring) requestAnimationFrame(() => setTimeout(() => { ring.style.strokeDashoffset = ring.dataset.off; }, 60));
        root.querySelectorAll('.pl-bar i').forEach((b) => setTimeout(() => b.classList.add('go'), 80));
    }

    // ── Página Préstamos ──
    function loansRoot() {
        const page = E('page-loans'); if (!page) return null;
        let root = E('pl-root');
        if (!root) {
            const inner = page.querySelector('.page-inner'); const old = inner.querySelector('.glass-card');
            root = document.createElement('div'); root.id = 'pl-root'; root.className = 'pl-wrap';
            if (old && !old.id) old.replaceWith(root); else inner.insertBefore(root, inner.firstChild);
        }
        return root;
    }
    async function renderLoans() {
        const root = loansRoot(); if (!root) return;
        if (!S.st) root.innerHTML = '<div class="pl-card pl-loading"><div class="pl-spin"></div> Cargando tu línea de crédito…</div>';
        let st; try { st = await fetchState(); } catch (e) { root.innerHTML = '<div class="pl-card pl-warn">No se pudo cargar: ' + esc(e.message) + '</div>'; return; }
        root.innerHTML = creditHero(st) + (st.active || st.legacyOwed ? activeBlock(st) : calcBlock(st)) + historyBlock(st);
        animateIn(root); wire(root, renderLoans);
    }
    function repaintCalc() {
        const root = E('pl-root'); if (!root || !S.st) return;
        const old = root.querySelector('.pl-grid'); if (!old) return;
        const tmp = document.createElement('div'); tmp.innerHTML = calcBlock(S.st);
        const nw = tmp.firstChild; nw.classList.remove('pl-in'); old.replaceWith(nw); wire(root, renderLoans, true);
        const inp = E('pl-amt'); if (inp && S._focus) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    }
    function wire(root, rerender, calcOnly) {
        const st = S.st;
        const rng = E('pl-range');
        if (rng) {
            rng.oninput = () => { S.amount = +rng.value; S._focus = false; repaintCalc(); };
            E('pl-amt').oninput = (e) => { const v = parseInt(String(e.target.value).replace(/\D/g, ''), 10) || 0; S._focus = true; S.amount = Math.min(v, st.limit); if (v >= st.minLoan) repaintCalc(); };
            E('pl-amt').onblur = () => { S.amount = Math.max(st.minLoan, Math.min(S.amount, st.limit)); S._focus = false; repaintCalc(); };
            root.querySelectorAll('.pl-quick button').forEach((b) => b.onclick = () => { S.amount = Math.max(st.minLoan, Math.floor(st.limit * b.dataset.p / 100 / 50) * 50 || st.minLoan); if (+b.dataset.p === 100) S.amount = st.limit; repaintCalc(); });
            root.querySelectorAll('.pl-plan').forEach((b) => b.onclick = () => { S.term = +b.dataset.term; repaintCalc(); });
            E('pl-take').onclick = take;
        }
        if (calcOnly) return;
        root.querySelectorAll('.pl-pay').forEach((b) => b.onclick = () => pay(+b.dataset.v, rerender));
        const go = root.querySelector('.pl-pay-go'); if (go) go.onclick = () => { const v = parseInt(String(root.querySelector('.pl-pay-amt').value).replace(/\D/g, ''), 10); if (!v) { showToast('Escribe un monto válido', '#ff4466'); return; } pay(v, rerender); };
    }
    async function take() {
        if (S.busy || !S.st) return;
        const st = S.st, t = st.terms.find((x) => x.days === S.term);
        if (S.amount < st.minLoan || S.amount > st.limit) { showToast('Monto fuera de tu límite', '#ff4466'); return; }
        const total = S.amount + Math.round(S.amount * t.rate);
        const ok = await showConfirm('Confirmar préstamo', 'Recibes ' + f(S.amount) + ' PPC ahora y devuelves ' + f(total) + ' PPC en ' + t.days + ' días.', 'Pedir préstamo');
        if (!ok) return;
        S.busy = true;
        try {
            const r = await apiFetch('POST', API + '/take', { amount: S.amount, termDays: S.term });
            syncBank(r.balance);
            showToast('¡Préstamo aprobado! +' + f(S.amount) + ' PPC 💸', '#00ffaa');
            if (typeof confetti === 'function' && !reduce()) confetti({ particleCount: 60, spread: 70, origin: { y: 0.6 }, colors: ['#00ffaa', '#00d4ff', '#ffd700'] });
            S.amount = 0; await renderLoans();
        } catch (e) { showToast(e.message, '#ff4466'); } finally { S.busy = false; }
    }
    async function pay(v, rerender) {
        if (S.busy) return;
        const ok = await showConfirm('Confirmar pago', '¿Pagar ' + f(v) + ' PPC a tu préstamo?', 'Pagar');
        if (!ok) return;
        S.busy = true;
        try {
            const r = await apiFetch('POST', API + '/pay', { amount: v });
            syncBank(r.balance);
            showToast(r.closed ? '¡Préstamo liquidado! Tu límite sube 📈' : 'Abonaste ' + f(r.paid) + ' PPC · quedan ' + f(r.remaining), '#00ffaa');
            if (r.closed && typeof confetti === 'function' && !reduce()) confetti({ particleCount: 90, spread: 90, origin: { y: 0.6 } });
            await rerender();
        } catch (e) { showToast(e.message, '#ff4466'); } finally { S.busy = false; }
    }

    // ── Página Mis Deudas ──
    async function renderDebts() {
        const box = E('debts-container'); if (!box) return;
        box.classList.add('pl-wrap');
        let st; try { st = await fetchState(); } catch (e) { box.innerHTML = '<div class="pl-card pl-warn">No se pudo cargar: ' + esc(e.message) + '</div>'; return; }
        if (!st.active && !st.legacyOwed) {
            box.innerHTML = '<div class="pl-card pl-free pl-in"><div class="pl-free-i"><i class="fa-solid fa-circle-check"></i></div><h3>Sin deudas pendientes</h3><p>Estás al día con el banco. Tu límite actual es de <b>' + f(st.limit) + ' PPC</b>.</p><button class="pl-cta" onclick="showPage(\'loans\')"><i class="fa-solid fa-hand-holding-dollar"></i> Ver préstamos</button></div>' + historyBlock(st);
        } else box.innerHTML = activeBlock(st) + historyBlock(st);
        animateIn(box); wire(box, renderDebts);
    }

    // Sustituye el flujo viejo (que intentaba tocar el saldo desde el navegador)
    window.loadLoans = renderLoans;
    window.loadDebts = renderDebts;
    window.requestLoan = function () { showPage('loans'); };
    window.payDebt = function () { showPage('deudas'); };
    window.calcLoanPreview = function () {};
})();
