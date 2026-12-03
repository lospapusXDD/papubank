/* PapusBank · utilidades comunes de Exchange / Bolsa / Inversiones / Cumpleaños v4 (js/v4/eco-common.js) */
(function () {
    'use strict';
    const V4 = window.V4 = window.V4 || {};
    V4.E = (id) => document.getElementById(id);
    V4.esc = (s) => (typeof escHTML === 'function' ? escHTML(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    V4.f = (n, d) => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
    V4.f2 = (n) => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    V4.compact = (n) => { n = Number(n) || 0; const a = Math.abs(n); const u = [[1e15, 'Q'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']].find((x) => a >= x[0]); return u ? (n / u[0]).toFixed(a / u[0] >= 100 ? 0 : 1).replace(/\.0$/, '') + u[1] : V4.f(n); };
    V4.reduce = () => { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true; try { return JSON.parse(localStorage.getItem('pb_prefs') || '{}').motion === 'off'; } catch (e) { return false; } };
    // Números que suben con easing: <b data-count="123" data-dec="2" data-pre="$">
    V4.countUp = function (root) {
        (root || document).querySelectorAll('[data-count]').forEach((el) => {
            const to = Number(el.dataset.count) || 0, dec = +(el.dataset.dec || 0), pre = el.dataset.pre || '', suf = el.dataset.suf || '';
            const from = Number(el.dataset.from || 0);
            const out = (v) => { el.textContent = pre + (el.dataset.compact ? V4.compact(v) : V4.f(v, dec)) + suf; };
            if (V4.reduce() || !isFinite(to)) { out(to); return; }
            const t0 = performance.now(), D = 800;
            (function step(t) { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); out(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); })(t0);
        });
    };
    V4.css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    V4.toast = (m, ok) => { if (typeof showToast === 'function') showToast(m, ok === false ? '#ff4d6d' : ok === 'warn' ? '#fbbf24' : '#00ffaa'); };
    V4.syncBank = function (balance, pusd) {
        try {
            if (typeof bankAccount !== 'undefined' && bankAccount && balance != null) bankAccount.balance = Number(balance);
            if (typeof currentUser !== 'undefined' && currentUser && pusd != null) currentUser.pusdBalance = Number(pusd);
            if (typeof updateBalanceDisplays === 'function') updateBalanceDisplays();
        } catch (e) {}
    };
    V4.visible = (pageId) => { const p = V4.E(pageId); return !!(p && p.classList.contains('active') && !document.hidden); };
    V4.hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
    V4.avatar = function (nick, url, size) {
        const s = size || 40, ini = V4.esc(String(nick || '?').slice(0, 1).toUpperCase());
        const img = url ? '<img src="' + V4.esc(url) + '" alt="" loading="lazy" onerror="this.remove()">' : '';
        return '<span class="v4-av" style="--s:' + s + 'px;--h:' + V4.hue(nick) + '">' + ini + img + '</span>';
    };
    V4.users = async function () {
        const map = {};
        try {
            const snap = await getCachedUsers();
            snap.forEach((d) => { const u = d.data(); const n = u.nick || d.id; map[n] = u; });
        } catch (e) {}
        return map;
    };
    V4.avUrl = (u) => { try { return u && u.avatar && typeof resolveAvatar === 'function' ? resolveAvatar(u.avatar) : ''; } catch (e) { return ''; } };
    V4.err = (e) => (e && e.message) || 'Algo salió mal';
    // Montos decimales exactos (los saldos de P-USD pasan de 2^53): centavos en BigInt
    V4.cents = function (str) {
        const m = /^(\d*)(?:\.(\d{0,}))?$/.exec(String(str == null ? '0' : str).trim().replace(/,/g, ''));
        if (!m) return 0n; const i = m[1] || '0', d = ((m[2] || '') + '00').slice(0, 2);
        return BigInt(i) * 100n + BigInt(d);
    };
    V4.centsStr = (c) => { const neg = c < 0n; if (neg) c = -c; return (neg ? '-' : '') + (c / 100n).toString() + '.' + (c % 100n).toString().padStart(2, '0'); };
    V4.fmtCents = (c, dec = 2) => { const neg = c < 0n; if (neg) c = -c; const i = (c / 100n).toLocaleString('en-US'); return (neg ? '-' : '') + (dec ? i + '.' + (c % 100n).toString().padStart(2, '0') : i); };
})();
