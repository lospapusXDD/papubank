/* PapusBank · Modo RTX (js/core/rtx.js)
   Solo trabaja con html.pb-rtx (Personalizar → Interfaz → Rendimiento → "Modo RTX"; lo pone perf.js).
   Es para PC (en celulares/tablets táctiles no se ofrece: perf.js → pbRtxAllowed).

   Qué hace:
   - Fondo WebGL2 a pantalla completa detrás de la app: nebulosa volumétrica (ruido 3D recorrido con
     raymarching), rayos de luz, cámara que avanza despacio por la nebulosa y sigue al mouse, colores del tema,
     relámpagos que iluminan las nubes y un "pulso" de cámara al cambiar de página.
   - Partículas 3D (puntos WebGL) a varias profundidades que se apartan del mouse.
   - Tarjetas con inclinación 3D real al pasar el mouse, reflejo que sigue al cursor y borde de neón animado;
     tarjeta de saldo holográfica (iridiscencia + destello).
   - Transición de página con barrido de luz y aparición de tarjetas al llegar con el scroll.

   Rendimiento (que no haga falta una RTX 6000):
   - El trabajo pesado está en el lienzo WebGL, que no repinta el DOM. Se dibuja a resolución interna
     reducida (33-65 %) y el navegador lo amplía (la nebulosa es luz difusa: no se nota, y hasta suma "bloom").
   - Calidad automática por niveles: Ultra → Alta → Media → Baja (pasos del raymarching, octavas de ruido,
     luz volumétrica, número de partículas, resolución y cuadros por segundo). Arranca en Alta, mide los
     cuadros/s reales (cada 0.5 s al principio, luego cada 1.5 s) y baja si no llega a ~48 (dos niveles si
     va muy mal); si va sobrado sube hasta Ultra (sin volver a un nivel que ya falló).
   - Un solo requestAnimationFrame compartido (window.pbLoop). En pausa con la pestaña oculta y mientras
     se hace scroll (se queda el último cuadro: el scroll va primero).
   - Efectos del mouse: una lectura de posición por cuadro y solo transform/opacity.
   - Sin WebGL2 (o si se pierde el contexto) usa un cielo 2D sencillo. Con "reducir movimiento" del sistema,
     un solo cuadro quieto y sin inclinaciones. */
(function () {
    'use strict';
    var root = document.documentElement;
    var reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var TIERS = [
        { name: 'Baja', scale: 0.33, steps: 7, oct: 3, light: 0, pts: 260, fps: 30 },
        { name: 'Media', scale: 0.42, steps: 11, oct: 3, light: 0, pts: 520, fps: 30 },
        { name: 'Alta', scale: 0.52, steps: 16, oct: 4, light: 1, pts: 900, fps: 60 },
        { name: 'Ultra', scale: 0.65, steps: 22, oct: 4, light: 1, pts: 1500, fps: 60 }
    ];
    var cv = null, gl = null, c2 = null, mode2d = false, glFailed = false, on = false;
    var W = 0, H = 0, S = 0.5, lvl = 3, lvlCap = 3, checkT = 0, goodChecks = 0, holdUp = 0, lastT = 0, simT = 0;
    var colA = [0, .83, 1], colB = [.49, .36, 1], colAs = '#00d4ff', colBs = '#7c5cff';
    var scrollY = 0, ptrX = 0, ptrY = 0, mX = 0, mY = 0, flash = 0, flashT = 6, pulse = 0, colT = 0;

    function isRtx() { return root.classList.contains('pb-rtx'); }
    function still() { return !!(reduced && reduced.matches); }
    function rnd(a, b) { return a + Math.random() * (b - a); }
    function tier() { return TIERS[lvl]; }

    /* ── Colores del tema (--primary / --secondary) → vec3 ── */
    var probe = null;
    function toRgb(css, fb) {
        try {
            if (!probe) { probe = document.createElement('canvas').getContext('2d'); }
            probe.fillStyle = '#010203'; probe.fillStyle = css;
            var v = probe.fillStyle;
            if (v === '#010203' && css.trim().toLowerCase() !== '#010203') return fb;
            if (v.charAt(0) === '#') { var n = parseInt(v.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
            var m = v.match(/[\d.]+/g); if (m && m.length >= 3) return [m[0] / 255, m[1] / 255, m[2] / 255];
        } catch (e) {}
        return fb;
    }
    function readColors() {
        var cs = getComputedStyle(root);
        colAs = (cs.getPropertyValue('--primary') || '').trim() || '#00d4ff';
        colBs = (cs.getPropertyValue('--secondary') || '').trim() || '#7c5cff';
        colA = toRgb(colAs, [0, .83, 1]); colB = toRgb(colBs, [.49, .36, 1]);
    }

    /* ═════════════ WebGL2 ═════════════ */
    var VS_QUAD = '#version 300 es\nvoid main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}';
    var FS_NEB = [
        '#version 300 es', 'precision highp float;',
        'uniform vec2 uRes;uniform float uTime,uScroll,uFlash,uPulse;uniform vec3 uA,uB;uniform vec2 uMouse;uniform int uSteps,uOct,uLight;uniform float uBoost;',
        'out vec4 o;',
        'float h(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}',
        'float n(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);',
        ' return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),',
        '  mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}',
        'float fbm(vec3 p){float s=0.,a=.5;for(int i=0;i<5;i++){if(i>=uOct)break;s+=a*n(p);p=p*2.03+vec3(3.1,1.7,4.3);a*=.5;}return s;}',
        'void main(){',
        ' vec2 uv=(gl_FragCoord.xy-.5*uRes)/uRes.y;float t=uTime;',
        ' vec3 ro=vec3(uMouse.x*.45,uMouse.y*.3-uScroll*.0004,t*.11);',
        ' vec3 rd=normalize(vec3(uv*(1.-.3*uPulse),1.15));',
        ' float a=t*.015+uMouse.x*.06;rd.xy=mat2(cos(a),-sin(a),sin(a),cos(a))*rd.xy;',
        ' vec3 L=normalize(vec3(-.5+uMouse.x*.2,.6+uMouse.y*.15,.65));',
        ' vec3 acc=vec3(0.);float T=1.,d=.35;',
        ' for(int i=0;i<32;i++){',
        '  if(i>=uSteps||T<.03)break;',
        '  vec3 p=ro+rd*d;',
        '  float den=fbm(p*.8+vec3(0.,0.,t*.025));',
        '  den=smoothstep(.46,.84,den)*(1.-smoothstep(5.5,10.,d));',
        '  if(den>.004){',
        '   float li=.6;',
        '   if(uLight==1){float s=fbm((p+L*.4)*.8+vec3(0.,0.,t*.025));li=clamp(.2+(den-smoothstep(.46,.84,s))*2.6,0.,1.6);}',
        '   vec3 c=mix(uB,uA,clamp(.5+.5*sin(p.x*.55+p.z*.3+t*.08),0.,1.));',
        '   float vb=smoothstep(-.2,.9,sin(p.y*.7-p.z*.21+1.)*.6+sin(p.x*.4+p.z*.13)*.4);',
        '   c=mix(c,vec3(.55,.16,1.),.55*vb);c=mix(c,vec3(1.,.25,.6),.3*smoothstep(.6,1.,sin(p.z*.5+p.x*.3)));',
        '   c*=.18+1.6*li;c+=uFlash*vec3(.75,.85,1.)*2.4*den;',
        '   float al=den*(.16+.1*float(uLight));',
        '   acc+=T*al*c;T*=1.-al;',
        '  }',
        '  d+=(.24+d*.08)*(22./float(max(uSteps,1)))*.62;',
        ' }',
        ' vec2 lp=vec2(-.62+uMouse.x*.1,.45+uMouse.y*.06);vec2 dv=uv-lp;float r=length(dv);float an=atan(dv.y,dv.x);',
        ' float rays=pow(n(vec3(an*6.,t*.1,0.))*.6+n(vec3(an*15.,t*.17,3.))*.4,2.6);',
        ' acc+=(uA*.8+vec3(.3))*rays*exp(-r*1.15)*.7*(.35+.65*T);',
        ' acc+=uA*exp(-r*4.5)*.55+vec3(1.)*exp(-r*13.)*.6;',
        ' acc+=uFlash*vec3(.5,.6,.9)*.25;',
        ' acc=1.-exp(-acc*1.3*uBoost);acc=pow(acc,vec3(1.15));',
        ' float vig=clamp(1.-.55*dot(uv*.8,uv*.8),0.,1.);acc*=vig;',
        ' float al=clamp(.58+.4*(1.-T)+uFlash*.25,0.,.97);',
        ' o=vec4(acc,al);',
        '}'].join('\n');
    var VS_PTS = [
        '#version 300 es', 'precision highp float;',
        'in vec4 aP;uniform float uTime,uAspect,uScroll,uSize;uniform vec2 uMouse;out float vA;out float vC;',
        'void main(){',
        ' float z=fract(aP.z+uTime*(.012+.018*fract(aP.w*7.)));',
        ' float depth=mix(7.,.7,z);',
        ' vec3 p=vec3(aP.x*7.,aP.y*4.5,depth);',
        ' p.x+=sin(uTime*.3+aP.w*30.)*.2;p.y+=cos(uTime*.23+aP.w*20.)*.2-uScroll*.0006*(8.-depth);',
        ' vec2 q=p.xy/p.z;q.x/=uAspect;q.y=mod(q.y+1.25,2.5)-1.25;',
        ' vec2 dm=q-uMouse;float dl=length(dm*vec2(uAspect,1.));',
        ' q+=normalize(dm+vec2(1e-4))*.16*exp(-dl*dl*14.)*(.4+z);',
        ' gl_Position=vec4(q,0.,1.);',
        ' float fade=smoothstep(0.,.18,z)*smoothstep(1.,.86,z);',
        ' gl_PointSize=uSize*(1.6+10.*z*z);',
        ' vA=fade*(.3+.7*z);vC=fract(aP.w*13.);',
        '}'].join('\n');
    var FS_PTS = [
        '#version 300 es', 'precision highp float;',
        'in float vA;in float vC;uniform vec3 uA,uB;out vec4 o;',
        'void main(){vec2 c=gl_PointCoord-.5;float d2=dot(c,c);float g=exp(-d2*30.)+.3*exp(-d2*7.);if(g<.01)discard;',
        ' vec3 col=vC<.5?uA:(vC<.82?uB:vec3(1.));col=mix(col,vec3(1.),exp(-d2*90.));',
        ' o=vec4(col*g*vA,g*vA*.35);}'].join('\n');

    var pNeb = null, pPts = null, uN = {}, uP = {}, vaoPts = null, vaoQuad = null, ptsBuf = null, nPts = 0;
    function sh(type, src) {
        var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { var e = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error(e); }
        return s;
    }
    function prog(vs, fs, names) {
        var p = gl.createProgram();
        gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
        gl.bindAttribLocation(p, 0, 'aP');
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        var u = {}; for (var i = 0; i < names.length; i++) u[names[i]] = gl.getUniformLocation(p, names[i]);
        return { p: p, u: u };
    }
    function initGL() {
        if (glFailed) return false;
        try {
            gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
            if (!gl) { glFailed = true; return false; }
            var a = prog(VS_QUAD, FS_NEB, ['uRes', 'uTime', 'uScroll', 'uFlash', 'uPulse', 'uA', 'uB', 'uMouse', 'uSteps', 'uOct', 'uLight', 'uBoost']);
            pNeb = a.p; uN = a.u;
            var b = prog(VS_PTS, FS_PTS, ['uTime', 'uAspect', 'uScroll', 'uSize', 'uMouse', 'uA', 'uB']);
            pPts = b.p; uP = b.u;
            vaoQuad = gl.createVertexArray();
            vaoPts = gl.createVertexArray(); ptsBuf = gl.createBuffer();
            var max = TIERS[3].pts, data = new Float32Array(max * 4);
            for (var i = 0; i < max; i++) { data[i * 4] = rnd(-1, 1); data[i * 4 + 1] = rnd(-1, 1); data[i * 4 + 2] = Math.random(); data[i * 4 + 3] = Math.random(); }
            gl.bindVertexArray(vaoPts); gl.bindBuffer(gl.ARRAY_BUFFER, ptsBuf);
            gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
            gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
            gl.bindVertexArray(null);
            cv.addEventListener('webglcontextlost', function (e) {
                e.preventDefault(); glFailed = true;
                var was = on; stop(); if (cv && cv.parentNode) cv.parentNode.removeChild(cv); cv = null; gl = null;
                if (was) start();
            }, { once: true });
            return true;
        } catch (e) {
            glFailed = true; gl = null;
            try { console.warn('Modo RTX: WebGL2 no disponible, uso el cielo 2D', e && e.message); } catch (x) {}
            return false;
        }
    }
    function drawGL(dt) {
        var t = tier(), w = cv.width, h = cv.height;
        gl.viewport(0, 0, w, h);
        gl.disable(gl.BLEND);
        gl.useProgram(pNeb); gl.bindVertexArray(vaoQuad);
        gl.uniform2f(uN.uRes, w, h); gl.uniform1f(uN.uTime, simT); gl.uniform1f(uN.uScroll, scrollY);
        gl.uniform1f(uN.uFlash, flash); gl.uniform1f(uN.uPulse, pulse);
        gl.uniform3fv(uN.uA, colA); gl.uniform3fv(uN.uB, colB); gl.uniform2f(uN.uMouse, mX, mY);
        gl.uniform1f(uN.uBoost, [1.45, 1.2, 1, 1][lvl]); // Baja/Media: menos pasos = menos luz acumulada; se compensa sin costo
        gl.uniform1i(uN.uSteps, t.steps); gl.uniform1i(uN.uOct, t.oct); gl.uniform1i(uN.uLight, t.light);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        gl.useProgram(pPts); gl.bindVertexArray(vaoPts);
        gl.uniform1f(uP.uTime, simT); gl.uniform1f(uP.uAspect, w / h); gl.uniform1f(uP.uScroll, scrollY);
        gl.uniform1f(uP.uSize, S * 1.6); gl.uniform2f(uP.uMouse, mX, mY);
        gl.uniform3fv(uP.uA, colA); gl.uniform3fv(uP.uB, colB);
        gl.drawArrays(gl.POINTS, 0, t.pts);
        gl.bindVertexArray(null);
    }

    /* ═════════════ Cielo 2D (sin WebGL2) ═════════════ */
    var motes = [], glow = {};
    function glowSprite(col) {
        if (glow[col]) return glow[col];
        var c = document.createElement('canvas'), s = 64; c.width = c.height = s;
        var x = c.getContext('2d'), g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        try { g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, col); g.addColorStop(1, 'rgba(0,0,0,0)'); }
        catch (e) { g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(0,0,0,0)'); }
        x.fillStyle = g; x.fillRect(0, 0, s, s);
        return (glow[col] = c);
    }
    function seed2d() {
        motes = [];
        var n = [20, 30, 45, 60][lvl];
        for (var i = 0; i < n; i++) motes.push({ x: Math.random(), y: Math.random(), z: rnd(.3, 1), v: rnd(.01, .03), s: rnd(0, 6.3), c: i % 3 });
    }
    function draw2d(dt) {
        var w = cv.width, h = cv.height, t = simT, big = Math.max(w, h);
        c2.setTransform(1, 0, 0, 1, 0, 0); c2.globalCompositeOperation = 'source-over'; c2.globalAlpha = 1;
        c2.clearRect(0, 0, w, h);
        c2.fillStyle = 'rgba(3,6,16,.45)'; c2.fillRect(0, 0, w, h);
        c2.globalCompositeOperation = 'lighter';
        var B = [[colAs, .2, .25, .6, .32], [colBs, .8, .3, .55, .28], ['#a855f7', .65, .85, .6, .26], ['#ff4fd8', .25, .9, .5, .16]];
        for (var i = 0; i < B.length; i++) {
            var b = B[i], x = (b[1] + .1 * Math.sin(t * .2 + i) - mX * .03) * w, y = (b[2] + .08 * Math.cos(t * .17 + i * 2) + mY * .03) * h, r = big * b[3];
            c2.globalAlpha = b[4] + flash * .3; c2.drawImage(glowSprite(b[0]), x - r, y - r, r * 2, r * 2);
        }
        var cols = [colAs, colBs, '#ffffff'], sh = scrollY / (H || 1);
        for (var k = 0; k < motes.length; k++) {
            var m = motes[k];
            m.y -= m.v * dt; m.s += dt; if (m.y < -.05) { m.y = 1.05; m.x = Math.random(); }
            var my = ((m.y - sh * .3 * m.z) % 1.1 + 1.1) % 1.1 - .05, rr = (3 + 8 * m.z) * S * 2.4;
            c2.globalAlpha = (.3 + .5 * m.z) * (.6 + .4 * Math.sin(m.s * 1.5));
            c2.drawImage(glowSprite(cols[m.c]), (m.x + Math.sin(m.s * .5) * .01 - mX * .04 * m.z) * w - rr, my * h - rr, rr * 2, rr * 2);
        }
        c2.globalAlpha = 1; c2.globalCompositeOperation = 'source-over';
    }

    /* ═════════════ Lienzo, nivel y bucle ═════════════ */
    function resize() {
        if (!cv) return;
        W = innerWidth; H = innerHeight;
        S = (mode2d ? [0.3, 0.4, 0.5, 0.6][lvl] : tier().scale) * Math.min(window.devicePixelRatio || 1, 1.25);
        cv.width = Math.max(1, Math.round(W * S)); cv.height = Math.max(1, Math.round(H * S));
    }
    var listening = false;
    function ensure() {
        if (!cv) {
            cv = document.createElement('canvas');
            cv.id = 'pb-rtx-sky'; cv.setAttribute('aria-hidden', 'true');
            var bg = document.getElementById('pb-bg');
            if (bg && bg.parentNode === document.body) document.body.insertBefore(cv, bg.nextSibling);
            else document.body.insertBefore(cv, document.body.firstChild);
            mode2d = !initGL();
            if (mode2d) c2 = cv.getContext('2d');
        }
        if (listening) return;
        listening = true;
        addEventListener('resize', function () { if (on) { resize(); if (still()) render(0); } }, { passive: true });
        addEventListener('scroll', function () { if (on) { scrollY = window.scrollY || 0; untilt(); } }, { passive: true });
        document.addEventListener('pointermove', onPointer, { passive: true });
        document.addEventListener('pointerleave', untilt, { passive: true });
        window.addEventListener('blur', untilt);
    }
    function render(dt) { if (mode2d) draw2d(dt); else drawGL(dt); }
    function setLevel(n) {
        lvl = Math.max(0, Math.min(3, n));
        root.classList.toggle('pb-rtx-lo', lvl === 0);
        root.setAttribute('data-rtx-level', String(lvl));
        if (on) { resize(); if (mode2d) seed2d(); if (lvl >= 2) rvStart(); else rvStop(); }
        var el = document.querySelectorAll('.ps-rtx-tier');
        for (var i = 0; i < el.length; i++) el[i].textContent = TIERS[lvl].name + (mode2d ? ' (sin WebGL)' : '');
    }
    var age = 0, forced = false;
    function adapt(dt) {
        if (forced) return;
        checkT += dt; age += dt; if (holdUp > 0) holdUp -= dt;
        // Los primeros segundos mira más seguido para encontrar rápido el nivel de este equipo
        if (checkT < (age < 6 ? 0.5 : 1.5) || !window.pbLoop) return;
        checkT = 0;
        var fps = window.pbLoop.fps();
        if (fps < 48 && lvl > 0) { var nl = Math.max(0, lvl - (fps < 25 ? 2 : 1)); lvlCap = lvl - 1; setLevel(nl); goodChecks = 0; holdUp = 12; }
        else if (fps > 57 && lvl < lvlCap && holdUp <= 0) { if (++goodChecks >= 4) { setLevel(lvl + 1); goodChecks = 0; } }
    }
    function frame(t) {
        if (!on) return;
        if (!lastT) { lastT = t; return; }
        var el = (t - lastT) / 1000;
        // Mientras se hace scroll el lienzo se queda quieto (último cuadro): el scroll va primero
        if (window.__pbScrolling) { lastT = t; adapt(Math.min(.1, el)); return; }
        // Con la lluvia sobre cristal encendida (ya es una escena a pantalla completa) la nebulosa solo
        // se suma en Alta/Ultra; si el equipo no da, queda la lluvia con relámpagos.
        var hide = lvl < 2 && root.classList.contains('pb-rain-on');
        if (hide !== skyHidden) { skyHidden = hide; cv.style.display = hide ? 'none' : 'block'; }
        if (hide) { lastT = t; adapt(Math.min(.1, el)); return; }
        var cap = tier().fps;
        if (cap < 60 && el < 1 / cap - 0.004) return;
        var dt = Math.min(.05, el); lastT = t;
        simT += dt;
        colT += dt; if (colT > 3) { colT = 0; readColors(); }
        mX += (ptrX - mX) * Math.min(1, dt * 2.2); mY += (ptrY - mY) * Math.min(1, dt * 2.2);
        // Relámpagos (iluminan la nebulosa)
        flashT -= dt;
        if (flashT <= 0 && lvl > 0) { flashT = rnd(9, 22); flash = 1; flashSeq = [0.12, 0.2, 0.32]; }
        if (flash > 0) {
            flash = Math.max(0, flash - dt * 2.6);
            if (flashSeq.length && flash < 0.55) { flash = 0.8; flashSeq.shift(); }
        }
        if (pulse > 0) pulse = Math.max(0, pulse - dt * 1.6);
        render(dt);
        adapt(dt);
    }
    var flashSeq = [], skyHidden = false;

    /* ═════════════ Tarjetas: inclinación 3D, reflejo y borde de neón ═════════════ */
    var TILT_SEL = '.glass-card, .stat-card, .quick-action-btn, .bank-card, .v4-card, .pl-card, .cs-card, .tn-card';
    var spec = null, tiltEl = null, lastEv = null, ptrQueued = false;
    function onPointer(e) {
        if (!on || e.pointerType === 'touch') return;
        ptrX = e.clientX / (W || innerWidth) * 2 - 1; ptrY = -(e.clientY / (H || innerHeight) * 2 - 1);
        if (still()) return;
        lastEv = e;
        if (!ptrQueued) { ptrQueued = true; requestAnimationFrame(applyTilt); }
    }
    function untilt() {
        if (!tiltEl) return;
        tiltEl.classList.remove('pb-rtx-tilt');
        tiltEl.style.removeProperty('--rtx-rx'); tiltEl.style.removeProperty('--rtx-ry');
        if (spec && spec.parentNode) spec.parentNode.removeChild(spec);
        tiltEl = null;
    }
    function applyTilt() {
        ptrQueued = false;
        var e = lastEv; lastEv = null;
        if (!on || !e || window.__pbScrolling) return;
        var card = e.target && e.target.closest ? e.target.closest(TILT_SEL) : null;
        if (card && (!card.closest('.page') || card.closest('.modal-backdrop, .modal-overlay'))) card = null;
        if (!card) { untilt(); return; }
        if (card !== tiltEl) {
            untilt();
            tiltEl = card;
            if (getComputedStyle(card).position === 'static') card.classList.add('pb-rtx-rel');
            card.classList.add('pb-rtx-tilt');
            if (!spec) { spec = document.createElement('i'); spec.className = 'pb-rtx-spec'; spec.setAttribute('aria-hidden', 'true'); }
            card.appendChild(spec);
        }
        var r = card.getBoundingClientRect();
        var x = (e.clientX - r.left) / (r.width || 1), y = (e.clientY - r.top) / (r.height || 1);
        var max = r.width > 640 ? 2.5 : r.width > 360 ? 6 : 9;
        card.style.setProperty('--rtx-ry', ((x - .5) * max * 2).toFixed(2) + 'deg');
        card.style.setProperty('--rtx-rx', ((.5 - y) * max * 2).toFixed(2) + 'deg');
        card.style.setProperty('--rtx-lx', (x * 100).toFixed(1) + '%');
        card.style.setProperty('--rtx-ly', (y * 100).toFixed(1) + '%');
    }
    function holoOn() {
        var cards = document.querySelectorAll('.bank-card');
        for (var i = 0; i < cards.length; i++) {
            if (cards[i].querySelector(':scope > .pb-rtx-holo')) continue;
            var h = document.createElement('i'); h.className = 'pb-rtx-holo'; h.setAttribute('aria-hidden', 'true');
            cards[i].appendChild(h);
        }
    }
    function holoOff() {
        var hs = document.querySelectorAll('.pb-rtx-holo');
        for (var i = 0; i < hs.length; i++) hs[i].parentNode.removeChild(hs[i]);
    }

    /* ═════════════ Transición de página ═════════════ */
    var warp = null;
    window.addEventListener('pb-page-shown', function (e) {
        if (!on) return;
        pulse = 1;
        if (!still()) {
            if (!warp) { warp = document.createElement('div'); warp.id = 'pb-rtx-warp'; warp.setAttribute('aria-hidden', 'true'); document.body.appendChild(warp); }
            warp.classList.remove('go'); void warp.offsetWidth; warp.classList.add('go');
        }
        holoOn();
        if (io && e.detail && e.detail.page) rvObserve(e.detail.page);
    });

    /* ═════════════ Aparición de tarjetas al llegar con el scroll (Alta/Ultra) ═════════════ */
    var RV_SEL = '.glass-card, .stat-card, .v4-card, .pl-card, .cs-card, .tn-card, .ps-card, .quick-action-btn';
    var io = null, mo = null, rvPending = [], rvScheduled = false;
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
                    if (el.classList.contains('pb-rv')) {
                        el.classList.add('pb-rv-in');
                        (function (x) { setTimeout(function () { x.classList.remove('pb-rv', 'pb-rv-in'); }, 750); })(el);
                    }
                }
            }
        }, { rootMargin: '0px 0px -6% 0px', threshold: 0 });
        mo = new MutationObserver(function (muts) {
            for (var i = 0; i < muts.length; i++) {
                var add = muts[i].addedNodes;
                for (var j = 0; j < add.length; j++) if (add[j].nodeType === 1 && add[j].className !== 'pb-rtx-spec') rvPending.push(add[j]);
            }
            if (rvScheduled || !rvPending.length) return;
            rvScheduled = true;
            requestAnimationFrame(function () {
                rvScheduled = false;
                var l = rvPending; rvPending = [];
                for (var k = 0; k < l.length; k++) if (l[k].isConnected && l[k].closest('.page.active')) rvObserve(l[k]);
            });
        });
        mo.observe(document.getElementById('main-content') || document.body, { childList: true, subtree: true });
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

    /* ═════════════ Encender / apagar ═════════════ */
    function start() {
        if (on) return;
        ensure(); on = true;
        readColors();
        // Arranca en Alta y sube a Ultra si el equipo va sobrado (o baja si no da)
        lvl = 2; lvlCap = 3; age = 0; goodChecks = 0; holdUp = 0; checkT = 0; lastT = 0; flashT = rnd(4, 9); skyHidden = false;
        scrollY = window.scrollY || 0;
        setLevel(lvl); resize(); if (mode2d) seed2d();
        cv.style.display = 'block';
        holoOn();
        if (still()) { simT = 12; render(0); }
        else if (window.pbLoop) window.pbLoop.add(frame);
    }
    function stop() {
        if (!on) return;
        on = false;
        if (window.pbLoop) window.pbLoop.remove(frame);
        if (cv) cv.style.display = 'none';
        untilt(); holoOff(); rvStop();
        root.classList.remove('pb-rtx-lo'); root.removeAttribute('data-rtx-level');
    }
    function sync() { if (isRtx()) start(); else stop(); }
    window.addEventListener('pb-perf-change', sync);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', function () { if (on) { stop(); start(); } });
    window.pbRtx = {
        start: start, stop: stop,
        level: function () { return lvl; },
        flash: function () { flashT = 0; },
        // Para probar/capturar un nivel fijo: pbRtx.forceLevel(0-3); pbRtx.forceLevel(null) vuelve a automático
        forceLevel: function (n) { if (n == null) { forced = false; return; } forced = true; lvlCap = Math.max(0, Math.min(3, n)); setLevel(lvlCap); },
        tierName: function () { return on ? TIERS[lvl].name + (mode2d ? ' (sin WebGL)' : '') : ''; },
        stats: function () { return { on: on, webgl: on && !mode2d, level: lvl, tier: TIERS[lvl].name, cap: lvlCap, scale: S, canvas: cv ? cv.width + 'x' + cv.height : '', points: on && !mode2d ? tier().pts : motes.length, fps: window.pbLoop ? Math.round(window.pbLoop.fps()) : null }; }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync, { once: true });
    else sync();
})();
