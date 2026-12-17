/* PapuBank · Celebración Santa Fe campeón — intro animada + anuncio + intro al canjear SANTAFECAMPEON.
 * León: dibujo original. Escudo: recreación en SVG del logo de Santa Fe enviado por el dueño.
 * (antes: en SVG (assets/santafe/), inspirados en los colores rojo y blanco. No son el escudo oficial. */
(function () {
  'use strict';
  if (window.PapuSantaFe) return;
  var CODE = 'SANTAFECAMPEON';
  var ASSET = 'assets/santafe/';
  var DAY_KEY = 'pb_santafe_intro_day';
  var BANNER_KEY = 'pb_santafe_banner_closed';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var playing = false;

  function today() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } }

  var STAR = '<svg class="sf-star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.6l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.7l-6.4 3.5 1.4-7.1-5.3-5 7.2-.9z" fill="#ffd23f" stroke="#fff4c2" stroke-width="1.1" stroke-linejoin="round"/></svg>';

  function build() {
    var el = document.createElement('div');
    el.id = 'sf-intro';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Santa Fe campeón: tenemos 11 estrellas ya');
    var stars = '';
    for (var i = 0; i < 11; i++) stars += STAR;
    el.innerHTML =
      '<div class="sf-stripes"></div><div class="sf-rays"></div>' +
      '<div class="sf-stage">' +
        '<div class="sf-lion-wrap"><img src="' + ASSET + 'leon-santafe.svg" alt="León de Santa Fe rugiendo"><span class="sf-wave"></span><span class="sf-wave"></span><span class="sf-wave"></span><div class="sf-roar-txt">¡ROOOAR!</div></div>' +
        '<div class="sf-emblem"><div class="sf-stars">' + stars + '</div>' +
        '<img class="sf-crest" src="' + ASSET + 'escudo-santafe.svg" alt="Escudo de Santa Fe"></div>' +
        '<h1 class="sf-title">TENEMOS<br>11 ESTRELLAS YA</h1>' +
        '<p class="sf-sub">¡Santa Fe <b>campeón</b>! 🏆</p>' +
        '<div class="sf-code"><span class="sf-code-l1">Código: <span>' + CODE + '</span></span><span class="sf-code-sep"> · </span><span class="sf-code-l2">+100.000 PPC</span></div>' +
      '</div>' +
      '<canvas class="sf-canvas"></canvas><div class="sf-flash"></div>' +
      '<button type="button" class="sf-skip">Saltar ⏭</button>';
    // colocar estrellas en arco sobre el escudo
    var nodes = el.querySelectorAll('.sf-star');
    for (var j = 0; j < nodes.length; j++) {
      var t = (j - 5) / 5; // -1..1
      nodes[j].style.left = (50 + t * 44) + '%';
      nodes[j].style.top = (78 - (1 - t * t) * 52) + '%';
    }
    return el;
  }

  // confeti ligero propio (rojo, blanco, dorado)
  function confetti(canvas, duration) {
    if (reduce) return function () {};
    var ctx = canvas.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    function size() { canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr; }
    size();
    var colors = ['#e8142f', '#ffffff', '#ffd23f', '#ff5a6a', '#f5c542'];
    var parts = [];
    function burst(x, y, n, power) {
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2, s = (0.3 + Math.random()) * power;
        parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - power * 0.4, w: 5 + Math.random() * 6, h: 3 + Math.random() * 5,
          r: Math.random() * 6, vr: (Math.random() - .5) * .3, c: colors[i % colors.length], life: 1 });
      }
    }
    var W = function () { return canvas.width; }, H = function () { return canvas.height; };
    var start = performance.now(), lastBurst = -1e9, raf = 0, stopped = false;
    function frame(now) {
      if (stopped) return;
      var t = now - start;
      ctx.clearRect(0, 0, W(), H());
      if (t < duration && now - lastBurst > 650) {
        lastBurst = now;
        burst(W() * (0.15 + Math.random() * 0.2), H() * 0.75, 45, 11 * dpr);
        burst(W() * (0.65 + Math.random() * 0.2), H() * 0.75, 45, 11 * dpr);
      }
      if (t < duration && Math.random() < 0.6) parts.push({ x: Math.random() * W(), y: -10, vx: (Math.random() - .5) * 2 * dpr, vy: (1.5 + Math.random() * 2) * dpr, w: 5 + Math.random() * 5, h: 3 + Math.random() * 4, r: Math.random() * 6, vr: (Math.random() - .5) * .3, c: colors[(Math.random() * colors.length) | 0], life: 1, fall: true });
      for (var i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        p.vy += 0.16 * dpr; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        if (p.y > H() + 20) { parts.splice(i, 1); continue; }
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c;
        ctx.fillRect(-p.w * dpr / 2, -p.h * dpr / 2, p.w * dpr, p.h * dpr * (0.4 + Math.abs(Math.sin(p.r * 2)))); ctx.restore();
      }
      if (t < duration + 4000 || parts.length) raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return function () { stopped = true; cancelAnimationFrame(raf); };
  }

  function play(reason) {
    if (playing) return;
    playing = true;
    var el = build();
    document.body.appendChild(el);
    var timers = [];
    var at = function (ms, fn) { timers.push(setTimeout(fn, reduce ? Math.min(ms, 50) : ms)); };
    var stopConfetti = function () {};
    var closed = false;
    function close() {
      if (closed) return; closed = true;
      timers.forEach(clearTimeout);
      el.classList.add('sf-out');
      setTimeout(function () { stopConfetti(); el.remove(); playing = false; }, 480);
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    el.querySelector('.sf-skip').addEventListener('click', close);
    requestAnimationFrame(function () { el.classList.add('sf-on'); });

    if (reduce) {
      el.classList.add('sf-lion', 'sf-s-crest', 'sf-s-title');
      at(6000, close);
      return;
    }
    at(150, function () { el.classList.add('sf-lion'); });
    at(1000, function () { el.classList.add('sf-roar', 'sf-shake'); el.querySelector('.sf-flash').classList.add('sf-go'); });
    at(2300, function () { el.classList.add('sf-s-crest'); });
    var stars = el.querySelectorAll('.sf-star');
    for (var i = 0; i < 11; i++) (function (k) {
      at(3200 + k * 230, function () { stars[k].classList.add('sf-pop'); });
    })(i);
    at(3200 + 11 * 230 + 150, function () {
      el.classList.add('sf-s-title');
      el.querySelector('.sf-flash').classList.remove('sf-go'); void el.offsetWidth; el.querySelector('.sf-flash').classList.add('sf-go');
      stopConfetti = confetti(el.querySelector('.sf-canvas'), 5000);
      if (typeof window.confetti === 'function') { try { window.confetti({ particleCount: 120, spread: 100, origin: { y: 0.6 }, colors: ['#e8142f', '#ffffff', '#ffd23f'] }); } catch (e) {} }
    });
    at(3200 + 11 * 230 + 150 + 6500, close);
  }

  function playOnEntry() {
    if (ss('pb_santafe_seen') === '1' || ls(DAY_KEY) === today()) return;
    ss('pb_santafe_seen', '1'); ls(DAY_KEY, today());
    setTimeout(function () { play('entry'); }, 350);
  }

  function bannerHTML(extra) {
    return '<div class="sf-banner ' + (extra || '') + '" role="status">' +
      '<img class="sf-banner-lion" src="' + ASSET + 'leon-santafe.svg" alt="León de Santa Fe"><img class="sf-banner-shield" src="' + ASSET + 'escudo-santafe.svg" alt="Escudo de Santa Fe">' +
      '<div class="sf-banner-txt"><div class="sf-banner-stars">★ ★ ★ ★ ★ ★ ★ ★ ★ ★ ★</div>' +
      '<div class="sf-banner-title">¡SANTA FE CAMPEÓN! 🏆</div>' +
      '<div class="sf-banner-sub">Tenemos 11 estrellas ya · Canjea <b>' + CODE + '</b> y gana 100.000 PPC</div></div>' +
      '<button type="button" class="sf-banner-btn" data-sf="replay">Ver intro</button>' +
      '<button type="button" class="sf-banner-x" data-sf="close" aria-label="Cerrar anuncio">×</button></div>';
  }
  function banners() {
    var closed = ss(BANNER_KEY) === '1';
    var dash = document.querySelector('#page-dashboard .page-inner');
    if (dash && !dash.querySelector('.sf-banner') && !closed) {
      var tmp = document.createElement('div'); tmp.innerHTML = bannerHTML('');
      var anchor = document.getElementById('dash-birthday-banner');
      var b = tmp.firstChild;
      if (anchor && anchor.parentNode === dash) dash.insertBefore(b, anchor); else dash.insertBefore(b, dash.firstChild);
    }
    var auth = document.getElementById('auth-overlay');
    if (auth && !document.querySelector('.sf-auth-banner') && !closed) {
      var t2 = document.createElement('div'); t2.innerHTML = bannerHTML('sf-auth-banner');
      document.body.appendChild(t2.firstChild);
    }
    syncAuthBanner();
  }
  function syncAuthBanner() {
    var ab = document.querySelector('.sf-auth-banner'); if (!ab) return;
    var auth = document.getElementById('auth-overlay');
    var vis = auth && getComputedStyle(auth).display !== 'none';
    ab.style.display = vis ? '' : 'none';
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-sf]'); if (!t) return;
    if (t.getAttribute('data-sf') === 'replay') play('replay');
    if (t.getAttribute('data-sf') === 'close') { ss(BANNER_KEY, '1'); document.querySelectorAll('.sf-banner').forEach(function (b) { b.remove(); }); }
  });

  // Canje: se envuelve redeemCouponUI sin tocar social.js. Éxito = el input se limpia y aparece el toast de cupón canjeado.
  function hookRedeem() {
    var orig = window.redeemCouponUI;
    if (typeof orig !== 'function' || orig.__sf) return typeof orig === 'function';
    var wrapped = async function () {
      var input = document.getElementById('coupon-code-input');
      var code = ((input && input.value) || '').trim().toUpperCase();
      var r = await orig.apply(this, arguments);
      try {
        if (code === CODE && input && input.value.trim() === '') {
          var toasts = Array.prototype.map.call(document.querySelectorAll('#toast-container .toast'), function (t) { return t.textContent || ''; }).join(' ');
          if (/canjeado/i.test(toasts) || !toasts) setTimeout(function () { play('claim'); }, 250);
        }
      } catch (e) {}
      return r;
    };
    wrapped.__sf = true;
    window.redeemCouponUI = wrapped;
    return true;
  }

  function init() {
    banners();
    playOnEntry();
    var tries = 0;
    (function wait() { if (hookRedeem() || tries++ > 40) return; setTimeout(wait, 250); })();
    var auth = document.getElementById('auth-overlay');
    if (auth && window.MutationObserver) new MutationObserver(syncAuthBanner).observe(auth, { attributes: true, attributeFilter: ['style', 'class'] });
    setInterval(syncAuthBanner, 1500);
  }
  window.PapuSantaFe = { play: play, code: CODE };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* ───────── Tema "Estilo Santa Fe" ───────── */
(function () {
  'use strict';
  var CODE = 'SANTAFECAMPEON';
  var UNLOCK = 'pb_santafe_theme_unlocked';
  var PREF = 'pb_santafe_theme_on';
  function g(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function s(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function unlocked() { return g(UNLOCK) === '1'; }
  function isOn() { return unlocked() && g(PREF) === '1'; }
  function apply() {
    var on = isOn();
    document.body.classList.toggle('theme-santafe', on);
    document.documentElement.classList.toggle('theme-santafe', on);
    document.querySelectorAll('.sf-theme-toggle').forEach(function (b) {
      b.style.display = unlocked() ? '' : 'none';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      var html = on ? '<i class="fa-solid fa-shield-halved"></i> Tema Santa Fe: ON' : '<i class="fa-solid fa-shield-halved"></i> Tema Santa Fe: OFF';
      if (b.innerHTML !== html) b.innerHTML = html;
    });
    cardShield();
  }
  function cardShield() {
    var c = document.querySelector('.bank-card'); if (!c) return;
    var has = c.querySelector('.sf-card-shield');
    if (isOn() && !has) { var d = document.createElement('div'); d.className = 'sf-card-shield'; d.setAttribute('aria-hidden', 'true'); c.appendChild(d); }
    if (!isOn() && has) has.remove();
  }
  function unlock(turnOn) {
    s(UNLOCK, '1');
    if (turnOn || g(PREF) === null) s(PREF, '1');
    apply(); cardShield();
  }
  function toggle() { if (!unlocked()) return; s(PREF, isOn() ? '0' : '1'); apply(); }

  function addToggles() {
    document.querySelectorAll('.sf-banner').forEach(function (b) {
      if (b.querySelector('.sf-theme-toggle')) return;
      var btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'sf-theme-toggle'; btn.setAttribute('data-sf', 'theme');
      var x = b.querySelector('.sf-banner-btn');
      if (x) b.insertBefore(btn, x); else b.appendChild(btn);
    });
    apply();
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-sf="theme"]'); if (!t) return;
    e.preventDefault(); toggle();
  }, true);

  // detectar canjes anteriores: [COUPON_CLAIM] de SANTAFECAMPEON con el nick del usuario
  var checkedFor = null;
  async function detectPastClaim() {
    try {
      if (typeof currentUser === 'undefined' || !currentUser || !currentUser.nick) return;
      if (checkedFor === currentUser.nick) return;
      checkedFor = currentUser.nick;
      if (unlocked() || typeof window._fbGetDocs !== 'function') return;
      var snap = await window._fbGetDocs(window._fbCollection(window._db, 'messages'));
      var found = false;
      snap.forEach(function (d) {
        var m = d.data() || {}; var t = String(m.msg || m.text || '');
        if (t.indexOf('[COUPON_CLAIM] ') === 0) {
          try { var o = JSON.parse(t.slice(15)); if (o && String(o.code).toUpperCase() === CODE && String(o.nick).toLowerCase() === String(currentUser.nick).toLowerCase()) found = true; } catch (e) {}
        }
      });
      if (found) unlock(false);
    } catch (e) {}
  }

  // envolver el redeem (ya envuelto por la intro) para desbloquear y encender el tema tras un canje exitoso
  function hook() {
    var orig = window.redeemCouponUI;
    if (typeof orig !== 'function') return false;
    if (orig.__sfTheme) return true;
    if (!orig.__sf) return false; // esperar al envoltorio de la intro
    var w = async function () {
      var input = document.getElementById('coupon-code-input');
      var code = ((input && input.value) || '').trim().toUpperCase();
      var r = await orig.apply(this, arguments);
      try {
        if (code === CODE && input && input.value.trim() === '') {
          var toasts = Array.prototype.map.call(document.querySelectorAll('#toast-container .toast'), function (t) { return t.textContent || ''; }).join(' ');
          if (/canjeado/i.test(toasts) || !toasts) { unlock(true); setTimeout(addToggles, 300); }
        }
      } catch (e) {}
      return r;
    };
    w.__sfTheme = true; w.__sf = true;
    window.redeemCouponUI = w;
    return true;
  }

  function start() {
    apply();
    addToggles();
    var n = 0; (function wait() { if (hook() || n++ > 60) return; setTimeout(wait, 250); })();
    setTimeout(detectPastClaim, 2500);
    setInterval(function () { detectPastClaim(); addToggles(); }, 4000);
    // observar banners nuevos
  }
  window.PapuSantaFeTheme = { toggle: toggle, unlock: unlock, isOn: isOn, apply: apply };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
