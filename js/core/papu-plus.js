/* ═══════════════════════════════════════════════════════════════════════
   PapuPlus — 4 funciones nuevas para PapusBank (dic-2026)
   1. Análisis de movimientos: gráfica de lo que entra y sale (Chart.js, MIT,
      en js/vendor/, se carga solo al abrir el historial) + con quién te mueves más.
   2. Cobrar con QR o link: ?pagar=nick&monto=N&nota=... abre la transferencia
      ya llena (siempre se confirma a mano con el botón de siempre).
   3. Favoritos y frecuentes en Transferir + botón «Repetir» en el historial.
   4. Modo privado (ocultar saldos con un toque) + aviso cuando te llegan PPC.

   No toca el servidor ni la base de datos: usa GET /transactions y la
   transferencia normal (doTransfer → POST /bank/transfer).
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    // ─────────────── utilidades ───────────────
    const NICK_RE = /^[A-Za-z0-9_.\-áéíóúÁÉÍÓÚñÑüÜ]{1,40}$/;
    const H = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const ppc = (n) => Math.floor(Number(n) || 0).toLocaleString('es') + ' PPC';
    const me = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || null;
    const toast = (msg, color) => { if (typeof showToast === 'function') showToast(msg, color); };
    const store = {
        get(key, def) { try { const v = localStorage.getItem(key); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
        set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
    };
    const txFrom = (tx) => tx.from_nick ?? tx.from;
    const txTo = (tx) => tx.to_nick ?? tx.to;
    const txTime = (tx) => { const t = new Date(tx.created_at ?? tx.timestamp).getTime(); return isNaN(t) ? 0 : t; };
    const txAmount = (tx) => Math.floor(parseFloat(tx.amount) || 0);
    const isTransfer = (tx) => String(tx.type || 'Transferencia').toLowerCase().startsWith('transfer');
    const txKey = (tx) => String(tx.id ?? (txFrom(tx) + '|' + txTo(tx) + '|' + tx.amount + '|' + (tx.created_at ?? tx.timestamp)));

    async function fetchMyTx(limit) {
        const nick = me();
        if (!nick || typeof apiFetch !== 'function') return [];
        const data = await apiFetch('GET', '/transactions?limit=' + (limit || 200) + '&offset=0');
        const txs = Array.isArray(data) ? data : (data && data.transactions) || [];
        return txs.filter((tx) => txFrom(tx) === nick || txTo(tx) === nick);
    }

    function wrapGlobal(name, after) {
        const orig = window[name];
        if (typeof orig !== 'function' || orig.__pbPlus) return;
        const wrapped = function () {
            const out = orig.apply(this, arguments);
            const args = arguments;
            try {
                if (out && typeof out.then === 'function') out.then(() => after.apply(null, args), () => {});
                else after.apply(null, args);
            } catch (e) { console.warn('[PapuPlus]', name, e); }
            return out;
        };
        wrapped.__pbPlus = true;
        window[name] = wrapped;
    }

    // ═══════════════ 4. MODO PRIVADO ═══════════════
    const PRIV_KEY = 'pb_privacy_mode';
    function applyPrivacy(on) {
        document.documentElement.classList.toggle('pb-privacy', !!on);
        document.querySelectorAll('.pbp-privacy-btn').forEach((b) => {
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            b.title = on ? 'Mostrar saldos' : 'Ocultar saldos';
            b.innerHTML = '<i class="fa-solid ' + (on ? 'fa-eye-slash' : 'fa-eye') + '"></i>';
        });
    }
    function togglePrivacy() {
        const on = !document.documentElement.classList.contains('pb-privacy');
        store.set(PRIV_KEY, on);
        applyPrivacy(on);
        toast(on ? '🙈 Saldos ocultos' : '👀 Saldos visibles', 'var(--primary)');
    }
    function mountPrivacyButton() {
        const widget = document.querySelector('.header-user-widget');
        if (!widget || widget.querySelector('.pbp-privacy-btn')) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-icon pbp-privacy-btn';
        btn.setAttribute('aria-label', 'Ocultar o mostrar saldos');
        btn.addEventListener('click', togglePrivacy);
        widget.insertBefore(btn, widget.firstChild);
        applyPrivacy(store.get(PRIV_KEY, false));
    }

    // ═══════════════ 4b. AVISO DE PPC RECIBIDOS ═══════════════
    const seenTx = new Set();
    let seeded = false;
    let watchTimer = null;
    async function checkIncoming() {
        const nick = me();
        if (!nick) return;
        try {
            const txs = await fetchMyTx(30);
            const fresh = [];
            txs.forEach((tx) => {
                const k = txKey(tx);
                if (seenTx.has(k)) return;
                seenTx.add(k);
                if (seeded && txTo(tx) === nick && txFrom(tx) !== nick && txAmount(tx) > 0) fresh.push(tx);
            });
            seeded = true;
            if (!fresh.length) return;
            if (window.PapuMax && window.PapuMax.alertOff('ppc')) return; // reto 4: «¿Qué te avisa?»
            const total = fresh.reduce((a, tx) => a + txAmount(tx), 0);
            const msg = fresh.length === 1
                ? '💸 Recibiste ' + ppc(total) + ' de ' + (txFrom(fresh[0]) || 'alguien')
                : '💸 Recibiste ' + ppc(total) + ' en ' + fresh.length + ' movimientos';
            toast(msg, 'var(--secondary)');
            if (document.hidden && typeof _sendNativeOSNotif === 'function') _sendNativeOSNotif('PapusBank', msg);
            if (typeof refreshBankAccount === 'function') refreshBankAccount();
        } catch (e) { /* sin conexión: se reintenta en la siguiente vuelta */ }
    }
    function startIncomingWatch() {
        if (watchTimer) return;
        checkIncoming();
        // apiFetch guarda los GET 60 s, así que mirar cada minuto no recarga el servidor.
        watchTimer = setInterval(checkIncoming, 60000);
    }

    // ═══════════════ 3. FAVORITOS Y FRECUENTES ═══════════════
    const favKey = () => 'pb_fav_contacts_' + (me() || '');
    const getFavs = () => (store.get(favKey(), []) || []).filter((n) => typeof n === 'string' && NICK_RE.test(n));
    function toggleFav(nick) {
        const favs = getFavs();
        const i = favs.indexOf(nick);
        if (i >= 0) favs.splice(i, 1); else favs.unshift(nick);
        store.set(favKey(), favs.slice(0, 20));
        decorateTransferPage();
        toast(i >= 0 ? 'Quitado de favoritos' : '⭐ ' + nick + ' está en tus favoritos', 'var(--gold)');
    }

    function cardFor(nick) {
        return [...document.querySelectorAll('#transfer-users-grid .user-select-card')]
            .find((c) => (c.querySelector('.user-select-name')?.textContent || '') === nick) || null;
    }

    async function decorateTransferPage() {
        const grid = document.getElementById('transfer-users-grid');
        if (!grid || !me()) return;
        const favs = getFavs();
        // estrella en cada tarjeta
        grid.querySelectorAll('.user-select-card').forEach((card) => {
            const nick = card.querySelector('.user-select-name')?.textContent || '';
            let star = card.querySelector('.pbp-star');
            if (!star) {
                star = document.createElement('button');
                star.type = 'button';
                star.className = 'pbp-star';
                star.addEventListener('click', (ev) => { ev.stopPropagation(); toggleFav(nick); });
                card.appendChild(star);
            }
            const on = favs.includes(nick);
            star.classList.toggle('on', on);
            star.setAttribute('aria-label', on ? 'Quitar ' + nick + ' de favoritos' : 'Marcar ' + nick + ' como favorito');
            star.innerHTML = '<i class="fa-' + (on ? 'solid' : 'regular') + ' fa-star"></i>';
            card.classList.toggle('pbp-fav', on);
            if (on) grid.insertBefore(card, grid.firstChild);
        });

        // fila de accesos rápidos: favoritos + frecuentes (por número de envíos)
        let quick = document.getElementById('pbp-quick');
        if (!quick) {
            quick = document.createElement('div');
            quick.id = 'pbp-quick';
            quick.className = 'pbp-quick';
            grid.parentElement.insertBefore(quick, grid);
        }
        let frequent = [];
        try {
            const nick = me();
            const counts = {};
            (await fetchMyTx(200)).forEach((tx) => {
                if (txFrom(tx) !== nick || !isTransfer(tx)) return;
                const to = txTo(tx);
                if (!to || to === nick || !NICK_RE.test(to) || !cardFor(to)) return;
                counts[to] = (counts[to] || 0) + 1;
            });
            frequent = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([n]) => n).filter((n) => !favs.includes(n)).slice(0, 5);
        } catch (e) {}
        const chips = favs.map((n) => ({ n, fav: true })).concat(frequent.map((n) => ({ n, fav: false })));
        quick.innerHTML = chips.length
            ? '<span class="pbp-quick-label">Rápido:</span>' + chips.map((c) =>
                '<button type="button" class="pbp-chip' + (c.fav ? ' fav' : '') + '" data-nick="' + H(c.n) + '">' +
                (c.fav ? '<i class="fa-solid fa-star"></i> ' : '<i class="fa-solid fa-clock-rotate-left"></i> ') + H(c.n) + '</button>').join('')
            : '<span class="pbp-quick-label">Toca la ⭐ de alguien para tenerlo siempre a mano.</span>';
        quick.querySelectorAll('.pbp-chip').forEach((b) => b.addEventListener('click', () => {
            const card = cardFor(b.dataset.nick);
            if (card) { card.click(); card.scrollIntoView({ block: 'nearest' }); }
            else toast(b.dataset.nick + ' no aparece en la lista de usuarios', 'var(--danger)');
        }));

        mountChargeButton();
    }

    /** Abre Transferir con destinatario, monto y nota ya puestos (no envía nada). */
    async function prefillTransfer(nick, amount, note) {
        if (!NICK_RE.test(nick || '')) return;
        if (nick === me()) { toast('Ese link de cobro es tuyo 😅', 'var(--gold)'); return; }
        if (typeof showPage === 'function') showPage('transfer');
        const end = Date.now() + 8000;
        let card = null;
        while (Date.now() < end && !(card = cardFor(nick))) await new Promise((r) => setTimeout(r, 200));
        if (!card) { toast('No encontré a ' + nick + ' en la lista de usuarios', 'var(--danger)'); return; }
        card.click();
        const amt = document.getElementById('transfer-amount');
        const nt = document.getElementById('transfer-note');
        if (amt && amount > 0) { amt.value = String(Math.floor(amount)); amt.dispatchEvent(new Event('input', { bubbles: true })); }
        if (nt && note) nt.value = String(note).slice(0, 120);
        (amt || card).scrollIntoView({ block: 'center', behavior: 'smooth' });
        toast('Revisa los datos y confirma la transferencia', 'var(--primary)');
    }

    function decorateHistory(container, txs) {
        const nick = me();
        if (!container || !Array.isArray(txs) || !nick) return;
        const rows = [...container.querySelectorAll('.tx-row')];
        rows.forEach((row, i) => {
            const tx = txs[i];
            if (!tx || row.querySelector('.pbp-repeat')) return;
            const to = txTo(tx);
            if (txFrom(tx) !== nick || !to || to === nick || !NICK_RE.test(to) || !isTransfer(tx) || /^sistema$/i.test(to)) return;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'pbp-repeat';
            btn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Repetir';
            btn.setAttribute('aria-label', 'Repetir envío de ' + ppc(txAmount(tx)) + ' a ' + to);
            btn.addEventListener('click', () => prefillTransfer(to, txAmount(tx), tx.note || ''));
            (row.querySelector('.tx-details') || row).appendChild(btn);
        });
    }

    // ═══════════════ 2. COBRAR CON QR O LINK ═══════════════
    function chargeLink(amount, note) {
        const url = new URL(location.origin + location.pathname);
        url.searchParams.set('pagar', me());
        if (amount > 0) url.searchParams.set('monto', String(Math.floor(amount)));
        if (note) url.searchParams.set('nota', String(note).slice(0, 80));
        return url.href;
    }

    function mountChargeButton() {
        const title = document.querySelector('#page-transfer .section-title');
        if (!title || document.getElementById('pbp-charge-btn')) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'pbp-charge-btn';
        btn.className = 'btn btn-secondary pbp-charge-btn';
        btn.innerHTML = '<i class="fa-solid fa-qrcode"></i> Cobrar con QR';
        btn.addEventListener('click', openChargeModal);
        title.insertAdjacentElement('afterend', btn);
    }

    function openChargeModal() {
        if (!me()) return;
        closeChargeModal();
        const wrap = document.createElement('div');
        wrap.id = 'pbp-charge-modal';
        wrap.className = 'pbp-modal';
        wrap.innerHTML =
            '<div class="pbp-modal-card glass-card" role="dialog" aria-modal="true" aria-label="Cobrar con QR">' +
            '<div class="pbp-modal-head"><h3><i class="fa-solid fa-qrcode"></i> Cobrar con QR</h3>' +
            '<button type="button" class="btn-icon" data-close aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button></div>' +
            '<p class="pbp-muted">Quien escanee o abra el link verá la transferencia a <b>' + H(me()) + '</b> ya llena. Solo tiene que confirmarla.</p>' +
            '<div class="form-group"><label class="form-label">Monto (opcional)</label><input class="form-control" id="pbp-charge-amount" type="number" min="1" inputmode="numeric" placeholder="Ej: 5000"></div>' +
            '<div class="form-group"><label class="form-label">Concepto (opcional)</label><input class="form-control" id="pbp-charge-note" maxlength="80" placeholder="Ej: la pizza del viernes"></div>' +
            '<div id="pbp-qr" class="pbp-qr" aria-label="Código QR"></div>' +
            '<div class="pbp-link" id="pbp-charge-link"></div>' +
            '<div class="pbp-actions">' +
            '<button type="button" class="btn btn-primary" id="pbp-copy"><i class="fa-solid fa-link"></i> Copiar link</button>' +
            (navigator.share ? '<button type="button" class="btn btn-secondary" id="pbp-share"><i class="fa-solid fa-share-nodes"></i> Compartir</button>' : '') +
            '<button type="button" class="btn btn-secondary" id="pbp-download"><i class="fa-solid fa-download"></i> Guardar QR</button>' +
            '</div></div>';
        document.body.appendChild(wrap);
        wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) closeChargeModal(); });
        const amountEl = wrap.querySelector('#pbp-charge-amount');
        const noteEl = wrap.querySelector('#pbp-charge-note');
        const render = () => {
            const amt = Math.floor(parseFloat(amountEl.value) || 0);
            const link = chargeLink(amt > 0 ? amt : 0, noteEl.value.trim());
            wrap.querySelector('#pbp-charge-link').textContent = link;
            const qrBox = wrap.querySelector('#pbp-qr');
            qrBox.innerHTML = '';
            if (typeof QRCode === 'function') {
                try { new QRCode(qrBox, { text: link, width: 200, height: 200, colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M }); }
                catch (e) { qrBox.textContent = 'No pude dibujar el QR, pero el link funciona.'; }
            } else {
                qrBox.textContent = 'No pude cargar el QR, pero el link funciona.';
            }
            return link;
        };
        let t = null;
        const later = () => { clearTimeout(t); t = setTimeout(render, 250); };
        amountEl.addEventListener('input', later);
        noteEl.addEventListener('input', later);
        render();
        wrap.querySelector('#pbp-copy').addEventListener('click', async () => {
            const link = render();
            try { await navigator.clipboard.writeText(link); toast('Link copiado ✅', 'var(--secondary)'); }
            catch (e) { toast('No pude copiar; mantén presionado el link para copiarlo', 'var(--gold)'); }
        });
        const share = wrap.querySelector('#pbp-share');
        if (share) share.addEventListener('click', async () => {
            const link = render();
            const amt = Math.floor(parseFloat(amountEl.value) || 0);
            try { await navigator.share({ title: 'Cobro PapusBank', text: amt > 0 ? 'Págame ' + ppc(amt) + ' en PapusBank' : 'Págame en PapusBank', url: link }); } catch (e) {}
        });
        wrap.querySelector('#pbp-download').addEventListener('click', () => {
            render();
            const img = wrap.querySelector('#pbp-qr img');
            const canvas = wrap.querySelector('#pbp-qr canvas');
            const src = (canvas && canvas.toDataURL) ? canvas.toDataURL('image/png') : (img && img.src);
            if (!src) { toast('No hay QR para guardar', 'var(--danger)'); return; }
            const a = document.createElement('a');
            a.href = src;
            a.download = 'cobro-papusbank-' + me() + '.png';
            document.body.appendChild(a); a.click(); a.remove();
        });
        setTimeout(() => amountEl.focus(), 50);
    }
    function closeChargeModal() { document.getElementById('pbp-charge-modal')?.remove(); }
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeChargeModal(); });

    // Leer ?pagar=... al abrir la página (se guarda hasta que inicies sesión).
    const PENDING_KEY = 'pb_pending_charge';
    (function captureChargeParams() {
        try {
            const q = new URLSearchParams(location.search);
            const nick = (q.get('pagar') || '').trim();
            if (!nick) return;
            if (NICK_RE.test(nick)) {
                const monto = Math.floor(parseFloat(q.get('monto')) || 0);
                const nota = (q.get('nota') || '').slice(0, 80);
                sessionStorage.setItem(PENDING_KEY, JSON.stringify({ nick, monto: monto > 0 && monto < 1e12 ? monto : 0, nota }));
            }
            ['pagar', 'monto', 'nota'].forEach((k) => q.delete(k));
            const rest = q.toString();
            history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
        } catch (e) {}
    })();
    async function consumePendingCharge() {
        let p = null;
        try { p = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null'); } catch (e) {}
        if (!p) return;
        sessionStorage.removeItem(PENDING_KEY);
        await prefillTransfer(p.nick, p.monto, p.nota);
    }

    // ═══════════════ 1. ANÁLISIS DE MOVIMIENTOS ═══════════════
    let chartLib = null;
    function loadChartJs() {
        if (window.Chart) return Promise.resolve(window.Chart);
        if (chartLib) return chartLib;
        chartLib = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'js/vendor/chart.umd.min.js?v=4.6.3';
            s.onload = () => (window.Chart ? resolve(window.Chart) : reject(new Error('Chart.js no cargó')));
            s.onerror = () => { chartLib = null; reject(new Error('Chart.js no cargó')); };
            document.head.appendChild(s);
        });
        return chartLib;
    }

    let analysisDays = store.get('pb_analysis_days', 30);
    let analysisChart = null;

    /** Resume movimientos por día para los últimos `days` días (función pura, se prueba aparte). */
    function summarize(txs, nick, days, now) {
        now = now || Date.now();
        const dayMs = 86400000;
        const start = new Date(now); start.setHours(0, 0, 0, 0);
        const from = start.getTime() - (days - 1) * dayMs;
        const labels = [], inc = [], out = [];
        for (let i = 0; i < days; i++) {
            const d = new Date(from + i * dayMs);
            labels.push(d.toLocaleDateString('es', { day: 'numeric', month: 'short' }));
            inc.push(0); out.push(0);
        }
        const people = {};
        let totalIn = 0, totalOut = 0, count = 0;
        txs.forEach((tx) => {
            const t = txTime(tx);
            if (!t || t < from || t > now) return;
            const idx = Math.floor((t - from) / dayMs);
            if (idx < 0 || idx >= days) return;
            const amt = txAmount(tx);
            const f = txFrom(tx), to = txTo(tx);
            if (to === nick && f !== nick) {
                inc[idx] += amt; totalIn += amt; count++;
                if (f) people[f] = (people[f] || 0) + amt;
            } else if (f === nick && to !== nick) {
                out[idx] += amt; totalOut += amt; count++;
                if (to) people[to] = (people[to] || 0) + amt;
            }
        });
        const top = Object.entries(people).sort((a, b) => b[1] - a[1]).slice(0, 3);
        return { labels, inc, out, totalIn, totalOut, net: totalIn - totalOut, count, top };
    }

    async function renderAnalysis() {
        const page = document.getElementById('page-history');
        const inner = page && page.querySelector('.page-inner');
        const nick = me();
        if (!inner || !nick) return;
        let card = document.getElementById('pbp-analysis');
        if (!card) {
            card = document.createElement('div');
            card.id = 'pbp-analysis';
            card.className = 'glass-card pbp-analysis';
            inner.insertBefore(card, inner.firstChild);
        }
        card.innerHTML =
            '<div class="pbp-analysis-head"><h2 class="section-title" style="margin:0;"><i class="fa-solid fa-chart-column" style="color:var(--primary);"></i> Tus movimientos</h2>' +
            '<div class="pbp-seg" role="group" aria-label="Periodo">' +
            [7, 30].map((d) => '<button type="button" data-days="' + d + '" class="' + (analysisDays === d ? 'on' : '') + '">' + d + ' días</button>').join('') +
            '</div></div>' +
            '<div class="pbp-stats"><div><small>Entró</small><b class="pbp-in" data-pbp="in">…</b></div><div><small>Salió</small><b class="pbp-out" data-pbp="out">…</b></div><div><small>Neto</small><b data-pbp="net">…</b></div></div>' +
            '<div class="pbp-chart-box"><canvas id="pbp-chart" aria-label="Gráfica de entradas y salidas por día"></canvas></div>' +
            '<div class="pbp-top" data-pbp="top"></div>';
        card.querySelectorAll('[data-days]').forEach((b) => b.addEventListener('click', () => {
            analysisDays = Number(b.dataset.days);
            store.set('pb_analysis_days', analysisDays);
            renderAnalysis();
        }));
        let txs = [];
        try { txs = await fetchMyTx(200); } catch (e) {
            card.querySelector('[data-pbp="top"]').textContent = 'No pude leer tus movimientos ahora.';
            return;
        }
        const s = summarize(txs, nick, analysisDays);
        const set = (k, v) => { const el = card.querySelector('[data-pbp="' + k + '"]'); if (el) el.textContent = v; };
        set('in', '+' + ppc(s.totalIn));
        set('out', '-' + ppc(s.totalOut));
        set('net', (s.net >= 0 ? '+' : '-') + ppc(Math.abs(s.net)));
        const netEl = card.querySelector('[data-pbp="net"]');
        if (netEl) netEl.className = s.net >= 0 ? 'pbp-in' : 'pbp-out';
        const topEl = card.querySelector('[data-pbp="top"]');
        topEl.innerHTML = s.count
            ? '<small>Con quién más te mueves:</small> ' + s.top.map(([n, v]) => '<span class="pbp-person"><b>' + H(n) + '</b> ' + H(ppc(v)) + '</span>').join('')
            : '<small>No tienes movimientos en estos ' + analysisDays + ' días.</small>';

        const canvas = card.querySelector('#pbp-chart');
        try {
            const Chart = await loadChartJs();
            if (!document.body.contains(canvas)) return;
            if (analysisChart) { analysisChart.destroy(); analysisChart = null; }
            const css = getComputedStyle(document.documentElement);
            const green = css.getPropertyValue('--secondary').trim() || '#00ffaa';
            const red = css.getPropertyValue('--danger').trim() || '#ff4466';
            const muted = css.getPropertyValue('--text-muted').trim() || 'rgba(209,240,255,0.6)';
            analysisChart = new Chart(canvas, {
                type: 'bar',
                data: {
                    labels: s.labels,
                    datasets: [
                        { label: 'Entró', data: s.inc, backgroundColor: green, borderRadius: 4, maxBarThickness: 18 },
                        { label: 'Salió', data: s.out.map((v) => -v), backgroundColor: red, borderRadius: 4, maxBarThickness: 18 }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    animation: document.documentElement.classList.contains('pb-lite') ? false : { duration: 400 },
                    interaction: { mode: 'index', intersect: false },
                    scales: {
                        x: { stacked: true, ticks: { color: muted, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 }, grid: { display: false } },
                        y: { stacked: true, ticks: { color: muted, callback: (v) => Number(v).toLocaleString('es', { notation: 'compact' }) }, grid: { color: 'rgba(255,255,255,0.06)' } }
                    },
                    plugins: {
                        legend: { labels: { color: muted, boxWidth: 12 } },
                        tooltip: { callbacks: { label: (c) => c.dataset.label + ': ' + ppc(Math.abs(c.raw)) } }
                    }
                }
            });
        } catch (e) {
            const box = card.querySelector('.pbp-chart-box');
            if (box) box.innerHTML = '<div class="empty-msg">No pude cargar la gráfica, pero los totales de arriba están al día.</div>';
        }
    }

    // ═══════════════ enganches ═══════════════
    function onPage(id) {
        if (!me()) return;
        mountPrivacyButton();
        startIncomingWatch();
        if (id === 'history') renderAnalysis();
        if (id === 'transfer') mountChargeButton();
    }

    function install() {
        wrapGlobal('showPage', onPage);
        wrapGlobal('loadTransferUsers', decorateTransferPage);
        wrapGlobal('renderHistoryTx', decorateHistory);
        applyPrivacy(store.get(PRIV_KEY, false));
        // Esperar al inicio de sesión para el link de cobro, el botón y el aviso.
        const t = setInterval(() => {
            if (!me()) return;
            clearInterval(t);
            mountPrivacyButton();
            startIncomingWatch();
            consumePendingCharge();
        }, 700);
    }

    window.PapuPlus = { summarize, prefillTransfer, openChargeModal, togglePrivacy, chargeLink, checkIncoming, renderAnalysis, _seenTx: seenTx };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
    else install();
})();
