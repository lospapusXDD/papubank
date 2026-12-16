// ═══════════════════════════════════════════════════════════════════
//  PapusBank · Panel de Control (God Mode) v2
//  UI del panel admin: puerta de acceso, navegación por secciones,
//  dashboard de stats, tabla de usuarios con búsqueda/filtros y panel
//  lateral de acciones. Las acciones (adminMint, godAirdropGlobal, …)
//  siguen viviendo en app.js / index.html; aquí solo se orquesta la UI.
// ═══════════════════════════════════════════════════════════════════

// La clave maestra se verifica en el SERVIDOR (POST /api/v4/admin-gate/unlock,
// ver backend-patches/routes/admin_gate_v4.js). El navegador ya no guarda ni
// compara ningún hash. El servidor devuelve un token corto (30 min) que se
// manda en la cabecera X-Admin-Panel en las llamadas /admin/*.
// Si el parche aún no está desplegado (404), la puerta pasa a "modo
// compatibilidad": solo deja entrar si el servidor confirma que tu cuenta es
// admin (GET /admin/stats responde 200). Nunca se confía en el cliente.
const ADM_PANEL_TOKEN_KEY = 'pb_admin_panel_token';
let isGodModeUnlocked = false;

const ADM = {
    accounts: [],          // registros normalizados
    usersMap: {},
    apiStats: null,        // respuesta de GET /admin/stats (si existe)
    statsError: null,
    accountsError: null,
    accountsLoading: false,
    section: 'overview',
    drawerNick: null,
    failedAttempts: 0,
    lockUntil: 0,
    lastUpdated: null
};

const ADM_SECTIONS = {
    overview:   'Resumen',
    users:      'Usuarios',
    economy:    'Economía',
    market:     'Mercado',
    events:     'Eventos',
    moderation: 'Moderación'
};

// Acciones permitidas desde botones con data-act (evita onclick con nicks interpolados)
const ADM_ACTIONS = [
    'adminMint', 'adminBurn', 'adminMintPUSD', 'adminBurnPUSD', 'adminSetBalance',
    'adminDailyReward', 'adminToggleFreeze', 'adminToggleBan', 'adminResetPassword',
    'adminViewHistory', 'godBankrupt', 'godChangeRank', 'godChangeAvatar'
];

// ─────────────── utilidades ───────────────

function admEsc(v) {
    if (typeof escHTML === 'function') return escHTML(v == null ? '' : String(v));
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function admNum(v) {
    const n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? n : 0;
}

function admFmt(n) {
    n = admNum(n);
    const abs = Math.abs(n);
    if (abs >= 1e15) return (n / 1e15).toFixed(2).replace(/\.00$/, '') + ' Qa';
    if (abs >= 1e12) return (n / 1e12).toFixed(2).replace(/\.00$/, '') + ' T';
    if (abs >= 1e9)  return (n / 1e9).toFixed(2).replace(/\.00$/, '') + ' B';
    if (abs >= 1e6)  return (n / 1e6).toFixed(2).replace(/\.00$/, '') + ' M';
    return Math.floor(n).toLocaleString('es');
}

function admFull(n) {
    return Math.floor(admNum(n)).toLocaleString('es');
}

function admTimeAgo(iso) {
    if (!iso) return '—';
    const t = new Date(iso).getTime();
    if (!isFinite(t)) return '—';
    const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (s < 60) return 'hace un momento';
    const m = Math.floor(s / 60); if (m < 60) return 'hace ' + m + ' min';
    const h = Math.floor(m / 60); if (h < 24) return 'hace ' + h + ' h';
    const d = Math.floor(h / 24); if (d < 30) return 'hace ' + d + ' d';
    return new Date(t).toLocaleDateString('es');
}

function admAvatar(av) {
    try { return typeof resolveAvatar === 'function' ? resolveAvatar(av) : (av || 'assets/avatars/avt_gojo.jpg'); }
    catch (e) { return av || ''; }
}

function admImgFallback(img) {
    img.onerror = null;
    img.src = 'assets/avatars/avt_gojo.jpg';
}

function admRankInfo(user) {
    try {
        const key = typeof getRankKey === 'function' ? getRankKey(user) : (user.rank || 'mortal_m');
        const info = (typeof RANKS !== 'undefined' && (RANKS[key] || RANKS.mortal_m)) || { label: user.rank || 'Mortal', icon: 'fa-solid fa-user', cls: 'mortal' };
        return { key, ...info };
    } catch (e) {
        return { key: 'mortal_m', label: user.rank || 'Mortal', icon: 'fa-solid fa-user', cls: 'mortal' };
    }
}

function admIsStaff(rec) {
    return rec.isAdmin || ['owner', 'admin', 'mod', 'helper'].includes(rec.rankKey);
}

// ─────────────── puerta de acceso ───────────────

function admMountDrawer() {
    // El drawer va en <body> para que position:fixed no dependa de
    // transformaciones/animaciones de las páginas.
    ['adm-drawer-backdrop', 'adm-drawer'].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.parentElement !== document.body) document.body.appendChild(el);
    });
}

async function loadAdmin() {
    if (!checkAdminPermission()) { showToast('Sin permiso. No eres Dev/Owner.', '#ff4466'); return; }
    admMountDrawer();
    const gateway = document.getElementById('god-mode-gateway');
    const dashboard = document.getElementById('god-mode-dashboard');
    if (!gateway || !dashboard) return;

    if (isGodModeUnlocked) {
        gateway.style.display = 'none';
        dashboard.style.display = '';
        admShowSection(ADM.section || 'overview');
        admRefreshAll();
    } else {
        admCloseUser();
        gateway.style.display = '';
        dashboard.style.display = 'none';
        const err = document.getElementById('god-gate-error');
        if (err) err.textContent = '';
        setTimeout(() => document.getElementById('god-password-input')?.focus(), 50);
    }
}

async function unlockGodMode() {
    const input = document.getElementById('god-password-input');
    const err = document.getElementById('god-gate-error');
    const btn = document.getElementById('god-unlock-btn');
    if (!input) return;
    if (!checkAdminPermission()) { showToast('Sin permiso. No eres Dev/Owner.', '#ff4466'); return; }

    const now = Date.now();
    if (ADM.lockUntil > now) {
        if (err) err.textContent = 'Demasiados intentos. Espera ' + Math.ceil((ADM.lockUntil - now) / 1000) + ' s.';
        return;
    }
    const value = input.value;
    if (!value) { if (err) err.textContent = 'Escribe la clave maestra.'; input.focus(); return; }

    if (btn) btn.disabled = true;
    let ok = false;
    let serverMsg = '';
    try {
        const r = await apiFetch('POST', '/v4/admin-gate/unlock', { key: value });
        ok = !!(r && r.ok);
        if (ok && r.token) {
            try { sessionStorage.setItem(ADM_PANEL_TOKEN_KEY, r.token); } catch (e) {}
        }
        if (!ok && r && r.error) serverMsg = r.error;
    } catch (e) {
        if (e && e.status === 404) {
            // Parche de backend no desplegado: el servidor decide si eres admin.
            try { await apiFetch('GET', '/admin/stats'); ok = true; showToast('Modo compatibilidad: falta desplegar la clave maestra en el servidor', '#ffb020'); }
            catch (e2) { ok = false; serverMsg = 'El servidor no confirmó permisos de admin.'; }
        } else if (e && e.status === 429) {
            serverMsg = e.message || 'Demasiados intentos. Espera unos minutos.';
            ADM.lockUntil = Date.now() + 60000;
        } else {
            serverMsg = (e && e.message) || '';
        }
    }
    if (btn) btn.disabled = false;

    if (ok) {
        isGodModeUnlocked = true;
        ADM.failedAttempts = 0;
        input.value = '';
        if (err) err.textContent = '';
        showToast('Acceso concedido · Panel de Control', 'var(--primary)');
        loadAdmin();
    } else {
        ADM.failedAttempts++;
        if (ADM.failedAttempts >= 5) { ADM.lockUntil = Date.now() + 30000; ADM.failedAttempts = 0; }
        if (err) err.textContent = serverMsg && !/^API error/.test(serverMsg) ? serverMsg : 'Clave incorrecta.';
        input.select();
        const card = document.querySelector('.adm-gate-card');
        if (card) { card.classList.remove('adm-shake'); void card.offsetWidth; card.classList.add('adm-shake'); }
    }
}

function lockGodMode() {
    isGodModeUnlocked = false;
    try { sessionStorage.removeItem(ADM_PANEL_TOKEN_KEY); } catch (e) {}
    apiFetch('POST', '/v4/admin-gate/lock', {}).catch(() => {});
    admCloseUser();
    showToast('Panel bloqueado', 'var(--text-muted)');
    loadAdmin();
}

function admTogglePassword() {
    const input = document.getElementById('god-password-input');
    const eye = document.getElementById('god-password-eye');
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    if (eye) eye.className = 'fa-solid ' + (show ? 'fa-eye-slash' : 'fa-eye');
}

// ─────────────── navegación ───────────────

function admShowSection(sec) {
    if (!ADM_SECTIONS[sec]) sec = 'overview';
    ADM.section = sec;
    document.querySelectorAll('#god-mode-dashboard .adm-nav-item').forEach(b => b.classList.toggle('active', b.dataset.sec === sec));
    document.querySelectorAll('#god-mode-dashboard .adm-section').forEach(s => s.classList.toggle('active', s.dataset.sec === sec));
    const title = document.getElementById('adm-section-title');
    if (title) title.textContent = ADM_SECTIONS[sec];
    if (sec === 'events' && typeof loadActiveEvents === 'function') loadActiveEvents();
    if (sec === 'users') admRenderUsers();
    const main = document.querySelector('#god-mode-dashboard .adm-main');
    if (main && main.scrollIntoView && window.innerWidth < 900) main.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function admRefreshAll() {
    admCheckApi();
    loadAdminStats();
    loadAdminAccounts(true);
    if (typeof loadActiveEvents === 'function') loadActiveEvents();
}

async function admCheckApi() {
    const el = document.getElementById('adm-api-status');
    if (!el || typeof API_BASE === 'undefined') return;
    el.className = 'adm-api';
    el.innerHTML = '<span class="adm-dot"></span><span>Comprobando API…</span>';
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 6000);
    try {
        const res = await fetch(API_BASE + '/health', { signal: ctrl.signal });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        el.className = 'adm-api ok';
        el.innerHTML = '<span class="adm-dot"></span><span>API en línea' + (data.version ? ' · v' + admEsc(data.version) : '') + '</span>';
    } catch (e) {
        el.className = 'adm-api down';
        el.innerHTML = '<span class="adm-dot"></span><span>API sin conexión</span>';
    } finally { clearTimeout(to); }
}

// ─────────────── stats ───────────────

async function loadAdminStats() {
    // Nota: el backend actual responde 404 en GET /admin/stats. Antes el
    // error se tragaba con console.error y el spinner «Cargando stats...»
    // quedaba para siempre (el «God Mode nunca carga»). Ahora las stats se
    // calculan a partir de /admin/accounts si el endpoint no existe.
    try {
        ADM.apiStats = await apiFetch('GET', '/admin/stats');
        ADM.statsError = null;
    } catch (e) {
        ADM.apiStats = null;
        ADM.statsError = e.message || String(e);
    }
    admRenderStats();
}

function admComputeStats() {
    const list = ADM.accounts;
    const weekAgo = Date.now() - 7 * 86400000;
    const s = {
        totalAccounts: list.length,
        totalUsers: list.length,
        totalBalance: 0,
        staff: 0, frozen: 0, banned: 0, vip: 0, txTotal: 0, active7d: 0
    };
    list.forEach(r => {
        s.totalBalance += r.balance;
        if (admIsStaff(r)) s.staff++;
        if (r.frozen) s.frozen++;
        if (r.banned) s.banned++;
        if (r.vip) s.vip++;
        s.txTotal += r.txCount;
        if (r.lastLogin && new Date(r.lastLogin).getTime() > weekAgo) s.active7d++;
    });
    const api = ADM.apiStats;
    if (api && typeof api === 'object') {
        if (api.totalAccounts != null) s.totalAccounts = admNum(api.totalAccounts);
        if (api.totalUsers != null) s.totalUsers = admNum(api.totalUsers);
        if (api.totalBalance != null) s.totalBalance = admNum(api.totalBalance);
    }
    return s;
}

function admRenderStats() {
    const el = document.getElementById('admin-stats-container');
    if (!el) return;
    const haveData = ADM.accounts.length > 0 || ADM.apiStats;
    if (!haveData) {
        if (ADM.accountsLoading) {
            el.innerHTML = '<div class="adm-skel"></div><div class="adm-skel"></div><div class="adm-skel"></div><div class="adm-skel"></div>';
        } else {
            el.innerHTML = `<div class="adm-alert">
                <i class="fa-solid fa-plug-circle-xmark"></i>
                <div><strong>No se pudieron cargar las estadísticas.</strong>
                <span>${admEsc(ADM.accountsError || ADM.statsError || 'Sin respuesta del servidor')}</span></div>
                <button class="adm-btn adm-btn-ghost" onclick="admRefreshAll()"><i class="fa-solid fa-rotate"></i> Reintentar</button>
            </div>`;
        }
        return;
    }
    const s = admComputeStats();
    const card = (icon, color, label, value, hint, title) => `
        <div class="adm-stat adm-stat-${color}" ${title ? `title="${admEsc(title)}"` : ''}>
            <div class="adm-stat-icon"><i class="fa-solid ${icon}"></i></div>
            <div class="adm-stat-body">
                <div class="adm-stat-label">${label}</div>
                <div class="adm-stat-value">${value}</div>
                ${hint ? `<div class="adm-stat-hint">${hint}</div>` : ''}
            </div>
        </div>`;
    el.innerHTML =
        card('fa-users', 'primary', 'Usuarios registrados', admFull(s.totalUsers), s.active7d + ' activos esta semana') +
        card('fa-coins', 'gold', 'PPC en circulación', admFmt(s.totalBalance), 'Promedio ' + admFmt(s.totalAccounts ? s.totalBalance / s.totalAccounts : 0), admFull(s.totalBalance) + ' PPC') +
        card('fa-user-shield', 'purple', 'Staff', admFull(s.staff), s.vip + ' cuentas VIP') +
        card('fa-arrow-right-arrow-left', 'green', 'Transacciones', admFull(s.txTotal), 'acumuladas en cuentas') +
        card('fa-snowflake', 'cyan', 'Congeladas', admFull(s.frozen), s.frozen ? 'revisar en Usuarios' : 'todo en orden') +
        card('fa-ban', 'danger', 'Baneados', admFull(s.banned), s.banned ? 'revisar en Usuarios' : 'nadie baneado') +
        (ADM.statsError && ADM.accounts.length
            ? '<div class="adm-note"><i class="fa-solid fa-circle-info"></i> Stats calculadas en el navegador: el backend no tiene <code>GET /admin/stats</code>.</div>'
            : '');
}

// ─────────────── cuentas ───────────────

function admNormalize(accSnap, usersMap) {
    const items = Array.isArray(accSnap) ? accSnap : [];
    return items.map(item => {
        const acc = item && typeof item.data === 'function' ? item.data() : (item || {});
        const nick = item.id || item.nick || acc.nick;
        const user = (usersMap && usersMap[nick]) || acc;
        const rank = admRankInfo(user);
        return {
            nick,
            user,
            avatar: user.avatar || acc.avatar,
            balance: admNum(acc.balance),
            frozen: !!acc.frozen,
            banned: !!user.banned,
            vip: !!(acc.vip || user.vip),
            isAdmin: !!(user.is_admin || user.admin),
            kyc: acc.kyc_level != null ? acc.kyc_level : user.kyc_level,
            txCount: admNum(acc.tx_count != null ? acc.tx_count : acc.txCount),
            lastLogin: user.last_login || user.lastLogin || acc.last_login || null,
            rankKey: rank.key,
            rank
        };
    }).filter(r => r.nick);
}

async function loadAdminAccounts(forceRefresh) {
    if (!checkAdminPermission()) return;
    if (forceRefresh) window._invalidateCaches();

    const now = Date.now();
    if (window._adminCache && window._adminCache.ts > now - 30000 && forceRefresh !== true) {
        renderAdminAccounts(window._adminCache.accSnap, window._adminCache.usersMap);
        return;
    }

    ADM.accountsLoading = true;
    ADM.accountsError = null;
    const tbody = document.getElementById('admin-accounts-list');
    if (tbody && !ADM.accounts.length) tbody.innerHTML = '<tr><td colspan="6" class="adm-td-msg"><i class="fa-solid fa-spinner fa-spin"></i> Cargando cuentas…</td></tr>';
    admRenderStats();

    try {
        const data = await apiFetch('GET', '/admin/accounts');
        let accSnap = [], usersMap = {};
        if (Array.isArray(data)) {
            accSnap = data.map(d => ({ id: d.nick, ...d }));
            data.forEach(d => { usersMap[d.nick] = d; });
        } else {
            accSnap = (data && data.accounts) || [];
            usersMap = (data && data.users) || {};
        }
        window._adminCache = { accSnap, usersMap, ts: now };
        ADM.accountsLoading = false;
        renderAdminAccounts(accSnap, usersMap);
    } catch (e) {
        ADM.accountsLoading = false;
        ADM.accountsError = 'Error al cargar cuentas: ' + (e.message || e);
        if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="adm-td-msg adm-td-error">${admEsc(ADM.accountsError)}
            <button class="adm-btn adm-btn-ghost" onclick="loadAdminAccounts(true)"><i class="fa-solid fa-rotate"></i> Reintentar</button></td></tr>`;
        admRenderStats();
        admRenderOverviewLists();
    }
}

function renderAdminAccounts(accSnap, usersMap) {
    ADM.accounts = admNormalize(accSnap, usersMap);
    ADM.usersMap = usersMap || {};
    ADM.lastUpdated = new Date();
    const upd = document.getElementById('adm-last-updated');
    if (upd) upd.textContent = 'Actualizado ' + ADM.lastUpdated.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
    const navCount = document.getElementById('adm-nav-users-count');
    if (navCount) navCount.textContent = ADM.accounts.length;
    const dl = document.getElementById('adm-nick-list');
    if (dl) dl.innerHTML = ADM.accounts.map(r => `<option value="${admEsc(r.nick)}">`).join('');
    admRenderUsers();
    admRenderStats();
    admRenderOverviewLists();
    if (ADM.drawerNick) admOpenUser(ADM.drawerNick, true);
}

function admStatusBadge(r) {
    if (r.banned) return '<span class="adm-pill adm-pill-purple"><i class="fa-solid fa-ban"></i> Baneado</span>';
    if (r.frozen) return '<span class="adm-pill adm-pill-cyan"><i class="fa-solid fa-snowflake"></i> Congelada</span>';
    return '<span class="adm-pill adm-pill-green"><i class="fa-solid fa-circle"></i> Activa</span>';
}

function admRankBadge(r) {
    return `<span class="badge-tag ${admEsc(r.rank.cls || '')} adm-rank"><i class="${admEsc(r.rank.icon || 'fa-solid fa-user')}"></i> ${admEsc(r.rank.label || r.rankKey)}</span>`;
}

function admRenderUsers() {
    const tbody = document.getElementById('admin-accounts-list');
    if (!tbody) return;
    if (!ADM.accounts.length) {
        if (!ADM.accountsLoading && !ADM.accountsError) tbody.innerHTML = '<tr><td colspan="6" class="adm-td-msg">No hay cuentas.</td></tr>';
        return;
    }
    const q = (document.getElementById('adm-user-search')?.value || '').trim().toLowerCase();
    const filter = document.getElementById('adm-user-filter')?.value || 'all';
    const sort = document.getElementById('adm-user-sort')?.value || 'balance-desc';

    let list = ADM.accounts.filter(r => {
        if (q && !(r.nick.toLowerCase().includes(q) || String(r.rank.label || '').toLowerCase().includes(q) || r.rankKey.includes(q))) return false;
        switch (filter) {
            case 'active': return !r.frozen && !r.banned;
            case 'frozen': return r.frozen;
            case 'banned': return r.banned;
            case 'staff':  return admIsStaff(r);
            case 'vip':    return r.vip;
            default:       return true;
        }
    });
    const ts = r => r.lastLogin ? new Date(r.lastLogin).getTime() || 0 : 0;
    list.sort((a, b) => {
        switch (sort) {
            case 'balance-asc': return a.balance - b.balance;
            case 'nick':        return a.nick.localeCompare(b.nick);
            case 'login':       return ts(b) - ts(a);
            case 'tx':          return b.txCount - a.txCount;
            default:            return b.balance - a.balance;
        }
    });

    const count = document.getElementById('adm-user-count');
    if (count) count.textContent = list.length === ADM.accounts.length
        ? `${list.length} usuarios`
        : `${list.length} de ${ADM.accounts.length} usuarios`;

    if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="adm-td-msg">Ningún usuario coincide con la búsqueda.</td></tr>';
        return;
    }
    tbody.innerHTML = list.map(r => {
        const n = admEsc(r.nick);
        return `
        <tr data-nick="${n}">
            <td data-label="Usuario">
                <button class="adm-user-cell" data-open="${n}">
                    <img src="${admEsc(admAvatar(r.avatar))}" alt="" loading="lazy" onerror="admImgFallback(this)">
                    <span class="adm-user-name"><strong>${n}</strong>${r.vip ? ' <i class="fa-solid fa-crown adm-vip" title="VIP"></i>' : ''}</span>
                </button>
            </td>
            <td data-label="Saldo"><span class="adm-money" title="${admFull(r.balance)} PPC">${admFmt(r.balance)} <small>PPC</small></span></td>
            <td data-label="Rango">${admRankBadge(r)}</td>
            <td data-label="Estado">${admStatusBadge(r)}</td>
            <td data-label="Último acceso"><span class="adm-muted">${admTimeAgo(r.lastLogin)}</span></td>
            <td data-label="Acciones" class="adm-td-actions">
                <button class="adm-icon-btn adm-ok" data-act="adminMint" data-nick="${n}" title="Mint PPC"><i class="fa-solid fa-plus"></i></button>
                <button class="adm-icon-btn adm-bad" data-act="adminBurn" data-nick="${n}" title="Burn PPC"><i class="fa-solid fa-minus"></i></button>
                <button class="adm-btn adm-btn-ghost adm-btn-sm" data-open="${n}" title="Todas las acciones"><i class="fa-solid fa-sliders"></i><span> Gestionar</span></button>
            </td>
        </tr>`;
    }).join('');
}

function admRenderOverviewLists() {
    const top = document.getElementById('adm-top-accounts');
    const recent = document.getElementById('adm-recent-logins');
    if (!ADM.accounts.length) {
        const msg = ADM.accountsLoading ? 'Cargando…' : (ADM.accountsError ? 'Sin datos (error de conexión).' : 'Sin cuentas.');
        if (top) top.innerHTML = `<div class="adm-empty">${msg}</div>`;
        if (recent) recent.innerHTML = `<div class="adm-empty">${msg}</div>`;
        return;
    }
    const row = (r, right) => `
        <button class="adm-mini-row" data-open="${admEsc(r.nick)}">
            <img src="${admEsc(admAvatar(r.avatar))}" alt="" loading="lazy" onerror="admImgFallback(this)">
            <span class="adm-mini-name">${admEsc(r.nick)}</span>
            <span class="adm-mini-right">${right}</span>
        </button>`;
    const max = Math.max(1, ...ADM.accounts.map(r => r.balance));
    if (top) top.innerHTML = [...ADM.accounts].sort((a, b) => b.balance - a.balance).slice(0, 6)
        .map((r, i) => row(r, `<span class="adm-bar"><i style="width:${Math.max(3, Math.round(r.balance / max * 100))}%"></i></span><span class="adm-money">${admFmt(r.balance)}</span>`)).join('');
    if (recent) {
        const withLogin = ADM.accounts.filter(r => r.lastLogin).sort((a, b) => new Date(b.lastLogin) - new Date(a.lastLogin)).slice(0, 5);
        recent.innerHTML = withLogin.length ? withLogin.map(r => row(r, `<span class="adm-muted">${admTimeAgo(r.lastLogin)}</span>`)).join('') : '<div class="adm-empty">Sin datos de acceso.</div>';
    }
}

// ─────────────── panel lateral de usuario ───────────────

function admOpenUser(nick, silent) {
    const r = ADM.accounts.find(x => x.nick === nick);
    const drawer = document.getElementById('adm-drawer');
    const head = document.getElementById('adm-drawer-user');
    const body = document.getElementById('adm-drawer-body');
    if (!r || !drawer || !head || !body) { if (!silent) admCloseUser(); return; }
    ADM.drawerNick = nick;
    const n = admEsc(r.nick);
    head.innerHTML = `
        <img src="${admEsc(admAvatar(r.avatar))}" alt="" onerror="admImgFallback(this)">
        <div>
            <div class="adm-drawer-nick">${n}${r.vip ? ' <i class="fa-solid fa-crown adm-vip"></i>' : ''}</div>
            <div class="adm-drawer-tags">${admRankBadge(r)} ${admStatusBadge(r)}</div>
        </div>`;
    const btn = (act, icon, label, cls, arg) =>
        `<button class="adm-drawer-btn ${cls || ''}" data-act="${act}" data-nick="${n}"${arg != null ? ` data-arg="${arg}"` : ''}><i class="fa-solid ${icon}"></i><span>${label}</span></button>`;
    body.innerHTML = `
        <div class="adm-kv">
            <div><span>Saldo</span><strong class="adm-money">${admFull(r.balance)} PPC</strong></div>
            <div><span>Transacciones</span><strong>${admFull(r.txCount)}</strong></div>
            <div><span>Último acceso</span><strong>${admTimeAgo(r.lastLogin)}</strong></div>
            <div><span>Nivel KYC</span><strong>${r.kyc != null ? admEsc(r.kyc) : '—'}</strong></div>
        </div>
        <div class="adm-drawer-group">Economía</div>
        <div class="adm-drawer-grid">
            ${btn('adminMint', 'fa-plus', 'Mint PPC', 'ok')}
            ${btn('adminBurn', 'fa-minus', 'Burn PPC', 'bad')}
            ${btn('adminMintPUSD', 'fa-dollar-sign', 'Mint P-USD', 'gold')}
            ${btn('adminBurnPUSD', 'fa-dollar-sign', 'Burn P-USD', 'bad')}
            ${btn('adminSetBalance', 'fa-pen-to-square', 'Editar saldo', 'gold')}
            ${btn('adminDailyReward', 'fa-gift', 'Recompensa', 'ok')}
        </div>
        <div class="adm-drawer-group">Cuenta</div>
        <div class="adm-drawer-grid">
            ${btn('adminToggleFreeze', r.frozen ? 'fa-lock-open' : 'fa-snowflake', r.frozen ? 'Descongelar' : 'Congelar', '', r.frozen ? 'false' : 'true')}
            ${btn('adminToggleBan', r.banned ? 'fa-unlock' : 'fa-ban', r.banned ? 'Desbanear' : 'Banear', 'purple', r.banned ? 'false' : 'true')}
            ${btn('adminResetPassword', 'fa-key', 'Reset contraseña', '')}
            ${btn('adminViewHistory', 'fa-clock-rotate-left', 'Historial', '')}
        </div>
        <div class="adm-drawer-group">Perfil</div>
        <div class="adm-drawer-grid">
            ${btn('godChangeRank', 'fa-chess-knight', 'Forzar rango', 'purple')}
            ${btn('godChangeAvatar', 'fa-image', 'Forzar avatar', '')}
        </div>
        <div class="adm-drawer-group adm-danger-label">Peligro</div>
        <div class="adm-drawer-grid">
            ${btn('godBankrupt', 'fa-skull', 'Bancarrota (saldo a 0)', 'danger')}
        </div>`;
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    document.getElementById('adm-drawer-backdrop')?.classList.add('open');
}

function admCloseUser() {
    ADM.drawerNick = null;
    const drawer = document.getElementById('adm-drawer');
    if (drawer) { drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); }
    document.getElementById('adm-drawer-backdrop')?.classList.remove('open');
}

// Delegación de clics: data-act ejecuta una acción admin, data-open abre el drawer
document.addEventListener('click', function (ev) {
    const actBtn = ev.target.closest && ev.target.closest('[data-act]');
    if (actBtn && (actBtn.closest('#page-admin') || actBtn.closest('#adm-drawer'))) {
        const act = actBtn.dataset.act;
        const nick = actBtn.dataset.nick;
        if (!ADM_ACTIONS.includes(act) || typeof window[act] !== 'function' || !nick) return;
        ev.preventDefault();
        if (!isGodModeUnlocked) return;
        const arg = actBtn.dataset.arg;
        if (arg === 'true' || arg === 'false') window[act](nick, arg === 'true');
        else window[act](nick);
        return;
    }
    const openBtn = ev.target.closest && ev.target.closest('[data-open]');
    if (openBtn && openBtn.closest('#page-admin')) {
        ev.preventDefault();
        admOpenUser(openBtn.dataset.open);
    }
});

document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && ADM.drawerNick) admCloseUser();
});
