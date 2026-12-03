/* PapusBank · Cumpleaños v4 (js/v4/cumple-v4.js)
   Fecha, bono y felicitaciones van por el servidor (/api/v3/birthdays). Reemplaza loadBirthdaysPage, checkBirthdayBonus,
   assignBirthday y deleteBirthday. */
(function () {
    'use strict';
    const { E, esc, f } = V4;
    const API = '/v3/birthdays';
    const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    const S = { st: null, users: {}, timer: null, editing: false };
    const isAdmin = () => { try { return typeof checkAdminPermission === 'function' && checkAdminPermission(); } catch (e) { return false; } };
    const get = (p) => (typeof _apiFetchRaw === 'function' ? _apiFetchRaw('GET', p) : apiFetch('GET', p));
    const av = (n, s) => V4.avatar(n, V4.avUrl(S.users[n]), s);
    // ms hasta las 00:00 (hora de Colombia) del próximo cumple
    function untilMs(nextDate) { const [y, m, d] = nextDate.split('-').map(Number); return Date.UTC(y, m - 1, d, 5) - Date.now(); }
    function clock(ms) { ms = Math.max(0, ms); const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60, s = Math.floor(ms / 1e3) % 60; return [d, h, m, s]; }
    function digits(ms) { const [d, h, m, s] = clock(ms); return [[d, 'días'], [h, 'horas'], [m, 'min'], [s, 'seg']].map(([v, l]) => '<div class="cb-dg"><b>' + String(v).padStart(2, '0') + '</b><small>' + l + '</small></div>').join(''); }

    function heroMine(st) {
        const me = st.mine;
        if (!me) return '<div class="cb-hero v4-in"><div class="cb-cake" aria-hidden="true">🎂</div><div class="cb-hero-t"><div class="v4-kicker"><i class="fa-solid fa-cake-candles"></i> Cumpleaños del clan</div>' +
            '<h2>¿Cuándo es tu <span>cumple</span>?</h2><p>Guárdala y ese día cobras <b>' + f(st.bonus) + ' PPC</b>, el clan te ve en la lista y te pueden felicitar.</p>' + dateForm(null) + '</div></div>';
        if (me.isToday) {
            const wishes = (st.list.find((x) => x.nick === currentUser.nick) || { wishes: [] }).wishes;
            return '<div class="cb-hero cb-party v4-in"><div class="cb-balloons" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div><div class="cb-hero-t"><div class="v4-kicker"><i class="fa-solid fa-champagne-glasses"></i> Hoy es tu día</div>' +
                '<h2>¡Feliz cumpleaños, <span>' + esc(currentUser.nick) + '</span>!</h2>' +
                (me.canClaim ? '<button class="v4-btn cb-claim" id="cb-claim"><i class="fa-solid fa-gift"></i> Cobrar mi bono de ' + f(st.bonus) + ' PPC</button>'
                    : me.claimedThisYear ? '<div class="cb-done"><i class="fa-solid fa-circle-check"></i> Bono de este año cobrado</div>'
                        : '<div class="v4-warn"><i class="fa-solid fa-hourglass-half"></i> El bono se activa 30 días después de guardar la fecha' + (me.eligibleAt ? ' (' + new Date(me.eligibleAt).toLocaleDateString('es') + ')' : '') + '</div>') +
                '<div class="cb-wall">' + (wishes.length ? wishes.map((w) => '<div class="cb-note">' + av(w.from, 28) + '<div><b>' + esc(w.from) + '</b><p>' + esc(w.msg) + '</p></div></div>').join('') : '<small class="v4-muted">Aquí aparecerán las felicitaciones del clan</small>') + '</div></div></div>';
        }
        const ms = untilMs(me.nextDate);
        return '<div class="cb-hero v4-in"><div class="cb-date"><small>' + MES[me.month - 1] + '</small><b>' + me.day + '</b></div><div class="cb-hero-t"><div class="v4-kicker"><i class="fa-solid fa-cake-candles"></i> Tu cumpleaños</div>' +
            '<h2>Faltan <span>' + me.daysUntil + '</span> ' + (me.daysUntil === 1 ? 'día' : 'días') + '</h2><div class="cb-clock" id="cb-clock" data-next="' + me.nextDate + '">' + digits(ms) + '</div>' +
            '<p class="v4-muted">Ese día cobras <b>' + f(st.bonus) + ' PPC</b>. ' + (me.claimedThisYear ? 'Este año ya lo cobraste.' : '') + '</p>' +
            (S.editing ? dateForm(me) : '<button class="v4-btn-sm ghost" id="cb-edit"><i class="fa-solid fa-pen"></i> Cambiar fecha</button>') + '</div></div>';
    }
    function dateForm(me) {
        const [y, m, d] = me ? me.date.split('-').map(Number) : [2008, 1, 1];
        const now = new Date().getFullYear();
        const opt = (a, b, v, lab) => { let o = ''; for (let i = a; i <= b; i++) o += '<option value="' + i + '"' + (i === v ? ' selected' : '') + '>' + (lab ? lab(i) : i) + '</option>'; return o; };
        return '<div class="cb-form"><select id="cb-d">' + opt(1, 31, d) + '</select><select id="cb-m">' + opt(1, 12, m, (i) => MES[i - 1]) + '</select><select id="cb-y">' + (function () { let o = ''; for (let i = now; i >= 1950; i--) o += '<option' + (i === y ? ' selected' : '') + '>' + i + '</option>'; return o; })() + '</select>' +
            '<button class="v4-btn-sm" id="cb-save"><i class="fa-solid fa-floppy-disk"></i> Guardar</button></div><small class="v4-muted cb-fine">El año no se muestra a nadie. Puedes cambiarla una vez cada 30 días; tras un cambio el bono espera 30 días.</small>';
    }
    function today(st) {
        const list = st.list.filter((x) => x.isToday || x.wasYesterday);
        if (!list.length) return '';
        return '<div class="v4-card cb-today v4-in" style="animation-delay:.06s"><h3><span class="v4-n">🎉</span> Están de cumple</h3><div class="cb-today-grid">' + list.map((x) => {
            const mine = x.nick === currentUser.nick;
            return '<div class="cb-t">' + av(x.nick, 56) + '<b>' + esc(x.nick) + '</b><small>' + (x.isToday ? 'Hoy · ' + x.day + ' de ' + MES[x.month - 1] : 'Fue ayer') + ' · ' + x.wishes.length + ' 💌</small>' +
                (mine ? '' : (x.wished ? '<span class="cb-ok"><i class="fa-solid fa-check"></i> Ya la felicitaste</span>' : '<div class="cb-wish"><input maxlength="140" placeholder="Escribe tu felicitación…" data-wto="' + esc(x.nick) + '"><button class="v4-btn-sm" data-wsend="' + esc(x.nick) + '"><i class="fa-solid fa-paper-plane"></i></button></div>') +
                    '<button class="v4-btn-sm ghost" data-gift="' + esc(x.nick) + '"><i class="fa-solid fa-gift"></i> Regalar</button>') + '</div>';
        }).join('') + '</div></div>';
    }
    function calendar(st) {
        const now = new Date(Date.now() - 5 * 36e5), cm = now.getUTCMonth() + 1;
        const by = {}; st.list.forEach((x) => { (by[x.month] = by[x.month] || []).push(x); });
        return '<div class="v4-card cb-cal v4-in" style="animation-delay:.12s"><h3><span class="v4-n"><i class="fa-solid fa-calendar-days"></i></span> El año del clan</h3><div class="cb-months">' +
            MES.map((m, i) => { const xs = (by[i + 1] || []).sort((a, b) => a.day - b.day); return '<div class="cb-mo' + (i + 1 === cm ? ' now' : '') + '"><b>' + m.slice(0, 3) + '</b><div>' + (xs.length ? xs.map((x) => '<span class="cb-chip' + (x.isToday ? ' hot' : '') + '" title="' + esc(x.nick) + ' · ' + x.day + ' de ' + m + '">' + av(x.nick, 22) + '<em>' + x.day + '</em></span>').join('') : '<small>—</small>') + '</div></div>'; }).join('') + '</div></div>';
    }
    function upcoming(st) {
        const xs = st.list.filter((x) => !x.isToday).slice(0, 8);
        return '<div class="v4-card v4-in" style="animation-delay:.18s"><h3><span class="v4-n"><i class="fa-solid fa-hourglass-start"></i></span> Próximos</h3>' +
            (xs.length ? '<div class="cb-line">' + xs.map((x, i) => '<div class="cb-up" style="--i:' + i + '">' + av(x.nick, 36) + '<div><b>' + esc(x.nick) + '</b><small>' + x.day + ' de ' + MES[x.month - 1] + '</small></div><em>' + (x.daysUntil === 1 ? 'mañana' : 'en ' + x.daysUntil + ' días') + '</em></div>').join('') + '</div>'
                : '<div class="v4-empty"><i class="fa-solid fa-cake-candles"></i> Nadie más ha guardado su cumple</div>') +
            (isAdmin() ? '<details class="cb-admin"><summary><i class="fa-solid fa-user-shield"></i> Admin: fijar fecha de alguien</summary><div class="cb-form"><input id="cb-an" placeholder="Nick"><input id="cb-ad" type="date"><button class="v4-btn-sm" id="cb-aset">Guardar</button><button class="v4-btn-sm ghost" id="cb-adel">Quitar</button></div></details>' : '') + '</div>';
    }
    function root() { return E('birthdays-container') || (E('page-birthdays') && E('page-birthdays').querySelector('.page-inner')); }
    function render() {
        const st = S.st, r = root();
        r.innerHTML = '<div class="v4-wrap cb-wrap">' + heroMine(st) + today(st) + '<div class="cb-grid">' + calendar(st) + upcoming(st) + '</div></div>';
        bind();
        clearInterval(S.timer); S.timer = setInterval(() => { const c = E('cb-clock'); if (!c || !V4.visible('page-birthdays')) return; c.innerHTML = digits(untilMs(c.dataset.next)); }, 1000);
    }
    function bind() {
        const sv = E('cb-save'); if (sv) sv.onclick = async () => {
            const d = +E('cb-d').value, m = +E('cb-m').value, y = +E('cb-y').value;
            const date = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
            try { await apiFetch('POST', API + '/set', { date }); V4.toast('¡Cumpleaños guardado: ' + d + ' de ' + MES[m - 1] + '!'); S.editing = false; await load(); } catch (e) { V4.toast(V4.err(e), false); }
        };
        const ed = E('cb-edit'); if (ed) ed.onclick = () => { S.editing = true; render(); };
        const cl = E('cb-claim'); if (cl) cl.onclick = claim;
        document.querySelectorAll('[data-wsend]').forEach((b) => b.onclick = async () => {
            const n = b.dataset.wsend, i = document.querySelector('[data-wto="' + CSS.escape(n) + '"]'), msg = (i.value || '').trim();
            if (msg.length < 2) { i.focus(); return; }
            try { await apiFetch('POST', API + '/wish', { to: n, msg }); V4.toast('Felicitación enviada a ' + n + ' 💌'); await load(); } catch (e) { V4.toast(V4.err(e), false); }
        });
        document.querySelectorAll('[data-gift]').forEach((b) => b.onclick = () => { if (typeof openGiftForUser === 'function') openGiftForUser(b.dataset.gift, '¡Feliz cumpleaños ' + b.dataset.gift + '! 🎂🎁'); else showPage('gifts'); });
        const as = E('cb-aset'), ad = E('cb-adel');
        const adm = async (date) => { const nick = E('cb-an').value.trim(); if (!nick) return; try { await apiFetch('POST', API + '/admin/set', { nick, date }); V4.toast('Listo: ' + nick); await load(); } catch (e) { V4.toast(V4.err(e), false); } };
        if (as) as.onclick = () => adm(E('cb-ad').value); if (ad) ad.onclick = () => adm(null);
    }
    async function claim() {
        try {
            const r = await apiFetch('POST', API + '/claim', {});
            V4.syncBank(r.balance); V4.toast('🎉 ¡Feliz cumpleaños! +' + f(r.amount) + ' PPC');
            if (typeof confetti === 'function' && !V4.reduce()) { confetti({ particleCount: 140, spread: 90, origin: { y: 0.6 } }); setTimeout(() => confetti({ particleCount: 80, angle: 60, spread: 60, origin: { x: 0 } }), 250); setTimeout(() => confetti({ particleCount: 80, angle: 120, spread: 60, origin: { x: 1 } }), 400); }
            if (V4.visible('page-birthdays')) await load();
            return true;
        } catch (e) { V4.toast(V4.err(e), false); return false; }
    }
    async function load() {
        const r = root(); if (!r) return;
        if (!S.st) r.innerHTML = '<div class="v4-loading"><i class="fa-solid fa-spinner fa-spin"></i> Cargando cumpleaños…</div>';
        try { const [st, users] = await Promise.all([get(API + '/state'), V4.users()]); S.st = st; S.users = users; render(); }
        catch (e) { r.innerHTML = '<div class="v4-card v4-error"><i class="fa-solid fa-plug-circle-xmark"></i> No se pudo cargar: ' + esc(V4.err(e)) + ' <button class="v4-btn-sm" onclick="loadBirthdaysPage()">Reintentar</button></div>'; }
    }
    window.loadBirthdaysPage = load;
    // Al iniciar sesión: si hoy es tu cumple y puedes cobrar, se cobra solo (una vez por año, lo valida el servidor)
    window.checkBirthdayBonus = async function () {
        if (!window.currentUser || checkBirthdayBonus._done) return; checkBirthdayBonus._done = true;
        try { const st = await get(API + '/state'); if (st.mine && st.mine.canClaim) await claim(); } catch (e) {}
    };
    window.assignBirthday = () => { const b = E('cb-aset'); if (b) b.click(); };
    window.deleteBirthday = async (nick) => { try { await apiFetch('POST', API + '/admin/set', { nick, date: null }); await load(); } catch (e) { V4.toast(V4.err(e), false); } };
})();
