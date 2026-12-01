/* ═══════════════════════════════════════════════════════════
   NOBLEZA DE LAS FLORES 2.0 — Sistema Completo de Parejas
   100% compatible con REST API (/users, /bank_accounts, /messages, /vaults)
   ═══════════════════════════════════════════════════════════ */

const FLORES_RANKS = [
    { key: 'enamorados',    label: 'Enamorados',    days: 0,   color: '#ff69b4', icon: 'fa-solid fa-heart',        bonus: 50 },
    { key: 'comprometidos', label: 'Comprometidos', days: 30,  color: '#f472b6', icon: 'fa-solid fa-ring',         bonus: 150 },
    { key: 'almas_gemelas', label: 'Almas Gemelas', days: 90,  color: '#d946ef', icon: 'fa-solid fa-heart-pulse',  bonus: 350 },
    { key: 'matrimonio',    label: 'Matrimonio',    days: 180, color: '#a855f7', icon: 'fa-solid fa-gem',          bonus: 700 },
    { key: 'eternos',       label: 'Eternos',       days: 365, color: '#fbbf24', icon: 'fa-solid fa-crown',        bonus: 1500 }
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
    { id: 'flores_flowers',    name: 'Ramo de Flores',     icon: 'fa-solid fa-fan',        color: '#ff69b4', price: 5000 },
    { id: 'flores_chocolates', name: 'Caja de Chocolates', icon: 'fa-solid fa-candy-cane', color: '#a16207', price: 12000 },
    { id: 'flores_peluche',    name: 'Peluche Kawaii',     icon: 'fa-solid fa-paw',        color: '#a78bfa', price: 30000 },
    { id: 'flores_ring',       name: 'Anillo de Promesa',  icon: 'fa-solid fa-ring',       color: '#fbbf24', price: 100000 },
    { id: 'flores_crown',      name: 'Corona Real',        icon: 'fa-solid fa-crown',      color: '#f59e0b', price: 500000 },
    { id: 'flores_island',     name: 'Isla Privada',       icon: 'fa-solid fa-umbrella-beach', color: '#00d4ff', price: 2000000 }
];

const FLORES_WITHDRAW_APPROVAL_THRESHOLD = 100000;
const FLORES_PARTNER_BIRTHDAY_BONUS = 15000;

let _floresActiveContainerId = 'flores-container';
let _floresActiveTab = 'chat';
let _floresChatTimer = null;

function _floresPairId(a, b) {
    return [String(a || ''), String(b || '')].sort().join('_');
}

async function _getFloresVaultState(pairId) {
    const state = { balance: 0, motto: '', coupleSong: '', pendingWithdrawal: null };
    if (!window._db) return state;
    try {
        const tag = `[FLORES_VAULT_OP:${pairId}] `;
        const snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
        const events = [];
        snap.forEach(d => {
            const x = d.data();
            const txt = String(x.msg || x.text || '');
            if (!txt.startsWith(tag)) return;
            try {
                const payload = JSON.parse(txt.slice(tag.length));
                const dt = x.createdAt || x.created_at || x.timestamp;
                events.push({ ts: dt ? new Date(dt).getTime() : 0, payload });
            } catch (e) {}
        });
        events.sort((a, b) => a.ts - b.ts);
        for (const ev of events) {
            const p = ev.payload || {};
            if (typeof p.delta === 'number') state.balance = Math.max(0, state.balance + p.delta);
            if (p.setBalance !== undefined) state.balance = Math.max(0, Number(p.setBalance) || 0);
            if (p.motto !== undefined) state.motto = p.motto;
            if (p.coupleSong !== undefined) state.coupleSong = p.coupleSong;
            if (p.pendingWithdrawal !== undefined) state.pendingWithdrawal = p.pendingWithdrawal;
        }
    } catch (e) {}
    return state;
}

async function _pushFloresVaultEvent(pairId, partner, payload) {
    const tag = `[FLORES_VAULT_OP:${pairId}] `;
    const body = tag + JSON.stringify(payload);
    await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
        from: currentUser.nick,
        fromNick: currentUser.nick,
        to: partner || currentUser.nick,
        toNick: partner || currentUser.nick,
        msg: body,
        text: body,
        timestamp: window._fbServerTimestamp(),
        read: true
    });
}

function getFloresDays(startDate) {
    if (!startDate) return 0;
    const start = new Date(startDate);
    if (isNaN(start.getTime())) return 0;
    return Math.max(0, Math.floor((Date.now() - start.getTime()) / (1000 * 60 * 60 * 24)));
}

function getFloresRank(days) {
    let current = FLORES_RANKS[0];
    for (const r of FLORES_RANKS) {
        if (days >= r.days) current = r;
    }
    return current;
}

function getFloresRankByKey(key) {
    return FLORES_RANKS.find(r => r.key === key) || FLORES_RANKS[0];
}

function formatFloresDate(startDate) {
    if (!startDate) return 'Desconocido';
    const d = new Date(startDate);
    return isNaN(d.getTime()) ? 'Desconocido' : d.toLocaleDateString('es');
}

/* ─────────── CARGA PRINCIPAL ─────────── */

async function loadFloresPage(containerId) {
    if (!currentUser || !window._db) return;
    if (containerId) _floresActiveContainerId = containerId;
    const container = document.getElementById(_floresActiveContainerId) || document.getElementById('flores-container');
    if (!container) return;

    stopFloresChatPolling();

    try {
        const userSnap = await window._fbGetDoc(window._fbDoc(window._db, 'users', currentUser.nick));
        const userData = userSnap.exists() ? userSnap.data() : {};
        const partner = userData.parejaWith || userData.pareja_with || null;
        const startDate = userData.parejaStartDate || userData.pareja_start_date || null;

        currentUser.parejaWith = partner;
        currentUser.parejaStartDate = startDate;

        if (!partner) {
            renderFloresEmpty(container);
            return;
        }

        const days = getFloresDays(startDate);
        const rank = getFloresRank(days);
        const nextRank = FLORES_RANKS.find(r => r.days > days);

        renderFloresPartner(container, partner, days, rank, nextRank, startDate);
        startFloresChatPolling(partner);
        checkFloresAchievements(partner);
    } catch (e) {
        console.error('Error loading flores:', e);
        container.innerHTML = '<div class="empty-msg" style="color:var(--danger)">Error al cargar sistema de parejas</div>';
    }
}

/* ─────────── VISTA SIN PAREJA ─────────── */

function renderFloresEmpty(container) {
    container.innerHTML = `
        <div class="glass-card text-center" style="padding:40px 24px;max-width:560px;margin:0 auto 20px auto;border-color:rgba(255,105,180,0.35);background:linear-gradient(135deg,rgba(255,105,180,0.08),rgba(0,0,0,0));">
            <div style="font-size:52px;margin-bottom:14px;color:#ff69b4;"><i class="fa-solid fa-heart-circle-plus"></i></div>
            <h2 style="font-family:'Orbitron',sans-serif;color:#ff69b4;margin-bottom:8px;">Nobleza de las Flores</h2>
            <p style="font-size:12px;color:var(--text-muted);margin-bottom:20px;">Envía una solicitud de pareja a otro miembro del clan para desbloquear chat privado, cartas de amor, bóveda conjunta y recompensas.</p>
            <button class="btn btn-primary" onclick="showFloresRequestModal()" style="padding:10px 22px;">
                <i class="fa-solid fa-paper-plane"></i> Enviar Solicitud de Pareja
            </button>
        </div>
        <div id="flores-incoming-requests" style="max-width:720px;margin:0 auto 20px auto;"></div>
        <div class="glass-card" style="max-width:720px;margin:0 auto;">
            <h3 style="font-family:'Orbitron',sans-serif;color:var(--gold);margin-bottom:12px;"><i class="fa-solid fa-trophy"></i> Ranking de Parejas del Clan</h3>
            <div id="flores-couples-ranking"><div class="text-center" style="font-size:11px;color:var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</div></div>
        </div>
    `;
    loadAndRenderIncomingRequests();
    loadFloresCouplesRanking();
}

async function loadAndRenderIncomingRequests() {
    const el = document.getElementById('flores-incoming-requests');
    if (!el) return;
    const requests = await loadPendingFloresRequests();
    if (!requests.length) { el.innerHTML = ''; return; }
    el.innerHTML = `
        <div class="glass-card" style="border-color:#ff69b4;">
            <h3 style="font-family:'Orbitron',sans-serif;color:#ff69b4;margin-bottom:12px;">
                <i class="fa-solid fa-heart-circle-check"></i> Solicitudes Recibidas (${requests.length})
            </h3>
            <div style="display:flex;flex-direction:column;gap:8px;">
                ${requests.map(r => `
                    <div style="display:flex;align-items:center;justify-content:space-between;background:rgba(255,105,180,0.08);border-radius:10px;padding:10px 12px;">
                        <div style="display:flex;align-items:center;gap:10px;">
                            <i class="fa-solid fa-heart" style="color:#ff69b4;font-size:18px;"></i>
                            <div>
                                <div style="font-weight:700;color:var(--primary);">${escHTML(r.from)}</div>
                                <div style="font-size:10px;color:var(--text-muted);">Quiere ser tu pareja</div>
                            </div>
                        </div>
                        <div style="display:flex;gap:6px;">
                            <button class="btn btn-primary" style="font-size:10px;padding:5px 12px;" onclick="acceptFloresRequest('${r.id}')">
                                <i class="fa-solid fa-check"></i> Aceptar
                            </button>
                            <button class="btn btn-secondary" style="font-size:10px;padding:5px 10px;" onclick="rejectFloresRequest('${r.id}')">
                                <i class="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                    </div>
                `).join('')}
            </div>
        </div>
    `;
}

/* ─────────── VISTA EN PAREJA (CON PESTAÑAS) ─────────── */

function switchFloresTab(tab) {
    _floresActiveTab = tab;
    document.querySelectorAll('.flores-tab-btn').forEach(b => {
        const active = b.dataset.tab === tab;
        b.classList.toggle('btn-primary', active);
        b.classList.toggle('btn-secondary', !active);
    });
    document.querySelectorAll('.flores-tab-panel').forEach(p => {
        p.style.display = p.dataset.panel === tab ? 'block' : 'none';
    });
}

function renderFloresPartner(container, partner, days, rank, nextRank, startDate) {
    const progress = nextRank ? ((days - rank.days) / (nextRank.days - rank.days)) * 100 : 100;
    const isAdmin = ['owner', 'admin'].includes(getRankKey(currentUser));
    const myAvatar = typeof resolveAvatar === 'function' ? resolveAvatar(currentUser.avatar) : 'assets/avatars/avt_gojo.jpg';
    const safePartner = escHTML(partner);

    container.innerHTML = `
        <!-- Certificado Principal -->
        <div class="glass-card text-center" style="max-width:820px;margin:0 auto 16px auto;border-color:${rank.color};background:linear-gradient(135deg,${rank.color}18,rgba(236,72,153,0.08),rgba(0,0,0,0));box-shadow:0 0 28px ${rank.color}22;">
            <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:${rank.color};font-family:'Orbitron',sans-serif;margin-bottom:10px;">
                <i class="${rank.icon}"></i> Certificado de Pareja • ${rank.label}
            </div>
            <div style="display:flex;align-items:center;justify-content:center;gap:20px;margin:8px 0 12px;">
                <div style="text-align:center;">
                    <img src="${escHTML(myAvatar)}" style="width:72px;height:72px;border-radius:50%;object-fit:cover;border:2px solid ${rank.color};box-shadow:0 0 14px ${rank.color}55;">
                    <div style="font-size:12px;font-weight:700;color:var(--text-main);margin-top:5px;">${escHTML(currentUser.nick)}</div>
                </div>
                <div style="display:flex;flex-direction:column;align-items:center;gap:3px;">
                    <div style="font-size:30px;">${rank.icon.includes('heart') ? '❤️' : rank.icon.includes('ring') ? '💍' : rank.icon.includes('gem') ? '💎' : '🌸'}</div>
                    <span style="font-size:11px;font-family:'Orbitron',sans-serif;color:var(--gold);font-weight:700;">${days} días</span>
                </div>
                <div style="text-align:center;">
                    <img id="flores-partner-avatar" src="assets/avatars/avt_gojo.jpg" style="width:72px;height:72px;border-radius:50%;object-fit:cover;border:2px solid ${rank.color};box-shadow:0 0 14px ${rank.color}55;">
                    <div style="font-size:12px;font-weight:700;color:var(--gold);margin-top:5px;">${safePartner}</div>
                </div>
            </div>
            <div id="flores-couple-motto" style="font-size:11px;font-style:italic;color:var(--text-muted);margin:4px auto 12px;max-width:480px;">"Juntos en las buenas y en los rangos 💕"</div>
            <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
                <button class="btn btn-secondary" style="font-size:10px;padding:5px 11px;" onclick="floresEditMotto('${safePartner}')"><i class="fa-solid fa-pen-fancy"></i> Dedicatoria</button>
                <button class="btn btn-secondary" style="font-size:10px;padding:5px 11px;" onclick="claimFloresDailyBonus()"><i class="fa-solid fa-coins"></i> Bonus Diario (+${rank.bonus})</button>
                <button class="btn btn-primary" style="font-size:10px;padding:5px 11px;" onclick="if(typeof openGiftForUser==='function') openGiftForUser('${safePartner}','Para mi persona favorita 💕')"><i class="fa-solid fa-gift"></i> Regalar P-USD / Rango</button>
                ${isAdmin ? `<button class="btn btn-secondary" style="font-size:10px;padding:5px 11px;" onclick="showEditFloresDateModal('${safePartner}')"><i class="fa-solid fa-calendar"></i> Fecha</button>` : ''}
            </div>
            <p style="font-size:10px;color:var(--text-muted);margin:0;">
                <i class="fa-solid fa-calendar"></i> Juntos desde ${formatFloresDate(startDate)}
            </p>
            ${nextRank ? `
                <div style="margin-top:12px;">
                    <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--text-muted);margin-bottom:4px;">
                        <span>${rank.label}</span>
                        <span>${nextRank.label} (${nextRank.days - days} días restantes)</span>
                    </div>
                    <div style="background:rgba(255,255,255,0.1);border-radius:10px;height:7px;overflow:hidden;">
                        <div style="background:linear-gradient(90deg,${rank.color},#f472b6);height:100%;width:${Math.min(progress, 100)}%;border-radius:10px;transition:width 0.5s;"></div>
                    </div>
                </div>
            ` : '<p style="margin-top:10px;color:var(--gold);font-size:11px;">✨ ¡Nivel Máximo Alcanzado! ✨</p>'}
        </div>

        <div id="flores-birthday-info" style="max-width:820px;margin:0 auto 14px auto;"></div>
        <div id="flores-pending-withdrawals" style="max-width:820px;margin:0 auto 14px auto;"></div>

        <!-- Tabs -->
        <div style="max-width:820px;margin:0 auto 14px auto;display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
            <button class="btn btn-primary flores-tab-btn" data-tab="chat" onclick="switchFloresTab('chat')" style="font-size:11px;padding:7px 14px;"><i class="fa-solid fa-comments"></i> Chat & Cartas</button>
            <button class="btn btn-secondary flores-tab-btn" data-tab="vault" onclick="switchFloresTab('vault')" style="font-size:11px;padding:7px 14px;"><i class="fa-solid fa-vault"></i> Bóveda & Canción</button>
            <button class="btn btn-secondary flores-tab-btn" data-tab="gifts" onclick="switchFloresTab('gifts')" style="font-size:11px;padding:7px 14px;"><i class="fa-solid fa-gift"></i> Detalles & Regalos</button>
            <button class="btn btn-secondary flores-tab-btn" data-tab="ranking" onclick="switchFloresTab('ranking')" style="font-size:11px;padding:7px 14px;"><i class="fa-solid fa-trophy"></i> Ranking & Logros</button>
        </div>

        <!-- Panel 1: Chat & Cartas -->
        <div class="flores-tab-panel" data-panel="chat" style="max-width:820px;margin:0 auto;">
            <div class="grid-container">
                <div class="glass-card">
                    <h3 style="font-family:'Orbitron',sans-serif;color:var(--primary);margin-bottom:12px;"><i class="fa-solid fa-heart-circle-bolt"></i> Chat de Pareja</h3>
                    <div id="flores-chat-messages" style="height:230px;overflow-y:auto;background:rgba(0,0,0,0.25);border-radius:10px;padding:10px;margin-bottom:10px;">
                        <div class="empty-msg" style="font-size:11px;">Cargando chat...</div>
                    </div>
                    <div style="display:flex;gap:6px;">
                        <input class="form-control" id="flores-chat-input" type="text" placeholder="Mensaje privado..." onkeydown="if(event.key==='Enter') floresSendChat('${safePartner}')" style="flex:1;font-size:12px;">
                        <button class="btn btn-primary" onclick="floresSendChat('${safePartner}')"><i class="fa-solid fa-paper-plane"></i></button>
                    </div>
                </div>
                <div class="glass-card">
                    <h3 style="font-family:'Orbitron',sans-serif;color:var(--danger);margin-bottom:12px;"><i class="fa-solid fa-envelope-heart"></i> Carta de Amor</h3>
                    <div class="form-group">
                        <textarea class="form-control" id="flores-letter-input" rows="3" placeholder="Escribe algo bonito para ${safePartner}..."></textarea>
                    </div>
                    <button class="btn btn-primary btn-full" onclick="sendFloresLetter('${safePartner}')" style="margin-bottom:14px;">
                        <i class="fa-solid fa-paper-plane"></i> Enviar Carta
                    </button>
                    <h4 style="font-size:11px;color:var(--text-muted);margin-bottom:8px;"><i class="fa-solid fa-inbox"></i> Cartas Recibidas</h4>
                    <div id="flores-letters-list" style="max-height:170px;overflow-y:auto;"></div>
                </div>
            </div>
        </div>

        <!-- Panel 2: Bóveda & Canción -->
        <div class="flores-tab-panel" data-panel="vault" style="max-width:820px;margin:0 auto;display:none;">
            <div class="glass-card">
                <h3 style="font-family:'Orbitron',sans-serif;color:var(--gold);margin-bottom:14px;"><i class="fa-solid fa-vault"></i> Bóveda Compartida & Canción</h3>
                <div id="flores-vault-info"><div class="text-center"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</div></div>
            </div>
        </div>

        <!-- Panel 3: Regalos -->
        <div class="flores-tab-panel" data-panel="gifts" style="max-width:820px;margin:0 auto;display:none;">
            <div class="glass-card">
                <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
                    <h3 style="font-family:'Orbitron',sans-serif;color:#ff69b4;margin:0;"><i class="fa-solid fa-gift"></i> Detalles Románticos</h3>
                    <button class="btn btn-primary" style="font-size:11px;padding:6px 14px;" onclick="showFloresGiftsModal('${safePartner}')"><i class="fa-solid fa-plus"></i> Enviar Detalle</button>
                </div>
                <div id="flores-gifts-list"><div class="text-center"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</div></div>
            </div>
        </div>

        <!-- Panel 4: Ranking & Logros -->
        <div class="flores-tab-panel" data-panel="ranking" style="max-width:820px;margin:0 auto;display:none;">
            <div class="glass-card" style="margin-bottom:16px;">
                <h3 style="font-family:'Orbitron',sans-serif;color:var(--gold);margin-bottom:12px;"><i class="fa-solid fa-trophy"></i> Ranking de Parejas del Clan</h3>
                <div id="flores-couples-ranking"><div class="text-center" style="font-size:11px;color:var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</div></div>
            </div>
            <div class="glass-card" style="margin-bottom:16px;">
                <h3 style="font-family:'Orbitron',sans-serif;color:var(--secondary);margin-bottom:12px;"><i class="fa-solid fa-medal"></i> Logros de Pareja</h3>
                <div id="flores-achievements-list" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;"></div>
            </div>
            <div class="text-center">
                <button class="btn btn-danger" onclick="floresDivorce()"><i class="fa-solid fa-heart-broken"></i> Divorcio</button>
                <p style="font-size:9px;color:var(--text-muted);margin-top:6px;">La bóveda compartida se reparte 50/50 entre ambos.</p>
            </div>
        </div>
    `;

    switchFloresTab(_floresActiveTab);
    loadFloresPartnerCardExtras(partner);
    loadFloresVault(partner);
    loadFloresLetters(partner);
    loadFloresGifts(partner);
    loadFloresPartnerBirthday(partner);
    loadFloresChat(partner);
    loadFloresCouplesRanking();
    renderFloresAchievementsUI();
}

/* ─────────── EXTRAS TARJETA + DEDICATORIA + RANKING ─────────── */

async function loadFloresPartnerCardExtras(partner) {
    try {
        const pSnap = await window._fbGetDoc(window._fbDoc(window._db, 'users', partner));
        if (pSnap.exists()) {
            const img = document.getElementById('flores-partner-avatar');
            if (img && typeof resolveAvatar === 'function') img.src = resolveAvatar(pSnap.data().avatar);
        }
        const pairId = _floresPairId(currentUser.nick, partner);
        const vState = await _getFloresVaultState(pairId);
        if (vState.motto) {
            const el = document.getElementById('flores-couple-motto');
            if (el) el.textContent = '"' + vState.motto + '"';
        }
    } catch (e) {}
}

async function floresEditMotto(partner) {
    const newMotto = await showInputModal('Dedicatoria de Pareja', 'Escribe una frase bonita para su tarjeta:', 'text');
    if (!newMotto || !newMotto.trim()) return;
    const motto = newMotto.trim().slice(0, 100);
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        await _pushFloresVaultEvent(pairId, partner, { motto });
        const el = document.getElementById('flores-couple-motto');
        if (el) el.textContent = '"' + motto + '"';
        showToast('Dedicatoria actualizada 💕', '#f472b6');
    } catch (e) {
        showToast('Error: ' + e.message, '#ff4466');
    }
}

async function loadFloresCouplesRanking() {
    const el = document.getElementById('flores-couples-ranking');
    if (!el || !window._db) return;
    try {
        const snap = await getCachedUsers();
        const seen = new Set();
        const couples = [];
        snap.forEach(doc => {
            const u = doc.data();
            const nick = u.nick || doc.id;
            const partner = u.pareja_with || u.parejaWith;
            const start = u.pareja_start_date || u.parejaStartDate;
            if (!partner) return;
            const pairId = _floresPairId(nick, partner);
            if (seen.has(pairId)) return;
            seen.add(pairId);
            const days = getFloresDays(start);
            couples.push({ pair: [nick, partner].sort(), days, rank: getFloresRank(days) });
        });
        couples.sort((a, b) => b.days - a.days);
        if (!couples.length) {
            el.innerHTML = '<div class="empty-msg" style="font-size:11px;">Aún no hay parejas registradas en el clan.</div>';
            return;
        }
        el.innerHTML = couples.slice(0, 10).map((c, idx) => {
            const medal = idx === 0 ? '👑' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
            return `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);margin-bottom:6px;font-size:12px;">
                <div><span style="margin-right:8px;">${medal}</span><strong style="color:${c.rank.color};">${escHTML(c.pair[0])} 💕 ${escHTML(c.pair[1])}</strong> <span style="font-size:10px;color:var(--text-muted);">(${c.rank.label})</span></div>
                <span style="font-family:'Orbitron',sans-serif;font-size:11px;color:var(--gold);">${c.days} días</span>
            </div>`;
        }).join('');
    } catch (e) {
        el.innerHTML = '<div class="empty-msg" style="font-size:11px;">No se pudo cargar el ranking.</div>';
    }
}

/* ─────────── SOLICITUDES DE PAREJA (vía /messages) ─────────── */

function showFloresRequestModal() {
    const existing = document.getElementById('flores-request-modal');
    if (existing) existing.remove();
    const modal = document.createElement('div');
    modal.id = 'flores-request-modal';
    modal.className = 'modal-overlay active';
    modal.innerHTML = `
        <div class="modal-box" style="max-width:400px;padding:24px;">
            <h3 style="font-family:'Orbitron',sans-serif;color:#ff69b4;margin-bottom:14px;"><i class="fa-solid fa-heart"></i> Enviar Solicitud</h3>
            <div class="form-group">
                <label style="font-size:12px;color:var(--text-muted);">Selecciona a tu pareja:</label>
                <select class="form-control" id="flores-crush-select"><option value="">Cargando usuarios...</option></select>
            </div>
            <div style="display:flex;gap:10px;margin-top:16px;">
                <button class="btn btn-primary" onclick="sendFloresRequest()" style="flex:1;"><i class="fa-solid fa-paper-plane"></i> Enviar</button>
                <button class="btn btn-secondary" onclick="closeFloresModal()" style="flex:1;">Cancelar</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    loadFloresUserList();
}

async function loadFloresUserList() {
    const select = document.getElementById('flores-crush-select');
    if (!select || !window._db) return;
    try {
        const snap = await getCachedUsers();
        const opts = ['<option value="">Selecciona un usuario...</option>'];
        snap.forEach(doc => {
            const u = doc.data();
            const nick = u.nick || doc.id;
            const hasPartner = u.pareja_with || u.parejaWith;
            if (nick !== currentUser.nick && !hasPartner) {
                opts.push(`<option value="${escHTML(nick)}">${escHTML(nick)}</option>`);
            }
        });
        select.innerHTML = opts.join('');
    } catch (e) {}
}

async function sendFloresRequest() {
    const target = document.getElementById('flores-crush-select')?.value;
    if (!target) { showToast('Selecciona un usuario', '#ff4466'); return; }
    try {
        const body = `[FLORES_REQ:pending] 💌 ${currentUser.nick} quiere ser tu pareja. Ve a Nobleza de las Flores para aceptarla.`;
        await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
            from: currentUser.nick,
            fromNick: currentUser.nick,
            to: target,
            toNick: target,
            msg: body,
            text: body,
            timestamp: window._fbServerTimestamp(),
            read: false
        });
        closeFloresModal();
        showToast(`Solicitud enviada a ${target} 💌`, '#ff69b4');
    } catch (e) {
        showToast('Error: ' + e.message, '#ff4466');
    }
}

function closeFloresModal() {
    const modal = document.getElementById('flores-request-modal');
    if (modal) modal.remove();
}

async function loadPendingFloresRequests() {
    if (!window._db || !currentUser) return [];
    try {
        const snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
        const reqs = [];
        snap.forEach(doc => {
            const r = doc.data();
            const toN = r.toNick || r.to_nick || r.to;
            const fromN = r.fromNick || r.from_nick || r.from;
            const txt = String(r.msg || r.text || '');
            if (toN === currentUser.nick && txt.startsWith('[FLORES_REQ:pending]')) {
                reqs.push({ id: doc.id, from: fromN, to: toN, timestamp: r.createdAt || r.created_at || r.timestamp });
            }
        });
        return reqs;
    } catch (e) { return []; }
}

async function acceptFloresRequest(requestId) {
    if (!window._db || !currentUser) return;
    try {
        const snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
        let req = null;
        snap.forEach(d => {
            if (String(d.id) === String(requestId)) {
                const r = d.data();
                req = { id: d.id, from: r.fromNick || r.from_nick || r.from, to: r.toNick || r.to_nick || r.to };
            }
        });
        if (!req || req.to !== currentUser.nick) { showToast('Solicitud no encontrada', '#ff4466'); return; }

        const nowIso = new Date().toISOString();
        await window._fbUpdateDoc(window._fbDoc(window._db, 'users', req.from), { parejaWith: req.to, parejaStartDate: nowIso });
        await window._fbUpdateDoc(window._fbDoc(window._db, 'users', req.to), { parejaWith: req.from, parejaStartDate: nowIso });
        const accMsg = `[FLORES_REQ:accepted] 💕 ${req.to} aceptó tu solicitud de pareja.`;
        await window._fbUpdateDoc(window._fbDoc(window._db, 'messages', requestId), {
            msg: accMsg, text: accMsg, read: true
        }).catch(() => {});

        currentUser.parejaWith = req.from;
        currentUser.parejaStartDate = nowIso;
        showToast(`¡Ahora eres pareja de ${req.from}! 💕`, '#ff69b4');
        floresNotify(req.from, '¡Solicitud aceptada! 💕', `${req.to} aceptó ser tu pareja. ¡Felicidades!`);
        loadFloresPage();
    } catch (e) {
        showToast('Error: ' + e.message, '#ff4466');
    }
}

async function rejectFloresRequest(requestId) {
    if (!window._db) return;
    try {
        await window._fbUpdateDoc(window._fbDoc(window._db, 'messages', requestId), {
            text: '[FLORES_REQ:rejected] Solicitud rechazada.',
            read: true
        });
        showToast('Solicitud rechazada', '#ff69b4');
        loadAndRenderIncomingRequests();
    } catch (e) {
        showToast('Error: ' + e.message, '#ff4466');
    }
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
    } catch (e) {
        showToast('Error: ' + e.message, '#ff4466');
    }
}

function showEditFloresDateModal(partner) {
    const existing = document.getElementById('flores-date-modal');
    if (existing) existing.remove();
    const cur = currentUser.parejaStartDate ? new Date(currentUser.parejaStartDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
    const modal = document.createElement('div');
    modal.id = 'flores-date-modal';
    modal.className = 'modal-overlay active';
    modal.innerHTML = `
        <div class="modal-box" style="max-width:360px;padding:22px;">
            <h3 style="font-family:'Orbitron',sans-serif;color:#ff69b4;margin-bottom:12px;"><i class="fa-solid fa-calendar"></i> Editar Fecha de Inicio</h3>
            <div class="form-group"><input type="date" class="form-control" id="flores-date-input" value="${cur}"></div>
            <div style="display:flex;gap:10px;margin-top:14px;">
                <button class="btn btn-primary" onclick="saveFloresDate('${escHTML(partner)}')" style="flex:1;">Guardar</button>
                <button class="btn btn-secondary" onclick="document.getElementById('flores-date-modal')?.remove()" style="flex:1;">Cancelar</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
}

async function saveFloresDate(partner) {
    const val = document.getElementById('flores-date-input')?.value;
    if (!val) return;
    const newDate = new Date(val).toISOString();
    try {
        await window._fbUpdateDoc(window._fbDoc(window._db, 'users', currentUser.nick), { parejaStartDate: newDate });
        await window._fbUpdateDoc(window._fbDoc(window._db, 'users', partner), { parejaStartDate: newDate });
        currentUser.parejaStartDate = newDate;
        document.getElementById('flores-date-modal')?.remove();
        showToast('Fecha actualizada ✓', '#00ffaa');
        loadFloresPage();
    } catch (e) {
        showToast('Error: ' + e.message, '#ff4466');
    }
}

/* ─────────── CHAT & CARTAS (vía /messages) ─────────── */

async function floresSendChat(partner) {
    if (!currentUser || !window._db) return;
    const input = document.getElementById('flores-chat-input');
    const msg = (input ? input.value : '').trim();
    if (!msg) return;
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const body = `[FLORES_CHAT:${pairId}] ` + msg;
        await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
            from: currentUser.nick, fromNick: currentUser.nick, to: partner, toNick: partner,
            msg: body, text: body, timestamp: window._fbServerTimestamp(), read: false
        });
        if (input) input.value = '';
        loadFloresChat(partner);
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function loadFloresChat(partner) {
    const container = document.getElementById('flores-chat-messages');
    if (!container || !currentUser || !window._db) return;
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const tag = `[FLORES_CHAT:${pairId}] `;
        const snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
        const msgs = [];
        snap.forEach(d => {
            const x = d.data();
            const txt = String(x.msg || x.text || '');
            if (!txt.startsWith(tag)) return;
            const dt = x.createdAt || x.created_at || x.timestamp;
            msgs.push({ from: x.fromNick || x.from_nick || x.from, msg: txt.slice(tag.length), date: dt ? new Date(dt) : new Date() });
        });
        msgs.sort((a, b) => a.date - b.date);
        container.innerHTML = msgs.length ? msgs.map(m => {
            const mine = m.from === currentUser.nick;
            const time = m.date.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
            return `<div style="display:flex;justify-content:${mine ? 'flex-end' : 'flex-start'};margin-bottom:6px;">
                <div style="max-width:82%;background:${mine ? 'rgba(0,255,170,0.12)' : 'rgba(255,255,255,0.06)'};border-radius:10px;padding:6px 10px;">
                    <div style="font-size:9px;font-weight:700;color:${mine ? 'var(--secondary)' : 'var(--danger)'};">${mine ? 'Tú' : escHTML(m.from)} <span style="font-weight:400;color:var(--text-muted);">${time}</span></div>
                    <div style="font-size:12px;color:var(--text-main);margin-top:2px;word-break:break-word;">${escHTML(m.msg)}</div>
                </div>
            </div>`;
        }).join('') : '<div class="empty-msg" style="font-size:11px;">Escríbele algo bonito a tu pareja 💕</div>';
        container.scrollTop = container.scrollHeight;
    } catch (e) {}
}

function startFloresChatPolling(partner) {
    stopFloresChatPolling();
    _floresChatTimer = setInterval(() => {
        const p1 = document.getElementById('page-flores')?.classList.contains('active');
        const p2 = document.getElementById('page-pareja')?.classList.contains('active');
        if ((p1 || p2) && document.getElementById('flores-chat-messages')) {
            loadFloresChat(partner);
        }
    }, 8000);
}

function stopFloresChatPolling() {
    if (_floresChatTimer) { clearInterval(_floresChatTimer); _floresChatTimer = null; }
}

async function sendFloresLetter(partner) {
    if (!currentUser || !window._db) return;
    const input = document.getElementById('flores-letter-input');
    const msg = (input?.value || '').trim();
    if (!msg) { showToast('Escribe algo antes de enviar', '#ff4466'); return; }
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const body = `[FLORES_LETTER:${pairId}] ` + msg;
        await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
            from: currentUser.nick, fromNick: currentUser.nick, to: partner, toNick: partner,
            msg: body, text: body, timestamp: window._fbServerTimestamp(), read: false
        });
        input.value = '';
        showToast('Carta enviada 💌', '#ff69b4');
        loadFloresLetters(partner);
        checkFloresAchievements(partner);
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function loadFloresLetters(partner) {
    const container = document.getElementById('flores-letters-list');
    if (!container || !currentUser || !window._db) return;
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const tag = `[FLORES_LETTER:${pairId}] `;
        const snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
        const letters = [];
        snap.forEach(d => {
            const x = d.data();
            const txt = String(x.msg || x.text || '');
            if (!txt.startsWith(tag)) return;
            const body = txt.slice(tag.length);
            const fromN = x.fromNick || x.from_nick || x.from;
            if (!fromN || !body) return;
            const dt = x.createdAt || x.created_at || x.timestamp;
            letters.push({ from: fromN, msg: body, date: dt ? new Date(dt) : new Date() });
        });
        if (!letters.length) {
            container.innerHTML = '<div class="empty-msg" style="font-size:11px;">No hay cartas aún 💌</div>';
            return;
        }
        letters.sort((a, b) => b.date - a.date);
        container.innerHTML = letters.slice(0, 10).map(l => {
            const mine = l.from === currentUser.nick;
            return `<div style="margin-bottom:8px;padding:10px;border-radius:10px;background:rgba(255,255,255,0.04);border-left:3px solid ${mine ? 'var(--primary)' : 'var(--danger)'};">
                <div style="display:flex;justify-content:space-between;font-size:10px;margin-bottom:4px;">
                    <strong style="color:${mine ? 'var(--primary)' : 'var(--danger)'};">${escHTML(l.from)}</strong>
                    <span style="color:var(--text-muted);">${l.date.toLocaleDateString()}</span>
                </div>
                <div style="font-size:12px;color:var(--text-main);white-space:pre-wrap;">${escHTML(l.msg)}</div>
            </div>`;
        }).join('');
    } catch (e) { container.innerHTML = '<div class="empty-msg" style="font-size:11px;">Error al cargar cartas</div>'; }
}

/* ─────────── BÓVEDA CONJUNTA & CANCIÓN (vía /vaults/:id) ─────────── */

async function loadFloresVault(partner) {
    const container = document.getElementById('flores-vault-info');
    if (!container || !currentUser || !window._db) return;
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const v = await _getFloresVaultState(pairId);
        const balance = parseFloat(v.balance) || 0;
        const coupleSong = v.coupleSong || '';

        const songTrack = (typeof papuPlaylist !== 'undefined' && coupleSong) ? papuPlaylist.find(t => t.file === coupleSong) : null;
        const songOpts = (typeof papuPlaylist !== 'undefined' ? papuPlaylist : []).map(t =>
            `<option value="${escHTML(t.file)}" ${t.file === coupleSong ? 'selected' : ''}>${escHTML(t.title)} — ${escHTML(t.artist)}</option>`
        ).join('');

        container.innerHTML = `
            <div style="text-align:center;margin-bottom:14px;">
                <div style="font-size:11px;color:var(--text-muted);">Saldo Compartido</div>
                <div style="font-size:28px;font-family:'Orbitron',sans-serif;color:var(--gold);font-weight:900;">${balance.toLocaleString()} PPC</div>
            </div>
            <div style="display:flex;gap:8px;margin-bottom:16px;">
                <button class="btn btn-primary" onclick="floresDeposit('${escHTML(partner)}')" style="flex:1;font-size:11px;"><i class="fa-solid fa-arrow-down"></i> Depositar</button>
                <button class="btn btn-secondary" onclick="floresWithdraw('${escHTML(partner)}')" style="flex:1;font-size:11px;"><i class="fa-solid fa-arrow-up"></i> Retirar</button>
            </div>
            <div style="padding:12px;border-radius:10px;background:rgba(255,105,180,0.08);border:1px solid rgba(255,105,180,0.25);">
                <div style="font-size:11px;font-weight:700;color:#ff69b4;margin-bottom:8px;"><i class="fa-solid fa-music"></i> Nuestra Canción ${songTrack ? `— ${escHTML(songTrack.title)}` : ''}</div>
                <div style="display:flex;gap:6px;align-items:center;">
                    <select id="flores-couple-song-select" class="form-control" style="flex:1;font-size:11px;padding:6px;">${songOpts}</select>
                    <button class="btn btn-secondary" onclick="floresSetCoupleSong('${escHTML(partner)}')" style="font-size:11px;padding:6px 10px;" title="Guardar canción"><i class="fa-solid fa-floppy-disk"></i></button>
                    ${songTrack ? `<button class="btn btn-primary" onclick="if(typeof playTrackByFile==='function') playTrackByFile('${songTrack.file.replace(/'/g, "\\'")}')" style="font-size:11px;padding:6px 10px;" title="Reproducir"><i class="fa-solid fa-play"></i></button>` : ''}
                </div>
            </div>
        `;
        renderPendingWithdrawalBanner(v.pendingWithdrawal, partner);
    } catch (e) {
        container.innerHTML = '<div class="empty-msg" style="color:var(--danger);">Error al cargar bóveda</div>';
    }
}

function renderPendingWithdrawalBanner(pw, partner) {
    const el = document.getElementById('flores-pending-withdrawals');
    if (!el) return;
    if (!pw || pw.status !== 'pending' || pw.to !== currentUser.nick) { el.innerHTML = ''; return; }
    el.innerHTML = `
        <div class="glass-card" style="border-color:var(--gold);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 16px;">
            <div style="font-size:12px;">
                <strong style="color:var(--gold);">🔐 Solicitud de retiro:</strong> ${escHTML(pw.from)} quiere retirar <b>${Number(pw.amount).toLocaleString()} PPC</b> de la bóveda conjunta.
            </div>
            <div style="display:flex;gap:6px;">
                <button class="btn btn-primary" style="font-size:10px;padding:5px 12px;" onclick="floresRespondWithdraw('${escHTML(partner)}', true)">✓ Aprobar</button>
                <button class="btn btn-secondary" style="font-size:10px;padding:5px 10px;" onclick="floresRespondWithdraw('${escHTML(partner)}', false)">✗ Rechazar</button>
            </div>
        </div>
    `;
}

async function floresSetCoupleSong(partner) {
    const file = document.getElementById('flores-couple-song-select')?.value;
    if (!file) return;
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        await _pushFloresVaultEvent(pairId, partner, { coupleSong: file });
        showToast('💕 Canción de pareja guardada', '#ff69b4');
        loadFloresVault(partner);
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function floresDeposit(partner) {
    if (!currentUser || !window._db) return;
    const amtStr = await showInputModal('Depositar a Bóveda Compartida', 'Cantidad de PPC a depositar:', 'number');
    const amt = Math.floor(parseFloat(amtStr) || 0);
    if (amt <= 0) return;

    const accSnap = await window._fbGetDoc(window._fbDoc(window._db, 'bank_accounts', currentUser.nick));
    const bal = accSnap.exists() ? (parseFloat(accSnap.data().balance) || 0) : 0;
    if (bal < amt) { showToast('No tienes suficientes PPC', '#ff4466'); return; }

    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        await window._fbUpdateDoc(window._fbDoc(window._db, 'bank_accounts', currentUser.nick), { balance: window._fbIncrement(-amt) });
        await _pushFloresVaultEvent(pairId, partner, { delta: amt });
        await addTx({ type: 'Bóveda Pareja', from: currentUser.nick, to: 'Bóveda Compartida', amount: amt, note: `Depósito bóveda con ${partner}` });
        showToast(`Depositaste ${amt.toLocaleString()} PPC 💕`, '#00ffaa');
        loadFloresVault(partner);
        if (window.loadDashboard) window.loadDashboard();
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function floresWithdraw(partner) {
    if (!currentUser || !window._db) return;
    const amtStr = await showInputModal('Retirar de Bóveda Compartida', 'Cantidad de PPC a retirar:', 'number');
    const amt = Math.floor(parseFloat(amtStr) || 0);
    if (amt <= 0) return;

    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const v = await _getFloresVaultState(pairId);
        const curBal = parseFloat(v.balance) || 0;
        if (curBal < amt) { showToast('La bóveda no tiene suficiente saldo', '#ff4466'); return; }

        if (amt > FLORES_WITHDRAW_APPROVAL_THRESHOLD) {
            await _pushFloresVaultEvent(pairId, partner, {
                pendingWithdrawal: { from: currentUser.nick, to: partner, amount: amt, status: 'pending', ts: Date.now() }
            });
            showToast(`Solicitud enviada a ${partner} (retiro > 100k requiere aprobación) 🔐`, '#fbbf24');
            return;
        }

        await _pushFloresVaultEvent(pairId, partner, { delta: -amt });
        await window._fbUpdateDoc(window._fbDoc(window._db, 'bank_accounts', currentUser.nick), { balance: window._fbIncrement(amt) });
        await addTx({ type: 'Bóveda Pareja', from: 'Bóveda Compartida', to: currentUser.nick, amount: amt, note: `Retiro bóveda con ${partner}` });
        showToast(`Retiraste ${amt.toLocaleString()} PPC ✓`, '#00ffaa');
        loadFloresVault(partner);
        if (window.loadDashboard) window.loadDashboard();
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function floresRespondWithdraw(partner, approve) {
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const v = await _getFloresVaultState(pairId);
        const pw = v.pendingWithdrawal;
        if (!pw || pw.status !== 'pending') return;

        if (approve) {
            const amt = Number(pw.amount) || 0;
            if ((parseFloat(v.balance) || 0) < amt) { showToast('Saldo insuficiente en bóveda', '#ff4466'); return; }
            await _pushFloresVaultEvent(pairId, partner, { delta: -amt, pendingWithdrawal: null });
            await window._fbUpdateDoc(window._fbDoc(window._db, 'bank_accounts', pw.from), { balance: window._fbIncrement(amt) });
            await addTx({ type: 'Bóveda Pareja', from: 'Bóveda Compartida', to: pw.from, amount: amt, note: `Retiro aprobado por ${currentUser.nick}` });
            showToast('Retiro aprobado ✓', '#00ffaa');
        } else {
            await _pushFloresVaultEvent(pairId, partner, { pendingWithdrawal: null });
            showToast('Retiro rechazado', '#ff4466');
        }
        loadFloresVault(partner);
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

/* ─────────── REGALOS ROMÁNTICOS ─────────── */

function showFloresGiftsModal(partner) {
    document.getElementById('flores-gifts-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'flores-gifts-modal';
    modal.className = 'modal-overlay active';
    modal.innerHTML = `
        <div class="modal-box" style="max-width:480px;padding:22px;">
            <h3 style="font-family:'Orbitron',sans-serif;color:#ff69b4;margin-bottom:14px;"><i class="fa-solid fa-gift"></i> Enviar Detalle a ${escHTML(partner)}</h3>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-bottom:14px;">
                ${FLORES_GIFTS.map(g => `
                    <div class="glass-card" style="padding:12px;text-align:center;border-color:${g.color}44;">
                        <i class="${g.icon}" style="font-size:24px;color:${g.color};margin-bottom:6px;"></i>
                        <div style="font-size:11px;font-weight:700;margin-bottom:3px;">${g.name}</div>
                        <div style="font-size:10px;color:var(--gold);margin-bottom:8px;">${g.price.toLocaleString()} PPC</div>
                        <button class="btn btn-primary" style="font-size:10px;padding:4px 10px;width:100%;" onclick="floresSendGift('${escHTML(partner)}','${g.id}')">Enviar</button>
                    </div>
                `).join('')}
            </div>
            <button class="btn btn-secondary btn-full" onclick="closeFloresGiftsModal()">Cerrar</button>
        </div>
    `;
    document.body.appendChild(modal);
}

function closeFloresGiftsModal() { document.getElementById('flores-gifts-modal')?.remove(); }

async function floresSendGift(partner, giftId) {
    const gift = FLORES_GIFTS.find(g => g.id === giftId);
    if (!gift || !currentUser || !window._db) return;
    const accSnap = await window._fbGetDoc(window._fbDoc(window._db, 'bank_accounts', currentUser.nick));
    const bal = accSnap.exists() ? (parseFloat(accSnap.data().balance) || 0) : 0;
    if (bal < gift.price) { showToast('No tienes suficientes PPC', '#ff4466'); return; }

    const ok = await showConfirm('Enviar Detalle', `¿Enviar <b>${gift.name}</b> a <b>${escHTML(partner)}</b> por <b>${gift.price.toLocaleString()} PPC</b>?`);
    if (!ok) return;

    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        await window._fbUpdateDoc(window._fbDoc(window._db, 'bank_accounts', currentUser.nick), { balance: window._fbIncrement(-gift.price) });
        const body = `[FLORES_GIFT:${pairId}:${gift.id}] ${gift.name}`;
        await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
            from: currentUser.nick, fromNick: currentUser.nick, to: partner, toNick: partner,
            msg: body, text: body, timestamp: window._fbServerTimestamp(), read: false
        });
        await addTx({ type: 'Regalo Pareja', from: currentUser.nick, to: partner, amount: gift.price, note: `Regalo: ${gift.name}` });
        closeFloresGiftsModal();
        showToast(`Enviaste ${gift.name} a ${partner} 🎁`, '#ff69b4');
        _unlockFloresAch('flores_donor');
        loadFloresGifts(partner);
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function loadFloresGifts(partner) {
    const container = document.getElementById('flores-gifts-list');
    if (!container || !currentUser || !window._db) return;
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const prefix = `[FLORES_GIFT:${pairId}:`;
        const snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
        const gifts = [];
        snap.forEach(d => {
            const x = d.data();
            const txt = String(x.msg || x.text || '');
            if (!txt.startsWith(prefix)) return;
            const rest = txt.slice(prefix.length);
            const endIdx = rest.indexOf('] ');
            const gId = endIdx >= 0 ? rest.slice(0, endIdx) : '';
            const gDef = FLORES_GIFTS.find(g => g.id === gId) || { name: rest.slice(endIdx + 2) || 'Regalo', icon: 'fa-solid fa-gift', color: '#ff69b4' };
            const dt = x.createdAt || x.created_at || x.timestamp;
            gifts.push({ from: x.fromNick || x.from_nick || x.from, to: x.toNick || x.to_nick || x.to || partner, name: gDef.name, icon: gDef.icon, color: gDef.color, date: dt ? new Date(dt) : new Date() });
        });
        gifts.sort((a, b) => b.date - a.date);
        container.innerHTML = gifts.length ? gifts.slice(0, 10).map(g => `
            <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,0.04);margin-bottom:6px;">
                <i class="${g.icon}" style="color:${g.color};font-size:16px;"></i>
                <div style="flex:1;font-size:12px;">
                    <strong style="color:${g.from === currentUser.nick ? 'var(--primary)' : 'var(--danger)'};">${escHTML(g.from)}</strong> → ${escHTML(g.to)}: <b>${escHTML(g.name)}</b>
                    <div style="font-size:10px;color:var(--text-muted);">${g.date.toLocaleDateString()}</div>
                </div>
            </div>
        `).join('') : '<div class="empty-msg" style="font-size:11px;">Aún no hay detalles enviados 🎁</div>';
    } catch (e) {}
}

/* ─────────── BONUS, CUMPLEAÑOS, LOGROS Y DIVORCIO ─────────── */

async function claimFloresDailyBonus() {
    if (!currentUser || !window._db || !currentUser.parejaWith) return;
    const today = new Date().toISOString().split('T')[0];
    const lsKey = `flores_daily_${currentUser.nick}`;
    if (localStorage.getItem(lsKey) === today) { showToast('Ya reclamaste el bonus de pareja hoy', '#ffaa00'); return; }
    const days = getFloresDays(currentUser.parejaStartDate);
    const rank = getFloresRank(days);
    try {
        await window._fbUpdateDoc(window._fbDoc(window._db, 'bank_accounts', currentUser.nick), { balance: window._fbIncrement(rank.bonus) });
        localStorage.setItem(lsKey, today);
        await addTx({ type: 'Bonus Pareja', from: 'Nobleza de las Flores', to: currentUser.nick, amount: rank.bonus, note: `Bonus diario (${rank.label})` });
        showToast(`+${rank.bonus} PPC Bonus de Pareja 💕`, '#00ffaa');
        if (window.loadDashboard) window.loadDashboard();
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}

async function loadFloresPartnerBirthday(partner) {
    const el = document.getElementById('flores-birthday-info');
    if (!el || !window._db) return;
    try {
        const pSnap = await window._fbGetDoc(window._fbDoc(window._db, 'users', partner));
        if (!pSnap.exists() || !pSnap.data().birthday) { el.innerHTML = ''; return; }
        const bd = new Date(pSnap.data().birthday);
        const now = new Date();
        if (bd.getMonth() !== now.getMonth() || bd.getDate() !== now.getDate()) { el.innerHTML = ''; return; }
        const year = String(now.getFullYear());
        const claimed = localStorage.getItem(`flores_bday_${currentUser.nick}_${year}`) === '1';
        el.innerHTML = `
            <div class="glass-card text-center" style="border-color:#ff69b4;background:rgba(255,105,180,0.12);padding:12px;">
                <div style="font-size:13px;font-weight:700;color:#ff69b4;">🎂 ¡Hoy es cumpleaños de ${escHTML(partner)}!</div>
                ${claimed
                    ? '<div style="font-size:10px;color:var(--secondary);margin-top:4px;">✓ Bono celebrado</div>'
                    : `<button class="btn btn-primary" style="margin-top:8px;font-size:10px;padding:5px 14px;" onclick="claimFloresPartnerBirthday('${escHTML(partner)}')">🎉 Celebrar (+${FLORES_PARTNER_BIRTHDAY_BONUS.toLocaleString()} PPC)</button>`}
            </div>
        `;
    } catch (e) {}
}

async function claimFloresPartnerBirthday(partner) {
    const year = String(new Date().getFullYear());
    const lsKey = `flores_bday_${currentUser.nick}_${year}`;
    if (localStorage.getItem(lsKey) === '1') return;
    try {
        await window._fbUpdateDoc(window._fbDoc(window._db, 'bank_accounts', currentUser.nick), { balance: window._fbIncrement(FLORES_PARTNER_BIRTHDAY_BONUS) });
        localStorage.setItem(lsKey, '1');
        await addTx({ type: 'Cumpleaños Pareja', from: 'Nobleza de las Flores', to: currentUser.nick, amount: FLORES_PARTNER_BIRTHDAY_BONUS, note: `Cumpleaños de ${partner}` });
        showToast(`🎂 +${FLORES_PARTNER_BIRTHDAY_BONUS.toLocaleString()} PPC`, '#ff69b4');
        loadFloresPartnerBirthday(partner);
    } catch (e) {}
}

function _getFloresAchSet() {
    if (!currentUser) return new Set();
    try { return new Set(JSON.parse(localStorage.getItem(`flores_ach_${currentUser.nick}`) || '[]')); }
    catch (e) { return new Set(); }
}

async function _unlockFloresAch(id) {
    if (!currentUser) return;
    const set = _getFloresAchSet();
    if (set.has(id)) return;
    const ach = FLORES_ACHIEVEMENTS.find(a => a.id === id);
    if (!ach) return;
    set.add(id);
    localStorage.setItem(`flores_ach_${currentUser.nick}`, JSON.stringify([...set]));
    try {
        await window._fbUpdateDoc(window._fbDoc(window._db, 'bank_accounts', currentUser.nick), { balance: window._fbIncrement(ach.reward) });
        showToast(`🏆 Logro de Pareja: ${ach.name} (+${ach.reward.toLocaleString()} PPC)`, '#ffd700');
    } catch (e) {}
}

async function checkFloresAchievements(partner) {
    if (!currentUser || !currentUser.parejaWith) return;
    const days = getFloresDays(currentUser.parejaStartDate);
    _unlockFloresAch('flores_first');
    if (days >= 30) _unlockFloresAch('flores_30d');
    if (days >= 90) _unlockFloresAch('flores_90d');
    if (days >= 180) _unlockFloresAch('flores_180d');
    if (days >= 365) _unlockFloresAch('flores_365d');
    renderFloresAchievementsUI();
}

function renderFloresAchievementsUI() {
    const el = document.getElementById('flores-achievements-list');
    if (!el) return;
    const unlocked = _getFloresAchSet();
    el.innerHTML = FLORES_ACHIEVEMENTS.map(a => {
        const ok = unlocked.has(a.id);
        return `<div style="padding:10px;border-radius:10px;border:1px solid ${ok ? 'var(--secondary)' : 'var(--dark-border)'};background:${ok ? 'rgba(0,255,170,0.06)' : 'rgba(255,255,255,0.02)'};">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
                <i class="${a.icon}" style="color:${ok ? 'var(--secondary)' : 'var(--text-muted)'};"></i>
                <strong style="font-size:11px;color:${ok ? 'var(--secondary)' : 'var(--text-main)'};">${a.name}</strong>
            </div>
            <div style="font-size:10px;color:var(--text-muted);">${a.desc}</div>
            <div style="font-size:10px;color:var(--gold);margin-top:4px;">${ok ? '✓ Desbloqueado' : `+${a.reward.toLocaleString()} PPC`}</div>
        </div>`;
    }).join('');
}

async function floresNotify(to, title, body) {
    if (!window._db || !to) return;
    try {
        const msgText = `${title}: ${body}`;
        await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
            from: currentUser ? currentUser.nick : 'Sistema',
            fromNick: currentUser ? currentUser.nick : 'Sistema',
            to, toNick: to, msg: msgText, text: msgText,
            timestamp: window._fbServerTimestamp(), read: false
        });
    } catch (e) {}
}

async function floresDivorce() {
    if (!currentUser || !currentUser.parejaWith) return;
    const partner = currentUser.parejaWith;
    const ok = await showConfirm('💔 Divorcio', `¿Seguro que quieres separarte de <b>${escHTML(partner)}</b>? La bóveda compartida se repartirá 50/50.`);
    if (!ok) return;
    try {
        const pairId = _floresPairId(currentUser.nick, partner);
        const v = await _getFloresVaultState(pairId);
        const bal = parseFloat(v.balance) || 0;
        if (bal > 0) {
            const half = Math.floor(bal / 2);
            await window._fbUpdateDoc(window._fbDoc(window._db, 'bank_accounts', currentUser.nick), { balance: window._fbIncrement(half) });
            await window._fbUpdateDoc(window._fbDoc(window._db, 'bank_accounts', partner), { balance: window._fbIncrement(bal - half) });
            await _pushFloresVaultEvent(pairId, partner, { setBalance: 0, pendingWithdrawal: null });
        }
        await window._fbUpdateDoc(window._fbDoc(window._db, 'users', currentUser.nick), { parejaWith: null, parejaStartDate: null });
        await window._fbUpdateDoc(window._fbDoc(window._db, 'users', partner), { parejaWith: null, parejaStartDate: null });
        currentUser.parejaWith = null;
        currentUser.parejaStartDate = null;
        showToast('Se completó el divorcio 💔', '#ff4466');
        loadFloresPage();
    } catch (e) { showToast('Error: ' + e.message, '#ff4466'); }
}
