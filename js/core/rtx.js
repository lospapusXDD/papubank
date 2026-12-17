/* PapusBank · Modo RTX (js/core/rtx.js)
   Solo trabaja con html.pb-rtx (Personalizar → Interfaz → Rendimiento → "Modo RTX"; lo pone perf.js).

   Qué dibuja: un "cielo" vivo detrás de la app en UN solo lienzo:
   - Auroras de color (los colores del tema) que se mueven despacio.
   - Cortinas de aurora ondulantes, estrellas que titilan y estrellas fugaces.
   - Partículas de luz con brillo (tipo bokeh) a varias profundidades, con parallax al hacer scroll
     y al mover el mouse.
   Y además: aparición suave de las tarjetas al llegar a ellas con el scroll (IntersectionObserver).

   Por qué no necesita una RTX 6000:
   - El lienzo se dibuja a resolución interna reducida (35-65 %) y el navegador lo amplía; como todo es
     luz difusa, se ve igual (el reescalado hasta suma "bloom").
   - Las luces son sprites pre-dibujados (drawImage), nada de sombras/filtros por cuadro.
   - Usa el bucle compartido window.pbLoop (un requestAnimationFrame para todos los efectos); se pausa
     con la pestaña oculta y baja a 30 cuadros/s mientras se hace scroll.
   - Calidad adaptativa: mide los cuadros/s reales cada 2 s; si baja de ~48 reduce resolución, cantidad de
     partículas y efectos (niveles 2 → 1 → 0: en 1 se quitan la aparición al hacer scroll y el parallax,
     en 0 además los brillos más caros); si va sobrado durante un rato vuelve a subir.
   - Es para PC: en celulares/tablets táctiles no se ofrece (perf.js → pbRtxAllowed).
   - Ninguna lectura de layout por cuadro (tamaño y scroll se guardan en sus eventos).
   - Con "reducir movimiento" del sistema se dibuja un solo cuadro quieto. */
(function () {
    'use strict';
    var root = document.documentElement;
    var cv = null, ctx = null, on = false, W = 0, H = 0, S = 0.5;
    var lvl = 2, lvlCap = 2, checkT = 0, goodChecks = 0, holdUp = 0, lastT = 0, simT = 0;
    var blobs = [], motes = [], stars = [], ribbons = [], shoot = null, shootT = 4;
    var sprites = {}, colA = '#00d4ff', colB = '#7c5cff';
    var scrollY = 0, ptrX = 0, ptrY = 0, parX = 0, parY = 0;
    var reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var io = null, mo = null, rvPending = [], rvScheduled = false;

    function isRtx() { return root.classList.contains('pb-rtx'); }
    function still() { return !!(reduced && reduced.matches); }
    function rnd(a, b) { return a + Math.random() * (b - a); }
    // Modo RTX es para PC: arranca siempre en calidad máxima y la calidad adaptativa baja si hace falta.
    function startLevel() { return 2; }

    /* ── Sprites de luz (se dibujan una vez por color) ── */
    function sprite(col) {
        if (sprites[col]) return sprites[col];
        var c = document.createElement('canvas'), s = 64; c.width = c.height = s;
        var x = c.getContext('2d'), g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        try {
            g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, col); g.addColorStop(0.45, col);
            g.addColorStop(1, 'rgba(0,0,0,0)');
        } catch (e) { g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(0,0,0,0)'); }
        x.fillStyle = g; x.globalAlpha = 1; x.fillRect(0, 0, s, s);
        // halo exterior más suave
        x.globalCompositeOperation = 'destination-in';
        var m = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(0.5, 'rgba(0,0,0,.55)'); m.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = m; x.fillRect(0, 0, s, s);
        sprites[col] = c;
        return c;
    }
    function blobSprite(col) {
        var key = 'b' + col;
        if (sprites[key]) return sprites[key];
        var c = document.createElement('canvas'), s = 128; c.width = c.height = s;
        var x = c.getContext('2d'), g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        try { g.addColorStop(0, col); g.addColorStop(0.55, col); g.addColorStop(1, 'rgba(0,0,0,0)'); }
        catch (e) { g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, '#2a6cff'); g.addColorStop(1, 'rgba(0,0,0,0)'); }
        x.fillStyle = g; x.fillRect(0, 0, s, s);
        // degradado no lineal: centro denso, borde muy suave
        x.globalCompositeOperation = 'destination-in';
        var m = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(0.4, 'rgba(0,0,0,.6)'); m.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = m; x.fillRect(0, 0, s, s);
        sprites[key] = c;
        return c;
    }
    function readColors() {
        var cs = getComputedStyle(root);
        var a = (cs.getPropertyValue('--primary') || '').trim() || '#00d4ff';
        var b = (cs.getPropertyValue('--secondary') || '').trim() || '#7c5cff';
        if (a !== colA || b !== colB) { colA = a; colB = b; sprites = {}; }
    }

    /* ── Escena ── */
    function counts() { return { motes: [26, 44, 70][lvl], stars: [40, 70, 110][lvl], ribbons: lvl ? 2 : 1 }; }
    function seed() {
        var k = counts(), i;
        blobs = [
            { c: function () { return colA; }, bx: .18, by: .22, ax: .14, ay: .10, fx: .050, fy: .037, ph: 0, r: .62, a: .34 },
            { c: function () { return colB; }, bx: .82, by: .30, ax: .12, ay: .12, fx: .041, fy: .053, ph: 2, r: .58, a: .30 },
            { c: function () { return '#a855f7'; }, bx: .70, by: .85, ax: .16, ay: .08, fx: .033, fy: .045, ph: 4, r: .60, a: .28 },
            { c: function () { return '#ff4fd8'; }, bx: .22, by: .92, ax: .12, ay: .07, fx: .047, fy: .029, ph: 1, r: .50, a: .18 }
        ];
        motes = [];
        for (i = 0; i < k.motes; i++) motes.push(newMote(true));
        stars = [];
        for (i = 0; i < k.stars; i++) stars.push({ x: Math.random(), y: Math.random() * .75, r: rnd(.5, 1.4), p: rnd(0, 6.28), s: rnd(.6, 2.2) });
        ribbons = [];
        for (i = 0; i < k.ribbons; i++) ribbons.push({ y: .16 + i * .13, amp: rnd(.035, .06), f: rnd(1.4, 2.4), sp: rnd(.08, .16) * (i ? -1 : 1), th: rnd(.10, .16), a: i ? .16 : .22, c: i ? 1 : 0 });
    }
    function newMote(any) {
        var z = rnd(.25, 1);
        return { x: Math.random(), y: any ? Math.random() : 1.05, z: z, r: rnd(3, 9) * z + 2, vy: rnd(.012, .035) * (.4 + z), sw: rnd(0, 6.28), sws: rnd(.3, .9), tw: rnd(0, 6.28), c: Math.random() < .6 ? 0 : (Math.random() < .5 ? 1 : 2) };
    }
    function resize() {
        W = innerWidth; H = innerHeight;
        S = [0.35, 0.5, 0.65][lvl] * Math.min(window.devicePixelRatio || 1, 1.5);
        cv.width = Math.max(1, Math.round(W * S)); cv.height = Math.max(1, Math.round(H * S));
    }
    function ensure() {
        if (cv) return;
        cv = document.createElement('canvas');
        cv.id = 'pb-rtx-sky'; cv.setAttribute('aria-hidden', 'true');
        var bg = document.getElementById('pb-bg');
        if (bg && bg.nextSibling) document.body.insertBefore(cv, bg.nextSibling);
        else document.body.insertBefore(cv, document.body.firstChild);
        ctx = cv.getContext('2d', { alpha: true });
        addEventListener('resize', function () { if (on) { resize(); if (still()) draw(0); } }, { passive: true });
        addEventListener('scroll', function () { if (on) scrollY = window.scrollY || 0; }, { passive: true });
        document.addEventListener('pointermove', function (e) {
            if (!on || e.pointerType === 'touch') return;
            ptrX = e.clientX / (W || 1) - .5; ptrY = e.clientY / (H || 1) - .5;
        }, { passive: true });
    }

    function draw(dt) {
        var w = cv.width, h = cv.height, t = simT, i, k;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, w, h);
        parX += (ptrX - parX) * Math.min(1, dt * 2.5); parY += (ptrY - parY) * Math.min(1, dt * 2.5);
        var big = Math.max(w, h);
        ctx.globalCompositeOperation = 'lighter';
        // 1) Auroras de color
        for (i = 0; i < blobs.length; i++) {
            var b = blobs[i], spr = blobSprite(b.c());
            var bx = (b.bx + b.ax * Math.sin(t * b.fx * 6.28 + b.ph) - parX * .03) * w;
            var by = (b.by + b.ay * Math.cos(t * b.fy * 6.28 + b.ph) - parY * .03) * h - Math.min(h * .12, scrollY * .015 * S);
            var r = big * b.r * (1 + .06 * Math.sin(t * .2 + b.ph));
            ctx.globalAlpha = b.a;
            ctx.drawImage(spr, bx - r, by - r, r * 2, r * 2);
        }
        // 2) Cortinas de aurora
        var seg = lvl ? 22 : 14;
        for (k = 0; k < ribbons.length; k++) {
            var rb = ribbons[k], col = rb.c ? colB : colA;
            var y0 = (rb.y - parY * .02) * h, amp = rb.amp * h, th = rb.th * h;
            var g = ctx.createLinearGradient(0, y0 - th, 0, y0 + th);
            try { g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.5, col); g.addColorStop(1, 'rgba(0,0,0,0)'); } catch (e) { continue; }
            ctx.globalAlpha = rb.a * (.75 + .25 * Math.sin(t * .5 + k));
            ctx.fillStyle = g;
            ctx.beginPath();
            for (i = 0; i <= seg; i++) {
                var x = i / seg * w, ph = i / seg * rb.f * 6.28 + t * rb.sp * 6.28;
                var y = y0 + Math.sin(ph) * amp + Math.sin(ph * .37 + t * .3) * amp * .5;
                if (i) ctx.lineTo(x, y - th * (.55 + .45 * Math.sin(ph * 1.7 + t))); else ctx.moveTo(x, y - th);
            }
            for (i = seg; i >= 0; i--) {
                var x2 = i / seg * w, ph2 = i / seg * rb.f * 6.28 + t * rb.sp * 6.28;
                var y2 = y0 + Math.sin(ph2) * amp + Math.sin(ph2 * .37 + t * .3) * amp * .5;
                ctx.lineTo(x2, y2 + th * .5);
            }
            ctx.closePath(); ctx.fill();
        }
        // 3) Estrellas
        ctx.fillStyle = '#fff';
        var sOff = (scrollY * .05 * S);
        for (i = 0; i < stars.length; i++) {
            var st = stars[i];
            ctx.globalAlpha = .25 + .55 * (.5 + .5 * Math.sin(t * st.s + st.p));
            var sy = ((st.y * h - sOff) % h + h) % h;
            var sr = Math.max(.6, st.r * S);
            ctx.fillRect(st.x * w - parX * 6 * S, sy, sr, sr);
        }
        // 4) Estrella fugaz
        if (shoot) {
            shoot.life -= dt;
            if (shoot.life <= 0) shoot = null;
            else {
                var p = 1 - shoot.life / shoot.dur, hx = (shoot.x + shoot.vx * p) * w, hy = (shoot.y + shoot.vy * p) * h;
                var tx = hx - shoot.vx * .18 * w, ty = hy - shoot.vy * .18 * h;
                var sg = ctx.createLinearGradient(tx, ty, hx, hy);
                sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(1, 'rgba(255,255,255,.95)');
                ctx.globalAlpha = Math.sin(p * 3.1416);
                ctx.strokeStyle = sg; ctx.lineWidth = Math.max(1, 1.6 * S); ctx.lineCap = 'round';
                ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
                ctx.drawImage(sprite('#cfe8ff'), hx - 8 * S, hy - 8 * S, 16 * S, 16 * S);
            }
        }
        // 5) Partículas de luz con parallax por profundidad
        var cols = [colA, colB, '#ffffff'];
        var sh = scrollY / (H || 1);
        for (i = 0; i < motes.length; i++) {
            var m = motes[i];
            var my = (((m.y - sh * .35 * m.z) % 1.1) + 1.1) % 1.1 - .05;
            var mx = m.x + Math.sin(m.sw) * .012 - parX * .04 * m.z;
            var rr = m.r * S * 2.6;
            ctx.globalAlpha = (.35 + .45 * m.z) * (.6 + .4 * Math.sin(m.tw));
            ctx.drawImage(sprite(cols[m.c]), mx * w - rr, my * h - rr, rr * 2, rr * 2);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
    }
    function step(dt) {
        simT += dt;
        for (var i = 0; i < motes.length; i++) {
            var m = motes[i];
            m.y -= m.vy * dt; m.sw += m.sws * dt; m.tw += dt * 1.6;
            if (m.y < -.08) { motes[i] = newMote(false); }
        }
        if (lvl > 0) {
            shootT -= dt;
            if (shootT <= 0 && !shoot) {
                shootT = rnd(5, 13);
                var dir = Math.random() < .5 ? 1 : -1;
                shoot = { x: dir > 0 ? rnd(.05, .55) : rnd(.45, .95), y: rnd(.04, .3), vx: dir * rnd(.25, .4), vy: rnd(.12, .22), dur: rnd(.7, 1.1), life: 0 };
                shoot.life = shoot.dur;
            }
        }
    }
    function setLevel(n) {
        lvl = n;
        root.classList.toggle('pb-rtx-lo', lvl === 0);
        root.setAttribute('data-rtx-level', String(lvl));
        // La aparición al hacer scroll (muchas tarjetas animando a la vez) solo en calidad máxima
        if (on) { if (lvl === 2) rvStart(); else rvStop(); }
        if (on) { resize(); var k = counts(); motes.length = Math.min(motes.length, k.motes); while (motes.length < k.motes) motes.push(newMote(true)); stars.length = Math.min(stars.length, k.stars); while (stars.length < k.stars) stars.push({ x: Math.random(), y: Math.random() * .75, r: rnd(.5, 1.4), p: rnd(0, 6.28), s: rnd(.6, 2.2) }); while (ribbons.length > k.ribbons) ribbons.pop(); if (ribbons.length < k.ribbons) seedRibbons(k.ribbons); }
    }
    function seedRibbons(n) {
        while (ribbons.length < n) { var i = ribbons.length; ribbons.push({ y: .16 + i * .13, amp: rnd(.035, .06), f: rnd(1.4, 2.4), sp: rnd(.08, .16) * (i ? -1 : 1), th: rnd(.10, .16), a: i ? .16 : .22, c: i ? 1 : 0 }); }
    }
    function adapt(dt) {
        checkT += dt; if (holdUp > 0) holdUp -= dt;
        if (checkT < 2 || !window.pbLoop) return;
        checkT = 0;
        var fps = window.pbLoop.fps();
        if (fps < 48 && lvl > 0) { lvlCap = lvl; setLevel(lvl - 1); goodChecks = 0; holdUp = 20; }
        else if (fps > 57 && lvl < lvlCap && holdUp <= 0) { if (++goodChecks >= 4) { setLevel(lvl + 1); goodChecks = 0; } }
    }
    var colT = 0, skyHidden = false;
    function frame(t) {
        if (!on) return;
        if (!lastT) { lastT = t; return; }
        var el = (t - lastT) / 1000;
        var cap = (window.__pbScrolling || lvl === 0) ? 30 : 60;
        if (cap < 60 && el < 1 / cap - 0.004) return;
        var dt = Math.min(.05, el); lastT = t;
        colT += dt; if (colT > 3) { colT = 0; readColors(); }
        // Con la lluvia sobre cristal encendida (ya es una escena completa a pantalla entera), el cielo
        // solo se suma en calidad máxima; si el equipo no da, se apaga y queda la lluvia con relámpagos.
        var hide = lvl < 2 && root.classList.contains('pb-rain-on');
        if (hide !== skyHidden) { skyHidden = hide; cv.style.display = hide ? 'none' : 'block'; }
        if (hide) { adapt(dt); return; }
        step(dt); draw(dt); adapt(dt);
    }

    /* ── Aparición de tarjetas al llegar con el scroll ── */
    var RV_SEL = '.glass-card, .stat-card, .v4-card, .pl-card, .cs-card, .tn-card, .ps-card, .quick-action-btn';
    function rvObserve(scope) {
        if (!io || !scope || !scope.querySelectorAll) return;
        var list = scope.matches && scope.matches(RV_SEL) ? [scope] : [];
        var found = scope.querySelectorAll(RV_SEL);
        for (var i = 0; i < found.length && i < 400; i++) list.push(found[i]);
        for (var j = 0; j < list.length; j++) {
            var el = list[j];
            if (el.__pbRv || el.closest('.modal-backdrop, .modal-overlay, #sidebar, #auth-overlay')) continue;
            el.__pbRv = 1; io.observe(el);
        }
    }
    function rvReveal(el) {
        el.classList.add('pb-rv-in');
        setTimeout(function () { el.classList.remove('pb-rv', 'pb-rv-in'); }, 750);
    }
    function rvStart() {
        if (io || !('IntersectionObserver' in window) || still()) return;
        io = new IntersectionObserver(function (entries) {
            for (var i = 0; i < entries.length; i++) {
                var e = entries[i], el = e.target;
                if (el.__pbRv === 1) {
                    // Primera vez: solo se esconden las que están MÁS ABAJO de la pantalla
                    el.__pbRv = 2;
                    var below = !e.isIntersecting && e.rootBounds && e.boundingClientRect.top >= e.rootBounds.bottom;
                    if (below && !el.classList.contains('pb-enter')) el.classList.add('pb-rv');
                    else io.unobserve(el);
                } else if (e.isIntersecting || (e.rootBounds && e.boundingClientRect.bottom < e.rootBounds.top)) {
                    io.unobserve(el);
                    if (el.classList.contains('pb-rv')) rvReveal(el);
                }
            }
        }, { rootMargin: '0px 0px -6% 0px', threshold: 0 });
        mo = new MutationObserver(function (muts) {
            for (var i = 0; i < muts.length; i++) {
                var add = muts[i].addedNodes;
                for (var j = 0; j < add.length; j++) if (add[j].nodeType === 1) rvPending.push(add[j]);
            }
            if (rvScheduled || !rvPending.length) return;
            rvScheduled = true;
            requestAnimationFrame(function () {
                rvScheduled = false;
                var l = rvPending; rvPending = [];
                for (var k = 0; k < l.length; k++) if (l[k].isConnected && l[k].closest('.page.active')) rvObserve(l[k]);
            });
        });
        var main = document.getElementById('main-content') || document.body;
        mo.observe(main, { childList: true, subtree: true });
        rvObserve(document.querySelector('.page.active'));
    }
    function rvStop() {
        if (io) { io.disconnect(); io = null; }
        if (mo) { mo.disconnect(); mo = null; }
        var els = document.querySelectorAll('.pb-rv');
        for (var i = 0; i < els.length; i++) els[i].classList.remove('pb-rv', 'pb-rv-in');
        var all = document.querySelectorAll(RV_SEL);
        for (var j = 0; j < all.length; j++) all[j].__pbRv = 0;
    }
    window.addEventListener('pb-page-shown', function (e) {
        if (!on || !io) return;
        var p = e.detail && e.detail.page;
        if (p) rvObserve(p);
    });

    /* ── Encender / apagar ── */
    function start() {
        if (on) return;
        ensure(); on = true;
        readColors();
        lvl = lvlCap = startLevel(); goodChecks = 0; holdUp = 0; checkT = 0; lastT = 0;
        setLevel(lvl);
        resize(); seed();
        scrollY = window.scrollY || 0;
        cv.style.display = 'block'; skyHidden = false;
        if (still()) { simT = 7; draw(0); }
        else if (window.pbLoop) window.pbLoop.add(frame);
        rvStart();
    }
    function stop() {
        if (!on) return;
        on = false;
        if (window.pbLoop) window.pbLoop.remove(frame);
        if (cv) { cv.style.display = 'none'; ctx.clearRect(0, 0, cv.width, cv.height); }
        root.classList.remove('pb-rtx-lo'); root.removeAttribute('data-rtx-level');
        rvStop();
    }
    function sync() { if (isRtx()) start(); else stop(); }
    window.addEventListener('pb-perf-change', sync);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', function () { if (on) { stop(); start(); } });
    window.pbRtx = {
        start: start, stop: stop,
        level: function () { return lvl; },
        stats: function () { return { on: on, level: lvl, cap: lvlCap, scale: S, canvas: cv ? cv.width + 'x' + cv.height : '', motes: motes.length, fps: window.pbLoop ? Math.round(window.pbLoop.fps()) : null }; }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync, { once: true });
    else sync();
})();
