/* ═══════════════════════════════════════════════════════════
   NOBLEZA DE LAS FLORES 3.0 — Sistema de Parejas (rediseño)
   Usa las rutas reales del backend:
     /api/flores/*  (solicitudes, aceptar, rechazar, terminar)
     /api/vault/*   (bóveda compartida con saldo real en servidor)
     /api/bank/burn (pago de regalos, valida saldo en servidor)
     /api/messages  (chat, cartas, historial de regalos y dedicatoria)
   Animaciones de regalos: js/social/gift-fx.js (PapuGiftFX)
   ═══════════════════════════════════════════════════════════ */

const FLORES_RANKS = [
    { key: 'enamorados',    label: 'Enamorados',    days: 0,   color: '#ff69b4', icon: 'fa-solid fa-heart',        bonus: 50,   emoji: '❤️' },
    { key: 'comprometidos', label: 'Comprometidos', days: 30,  color: '#f472b6', icon: 'fa-solid fa-ring',         bonus: 150,  emoji: '💍' },
    { key: 'almas_gemelas', label: 'Almas Gemelas', days: 90,  color: '#d946ef', icon: 'fa-solid fa-heart-pulse',  bonus: 350,  emoji: '💞' },
    { key: 'matrimonio',    label: 'Matrimonio',    days: 180, color: '#a855f7', icon: 'fa-solid fa-gem',          bonus: 700,  emoji: '💎' },
    { key: 'eternos',       label: 'Eternos',       days: 365, color: '#fbbf24', icon: 'fa-solid fa-crown',        bonus: 1500, emoji: '👑' }
];

const FLORES_ACHIEVEMENTS = [
    { id: 'flores_first',      icon: 'fa-solid fa-seedling',           name: 'Primera Flor',      desc: 'Inicia una relación de pareja',               reward: 5000 },
    { id: 'flores_30d',        icon: 'fa-solid fa-calendar',           name: '1 Mes Juntos',      desc: 'Cumple 30 días de relación',                  reward: 20000 },
    { id: 'flores_90d',        icon: 'fa-solid fa-heart',              name: '3 Meses Juntos',    desc: 'Cumple 90 días de relación',                  reward: 60000 },
    { id: 'flores_180d',       icon: 'fa-solid fa-ring',               name: '6 Meses Juntos',    desc: 'Cumple 180 días de relación',                 reward: 150000 },
    { id: 'flores_365d',       icon: 'fa-solid fa-crown',              name: '1 Año Juntos',      desc: 'Cumple 365 días de relación',                 reward: 500000 },
    { id: 'flores_letters_10', icon: 'fa-solid fa-envelope',           name: 'Cartas de Amor',    desc: 'Envía/recibe 10 cartas de amor',              reward: 15000 },
    { id: 'flores_vault_1m',   icon: 'fa-solid fa-vault',              name: 'Bóveda Millonaria', desc: 'Acumula 1,000,000 PPC en bóveda compartida',  reward: 100000 },
    { id: 'flores_donor',      icon: 'fa-solid fa-hand-holding-heart', name: 'Generoso',          desc: 'Envía un regalo romántico a tu pareja',       reward: 10000 }
];

const FLORES_GIFTS = [
    { id: 'flores_flowers',    name: 'Ramo de Flores',     icon: 'fa-solid fa-fan',            color: '#ff69b4', price: 5000,    fx: 'Lluvia de pétalos' },
    { id: 'flores_chocolates', name: 'Caja de Chocolates', icon: 'fa-solid fa-candy-cane',     color: '#ea580c', price: 12000,   fx: 'Explosión de corazones' },
    { id: 'flores_peluche',    name: 'Peluche Kawaii',     icon: 'fa-solid fa-paw',            color: '#a78bfa', price: 30000,   fx: 'Abrazo rebotón' },
    { id: 'flores_ring',       name: 'Anillo de Promesa',  icon: 'fa-solid fa-ring',           color: '#fbbf24', price: 100000,  fx: 'Destellos dorados' },
    { id: 'flores_crown',      name: 'Corona Real',        icon: 'fa-solid fa-crown',          color: '#f59e0b', price: 500000,  fx: 'Lluvia de oro real' },
    { id: 'flores_island',     name: 'Isla Privada',       icon: 'fa-solid fa-umbrella-beach', color: '#00d4ff', price: 2000000, fx: 'Atardecer y fuegos' }
];

const FLORES_WITHDRAW_APPROVAL_THRESHOLD = 100000;
const FLORES_PARTNER_BIRTHDAY_BONUS = 15000;
const FLORES_DAY = 86400000;

let _floresActiveContainerId = 'pareja-container';
let _floresActiveTab = 'chat';
let _floresChatTimer = null;
let _floresClockTimer = null;
let _floresPartner = null;
let _floresMsgCache = { ts: 0, list: null, p: null };

/* ─────────── Utilidades ─────────── */

function _floresPairId(a, b) { return [String(a || ''), String(b || '')].sort().join('_'); }
function _fEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _fMoney(n) { return (Number(n) || 0).toLocaleString('es'); }
function _fP(partner) { return partner || _floresPartner || (currentUser && currentUser.parejaWith) || null; }
function _fApiOk() { return typeof apiFetch === 'function'; }
function _fAvatar(av) {
    if (!av) return 'assets/avatars/avt_gojo.jpg';
    if (typeof resolveAvatar === 'function') { try { return resolveAvatar(av); } catch (e) {} }
    return /^(https?:|data:|blob:|assets\/|\/|\.\/)/.test(av) ? av : 'assets/avatars/' + av;
}
function _fAgo(d) {
    const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
    if (s < 60) return 'ahora';
    if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
    if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
    if (s < 86400 * 7) return `hace ${Math.floor(s / 86400)} d`;
    return d.toLocaleDateString('es', { day: 'numeric', month: 'short' });
}
function _fGiftIcon(id) { return window.PapuGiftFX ? PapuGiftFX.iconFor(id) : 'assets/gifts/heart.svg'; }
function _fRefreshBalance(newBal) {
    try {
        if (typeof bankAccount !== 'undefined' && bankAccount && newBal != null && !isNaN(newBal)) bankAccount.balance = Number(newBal);
        if (typeof updateBalanceDisplays === 'function') updateBalanceDisplays();
    } catch (e) {}
}
function _fMyBalance() { try { return (typeof bankAccount !== 'undefined' && bankAccount) ? (parseFloat(bankAccount.balance) || 0) : 0; } catch (e) { return 0; } }

function getFloresDays(startDate) {
    if (!startDate) return 0;
    const start = new Date(startDate);
    if (isNaN(start.getTime())) return 0;
    return Math.max(0, Math.floor((Date.now() - start.getTime()) / FLORES_DAY));
}
function getFloresRank(days) { let c = FLORES_RANKS[0]; for (const r of FLORES_RANKS) if (days >= r.days) c = r; return c; }
function getFloresRankByKey(key) { return FLORES_RANKS.find(r => r.key === key) || FLORES_RANKS[0]; }
function formatFloresDate(startDate) {
    if (!startDate) return 'Desconocido';
    const d = new Date(startDate);
    return isNaN(d.getTime()) ? 'Desconocido' : d.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
}

/* ─────────── Mensajes (chat, cartas, regalos, eventos) ─────────── */

async function _floresMessages(force) {
    if (!window._db) return [];
    if (!force && _floresMsgCache.list && Date.now() - _floresMsgCache.ts < 4000) return _floresMsgCache.list;
    if (!force && _floresMsgCache.p) return _floresMsgCache.p;
    _floresMsgCache.p = (async () => {
        const list = [];
        try {
            if (_fApiOk() && currentUser && currentUser.parejaWith) {
                // Ruta del servidor: solo mensajes entre tú y tu pareja
                const path = '/flores/messages?limit=500';
                if (window._apiCache) delete window._apiCache['GET:' + path];
                const rows = await apiFetch('GET', path);
                (Array.isArray(rows) ? rows : []).forEach(x => {
                    const dt = x.created_at || x.createdAt;
                    list.push({ id: String(x.id), from: x.from_nick || x.from, to: x.to_nick || x.to, txt: String(x.msg || ''), date: dt ? new Date(dt) : new Date(0) });
                });
                await _floresAbrir(list);
                _floresMsgCache = { ts: Date.now(), list, p: null };
                return list;
            }
            if (window._apiCache) delete window._apiCache['GET:/messages'];
            const snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
            snap.forEach(d => {
                const x = d.data();
                const dt = x.createdAt || x.created_at || x.timestamp;
                list.push({ id: String(d.id), from: x.fromNick || x.from_nick || x.from, to: x.toNick || x.to_nick || x.to, txt: String(x.msg || x.text || ''), date: dt ? new Date(dt) : new Date(0) });
            });
            await _floresAbrir(list);
        } catch (e) {}
        _floresMsgCache = { ts: Date.now(), list, p: null };
        return list;
    })();
    return _floresMsgCache.p;
}
/* Abre en el sitio el chat y las cartas que vengan cifrados (js/e2ee) */
async function _floresAbrir(list) {
    if (!window.PBCifrado) return;
    const cual = list.filter(m => /^\[FLORES_(CHAT|LETTER):/.test(m.txt));
    const ab = await PBCifrado.abrir(cual.map(m => ({ id: m.id, de: m.from, para: m.to, texto: m.txt, creado: m.date.getTime() })));
    cual.forEach((m, i) => {
        const etiqueta = m.txt.slice(0, m.txt.indexOf('] ') + 2);
        const marca = PBCifrado.marca(ab[i].estado);
        const t = ab[i].texto;
        // Lo que no se pudo abrir conserva su lugar en la conversación, con el motivo.
        m.txt = (ab[i].cifrado && !t.startsWith(etiqueta) ? etiqueta + t : t) + (marca ? ' · ' + marca : '');
    });
}
function _floresInvalidate() { _floresMsgCache = { ts: 0, list: null, p: null }; }

async function _floresPost(partner, body) {
    // Chat y cartas van cifrados si los dos lo activaron. Regalos, solicitudes y bóveda los usa el servidor: siguen igual.
    const tag = (/^\[FLORES_(?:CHAT|LETTER):[^\]]*\] /.exec(body) || [''])[0];
    if (tag && window.PBCifrado) body = await PBCifrado.paraMandar(partner, body, tag);
    await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
        from: currentUser.nick, fromNick: currentUser.nick, to: partner, toNick: partner,
        msg: body, text: body, timestamp: window._fbServerTimestamp(), read: false
    });
    _floresInvalidate();
}

function _floresParseGifts(msgs, pairId) {
    const prefix = `[FLORES_GIFT:${pairId}:`;
    const out = [];
    msgs.forEach(m => {
        if (!m.txt.startsWith(prefix)) return;
        const rest = m.txt.slice(prefix.length);
        const endIdx = rest.indexOf('] ');
        const gId = endIdx >= 0 ? rest.slice(0, endIdx) : '';
        const tail = endIdx >= 0 ? rest.slice(endIdx + 2) : rest;
        const nl = tail.indexOf('\n');
        const note = nl >= 0 ? tail.slice(nl + 1).trim() : '';
        const def = FLORES_GIFTS.find(g => g.id === gId);
        out.push({ id: m.id, giftId: gId, from: m.from, to: m.to, name: def ? def.name : (nl >= 0 ? tail.slice(0, nl) : tail) || 'Regalo', price: def ? def.price : 0, color: def ? def.color : '#ff69b4', note, date: m.date });
    });
    return out.sort((a, b) => b.date - a.date);
}
function _floresParseTagged(msgs, tag) {
    return msgs.filter(m => m.txt.startsWith(tag)).map(m => ({ id: m.id, from: m.from, to: m.to, msg: m.txt.slice(tag.length), date: m.date }));
}

/* Eventos de pareja guardados como mensajes (dedicatoria, retiros con aprobación, saldo antiguo) */
async function _getFloresVaultState(pairId, msgs) {
    const state = { balance: 0, motto: '', coupleSong: '', pendingWithdrawal: null };
    const tag = `[FLORES_VAULT_OP:${pairId}] `;
    const list = (msgs || await _floresMessages()).filter(m => m.txt.startsWith(tag)).sort((a, b) => a.date - b.date);
    for (const ev of list) {
        let p = {}; try { p = JSON.parse(ev.txt.slice(tag.length)) || {}; } catch (e) { continue; }
        if (typeof p.delta === 'number') state.balance = Math.max(0, state.balance + p.delta);
        if (p.setBalance !== undefined) state.balance = Math.max(0, Number(p.setBalance) || 0);
        if (p.motto !== undefined) state.motto = p.motto;
        if (p.coupleSong !== undefined) state.coupleSong = p.coupleSong;
        if (p.pendingWithdrawal !== undefined) state.pendingWithdrawal = p.pendingWithdrawal;
    }
    return state;
}
async function _pushFloresVaultEvent(pairId, partner, payload) {
    await _floresPost(partner || currentUser.nick, `[FLORES_VAULT_OP:${pairId}] ` + JSON.stringify(payload));
}

/* ─────────── Bóveda real (servidor) ─────────── */

async function _floresServerVault(partner, create) {
    if (!_fApiOk()) return null;
    try {
        const mine = await apiFetch('GET', '/vault/mine');
        if (mine && mine.id) return mine;
    } catch (e) {}
    const id = _floresPairId(currentUser.nick, partner);
    try { return await apiFetch('GET', '/vault/' + encodeURIComponent(id)); }
    catch (e) {
        if (!create) return null;
        try { await apiFetch('POST', '/vault', { id, members: [currentUser.nick, partner] }); } catch (e2) {}
        try { return await apiFetch('GET', '/vault/' + encodeURIComponent(id)); } catch (e3) { return null; }
    }
}

/* Cobros validados en el servidor (/api/flores/bonus/*, /api/flores/achievements/*) */
async function _floresClaim(path) {
    try {
        const r = await apiFetch('POST', path);
        if (r && r.newBalance != null) _fRefreshBalance(r.newBalance);
        return { ok: true, amount: r && r.amount };
    } catch (e) {
        const m = String(e.message || '');
        return { ok: false, already: /ya (lo cobraste|reclamaste)/i.test(m), msg: m };
    }
}

/* ─────────── CARGA PRINCIPAL ─────────── */

async function loadFloresPage(containerId) {
    if (!currentUser || !window._db) return;
    if (containerId) _floresActiveContainerId = containerId;
    const container = document.getElementById(_floresActiveContainerId) || document.getElementById('pareja-container');
    if (!container) return;
    stopFloresChatPolling();
    _floresInvalidate();
    try {
        let partner = null, startDate = null;
        try {
            if (_fApiOk()) {
                const me = await apiFetch('GET', '/flores/me');
                if (me && me.partner) {
                    partner = me.partner;
                    startDate = me.startDate || me.start_date || null;
                }
            }
        } catch (eMe) {}
        if (!partner) {
            const userSnap = await window._fbGetDoc(window._fbDoc(window._db, 'users', currentUser.nick));
            const userData = userSnap.exists() ? userSnap.data() : {};
            partner = userData.parejaWith || userData.pareja_with || null;
            startDate = userData.parejaStartDate || userData.pareja_start_date || null;
        }
        currentUser.parejaWith = partner;
        currentUser.parejaStartDate = startDate;
        _floresPartner = partner;
        if (!partner) { renderFloresEmpty(container); return; }
        const days = getFloresDays(startDate);
        const rank = getFloresRank(days);
        const nextRank = FLORES_RANKS.find(r => r.days > days);
        renderFloresPartner(container, partner, days, rank, nextRank, startDate);
        startFloresChatPolling(partner);
        checkFloresAchievements(partner);
    } catch (e) {
        console.warn('Error loading flores:', e);
        container.innerHTML = '<div class="empty-msg" style="color:var(--danger)">Error al cargar sistema de parejas</div>';
    }
}

/* ─────────── VISTA SIN PAREJA ─────────── */

function _floresRoadmapHTML(days) {
    return `<div class="cp-roadmap">${FLORES_RANKS.map(r => {
        const reached = days != null && days >= r.days;
        return `<div class="cp-road-step ${reached ? 'is-reached' : ''}" style="--rk:${r.color}">
            <div class="cp-road-dot"><i class="${r.icon}"></i></div>
            <div class="cp-road-label">${r.label}</div>
            <div class="cp-road-days">${r.days ? r.days + ' días' : 'Inicio'}</div>
            <div class="cp-road-bonus">+${r.bonus}/día</div>
        </div>`;
    }).join('')}</div>`;
}

function renderFloresEmpty(container) {
    container.innerHTML = `
        <div class="cp-page">
        <section class="cp-empty-hero">
            <div class="cp-empty-art" aria-hidden="true">
                <img src="assets/gifts/heart.svg" alt=""><span class="cp-orbit o1">🌸</span><span class="cp-orbit o2">💌</span><span class="cp-orbit o3">✨</span>
            </div>
            <div class="cp-empty-copy">
                <div class="cp-kicker"><i class="fa-solid fa-heart"></i> Parejas</div>
                <h2>Encuentra a tu persona favorita del clan</h2>
                <p>Con pareja desbloqueas chat privado, cartas de amor, bóveda compartida, regalos con animaciones y rangos que suben cada día que pasan juntos.</p>
                <div class="cp-empty-actions">
                    <button class="btn btn-primary" onclick="showFloresRequestModal()"><i class="fa-solid fa-paper-plane"></i> Enviar solicitud</button>
                    <button class="btn btn-secondary" onclick="window.PapuGiftFX && PapuGiftFX.play('flores_ring',{to:'tu pareja',duration:4200})"><i class="fa-solid fa-wand-magic-sparkles"></i> Ver un regalo</button>
                </div>
            </div>
        </section>
        <div id="flores-incoming-requests"></div>
        <div id="flores-outgoing-requests"></div>
        <div class="cp-grid-2">
            <section class="glass-card cp-card">
                <div class="cp-card-head"><h3><i class="fa-solid fa-stairs"></i> Rangos de pareja</h3></div>
                ${_floresRoadmapHTML(null)}
            </section>
            <section class="glass-card cp-card">
                <div class="cp-card-head"><h3><i class="fa-solid fa-trophy"></i> Ranking de parejas del clan</h3></div>
                <div id="flores-couples-ranking"><div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</div></div>
            </section>
        </div>
        </div>`;
    loadAndRenderIncomingRequests();
    loadFloresCouplesRanking();
}

async function loadAndRenderIncomingRequests() {
    const el = document.getElementById('flores-incoming-requests');
    if (!el) return;
    const requests = await loadPendingFloresRequests();
    el.innerHTML = !requests.length ? '' : `
        <section class="glass-card cp-card cp-requests">
            <div class="cp-card-head"><h3><i class="fa-solid fa-heart-circle-check"></i> Solicitudes recibidas <span class="cp-count">${requests.length}</span></h3></div>
            <div class="cp-req-list">
                ${requests.map(r => `
                    <div class="cp-req" data-rid="${_fEsc(r.id)}" data-src="${r.source}">
                        <img class="cp-req-av" src="${_fEsc(_fAvatar(r.avatar))}" alt="" onerror="this.src='assets/avatars/avt_gojo.jpg'">
                        <div class="cp-req-info"><strong>${_fEsc(r.from)}</strong><span>Quiere ser tu pareja${r.date ? ' · ' + _fAgo(r.date) : ''}</span></div>
                        <div class="cp-req-actions">
                            <button class="btn btn-primary" onclick="acceptFloresRequest(this.closest('.cp-req').dataset.rid, this.closest('.cp-req').dataset.src)"><i class="fa-solid fa-heart"></i> Aceptar</button>
                            <button class="btn btn-secondary" aria-label="Rechazar" onclick="rejectFloresRequest(this.closest('.cp-req').dataset.rid, this.closest('.cp-req').dataset.src)"><i class="fa-solid fa-xmark"></i></button>
                        </div>
                    </div>`).join('')}
            </div>
        </section>`;
    // Solicitudes que yo envié y siguen pendientes
    const out = document.getElementById('flores-outgoing-requests');
    if (!out || !_fApiOk()) return;
    try {
        const all = await apiFetch('GET', '/flores_requests');
        const mine = (Array.isArray(all) ? all : []).filter(r => (r.from_nick || r.fromNick) === currentUser.nick && (r.status || 'pending') === 'pending');
        out.innerHTML = mine.length ? `<div class="cp-outgoing"><i class="fa-solid fa-hourglass-half"></i> Esperando respuesta de ${mine.map(r => '<b>' + _fEsc(r.to_nick || r.toNick) + '</b>').join(', ')}</div>` : '';
    } catch (e) { out.innerHTML = ''; }
}

/* ─────────── VISTA EN PAREJA ─────────── */

const FLORES_TABS = [
    ['chat', 'fa-solid fa-comments', 'Chat y cartas'],
    ['gifts', 'fa-solid fa-gift', 'Regalos'],
    ['rangos', 'fa-solid fa-spa', 'Rangos de pareja'],
    ['vault', 'fa-solid fa-vault', 'Bóveda'],
    ['history', 'fa-solid fa-timeline', 'Nuestra historia'],
    ['ranking', 'fa-solid fa-trophy', 'Logros']
];

function switchFloresTab(tab) {
    _floresActiveTab = tab;
    document.querySelectorAll('.flores-tab-btn').forEach(b => {
        const on = b.dataset.tab === tab;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.flores-tab-panel').forEach(p => { p.hidden = p.dataset.panel !== tab; });
    if (tab === 'rangos' && window.Tienda) Tienda.renderShop('flores-nobleza-shop', 'parejas', { mini: true });
    if (tab === 'chat') { const c = document.getElementById('flores-chat-messages'); if (c) c.scrollTop = c.scrollHeight; }
}

function renderFloresPartner(container, partner, days, rank, nextRank, startDate) {
    const progress = nextRank ? Math.min(100, ((days - rank.days) / (nextRank.days - rank.days)) * 100) : 100;
    const isAdmin = typeof getRankKey === 'function' && ['owner', 'admin'].includes(getRankKey(currentUser));
    const myAvatar = _fAvatar(currentUser.avatar);
    const sp = _fEsc(partner);
    if (!FLORES_TABS.find(t => t[0] === _floresActiveTab)) _floresActiveTab = 'chat';

    container.innerHTML = `
    <div class="cp-page">
      <div class="cp-top">
        <section class="cp-hero" style="--rk:${rank.color}">
            <div class="cp-hero-glow" aria-hidden="true"></div>
            <div class="cp-hero-head">
                <span class="cp-chip"><i class="${rank.icon}"></i> ${rank.label}</span>
                <span id="flores-cr-tier"></span>
                <span class="cp-since"><i class="fa-regular fa-calendar"></i> Juntos desde ${formatFloresDate(startDate)}</span>
            </div>
            <div id="flores-cr-photo"></div>
            <div class="cp-couple">
                <figure class="cp-person"><img src="${_fEsc(myAvatar)}" alt="" onerror="this.src='assets/avatars/avt_gojo.jpg'"><figcaption>${_fEsc(currentUser.nick)}<small class="cp-char" id="flores-cr-me"></small></figcaption></figure>
                <div class="cp-bond" aria-hidden="true"><span class="cp-bond-line"></span><span class="cp-bond-heart">${rank.emoji}</span><span class="cp-bond-line"></span></div>
                <figure class="cp-person"><img id="flores-partner-avatar" src="assets/avatars/avt_gojo.jpg" alt="" onerror="this.src='assets/avatars/avt_gojo.jpg'"><figcaption>${sp}<small class="cp-char" id="flores-cr-partner"></small></figcaption></figure>
            </div>
            <p class="cp-motto" id="flores-couple-motto">“Juntos en las buenas y en los rangos 💕”</p>
            <div class="cp-counter" id="cp-counter" aria-label="Tiempo juntos">
                <div><b data-u="d">${days}</b><span>días</span></div><div><b data-u="h">0</b><span>horas</span></div><div><b data-u="m">0</b><span>min</span></div><div><b data-u="s">0</b><span>seg</span></div>
            </div>
            <div class="cp-progress">
                <div class="cp-progress-labels"><span>${rank.label}</span><span>${nextRank ? `${nextRank.label} · faltan ${nextRank.days - days} días` : '✨ Nivel máximo'}</span></div>
                <div class="cp-progress-bar"><span style="width:${progress}%"></span></div>
            </div>
            <div class="cp-actions">
                <button class="btn btn-primary" onclick="showFloresGiftsModal()"><i class="fa-solid fa-gift"></i> Enviar regalo</button>
                <button class="btn btn-secondary" onclick="switchFloresTab('chat');document.getElementById('flores-letter-input')?.focus()"><i class="fa-solid fa-envelope-open-text"></i> Carta</button>
                <button class="btn btn-secondary" onclick="floresEditMotto()"><i class="fa-solid fa-pen-fancy"></i> Dedicatoria</button>
                <button class="btn btn-secondary" onclick="claimFloresDailyBonus()"><i class="fa-solid fa-coins"></i> Bonus +${rank.bonus}</button>
                <button class="btn btn-secondary" onclick="if(typeof openGiftForUser==='function') openGiftForUser(_floresPartner,'Para mi persona favorita 💕')"><i class="fa-solid fa-hand-holding-dollar"></i> P-USD / Rango</button>
                ${isAdmin ? `<button class="btn btn-secondary" onclick="showEditFloresDateModal()"><i class="fa-solid fa-calendar-days"></i> Fecha</button>` : ''}
            </div>
        </section>
        <aside class="cp-side">
            <section class="glass-card cp-card cp-meter" id="flores-love-meter">
                <div class="cp-card-head"><h3><i class="fa-solid fa-heart-pulse"></i> Termómetro del amor</h3><span class="cp-muted">últimos 30 días</span></div>
                <div class="cp-meter-body"><div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i></div></div>
            </section>
            <section class="glass-card cp-card cp-anniv" id="flores-anniv"></section>
        </aside>
      </div>

      <div id="flores-birthday-info"></div>
      <div id="flores-pending-withdrawals"></div>

      <nav class="cp-tabs" role="tablist">
        ${FLORES_TABS.map(t => `<button type="button" role="tab" class="flores-tab-btn" data-tab="${t[0]}" onclick="switchFloresTab('${t[0]}')"><i class="${t[1]}"></i><span>${t[2]}</span></button>`).join('')}
      </nav>

      <div class="flores-tab-panel" data-panel="chat">
        <div class="cp-grid-2">
            <section class="glass-card cp-card cp-chat">
                <div class="cp-card-head"><h3><i class="fa-solid fa-heart-circle-bolt"></i> Chat de pareja</h3><span class="cp-live"><i></i> privado</span></div>
                <div id="flores-chat-messages" class="cp-chat-box"><div class="empty-msg">Cargando chat...</div></div>
                <form class="cp-chat-form" onsubmit="event.preventDefault();floresSendChat()">
                    <input class="form-control" id="flores-chat-input" type="text" maxlength="400" autocomplete="off" placeholder="Escríbele a ${sp}...">
                    <button class="btn btn-primary" type="submit" aria-label="Enviar"><i class="fa-solid fa-paper-plane"></i></button>
                </form>
            </section>
            <section class="glass-card cp-card cp-letters">
                <div class="cp-card-head"><h3><i class="fa-solid fa-envelope-open-text"></i> Cartas de amor</h3></div>
                <textarea class="form-control" id="flores-letter-input" rows="3" maxlength="800" placeholder="Escribe algo bonito para ${sp}..."></textarea>
                <button class="btn btn-primary btn-full" onclick="sendFloresLetter()"><i class="fa-solid fa-feather-pointed"></i> Enviar carta</button>
                <div id="flores-letters-list" class="cp-letter-list"></div>
            </section>
        </div>
      </div>

      <div class="flores-tab-panel" data-panel="rangos" hidden>
        <div id="flores-nobleza-shop"></div>
      </div>

      <div class="flores-tab-panel" data-panel="gifts" hidden>
        <section class="glass-card cp-card">
            <div class="cp-card-head"><h3><i class="fa-solid fa-gift"></i> Regala algo especial</h3><span class="cp-muted">Cada regalo tiene su propia animación</span></div>
            <div class="cp-gift-grid">${FLORES_GIFTS.map(g => _floresGiftCardHTML(g)).join('')}</div>
        </section>
        <section class="glass-card cp-card">
            <div class="cp-card-head"><h3><i class="fa-solid fa-clock-rotate-left"></i> Historial de regalos</h3></div>
            <div id="flores-gift-stats" class="cp-stats"></div>
            <div id="flores-gifts-list"><div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</div></div>
        </section>
      </div>

      <div class="flores-tab-panel" data-panel="vault" hidden>
        <section class="glass-card cp-card">
            <div id="flores-vault-info"><div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</div></div>
        </section>
      </div>

      <div class="flores-tab-panel" data-panel="history" hidden>
        <section class="glass-card cp-card">
            <div class="cp-card-head"><h3><i class="fa-solid fa-timeline"></i> Nuestra historia</h3></div>
            <div id="flores-timeline"><div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</div></div>
        </section>
      </div>

      <div class="flores-tab-panel" data-panel="ranking" hidden>
        <section class="glass-card cp-card">
            <div class="cp-card-head"><h3><i class="fa-solid fa-stairs"></i> Camino de rangos</h3></div>
            ${_floresRoadmapHTML(days)}
        </section>
        <div class="cp-grid-2">
            <section class="glass-card cp-card">
                <div class="cp-card-head"><h3><i class="fa-solid fa-trophy"></i> Ranking del clan</h3></div>
                <div id="flores-couples-ranking"><div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</div></div>
            </section>
            <section class="glass-card cp-card">
                <div class="cp-card-head"><h3><i class="fa-solid fa-medal"></i> Logros de pareja</h3></div>
                <div id="flores-achievements-list" class="cp-ach-grid"></div>
            </section>
        </div>
        <div class="cp-danger-zone">
            <button class="btn btn-danger" onclick="floresDivorce()"><i class="fa-solid fa-heart-crack"></i> Terminar relación</button>
            <p>Tu mitad de la bóveda compartida pasa a tu cuenta; la otra mitad queda disponible para tu pareja.</p>
        </div>
      </div>
    </div>`;

    switchFloresTab(_floresActiveTab);
    try { if (window.Tienda && Tienda.paintCouple) Tienda.paintCouple(); } catch (e) {}
    _floresStartClock(startDate);
    _floresRenderAnniv(partner, startDate, days, nextRank);
    loadFloresPartnerCardExtras(partner);
    loadFloresVault(partner);
    loadFloresLetters(partner);
    loadFloresGifts(partner, true);
    loadFloresPartnerBirthday(partner);
    loadFloresChat(partner);
    loadFloresCouplesRanking();
    loadFloresTimeline(partner, startDate);
    loadFloresLoveMeter(partner, days);
    renderFloresAchievementsUI();
}

function _floresGiftCardHTML(g, selectable) {
    const afford = _fMyBalance() >= g.price;
    const pick = selectable ? `tabindex="0" role="radio" aria-checked="false" onclick="_floresPickGift('${g.id}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();_floresPickGift('${g.id}')}"` : '';
    return `<div class="cp-gift ${afford ? '' : 'is-locked'} ${selectable ? 'is-selectable' : ''}" style="--g:${g.color}" data-gift="${g.id}" ${pick}>
        <div class="cp-gift-art"><img src="${_fGiftIcon(g.id)}" alt="" loading="lazy"></div>
        <div class="cp-gift-name">${g.name}</div>
        <div class="cp-gift-fx"><i class="fa-solid fa-wand-magic-sparkles"></i> ${g.fx}</div>
        <div class="cp-gift-price">${_fMoney(g.price)} PPC</div>
        ${selectable ? '' : `<div class="cp-gift-btns">
            <button class="btn btn-primary" onclick="showFloresGiftsModal(null,'${g.id}')">Regalar</button>
            <button class="btn btn-secondary" title="Ver animación" aria-label="Ver animación de ${g.name}" onclick="window.PapuGiftFX && PapuGiftFX.play('${g.id}',{to:_floresPartner,mode:'sent',duration:4200})"><i class="fa-solid fa-play"></i></button>
        </div>`}
    </div>`;
}

/* Reloj en vivo del tiempo juntos */
function _floresStartClock(startDate) {
    if (_floresClockTimer) clearInterval(_floresClockTimer);
    const start = new Date(startDate).getTime();
    if (!start || isNaN(start)) return;
    const tick = () => {
        const el = document.getElementById('cp-counter');
        if (!el) { clearInterval(_floresClockTimer); _floresClockTimer = null; return; }
        const s = Math.max(0, Math.floor((Date.now() - start) / 1000));
        const v = { d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60 };
        el.querySelectorAll('b[data-u]').forEach(b => { const n = String(v[b.dataset.u]); if (b.textContent !== n) b.textContent = n; });
    };
    tick();
    _floresClockTimer = setInterval(tick, 1000);
}

/* Próximos aniversarios */
function _floresRenderAnniv(partner, startDate, days, nextRank) {
    const el = document.getElementById('flores-anniv');
    if (!el) return;
    const start = new Date(startDate);
    const items = [];
    if (!isNaN(start.getTime())) {
        const now = new Date();
        let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
        let next = new Date(start); next.setMonth(start.getMonth() + months);
        if (next <= now) { months++; next = new Date(start); next.setMonth(start.getMonth() + months); }
        items.push({ icon: '🗓️', title: months % 12 === 0 ? `${months / 12} año${months > 12 ? 's' : ''} juntos` : `Mesiversario #${months}`, sub: next.toLocaleDateString('es', { day: 'numeric', month: 'long' }), left: Math.ceil((next - now) / FLORES_DAY) });
        let yrs = now.getFullYear() - start.getFullYear();
        let ann = new Date(start); ann.setFullYear(start.getFullYear() + yrs);
        if (ann <= now) { yrs++; ann = new Date(start); ann.setFullYear(start.getFullYear() + yrs); }
        if (months % 12 !== 0) items.push({ icon: '🎉', title: `Aniversario #${yrs}`, sub: ann.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' }), left: Math.ceil((ann - now) / FLORES_DAY) });
    }
    if (nextRank) items.push({ icon: nextRank.emoji, title: `Rango ${nextRank.label}`, sub: `Bonus diario +${nextRank.bonus} PPC`, left: nextRank.days - days });
    el.innerHTML = `<div class="cp-card-head"><h3><i class="fa-solid fa-hourglass-half"></i> Próximas fechas</h3></div>
        <ul class="cp-anniv-list">${items.map(i => `<li><span class="cp-anniv-ic">${i.icon}</span><div><strong>${i.title}</strong><small>${i.sub}</small></div><span class="cp-anniv-left"><b>${i.left}</b>${i.left === 1 ? 'día' : 'días'}</span></li>`).join('')}
        <li id="flores-anniv-bday" hidden></li></ul>`;
}

/* Termómetro del amor: actividad real de los últimos 30 días */
async function loadFloresLoveMeter(partner, days) {
    const box = document.querySelector('#flores-love-meter .cp-meter-body');
    if (!box) return;
    const pairId = _floresPairId(currentUser.nick, partner);
    const msgs = await _floresMessages();
    const since = Date.now() - 30 * FLORES_DAY;
    const recent = m => m.date.getTime() >= since;
    const chats = _floresParseTagged(msgs, `[FLORES_CHAT:${pairId}] `).filter(recent).length;
    const letters = _floresParseTagged(msgs, `[FLORES_LETTER:${pairId}] `).filter(recent).length;
    const gifts = _floresParseGifts(msgs, pairId).filter(recent).length;
    const parts = [
        { k: 'Mensajes', v: chats, pts: Math.min(30, chats * 1.5), icon: 'fa-comments' },
        { k: 'Cartas', v: letters, pts: Math.min(25, letters * 6), icon: 'fa-envelope' },
        { k: 'Regalos', v: gifts, pts: Math.min(30, gifts * 10), icon: 'fa-gift' },
        { k: 'Días juntos', v: days, pts: Math.min(15, days / 6), icon: 'fa-calendar-days' }
    ];
    const score = Math.round(parts.reduce((a, p) => a + p.pts, 0));
    const lvl = score >= 90 ? ['Almas gemelas', '💞'] : score >= 75 ? ['Inseparables', '💘'] : score >= 50 ? ['Enamorados', '💗'] : score >= 25 ? ['Ilusión', '💓'] : ['Chispa', '✨'];
    const C = 2 * Math.PI * 52;
    box.innerHTML = `
        <div class="cp-meter-ring">
            <svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="cpMeterG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff69b4"/><stop offset="1" stop-color="#a855f7"/></linearGradient></defs>
                <circle cx="60" cy="60" r="52" class="trk"/><circle cx="60" cy="60" r="52" class="val" stroke-dasharray="${C}" stroke-dashoffset="${C}" data-off="${C * (1 - score / 100)}"/></svg>
            <div class="cp-meter-val"><span class="cp-meter-emoji">${lvl[1]}</span><b>${score}%</b><small>${lvl[0]}</small></div>
        </div>
        <ul class="cp-meter-parts">${parts.map(p => `<li><i class="fa-solid ${p.icon}"></i><span>${p.k}</span><b>${p.v}</b></li>`).join('')}</ul>`;
    requestAnimationFrame(() => requestAnimationFrame(() => { const c = box.querySelector('circle.val'); if (c) c.style.strokeDashoffset = c.dataset.off; }));
}

/* ─────────── EXTRAS TARJETA + DEDICATORIA + RANKING ─────────── */

async function loadFloresPartnerCardExtras(partner) {
    try {
        const pSnap = await window._fbGetDoc(window._fbDoc(window._db, 'users', partner));
        if (pSnap.exists()) {
            const img = document.getElementById('flores-partner-avatar');
            if (img) img.src = _fAvatar(pSnap.data().avatar);
        }
        const vState = await _getFloresVaultState(_floresPairId(currentUser.nick, partner));
        if (vState.motto) { const el = document.getElementById('flores-couple-motto'); if (el) el.textContent = '“' + vState.motto + '”'; }
    } catch (e) {}
}

async function floresEditMotto(partner) {
    partner = _fP(partner); if (!partner) return;
    const newMotto = await showInputModal('Dedicatoria de pareja', 'Escribe una frase bonita para su tarjeta:', 'text');
    if (!newMotto || !newMotto.trim()) return;
    const motto = newMotto.trim().slice(0, 100);
    try {
        await _pushFloresVaultEvent(_floresPairId(currentUser.nick, partner), partner, { motto });
        const el = document.getElementById('flores-couple-motto');
        if (el) el.textContent = '“' + motto + '”';
        showToast('Dedicatoria actualizada 💕', '#f472b6');
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function loadFloresCouplesRanking() {
    const el = document.getElementById('flores-couples-ranking');
    if (!el || !window._db) return;
    try {
        const snap = await getCachedUsers();
        const seen = new Set(); const couples = [];
        snap.forEach(doc => {
            const u = doc.data(); const nick = u.nick || doc.id;
            const partner = u.pareja_with || u.parejaWith; const start = u.pareja_start_date || u.parejaStartDate;
            if (!partner) return;
            const pid = _floresPairId(nick, partner); if (seen.has(pid)) return; seen.add(pid);
            const days = getFloresDays(start);
            couples.push({ pair: [nick, partner].sort(), days, rank: getFloresRank(days) });
        });
        couples.sort((a, b) => b.days - a.days);
        if (!couples.length) { el.innerHTML = '<div class="empty-msg">Aún no hay parejas registradas en el clan.</div>'; return; }
        el.innerHTML = '<ol class="cp-rank-list">' + couples.slice(0, 10).map((c, i) => {
            const me = currentUser && c.pair.includes(currentUser.nick);
            return `<li class="${me ? 'is-me' : ''}" style="--rk:${c.rank.color}"><span class="cp-rank-pos">${i < 3 ? ['👑', '🥈', '🥉'][i] : i + 1}</span>
                <div class="cp-rank-names"><strong>${_fEsc(c.pair[0])} <i class="fa-solid fa-heart"></i> ${_fEsc(c.pair[1])}</strong><small>${c.rank.label}</small></div>
                <span class="cp-rank-days">${c.days} <small>días</small></span></li>`;
        }).join('') + '</ol>';
    } catch (e) { el.innerHTML = '<div class="empty-msg">No se pudo cargar el ranking.</div>'; }
}

/* ─────────── SOLICITUDES DE PAREJA (/api/flores) ─────────── */

function showFloresRequestModal(preselect) {
    document.getElementById('flores-request-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'flores-request-modal';
    modal.className = 'modal-overlay active cp-modal';
    modal.innerHTML = `
        <div class="modal-box cp-modal-box" role="dialog" aria-modal="true" aria-labelledby="cp-req-title">
            <div class="cp-modal-head"><div><div class="cp-kicker"><i class="fa-solid fa-heart"></i> Solicitud de pareja</div><h3 id="cp-req-title">¿A quién le declaras tu amor?</h3></div>
                <button class="cp-x" aria-label="Cerrar" onclick="closeFloresModal()"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="cp-search"><i class="fa-solid fa-magnifying-glass"></i><input class="form-control" id="flores-crush-search" placeholder="Buscar miembro del clan..." oninput="_floresFilterUsers(this.value)"></div>
            <div id="flores-crush-list" class="cp-user-list"><div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando usuarios...</div></div>
            <select id="flores-crush-select" hidden></select>
            <div class="cp-modal-foot">
                <button class="btn btn-secondary" onclick="closeFloresModal()">Cancelar</button>
                <button class="btn btn-primary" id="flores-req-send" disabled onclick="sendFloresRequest()"><i class="fa-solid fa-paper-plane"></i> Enviar solicitud</button>
            </div>
        </div>`;
    modal.addEventListener('click', e => { if (e.target === modal) closeFloresModal(); });
    document.body.appendChild(modal);
    loadFloresUserList(preselect);
}

async function loadFloresUserList(preselect) {
    const list = document.getElementById('flores-crush-list');
    if (!list || !window._db) return;
    try {
        const snap = await getCachedUsers();
        const users = [];
        snap.forEach(doc => {
            const u = doc.data(); const nick = u.nick || doc.id;
            if (!nick || nick === currentUser.nick) return;
            users.push({ nick, taken: !!(u.pareja_with || u.parejaWith), avatar: u.avatar });
        });
        users.sort((a, b) => (a.taken - b.taken) || a.nick.localeCompare(b.nick));
        list.innerHTML = users.length ? users.map(u => `
            <button type="button" class="cp-user ${u.taken ? 'is-taken' : ''}" data-nick="${_fEsc(u.nick)}" ${u.taken ? 'disabled' : ''} onclick="_floresSelectUser(this)">
                <img src="${_fEsc(_fAvatar(u.avatar))}" alt="" loading="lazy" onerror="this.src='assets/avatars/avt_gojo.jpg'">
                <span>${_fEsc(u.nick)}</span>${u.taken ? '<small>Con pareja</small>' : '<i class="fa-regular fa-heart"></i>'}
            </button>`).join('') : '<div class="empty-msg">No hay usuarios disponibles.</div>';
        if (preselect) {
            const b = [...list.querySelectorAll('.cp-user')].find(x => x.dataset.nick === preselect);
            if (b && !b.disabled) { _floresSelectUser(b); b.scrollIntoView({ block: 'nearest' }); }
        }
    } catch (e) { list.innerHTML = '<div class="empty-msg">Error al cargar usuarios.</div>'; }
}
function _floresFilterUsers(q) {
    q = String(q || '').toLowerCase();
    document.querySelectorAll('#flores-crush-list .cp-user').forEach(b => { b.hidden = !!q && !b.dataset.nick.toLowerCase().includes(q); });
}
function _floresSelectUser(btn) {
    document.querySelectorAll('#flores-crush-list .cp-user.is-selected').forEach(b => b.classList.remove('is-selected'));
    btn.classList.add('is-selected');
    const sel = document.getElementById('flores-crush-select');
    if (sel) sel.innerHTML = `<option value="${_fEsc(btn.dataset.nick)}" selected></option>`;
    const send = document.getElementById('flores-req-send');
    if (send) { send.disabled = false; send.innerHTML = `<i class="fa-solid fa-paper-plane"></i> Enviar a ${_fEsc(btn.dataset.nick)}`; }
}

async function sendFloresRequest(targetNick) {
    const target = targetNick || document.getElementById('flores-crush-select')?.value;
    if (!target || !currentUser) return;
    try {
        if (_fApiOk()) await apiFetch('POST', '/flores/request', { to: target });
        else await _floresPost(target, `[FLORES_REQ:pending] 💌 ${currentUser.nick} quiere ser tu pareja. Ve a Parejas para aceptarla.`);
        closeFloresModal();
        showToast(`Solicitud enviada a ${target} 💌`, '#ff69b4');
        if (window.PapuGiftFX) PapuGiftFX.play('flores_letter', { to: target, name: 'Solicitud de pareja', duration: 3200 });
        loadAndRenderIncomingRequests();
    } catch (e) { showToast(e.message || 'No se pudo enviar', '#ff4466'); }
}

/* Botón «solicitud» desde el perfil de otro usuario (index.html lo usa) */
function floresRequestFromProfile(nick) {
    if (!nick || !currentUser) return;
    if (currentUser.parejaWith) { showToast('Ya tienes pareja 💕', '#ff69b4'); return; }
    showFloresRequestModal(nick);
}

function closeFloresModal() { document.getElementById('flores-request-modal')?.remove(); }

async function loadPendingFloresRequests() {
    if (!currentUser) return [];
    const reqs = [];
    if (_fApiOk()) {
        try {
            const rows = await apiFetch('GET', '/flores/requests');
            (Array.isArray(rows) ? rows : []).forEach(r => reqs.push({ id: String(r.id), source: 'api', from: r.from_nick || r.fromNick, to: currentUser.nick, avatar: r.avatar, date: r.created_at ? new Date(r.created_at) : null }));
        } catch (e) {}
    }
    // Solicitudes antiguas guardadas como mensajes
    let hidden = new Set();
    try { hidden = new Set(JSON.parse(localStorage.getItem('flores_req_hidden_' + currentUser.nick) || '[]')); } catch (e) {}
    (await _floresMessages()).forEach(m => {
        if (m.to === currentUser.nick && m.txt.startsWith('[FLORES_REQ:pending]') && !hidden.has(m.id) && !reqs.some(r => r.from === m.from))
            reqs.push({ id: m.id, source: 'legacy', from: m.from, to: m.to, date: m.date });
    });
    return reqs;
}

function _floresHideLegacy(id) {
    const k = 'flores_req_hidden_' + currentUser.nick;
    let s = new Set(); try { s = new Set(JSON.parse(localStorage.getItem(k) || '[]')); } catch (e) {}
    s.add(String(id));
    localStorage.setItem(k, JSON.stringify([...s]));
}

async function acceptFloresRequest(requestId, source) {
    if (!currentUser) return;
    try {
        const reqs = await loadPendingFloresRequests();
        const req = reqs.find(r => String(r.id) === String(requestId) && (!source || r.source === source));
        if (!req) { showToast('Solicitud no encontrada', '#ff4466'); return; }
        if (req.source === 'legacy') {
            // Las solicitudes antiguas no existen en el servidor: le devolvemos una solicitud real.
            await apiFetch('POST', '/flores/request', { to: req.from });
            _floresHideLegacy(req.id);
            showToast(`Le enviamos tu «sí» a ${req.from}. Cuando lo acepte, serán pareja 💕`, '#ff69b4');
            loadAndRenderIncomingRequests();
            return;
        }
        const r = await apiFetch('POST', '/flores/accept/' + encodeURIComponent(req.id));
        currentUser.parejaWith = (r && r.partner) || req.from;
        currentUser.parejaStartDate = new Date().toISOString();
        window._cacheUsersTs = 0;
        floresNotify(req.from, '¡Solicitud aceptada! 💕', `${currentUser.nick} aceptó ser tu pareja. ¡Felicidades!`);
        if (window.PapuGiftFX) PapuGiftFX.play('flores_ring', { from: req.from, mode: 'received', name: '¡Ahora son pareja!', note: `${currentUser.nick} 💕 ${req.from}` });
        loadFloresPage();
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function rejectFloresRequest(requestId, source) {
    try {
        if (source === 'legacy') _floresHideLegacy(requestId);
        else await apiFetch('POST', '/flores/reject/' + encodeURIComponent(requestId));
        showToast('Solicitud rechazada', '#ff69b4');
        loadAndRenderIncomingRequests();
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

/* ─────────── ADMIN ASSIGN & FECHA ─────────── */

async function adminAssignCouple(user1, user2, startDate) {
    if (!window._db || !checkAdminPermission()) return;
    const iso = startDate || new Date().toISOString();
    try {
        await window._fbUpdateDoc(window._fbDoc(window._db, 'users', user1), { parejaWith: user2, parejaStartDate: iso });
        await window._fbUpdateDoc(window._fbDoc(window._db, 'users', user2), { parejaWith: user1, parejaStartDate: iso });
        if (typeof logAudit === 'function') logAudit(currentUser.nick, `Pareja asignada: ${user1} + ${user2}`);
        showToast(`${user1} y ${user2} ahora son pareja 💕`, '#ff69b4');
        loadFloresPage();
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

function showEditFloresDateModal() {
    document.getElementById('flores-date-modal')?.remove();
    const cur = (currentUser.parejaStartDate ? new Date(currentUser.parejaStartDate) : new Date()).toISOString().split('T')[0];
    const modal = document.createElement('div');
    modal.id = 'flores-date-modal';
    modal.className = 'modal-overlay active cp-modal';
    modal.innerHTML = `
        <div class="modal-box cp-modal-box" style="max-width:380px">
            <div class="cp-modal-head"><div><div class="cp-kicker"><i class="fa-solid fa-calendar"></i> Admin</div><h3>Fecha de inicio</h3></div></div>
            <input type="date" class="form-control" id="flores-date-input" value="${cur}">
            <div class="cp-modal-foot">
                <button class="btn btn-secondary" onclick="document.getElementById('flores-date-modal')?.remove()">Cancelar</button>
                <button class="btn btn-primary" onclick="saveFloresDate()">Guardar</button>
            </div>
        </div>`;
    document.body.appendChild(modal);
}

async function saveFloresDate(partner) {
    partner = _fP(partner);
    const val = document.getElementById('flores-date-input')?.value;
    if (!val || !partner) return;
    const newDate = new Date(val).toISOString();
    try {
        await apiFetch('PUT', '/flores/admin/couple-date', { nick: currentUser.nick, date: newDate });
        currentUser.parejaStartDate = newDate;
        document.getElementById('flores-date-modal')?.remove();
        showToast('Fecha actualizada ✓', '#00ffaa');
        loadFloresPage();
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

/* ─────────── CHAT & CARTAS ─────────── */

async function floresSendChat(partner) {
    partner = _fP(partner);
    if (!currentUser || !window._db || !partner) return;
    const input = document.getElementById('flores-chat-input');
    const msg = (input ? input.value : '').trim();
    if (!msg) return;
    try {
        if (input) input.value = '';
        await _floresPost(partner, `[FLORES_CHAT:${_floresPairId(currentUser.nick, partner)}] ` + msg);
        loadFloresChat(partner);
    } catch (e) { if (input) input.value = msg; showToast('Error: ' + e.message, '#ff4466'); }
}

async function loadFloresChat(partner) {
    partner = _fP(partner);
    const box = document.getElementById('flores-chat-messages');
    if (!box || !currentUser || !partner) return;
    if (window.PBCifrado && !document.getElementById('e2-pareja')) PBCifrado.pintarPareja(partner);
    try {
        const msgs = _floresParseTagged(await _floresMessages(), `[FLORES_CHAT:${_floresPairId(currentUser.nick, partner)}] `).sort((a, b) => a.date - b.date);
        const key = msgs.length + ':' + (msgs.length ? msgs[msgs.length - 1].id : '');
        if (box.dataset.key === key) return;
        box.dataset.key = key;
        let lastDay = '';
        box.innerHTML = msgs.length ? msgs.map(m => {
            const mine = m.from === currentUser.nick;
            const day = m.date.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short' });
            const sep = day !== lastDay ? `<div class="cp-chat-day"><span>${day}</span></div>` : ''; lastDay = day;
            return `${sep}<div class="cp-msg ${mine ? 'is-mine' : ''}"><div class="cp-bubble">${_fEsc(m.msg)}<time>${m.date.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}</time></div></div>`;
        }).join('') : '<div class="cp-chat-empty"><span>💬</span>Escríbele algo bonito a tu pareja</div>';
        box.scrollTop = box.scrollHeight;
    } catch (e) {}
}

function startFloresChatPolling(partner) {
    stopFloresChatPolling();
    let n = 0;
    _floresChatTimer = setInterval(() => {
        const p1 = document.getElementById('page-flores')?.classList.contains('active');
        const p2 = document.getElementById('page-pareja')?.classList.contains('active');
        if (!(p1 || p2) || !document.getElementById('flores-chat-messages') || document.hidden) return;
        n++;
        _floresInvalidate();
        loadFloresChat(partner);
        if (n % 2 === 0) loadFloresGifts(partner, true);
    }, 8000);
}
function stopFloresChatPolling() { if (_floresChatTimer) { clearInterval(_floresChatTimer); _floresChatTimer = null; } }

async function sendFloresLetter(partner) {
    partner = _fP(partner);
    if (!currentUser || !window._db || !partner) return;
    const input = document.getElementById('flores-letter-input');
    const msg = (input?.value || '').trim();
    if (!msg) { showToast('Escribe algo antes de enviar', '#ff4466'); return; }
    try {
        await _floresPost(partner, `[FLORES_LETTER:${_floresPairId(currentUser.nick, partner)}] ` + msg);
        input.value = '';
        if (window.PapuGiftFX) PapuGiftFX.play('flores_letter', { to: partner, name: 'Carta de amor', note: msg.length > 90 ? msg.slice(0, 90) + '…' : msg, duration: 3400 });
        else showToast('Carta enviada 💌', '#ff69b4');
        loadFloresLetters(partner);
        loadFloresTimeline(partner);
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function loadFloresLetters(partner) {
    partner = _fP(partner);
    const box = document.getElementById('flores-letters-list');
    if (!box || !currentUser || !partner) return;
    try {
        const letters = _floresParseTagged(await _floresMessages(), `[FLORES_LETTER:${_floresPairId(currentUser.nick, partner)}] `).filter(l => l.from && l.msg).sort((a, b) => b.date - a.date);
        if (letters.length >= 10) _unlockFloresAch('flores_letters_10');
        box.innerHTML = letters.length ? letters.slice(0, 12).map(l => {
            const mine = l.from === currentUser.nick;
            return `<article class="cp-letter ${mine ? 'is-mine' : ''}"><header><span>${mine ? 'Tú → ' + _fEsc(partner) : '💌 De ' + _fEsc(l.from)}</span><time>${_fAgo(l.date)}</time></header><p>${_fEsc(l.msg)}</p></article>`;
        }).join('') : '<div class="cp-chat-empty"><span>💌</span>Aún no hay cartas. ¡Escribe la primera!</div>';
    } catch (e) { box.innerHTML = '<div class="empty-msg">Error al cargar cartas</div>'; }
}

/* ─────────── BÓVEDA COMPARTIDA (servidor /api/vault) ─────────── */

async function loadFloresVault(partner) {
    partner = _fP(partner);
    const box = document.getElementById('flores-vault-info');
    if (!box || !currentUser || !partner) return;
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const [srv, legacy] = await Promise.all([_floresServerVault(partner, false), _getFloresVaultState(pairId)]);
        const balance = srv ? (parseFloat(srv.balance) || 0) : 0;
        const coupleSong = (srv && (srv.coupleSong || srv.couple_song)) || legacy.coupleSong || '';
        const ops = (srv && Array.isArray(srv.operations)) ? srv.operations : [];
        const pl = typeof papuPlaylist !== 'undefined' ? papuPlaylist : [];
        const songTrack = coupleSong ? pl.find(t => t.file === coupleSong) : null;
        const songOpts = '<option value="">Elige una canción…</option>' + pl.map(t => `<option value="${_fEsc(t.file)}" ${t.file === coupleSong ? 'selected' : ''}>${_fEsc(t.title)} — ${_fEsc(t.artist)}</option>`).join('');
        const goal = 1000000; const pct = Math.min(100, balance / goal * 100);
        if (balance >= goal) _unlockFloresAch('flores_vault_1m');
        box.innerHTML = `
            <div class="cp-vault">
                <div class="cp-vault-main">
                    <div class="cp-kicker"><i class="fa-solid fa-vault"></i> Bóveda compartida</div>
                    <div class="cp-vault-bal">${_fMoney(balance)} <small>PPC</small></div>
                    <div class="cp-vault-goal"><div class="cp-progress-bar"><span style="width:${pct}%"></span></div><small>${pct >= 100 ? '🏆 ¡Bóveda millonaria!' : `Meta: ${_fMoney(goal)} PPC (${pct.toFixed(1)}%)`}</small></div>
                    <div class="cp-vault-btns">
                        <button class="btn btn-primary" onclick="floresDeposit()"><i class="fa-solid fa-arrow-down"></i> Depositar</button>
                        <button class="btn btn-secondary" onclick="floresWithdraw()"><i class="fa-solid fa-arrow-up"></i> Retirar</button>
                    </div>
                    <p class="cp-muted">Retiros mayores a ${_fMoney(FLORES_WITHDRAW_APPROVAL_THRESHOLD)} PPC necesitan la aprobación de ${_fEsc(partner)}.</p>
                    ${!srv ? '<p class="cp-muted"><i class="fa-solid fa-circle-info"></i> La bóveda se crea con el primer depósito.</p>' : ''}
                    ${legacy.balance > 0 ? `<p class="cp-legacy"><i class="fa-solid fa-clock-rotate-left"></i> Registro de la bóveda anterior: ${_fMoney(legacy.balance)} PPC. Un admin puede pasarlo a esta bóveda (migración de una sola vez).</p>` : ''}
                </div>
                <div class="cp-vault-side">
                    <div class="cp-song">
                        <div class="cp-song-head"><span class="cp-song-disc ${songTrack ? 'is-on' : ''}">🎵</span><div><small>Nuestra canción</small><strong>${songTrack ? _fEsc(songTrack.title) : 'Sin elegir'}</strong>${songTrack ? `<small>${_fEsc(songTrack.artist)}</small>` : ''}</div></div>
                        <div class="cp-song-row">
                            <select id="flores-couple-song-select" class="form-control" aria-label="Canción de pareja">${songOpts}</select>
                            <button class="btn btn-secondary" onclick="floresSetCoupleSong()" title="Guardar canción" aria-label="Guardar canción"><i class="fa-solid fa-floppy-disk"></i></button>
                            ${songTrack ? `<button class="btn btn-primary" onclick="if(typeof playTrackByFile==='function') playTrackByFile(document.getElementById('flores-couple-song-select').value)" title="Reproducir" aria-label="Reproducir"><i class="fa-solid fa-play"></i></button>` : ''}
                        </div>
                    </div>
                    <h4 class="cp-sub-h">Movimientos</h4>
                    <ul class="cp-ops">${ops.length ? ops.slice(0, 8).map(o => {
                        const dep = /deposit/i.test(o.type);
                        return `<li class="${dep ? 'is-in' : 'is-out'}"><i class="fa-solid ${dep ? 'fa-arrow-down' : 'fa-arrow-up'}"></i><div><strong>${_fEsc(o.nick)}</strong><small>${o.note ? _fEsc(o.note) + ' · ' : ''}${o.created_at ? _fAgo(new Date(o.created_at)) : ''}</small></div><b>${dep ? '+' : '−'}${_fMoney(o.amount)}</b></li>`;
                    }).join('') : '<li class="cp-empty-li">Sin movimientos todavía</li>'}</ul>
                </div>
            </div>`;
        renderPendingWithdrawalBanner(srv ? srv.id : null, partner);
    } catch (e) {
        box.innerHTML = '<div class="empty-msg" style="color:var(--danger);">Error al cargar bóveda</div>';
    }
}

async function renderPendingWithdrawalBanner(vaultId, partner) {
    const el = document.getElementById('flores-pending-withdrawals');
    if (!el) return;
    if (!vaultId || !_fApiOk()) { el.innerHTML = ''; return; }
    let list = [];
    try { const path = '/vault/' + encodeURIComponent(vaultId) + '/withdraw-requests'; if (window._apiCache) delete window._apiCache['GET:' + path]; list = await apiFetch('GET', path) || []; } catch (e) {}
    el.innerHTML = list.map(w => {
        const amt = _fMoney(w.amount); const mine = w.from_nick === currentUser.nick;
        if (w.status === 'pending' && !mine) return `<div class="cp-banner is-gold"><div><strong>🔐 Solicitud de retiro</strong> ${_fEsc(w.from_nick)} quiere retirar <b>${amt} PPC</b> de la bóveda.</div>
            <div class="cp-banner-btns"><button class="btn btn-primary" onclick="floresRespondWithdraw(null,true,${Number(w.id)})">Aprobar</button><button class="btn btn-secondary" onclick="floresRespondWithdraw(null,false,${Number(w.id)})">Rechazar</button></div></div>`;
        if (w.status === 'pending') return `<div class="cp-banner"><div><strong>⏳ Esperando aprobación</strong> Pediste retirar <b>${amt} PPC</b>. ${_fEsc(partner)} debe aprobarlo.</div></div>`;
        if (w.status === 'approved' && mine) return `<div class="cp-banner is-ok"><div><strong>✅ Retiro aprobado</strong> ${_fEsc(w.decided_by || partner)} aprobó tu retiro de <b>${amt} PPC</b>.</div>
            <div class="cp-banner-btns"><button class="btn btn-primary" onclick="floresCompleteWithdraw(null,${Number(w.id)},${Number(w.amount)})">Cobrar ahora</button></div></div>`;
        return '';
    }).join('');
}

async function floresSetCoupleSong(partner) {
    partner = _fP(partner);
    const file = document.getElementById('flores-couple-song-select')?.value;
    if (!file || !partner) return;
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const srv = await _floresServerVault(partner, true);
        if (srv) await apiFetch('PUT', '/vault/' + encodeURIComponent(pairId), { coupleSong: file });
        else await _pushFloresVaultEvent(pairId, partner, { coupleSong: file });
        showToast('💕 Canción de pareja guardada', '#ff69b4');
        loadFloresVault(partner);
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function floresDeposit(partner) {
    partner = _fP(partner);
    if (!currentUser || !partner) return;
    const amt = Math.floor(parseFloat(await showInputModal('Depositar en la bóveda', 'Cantidad de PPC a depositar:', 'number')) || 0);
    if (amt <= 0) return;
    try {
        const srv = await _floresServerVault(partner, true);
        if (!srv) throw new Error('No se pudo abrir la bóveda');
        const r = await apiFetch('POST', '/vault/deposit', { vaultId: srv.id, amount: amt, note: `Bóveda de pareja con ${partner}` });
        _fRefreshBalance(_fMyBalance() - amt);
        showToast(`Depositaste ${_fMoney(amt)} PPC 💕`, '#00ffaa');
        if (r && r.vaultBalance >= 1000000) _unlockFloresAch('flores_vault_1m');
        loadFloresVault(partner); loadFloresTimeline(partner);
        if (window.loadDashboard) window.loadDashboard();
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function floresWithdraw(partner) {
    partner = _fP(partner);
    if (!currentUser || !partner) return;
    const amt = Math.floor(parseFloat(await showInputModal('Retirar de la bóveda', 'Cantidad de PPC a retirar:', 'number')) || 0);
    if (amt <= 0) return;
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const srv = await _floresServerVault(partner, false);
        if (!srv || (parseFloat(srv.balance) || 0) < amt) { showToast('La bóveda no tiene suficiente saldo', '#ff4466'); return; }
        if (amt > FLORES_WITHDRAW_APPROVAL_THRESHOLD) {
            await apiFetch('POST', '/vault/withdraw-request', { vaultId: srv.id, amount: amt });
            showToast(`Solicitud enviada a ${partner} (retiros > 100k requieren aprobación) 🔐`, '#fbbf24');
            loadFloresVault(partner);
            return;
        }
        await apiFetch('POST', '/vault/withdraw', { vaultId: srv.id, amount: amt, note: `Retiro bóveda con ${partner}` });
        _fRefreshBalance(_fMyBalance() + amt);
        showToast(`Retiraste ${_fMoney(amt)} PPC ✓`, '#00ffaa');
        loadFloresVault(partner); loadFloresTimeline(partner);
        if (window.loadDashboard) window.loadDashboard();
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function floresRespondWithdraw(partner, approve, requestId) {
    partner = _fP(partner);
    try {
        await apiFetch('POST', '/vault/withdraw-requests/' + encodeURIComponent(requestId) + '/decide', { approve: !!approve });
        showToast(approve ? 'Retiro aprobado ✓' : 'Retiro rechazado', approve ? '#00ffaa' : '#ff4466');
        loadFloresVault(partner);
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function floresCompleteWithdraw(partner, requestId, amount) {
    partner = _fP(partner);
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        await apiFetch('POST', '/vault/withdraw', { vaultId: pairId, amount: Number(amount), requestId: Number(requestId), note: 'Retiro aprobado por tu pareja' });
        _fRefreshBalance(_fMyBalance() + Number(amount));
        showToast(`Retiraste ${_fMoney(amount)} PPC ✓`, '#00ffaa');
        loadFloresVault(partner); loadFloresTimeline(partner);
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

/* ─────────── REGALOS ROMÁNTICOS ─────────── */

let _floresPicked = null;
function showFloresGiftsModal(partner, preselect) {
    partner = _fP(partner);
    if (!partner) return;
    document.getElementById('flores-gifts-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'flores-gifts-modal';
    modal.className = 'modal-overlay active cp-modal';
    modal.innerHTML = `
        <div class="modal-box cp-modal-box cp-gift-modal" role="dialog" aria-modal="true" aria-labelledby="cp-gift-title">
            <div class="cp-modal-head"><div><div class="cp-kicker"><i class="fa-solid fa-gift"></i> Regalo para ${_fEsc(partner)}</div><h3 id="cp-gift-title">Elige un detalle</h3></div>
                <div class="cp-wallet"><small>Tu saldo</small><b>${_fMoney(_fMyBalance())} PPC</b></div>
                <button class="cp-x" aria-label="Cerrar" onclick="closeFloresGiftsModal()"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="cp-gift-grid is-picker" role="radiogroup">${FLORES_GIFTS.map(g => _floresGiftCardHTML(g, true)).join('')}</div>
            <label class="cp-note"><span><i class="fa-solid fa-pen"></i> Nota (opcional)</span><input class="form-control" id="flores-gift-note" maxlength="80" placeholder="Para la persona más bonita del clan 💕"></label>
            <div class="cp-modal-foot">
                <button class="btn btn-secondary" id="flores-gift-preview" disabled onclick="_floresPicked && window.PapuGiftFX && PapuGiftFX.play(_floresPicked,{to:_floresPartner,mode:'sent',duration:4200,note:document.getElementById('flores-gift-note').value})"><i class="fa-solid fa-play"></i> Vista previa</button>
                <button class="btn btn-primary" id="flores-gift-send" disabled onclick="floresSendGift(null,_floresPicked)"><i class="fa-solid fa-paper-plane"></i> Enviar</button>
            </div>
        </div>`;
    modal.addEventListener('click', e => { if (e.target === modal) closeFloresGiftsModal(); });
    document.body.appendChild(modal);
    _floresPicked = null;
    if (preselect) _floresPickGift(preselect);
}

function _floresPickGift(id) {
    const g = FLORES_GIFTS.find(x => x.id === id); if (!g) return;
    _floresPicked = id;
    document.querySelectorAll('#flores-gifts-modal .cp-gift').forEach(c => { const on = c.dataset.gift === id; c.classList.toggle('is-selected', on); c.setAttribute('aria-checked', on ? 'true' : 'false'); });
    const afford = _fMyBalance() >= g.price;
    const send = document.getElementById('flores-gift-send');
    const prev = document.getElementById('flores-gift-preview');
    if (prev) prev.disabled = false;
    if (send) { send.disabled = !afford; send.innerHTML = afford ? `<i class="fa-solid fa-paper-plane"></i> Enviar · ${_fMoney(g.price)} PPC` : '<i class="fa-solid fa-lock"></i> Saldo insuficiente'; }
}

function closeFloresGiftsModal() { document.getElementById('flores-gifts-modal')?.remove(); }

async function floresSendGift(partner, giftId) {
    partner = _fP(partner);
    const gift = FLORES_GIFTS.find(g => g.id === giftId);
    if (!gift || !currentUser || !window._db || !partner) return;
    const note = (document.getElementById('flores-gift-note')?.value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const btn = document.getElementById('flores-gift-send');
    try {
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Enviando…'; }
        // Pago validado en el servidor (saldo suficiente + registro de transacción)
        const r = await apiFetch('POST', '/bank/burn', { from: currentUser.nick, amount: gift.price, note: `Regalo de pareja: ${gift.name} para ${partner}` });
        await _floresPost(partner, `[FLORES_GIFT:${_floresPairId(currentUser.nick, partner)}:${gift.id}] ${gift.name}` + (note ? '\n' + note : ''));
        _fRefreshBalance(r && r.newBalance != null ? r.newBalance : _fMyBalance() - gift.price);
        closeFloresGiftsModal();
        if (window.PapuGiftFX) PapuGiftFX.play(gift.id, { from: currentUser.nick, to: partner, mode: 'sent', note });
        else showToast(`Enviaste ${gift.name} a ${partner} 🎁`, '#ff69b4');
        _unlockFloresAch('flores_donor');
        loadFloresGifts(partner); loadFloresTimeline(partner); loadFloresLoveMeter(partner, getFloresDays(currentUser.parejaStartDate));
    } catch (e) {
        showToast(/saldo/i.test(e.message) ? 'No tienes suficientes PPC' : 'Error: ' + e.message, '#ff4466');
        if (btn) _floresPickGift(giftId);
    }
}

async function loadFloresGifts(partner, checkReceived) {
    partner = _fP(partner);
    const box = document.getElementById('flores-gifts-list');
    if (!box || !currentUser || !partner) return;
    try {
        const gifts = _floresParseGifts(await _floresMessages(), _floresPairId(currentUser.nick, partner));
        const sent = gifts.filter(g => g.from === currentUser.nick), recv = gifts.filter(g => g.from !== currentUser.nick);
        const spent = sent.reduce((a, g) => a + g.price, 0);
        const counts = {}; gifts.forEach(g => { counts[g.giftId] = (counts[g.giftId] || 0) + 1; });
        const favId = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
        const fav = FLORES_GIFTS.find(g => g.id === favId);
        const stats = document.getElementById('flores-gift-stats');
        if (stats) stats.innerHTML = `
            <div><small>Enviados</small><b>${sent.length}</b></div><div><small>Recibidos</small><b>${recv.length}</b></div>
            <div><small>PPC en detalles</small><b>${_fMoney(spent)}</b></div><div><small>Favorito</small><b>${fav ? `<img src="${_fGiftIcon(fav.id)}" alt=""> ${fav.name}` : '—'}</b></div>`;
        box.innerHTML = gifts.length ? '<ul class="cp-gift-hist">' + gifts.slice(0, 15).map(g => {
            const mine = g.from === currentUser.nick;
            return `<li class="${mine ? 'is-sent' : 'is-recv'}" style="--g:${g.color}"><img src="${_fGiftIcon(g.giftId)}" alt="">
                <div><strong>${_fEsc(g.name)}</strong><small>${mine ? 'Enviado a ' + _fEsc(partner) : 'De ' + _fEsc(g.from)} · ${_fAgo(g.date)}</small>${g.note ? `<em>“${_fEsc(g.note)}”</em>` : ''}</div>
                <button class="cp-replay" title="Repetir animación" aria-label="Repetir animación" data-gid="${_fEsc(g.giftId)}" data-from="${_fEsc(g.from)}" data-note="${_fEsc(g.note)}" onclick="window.PapuGiftFX && PapuGiftFX.play(this.dataset.gid,{from:this.dataset.from,to:_floresPartner,mode:this.dataset.from===currentUser.nick?'sent':'received',note:this.dataset.note,duration:4200})"><i class="fa-solid fa-play"></i></button></li>`;
        }).join('') + '</ul>' : '<div class="cp-chat-empty"><span>🎁</span>Aún no hay regalos. ¡Sorprende a tu pareja!</div>';

        // Animación automática al recibir un regalo nuevo
        if (checkReceived && recv.length && window.PapuGiftFX) {
            const k = 'flores_gift_seen_' + currentUser.nick;
            const seen = parseInt(localStorage.getItem(k) || '0', 10);
            const newest = recv[0];
            const t = newest.date.getTime();
            const fresh = seen ? t > seen : (Date.now() - t < FLORES_DAY);
            localStorage.setItem(k, String(Math.max(seen, t)));
            const active = document.getElementById('page-pareja')?.classList.contains('active') || document.getElementById('page-flores')?.classList.contains('active');
            if (fresh && active && !document.querySelector('.gfx-overlay')) {
                const n = recv.filter(g => g.date.getTime() > seen).length;
                PapuGiftFX.play(newest.giftId, { from: newest.from, mode: 'received', note: newest.note });
                if (n > 1) showToast(`Tienes ${n} regalos nuevos 🎁`, '#ff69b4');
            }
        }
    } catch (e) {}
}

/* ─────────── NUESTRA HISTORIA (línea de tiempo) ─────────── */

async function loadFloresTimeline(partner, startDate) {
    partner = _fP(partner);
    const box = document.getElementById('flores-timeline');
    if (!box || !partner) return;
    startDate = startDate || currentUser.parejaStartDate;
    const pairId = _floresPairId(currentUser.nick, partner);
    const [msgs, srv] = await Promise.all([_floresMessages(), _floresServerVault(partner, false)]);
    const ev = [];
    _floresParseGifts(msgs, pairId).forEach(g => ev.push({ date: g.date, ic: `<img src="${_fGiftIcon(g.giftId)}" alt="">`, cls: 'gift', t: `${_fEsc(g.from)} regaló ${_fEsc(g.name)}`, s: g.note ? '“' + _fEsc(g.note) + '”' : '' }));
    _floresParseTagged(msgs, `[FLORES_LETTER:${pairId}] `).forEach(l => ev.push({ date: l.date, ic: '💌', cls: 'letter', t: `${_fEsc(l.from)} escribió una carta`, s: _fEsc(l.msg.length > 110 ? l.msg.slice(0, 110) + '…' : l.msg) }));
    ((srv && srv.operations) || []).forEach(o => { const dep = /deposit/i.test(o.type); ev.push({ date: new Date(o.created_at), ic: dep ? '🏦' : '💸', cls: 'vault', t: `${_fEsc(o.nick)} ${dep ? 'depositó' : 'retiró'} ${_fMoney(o.amount)} PPC`, s: _fEsc(o.note || '') }); });
    const start = new Date(startDate);
    if (!isNaN(start.getTime())) {
        ev.push({ date: start, ic: '💞', cls: 'start', t: 'Empezó nuestra historia', s: formatFloresDate(startDate) });
        FLORES_RANKS.forEach(r => { if (r.days > 0) { const d = new Date(start.getTime() + r.days * FLORES_DAY); if (d <= new Date()) ev.push({ date: d, ic: r.emoji, cls: 'rank', t: `Subieron a ${r.label}`, s: `${r.days} días juntos` }); } });
    }
    ev.sort((a, b) => b.date - a.date);
    box.innerHTML = ev.length ? '<ol class="cp-timeline">' + ev.slice(0, 40).map(e => `<li class="is-${e.cls}"><span class="cp-tl-ic">${e.ic}</span><div><strong>${e.t}</strong>${e.s ? `<p>${e.s}</p>` : ''}<time>${e.date.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })}</time></div></li>`).join('') + '</ol>' : '<div class="empty-msg">Aún no hay momentos guardados.</div>';
}

/* ─────────── BONUS, CUMPLEAÑOS, LOGROS Y RUPTURA ─────────── */

async function claimFloresDailyBonus() {
    if (!currentUser || !window._db || !currentUser.parejaWith) return;
    const today = new Date().toISOString().split('T')[0];
    const lsKey = `flores_daily_${currentUser.nick}`;
    if (localStorage.getItem(lsKey) === today) { showToast('Ya reclamaste el bonus de pareja hoy', '#ffaa00'); return; }
    const r = await _floresClaim('/flores/bonus/daily');
    if (!r.ok) { if (r.already) localStorage.setItem(lsKey, today); showToast(r.already ? 'Ya reclamaste el bonus de pareja (cada 24 h)' : r.msg, '#ffaa00'); return; }
    localStorage.setItem(lsKey, today);
    showToast(`+${_fMoney(r.amount)} PPC Bonus de Pareja 💕`, '#00ffaa');
    if (window.loadDashboard) window.loadDashboard();
}

async function loadFloresPartnerBirthday(partner) {
    const el = document.getElementById('flores-birthday-info');
    if (!el || !window._db) return;
    try {
        const pSnap = await window._fbGetDoc(window._fbDoc(window._db, 'users', partner));
        const bdRaw = pSnap.exists() && (pSnap.data().birthday || pSnap.data().cumple);
        if (!bdRaw) { el.innerHTML = ''; return; }
        const bd = new Date(bdRaw); if (isNaN(bd.getTime())) { el.innerHTML = ''; return; }
        const now = new Date(); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const next = new Date(now.getFullYear(), bd.getUTCMonth(), bd.getUTCDate());
        if (next < today) next.setFullYear(now.getFullYear() + 1);
        const left = Math.round((next - today) / FLORES_DAY);
        const li = document.getElementById('flores-anniv-bday');
        if (li) { li.hidden = false; li.innerHTML = `<span class="cp-anniv-ic">🎂</span><div><strong>Cumpleaños de ${_fEsc(partner)}</strong><small>${next.toLocaleDateString('es', { day: 'numeric', month: 'long' })}</small></div><span class="cp-anniv-left"><b>${left}</b>${left === 1 ? 'día' : 'días'}</span>`; }
        if (left !== 0) { el.innerHTML = ''; return; }
        const claimed = localStorage.getItem(`flores_bday_${currentUser.nick}_${now.getFullYear()}`) === '1';
        el.innerHTML = `<div class="cp-banner is-pink"><div><strong>🎂 ¡Hoy es el cumpleaños de ${_fEsc(partner)}!</strong> Mándale un regalo especial.</div>
            <div class="cp-banner-btns"><button class="btn btn-primary" onclick="showFloresGiftsModal()">🎁 Regalar</button>${claimed ? '' : `<button class="btn btn-secondary" onclick="claimFloresPartnerBirthday()">🎉 Celebrar (+${_fMoney(FLORES_PARTNER_BIRTHDAY_BONUS)})</button>`}</div></div>`;
    } catch (e) {}
}

async function claimFloresPartnerBirthday(partner) {
    partner = _fP(partner);
    const lsKey = `flores_bday_${currentUser.nick}_${new Date().getFullYear()}`;
    if (localStorage.getItem(lsKey) === '1') return;
    if (window.PapuGiftFX) PapuGiftFX.play('flores_chocolates', { to: partner, name: '¡Feliz cumpleaños!', duration: 3800 });
    const r = await _floresClaim('/flores/bonus/birthday');
    if (!r.ok) { if (r.already) localStorage.setItem(lsKey, '1'); showToast(r.already ? 'Ya celebraste este cumpleaños 🎂' : r.msg, '#ffaa00'); loadFloresPartnerBirthday(partner); return; }
    localStorage.setItem(lsKey, '1');
    showToast(`🎂 +${_fMoney(FLORES_PARTNER_BIRTHDAY_BONUS)} PPC`, '#ff69b4');
    loadFloresPartnerBirthday(partner);
}

function _getFloresAchSet() {
    if (!currentUser) return new Set();
    try { return new Set(JSON.parse(localStorage.getItem(`flores_ach_${currentUser.nick}`) || '[]')); } catch (e) { return new Set(); }
}

async function _unlockFloresAch(id) {
    if (!currentUser) return;
    const set = _getFloresAchSet();
    if (set.has(id)) return;
    const ach = FLORES_ACHIEVEMENTS.find(a => a.id === id);
    if (!ach || !_fApiOk()) return;
    const r = await _floresClaim('/flores/achievements/' + encodeURIComponent(id) + '/claim');
    if (!r.ok && !r.already) return; // aún no cumple los requisitos (el servidor los verifica)
    set.add(id);
    localStorage.setItem(`flores_ach_${currentUser.nick}`, JSON.stringify([...set]));
    if (r.ok) showToast(`🏆 Logro de pareja: ${ach.name} (+${_fMoney(ach.reward)} PPC)`, '#ffd700');
    renderFloresAchievementsUI();
}

async function checkFloresAchievements() {
    if (!currentUser || !currentUser.parejaWith) return;
    const days = getFloresDays(currentUser.parejaStartDate);
    // Sincroniza con lo ya cobrado en el servidor
    try {
        const cl = await apiFetch('GET', '/flores/claims?_=' + Date.now());
        if (cl && Array.isArray(cl.achievements)) {
            const set = _getFloresAchSet(); cl.achievements.forEach(a => set.add(a));
            localStorage.setItem(`flores_ach_${currentUser.nick}`, JSON.stringify([...set]));
            if (cl.nextDaily) localStorage.setItem(`flores_daily_${currentUser.nick}`, new Date().toISOString().split('T')[0]);
        }
    } catch (e) {}
    const ids = ['flores_first', 'flores_donor'];
    if (days >= 30) ids.push('flores_30d');
    if (days >= 90) ids.push('flores_90d');
    if (days >= 180) ids.push('flores_180d');
    if (days >= 365) ids.push('flores_365d');
    for (const id of ids) await _unlockFloresAch(id);
    renderFloresAchievementsUI();
}

function renderFloresAchievementsUI() {
    const el = document.getElementById('flores-achievements-list');
    if (!el) return;
    const unlocked = _getFloresAchSet();
    el.innerHTML = FLORES_ACHIEVEMENTS.map(a => {
        const ok = unlocked.has(a.id);
        return `<div class="cp-ach ${ok ? 'is-ok' : ''}"><span class="cp-ach-ic"><i class="${a.icon}"></i></span><div><strong>${a.name}</strong><small>${a.desc}</small></div><span class="cp-ach-state">${ok ? '<i class="fa-solid fa-check"></i>' : '<i class="fa-solid fa-lock"></i>'}</span></div>`;
    }).join('');
}

async function floresNotify(to, title, body) {
    if (!window._db || !to) return;
    try {
        const msgText = `${title}: ${body}`;
        await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
            from: currentUser ? currentUser.nick : 'Sistema', fromNick: currentUser ? currentUser.nick : 'Sistema',
            to, toNick: to, msg: msgText, text: msgText, timestamp: window._fbServerTimestamp(), read: false
        });
    } catch (e) {}
}

async function floresDivorce() {
    if (!currentUser || !currentUser.parejaWith) return;
    const partner = currentUser.parejaWith;
    const ok = await showConfirm('💔 Terminar relación', `¿Seguro que quieres separarte de <b>${_fEsc(partner)}</b>? Tu mitad de la bóveda compartida pasará a tu cuenta.`);
    if (!ok) return;
    try {
        const srv = await _floresServerVault(partner, false);
        const bal = srv ? (parseFloat(srv.balance) || 0) : 0;
        const half = Math.floor(bal / 2);
        if (half > 0) await apiFetch('POST', '/vault/withdraw', { vaultId: srv.id, amount: half, note: 'Reparto 50/50 por ruptura' });
        await apiFetch('DELETE', '/flores/break');
        floresNotify(partner, '💔 Relación terminada', `${currentUser.nick} terminó la relación.${bal > 0 ? ' Tu mitad de la bóveda sigue disponible en Bóvedas.' : ''}`);
        currentUser.parejaWith = null;
        currentUser.parejaStartDate = null;
        _floresPartner = null;
        window._cacheUsersTs = 0;
        showToast('Se terminó la relación 💔', '#ff4466');
        loadFloresPage();
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}
