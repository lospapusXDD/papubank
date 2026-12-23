/* ═══════════════════════════════════════════════════════════════════════
   PapuPlus 4 — reto 4 (dic-2026): 40 mejoras nuevas para PapusBank
   Página nueva «Papu Max» (page-pbw) con 4 pestañas: Envíos, Ahorro, Social y Seguridad.
   Además: deshacer envío en 10 s, aviso al enviar a alguien nuevo, calculadora y
   plantillas en Enviar; etiquetas, notas, ocultar, gracias, recibo y foto en el Historial;
   frase anti estafa, bandeja de avisos y cierre de sesión por inactividad.

   Rutas nuevas del servidor: /api/v4/state, envelopes, timed-gifts, tx/:id/(file|thanks|meta),
   auto-save, feed, public-profile, missions, bank-live, duels, self-freeze, blocks,
   activity-log y my-data (ver docs/reto4-especificacion-backend-papusbank.md).
   Si una ruta todavía no existe (404 de Express), la pantalla lo dice y no rompe nada.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    // ─────────────── utilidades ───────────────
    const NICK_RE = /^[A-Za-z0-9_.\-áéíóúÁÉÍÓÚñÑüÜ]{1,40}$/;
    const CODE_RE = /^[A-Za-z0-9_-]{6,40}$/;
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
    const isPerson = (n) => !!n && NICK_RE.test(n) && !/^(sistema|banco|admin|bóveda|boveda)/i.test(n) && !/[:]/.test(n);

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
    const local = {
        get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
        set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
    };
    function refreshBalance() { try { if (typeof refreshBankAccount === 'function') refreshBankAccount(); } catch (e) {} }
    function siteBase() { return location.origin + location.pathname; }
    function copy(text, ok) {
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast(ok || 'Copiado ✅', OK), () => toast('No pude copiar', BAD));
    }
    function download(name, blob) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    }

    // ─────────────── movimientos ───────────────
    let txCache = { at: 0, nick: '', list: [] };
    async function allMyTx(max) {
        const nick = me();
        if (!nick) return [];
        if (txCache.nick === nick && Date.now() - txCache.at < 60000 && txCache.list.length) return txCache.list;
        const out = [];
        for (let off = 0; off < (max || 1000); off += 100) {
            const d = await api('GET', '/transactions?limit=100&offset=' + off);
            const page = listOf(d, 'transactions');
            out.push(...page);
            if (page.length < 100) break;
        }
        const seen = new Set();
        const list = out.filter((tx) => {
            const k = tx.id != null ? 'i' + tx.id : txTime(tx) + '|' + txFrom(tx) + '|' + txTo(tx) + '|' + tx.amount;
            if (seen.has(k)) return false;
            seen.add(k);
            return lower(txFrom(tx)) === lower(nick) || lower(txTo(tx)) === lower(nick);
        }).sort((a, b) => txTime(b) - txTime(a));
        txCache = { at: Date.now(), nick, list };
        return list;
    }
    const isOut = (tx, nick) => lower(txFrom(tx)) === lower(nick) && lower(txTo(tx)) !== lower(nick);
    const isIn = (tx, nick) => lower(txTo(tx)) === lower(nick) && lower(txFrom(tx)) !== lower(nick);

    // ═══════════════ S1 · estado guardado en la cuenta ═══════════════
    const DEFAULT_STATE = {
        templates: [],      // [{name, to, amount, note}]
        nicknames: {},      // nick → apodo
        phrase: '',         // frase anti estafa
        challenge: null,    // {kind:'30d'|'52w', base, start, goalId, done:[n]}
        idleMin: 0,         // 0 = no cerrar sola
        alerts: { ppc: true, loans: true, requests: true, social: true },
        readNotif: [],
        undo: true,
        firstWarn: true,
        showHidden: false
    };
    function cleanState(raw) {
        const r = raw && typeof raw === 'object' ? raw : {};
        const s = Object.assign({}, DEFAULT_STATE);
        s.templates = (Array.isArray(r.templates) ? r.templates : []).filter((t) => t && NICK_RE.test(t.to) && int(t.amount) > 0)
            .slice(0, 12).map((t) => ({ name: String(t.name || t.to).slice(0, 30), to: t.to, amount: int(t.amount), note: String(t.note || '').slice(0, 80) }));
        s.nicknames = {};
        if (r.nicknames && typeof r.nicknames === 'object') Object.entries(r.nicknames).slice(0, 200).forEach(([k, v]) => { if (NICK_RE.test(k) && typeof v === 'string' && v.trim()) s.nicknames[k] = v.trim().slice(0, 24); });
        s.phrase = typeof r.phrase === 'string' ? r.phrase.slice(0, 60) : '';
        if (r.challenge && typeof r.challenge === 'object' && (r.challenge.kind === '30d' || r.challenge.kind === '52w')) {
            s.challenge = { kind: r.challenge.kind, base: Math.max(1, int(r.challenge.base)), start: int(r.challenge.start), goalId: r.challenge.goalId != null ? String(r.challenge.goalId) : null,
                done: (Array.isArray(r.challenge.done) ? r.challenge.done : []).map(int).filter((n) => n > 0 && n <= 52).slice(0, 52) };
        }
        s.idleMin = [0, 5, 15, 30, 60].includes(int(r.idleMin)) ? int(r.idleMin) : 0;
        s.alerts = Object.assign({}, DEFAULT_STATE.alerts);
        if (r.alerts && typeof r.alerts === 'object') Object.keys(s.alerts).forEach((k) => { if (typeof r.alerts[k] === 'boolean') s.alerts[k] = r.alerts[k]; });
        s.readNotif = (Array.isArray(r.readNotif) ? r.readNotif : []).map(String).slice(-300);
        s.undo = r.undo !== false;
        s.firstWarn = r.firstWarn !== false;
        s.showHidden = r.showHidden === true;
        return s;
    }
    const lsKey = () => 'pb4_state_' + (me() || '');
    const St = {
        v: cleanState(null),
        at: 0,
        serverReady: null,
        _t: null,
        load: async function () {
            const l = local.get(lsKey(), null);
            if (l) { St.v = cleanState(l.v); St.at = int(l.at); }
            try {
                const d = await fresh('/v4/state');
                St.serverReady = true;
                const row = d && d.pb4;
                const rAt = row && row.value ? int(row.value.at) : 0;
                if (rAt > St.at) { St.v = cleanState(row.value); St.at = rAt; local.set(lsKey(), { v: St.v, at: St.at }); }
                else if (St.at > rAt) St.push();
            } catch (e) { St.serverReady = !notReady(e) ? St.serverReady : false; }
            applyState();
        },
        set: function (patch) {
            St.v = cleanState(Object.assign({}, St.v, patch));
            St.at = Date.now();
            local.set(lsKey(), { v: St.v, at: St.at });
            clearTimeout(St._t);
            St._t = setTimeout(St.push, 700);
            applyState();
        },
        push: async function () {
            try { await api('PUT', '/v4/state/pb4', { value: Object.assign({}, St.v, { at: St.at }) }); St.serverReady = true; }
            catch (e) { if (notReady(e)) St.serverReady = false; }
        }
    };
    const alias = (nick) => (St.v.nicknames[nick] ? St.v.nicknames[nick] + ' (@' + nick + ')' : nick);
    function applyState() {
        renderPhraseBadges();
        setupIdle();
    }

    // ═══════════════ Modales sencillos ═══════════════
    function modal(title, html, onMount) {
        const wrap = document.createElement('div');
        wrap.className = 'pbp-modal';
        wrap.innerHTML = '<div class="pbp-modal-card glass-card pb4-modal" role="dialog" aria-modal="true" aria-label="' + H(title) + '">' +
            '<div class="pbp-modal-head"><h3>' + H(title) + '</h3><button type="button" class="btn btn-secondary pb4-x" data-x aria-label="Cerrar">✕</button></div>' + html + '</div>';
        document.body.appendChild(wrap);
        const close = () => wrap.remove();
        wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-x]')) close(); });
        document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } });
        if (onMount) onMount(wrap.querySelector('.pbp-modal-card'), close);
        return close;
    }
    function card(title, inner, icon) {
        return '<div class="glass-card pbx-card"><h3 class="pbx-h"><i class="fa-solid ' + (icon || 'fa-circle') + '"></i> ' + title + '</h3>' + inner + '</div>';
    }
    const field = (label, input) => '<div class="form-group"><label class="form-label">' + label + '</label>' + input + '</div>';
    const amountInput = (id, ph) => '<input class="form-control" id="' + id + '" type="number" min="1" step="1" inputmode="numeric" placeholder="' + H(ph || 'Monto') + '">';
    const nickInput = (id, ph) => '<input class="form-control" id="' + id + '" maxlength="41" autocomplete="off" placeholder="' + H(ph || '@nick') + '">';
    const cleanNick = (v) => String(v || '').trim().replace(/^@/, '');
    async function confirmBox(title, html, label) {
        if (typeof showConfirm === 'function') return showConfirm(title, html, label || 'Confirmar');
        return window.confirm(title);
    }

    // ═══════════════ Calculadora del monto ═══════════════
    /** Calcula "1500*3+200" sin eval: solo números, + - * / ( ) y espacios. */
    function calc(expr) {
        const s = String(expr || '').replace(/\s+/g, '').replace(/,/g, '.').replace(/x/gi, '*');
        if (!s || s.length > 60 || !/^[\d.+\-*/()]+$/.test(s)) return null;
        let i = 0;
        const peek = () => s[i];
        function num() {
            if (peek() === '(') { i++; const v = add(); if (s[i] !== ')') throw 0; i++; return v; }
            if (peek() === '-') { i++; return -num(); }
            const m = /^\d+(\.\d+)?/.exec(s.slice(i));
            if (!m) throw 0;
            i += m[0].length;
            return Number(m[0]);
        }
        function mul() { let v = num(); while (peek() === '*' || peek() === '/') { const op = s[i++]; const r = num(); v = op === '*' ? v * r : v / r; } return v; }
        function add() { let v = mul(); while (peek() === '+' || peek() === '-') { const op = s[i++]; const r = mul(); v = op === '+' ? v + r : v - r; } return v; }
        try { const v = add(); if (i !== s.length || !Number.isFinite(v)) return null; return Math.floor(v); } catch (e) { return null; }
    }

    // ═══════════════ Envío: deshacer en 10 s y aviso de primera vez ═══════════════
    let bypassUndo = 0;
    function undoCountdown(to, amount) {
        return new Promise((resolve) => {
            const box = document.createElement('div');
            box.className = 'pb4-undo glass-card';
            box.setAttribute('role', 'status');
            let left = 10;
            box.innerHTML = '<span>Enviando <b>' + H(ppc(amount)) + '</b> a <b>' + H(to) + '</b> en <b data-n>10</b> s</span><button type="button" class="btn btn-secondary" data-undo>Deshacer</button>';
            document.body.appendChild(box);
            const t = setInterval(() => {
                left -= 1;
                const n = box.querySelector('[data-n]');
                if (n) n.textContent = String(left);
                if (left <= 0) { clearInterval(t); box.remove(); resolve(true); }
            }, 1000);
            box.querySelector('[data-undo]').addEventListener('click', () => { clearInterval(t); box.remove(); resolve(false); });
        });
    }
    function installSendGuard() {
        const orig = window.apiFetch;
        if (typeof orig !== 'function' || orig.__pb4) return;
        const wrapped = async function (method, path, body) {
            if (method === 'POST' && path === '/bank/transfer' && body && typeof body === 'object' && !('pin' in body)) {
                const to = String(body.to || '');
                if (bypassUndo <= 0) {
                    if (St.v.firstWarn && isPerson(to)) {
                        let seen = true;
                        try { seen = (await allMyTx(500)).some((tx) => isOut(tx, me()) && lower(txTo(tx)) === lower(to)); } catch (e) { seen = true; }
                        if (!seen) {
                            const ok = await confirmBox('👀 Primera vez', 'Es la <b>primera vez</b> que le envías a <b>' + H(to) + '</b>.<br>Revisa que sea la persona correcta.' + (St.v.phrase ? '<br><br>🔐 Tu frase: <b>' + H(St.v.phrase) + '</b>' : ''), 'Sí, es la persona');
                            if (!ok) { const c = new Error('Envío cancelado'); c.status = 499; c.canceled = true; throw c; }
                        }
                    }
                    if (St.v.undo) {
                        const go = await undoCountdown(to, int(body.amount));
                        if (!go) { const c = new Error('Deshiciste el envío. No se mandó nada.'); c.status = 499; c.canceled = true; throw c; }
                    }
                }
            }
            const out = await orig.apply(this, arguments);
            if (method === 'POST' && path === '/bank/transfer') { txCache.at = 0; offerAttach(String(body && body.to || ''), int(body && body.amount)); }
            return out;
        };
        wrapped.__pb4 = true;
        window.apiFetch = wrapped;
    }

    // ═══════════════ S2 · foto o ticket adjunto ═══════════════
    function pickImage() {
        return new Promise((resolve) => {
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = 'image/*';
            inp.onchange = () => resolve(inp.files && inp.files[0] ? inp.files[0] : null);
            inp.click();
        });
    }
    function shrink(file, maxSide, quality) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                const k = Math.min(1, (maxSide || 1400) / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = Math.round(img.width * k);
                c.height = Math.round(img.height * k);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                URL.revokeObjectURL(url);
                resolve(c.toDataURL('image/jpeg', quality || 0.82));
            };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No pude leer la imagen')); };
            img.src = url;
        });
    }
    async function attachTo(txId) {
        const f = await pickImage();
        if (!f) return;
        try {
            const data_url = await shrink(f, 1400, 0.82);
            await api('POST', '/v4/tx/' + encodeURIComponent(txId) + '/file', { data_url });
            toast('Foto adjunta ✅', OK);
        } catch (e) { toast(errMsg(e), BAD); }
    }
    function offerAttach(to, amount) {
        if (!to || !amount) return;
        const box = document.createElement('div');
        box.className = 'pb4-undo glass-card';
        box.innerHTML = '<span>¿Le adjuntas una foto o ticket al envío?</span><button type="button" class="btn btn-primary" data-y>📎 Adjuntar</button><button type="button" class="btn btn-secondary" data-n>No</button>';
        document.body.appendChild(box);
        const t = setTimeout(() => box.remove(), 12000);
        box.querySelector('[data-n]').addEventListener('click', () => { clearTimeout(t); box.remove(); });
        box.querySelector('[data-y]').addEventListener('click', async () => {
            clearTimeout(t);
            box.remove();
            try {
                const d = await fresh('/transactions?limit=10&offset=0');
                const tx = listOf(d, 'transactions').find((x) => lower(txTo(x)) === lower(to) && txAmount(x) === amount && lower(txFrom(x)) === lower(me()));
                if (!tx || tx.id == null) return toast('No encontré el envío. Adjúntala desde el Historial.', BAD);
                await attachTo(tx.id);
            } catch (e) { toast(errMsg(e), BAD); }
        });
    }
    async function showFiles(tx) {
        try {
            const files = listOf(await fresh('/v4/tx/' + encodeURIComponent(tx.id) + '/files'), 'files');
            if (!files.length) return toast('Este movimiento no tiene fotos', BAD);
            const base = (typeof API_BASE !== 'undefined' ? API_BASE : (window.API_BASE || '/api'));
            const tok = window._apiToken || '';
            modal('Fotos del movimiento', '<div class="pb4-files" id="pb4-files"><i class="fa-solid fa-spinner fa-spin"></i></div>', async (el) => {
                const box = el.querySelector('#pb4-files');
                box.innerHTML = '';
                for (const f of files.slice(0, 3)) {
                    try {
                        const r = await fetch(base + '/v4/tx-file/' + encodeURIComponent(f.id), { headers: tok ? { Authorization: 'Bearer ' + tok } : {} });
                        if (!r.ok) throw new Error();
                        const img = document.createElement('img');
                        img.alt = 'Foto adjunta';
                        img.src = URL.createObjectURL(await r.blob());
                        box.appendChild(img);
                    } catch (e) { box.insertAdjacentHTML('beforeend', '<p class="pbp-muted">No pude cargar una foto.</p>'); }
                }
            });
        } catch (e) { toast(errMsg(e), BAD); }
    }

    // ═══════════════ Recibo como imagen ═══════════════
    function receiptImage(tx) {
        const nick = me();
        const out = isOut(tx, nick);
        const c = document.createElement('canvas');
        c.width = 720; c.height = 900;
        const g = c.getContext('2d');
        const grd = g.createLinearGradient(0, 0, 720, 900);
        grd.addColorStop(0, '#12051f'); grd.addColorStop(1, '#0a2a2a');
        g.fillStyle = grd; g.fillRect(0, 0, 720, 900);
        g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(40, 40, 640, 820);
        g.fillStyle = '#ffd166'; g.font = 'bold 40px system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText('💀 PapusBank', 360, 120);
        g.fillStyle = '#ffffff'; g.font = '28px system-ui, sans-serif';
        g.fillText(out ? 'Envío realizado ✅' : 'Pago recibido ✅', 360, 180);
        g.fillStyle = out ? '#ff6b8b' : '#00ffaa'; g.font = 'bold 72px system-ui, sans-serif';
        g.fillText((out ? '-' : '+') + txAmount(tx).toLocaleString('es') + ' PPC', 360, 310);
        g.textAlign = 'left'; g.font = '26px system-ui, sans-serif';
        const rows = [['De', txFrom(tx)], ['Para', txTo(tx)], ['Fecha', fmtDate(txTime(tx), true)], ['Tipo', tx.type || 'Transferencia'], ['Nota', String(tx.note || '—').replace(/^\[[^\]]+\]\s?/, '').slice(0, 40)], ['N.º', String(tx.id ?? '—')]];
        rows.forEach(([k, v], i) => {
            g.fillStyle = 'rgba(255,255,255,.55)'; g.fillText(k, 90, 420 + i * 62);
            g.fillStyle = '#ffffff'; g.fillText(String(v ?? ''), 240, 420 + i * 62);
        });
        g.fillStyle = 'rgba(255,255,255,.4)'; g.font = '20px system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText('Para verificarlo usa «Comprobante» en el Historial', 360, 830);
        c.toBlob((b) => {
            if (!b) return;
            const file = new File([b], 'recibo-papusbank-' + (tx.id ?? 'x') + '.png', { type: 'image/png' });
            if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: 'Recibo PapusBank' }).catch(() => download(file.name, b));
            else download(file.name, b);
        }, 'image/png');
    }

    // ═══════════════ Historial: etiquetas, notas, ocultar, gracias, foto, recibo ═══════════════
    let metaCache = {};
    async function decorateHistory(container, txs) {
        const nick = me();
        if (!container || !Array.isArray(txs) || !nick) return;
        const rows = [...container.querySelectorAll('.tx-row')];
        const ids = txs.map((t) => t && t.id).filter((id) => id != null && /^\d+$/.test(String(id))).slice(0, 200);
        let meta = {}, thanks = {};
        if (ids.length) {
            try { meta = (await api('GET', '/v4/tx/meta?ids=' + ids.join(','))) || {}; } catch (e) { meta = {}; }
            try { thanks = (await api('GET', '/v4/tx/thanks?ids=' + ids.join(','))) || {}; } catch (e) { thanks = {}; }
        }
        Object.assign(metaCache, meta);
        let hiddenCount = 0;
        rows.forEach((row, i) => {
            const tx = txs[i];
            if (!tx || tx.id == null || !/^\d+$/.test(String(tx.id)) || row.querySelector('.pb4-txbar')) return;
            const m = meta[tx.id] || meta[String(tx.id)] || {};
            if (m.hidden) { hiddenCount++; row.classList.add('pb4-hidden'); if (!St.v.showHidden) row.style.display = 'none'; }
            const det = row.querySelector('.tx-details') || row;
            if ((m.tags && m.tags.length) || m.note) {
                const info = document.createElement('div');
                info.className = 'pb4-txinfo';
                info.innerHTML = (m.tags || []).map((t) => '<span class="pbx-pill">' + H(t.startsWith('#') ? t : '#' + t) + '</span>').join(' ') + (m.note ? ' <span class="pbp-muted">📝 ' + H(m.note) + '</span>' : '');
                det.appendChild(info);
            }
            const th = thanks[tx.id] || thanks[String(tx.id)];
            if (th) det.insertAdjacentHTML('beforeend', '<div class="pb4-txinfo">' + H(th.emoji || '🙏') + ' ' + H(th.nick === nick ? 'Diste las gracias' : th.nick + ' te dio las gracias') + (th.text ? ': ' + H(th.text) : '') + '</div>');
            const bar = document.createElement('div');
            bar.className = 'pbx-txbar pb4-txbar';
            const mk = (html, fn, label) => {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'pbx-txbtn'; b.innerHTML = html;
                if (label) b.setAttribute('aria-label', label);
                b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); });
                bar.appendChild(b);
            };
            mk('<i class="fa-solid fa-hashtag"></i> Etiqueta / nota', () => editMeta(tx, m), 'Etiquetas y nota privada');
            mk(m.hidden ? '<i class="fa-solid fa-eye"></i> Mostrar' : '<i class="fa-solid fa-eye-slash"></i> Ocultar', () => setMeta(tx, { hidden: !m.hidden }), 'Ocultar del historial');
            if (isIn(tx, nick) && isPerson(txFrom(tx)) && !th) mk('<i class="fa-solid fa-hands-praying"></i> Gracias', () => thank(tx), 'Agradecer');
            mk('<i class="fa-solid fa-image"></i> Recibo', () => receiptImage(tx), 'Recibo como imagen');
            mk('<i class="fa-solid fa-paperclip"></i> Foto', () => photoMenu(tx), 'Foto o ticket');
            det.appendChild(bar);
        });
        const page = document.getElementById('page-history');
        if (page) {
            let tg = document.getElementById('pb4-hidden-toggle');
            if (!tg) {
                tg = document.createElement('button');
                tg.type = 'button'; tg.id = 'pb4-hidden-toggle'; tg.className = 'btn btn-secondary pb4-hidden-toggle';
                tg.addEventListener('click', () => { St.set({ showHidden: !St.v.showHidden }); document.querySelectorAll('.tx-row.pb4-hidden').forEach((r) => { r.style.display = St.v.showHidden ? '' : 'none'; }); tg.textContent = St.v.showHidden ? '🙈 Esconder ocultos' : '👁️ Ver ocultos'; });
                container.insertAdjacentElement('beforebegin', tg);
            }
            tg.style.display = hiddenCount || St.v.showHidden ? '' : 'none';
            tg.textContent = St.v.showHidden ? '🙈 Esconder ocultos' : '👁️ Ver ocultos (' + hiddenCount + ')';
        }
    }
    async function setMeta(tx, patch) {
        try {
            await api('PUT', '/v4/tx/' + encodeURIComponent(tx.id) + '/meta', patch);
            toast(patch.hidden === true ? 'Movimiento oculto (no cambia tu saldo)' : 'Guardado ✅', OK);
            if (typeof loadHistory === 'function') loadHistory(); else if (typeof showPage === 'function') showPage('history');
        } catch (e) { toast(errMsg(e), BAD); }
    }
    function editMeta(tx, m) {
        modal('Etiquetas y nota privada', field('Etiquetas (hasta 5, separadas por espacio)', '<input class="form-control" id="pb4-tags" maxlength="110" placeholder="#viaje #comida" value="' + H((m.tags || []).map((t) => t.startsWith('#') ? t : '#' + t).join(' ')) + '">') +
            field('Nota privada (solo tú la ves)', '<input class="form-control" id="pb4-note" maxlength="200" value="' + H(m.note || '') + '">') +
            '<button type="button" class="btn btn-primary" data-ok>Guardar</button>', (el, close) => {
            el.querySelector('[data-ok]').addEventListener('click', () => {
                const tags = el.querySelector('#pb4-tags').value.split(/[\s,]+/).map((t) => t.replace(/^#/, '').trim()).filter((t) => /^[\p{L}\p{N}_-]{1,20}$/u.test(t)).slice(0, 5).map((t) => '#' + t);
                const note = el.querySelector('#pb4-note').value.trim().slice(0, 200);
                close();
                setMeta(tx, { tags, note });
            });
        });
    }
    function thank(tx) {
        const EMOS = ['🙏', '❤️', '🔥', '😎', '🤝', '🎉'];
        modal('Agradecer a ' + txFrom(tx), '<div class="pbz-emojis" id="pb4-th-em">' + EMOS.map((e, i) => '<button type="button" class="pbz-em' + (i ? '' : ' on') + '" data-em="' + e + '">' + e + '</button>').join('') + '</div>' +
            field('Mensaje (opcional)', '<input class="form-control" id="pb4-th-t" maxlength="140" placeholder="¡Gracias, papu!">') +
            '<button type="button" class="btn btn-primary" data-ok>Enviar gracias</button>', (el, close) => {
            let em = EMOS[0];
            el.querySelector('#pb4-th-em').addEventListener('click', (e) => { const b = e.target.closest('[data-em]'); if (!b) return; em = b.dataset.em; el.querySelectorAll('#pb4-th-em .pbz-em').forEach((x) => x.classList.toggle('on', x === b)); });
            el.querySelector('[data-ok]').addEventListener('click', (e) => busy(e.currentTarget, async () => {
                try { await api('POST', '/v4/tx/' + encodeURIComponent(tx.id) + '/thanks', { emoji: em, text: el.querySelector('#pb4-th-t').value.trim().slice(0, 140) }); toast('Le llegó tu gracias ' + em, OK); close(); }
                catch (err) { toast(errMsg(err), BAD); }
            }));
        });
    }
    function photoMenu(tx) {
        modal('Foto o ticket', '<p class="pbp-muted">Solo la ven tú y la otra persona del movimiento.</p><div class="pbx-btns"><button type="button" class="btn btn-primary" data-a>📎 Adjuntar</button><button type="button" class="btn btn-secondary" data-v>👀 Ver fotos</button></div>', (el, close) => {
            el.querySelector('[data-a]').addEventListener('click', () => { close(); attachTo(tx.id); });
            el.querySelector('[data-v]').addEventListener('click', () => { close(); showFiles(tx); });
        });
    }

    // ═══════════════ Enviar: calculadora, plantillas y frase ═══════════════
    function decorateTransferPage() {
        const amt = document.getElementById('transfer-amount');
        if (!amt || document.getElementById('pb4-tools')) { renderTemplatesRow(); return; }
        const box = document.createElement('div');
        box.id = 'pb4-tools';
        box.className = 'form-group pb4-tools';
        box.innerHTML = '<label class="form-label"><i class="fa-solid fa-calculator"></i> Calculadora (ej: 1500*3+200)</label>' +
            '<div class="pb4-calc"><input class="form-control" id="pb4-calc" inputmode="decimal" autocomplete="off" placeholder="Escribe una cuenta"><span id="pb4-calc-r" class="pbp-muted"></span><button type="button" class="btn btn-secondary" id="pb4-calc-use">Usar</button></div>' +
            '<div id="pb4-tpl-row" class="pb4-tpl-row"></div>';
        (amt.closest('.form-group') || amt).insertAdjacentElement('afterend', box);
        const inp = box.querySelector('#pb4-calc'), out = box.querySelector('#pb4-calc-r');
        inp.addEventListener('input', () => { const v = calc(inp.value); out.textContent = v == null ? '' : '= ' + ppc(v); });
        const use = () => { const v = calc(inp.value); if (v == null || v < 1) return toast('Revisa la cuenta', BAD); amt.value = String(v); amt.dispatchEvent(new Event('input', { bubbles: true })); inp.value = ''; out.textContent = ''; };
        box.querySelector('#pb4-calc-use').addEventListener('click', use);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); use(); } });
        renderTemplatesRow();
        renderPhraseBadges();
    }
    function renderTemplatesRow() {
        const row = document.getElementById('pb4-tpl-row');
        if (!row) return;
        const tpls = St.v.templates;
        row.innerHTML = '<span class="pbp-muted"><i class="fa-solid fa-bookmark"></i> Plantillas:</span> ' +
            tpls.map((t, i) => '<button type="button" class="pbx-pill pb4-tpl" data-i="' + i + '">' + H(t.name) + ' · ' + H(ppc(t.amount)) + '</button>').join(' ') +
            ' <button type="button" class="pbx-pill" id="pb4-tpl-save">+ Guardar esta</button>';
        row.querySelectorAll('.pb4-tpl').forEach((b) => b.addEventListener('click', () => useTemplate(tpls[int(b.dataset.i)])));
        row.querySelector('#pb4-tpl-save').addEventListener('click', saveCurrentTemplate);
    }
    async function useTemplate(t) {
        if (!t) return;
        if (window.PapuClub && typeof window.PapuClub.payByNick === 'function') await window.PapuClub.payByNick(t.to, t.amount);
        setTimeout(() => { const n = document.getElementById('transfer-note'); if (n && t.note) n.value = t.note; }, 400);
    }
    function saveCurrentTemplate() {
        const to = (typeof selectedTransferRecipient !== 'undefined' && selectedTransferRecipient) || document.getElementById('transfer-to')?.value || '';
        const amount = int(document.getElementById('transfer-amount')?.value);
        const note = (document.getElementById('transfer-note')?.value || '').trim();
        if (!NICK_RE.test(to) || amount < 1) return toast('Elige a quién y el monto primero', BAD);
        if (St.v.templates.length >= 12) return toast('Máximo 12 plantillas', BAD);
        const name = (window.prompt('Nombre de la plantilla', note || to) || '').trim().slice(0, 30);
        if (!name) return;
        St.set({ templates: [...St.v.templates, { name, to, amount, note }] });
        renderTemplatesRow();
        toast('Plantilla guardada ✅', OK);
    }
    function renderPhraseBadges() {
        const ph = St.v.phrase;
        ['page-transfer', 'page-dashboard'].forEach((pid) => {
            const page = document.getElementById(pid);
            if (!page) return;
            let b = page.querySelector('.pb4-phrase');
            if (!ph) { if (b) b.remove(); return; }
            if (!b) {
                b = document.createElement('div');
                b.className = 'pb4-phrase';
                (page.querySelector('.page-inner') || page).prepend(b);
            }
            b.innerHTML = '🔐 Tu frase anti estafa: <b>' + H(ph) + '</b> <span class="pbp-muted">Si una página de PapusBank no te la muestra, no es la de verdad.</span>';
        });
    }

    // ═══════════════ Inactividad ═══════════════
    let idleTimer = null, idleBound = false, lastAct = Date.now();
    function setupIdle() {
        if (!idleBound) {
            idleBound = true;
            ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { lastAct = Date.now(); }, { passive: true }));
        }
        clearInterval(idleTimer);
        const mins = St.v.idleMin;
        if (!mins) return;
        idleTimer = setInterval(() => {
            if (!me()) return;
            if (Date.now() - lastAct > mins * 60000) {
                clearInterval(idleTimer);
                toast('Cerré tu sesión por inactividad 🔒', BAD);
                if (typeof window.doLogout === 'function') window.doLogout();
            }
        }, 30000);
    }

    // ═══════════════ PÁGINA «PAPU MAX» ═══════════════
    const TABS = [
        ['envios', 'fa-paper-plane', 'Envíos'],
        ['ahorro', 'fa-piggy-bank', 'Ahorro'],
        ['social', 'fa-users', 'Social'],
        ['seguridad', 'fa-shield-halved', 'Seguridad']
    ];
    let currentTab = 'envios';
    function mountPage() {
        if (document.getElementById('page-pbw')) return;
        const after = document.getElementById('page-pbz') || document.getElementById('page-pbx') || document.getElementById('page-history');
        if (!after) return;
        const sec = document.createElement('section');
        sec.className = 'page';
        sec.id = 'page-pbw';
        sec.innerHTML = '<div class="page-inner"><h2 class="section-title"><i class="fa-solid fa-bolt"></i> Papu Max</h2>' +
            '<div class="pbx-tabs pbw-tabs" role="tablist">' + TABS.map(([id, ic, label]) =>
                '<button type="button" role="tab" class="pbx-tab" data-tab="' + id + '" aria-selected="false"><i class="fa-solid ' + ic + '"></i> ' + label + '</button>').join('') +
            '</div><div id="pbw-body" class="pbx-body"></div></div>';
        after.insertAdjacentElement('afterend', sec);
        sec.querySelector('.pbw-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) openTab(b.dataset.tab); });
        const navAfter = document.getElementById('nav-pbz') || document.getElementById('nav-pbx') || document.getElementById('nav-history');
        if (navAfter && !document.getElementById('nav-pbw')) {
            const a = document.createElement('a');
            a.href = '#';
            a.className = 'sidebar-link';
            a.id = 'nav-pbw';
            a.innerHTML = '<i class="fa-solid fa-bolt"></i><span>Papu Max</span><span class="pb4-badge" id="pb4-badge" hidden></span>';
            a.addEventListener('click', (e) => { e.preventDefault(); if (typeof showPage === 'function') showPage('pbw'); });
            navAfter.insertAdjacentElement('afterend', a);
        }
    }
    function openTab(id) {
        if (!TABS.some((t) => t[0] === id)) id = 'envios';
        currentTab = id;
        document.querySelectorAll('#page-pbw .pbx-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
        const old = document.getElementById('pbw-body');
        if (!old) return;
        const body = old.cloneNode(false);
        old.replaceWith(body);
        body.innerHTML = '<div class="pbx-loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando…</div>';
        Promise.resolve(RENDER[id](body)).catch((e) => { body.innerHTML = '<div class="pbx-empty">' + H(errMsg(e)) + '</div>'; });
    }
    /** Pinta cada bloque por separado: si una ruta falla, el resto sigue. */
    async function blocks(body, list) {
        body.innerHTML = list.map((b, i) => '<div id="pbw-b' + i + '"><div class="glass-card pbx-card pbx-loading"><i class="fa-solid fa-spinner fa-spin"></i> ' + H(b[0]) + '…</div></div>').join('');
        await Promise.all(list.map(async (b, i) => {
            const slot = body.querySelector('#pbw-b' + i);
            try { await b[1](slot); } catch (e) { slot.innerHTML = card(H(b[0]), '<div class="pbx-empty">' + H(errMsg(e)) + '</div>', b[2] || 'fa-circle'); }
        }));
    }

    // ═══════════════ PESTAÑA ENVÍOS ═══════════════
    function renderEnvios(body) {
        return blocks(body, [
            ['Sobre sorpresa y lluvia de PPC', renderEnvelopes, 'fa-envelope-open-text'],
            ['Regalo que se abre en una fecha', renderTimedGifts, 'fa-gift'],
            ['Enviar a varios', renderBulk, 'fa-people-arrows'],
            ['Plantillas', renderTemplates, 'fa-bookmark'],
            ['Link de propinas', renderTips, 'fa-hand-holding-dollar']
        ]);
    }
    async function renderEnvelopes(slot) {
        let mine = [];
        let err = '';
        try { mine = listOf(await fresh('/v4/envelopes'), 'envelopes'); } catch (e) { err = errMsg(e); }
        slot.innerHTML = card('Sobre sorpresa y lluvia de PPC',
            '<p class="pbp-muted">Apartas los PPC y compartes un link. Sobre: el primero que lo abre se lo lleva. Lluvia: se reparte al azar entre los primeros. Lo que nadie abra vuelve a ti.</p>' +
            '<div class="pbx-grid">' + field('Tipo', '<select class="form-control" id="pb4-env-k"><option value="single">🧧 Sobre (1 persona)</option><option value="rain">🌧️ Lluvia (varios)</option></select>') +
            field('Total', amountInput('pb4-env-t', 'PPC')) + '</div>' +
            '<div class="pbx-grid">' + field('Partes (lluvia)', '<input class="form-control" id="pb4-env-p" type="number" min="2" max="50" value="5" disabled>') +
            field('Dura', '<select class="form-control" id="pb4-env-h"><option value="1">1 hora</option><option value="24" selected>1 día</option><option value="72">3 días</option><option value="168">1 semana</option></select>') + '</div>' +
            field('Mensaje (opcional)', '<input class="form-control" id="pb4-env-n" maxlength="80" placeholder="¡Feliz navidad, papus! 🎄">') +
            '<div class="pbx-btns"><button type="button" class="btn btn-primary" id="pb4-env-go"><i class="fa-solid fa-envelope"></i> Crear</button><button type="button" class="btn btn-secondary" id="pb4-env-open">Abrir un sobre con código</button></div>' +
            (err ? '<div class="pbx-empty">' + H(err) + '</div>' : mine.length ? '<h4 class="pb4-sub">Tus sobres</h4>' + mine.slice(0, 10).map((e) => {
                const link = siteBase() + '?sobre=' + encodeURIComponent(e.code);
                const claims = listOf(e.claims, 'claims');
                return '<div class="pb4-row"><div><b>' + (e.kind === 'rain' ? '🌧️ Lluvia' : '🧧 Sobre') + ' · ' + H(ppc(e.total)) + '</b> <span class="pbp-muted">' + H(int(e.parts) - int(e.left_parts)) + '/' + H(e.parts) + ' abiertos · ' + (e.closed_at ? 'cerrado' : 'vence ' + H(fmtDate(e.expires_at, true))) + '</span>' +
                    (claims.length ? '<div class="pbp-muted">' + claims.map((c) => H(c.nick) + ' +' + H(int(c.amount))).join(' · ') + '</div>' : '') + '</div>' +
                    (e.closed_at ? '' : '<div class="pbx-btns"><button type="button" class="btn btn-secondary" data-copy="' + H(link) + '">🔗 Copiar link</button><button type="button" class="btn btn-secondary" data-close="' + H(e.code) + '">Cerrar y recuperar</button></div>') + '</div>';
            }).join('') : ''), 'fa-envelope-open-text');
        const kind = slot.querySelector('#pb4-env-k'), parts = slot.querySelector('#pb4-env-p');
        kind.addEventListener('change', () => { parts.disabled = kind.value !== 'rain'; });
        slot.querySelector('#pb4-env-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const total = int(slot.querySelector('#pb4-env-t').value);
            const k = kind.value, p = k === 'rain' ? int(parts.value) : 1;
            if (total < 1) return toast('Escribe el total', BAD);
            if (k === 'rain' && (p < 2 || p > 50 || total < p)) return toast('La lluvia va de 2 a 50 partes y al menos 1 PPC por parte', BAD);
            const ok = await confirmBox('🧧 Crear ' + (k === 'rain' ? 'lluvia' : 'sobre'), 'Se apartan <b>' + H(ppc(total)) + '</b> de tu saldo ahora. Lo que nadie abra vuelve a ti cuando venza.', 'Crear');
            if (!ok) return;
            try {
                const r = await api('POST', '/v4/envelopes', { kind: k, total, parts: p, note: slot.querySelector('#pb4-env-n').value.trim().slice(0, 80) || undefined, hours: int(slot.querySelector('#pb4-env-h').value) });
                const link = siteBase() + '?sobre=' + encodeURIComponent(r.code);
                refreshBalance();
                modal('¡Listo! Comparte el link', '<p>Quien lo abra con su cuenta recibe los PPC.</p><p class="pb4-link">' + H(link) + '</p><div class="pbx-btns"><button type="button" class="btn btn-primary" data-c>Copiar link</button></div>', (el) => {
                    el.querySelector('[data-c]').addEventListener('click', () => copy(link, 'Link copiado ✅'));
                });
                renderEnvelopes(slot);
            } catch (err) { toast(errMsg(err), BAD); }
        }));
        slot.querySelector('#pb4-env-open').addEventListener('click', () => {
            const raw = (window.prompt('Pega el link o el código del sobre') || '').trim();
            const code = codeFrom(raw, 'sobre');
            if (code) openEnvelope(code); else if (raw) toast('Ese código no sirve', BAD);
        });
        slot.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copy(b.dataset.copy, 'Link copiado ✅')));
        slot.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
            if (!(await confirmBox('Cerrar sobre', 'Lo que falte por abrir vuelve a tu saldo.', 'Cerrar'))) return;
            try { await api('DELETE', '/v4/envelopes/' + encodeURIComponent(b.dataset.close)); toast('Sobre cerrado, PPC devueltos ✅', OK); refreshBalance(); renderEnvelopes(slot); }
            catch (err) { toast(errMsg(err), BAD); }
        })));
    }
    function codeFrom(raw, param) {
        const s = String(raw || '').trim();
        if (CODE_RE.test(s)) return s;
        try { const v = new URL(s, location.href).searchParams.get(param); return v && CODE_RE.test(v) ? v : null; } catch (e) { return null; }
    }
    async function openEnvelope(code) {
        try {
            const e = await fresh('/v4/envelopes/' + encodeURIComponent(code));
            const mineEnv = lower(e.owner) === lower(me());
            const gone = e.closed || int(e.left_parts) <= 0;
            modal(e.kind === 'rain' ? '🌧️ Lluvia de PPC' : '🧧 Sobre sorpresa',
                '<p>De <b>' + H(e.owner) + '</b>' + (e.note ? ' · ' + H(e.note) : '') + '</p>' +
                '<p class="pbp-muted">' + (e.kind === 'rain' ? H(e.left_parts) + ' de ' + H(e.parts) + ' partes sin abrir · ' : '') + 'Vence ' + H(fmtDate(e.expires_at, true)) + '</p>' +
                (e.already_claimed ? '<p class="pbx-pill ok">Ya lo abriste: +' + H(ppc(e.my_amount)) + '</p>' : mineEnv ? '<p class="pbp-muted">Es tu sobre. Compártelo para que lo abran.</p>' : gone ? '<p class="pbx-pill">Ya no queda nada 😢</p>' :
                    '<button type="button" class="btn btn-primary" data-claim><i class="fa-solid fa-envelope-open"></i> Abrir</button>'), (el, close) => {
                el.querySelector('[data-claim]')?.addEventListener('click', (ev) => busy(ev.currentTarget, async () => {
                    try {
                        const r = await api('POST', '/v4/envelopes/' + encodeURIComponent(code) + '/claim');
                        close();
                        toast('🎉 ¡Te ganaste ' + ppc(r.amount) + '!', OK);
                        if (window.PBStudioPlus) window.PBStudioPlus.celebrate('recv', '🧧');
                        refreshBalance();
                    } catch (err) { toast(err && err.status === 410 ? 'Llegaste tarde: ya no queda nada 😢' : errMsg(err), BAD); }
                }));
            });
        } catch (e) { toast(e && e.status === 404 && !notReady(e) ? 'Ese sobre no existe' : errMsg(e), BAD); }
    }
    async function renderTimedGifts(slot) {
        let data = { sent: [], received: [] }, err = '';
        try { const d = await fresh('/v4/timed-gifts'); data = { sent: listOf(d && d.sent, 'sent'), received: listOf(d && d.received, 'received') }; } catch (e) { err = errMsg(e); }
        const tomorrow = ymd(Date.now() + 864e5);
        slot.innerHTML = card('Regalo que se abre en una fecha',
            '<p class="pbp-muted">Lo mandas hoy y le llega cerrado 🎁. No ve cuánto es hasta el día que elijas.</p>' +
            '<div class="pbx-grid">' + field('Para', nickInput('pb4-tg-to')) + field('Monto', amountInput('pb4-tg-a')) + '</div>' +
            '<div class="pbx-grid">' + field('Se abre el', '<input class="form-control" id="pb4-tg-d" type="date" min="' + tomorrow + '" value="' + tomorrow + '">') + field('Hora', '<input class="form-control" id="pb4-tg-h" type="time" value="08:00">') + '</div>' +
            field('Mensaje (se ve al abrirlo)', '<input class="form-control" id="pb4-tg-n" maxlength="120" placeholder="¡Feliz cumple! 🎂">') +
            '<button type="button" class="btn btn-primary" id="pb4-tg-go"><i class="fa-solid fa-gift"></i> Mandar regalo</button>' +
            (err ? '<div class="pbx-empty">' + H(err) + '</div>' :
                (data.received.length ? '<h4 class="pb4-sub">Te mandaron</h4>' + data.received.map((g) => '<div class="pb4-row"><span>🎁 De <b>' + H(g.from_nick) + '</b></span><span class="pbp-muted">' + (g.delivered_at ? 'Abierto: +' + H(ppc(g.amount)) : 'Se abre ' + H(fmtDate(g.open_at, true))) + '</span></div>').join('') : '') +
                (data.sent.length ? '<h4 class="pb4-sub">Mandaste</h4>' + data.sent.map((g) => '<div class="pb4-row"><span>🎁 A <b>' + H(g.to_nick) + '</b> · ' + H(ppc(g.amount)) + '</span><span class="pbp-muted">' + (g.canceled_at ? 'cancelado' : g.delivered_at ? 'entregado' : 'se abre ' + H(fmtDate(g.open_at, true)) + ' <button type="button" class="btn btn-secondary" data-cancel="' + H(g.id) + '">Cancelar</button>') + '</span></div>').join('') : '')), 'fa-gift');
        slot.querySelector('#pb4-tg-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const to = cleanNick(slot.querySelector('#pb4-tg-to').value), amount = int(slot.querySelector('#pb4-tg-a').value);
            const at = new Date(slot.querySelector('#pb4-tg-d').value + 'T' + (slot.querySelector('#pb4-tg-h').value || '08:00') + ':00-05:00');
            if (!NICK_RE.test(to) || lower(to) === lower(me())) return toast('Escribe el @nick de otra persona', BAD);
            if (amount < 1) return toast('Escribe el monto', BAD);
            if (isNaN(at) || at.getTime() < Date.now() + 10 * 60000) return toast('Elige una fecha futura', BAD);
            if (!(await confirmBox('🎁 Mandar regalo', 'Se descuentan <b>' + H(ppc(amount)) + '</b> hoy. <b>' + H(to) + '</b> los recibe el ' + H(fmtDate(at, true)) + '.', 'Mandar'))) return;
            try { await api('POST', '/v4/timed-gifts', { to, amount, note: slot.querySelector('#pb4-tg-n').value.trim().slice(0, 120) || undefined, open_at: at.toISOString() }); toast('Regalo enviado 🎁', OK); refreshBalance(); renderTimedGifts(slot); }
            catch (err2) { toast(errMsg(err2), BAD); }
        }));
        slot.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
            if (!(await confirmBox('Cancelar regalo', 'Los PPC vuelven a tu saldo.', 'Cancelar regalo'))) return;
            try { await api('DELETE', '/v4/timed-gifts/' + encodeURIComponent(b.dataset.cancel)); toast('Regalo cancelado, PPC devueltos', OK); refreshBalance(); renderTimedGifts(slot); }
            catch (err2) { toast(errMsg(err2), BAD); }
        })));
    }
    function renderBulk(slot) {
        slot.innerHTML = card('Enviar a varios',
            '<p class="pbp-muted">Una transferencia normal a cada uno (con su comisión, si tu rango la tiene). Si una falla, las demás siguen.</p>' +
            field('Personas (una por línea: @nick monto)', '<textarea class="form-control" id="pb4-bulk" rows="5" placeholder="@ana 500\n@beto 500\n@carla 1000"></textarea>') +
            field('Nota para todos (opcional)', '<input class="form-control" id="pb4-bulk-n" maxlength="80">') +
            '<button type="button" class="btn btn-primary" id="pb4-bulk-go"><i class="fa-solid fa-people-arrows"></i> Revisar y enviar</button><div id="pb4-bulk-r"></div>', 'fa-people-arrows');
        slot.querySelector('#pb4-bulk-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const lines = slot.querySelector('#pb4-bulk').value.split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 20);
            const list = [];
            for (const l of lines) {
                const m = /^@?([^\s,;:]+)[\s,;:]+([\d.]+)$/.exec(l);
                if (!m || !NICK_RE.test(m[1]) || int(String(m[2]).replace(/\./g, '')) < 1) return toast('Revisa esta línea: ' + l, BAD);
                if (lower(m[1]) === lower(me())) return toast('No puedes enviarte a ti mismo', BAD);
                list.push({ to: m[1], amount: int(String(m[2]).replace(/\./g, '')) });
            }
            if (!list.length) return toast('Escribe al menos una persona', BAD);
            const total = list.reduce((a, x) => a + x.amount, 0);
            const ok = await confirmBox('💸 Enviar a ' + list.length, list.map((x) => H(x.to) + ': <b>' + H(ppc(x.amount)) + '</b>').join('<br>') + '<br><br>Total: <b>' + H(ppc(total)) + '</b> (más comisión si tu rango la cobra)', 'Enviar a todos');
            if (!ok) return;
            const note = slot.querySelector('#pb4-bulk-n').value.trim();
            const res = [];
            bypassUndo++;
            try {
                for (const x of list) {
                    try { await api('POST', '/bank/transfer', { to: x.to, amount: x.amount, note: note || 'Envío de ' + me() }); res.push('✅ ' + H(x.to) + ' ' + H(ppc(x.amount))); }
                    catch (err) { res.push('❌ ' + H(x.to) + ': ' + H(errMsg(err))); if (err && err.canceled) break; }
                }
            } finally { bypassUndo--; }
            slot.querySelector('#pb4-bulk-r').innerHTML = '<div class="pb4-res">' + res.join('<br>') + '</div>';
            txCache.at = 0;
            refreshBalance();
        }));
    }
    function renderTemplates(slot) {
        const t = St.v.templates;
        slot.innerHTML = card('Plantillas',
            '<p class="pbp-muted">Guárdalas desde Enviar con «+ Guardar esta». Un toque y queda todo listo para confirmar.</p>' +
            (t.length ? t.map((x, i) => '<div class="pb4-row"><span><b>' + H(x.name) + '</b> · ' + H(alias(x.to)) + ' · ' + H(ppc(x.amount)) + (x.note ? ' <span class="pbp-muted">' + H(x.note) + '</span>' : '') + '</span><span class="pbx-btns"><button type="button" class="btn btn-primary" data-use="' + i + '">Usar</button><button type="button" class="btn btn-secondary" data-del="' + i + '">Borrar</button></span></div>').join('') : '<div class="pbx-empty">Todavía no tienes plantillas.</div>'), 'fa-bookmark');
        slot.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => useTemplate(t[int(b.dataset.use)])));
        slot.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { St.set({ templates: t.filter((_, i) => i !== int(b.dataset.del)) }); renderTemplates(slot); }));
    }
    function renderTips(slot) {
        const link = siteBase() + '?propina=' + encodeURIComponent(me() || '');
        slot.innerHTML = card('Link de propinas',
            '<p class="pbp-muted">Ponlo en tu estado o tu bio. Quien lo abra elige cuánto te manda (tú no pones monto).</p><p class="pb4-link">' + H(link) + '</p>' +
            '<div class="pbx-btns"><button type="button" class="btn btn-primary" id="pb4-tip-c">Copiar link</button>' + (navigator.share ? '<button type="button" class="btn btn-secondary" id="pb4-tip-s">Compartir</button>' : '') + '</div>', 'fa-hand-holding-dollar');
        slot.querySelector('#pb4-tip-c').addEventListener('click', () => copy(link, 'Link copiado ✅'));
        slot.querySelector('#pb4-tip-s')?.addEventListener('click', () => navigator.share({ title: 'Propinas', text: 'Mándame una propina en PapusBank 💸', url: link }).catch(() => {}));
    }

    // ═══════════════ PESTAÑA AHORRO ═══════════════
    function renderAhorro(body) {
        return blocks(body, [
            ['Retos de ahorro', renderChallenge, 'fa-flag-checkered'],
            ['Ahorro automático', renderAutoSave, 'fa-robot'],
            ['Metas con candado', renderLocks, 'fa-lock'],
            ['Tu plata este mes', renderInsights, 'fa-chart-pie'],
            ['Calendario de pagos', renderCalendar, 'fa-calendar-days']
        ]);
    }
    /** Cuánto toca depositar el día/semana n de un reto. */
    function challengeStep(kind, base, n) { return kind === '52w' ? base * n : base * n; }
    function challengeTotal(kind, base) { const N = kind === '52w' ? 52 : 30; return base * N * (N + 1) / 2; }
    function challengeIndex(ch, now) {
        const days = Math.floor((ymdTime(ymd(now || Date.now())) - ymdTime(ymd(ch.start))) / 864e5);
        return ch.kind === '52w' ? Math.min(52, Math.floor(days / 7) + 1) : Math.min(30, days + 1);
    }
    function ymdTime(s) { return new Date(s + 'T00:00:00Z').getTime(); }
    async function renderChallenge(slot) {
        const ch = St.v.challenge;
        if (!ch) {
            slot.innerHTML = card('Retos de ahorro',
                '<p class="pbp-muted">Ahorra un poquito más cada vez. El dinero va a una meta tuya (puedes sacarlo cuando quieras).</p>' +
                '<div class="pbx-grid">' + field('Reto', '<select class="form-control" id="pb4-ch-k"><option value="30d">30 días (día 1: base, día 2: 2×base…)</option><option value="52w">52 semanas (semana 1: base, semana 2: 2×base…)</option></select>') +
                field('Base', amountInput('pb4-ch-b', 'Ej: 100')) + '</div><p class="pbp-muted" id="pb4-ch-t"></p>' +
                '<button type="button" class="btn btn-primary" id="pb4-ch-go"><i class="fa-solid fa-flag-checkered"></i> Empezar reto</button>', 'fa-flag-checkered');
            const upd = () => { const b = int(slot.querySelector('#pb4-ch-b').value); slot.querySelector('#pb4-ch-t').textContent = b > 0 ? 'Al final tendrás ' + ppc(challengeTotal(slot.querySelector('#pb4-ch-k').value, b)) : ''; };
            slot.querySelector('#pb4-ch-b').addEventListener('input', upd);
            slot.querySelector('#pb4-ch-k').addEventListener('change', upd);
            slot.querySelector('#pb4-ch-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
                const kind = slot.querySelector('#pb4-ch-k').value, base = int(slot.querySelector('#pb4-ch-b').value);
                if (base < 1) return toast('Escribe la base', BAD);
                try {
                    const g = await api('POST', '/v4/goals', { name: kind === '52w' ? 'Reto 52 semanas' : 'Reto 30 días', emoji: '🏁', target: challengeTotal(kind, base) });
                    St.set({ challenge: { kind, base, start: Date.now(), goalId: g && g.id != null ? String(g.id) : null, done: [] } });
                    toast('¡Reto empezado! 🏁', OK);
                    renderChallenge(slot);
                } catch (err) { toast(errMsg(err), BAD); }
            }));
            return;
        }
        const N = ch.kind === '52w' ? 52 : 30;
        const n = challengeIndex(ch);
        const todayDone = ch.done.includes(n);
        const saved = ch.done.reduce((a, k) => a + challengeStep(ch.kind, ch.base, k), 0);
        const pct = Math.round(saved * 100 / challengeTotal(ch.kind, ch.base));
        slot.innerHTML = card('Retos de ahorro',
            '<p><b>' + (ch.kind === '52w' ? 'Reto 52 semanas' : 'Reto 30 días') + '</b> · ' + (ch.kind === '52w' ? 'semana ' : 'día ') + n + ' de ' + N + '</p>' +
            '<div class="pbx-bar pbz-bar"><span style="width:' + pct + '%"></span></div><p class="pbp-muted">' + H(ppc(saved)) + ' de ' + H(ppc(challengeTotal(ch.kind, ch.base))) + ' · ' + ch.done.length + ' depósitos</p>' +
            '<div class="pb4-dots">' + Array.from({ length: N }, (_, i) => '<span class="' + (ch.done.includes(i + 1) ? 'on' : i + 1 < n ? 'miss' : '') + '" title="' + (i + 1) + '"></span>').join('') + '</div>' +
            '<div class="pbx-btns">' + (todayDone ? '<span class="pbx-pill ok">✅ Hoy ya cumpliste</span>' : '<button type="button" class="btn btn-primary" id="pb4-ch-dep">Depositar el de hoy: ' + H(ppc(challengeStep(ch.kind, ch.base, n))) + '</button>') +
            '<button type="button" class="btn btn-secondary" id="pb4-ch-end">Terminar reto</button></div>', 'fa-flag-checkered');
        slot.querySelector('#pb4-ch-dep')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
            if (!ch.goalId) return toast('No encuentro la meta del reto', BAD);
            try {
                await api('POST', '/v4/goals/' + encodeURIComponent(ch.goalId) + '/deposit', { amount: challengeStep(ch.kind, ch.base, n) });
                St.set({ challenge: Object.assign({}, ch, { done: [...ch.done, n] }) });
                toast('¡Bien! Un paso más 🏁', OK);
                refreshBalance();
                renderChallenge(slot);
            } catch (err) { toast(errMsg(err), BAD); }
        }));
        slot.querySelector('#pb4-ch-end').addEventListener('click', async () => {
            if (!(await confirmBox('Terminar reto', 'Lo que ahorraste se queda en la meta «' + (ch.kind === '52w' ? 'Reto 52 semanas' : 'Reto 30 días') + '» (Papu Club → Metas).', 'Terminar'))) return;
            St.set({ challenge: null });
            renderChallenge(slot);
        });
    }
    async function renderAutoSave(slot) {
        let list = [], goals = [];
        list = listOf(await fresh('/v4/auto-save'), 'items');
        try { goals = listOf(await fresh('/v4/goals'), 'goals').filter((g) => !g.closed_at); } catch (e) { goals = []; }
        const EVERY = { day: 'cada día', week: 'cada semana', month: 'cada mes' };
        const tgt = (t) => t === 'vault' ? 'Bóveda' : (goals.find((g) => 'goal:' + g.id === t) || {}).name || 'Meta';
        slot.innerHTML = card('Ahorro automático',
            '<p class="pbp-muted">Mueve PPC de tu saldo a tu bóveda o a una meta, solo. Si no tienes saldo ese día, se salta.</p>' +
            '<div class="pbx-grid">' + field('Cuánto', amountInput('pb4-as-a')) + field('Cada', '<select class="form-control" id="pb4-as-e"><option value="day">Día</option><option value="week" selected>Semana</option><option value="month">Mes</option></select>') + '</div>' +
            field('A dónde', '<select class="form-control" id="pb4-as-t"><option value="vault">🏦 Mi bóveda</option>' + goals.map((g) => '<option value="goal:' + H(g.id) + '">' + H((g.emoji || '🎯') + ' ' + g.name) + '</option>').join('') + '</select>') +
            '<button type="button" class="btn btn-primary" id="pb4-as-go"><i class="fa-solid fa-robot"></i> Activar</button>' +
            (list.length ? '<h4 class="pb4-sub">Activos</h4>' + list.map((a) => '<div class="pb4-row"><span><b>' + H(ppc(a.amount)) + '</b> ' + H(EVERY[a.every] || a.every) + ' → ' + H(tgt(a.target)) +
                '<span class="pbp-muted"> · próxima: ' + H(fmtDate(a.next_run, true)) + (a.last_error ? ' · ⚠️ ' + H(a.last_error) : '') + (a.paused ? ' · en pausa' : '') + '</span></span>' +
                '<span class="pbx-btns"><button type="button" class="btn btn-secondary" data-p="' + H(a.id) + '" data-v="' + (a.paused ? '0' : '1') + '">' + (a.paused ? 'Seguir' : 'Pausar') + '</button><button type="button" class="btn btn-secondary" data-d="' + H(a.id) + '">Quitar</button></span></div>').join('') : ''), 'fa-robot');
        slot.querySelector('#pb4-as-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const amount = int(slot.querySelector('#pb4-as-a').value);
            if (amount < 1) return toast('Escribe cuánto', BAD);
            try { await api('POST', '/v4/auto-save', { amount, every: slot.querySelector('#pb4-as-e').value, target: slot.querySelector('#pb4-as-t').value }); toast('Ahorro automático activado 🤖', OK); renderAutoSave(slot); }
            catch (err) { toast(errMsg(err), BAD); }
        }));
        slot.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => busy(b, async () => { try { await api('PATCH', '/v4/auto-save/' + encodeURIComponent(b.dataset.p), { paused: b.dataset.v === '1' }); renderAutoSave(slot); } catch (err) { toast(errMsg(err), BAD); } })));
        slot.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => busy(b, async () => { try { await api('DELETE', '/v4/auto-save/' + encodeURIComponent(b.dataset.d)); renderAutoSave(slot); } catch (err) { toast(errMsg(err), BAD); } })));
    }
    async function renderLocks(slot) {
        const goals = listOf(await fresh('/v4/goals'), 'goals').filter((g) => !g.closed_at);
        const today = ymd(Date.now());
        slot.innerHTML = card('Metas con candado',
            '<p class="pbp-muted">Ponle candado a una meta y no podrás sacar la plata hasta la fecha. Ojo: el candado no se puede quitar ni adelantar, solo alargar.</p>' +
            (goals.length ? goals.map((g) => '<div class="pb4-row"><span>' + H(g.emoji || '🎯') + ' <b>' + H(g.name) + '</b> · ' + H(ppc(g.saved)) + (g.locked_until && g.locked_until >= today ? ' <span class="pbx-pill">🔒 hasta ' + H(fmtDate(g.locked_until + 'T12:00:00-05:00')) + '</span>' : '') + '</span>' +
                '<span class="pbx-btns"><input class="form-control pb4-date" type="date" min="' + H(g.locked_until && g.locked_until > today ? g.locked_until : ymd(Date.now() + 864e5)) + '" data-g="' + H(g.id) + '"><button type="button" class="btn btn-secondary" data-lock="' + H(g.id) + '">🔒 Poner</button></span></div>').join('')
                : '<div class="pbx-empty">No tienes metas. Créalas en Papu Club → Metas.</div>'), 'fa-lock');
        slot.querySelectorAll('[data-lock]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
            const d = slot.querySelector('input[data-g="' + b.dataset.lock + '"]').value;
            if (!d) return toast('Elige la fecha', BAD);
            if (!(await confirmBox('🔒 Poner candado', 'No podrás sacar la plata de esta meta hasta el <b>' + H(fmtDate(d + 'T12:00:00-05:00')) + '</b>. No se puede quitar después.', 'Poner candado'))) return;
            try { await api('PATCH', '/v4/goals/' + encodeURIComponent(b.dataset.lock), { locked_until: d }); toast('Candado puesto 🔒', OK); renderLocks(slot); }
            catch (err) { toast(errMsg(err), BAD); }
        })));
    }

    // ─────────────── análisis (todo en la web) ───────────────
    function insights(txs, nick, now) {
        const t = now || Date.now();
        const mNow = monthOf(t);
        const prevDate = new Date(t); prevDate.setUTCDate(1); prevDate.setUTCMonth(prevDate.getUTCMonth() - 1);
        const mPrev = monthOf(prevDate.getTime() + 15 * 864e5);
        const sum = (m, pred) => txs.filter((x) => monthOf(txTime(x)) === m && pred(x)).reduce((a, x) => a + txAmount(x), 0);
        const outNow = sum(mNow, (x) => isOut(x, nick)), inNow = sum(mNow, (x) => isIn(x, nick));
        const outPrev = sum(mPrev, (x) => isOut(x, nick)), inPrev = sum(mPrev, (x) => isIn(x, nick));
        // gastos hormiga: envíos pequeños (≤ 5 % del mayor del mes o ≤ 500) repetidos
        const mine = txs.filter((x) => monthOf(txTime(x)) === mNow && isOut(x, nick));
        const big = Math.max(1, ...mine.map(txAmount));
        const small = mine.filter((x) => txAmount(x) <= Math.max(500, big * 0.05));
        const antTotal = small.reduce((a, x) => a + txAmount(x), 0);
        // proyección: ritmo diario del mes
        const day = int(ymd(t).slice(8, 10));
        const dim = new Date(Date.UTC(int(mNow.slice(0, 4)), int(mNow.slice(5, 7)), 0)).getUTCDate();
        const net = inNow - outNow;
        const projNet = day ? Math.round(net / day * dim) : net;
        // pagos repetidos: mismo destino y monto parecido en 3+ meses distintos o 3+ veces cada ~semana
        const groups = {};
        txs.filter((x) => isOut(x, nick) && isPerson(txTo(x))).forEach((x) => {
            const k = lower(txTo(x)) + '|' + Math.round(txAmount(x) / 10) * 10;
            (groups[k] = groups[k] || []).push(x);
        });
        const repeated = Object.values(groups).filter((g) => g.length >= 3 && new Set(g.map((x) => monthOf(txTime(x)))).size >= 2)
            .map((g) => ({ to: txTo(g[0]), amount: txAmount(g[0]), times: g.length, last: txTime(g[0]) })).sort((a, b) => b.times - a.times).slice(0, 6);
        // puntaje 0-100
        let score = 50;
        if (inNow > 0) score += Math.max(-25, Math.min(25, Math.round((inNow - outNow) / Math.max(inNow, 1) * 25)));
        if (outPrev > 0) score += outNow <= outPrev ? 10 : -10;
        if (antTotal > 0 && outNow > 0) score -= Math.min(15, Math.round(antTotal / outNow * 15));
        if (mine.length === 0 && inNow > 0) score += 10;
        score = Math.max(0, Math.min(100, score));
        return { mNow, mPrev, outNow, inNow, outPrev, inPrev, antCount: small.length, antTotal, projNet, day, dim, repeated, score };
    }
    async function renderInsights(slot) {
        const nick = me();
        const txs = await allMyTx(1000);
        const s = insights(txs, nick);
        const diff = (a, b) => b ? (a >= b ? '▲ ' : '▼ ') + Math.abs(Math.round((a - b) * 100 / b)) + ' %' : '—';
        const label = s.score >= 75 ? '¡Excelente! 🟢' : s.score >= 50 ? 'Bien 🟡' : 'Cuidado 🔴';
        slot.innerHTML = card('Tu plata este mes',
            '<div class="pb4-score"><b>' + s.score + '</b><span>/100 · ' + label + '</span></div>' +
            '<div class="pbx-grid pb4-kpis">' +
            '<div><span class="pbp-muted">Gastaste</span><b>' + H(ppc(s.outNow)) + '</b><small>' + diff(s.outNow, s.outPrev) + ' vs mes pasado</small></div>' +
            '<div><span class="pbp-muted">Te entró</span><b>' + H(ppc(s.inNow)) + '</b><small>' + diff(s.inNow, s.inPrev) + ' vs mes pasado</small></div>' +
            '<div><span class="pbp-muted">A fin de mes</span><b>' + (s.projNet >= 0 ? '+' : '') + H(ppc(s.projNet)) + '</b><small>si sigues a este ritmo (día ' + s.day + ' de ' + s.dim + ')</small></div>' +
            '<div><span class="pbp-muted">Gastos hormiga 🐜</span><b>' + H(ppc(s.antTotal)) + '</b><small>' + s.antCount + ' envíos pequeños este mes</small></div></div>' +
            '<h4 class="pb4-sub">Pagos que se repiten</h4>' + (s.repeated.length ? s.repeated.map((r) => '<div class="pb4-row"><span>🔁 <b>' + H(alias(r.to)) + '</b> · ~' + H(ppc(r.amount)) + '</span><span class="pbp-muted">' + r.times + ' veces · último ' + H(fmtDate(r.last)) + '</span></div>').join('') : '<div class="pbx-empty">No veo pagos repetidos.</div>') +
            '<p class="pbp-muted">Cuenta con tus últimos ' + txs.length + ' movimientos.</p>', 'fa-chart-pie');
    }
    async function renderCalendar(slot) {
        const nick = me();
        const items = [];
        const add = (at, icon, text) => { const t = new Date(at).getTime(); if (!isNaN(t) && t > Date.now() - 864e5 && t < Date.now() + 62 * 864e5) items.push({ t, icon, text }); };
        const safe = async (path) => { try { return await fresh(path); } catch (e) { return null; } };
        const [sched, due, reqs, gifts, autos] = await Promise.all([safe('/v4/scheduled-transfers'), safe('/v4/due-soon'), safe('/v4/requests'), safe('/v4/timed-gifts'), safe('/v4/auto-save')]);
        listOf(sched, 'items').filter((s) => !s.paused && !s.canceled_at).forEach((s) => add(s.next_run || s.next_at || s.run_at, '📅', 'Pago programado a ' + alias(s.to_nick || s.to) + ': ' + ppc(s.amount)));
        listOf(due, 'items').forEach((d) => add(d.due_at, '⏳', (d.kind === 'loan' ? 'Vence tu préstamo: ' : 'Le debes a ' + alias(d.to_nick) + ': ') + ppc(d.amount)));
        listOf(reqs, 'requests').filter((r) => r.status === 'pending' && lower(r.to_nick || r.to) === lower(nick)).forEach((r) => add(r.created_at, '💸', alias(r.from_nick || r.from) + ' te pidió ' + ppc(r.amount)));
        listOf(gifts && gifts.received, 'received').filter((g) => !g.delivered_at).forEach((g) => add(g.open_at, '🎁', 'Se abre un regalo de ' + alias(g.from_nick)));
        listOf(gifts && gifts.sent, 'sent').filter((g) => !g.delivered_at && !g.canceled_at).forEach((g) => add(g.open_at, '🎁', 'Se abre tu regalo a ' + alias(g.to_nick) + ' (' + ppc(g.amount) + ')'));
        listOf(autos, 'items').filter((a) => !a.paused).forEach((a) => add(a.next_run, '🤖', 'Ahorro automático: ' + ppc(a.amount)));
        items.sort((a, b) => a.t - b.t);
        let lastDay = '';
        slot.innerHTML = card('Calendario de pagos',
            items.length ? items.slice(0, 40).map((x) => {
                const d = ymd(x.t);
                const head = d !== lastDay ? '<h4 class="pb4-sub">' + H(new Date(x.t).toLocaleDateString('es-CO', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })) + '</h4>' : '';
                lastDay = d;
                return head + '<div class="pb4-row"><span>' + x.icon + ' ' + H(x.text) + '</span><span class="pbp-muted">' + H(new Date(x.t).toLocaleTimeString('es-CO', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })) + '</span></div>';
            }).join('') : '<div class="pbx-empty">Nada en los próximos 2 meses. 😎</div>', 'fa-calendar-days');
    }

    // ═══════════════ PESTAÑA SOCIAL ═══════════════
    function renderSocial(body) {
        return blocks(body, [
            ['Misiones de hoy', renderMissions, 'fa-list-check'],
            ['Muro de actividad', renderFeed, 'fa-people-group'],
            ['Duelo de ahorro', renderDuels, 'fa-hand-fist'],
            ['Cuentas claras', renderBalances, 'fa-scale-balanced'],
            ['Tus récords', renderRecords, 'fa-trophy'],
            ['Banco en vivo', renderLive, 'fa-tower-broadcast'],
            ['Perfil público y apodos', renderProfileNick, 'fa-id-badge']
        ]);
    }
    async function renderMissions(slot) {
        const list = listOf(await fresh('/v4/missions'), 'missions');
        slot.innerHTML = card('Misiones de hoy',
            list.length ? list.map((m) => {
                const pct = Math.min(100, Math.round(int(m.progress) * 100 / Math.max(1, int(m.goal))));
                const can = int(m.progress) >= int(m.goal) && !m.claimed;
                return '<div class="pb4-row"><span class="pb4-grow"><b>' + H(m.title) + '</b> <span class="pbp-muted">' + H(int(m.progress)) + '/' + H(m.goal) + (int(m.reward) ? ' · premio ' + H(ppc(m.reward)) : '') + '</span><div class="pbx-bar pbz-bar"><span style="width:' + pct + '%"></span></div></span>' +
                    (m.claimed ? '<span class="pbx-pill ok">✅</span>' : '<button type="button" class="btn ' + (can ? 'btn-primary' : 'btn-secondary') + '" data-claim="' + H(m.id) + '" ' + (can ? '' : 'disabled') + '>Reclamar</button>') + '</div>';
            }).join('') : '<div class="pbx-empty">Hoy no hay misiones. Los admins las ponen en el panel.</div>', 'fa-list-check');
        slot.querySelectorAll('[data-claim]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
            try { const r = await api('POST', '/v4/missions/' + encodeURIComponent(b.dataset.claim) + '/claim'); toast('¡Misión cumplida! ' + (r && r.reward ? '+' + ppc(r.reward) : '✅'), OK); refreshBalance(); renderMissions(slot); }
            catch (err) { toast(errMsg(err), BAD); }
        })));
    }
    async function renderFeed(slot) {
        const d = await fresh('/v4/feed?limit=50');
        const on = !!(d && d.opted_in);
        const items = listOf(d && d.items, 'items');
        slot.innerHTML = card('Muro de actividad',
            '<label class="pbx-check"><input type="checkbox" id="pb4-feed-on"' + (on ? ' checked' : '') + '> Salir en el muro (nunca se ven montos ni notas)</label>' +
            (on ? (items.length ? items.map((x) => '<div class="pb4-row"><span>' + H(x.emoji || '💸') + ' <b>' + H(alias(x.from_nick)) + '</b> le envió a <b>' + H(alias(x.to_nick)) + '</b></span><span class="pbp-muted">' + H(fmtDate(x.created_at, true)) + '</span></div>').join('') : '<div class="pbx-empty">Nadie se ha movido en los últimos 3 días.</div>')
                : '<div class="pbx-empty">Actívalo para ver quién le envía a quién entre los que también lo activaron.</div>'), 'fa-people-group');
        slot.querySelector('#pb4-feed-on').addEventListener('change', (e) => busy(e.target, async () => {
            try { await api('PUT', '/v4/feed/optin', { opt_in: e.target.checked }); renderFeed(slot); } catch (err) { toast(errMsg(err), BAD); e.target.checked = !e.target.checked; }
        }));
    }
    async function renderDuels(slot) {
        const nick = me();
        const list = listOf(await fresh('/v4/duels'), 'duels');
        slot.innerHTML = card('Duelo de ahorro',
            '<p class="pbp-muted">Reta a alguien: gana quien meta más PPC a su bóveda o metas esta semana (hasta el lunes). Sin apuestas: es por honor 😤.</p>' +
            '<div class="pbx-grid">' + field('Retar a', nickInput('pb4-du-to')) + '<div class="form-group" style="align-self:end"><button type="button" class="btn btn-primary" id="pb4-du-go"><i class="fa-solid fa-hand-fist"></i> Retar</button></div></div>' +
            (list.length ? list.map((d) => {
                const iAmA = lower(d.a) === lower(nick);
                const rival = iAmA ? d.b : d.a;
                const mineV = iAmA ? d.a_saved : d.b_saved, theirs = iAmA ? d.b_saved : d.a_saved;
                const st = d.status === 'pending' ? (iAmA ? 'esperando que acepte' : '<button type="button" class="btn btn-primary" data-ans="' + H(d.id) + '" data-v="1">Aceptar</button> <button type="button" class="btn btn-secondary" data-ans="' + H(d.id) + '" data-v="0">No</button>')
                    : d.status === 'declined' ? 'no aceptó' : d.status === 'done' ? (d.winner ? (lower(d.winner) === lower(nick) ? '🏆 Ganaste' : 'Ganó ' + H(d.winner)) : 'Empate') : 'en curso';
                return '<div class="pb4-row"><span>⚔️ vs <b>' + H(alias(rival)) + '</b>' + (d.status !== 'pending' && d.status !== 'declined' ? ' · tú ' + H(ppc(mineV)) + ' · ' + H(rival) + ' ' + H(ppc(theirs)) : '') + '</span><span class="pbp-muted">' + st + '</span></div>';
            }).join('') : ''), 'fa-hand-fist');
        slot.querySelector('#pb4-du-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const to = cleanNick(slot.querySelector('#pb4-du-to').value);
            if (!NICK_RE.test(to) || lower(to) === lower(nick)) return toast('Escribe el @nick de otra persona', BAD);
            try { await api('POST', '/v4/duels', { to }); toast('Reto enviado ⚔️', OK); renderDuels(slot); } catch (err) { toast(errMsg(err), BAD); }
        }));
        slot.querySelectorAll('[data-ans]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
            try { await api('POST', '/v4/duels/' + encodeURIComponent(b.dataset.ans) + '/answer', { accept: b.dataset.v === '1' }); renderDuels(slot); } catch (err) { toast(errMsg(err), BAD); }
        })));
    }
    function contactBalances(txs, nick) {
        const map = {};
        txs.forEach((x) => {
            const out = isOut(x, nick), inc = isIn(x, nick);
            const other = out ? txTo(x) : inc ? txFrom(x) : null;
            if (!other || !isPerson(other)) return;
            const k = other;
            const r = map[k] = map[k] || { nick: k, sent: 0, got: 0, n: 0, last: 0 };
            if (out) r.sent += txAmount(x); else r.got += txAmount(x);
            r.n++; r.last = Math.max(r.last, txTime(x));
        });
        return Object.values(map).sort((a, b) => b.last - a.last);
    }
    async function renderBalances(slot) {
        const list = contactBalances(await allMyTx(1000), me());
        slot.innerHTML = card('Cuentas claras',
            '<p class="pbp-muted">Lo que le has mandado y lo que te ha mandado cada persona. El neto es la diferencia (no es una deuda oficial).</p>' +
            (list.length ? list.slice(0, 25).map((r) => {
                const net = r.got - r.sent;
                return '<div class="pb4-row"><span><b>' + H(alias(r.nick)) + '</b> <span class="pbp-muted">enviaste ' + H(ppc(r.sent)) + ' · te mandó ' + H(ppc(r.got)) + '</span></span><span class="' + (net >= 0 ? 'positive' : 'negative') + '">' + (net >= 0 ? '+' : '') + H(ppc(net)) + '</span></div>';
            }).join('') : '<div class="pbx-empty">Aún no tienes movimientos con nadie.</div>'), 'fa-scale-balanced');
    }
    function records(txs, nick) {
        const outs = txs.filter((x) => isOut(x, nick)), ins = txs.filter((x) => isIn(x, nick));
        const max = (l) => l.reduce((a, x) => (txAmount(x) > txAmount(a || {}) ? x : a), null);
        const byMonth = {};
        outs.forEach((x) => { const m = monthOf(txTime(x)); byMonth[m] = (byMonth[m] || 0) + txAmount(x); });
        const bestMonth = Object.entries(byMonth).sort((a, b) => b[1] - a[1])[0];
        const days = [...new Set(txs.map((x) => ymd(txTime(x))))].sort();
        let streak = 0, best = 0, prev = null;
        days.forEach((d) => { const t = ymdTime(d); streak = prev != null && t - prev === 864e5 ? streak + 1 : 1; best = Math.max(best, streak); prev = t; });
        const people = new Set(outs.map((x) => lower(txTo(x))).filter(Boolean));
        return { bigOut: max(outs), bigIn: max(ins), bestMonth, bestStreak: best, people: people.size, total: txs.length, first: txs.length ? txTime(txs[txs.length - 1]) : null };
    }
    async function renderRecords(slot) {
        const r = records(await allMyTx(1000), me());
        const row = (ic, t, v) => '<div class="pb4-row"><span>' + ic + ' ' + t + '</span><b>' + v + '</b></div>';
        slot.innerHTML = card('Tus récords',
            row('💸', 'Envío más grande', r.bigOut ? H(ppc(txAmount(r.bigOut))) + ' a ' + H(alias(txTo(r.bigOut))) : '—') +
            row('🤑', 'Lo más que te han mandado', r.bigIn ? H(ppc(txAmount(r.bigIn))) + ' de ' + H(alias(txFrom(r.bigIn))) : '—') +
            row('📅', 'Mes que más moviste', r.bestMonth ? H(r.bestMonth[0]) + ' · ' + H(ppc(r.bestMonth[1])) : '—') +
            row('🔥', 'Racha de días con movimientos', H(r.bestStreak) + ' días') +
            row('👥', 'Personas distintas a las que enviaste', H(r.people)) +
            row('📜', 'Movimientos contados', H(r.total) + (r.first ? ' desde ' + H(fmtDate(r.first)) : '')), 'fa-trophy');
    }
    async function renderLive(slot) {
        const d = await fresh('/v4/bank-live');
        const k = (t, v) => '<div><span class="pbp-muted">' + t + '</span><b>' + v + '</b></div>';
        slot.innerHTML = card('Banco en vivo',
            '<div class="pbx-grid pb4-kpis">' + k('PPC en el banco', H(ppc(d.ppc_total))) + k('Cuentas', H(int(d.accounts).toLocaleString('es'))) +
            k('Envíos hoy', H(int(d.transfers_today).toLocaleString('es'))) + k('PPC movidos hoy', H(ppc(d.ppc_moved_today))) +
            k('Activos hoy', H(int(d.active_today).toLocaleString('es'))) + k('Hora pico', d.top_hour != null ? H(d.top_hour) + ':00' : '—') + '</div>' +
            '<p class="pbp-muted">Datos de todo el clan, sin nombres · ' + H(fmtDate(d.updated_at || Date.now(), true)) + '</p>', 'fa-tower-broadcast');
    }
    async function renderProfileNick(slot) {
        const nick = me();
        let pub = null;
        try { pub = await fresh('/v4/public-profile/' + encodeURIComponent(nick)); } catch (e) { pub = null; }
        const link = siteBase() + '?perfil=' + encodeURIComponent(nick);
        const nn = Object.entries(St.v.nicknames);
        slot.innerHTML = card('Perfil público y apodos',
            '<label class="pbx-check"><input type="checkbox" id="pb4-pub"' + (pub ? ' checked' : '') + '> Tener perfil público (rango, nivel, insignias y desde cuándo; nunca tu saldo)</label>' +
            (pub ? '<p class="pb4-link">' + H(link) + '</p><div class="pbx-btns"><button type="button" class="btn btn-secondary" id="pb4-pub-c">Copiar link</button><button type="button" class="btn btn-secondary" id="pb4-pub-v">Ver cómo se ve</button></div>' : '') +
            '<h4 class="pb4-sub">Apodos (solo tú los ves)</h4>' +
            '<div class="pbx-grid">' + field('@nick', nickInput('pb4-nn-n')) + field('Apodo', '<input class="form-control" id="pb4-nn-a" maxlength="24" placeholder="Mi primo">') + '</div>' +
            '<button type="button" class="btn btn-primary" id="pb4-nn-go">Guardar apodo</button>' +
            (nn.length ? nn.map(([k, v]) => '<div class="pb4-row"><span><b>' + H(v) + '</b> = @' + H(k) + '</span><button type="button" class="btn btn-secondary" data-rm="' + H(k) + '">Quitar</button></div>').join('') : ''), 'fa-id-badge');
        slot.querySelector('#pb4-pub').addEventListener('change', (e) => busy(e.target, async () => {
            try { await api('PUT', '/v4/public-profile', { on: e.target.checked }); renderProfileNick(slot); } catch (err) { toast(errMsg(err), BAD); e.target.checked = !e.target.checked; }
        }));
        slot.querySelector('#pb4-pub-c')?.addEventListener('click', () => copy(link, 'Link copiado ✅'));
        slot.querySelector('#pb4-pub-v')?.addEventListener('click', () => showPublicProfile(nick));
        slot.querySelector('#pb4-nn-go').addEventListener('click', () => {
            const n = cleanNick(slot.querySelector('#pb4-nn-n').value), a = slot.querySelector('#pb4-nn-a').value.trim().slice(0, 24);
            if (!NICK_RE.test(n) || !a) return toast('Escribe el @nick y el apodo', BAD);
            St.set({ nicknames: Object.assign({}, St.v.nicknames, { [n]: a }) });
            renderProfileNick(slot);
        });
        slot.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { const x = Object.assign({}, St.v.nicknames); delete x[b.dataset.rm]; St.set({ nicknames: x }); renderProfileNick(slot); }));
    }
    async function showPublicProfile(nick) {
        try {
            const p = await fresh('/v4/public-profile/' + encodeURIComponent(nick));
            const av = p.avatar && /^(https:\/\/|assets\/)/.test(String(p.avatar)) ? '<img class="pb4-av" src="' + H(p.avatar) + '" alt="">' : '<div class="pb4-av">' + H(String(p.nick || nick).slice(0, 1).toUpperCase()) + '</div>';
            modal('Perfil de ' + (p.nick || nick), '<div class="pb4-profile">' + av + '<h3>' + H(p.nick || nick) + '</h3>' +
                '<p>' + (p.rank ? '🏅 ' + H(p.rank) + ' · ' : '') + (p.level != null ? 'Nivel ' + H(p.level) : '') + '</p>' +
                '<p class="pbp-muted">' + (p.member_since ? 'En PapusBank desde ' + H(fmtDate(p.member_since)) + ' · ' : '') + H(int(p.badges_count)) + ' insignias · ' + H(int(p.tx_count_30d)) + ' movimientos en 30 días</p>' +
                (lower(nick) !== lower(me()) ? '<div class="pbx-btns"><button type="button" class="btn btn-primary" data-tip>💸 Mandar propina</button></div>' : '') + '</div>', (el, close) => {
                el.querySelector('[data-tip]')?.addEventListener('click', () => { close(); tipTo(nick); });
            });
        } catch (e) { toast(e && e.status === 404 && !notReady(e) ? 'Este perfil no es público' : errMsg(e), BAD); }
    }
    async function tipTo(nick) {
        if (window.PapuClub && typeof window.PapuClub.payByNick === 'function') await window.PapuClub.payByNick(nick, 0);
        setTimeout(() => { const n = document.getElementById('transfer-note'); if (n && !n.value) n.value = 'Propina 💸'; }, 400);
    }

    // ═══════════════ PESTAÑA SEGURIDAD ═══════════════
    function renderSeguridad(body) {
        return blocks(body, [
            ['Congelar mi cuenta', renderFreeze, 'fa-snowflake'],
            ['Bandeja de avisos', renderInbox, 'fa-inbox'],
            ['Personas bloqueadas', renderBlocks, 'fa-user-slash'],
            ['Ajustes de seguridad', renderSecSettings, 'fa-sliders'],
            ['Registro de actividad', renderLog, 'fa-clock-rotate-left'],
            ['Tus datos', renderMyData, 'fa-file-arrow-down']
        ]);
    }
    async function renderFreeze(slot) {
        let sec = {};
        try { sec = (await fresh('/v4/security')) || {}; } catch (e) { sec = {}; }
        const frozen = !!sec.self_frozen_at;
        slot.innerHTML = card('Congelar mi cuenta',
            frozen ? '<p><span class="pbx-pill">🧊 Congelada desde ' + H(fmtDate(sec.self_frozen_at, true)) + '</span></p><p class="pbp-muted">No sale plata de tu cuenta (sí te puede llegar). Para descongelar escribe tu contraseña.</p>' +
                field('Contraseña', '<input class="form-control" id="pb4-uf-p" type="password" autocomplete="current-password">') + field('Código 2FA (si lo tienes)', '<input class="form-control" id="pb4-uf-c" inputmode="numeric" maxlength="8" autocomplete="one-time-code">') +
                '<button type="button" class="btn btn-primary" id="pb4-uf-go">Descongelar</button>'
                : '<p class="pbp-muted">¿Perdiste el celu o alguien sabe tu clave? Congela tu cuenta y no sale ni un PPC hasta que tú la descongeles con tu contraseña.</p><button type="button" class="btn btn-danger" id="pb4-fr-go"><i class="fa-solid fa-snowflake"></i> Congelar ahora</button>', 'fa-snowflake');
        slot.querySelector('#pb4-fr-go')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
            if (!(await confirmBox('🧊 Congelar cuenta', 'No podrás enviar, pedir ni sacar plata hasta que la descongeles con tu contraseña.', 'Congelar'))) return;
            try { await api('POST', '/v4/self-freeze'); toast('Cuenta congelada 🧊', OK); refreshBalance(); renderFreeze(slot); } catch (err) { toast(errMsg(err), BAD); }
        }));
        slot.querySelector('#pb4-uf-go')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const password = slot.querySelector('#pb4-uf-p').value, code = slot.querySelector('#pb4-uf-c').value.trim();
            if (!password) return toast('Escribe tu contraseña', BAD);
            try { await api('POST', '/v4/self-unfreeze', code ? { password, code } : { password }); toast('Cuenta descongelada ✅', OK); refreshBalance(); renderFreeze(slot); }
            catch (err) { toast(errMsg(err), BAD); }
            finally { const p = slot.querySelector('#pb4-uf-p'); if (p) p.value = ''; }
        }));
    }
    const NOTIF_KIND = (n) => {
        const t = lower(n.title || '') + ' ' + lower(n.message || n.body || n.text || '');
        if (/pr[eé]stamo|vence|debes/.test(t)) return 'loans';
        if (/pide|pidi|cobro|dividir|solicitud/.test(t)) return 'requests';
        if (/recib|\+\d|te mand|regalo|sobre/.test(t)) return 'ppc';
        return 'social';
    };
    async function renderInbox(slot) {
        const list = listOf(await fresh('/v4/notifications/mine'), 'notifications');
        const read = new Set(St.v.readNotif);
        const shown = list.filter((n) => St.v.alerts[NOTIF_KIND(n)] !== false).slice(0, 60);
        slot.innerHTML = card('Bandeja de avisos',
            (shown.length ? '<div class="pbx-btns"><button type="button" class="btn btn-secondary" id="pb4-in-all">Marcar todo como leído</button></div>' + shown.map((n) => {
                const id = String(n.id ?? n._id ?? (n.created_at || '') + (n.title || ''));
                return '<div class="pb4-row' + (read.has(id) ? '' : ' pb4-unread') + '"><span><b>' + H(n.title || 'Aviso') + '</b><br><span class="pbp-muted">' + H(n.message || n.body || n.text || '') + '</span></span><span class="pbp-muted">' + H(fmtDate(n.created_at || n.timestamp, true)) + '</span></div>';
            }).join('') : '<div class="pbx-empty">No tienes avisos.</div>'), 'fa-inbox');
        slot.querySelector('#pb4-in-all')?.addEventListener('click', () => {
            St.set({ readNotif: [...new Set([...St.v.readNotif, ...shown.map((n) => String(n.id ?? n._id ?? (n.created_at || '') + (n.title || '')))])] });
            renderInbox(slot);
            updateBadge();
        });
    }
    async function updateBadge() {
        const b = document.getElementById('pb4-badge');
        if (!b || !me()) return;
        try {
            const list = listOf(await api('GET', '/v4/notifications/mine'), 'notifications');
            const read = new Set(St.v.readNotif);
            const n = list.filter((x) => St.v.alerts[NOTIF_KIND(x)] !== false && !read.has(String(x.id ?? x._id ?? (x.created_at || '') + (x.title || '')))).length;
            b.hidden = !n;
            b.textContent = n > 99 ? '99+' : String(n);
        } catch (e) { b.hidden = true; }
    }
    async function renderBlocks(slot) {
        const list = listOf(await fresh('/v4/blocks'), 'blocks').map((x) => (typeof x === 'string' ? x : x.blocked || x.nick)).filter(Boolean);
        slot.innerHTML = card('Personas bloqueadas',
            '<p class="pbp-muted">Un bloqueado no puede enviarte PPC, pedirte, meterte en un dividir ni retarte.</p>' +
            '<div class="pbx-grid">' + field('Bloquear a', nickInput('pb4-bl-n')) + '<div class="form-group" style="align-self:end"><button type="button" class="btn btn-danger" id="pb4-bl-go">Bloquear</button></div></div>' +
            (list.length ? list.map((n) => '<div class="pb4-row"><span>🚫 ' + H(alias(n)) + '</span><button type="button" class="btn btn-secondary" data-ub="' + H(n) + '">Desbloquear</button></div>').join('') : '<div class="pbx-empty">No has bloqueado a nadie.</div>'), 'fa-user-slash');
        slot.querySelector('#pb4-bl-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const n = cleanNick(slot.querySelector('#pb4-bl-n').value);
            if (!NICK_RE.test(n) || lower(n) === lower(me())) return toast('Escribe el @nick de otra persona', BAD);
            if (!(await confirmBox('Bloquear a ' + n, 'No podrá enviarte, pedirte ni retarte. Lo puedes deshacer cuando quieras.', 'Bloquear'))) return;
            try { await api('POST', '/v4/blocks', { nick: n }); toast(n + ' bloqueado', OK); renderBlocks(slot); } catch (err) { toast(errMsg(err), BAD); }
        }));
        slot.querySelectorAll('[data-ub]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
            try { await api('DELETE', '/v4/blocks/' + encodeURIComponent(b.dataset.ub)); renderBlocks(slot); } catch (err) { toast(errMsg(err), BAD); }
        })));
    }
    function renderSecSettings(slot) {
        const v = St.v;
        const sw = (id, on, label, sub) => '<label class="pbx-check pb4-sw"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '> <span><b>' + label + '</b><br><span class="pbp-muted">' + sub + '</span></span></label>';
        slot.innerHTML = card('Ajustes de seguridad',
            field('Frase anti estafa (la ves arriba en Enviar y en el inicio)', '<input class="form-control" id="pb4-ph" maxlength="60" placeholder="Ej: el gato morado baila" value="' + H(v.phrase) + '">') +
            '<button type="button" class="btn btn-secondary" id="pb4-ph-go">Guardar frase</button>' +
            sw('pb4-undo', v.undo, 'Deshacer envío en 10 segundos', 'Después de confirmar tienes 10 s para arrepentirte. No cierres la app en esos segundos.') +
            sw('pb4-first', v.firstWarn, 'Avisarme al enviar a alguien nuevo', 'Te pregunta otra vez si es la primera vez que le envías.') +
            field('Cerrar sesión sola si no uso la app', '<select class="form-control" id="pb4-idle">' + [[0, 'Nunca'], [5, '5 minutos'], [15, '15 minutos'], [30, '30 minutos'], [60, '1 hora']].map(([k, l]) => '<option value="' + k + '"' + (v.idleMin === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>') +
            '<h4 class="pb4-sub">¿Qué te avisa?</h4>' +
            sw('pb4-al-ppc', v.alerts.ppc, 'Plata que te llega', 'Avisos de PPC recibidos, regalos y sobres') +
            sw('pb4-al-loans', v.alerts.loans, 'Préstamos y deudas', 'Vencimientos') +
            sw('pb4-al-requests', v.alerts.requests, 'Cobros y pedidos', 'Cuando te piden PPC o te meten en un dividir') +
            sw('pb4-al-social', v.alerts.social, 'Lo demás', 'Gracias, duelos, misiones y avisos del clan'), 'fa-sliders');
        slot.querySelector('#pb4-ph-go').addEventListener('click', () => { St.set({ phrase: slot.querySelector('#pb4-ph').value.trim().slice(0, 60) }); toast('Frase guardada 🔐', OK); });
        slot.querySelector('#pb4-undo').addEventListener('change', (e) => St.set({ undo: e.target.checked }));
        slot.querySelector('#pb4-first').addEventListener('change', (e) => St.set({ firstWarn: e.target.checked }));
        slot.querySelector('#pb4-idle').addEventListener('change', (e) => St.set({ idleMin: int(e.target.value) }));
        ['ppc', 'loans', 'requests', 'social'].forEach((k) => slot.querySelector('#pb4-al-' + k).addEventListener('change', (e) => { St.set({ alerts: Object.assign({}, St.v.alerts, { [k]: e.target.checked }) }); updateBadge(); }));
    }
    async function renderLog(slot) {
        const list = listOf(await fresh('/v4/activity-log?limit=100'), 'items');
        slot.innerHTML = card('Registro de actividad',
            list.length ? list.slice(0, 60).map((x) => '<div class="pb4-row"><span><b>' + H(x.kind) + '</b> ' + H(x.detail || '') + '</span><span class="pbp-muted">' + H(fmtDate(x.created_at, true)) + '</span></div>').join('') : '<div class="pbx-empty">Todavía no hay nada registrado.</div>', 'fa-clock-rotate-left');
    }
    function renderMyData(slot) {
        slot.innerHTML = card('Tus datos',
            '<p class="pbp-muted">Descarga un archivo con tu cuenta, movimientos, metas, avisos y ajustes. No trae tu contraseña ni datos de otras personas.</p>' +
            '<button type="button" class="btn btn-primary" id="pb4-md-go"><i class="fa-solid fa-file-arrow-down"></i> Descargar mis datos</button>', 'fa-file-arrow-down');
        slot.querySelector('#pb4-md-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            try {
                const d = await fresh('/v4/my-data');
                download('papusbank-mis-datos-' + ymd(Date.now()) + '.json', new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }));
                toast('Descargado ✅', OK);
            } catch (err) { toast(errMsg(err), BAD); }
        }));
    }

    // ═══════════════ Panel admin: misiones diarias (S11) ═══════════════
    const MISSION_KINDS = { send_count: 'Envíos a otras personas', send_people: 'Personas distintas a las que envió', save_amount: 'PPC metidos a bóveda o metas', login: 'Entrar hoy', thanks: 'Gracias dadas' };
    function mountAdminMissions() {
        const dash = document.getElementById('god-mode-dashboard');
        if (!dash || dash.querySelector('[data-sec="missions"].adm-nav-item')) return;
        const lastNav = dash.querySelector('.adm-nav-item[data-sec="moderation"]');
        const lastSec = dash.querySelector('.adm-section[data-sec="moderation"]');
        if (!lastNav || !lastSec) return;
        if (typeof ADM_SECTIONS === 'object' && ADM_SECTIONS) ADM_SECTIONS.missions = 'Misiones diarias';
        const b = document.createElement('button');
        b.className = 'adm-nav-item';
        b.dataset.sec = 'missions';
        b.innerHTML = '<i class="fa-solid fa-list-check"></i><span>Misiones</span>';
        b.addEventListener('click', () => { if (typeof admShowSection === 'function') admShowSection('missions'); });
        lastNav.insertAdjacentElement('afterend', b);
        const sec = document.createElement('section');
        sec.className = 'adm-section';
        sec.dataset.sec = 'missions';
        sec.innerHTML = '<div id="pb4-adm-missions"></div>';
        lastSec.insertAdjacentElement('afterend', sec);
    }
    async function renderAdminMissions() {
        const box = document.getElementById('pb4-adm-missions');
        if (!box) return;
        box.innerHTML = '<div class="pbx-loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando…</div>';
        let list = [];
        try { list = listOf(await fresh('/v4/admin/missions'), 'missions'); }
        catch (e) { box.innerHTML = '<div class="pbx-empty">' + H(errMsg(e)) + '</div>'; return; }
        box.innerHTML = card('Nueva misión',
            '<p class="pbp-muted">Máximo 6 activas. El premio sale del banco (máx. 100.000 PPC) y cuenta en el tope diario de recompensas.</p>' +
            '<div class="pbx-grid">' + field('Título', '<input class="form-control" id="pb4-am-t" maxlength="60" placeholder="Envía PPC a 3 personas">') +
            field('Qué cuenta', '<select class="form-control" id="pb4-am-k">' + Object.entries(MISSION_KINDS).map(([k, l]) => '<option value="' + k + '">' + l + '</option>').join('') + '</select>') + '</div>' +
            '<div class="pbx-grid">' + field('Meta', '<input class="form-control" id="pb4-am-g" type="number" min="1" value="3">') + field('Premio (PPC)', '<input class="form-control" id="pb4-am-r" type="number" min="0" max="100000" value="500">') + '</div>' +
            '<button type="button" class="btn btn-primary" id="pb4-am-go">Crear misión</button>', 'fa-plus') +
            card('Misiones', list.length ? list.map((m) => '<div class="pb4-row"><span><b>' + H(m.title) + '</b> <span class="pbp-muted">' + H(MISSION_KINDS[m.kind] || m.kind) + ' ≥ ' + H(m.goal) + ' · ' + H(ppc(m.reward)) + (m.active ? '' : ' · apagada') + '</span></span>' +
                '<span class="pbx-btns"><button type="button" class="btn btn-secondary" data-tg="' + H(m.id) + '" data-v="' + (m.active ? '0' : '1') + '">' + (m.active ? 'Apagar' : 'Encender') + '</button><button type="button" class="btn btn-secondary" data-del="' + H(m.id) + '">Borrar</button></span></div>').join('') : '<div class="pbx-empty">No hay misiones.</div>', 'fa-list-check');
        box.querySelector('#pb4-am-go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
            const title = box.querySelector('#pb4-am-t').value.trim(), goal = int(box.querySelector('#pb4-am-g').value), reward = int(box.querySelector('#pb4-am-r').value);
            if (!title || goal < 1 || reward < 0 || reward > 100000) return toast('Revisa título, meta y premio', BAD);
            try { await api('POST', '/v4/admin/missions', { title, kind: box.querySelector('#pb4-am-k').value, goal, reward }); renderAdminMissions(); } catch (err) { toast(errMsg(err), BAD); }
        }));
        box.querySelectorAll('[data-tg]').forEach((b) => b.addEventListener('click', () => busy(b, async () => { try { await api('PATCH', '/v4/admin/missions/' + encodeURIComponent(b.dataset.tg), { active: b.dataset.v === '1' }); renderAdminMissions(); } catch (err) { toast(errMsg(err), BAD); } })));
        box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => busy(b, async () => { if (!(await confirmBox('Borrar misión', 'Ya nadie podrá reclamarla.', 'Borrar'))) return; try { await api('DELETE', '/v4/admin/missions/' + encodeURIComponent(b.dataset.del)); renderAdminMissions(); } catch (err) { toast(errMsg(err), BAD); } })));
    }

    const RENDER = { envios: renderEnvios, ahorro: renderAhorro, social: renderSocial, seguridad: renderSeguridad };

    // ═══════════════ Links que llegan (?sobre, ?propina, ?perfil) ═══════════════
    const pendingLink = (function capture() {
        try {
            const p = new URLSearchParams(location.search);
            const out = {};
            ['sobre', 'propina', 'perfil'].forEach((k) => { if (p.has(k)) { out[k] = String(p.get(k) || ''); p.delete(k); } });
            if (Object.keys(out).length) {
                const q = p.toString();
                history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
                local.set('pb4_pending_link', out);
            }
            return local.get('pb4_pending_link', null);
        } catch (e) { return null; }
    })();
    function handlePendingLink() {
        const l = pendingLink || local.get('pb4_pending_link', null);
        if (!l) return;
        local.set('pb4_pending_link', null);
        if (l.sobre && CODE_RE.test(l.sobre)) setTimeout(() => openEnvelope(l.sobre), 800);
        else if (l.propina && NICK_RE.test(l.propina) && lower(l.propina) !== lower(me())) setTimeout(() => tipTo(l.propina), 800);
        else if (l.perfil && NICK_RE.test(l.perfil)) setTimeout(() => showPublicProfile(l.perfil), 800);
    }

    // ═══════════════ ARRANQUE ═══════════════
    function wrapGlobal(name, after) {
        const orig = window[name];
        if (typeof orig !== 'function' || orig.__pb4) return;
        const wrapped = function () {
            const out = orig.apply(this, arguments);
            const args = arguments;
            try {
                if (out && typeof out.then === 'function') out.then(() => after.apply(null, args), () => {});
                else after.apply(null, args);
            } catch (e) { console.warn('[PapuMax]', name, e); }
            return out;
        };
        wrapped.__pb4 = true;
        window[name] = wrapped;
    }
    function onPage(id) {
        if (!me()) return;
        mountPage();
        if (id === 'pbw') {
            document.getElementById('page-pbw')?.classList.add('active');
            const t = document.getElementById('page-header-title');
            if (t) t.innerHTML = '<i class="fa-solid fa-bolt"></i> Papu Max';
            document.getElementById('nav-pbw')?.classList.add('active');
            openTab(currentTab);
        }
        if (id === 'transfer') decorateTransferPage();
        if (id === 'dashboard' || id === 'transfer') renderPhraseBadges();
    }
    function install() {
        wrapGlobal('showPage', onPage);
        wrapGlobal('admShowSection', (sec) => { if (sec === 'missions') renderAdminMissions(); });
        wrapGlobal('loadAdmin', () => mountAdminMissions());
        setTimeout(mountAdminMissions, 1500);
        wrapGlobal('renderHistoryTx', (c, txs) => { decorateHistory(c, txs); });
        const t = setInterval(() => {
            if (!me()) return;
            clearInterval(t);
            mountPage();
            installSendGuard();
            St.load().then(() => { decorateTransferPage(); updateBadge(); });
            handlePendingLink();
            setInterval(() => { if (!document.hidden) updateBadge(); }, 120000);
        }, 700);
    }

    window.PapuMax = {
        calc, insights, contactBalances, records, challengeTotal, challengeStep, cleanState, codeFrom, openTab,
        alertOff: (kind) => St.v.alerts[kind] === false
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
    else install();
})();
