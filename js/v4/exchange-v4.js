/* PapusBank · Exchange v4 (js/v4/exchange-v4.js)
   El cambio lo hace el servidor (/api/v3/exchange). Reemplaza renderExchange y las funciones viejas de exchange.js. */
(function () {
    'use strict';
    const { E, esc, f } = V4;
    const API = '/v3/exchange';
    const S = { st: null, from: 'PPC', raw: '', busy: false };

    // ── cálculo exacto (BigInt) ──
    function calc() {
        const st = S.st; if (!st) return null;
        const balPPC = V4.cents(st.ppc) / 100n, balUSD = V4.cents(st.pusd);
        if (S.from === 'PPC') {
            const inp = /^\d+$/.test(S.raw) ? BigInt(S.raw) : 0n;
            const outC = inp / 100n, cost = outC * 100n;
            return { inp, pay: cost, payTxt: cost.toLocaleString('en-US') + ' PPC', get: outC, getTxt: V4.fmtCents(outC) + ' P-USD', left: inp - cost, enough: cost <= balPPC, valid: cost >= 100n, bal: balPPC };
        }
        const inpC = /^\d+(\.\d{0,2})?$/.test(S.raw) ? V4.cents(S.raw) : 0n;
        const out = inpC * 100n;
        return { inp: inpC, pay: inpC, payTxt: V4.fmtCents(inpC) + ' P-USD', get: out, getTxt: out.toLocaleString('en-US') + ' PPC', left: 0n, enough: inpC <= balUSD, valid: inpC >= 1n, bal: balUSD };
    }
    function pctAmount(p) {
        const st = S.st;
        if (S.from === 'PPC') { let b = V4.cents(st.ppc) / 100n; if (b > 1000000000000000n) b = 1000000000000000n; return ((b * BigInt(p)) / 100n / 100n * 100n).toString(); }
        let c = V4.cents(st.pusd); if (c > 10000000000000n) c = 10000000000000n; c = (c * BigInt(p)) / 100n; return V4.centsStr(c).replace(/\.00$/, '');
    }

    function wallets(st) {
        const usd = V4.cents(st.pusd), ppc = V4.cents(st.ppc) / 100n;
        const big = (s) => s.length > 15; // demasiado grande para animar con Number
        const w = (cls, ic, label, val, raw, pre, dec) => '<div class="ex-wallet ' + cls + '"><div class="ex-w-ic"><i class="fa-solid ' + ic + '"></i></div><div class="ex-w-t"><small>' + label + '</small>' +
            (big(raw) ? '<b>' + pre + val + '</b>' : '<b data-count="' + Number(raw) + '" data-dec="' + dec + '" data-pre="' + pre + '">' + pre + '0</b>') + '</div></div>';
        return '<div class="ex-hero v4-in">' +
            '<div class="ex-orbit" aria-hidden="true"><span class="ex-coin ex-coin-a">P</span><span class="ex-coin ex-coin-b">$</span><i></i></div>' +
            '<div class="ex-hero-t"><div class="v4-kicker"><i class="fa-solid fa-right-left"></i> Papu Exchange</div>' +
            '<h2>Cambia <span>PPC</span> ⇄ <span>P-USD</span> al instante</h2>' +
            '<div class="ex-rate"><span class="v4-dot"></span> 1 P-USD = <b>10,000 PPC</b> · sin comisión</div>' +
            '<div class="ex-wallets">' + w('ex-w-ppc', 'fa-coins', 'Tus PapuCoins', ppc.toLocaleString('en-US'), ppc.toString(), '', 0) + w('ex-w-usd', 'fa-dollar-sign', 'Tus Papu-Dólares', V4.fmtCents(usd), V4.centsStr(usd), '$', 2) + '</div></div></div>';
    }

    function swapCard() {
        const c = calc(), st = S.st, from = S.from, to = from === 'PPC' ? 'PUSD' : 'PPC';
        const lab = (k) => k === 'PPC' ? '<span class="ex-cur ex-cur-ppc"><i class="fa-solid fa-coins"></i> PPC</span>' : '<span class="ex-cur ex-cur-usd"><i class="fa-solid fa-dollar-sign"></i> P-USD</span>';
        const balTxt = from === 'PPC' ? (V4.cents(st.ppc) / 100n).toLocaleString('en-US') + ' PPC' : '$' + V4.fmtCents(V4.cents(st.pusd));
        let note = '', state = 'ok';
        if (!S.raw) { note = 'Escribe cuánto quieres cambiar'; state = 'idle'; }
        else if (!c.valid) { note = from === 'PPC' ? 'El mínimo es 100 PPC (0.01 P-USD)' : 'El mínimo es 0.01 P-USD'; state = 'bad'; }
        else if (!c.enough) { note = 'No te alcanza el saldo'; state = 'bad'; }
        else if (from === 'PPC' && c.left > 0n) note = 'Se cobran ' + c.pay.toLocaleString('en-US') + ' PPC; los ' + c.left.toLocaleString('en-US') + ' PPC sobrantes no se tocan (P-USD va en centavos).';
        else note = 'Listo para cambiar';
        return '<div class="v4-card ex-swap v4-in" style="animation-delay:.06s">' +
            '<h3><span class="v4-n">1</span> Cambiar</h3>' +
            '<div class="ex-box"><div class="ex-box-h"><small>Pagas</small><small>Saldo: <b>' + balTxt + '</b></small></div>' +
            '<div class="ex-box-r"><input id="ex-in" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(S.raw) + '">' + lab(from) + '</div>' +
            '<div class="v4-quick ex-quick">' + [25, 50, 75, 100].map((p) => '<button data-p="' + p + '">' + (p === 100 ? 'Máx' : p + '%') + '</button>').join('') + '</div></div>' +
            '<button class="ex-flip" id="ex-flip" title="Invertir"><i class="fa-solid fa-arrow-down-up-across-line"></i></button>' +
            '<div class="ex-box ex-box-out"><div class="ex-box-h"><small>Recibes</small><small>' + (to === 'PPC' ? 'PapuCoins' : 'Papu-Dólares') + '</small></div>' +
            '<div class="ex-box-r"><output id="ex-out">' + (S.raw && c.valid ? (to === 'PPC' ? c.get.toLocaleString('en-US') : V4.fmtCents(c.get)) : '0') + '</output>' + lab(to) + '</div></div>' +
            '<div class="ex-note ex-note-' + state + '" id="ex-note"><i class="fa-solid ' + (state === 'bad' ? 'fa-circle-exclamation' : state === 'idle' ? 'fa-keyboard' : 'fa-circle-check') + '"></i> ' + esc(note) + '</div>' +
            '<button class="v4-btn ex-go" id="ex-go"' + (state !== 'ok' || S.busy ? ' disabled' : '') + '>' + (S.busy ? '<i class="fa-solid fa-spinner fa-spin"></i> Cambiando…' : '<i class="fa-solid fa-bolt"></i> Cambiar ahora') + '</button></div>';
    }

    function side(st) {
        const rows = st.history.length ? st.history.map((h) => {
            const up = h.dir === 'PUSD>PPC';
            const usd = (h.note.match(/([\d.]+) P-USD/) || [])[1];
            return '<div class="ex-h-row"><span class="ex-h-ic ' + (up ? 'in' : 'out') + '"><i class="fa-solid ' + (up ? 'fa-arrow-down-long' : 'fa-arrow-up-long') + '"></i></span>' +
                '<div class="ex-h-t"><b>' + (up ? '$' + esc(usd || '?') + ' → ' + f(h.ppc) + ' PPC' : f(h.ppc) + ' PPC → $' + esc(usd || '?')) + '</b><small>' + new Date(h.at).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '</small></div></div>';
        }).join('') : '<div class="v4-empty"><i class="fa-solid fa-clock-rotate-left"></i> Aún no has hecho cambios</div>';
        return '<div class="ex-side">' +
            '<div class="v4-card v4-in" style="animation-delay:.12s"><h3><span class="v4-n"><i class="fa-solid fa-clock-rotate-left"></i></span> Tus cambios</h3><div class="ex-hist">' + rows + '</div></div>' +
            '<div class="v4-card ex-uses v4-in" style="animation-delay:.18s"><h3><span class="v4-n"><i class="fa-solid fa-gem"></i></span> ¿Para qué sirven los P-USD?</h3>' +
            '<button class="ex-use" onclick="showPage(\'premiumshop\')"><i class="fa-solid fa-crown"></i><span><b>Tienda Premium</b><small>Ítems exclusivos que solo se pagan en P-USD</small></span><i class="fa-solid fa-chevron-right"></i></button>' +
            '<button class="ex-use" onclick="showPage(\'gifts\')"><i class="fa-solid fa-gift"></i><span><b>Regalar P-USD</b><small>Mándale dólares a alguien del clan</small></span><i class="fa-solid fa-chevron-right"></i></button>' +
            '<button class="ex-use" onclick="showPage(\'stocks\')"><i class="fa-solid fa-chart-line"></i><span><b>Bolsa</b><small>Cambia a PPC y compra acciones</small></span><i class="fa-solid fa-chevron-right"></i></button></div></div>';
    }

    function render(root, anim) {
        const st = S.st;
        root.innerHTML = '<div class="v4-wrap ex-wrap">' + wallets(st) + '<div class="ex-grid">' + swapCard() + side(st) + '</div></div>';
        if (anim !== false) V4.countUp(root);
        bind(root);
    }
    function refreshSwap(root) {
        const old = root.querySelector('.ex-swap'); if (!old) return;
        const pos = E('ex-in') ? E('ex-in').selectionStart : null;
        const tmp = document.createElement('div'); tmp.innerHTML = swapCard(); const nw = tmp.firstChild; nw.classList.remove('v4-in');
        old.replaceWith(nw); bind(root);
        const i = E('ex-in'); if (i && pos != null && document.activeElement !== i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (e) {} }
    }
    function bind(root) {
        const i = E('ex-in');
        if (i) i.oninput = () => {
            let v = i.value.replace(/,/g, '').replace(/[^\d.]/g, '');
            if (S.from === 'PPC') v = v.replace(/\./g, ''); else { const p = v.split('.'); v = p[0] + (p.length > 1 ? '.' + p.slice(1).join('').slice(0, 2) : ''); }
            v = v.replace(/^0+(?=\d)/, '').slice(0, 17);
            S.raw = v; refreshSwap(root);
        };
        root.querySelectorAll('.ex-quick button').forEach((b) => b.onclick = () => { S.raw = pctAmount(+b.dataset.p); if (S.raw === '0' || S.raw === '0.00') S.raw = ''; refreshSwap(root); });
        const fl = E('ex-flip'); if (fl) fl.onclick = () => {
            const c = calc();
            S.from = S.from === 'PPC' ? 'PUSD' : 'PPC';
            S.raw = S.raw && c && c.valid ? (S.from === 'PPC' ? c.get.toString() : V4.centsStr(c.get).replace(/\.00$/, '')) : '';
            const card = root.querySelector('.ex-swap'); if (card) card.classList.add('ex-flipping');
            setTimeout(() => refreshSwap(root), V4.reduce() ? 0 : 180);
        };
        const go = E('ex-go'); if (go) go.onclick = () => doSwap(root);
    }
    async function doSwap(root) {
        const c = calc(); if (!c || !c.valid || !c.enough || S.busy) return;
        const ok = await showConfirm('Confirmar cambio', 'Pagas <b>' + esc(c.payTxt) + '</b><br>Recibes <b>' + esc(c.getTxt) + '</b><br><small style="opacity:.7">Tasa fija: 1 P-USD = 10,000 PPC</small>', 'Cambiar');
        if (!ok) return;
        S.busy = true; refreshSwap(root);
        try {
            const amount = S.from === 'PPC' ? c.pay.toString() : V4.centsStr(c.pay);
            const r = await apiFetch('POST', API + '/swap', { from: S.from, amount });
            V4.syncBank(r.ppc, r.pusd);
            S.st.ppc = r.ppc; S.st.pusd = r.pusd; S.raw = ''; S.busy = false;
            V4.toast('Cambio hecho: recibiste ' + (r.from === 'PPC' ? '$' + V4.fmtCents(V4.cents(r.got)) + ' P-USD' : (V4.cents(r.got) / 100n).toLocaleString('en-US') + ' PPC'));
            const st = await apiFetch('GET', API + '/state'); S.st = st;
            render(root);
            const w = root.querySelector(r.from === 'PPC' ? '.ex-w-usd' : '.ex-w-ppc'); if (w) w.classList.add('ex-pop');
        } catch (e) { S.busy = false; refreshSwap(root); V4.toast(V4.err(e), false); }
    }

    async function load(container) {
        const root = container || E('exchange-container'); if (!root) return;
        if (!S.st) root.innerHTML = '<div class="v4-loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando Exchange…</div>';
        try { S.st = await apiFetch('GET', API + '/state'); V4.syncBank(S.st.ppc, S.st.pusd); render(root); }
        catch (e) { root.innerHTML = '<div class="v4-card v4-error"><i class="fa-solid fa-plug-circle-xmark"></i> No se pudo cargar el Exchange: ' + esc(V4.err(e)) + ' <button class="v4-btn-sm" onclick="renderExchange()">Reintentar</button></div>'; }
    }
    window.renderExchange = load;
    window.loadExchangePage = () => load();
    // Las funciones viejas (cliente) quedan apuntando al servidor
    window.exchangePPCtoPUSD = async (ppc) => { try { const r = await apiFetch('POST', API + '/swap', { from: 'PPC', amount: String(Math.floor(ppc)) }); V4.syncBank(r.ppc, r.pusd); return true; } catch (e) { V4.toast(V4.err(e), false); return false; } };
    window.exchangePUSDtoPPC = async (usd) => { try { const r = await apiFetch('POST', API + '/swap', { from: 'PUSD', amount: (Math.floor(usd * 100) / 100).toFixed(2) }); V4.syncBank(r.ppc, r.pusd); return true; } catch (e) { V4.toast(V4.err(e), false); return false; } };
})();
