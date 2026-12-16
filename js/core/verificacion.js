/* Verificación / Mensajes — Bandeja + centro de seguridad (2FA).
   La UI del 2FA (activar, código, respaldo, desactivar) vive en js/core/twofa.js */

function _vfNorm(m, nick) {
    const d = (m && typeof m.data === 'object' && m.data) ? m.data : {};
    const ts = m.timestamp || m.created_at || d.timestamp || null;
    const typeLabels = { verification: 'Código de verificación', code: 'Código de verificación', login: 'Inicio de sesión', transfer: 'Transferencia', gift: 'Regalo', system: 'Aviso del sistema' };
    return {
        id: m.id,
        nick: m.nick || m.to || m.to_nick || m.toNick || m.recipient || m.user || m.user_nick || '',
        broadcast: m.broadcast === true || m.nick === '*' || m.to === '*' || m.scope === 'all',
        title: m.title || d.title || typeLabels[m.type] || 'Mensaje',
        body: m.body || m.message || d.body || d.message || d.text || '',
        code: m.code || d.code || '',
        read: !!m.read,
        ms: ts ? (ts.toMillis ? ts.toMillis() : new Date(ts).getTime()) : 0,
        isCode: !!(m.code || d.code) || /verific|code/i.test(String(m.type || ''))
    };
}

function _vfAgo(ms) {
    if (!ms || isNaN(ms)) return '';
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 60) return 'hace un momento';
    if (s < 3600) return 'hace ' + Math.floor(s / 60) + ' min';
    if (s < 86400) return 'hace ' + Math.floor(s / 3600) + ' h';
    if (s < 604800) return 'hace ' + Math.floor(s / 86400) + ' d';
    return new Date(ms).toLocaleDateString('es');
}

window.copyVerifCode = async function (btn) {
    const code = btn.getAttribute('data-code') || '';
    let ok = false;
    try { await navigator.clipboard.writeText(code); ok = true; } catch (e) {}
    if (btn) { btn.classList.toggle('is-copied', ok); const i = btn.querySelector('i'); if (i) i.className = ok ? 'fa-solid fa-check' : 'fa-regular fa-copy'; setTimeout(() => { btn.classList.remove('is-copied'); if (i) i.className = 'fa-regular fa-copy'; }, 1600); }
    showToast(ok ? 'Código copiado' : 'No se pudo copiar', ok ? 'var(--secondary)' : '#ff4466');
};

async function loadVerificacionPage() {
    const container = document.getElementById('verificacion-content');
    if (!container) return;
    container.innerHTML = '<div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando mensajes...</div>';
    try {
        const db = window._db;
        const me = String((currentUser && currentUser.nick) || '').toLowerCase();
        const msgs = [];
        // Preferir el endpoint que filtra en el servidor (parche v4): así los
        // códigos de otros usuarios ni siquiera llegan a este navegador.
        let serverFiltered = false;
        try {
            const r = await apiFetch('GET', '/v4/notifications/mine');
            const arr = Array.isArray(r) ? r : (r && Array.isArray(r.items) ? r.items : []);
            arr.forEach(n => msgs.push(_vfNorm(n)));
            serverFiltered = true;
        } catch (e) {
            if (e && e.status !== 404) throw e;
            const snap = await window._fbGetDocs(window._fbCollection(db, 'notifications'));
            snap.forEach(d => msgs.push(_vfNorm({ id: d.id, ...d.data() })));
        }
        // Privacidad: solo mensajes para mí o avisos marcados como globales.
        // (Antes se mostraban también los que no tenían destinatario.)
        const mine = msgs.filter(m => serverFiltered || m.broadcast || (me && String(m.nick).toLowerCase() === me)).sort((a, b) => b.ms - a.ms);
        const unread = mine.filter(m => !m.read).length;

        let inbox = '';
        if (!mine.length) {
            inbox = '<div class="tf-empty"><div class="tf-empty-ico"><i class="fa-solid fa-envelope-open"></i></div><h4>Bandeja vacía</h4><p>No tienes mensajes ni códigos de verificación.</p></div>';
        } else {
            inbox = '<ul class="tf-msgs">' + mine.map(m => `
                <li class="tf-msg-card ${m.read ? '' : 'is-unread'}">
                    <div class="tf-msg-ico ${m.isCode ? 'is-code' : ''}"><i class="fa-solid ${m.isCode ? 'fa-key' : 'fa-envelope'}"></i></div>
                    <div class="tf-msg-main">
                        <div class="tf-msg-head"><b>${escHTML(m.title)}</b><time>${escHTML(_vfAgo(m.ms))}</time></div>
                        ${m.body ? '<p>' + escHTML(m.body) + '</p>' : ''}
                        ${m.code ? '<button type="button" class="tf-msg-code" data-code="' + escHTML(String(m.code)) + '" onclick="copyVerifCode(this)" title="Copiar código"><span>' + escHTML(m.code) + '</span><i class="fa-regular fa-copy"></i></button>' : ''}
                    </div>
                </li>`).join('') + '</ul>';
        }

        const twofaOn = !!(currentUser && (currentUser.twofa_enabled || currentUser.twofaEnabled || currentUser.twofa === true));
        container.innerHTML = `
            <div class="tf-page">
                ${window.tfStatusCard ? window.tfStatusCard(twofaOn) : ''}
                <section class="tf-inbox" aria-labelledby="tf-inbox-title">
                    <div class="tf-inbox-head">
                        <h3 id="tf-inbox-title"><i class="fa-solid fa-inbox"></i> Bandeja</h3>
                        ${unread ? '<span class="tf-unread">' + unread + ' sin leer</span>' : '<span class="tf-unread is-zero">Al día</span>'}
                    </div>
                    ${inbox}
                </section>
            </div>`;
    } catch (e) {
        container.innerHTML = '<div class="empty-msg" style="color:var(--danger)">Error: ' + escHTML(e.message) + '</div>';
    }
}
