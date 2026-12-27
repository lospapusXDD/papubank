/* PapusBank · Ayudas pequeñas de index.html (js/core/ayudas.js)
   Antes iban dentro de index.html; ahora aparte para que la página pese menos y cargue con defer.
   Va DESPUÉS de los demás scripts, en el mismo orden de siempre. */
// Password visibility toggle
function togglePassVis() {
    const field = document.getElementById('login-pass');
    const icon  = document.getElementById('pass-eye-icon');
    if (!field) return;
    field.type = field.type === 'password' ? 'text' : 'password';
    icon.className = field.type === 'password' ? 'fa-solid fa-eye' : 'fa-solid fa-eye-slash';
    const btn = document.getElementById('pass-eye-btn');
    if (btn) btn.setAttribute('aria-label', field.type === 'password' ? 'Mostrar la contraseña' : 'Ocultar la contraseña');
}

// Clear transfer recipient selection
function clearTransferRecipient() {
    selectedTransferRecipient = null;
    document.getElementById('transfer-recipient-banner').style.display = 'none';
}

// Filter transfer user grid
function filterTransferUsers(query) {
    const q = (query || '').trim().toLowerCase();
    document.querySelectorAll('.user-select-card').forEach(card => {
        const nameEl = card.querySelector('.user-select-name');
        const name = nameEl ? nameEl.textContent.toLowerCase() : '';
        card.style.display = name.indexOf(q) === -1 ? 'none' : '';
    });
}

// Admin helpers wired to modals
function adminOpenCreateUser() {
    document.getElementById('create-user-modal').classList.add('active');
}

async function adminCreateUser() {
    if (!checkAdminPermission()) return;
    const nick = (document.getElementById('new-user-nick').value || '').trim().toLowerCase();
    const pass = (document.getElementById('new-user-pass').value || '').trim();
    const rank = document.getElementById('new-user-rank').value;

    if (!nick || !pass) { showToast('Completa nick y contraseña', '#ff4466'); return; }

    const hash = hashPass(pass, nick);
    try {
        await window._fbSetDoc(window._fbDoc(window._db, 'users', nick), { hash, rank, pusdBalance: 0, createdAt: window._fbServerTimestamp() });
        await window._fbSetDoc(window._fbDoc(window._db, 'bank_accounts', nick), {
            balance: bankConfig.startingBalance || 100,
            totalIn: bankConfig.startingBalance || 100,
            totalOut: 0, txCount: 1, loanActive: false, loanAmount: 0,
            createdAt: window._fbServerTimestamp()
        });
        document.getElementById('create-user-modal').classList.remove('active');
        showToast('Usuario "' + nick + '" creado exitosamente', '#00ffaa');
        loadAdminAccounts();
    } catch(e) {
        showToast('Error: ' + e.message, '#ff4466');
    }
}

function adminResetConfig() {
    if (!isOwner()) { showToast('Solo el OWNER puede editar la config del banco', '#ff4466'); return; }
    document.getElementById('config-interest').value = bankConfig.interest || 2;
    document.getElementById('config-fee').value = bankConfig.fee || 2;
    document.getElementById('config-starting').value = bankConfig.startingBalance || 100;
    document.getElementById('config-loan-max').value = bankConfig.loanMax || 10000;
    document.getElementById('config-vault-interest').value = bankConfig.vaultInterest || 0.5;
    document.getElementById('config-modal').classList.add('active');
}

async function saveAdminConfig() {
    if (!isOwner()) return;
    const cfg = {
        interest:        parseFloat(document.getElementById('config-interest').value) || 2,
        fee:             parseFloat(document.getElementById('config-fee').value) || 2,
        startingBalance: parseInt(document.getElementById('config-starting').value) || 100,
        loanMax:         parseInt(document.getElementById('config-loan-max').value) || 10000,
        vaultInterest:   parseFloat(document.getElementById('config-vault-interest').value) || 0.5
    };
    try {
        await window._fbSetDoc(window._fbDoc(window._db, 'config', 'bank'), cfg);
        bankConfig = cfg;
        document.getElementById('config-modal').classList.remove('active');
        showToast('Configuración guardada', '#00ffaa');
    } catch(e) {
        showToast('Error: ' + e.message, '#ff4466');
    }
}

// Change password
async function changePassword() {
    if (!currentUser || !window._db) return;
    const oldPass = document.getElementById('old-pass-input').value;
    const newPass = document.getElementById('new-pass-input').value;
    if (!oldPass || !newPass) { showToast('Completa ambos campos', '#ff4466'); return; }

    if (newPass.length < 6) { showToast('Nueva contraseña muy corta (mín. 6 caracteres)', '#ff4466'); return; }

    try {
        // Lo verifica el servidor (POST /api/v4/auth/change-password, parche v4).
        // Antes se comparaba en el navegador contra un hash guardado en la sesión.
        try {
            await apiFetch('POST', '/v4/auth/change-password', { oldPassword: oldPass, newPassword: newPass });
        } catch (e) {
            if (!e || e.status !== 404) throw e;
            // Sin parche: el servidor valida la contraseña actual con el login normal
            const chk = await apiFetch('POST', '/auth/login', { nick: currentUser.nick, password: oldPass }).catch(() => null);
            if (!chk) { showToast('Contraseña actual incorrecta', '#ff4466'); return; }
            if (chk.accessToken) { window._apiToken = chk.accessToken; localStorage.setItem('papubank_jwt', chk.accessToken); }
            const u = await apiFetch('GET', '/users/' + encodeURIComponent(currentUser.nick)).catch(() => ({}));
            const salt = (u && (u.hashSalt || u.hash_salt)) || currentUser.nick;
            await window._fbUpdateDoc(window._fbDoc(window._db, 'users', currentUser.nick), { hash: hashPass(newPass, salt) });
        }
        showToast('Contraseña actualizada', '#00ffaa');
        document.getElementById('old-pass-input').value = '';
        document.getElementById('new-pass-input').value = '';
    } catch(e) {
        showToast('Error: ' + e.message, '#ff4466');
    }
}

// Loan preview
function calcLoanPreview() {
    const amt = parseFloat(document.getElementById('loan-amount').value) || 0;
    const previewEl = document.getElementById('loan-preview');
    if (amt <= 0) { previewEl.style.display = 'none'; return; }
    const interest = Math.round(amt * (bankConfig.interest / 100));
    const total = amt + interest;
    previewEl.style.display = 'block';
    document.getElementById('loan-preview-amount').textContent   = amt.toLocaleString() + ' PPC';
    document.getElementById('loan-preview-interest').textContent = interest.toLocaleString() + ' PPC';
    document.getElementById('loan-preview-total').textContent    = total.toLocaleString() + ' PPC';
}

// Export TX CSV
function exportTxCSV() {
    const rows = document.querySelectorAll('#history-tx-list .tx-row');
    if (!rows.length) { showToast('Sin transacciones para exportar', '#ff4466'); return; }
    let csv = 'Tipo,De,Para,Monto,Nota\n';
    rows.forEach(row => {
        const q = (sel) => {
            const el = row.querySelector(sel);
            return el ? (el.dataset.csv ?? '') : '';
        };
        const type = q('.tx-type');
        const de   = q('.tx-de');
        const para = q('.tx-para');
        const nota = q('.tx-nota');
        const monto = q('.tx-amount');
        csv += ['"' + type + '"', '"' + de + '"', '"' + para + '"', '"' + monto + '"', '"' + nota + '"'].join(',') + '\n';
    });
    const blob = new Blob([csv], { type: 'text/csv' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = 'papusbank_historial.csv'; a.click();
    URL.revokeObjectURL(url);
}

// Open minigame modal
function openMinigame(game) {
    document.getElementById('minigame-modal').classList.add('active');
    const body = document.getElementById('minigame-modal-body');
    const title = document.getElementById('minigame-modal-title');
    const games = {
        slots:      { label: '<i class="fa-solid fa-slot-machine"></i> Tragaperras JJK',  fn: initSlots },
        fingerhunt: { label: '<i class="fa-solid fa-hand-pointer"></i> Finger Hunt',       fn: initFingerHunt },
        cursed:     { label: '<i class="fa-solid fa-bolt"></i> Energía Maldita',           fn: initCursedEnergy },
        batalla:    { label: '<i class="fa-solid fa-swords"></i> Batallas JJK',            fn: initBatalla },
        nanatsu_dragon:   { label: '<i class="fa-solid fa-dragon"></i> Dragon de la Ira',   fn: function(c){ c.innerHTML='<div style="text-align:center;padding:40px;"><i class="fa-solid fa-wrench" style="font-size:32px;color:var(--text-muted);margin-bottom:12px;display:block;"></i><div style="color:var(--text-muted);">Próximamente...</div></div>'; } },
        nanatsu_sun:      { label: '<i class="fa-solid fa-sun"></i> Sol de la Justicia',    fn: function(c){ c.innerHTML='<div style="text-align:center;padding:40px;"><i class="fa-solid fa-wrench" style="font-size:32px;color:var(--text-muted);margin-bottom:12px;display:block;"></i><div style="color:var(--text-muted);">Próximamente...</div></div>'; } },
        nanatsu_spear:    { label: '<i class="fa-solid fa-crosshairs"></i> Lanza del Castigo', fn: function(c){ c.innerHTML='<div style="text-align:center;padding:40px;"><i class="fa-solid fa-wrench" style="font-size:32px;color:var(--text-muted);margin-bottom:12px;display:block;"></i><div style="color:var(--text-muted);">Próximamente...</div></div>'; } },
        nanatsu_infinity: { label: '<i class="fa-solid fa-infinity"></i> Infinito',          fn: function(c){ c.innerHTML='<div style="text-align:center;padding:40px;"><i class="fa-solid fa-wrench" style="font-size:32px;color:var(--text-muted);margin-bottom:12px;display:block;"></i><div style="color:var(--text-muted);">Próximamente...</div></div>'; } }
    };
    const g = games[game];
    if (!g) return;
    title.innerHTML = g.label;
    body.innerHTML = '<div class="empty-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</div>';
    setTimeout(() => { if (typeof g.fn === 'function') g.fn(body); }, 300);
}

function closeMinigame() {
    document.getElementById('minigame-modal').classList.remove('active');
}

// ═══════════ ADMIN: RENAME USER ═══════════

async function adminRenameUser() {
    if (!checkAdminPermission()) return;
    const oldNick = (document.getElementById('admin-rename-old').value || '').trim().toLowerCase();
    const newNick = (document.getElementById('admin-rename-new').value || '').trim().toLowerCase();
    if (!oldNick || !newNick) { showToast('Completa ambos campos', '#ff4466'); return; }
    if (oldNick === newNick) { showToast('Los nicks son iguales', '#ff4466'); return; }
    if (newNick.length < 3) { showToast('El nuevo nick debe tener al menos 3 caracteres', '#ff4466'); return; }

    const ok = await showConfirm('Renombrar usuario', `¿Cambiar "${oldNick}" a "${newNick}"? Esto moverá todos sus datos.`);
    if (!ok) return;

    try {
        const db = window._db;
        // Check old user exists
        const oldSnap = await window._fbGetDoc(window._fbDoc(db, 'users', oldNick));
        if (!oldSnap.exists()) { showToast('Usuario "' + oldNick + '" no encontrado', '#ff4466'); return; }
        // Check new nick not taken
        const newSnap = await window._fbGetDoc(window._fbDoc(db, 'users', newNick));
        if (newSnap.exists()) { showToast('El nick "' + newNick + '" ya está en uso', '#ff4466'); return; }

        const userData = oldSnap.data();
        // Create new user doc — preserve original hash salt so login still works
        await window._fbSetDoc(window._fbDoc(db, 'users', newNick), { ...userData, nick: newNick, hashSalt: userData.hashSalt || oldNick });
        // Delete old user doc
        await window._fbDeleteDoc(window._fbDoc(db, 'users', oldNick));

        // Move bank account
        const accSnap = await window._fbGetDoc(window._fbDoc(db, 'bank_accounts', oldNick));
        if (accSnap.exists()) {
            await window._fbSetDoc(window._fbDoc(db, 'bank_accounts', newNick), accSnap.data());
            await window._fbDeleteDoc(window._fbDoc(db, 'bank_accounts', oldNick));
        }

        document.getElementById('admin-rename-old').value = '';
        document.getElementById('admin-rename-new').value = '';
        showToast(`Usuario renombrado: ${oldNick} → ${newNick} ✅`, '#00ffaa');
    } catch(e) {
        showToast('Error: ' + e.message, '#ff4466');
    }
}

// Pacto Papu (registro): toda la fila sella, menos los enlaces; al sellar se quita el aviso
(function () {
    const caja = document.getElementById('register-pacto'), marca = document.getElementById('register-terms');
    if (!caja || !marca) return;
    caja.addEventListener('click', (e) => { if (!e.target.closest('a, label, input')) marca.click(); });
    marca.addEventListener('change', () => {
        if (!marca.checked) return;
        caja.classList.remove('falta');
        document.getElementById('register-error').textContent = '';
    });
})();
