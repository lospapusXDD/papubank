/* PapusBank · Reproductor rediseñado (js/social/player-v3.js)
   Usa el motor existente de media-player.js (pAudio, papuPlaylist, loadPapuTrack…); solo cambia la interfaz. */
(function () {
    'use strict';
    const E = (id) => document.getElementById(id);
    const esc = (s) => (typeof escHTML === 'function' ? escHTML(s) : String(s));
    const FAV_KEY = 'pb_player_favs';
    const S = { favs: new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]')), filter: 'all', q: '', shuffle: localStorage.getItem('pb_player_shuffle') === '1', repeatOne: false, sleep: 0, sleepT: null, lyrics: [], li: -1, built: false, vizRaf: 0 };
    const PL = () => (typeof papuPlaylist !== 'undefined' ? papuPlaylist : []);
    const IDX = () => (typeof curPapuTrack !== 'undefined' ? curPapuTrack : 0);
    const AUD = () => (typeof pAudio !== 'undefined' && pAudio) || E('papu-bg-music');
    const playing = () => { const a = AUD(); return !!a && !a.paused; };
    function hue(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360; return h; }
    function initials(t) { return t.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '♪'; }
    function cover(t, cls) { const h = hue(t.title + t.artist); return '<span class="pv-cover ' + (cls || '') + '" style="--h:' + h + '"><b>' + esc(initials(t.title)) + '</b></span>'; }
    const tfmt = (s) => { if (!isFinite(s)) return '0:00'; s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

    function build() {
        const page = E('page-media'); if (!page) return;
        const inner = page.querySelector('.page-inner');
        // la interfaz vieja queda oculta (el motor sigue escribiendo en sus IDs)
        Array.from(inner.children).forEach((c) => { if (!c.classList.contains('pv-root') && !c.querySelector('#featured-song-box')) c.classList.add('pv-legacy'); });
        const feat = E('featured-song-box') && E('featured-song-box').closest('.glass-card'); if (feat) feat.classList.add('pv-feat');
        const root = document.createElement('div'); root.className = 'pv-root';
        root.innerHTML =
            '<section class="pv-stage" id="pv-stage">' +
              '<div class="pv-deck"><div class="pv-vinyl" id="pv-vinyl"><div class="pv-label" id="pv-label"></div></div><div class="pv-arm" id="pv-arm"><i></i></div></div>' +
              '<div class="pv-info">' +
                '<div class="pv-kicker"><span class="pv-live-dot"></span> <span id="pv-state">En pausa</span> · <span id="pv-pos"></span></div>' +
                '<h2 class="pv-title" id="pv-title">—</h2><div class="pv-artist" id="pv-artist">—</div>' +
                '<canvas class="pv-viz" id="pv-viz" height="56"></canvas>' +
                '<div class="pv-seek" id="pv-seek"><div class="pv-seek-b" id="pv-buf"></div><div class="pv-seek-f" id="pv-fill"><i></i></div></div>' +
                '<div class="pv-times"><span id="pv-cur">0:00</span><span id="pv-dur">0:00</span></div>' +
                '<div class="pv-ctrls">' +
                  '<button class="pv-ic" id="pv-shuffle" title="Aleatorio"><i class="fa-solid fa-shuffle"></i></button>' +
                  '<button class="pv-ic pv-lg" onclick="prevPapuSong()" title="Anterior"><i class="fa-solid fa-backward-step"></i></button>' +
                  '<button class="pv-play" id="pv-play" title="Reproducir"><i class="fa-solid fa-play"></i></button>' +
                  '<button class="pv-ic pv-lg" id="pv-next" title="Siguiente"><i class="fa-solid fa-forward-step"></i></button>' +
                  '<button class="pv-ic" id="pv-repeat" title="Repetir esta canción"><i class="fa-solid fa-repeat"></i></button>' +
                '</div>' +
                '<div class="pv-extra">' +
                  '<button class="pv-chip" id="pv-fav"><i class="fa-regular fa-heart"></i> Favorita</button>' +
                  '<button class="pv-chip" id="pv-anthem"><i class="fa-solid fa-id-card"></i> Canción de perfil</button>' +
                  '<button class="pv-chip" id="pv-sleep"><i class="fa-solid fa-moon"></i> <span>Temporizador</span></button>' +
                  '<label class="pv-vol"><i class="fa-solid fa-volume-high" id="pv-vol-i"></i><input type="range" id="pv-vol" min="0" max="100"></label>' +
                '</div>' +
              '</div>' +
            '</section>' +
            '<div class="pv-grid">' +
              '<section class="pv-card pv-lyr"><div class="pv-card-h"><h3><i class="fa-solid fa-microphone-lines"></i> Letra</h3><div class="pv-off"><button onclick="shiftLyrics(-0.5)" title="Atrasar letra">−0.5s</button><button onclick="resetLyricsOffset()" title="Reiniciar"><i class="fa-solid fa-rotate-left"></i></button><button onclick="shiftLyrics(0.5)" title="Adelantar letra">+0.5s</button></div></div><div class="pv-lines" id="pv-lines"></div></section>' +
              '<section class="pv-card pv-list"><div class="pv-card-h"><h3><i class="fa-solid fa-compact-disc"></i> Canciones <small id="pv-count"></small></h3>' +
                '<div class="pv-tabs"><button data-f="all" class="on">Todas</button><button data-f="fav">♥ Favoritas</button></div></div>' +
                '<div class="pv-search"><i class="fa-solid fa-magnifying-glass"></i><input id="pv-q" placeholder="Buscar canción o artista…" aria-label="Buscar canción"></div>' +
                '<div class="pv-rows" id="pv-rows"></div></section>' +
            '</div>';
        inner.insertBefore(root, inner.firstChild);
        if (feat) root.appendChild(feat);
        E('pv-play').onclick = () => togglePapuMusic();
        E('pv-next').onclick = () => next();
        E('pv-shuffle').onclick = () => { S.shuffle = !S.shuffle; localStorage.setItem('pb_player_shuffle', S.shuffle ? '1' : '0'); paintModes(); };
        E('pv-repeat').onclick = () => { S.repeatOne = !S.repeatOne; const a = AUD(); if (a) a.loop = S.repeatOne; paintModes(); };
        E('pv-fav').onclick = () => { const t = PL()[IDX()]; if (t) toggleFav(t.file); };
        E('pv-anthem').onclick = () => { const t = PL()[IDX()]; if (t && typeof setProfileAnthem === 'function') setProfileAnthem(t.file); };
        E('pv-sleep').onclick = cycleSleep;
        const vol = E('pv-vol'); const a0 = AUD(); vol.value = Math.round((a0 ? a0.volume : 1) * 100);
        vol.oninput = () => { const a = AUD(); if (a) { a.volume = vol.value / 100; a.muted = false; } localStorage.setItem('pb_player_vol', vol.value); paintVol(); };
        E('pv-vol-i').onclick = () => { const a = AUD(); if (a) { a.muted = !a.muted; paintVol(); } };
        const seek = E('pv-seek');
        const seekTo = (ev) => { const a = AUD(); if (!a || !isFinite(a.duration)) return; const r = seek.getBoundingClientRect(); const x = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left) / r.width; a.currentTime = Math.max(0, Math.min(1, x)) * a.duration; };
        seek.addEventListener('pointerdown', (ev) => { seekTo(ev); seek.setPointerCapture(ev.pointerId); seek.onpointermove = seekTo; });
        seek.addEventListener('pointerup', () => { seek.onpointermove = null; });
        E('pv-q').oninput = (e) => { S.q = e.target.value.toLowerCase(); rows(); };
        root.querySelectorAll('.pv-tabs button').forEach((b) => b.onclick = () => { S.filter = b.dataset.f; root.querySelectorAll('.pv-tabs button').forEach((x) => x.classList.toggle('on', x === b)); rows(); });
        E('pv-rows').addEventListener('click', (e) => {
            const fav = e.target.closest('.pv-heart'); if (fav) { e.stopPropagation(); toggleFav(fav.dataset.f); return; }
            const row = e.target.closest('.pv-row'); if (row) playPapuTrack(+row.dataset.i);
        });
        E('pv-lines').addEventListener('click', (e) => { const l = e.target.closest('.pv-line'); if (l && l.dataset.t !== '' && typeof seekToLyric === 'function') seekToLyric(+l.dataset.t); });
        hookAudio();
        S.built = true;
    }
    let hooked = null;
    function hookAudio() {
        const a = AUD(); if (!a || hooked === a) return; hooked = a;
        const sv = localStorage.getItem('pb_player_vol'); if (sv !== null) a.volume = +sv / 100;
        a.addEventListener('timeupdate', tick); a.addEventListener('progress', tick); a.addEventListener('loadedmetadata', tick);
        a.addEventListener('play', paintPlay); a.addEventListener('pause', paintPlay);
        a.addEventListener('ended', () => { if (S.shuffle && !S.repeatOne) { const i = rndIdx(); curPapuTrack = i; loadPapuTrack(i); a.play().catch(() => {}); } });
    }
    function rndIdx() { const n = PL().length; let i = IDX(); if (n < 2) return 0; while (i === IDX()) i = Math.floor(Math.random() * n); return i; }
    function next() { if (S.shuffle) playPapuTrack(rndIdx()); else nextPapuSong(); }
    function toggleFav(f) { S.favs.has(f) ? S.favs.delete(f) : S.favs.add(f); localStorage.setItem(FAV_KEY, JSON.stringify([...S.favs])); paintTrack(); rows(); }
    function cycleSleep() {
        const steps = [0, 15, 30, 60]; S.sleep = steps[(steps.indexOf(S.sleep) + 1) % steps.length];
        clearTimeout(S.sleepT); if (S.sleep) S.sleepT = setTimeout(() => { const a = AUD(); if (a && !a.paused) togglePapuMusic(); S.sleep = 0; paintModes(); if (typeof showToast === 'function') showToast('Temporizador: música en pausa 🌙', 'var(--primary)'); }, S.sleep * 60000);
        paintModes();
    }
    function paintModes() {
        E('pv-shuffle').classList.toggle('on', S.shuffle); E('pv-repeat').classList.toggle('on', S.repeatOne);
        const sl = E('pv-sleep'); sl.classList.toggle('on', !!S.sleep); sl.querySelector('span').textContent = S.sleep ? S.sleep + ' min' : 'Temporizador';
    }
    function paintVol() { const a = AUD(); const i = E('pv-vol-i'); if (!a || !i) return; i.className = 'fa-solid ' + (a.muted || a.volume === 0 ? 'fa-volume-xmark' : a.volume < 0.5 ? 'fa-volume-low' : 'fa-volume-high'); E('pv-vol').style.setProperty('--v', (a.muted ? 0 : a.volume * 100) + '%'); }
    function paintPlay() {
        if (!S.built) return;
        const p = playing();
        E('pv-play').innerHTML = '<i class="fa-solid ' + (p ? 'fa-pause' : 'fa-play') + '"></i>';
        E('pv-stage').classList.toggle('playing', p); E('pv-state').textContent = p ? 'Sonando' : 'En pausa';
        document.querySelectorAll('.pv-row.on').forEach((r) => r.classList.toggle('playing', p));
        if (p) startViz(); else stopViz();
    }
    function paintTrack() {
        if (!S.built) return;
        const t = PL()[IDX()]; if (!t) return;
        const h = hue(t.title + t.artist);
        E('pv-stage').style.setProperty('--h', h);
        E('pv-title').textContent = t.title; E('pv-artist').textContent = t.artist;
        E('pv-label').innerHTML = '<b>' + esc(initials(t.title)) + '</b><small>PAPU RECORDS</small>';
        E('pv-pos').textContent = (IDX() + 1) + ' / ' + PL().length;
        const fav = S.favs.has(t.file); E('pv-fav').classList.toggle('on', fav); E('pv-fav').innerHTML = '<i class="fa-' + (fav ? 'solid' : 'regular') + ' fa-heart"></i> Favorita';
        const ttl = E('pv-title'); ttl.classList.remove('pv-pop'); void ttl.offsetWidth; ttl.classList.add('pv-pop');
        S.lyrics = typeof parseLRC === 'function' ? parseLRC(t.lyrics || '', true) : [];
        S.li = -1;
        E('pv-lines').innerHTML = S.lyrics.length ? S.lyrics.map((l) => '<div class="pv-line" data-t="' + (l.time === null ? '' : l.time) + '">' + esc(l.text) + '</div>').join('') : '<div class="pv-nolyr"><i class="fa-solid fa-music"></i> Esta canción no tiene letra todavía</div>';
        E('pv-lines').scrollTop = 0;
        paintPlay(); tick();
    }
    function tick() {
        const a = AUD(); if (!a || !S.built) return;
        const d = a.duration, c = a.currentTime;
        E('pv-cur').textContent = tfmt(c); E('pv-dur').textContent = tfmt(d);
        E('pv-fill').style.width = (isFinite(d) && d ? (c / d) * 100 : 0) + '%';
        try { if (a.buffered.length && isFinite(d)) E('pv-buf').style.width = (a.buffered.end(a.buffered.length - 1) / d) * 100 + '%'; } catch (e) {}
        if (S.lyrics.length && S.lyrics[0].time !== null) {
            const off = typeof getLyricOffset === 'function' ? getLyricOffset() : 0, t = c - off;
            let i = -1; for (let k = 0; k < S.lyrics.length; k++) { if (S.lyrics[k].time <= t) i = k; else break; }
            if (i !== S.li) {
                S.li = i; const box = E('pv-lines'); const ls = box.children;
                for (let k = 0; k < ls.length; k++) { ls[k].classList.toggle('on', k === i); ls[k].classList.toggle('past', k < i); }
                if (i >= 0 && ls[i] && E('page-media').classList.contains('active')) box.scrollTo({ top: ls[i].offsetTop - box.clientHeight / 2 + ls[i].clientHeight / 2, behavior: 'smooth' });
            }
        }
    }
    function rows() {
        const box = E('pv-rows'); if (!box) return;
        const list = PL().map((t, i) => ({ t, i })).filter(({ t }) => (S.filter !== 'fav' || S.favs.has(t.file)) && (!S.q || (t.title + ' ' + t.artist).toLowerCase().includes(S.q)));
        if (!PL().length && typeof papuMusic !== 'undefined') { E('pv-count').textContent = '0 canciones'; if (typeof _musicShowStatus === 'function') _musicShowStatus(); return; }
        E('pv-count').textContent = list.length + (list.length === 1 ? ' canción' : ' canciones');
        box.innerHTML = list.length ? list.map(({ t, i }) => '<div class="pv-row' + (i === IDX() ? ' on' + (playing() ? ' playing' : '') : '') + '" data-i="' + i + '">' +
            '<span class="pv-n">' + (i === IDX() ? '<span class="pv-eq"><i></i><i></i><i></i></span>' : i + 1) + '</span>' + cover(t, 'pv-cover-sm') +
            '<span class="pv-rt"><b>' + esc(t.title) + '</b><small>' + esc(t.artist) + '</small></span>' +
            '<button class="pv-heart' + (S.favs.has(t.file) ? ' on' : '') + '" data-f="' + esc(t.file) + '" aria-label="Favorita"><i class="fa-' + (S.favs.has(t.file) ? 'solid' : 'regular') + ' fa-heart"></i></button></div>').join('')
            : '<div class="pv-empty">' + (S.filter === 'fav' ? 'Aún no tienes favoritas. Toca el ♥ de una canción.' : 'Nada coincide con tu búsqueda.') + '</div>';
        const on = box.querySelector('.pv-row.on'); if (on && !S.q) box.scrollTop = on.offsetTop - box.clientHeight / 2;
    }
    // Visualizador (simulado, ~25 fps, solo mientras suena y la página está visible)
    let bars = new Array(40).fill(0.08), lastV = 0;
    function startViz() { if (!S.vizRaf) S.vizRaf = requestAnimationFrame(viz); }
    function stopViz() { cancelAnimationFrame(S.vizRaf); S.vizRaf = 0; drawViz(true); }
    function viz(t) {
        S.vizRaf = requestAnimationFrame(viz);
        if (t - lastV < 40 || document.hidden || !E('page-media').classList.contains('active')) return; lastV = t;
        const beat = 0.55 + 0.45 * Math.abs(Math.sin(t / 260));
        bars = bars.map((b, i) => { const target = (0.15 + Math.random() * 0.85) * beat * (1 - Math.abs(i - 14) / 52); return b + (target - b) * 0.45; });
        drawViz(false);
    }
    function drawViz(idle) {
        const c = E('pv-viz'); if (!c) return; const w = c.clientWidth; if (!w) return;
        if (c.width !== w) c.width = w;
        const x = c.getContext('2d'), H = c.height, n = bars.length, bw = w / n;
        x.clearRect(0, 0, w, H);
        const g = x.createLinearGradient(0, H, 0, 0); const cs = getComputedStyle(document.documentElement);
        g.addColorStop(0, cs.getPropertyValue('--primary').trim() || '#00d4ff'); g.addColorStop(1, cs.getPropertyValue('--secondary').trim() || '#00ffaa');
        x.fillStyle = g;
        for (let i = 0; i < n; i++) { const h = Math.max(3, (idle ? 0.06 : bars[i]) * H); const r = Math.min(3, bw / 3); x.beginPath(); x.roundRect ? x.roundRect(i * bw + 2, H - h, bw - 4, h, r) : x.rect(i * bw + 2, H - h, bw - 4, h); x.fill(); }
    }

    // ── Enganches al motor ──
    const _load = window.loadPapuTrack;
    window.loadPapuTrack = function () { const r = _load.apply(this, arguments); hookAudio(); paintTrack(); rows(); return r; };
    const _sync = window._syncPlayButton;
    window._syncPlayButton = function () { const r = _sync.apply(this, arguments); paintPlay(); return r; };
    window.loadMediaPage = (function (orig) {
        return async function () {
            if (!S.built) build();
            const r = await orig.apply(this, arguments);
            hookAudio(); paintTrack(); rows(); paintModes(); paintVol();
            const a = AUD(); if (a) a.loop = S.repeatOne;
            return r;
        };
    })(window.loadMediaPage);
    // La lista y las letras ahora llegan del servidor (media-player.js → loadPapuMusicCatalog)
    document.addEventListener('papu-music-updated', () => {
        if (!S.built) return;
        if (!PL().length && typeof _musicShowStatus === 'function') { _musicShowStatus(); return; }
        paintTrack(); rows();
    });
})();
