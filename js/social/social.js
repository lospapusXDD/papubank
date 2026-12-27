/* ═══════════════════════════════════════════════
   SOCIAL PACK: Mensajes privados, Encuestas, Karma,
   PapuBot y Top de actividad semanal
═══════════════════════════════════════════════ */

/* ─────────────── MENSAJES PRIVADOS ─────────────── */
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
        if (!partners.length) container.innerHTML = '<div class="empty-msg">Aún no tienes conversaciones. Envía el primer mensaje ✉️</div>';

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

        // Marcar como leídos
        conv.filter(m => m.to === currentUser.nick && !m.read).forEach(m => {
            window._fbUpdateDoc(window._fbDoc(window._db, 'messages', m.id), { read: true }).catch(() => {});
        });

        body.innerHTML = '';
        if (!conv.length) body.innerHTML = '<div class="empty-msg">Sin mensajes aún. ¡Empieza tú!</div>';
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
        else { showToast ? showToast('Mensaje enviado ✓', '#00ffaa') : alert('Enviado'); loadInbox(); }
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

/* ─────────────── ENCUESTAS DEL CLAN ─────────────── */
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
        if (!polls.length) container.innerHTML = '<div class="empty-msg">No hay encuestas aún. ¡Pide al admin que cree una!</div>';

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
                            <span style="color:var(--gold);font-size:11px;">${voters.length} · ${pct}%</span>
                        </div>
                    </button>
                `;
            });
            card.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                    <span style="font-family:'Orbitron',sans-serif;font-weight:700;font-size:13px;color:var(--primary);"><i class="fa-solid fa-poll"></i> ${escHTML(p.question || p.title || 'Encuesta')}</span>
                    <span style="font-size:10px;color:var(--text-muted);">${ended ? '<span style="color:var(--danger);">TERMINADA</span>' : 'Quedan ' + Math.max(0, Math.ceil((endsAt - now) / 86400000)) + ' días'}</span>
                </div>
                ${optsHtml}
                <div style="font-size:10px;color:var(--text-muted);">${votedBy.length} participante(s) · creada por <strong style="color:var(--gold);">${escHTML(p.created_by || p.author || 'Admin')}</strong></div>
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
        if (Date.now() > created + POLL_DURATION_DAYS * 86400000) { showToast ? showToast('La encuesta ya terminó', '#ff4466') : alert('Terminada'); return; }
        const votesRaw = p.votesRaw || {};
        if (votesRaw[currentUser.nick] !== undefined) { showToast ? showToast('Ya votaste en esta encuesta', '#ffd700') : alert('Ya votaste'); return; }
        await apiFetch('POST', '/polls/' + pollId + '/vote', { nick: currentUser.nick, option: optionIdx });
        await window._fbUpdateDoc(window._fbDoc(window._db, 'users', currentUser.nick), { votedPolls: window._fbIncrement(1) });
        showToast ? showToast('Voto registrado ✓', '#00ffaa') : alert('Votado');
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
        showToast ? showToast('Recibiste ' + POLL_REWARD_PPC + ' PPC por participar en encuestas ✓', '#ffd700') : alert('Recompensa');
        // onSnapshot ya actualiza bankAccount automáticamente
    }
}

async function createPoll() {
    if (!window._db || !checkAdminPermission()) { showToast ? showToast('Solo admins pueden crear encuestas', '#ff4466') : alert('Sin permiso'); return; }
    const title = (document.getElementById('poll-title-input')?.value || '').trim();
    const opt1 = (document.getElementById('poll-opt1-input')?.value || '').trim();
    const opt2 = (document.getElementById('poll-opt2-input')?.value || '').trim();
    const opt3 = (document.getElementById('poll-opt3-input')?.value || '').trim();
    if (!title || !opt1 || !opt2) { showToast ? showToast('Título y 2 opciones mínimo', '#ff4466') : alert('Incompleto'); return; }
    const options = [opt1, opt2];
    if (opt3) options.push(opt3);
    try {
        await window._fbAddDoc(window._fbCollection(window._db, 'polls'), {
            question: title, options: options, votes: {}, participants: [],
            created_by: currentUser.nick, created: window._fbServerTimestamp()
        });
        ['poll-title-input','poll-opt1-input','poll-opt2-input','poll-opt3-input'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
        showToast ? showToast('Encuesta creada ✓', '#00ffaa') : alert('Creada');
        loadPolls();
    } catch(e) { showToast ? showToast('Error: ' + e.message, '#ff4466') : alert('Error'); }
}

/* ─────────────── KARMA / REPUTACIÓN ─────────────── */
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

/* ─────────────── PAPUBOT (IA) — Conversación persistente por usuario ───────────────
 * La clave de la IA (Groq) YA NO vive en el navegador: el frontend llama al backend
 * (POST /api/v4/ai/papubot, ver backend-patches/routes/ai_v4.js) y el servidor usa
 * la variable de entorno GROQ_API_KEY. Si el endpoint aún no está desplegado,
 * PapuBot responde con las respuestas rápidas locales (PAPUBOT_ANSWERS). */
const PAPUBOT_AI_PATH = '/v4/ai/papubot';
let _papubotHistory = [];
let _papubotBusy = false;
let _papubotLoaded = false;
const PAPUBOT_MAX_HISTORY = 50;    // Max mensajes guardados por usuario
const PAPUBOT_CONTEXT_WINDOW = 14; // Últimos N mensajes enviados a la IA
let _papubotLiveCache = { ts: 0, text: '' };

/* "Sin filtros" y "Psicólogo" solo se ofrecen si el servidor ya los sabe usar (GET /v4/ai/modos). */
let _papubotModosListos = false;
async function _papuBotRevisarModos() {
    if (!_papubotModosListos && window.PapuModos) {
        try {
            const d = await apiFetch('GET', '/v4/ai/modos');
            _papubotModosListos = !!(d && Array.isArray(d.modos) && Object.keys(window.PapuModos.MODOS).every(k => d.modos.includes(k)));
        } catch (e) { _papubotModosListos = false; }
    }
    const sel = document.getElementById('papubot-mode-select');
    if (sel && _papubotModosListos) {
        for (const [k, m] of Object.entries(window.PapuModos.MODOS)) {
            if (!sel.querySelector('option[value="' + k + '"]')) sel.add(new Option(m.label, k));
        }
    }
    if (sel) sel.value = getPapuBotMode();
    return _papubotModosListos;
}

function getPapuBotMode() {
    const nick = currentUser ? currentUser.nick : 'guest';
    const m = localStorage.getItem('papubot_mode_' + nick) || 'normal';
    return (window.PapuModos && window.PapuModos.MODOS[m] && !_papubotModosListos) ? 'normal' : m;
}

async function setPapuBotMode(mode) {
    const nick = currentUser ? currentUser.nick : 'guest';
    const especial = window.PapuModos && window.PapuModos.MODOS[mode];
    if (especial) {
        const visto = 'papubot_modo_visto_' + mode + '_' + nick;
        const listo = await _papuBotRevisarModos();
        const si = listo && (localStorage.getItem(visto) || await showConfirm(especial.label, especial.aviso));
        if (!si) {
            const s = document.getElementById('papubot-mode-select');
            if (s) s.value = getPapuBotMode();
            if (!listo && showToast) showToast('Ese modo todavía no está listo en el servidor', '#ffaa00');
            return false;
        }
        localStorage.setItem(visto, '1');
    }
    localStorage.setItem('papubot_mode_' + nick, mode);
    const sel = document.getElementById('papubot-mode-select');
    if (sel) sel.value = mode;
    const labels = { normal: '😎 Pana Normal', advisor: '💼 Asesor Financiero', otaku: '🎌 Modo Otaku / Meme', profe: '👨‍🏫 Profe paso a paso', corto: '⚡ Modo corto', coach: '🔥 Coach motivador', sinfiltro: '🤬 Sin filtros', psicologo: '🫂 Psicólogo' };
    showToast && showToast('Personalidad cambiada a: ' + (labels[mode] || mode), '#00d4ff');
    return true;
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
    { keys: ['saldo', 'cuanto tengo', 'dinero', 'tengo de saldo', 'mi saldo'], answer: '💸 Tu saldo aparece en el <b>Dashboard</b> y en <b>Mi Perfil</b>. Puedes depositarlo desde la página de <b>Transferir</b> o pedirlo a los admins.' },
    { keys: ['interes', 'interés', 'intereses', 'intereses funcionan', 'boveda', 'vault'], answer: '🏦 La <b>Bóveda personal</b> genera interés diario automáticamente. También hay bóveda del clan y compartidas con amigos. Entra a <b>Bóvedas</b> para ver tu interés actual.' },
    { keys: ['transferir', 'transferencia', 'enviar', 'mandar', 'transfiero', 'transferir dinero', 'hago transferencia'], answer: '📤 Ve a <b>Transferir</b>, elige el usuario, escribe el monto y listo. ¡Revisa también tus solicitudes pendientes!' },
    { keys: ['prestamo', 'préstamo', 'prestamos', 'deuda', 'deber', 'pido un prestamo', 'pido prestamo', 'como pido'], answer: '🏛️ Ve a <b>Préstamos</b> para pedir uno y a <b>Mis Deudas</b> para pagarlas. Los intereses se calculan según la configuración del banco.' },
    { keys: ['rango', 'rank', 'olimpo', 'rango subo', 'subo de rango', 'como subo', 'compro rango'], answer: '🏅 Compra rangos en <b>Rangos Olimpo</b> y los módulos de <b>Clan/Fandoms</b> para aumentar tus multiplicadores de ganancias.' },
    { keys: ['recompensa', 'reward', 'diario', 'daily', 'reclamo', 'recompensa diaria'], answer: '🎁 Las <b>Recompensas</b> diarias se reclaman en su página. ¡No olvides reclamar la tuya!' },
    { keys: ['reporte', 'report', 'trampa', 'tramposo', 'estafa', 'reportar usuario'], answer: '🚩 Ve a <b>Perfiles</b>, busca al usuario y usa el botón <b>Reportar</b>.' },
    { keys: ['verificacion', 'verificación', '2fa', 'codigo', 'código', 'verificacion 2 pasos'], answer: '🛡️ Puedes activar la verificación en 2 pasos (Google Authenticator) desde la sección <b>Verificación</b>.' },
    { keys: ['inversion', 'inversión', 'inversiones', 'invertir', 'invierte', 'como invierto', 'invierto', 'invertir dinero'], answer: '📈 Ve a <b>Inversiones</b>, elige un plan y el tiempo. ¡Tu rango aumenta el retorno!' },
    { keys: ['avatar', 'foto', 'perfil foto', 'cambiar avatar', 'mi avatar'], answer: '🖼️ En <b>Mi Perfil</b> puedes elegir entre 200+ avatares o subir tu propia foto.' },
    { keys: ['mercado', 'tienda', 'comprar', 'item', 'items', 'que comprar', 'market'], answer: '🛍️ La <b>Tienda</b> tiene items especiales con PPC y la <b>Tienda Premium</b> tiene cosméticos con P-USD.' },
    { keys: ['chat', 'hablar', 'gente', 'hablar con gente'], answer: '💬 Usa el <b>Chat del clan</b> (botón Chat en el menú) para hablar con todos, o <b>Mensajes</b> para conversaciones privadas.' }
];
const PAPUBOT_FALLBACK = '🤖 No pude conectar con la IA ahora mismo papu. Intenta de nuevo en unos segundos.';

/** Datos de la cuenta que se le pasan a la IA (solo de quien pregunta). */
function _papuBotContext(liveTop) {
    const ppcNum = (typeof bankAccount !== 'undefined' && bankAccount && bankAccount.balance != null) ? Number(bankAccount.balance) : 0;
    const pusdNum = (currentUser && currentUser.pusdBalance != null) ? parseFloat(currentUser.pusdBalance || 0) : 0;
    const boughtArr = (currentUser && currentUser.boughtRanks) ? currentUser.boughtRanks : [];
    const jjk = (currentUser && currentUser.jjkRank) ? ' | JJK: ' + currentUser.jjkRank : '';
    return {
        nick: currentUser ? currentUser.nick : 'invitado',
        role: (currentUser && currentUser.rank) || 'user',
        level: (currentUser && currentUser.level) || 1,
        ppc: ppcNum,
        pusd: pusdNum,
        mult: (typeof getRankMultiplier === 'function' && currentUser) ? getRankMultiplier(currentUser) : 1,
        txCount: (typeof bankAccount !== 'undefined' && bankAccount) ? (parseInt(bankAccount.txCount ?? bankAccount.tx_count) || 0) : 0,
        loan: (typeof bankAccount !== 'undefined' && bankAccount) ? (parseFloat(bankAccount.loanAmount ?? bankAccount.loan_amount) || 0) : 0,
        logros: (currentUser && Array.isArray(currentUser.logros)) ? currentUser.logros.length : 0,
        streak: (currentUser && currentUser.loginStreak) || 0,
        ranks: (boughtArr.length ? boughtArr.length + ' (' + boughtArr.slice(-12).join(', ') + ')' : 'ninguno') + jjk,
        twofa: !!(currentUser && currentUser.twofa_enabled),
        pareja: (currentUser && currentUser.parejaWith) || '',
        top: liveTop || '',
        recs: _getAffordableRankRecommendations(ppcNum, pusdNum, new Set(boughtArr)),
        alerts: (window.PapuBotPlus && window.PapuBotPlus.alertsText()) || '',
        today: new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
    };
}

function _buildPapuBotSystemPrompt(liveTop) {
    // La guía completa vive en js/core/papubot-guide.js (la misma que usa el servidor).
    if (window.PapuBotGuide) return window.PapuBotGuide.build({ mode: getPapuBotMode(), ctx: _papuBotContext(liveTop) });
    return 'Eres PapuBot, el asistente de PapusBank. Responde en español, corto y sin inventar funciones.';
}

function _formatBotMarkdown(text) {
    let html = escHTML(text)
        .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
        .replace(/`([^`]+)`/g, '<code style="background:rgba(255,255,255,0.08);padding:1px 4px;border-radius:4px;">$1</code>');
    // Botones [[ir:...]], [[enviar:...]] y sugerencias [[sug:...]] (sin onclick en línea)
    if (window.PapuBotPlus) html = window.PapuBotPlus.renderMarkers(html);
    else html = html.replace(/\[\[sug:[^\]]*\]\]/gi, '').replace(/\[\[(?:ir|enviar):[^\]]*\]\]/gi, '');
    return html.trim().replace(/\n/g, '<br>');
}

function _papuBotSuggestions(text) {
    return (window.PapuBotGuide && window.PapuBotGuide.splitSuggestions(text).suggestions) || [];
}

/* ── Persistencia de historial por cuenta (localStorage + vaults/papubot_*) ── */
async function _savePapuBotHistory() {
    if (!currentUser) return;
    const toSave = _papubotHistory.slice(-PAPUBOT_MAX_HISTORY);
    try { localStorage.setItem('papubot_history_' + currentUser.nick, JSON.stringify(toSave)); } catch (e) {}
    // El historial vive solo en este dispositivo (el servidor no tiene bóveda "papubot_*": daba 404).
}

async function _loadPapuBotHistory() {
    if (!currentUser) return [];
    try {
        const local = JSON.parse(localStorage.getItem('papubot_history_' + currentUser.nick) || '[]');
        return Array.isArray(local) ? local : [];
    } catch (e) { return []; }
}

/** Lo que se habló con el Psicólogo no pasa a los otros modos, ni al revés. Si hay una señal seria, va todo. */
function _papuBotHistorialPara(modo, userMsg) {
    const limpio = (l) => l.slice(-PAPUBOT_CONTEXT_WINDOW).map(m => ({ role: m.role, content: m.content }));
    const M = window.PapuModos;
    if (M && M.elegir(modo, [..._papubotHistory, { role: 'user', content: userMsg }]).modo === 'cuidado') return limpio(_papubotHistory);
    return limpio(_papubotHistory.filter(m => (m.modo === 'psicologo') === (modo === 'psicologo')));
}

async function _callGroqPapuBot(userMsg) {
    const modo = getPapuBotMode();
    if (modo === 'psicologo') {
        // Sin datos de la cuenta: el servidor arma las instrucciones.
        const d = await apiFetch('POST', PAPUBOT_AI_PATH, { messages: [..._papuBotHistorialPara(modo, userMsg), { role: 'user', content: userMsg }], mode: modo, v: 4, ctx: {} });
        if (d && d.reply && String(d.reply).trim()) return String(d.reply).trim();
        throw new Error('Sin respuesta de PapuBot');
    }
    const liveTop = await _getPapuBotLiveContext();
    const messages = [
        { role: 'system', content: _buildPapuBotSystemPrompt(liveTop) },
        ..._papuBotHistorialPara(modo, userMsg),
        { role: 'user', content: userMsg }
    ];
    // El servidor elige el modelo, limita tokens y aplica límite de uso por usuario.
    // v3: el servidor nuevo arma él mismo las instrucciones con mode + ctx (ignora el "system" de aquí);
    // el servidor viejo sigue usando el "system", así que funciona con los dos.
    const data = await apiFetch('POST', PAPUBOT_AI_PATH, { messages, mode: modo, v: 4, ctx: _papuBotContext(liveTop) });
    const reply = data && (data.reply || (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content));
    if (reply && String(reply).trim()) return String(reply).trim();
    throw new Error('Sin respuesta de PapuBot');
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

async function askPapuBot(opts) {
    if (!currentUser || _papubotBusy) return;
    const input = document.getElementById('papubot-input');
    const container = document.getElementById('papubot-content');
    if (!input || !container) return;
    let q = (input.value || '').trim();
    if (!q) return;
    input.value = '';
    _papubotBusy = true;
    input.disabled = true;

    // Comandos rápidos y "mándale 500 a X": se responden aquí mismo, sin IA
    if (window.PapuBotPlus) {
        window.PapuBotPlus.bindContainer();
        let handled = false;
        try { handled = await window.PapuBotPlus.handle(q, container); } catch (e) { handled = false; }
        if (handled) { _papubotBusy = false; input.disabled = false; input.focus(); return; }
    }
    // Resumen del mes: se ve corto, pero a la IA le llegan los números reales
    let shown = q;
    if (/^\/(mes|resumen)\b/i.test(q) || q === '📊 Resumen de mi mes') {
        shown = '📊 Resumen de mi mes';
        try { q = window.PapuBotPlus ? await window.PapuBotPlus.monthPrompt() : 'Dame un resumen de mi mes'; } catch (e) { q = 'Dame un resumen de mi mes y consejos para ahorrar'; }
    }
    if (window.PapuBotPlus) window.PapuBotPlus.clearChips(container);

    _papubotBubble(container, escHTML(shown), true);
    const typingEl = _papubotBubble(container, '<i class="fa-solid fa-spinner fa-spin"></i> Pensando...', false, 'papubot-typing');

    try {
        const modo = getPapuBotMode();
        const reply = await _callGroqPapuBot(q);
        _papubotHistory.push({ role: 'user', content: q, modo }, { role: 'assistant', content: reply, modo });
        if (_papubotHistory.length > PAPUBOT_MAX_HISTORY) _papubotHistory = _papubotHistory.slice(-PAPUBOT_MAX_HISTORY);
        if (typingEl && typingEl.parentNode) typingEl.remove();
        _papubotBubble(container, _formatBotMarkdown(reply), false);
        if (window.PapuBotPlus) window.PapuBotPlus.renderChips(container, _papuBotSuggestions(reply));
        // Guardar al servidor en background (no esperar)
        _savePapuBotHistory();
    } catch (err) {
        if (typingEl && typingEl.parentNode) typingEl.remove();
        const lower = q.toLowerCase();
        const modo = getPapuBotMode();
        const M = window.PapuModos;
        const eleccion = M ? M.elegir(modo, [..._papubotHistory, { role: 'user', content: q }]) : { modo };
        const cuida = M && (eleccion.modo === 'cuidado' || eleccion.modo === 'psicologo');
        const found = cuida ? null : PAPUBOT_ANSWERS.find(a => a.keys.some(k => lower.includes(k)));
        _papubotBubble(container, cuida ? escHTML(M.respaldo(eleccion)) : (found ? found.answer : PAPUBOT_FALLBACK), false);
        // Guardar aunque sea el mensaje del user
        _papubotHistory.push({ role: 'user', content: q, modo });
        _savePapuBotHistory();
    } finally {
        _papubotBusy = false;
        input.disabled = false;
        input.focus();
    }
}

async function clearPapuBotChat() {
    if (!currentUser) return;
    const ok = await showConfirm('Borrar conversación', '¿Borrar todo el historial con PapuBot? Esto no se puede deshacer.');
    if (!ok) return;
    _papubotHistory = [];
    _papubotLoaded = false;
    try { localStorage.removeItem('papubot_history_' + currentUser.nick); } catch (e) {}
    loadPapuBot();
    showToast('Conversación borrada ✓', '#00ffaa');
}

function exportPapuBotChat() {
    if (!_papubotHistory.length) { showToast && showToast('No hay mensajes para exportar', '#ffaa00'); return; }
    const text = _papubotHistory.map(m => `[${m.role === 'user' ? (currentUser ? currentUser.nick : 'Tú') : 'PapuBot'}]: ${m.content}`).join('\n\n');
    navigator.clipboard?.writeText(text).then(() => {
        showToast && showToast('Conversación copiada al portapapeles 📋', '#00ffaa');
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
    _papuBotRevisarModos();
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
    _papubotBubble(container, '🤖 ¡Hola <b>' + escHTML(currentUser ? currentUser.nick : '') + '</b>! Soy <b>PapuBot IA 3.0</b>. ' +
        (_papubotHistory.length > 0 ? 'Continuamos donde lo dejamos — tengo ' + Math.floor(_papubotHistory.length / 2) + ' mensajes recordados.' : 'Pregúntame lo que quieras sobre tu cuenta o PapusBank. Escribe <b>/ayuda</b> para ver los comandos rápidos.') +
        '<br><span style="font-size:10px;color:var(--text-muted);">Tu historial se guarda en este navegador. Lo que escribes lo contesta un servicio de IA.</span>', false);

    // Re-renderizar historial guardado (el resumen del mes se ve corto)
    for (const msg of _papubotHistory) {
        const isMine = msg.role === 'user';
        const txt = isMine && /^Dame el resumen de mi mes \(/.test(msg.content) ? '📊 Resumen de mi mes' : msg.content;
        _papubotBubble(container, isMine ? escHTML(txt) : _formatBotMarkdown(txt), isMine);
    }
    if (window.PapuBotPlus) {
        window.PapuBotPlus.bindContainer();
        const last = _papubotHistory[_papubotHistory.length - 1];
        // Avisos al abrir (préstamos, pedidos, misiones, 2FA)
        window.PapuBotPlus.alerts(container).then(() => {
            if (last && last.role === 'assistant') window.PapuBotPlus.renderChips(container, _papuBotSuggestions(last.content));
            else window.PapuBotPlus.renderChips(container, ['📊 Resumen de mi mes', '/ayuda', '¿Qué rango compro?']);
        });
    }
}

/* ─────────────── TOP DE ACTIVIDAD SEMANAL ─────────────── */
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
            if (actor && actor !== 'Sistema' && actor !== 'Banco' && actor !== 'Bóveda Compartida' && actor !== 'Nobleza de las Flores') {
                counts[actor] = (counts[actor] || 0) + 1;
            }
        });
        const rows = Object.entries(counts).map(([nick, count]) => ({ nick, count })).sort((a, b) => b.count - a.count);

        const userSnap = await window._fbGetDocs(window._fbCollection(window._db, 'users'));
        const usersMap = {};
        userSnap.forEach(d => usersMap[d.id] = d.data());

        container.innerHTML = '';
        if (!rows.length) container.innerHTML = '<div class="empty-msg">Aún no hay actividad esta semana. ¡Haz transferencias y compras para sumar puntos!</div>';

        rows.slice(0, 15).forEach((r, idx) => {
            const u = usersMap[r.nick] || {};
            const isMine = r.nick === currentUser.nick;
            let posLabel = '#' + (idx + 1);
            if (idx === 0) posLabel = '👑 #1';
            else if (idx === 1) posLabel = '🥈 #2';
            else if (idx === 2) posLabel = '🥉 #3';
            const rawAvatar = resolveAvatar(u.avatar);
            const safeAvatar = (rawAvatar.startsWith('http') && !rawAvatar.startsWith('https://')) ? 'assets/avatars/avt_gojo.jpg' : escHTML(rawAvatar);
            const el = document.createElement('div');
            el.className = 'glass-card';
            el.style.cssText = 'display:flex;align-items:center;gap:12px;padding:12px 16px;margin-bottom:8px;' + (isMine ? 'border-color:var(--primary);' : '');
            el.innerHTML = `
                <div style="width:36px;text-align:center;font-family:'Orbitron',sans-serif;font-weight:900;color:${idx === 0 ? 'var(--gold)' : 'var(--text-muted)'};font-size:13px;">${posLabel}</div>
                <img src="${safeAvatar}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;border:1px solid var(--dark-border);">
                <div style="flex:1;">
                    <div style="font-size:13px;font-weight:700;color:${isMine ? 'var(--primary)' : 'var(--text-main)'};">${escHTML(r.nick)} ${isMine ? '<span style="font-size:9px;background:var(--primary);color:#000;padding:1px 5px;border-radius:3px;">TÚ</span>' : ''}</div>
                    <div style="font-size:10px;color:var(--text-muted);">${(r.count || 0)} acciones esta semana</div>
                </div>
                ${idx === 0 ? '<span style="font-size:10px;color:var(--gold);font-weight:700;"><i class="fa-solid fa-crown"></i> MÁS PAPU DE LA SEMANA</span>' : ''}
            `;
            container.appendChild(el);
        });
    } catch(e) { container.innerHTML = '<div class="empty-msg" style="color:var(--danger);">Error: ' + escHTML(e.message) + '</div>'; }
}

/* ─────────────── CAMPANA DE NOTIFICACIONES ─────────────── */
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
                label = `💌 ${fromN} te envió una solicitud de pareja`;
            } else if (txt.startsWith('[FLORES_LETTER:')) {
                page = 'flores';
                label = `💌 Nueva carta de amor de ${fromN}`;
            } else if (txt.startsWith('[FLORES_GIFT:')) {
                page = 'flores';
                label = `🎁 ${fromN} te envió un detalle romántico`;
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
        </div><div class="empty-msg" style="font-size:11px;padding:12px 0;">Todo al día, sin notificaciones nuevas ✓</div>`;
        return;
    }
    pop.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:6px;">
            <strong style="font-size:12px;color:var(--primary);"><i class="fa-solid fa-bell"></i> Notificaciones (${_notifItems.length})</strong>
            <button class="btn btn-secondary" style="font-size:9px;padding:3px 8px;" onclick="markAllNotifsRead()">Marcar leídas</button>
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

/* ─────────────── CUPONES / CÓDIGOS CANJEABLES ─────────────── */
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
    if (!currentUser) return;
    const input = document.getElementById('coupon-code-input');
    const code = (input?.value || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!code) { showToast && showToast('Escribe un código de cupón', '#ff4466'); return; }

    // El canje se hace en el servidor (POST /api/cupones/canjear): revisa pausa, vencimiento,
    // usos máximos y uno por persona, y abona el premio. El navegador ya no suma saldo.
    const call = window.apiFetch || (typeof apiFetch === 'function' ? apiFetch : null);
    if (!call) { showToast && showToast('Sin conexión al servidor', '#ff4466'); return; }
    try {
        const r = await call('POST', '/cupones/canjear', { code });
        const amt = Number(r && r.amount) || 0;
        const cur = r && r.currency === 'pusd' ? 'P-USD' : 'PPC';
        if (r && r.currency === 'pusd' && amt) currentUser.pusdBalance = (parseFloat(currentUser.pusdBalance) || 0) + amt;
        if (input) input.value = '';
        const msg = (r && r.message) || `🎉 ¡Cupón ${code} canjeado! +${amt.toLocaleString()} ${cur}`;
        showToast && showToast(msg.startsWith('🎉') ? msg : '🎉 ' + msg, '#00ffaa');
        if (window.loadDashboard) window.loadDashboard();
    } catch (e) {
        const st = e && e.status;
        const txt = st === 0 ? 'Sin conexión al servidor' : st === 401 ? 'Inicia sesión para canjear' : (e && e.message) || 'No se pudo canjear';
        showToast && showToast(txt, st === 409 ? '#ffaa00' : '#ff4466');
    }
}

function showCreateCouponModal() {
    document.getElementById('coupon-create-modal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'coupon-create-modal';
    modal.className = 'modal-overlay active';
    modal.innerHTML = `
        <div class="modal-box" style="max-width:400px;padding:22px;">
            <h3 style="font-family:'Orbitron',sans-serif;color:var(--gold);margin-bottom:14px;"><i class="fa-solid fa-ticket"></i> Crear Cupón (Admin)</h3>
            <div class="form-group">
                <label style="font-size:11px;color:var(--text-muted);">Código (sin espacios):</label>
                <input type="text" class="form-control" id="new-coupon-code" placeholder="Ej: PAPU2026" style="text-transform:uppercase;">
            </div>
            <div class="form-group">
                <label style="font-size:11px;color:var(--text-muted);">Moneda:</label>
                <select class="form-control" id="new-coupon-currency">
                    <option value="ppc">💰 PapuCoins (PPC)</option>
                    <option value="pusd">💵 Papu-Dólares (P-USD)</option>
                </select>
            </div>
            <div class="form-group">
                <label style="font-size:11px;color:var(--text-muted);">Cantidad de premio:</label>
                <input type="number" class="form-control" id="new-coupon-amount" placeholder="Ej: 50000">
            </div>
            <div class="form-group">
                <label style="font-size:11px;color:var(--text-muted);">Máximo de usos (0 = ilimitado por persona):</label>
                <input type="number" class="form-control" id="new-coupon-max" value="10">
            </div>
            <div style="display:flex;gap:10px;margin-top:14px;">
                <button class="btn btn-primary" onclick="createCouponFromUI()" style="flex:1;">Crear Cupón</button>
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
    if (!code || amount <= 0) { showToast && showToast('Completa código y cantidad válida', '#ff4466'); return; }

    try {
        const defMsg = '[COUPON_DEF] ' + JSON.stringify({ code, currency, amount, maxUses, by: currentUser.nick, ts: Date.now() });
        await window._fbAddDoc(window._fbCollection(window._db, 'messages'), {
            from: currentUser.nick, fromNick: currentUser.nick, to: currentUser.nick, toNick: currentUser.nick,
            msg: defMsg, text: defMsg, timestamp: window._fbServerTimestamp(), read: true
        });
        document.getElementById('coupon-create-modal')?.remove();
        showToast && showToast(`Cupón ${code} creado ✓`, '#00ffaa');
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
                    <b>${escHTML(c.code)}</b> (${c.amount.toLocaleString()} ${c.currency === 'pusd' ? 'P-USD' : 'PPC'} • ${used}/${c.maxUses || '∞'})
                </span>`;
            }).join('');
    } catch (e) {}
}
