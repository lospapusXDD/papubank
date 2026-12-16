/* PapusBank · Lluvia con física sobre "cristal" empañado (js/core/rain-glass.js)
   Solo se usa en Intermedio (html.pb-mid) y Máximo (html.pb-rich) cuando Personalizar → Ambiente = Lluvia.
   En Mega optimizado (html.pb-lite) se queda la lluvia simple de siempre (personalizar.js).

   Qué simula:
   - Gotas de fondo que caen con gravedad y viento (rachas).
   - Gotas en el "vidrio": se quedan pegadas, crecen con la llovizna, y al pasar cierto tamaño
     empiezan a resbalar (acelerando con la gravedad), zigzaguean, chocan y se juntan con otras,
     dejando un rastro que se va secando. Al chocar con el borde inferior salen salpicaduras.
   - Fondo empañado (borroso) que las gotas "limpian"/refractan al pasar.
   - Intermedio: menos gotas, menos resolución (DPR ≤ 1) y sin refracción fina.
   - Máximo: más gotas, más resolución (DPR ≤ 1.75), gotas con refracción y reflejo.
   Rendimiento: requestAnimationFrame, se pausa con la pestaña oculta, lienzos fuera de pantalla reutilizados. */
(function () {
    'use strict';
    var root = document.documentElement;
    var cv = null, ctx = null, front = null, fctx = null, running = false, raf = 0, lastT = 0;
    var W = 0, H = 0, dpr = 1, Q = null;
    var bgClear = null, bgFog = null, trail = null, tctx = null, dropsCv = null, dctx = null, dropSprite = null;
    var falling = [], beads = [], splashes = [];
    var wind = 0, windTarget = 0, fogTimer = 0;

    function mode() { return window.pbMode ? window.pbMode() : (root.classList.contains('pb-rich') ? 'rich' : root.classList.contains('pb-mid') ? 'mid' : 'lite'); }
    function wants() { var m = mode(); return m === 'mid' || m === 'rich'; }
    function quality() {
        var m = mode();
        var area = innerWidth * innerHeight;
        if (m === 'rich') return { dpr: Math.min(devicePixelRatio || 1, 1.75), falling: Math.round(Math.min(260, area / 5200)), beads: Math.round(Math.min(420, area / 3400)), refract: true, trails: true, spawn: 2.2 };
        return { dpr: Math.min(devicePixelRatio || 1, 1), falling: Math.round(Math.min(110, area / 11000)), beads: Math.round(Math.min(170, area / 8000)), refract: false, trails: true, spawn: 1.1 };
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
            if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
            else if (running && !raf) { lastT = 0; raf = requestAnimationFrame(frame); }
        });
        window.addEventListener('pb-perf-change', function () {
            if (!running) return;
            if (!wants()) { stop(); if (window.pbRainRestartAmbient) window.pbRainRestartAmbient(); }
            else { Q = quality(); resize(); buildBackground(); seed(); }
        });
    }
    function resize() {
        dpr = Q.dpr; W = innerWidth; H = innerHeight;
        [cv, front, trail, dropsCv, bgClear, bgFog].forEach(function (c) { c.width = Math.max(1, Math.round(W * dpr)); c.height = Math.max(1, Math.round(H * dpr)); });
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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
        var max = mode() === 'rich';
        // Nítido (lo que se ve a través de las gotas): un poco más claro y saturado
        var cc = bgClear.getContext('2d');
        paintCover(bgClear, img);
        cc.fillStyle = 'rgba(4, 10, 22, .28)'; cc.fillRect(0, 0, bgClear.width, bgClear.height);
        // Empañado: borroso + velo lechoso
        var fc = bgFog.getContext('2d');
        fc.setTransform(1, 0, 0, 1, 0, 0); fc.clearRect(0, 0, bgFog.width, bgFog.height);
        var blur = Math.round((max ? 11 : 7) * dpr);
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
                tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                var tr = b.r * rnd(.22, .4);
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
        dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        dctx.fillStyle = '#fff';
        var i, b;
        for (i = 0; i < beads.length; i++) {
            b = beads[i];
            dctx.beginPath();
            if (b.moving) { dctx.ellipse(b.x, b.y, b.r * .92, b.r * 1.18, 0, 0, 6.2832); }
            else dctx.arc(b.x, b.y, b.r, 0, 6.2832);
            dctx.fill();
        }

        // Fondo empañado
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(bgFog, 0, 0);
        // Zonas limpias: fondo nítido recortado por la máscara
        var m = tmpMask(dropsCv);
        ctx.drawImage(m, 0, 0);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        fctx.setTransform(1, 0, 0, 1, 0, 0); fctx.clearRect(0, 0, front.width, front.height); fctx.setTransform(dpr, 0, 0, dpr, 0, 0);        // Volumen de las gotas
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
    var maskCv = null;
    function tmpMask(mask) {
        if (!maskCv) maskCv = document.createElement('canvas');
        if (maskCv.width !== bgClear.width || maskCv.height !== bgClear.height) { maskCv.width = bgClear.width; maskCv.height = bgClear.height; }
        var c = maskCv.getContext('2d');
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.globalCompositeOperation = 'source-over';
        c.clearRect(0, 0, maskCv.width, maskCv.height);
        c.drawImage(bgClear, 0, 0);
        c.globalCompositeOperation = 'destination-in';
        c.drawImage(mask, 0, 0);
        c.globalCompositeOperation = 'source-over';
        return maskCv;
    }

    function frame(t) {
        raf = 0;
        if (!running) return;
        if (!lastT) lastT = t;
        var dt = Math.min(.05, (t - lastT) / 1000); lastT = t;
        fogTimer += dt;
        if (fogTimer > 4) { fogTimer = 0; var u = wallUrl(); if (u !== buildBackground._url) buildBackground(); }
        step(dt); draw(dt);
        raf = requestAnimationFrame(frame);
    }
    function start() {
        if (!wants()) return;
        ensure(); running = true; Q = quality();
        cv.style.display = 'block'; front.style.display = 'block';
        resize(); buildBackground(); seed();
        cancelAnimationFrame(raf); lastT = 0;
        if (!document.hidden) raf = requestAnimationFrame(frame);
    }
    function stop() {
        running = false; cancelAnimationFrame(raf); raf = 0;
        if (cv) cv.style.display = 'none';
        if (front) front.style.display = 'none';
    }
    window.pbRainGlass = { wants: wants, start: start, stop: stop, stats: function () { return { beads: beads.length, falling: falling.length, mode: mode(), dpr: dpr }; } };
})();
