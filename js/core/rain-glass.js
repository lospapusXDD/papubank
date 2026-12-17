/* PapusBank · Lluvia con física sobre "cristal" empañado (js/core/rain-glass.js)
   Solo se usa en Intermedio (html.pb-mid) y Máximo (html.pb-rich) cuando Personalizar → Ambiente = Lluvia.
   En Mega optimizado (html.pb-lite) se queda la lluvia simple de siempre (personalizar.js).

   Qué simula:
   - Gotas de fondo que caen con gravedad y viento (rachas).
   - Gotas en el "vidrio": se quedan pegadas, crecen con la llovizna, y al pasar cierto tamaño
     empiezan a resbalar (acelerando con la gravedad), zigzaguean, chocan y se juntan con otras,
     dejando un rastro que se va secando. Al chocar con el borde inferior salen salpicaduras.
   - Fondo empañado (borroso) que las gotas "limpian"/refractan al pasar.
   - Intermedio: menos gotas, sin refracción fina, 30 cuadros/s.
   - Máximo: más gotas, gotas con refracción y reflejo.
   - Modo RTX: lo de Máximo + más gotas, relámpagos de vez en cuando y más resolución si el equipo aguanta.
   Rendimiento:
   - El "vidrio" (fondo empañado + zonas limpias) se dibuja a resolución interna reducida (es borroso
     de todas formas) y el navegador lo amplía; las gotas del frente van a resolución casi completa.
   - 4 copias de pantalla completa por cuadro en vez de 7 (la máscara se recorta en el mismo lienzo).
   - Usa el bucle compartido window.pbLoop (un solo requestAnimationFrame), se pausa con la pestaña
     oculta y baja a ~20-30 cuadros/s mientras se hace scroll.
   - Calidad adaptativa: si el navegador baja de ~48 cuadros/s se reducen resolución y número de gotas;
     si va sobrado durante un rato vuelve a subir. */
(function () {
    'use strict';
    var root = document.documentElement;
    var cv = null, ctx = null, front = null, fctx = null, running = false, raf = 0, lastT = 0;
    var W = 0, H = 0, gs = 1, fd = 1, Q = null;
    var lvl = 2, lvlCap = 2, checkT = 0, goodChecks = 0, holdUp = 0, accT = 0, flashT = 0, flashEl = null;
    var reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var bgClear = null, bgFog = null, trail = null, tctx = null, dropsCv = null, dctx = null, dropSprite = null;
    var falling = [], beads = [], splashes = [];
    var wind = 0, windTarget = 0, fogTimer = 0;

    function mode() { return window.pbMode ? window.pbMode() : (root.classList.contains('pb-rich') ? 'rich' : root.classList.contains('pb-mid') ? 'mid' : 'lite'); }
    function wants() { var m = mode(); return (m === 'mid' || m === 'rich' || m === 'rtx') && !(reduced && reduced.matches); }
    // lvl 2 = calidad completa del modo, 1 = reducida, 0 = mínima (la baja/sube adapt()).
    function quality() {
        var m = mode(), d = devicePixelRatio || 1;
        var area = innerWidth * innerHeight, k = [0.55, 0.8, 1][lvl];
        if (m === 'rtx') return { gs: [0.4, 0.55, 0.7][lvl] * Math.min(d, 1.5), fd: Math.min(d, [0.75, 1.25, 1.5][lvl]), falling: Math.round(Math.min(300, area / 4600) * k), beads: Math.round(Math.min(460, area / 3100) * k), refract: lvl > 0, trails: true, spawn: 2.4, fps: lvl ? 60 : 30, lightning: true };
        if (m === 'rich') return { gs: [0.35, 0.45, 0.6][lvl] * Math.min(d, 1.5), fd: Math.min(d, [0.75, 1, 1.25][lvl]), falling: Math.round(Math.min(260, area / 5200) * k), beads: Math.round(Math.min(420, area / 3400) * k), refract: lvl > 0, trails: true, spawn: 2.2, fps: lvl ? 60 : 30 };
        return { gs: [0.35, 0.42, 0.5][lvl], fd: Math.min(d, lvl ? 1 : 0.75), falling: Math.round(Math.min(110, area / 11000) * k), beads: Math.round(Math.min(170, area / 8000) * k), refract: false, trails: lvl > 0, spawn: 1.1, fps: 30 };
    }
    function rnd(a, b) { return a + Math.random() * (b - a); }

    function ensure() {
        if (cv) return;
        cv = document.createElement('canvas');
        cv.id = 'pb-rain-glass'; cv.setAttribute('aria-hidden', 'true');
        cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:-1;display:none';
        document.body.insertBefore(cv, document.body.firstChild);
        ctx = cv.getContext('2d');
        front = document.createElement('canvas');
        front.id = 'pb-rain-drops'; front.setAttribute('aria-hidden', 'true');
        front.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:4000;display:none';
        document.body.appendChild(front);
        fctx = front.getContext('2d');
        trail = document.createElement('canvas'); tctx = trail.getContext('2d');
        dropsCv = document.createElement('canvas'); dctx = dropsCv.getContext('2d');
        bgClear = document.createElement('canvas'); bgFog = document.createElement('canvas');
        addEventListener('resize', function () { if (running) { resize(); buildBackground(); } });
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) { if (!window.pbLoop) { cancelAnimationFrame(raf); raf = 0; } }
            else if (running) { lastT = 0; accT = 0; if (!window.pbLoop && !raf) raf = requestAnimationFrame(frame); }
        });
        window.addEventListener('pb-perf-change', function () {
            if (!running) return;
            if (!wants()) { stop(); if (window.pbRainRestartAmbient) window.pbRainRestartAmbient(); }
            else { lvl = lvlCap = 2; goodChecks = 0; Q = quality(); resize(); buildBackground(); seed(); }
        });
    }
    function resize() {
        gs = Q.gs; fd = Q.fd; W = innerWidth; H = innerHeight;
        // Vidrio (borroso) a resolución reducida; gotas del frente a resolución casi completa
        [cv, trail, dropsCv, bgClear, bgFog].forEach(function (c) { c.width = Math.max(1, Math.round(W * gs)); c.height = Math.max(1, Math.round(H * gs)); });
        front.width = Math.max(1, Math.round(W * fd)); front.height = Math.max(1, Math.round(H * fd));
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        makeSprite();
    }

    function wallUrl() {
        var bg = '';
        try { bg = getComputedStyle(root).getPropertyValue('--pb-wall'); } catch (e) {}
        if (!bg) try { bg = document.body.style.backgroundImage || getComputedStyle(document.body).backgroundImage; } catch (e) {}
        var m = /url\((['"]?)([^'")]+)\1\)/.exec(bg || '');
        if (!m) return '';
        try { return new URL(m[2], document.baseURI).href; } catch (e) { return m[2]; }
    }
    function paintCover(c, img) {
        var x = c.getContext('2d');
        x.setTransform(1, 0, 0, 1, 0, 0);
        if (!img) {
            var g = x.createLinearGradient(0, 0, c.width, c.height);
            g.addColorStop(0, '#0b1a33'); g.addColorStop(1, '#050a16');
            x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
            return;
        }
        var s = Math.max(c.width / img.width, c.height / img.height);
        var w = img.width * s, h = img.height * s;
        x.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
    }
    function buildBackground(img) {
        if (!bgClear) return;
        if (img === undefined) {
            var u = wallUrl();
            if (u && u !== buildBackground._url) {
                buildBackground._url = u;
                var im = new Image();
                if (/^https?:/i.test(u) && u.indexOf(location.origin) !== 0) im.crossOrigin = 'anonymous';
                im.onload = function () { buildBackground._img = im; if (running) buildBackground(im); };
                im.onerror = function () { buildBackground._img = null; if (running) buildBackground(null); };
                im.src = u;
            }
            img = buildBackground._img || null;
        }
        var max = mode() !== 'mid';
        // Nítido (lo que se ve a través de las gotas): un poco más claro y saturado
        var cc = bgClear.getContext('2d');
        paintCover(bgClear, img);
        cc.fillStyle = 'rgba(4, 10, 22, .28)'; cc.fillRect(0, 0, bgClear.width, bgClear.height);
        // Empañado: borroso + velo lechoso
        var fc = bgFog.getContext('2d');
        fc.setTransform(1, 0, 0, 1, 0, 0); fc.clearRect(0, 0, bgFog.width, bgFog.height);
        var blur = Math.max(2, Math.round((max ? 11 : 7) * gs));
        if ('filter' in fc) {
            fc.filter = 'blur(' + blur + 'px) saturate(' + (max ? 1.1 : 1) + ')';
            fc.save(); fc.translate(-blur * 2, -blur * 2);
            var tmp = document.createElement('canvas'); tmp.width = bgFog.width + blur * 4; tmp.height = bgFog.height + blur * 4;
            var tc = tmp.getContext('2d'); var s = Math.max(tmp.width / (img ? img.width : 1), tmp.height / (img ? img.height : 1));
            if (img) tc.drawImage(img, (tmp.width - img.width * s) / 2, (tmp.height - img.height * s) / 2, img.width * s, img.height * s);
            else { tc.fillStyle = '#0a1730'; tc.fillRect(0, 0, tmp.width, tmp.height); }
            fc.drawImage(tmp, 0, 0); fc.restore(); fc.filter = 'none';
        } else {
            // Sin ctx.filter: reducir y volver a ampliar = desenfoque barato
            var small = document.createElement('canvas'); small.width = Math.max(1, bgFog.width >> 4); small.height = Math.max(1, bgFog.height >> 4);
            paintCover(small, img); fc.imageSmoothingEnabled = true; fc.drawImage(small, 0, 0, bgFog.width, bgFog.height);
        }
        fc.fillStyle = max ? 'rgba(150, 175, 205, .2)' : 'rgba(140, 165, 195, .18)';
        fc.fillRect(0, 0, bgFog.width, bgFog.height);
        fc.fillStyle = 'rgba(4, 9, 20, .42)'; fc.fillRect(0, 0, bgFog.width, bgFog.height);
    }
    function makeSprite() {
        // Gota "normal" pre-dibujada (para Intermedio y gotas pequeñas)
        var S = 64; dropSprite = document.createElement('canvas'); dropSprite.width = S; dropSprite.height = S;
        var c = dropSprite.getContext('2d'), r = S / 2;
        var g = c.createRadialGradient(r, r, r * .1, r, r, r);
        g.addColorStop(0, 'rgba(255,255,255,.05)'); g.addColorStop(.7, 'rgba(190,215,240,.10)'); g.addColorStop(.92, 'rgba(10,20,40,.35)'); g.addColorStop(1, 'rgba(10,20,40,0)');
        c.fillStyle = g; c.beginPath(); c.arc(r, r, r, 0, 6.2832); c.fill();
        var hl = c.createRadialGradient(r * .7, r * .65, 0, r * .7, r * .65, r * .38);
        hl.addColorStop(0, 'rgba(255,255,255,.85)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = hl; c.beginPath(); c.arc(r * .7, r * .65, r * .38, 0, 6.2832); c.fill();
        c.strokeStyle = 'rgba(255,255,255,.22)'; c.lineWidth = 1.5; c.beginPath(); c.arc(r, r, r * .9, .3, 1.9); c.stroke();
    }

    function newBead(x, y, r) { return { x: x, y: y, r: r, vy: 0, vx: 0, moving: false, wob: rnd(0, 6.28), life: 1, trailAcc: 0 }; }
    function seed() {
        falling = []; beads = []; splashes = [];
        for (var i = 0; i < Q.falling; i++) falling.push(newFall(true));
        var n = Math.round(Q.beads * .55);
        for (var j = 0; j < n; j++) beads.push(newBead(rnd(0, W), rnd(0, H), rnd(1.6, 6.5)));
        tctx.setTransform(1, 0, 0, 1, 0, 0); tctx.clearRect(0, 0, trail.width, trail.height);
    }
    function newFall(any) {
        var depth = rnd(.35, 1);
        return { x: rnd(-40, W + 40), y: any ? rnd(-H, H) : rnd(-H * .3, -10), depth: depth, len: (10 + 26 * depth), vy: (520 + 900 * depth), vx: 0 };
    }

    function step(dt) {
        // Viento con rachas
        if (Math.random() < dt * .5) windTarget = rnd(-1, 1) * (Math.random() < .25 ? 1.6 : .7);
        wind += (windTarget - wind) * Math.min(1, dt * .8);
        var i, b;
        // Gotas de fondo
        for (i = 0; i < falling.length; i++) {
            var f = falling[i];
            f.vy += 600 * f.depth * dt;
            f.vx += (wind * 380 * f.depth - f.vx) * Math.min(1, dt * 3);
            f.x += f.vx * dt; f.y += f.vy * dt;
            if (f.y > H + 40) {
                // Algunas "chocan" con el vidrio y dejan una gota pegada / salpicadura
                if (Math.random() < .6 && beads.length < Q.beads * 1.3) beads.push(newBead(f.x, rnd(0, H), rnd(1, 2.6)));
                falling[i] = newFall(false);
            }
        }
        // Llovizna que se condensa en el vidrio
        var add = Q.spawn * dt * 60 / 10;
        while (add > 0) { if (Math.random() < add && beads.length < Q.beads) beads.push(newBead(rnd(0, W), rnd(0, H), rnd(.9, 2.2))); add -= 1; }
        // Gotas del vidrio
        for (i = 0; i < beads.length; i++) {
            b = beads[i];
            if (!b.moving) {
                b.r += dt * rnd(.05, .25);
                var thr = 3.2 + b.x % 2.2;
                if (b.r > thr && Math.random() < dt * 1.2) { b.moving = true; b.vy = 8; }
                continue;
            }
            b.vy = Math.min(b.vy + (140 + b.r * 55) * dt, 60 + b.r * 70); // gravedad
            b.wob += dt * 7;
            b.vx = wind * 30 + Math.sin(b.wob) * 6;
            var py = b.y;
            b.x += b.vx * dt; b.y += b.vy * dt;
            // Rastro: pequeñas gotas que se van secando
            b.trailAcc += b.y - py;
            if (Q.trails && b.trailAcc > b.r * 1.1) {
                b.trailAcc = 0;
                tctx.setTransform(gs, 0, 0, gs, 0, 0);
                var tr = Math.max(b.r * rnd(.22, .4), .6 / gs);
                tctx.fillStyle = 'rgba(255,255,255,.9)';
                tctx.beginPath(); tctx.arc(b.x + rnd(-.3, .3) * b.r, b.y - b.r * 1.2, tr, 0, 6.2832); tctx.fill();
                b.r = Math.max(b.r * .997, 2);
            }
            if (b.y - b.r > H) {
                for (var s = 0; s < 3; s++) splashes.push({ x: b.x, y: H - 2, vx: rnd(-60, 60), vy: rnd(-120, -40), r: rnd(.6, 1.4), life: .35 });
                beads[i] = null; continue;
            }
        }
        // Colisiones / fusión entre gotas (rejilla espacial)
        var cell = 26, grid = {};
        for (i = 0; i < beads.length; i++) { b = beads[i]; if (!b) continue; var k = ((b.x / cell) | 0) + ',' + ((b.y / cell) | 0); (grid[k] || (grid[k] = [])).push(i); }
        for (i = 0; i < beads.length; i++) {
            b = beads[i]; if (!b) continue;
            var cx = (b.x / cell) | 0, cy = (b.y / cell) | 0;
            for (var gx = cx - 1; gx <= cx + 1; gx++) for (var gy = cy - 1; gy <= cy + 1; gy++) {
                var arr = grid[gx + ',' + gy]; if (!arr) continue;
                for (var q = 0; q < arr.length; q++) {
                    var j = arr[q]; if (j <= i) continue;
                    var o = beads[j]; if (!o) continue;
                    if (!b) break; var dx = o.x - b.x, dy = o.y - b.y, rr = (b.r + o.r) * .82;
                    if (dx * dx + dy * dy < rr * rr) {
                        var big = b.r >= o.r ? b : o, small = big === b ? o : b;
                        var a1 = b.r * b.r, a2 = o.r * o.r;
                        big.r = Math.min(Math.sqrt(a1 + a2), 16);
                        big.x = (b.x * a1 + o.x * a2) / (a1 + a2);
                        if (b.moving || o.moving) { big.moving = true; big.vy = Math.max(b.vy, o.vy, big.vy) + 6; }
                        if (small === b) { beads[i] = null; b = null; } else beads[j] = null;
                        if (!b) break;
                    }
                }
                if (!b) break;
            }
        }
        for (i = beads.length - 1; i >= 0; i--) if (!beads[i]) beads.splice(i, 1);
        // Salpicaduras
        for (i = splashes.length - 1; i >= 0; i--) {
            var sp = splashes[i]; sp.vy += 500 * dt; sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.life -= dt;
            if (sp.life <= 0) splashes.splice(i, 1);
        }
    }

    function draw(dt) {
        var max = Q.refract;
        // El rastro se va secando (el empañado vuelve poco a poco)
        tctx.setTransform(1, 0, 0, 1, 0, 0);
        tctx.globalCompositeOperation = 'destination-out';
        tctx.fillStyle = 'rgba(0,0,0,' + Math.min(.9, dt * .07).toFixed(3) + ')';
        tctx.fillRect(0, 0, trail.width, trail.height);
        tctx.globalCompositeOperation = 'source-over';

        // Máscara de "zonas limpias": rastros + gotas
        dctx.setTransform(1, 0, 0, 1, 0, 0);
        dctx.globalCompositeOperation = 'source-over';
        dctx.clearRect(0, 0, dropsCv.width, dropsCv.height);
        dctx.drawImage(trail, 0, 0);
        dctx.setTransform(gs, 0, 0, gs, 0, 0);
        dctx.fillStyle = '#fff';
        var i, b;
        for (i = 0; i < beads.length; i++) {
            b = beads[i];
            dctx.beginPath();
            if (b.moving) { dctx.ellipse(b.x, b.y, b.r * .92, b.r * 1.18, 0, 0, 6.2832); }
            else dctx.arc(b.x, b.y, b.r, 0, 6.2832);
            dctx.fill();
        }

        // Zonas limpias: el fondo nítido se recorta con la máscara en el mismo lienzo (sin copia extra)
        dctx.setTransform(1, 0, 0, 1, 0, 0);
        dctx.globalCompositeOperation = 'source-in';
        dctx.drawImage(bgClear, 0, 0);
        dctx.globalCompositeOperation = 'source-over';
        // Fondo empañado + zonas limpias encima
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(bgFog, 0, 0);
        ctx.drawImage(dropsCv, 0, 0);

        fctx.setTransform(1, 0, 0, 1, 0, 0); fctx.clearRect(0, 0, front.width, front.height); fctx.setTransform(fd, 0, 0, fd, 0, 0);        // Volumen de las gotas
        for (i = 0; i < beads.length; i++) {
            b = beads[i];
            var rx = b.r * .92, ry = b.moving ? b.r * 1.18 : b.r;
            if (max && b.r > 3.2) {
                // Lente translúcida: aclara un poco lo que hay debajo y marca borde, sombra y brillo
                var gi = fctx.createRadialGradient(b.x - rx * .25, b.y - ry * .3, ry * .1, b.x, b.y, ry * 1.05);
                gi.addColorStop(0, 'rgba(255,255,255,.16)'); gi.addColorStop(.6, 'rgba(210,230,255,.05)'); gi.addColorStop(1, 'rgba(6,14,30,.22)');
                fctx.fillStyle = gi; fctx.beginPath(); fctx.ellipse(b.x, b.y, rx, ry, 0, 0, 6.2832); fctx.fill();
                fctx.strokeStyle = 'rgba(255,255,255,.28)'; fctx.lineWidth = Math.max(.6, b.r * .12);
                fctx.beginPath(); fctx.ellipse(b.x, b.y, rx * .94, ry * .94, 0, .2, 2.2); fctx.stroke();
                fctx.strokeStyle = 'rgba(4,10,24,.35)';
                fctx.beginPath(); fctx.ellipse(b.x, b.y, rx * .96, ry * .96, 0, 3.4, 5.6); fctx.stroke();
                fctx.fillStyle = 'rgba(255,255,255,.8)'; fctx.beginPath(); fctx.ellipse(b.x - rx * .32, b.y - ry * .38, rx * .22, ry * .14, -.6, 0, 6.2832); fctx.fill();
            } else {
                var s = Math.max(rx, ry) * 2.15;
                fctx.drawImage(dropSprite, b.x - s / 2, b.y - s / 2, s, s * (ry / rx));
            }
        }
        // Salpicaduras
        fctx.fillStyle = 'rgba(220,235,255,.6)';
        for (i = 0; i < splashes.length; i++) { var sp = splashes[i]; fctx.globalAlpha = Math.max(0, sp.life / .35) * .6; fctx.beginPath(); fctx.arc(sp.x, sp.y, sp.r, 0, 6.2832); fctx.fill(); }
        fctx.globalAlpha = 1;
        // Lluvia de fondo (con inclinación por el viento)
        fctx.lineCap = 'round';
        var col = 'rgba(170, 215, 255,';
        for (i = 0; i < falling.length; i++) {
            var f = falling[i];
            var sp2 = Math.sqrt(f.vx * f.vx + f.vy * f.vy) || 1;
            var L = f.len * (max ? 1.25 : 1);
            fctx.strokeStyle = col + (0.12 + .3 * f.depth).toFixed(2) + ')';
            fctx.lineWidth = .6 + 1.1 * f.depth;
            fctx.beginPath(); fctx.moveTo(f.x, f.y); fctx.lineTo(f.x - f.vx / sp2 * L, f.y - f.vy / sp2 * L); fctx.stroke();
        }
    }
    // Calidad adaptativa: cada 2 s mira los cuadros/s reales del navegador (pbLoop.fps)
    function adapt(dt) {
        checkT += dt; if (holdUp > 0) holdUp -= dt;
        if (checkT < 2 || !window.pbLoop) return;
        checkT = 0;
        var fps = window.pbLoop.fps();
        if (fps < 48 && lvl > 0) { lvl--; lvlCap = lvl + 1; goodChecks = 0; holdUp = 20; requality(); }
        else if (fps > 57 && lvl < lvlCap && holdUp <= 0) { if (++goodChecks >= 4) { lvl++; goodChecks = 0; requality(); } }
        else if (fps > 57 && lvl < 2 && holdUp <= 0 && ++goodChecks >= 15) { lvlCap = 2; goodChecks = 0; }
    }
    function requality() {
        Q = quality(); resize(); buildBackground();
        tctx.setTransform(1, 0, 0, 1, 0, 0); tctx.clearRect(0, 0, trail.width, trail.height);
        if (beads.length > Q.beads) beads.length = Q.beads;
        if (falling.length > Q.falling) falling.length = Q.falling;
        while (falling.length < Q.falling) falling.push(newFall(true));
    }
    function lightning(dt) {
        // Modo RTX: un relámpago de vez en cuando (capa CSS que solo anima opacidad: la compone la GPU)
        flashT -= dt;
        if (flashT > 0) return;
        flashT = rnd(14, 32);
        if (!flashEl) { flashEl = document.createElement('div'); flashEl.id = 'pb-rain-flash'; flashEl.setAttribute('aria-hidden', 'true'); document.body.appendChild(flashEl); }
        flashEl.classList.remove('on'); void flashEl.offsetWidth; flashEl.classList.add('on');
    }
    function frame(t) {
        raf = 0;
        if (!running) return;
        if (!lastT) lastT = t;
        var el = (t - lastT) / 1000;
        // Límite de cuadros: el del modo, y menos mientras se hace scroll (el scroll va primero)
        var cap = window.__pbScrolling ? Math.min(Q.fps, mode() === 'mid' ? 20 : 30) : Q.fps;
        if (cap < 60 && el < 1 / cap - 0.004) { if (!window.pbLoop) raf = requestAnimationFrame(frame); return; }
        var dt = Math.min(.05, el); lastT = t;
        fogTimer += dt;
        if (fogTimer > 4) { fogTimer = 0; var u = wallUrl(); if (u !== buildBackground._url) buildBackground(); }
        step(dt); draw(dt);
        adapt(dt);
        if (Q.lightning && !window.__pbScrolling) lightning(dt);
        if (!window.pbLoop) raf = requestAnimationFrame(frame);
    }
    function start() {
        if (!wants()) return;
        ensure(); running = true; lvl = lvlCap = 2; goodChecks = 0; holdUp = 0; flashT = rnd(6, 14); Q = quality();
        cv.style.display = 'block'; front.style.display = 'block';
        root.classList.add('pb-rain-on'); // el vidrio tapa el fondo: las capas de fondo/auroras se apagan (modern.css)
        resize(); buildBackground(); seed();
        cancelAnimationFrame(raf); raf = 0; lastT = 0;
        if (window.pbLoop) window.pbLoop.add(frame);
        else if (!document.hidden) raf = requestAnimationFrame(frame);
    }
    function stop() {
        running = false; cancelAnimationFrame(raf); raf = 0;
        if (window.pbLoop) window.pbLoop.remove(frame);
        if (cv) cv.style.display = 'none';
        if (front) front.style.display = 'none';
        if (flashEl) flashEl.classList.remove('on');
        root.classList.remove('pb-rain-on');
    }
    window.pbRainGlass = { wants: wants, start: start, stop: stop, stats: function () { return { beads: beads.length, falling: falling.length, mode: mode(), level: lvl, glassScale: gs, frontScale: fd }; } };
})();
