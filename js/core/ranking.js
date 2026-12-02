/* ═══════════════════════════════════════════════════════════════════
   PapusBank · Ranking 2.0 — js/core/ranking.js
   Podio animado, pestañas (saldo, nivel, karma, logros, parejas, staff),
   buscador, tu posición resaltada. Usa /api/ranking (ligero, ~5 KB);
   si el servidor es viejo, cae a /api/leaderboard.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Math.round(Number(n) || 0).toLocaleString('es');
  const short = n => { n = Number(n) || 0; return n >= 1e9 ? (n / 1e9).toFixed(1).replace('.0', '') + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '') + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : fmt(n); };
  const RM = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TABS = [
    ['saldo', 'fa-coins', 'Saldo'], ['nivel', 'fa-arrow-trend-up', 'Nivel'], ['karma', 'fa-heart', 'Karma'],
    ['logros', 'fa-trophy', 'Logros'], ['parejas', 'fa-heart-circle-check', 'Parejas'], ['staff', 'fa-shield-halved', 'Staff']
  ];
  const UNIT = { saldo: v => short(v) + ' PPC', nivel: v => 'Nv ' + fmt(v), karma: v => fmt(v) + ' karma', logros: v => fmt(v) + ' logros', staff: v => short(v) + ' PPC', parejas: v => fmt(v) + (Number(v) === 1 ? ' día' : ' días') };
  const S = { tab: 'saldo', q: '', data: {}, ts: {} };
  const meNick = () => { try { return (currentUser && currentUser.nick) || ''; } catch (e) { return ''; } };
  const av = a => { try { return resolveAvatar(a); } catch (e) { return a || 'assets/avatars/avt_gojo.jpg'; } };
  function ring(key) {
    if (!key || key === 'none' || typeof getRingData !== 'function') return '';
    try { const r = getRingData(key); if (!r || r.key === 'none') return ''; return r.color === 'rainbow' ? 'rk-ring-rainbow' : `--ring:${r.color}`; } catch (e) { return ''; }
  }
  function rankChip(u) {
    try { const k = getRankKey(u); const r = (window.RANKS || RANKS)[k]; if (!r || k === 'user') return ''; return `<span class="badge-tag ${esc(r.cls)} rk-badge"><i class="${esc(r.icon)}"></i> ${esc(r.label)}</span>`; } catch (e) { return ''; }
  }
  const crIcon = c => (c && c.img ? `<img class="cr-thumb" src="${esc(c.img)}" alt="" loading="lazy" onerror="this.remove()">` : `<i class="${esc(c && c.icon || 'fa-solid fa-spa')}"></i>`);
  const crChip = c => (c ? `<span class="rk-cr" style="--nb:${esc(c.color || '#f9a8d4')}" title="Rango de pareja · ${esc(c.tierName || '')}">${crIcon(c)} ${esc(c.name)}</span>` : '');
  function avatarHTML(u, size) {
    const r = ring(u.profile_ring);
    const cls = r.startsWith('rk-') ? ' ' + r : '';
    const st = r.startsWith('--') ? ` style="${r}"` : '';
    return `<span class="rk-av${cls}${r ? ' has-ring' : ''}"${st}><img src="${esc(av(u.avatar))}" alt="" loading="lazy" width="${size}" height="${size}" onerror="this.src='assets/avatars/avt_gojo.jpg'"></span>`;
  }
  function nickHTML(u) {
    const nc = u.nick_color || u.nickColor || '';
    const cls = ['rainbow', 'fire', 'ice', 'neon', 'gold'].includes(nc) ? ' nick-' + nc : '';
    return `<span class="rk-nick${cls}">${esc(u.nick)}</span>`;
  }

  async function fetchTab(tab, force) {
    if (!force && S.data[tab] && Date.now() - S.ts[tab] < 30000) return S.data[tab];
    let d;
    try {
      try { delete window._apiCache['GET:/ranking?tab=' + tab + '&limit=100']; } catch (e) {}
      d = await apiFetch('GET', '/ranking?tab=' + tab + '&limit=100');
      if (!d || !Array.isArray(d.entries)) throw new Error('formato');
    } catch (e) {
      if (tab === 'parejas') throw e;
      d = await legacy(tab);
    }
    S.data[tab] = d; S.ts[tab] = Date.now(); return d;
  }
  async function legacy(tab) {
    const raw = await apiFetch('GET', '/leaderboard?limit=100');
    const list = (Array.isArray(raw) ? raw : []).map(x => ({ ...x, balance: parseFloat(x.balance) || 0, logros: Array.isArray(x.logros) ? x.logros.length : 0, level: x.level || 1, karma: x.karma || 0 }));
    const staff = x => { try { return ['owner', 'admin', 'mod', 'helper'].includes(getRankKey(x)); } catch (e) { return false; } };
    const key = { saldo: 'balance', nivel: 'level', karma: 'karma', logros: 'logros', staff: 'balance' }[tab];
    const arr = list.filter(x => (tab === 'staff' ? staff(x) : !staff(x))).sort((a, b) => b[key] - a[key]).map((x, i) => ({ ...x, pos: i + 1, value: x[key] }));
    const m = arr.find(x => x.nick === meNick());
    return { tab, total: arr.length, updatedAt: new Date().toISOString(), entries: arr, me: m ? { pos: m.pos, entry: m } : null };
  }

  function shell(sec) {
    sec.innerHTML = `<div class="page-inner"><div class="rk-page">
      <section class="rk-hero"><div><h2><i class="fa-solid fa-ranking-star"></i> Ranking PapusBank</h2><p>Los más ricos, los de más nivel, las parejas más fuertes. Se actualiza solo.</p></div><div class="rk-mine" data-mine></div></section>
      <div class="rk-bar">
        <nav class="rk-tabs" role="tablist" aria-label="Tipo de ranking">${TABS.map(t => `<button type="button" role="tab" class="rk-tab" data-tab="${t[0]}" aria-selected="false"><i class="fa-solid ${t[1]}"></i><span>${t[2]}</span></button>`).join('')}</nav>
        <label class="rk-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" data-q placeholder="Buscar jugador…" aria-label="Buscar en el ranking" autocomplete="off"></label>
      </div>
      <div data-body></div>
      <p class="rk-upd" data-upd></p>
    </div></div>`;
    sec.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; render(); });
    const q = sec.querySelector('[data-q]'); let t;
    q.oninput = () => { clearTimeout(t); t = setTimeout(() => { S.q = q.value.trim().toLowerCase(); draw(sec, S.data[S.tab], true); }, 160); };
  }

  async function render(force) {
    const sec = document.getElementById('page-leaderboard'); if (!sec) return;
    if (!sec.querySelector('.rk-page')) shell(sec);
    sec.querySelectorAll('[data-tab]').forEach(b => { const on = b.dataset.tab === S.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    const q = sec.querySelector('[data-q]'); if (q) q.placeholder = S.tab === 'parejas' ? 'Buscar pareja…' : 'Buscar jugador…';
    const body = sec.querySelector('[data-body]');
    if (!S.data[S.tab]) body.innerHTML = `<div class="rk-podium skel">${'<div class="rk-step"></div>'.repeat(3)}</div><div class="rk-list">${'<div class="rk-row skel"></div>'.repeat(6)}</div>`;
    try { draw(sec, await fetchTab(S.tab, force)); }
    catch (e) { body.innerHTML = `<div class="rk-empty"><i class="fa-solid fa-triangle-exclamation"></i> No se pudo cargar el ranking (${esc(e.message)}). <button class="tn-btn ghost" onclick="loadLeaderboard()">Reintentar</button></div>`; }
  }

  function podiumHTML(top, tab) {
    const order = [top[1], top[0], top[2]];
    return `<div class="rk-podium${RM() ? '' : ' anim'}">${order.map((e, i) => {
      if (!e) return '<div class="rk-step empty"></div>';
      const place = e.pos, medal = ['', 'gold', 'silver', 'bronze'][place] || '';
      const who = tab === 'parejas'
        ? `<div class="rk-duo">${avatarHTML(e.a, 64)}${avatarHTML(e.b, 64)}<span class="rk-duo-heart"><i class="fa-solid fa-heart"></i></span></div><b class="rk-p-name">${esc(e.a.nick)} <i class="fa-solid fa-heart" style="color:#ff6fae;font-size:.8em"></i> ${esc(e.b.nick)}</b>${e.tier ? `<span class="rk-cr" style="--nb:${esc(e.tier.color)}">${crIcon(e.tier)} ${esc(e.tier.name)}</span>` : ''}`
        : `${avatarHTML(e, 76)}<b class="rk-p-name">${nickHTML(e)}</b>${crChip(e.coupleRank) || rankChip(e)}`;
      return `<button type="button" class="rk-step p${place} ${medal}${isMine(e) ? ' mine' : ''}" style="--d:${[1, 0, 2][i] * 0.12}s" data-open="${esc(tab === 'parejas' ? e.a.nick : e.nick)}" aria-label="Puesto ${place}">
        ${place === 1 ? '<i class="fa-solid fa-crown rk-crown"></i>' : ''}
        <div class="rk-p-who">${who}</div>
        <div class="rk-p-val">${UNIT[tab](e.value)}</div>
        <div class="rk-block"><span>${place}</span></div></button>`;
    }).join('')}</div>`;
  }
  const isMine = e => { const m = meNick(); return !!m && (e.nick === m || (e.a && (e.a.nick === m || e.b.nick === m))); };
  function rowHTML(e, tab, max) {
    const pct = max > 0 ? Math.max(3, Math.round((Number(e.value) || 0) / max * 100)) : 0;
    const who = tab === 'parejas'
      ? `<div class="rk-duo sm">${avatarHTML(e.a, 34)}${avatarHTML(e.b, 34)}</div><div class="rk-who"><b>${esc(e.a.nick)} <i class="fa-solid fa-heart" style="color:#ff6fae;font-size:.75em"></i> ${esc(e.b.nick)}</b><small>${e.tier ? `<span class="rk-cr" style="--nb:${esc(e.tier.color)}">${crIcon(e.tier)} ${esc(e.tier.name)}</span>` : '<span class="rk-muted">Sin rango de pareja</span>'}${e.vault ? ` · bóveda ${short(e.vault)}` : ''}</small></div>`
      : `${avatarHTML(e, 38)}<div class="rk-who"><b>${nickHTML(e)}${e.active_title ? ` <em>「${esc(e.active_title)}」</em>` : ''}${isMine(e) ? ' <span class="rk-you">TÚ</span>' : ''}</b><small>${rankChip(e)}${crChip(e.coupleRank)}</small></div>`;
    return `<button type="button" class="rk-row${isMine(e) ? ' mine' : ''}" data-open="${esc(tab === 'parejas' ? e.a.nick : e.nick)}"><span class="rk-pos">${e.pos}</span>${who}
      <span class="rk-val"><b>${UNIT[tab](e.value)}</b><i class="rk-meter"><i style="width:${pct}%"></i></i></span></button>`;
  }
  function draw(sec, d, fromSearch) {
    if (!d) return; const tab = d.tab || S.tab; if (tab !== S.tab) return;
    const body = sec.querySelector('[data-body]');
    let list = d.entries;
    if (S.q) list = list.filter(e => (tab === 'parejas' ? e.a.nick + ' ' + e.b.nick : e.nick).toLowerCase().includes(S.q));
    const max = d.entries.length ? Number(d.entries[0].value) || 0 : 0;
    const showPodium = !S.q && list.length >= 1;
    const rest = showPodium ? list.slice(3) : list;
    let html = '';
    if (!list.length) html = `<div class="rk-empty"><i class="fa-solid fa-${tab === 'parejas' ? 'heart-crack' : 'ghost'}"></i> ${S.q ? 'Nadie coincide con “' + esc(S.q) + '”.' : tab === 'parejas' ? 'Todavía no hay parejas. ¡Pide pareja en Parejas!' : 'Aún no hay nadie aquí.'}</div>`;
    else html = (showPodium ? podiumHTML(list.slice(0, 3), tab) : '') + (rest.length ? `<div class="rk-list">${rest.map(e => rowHTML(e, tab, max)).join('')}</div>` : '');
    body.innerHTML = html;
    // mi posición
    const mine = sec.querySelector('[data-mine]');
    if (d.me) mine.innerHTML = `<small>Tu posición</small><b>#${d.me.pos}</b><span>de ${d.total} · ${UNIT[tab](d.me.entry.value)}</span>`;
    else mine.innerHTML = `<small>Tu posición</small><b>—</b><span>${tab === 'parejas' ? 'Aún sin pareja' : tab === 'staff' ? 'Solo staff' : 'Sin datos'}</span>`;
    // barra fija si no estoy visible
    const vis = list.slice(0, 100).some(isMine);
    if (d.me && !vis && !S.q) body.insertAdjacentHTML('beforeend', `<div class="rk-sticky">${rowHTML(d.me.entry, tab, max)}</div>`);
    body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { const n = b.dataset.open; try { (window.Tienda && Tienda.openPublicProfile ? Tienda.openPublicProfile : viewUserProfile)(n); } catch (e) {} });
    const upd = sec.querySelector('[data-upd]'); if (upd) upd.textContent = 'Actualizado ' + new Date(d.updatedAt || Date.now()).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) + ' · ' + d.total + (tab === 'parejas' ? ' parejas' : ' jugadores');
    if (!fromSearch && !RM()) body.querySelectorAll('.rk-row').forEach((r, i) => { r.style.animationDelay = Math.min(i, 14) * 0.03 + 's'; r.classList.add('in'); });
  }

  window.loadLeaderboard = function (mode) { if (mode === 'admins') S.tab = 'staff'; else if (mode && TABS.some(t => t[0] === mode)) S.tab = mode; return render(); };
  window.PapuRanking = { render, _state: S };
})();
