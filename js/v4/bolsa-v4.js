/* PapusBank · Bolsa v4 (js/v4/bolsa-v4.js)
   Precios, velas, órdenes y cartera vienen del servidor (/api/v3/stocks). Reemplaza loadStocksPage, buyStock y sellStock. */
(function () {
    'use strict';
    const { E, esc, f, f2 } = V4;
    const API = '/v3/stocks';
    const RANGES = [['1h', '1H'], ['1d', '1D'], ['1w', '1S'], ['1m', '1M']];
    const S = { q: null, sel: 'papu_coin', range: '1d', mode: 'candle', side: 'buy', shares: '', pf: null, top: [], cd: null, timer: null, tick: 0, busy: false, prev: {} };
    const qBy = (sym) => (S.q && S.q.list.find((x) => x.sym === sym)) || null;
    const ago = (d) => { const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000); return s < 60 ? 'hace ' + Math.floor(s) + ' s' : s < 3600 ? 'hace ' + Math.floor(s / 60) + ' min' : s < 86400 ? 'hace ' + Math.floor(s / 3600) + ' h' : new Date(d).toLocaleDateString('es', { day: 'numeric', month: 'short' }); };
    const sign = (n) => (n > 0 ? '+' : '') + f2(n);
    const cls = (n) => (n > 0 ? 'up' : n < 0 ? 'dn' : '');
    const col = () => ({ up: V4.css('--secondary') || '#00ffaa', dn: V4.css('--danger') || '#ff4d6d', pr: V4.css('--primary') || '#00d4ff', mut: 'rgba(255,255,255,.45)', grid: 'rgba(255,255,255,.06)' });

    function sparkPath(arr, w, h) {
        const mn = Math.min(...arr), mx = Math.max(...arr), r = mx - mn || 1;
        return arr.map((v, i) => (i ? 'L' : 'M') + (i * w / (arr.length - 1)).toFixed(1) + ' ' + (h - 2 - (v - mn) / r * (h - 4)).toFixed(1)).join(' ');
    }
    function tape() {
        const items = S.q.list.map((s) => '<span class="bx-tk ' + cls(s.change24) + '" data-sym="' + s.sym + '"><b>' + s.tk + '</b> <em data-tp="' + s.sym + '">' + f2(s.price) + '</em> <i>' + (s.change24 >= 0 ? '▲' : '▼') + ' ' + Math.abs(s.change24).toFixed(2) + '%</i></span>').join('');
        return '<div class="bx-tape" aria-hidden="true"><div class="bx-tape-in">' + items + items + '</div></div>';
    }
    function heroHTML() {
        const pf = S.pf, total = pf.value + pf.balance;
        const segs = []; let acc = 0; const C = 2 * Math.PI * 34;
        pf.positions.forEach((p, i) => { const k = pf.value ? p.value / pf.value : 0; segs.push('<circle r="34" cx="44" cy="44" style="stroke:hsl(' + (190 + i * 47) % 360 + ',85%,60%);stroke-dasharray:' + (k * C).toFixed(2) + ' ' + C + ';stroke-dashoffset:' + (-acc * C).toFixed(2) + '"/>'); acc += k; });
        return '<div class="bx-hero v4-in">' +
            '<div class="bx-donut"><svg viewBox="0 0 88 88"><circle r="34" cx="44" cy="44" class="bx-donut-bg"/>' + segs.join('') + '</svg><div><small>EN BOLSA</small><b>' + (total ? Math.round(pf.value / total * 100) : 0) + '%</b></div></div>' +
            '<div class="bx-hero-t"><div class="v4-kicker"><span class="v4-dot"></span> Bolsa Papu · mercado abierto 24/7</div>' +
            '<h2>Tu cartera: <span data-count="' + pf.value + '">0</span> PPC</h2>' +
            '<div class="bx-stats"><div><small>Ganancia / pérdida</small><b class="' + cls(pf.pl) + '" id="bx-pl">' + sign(pf.pl) + ' <em>(' + sign(pf.plPct) + '%)</em></b></div>' +
            '<div><small>Efectivo</small><b data-count="' + pf.balance + '">0</b></div><div><small>Posiciones</small><b>' + pf.positions.length + '</b></div></div></div></div>';
    }
    function chartHead() {
        const s = qBy(S.sel);
        return '<div class="bx-ch-h"><div class="bx-ch-id"><span class="bx-ic"><i class="fa-solid ' + s.icon + '"></i></span><div><b>' + esc(s.name) + '</b><small>' + s.tk + ' · ' + esc(s.sector) + '</small></div></div>' +
            '<div class="bx-ch-px"><b id="bx-px">' + f2(s.price) + '</b><span id="bx-chg" class="' + cls(s.change24) + '">' + (s.change24 >= 0 ? '▲' : '▼') + ' ' + Math.abs(s.change24).toFixed(2) + '% 24h</span></div></div>' +
            '<div class="bx-ch-tools"><div class="v4-seg" id="bx-range">' + RANGES.map(([k, l]) => '<button data-r="' + k + '"' + (k === S.range ? ' class="on"' : '') + '>' + l + '</button>').join('') + '</div>' +
            '<div class="v4-seg" id="bx-mode"><button data-m="candle"' + (S.mode === 'candle' ? ' class="on"' : '') + ' title="Velas"><i class="fa-solid fa-chart-column"></i></button><button data-m="line"' + (S.mode === 'line' ? ' class="on"' : '') + ' title="Línea"><i class="fa-solid fa-chart-area"></i></button></div></div>';
    }
    function ticket() {
        const s = qBy(S.sel), pf = S.pf, buy = S.side === 'buy';
        const have = (pf.positions.find((p) => p.sym === S.sel) || {}).shares || 0;
        const sh = parseInt(S.shares, 10) || 0, px = buy ? s.ask : s.bid;
        const total = buy ? Math.ceil(px * sh) : Math.floor(px * sh);
        const fee = Math.abs(px - s.price) * sh;
        let err = '';
        if (sh > 0 && buy && total > pf.balance) err = 'No te alcanza el saldo';
        if (sh > 0 && !buy && sh > have) err = 'Solo tienes ' + f(have) + ' ' + s.tk;
        if (sh > 1000000) err = 'Máximo 1,000,000 acciones por orden';
        return '<div class="v4-card bx-ticket v4-in" id="bx-ticket" style="animation-delay:.08s">' +
            '<div class="bx-side"><button data-s="buy" class="' + (buy ? 'on' : '') + '">Comprar</button><button data-s="sell" class="' + (!buy ? 'on' : '') + '">Vender</button></div>' +
            '<div class="bx-t-sym"><span class="bx-ic sm"><i class="fa-solid ' + s.icon + '"></i></span><b>' + s.tk + '</b><small>Tienes ' + f(have) + '</small></div>' +
            '<label class="bx-lbl">Acciones</label><div class="bx-qty"><button data-d="-1">−</button><input id="bx-sh" inputmode="numeric" placeholder="0" value="' + esc(S.shares) + '"><button data-d="1">+</button></div>' +
            '<div class="v4-quick bx-quick">' + ['1', '10', '100', 'max'].map((k) => '<button data-q="' + k + '">' + (k === 'max' ? 'Máx' : k) + '</button>').join('') + '</div>' +
            '<div class="bx-rcpt"><div><span>Precio ' + (buy ? 'de compra (ask)' : 'de venta (bid)') + '</span><b id="bx-tpx">' + f2(px) + '</b></div>' +
            '<div><span>Diferencial incluido</span><b>' + f(Math.round(fee)) + ' PPC</b></div>' +
            '<div class="bx-rcpt-tot"><span>' + (buy ? 'Pagas' : 'Recibes') + '</span><b id="bx-ttot">' + f(total) + ' PPC</b></div>' +
            '<div><span>Saldo después</span><b>' + f(buy ? pf.balance - total : pf.balance + total) + '</b></div>' +
            '<div><span>Tendrás</span><b>' + f(buy ? have + sh : Math.max(0, have - sh)) + ' ' + s.tk + '</b></div></div>' +
            (err ? '<div class="v4-warn"><i class="fa-solid fa-circle-exclamation"></i> ' + esc(err) + '</div>' : '<div class="bx-hint"><i class="fa-solid fa-shield-halved"></i> Si el precio se mueve más de 1% antes de ejecutar, la orden se frena.</div>') +
            '<button class="v4-btn bx-go ' + (buy ? '' : 'sell') + '" id="bx-go"' + (!sh || err || S.busy ? ' disabled' : '') + '>' + (S.busy ? '<i class="fa-solid fa-spinner fa-spin"></i> Enviando…' : (buy ? '<i class="fa-solid fa-cart-shopping"></i> Comprar ' : '<i class="fa-solid fa-hand-holding-dollar"></i> Vender ') + (sh ? f(sh) + ' ' + s.tk : '')) + '</button></div>';
    }
    function market() {
        return '<div class="v4-card bx-mkt v4-in" style="animation-delay:.14s"><h3><span class="v4-n"><i class="fa-solid fa-layer-group"></i></span> Mercado</h3><div class="bx-mkt-grid">' +
            S.q.list.map((s) => '<button class="bx-m' + (s.sym === S.sel ? ' on' : '') + '" data-sym="' + s.sym + '"><div class="bx-m-h"><span class="bx-ic sm"><i class="fa-solid ' + s.icon + '"></i></span><b>' + s.tk + '</b><span class="bx-m-c ' + cls(s.change24) + '" data-mc="' + s.sym + '">' + (s.change24 >= 0 ? '+' : '') + s.change24.toFixed(2) + '%</span></div>' +
                '<svg viewBox="0 0 120 34" preserveAspectRatio="none" class="' + cls(s.change24) + '"><path d="' + sparkPath(s.spark, 120, 34) + '"/></svg><div class="bx-m-p" data-mp="' + s.sym + '">' + f2(s.price) + '</div><small>' + esc(s.name) + '</small></button>').join('') + '</div></div>';
    }
    function positions() {
        const pf = S.pf;
        const rows = pf.positions.length ? pf.positions.map((p) => '<div class="bx-pos"><div class="bx-pos-id"><b>' + p.tk + '</b><small>' + f(p.shares) + ' acc. · costo medio ' + f2(p.avg) + '</small></div><div class="bx-pos-v"><b>' + f(p.value) + '</b><small class="' + cls(p.pl) + '">' + sign(p.pl) + ' (' + sign(p.plPct) + '%)</small></div><button class="v4-btn-sm" data-sell="' + p.sym + '">Vender</button></div>').join('')
            : '<div class="v4-empty"><i class="fa-solid fa-seedling"></i> Aún no tienes acciones. Elige una y compra la primera.</div>';
        const tr = pf.trades.length ? pf.trades.slice(0, 8).map((t) => '<div class="bx-tr"><span class="bx-badge ' + t.side + '">' + (t.side === 'buy' ? 'COMPRA' : 'VENTA') + '</span><b>' + f(t.shares) + ' ' + t.tk + '</b><small>a ' + f2(t.price) + '</small><em>' + f(t.total) + '</em><small>' + ago(t.at) + '</small></div>').join('') : '<div class="v4-empty sm">Sin operaciones todavía</div>';
        return '<div class="v4-card v4-in" style="animation-delay:.18s"><h3><span class="v4-n"><i class="fa-solid fa-briefcase"></i></span> Tus posiciones</h3>' + rows + '<h4 class="v4-sub">Tus últimas órdenes</h4>' + tr + '</div>';
    }
    function social() {
        const feed = S.q.feed.length ? S.q.feed.map((x) => { const s = qBy(x.sym); return '<div class="bx-fd"><span class="bx-badge ' + x.side + '">' + (x.side === 'buy' ? '▲' : '▼') + '</span><span><b>' + esc(x.nick) + '</b> ' + (x.side === 'buy' ? 'compró' : 'vendió') + ' ' + f(x.shares) + ' ' + (s ? s.tk : esc(x.sym)) + '</span><small>' + ago(x.at) + '</small></div>'; }).join('') : '<div class="v4-empty sm">Nadie ha operado todavía</div>';
        const top = S.top.length ? S.top.map((t, i) => '<div class="bx-top"><span class="bx-medal m' + i + '">' + (i + 1) + '</span><b>' + esc(t.nick) + '</b><em>' + V4.compact(t.value) + ' PPC</em></div>').join('') : '<div class="v4-empty sm">Sin carteras todavía</div>';
        return '<div class="v4-card v4-in" style="animation-delay:.22s"><h3><span class="v4-n"><i class="fa-solid fa-satellite-dish"></i></span> Actividad del clan</h3><div id="bx-feed">' + feed + '</div><h4 class="v4-sub">Top carteras</h4>' + top + '</div>';
    }

    function render(root) {
        root.innerHTML = '<div class="v4-wrap bx-wrap">' + tape() + heroHTML() +
            '<div class="bx-grid"><div class="v4-card bx-chart v4-in" style="animation-delay:.04s"><div id="bx-ch-top">' + chartHead() + '</div><div class="bx-canvas" id="bx-cv-wrap"><canvas id="bx-cv"></canvas><div class="bx-tip" id="bx-tip"></div></div></div>' + ticket() + '</div>' +
            market() + '<div class="bx-two">' + positions() + social() + '</div></div>';
        V4.countUp(root); bind(root); draw();
    }
    function part(sel, html) { const o = document.querySelector(sel); if (!o) return; const t = document.createElement('div'); t.innerHTML = html; const n = t.firstElementChild; n.classList.remove('v4-in'); o.replaceWith(n); }
    function rerenderTicket() { const a = document.activeElement && document.activeElement.id === 'bx-sh'; const pos = a ? E('bx-sh').selectionStart : null; part('#bx-ticket', ticket()); bindTicket(); if (a) { const i = E('bx-sh'); i.focus(); try { i.setSelectionRange(pos, pos); } catch (e) {} } }

    function bind(root) {
        root.querySelectorAll('[data-sym]').forEach((b) => b.onclick = () => select(b.dataset.sym));
        bindTools();
        root.querySelectorAll('[data-sell]').forEach((b) => b.onclick = () => { const p = S.pf.positions.find((x) => x.sym === b.dataset.sell); S.side = 'sell'; S.shares = String(p ? p.shares : ''); select(b.dataset.sell, true); });
        bindTicket(); bindChart();
    }
    function bindTools() {
        document.querySelectorAll('#bx-range button').forEach((b) => b.onclick = async () => {
            S.range = b.dataset.r; document.querySelectorAll('#bx-range button').forEach((x) => x.classList.toggle('on', x === b));
            try { await loadCandles(); } catch (e) { V4.toast(V4.err(e), false); } draw();
        });
        document.querySelectorAll('#bx-mode button').forEach((b) => b.onclick = () => { S.mode = b.dataset.m; document.querySelectorAll('#bx-mode button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    }
    function bindTicket() {
        const t = E('bx-ticket'); if (!t) return;
        t.querySelectorAll('.bx-side button').forEach((b) => b.onclick = () => { S.side = b.dataset.s; rerenderTicket(); });
        const i = E('bx-sh'); i.oninput = () => { S.shares = i.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 7); rerenderTicket(); };
        t.querySelectorAll('.bx-qty button').forEach((b) => b.onclick = () => { S.shares = String(Math.max(0, (parseInt(S.shares, 10) || 0) + +b.dataset.d) || ''); rerenderTicket(); });
        t.querySelectorAll('.bx-quick button').forEach((b) => b.onclick = () => {
            const s = qBy(S.sel), have = (S.pf.positions.find((p) => p.sym === S.sel) || {}).shares || 0;
            if (b.dataset.q === 'max') S.shares = String(S.side === 'buy' ? Math.min(1000000, Math.floor(S.pf.balance / s.ask)) : have);
            else S.shares = b.dataset.q;
            if (S.shares === '0') S.shares = ''; rerenderTicket();
        });
        E('bx-go').onclick = trade;
    }
    async function select(sym, scroll) {
        S.sel = sym; await loadCandles();
        const root = E('page-stocks').querySelector('.page-inner'); render(root);
        if (scroll && window.innerWidth < 900) E('bx-ticket').scrollIntoView({ behavior: V4.reduce() ? 'auto' : 'smooth', block: 'center' });
    }
    async function trade() {
        const s = qBy(S.sel), sh = parseInt(S.shares, 10) || 0, buy = S.side === 'buy'; if (!sh || S.busy) return;
        const px = buy ? s.ask : s.bid, total = buy ? Math.ceil(px * sh) : Math.floor(px * sh);
        const ok = await showConfirm(buy ? 'Confirmar compra' : 'Confirmar venta', (buy ? 'Compras' : 'Vendes') + ' <b>' + f(sh) + ' ' + s.tk + '</b> a ~<b>' + f2(px) + '</b><br>' + (buy ? 'Pagas' : 'Recibes') + ' ~<b>' + f(total) + ' PPC</b><br><small style="opacity:.7">Se ejecuta al precio del servidor (máx. 1% de diferencia).</small>', buy ? 'Comprar' : 'Vender');
        if (!ok) return;
        S.busy = true; rerenderTicket();
        try {
            const cur = qBy(S.sel), lp = buy ? cur.ask * 1.01 : cur.bid * 0.99;
            const r = await apiFetch('POST', API + '/trade', { sym: S.sel, side: S.side, shares: sh, limit: Math.round(lp * 100) / 100 });
            V4.syncBank(r.balance);
            V4.toast((buy ? 'Compraste ' : 'Vendiste ') + f(sh) + ' ' + s.tk + ' a ' + f2(r.price) + ' · ' + f(r.total) + ' PPC');
            S.shares = ''; S.busy = false;
            [S.pf, S.q] = await Promise.all([apiFetch('GET', API + '/portfolio?t=' + Date.now()), _raw(API + '/quotes')]);
            render(E('page-stocks').querySelector('.page-inner'));
            const h = document.querySelector('.bx-hero'); if (h) h.classList.add('bx-flash-' + (buy ? 'up' : 'dn'));
        } catch (e) { S.busy = false; rerenderTicket(); V4.toast(V4.err(e), false); }
    }

    // ── gráfica ──
    function draw(hoverX) {
        const cv = E('bx-cv'), wrap = E('bx-cv-wrap'); if (!cv || !S.cd) return;
        const W = wrap.clientWidth, H = wrap.clientHeight, dpr = window.devicePixelRatio || 1;
        if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
        const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
        const c = col(), cd = S.cd, n = cd.length, PR = 58, PB = 18, cw = (W - PR) / n;
        let mn = Infinity, mx = -Infinity; cd.forEach((k) => { mn = Math.min(mn, k.l); mx = Math.max(mx, k.h); });
        const pad = (mx - mn) * 0.12 || mx * 0.01; mn -= pad; mx += pad;
        const y = (v) => 8 + (H - PB - 16) * (1 - (v - mn) / (mx - mn));
        g.font = '10px Inter, sans-serif'; g.fillStyle = c.mut; g.strokeStyle = c.grid; g.lineWidth = 1;
        for (let i = 0; i <= 4; i++) { const v = mn + (mx - mn) * i / 4, yy = Math.round(y(v)) + .5; g.beginPath(); g.moveTo(0, yy); g.lineTo(W - PR, yy); g.stroke(); g.fillText(f2(v), W - PR + 6, yy + 3); }
        const lbl = (t) => { const d = new Date(t); return S.range === '1h' || S.range === '1d' ? d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('es', { day: 'numeric', month: 'short' }); };
        for (let i = 0; i < n; i += Math.ceil(n / 5)) g.fillText(lbl(cd[i].t), i * cw + 2, H - 4);
        if (S.mode === 'line') {
            const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, c.pr + '55'); grd.addColorStop(1, c.pr + '00');
            g.beginPath(); cd.forEach((k, i) => { const xx = i * cw + cw / 2; i ? g.lineTo(xx, y(k.c)) : g.moveTo(xx, y(k.c)); });
            g.strokeStyle = c.pr; g.lineWidth = 2; g.stroke();
            g.lineTo((n - 1) * cw + cw / 2, H - PB); g.lineTo(cw / 2, H - PB); g.closePath(); g.fillStyle = /^#/.test(c.pr) ? grd : 'rgba(0,212,255,.12)'; g.fill();
        } else {
            cd.forEach((k, i) => {
                const up = k.c >= k.o, xx = i * cw + cw / 2; g.strokeStyle = g.fillStyle = up ? c.up : c.dn;
                g.beginPath(); g.moveTo(Math.round(xx) + .5, y(k.h)); g.lineTo(Math.round(xx) + .5, y(k.l)); g.lineWidth = 1; g.stroke();
                const bw = Math.max(1, cw * 0.62), top = y(Math.max(k.o, k.c)), bh = Math.max(1, Math.abs(y(k.o) - y(k.c)));
                g.fillRect(xx - bw / 2, top, bw, bh);
            });
        }
        const last = cd[n - 1].c, ly = Math.round(y(last)) + .5; const up = last >= cd[0].o;
        g.setLineDash([4, 4]); g.strokeStyle = up ? c.up : c.dn; g.beginPath(); g.moveTo(0, ly); g.lineTo(W - PR, ly); g.stroke(); g.setLineDash([]);
        g.fillStyle = up ? c.up : c.dn; g.fillRect(W - PR + 2, ly - 9, PR - 4, 18); g.fillStyle = '#04101c'; g.font = 'bold 10px Inter, sans-serif'; g.fillText(f2(last), W - PR + 6, ly + 4);
        if (!V4.reduce()) { const pulse = (performance.now() / 600) % 1; g.beginPath(); g.arc((n - 1) * cw + cw / 2, y(last), 3 + pulse * 7, 0, Math.PI * 2); g.strokeStyle = (up ? c.up : c.dn); g.globalAlpha = 1 - pulse; g.stroke(); g.globalAlpha = 1; }
        const tip = E('bx-tip');
        if (hoverX != null && hoverX < W - PR) {
            const i = Math.max(0, Math.min(n - 1, Math.floor(hoverX / cw))), k = cd[i], xx = i * cw + cw / 2;
            g.strokeStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.moveTo(xx + .5, 0); g.lineTo(xx + .5, H - PB); g.stroke();
            tip.style.display = 'block'; tip.style.left = Math.min(W - PR - 150, Math.max(0, xx + 10)) + 'px';
            tip.innerHTML = '<small>' + new Date(k.t).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '</small><span>A <b>' + f2(k.o) + '</b></span><span>Máx <b>' + f2(k.h) + '</b></span><span>Mín <b>' + f2(k.l) + '</b></span><span>C <b class="' + (k.c >= k.o ? 'up' : 'dn') + '">' + f2(k.c) + '</b></span>';
        } else if (tip) tip.style.display = 'none';
    }
    function bindChart() {
        const w = E('bx-cv-wrap'); if (!w) return;
        const mv = (x) => { S.hx = x; draw(x); };
        w.onmousemove = (e) => mv(e.offsetX); w.onmouseleave = () => { S.hx = null; draw(); };
        w.ontouchmove = (e) => { const r = w.getBoundingClientRect(); mv(e.touches[0].clientX - r.left); }; w.ontouchend = () => { S.hx = null; draw(); };
    }
    let raf = 0; function anim() { cancelAnimationFrame(raf); if (!V4.visible('page-stocks') || V4.reduce()) return; draw(S.hx); raf = requestAnimationFrame(() => setTimeout(anim, 80)); }

    // ── datos ──
    async function _raw(p) { return typeof _apiFetchRaw === 'function' ? _apiFetchRaw('GET', p) : apiFetch('GET', p + (p.includes('?') ? '&' : '?') + 't=' + Date.now()); }
    async function loadCandles() { const r = await _raw(API + '/candles?sym=' + S.sel + '&range=' + S.range); S.cd = r.candles; S.cdAt = Date.now(); }
    async function poll() {
        clearTimeout(S.timer);
        if (!V4.visible('page-stocks')) { S.timer = null; return; }
        try {
            S.tick++;
            const q = await _raw(API + '/quotes'); S.q = q;
            const s = qBy(S.sel), k = S.cd && S.cd[S.cd.length - 1];
            const span = { '1h': 36e5, '1d': 864e5, '1w': 6048e5, '1m': 2592e6 }[S.range] / S.cd.length;
            if (k && Date.now() - k.t > span) await loadCandles(); else if (k) { k.c = s.price; k.h = Math.max(k.h, s.price); k.l = Math.min(k.l, s.price); }
            // precios en pantalla con destello
            q.list.forEach((x) => {
                const old = S.prev[x.sym]; S.prev[x.sym] = x.price;
                document.querySelectorAll('[data-tp="' + x.sym + '"],[data-mp="' + x.sym + '"]').forEach((el) => { el.textContent = f2(x.price); if (old != null && old !== x.price) { el.classList.remove('fl-up', 'fl-dn'); void el.offsetWidth; el.classList.add(x.price > old ? 'fl-up' : 'fl-dn'); } });
                const mc = document.querySelector('[data-mc="' + x.sym + '"]'); if (mc) { mc.textContent = (x.change24 >= 0 ? '+' : '') + x.change24.toFixed(2) + '%'; mc.className = 'bx-m-c ' + cls(x.change24); }
            });
            const px = E('bx-px'); if (px) { const old = Number(px.dataset.v || s.price); px.textContent = f2(s.price); px.dataset.v = s.price; if (old !== s.price) { px.classList.remove('fl-up', 'fl-dn'); void px.offsetWidth; px.classList.add(s.price > old ? 'fl-up' : 'fl-dn'); } }
            const ch = E('bx-chg'); if (ch) { ch.textContent = (s.change24 >= 0 ? '▲ ' : '▼ ') + Math.abs(s.change24).toFixed(2) + '% 24h'; ch.className = cls(s.change24); }
            // cartera a precio actual
            if (S.pf) { let v = 0; S.pf.positions.forEach((p) => { const qq = qBy(p.sym); if (qq) { p.bid = qq.bid; p.value = Math.floor(qq.bid * p.shares); p.pl = Math.round((p.value - p.cost) * 100) / 100; p.plPct = p.cost ? Math.round((p.value / p.cost - 1) * 10000) / 100 : 0; } v += p.value; }); S.pf.value = v; S.pf.pl = Math.round((v - S.pf.cost) * 100) / 100; S.pf.plPct = S.pf.cost ? Math.round((v / S.pf.cost - 1) * 10000) / 100 : 0; const pl = E('bx-pl'); if (pl) { pl.className = cls(S.pf.pl); pl.innerHTML = sign(S.pf.pl) + ' <em>(' + sign(S.pf.plPct) + '%)</em>'; } }
            const fd = E('bx-feed'); if (fd) { const t = document.createElement('div'); t.innerHTML = social(); const nf = t.querySelector('#bx-feed'); if (nf && nf.innerHTML !== fd.innerHTML) fd.innerHTML = nf.innerHTML; }
            if (document.activeElement !== E('bx-sh') && !S.busy) rerenderTicket();
        } catch (e) { /* red caída: se reintenta en el siguiente ciclo */ }
        S.timer = setTimeout(poll, 5000);
    }

    async function load() {
        const page = E('page-stocks'); if (!page) return;
        const root = page.querySelector('.page-inner');
        if (!S.q) root.innerHTML = '<div class="v4-loading"><i class="fa-solid fa-spinner fa-spin"></i> Abriendo la bolsa…</div>';
        try {
            const [q, pf, top] = await Promise.all([_raw(API + '/quotes'), _raw(API + '/portfolio'), _raw(API + '/top')]);
            S.q = q; S.pf = pf; S.top = top.top || [];
            q.list.forEach((x) => { S.prev[x.sym] = x.price; });
            await loadCandles();
            V4.syncBank(pf.balance);
            render(root);
            clearTimeout(S.timer); S.timer = setTimeout(poll, 5000); anim();
        } catch (e) { root.innerHTML = '<div class="v4-card v4-error"><i class="fa-solid fa-plug-circle-xmark"></i> No se pudo abrir la bolsa: ' + esc(V4.err(e)) + ' <button class="v4-btn-sm" onclick="loadStocksPage()">Reintentar</button></div>'; }
    }
    window.addEventListener('resize', () => { if (V4.visible('page-stocks')) draw(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && V4.visible('page-stocks') && !S.timer) { poll(); anim(); } });

    window.loadStocksPage = load;
    window.renderStockMarket = () => load();
    window.getStockPrice = (k) => { const s = qBy(k); return s ? s.price : 0; };
    async function legacyTrade(side, key, shares) { try { const r = await apiFetch('POST', API + '/trade', { sym: key, side, shares: Math.floor(shares) }); V4.syncBank(r.balance); return true; } catch (e) { V4.toast(V4.err(e), false); return false; } }
    window.buyStock = (k, n) => legacyTrade('buy', k, n);
    window.sellStock = (k, n) => legacyTrade('sell', k, n);
})();
