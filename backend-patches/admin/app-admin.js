// ── Escapar texto antes de meterlo en HTML (agregado en backend-patches) ──
// Antes los mensajes del chat/muro/DMs, nicks, IPs y resultados SQL se pintaban crudos:
// cualquier usuario podía meter <img onerror=...> y ejecutar código en el navegador del
// admin, que tiene acceso a shell/SQL de la PC.
function __e(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function __j(s) { return __e(JSON.stringify(String(s == null ? '' : s))); } // argumento seguro dentro de onclick="..."
// PapusBank Web Admin Control Center
// Multi-Theme, Real-Time Filters, Segmented Balance Modes & Management

// ─── Theme Management ────────────────────────────────────────────────────────
const THEME_NAMES = {
  cyber: 'Cyberpunk Neon',
  emerald: 'Matrix Emerald',
  gold: 'Royal Gold',
  sakura: 'Sakura Synthwave',
  arctic: 'Frost Titanium',
  light: 'Minimal Paper'
};

function initWebTheme() {
  const saved = localStorage.getItem('papu_web_theme') || 'cyber';
  setWebTheme(saved, false);
}

function setWebTheme(themeKey, save = true) {
  if (!THEME_NAMES[themeKey]) themeKey = 'cyber';
  document.body.className = 'theme-' + themeKey;
  if (save) {
    try { localStorage.setItem('papu_web_theme', themeKey); } catch (_) {}
  }
  const nameEl = document.getElementById('current-theme-name');
  if (nameEl) {
    nameEl.innerText = 'Tema: ' + THEME_NAMES[themeKey];
  }
  document.querySelectorAll('.theme-card-option').forEach(card => card.classList.remove('active'));
  const activeCard = document.getElementById('theme-opt-' + themeKey);
  if (activeCard) activeCard.classList.add('active');
}

function openThemeSelector() {
  const modal = document.getElementById('modal-theme-selector');
  if (modal) modal.classList.add('active');
}

function closeThemeSelector() {
  const modal = document.getElementById('modal-theme-selector');
  if (modal) modal.classList.remove('active');
}

// Iniciar tema inmediatamente antes de renderizar
initWebTheme();

// ─── Cache Global para Búsquedas Rápidas ─────────────────────────────────────
let cachedUsers = [];
let cachedBankMap = {};
let cachedTxs = [];
let cachedChat = [];
let curDeskBalMode = 'add'; // 'add' | 'sub' | 'set'

// ─── Inicialización DOM ──────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', function() {
  initWebTheme();

  const navButtons = document.querySelectorAll('nav button');
  navButtons.forEach(function(btn) {
    btn.addEventListener('click', function() {
      const tabTarget = this.getAttribute('data-tab');
      if (!tabTarget) return;

      // Ocultar secciones y desmarcar botones
      document.querySelectorAll('.section').forEach(function(sec) {
        sec.classList.remove('active');
      });
      document.querySelectorAll('nav button').forEach(function(b) {
        b.classList.remove('active');
      });

      // Activar la seleccionada
      const targetSec = document.getElementById(tabTarget);
      if (targetSec) {
        targetSec.classList.add('active');
      }
      this.classList.add('active');

      const pageTitle = document.getElementById('page-title');
      if (pageTitle) {
        pageTitle.innerText = this.innerText;
      }
    });
  });

  loadData();
  setInterval(() => { if (!document.hidden) loadData(); }, 5000); // no consultar con la pestaña oculta
});

// ─── Carga de Datos del Servidor ─────────────────────────────────────────────
async function loadData() {
  try {
    const uRes = await fetch('/api/users');
    const bRes = await fetch('/api/bank_accounts');
    const tRes = await fetch('/api/admin/transactions');
    
    const usersMap = await uRes.json();
    const bankMap = await bRes.json();
    const txList = await tRes.json();

    const rawUsers = usersMap.users ? usersMap.users : usersMap;
    const users = Array.isArray(rawUsers) ? rawUsers : Object.values(rawUsers);
    
    // Normalizar bankMap como objeto por nick
    const bankMapObj = {};
    if (Array.isArray(bankMap)) {
      bankMap.forEach(b => { if (b.nick) bankMapObj[b.nick] = b; });
    } else if (typeof bankMap === 'object' && bankMap !== null) {
      Object.assign(bankMapObj, bankMap);
    }

    cachedUsers = users;
    cachedBankMap = bankMapObj;

    // Stats
    const elUsers = document.getElementById('stat-users');
    if (elUsers) elUsers.innerText = users.length;

    let totalPpc = 0;
    const bankAccs = Object.values(bankMapObj);
    for (let i = 0; i < bankAccs.length; i++) {
      totalPpc += parseFloat(bankAccs[i].balance || 0);
    }
    const elBal = document.getElementById('stat-balance');
    if (elBal) elBal.innerText = Math.round(totalPpc).toLocaleString('es-CO') + ' PPC';

    const elTxs = document.getElementById('stat-txs');
    const txCountVal = txList.total !== undefined ? txList.total : (Array.isArray(txList) ? txList.length : (Array.isArray(txList.transactions) ? txList.transactions.length : 0));
    if (elTxs) elTxs.innerText = txCountVal.toLocaleString('es-CO');

    // Filtrar/Renderizar Tabla de Usuarios
    const uSearchInput = document.getElementById('search-users-input');
    filterUsersTable(uSearchInput ? uSearchInput.value : '');

    // Transacciones
    const rawTxs = Array.isArray(txList) ? txList : (txList.transactions || []);
    cachedTxs = rawTxs;
    const tSearchInput = document.getElementById('search-txs-input');
    filterTxsTable(tSearchInput ? tSearchInput.value : '');

    // Chat Global
    const chatRes = await fetch('/api/admin/chat');
    const chatList = await chatRes.json();
    cachedChat = Array.isArray(chatList) ? chatList : [];
    const cSearchInput = document.getElementById('search-chat-input');
    filterChatTable(cSearchInput ? cSearchInput.value : '');

    // Muro / Board
    const boardRes = await fetch('/api/admin/board');
    const boardList = await boardRes.json();
    renderBoardTable(Array.isArray(boardList) ? boardList : []);

    // Préstamos
    const loansRes = await fetch('/api/admin/loans');
    const loansList = await loansRes.json();
    renderLoansTable(Array.isArray(loansList) ? loansList : []);

  } catch(e) {
    console.error('Error cargando datos:', e);
  }
}

// ─── Filtros y Renders en Tiempo Real ────────────────────────────────────────

function filterUsersTable(query) {
  const q = (query || '').toLowerCase().trim();
  const filtered = cachedUsers.filter(u => {
    if (!q) return true;
    const nick = (u.nick || '').toLowerCase();
    const rank = (u.rank || '').toLowerCase();
    const status = u.banned ? 'baneado' : ((cachedBankMap[u.nick] && cachedBankMap[u.nick].frozen) ? 'congelado' : 'activo');
    const ip = (u.lastLoginIp || u.last_login_ip || '').toLowerCase();
    return nick.includes(q) || rank.includes(q) || status.includes(q) || ip.includes(q);
  });
  renderUsersTable(filtered);
}

function renderUsersTable(list) {
  const uBody = document.getElementById('users-table-body');
  if (!uBody) return;
  if (!list || list.length === 0) {
    uBody.innerHTML = '<tr><td colspan="6" style="color:var(--text-muted);text-align:center;padding:1.5rem">No se encontraron usuarios coincidentes</td></tr>';
    return;
  }
  let htmlUsers = '';
  for (let i = 0; i < list.length; i++) {
    const u = list[i];
    const bank = cachedBankMap[u.nick] || {};
    const bal = parseFloat(bank.balance !== undefined ? bank.balance : (u.balance || 0));
    const isAdm = u.isAdmin || u.admin || u.is_admin;
    const statusText = u.banned ? '<span style="color:var(--danger)">Baneado</span>' : (bank.frozen ? '<span style="color:var(--warning)">Congelado</span>' : '<span style="color:var(--success)">Activo</span>');
    
    const rawIp = u.lastLoginIp || u.last_login_ip || '';
    const ipCode = rawIp ? '<code style="background:rgba(255,255,255,0.06); padding:3px 6px; border-radius:4px; font-size:0.8rem; border:1px solid var(--border);">' + __e(rawIp) + '</code>' : '<span style="color:var(--text-muted)">Sin registro</span>';
    
    const geoId = 'geo-info-' + (u.nick || i).replace(/[^a-zA-Z0-9]/g, '_');

    htmlUsers += '<tr>' +
      '<td><strong>' + __e(u.nick) + '</strong> ' + (isAdm ? '⭐' : '') + '</td>' +
      '<td>' + __e(u.rank || 'user') + '</td>' +
      '<td><strong>' + bal.toLocaleString('es-CO') + ' PPC</strong></td>' +
      '<td>' +
        '<div>' + ipCode + '</div>' +
        (rawIp ? '<div id="' + geoId + '" style="font-size:0.75rem; color:var(--text-muted); margin-top:4px;">📍 Ubicación guardada</div>' : '') +
      '</td>' +
      '<td>' + statusText + '</td>' +
      '<td>' +
        '<button class="btn btn-primary" onclick="setBalPrompt(' + __j(u.nick) + ', ' + bal + ')">✏️ Saldo</button> ' +
        '<button class="btn btn-success" style="background:#8b5cf6;" onclick="editClanPrompt(' + __j(u.nick) + ')">🛡️ Clan</button> ' +
        (u.banned ?
          '<button class="btn btn-primary" style="background:#f59e0b;" onclick="openBanEditor(' + __j(u.nick) + ')">✏️ Editar Ban</button> ' +
          '<button class="btn btn-success" onclick="unbanUserDirectly(' + __j(u.nick) + ')">✅ Desbanear</button> '
          :
          '<button class="btn btn-danger" onclick="openBanEditor(' + __j(u.nick) + ')">🚫 Banear</button> '
        ) +
        '<button class="btn btn-nuke" onclick="deleteUser(' + __j(u.nick) + ')">☠️</button>' +
      '</td>' +
    '</tr>';
  }
  uBody.innerHTML = htmlUsers;
}

function filterTxsTable(query) {
  const q = (query || '').toLowerCase().trim();
  const filtered = cachedTxs.filter(t => {
    if (!q) return true;
    const id = String(t.id || '');
    const from = (t.from_nick || t.fromNick || t.from || '').toLowerCase();
    const to = (t.to_nick || t.toNick || t.to || '').toLowerCase();
    const type = (t.type || '').toLowerCase();
    return id.includes(q) || from.includes(q) || to.includes(q) || type.includes(q);
  });
  renderTxsTable(filtered);
}

function renderTxsTable(list) {
  const tBody = document.getElementById('txs-table-body');
  if (!tBody) return;
  if (!list || list.length === 0) {
    tBody.innerHTML = '<tr><td colspan="7" style="color:var(--text-muted);text-align:center;padding:1.5rem">No se encontraron transacciones</td></tr>';
    return;
  }
  const slice = list.slice(0, 100);
  let htmlTxs = '';
  for (let i = 0; i < slice.length; i++) {
    const t = slice[i];
    const dateStr = (t.created_at || t.createdAt) ? new Date(t.created_at || t.createdAt).toLocaleString() : '-';
    const fromNick = t.from_nick || t.fromNick || t.from || '-';
    const toNick   = t.to_nick   || t.toNick   || t.to   || '-';
    htmlTxs += '<tr>' +
      '<td>#' + __e(t.id) + '</td>' +
      '<td>' + __e(t.type || 'Transfer') + '</td>' +
      '<td>' + __e(fromNick) + '</td>' +
      '<td>' + __e(toNick) + '</td>' +
      '<td><strong>' + parseFloat(t.amount || 0).toLocaleString('es-CO') + ' PPC</strong></td>' +
      '<td>' + dateStr + '</td>' +
      '<td><button class="btn btn-danger" style="padding:2px 8px;font-size:0.75rem" onclick="deleteTx(' + __j(t.id) + ')">🗑️</button></td>' +
    '</tr>';
  }
  tBody.innerHTML = htmlTxs;
}

function filterChatTable(query) {
  const q = (query || '').toLowerCase().trim();
  const filtered = cachedChat.filter(c => {
    if (!q) return true;
    const nick = (c.nick || '').toLowerCase();
    const msg = (c.msg || '').toLowerCase();
    const id = String(c.id || '');
    return nick.includes(q) || msg.includes(q) || id.includes(q);
  });
  renderChatTable(filtered);
}

function renderChatTable(list) {
  const cBody = document.getElementById('chat-table-body');
  if (!cBody) return;
  if (!list || list.length === 0) {
    cBody.innerHTML = '<tr><td colspan="5" style="color:var(--text-muted);text-align:center;padding:1.5rem">No hay mensajes coincidentes</td></tr>';
    return;
  }
  let htmlChat = '';
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const dateStr = c.created_at ? new Date(c.created_at).toLocaleString() : '-';
    htmlChat += '<tr>' +
      '<td>#' + __e(c.id) + '</td>' +
      '<td><strong>' + __e(c.nick) + '</strong></td>' +
      '<td>' + __e(c.msg) + '</td>' +
      '<td>' + dateStr + '</td>' +
      '<td>' +
        '<button class="btn btn-primary" onclick="editChatMsg(' + __j(c.id) + ', ' + __j(c.msg || '') + ')">✏️ Editar</button> ' +
        '<button class="btn btn-danger" onclick="deleteChatMsg(' + __j(c.id) + ')">🗑️ Borrar</button>' +
      '</td>' +
    '</tr>';
  }
  cBody.innerHTML = htmlChat;
}

function renderBoardTable(list) {
  const bBodyBoard = document.getElementById('board-table-body');
  if (!bBodyBoard) return;
  if (!list || list.length === 0) {
    bBodyBoard.innerHTML = '<tr><td colspan="5" style="color:var(--text-muted)">No hay publicaciones en el muro</td></tr>';
    return;
  }
  let htmlBoard = '';
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    const dateStr = b.created_at ? new Date(b.created_at).toLocaleString() : '-';
    htmlBoard += '<tr>' +
      '<td>#' + __e(b.id) + '</td>' +
      '<td><strong>' + __e(b.nick) + '</strong></td>' +
      '<td>' + __e(b.msg) + '</td>' +
      '<td>' + dateStr + '</td>' +
      '<td>' +
        '<button class="btn btn-primary" onclick="editBoardPost(' + __j(b.id) + ', ' + __j(b.msg || '') + ')">✏️ Editar</button> ' +
        '<button class="btn btn-danger" onclick="deleteBoardPost(' + __j(b.id) + ')">🗑️ Borrar</button>' +
      '</td>' +
    '</tr>';
  }
  bBodyBoard.innerHTML = htmlBoard;
}

function renderLoansTable(list) {
  const lBody = document.getElementById('loans-table-body');
  if (!lBody) return;
  if (!list || list.length === 0) {
    lBody.innerHTML = '<tr><td colspan="6" style="color:var(--text-muted)">No hay préstamos registrados</td></tr>';
    return;
  }
  let htmlLoans = '';
  for (let i = 0; i < list.length; i++) {
    const l = list[i];
    const dateStr = l.created_at ? new Date(l.created_at).toLocaleString() : '-';
    htmlLoans += '<tr>' +
      '<td>#' + __e(l.id) + '</td>' +
      '<td><strong>' + __e(l.nick || l.borrower_nick || '-') + '</strong></td>' +
      '<td><strong>' + parseFloat(l.amount || 0).toLocaleString('es-CO') + ' PPC</strong></td>' +
      '<td>' + __e(l.status || 'pending') + '</td>' +
      '<td>' + __e(l.note || '-') + '</td>' +
      '<td>' + dateStr + '</td>' +
    '</tr>';
  }
  lBody.innerHTML = htmlLoans;
}

// ─── Acciones de Chat, Board, Txs ───────────────────────────────────────────

async function editChatMsg(id, oldMsg) {
  const newMsg = prompt('Editar mensaje de chat:', oldMsg);
  if (newMsg === null || newMsg.trim() === '') return;
  await fetch('/api/admin/chat/' + id, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ msg: newMsg })
  });
  loadData();
}

async function deleteChatMsg(id) {
  if (!confirm('¿Seguro que deseas borrar este mensaje de chat?')) return;
  await fetch('/api/admin/chat/' + id, { method: 'DELETE' });
  loadData();
}

async function deleteTx(id) {
  if (!confirm('¿Borrar la transacción #' + id + '?\nEsto solo borra el registro histórico, no revierte los saldos.')) return;
  await fetch('/api/admin/transactions/' + id, { method: 'DELETE' });
  loadData();
}

async function editBoardPost(id, oldMsg) {
  const newMsg = prompt('Editar publicación del muro:', oldMsg);
  if (newMsg === null || newMsg.trim() === '') return;
  await fetch('/api/admin/board/' + id, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ msg: newMsg })
  });
  loadData();
}

async function deleteBoardPost(id) {
  if (!confirm('¿Seguro que deseas borrar esta publicación?')) return;
  await fetch('/api/admin/board/' + id, { method: 'DELETE' });
  loadData();
}

// ─── Consola SQL ─────────────────────────────────────────────────────────────

async function runSqlQuery() {
  const query = document.getElementById('sql-query-input').value;
  const container = document.getElementById('sql-result-container');
  if (!query || !query.trim()) return alert('Ingresa una consulta SQL');

  try {
    container.innerHTML = '<p style="color:var(--text-muted)">Ejecutando consulta...</p>';
    const res = await fetch('/api/admin/sql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query })
    });
    const data = await res.json();
    if (!res.ok) {
      container.innerHTML = '<div style="background:#7f1d1d; color:#fca5a5; padding:1rem; border-radius:8px;">❌ Error SQL: ' + __e(data.error || 'Error desconocido') + '</div>';
      return;
    }

    if (Array.isArray(data.rows) && data.rows.length > 0) {
      const keys = Object.keys(data.rows[0]);
      let html = '<p style="color:var(--success); margin-bottom:0.5rem;">✅ Comando ' + (data.command || 'SELECT') + ' ejecutado (' + data.rows.length + ' filas devueltas)</p>';
      html += '<table><thead><tr>' + keys.map(k => '<th>' + __e(k) + '</th>').join('') + '</tr></thead><tbody>';
      for (let r of data.rows) {
        html += '<tr>' + keys.map(k => '<td>' + __e(typeof r[k] === 'object' ? JSON.stringify(r[k]) : r[k]) + '</td>').join('') + '</tr>';
      }
      html += '</tbody></table>';
      container.innerHTML = html;
    } else {
      container.innerHTML = '<div style="background:#064e3b; color:#34d399; padding:1rem; border-radius:8px;">✅ Comando ' + (data.command || 'SQL') + ' ejecutado exitosamente. Filas afectadas: ' + (data.rowCount || 0) + '</div>';
    }
  } catch (e) {
    container.innerHTML = '<div style="background:#7f1d1d; color:#fca5a5; padding:1rem; border-radius:8px;">❌ Error de red: ' + __e(e.message) + '</div>';
  }
}

// ─── Gestión de Usuarios y Saldo Directo ─────────────────────────────────────

async function deleteUser(nick) {
  if (!confirm('⚠️ ¿Estás seguro de ELIMINAR PERMANENTEMENTE a "' + nick + '"?\n\nEsto borra TODA su data: cuenta bancaria, transacciones, mensajes, préstamos, etc.\n\nNO HAY VUELTA ATRÁS.')) return;
  if (!confirm('☠️ ÚLTIMA CONFIRMACIÓN:\n\n¿Realmente quieres borrar a "' + nick + '" de la faz de la tierra?')) return;
  
  const res = await fetch('/api/users/' + nick, { method: 'DELETE' });
  const data = await res.json();
  if (res.ok) {
    alert('✅ ' + data.message);
  } else {
    alert('❌ Error: ' + (data.error || 'No se pudo eliminar'));
  }
  loadData();
}

function setBalPrompt(nick, current) {
  const nickInput = document.getElementById('setbal-nick');
  const amtInput = document.getElementById('setbal-amount');
  if (nickInput) nickInput.value = nick;
  if (amtInput) amtInput.value = current;
  updateDeskBalPreview();
  
  // Activar pestaña de acciones
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
  
  const targetSec = document.getElementById('tab-actions');
  if (targetSec) targetSec.classList.add('active');
  
  const btnActions = document.querySelector('button[data-tab="tab-actions"]');
  if (btnActions) btnActions.classList.add('active');
  if (nickInput) nickInput.scrollIntoView({ behavior: 'smooth' });
}

function setDeskBalMode(mode, btn) {
  curDeskBalMode = mode;
  document.querySelectorAll('.segmented-mode-wrap .mode-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  
  const submitBtn = document.getElementById('desk-bal-btn');
  if (submitBtn) {
    if (mode === 'add') submitBtn.innerText = '+ Agregar Saldo';
    else if (mode === 'sub') submitBtn.innerText = '− Quitar Saldo';
    else submitBtn.innerText = '= Fijar Saldo Exacto';
  }
  updateDeskBalPreview();
}

function setDeskBalAmount(amount) {
  const input = document.getElementById('setbal-amount');
  if (input) {
    input.value = amount;
    updateDeskBalPreview();
  }
}

function updateDeskBalPreview() {
  const preview = document.getElementById('desk-bal-preview');
  if (!preview) return;
  const nick = (document.getElementById('setbal-nick')?.value || '').trim();
  const amt = parseFloat(document.getElementById('setbal-amount')?.value || 0);

  if (!nick) {
    preview.innerText = '';
    return;
  }

  const bank = cachedBankMap[nick] || {};
  const curBal = parseFloat(bank.balance !== undefined ? bank.balance : 0);

  let newBal = curBal;
  if (curDeskBalMode === 'add') {
    newBal = curBal + (isNaN(amt) ? 0 : amt);
    preview.innerHTML = `Saldo actual: <strong>${curBal.toLocaleString('es-CO')} PPC</strong> ➔ Resultará en: <strong style="color:var(--success)">${newBal.toLocaleString('es-CO')} PPC</strong>`;
  } else if (curDeskBalMode === 'sub') {
    newBal = Math.max(0, curBal - (isNaN(amt) ? 0 : amt));
    preview.innerHTML = `Saldo actual: <strong>${curBal.toLocaleString('es-CO')} PPC</strong> ➔ Resultará en: <strong style="color:var(--danger)">${newBal.toLocaleString('es-CO')} PPC</strong>`;
  } else {
    newBal = isNaN(amt) ? 0 : amt;
    preview.innerHTML = `Saldo actual: <strong>${curBal.toLocaleString('es-CO')} PPC</strong> ➔ Quedará fijado en: <strong style="color:var(--primary)">${newBal.toLocaleString('es-CO')} PPC</strong>`;
  }
}

async function executeSetBalance() {
  const nick = (document.getElementById('setbal-nick')?.value || '').trim();
  const amount = parseFloat(document.getElementById('setbal-amount')?.value);
  if (!nick || isNaN(amount)) return alert('Por favor completa el Nick y la Cantidad.');

  try {
    const res = await fetch('/api/admin/balance/' + encodeURIComponent(nick), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: amount, action: curDeskBalMode })
    });
    const data = await res.json();
    if (res.ok) {
      alert(`✅ Saldo de ${nick} actualizado: ${parseFloat(data.newBalance || 0).toLocaleString('es-CO')} PPC`);
      loadData();
      updateDeskBalPreview();
    } else {
      // Fallback a PUT si el backend respondiera error
      const curBal = parseFloat((cachedBankMap[nick] && cachedBankMap[nick].balance) || 0);
      let targetBal = amount;
      if (curDeskBalMode === 'add') targetBal = curBal + amount;
      else if (curDeskBalMode === 'sub') targetBal = Math.max(0, curBal - amount);

      const fbRes = await fetch('/api/bank_accounts/' + encodeURIComponent(nick), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ balance: targetBal })
      });
      if (fbRes.ok) {
        alert(`✅ Saldo de ${nick} actualizado a ${targetBal.toLocaleString('es-CO')} PPC`);
        loadData();
        updateDeskBalPreview();
      } else {
        alert('❌ Error actualizando saldo: ' + (data.error || 'Fallo en la solicitud'));
      }
    }
  } catch (e) {
    alert('❌ Error de red: ' + e.message);
  }
}

// ─── Airdrop Masivo ──────────────────────────────────────────────────────────

async function executeAirdrop() {
  const amount = parseFloat(document.getElementById('airdrop-amount').value);
  if (!amount || amount <= 0) return alert('Ingresa un monto válido para el Airdrop');
  
  if (!confirm(`¿Regalar ${amount.toLocaleString('es-CO')} PPC a TODOS los usuarios activos?`)) return;

  try {
    const resUsers = await fetch('/api/users');
    const usersMap = await resUsers.json();
    const rawUsers = usersMap.users ? usersMap.users : usersMap;
    const usersList = Array.isArray(rawUsers) ? rawUsers : Object.values(rawUsers);

    let count = 0;
    for (let u of usersList) {
      if (!u.banned) {
        await fetch('/api/admin/balance/' + encodeURIComponent(u.nick), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount: amount, action: 'add' })
        });
        count++;
      }
    }
    alert(`🎉 ¡Airdrop completado! Se entregaron +${amount.toLocaleString('es-CO')} PPC a ${count} usuarios.`);
    loadData();
  } catch (e) {
    alert('❌ Error ejecutando airdrop: ' + e.message);
  }
}

// ─── Baneo Avanzado & Chips ──────────────────────────────────────────────────

function setDeskBanReason(reason, title) {
  const rInput = document.getElementById('banmanager-reason');
  const tInput = document.getElementById('banmanager-title');
  if (rInput) rInput.value = reason;
  if (tInput && title) tInput.value = title;
}

function setDeskBanDuration(hours) {
  const expInput = document.getElementById('banmanager-expires');
  if (!expInput) return;
  if (hours <= 0) {
    expInput.value = '';
  } else {
    const d = new Date(Date.now() + hours * 3600 * 1000);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    expInput.value = d.toISOString().slice(0, 16);
  }
}

async function openBanEditor(nick) {
  document.getElementById('banmanager-nick').value = nick;
  
  try {
    const res = await fetch('/api/users/' + nick);
    const u = await res.json();
    if (u) {
      document.getElementById('banmanager-reason').value = u.ban_reason || u.banReason || '';
      document.getElementById('banmanager-title').value = u.ban_popup_title || u.banTitle || 'Cuenta Suspendida';
      
      const exp = u.ban_expires_at || u.banExpiresAt;
      if (exp) {
        const d = new Date(exp);
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        document.getElementById('banmanager-expires').value = d.toISOString().slice(0, 16);
      } else {
        document.getElementById('banmanager-expires').value = '';
      }
    }
  } catch (_) {}

  // Ir a pestaña de acciones
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
  
  const targetSec = document.getElementById('tab-actions');
  if (targetSec) targetSec.classList.add('active');
  
  const btnActions = document.querySelector('button[data-tab="tab-actions"]');
  if (btnActions) btnActions.classList.add('active');
  
  const nickInput = document.getElementById('banmanager-nick');
  if (nickInput) nickInput.scrollIntoView({ behavior: 'smooth' });
}

async function unbanUserDirectly(nick) {
  if (!confirm('¿Seguro que deseas desbanear a ' + nick + '?')) return;
  try {
    const res = await fetch('/api/admin/ban/' + nick, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ banned: false })
    });
    if (res.ok) {
      alert('✅ Usuario ' + nick + ' desbaneado con éxito.');
      loadData();
    } else {
      alert('❌ Error al desbanear');
    }
  } catch (e) {
    alert('❌ Error de red: ' + e.message);
  }
}

async function executeAdvancedBan(shouldBan) {
  const nick = (document.getElementById('banmanager-nick')?.value || '').trim();
  const title = (document.getElementById('banmanager-title')?.value || 'Cuenta Suspendida').trim();
  const reason = (document.getElementById('banmanager-reason')?.value || '').trim();
  const expiresVal = document.getElementById('banmanager-expires')?.value;

  if (!nick) {
    return alert('Por favor ingresa el Nick del Usuario.');
  }

  try {
    const payload = {
      banned: shouldBan,
      title: title,
      reason: reason || (shouldBan ? 'Violación de términos' : ''),
      expiresAt: expiresVal ? new Date(expiresVal).toISOString() : null
    };

    const res = await fetch('/api/admin/ban/' + encodeURIComponent(nick), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (res.ok) {
      const stateText = shouldBan ? (expiresVal ? 'baneado temporalmente hasta ' + new Date(expiresVal).toLocaleString() : 'baneado PERMANENTEMENTE') : 'desbaneado';
      alert('✅ Usuario "' + nick + '" ' + stateText + ' con éxito.');
      loadData();
    } else {
      alert('❌ Error: ' + (data.error || 'No se pudo actualizar el baneo'));
    }
  } catch (e) {
    alert('❌ Error de red: ' + e.message);
  }
}

// ─── Reset de Contraseñas & Generador ────────────────────────────────────────

function generateDeskPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*';
  let pass = '';
  for (let i = 0; i < 12; i++) {
    pass += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  const input = document.getElementById('resetpass-newpass');
  if (input) {
    input.value = pass;
    input.type = 'text';
  }
}

async function copyDeskPassword() {
  const input = document.getElementById('resetpass-newpass');
  if (!input || !input.value) return alert('Primero genera o escribe una contraseña.');
  try {
    await navigator.clipboard.writeText(input.value);
    alert('📋 ¡Contraseña copiada al portapapeles!');
  } catch (_) {
    input.select();
    document.execCommand('copy');
    alert('📋 ¡Contraseña copiada!');
  }
}

async function executeResetPassword() {
  const nick = (document.getElementById('resetpass-nick')?.value || '').trim();
  const newPassword = (document.getElementById('resetpass-newpass')?.value || '').trim();

  if (!nick || !newPassword) {
    return alert('Por favor ingresa el Nick y la Nueva Contraseña.');
  }

  try {
    const res = await fetch('/api/admin/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nick: nick, newPassword: newPassword })
    });
    const data = await res.json();
    if (res.ok) {
      alert('✅ ' + data.message);
      document.getElementById('resetpass-nick').value = '';
      document.getElementById('resetpass-newpass').value = '';
    } else {
      alert('❌ Error: ' + (data.error || 'No se pudo cambiar la contraseña'));
    }
  } catch (e) {
    alert('❌ Error de red: ' + e.message);
  }
}

// ─── Clan Profile Management ────────────────────────────────────────────────

async function editClanPrompt(nick) {
  try {
    const res = await fetch('/api/users/' + nick);
    const u = await res.json();
    if (!u) return alert('No se encontraron datos del usuario');

    document.getElementById('clan-nick').value = nick;
    document.getElementById('clan-roblox').value = u.nickRoblox || u.nick_roblox || '';
    document.getElementById('clan-cumple').value = u.cumple || '';
    document.getElementById('clan-comida').value = u.comida || '';
    document.getElementById('clan-personajes').value = u.personajes || '';
    document.getElementById('clan-titulo').value = u.titulo || '';
    document.getElementById('clan-deaths').value = u.deaths || 0;
    document.getElementById('clan-onboarded').checked = !!u.onboarded;
    document.getElementById('clan-desc').value = u.desc || '';

    // Ir a pestaña de acciones
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
    
    const targetSec = document.getElementById('tab-actions');
    if (targetSec) targetSec.classList.add('active');
    
    const btnActions = document.querySelector('button[data-tab="tab-actions"]');
    if (btnActions) btnActions.classList.add('active');
    
    const nickClanInput = document.getElementById('clan-nick');
    if (nickClanInput) nickClanInput.scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    alert('Error cargando perfil del clan: ' + e.message);
  }
}

async function executeSaveClanProfile() {
  const nick = (document.getElementById('clan-nick')?.value || '').trim();
  if (!nick) return alert('Especifica el Nick del Usuario');

  const payload = {
    nickRoblox: document.getElementById('clan-roblox').value,
    cumple: document.getElementById('clan-cumple').value,
    comida: document.getElementById('clan-comida').value,
    personajes: document.getElementById('clan-personajes').value,
    titulo: document.getElementById('clan-titulo').value,
    deaths: parseInt(document.getElementById('clan-deaths').value || 0),
    onboarded: document.getElementById('clan-onboarded').checked,
    desc: document.getElementById('clan-desc').value
  };

  try {
    const res = await fetch('/api/users/' + nick, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok) {
      alert('✅ Perfil del clan de ' + nick + ' actualizado con éxito');
    } else {
      alert('❌ Error: ' + (data.error || 'No se pudo guardar'));
    }
  } catch (e) {
    alert('❌ Error de red: ' + e.message);
  }
}

// ─── PapuWhats DMs Chat History ─────────────────────────────────────────────

async function loadPapuwhatsConversations() {
  const select = document.getElementById('papuwhats-conv-select');
  if (!select) return;

  try {
    const res = await fetch('/api/admin/conversations');
    const convs = await res.json();
    
    if (!Array.isArray(convs) || convs.length === 0) {
      select.innerHTML = '<option value="">No hay chats privados registrados</option>';
      return;
    }

    let html = '<option value="ALL">🌐 Ver todos los mensajes de todos los chats (' + convs.length + ' conversaciones)</option>';
    for (let c of convs) {
      const pair = __e(c.user1) + ' ↔ ' + __e(c.user2);
      const lastDate = c.last_message_at ? new Date(c.last_message_at).toLocaleDateString() : '';
      html += '<option value="' + __e(c.user1 + '|' + c.user2) + '">💬 ' + pair + ' (' + __e(c.total_messages) + ' msgs - Ult: ' + lastDate + ')</option>';
    }
    select.innerHTML = html;

    // Cargar por defecto la primera opción
    loadPapuwhatsMessages(select.value);
  } catch (e) {
    select.innerHTML = '<option value="">Error cargando lista de chats: ' + __e(e.message) + '</option>';
  }
}

async function loadPapuwhatsMessages(val) {
  const tbody = document.getElementById('papuwhats-table-body');
  if (!tbody) return;

  try {
    tbody.innerHTML = '<tr><td colspan="7" style="color:var(--text-muted)">Cargando mensajes...</td></tr>';
    let url = '/api/admin/messages?limit=300';
    if (val && val !== 'ALL') {
      const parts = val.split('|');
      if (parts.length === 2) {
        url += '&user1=' + encodeURIComponent(parts[0]) + '&user2=' + encodeURIComponent(parts[1]);
      }
    }

    const res = await fetch(url);
    const msgs = await res.json();

    if (!Array.isArray(msgs) || msgs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="color:var(--text-muted)">No hay mensajes en este chat</td></tr>';
      return;
    }

    let html = '';
    for (let m of msgs) {
      const dateStr = m.created_at ? new Date(m.created_at).toLocaleString() : '-';
      const readBadge = m.read ? '<span style="color:var(--success)">✓✓ Leído</span>' : '<span style="color:var(--text-muted)">✓ Enviado</span>';
      
      html += '<tr>' +
        '<td>#' + __e(m.id) + '</td>' +
        '<td><strong>' + __e(m.from_nick) + '</strong></td>' +
        '<td><strong>' + __e(m.to_nick) + '</strong></td>' +
        '<td>' + __e(m.msg || m.text || '') + '</td>' +
        '<td>' + readBadge + '</td>' +
        '<td>' + dateStr + '</td>' +
        '<td><button class="btn btn-danger" style="padding:2px 8px;font-size:0.75rem" onclick="deletePapuwhatsMsg(' + __j(m.id) + ')">🗑️ Eliminar</button></td>' +
      '</tr>';
    }
    tbody.innerHTML = html;

  } catch (e) {
    tbody.innerHTML = '<tr><td colspan="7" style="color:var(--danger)">Error: ' + __e(e.message) + '</td></tr>';
  }
}

async function deletePapuwhatsMsg(id) {
  if (!confirm('¿Estás seguro de eliminar el mensaje #' + id + '?')) return;
  try {
    const res = await fetch('/api/admin/messages/' + id, { method: 'DELETE' });
    if (res.ok) {
      alert('Mensaje #' + id + ' eliminado');
      const select = document.getElementById('papuwhats-conv-select');
      loadPapuwhatsMessages(select ? select.value : 'ALL');
    } else {
      alert('Error eliminando mensaje');
    }
  } catch (e) {
    alert('Error de red: ' + e.message);
  }
}

// Cargar conversaciones al iniciar
setTimeout(() => {
  loadPapuwhatsConversations();
}, 500);
