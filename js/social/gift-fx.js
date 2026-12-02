/* ═══════════════════════════════════════════════════════════
   PapusBank · Animaciones de regalos de pareja (js/social/gift-fx.js)
   PapuGiftFX.play(giftId, { from, to, mode: 'sent'|'received', note })
   - Un efecto distinto por regalo (pétalos, corazones, destellos, oro, fuegos).
   - Usa canvas-confetti (ISC, vendorizado en js/vendor) e iconos Twemoji
     (CC-BY 4.0, assets/gifts). Sonido sintetizado con WebAudio (sin archivos).
   - Respeta prefers-reduced-motion: tarjeta estática sin partículas.
   ═══════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    var THEMES = {
        flores_flowers:    { img: 'flowers',    emoji: ['🌸', '🌷', '🌹', '💮'], c1: '#ff69b4', c2: '#ffc2e2', bg: 'radial-gradient(circle at 50% 40%, rgba(255,105,180,.45), rgba(40,6,28,.92) 70%)', fx: 'petals',  enter: 'gfx-bloom',  notes: [659, 784, 988] },
        flores_chocolates: { img: 'chocolates', emoji: ['🍫', '💝', '❤️'],       c1: '#c2410c', c2: '#fdba74', bg: 'radial-gradient(circle at 50% 40%, rgba(194,65,12,.45), rgba(30,10,4,.92) 70%)',  fx: 'hearts',  enter: 'gfx-pop',    notes: [523, 659, 784] },
        flores_peluche:    { img: 'peluche',    emoji: ['💕', '🧸', '💗'],       c1: '#a78bfa', c2: '#f5d0fe', bg: 'radial-gradient(circle at 50% 40%, rgba(167,139,250,.45), rgba(20,10,40,.92) 70%)', fx: 'bounce', enter: 'gfx-drop',   notes: [587, 740, 880] },
        flores_ring:       { img: 'ring',       emoji: ['✨', '💎', '💖'],       c1: '#fbbf24', c2: '#fff7d6', bg: 'radial-gradient(circle at 50% 40%, rgba(251,191,36,.42), rgba(26,18,4,.93) 70%)',  fx: 'sparkle', enter: 'gfx-spin',   notes: [784, 988, 1175, 1568] },
        flores_crown:      { img: 'crown',      emoji: ['👑', '✨', '💛'],       c1: '#f59e0b', c2: '#fde68a', bg: 'radial-gradient(circle at 50% 35%, rgba(245,158,11,.5), rgba(26,14,2,.94) 70%)',   fx: 'royal',   enter: 'gfx-descend', notes: [523, 659, 784, 1047] },
        flores_letter:     { img: 'letter',     emoji: ['💌', '💗', '💕'],       c1: '#fb7185', c2: '#fecdd3', bg: 'radial-gradient(circle at 50% 40%, rgba(251,113,133,.42), rgba(30,6,14,.92) 70%)', fx: 'hearts',  enter: 'gfx-fly',    notes: [698, 880] },
        flores_island:     { img: 'island',     emoji: ['🌴', '🌺', '🐚', '🍹'], c1: '#00d4ff', c2: '#fb923c', bg: 'linear-gradient(180deg, #ff9a5a 0%, #ff5e87 38%, #4c1d95 72%, #031426 100%)',       fx: 'island',  enter: 'gfx-rise',   notes: [440, 554, 659, 880, 1109] }
    };
    var DEFAULT = { img: 'heart', emoji: ['💖', '💕'], c1: '#ff69b4', c2: '#ffd1e8', bg: 'radial-gradient(circle at 50% 40%, rgba(255,105,180,.4), rgba(20,4,16,.92) 70%)', fx: 'hearts', enter: 'gfx-pop', notes: [659, 880] };

    var reduce = function () { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); };
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var shapeCache = {};
    function emojiShapes(list) {
        if (!window.confetti || !confetti.shapeFromText) return null;
        return list.map(function (e) { return shapeCache[e] || (shapeCache[e] = confetti.shapeFromText({ text: e, scalar: 2.2 })); });
    }

    // ── Sonido: pequeño arpegio tipo campanita (WebAudio, sin descargas)
    var actx = null;
    function chime(notes) {
        if (localStorage.getItem('gfx_sound') === 'off') return;
        try {
            actx = actx || new (window.AudioContext || window.webkitAudioContext)();
            if (actx.state === 'suspended') actx.resume();
            var t0 = actx.currentTime + 0.02;
            notes.forEach(function (f, i) {
                var o = actx.createOscillator(), g = actx.createGain();
                o.type = 'sine'; o.frequency.value = f;
                g.gain.setValueAtTime(0.0001, t0 + i * 0.11);
                g.gain.exponentialRampToValueAtTime(0.12, t0 + i * 0.11 + 0.02);
                g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.11 + 0.9);
                o.connect(g); g.connect(actx.destination);
                o.start(t0 + i * 0.11); o.stop(t0 + i * 0.11 + 1);
            });
        } catch (e) {}
    }

    // ── Corazones/emoji flotando (DOM, sin canvas)
    function floaters(layer, list, n, dur) {
        for (var i = 0; i < n; i++) {
            var s = document.createElement('span');
            s.className = 'gfx-float';
            s.textContent = list[i % list.length];
            s.style.left = (5 + Math.random() * 90) + '%';
            s.style.fontSize = (16 + Math.random() * 22) + 'px';
            s.style.animationDuration = (dur * (0.7 + Math.random() * 0.6)) + 'ms';
            s.style.animationDelay = (Math.random() * 900) + 'ms';
            s.style.setProperty('--dx', ((Math.random() - 0.5) * 120) + 'px');
            layer.appendChild(s);
        }
    }

    function runFx(kind, shoot, th, layer, timers) {
        var shapes = emojiShapes(th.emoji);
        var later = function (ms, fn) { timers.push(setTimeout(fn, ms)); };
        var colors = [th.c1, th.c2, '#ffffff'];
        switch (kind) {
            case 'petals':
                for (var i = 0; i < 9; i++) later(i * 230, function () {
                    shoot({ particleCount: 7, angle: 270, spread: 160, startVelocity: 6, gravity: 0.35, drift: (Math.random() - 0.5) * 1.6, ticks: 420, origin: { x: Math.random(), y: -0.08 }, shapes: shapes || ['circle'], scalar: 2.1, flat: false });
                });
                later(250, function () { shoot({ particleCount: 60, spread: 90, startVelocity: 34, origin: { y: 0.55 }, colors: colors, scalar: 0.9 }); });
                floaters(layer, ['💗', '🌸'], 10, 4200);
                break;
            case 'hearts':
                later(200, function () { shoot({ particleCount: 40, spread: 360, startVelocity: 26, gravity: 0.6, ticks: 220, origin: { y: 0.5 }, shapes: shapes || ['circle'], scalar: 2 }); });
                later(650, function () { shoot({ particleCount: 70, spread: 120, startVelocity: 40, origin: { y: 0.62 }, colors: colors }); });
                floaters(layer, ['❤️', '💝', '💕'], 16, 3600);
                break;
            case 'bounce':
                later(620, function () { shoot({ particleCount: 90, spread: 100, startVelocity: 38, origin: { y: 0.62 }, colors: ['#c4b5fd', '#f9a8d4', '#fde68a', '#a5f3fc'] }); });
                later(1150, function () { shoot({ particleCount: 24, spread: 360, startVelocity: 18, gravity: 0.4, origin: { y: 0.45 }, shapes: shapes || ['circle'], scalar: 2 }); });
                floaters(layer, ['💕', '💗', '🫶'], 14, 3800);
                break;
            case 'sparkle':
                [0, 380, 760].forEach(function (d, k) { later(300 + d, function () {
                    shoot({ particleCount: 50 - k * 8, spread: 360, startVelocity: 22 + k * 6, gravity: 0.25, decay: 0.92, ticks: 160, origin: { y: 0.45 }, shapes: ['star'], colors: ['#fff7d6', '#fde047', '#fbbf24', '#ffffff'], scalar: 1.2 });
                }); });
                later(1300, function () { shoot({ particleCount: 18, spread: 360, startVelocity: 14, gravity: 0.2, origin: { y: 0.45 }, shapes: shapes || ['star'], scalar: 1.8 }); });
                break;
            case 'royal':
                var end = Date.now() + 1900;
                (function frame() {
                    shoot({ particleCount: 4, angle: 60, spread: 55, origin: { x: 0, y: 0.75 }, colors: ['#fbbf24', '#fde68a', '#ffffff', '#f59e0b'] });
                    shoot({ particleCount: 4, angle: 120, spread: 55, origin: { x: 1, y: 0.75 }, colors: ['#fbbf24', '#fde68a', '#ffffff', '#f59e0b'] });
                    if (Date.now() < end) timers.push(setTimeout(frame, 40));
                })();
                later(900, function () { shoot({ particleCount: 30, spread: 360, startVelocity: 20, origin: { y: 0.4 }, shapes: ['star'], colors: ['#fde68a', '#fff'], scalar: 1.3 }); });
                break;
            case 'island':
                [500, 1100, 1700, 2300].forEach(function (d) { later(d, function () {
                    var x = 0.2 + Math.random() * 0.6, y = 0.18 + Math.random() * 0.2;
                    shoot({ particleCount: 70, spread: 360, startVelocity: 26, gravity: 0.7, decay: 0.91, ticks: 120, origin: { x: x, y: y }, colors: ['#fde047', '#fb923c', '#f472b6', '#67e8f9', '#ffffff'], scalar: 0.8 });
                }); });
                later(900, function () { shoot({ particleCount: 16, spread: 140, startVelocity: 30, origin: { y: 0.7 }, shapes: shapes || ['circle'], scalar: 2.2 }); });
                break;
        }
    }

    var current = null;
    function close() {
        if (!current) return;
        var c = current; current = null;
        c.timers.forEach(clearTimeout);
        c.el.classList.add('is-leaving');
        setTimeout(function () { try { c.conf && c.conf.reset(); } catch (e) {} c.el.remove(); c.resolve(); }, 380);
        document.removeEventListener('keydown', c.onKey);
    }

    function play(giftId, opts) {
        opts = opts || {};
        if (current) close();
        var th = THEMES[giftId] || DEFAULT;
        var found = (typeof FLORES_GIFTS !== 'undefined' && FLORES_GIFTS.find(function (g) { return g.id === giftId; })) || null;
        var gift = { name: opts.name || (found && found.name) || 'Regalo' };
        var rm = reduce() || opts.reduced;
        var received = opts.mode === 'received';
        var el = document.createElement('div');
        el.className = 'gfx-overlay gfx-' + th.fx + (rm ? ' is-reduced' : '');
        el.setAttribute('role', 'dialog'); el.setAttribute('aria-live', 'polite');
        el.setAttribute('aria-label', received ? (opts.from + ' te envió ' + gift.name) : ('Enviaste ' + gift.name));
        el.style.setProperty('--gfx-c1', th.c1); el.style.setProperty('--gfx-c2', th.c2); el.style.setProperty('--gfx-bg', th.bg);
        el.innerHTML =
            '<div class="gfx-bg"></div>' +
            (th.fx === 'island' ? '<div class="gfx-sun"></div><div class="gfx-wave w1"></div><div class="gfx-wave w2"></div>' : '') +
            '<div class="gfx-rays"></div><canvas class="gfx-canvas"></canvas><div class="gfx-floaters"></div>' +
            '<div class="gfx-stage">' +
                '<div class="gfx-halo"></div>' +
                '<img class="gfx-gift ' + th.enter + '" src="assets/gifts/' + th.img + '.svg" alt="" draggable="false">' +
                '<div class="gfx-kicker">' + esc(opts.kicker || (received ? '🎁 Regalo recibido' : (found ? '💌 Regalo enviado' : '💌 Enviado'))) + '</div>' +
                '<h2 class="gfx-title">' + esc(gift.name) + '</h2>' +
                '<p class="gfx-sub">' + (received ? '<b>' + esc(opts.from) + '</b> te lo envió con amor' : 'Para <b>' + esc(opts.to) + '</b>, con todo tu amor') + '</p>' +
                (opts.note ? '<p class="gfx-note">“' + esc(opts.note) + '”</p>' : '') +
                '<button type="button" class="gfx-close">' + (received ? 'Gracias 💕' : 'Listo') + '</button>' +
            '</div>';
        document.body.appendChild(el);
        var p = new Promise(function (resolve) {
            current = { el: el, timers: [], resolve: resolve, conf: null };
        });
        var c = current;
        c.onKey = function (e) { if (e.key === 'Escape') close(); };
        document.addEventListener('keydown', c.onKey);
        el.addEventListener('click', function (e) { if (e.target.closest('.gfx-close') || !e.target.closest('.gfx-stage')) close(); });
        requestAnimationFrame(function () { el.classList.add('is-in'); });
        if (!rm) {
            if (window.confetti && confetti.create) {
                c.conf = confetti.create(el.querySelector('.gfx-canvas'), { resize: true, useWorker: false, disableForReducedMotion: true });
                runFx(th.fx, c.conf, th, el.querySelector('.gfx-floaters'), c.timers);
            } else {
                floaters(el.querySelector('.gfx-floaters'), th.emoji, 18, 3600);
            }
            chime(th.notes);
        }
        c.timers.push(setTimeout(close, opts.duration || (rm ? 2600 : 5200)));
        return p;
    }

    window.PapuGiftFX = { play: play, close: close, themes: THEMES, iconFor: function (id) { return 'assets/gifts/' + ((THEMES[id] || DEFAULT).img) + '.svg'; } };
})();
