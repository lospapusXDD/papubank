/* PapusBank · Estudio de personalización (js/core/personalizar.js)
   Tema + color propio, fondo, ambiente animado, interfaz y estilo de tarjeta. Se guarda en este dispositivo (localStorage). */
(function () {
    'use strict';
    const KEY = 'pb_prefs';
    const DEF = { accent: null, accent2: null, dim: 78, fx: 'none', fxAmount: 2, radius: 'soft', density: 'normal', font: 'orbitron', motion: 'full', glass: 10, card: 'cyber' };
    const P = Object.assign({}, DEF, safeParse(localStorage.getItem(KEY)));
    function safeParse(s) { try { return JSON.parse(s) || {}; } catch (e) { return {}; } }
    function save() { localStorage.setItem(KEY, JSON.stringify(P)); }
    const E = (id) => document.getElementById(id);
    const root = document.documentElement;

    const SWATCHES = ['#00d4ff', '#7c5cff', '#ff4fd8', '#ff3b5c', '#ff8a00', '#ffd23c', '#39ff88', '#00e5c0', '#b0e0e6', '#ffffff'];
    const FX = [
        { k: 'none', n: 'Ninguno', i: 'fa-ban' }, { k: 'stars', n: 'Estrellas', i: 'fa-star' }, { k: 'sakura', n: 'Sakura', i: 'fa-spa' },
        { k: 'snow', n: 'Nieve', i: 'fa-snowflake' }, { k: 'fireflies', n: 'Luciérnagas', i: 'fa-wand-magic-sparkles' }, { k: 'rain', n: 'Lluvia neón', i: 'fa-cloud-rain' },
    ];
    const CARDS = [
        { k: 'cyber', n: 'Cyber' }, { k: 'aurora', n: 'Aurora' }, { k: 'obsidian', n: 'Obsidiana' },
        { k: 'gold', n: 'Oro' }, { k: 'holo', n: 'Holográfica' }, { k: 'sakura', n: 'Sakura' }, { k: 'carbon', n: 'Carbono' },
    ];
    const hexA = (h, a) => { const x = h.replace('#', ''); const n = parseInt(x.length === 3 ? x.split('').map((c) => c + c).join('') : x, 16); return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')'; };

    // ── Aplicar ──
    function applyAccent() {
        if (P.accent) { root.style.setProperty('--primary', P.accent); root.style.setProperty('--primary-glow', hexA(P.accent, 0.4)); root.style.setProperty('--dark-border', hexA(P.accent, 0.15)); }
        if (P.accent2) { root.style.setProperty('--secondary', P.accent2); root.style.setProperty('--secondary-glow', hexA(P.accent2, 0.3)); }
    }
    function currentWallpaper() {
        const custom = localStorage.getItem('papubank_custom_wallpaper');
        if (custom) return custom;
        const t = (typeof THEMES !== 'undefined' ? THEMES : []).find((x) => x.key === localStorage.getItem('papubank_theme'));
        return t ? t.wallpaper : 'assets/wallpapers/background.jpg';
    }
    function applyBg() {
        const wp = currentWallpaper(), d = (P.dim / 100).toFixed(2);
        if (!wp) return;
        document.body.style.backgroundImage = 'linear-gradient(rgba(4, 10, 22, ' + d + '), rgba(4, 10, 22, ' + d + ')), url(\'' + wp + '\')';
        document.body.style.backgroundSize = 'cover'; document.body.style.backgroundPosition = 'center'; document.body.style.backgroundAttachment = 'fixed';
    }
    function applyUi() {
        const R = { sharp: '6px', soft: '16px', round: '26px' }[P.radius] || '16px';
        const F = { orbitron: "'Orbitron', sans-serif", inter: "'Inter', sans-serif", mono: "ui-monospace, 'SFMono-Regular', Menlo, monospace" }[P.font];
        let css = '.glass-card,.pl-card,.cs-card,.ps-card,.modal-card{border-radius:' + R + ' !important}' +
            // Vidrio: en Intermedio/Máximo/RTX el desenfoque en vivo solo va en superficies que no se desplazan
            // (ventanas emergentes y acceso); en las tarjetas que se desplazan trababa el scroll (ver modern.css).
            ':is(.modal-card,.auth-container){backdrop-filter:blur(' + P.glass + 'px) !important;-webkit-backdrop-filter:blur(' + P.glass + 'px) !important}';
        if (P.font !== 'orbitron') css += 'h1,h2,h3,.section-title,.pl-card h3,.cs-card h3,.ps-card h3{font-family:' + F + ' !important;letter-spacing:.3px}';
        if (P.density === 'compact') css += '.page-inner{padding:12px 16px !important}.glass-card{padding:12px !important}.sidebar-link{padding-top:7px !important;padding-bottom:7px !important}.grid-container{gap:10px !important}';
        if (P.motion === 'off') css += '*,*::before,*::after{animation-duration:.001ms !important;animation-iteration-count:1 !important;transition-duration:.001ms !important}';
        let st = E('pb-prefs-style'); if (!st) { st = document.createElement('style'); st.id = 'pb-prefs-style'; document.head.appendChild(st); }
        st.textContent = css;
        root.dataset.pbCard = P.card;
    }
    function applyAll() { applyAccent(); applyBg(); applyUi(); startFx(); }

    // ── Ambiente animado (canvas detrás de todo, 30 fps, se pausa en segundo plano) ──
    let cv = null, ctx = null, parts = [], raf = 0, last = 0;
    let restartAmbient = null;
    window.pbRainRestartAmbient = () => { if (restartAmbient) restartAmbient(); };
    window.addEventListener('pb-perf-change', () => { if (restartAmbient) restartAmbient(); });
    function startFx() {
        cancelAnimationFrame(raf); raf = 0;
        const off = P.fx === 'none' || P.motion === 'off' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (P.fx === 'rain' && window.pbRainGlass && window.pbRainGlass.wants()) { if (cv) cv.style.display = 'none'; window.pbRainGlass.start(); restartAmbient = startFx; return; }
        if (window.pbRainGlass) window.pbRainGlass.stop();
        if (off) { if (cv) cv.style.display = 'none'; return; }
        if (!cv) {
            cv = document.createElement('canvas'); cv.id = 'pb-ambient'; cv.setAttribute('aria-hidden', 'true');
            document.body.insertBefore(cv, document.body.firstChild); ctx = cv.getContext('2d');
            window.addEventListener('resize', size);
            document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (P.fx !== 'none') loop(0); });
        }
        cv.style.display = 'block'; size();
        const n = [0, 18, 34, 60][P.fxAmount] || 34;
        parts = Array.from({ length: n }, () => spawn(true));
        loop(0);
    }
    function size() { if (!cv) return; const r = Math.min(window.devicePixelRatio || 1, 1.5); cv.width = innerWidth * r; cv.height = innerHeight * r; cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px'; ctx.setTransform(r, 0, 0, r, 0, 0); }
    function spawn(any) {
        const W = innerWidth, H = innerHeight, k = P.fx;
        const p = { x: Math.random() * W, y: any ? Math.random() * H : -20, s: Math.random(), a: Math.random() * 6.28 };
        if (k === 'stars') { p.y = Math.random() * H; p.r = 0.6 + Math.random() * 1.6; p.vy = 0; p.vx = 0; }
        else if (k === 'sakura') { p.r = 5 + Math.random() * 6; p.vy = 0.5 + Math.random() * 0.8; p.vx = 0.3 + Math.random() * 0.6; }
        else if (k === 'snow') { p.r = 1 + Math.random() * 2.6; p.vy = 0.4 + Math.random() * 0.9; p.vx = 0; }
        else if (k === 'fireflies') { p.y = Math.random() * H; p.r = 1.5 + Math.random() * 2; p.vx = (Math.random() - 0.5) * 0.5; p.vy = (Math.random() - 0.5) * 0.5; }
        else if (k === 'rain') { p.r = 10 + Math.random() * 18; p.vy = 7 + Math.random() * 6; p.vx = -1.2; }
        return p;
    }
    function loop(t) {
        raf = requestAnimationFrame(loop);
        if (t - last < (window.__pbScrolling ? 50 : 33)) return; last = t; // ~30 fps (≈20 mientras se hace scroll)
        const W = innerWidth, H = innerHeight, k = P.fx;
        // Antes se llamaba getComputedStyle en cada frame (fuerza recalcular estilos 30 veces/s)
        if (!loop._col || t - (loop._colAt || 0) > 2000) { loop._col = getComputedStyle(root).getPropertyValue('--primary').trim() || '#00d4ff'; loop._colAt = t; }
        const col = loop._col, lite = root.classList.contains('pb-lite');
        ctx.clearRect(0, 0, W, H);
        for (let i = 0; i < parts.length; i++) {
            const p = parts[i]; p.a += 0.03;
            p.x += p.vx + (k === 'snow' ? Math.sin(p.a) * 0.3 : k === 'sakura' ? Math.sin(p.a) * 0.6 : 0); p.y += p.vy;
            if (k === 'fireflies') { p.vx += (Math.random() - 0.5) * 0.04; p.vy += (Math.random() - 0.5) * 0.04; p.vx = Math.max(-0.6, Math.min(0.6, p.vx)); p.vy = Math.max(-0.6, Math.min(0.6, p.vy)); if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) parts[i] = spawn(true); }
            else if (p.y > H + 30 || p.x > W + 30) parts[i] = spawn(false);
            ctx.save();
            if (k === 'stars') { ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(p.a + p.s * 6)); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.28); ctx.fill(); }
            else if (k === 'sakura') { ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.globalAlpha = 0.8; ctx.fillStyle = p.s > 0.5 ? '#ffb7d5' : '#ff8fc0'; ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, 6.28); ctx.fill(); }
            else if (k === 'snow') { ctx.globalAlpha = 0.75; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.28); ctx.fill(); }
            else if (k === 'fireflies') { const g = 0.4 + 0.6 * Math.abs(Math.sin(p.a * 0.7 + p.s * 5)); ctx.globalAlpha = g; if (!lite) { ctx.shadowBlur = 14; ctx.shadowColor = '#d8ff6a'; } ctx.fillStyle = '#eaff9a'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.28); ctx.fill(); }
            else if (k === 'rain') { ctx.globalAlpha = 0.45; ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.vx * 2, p.y + p.r); ctx.stroke(); }
            ctx.restore();
        }
    }

    // ── Estudio ──
    let tab = 'tema';
    function themeCards() {
        const active = localStorage.getItem('papubank_theme') || 'cyber';
        return (typeof THEMES !== 'undefined' ? THEMES : []).map((t, i) =>
            '<button class="ps-theme' + (t.key === active ? ' on' : '') + '" data-theme="' + t.key + '" style="--tp:' + t.primary + ';--ts:' + t.secondary + ';--tb:' + t.bg + ';--d:' + (i * 25) + 'ms">' +
            '<span class="ps-mock" style="background-image:linear-gradient(rgba(0,0,0,.45),rgba(0,0,0,.55)),url(\'' + encodeURI(t.wallpaper) + '\')"><i class="ps-mock-sb"></i><i class="ps-mock-card"><b></b><b></b></i><i class="ps-mock-btn"></i></span>' +
            '<span class="ps-theme-n">' + t.label + '</span></button>').join('');
    }
    function seg(name, opts, val) { return '<div class="ps-seg" data-pref="' + name + '">' + opts.map(([k, l]) => '<button data-v="' + k + '" class="' + (String(val) === String(k) ? 'on' : '') + '">' + l + '</button>').join('') + '</div>'; }
    function panel() {
        if (tab === 'tema') return '<div class="ps-card"><h3><i class="fa-solid fa-swatchbook"></i> Temas</h3><div class="ps-themes">' + themeCards() + '</div></div>' +
            '<div class="ps-card"><h3><i class="fa-solid fa-eye-dropper"></i> Tu color</h3><p class="ps-hint">Pisa el color del tema con uno tuyo.</p>' +
            '<div class="ps-row"><span>Principal</span><div class="ps-sw" data-acc="accent">' + SWATCHES.map((c) => '<button style="--c:' + c + '" data-c="' + c + '" class="' + (P.accent === c ? 'on' : '') + '"></button>').join('') + '<label class="ps-pick"><input type="color" data-acc="accent" value="' + (P.accent || '#00d4ff') + '"><i class="fa-solid fa-plus"></i></label></div></div>' +
            '<div class="ps-row"><span>Secundario</span><div class="ps-sw" data-acc="accent2">' + SWATCHES.map((c) => '<button style="--c:' + c + '" data-c="' + c + '" class="' + (P.accent2 === c ? 'on' : '') + '"></button>').join('') + '<label class="ps-pick"><input type="color" data-acc="accent2" value="' + (P.accent2 || '#00ffaa') + '"><i class="fa-solid fa-plus"></i></label></div></div>' +
            '<button class="ps-ghost" id="ps-acc-reset"><i class="fa-solid fa-rotate-left"></i> Usar los colores del tema</button></div>';
        if (tab === 'fondo') return '<div class="ps-card"><h3><i class="fa-solid fa-image"></i> Fondo</h3><div class="ps-bgprev" style="background-image:linear-gradient(rgba(4,10,22,' + (P.dim / 100) + '),rgba(4,10,22,' + (P.dim / 100) + ')),url(\'' + currentWallpaper() + '\')"><span>Así se ve detrás de tus tarjetas</span></div>' +
            '<div class="ps-row"><span>Oscurecer</span><input type="range" min="40" max="95" value="' + P.dim + '" data-range="dim"><b>' + P.dim + '%</b></div>' +
            '<div class="ps-btns"><input type="file" id="ps-wp" accept="image/*" hidden><button class="ps-main" onclick="document.getElementById(\'ps-wp\').click()"><i class="fa-solid fa-upload"></i> Subir mi fondo</button><button class="ps-ghost" id="ps-wp-clear"><i class="fa-solid fa-xmark"></i> Quitar el mío</button></div></div>';
        if (tab === 'ambiente') return '<div class="ps-card"><h3><i class="fa-solid fa-wand-magic-sparkles"></i> Ambiente animado</h3><p class="ps-hint">Partículas suaves detrás de la app. Se pausan solas cuando no estás mirando.</p><div class="ps-fx">' +
            FX.map((f) => '<button class="ps-fxb ' + (P.fx === f.k ? 'on' : '') + '" data-fx="' + f.k + '"><i class="fa-solid ' + f.i + '"></i><span>' + f.n + '</span></button>').join('') + '</div>' +
            '<div class="ps-row"><span>Cantidad</span>' + seg('fxAmount', [[1, 'Poca'], [2, 'Normal'], [3, 'Mucha']], P.fxAmount) + '</div></div>';
        if (tab === 'interfaz') return '<div class="ps-card"><h3><i class="fa-solid fa-sliders"></i> Interfaz</h3>' +
            '<div class="ps-row"><span>Esquinas</span>' + seg('radius', [['sharp', 'Rectas'], ['soft', 'Suaves'], ['round', 'Redondas']], P.radius) + '</div>' +
            '<div class="ps-row"><span>Densidad</span>' + seg('density', [['normal', 'Cómoda'], ['compact', 'Compacta']], P.density) + '</div>' +
            '<div class="ps-row"><span>Títulos</span>' + seg('font', [['orbitron', 'Futurista'], ['inter', 'Limpia'], ['mono', 'Hacker']], P.font) + '</div>' +
            '<div class="ps-row"><span>Animaciones</span>' + seg('motion', [['full', 'Todas'], ['off', 'Apagadas']], P.motion) + '</div>' +
            '<div class="ps-row ps-row-perf"><span>Rendimiento</span><div class="ps-seg ps-perf">' +
                [['lite', 'Mega optimizado'], ['mid', 'Intermedio'], ['rich', 'Máximo'], ['rtx', 'Modo RTX']].filter(function (m) { return m[0] !== 'rtx' || !window.pbRtxAllowed || window.pbRtxAllowed(); }).map(function (m) { return '<button data-perf="' + m[0] + '"' + (m[0] === 'rtx' ? ' title="Lo más bonito. Pensado para PC (calidad automática según tu equipo)"' : '') + ' class="' + ((window.pbMode ? window.pbMode() : 'mid') === m[0] ? 'on' : '') + '">' + (m[0] === 'rtx' ? '<span class="ps-rtx-chip">RTX</span>' : '') + m[1] + '</button>'; }).join('') + '</div></div>' +
            ((!window.pbRtxAllowed || window.pbRtxAllowed()) ? '<div class="ps-rtx-prev"><div class="ps-rtx-prev-art" aria-hidden="true"><i></i><i></i><i></i></div><div class="ps-rtx-prev-txt"><b><span class="ps-rtx-chip">RTX</span>Modo RTX · solo PC</b>Nebulosa 3D en tiempo real (WebGL), partículas 3D que reaccionan al mouse, tarjetas con inclinación 3D y reflejo, saldo holográfico, relámpagos y transiciones de luz. Calidad automática según tu equipo' + ((window.pbRtx && window.pbRtx.tierName && window.pbRtx.tierName()) ? ': ahora <em class="ps-rtx-tier">' + window.pbRtx.tierName() + '</em>' : '') + '.</div></div>' : '') +
            '<p class="ps-hint"><b>Mega optimizado</b>: casi sin animaciones, sin desenfoques y con efectos mínimos; limpio y muy ligero. <b>Intermedio</b>: vidrio, animaciones y transiciones, pensado para ir fluido en celulares de gama media. <b>Máximo</b>: todo al máximo (vidrio, fondos animados, entradas, efectos al pasar o pulsar, partículas). <b>Modo RTX</b> (solo PC): lo más espectacular, con gráficos 3D en tiempo real; se ajusta solo para ir fluido. Si no eliges, se escoge solo según tu equipo. Tu elección se guarda en este dispositivo.</p>' +
            '<div class="ps-row"><span>Vidrio</span><input type="range" min="0" max="24" value="' + P.glass + '" data-range="glass"><b>' + P.glass + 'px</b></div></div>';
        if (window.PBStudioPlus && window.PBStudioPlus.has(tab)) return window.PBStudioPlus.panel(tab);
        if (tab === 'tarjeta') return (window.PBStudioPlus ? window.PBStudioPlus.extra('tarjeta') : '') + '<div class="ps-card"><h3><i class="fa-solid fa-credit-card"></i> Tu tarjeta</h3><p class="ps-hint">Cambia el diseño de la tarjeta del Dashboard.</p><div class="ps-cards">' +
            CARDS.map((c) => '<button class="ps-cardopt ' + (P.card === c.k ? 'on' : '') + '" data-card="' + c.k + '"><span class="ps-cc" data-pb-card="' + c.k + '"><i class="ps-cc-chip"></i><b>PAPUSBANK</b><em>•••• 4242</em></span><span>' + c.n + '</span></button>').join('') + '</div></div>';
        return '';
    }
    function preview() {
        const nick = (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || 'Papu';
        const bal = (typeof bankAccount !== 'undefined' && bankAccount && bankAccount.balance) || 0;
        return '<div class="ps-live"><div class="ps-live-t">Vista previa</div><div class="ps-cc ps-cc-big" data-pb-card="' + P.card + '"><i class="ps-cc-chip"></i><b>PAPUSBANK</b><strong>' + (typeof formatMoney === 'function' ? formatMoney(bal) : bal + ' PPC') + '</strong><em>' + String(nick).toUpperCase().replace(/[<>&"]/g, '') + '</em></div>' +
            '<div class="ps-live-ui"><span class="ps-l-btn">Botón</span><span class="ps-l-chip">Etiqueta</span><span class="ps-l-bar"><i></i></span></div></div>';
    }
    function render() {
        const page = E('page-themes'); if (!page) return;
        const inner = page.querySelector('.page-inner');
        inner.innerHTML = '<div class="ps-wrap"><div class="ps-head"><div><div class="ps-kicker">Estudio</div><h2>Personaliza tu PapusBank</h2><p>Todo cambia al instante. Se guarda en este dispositivo.</p></div>' +
            '<button class="ps-ghost" id="ps-reset"><i class="fa-solid fa-rotate-left"></i> Restablecer</button></div>' +
            '<div class="ps-tabs" role="tablist">' + [['tema', 'fa-palette', 'Tema'], ['fondo', 'fa-image', 'Fondo'], ['ambiente', 'fa-wand-magic-sparkles', 'Ambiente'], ['interfaz', 'fa-sliders', 'Interfaz'], ['tarjeta', 'fa-credit-card', 'Tarjeta']].concat(window.PBStudioPlus ? window.PBStudioPlus.tabs() : [])
                .map(([k, i, n]) => '<button role="tab" data-tab="' + k + '" class="' + (tab === k ? 'on' : '') + '"><i class="fa-solid ' + i + '"></i><span>' + n + '</span></button>').join('') + '<i class="ps-tab-ink"></i></div>' +
            '<div class="ps-body"><div class="ps-panel" id="ps-panel">' + panel() + '</div>' + preview() + '</div></div>';
        moveInk(); wire(inner);
    }
    function moveInk() { const on = document.querySelector('.ps-tabs button.on'), ink = document.querySelector('.ps-tab-ink'); if (on && ink) { ink.style.width = on.offsetWidth + 'px'; ink.style.transform = 'translateX(' + on.offsetLeft + 'px)'; } }
    function refresh() { const p = E('ps-panel'); if (!p) return; const y = window.scrollY; render(); window.scrollTo(0, y); }
    function wire(el) {
        if (window.PBStudioPlus) window.PBStudioPlus.wire(el, tab, refresh);
        el.querySelectorAll('.ps-tabs button').forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(); });
        el.querySelectorAll('.ps-theme').forEach((b) => b.onclick = () => { if (typeof applyTheme === 'function') applyTheme(b.dataset.theme); P.accent = null; P.accent2 = null; save(); applyAll(); refresh(); });
        el.querySelectorAll('.ps-sw button').forEach((b) => b.onclick = () => { P[b.parentElement.dataset.acc] = b.dataset.c; save(); applyAccent(); refresh(); });
        el.querySelectorAll('.ps-pick input').forEach((i) => i.oninput = () => { P[i.dataset.acc] = i.value; save(); applyAccent(); });
        el.querySelectorAll('.ps-pick input').forEach((i) => i.onchange = refresh);
        const ar = E('ps-acc-reset'); if (ar) ar.onclick = () => { P.accent = null; P.accent2 = null; save(); if (typeof loadSavedTheme === 'function') loadSavedTheme(); applyAll(); refresh(); };
        el.querySelectorAll('[data-range]').forEach((r) => { r.oninput = () => { P[r.dataset.range] = +r.value; r.nextElementSibling.textContent = r.value + (r.dataset.range === 'dim' ? '%' : 'px'); save(); r.dataset.range === 'dim' ? applyBg() : applyUi(); const bp = el.querySelector('.ps-bgprev'); if (bp && r.dataset.range === 'dim') bp.style.backgroundImage = 'linear-gradient(rgba(4,10,22,' + (P.dim / 100) + '),rgba(4,10,22,' + (P.dim / 100) + ')),url(\'' + currentWallpaper() + '\')'; }; });
        el.querySelectorAll('.ps-perf button').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); if (window.pbSetMode) window.pbSetMode(b.dataset.perf); else if (window.pbSetLite) window.pbSetLite(b.dataset.perf === 'lite'); refresh(); });
        el.querySelectorAll('.ps-seg:not(.ps-perf) button').forEach((b) => b.onclick = () => { const k = b.parentElement.dataset.pref; P[k] = isNaN(+b.dataset.v) ? b.dataset.v : +b.dataset.v; save(); applyUi(); if (k === 'fxAmount' || k === 'motion') startFx(); refresh(); });
        el.querySelectorAll('.ps-fxb').forEach((b) => b.onclick = () => { P.fx = b.dataset.fx; save(); startFx(); refresh(); });
        el.querySelectorAll('.ps-cardopt').forEach((b) => b.onclick = () => { P.card = b.dataset.card; save(); applyUi(); refresh(); });
        const wp = E('ps-wp'); if (wp) wp.onchange = () => { if (typeof uploadCustomWallpaper === 'function') { uploadCustomWallpaper(wp); setTimeout(() => { applyBg(); refresh(); }, 400); } };
        const wc = E('ps-wp-clear'); if (wc) wc.onclick = () => { if (typeof clearCustomWallpaper === 'function') clearCustomWallpaper(); applyAll(); refresh(); };
        const rs = E('ps-reset'); if (rs) rs.onclick = () => { Object.assign(P, DEF); save(); ['--primary', '--secondary', '--primary-glow', '--secondary-glow', '--dark-border', '--dark-bg'].forEach((v) => root.style.removeProperty(v)); localStorage.removeItem('papubank_theme'); if (typeof loadSavedTheme === 'function') loadSavedTheme(); applyAll(); refresh(); };
    }

    // ── Enganches ──
    const _apply = window.applyTheme;
    if (typeof _apply === 'function') window.applyTheme = function () { _apply.apply(this, arguments); applyAccent(); applyBg(); };
    const _load = window.loadSavedTheme;
    if (typeof _load === 'function') window.loadSavedTheme = function () { _load.apply(this, arguments); applyAccent(); applyBg(); };
    window.loadThemesPage = render;
    // Reto 3: lo usa js/core/personalizar-plus.js (cuenta, estilos guardados, tarjeta con foto)
    window.PBStudio = {
        get: () => Object.assign({}, P),
        set: (next) => { Object.assign(P, DEF, next || {}); save(); applyAll(); },
        DEF: Object.assign({}, DEF),
        applyAll: () => applyAll(),
        refresh: () => refresh(),
        cardPreviewHTML: () => preview()
    };
    window.addEventListener('resize', moveInk);
    const _show = window.showPage;
    window.showPage = function (id) {
        _show.apply(this, arguments);
        if (id === 'themes') { const t = E('page-header-title'); if (t) t.innerHTML = '<i class="fa-solid fa-palette"></i> Personalizar'; }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyAll); else applyAll();
})();
