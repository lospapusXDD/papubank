/* PapusBank · Tragaperras "Papu Slots" (js/social/casino.js)
   El servidor hace TODO: valida la apuesta, tira el RNG, mueve el saldo de forma atómica.
   Este archivo solo dibuja los carretes con lo que el servidor responde. */
(function () {
    'use strict';
    const API = '/v3/casino/slots';
    const SYMS = ['cherry', 'bell', 'bar', 'gem', 'seven', 'papu'];
    const SYM_NAME = { cherry: 'Cereza', bell: 'Campana', bar: 'BAR', gem: 'Diamante', seven: 'Siete', papu: 'Papu Coin' };
    const CHIPS = [10, 100, 1000, 10000, 100000, 250000];
    const CELL = () => (window.innerWidth <= 600 ? 76 : 104);

    // ── Símbolos dibujados a mano (SVG) ──
    const SVG = {
        cherry: '<svg viewBox="0 0 64 64"><defs><radialGradient id="cgA" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ff9aa8"/><stop offset=".45" stop-color="#ff2d55"/><stop offset="1" stop-color="#8a0a2a"/></radialGradient></defs><path d="M22 40C24 26 30 14 44 8" stroke="#3fbf5f" stroke-width="3.5" fill="none" stroke-linecap="round"/><path d="M42 42C42 28 42 18 44 8" stroke="#3fbf5f" stroke-width="3.5" fill="none" stroke-linecap="round"/><path d="M44 8c8-2 13 1 15 6-8 3-14 1-15-6z" fill="#46d46b"/><circle cx="21" cy="44" r="13" fill="url(#cgA)"/><circle cx="43" cy="46" r="13" fill="url(#cgA)"/><ellipse cx="16.5" cy="39.5" rx="3.5" ry="2.2" fill="#fff" opacity=".7" transform="rotate(-30 16.5 39.5)"/><ellipse cx="38.5" cy="41.5" rx="3.5" ry="2.2" fill="#fff" opacity=".7" transform="rotate(-30 38.5 41.5)"/></svg>',
        bell: '<svg viewBox="0 0 64 64"><defs><linearGradient id="bgA" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff2a8"/><stop offset=".5" stop-color="#ffc400"/><stop offset="1" stop-color="#b87400"/></linearGradient></defs><path d="M32 6a4 4 0 0 1 4 4v2c9 2 14 10 14 20v8l6 8v2H8v-2l6-8v-8c0-10 5-18 14-20v-2a4 4 0 0 1 4-4z" fill="url(#bgA)"/><path d="M22 20c-4 4-5 9-5 15" stroke="#fff" stroke-width="3" fill="none" opacity=".55" stroke-linecap="round"/><path d="M26 52a6 6 0 0 0 12 0z" fill="#d68a00"/></svg>',
        bar: '<svg viewBox="0 0 64 64"><defs><linearGradient id="brA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3f58"/><stop offset="1" stop-color="#14172a"/></linearGradient></defs><rect x="4" y="16" width="56" height="32" rx="6" fill="url(#brA)" stroke="#00e5ff" stroke-width="2.5"/><rect x="8" y="20" width="48" height="24" rx="3" fill="none" stroke="#00e5ff" stroke-opacity=".35"/><text x="32" y="40" text-anchor="middle" font-family="Orbitron,Arial Black,sans-serif" font-weight="900" font-size="19" fill="#00e5ff" letter-spacing="2">BAR</text></svg>',
        gem: '<svg viewBox="0 0 64 64"><defs><linearGradient id="gmA" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d6fbff"/><stop offset=".4" stop-color="#38d9ff"/><stop offset="1" stop-color="#0a6fd6"/></linearGradient></defs><path d="M16 8h32l12 16-28 34L4 24z" fill="url(#gmA)"/><path d="M4 24h56M22 24l10 34 10-34M16 8l6 16 10-16 10 16 6-16" stroke="#fff" stroke-opacity=".7" stroke-width="1.6" fill="none"/><path d="M22 24l10-16 10 16z" fill="#fff" opacity=".35"/></svg>',
        seven: '<svg viewBox="0 0 64 64"><defs><linearGradient id="svA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8a8a"/><stop offset=".55" stop-color="#ff1e3c"/><stop offset="1" stop-color="#8c0014"/></linearGradient></defs><text x="32" y="53" text-anchor="middle" font-family="Orbitron,Arial Black,sans-serif" font-weight="900" font-size="58" fill="url(#svA)" stroke="#ffd166" stroke-width="2.5" paint-order="stroke">7</text></svg>',
        papu: '<svg viewBox="0 0 64 64"><defs><radialGradient id="ppA" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#fff7c2"/><stop offset=".5" stop-color="#ffd23c"/><stop offset="1" stop-color="#c47a00"/></radialGradient></defs><circle cx="32" cy="32" r="27" fill="url(#ppA)" stroke="#fff2a8" stroke-width="2"/><circle cx="32" cy="32" r="20" fill="none" stroke="#a85f00" stroke-width="2" stroke-dasharray="3 3"/><text x="32" y="42" text-anchor="middle" font-family="Orbitron,Arial Black,sans-serif" font-weight="900" font-size="28" fill="#8a4b00">P</text></svg>',
    };
    const symEl = (k, extra) => '<div class="cs-sym' + (extra ? ' ' + extra : '') + '" data-s="' + k + '">' + SVG[k] + '</div>';
    const rnd = () => SYMS[Math.floor(Math.random() * SYMS.length)];
    const fmtN = (n) => Number(n).toLocaleString('en-US');
    const E = (id) => document.getElementById(id);

    const S = { info: null, bet: 100, busy: false, auto: 0, turbo: false, sound: localStorage.getItem('pb_casino_mute') !== '1', reels: ['seven', 'cherry', 'gem'], inited: false, last: null };

    // ── Sonido sintetizado (sin archivos) ──
    let actx = null;
    function beep(freq, dur, type, vol, delay) {
        if (!S.sound) return;
        try {
            actx = actx || new (window.AudioContext || window.webkitAudioContext)();
            const t = actx.currentTime + (delay || 0), o = actx.createOscillator(), g = actx.createGain();
            o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
            g.gain.setValueAtTime(vol || 0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
        } catch (e) { /* sin audio */ }
    }
    const sfx = {
        tick: () => beep(180, 0.07, 'square', 0.04),
        stop: (i) => beep(240 + i * 60, 0.12, 'triangle', 0.07),
        win: (big) => (big ? [523, 659, 784, 1047, 1319] : [523, 659, 784]).forEach((f, i) => beep(f, 0.18, 'sine', 0.07, i * 0.09)),
        lose: () => beep(130, 0.22, 'sawtooth', 0.03),
    };

    function nick() { return (typeof currentUser !== 'undefined' && currentUser && currentUser.nick) || ''; }
    function bal() { return (typeof bankAccount !== 'undefined' && bankAccount && Number(bankAccount.balance)) || 0; }
    function setBal(v) {
        try { bankAccount.balance = v; if (typeof updateBalanceDisplays === 'function') updateBalanceDisplays(); } catch (e) {}
        const el = E('cs-balance'); if (el) countTo(el, v);
    }
    function countTo(el, to) {
        const from = Number(el.dataset.v || 0); el.dataset.v = to;
        if (from === to || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmtN(to); return; }
        const t0 = performance.now(), D = 600;
        (function f(t) { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); el.textContent = fmtN(Math.round(from + (to - from) * e)); if (k < 1) requestAnimationFrame(f); })(t0);
    }

    // ── Construcción de la página ──
    function build() {
        const root = document.querySelector('#page-casino .page-inner');
        if (!root) return;
        root.innerHTML =
            '<div class="cs-wrap">' +
            '<div class="cs-main">' +
              '<div class="cs-cabinet" id="cs-cabinet">' +
                '<div class="cs-marquee"><div class="cs-bulbs" id="cs-bulbs"></div><h2 class="cs-title"><span>PAPU</span> SLOTS</h2><div class="cs-bulbs cs-bulbs-b" id="cs-bulbs2"></div></div>' +
                '<div class="cs-window">' +
                  '<div class="cs-arrow cs-arrow-l"></div><div class="cs-arrow cs-arrow-r"></div>' +
                  '<div class="cs-reels" id="cs-reels">' + [0, 1, 2].map((i) => '<div class="cs-reel" data-i="' + i + '"><div class="cs-strip"></div></div>').join('') + '</div>' +
                  '<div class="cs-payline" id="cs-payline"></div><div class="cs-glass"></div>' +
                  '<div class="cs-bigwin" id="cs-bigwin" aria-live="polite"></div>' +
                '</div>' +
                '<div class="cs-hud">' +
                  '<div class="cs-stat"><span>SALDO</span><b id="cs-balance" data-v="0">0</b></div>' +
                  '<div class="cs-stat"><span>APUESTA</span><b id="cs-bet-show">100</b></div>' +
                  '<div class="cs-stat cs-stat-win"><span>PREMIO</span><b id="cs-win">0</b></div>' +
                '</div>' +
                '<div class="cs-controls">' +
                  '<div class="cs-chips" id="cs-chips"></div>' +
                  '<div class="cs-betrow">' +
                    '<button class="cs-mini" id="cs-minus" aria-label="Bajar apuesta">−</button>' +
                    '<input id="cs-bet-input" class="cs-input" inputmode="numeric" aria-label="Apuesta en PPC" value="100">' +
                    '<button class="cs-mini" id="cs-plus" aria-label="Subir apuesta">+</button>' +
                    '<button class="cs-mini cs-max" id="cs-max">MAX</button>' +
                  '</div>' +
                  '<div class="cs-actions">' +
                    '<button class="cs-toggle" id="cs-auto" title="Giro automático"><i class="fa-solid fa-rotate"></i> Auto</button>' +
                    '<button class="cs-spin" id="cs-spin"><span>GIRAR</span><small>espacio</small></button>' +
                    '<button class="cs-toggle" id="cs-turbo" title="Modo turbo"><i class="fa-solid fa-bolt"></i> Turbo</button>' +
                  '</div>' +
                  '<div class="cs-msg" id="cs-msg" role="status"></div>' +
                '</div>' +
              '</div>' +
              '<div class="cs-foot"><i class="fa-solid fa-shield-halved"></i> Cada giro lo tira el <b>servidor</b> con un generador criptográfico. Tu saldo nunca puede quedar en negativo. <button class="cs-link" id="cs-sound"></button></div>' +
            '</div>' +
            '<aside class="cs-side">' +
              '<div class="cs-card"><h3><i class="fa-solid fa-table-list"></i> Tabla de premios</h3><div id="cs-paytable"></div><div class="cs-rtp" id="cs-rtp"></div></div>' +
              '<div class="cs-card"><h3><i class="fa-solid fa-chart-simple"></i> Tus números</h3><div id="cs-stats" class="cs-stats"></div></div>' +
              '<div class="cs-card"><h3><i class="fa-solid fa-trophy"></i> Premios gordos</h3><div id="cs-recent" class="cs-recent"><div class="cs-empty">Cargando…</div></div></div>' +
            '</aside>' +
            '</div>';
        const bulbs = Array.from({ length: 22 }, (_, i) => '<i style="--d:' + (i % 2 ? '.45s' : '0s') + '"></i>').join('');
        E('cs-bulbs').innerHTML = bulbs; E('cs-bulbs2').innerHTML = bulbs;
        E('cs-chips').innerHTML = CHIPS.map((c) => '<button class="cs-chip" data-c="' + c + '">' + (c >= 1000 ? c / 1000 + 'K' : c) + '</button>').join('');
        E('cs-chips').addEventListener('click', (e) => { const b = e.target.closest('.cs-chip'); if (b) setBet(+b.dataset.c); });
        E('cs-minus').onclick = () => setBet(stepBet(-1));
        E('cs-plus').onclick = () => setBet(stepBet(1));
        E('cs-max').onclick = () => setBet(Math.min(S.info ? S.info.maxBet : 250000, Math.floor(bal())));
        E('cs-bet-input').addEventListener('change', (e) => setBet(parseInt(String(e.target.value).replace(/\D/g, ''), 10) || 0));
        E('cs-spin').onclick = () => spin();
        E('cs-auto').onclick = toggleAuto;
        E('cs-turbo').onclick = () => { S.turbo = !S.turbo; E('cs-turbo').classList.toggle('on', S.turbo); };
        E('cs-sound').onclick = () => { S.sound = !S.sound; localStorage.setItem('pb_casino_mute', S.sound ? '0' : '1'); paintSound(); if (S.sound) sfx.stop(1); };
        paintSound();
        S.reels.forEach((s, i) => paintReel(i, [rnd(), s, rnd()]));
        setBet(S.bet);
        S.inited = true;
    }
    function paintSound() { const b = E('cs-sound'); if (b) b.innerHTML = S.sound ? '<i class="fa-solid fa-volume-high"></i> Sonido' : '<i class="fa-solid fa-volume-xmark"></i> Silencio'; }
    function paintReel(i, col) { const st = document.querySelector('#cs-reels .cs-reel[data-i="' + i + '"] .cs-strip'); st.style.transition = 'none'; st.style.transform = 'translateY(0)'; st.classList.remove('loop'); st.innerHTML = col.map((k) => symEl(k)).join(''); }

    function stepBet(dir) {
        const v = S.bet; const steps = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000];
        if (dir > 0) return steps.find((x) => x > v) || steps[steps.length - 1];
        return [...steps].reverse().find((x) => x < v) || steps[0];
    }
    function setBet(v) {
        const min = S.info ? S.info.minBet : 10, max = S.info ? S.info.maxBet : 250000;
        v = Math.max(min, Math.min(max, Math.floor(v) || min));
        S.bet = v;
        E('cs-bet-input').value = v; E('cs-bet-show').textContent = fmtN(v);
        document.querySelectorAll('.cs-chip').forEach((c) => c.classList.toggle('on', +c.dataset.c === v));
        paintSpinState();
    }
    function paintSpinState() {
        const b = E('cs-spin'); if (!b) return;
        const poor = bal() < S.bet;
        b.disabled = S.busy || poor;
        b.classList.toggle('busy', S.busy);
        const m = E('cs-msg');
        if (!S.busy && poor) m.textContent = 'Saldo insuficiente para esa apuesta';
        else if (!S.busy && m.textContent === 'Saldo insuficiente para esa apuesta') m.textContent = '';
    }

    // ── Datos del servidor ──
    async function loadInfo() {
        try {
            S.info = await apiFetch('GET', API + '/info');
            const i = S.info;
            setBal(i.balance);
            E('cs-paytable').innerHTML =
                SYMS.slice().reverse().map((k) => '<div class="cs-pay"><div class="cs-pay-s">' + symEl(k) + symEl(k) + symEl(k) + '</div><b>x' + i.paytable.three[k] + '</b></div>').join('') +
                '<div class="cs-pay"><div class="cs-pay-s">' + symEl('cherry') + symEl('cherry') + '<div class="cs-sym cs-any">·</div></div><b>x' + i.paytable.twoCherry + '</b></div>' +
                '<div class="cs-pay"><div class="cs-pay-s">' + symEl('cherry') + '<div class="cs-sym cs-any">·</div><div class="cs-sym cs-any">·</div></div><b>x' + i.paytable.oneCherry + '</b></div>';
            E('cs-rtp').innerHTML = 'Retorno teórico al jugador: <b>' + i.rtp + '%</b> · apuesta ' + fmtN(i.minBet) + '–' + fmtN(i.maxBet) + ' PPC';
            paintStats(); paintRecent(i.recent);
            setBet(S.bet);
        } catch (e) { const m = E('cs-msg'); if (m) m.textContent = 'No se pudo cargar la tragaperras: ' + e.message; }
    }
    function paintStats() {
        const s = S.info && S.info.stats; if (!s) return;
        const rtp = s.wagered ? Math.round((s.won / s.wagered) * 1000) / 10 : null;
        E('cs-stats').innerHTML =
            '<div><span>Giros</span><b>' + fmtN(s.spins) + '</b></div><div><span>Apostado</span><b>' + fmtN(s.wagered) + '</b></div>' +
            '<div><span>Ganado</span><b>' + fmtN(s.won) + '</b></div><div><span>Mejor premio</span><b>' + fmtN(s.best) + '</b></div>' +
            '<div class="cs-wide"><span>Tu retorno real</span><b>' + (rtp === null ? '—' : rtp + '%') + '</b></div>';
    }
    function paintRecent(list) {
        const el = E('cs-recent'); if (!el) return;
        if (!list || !list.length) { el.innerHTML = '<div class="cs-empty">Aún nadie ha cantado un premio gordo. ¿Serás tú?</div>'; return; }
        el.innerHTML = list.map((r) => '<div class="cs-rec"><div class="cs-rec-s">' + r.reels.map((k) => symEl(k)).join('') + '</div><div><b>' + escHTML(r.nick) + '</b><small>+' + fmtN(r.payout) + ' PPC · x' + r.mult + '</small></div></div>').join('');
    }

    // ── Giro ──
    function stopReel(i, col, turbo) {
        return new Promise((resolve) => {
            const reel = document.querySelector('#cs-reels .cs-reel[data-i="' + i + '"]'), st = reel.querySelector('.cs-strip'), H = CELL();
            const fill = 5 + i * 2, items = [];
            for (let n = 0; n < fill; n++) items.push(rnd());
            const html = col.concat(items).map((k) => symEl(k)).join('');
            st.classList.remove('loop'); st.style.animation = 'none';
            st.innerHTML = html;
            st.style.transition = 'none'; st.style.transform = 'translateY(' + (-fill * H) + 'px)';
            void st.offsetHeight;
            const dur = turbo ? 0.28 : 0.62;
            st.style.transition = 'transform ' + dur + 's cubic-bezier(.2,.75,.3,1.14)';
            st.style.transform = 'translateY(0)';
            setTimeout(() => { reel.classList.remove('spinning'); sfx.stop(i); resolve(); }, dur * 1000);
        });
    }
    function startLoop() {
        document.querySelectorAll('#cs-reels .cs-reel').forEach((reel, i) => {
            const st = reel.querySelector('.cs-strip'), H = CELL(), cells = 8;
            const seq = Array.from({ length: cells }, () => rnd());
            st.innerHTML = seq.concat(seq.slice(0, 3)).map((k) => symEl(k)).join('');
            st.style.transition = 'none'; st.style.transform = 'translateY(0)';
            st.style.setProperty('--loopH', (-cells * H) + 'px');
            st.style.animation = 'none'; void st.offsetHeight; st.style.animation = '';
            st.classList.add('loop'); st.style.animationDuration = (0.34 + i * 0.03) + 's';
            reel.classList.add('spinning');
        });
    }
    function clearWin() {
        document.querySelectorAll('#cs-reels .cs-sym.win').forEach((e) => e.classList.remove('win'));
        E('cs-payline').classList.remove('on'); E('cs-cabinet').classList.remove('winning', 'jackpot');
        E('cs-win').textContent = '0'; E('cs-win').parentElement.classList.remove('hot');
        const bw = E('cs-bigwin'); bw.className = 'cs-bigwin'; bw.innerHTML = '';
    }
    async function spin() {
        if (S.busy || !S.inited) return;
        if (bal() < S.bet) { paintSpinState(); stopAuto(); return; }
        S.busy = true; paintSpinState(); clearWin(); E('cs-msg').textContent = '';
        startLoop(); sfx.tick();
        const t0 = performance.now();
        let r = null, err = null;
        try { r = await apiFetch('POST', API + '/spin', { bet: S.bet }); } catch (e) { err = e; }
        const minSpin = S.turbo ? 350 : 900, wait = minSpin - (performance.now() - t0);
        if (wait > 0) await new Promise((x) => setTimeout(x, wait));
        if (err || !r) {
            document.querySelectorAll('#cs-reels .cs-reel').forEach((reel, i) => { paintReel(i, S.reels.length ? [rnd(), S.reels[i], rnd()] : [rnd(), rnd(), rnd()]); reel.classList.remove('spinning'); });
            E('cs-msg').textContent = err ? err.message : 'Error';
            if (typeof showToast === 'function' && err) showToast(err.message, '#ff4466');
            S.busy = false; stopAuto(); paintSpinState(); loadInfoQuiet(); return;
        }
        S.reels = r.reels;
        const gap = S.turbo ? 120 : 330;
        for (let i = 0; i < 3; i++) {
            const col = [rnd(), r.reels[i], rnd()];
            await stopReel(i, col, S.turbo);
            if (i < 2) await new Promise((x) => setTimeout(x, gap - 280 > 0 ? gap - 280 : 20));
        }
        setBal(r.balance);
        showResult(r);
        // estadísticas locales
        if (S.info) {
            const s = S.info.stats; s.spins++; s.wagered += r.bet; s.won += r.payout; s.best = Math.max(s.best, r.payout); paintStats();
            if (r.mult >= 9) loadInfoQuiet();
        }
        S.busy = false; paintSpinState();
        if (S.auto > 0) {
            S.auto--; updateAutoBtn();
            if (r.mult >= 18) { stopAuto(); return; }
            if (S.auto > 0) setTimeout(spin, S.turbo ? 350 : 900); else stopAuto();
        }
    }
    async function loadInfoQuiet() { try { const i = await apiFetch('GET', API + '/info'); S.info.recent = i.recent; paintRecent(i.recent); setBal(i.balance); S.info.stats = i.stats; paintStats(); } catch (e) {} }
    function showResult(r) {
        const msg = E('cs-msg'), cab = E('cs-cabinet');
        if (r.payout > 0) {
            E('cs-win').textContent = '+' + fmtN(r.payout); E('cs-win').parentElement.classList.add('hot');
        }
        if (r.mult >= 3 || (r.reels[0] === r.reels[1] && r.reels[1] === r.reels[2])) {
            const cells = document.querySelectorAll('#cs-reels .cs-reel');
            cells.forEach((reel) => { const c = reel.querySelectorAll('.cs-sym')[1]; if (c) c.classList.add('win'); });
            E('cs-payline').classList.add('on'); cab.classList.add('winning');
        } else if (r.payout > 0) {
            // cerezas sueltas
            document.querySelectorAll('#cs-reels .cs-reel').forEach((reel, i) => { if (r.reels[i] === 'cherry') reel.querySelectorAll('.cs-sym')[1].classList.add('win'); });
        }
        if (r.mult >= 9) {
            const bw = E('cs-bigwin'), label = r.mult >= 100 ? '¡¡JACKPOT!!' : r.mult >= 35 ? '¡MEGA PREMIO!' : r.mult >= 18 ? '¡PREMIAZO!' : '¡GRAN PREMIO!';
            bw.innerHTML = '<div class="cs-bw-t">' + label + '</div><div class="cs-bw-n">+' + fmtN(r.payout) + ' PPC</div><div class="cs-bw-m">x' + r.mult + '</div>';
            bw.className = 'cs-bigwin show'; cab.classList.add('jackpot');
            sfx.win(true); celebrate(r.mult >= 35 ? 2 : 1);
            setTimeout(() => bw.classList.remove('show'), 2600);
        } else if (r.payout > r.bet) { sfx.win(false); celebrate(0); }
        else if (r.payout > 0) { sfx.stop(2); }
        else sfx.lose();
        msg.textContent = r.payout > r.bet ? '¡Ganaste ' + fmtN(r.net) + ' PPC!' : r.payout > 0 ? 'Recuperas ' + fmtN(r.payout) + ' PPC' : 'Sin premio, ¡otra!';
    }
    function celebrate(level) {
        if (typeof confetti !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const o = { colors: ['#ffd23c', '#ff2d55', '#00e5ff', '#ffffff'], disableForReducedMotion: true };
        if (level === 0) confetti({ ...o, particleCount: 26, spread: 55, origin: { y: 0.62 }, scalar: 0.8 });
        else { confetti({ ...o, particleCount: 90, spread: 80, origin: { x: 0.3, y: 0.65 } }); confetti({ ...o, particleCount: 90, spread: 80, origin: { x: 0.7, y: 0.65 } }); if (level > 1) setTimeout(() => confetti({ ...o, particleCount: 160, spread: 120, startVelocity: 45, origin: { y: 0.5 } }), 350); }
    }
    function toggleAuto() { if (S.auto > 0) { stopAuto(); return; } S.auto = 10; updateAutoBtn(); spin(); }
    function stopAuto() { S.auto = 0; updateAutoBtn(); }
    function updateAutoBtn() { const b = E('cs-auto'); if (!b) return; b.classList.toggle('on', S.auto > 0); b.innerHTML = '<i class="fa-solid fa-rotate"></i> ' + (S.auto > 0 ? 'Auto x' + S.auto : 'Auto'); }

    function onKey(e) {
        const pg = E('page-casino'); if (!pg || !pg.classList.contains('active')) return;
        if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ''))) { e.preventDefault(); spin(); }
    }
    document.addEventListener('keydown', onKey);

    window.loadCasinoPage = async function () {
        if (!S.inited || !document.getElementById('cs-reels')) { S.inited = false; build(); }
        if (typeof refreshBankAccount === 'function') await refreshBankAccount();
        const nb = E('cs-balance'); if (nb) countTo(nb, bal());
        await loadInfo();
    };
    window.stopCasino = function () { stopAuto(); };

    // enganchar showPage('casino')
    const _show = window.showPage;
    window.showPage = function (id) {
        if (id !== 'casino') stopAuto();
        _show.apply(this, arguments);
        if (id === 'casino') {
            const t = document.getElementById('page-header-title'); if (t) t.innerHTML = '<i class="fa-solid fa-dice"></i> Tragaperras';
            window.loadCasinoPage();
        }
    };
})();
