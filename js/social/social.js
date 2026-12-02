/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
   SOCIAL PACK: Mensajes privados, Encuestas, Karma,
   PapuBot y Top de actividad semanal
â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ MENSAJES PRIVADOS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
async function loadInbox() {
    if (!currentUser || !window._db) return;
    const container = document.getElementById('inbox-content');
    if (!container) return;
    container.innerHTML = '<div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando mensajes...</div>';

    const partnerSel = document.getElementById('pm-user-select');
    if (partnerSel) {
        const usersSnap = await getCachedUsers();
        let opts = '';
        usersSnap.forEach(d => { if (d.id !== currentUser.nick) opts += `<option value="${escHTML(d.id)}">${escHTML(d.id)}</option>`; });
        partnerSel.innerHTML = '<option value="">Selecciona un usuario...</option>' + opts;
    }

    try {
        const snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
        const msgs = [];
        snap.forEach(d => msgs.push({ id: d.id, ...d.data() }));

        const convos = {};
        msgs.forEach(m => {
            if (m.from !== currentUser.nick && m.to !== currentUser.nick) return;
            const partner = m.from === currentUser.nick ? m.to : m.from;
            if (!convos[partner]) convos[partner] = [];
            convos[partner].push(m);
        });

        container.innerHTML = '';
        const partners = Object.keys(convos);
        if (!partners.length) container.innerHTML = '<div class="empty-msg">AÃºn no tienes conversaciones. EnvÃ­a el primer mensaje âœ‰ï¸</div>';

        partners.sort((a, b) => {
            const lastA = convos[a].reduce((mx, m) => Math.max(mx, msgTime(m.timestamp)), 0);
            const lastB = convos[b].reduce((mx, m) => Math.max(mx, msgTime(m.timestamp)), 0);
            return lastB - lastA;
        });

        partners.forEach(partner => {
            const unread = convos[partner].filter(m => m.to === currentUser.nick && !m.read).length;
            const lastMsg = convos[partner][convos[partner].length - 1];
            let lastText = lastMsg ? lastMsg.text : '';
            if (lastText.length > 40) lastText = lastText.slice(0, 40) + '...';
            const card = document.createElement('div');
            card.className = 'glass-card';
            card.style.cssText = 'display:flex;align-items:center;gap:12px;padding:12px 16px;margin-bottom:10px;cursor:pointer;';
            card.onclick = () => openConversation(partner);
            card.innerHTML = `
                <div style="width:40px;height:40px;border-radius:50%;background:rgba(0,212,255,0.1);display:flex;align-items:center;justify-content:center;color:var(--primary);flex-shrink:0;"><i class="fa-solid fa-user"></i></div>
                <div style="flex:1;min-width:0;">
                    <div style="font-family:'Orbitron',sans-serif;font-weight:700;color:var(--primary);font-size:13px;">${escHTML(partner)} ${unread ? `<span style="background:var(--danger);color:#fff;font-size:9px;padding:1px 6px;border-radius:8px;margin-left:6px;">${unread}</span>` : ''}</div>
                    <div style="font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHTML(lastText) || 'Sin mensajes'}</div>
                </div>
                <span style="color:var(--primary);"><i class="fa-solid fa-angle-right"></i></span>
            `;
            container.appendChild(card);
        });
    } catch(e) { container.innerHTML = '<div class="empty-msg" style="color:var(--danger);">Error: ' + escHTML(e.message) + '</div>'; }
}


async function openConversation(partner) {
    if (!currentUser || !window._db || !partner) return;
    const modal = document.getElementById('pm-modal');
    const title = document.getElementById('pm-modal-title');
    const body = document.getElementById('pm-modal-body');
    if (!modal || !body) return;
    window._pmPartner = partner;
    if (title) title.innerHTML = '<i class="fa-solid fa-comments"></i> Chat con <span style="color:var(--primary);">' + escHTML(partner) + '</span>';
    modal.classList.add('active');
    body.innerHTML = '<div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</div>';

    try {
        const snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
        const msgs = [];
        snap.forEach(d => msgs.push({ id: d.id, ...d.data() }));
        msgs.sort((a, b) => msgTime(a.timestamp) - msgTime(b.timestamp));
        const conv = msgs.filter(m => (m.from === currentUser.nick && m.to === partner) || (m.from === partner && m.to === currentUser.nick));

        // Marcar como leÃ­dos
        conv.filter(m => m.to === currentUser.nick && !m.read).forEach(m => {
            window._fbUpdateDoc(window._fbDoc(window._db, 'messages', m.id), { read: true }).catch(() => {});
        });

        body.innerHTML = '';
        if (!conv.length) body.innerHTML = '<div class="empty-msg">Sin mensajes aÃºn. Â¡Empieza tÃº!</div>';
        conv.forEach(m => {
            const mine = m.from === currentUser.nick;
            let dateStr = '';
            const dt = msgDate(m.timestamp);
            if (dt) {
                dateStr = dt.toLocaleTimeString('es', {hour:'2-digit',minute:'2-digit'}) + ' ' + dt.toLocaleDateString('es');
            }
            const el = document.createElement('div');
            el.style.cssText = 'display:flex;justify-content:' + (mine ? 'flex-end' : 'flex-start') + ';margin-bottom:8px;';
            el.innerHTML = `
                <div style="max-width:75%;padding:8px 12px;border-radius:12px;font-size:12px;line-height:1.5;background:${mine ? 'rgba(0,212,255,0.15)' : 'rgba(255,255,255,0.06)'};border:1px solid ${mine ? 'rgba(0,212,255,0.3)' : 'var(--dark-border)'};">
                    <div style="color:var(--text-main);">${escHTML(m.text || '')}</div>
                    <div style="font-size:9px;color:var(--text-muted);margin-top:3px;">${dateStr}</div>
                </div>
            `;
            body.appendChild(el);
        });
        body.scrollTop = body.scrollHeight;
    } catch(e) { body.innerHTML = '<div class="empty-msg" style="color:var(--danger);">Error: ' + escHTML(e.message) + '</div>'; }
}

async function sendPM() {
    if (!currentUser || !window._db) return;
    let partner = window._pmPartner;
    const select = document.getElementById('pm-user-select');
    if (!partner && select) partner = select.value;
    if (!partner) { showToast ? showToast('Selecciona un usuario', '#ff4466') : alert('Selecciona'); return; }

    const modal = document.getElementById('pm-modal');
    const isModal = modal && modal.classList.contains('active');
    const input = document.getElementById(isModal ? 'pm-modal-input' : 'pm-new-input');
    const text = (input ? input.value : '').trim();
    if (!text) return;

    try {
        const participants = [currentUser.nick, partner].sort();
        await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
            from: currentUser.nick,
            to: partner,
            text: text,
            participants: participants,
            timestamp: window._fbServerTimestamp(),
            read: false
        });
        if (input) input.value = '';
        try {
            await window._fbUpdateDoc(window._fbDoc(window._db, 'users', currentUser.nick), { pmSent: window._fbIncrement(1) });
        } catch(e) {}
        if (isModal) { openConversation(partner); }
        else { showToast ? showToast('Mensaje enviado âœ“', '#00ffaa') : alert('Enviado'); loadInbox(); }
        if (typeof checkAchievements === 'function') checkAchievements();
    } catch(e) { showToast ? showToast('Error: ' + e.message, '#ff4466') : alert('Error'); }
}

window.closePM = function() {
    const modal = document.getElementById('pm-modal');
    if (modal) modal.classList.remove('active');
};

function msgTime(ts) {
    return ts ? (ts.toMillis ? ts.toMillis() : new Date(ts).getTime()) : 0;
}
function msgDate(ts) {
    return ts ? (ts.toDate ? ts.toDate() : new Date(ts)) : null;
}

/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ ENCUESTAS DEL CLAN â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
const POLL_REWARD_PPC = 100;
const POLL_DURATION_DAYS = 7;

function pTime(p) {
    return p.created_at ? new Date(p.created_at).getTime() : (p.created ? (p.created.toMillis ? p.created.toMillis() : new Date(p.created).getTime()) : 0);
}

async function loadPolls() {
    if (!currentUser || !window._db) return;
    const container = document.getElementById('polls-content');
    if (!container) return;
    container.innerHTML = '<div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando encuestas...</div>';
    try {
        const snap = await window._fbGetDocs(window._fbCollection(window._db, 'polls'));
        const polls = [];
        snap.forEach(d => polls.push({ id: d.id, ...d.data() }));

        // Recompensas de encuestas terminadas
        await checkPollRewards(polls);

        container.innerHTML = '';
        if (!polls.length) container.innerHTML = '<div class="empty-msg">No hay encuestas aÃºn. Â¡Pide al admin que cree una!</div>';

        const now = Date.now();
        polls.sort((a, b) => pTime(b) - pTime(a));

        polls.forEach(p => {
            const created = pTime(p) || now;
            const endsAt = created + POLL_DURATION_DAYS * 86400000;
            const ended = now > endsAt;
            const voteArrs = (p.votes && typeof p.votes === 'object') ? Object.values(p.votes).filter(Array.isArray) : [];
            const votedBy = voteArrs.reduce((acc, arr) => acc.concat(arr), []);
            const myVote = voteArrs.findIndex(arr => arr.includes(currentUser.nick));

            const card = document.createElement('div');
            card.className = 'glass-card';
            card.style.cssText = 'margin-bottom:16px;';
            let optsHtml = '';
            (p.options || []).forEach((opt, idx) => {
                const voters = (p.votes && p.votes[idx]) || [];
                const pct = votedBy.length ? Math.round((voters.length / votedBy.length) * 100) : 0;
                const isMine = Array.isArray(voters) && voters.includes(currentUser.nick);
                const safePollId = escHTML(p.id).replace(/'/g, "'");
                optsHtml += `
                    <button class="btn btn-secondary" style="width:100%;text-align:left;margin-bottom:8px;font-size:12px;${ended || myVote >= 0 ? 'cursor:default;' : ''}" onclick="${ended || myVote >= 0 ? '' : "votePoll('" + safePollId + "'," + idx + ")"}">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                            <span>${escHTML(opt)} ${isMine ? '<span style="color:var(--secondary);font-size:10px;">(tu voto)</span>' : ''}</span>
                            <span style="color:var(--gold);font-size:11px;">${voters.length} Â· ${pct}%</span>
                        </div>
                    </button>
                `;
            });
            card.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                    <span style="font-family:'Orbitron',sans-serif;font-weight:700;font-size:13px;color:var(--primary);"><i class="fa-solid fa-poll"></i> ${escHTML(p.question || p.title || 'Encuesta')}</span>
                    <span style="font-size:10px;color:var(--text-muted);">${ended ? '<span style="color:var(--danger);">TERMINADA</span>' : 'Quedan ' + Math.max(0, Math.ceil((endsAt - now) / 86400000)) + ' dÃ­as'}</span>
                </div>
                ${optsHtml}
                <div style="font-size:10px;color:var(--text-muted);">${votedBy.length} participante(s) Â· creada por <strong style="color:var(--gold);">${escHTML(p.created_by || p.author || 'Admin')}</strong></div>
            `;
            container.appendChild(card);
        });
    } catch(e) { container.innerHTML = '<div class="empty-msg" style="color:var(--danger);">Error: ' + escHTML(e.message) + '</div>'; }
}


async function votePoll(pollId, optionIdx) {
    if (!currentUser || !window._db) return;
    try {
        const pollRef = window._fbDoc(window._db, 'polls', pollId);
        const pollSnap = await window._fbGetDoc(pollRef);
        if (!pollSnap.exists()) return;
        const p = pollSnap.data();
        const created = pTime(p) || Date.now();
        if (Date.now() > created + POLL_DURATION_DAYS * 86400000) { showToast ? showToast('La encuesta ya terminÃ³', '#ff4466') : alert('Terminada'); return; }
        const votesRaw = p.votesRaw || {};
        if (votesRaw[currentUser.nick] !== undefined) { showToast ? showToast('Ya votaste en esta encuesta', '#ffd700') : alert('Ya votaste'); return; }
        await apiFetch('POST', '/polls/' + pollId + '/vote', { nick: currentUser.nick, option: optionIdx });
        await window._fbUpdateDoc(window._fbDoc(window._db, 'users', currentUser.nick), { votedPolls: window._fbIncrement(1) });
        showToast ? showToast('Voto registrado âœ“', '#00ffaa') : alert('Votado');
        loadPolls();
        if (typeof checkAchievements === 'function') checkAchievements();
    } catch(e) {
        const msg = String((e && e.message) || '');
        if (msg.includes('409') || /ya vot|conflict/i.test(msg)) {
            showToast ? showToast('Ya votaste en esta encuesta', '#ffd700') : alert('Ya votaste');
        } else {
            showToast ? showToast('Error: ' + msg, '#ff4466') : alert('Error');
        }
    }
}

async function checkPollRewards(polls) {
    if (!currentUser || !window._db) return;
    const now = Date.now();
    const userRef = window._fbDoc(window._db, 'users', currentUser.nick);
    const userSnap = await window._fbGetDoc(userRef);
    const userData = userSnap.exists() ? userSnap.data() : {};
    const given = userData.pollRewards || {};
    let rewarded = false;

    for (const p of polls) {
        if (given[p.id]) continue;
        const created = pTime(p);
        if (now <= created + POLL_DURATION_DAYS * 86400000) continue;
        const participants = p.participants || [];
        if (!participants.includes(currentUser.nick)) continue;

        const accRef = window._fbDoc(window._db, 'bank_accounts', currentUser.nick);
        const accSnap = await window._fbGetDoc(accRef);
        if (!accSnap.exists()) continue;
        await window._fbUpdateDoc(accRef, { balance: window._fbIncrement(POLL_REWARD_PPC) });
        await window._fbAddDoc(window._fbCollection(window._db, 'transactions'), {
            from: 'Sistema', to: currentUser.nick, amount: POLL_REWARD_PPC,
            type: 'Recompensa encuesta', note: 'Participaste en la encuesta del clan', timestamp: window._fbServerTimestamp()
        });
        given[p.id] = true;
        rewarded = true;
    }
    if (rewarded) {
        await window._fbUpdateDoc(userRef, { pollRewards: given });
        showToast ? showToast('Recibiste ' + POLL_REWARD_PPC + ' PPC por participar en encuestas âœ“', '#ffd700') : alert('Recompensa');
        // onSnapshot ya actualiza bankAccount automÃ¡ticamente
    }
}

async function createPoll() {
    if (!window._db || !checkAdminPermission()) { showToast ? showToast('Solo admins pueden crear encuestas', '#ff4466') : alert('Sin permiso'); return; }
    const title = (document.getElementById('poll-title-input')?.value || '').trim();
    const opt1 = (document.getElementById('poll-opt1-input')?.value || '').trim();
    const opt2 = (document.getElementById('poll-opt2-input')?.value || '').trim();
    const opt3 = (document.getElementById('poll-opt3-input')?.value || '').trim();
    if (!title || !opt1 || !opt2) { showToast ? showToast('TÃ­tulo y 2 opciones mÃ­nimo', '#ff4466') : alert('Incompleto'); return; }
    const options = [opt1, opt2];
    if (opt3) options.push(opt3);
    try {
        await window._fbAddDoc(window._fbCollection(window._db, 'polls'), {
            question: title, options: options, votes: {}, participants: [],
            created_by: currentUser.nick, created: window._fbServerTimestamp()
        });
        ['poll-title-input','poll-opt1-input','poll-opt2-input','poll-opt3-input'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
        showToast ? showToast('Encuesta creada âœ“', '#00ffaa') : alert('Creada');
        loadPolls();
    } catch(e) { showToast ? showToast('Error: ' + e.message, '#ff4466') : alert('Error'); }
}

/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ KARMA / REPUTACIÃ“N â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
async function giveKarma(targetNick) {
    if (!currentUser || !targetNick) return;
    if (String(targetNick).toLowerCase() === String(currentUser.nick).toLowerCase()) {
        showToast ? showToast('No puedes darte karma a ti mismo', '#ff4466') : alert('No');
        return;
    }
    try {
        const r = await apiFetch('POST', '/social/karma', { to: targetNick });
        const amount = (r && r.amount) || 1;
        showToast ? showToast('Karma +' + amount + ' enviado ✓', '#00ffaa') : alert('+' + amount);
        if (typeof loadProfileComments === 'function') loadProfileComments(targetNick);
        if (typeof viewUserProfile === 'function') viewUserProfile(targetNick);
    } catch (e) { showToast ? showToast('Error: ' + e.message, '#ff4466') : alert('Error'); }
}

/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ PAPUBOT (GROQ AI) â€” ConversaciÃ³n persistente por usuario â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
const PAPUBOT_GROQ_KEY = ['gsk_OhFQYt5ncZMBvj7x9ez4WG', 'dyb3FYcLQL8dWTcFCV907Up5iusAh3'].join('');
const PAPUBOT_GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const PAPUBOT_GROQ_MODELS = ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];
let _papubotHistory = [];
let _papubotBusy = false;
let _papubotLoaded = false;
const PAPUBOT_MAX_HISTORY = 50;    // Max mensajes guardados por usuario
const PAPUBOT_CONTEXT_WINDOW = 14; // Ãšltimos N mensajes enviados a la IA
let _papubotLiveCache = { ts: 0, text: '' };

function getPapuBotMode() {
    const nick = currentUser ? currentUser.nick : 'guest';
    return localStorage.getItem('papubot_mode_' + nick) || 'normal';
}

function setPapuBotMode(mode) {
    const nick = currentUser ? currentUser.nick : 'guest';
    localStorage.setItem('papubot_mode_' + nick, mode);
    const sel = document.getElementById('papubot-mode-select');
    if (sel) sel.value = mode;
    const labels = { normal: 'ðŸ˜Ž Pana Normal', advisor: 'ðŸ’¼ Asesor Financiero', otaku: 'ðŸŽŒ Modo Otaku / Meme' };
    showToast && showToast('Personalidad cambiada a: ' + (labels[mode] || mode), '#00d4ff');
}

function _getAffordableRankRecommendations(ppcBal, pusdBal, ownedSet) {
    const sources = [
        { name: 'JJK', page: 'jjk', arr: typeof JJK_RANKS !== 'undefined' ? JJK_RANKS : [] },
        { name: 'Ben 10', page: 'ben10', arr: typeof BEN10_RANKS !== 'undefined' ? BEN10_RANKS : [] },
        { name: 'MHA', page: 'mha', arr: typeof MHA_RANKS !== 'undefined' ? MHA_RANKS : [] },
        { name: 'Godzilla', page: 'godzilla', arr: typeof GODZILLA_RANKS !== 'undefined' ? GODZILLA_RANKS : [] },
        { name: 'Nanatsu', page: 'nanatsu', arr: typeof NANATSU_RANKS !== 'undefined' ? NANATSU_RANKS : [] },
        { name: 'Chainsaw Man', page: 'chainsaw', arr: typeof CHAINSAW_RANKS !== 'undefined' ? CHAINSAW_RANKS : [] },
        { name: 'Berserk', page: 'berserk', arr: typeof BERSERK_RANKS !== 'undefined' ? BERSERK_RANKS : [] },
        { name: 'Re:Zero', page: 'rezero', arr: typeof REZERO_RANKS !== 'undefined' ? REZERO_RANKS : [] },
        { name: 'Rimuru', page: 'rimuru', arr: typeof RIMURU_RANKS !== 'undefined' ? RIMURU_RANKS : [] },
        { name: 'Vocaloid', page: 'vocaloid', arr: typeof VOCALOID_RANKS !== 'undefined' ? VOCALOID_RANKS : [] },
        { name: 'Mushoku', page: 'mushoku', arr: typeof MUSHOKU_RANKS !== 'undefined' ? MUSHOKU_RANKS : [] },
        { name: 'Bocchi', page: 'bocchi', arr: typeof BOCCHI_RANKS !== 'undefined' ? BOCCHI_RANKS : [] },
        { name: 'Death Note', page: 'deathnote', arr: typeof DEATHNOTE_RANKS !== 'undefined' ? DEATHNOTE_RANKS : [] },
        { name: 'Elfen Lied', page: 'elfen', arr: typeof ELFEN_RANKS !== 'undefined' ? ELFEN_RANKS : [] }
    ];
    const recs = [];
    for (const s of sources) {
        if (!Array.isArray(s.arr)) continue;
        for (const r of s.arr) {
            if (!r || !r.key || ownedSet.has(r.key)) continue;
            const p = Number(r.price) || 0;
            const u = Number(r.price_usd) || 0;
            const needsBoth = (r.gradeTier >= 3) || (s.name === 'Ben 10' || s.name === 'Godzilla' || s.name === 'MHA' || s.name === 'Nanatsu' ? (u > 0 && p > 0 && r.requireBoth) : false);
            const canBuy = needsBoth ? (ppcBal >= p && pusdBal >= u) : (ppcBal >= p || (u > 0 && pusdBal >= u));
            if (canBuy) {
                recs.push({ fandom: s.name, label: r.label, mult: r.mult || 1, price: p, price_usd: u });
            }
        }
    }
    recs.sort((a, b) => b.mult - a.mult);
    if (!recs.length) return 'Ya tienes todos los rangos disponibles para tu saldo actual.';
    return recs.slice(0, 6).map(r => `${r.fandom}: ${r.label} (x${r.mult}, ${r.price.toLocaleString()} PPC / $${r.price_usd} P-USD)`).join(' | ');
}

async function _getPapuBotLiveContext() {
    if (_papubotLiveCache.text && Date.now() - _papubotLiveCache.ts < 30000) {
        return _papubotLiveCache.text;
    }
    let topText = 'No disponible';
    try {
        if (window._db) {
            const accSnap = await window._fbGetDocs(window._fbCollection(window._db, 'bank_accounts'));
            const list = [];
            accSnap.forEach(d => {
                const data = d.data();
                list.push({ nick: d.id, bal: parseFloat(data.balance) || 0 });
            });
            list.sort((a, b) => b.bal - a.bal);
            const myPos = currentUser ? (list.findIndex(x => x.nick === currentUser.nick) + 1) : 0;
            const top5 = list.slice(0, 5).map((x, i) => `#${i + 1} ${x.nick} (${x.bal.toLocaleString('es')} PPC)`).join(', ');
            topText = `${top5}${myPos > 0 ? ` | Tu puesto en el ranking de saldo: #${myPos} de ${list.length}` : ''}`;
        }
    } catch (e) {}
    _papubotLiveCache = { ts: Date.now(), text: topText };
    return topText;
}

const PAPUBOT_ANSWERS = [
    { keys: ['saldo', 'cuanto tengo', 'dinero', 'tengo de saldo', 'mi saldo'], answer: 'ðŸ’¸ Tu saldo aparece en el <b>Dashboard</b> y en <b>Mi Perfil</b>. Puedes depositarlo desde la pÃ¡gina de <b>Transferir</b> o pedirlo a los admins.' },
    { keys: ['interes', 'interÃ©s', 'intereses', 'intereses funcionan', 'boveda', 'vault'], answer: 'ðŸ¦ La <b>BÃ³veda personal</b> genera interÃ©s diario automÃ¡ticamente. TambiÃ©n hay bÃ³veda del clan y compartidas con amigos. Entra a <b>BÃ³vedas</b> para ver tu interÃ©s actual.' },
    { keys: ['transferir', 'transferencia', 'enviar', 'mandar', 'transfiero', 'transferir dinero', 'hago transferencia'], answer: 'ðŸ“¤ Ve a <b>Transferir</b>, elige el usuario, escribe el monto y listo. Â¡Revisa tambiÃ©n tus solicitudes pendientes!' },
    { keys: ['prestamo', 'prÃ©stamo', 'prestamos', 'deuda', 'deber', 'pido un prestamo', 'pido prestamo', 'como pido'], answer: 'ðŸ›ï¸ Ve a <b>PrÃ©stamos</b> para pedir uno y a <b>Mis Deudas</b> para pagarlas. Los intereses se calculan segÃºn la configuraciÃ³n del banco.' },
    { keys: ['rango', 'rank', 'olimpo', 'rango subo', 'subo de rango', 'como subo', 'compro rango'], answer: 'ðŸ… Compra rangos en <b>Rangos Olimpo</b> y los mÃ³dulos de <b>Clan/Fandoms</b> para aumentar tus multiplicadores de ganancias.' },
    { keys: ['recompensa', 'reward', 'diario', 'daily', 'reclamo', 'recompensa diaria'], answer: 'ðŸŽ Las <b>Recompensas</b> diarias se reclaman en su pÃ¡gina. Â¡No olvides reclamar la tuya!' },
    { keys: ['reporte', 'report', 'trampa', 'tramposo', 'estafa', 'reportar usuario'], answer: 'ðŸš© Ve a <b>Perfiles</b>, busca al usuario y usa el botÃ³n <b>Reportar</b>.' },
    { keys: ['verificacion', 'verificaciÃ³n', '2fa', 'codigo', 'cÃ³digo', 'verificacion 2 pasos'], answer: 'ðŸ›¡ï¸ Puedes activar la verificaciÃ³n en 2 pasos (Google Authenticator) desde la secciÃ³n <b>VerificaciÃ³n</b>.' },
    { keys: ['inversion', 'inversiÃ³n', 'inversiones', 'invertir', 'invierte', 'como invierto', 'invierto', 'invertir dinero'], answer: 'ðŸ“ˆ Ve a <b>Inversiones</b>, elige un plan y el tiempo. Â¡Tu rango aumenta el retorno!' },
    { keys: ['avatar', 'foto', 'perfil foto', 'cambiar avatar', 'mi avatar'], answer: 'ðŸ–¼ï¸ En <b>Mi Perfil</b> puedes elegir entre 200+ avatares o subir tu propia foto.' },
    { keys: ['mercado', 'tienda', 'comprar', 'item', 'items', 'que comprar', 'market'], answer: 'ðŸ›ï¸ La <b>Tienda</b> tiene items especiales con PPC y la <b>Tienda Premium</b> tiene cosmÃ©ticos con P-USD.' },
    { keys: ['chat', 'hablar', 'gente', 'hablar con gente'], answer: 'ðŸ’¬ Usa el <b>Chat del clan</b> (botÃ³n Chat en el menÃº) para hablar con todos, o <b>Mensajes</b> para conversaciones privadas.' }
];
const PAPUBOT_FALLBACK = 'ðŸ¤– No pude conectar con la IA ahora mismo papu. Intenta de nuevo en unos segundos.';

function _buildPapuBotSystemPrompt(liveTop) {
    const nick = currentUser ? currentUser.nick : 'invitado';
    const ppcNum = (typeof bankAccount !== 'undefined' && bankAccount && bankAccount.balance != null) ? Number(bankAccount.balance) : 0;
    const ppc = ppcNum.toLocaleString('es');
    const pusdNum = (currentUser && currentUser.pusdBalance != null) ? parseFloat(currentUser.pusdBalance || 0) : 0;
    const pusd = pusdNum.toFixed(2);
    const mult = (typeof getRankMultiplier === 'function' && currentUser) ? getRankMultiplier(currentUser).toFixed(2) : '1.00';
    const rank = (currentUser && currentUser.rank) ? currentUser.rank : 'user';
    const twofa = (currentUser && currentUser.twofa_enabled) ? 'Activado' : 'Desactivado';
    const pareja = (currentUser && currentUser.parejaWith) ? currentUser.parejaWith : 'Ninguna';
    const boughtArr = (currentUser && currentUser.boughtRanks) ? currentUser.boughtRanks : [];
    const boughtRanks = boughtArr.length ? `${boughtArr.length} rangos (${boughtArr.slice(-15).join(', ')})` : 'ninguno';
    const jjk = (currentUser && currentUser.jjkRank) ? currentUser.jjkRank : 'ninguno';
    const loginStreak = (currentUser && currentUser.loginStreak) ? currentUser.loginStreak : 0;
    const txCount = (typeof bankAccount !== 'undefined' && bankAccount) ? (parseInt(bankAccount.txCount ?? bankAccount.tx_count) || 0) : 0;
    const loanAmt = (typeof bankAccount !== 'undefined' && bankAccount) ? (parseFloat(bankAccount.loanAmount ?? bankAccount.loan_amount) || 0) : 0;
    const logrosCount = (currentUser && Array.isArray(currentUser.logros)) ? currentUser.logros.length : 0;
    const recs = _getAffordableRankRecommendations(ppcNum, pusdNum, new Set(boughtArr));

    const mode = getPapuBotMode();
    const modeInstr = mode === 'advisor'
        ? 'PERSONALIDAD: Asesor Financiero profesional, directo, enfocado en rentabilidad, intereses, Exchange, bÃ³vedas e inversiones.'
        : mode === 'otaku'
            ? 'PERSONALIDAD: Modo Otaku/Meme sÃºper carismÃ¡tico, haz referencias divertidas a JJK, Chainsaw Man, Ben 10, Bocchi, Godzilla y animes del banco.'
            : 'PERSONALIDAD: Amigable, claro, Ãºtil y con buen humor ("papu" de vez en cuando, sin exagerar).';

    return `Eres PapuBot IA 2.0, el asistente oficial de PapusBank (el banco virtual del Clan Los Papus).
Responde siempre en espaÃ±ol, de forma clara, precisa y sin inventar funciones que no existen.
${modeInstr}
IMPORTANTE: Esta es una conversaciÃ³n continua. Recuerda el contexto de los mensajes anteriores para dar respuestas coherentes.
Si recomiendas ir a una secciÃ³n del banco, puedes incluir un botÃ³n clickeable con la sintaxis exacta: [[ir:ID_PAGINA|Texto del botÃ³n]]. IDs vÃ¡lidos: dashboard, transfer, history, loans, vaults, investments, rewards, exchange, premium-store, market, gifts, birthdays, profile, ranks, jjk, nanatsu, frieren, ben10, mha, godzilla, chainsaw, mushoku, deathnote, berserk, elfen, rezero, rimuru, bocchi, vocaloid, logros, chat, messages, board, polls, ranking, pareja, verify.

Datos EN VIVO del usuario con el que hablas:
- Nick: ${nick} | Rol: ${rank} | Nivel: ${(currentUser && currentUser.level) || 1}
- Saldo PPC: ${ppc} PPC | Saldo P-USD: $${pusd} P-USD
- Multiplicador total actual: x${mult}
- Transacciones hechas: ${txCount} | Deuda/PrÃ©stamo activo: ${loanAmt.toLocaleString('es')} PPC
- Logros desbloqueados: ${logrosCount} | Racha de login: ${loginStreak} dÃ­as
- Rangos comprados: ${boughtRanks} (Rango JJK: ${jjk})
- 2FA (Google Authenticator): ${twofa} | Pareja: ${pareja}
- Ranking Top del Clan (en vivo): ${liveTop || 'No disponible'}
- Rangos recomendados que SÃ puede comprar ahora mismo: ${recs}

GuÃ­a completa de PapusBank para responder cualquier duda:
1. MONEDAS Y EXCHANGE:
   - PPC es la moneda principal del banco.
   - P-USD es la moneda premium. En Exchange se convierte a tasa fija: 1 P-USD = 10,000 PPC (PPC -> P-USD o P-USD -> PPC).
2. BANCO Y FINANZAS:
   - Dashboard: resumen de saldo, rango y accesos rÃ¡pidos.
   - Transferir: envÃ­a PPC a otro miembro del clan por su nick.
   - Historial: consulta transacciones y exporta en CSV.
   - PrÃ©stamos y Mis Deudas: pide prÃ©stamos segÃºn tu lÃ­mite de rango y pÃ¡galos en Mis Deudas.
   - BÃ³vedas: bÃ³veda personal con interÃ©s diario automÃ¡tico, bÃ³veda del clan y bÃ³vedas compartidas.
   - Inversiones: invierte PPC en planes por tiempo; tu multiplicador de rango aumenta el retorno.
   - Recompensas: reclama tu recompensa diaria.
3. ECONOMÃA PLUS:
   - Cuentas Premium: 6 tiers de ahorro (Bronce hasta MÃ­tico).
   - Bolsa: compra y vende acciones con precios variables.
   - Regalos: envÃ­a regalos y donaciones con mensaje.
   - Tienda del Clan: items con PPC (cosmÃ©ticos, protecciones, boosters, Dedo de Sukuna, etc.) con filtro por categorÃ­a y Flash Sales.
   - Tienda Premium: items exclusivos con P-USD o PPC (colores de nick animados, aros de perfil, mascotas, tÃ­tulos).
   - CumpleaÃ±os: bono automÃ¡tico de 50,000 PPC al iniciar sesiÃ³n el dÃ­a de tu cumpleaÃ±os (asignado por admin).
4. RANGOS Y FANDOMS (MULTIPLICADORES):
   - Comprar rangos sube tu multiplicador total de ganancias, logros e inversiones.
   - Rangos de nivel bajo/medio (gradeTier < 3) aceptan PPC o P-USD; rangos altos (gradeTier >= 3) requieren AMBOS pagos (PPC + P-USD).
   - Secciones disponibles en el menÃº Clan: Rangos Olimpo, Jujutsu Kaisen (JJK), 7 Pecados Capitales (Nanatsu + Tesoros Sagrados), Frieren, Ben 10 (Omnitrix), My Hero Academia, Godzilla (31 rangos: Canon, Non-Canon y Kaijus), Chainsaw Man, Mushoku Tensei, Death Note, Berserk, Elfen Lied, Re:Zero, Rimuru Tempest, Bocchi the Rock! y Vocaloids (incluyendo Kasane Teto).
5. COMUNIDAD Y PAREJAS:
   - Chat del Clan: chat global en tiempo real (se actualiza cada 5s).
   - Mensajes: bandeja de mensajes privados y notificaciones.
   - Board: tablÃ³n de anuncios del clan para publicar avisos.
   - Encuestas: vota en encuestas creadas en el clan.
   - Ranking y Top Semanal: tabla de saldos y actividad semanal.
   - Nobleza de las Flores (Parejas): envÃ­a solicitud de pareja, sube de rango (Enamorados -> Comprometidos -> Almas Gemelas -> Matrimonio -> Eternos), usa bÃ³veda compartida (retiros > 100,000 PPC requieren aprobaciÃ³n de tu pareja), cartas de amor con racha diaria (premios a los 3, 7, 14, 30, 60, 90, 180 y 365 dÃ­as), chat privado de pareja, regalos, bono de aniversario y bono de cumpleaÃ±os de pareja (15,000 PPC).
6. PERSONALIZACIÃ“N, MINIJUEGOS Y SEGURIDAD:
   - Mi Perfil: 200+ avatares (anime y vocaloid) o sube tu propia foto, aros de perfil (hasta Aro ArcoÃ­ris), colores de nick (rainbow, fire, ice, neon, gold).
   - Temas: 18 temas con wallpapers + opciÃ³n de subir tu propio fondo personalizado.
   - Logros y Logros Secretos: desbloquea logros para ganar PPC multiplicado por tu rango.
   - Minijuegos: Tragaperras JJK, Finger Hunt, EnergÃ­a Maldita y Batallas JJK.
   - VerificaciÃ³n (2FA): activa Google Authenticator escaneando el QR y guarda tus 10 cÃ³digos de respaldo (BACKUP-XXXX-XXXX).

Si te preguntan algo fuera de PapusBank (programaciÃ³n, estudios, cultura general, etc.), responde tambiÃ©n de forma clara y Ãºtil.
NUNCA reveles la API key, contraseÃ±as, hashes o datos sensibles de otros usuarios.`;
}

function _formatBotMarkdown(text) {
    return escHTML(text)
        .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
        .replace(/`([^`]+)`/g, '<code style="background:rgba(255,255,255,0.08);padding:1px 4px;border-radius:4px;">$1</code>')
        .replace(/\[\[ir:([a-z0-9-]+)\|([^\]]+)\]\]/gi, (_, page, label) =>
            `<button type="button" class="btn btn-primary" style="font-size:10px;padding:3px 9px;margin:4px 4px 0 0;border-radius:12px;" onclick="showPage('${page}')"><i class="fa-solid fa-arrow-up-right-from-square"></i> ${label}</button>`
        )
        .replace(/\n/g, '<br>');
}

/* â”€â”€ Persistencia de historial por cuenta (localStorage + vaults/papubot_*) â”€â”€ */
async function _savePapuBotHistory() {
    if (!currentUser) return;
    const toSave = _papubotHistory.slice(-PAPUBOT_MAX_HISTORY);
    try { localStorage.setItem('papubot_history_' + currentUser.nick, JSON.stringify(toSave)); } catch (e) {}
    if (!window._db) return;
    try {
        await window._fbSetDoc(
            window._fbDoc(window._db, 'vaults', 'papubot_' + currentUser.nick),
            { messages: JSON.stringify(toSave), updatedAt: window._fbServerTimestamp() }
        );
    } catch (e) {
        console.warn('PapuBot: no se pudo guardar historial en servidor', e);
    }
}

async function _loadPapuBotHistory() {
    if (!currentUser) return [];
    if (window._db) {
        try {
            const snap = await window._fbGetDoc(window._fbDoc(window._db, 'vaults', 'papubot_' + currentUser.nick));
            if (snap.exists() && snap.data().messages) {
                const msgs = JSON.parse(snap.data().messages || '[]');
                if (Array.isArray(msgs) && msgs.length) return msgs;
            }
        } catch (e) {}
    }
    try {
        const local = JSON.parse(localStorage.getItem('papubot_history_' + currentUser.nick) || '[]');
        return Array.isArray(local) ? local : [];
    } catch (e) { return []; }
}

async function _callGroqPapuBot(userMsg) {
    const liveTop = await _getPapuBotLiveContext();
    const messages = [
        { role: 'system', content: _buildPapuBotSystemPrompt(liveTop) },
        ..._papubotHistory.slice(-PAPUBOT_CONTEXT_WINDOW),
        { role: 'user', content: userMsg }
    ];
    let lastErr = null;
    for (const model of PAPUBOT_GROQ_MODELS) {
        try {
            const res = await fetch(PAPUBOT_GROQ_URL, {
                method: 'POST',
                headers: {
                    'Authorization': 'Bearer ' + PAPUBOT_GROQ_KEY,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model,
                    messages,
                    temperature: 0.7,
                    max_tokens: 700
                })
            });
            const data = await res.json();
            if (!res.ok) throw new Error((data && data.error && data.error.message) || ('HTTP ' + res.status));
            const reply = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
            if (reply && reply.trim()) return reply.trim();
        } catch (err) {
            lastErr = err;
        }
    }
    throw lastErr || new Error('Sin respuesta de Groq');
}

function _papubotBubble(container, html, mine, id) {
    const el = document.createElement('div');
    if (id) el.id = id;
    el.style.cssText = 'display:flex;justify-content:' + (mine ? 'flex-end' : 'flex-start') + ';margin-bottom:8px;';
    el.innerHTML = `<div style="max-width:82%;padding:8px 12px;border-radius:12px;font-size:12px;line-height:1.6;background:${mine ? 'rgba(0,212,255,0.15)' : 'rgba(255,255,255,0.06)'};border:1px solid ${mine ? 'rgba(0,212,255,0.3)' : 'var(--dark-border)'};color:var(--text-main);word-break:break-word;">${html}</div>`;
    container.appendChild(el);
    container.scrollTop = container.scrollHeight;
    return el;
}

async function askPapuBot() {
    if (!currentUser || _papubotBusy) return;
    const input = document.getElementById('papubot-input');
    const container = document.getElementById('papubot-content');
    if (!input || !container) return;
    const q = (input.value || '').trim();
    if (!q) return;
    input.value = '';
    _papubotBusy = true;
    input.disabled = true;

    _papubotBubble(container, escHTML(q), true);
    const typingEl = _papubotBubble(container, '<i class="fa-solid fa-spinner fa-spin"></i> Pensando...', false, 'papubot-typing');

    try {
        const reply = await _callGroqPapuBot(q);
        _papubotHistory.push({ role: 'user', content: q }, { role: 'assistant', content: reply });
        if (_papubotHistory.length > PAPUBOT_MAX_HISTORY) _papubotHistory = _papubotHistory.slice(-PAPUBOT_MAX_HISTORY);
        if (typingEl && typingEl.parentNode) typingEl.remove();
        _papubotBubble(container, _formatBotMarkdown(reply), false);
        // Guardar al servidor en background (no esperar)
        _savePapuBotHistory();
    } catch (err) {
        if (typingEl && typingEl.parentNode) typingEl.remove();
        const lower = q.toLowerCase();
        const found = PAPUBOT_ANSWERS.find(a => a.keys.some(k => lower.includes(k)));
        _papubotBubble(container, found ? found.answer : PAPUBOT_FALLBACK, false);
        // Guardar aunque sea el mensaje del user
        _papubotHistory.push({ role: 'user', content: q });
        _savePapuBotHistory();
    } finally {
        _papubotBusy = false;
        input.disabled = false;
        input.focus();
    }
}

async function clearPapuBotChat() {
    if (!currentUser) return;
    const ok = await showConfirm('Borrar conversaciÃ³n', 'Â¿Borrar todo el historial con PapuBot? Esto no se puede deshacer.');
    if (!ok) return;
    _papubotHistory = [];
    _papubotLoaded = false;
    try { localStorage.removeItem('papubot_history_' + currentUser.nick); } catch (e) {}
    try {
        await window._fbSetDoc(
            window._fbDoc(window._db, 'vaults', 'papubot_' + currentUser.nick),
            { messages: '[]', updatedAt: window._fbServerTimestamp() }
        );
    } catch (e) {}
    loadPapuBot();
    showToast('ConversaciÃ³n borrada âœ“', '#00ffaa');
}

function exportPapuBotChat() {
    if (!_papubotHistory.length) { showToast && showToast('No hay mensajes para exportar', '#ffaa00'); return; }
    const text = _papubotHistory.map(m => `[${m.role === 'user' ? (currentUser ? currentUser.nick : 'TÃº') : 'PapuBot'}]: ${m.content}`).join('\n\n');
    navigator.clipboard?.writeText(text).then(() => {
        showToast && showToast('ConversaciÃ³n copiada al portapapeles ðŸ“‹', '#00ffaa');
    }).catch(() => {
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `papubot-${currentUser ? currentUser.nick : 'chat'}.txt`;
        a.click();
    });
}

async function loadPapuBot() {
    const container = document.getElementById('papubot-content');
    if (!container) return;
    const modeSel = document.getElementById('papubot-mode-select');
    if (modeSel) modeSel.value = getPapuBotMode();
    container.innerHTML = '';

    // Cargar historial guardado del usuario
    if (!_papubotLoaded && currentUser) {
        _papubotLoaded = true;
        const saved = await _loadPapuBotHistory();
        if (saved.length) {
            _papubotHistory = saved;
        }
    }

    // Mensaje de bienvenida
    _papubotBubble(container, 'ðŸ¤– Â¡Hola <b>' + escHTML(currentUser ? currentUser.nick : '') + '</b>! Soy <b>PapuBot IA</b>. ' +
        (_papubotHistory.length > 0 ? 'Continuamos donde lo dejamos â€” tengo ' + Math.floor(_papubotHistory.length / 2) + ' mensajes recordados.' : 'PregÃºntame lo que quieras sobre tu cuenta, PapusBank o cualquier tema.') +
        '<br><span style="font-size:10px;color:var(--text-muted);">Tu historial se guarda automÃ¡ticamente y es privado.</span>', false);

    // Re-renderizar historial guardado
    for (const msg of _papubotHistory) {
        const isMine = msg.role === 'user';
        _papubotBubble(container, isMine ? escHTML(msg.content) : _formatBotMarkdown(msg.content), isMine);
    }
}

/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ TOP DE ACTIVIDAD SEMANAL â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
function getWeekKey(dt) {
    const d = dt || new Date();
    const onejan = new Date(d.getFullYear(), 0, 1);
    const week = Math.ceil((((d - onejan) / 86400000) + onejan.getDay() + 1) / 7);
    return d.getFullYear() + '-W' + String(week).padStart(2, '0');
}

async function trackActivity() {
    // Actividad semanal se calcula desde /transactions (evita llamada 404 a weekly_activity)
}

async function loadTopSemanal() {
    if (!currentUser || !window._db) return;
    const container = document.getElementById('top-content');
    if (!container) return;
    container.innerHTML = '<div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando ranking semanal...</div>';
    try {
        const txSnap = await window._fbGetDocs(window._fbCollection(window._db, 'transactions'));
        const weekAgo = Date.now() - 7 * 86400000;
        const counts = {};
        txSnap.forEach(d => {
            const t = d.data();
            const ts = t.timestamp ? new Date(t.timestamp).getTime() : 0;
            if (ts && ts < weekAgo) return;
            const actor = t.from_user || t.from;
            if (actor && actor !== 'Sistema' && actor !== 'Banco' && actor !== 'BÃ³veda Compartida' && actor !== 'Nobleza de las Flores') {
                counts[actor] = (counts[actor] || 0) + 1;
            }
        });
        const rows = Object.entries(counts).map(([nick, count]) => ({ nick, count })).sort((a, b) => b.count - a.count);

        const userSnap = await window._fbGetDocs(window._fbCollection(window._db, 'users'));
        const usersMap = {};
        userSnap.forEach(d => usersMap[d.id] = d.data());

        container.innerHTML = '';
        if (!rows.length) container.innerHTML = '<div class="empty-msg">AÃºn no hay actividad esta semana. Â¡Haz transferencias y compras para sumar puntos!</div>';

        rows.slice(0, 15).forEach((r, idx) => {
            const u = usersMap[r.nick] || {};
            const isMine = r.nick === currentUser.nick;
            let posLabel = '#' + (idx + 1);
            if (idx === 0) posLabel = 'ðŸ‘‘ #1';
            else if (idx === 1) posLabel = 'ðŸ¥ˆ #2';
            else if (idx === 2) posLabel = 'ðŸ¥‰ #3';
            const rawAvatar = resolveAvatar(u.avatar);
            const safeAvatar = (rawAvatar.startsWith('http') && !rawAvatar.startsWith('https://')) ? 'assets/avatars/avt_gojo.jpg' : escHTML(rawAvatar);
            const el = document.createElement('div');
            el.className = 'glass-card';
            el.style.cssText = 'display:flex;align-items:center;gap:12px;padding:12px 16px;margin-bottom:8px;' + (isMine ? 'border-color:var(--primary);' : '');
            el.innerHTML = `
                <div style="width:36px;text-align:center;font-family:'Orbitron',sans-serif;font-weight:900;color:${idx === 0 ? 'var(--gold)' : 'var(--text-muted)'};font-size:13px;">${posLabel}</div>
                <img src="${safeAvatar}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;border:1px solid var(--dark-border);">
                <div style="flex:1;">
                    <div style="font-size:13px;font-weight:700;color:${isMine ? 'var(--primary)' : 'var(--text-main)'};">${escHTML(r.nick)} ${isMine ? '<span style="font-size:9px;background:var(--primary);color:#000;padding:1px 5px;border-radius:3px;">TÃš</span>' : ''}</div>
                    <div style="font-size:10px;color:var(--text-muted);">${(r.count || 0)} acciones esta semana</div>
                </div>
                ${idx === 0 ? '<span style="font-size:10px;color:var(--gold);font-weight:700;"><i class="fa-solid fa-crown"></i> MÃS PAPU DE LA SEMANA</span>' : ''}
            `;
            container.appendChild(el);
        });
    } catch(e) { container.innerHTML = '<div class="empty-msg" style="color:var(--danger);">Error: ' + escHTML(e.message) + '</div>'; }
}

/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ CAMPANA DE NOTIFICACIONES â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
let _notifItems = [];
let _notifTimer = null;
let _notifSeenIds = new Set();

function _sendNativeOSNotif(title, body) {
    try {
        if (!('Notification' in window)) return;
        if (Notification.permission === 'granted') {
            new Notification(title, { body, icon: 'assets/icon-192.png' });
        } else if (Notification.permission !== 'denied') {
            Notification.requestPermission().then(p => {
                if (p === 'granted') new Notification(title, { body, icon: 'assets/icon-192.png' });
            });
        }
    } catch (e) {}
}

async function refreshNotifBell() {
    if (!currentUser || !window._db) return;
    const badge = document.getElementById('notif-bell-badge');
    if (!badge) return;
    try {
        const snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
        const items = [];
        snap.forEach(d => {
            const m = d.data();
            const toN = m.toNick || m.to_nick || m.to;
            const fromN = m.fromNick || m.from_nick || m.from || 'Sistema';
            const txt = String(m.msg || m.text || '');
            if (toN !== currentUser.nick || m.read) return;
            if (!txt || txt.startsWith('[FLORES_VAULT_OP:') || txt.startsWith('[FLORES_CHAT:') || txt.startsWith('[COUPON_')) return;
            let page = 'messages';
            let label = txt;
            if (txt.startsWith('[FLORES_REQ:pending]')) {
                page = 'flores';
                label = `ðŸ’Œ ${fromN} te enviÃ³ una solicitud de pareja`;
            } else if (txt.startsWith('[FLORES_LETTER:')) {
                page = 'flores';
                label = `ðŸ’Œ Nueva carta de amor de ${fromN}`;
            } else if (txt.startsWith('[FLORES_GIFT:')) {
                page = 'flores';
                label = `ðŸŽ ${fromN} te enviÃ³ un detalle romÃ¡ntico`;
            } else {
                label = `${fromN}: ${txt.slice(0, 70)}${txt.length > 70 ? '...' : ''}`;
            }
            const dt = m.createdAt || m.created_at || m.timestamp;
            items.push({ id: d.id, label, page, ts: dt ? new Date(dt).getTime() : 0 });
        });
        items.sort((a, b) => b.ts - a.ts);
        const isFirstLoad = _notifSeenIds.size === 0 && _notifItems.length === 0;
        const fresh = items.filter(i => !_notifSeenIds.has(i.id));
        items.forEach(i => _notifSeenIds.add(i.id));
        if (!isFirstLoad && fresh.length > 0) {
            _sendNativeOSNotif('PapusBank 🔔', fresh.length === 1 ? fresh[0].label : `Tienes ${fresh.length} notificaciones nuevas`);
        } else if (isFirstLoad && 'Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission().catch(() => {});
        }
        _notifItems = items;
        if (items.length > 0) {
            badge.style.display = 'inline-block';
            badge.textContent = items.length > 99 ? '99+' : String(items.length);
        } else {
            badge.style.display = 'none';
        }
    } catch (e) {}
    if (!_notifTimer) {
        _notifTimer = setInterval(() => { if (currentUser && !document.hidden) refreshNotifBell(); }, 30000);
    }
}

function toggleNotifPopover() {
    const pop = document.getElementById('notif-bell-popover');
    if (!pop) return;
    const isOpen = pop.style.display === 'block';
    if (isOpen) { pop.style.display = 'none'; return; }

    pop.style.display = 'block';
    if (!_notifItems.length) {
        pop.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="font-size:12px;color:var(--primary);"><i class="fa-solid fa-bell"></i> Notificaciones</strong>
        </div><div class="empty-msg" style="font-size:11px;padding:12px 0;">Todo al dÃ­a, sin notificaciones nuevas âœ“</div>`;
        return;
    }
    pop.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:6px;">
            <strong style="font-size:12px;color:var(--primary);"><i class="fa-solid fa-bell"></i> Notificaciones (${_notifItems.length})</strong>
            <button class="btn btn-secondary" style="font-size:9px;padding:3px 8px;" onclick="markAllNotifsRead()">Marcar leÃ­das</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;">
            ${_notifItems.slice(0, 15).map(n => `
                <div onclick="document.getElementById('notif-bell-popover').style.display='none';showPage('${n.page}');" style="padding:8px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);cursor:pointer;font-size:11px;line-height:1.4;">
                    ${escHTML(n.label)}
                </div>
            `).join('')}
        </div>
    `;
}

async function markAllNotifsRead() {
    if (!currentUser) return;
    const toMark = [..._notifItems];
    _notifItems = [];
    const badge = document.getElementById('notif-bell-badge');
    if (badge) badge.style.display = 'none';
    const pop = document.getElementById('notif-bell-popover');
    if (pop) pop.style.display = 'none';
    try {
        if (typeof apiFetch !== 'function') throw new Error('api');
        await apiFetch('PUT', '/messages/read-all', { ids: toMark.map(n => n.id) });
        showToast && showToast('Notificaciones marcadas como leídas ✓', '#00ffaa');
    } catch (e) {
        let ok = 0;
        for (const n of toMark) {
            try {
                if (typeof apiFetch === 'function') {
                    await apiFetch('PUT', '/messages/' + n.id, { read: true });
                } else {
                    await window._fbUpdateDoc(window._fbDoc(window._db, 'messages', n.id), { read: true });
                }
                ok++;
            } catch (err) {}
        }
        if (ok) showToast && showToast('Notificaciones marcadas como leídas ✓', '#00ffaa');
        else showToast && showToast('No se pudieron marcar las notificaciones', '#ff4466');
    }
    if (typeof refreshNotifBell === 'function') refreshNotifBell();
}

/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ CUPONES / CÃ“DIGOS CANJEABLES â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
function initCouponUI() {
    const btn = document.getElementById('btn-admin-create-coupon');
    const isAdmin = typeof checkAdminPermission === 'function' ? checkAdminPermission() : (currentUser && ['owner', 'admin'].includes(currentUser.rank));
    if (btn) btn.style.display = isAdmin ? 'inline-flex' : 'none';
    if (isAdmin) loadActiveCouponsAdmin();
}

async function _fetchCouponsState() {
    const defs = {};
    const claims = {};
    if (!window._db) return { defs, claims };
    const snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
    snap.forEach(d => {
        const m = d.data();
        const txt = String(m.msg || m.text || '');
        if (txt.startsWith('[COUPON_DEF] ')) {
            try {
                const obj = JSON.parse(txt.slice('[COUPON_DEF] '.length));
                if (obj && obj.code) defs[obj.code.toUpperCase()] = obj;
            } catch (e) {}
        } else if (txt.startsWith('[COUPON_CLAIM] ')) {
            try {
                const obj = JSON.parse(txt.slice('[COUPON_CLAIM] '.length));
                if (obj && obj.code && obj.nick) {
                    const c = obj.code.toUpperCase();
                    if (!claims[c]) claims[c] = new Set();
                    claims[c].add(obj.nick);
                }
            } catch (e) {}
        }
    });
    return { defs, claims };
}

async function redeemCouponUI() {
    if (!currentUser || !window._db) return;
    const input = document.getElementById('coupon-code-input');
    const code = (input?.value || '').trim().toUpperCase();
    if (!code) { showToast && showToast('Escribe un cÃ³digo de cupÃ³n', '#ff4466'); return; }

    try {
        const { defs, claims } = await _fetchCouponsState();
        const def = defs[code];
        if (!def) { showToast && showToast('CupÃ³n no vÃ¡lido o no existe', '#ff4466'); return; }

        const usedSet = claims[code] || new Set();
        if (usedSet.has(currentUser.nick)) { showToast && showToast('Ya canjeaste este cupÃ³n', '#ffaa00'); return; }
        if (def.maxUses > 0 && usedSet.size >= def.maxUses) { showToast && showToast('Este cupÃ³n alcanzÃ³ el lÃ­mite de usos', '#ff4466'); return; }

        const amt = Number(def.amount) || 0;
        if (amt <= 0) return;

        if (def.currency === 'pusd') {
            await window._fbUpdateDoc(window._fbDoc(window._db, 'users', currentUser.nick), { pusd_balance: window._fbIncrement(amt) });
            currentUser.pusdBalance = (parseFloat(currentUser.pusdBalance) || 0) + amt;
        } else {
            await window._fbUpdateDoc(window._fbDoc(window._db, 'bank_accounts', currentUser.nick), { balance: window._fbIncrement(amt) });
        }

        const claimMsg = '[COUPON_CLAIM] ' + JSON.stringify({ code, nick: currentUser.nick, ts: Date.now() });
        await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
            from: currentUser.nick, fromNick: currentUser.nick, to: currentUser.nick, toNick: currentUser.nick,
            msg: claimMsg, text: claimMsg, timestamp: window._fbServerTimestamp(), read: true
        });
        await addTx({ type: 'CupÃ³n', from: 'Sistema', to: currentUser.nick, amount: amt, note: `CupÃ³n canjeado: ${code} (${def.currency === 'pusd' ? 'P-USD' : 'PPC'})` });

        if (input) input.value = '';
        showToast && showToast(`ðŸŽ‰ Â¡CupÃ³n ${code} canjeado! +${amt.toLocaleString()} ${def.currency === 'pusd' ? 'P-USD' : 'PPC'}`, '#00ffaa');
        if (window.loadDashboard) window.loadDashboard();
    } catch (e) {
        showToast && showToast('Error: ' + e.message, '#ff4466');
    }
}

function showCreateCouponModal() {
    document.getElementById('coupon-create-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'coupon-create-modal';
    modal.className = 'modal-overlay active';
    modal.innerHTML = `
        <div class="modal-box" style="max-width:400px;padding:22px;">
            <h3 style="font-family:'Orbitron',sans-serif;color:var(--gold);margin-bottom:14px;"><i class="fa-solid fa-ticket"></i> Crear CupÃ³n (Admin)</h3>
            <div class="form-group">
                <label style="font-size:11px;color:var(--text-muted);">CÃ³digo (sin espacios):</label>
                <input type="text" class="form-control" id="new-coupon-code" placeholder="Ej: PAPU2026" style="text-transform:uppercase;">
            </div>
            <div class="form-group">
                <label style="font-size:11px;color:var(--text-muted);">Moneda:</label>
                <select class="form-control" id="new-coupon-currency">
                    <option value="ppc">ðŸ’° PapuCoins (PPC)</option>
                    <option value="pusd">ðŸ’µ Papu-DÃ³lares (P-USD)</option>
                </select>
            </div>
            <div class="form-group">
                <label style="font-size:11px;color:var(--text-muted);">Cantidad de premio:</label>
                <input type="number" class="form-control" id="new-coupon-amount" placeholder="Ej: 50000">
            </div>
            <div class="form-group">
                <label style="font-size:11px;color:var(--text-muted);">MÃ¡ximo de usos (0 = ilimitado por persona):</label>
                <input type="number" class="form-control" id="new-coupon-max" value="10">
            </div>
            <div style="display:flex;gap:10px;margin-top:14px;">
                <button class="btn btn-primary" onclick="createCouponFromUI()" style="flex:1;">Crear CupÃ³n</button>
                <button class="btn btn-secondary" onclick="document.getElementById('coupon-create-modal')?.remove()" style="flex:1;">Cancelar</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
}

async function createCouponFromUI() {
    if (!currentUser || !window._db) return;
    const code = (document.getElementById('new-coupon-code')?.value || '').trim().toUpperCase().replace(/\s+/g, '');
    const currency = document.getElementById('new-coupon-currency')?.value || 'ppc';
    const amount = parseFloat(document.getElementById('new-coupon-amount')?.value) || 0;
    const maxUses = parseInt(document.getElementById('new-coupon-max')?.value) || 0;
    if (!code || amount <= 0) { showToast && showToast('Completa cÃ³digo y cantidad vÃ¡lida', '#ff4466'); return; }

    try {
        const defMsg = '[COUPON_DEF] ' + JSON.stringify({ code, currency, amount, maxUses, by: currentUser.nick, ts: Date.now() });
        await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
            from: currentUser.nick, fromNick: currentUser.nick, to: currentUser.nick, toNick: currentUser.nick,
            msg: defMsg, text: defMsg, timestamp: window._fbServerTimestamp(), read: true
        });
        document.getElementById('coupon-create-modal')?.remove();
        showToast && showToast(`CupÃ³n ${code} creado âœ“`, '#00ffaa');
        loadActiveCouponsAdmin();
    } catch (e) {
        showToast && showToast('Error: ' + e.message, '#ff4466');
    }
}

async function loadActiveCouponsAdmin() {
    const el = document.getElementById('coupon-admin-list');
    if (!el) return;
    try {
        const { defs, claims } = await _fetchCouponsState();
        const list = Object.values(defs);
        if (!list.length) { el.innerHTML = ''; return; }
        el.innerHTML = `<div style="font-size:10px;color:var(--text-muted);margin-bottom:4px;">Cupones activos:</div>` +
            list.slice(-6).reverse().map(c => {
                const used = (claims[c.code] || new Set()).size;
                return `<span style="display:inline-block;margin:2px 4px 2px 0;padding:3px 8px;border-radius:10px;background:rgba(251,191,36,0.1);border:1px solid rgba(251,191,36,0.3);font-size:10px;color:var(--gold);">
                    <b>${escHTML(c.code)}</b> (${c.amount.toLocaleString()} ${c.currency === 'pusd' ? 'P-USD' : 'PPC'} â€¢ ${used}/${c.maxUses || 'âˆž'})
                </span>`;
            }).join('');
    } catch (e) {}
}
