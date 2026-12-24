/* ═══════════════════════════════════════════════════════════════════
   PapusBank · Tiendas 2.0 + Perfiles 2.0 — js/core/tienda.js
   Todas las compras y equipamientos pasan por /api/tienda (precio del servidor,
   cobro real, transacción registrada). Sustituye las compras antiguas que
   intentaban descontar el saldo desde el navegador.
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const RM = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Math.round(Number(n) || 0).toLocaleString('es');
  const toast = (m, c) => { try { showToast(m, c); } catch (e) {} };
  const S = { cat: null, ts: 0, loading: null, view: {} };
  const FIELD = g => (g === 'olimpo' ? 'rank' : g + 'Rank');
  const KIND_LABEL = { rank: 'Rango', fitem: 'Artículo', relic: 'Reliquia', treasure: 'Tesoro Sagrado', market: 'Tienda del Clan', ring: 'Aro de perfil', premium: 'Premium', couple: 'Rango de pareja' };
  const EQUIPPABLE = k => k === 'rank' || k === 'ring' || k === 'premium' || k === 'couple';

  async function load(force) {
    if (!force && S.cat && Date.now() - S.ts < 30000) return S.cat;
    if (S.loading) return S.loading;
    try { delete window._apiCache['GET:/tienda/catalog']; } catch (e) {}
    S.loading = apiFetch('GET', '/tienda/catalog').then(c => {
      if (window.PBRankPhotos) window.PBRankPhotos.fix(c.items); c.byId = {}; c.items.forEach(i => { c.byId[i.id] = i; });
      c.me = c.me || { owned: [], equipped: [], counts: {}, balance: (window.bankAccount || {}).balance || 0, pusd: 0 };
      c.owned = new Set(c.me.owned); c.equipped = new Set(c.me.equipped);
      S.cat = c; S.ts = Date.now(); return c;
    }).finally(() => { S.loading = null; });
    return S.loading;
  }
  const bal = () => { try { return parseFloat(bankAccount && bankAccount.balance) || 0; } catch (e) { return 0; } };
  const pusd = () => { try { return parseFloat(currentUser && currentUser.pusdBalance) || 0; } catch (e) { return 0; } };
  function art(it, big) {
    if (it.img) return `<img src="${esc(it.img)}" alt="" loading="lazy" onerror="this.nextElementSibling&&(this.nextElementSibling.hidden=false);this.remove()"><i class="${esc(it.icon || 'fa-solid fa-gift')}" hidden${big ? ' style="font-size:54px"' : ''}></i>`;
    return `<i class="${esc(it.icon || 'fa-solid fa-gift')}"${big ? ' style="font-size:54px"' : ''}></i>`;
  }
  const colorOf = it => (it.color && /^#[0-9a-f]{3,8}$/i.test(it.color) ? it.color : (it.kind === 'premium' ? '#fbbf24' : it.kind === 'ring' ? '#e879f9' : '#22d3ee'));
  function canAfford(it, pay) {
    const p = it.finalPrice != null ? it.finalPrice : it.price;
    if (it.both) return bal() >= p && pusd() >= (it.price_usd || 0);
    if (pay === 'pusd') return pusd() >= (it.price_usd || 0);
    return bal() >= p || (it.price_usd > 0 && pusd() >= it.price_usd);
  }
  function priceHTML(it) {
    const p = it.finalPrice != null ? it.finalPrice : it.price;
    let h = it.sale ? `<s>${fmt(it.price)}</s>` : '';
    h += `<b>${fmt(p)} PPC</b>`;
    if (it.price_usd > 0) h += `<span class="u">${it.both ? '+' : 'o'} $${fmt(it.price_usd)} P-USD</span>`;
    if (it.reward) h += `<span class="plus">+${fmt(it.reward)} al instante</span>`;
    return h;
  }

  /* ───────── Animación de desbloqueo ───────── */
  function fx(it, res) {
    const el = document.createElement('div');
    el.className = 'tn-fx'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    if (it.kind === 'couple' && res && res.couple) {
      const cc = res.couple;
      el.className = 'tn-fx tn-fx-couple'; el.setAttribute('role', 'status');
      el.innerHTML = `<div class="tn-fx-card" style="--c:${colorOf(it)}"><div class="tn-fx-ray"></div><div class="ic duo">${art(it, true)}</div><small>Rango de pareja desbloqueado</small><h3>${esc(it.name)}</h3>
        <div class="tn-fx-pair"><span><b>${esc(cc.mine)}</b><em>tú</em></span><i class="fa-solid fa-heart"></i><span><b>${esc(cc.theirs)}</b><em>${esc(cc.partner)}</em></span></div></div>`;
      document.body.appendChild(el);
      if (!RM()) { for (let i = 0; i < 18; i++) { const h = document.createElement('i'); h.className = 'fa-solid fa-heart tn-fx-heart'; h.style.left = (8 + Math.random() * 84) + '%'; h.style.animationDelay = (Math.random() * .9) + 's'; h.style.fontSize = (12 + Math.random() * 18) + 'px'; el.appendChild(h); }
        if (typeof window.confetti === 'function') try { window.confetti({ particleCount: 90, spread: 80, origin: { y: .55 }, colors: [colorOf(it), '#ff9ccc', '#ffffff'], disableForReducedMotion: true, zIndex: 9600 }); } catch (e) {} }
      setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 320); }, RM() ? 1800 : 2900);
      return;
    }
    const reward = res && res.reward ? `<p>+${fmt(res.reward)} PPC recibidos</p>` : (res && res.equipped ? '<p>Equipado automáticamente</p>' : '');
    el.innerHTML = `<div class="tn-fx-card" style="--c:${colorOf(it)}"><div class="tn-fx-ray"></div><div class="ic${it.kind === 'couple' ? ' duo' : ''}">${art(it, true)}</div><small>${it.kind === 'rank' ? 'Rango desbloqueado' : '¡Compra completada!'}</small><h3>${esc(it.name)}</h3>${reward}</div>`;
    document.body.appendChild(el);
    if (!RM() && typeof window.confetti === 'function') {
      const c = colorOf(it);
      try { window.confetti({ particleCount: 110, spread: 75, startVelocity: 42, origin: { y: .55 }, colors: [c, '#fbbf24', '#ffffff'], disableForReducedMotion: true, zIndex: 9600 }); } catch (e) {}
    }
    setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 320); }, RM() ? 1500 : 2300);
  }

  /* ───────── Modal de confirmación ───────── */
  function modal(html, cls) {
    closeModal();
    const m = document.createElement('div'); m.className = 'tn-modal ' + (cls || ''); m.id = 'tn-modal';
    m.innerHTML = html; m.addEventListener('click', e => { if (e.target === m) closeModal(); });
    document.body.appendChild(m);
    document.addEventListener('keydown', escKey);
    return m;
  }
  function escKey(e) { if (e.key === 'Escape') closeModal(); }
  function closeModal() { const s = document.getElementById('tn-modal-stack'); if (s) { s.remove(); return; } const m = document.getElementById('tn-modal'); if (m) m.remove(); document.removeEventListener('keydown', escKey); }
  function stackModal(html, cls) {
    const prev = document.getElementById('tn-modal-stack'); if (prev) prev.remove();
    const m = document.createElement('div'); m.className = 'tn-modal ' + (cls || ''); m.id = 'tn-modal-stack';
    m.innerHTML = html;
    m.addEventListener('click', e => { if (e.target === m) m.remove(); });
    document.body.appendChild(m);
    return m;
  }

  function coupleBlock(it) {
    const c = (S.cat && S.cat.me && S.cat.me.couple) || null; if (!c) return '';
    const me = esc((window.currentUser && currentUser.nick) || 'Tú'), pa = esc(c.partner);
    if (c.needSide) return `<div class="tn-couple"><div class="sub">¿Quién eres en la pareja? Tu pareja (${pa}) recibe el otro lado.</div>
      <div class="tn-pay tn-side"><label><input type="radio" name="tnside" value="ella"> <i class="fa-solid fa-venus"></i> Ella · ${esc(it.ella)}</label><label><input type="radio" name="tnside" value="el"> <i class="fa-solid fa-mars"></i> Él · ${esc(it.el)}</label></div></div>`;
    const mine = c.mySide === 'ella' ? it.ella : it.el, theirs = c.mySide === 'ella' ? it.el : it.ella;
    return `<div class="tn-couple"><div class="tn-couple-row"><span><i class="fa-solid fa-${c.mySide === 'ella' ? 'venus' : 'mars'}"></i> ${me}<b>${esc(mine)}</b></span><i class="fa-solid fa-heart"></i><span><i class="fa-solid fa-${c.mySide === 'ella' ? 'mars' : 'venus'}"></i> ${pa}<b>${esc(theirs)}</b></span></div><div class="sub">Pagas tú y se les equipa a los dos.</div></div>`;
  }
  function confirmBuy(it, opts) {
    return new Promise(resolve => {
      const p = it.finalPrice != null ? it.finalPrice : it.price;
      const either = !it.both && it.price_usd > 0;
      const defPay = either && bal() < p && pusd() >= it.price_usd ? 'pusd' : 'ppc';
      const m = modal(`<div class="tn-sheet" role="dialog" aria-modal="true" aria-label="Confirmar compra">
        <div class="tn-sheet-art tn-art" style="--c:${colorOf(it)};height:150px">${art(it, true)}<button class="tn-x" aria-label="Cerrar" data-x><i class="fa-solid fa-xmark"></i></button>${it.sale ? '<span class="tn-tag sale">-50% Flash Sale</span>' : ''}</div>
        <div class="tn-sheet-in">
          <div><div class="sub">${esc(KIND_LABEL[it.kind] || '')} · ${esc((S.cat.groups || {})[it.group] || it.group)}</div><h3>${esc(it.name)}</h3></div>
          ${it.desc ? `<div class="sub" style="font-size:12.5px;color:#c7d5ee">${esc(it.desc)}</div>` : ''}
          ${it.mult ? `<div class="sub"><i class="fa-solid fa-bolt" style="color:#fbbf24"></i> Multiplicador x${esc(it.mult)}</div>` : ''}
          ${it.kind === 'couple' ? coupleBlock(it) : ''}
          ${either ? `<div class="tn-pay"><label><input type="radio" name="tnpay" value="ppc" ${defPay === 'ppc' ? 'checked' : ''}> ${fmt(p)} PPC</label><label><input type="radio" name="tnpay" value="pusd" ${defPay === 'pusd' ? 'checked' : ''}> $${fmt(it.price_usd)} P-USD</label></div>` : ''}
          <div class="tn-rows" data-rows></div>
          <div class="tn-warn" data-warn></div>
          <div class="tn-actions"><button class="tn-btn ghost" data-x>Cancelar</button><button class="tn-btn buy" data-ok><i class="fa-solid fa-bag-shopping"></i> Confirmar compra</button></div>
        </div></div>`);
      const rows = m.querySelector('[data-rows]'), ok = m.querySelector('[data-ok]'), warn = m.querySelector('[data-warn]');
      const pay = () => { const r = m.querySelector('input[name=tnpay]:checked'); return r ? r.value : 'ppc'; };
      const draw = () => {
        const usePusd = it.both || pay() === 'pusd';
        const cPpc = it.both || pay() === 'ppc' ? p : 0, cUsd = usePusd ? it.price_usd : 0;
        let h = '';
        if (cPpc) h += `<div><span>Pagas</span><b class="neg">−${fmt(cPpc)} PPC</b></div>`;
        if (cUsd) h += `<div><span>Pagas</span><b class="neg">−$${fmt(cUsd)} P-USD</b></div>`;
        if (it.reward) h += `<div><span>Recibes</span><b class="pos">+${fmt(it.reward)} PPC</b></div>`;
        h += `<div><span>Saldo PPC</span><b>${fmt(bal())} → ${fmt(bal() - cPpc + (it.reward || 0))}</b></div>`;
        if (cUsd) h += `<div><span>Saldo P-USD</span><b>$${fmt(pusd())} → $${fmt(pusd() - cUsd)}</b></div>`;
        rows.innerHTML = h;
        const afford = bal() >= cPpc && pusd() >= cUsd;
        ok.classList.toggle('off', !afford); ok.disabled = !afford;
        warn.textContent = afford ? '' : 'No tienes saldo suficiente para esta compra.';
      };
      m.querySelectorAll('input[name=tnpay]').forEach(r => r.addEventListener('change', draw)); draw();
      m.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', () => { closeModal(); resolve(null); }));
      ok.addEventListener('click', async () => {
        ok.disabled = true; ok.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Procesando…'; warn.textContent = '';
        const sideEl = m.querySelector('input[name=tnside]:checked');
        if (it.kind === 'couple' && m.querySelector('input[name=tnside]') && !sideEl) { warn.textContent = 'Elige tu lado: ella o él.'; ok.disabled = false; ok.innerHTML = '<i class="fa-solid fa-bag-shopping"></i> Confirmar compra'; return; }
        try { const r = await apiFetch('POST', '/tienda/buy', Object.assign({ id: it.id, pay: pay() }, sideEl ? { side: sideEl.value } : {})); closeModal(); resolve(r); }
        catch (e) { warn.textContent = e.message || 'Error en la compra'; ok.disabled = false; ok.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Reintentar'; }
      });
      setTimeout(() => ok.focus(), 50);
    });
  }

  /* ───────── Aplicar resultado localmente ───────── */
  async function applyLocal(it, r, equippedNow) {
    try {
      if (r && r.balance != null) { bankAccount.balance = r.balance; }
      if (r && r.pusd != null) { currentUser.pusdBalance = r.pusd; }
      if (it.kind === 'rank') {
        if (r) { try { grantRankLocal(it.key); } catch (e) {} }
        if (equippedNow !== undefined) currentUser[FIELD(it.group)] = equippedNow ? it.key : (it.group === 'olimpo' ? currentUser.rank : null);
      } else if (it.kind === 'ring') {
        if (r) currentUser.boughtRings = Array.from(new Set([...(currentUser.boughtRings || []), it.key]));
        if (equippedNow !== undefined) currentUser.profileRing = equippedNow ? it.key : null;
      } else if (it.kind === 'relic' && r) { bankAccount.frierenItems = Array.from(new Set([...(bankAccount.frierenItems || bankAccount.frieren_items || []), it.key])); }
      else if (it.kind === 'treasure' && r) { currentUser.nanatsuTreasures = Array.from(new Set([...(currentUser.nanatsuTreasures || []), it.key])); }
      else if ((it.kind === 'fitem' || it.kind === 'market') && r) {
        if (!(it.kind === 'market' && (it.type === 'instant' || it.type === 'gamble'))) bankAccount.inventory = [...(bankAccount.inventory || []), it.key];
        if (it.badge) bankAccount.badges = Array.from(new Set([...(bankAccount.badges || []), it.badge]));
        if (it.key.startsWith('skin_') && typeof unlockPlayerSkin === 'function') unlockPlayerSkin(it.key.replace('skin_', ''));
      } else if (it.kind === 'premium') {
        const inv = await apiFetch('GET', '/inventory/' + currentUser.nick).catch(() => null);
        if (inv) currentUser._inventory = Array.isArray(inv) ? inv : (inv.items || []);
      }
    } catch (e) {}
    try { updateBalanceDisplays(); } catch (e) {}
    try { updateNavUI(); } catch (e) {}
    try { if (window.trackActivity && r && r.paid) window.trackActivity('shop', r.paid.ppc || 0); } catch (e) {}
  }

  async function buy(id, after) {
    if (!window.currentUser && typeof currentUser === 'undefined') return toast('Inicia sesión para comprar', '#ff4466');
    let cat; try { cat = await load(); } catch (e) { return toast('No se pudo cargar la tienda: ' + e.message, '#ff4466'); }
    const it = cat.byId[id];
    if (!it) return toast('Ese artículo ya no está disponible', '#ff4466');
    if (cat.owned.has(id)) {
      if (EQUIPPABLE(it.kind) && !cat.equipped.has(id)) return equip(id, true, after);
      return toast('Ya tienes ' + it.name, '#fbbf24');
    }
    if (reqBlocked(it, cat)) return toast(noCouple(it, cat) ? '💞 Los rangos de pareja necesitan que tengas pareja en Parejas' : '🔒 ' + it.name + ' requiere ' + (it.requirementLabel || it.requirement), '#fbbf24');
    const r = await confirmBuy(it);
    if (!r) return;
    await applyLocal(it, r, r.equipped ? true : undefined);
    fx(it, r);
    toast(`¡${it.name} adquirido!${r.reward ? ' +' + fmt(r.reward) + ' PPC' : ''}`, '#00ffaa');
    await load(true).catch(() => {});
    rerender(); if (typeof after === 'function') { try { after(); } catch (e) {} }
    if (it.kind === 'couple') paintCouple();
    try { if (typeof checkAchievements === 'function') checkAchievements(); } catch (e) {}
  }

  async function equip(id, on, after) {
    let cat; try { cat = await load(); } catch (e) { return toast('Error: ' + e.message, '#ff4466'); }
    const it = cat.byId[id]; if (!it) return;
    try {
      await apiFetch('POST', on ? '/tienda/equip' : '/tienda/unequip', { id });
      await applyLocal(it, null, on);
      toast(on ? `${it.name} equipado` : `${it.name} quitado`, on ? '#fbbf24' : '#94a3b8');
      await load(true).catch(() => {});
      rerender(); if (typeof after === 'function') { try { after(); } catch (e) {} }
      if (it.kind === 'couple') paintCouple();
    } catch (e) { toast('Error: ' + e.message, '#ff4466'); }
  }

  /* ───────── Compras antiguas → /api/tienda ───────── */
  const call = n => (typeof window[n] === 'function' ? () => window[n]() : null);
  const FANDOMS = { chainsaw: 'Chainsaw', mushoku: 'Mushoku', vocaloid: 'Vocaloid', bocchi: 'Bocchi', berserk: 'Berserk', elfen: 'Elfen', rezero: 'Rezero', rimuru: 'Rimuru', deathnote: 'Deathnote', ben10: 'Ben10', godzilla: 'Godzilla', mha: 'Mha', nanatsu: 'Nanatsu', frieren: 'Frieren', jjk: 'JJK' };
  for (const [g, C] of Object.entries(FANDOMS)) {
    const reload = call('load' + C + 'Page');
    window['buy' + C + 'Rank'] = key => buy('rank:' + key, reload);
    window['buy' + C + 'Item'] = key => buy('fitem:' + key, reload);
  }
  window.buyOmnitrixItem = key => buy('fitem:' + key, call('loadBen10Page'));
  window.buyFrierenRelic = key => buy('relic:' + key, call('loadFrierenPage'));
  window.buyNanatsuTreasure = key => buy('treasure:' + key, call('loadNanatsuPage'));
  window.buyRank = key => buy('rank:' + key, call('loadRankShop'));
  window.equipRank = key => equip('rank:' + key, true, call('loadRankShop'));
  window.equipJJKRank = key => equip('rank:' + key, true, call('loadJJKPage'));
  window.equipGodzilla = key => equip('rank:' + key, true, call('loadGodzillaPage'));
  window.equipMha = key => equip('rank:' + key, true, call('loadMhaPage'));
  window.equipBen10 = key => equip('rank:' + key, true, call('loadBen10Page'));
  window.equipNanatsu = key => equip('rank:' + key, true, call('loadNanatsuPage'));
  window.buyMarketItem = key => buy('market:' + key);
  window.buyRing = key => buy('ring:' + key, () => { try { renderProfileRings(document.getElementById('rings-grid')); } catch (e) {} });
  window.equipRing = key => (key === 'none' ? (currentUser.profileRing ? equip('ring:' + currentUser.profileRing, false, () => { try { renderProfileRings(document.getElementById('rings-grid')); } catch (e) {} }) : null)
    : equip('ring:' + key, true, () => { try { renderProfileRings(document.getElementById('rings-grid')); } catch (e) {} }));
  window.buyPremiumItem = itemId => {
    const p = (typeof PREMIUM_SHOP !== 'undefined' ? PREMIUM_SHOP : []).find(x => x.id === itemId) || {};
    const key = p.itemKey || p.cosmeticKey || p.petKey || p.boosterKey || p.titleKey || p.funcKey || itemId;
    return buy('premium:' + key);
  };
  window.godFlashSale = async function () {
    try { if (typeof checkAdminPermission === 'function' && !checkAdminPermission()) return; } catch (e) {}
    const v = await showInputModal('Flash Sale 50% OFF', 'Duración en minutos (0 = terminar)', 'number');
    if (v === null || v === undefined || v === '') return;
    try { const r = await apiFetch('POST', '/tienda/admin/flash-sale', { minutes: parseInt(v, 10) || 0 }); toast(r.flashSale.active ? '🔥 Flash Sale activo para todos' : 'Flash Sale terminado', '#ff4466'); await load(true); rerender(); }
    catch (e) { toast('Error: ' + e.message, '#ff4466'); }
  };

  /* ───────── Tienda unificada ───────── */
  const CHIP_ORDER = ['tienda', 'olimpo', 'premium', 'aros', 'jjk', 'frieren', 'chainsaw', 'godzilla', 'mha', 'ben10', 'nanatsu', 'berserk', 'deathnote', 'elfen', 'rezero', 'rimuru', 'bocchi', 'vocaloid', 'mushoku'];
  const MARKET_CATS = { cosmeticos: 'Cosméticos', regalos: 'Regalos y cajas', especiales: 'Especiales' };
  let current = null; // { sectionId, lock }

  function olimpoKeys() { try { return new Set(getMythRankList(currentUser).map(r => r.key)); } catch (e) { return null; } }
  function filterItems(cat, v, lock) {
    let list = cat.items;
    if (v.group === 'mine') list = list.filter(i => cat.owned.has(i.id) || (cat.me.counts || {})[i.id]);
    else if (v.group) list = list.filter(i => i.group === v.group && (lock || i.kind !== 'couple'));
    if (!lock && v.group !== 'mine') list = list.filter(i => i.kind !== 'couple');
    if (v.group === 'olimpo') { const ok = olimpoKeys(); if (ok && ok.size) list = list.filter(i => ok.has(i.key) || cat.owned.has(i.id)); }
    if (v.group === 'tienda' && v.sub) list = list.filter(i => i.cat === v.sub);
    if (v.series) list = list.filter(i => i.series === v.series);
    if (v.q) { const q = v.q.toLowerCase(); list = list.filter(i => (i.name + ' ' + (i.desc || '') + ' ' + ((cat.groups || {})[i.group] || '')).toLowerCase().includes(q)); }
    if (v.afford) list = list.filter(i => cat.owned.has(i.id) || canAfford(i));
    const pr = i => (i.finalPrice != null ? i.finalPrice : i.price);
    if (v.sort === 'asc') list = list.slice().sort((a, b) => pr(a) - pr(b));
    else if (v.sort === 'desc') list = list.slice().sort((a, b) => pr(b) - pr(a));
    else if (v.sort === 'name') list = list.slice().sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }
  const noCouple = (it, cat) => it.kind === 'couple' && !!(cat.me && cat.me.nick) && !cat.me.couple;
  const reqBlocked = (it, cat) => noCouple(it, cat) || !!(it.requirement && cat.me && cat.me.reqOk && cat.me.reqOk[it.id] === false);
  function cardHTML(it, cat) {
    const own = cat.owned.has(it.id), eq = cat.equipped.has(it.id), cnt = (cat.me.counts || {})[it.id] || 0;
    let btn;
    if (eq) btn = it.group === 'olimpo' ? `<button class="tn-btn eq off" disabled><i class="fa-solid fa-check"></i> Equipado</button>` : `<button class="tn-btn eq" data-unequip="${esc(it.id)}"><i class="fa-solid fa-check"></i> Equipado · quitar</button>`;
    else if (own && EQUIPPABLE(it.kind)) btn = `<button class="tn-btn eq" data-equip="${esc(it.id)}"><i class="fa-solid fa-shirt"></i> Equipar</button>`;
    else if (own) btn = `<button class="tn-btn ghost off" disabled><i class="fa-solid fa-check"></i> Lo tienes</button>`;
    else if (reqBlocked(it, cat)) btn = `<button class="tn-btn off" data-req="${esc(it.id)}" aria-disabled="true"><i class="fa-solid fa-lock"></i> ${noCouple(it, cat) ? 'Necesitas pareja' : 'Requiere ' + esc(it.requirementLabel || it.requirement)}</button>`;
    else { const ok = canAfford(it); btn = `<button class="tn-btn buy${ok ? '' : ' off'}" data-buy="${esc(it.id)}"${ok ? '' : ' aria-disabled="true"'}><i class="fa-solid fa-${ok ? 'bag-shopping' : 'lock'}"></i> ${ok ? 'Comprar' : 'Saldo insuficiente'}</button>`; }
    const tags = (eq ? '<span class="tn-tag r eq">Equipado</span>' : own ? '<span class="tn-tag r own">✓ Tuyo</span>' : cnt ? `<span class="tn-tag r own">x${cnt}</span>` : '') + (it.requirement && !own ? `<span class="tn-tag req${reqBlocked(it, cat) ? '' : ' ok'}" title="Requisito"><i class="fa-solid fa-${reqBlocked(it, cat) ? 'lock' : 'unlock'}"></i> ${esc(it.requirementLabel || it.requirement)}</span>` : '') + (it.sale ? '<span class="tn-tag sale">-50%</span>' : it.both ? '<span class="tn-tag">PPC + P-USD</span>' : '');
    return `<article class="tn-card${own ? ' owned' : ''}" style="--c:${colorOf(it)}"><div class="tn-art" data-preview="${esc(it.id)}" role="button" tabindex="0" aria-label="Ver ${esc(it.name)}">${art(it)}${tags}</div>
      <div class="tn-body"><h4>${esc(it.name)}</h4>${it.kind === 'couple' ? `<div class="tn-sides"><span><i class="fa-solid fa-venus"></i>${esc(it.ella)}</span><span><i class="fa-solid fa-mars"></i>${esc(it.el)}</span></div>${it.series ? `<p class="tn-series-n">${esc(it.series)}</p>` : ''}` : `<p>${esc(it.desc || ((cat.groups || {})[it.group] || ''))}</p>`}<div class="tn-price">${priceHTML(it)}</div>${btn}</div></article>`;
  }
  /* Páginas de fandom y aros: la tienda se incrusta arriba y se ocultan las rejillas antiguas (los minijuegos se quedan). */
  const LEGACY_RX = /-(ranks-grid|items-grid|treasures-grid|inventory|item-card|container)$|^rings-grid$/;
  function embedHost(sec) {
    const inner = sec.querySelector('.page-inner') || sec;
    let host = inner.querySelector(':scope > .tn-page');
    if (!host) { host = document.createElement('div'); host.className = 'tn-page tn-embed'; inner.prepend(host); }
    [...inner.children].forEach((el, i, all) => {
      if (el === host) return;
      if (el.classList.contains('empty-msg')) { el.classList.add('tn-legacy-hidden'); return; }
      const legacy = (el.id && LEGACY_RX.test(el.id)) || (el.matches('.glass-card.text-center, .glass-card') && i <= 1 && !el.querySelector('[onclick*="Minigame"], [id*="games"]'))
        || (el.matches('h3.section-title') && all[i + 1] && all[i + 1].id && LEGACY_RX.test(all[i + 1].id));
      if (legacy) el.classList.add('tn-legacy-hidden');
    });
    return host;
  }
  const FAN = {
    chainsaw: ['#ff4444', 'fa-skull'], mushoku: ['#60a5fa', 'fa-hat-wizard'], vocaloid: ['#39c5bb', 'fa-music'], bocchi: ['#f472b6', 'fa-guitar'], berserk: ['#ef4444', 'fa-khanda'],
    elfen: ['#f9a8d4', 'fa-hand'], rezero: ['#a78bfa', 'fa-rotate-left'], rimuru: ['#38bdf8', 'fa-droplet'], deathnote: ['#e5e7eb', 'fa-book-skull'], ben10: ['#4ade80', 'fa-clock'],
    godzilla: ['#4ade80', 'fa-dragon'], mha: ['#fbbf24', 'fa-bolt'], nanatsu: ['#e84393', 'fa-dragon'], frieren: ['#bce6ff', 'fa-wand-sparkles'], jjk: ['#ff4466', 'fa-hand-sparkles'], aros: ['#e879f9', 'fa-ring'], parejas: ['#f9a8d4', 'fa-heart']
  };
  function fandomAch(group) {
    const n = group.toUpperCase() + '_ACHIEVEMENTS'; let A = window[n];
    if (!A && /^[A-Z0-9]+_ACHIEVEMENTS$/.test(n)) { try { A = new Function('return typeof ' + n + ' !== "undefined" ? ' + n + ' : null')(); } catch (e) { A = null; } }
    if (!Array.isArray(A) || !A.length) return '';
    let mine = []; try { mine = currentUser.logros || []; } catch (e) {}
    const got = A.filter(a => mine.includes(a.id)).length;
    return `<div class="tn-ach"><h4><i class="fa-solid fa-trophy"></i> Logros del fandom <span>${got}/${A.length}</span></h4><div class="tn-ach-row">${A.map(a => { const on = mine.includes(a.id); return `<div class="tn-ach-i${on ? ' on' : ''}" title="${esc(a.desc || '')}"><i class="${esc(a.icon || 'fa-solid fa-trophy')}"></i><div><b>${esc(a.name)}</b><small>${esc(a.desc || '')}${a.reward ? ' · +' + fmt(a.reward) + ' PPC' : ''}</small></div>${on ? '<i class="fa-solid fa-circle-check ok"></i>' : ''}</div>`; }).join('')}</div></div>`;
  }
  async function renderShop(sectionId, lock, opts) {
    const sec = document.getElementById(sectionId); if (!sec) return;
    opts = opts || (current && current.sectionId === sectionId ? current.opts : null) || null;
    current = { sectionId, lock, opts };
    if (opts && opts.embed) embedHost(sec);
    const v = S.view[sectionId] = Object.assign({ group: lock || 'tienda', sub: '', q: '', sort: '', afford: false, series: '' }, S.view[sectionId] || {});
    if (lock) v.group = lock;
    if (!sec.querySelector('.tn-page')) sec.innerHTML = `<div class="tn-page"><div class="tn-grid">${'<div class="tn-skel"></div>'.repeat(6)}</div></div>`;
    let cat; try { cat = await load(); } catch (e) { sec.querySelector('.tn-page').innerHTML = `<div class="tn-empty">No se pudo cargar la tienda (${esc(e.message)}). <button class="tn-btn ghost" onclick="Tienda.renderShop('${sectionId}'${lock ? ",'" + lock + "'" : ''})">Reintentar</button></div>`; return; }
    const meta = FAN[lock];
    const title = opts && (opts.embed || opts.mini) && meta ? [meta[1], esc(cat.groups[lock] || lock), lock === 'parejas' ? 'Uno paga con PPC y a los dos se les equipa su lado: ella y él. Waguri y Rintaro, Marin y Gojo, Kaguya y Shirogane… y muchas más.' : lock === 'aros' ? 'Aros para tu perfil. Algunos piden requisitos que el servidor verifica antes de cobrar.' : 'Rangos y artículos del fandom. El servidor cobra el precio real y los equipas al instante.'] : lock === 'olimpo' ? ['fa-crown', 'Rangos del Olimpo', 'Rangos con multiplicador. Se cobran en el servidor y se equipan al instante.'] : lock === 'premium' ? ['fa-gem', 'Tienda Premium', 'Cosméticos, mascotas, boosters y títulos. Paga en PPC o P-USD.'] : ['fa-shop', 'Tiendas PapusBank', 'Todas las tiendas en un solo lugar: clan, rangos, fandoms, aros y premium.'];
    const count = g => cat.items.filter(i => i.group === g).length;
    const chips = lock ? '' : `<div class="tn-chips" role="tablist">${CHIP_ORDER.filter(g => count(g)).map(g => `<button class="tn-chip${v.group === g ? ' on' : ''}" data-group="${g}" role="tab" aria-selected="${v.group === g}">${esc(cat.groups[g] || g)}<span class="n">${count(g)}</span></button>`).join('')}<button class="tn-chip${v.group === 'mine' ? ' on' : ''}" data-group="mine"><i class="fa-solid fa-box-archive"></i> Mis artículos<span class="n">${cat.owned.size}</span></button></div>`;
    const seriesList = (lock === 'parejas' || v.group === 'parejas') ? [...new Set(cat.items.filter(i => i.kind === 'couple').map(i => i.series).filter(Boolean))] : [];
    const seriesChips = seriesList.length ? `<div class="tn-chips tn-series">${[['','Todas'], ...seriesList.map(x => [x, x])].map(([k, l]) => `<button class="tn-chip${(v.series || '') === k ? ' on' : ''}" data-series="${esc(k)}">${esc(l)}</button>`).join('')}</div>` : '';
    const coupleCta = !lock ? `<button type="button" class="tn-sale tn-couple-cta" data-gotoparejas><i class="fa-solid fa-heart"></i> <b>Rangos de pareja</b> — Waguri y Rintaro, Marin y Gojo, Kaguya y Shirogane y muchas más. Uno paga, se les equipa a los dos. <span>Ver en Parejas →</span></button>` : '';
    const subs = v.group === 'tienda' && !lock ? `<div class="tn-chips">${[['', 'Todo'], ...Object.entries(MARKET_CATS)].map(([k, l]) => `<button class="tn-chip${v.sub === k ? ' on' : ''}" data-sub="${k}">${l}</button>`).join('')}</div>` : '';
    const list = filterItems(cat, v, lock);
    const sale = cat.flashSale && cat.flashSale.active && (!lock || lock === 'tienda') ? `<div class="tn-sale"><i class="fa-solid fa-bolt"></i> <b>FLASH SALE 50%</b> en la Tienda del Clan · termina ${new Date(cat.flashSale.endsAt).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}</div>` : '';
    let heroX = '';
    if (opts && (opts.embed || opts.mini)) {
      const all = cat.items.filter(i => i.group === lock), mineN = all.filter(i => cat.owned.has(i.id)).length;
      const eq = all.find(i => cat.equipped.has(i.id));
      heroX = `<div class="tn-prog"><div><small>${lock === 'aros' ? 'Aro equipado' : lock === 'parejas' ? 'Rango de la pareja' : 'Equipado'}</small><b>${eq ? esc(eq.name) : 'Ninguno'}</b></div><div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${all.length}" aria-valuenow="${mineN}"><i style="width:${all.length ? Math.round(mineN / all.length * 100) : 0}%"></i></div><small>Colección ${mineN}/${all.length}</small></div>`;
    }
    sec.querySelector('.tn-page').style.setProperty('--fan', meta ? meta[0] : '');
    sec.querySelector('.tn-page').innerHTML = `
      <section class="tn-hero${meta && opts && (opts.embed || opts.mini) ? ' fan' : ''}"><div class="tn-hero-main"><h2><i class="fa-solid ${title[0]}"></i> ${title[1]}</h2><p>${title[2]}</p>${heroX}</div>
        <div class="tn-wallet"><div><small>Saldo</small><b>${fmt(bal())} PPC</b></div><div class="pusd"><small>P-USD</small><b>$${fmt(pusd())}</b></div><div><small>Tus artículos</small><b style="color:#fff">${cat.owned.size}</b></div></div></section>
      ${sale}${coupleCta || ''}
      <div class="tn-tools"${opts && opts.mini && lock !== 'parejas' ? ' hidden' : ''}><label class="tn-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="Buscar en ${lock ? esc(title[1]) : 'todas las tiendas'}…" value="${esc(v.q)}" data-q aria-label="Buscar"></label>
        <select class="tn-select" data-sort aria-label="Ordenar"><option value="">Destacados</option><option value="asc"${v.sort === 'asc' ? ' selected' : ''}>Precio ↑</option><option value="desc"${v.sort === 'desc' ? ' selected' : ''}>Precio ↓</option><option value="name"${v.sort === 'name' ? ' selected' : ''}>Nombre</option></select>
        <label class="tn-chip${v.afford ? ' on' : ''}" style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" data-afford ${v.afford ? 'checked' : ''} style="display:none">Puedo pagarlo</label></div>
      ${chips}${subs}${seriesChips || ''}
      <div class="tn-grid">${list.length ? list.map(i => cardHTML(i, cat)).join('') : '<div class="tn-empty" style="grid-column:1/-1"><i class="fa-solid fa-ghost"></i> No hay artículos con esos filtros.</div>'}</div>
      ${opts && opts.embed && lock !== 'aros' && lock !== 'parejas' ? fandomAch(lock) : ''}
      ${!lock && v.group === 'mine' ? '<div class="glass-card" style="margin:0;padding:16px 18px"><h4 style="margin:0 0 10px;font-size:13px;color:#fff"><i class="fa-solid fa-receipt"></i> Últimas compras</h4><div class="tn-hist" data-hist>Cargando…</div></div>' : ''}`;
    wire(sec, sectionId, lock);
    if (opts && opts.embed) { const g = document.getElementById(lock + '-games-section'); if (g) g.style.display = cat.items.some(i => i.group === lock && i.kind === 'rank' && cat.owned.has(i.id)) ? 'block' : 'none'; }
    if (!lock && v.group === 'mine') history(sec.querySelector('[data-hist]'));
  }
  async function history(el) {
    if (!el) return;
    try { const r = await apiFetch('GET', '/tienda/inventory'); el.innerHTML = r.history.length ? r.history.map(h => `<div><b>${esc(h.name)}</b><span>${h.price_ppc ? '−' + fmt(h.price_ppc) + ' PPC ' : ''}${h.price_pusd ? '−$' + fmt(h.price_pusd) + ' ' : ''}${h.reward ? '+' + fmt(h.reward) + ' ' : ''}· ${new Date(h.created_at).toLocaleDateString('es')}</span></div>`).join('') : '<span>Aún no has comprado nada.</span>'; }
    catch (e) { el.textContent = 'No se pudo cargar el historial.'; }
  }
  function wire(sec, id, lock) {
    const v = S.view[id]; const re = () => renderShop(id, lock, current && current.sectionId === id ? current.opts : null);
    sec.querySelectorAll('[data-group]').forEach(b => b.onclick = () => { v.group = b.dataset.group; v.sub = ''; re(); });
    sec.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => { v.sub = b.dataset.sub; re(); });
    sec.querySelectorAll('[data-series]').forEach(b => b.onclick = () => { v.series = b.dataset.series; re(); });
    sec.querySelectorAll('[data-gotoparejas]').forEach(b => b.onclick = () => { try { showPage('pareja'); setTimeout(() => { try { switchFloresTab('rangos'); } catch (e) {} }, 250); } catch (e) {} });
    const q = sec.querySelector('[data-q]'); let t; if (q) q.oninput = () => { clearTimeout(t); t = setTimeout(() => { v.q = q.value; re().then(() => { const n = sec.querySelector('[data-q]'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }); }, 220); };
    const so = sec.querySelector('[data-sort]'); if (so) so.onchange = () => { v.sort = so.value; re(); };
    const af = sec.querySelector('[data-afford]'); if (af) af.onchange = () => { v.afford = af.checked; re(); };
    sec.querySelectorAll('[data-req]').forEach(b => b.onclick = () => buy(b.dataset.req));
    sec.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => { if (b.classList.contains('off')) return toast('Saldo insuficiente', '#ff4466'); buy(b.dataset.buy); });
    sec.querySelectorAll('[data-equip]').forEach(b => b.onclick = () => equip(b.dataset.equip, true));
    sec.querySelectorAll('[data-unequip]').forEach(b => b.onclick = () => equip(b.dataset.unequip, false));
    sec.querySelectorAll('[data-preview]').forEach(a => { const go = () => { const it = S.cat.byId[a.dataset.preview]; if (it && !S.cat.owned.has(it.id)) buy(it.id); else if (it) preview(it); }; a.onclick = go; a.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }; });
  }
  function preview(it) {
    const m = modal(`<div class="tn-sheet"><div class="tn-sheet-art tn-art" style="--c:${colorOf(it)};height:170px">${art(it, true)}<button class="tn-x" data-x aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button></div><div class="tn-sheet-in"><div class="sub">${esc(KIND_LABEL[it.kind])} · ${esc(S.cat.groups[it.group] || '')}</div><h3>${esc(it.name)}</h3><div class="sub" style="color:#c7d5ee">${esc(it.desc || '')}</div><div class="tn-price">${priceHTML(it)}</div><button class="tn-btn ghost" data-x>Cerrar</button></div></div>`);
    m.querySelectorAll('[data-x]').forEach(b => b.onclick = closeModal);
  }
  function rerender() { if (current) renderShop(current.sectionId, current.lock, current.opts); }

  for (const [g, C] of Object.entries(FANDOMS)) window['load' + C + 'Page'] = () => renderShop('page-' + g, g, { embed: true });
  window.loadRingsPage = () => renderShop('page-rings', 'aros', { embed: true });
  const _rpr = window.renderProfileRings;
  window.renderProfileRings = function (el) { if (!el || el.id === 'rings-grid') return renderShop('page-rings', 'aros', { embed: true }); return _rpr ? _rpr.apply(this, arguments) : undefined; };
  window.renderMarket = () => renderShop('page-market');
  window.filterMarket = () => renderShop('page-market');
  window.loadRankShop = () => renderShop('page-rangos', 'olimpo');
  window.renderPremiumShop = () => renderShop('page-premiumshop', 'premium');

  /* ───────── Perfiles 2.0 ───────── */
  const apiBase = () => (typeof API_BASE !== 'undefined' ? API_BASE : 'https://papusbank.serveousercontent.com/api');
  const CUSTOM_BANNER = /^\/uploads\/banners\/[A-Za-z0-9._-]+$/;
  const bannerURL = b => {
    if (!b) return '';
    const L = (window.BANNERS || []).find(x => x.id === b) || ((S.cat && S.cat.banners) || []).find(x => x.id === b);
    if (L) return L.file;
    if (CUSTOM_BANNER.test(b)) return apiBase() + b;
    return /^https:\/\/[^\s"'<>()]+$/.test(b) ? b : '';
  };
  const isVideoBanner = p => !!(p && (p.bannerKind === 'video' || /\.(mp4|webm)(?:$|\?)/i.test(p.banner || '')));
  const isCustomBanner = b => CUSTOM_BANNER.test(b || '') || /\.(webp|jpg|jpeg|png|gif|mp4|webm)(?:$|\?)/i.test(String(b || '')) && /^https:\/\//.test(String(b || '')) && String(b).includes('/uploads/banners/');
  function bannerFitStyle(p) {
    const f = (p && p.bannerFit) || null;
    if (!f) return 'center';
    return ((Number(f.x) || 0.5) * 100).toFixed(2) + '% ' + ((Number(f.y) || 0.5) * 100).toFixed(2) + '%';
  }
  function bannerMarkup(p) {
    const bu = bannerURL(p.banner);
    const pos = bannerFitStyle(p);
    const zoom = Math.max(1, Math.min(3, Number((p.bannerFit || {}).zoom) || 1));
    const size = zoom > 1.01 ? (zoom * 100).toFixed(1) + '%' : 'cover';
    if (isVideoBanner(p) && bu) {
      const poster = bannerURL(p.bannerPoster);
      return `<div class="pf-banner pf-banner-media"><video src="${esc(bu)}"${poster ? ` poster="${esc(poster)}"` : ''} autoplay muted loop playsinline preload="metadata" style="object-position:${pos};transform:scale(${zoom})"></video><button type="button" class="pf-banner-sound" data-bsound aria-label="Activar sonido" title="Sonido"><i class="fa-solid fa-volume-xmark"></i></button></div>`;
    }
    const st = bu ? ` style="background-image:url('${esc(bu)}');background-position:${pos};background-size:${size}"` : '';
    return `<div class="pf-banner"${st}></div>`;
  }
  function bindBanners(root) {
    if (!root) return;
    root.querySelectorAll('.pf-banner video').forEach(v => {
      v.muted = true; v.defaultMuted = true; v.playsInline = true; v.loop = true;
      const play = () => v.play().catch(() => {});
      play(); v.addEventListener('canplay', play, { once: true });
    });
    root.querySelectorAll('[data-bsound]').forEach(btn => {
      const v = btn.closest('.pf-banner') && btn.closest('.pf-banner').querySelector('video');
      btn.onclick = ev => {
        ev.preventDefault(); ev.stopPropagation();
        if (!v) return;
        v.muted = !v.muted;
        if (!v.muted) v.play().catch(() => {});
        btn.classList.toggle('on', !v.muted);
        btn.innerHTML = v.muted ? '<i class="fa-solid fa-volume-xmark"></i>' : '<i class="fa-solid fa-volume-high"></i>';
        btn.setAttribute('aria-label', v.muted ? 'Activar sonido' : 'Silenciar');
      };
    });
  }
  async function postBanner(blob, name, extra) {
    const fd = new FormData();
    fd.append('file', blob, name || blob.name || 'banner.webp');
    if (extra && extra.poster) fd.append('poster', extra.poster, extra.posterName || 'poster.jpg');
    if (extra && extra.fit) fd.append('fit', JSON.stringify(extra.fit));
    const headers = {};
    if (window._apiToken) headers.Authorization = 'Bearer ' + window._apiToken;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 90000);
    let res;
    try { res = await fetch(apiBase() + '/perfil/banner', { method: 'POST', headers, body: fd, signal: ctrl.signal }); }
    catch (e) { clearTimeout(t); throw new Error(e.name === 'AbortError' ? 'La subida tardó demasiado' : 'Sin conexión al servidor'); }
    clearTimeout(t);
    const raw = await res.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch (e) { data = { error: raw || ('API error ' + res.status) }; }
    if (!res.ok) throw new Error(data.error || 'API error ' + res.status);
    try { Object.keys(window._apiCache || {}).forEach(k => delete window._apiCache[k]); window._apiInflight = {}; } catch (e) {}
    return data;
  }
  function cropSource(media, view, pan) {
    const vw = view.clientWidth || 1, vh = view.clientHeight || 1;
    const iw = media.naturalWidth || media.videoWidth || 1;
    const ih = media.naturalHeight || media.videoHeight || 1;
    const cover = Math.max(vw / iw, vh / ih);
    const zoom = Math.max(1, Number(pan.zoom) || 1);
    const sw0 = vw / cover, sh0 = vh / cover;
    const sw = sw0 / zoom, sh = sh0 / zoom;
    let sx = (iw - sw) / 2 - (pan.x || 0) / (cover * zoom);
    let sy = (ih - sh) / 2 - (pan.y || 0) / (cover * zoom);
    sx = Math.min(Math.max(0, sx), Math.max(0, iw - sw));
    sy = Math.min(Math.max(0, sy), Math.max(0, ih - sh));
    return { sx, sy, sw, sh, iw, ih };
  }
  function canvasBlob(canvas, type, quality) {
    return new Promise(resolve => canvas.toBlob(resolve, type, quality));
  }
  async function exportWebp(media, view, pan) {
    const src = cropSource(media, view, pan);
    const canvas = document.createElement('canvas');
    canvas.width = 1500; canvas.height = 500;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(media, src.sx, src.sy, src.sw, src.sh, 0, 0, 1500, 500);
    let last = null;
    for (const q of [0.86, 0.76, 0.64, 0.5]) {
      const blob = await canvasBlob(canvas, 'image/webp', q);
      if (!blob) continue;
      last = blob;
      if (blob.size <= 2 * 1024 * 1024) return blob;
    }
    if (last && last.size <= 2 * 1024 * 1024) return last;
    throw new Error('No se pudo comprimir la imagen a 2 MB');
  }
  async function exportPoster(media, view, pan) {
    const src = cropSource(media, view, pan);
    const canvas = document.createElement('canvas');
    canvas.width = 1500; canvas.height = 500;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(media, src.sx, src.sy, src.sw, src.sh, 0, 0, 1500, 500);
    return canvasBlob(canvas, 'image/jpeg', 0.85);
  }
  function attachPanZoom(view, media) {
    const pan = { x: 0, y: 0, zoom: 1, drag: false, lx: 0, ly: 0 };
    const apply = () => {
      const vw = view.clientWidth || 1, vh = view.clientHeight || 1;
      const iw = media.naturalWidth || media.videoWidth || 1;
      const ih = media.naturalHeight || media.videoHeight || 1;
      const cover = Math.max(vw / iw, vh / ih);
      const dw = iw * cover * pan.zoom, dh = ih * cover * pan.zoom;
      const maxX = Math.max(0, (dw - vw) / 2), maxY = Math.max(0, (dh - vh) / 2);
      pan.x = Math.min(maxX, Math.max(-maxX, pan.x));
      pan.y = Math.min(maxY, Math.max(-maxY, pan.y));
      media.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${pan.zoom})`;
    };
    media.style.width = '100%'; media.style.height = '100%'; media.style.objectFit = 'cover'; media.style.transformOrigin = 'center center';
    apply();
    view.onpointerdown = ev => { pan.drag = true; pan.lx = ev.clientX; pan.ly = ev.clientY; try { view.setPointerCapture(ev.pointerId); } catch (e) {} view.style.cursor = 'grabbing'; };
    view.onpointermove = ev => { if (!pan.drag) return; pan.x += ev.clientX - pan.lx; pan.y += ev.clientY - pan.ly; pan.lx = ev.clientX; pan.ly = ev.clientY; apply(); };
    const end = () => { pan.drag = false; view.style.cursor = 'grab'; };
    view.onpointerup = end; view.onpointercancel = end;
    view.onkeydown = ev => {};
    return { pan, apply, setZoom(z) { pan.zoom = Math.min(3, Math.max(1, z)); apply(); }, fit: () => ({ x: 0.5 - (pan.x / ((view.clientWidth || 1) * 2)), y: 0.5 - (pan.y / ((view.clientHeight || 1) * 2)), zoom: pan.zoom }) };
  }
  function openBannerPicker(p, onPicked) {
    const m = stackModal(`<div class="tn-sheet wide bn-sheet" role="dialog" aria-modal="true" aria-label="Subir banner"><div class="tn-sheet-in">
      <h3><i class="fa-solid fa-image"></i> Subir banner</h3>
      <p class="bn-lead">Elige una foto, un gif o un video de hasta 15 segundos con audio. Arrástralo al recuadro o selecciónalo de tu celular o PC.</p>
      <div class="bn-drop" data-drop tabindex="0">
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,.jpg,.jpeg,.png,.webp,.gif,.mp4,.webm" hidden data-file>
        <i class="fa-solid fa-cloud-arrow-up"></i>
        <b>Soltar archivo aquí</b>
        <span>jpg, png, webp o gif · máx. 2 MB &nbsp;·&nbsp; mp4 o webm · máx. 15 s y 8 MB</span>
        <button type="button" class="tn-btn buy" data-pick><i class="fa-solid fa-folder-open"></i> Elegir archivo</button>
      </div>
      <div class="bn-stage" hidden data-stage>
        <div class="bn-view" data-view></div>
        <label class="bn-zoom">Zoom <input type="range" min="1" max="3" step="0.01" value="1" data-zoom></label>
        <div class="bn-hint">Arrastra para acomodar. Las fotos se recortan a 1500×500.</div>
      </div>
      <div class="tn-warn" data-warn></div>
      <div class="tn-actions"><button class="tn-btn ghost" data-x>Cancelar</button><button class="tn-btn ghost" data-clear>Quitar banner</button><button class="tn-btn buy" data-ok disabled><i class="fa-solid fa-check"></i> Usar este banner</button></div>
    </div></div>`);
    const drop = m.querySelector('[data-drop]'), inp = m.querySelector('[data-file]'), stage = m.querySelector('[data-stage]');
    const view = m.querySelector('[data-view]'), zoom = m.querySelector('[data-zoom]'), warn = m.querySelector('[data-warn]');
    const ok = m.querySelector('[data-ok]');
    let media = null, kind = '', panCtl = null, objectUrl = '';
    const setWarn = t => { warn.textContent = t || ''; };
    const cleanup = () => { if (objectUrl) { try { URL.revokeObjectURL(objectUrl); } catch (e) {} objectUrl = ''; } };
    const resetStage = () => { cleanup(); view.innerHTML = ''; media = null; kind = ''; panCtl = null; ok.disabled = true; stage.hidden = true; drop.hidden = false; setWarn(''); };
    function acceptFile(file) {
      if (!file) return;
      const type = (file.type || '').toLowerCase();
      const name = (file.name || '').toLowerCase();
      const isVid = type.startsWith('video/') || /\.(mp4|webm)$/.test(name);
      const isGif = type === 'image/gif' || name.endsWith('.gif');
      const isImg = type.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/.test(name);
      if (!isVid && !isImg) return setWarn('Formato no válido. Usa jpg, png, webp, gif, mp4 o webm.');
      if (isVid && file.size > 8 * 1024 * 1024) return setWarn('El video pesa más de 8 MB.');
      if (!isVid && file.size > 2 * 1024 * 1024) return setWarn(isGif ? 'El gif pesa más de 2 MB.' : 'La imagen pesa más de 2 MB. Prueba con una más liviana.');
      cleanup();
      objectUrl = URL.createObjectURL(file);
      kind = isVid ? 'video' : (isGif ? 'gif' : 'image');
      view.innerHTML = '';
      media = document.createElement(isVid ? 'video' : 'img');
      if (isVid) { media.muted = true; media.loop = true; media.playsInline = true; media.autoplay = true; media.controls = false; media.preload = 'metadata'; }
      media.src = objectUrl;
      media.alt = '';
      view.appendChild(media);
      const ready = () => {
        if (isVid) {
          const d = Number(media.duration);
          if (Number.isFinite(d) && d > 15.5) { resetStage(); return setWarn('El video puede durar máximo 15 segundos.'); }
          media.play().catch(() => {});
        }
        panCtl = attachPanZoom(view, media);
        zoom.value = '1';
        stage.hidden = false; drop.hidden = true; ok.disabled = false; setWarn('');
        media._file = file;
      };
      if (isVid) media.onloadedmetadata = ready;
      else if (media.complete && media.naturalWidth) ready();
      else media.onload = ready;
      media.onerror = () => { resetStage(); setWarn('No se pudo leer el archivo.'); };
    }
    drop.addEventListener('dragover', ev => { ev.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', ev => { ev.preventDefault(); drop.classList.remove('over'); acceptFile(ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]); });
    drop.onclick = ev => { if (ev.target.closest('[data-pick]')) return; inp.click(); };
    m.querySelector('[data-pick]').onclick = ev => { ev.stopPropagation(); inp.click(); };
    inp.onchange = () => acceptFile(inp.files && inp.files[0]);
    zoom.oninput = () => { if (panCtl) panCtl.setZoom(parseFloat(zoom.value) || 1); };
    m.querySelector('[data-x]').onclick = () => { cleanup(); m.remove(); };
    m.querySelector('[data-clear]').onclick = async () => {
      try { await apiFetch('DELETE', '/perfil/banner'); cleanup(); m.remove(); toast('Banner quitado', '#94a3b8'); onPicked({ banner: '', bannerKind: null, bannerPoster: null, bannerFit: null }); }
      catch (e) { setWarn(e.message); }
    };
    ok.onclick = async () => {
      if (!media || !media._file) return;
      ok.disabled = true; setWarn('Subiendo…');
      try {
        const fit = panCtl ? panCtl.fit() : null;
        let res;
        if (kind === 'image') {
          const blob = await exportWebp(media, view, panCtl.pan);
          res = await postBanner(blob, 'banner.webp');
        } else if (kind === 'gif') {
          res = await postBanner(media._file, media._file.name || 'banner.gif', { fit });
        } else {
          const poster = await exportPoster(media, view, panCtl.pan);
          res = await postBanner(media._file, media._file.name || 'banner.mp4', { poster, posterName: 'poster.jpg', fit });
        }
        cleanup(); m.remove(); toast('Banner subido ✓', '#00ffaa');
        onPicked({ banner: res.banner, bannerKind: res.bannerKind, bannerPoster: res.bannerPoster || null, bannerFit: (res.profile && res.profile.bannerFit) || fit || null });
      } catch (e) { setWarn(e.message); ok.disabled = false; }
    };
  }

  const rankInfo = k => { try { return (typeof ALL_MYTH_RANKS !== 'undefined' && ALL_MYTH_RANKS[k]) || (typeof RANKS !== 'undefined' && RANKS[k]) || null; } catch (e) { return null; } };
  const ago = d => { const s = (Date.now() - new Date(d).getTime()) / 1000; if (s < 3600) return Math.max(1, Math.floor(s / 60)) + ' min'; if (s < 86400) return Math.floor(s / 3600) + ' h'; return Math.floor(s / 86400) + ' d'; };
  function profileHTML(p, self) {
    const ri = rankInfo(p.rank); const ac = p.accent || '#22d3ee'; const bu = bannerURL(p.banner);
    const fr = Object.entries(p.fandomRanks || {}).map(([g, k]) => { const it = S.cat && S.cat.byId['rank:' + k]; return it ? `<span class="pf-chip" style="border-color:${colorOf(it)}66"><i class="${esc(it.icon || 'fa-solid fa-star')}" style="color:${colorOf(it)}"></i>${esc(it.name)}</span>` : ''; }).join('');
    const show = (window.PBRankPhotos ? window.PBRankPhotos.fix(p.showcase || []) : (p.showcase || [])).map(it => `<div class="pf-item" style="--c:${colorOf(it)}">${it.img ? `<img src="${esc(it.img)}" alt="">` : `<i class="${esc(it.icon || 'fa-solid fa-gift')}"></i>`}${esc(it.name)}</div>`).join('');
    const ranks = (p.ownedRanks || []).slice(0, 24).map(r => `<span class="pf-chip"><i class="${esc(r.icon || 'fa-solid fa-medal')}" style="color:${colorOf(r)}"></i>${esc(r.name)}</span>`).join('');
    const st = p.stats || {};
    const nickStyle = p.nickColor && /^#[0-9a-f]{3,8}$/i.test(p.nickColor) ? ` style="color:${p.nickColor}"` : '';
    const acts = self ? `<button class="tn-btn buy" data-pf-edit><i class="fa-solid fa-pen"></i> Editar perfil</button><button class="tn-btn ghost" data-pf-shop><i class="fa-solid fa-shop"></i> Tiendas</button>`
      : `<button class="tn-btn buy" data-pf="send"><i class="fa-solid fa-paper-plane"></i> Enviar PPC</button><button class="tn-btn ghost" data-pf="msg"><i class="fa-solid fa-envelope"></i> Mensaje</button><button class="tn-btn ghost" data-pf="karma"><i class="fa-solid fa-heart"></i> +1 Karma</button>${!p.couple && !(currentUser && (currentUser.parejaWith || currentUser.pareja_with)) ? '<button class="tn-btn ghost" data-pf="couple" style="color:#ff9ccc"><i class="fa-solid fa-heart-circle-plus"></i> Pedir pareja</button>' : ''}<button class="tn-btn ghost" data-pf="report" title="Reportar" aria-label="Reportar"><i class="fa-solid fa-flag"></i></button>`;
    return `<div class="pf-card" style="--ac:${ac}">${bannerMarkup(p)}
      <div class="pf-main"><div class="pf-av"><img src="${esc(resolveAvatar(p.avatar))}" alt="Avatar de ${esc(p.nick)}"></div>
        <div class="pf-id"><h2><span${nickStyle}>${esc(p.nick)}</span>${p.activeTitle ? `<span class="pf-title">${esc(p.activeTitle)}</span>` : ''}${p.isAdmin ? '<span class="pf-title" style="background:rgba(217,70,239,.18);color:#f0abfc">Staff</span>' : ''}</h2>
          <div class="pf-chips">${ri ? `<span class="pf-chip"><i class="${esc(ri.icon)}" style="color:${esc(ri.color)}"></i>${esc(ri.label)}</span>` : ''}${p.couple ? `<span class="pf-chip love"><i class="fa-solid fa-heart"></i>Pareja de ${esc(p.couple.partner)}</span>` : ''}${p.coupleRank ? `<span class="pf-chip nob" style="--nb:${esc(p.coupleRank.color || '#f9a8d4')}" title="Rango de pareja · ${esc(p.coupleRank.tierName)}">${p.coupleRank.img ? `<img class="cr-thumb" src="${esc(p.coupleRank.img)}" alt="" loading="lazy" onerror="this.remove()">` : `<i class="${esc(p.coupleRank.icon || 'fa-solid fa-spa')}"></i>`}${esc(p.coupleRank.name)}</span>` : ''}${p.birthday ? `<span class="pf-chip"><i class="fa-solid fa-cake-candles"></i>${esc(p.birthday)}</span>` : ''}<span class="pf-chip"><i class="fa-solid fa-heart" style="color:#34d399"></i>${fmt(p.karma)} karma</span><span class="pf-chip"><i class="fa-solid fa-calendar"></i>Desde ${new Date(p.createdAt || Date.now()).toLocaleDateString('es', { month: 'short', year: 'numeric' })}</span></div></div>
        <div class="pf-acts">${acts}</div></div>
      <div class="pf-bio${p.bio ? '' : ' empty'}">${p.bio ? esc(p.bio) : (self ? 'Aún no tienes biografía. Toca «Editar perfil» para escribir una.' : 'Sin biografía.')}</div>
      ${fr ? `<div class="pf-sec"><h4>Rangos equipados</h4><div class="pf-chips">${fr}</div></div>` : ''}
      ${show ? `<div class="pf-sec"><h4>Vitrina</h4><div class="pf-show">${show}</div></div>` : (self ? '<div class="pf-sec"><h4>Vitrina</h4><div class="pf-bio empty" style="padding:0">Elige hasta 6 artículos para lucir en tu perfil.</div></div>' : '')}
      ${ranks ? `<div class="pf-sec"><h4>Colección de rangos (${(p.ownedRanks || []).length})</h4><div class="pf-chips">${ranks}</div></div>` : ''}
      ${(p.badges || []).length ? `<div class="pf-sec"><h4>Insignias</h4><div class="pf-chips">${p.badges.map(b => `<span class="pf-chip"><i class="fa-solid fa-certificate" style="color:#fbbf24"></i>${esc(b)}</span>`).join('')}</div></div>` : ''}
      <div class="pf-stats"><div class="pf-stat"><small>Saldo</small><b>${st.balance == null ? '<i class="fa-solid fa-eye-slash" title="Oculto"></i>' : fmt(st.balance)}</b></div><div class="pf-stat"><small>Nivel</small><b>${fmt(p.level)}</b></div><div class="pf-stat"><small>Rangos</small><b>${fmt(st.ranks)}</b></div><div class="pf-stat"><small>Artículos</small><b>${fmt(st.items)}</b></div><div class="pf-stat"><small>Logros</small><b>${fmt(st.achievements)}</b></div><div class="pf-stat"><small>Movimientos</small><b>${fmt(st.txCount)}</b></div></div>
    </div>`;
  }
  async function fetchProfile(nick) { try { delete window._apiCache['GET:/perfil/' + encodeURIComponent(nick)]; } catch (e) {} await load().catch(() => {}); return apiFetch('GET', '/perfil/' + encodeURIComponent(nick)); }

  async function comments(nick, host) {
    host.innerHTML = '<div class="pf-cm-form"><input type="text" maxlength="300" placeholder="Escribe un comentario…" aria-label="Comentario"><button class="tn-btn buy"><i class="fa-solid fa-paper-plane"></i></button></div><div data-cl class="pf-bio empty" style="padding:0">Cargando comentarios…</div>';
    const list = host.querySelector('[data-cl]'), inp = host.querySelector('input'), btn = host.querySelector('button');
    const draw = async () => {
      try { delete window._apiCache['GET:/profiles/' + nick + '/comments']; } catch (e) {}
      try { const r = await apiFetch('GET', '/profiles/' + encodeURIComponent(nick) + '/comments'); const a = Array.isArray(r) ? r : [];
        list.className = ''; list.innerHTML = a.length ? a.map(c => `<div class="pf-cm-row"><img src="${esc(resolveAvatar(c.avatar))}" alt=""><div><b>${esc(c.author_nick || c.author || 'Anónimo')}</b><time>${c.created_at ? 'hace ' + ago(c.created_at) : ''}</time><p>${esc(c.comment || c.text || '')}</p></div></div>`).join('') : '<div class="pf-bio empty" style="padding:0">Aún no hay comentarios. Sé el primero.</div>'; }
      catch (e) { list.textContent = 'No se pudieron cargar los comentarios.'; }
    };
    const send = async () => { const t = inp.value.trim(); if (!t) return; btn.disabled = true; try { await apiFetch('POST', '/profiles/' + encodeURIComponent(nick) + '/comments', { comment: t }); inp.value = ''; toast('Comentario publicado ✓', '#00ffaa'); draw(); } catch (e) { toast('Error: ' + e.message, '#ff4466'); } btn.disabled = false; };
    btn.onclick = send; inp.onkeydown = e => { if (e.key === 'Enter') send(); };
    draw();
  }

  async function openPublicProfile(nick) {
    if (!nick) return;
    if (currentUser && nick === currentUser.nick) { closeModal(); return showPage('perfil'); }
    window._viewProfileNick = nick;
    const m = modal(`<div class="tn-sheet wide" role="dialog" aria-modal="true" aria-label="Perfil de ${esc(nick)}" style="position:relative"><button class="tn-x" data-x aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button><div data-body><div class="tn-skel" style="height:320px;border-radius:0"></div></div><div class="pf-sec"><h4>Comentarios</h4></div><div class="pf-cm" data-cm></div></div>`, 'pf-modal');
    m.querySelector('[data-x]').onclick = closeModal;
    try {
      const p = await fetchProfile(nick);
      m.querySelector('[data-body]').innerHTML = profileHTML(p, false);
      bindBanners(m.querySelector('[data-body]'));
      m.querySelectorAll('[data-pf]').forEach(b => b.onclick = () => {
        const a = b.dataset.pf;
        if (a === 'send') { closeModal(); showPage('transfer'); setTimeout(() => { try { selectTransferRecipient(nick, document.querySelector(`.user-select-card[data-nick="${CSS.escape(nick)}"]`)); } catch (e) {} const i = document.getElementById('transfer-to'); if (i) i.value = nick; }, 400); }
        else if (a === 'msg') { closeModal(); showPage('mensajes'); setTimeout(() => { const s = document.getElementById('pm-user-select'); if (s) { s.value = nick; s.dispatchEvent(new Event('change')); } const i = document.getElementById('pm-new-input'); if (i) i.focus(); }, 500); }
        else if (a === 'karma' && typeof giveKarma === 'function') giveKarma(nick);
        else if (a === 'couple' && typeof floresRequestFromProfile === 'function') floresRequestFromProfile(nick);
        else if (a === 'report' && typeof reportUser === 'function') reportUser(nick);
      });
    } catch (e) { m.querySelector('[data-body]').innerHTML = `<div class="tn-empty">No se pudo cargar el perfil: ${esc(e.message)}</div>`; }
    comments(nick, m.querySelector('[data-cm]'));
  }

  async function renderSelf() {
    const sec = document.getElementById('page-perfil'); if (!sec || !currentUser) return;
    let host = document.getElementById('pf-self');
    if (!host) {
      host = document.createElement('div'); host.id = 'pf-self';
      const root = sec.firstElementChild || sec; root.insertBefore(host, root.firstChild);
      const hero = sec.querySelector('.profile-hero'); if (hero) hero.style.display = 'none';
      const tx = document.getElementById('profile-tx-count'); const grid = tx && tx.closest('.glass-card') && tx.closest('.glass-card').parentElement;
      if (grid && grid !== root && grid.querySelector('#profile-balance')) grid.style.display = 'none';
    }
    try { const p = await fetchProfile(currentUser.nick); S.self = p; host.innerHTML = profileHTML(p, true);
      bindBanners(host);
      host.querySelector('[data-pf-edit]').onclick = () => editor(p);
      host.querySelector('[data-pf-shop]').onclick = () => showPage('market');
    } catch (e) { host.innerHTML = `<div class="tn-empty">No se pudo cargar tu perfil 2.0 (${esc(e.message)}).</div>`; }
  }

  function editor(p) {
    const cat = S.cat || { items: [], owned: new Set(), me: { counts: {} } };
    const ownedItems = cat.items.filter(i => cat.owned.has(i.id) || (cat.me.counts || {})[i.id]);
    const sel = new Set(p.showcaseIds || (p.showcase || []).map(x => x.id));
    const banners = window.BANNERS || cat.banners || [];
    const pv = p.privacy || {};
    const m = modal(`<div class="tn-sheet wide" role="dialog" aria-modal="true" aria-label="Editar perfil"><div class="tn-sheet-in">
      <h3><i class="fa-solid fa-pen"></i> Editar perfil</h3>
      <label class="tn-field">Biografía <textarea maxlength="280" data-bio placeholder="Cuéntale al clan quién eres…">${esc(p.bio || '')}</textarea><span data-cnt style="text-align:right;font-size:11px"></span></label>
      <div class="tn-field">Banner
        <div class="bn-tools">
          <button type="button" class="tn-btn buy" data-ban-up><i class="fa-solid fa-upload"></i> Subir banner</button>
          <button type="button" class="tn-btn ghost" data-ban-reset>Quitar / restablecer</button>
        </div>
        <div class="bn-mini" data-ban-mini></div>
        <div class="tn-banners"><button data-ban="" class="${p.banner ? '' : 'on'}" style="background:linear-gradient(135deg,#0b1430,#1a1035)" aria-label="Sin banner"></button>${banners.map(b => `<button data-ban="${esc(b.id)}" class="${p.banner === b.id ? 'on' : ''}" style="background-image:url('${esc(b.file)}')" aria-label="${esc(b.label)}"></button>`).join('')}</div>
        <span class="bn-note">Puedes subir una foto, un gif o un video con audio desde tu celular o PC. Los de la lista siguen disponibles.</span>
      </div>
      <label class="tn-field">Color de acento <input type="color" data-ac value="${esc(p.accent || '#22d3ee')}" style="height:42px;padding:4px"></label>
      <div class="tn-field">Vitrina (hasta 6 de tus artículos)<div class="tn-pick">${ownedItems.length ? ownedItems.map(i => `<label><input type="checkbox" value="${esc(i.id)}" ${sel.has(i.id) ? 'checked' : ''}>${esc(i.name)}</label>`).join('') : '<span>Compra algo en las tiendas para mostrarlo aquí.</span>'}</div></div>
      <div class="tn-field">Privacidad
        <label class="tn-toggle">Ocultar mi saldo a otros <input type="checkbox" data-pv="hideBalance" ${pv.hideBalance ? 'checked' : ''}></label>
        <label class="tn-toggle">Ocultar mi pareja <input type="checkbox" data-pv="hideCouple" ${pv.hideCouple ? 'checked' : ''}></label>
        <label class="tn-toggle">Ocultar mi cumpleaños <input type="checkbox" data-pv="hideBirthday" ${pv.hideBirthday !== false ? 'checked' : ''}></label>
        <span style="font-size:11px">Nunca mostramos tu IP, correo ni datos de verificación.</span></div>
      <div class="tn-warn" data-warn></div>
      <div class="tn-actions"><button class="tn-btn ghost" data-x>Cancelar</button><button class="tn-btn buy" data-save><i class="fa-solid fa-floppy-disk"></i> Guardar</button></div></div></div>`);
    let banner = p.banner || '';
    let bannerMeta = { bannerKind: p.bannerKind || null, bannerPoster: p.bannerPoster || null, bannerFit: p.bannerFit || null };
    const bio = m.querySelector('[data-bio]'), cnt = m.querySelector('[data-cnt]'); const upd = () => { cnt.textContent = bio.value.length + '/280'; }; bio.oninput = upd; upd();
    const mini = m.querySelector('[data-ban-mini]');
    const paintMini = () => {
      if (!mini) return;
      const fake = { banner, bannerKind: bannerMeta.bannerKind, bannerPoster: bannerMeta.bannerPoster, bannerFit: bannerMeta.bannerFit };
      if (isCustomBanner(banner) || isVideoBanner(fake) || CUSTOM_BANNER.test(banner)) {
        mini.innerHTML = bannerMarkup(fake);
        bindBanners(mini);
        mini.hidden = false;
      } else { mini.innerHTML = ''; mini.hidden = true; }
    };
    const selectPreset = (btn) => {
      banner = btn.dataset.ban;
      bannerMeta = { bannerKind: null, bannerPoster: null, bannerFit: null };
      m.querySelectorAll('[data-ban]').forEach(x => x.classList.toggle('on', x === btn));
      paintMini();
    };
    m.querySelectorAll('[data-ban]').forEach(b => b.onclick = () => selectPreset(b));
    const markCustom = () => { m.querySelectorAll('[data-ban]').forEach(x => x.classList.remove('on')); };
    m.querySelector('[data-ban-up]').onclick = () => openBannerPicker({ banner, ...bannerMeta }, picked => {
      banner = picked.banner || '';
      bannerMeta = { bannerKind: picked.bannerKind, bannerPoster: picked.bannerPoster, bannerFit: picked.bannerFit };
      if (banner) markCustom(); else { const none = m.querySelector('[data-ban=""]'); if (none) none.classList.add('on'); }
      paintMini();
    });
    m.querySelector('[data-ban-reset]').onclick = async () => {
      try {
        if (isCustomBanner(banner) || CUSTOM_BANNER.test(banner)) await apiFetch('DELETE', '/perfil/banner');
      } catch (e) { m.querySelector('[data-warn]').textContent = e.message; return; }
      const none = m.querySelector('[data-ban=""]');
      banner = ''; bannerMeta = { bannerKind: null, bannerPoster: null, bannerFit: null };
      m.querySelectorAll('[data-ban]').forEach(x => x.classList.toggle('on', x === none));
      paintMini(); toast('Banner restablecido', '#94a3b8');
    };
    paintMini();
    m.querySelectorAll('.tn-pick input').forEach(c => c.onchange = () => { const on = m.querySelectorAll('.tn-pick input:checked'); if (on.length > 6) { c.checked = false; toast('Máximo 6 artículos en la vitrina', '#fbbf24'); } });
    m.querySelectorAll('[data-x]').forEach(b => b.onclick = closeModal);
    m.querySelector('[data-save]').onclick = async () => {
      const privacy = {}; m.querySelectorAll('[data-pv]').forEach(c => { privacy[c.dataset.pv] = c.checked; });
      const body = { bio: bio.value, banner, accent: m.querySelector('[data-ac]').value, showcase: [...m.querySelectorAll('.tn-pick input:checked')].map(c => c.value), privacy };
      try { await apiFetch('PUT', '/perfil/me', body); closeModal(); toast('Perfil actualizado ✓', '#00ffaa'); renderSelf(); }
      catch (e) { m.querySelector('[data-warn]').textContent = e.message; }
    };
  }

  async function loadPerfiles() {
    const box = document.getElementById('perfiles-list'); if (!box) return;
    box.innerHTML = '<div class="pf-list">' + '<div class="tn-skel" style="height:72px"></div>'.repeat(6) + '</div>';
    try {
      const snap = await getCachedUsers(); const list = [];
      snap.forEach(d => { const u = d.data(); if (u && d.id !== (currentUser && currentUser.nick)) list.push({ nick: d.id, u }); });
      list.sort((a, b) => a.nick.localeCompare(b.nick));
      box.innerHTML = list.length ? '<div class="pf-list">' + list.map(({ nick, u }) => { const ri = rankInfo(u.rank) || {}; return `<div class="pf-li" data-nick="${esc(nick.toLowerCase())}" role="button" tabindex="0" data-open="${esc(nick)}"><img src="${esc(resolveAvatar(u.avatar))}" alt="" loading="lazy"><div style="min-width:0;flex:1"><b>${esc(nick)}</b><small><i class="${esc(ri.icon || 'fa-solid fa-user')}" style="color:${esc(ri.color || '#94a3b8')}"></i> ${esc(ri.label || 'Usuario')} · <i class="fa-solid fa-heart" style="color:#34d399"></i> ${fmt(u.karma)}${u.pareja_with || u.parejaWith ? ' · <i class="fa-solid fa-heart" style="color:#ff5fa8"></i>' : ''}</small></div><i class="fa-solid fa-angle-right" style="color:var(--text-muted)"></i></div>`; }).join('') + '</div>' : '<div class="tn-empty">No hay otros perfiles registrados.</div>';
      box.querySelectorAll('[data-open]').forEach(el => { el.onclick = () => openPublicProfile(el.dataset.open); el.onkeydown = e => { if (e.key === 'Enter') openPublicProfile(el.dataset.open); }; });
    } catch (e) { box.innerHTML = '<div class="tn-empty">Error: ' + esc(e.message) + '</div>'; }
  }

  window.viewUserProfile = openPublicProfile;
  window.openPublicProfile = openPublicProfile;
  window.loadPerfiles = loadPerfiles;
  window.filterPerfiles = function () { const q = ((document.getElementById('perfiles-search-input') || {}).value || '').trim().toLowerCase(); document.querySelectorAll('#perfiles-list .pf-li').forEach(c => { c.style.display = !q || c.dataset.nick.includes(q) ? '' : 'none'; }); };
  if (typeof window.loadProfile === 'function') { const orig = window.loadProfile; window.loadProfile = async function () { const r = await orig.apply(this, arguments); renderSelf(); return r; }; }

  async function paintCouple() {
    const me = document.getElementById('flores-cr-me'), pa = document.getElementById('flores-cr-partner'); if (!me && !pa) return;
    let cat; try { cat = await load(true); } catch (e) { return; }
    const c = cat.me && cat.me.couple; const it = c && cat.items.find(i => i.kind === 'couple' && cat.equipped.has(i.id));
    const host = document.getElementById('flores-cr-tier');
    if (!it || !c.mySide) { if (me) me.innerHTML = ''; if (pa) pa.innerHTML = ''; { const ph0 = document.getElementById('flores-cr-photo'); if (ph0) ph0.innerHTML = ''; } if (host) host.innerHTML = `<button class="cp-nob-cta" onclick="switchFloresTab('rangos')"><i class="fa-solid fa-spa"></i> Consigan su rango de pareja</button>`; return; }
    const mine = c.mySide === 'ella' ? it.ella : it.el, theirs = c.mySide === 'ella' ? it.el : it.ella;
    if (me) me.innerHTML = `<i class="${esc(it.icon)}"></i> ${esc(mine)}`; if (pa) pa.innerHTML = `<i class="${esc(it.icon)}"></i> ${esc(theirs)}`;
    if (host) host.innerHTML = `<span class="cp-nob" style="--nb:${colorOf(it)}"><i class="${esc(it.icon)}"></i> ${esc(it.name)}</span>`;
    const ph = document.getElementById('flores-cr-photo');
    if (ph) ph.innerHTML = it.img ? `<figure class="cp-duo" style="--nb:${colorOf(it)}"><img src="${esc(it.img)}" alt="${esc(it.name)}" loading="lazy" onerror="this.closest('figure').remove()"><figcaption><b>${esc(it.name)}</b><small>${esc(it.series || '')}</small></figcaption></figure>` : '';
  }
  window.Tienda = { load, buy, equip, renderShop, openPublicProfile, renderSelf, paintCouple, _state: S };
})();
