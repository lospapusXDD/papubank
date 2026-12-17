/* ═══════════════════════════════════════════════
   MEDIA PLAYER — Pure HTML5, no AudioContext
   (AudioContext breaks on GitHub Pages / file://)
═══════════════════════════════════════════════ */

if (typeof escHTML === 'undefined') {
    window.escHTML = function(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); };
}

const papuPlaylist = [];   // se llena desde el servidor (ver loadPapuMusicCatalog)

/* ── Música servida desde la PC (API /api/v4/music) ─────────────────────────
   La lista ya no viene escrita aquí: se pide al servidor con la sesión del usuario.
   El servidor devuelve un "mediaToken" corto que se pone en la URL del audio y de la letra,
   porque <audio> no puede mandar la cabecera Authorization. Las letras (.lrc) se bajan
   solo cuando suena la canción. Si el servidor está apagado se muestra un aviso. */
const PAPU_MUSIC_API = (typeof API_BASE !== 'undefined' ? API_BASE : 'https://papusbank.serveousercontent.com/api');
const papuMusic = { state: 'idle', error: '', mt: null, mtExp: 0, promise: null, loadedAt: 0, lyricsPending: {},
    // fast-music: base rápida de medios que manda el catálogo (mediaBase). Si falla, se deja de usar
    // durante 10 minutos y todo vuelve a PAPU_MUSIC_API (Serveo).
    mediaBase: null, mediaBaseBadUntil: 0 };

function _musicMediaBase() {
    if (!papuMusic.mediaBase) return '';
    if (Date.now() < papuMusic.mediaBaseBadUntil) return '';
    return papuMusic.mediaBase;
}
function _musicSetMediaBase(v) {
    let ok = '';
    if (typeof v === 'string' && /^https:\/\/[^\s\/'"]+\/api\/?$/i.test(v.trim())) ok = v.trim().replace(/\/$/, '');
    if (ok !== (papuMusic.mediaBase || '')) papuMusic.mediaBaseBadUntil = 0; // URL nueva: se vuelve a probar
    papuMusic.mediaBase = ok || null;
}
function _musicIsMediaUrl(u) {
    const b = papuMusic.mediaBase;
    return !!(b && u && String(u).indexOf(b + '/') === 0);
}
function _musicAbs(p, forceFallback) {
    if (!p) return '';
    if (/^https?:\/\//i.test(p)) return p;
    const base = (!forceFallback && _musicMediaBase()) || PAPU_MUSIC_API;
    return base.replace(/\/$/, '') + (p.charAt(0) === '/' ? p : '/' + p);
}
function _musicWithToken(url) {
    if (!url || !papuMusic.mt) return url;
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'mt=' + encodeURIComponent(papuMusic.mt);
}
function papuTrackSrc(track, forceFallback) {
    if (!track) return '';
    return track.audio ? _musicWithToken(_musicAbs(track.audio, forceFallback)) : '';
}

function _musicNotify() {
    try { document.dispatchEvent(new CustomEvent('papu-music-updated', { detail: { state: papuMusic.state } })); } catch (e) {}
}

function _musicMessage() {
    if (papuMusic.state === 'loading' || papuMusic.state === 'idle') return 'Cargando música…';
    if (papuMusic.state === 'ready') return papuPlaylist.length ? '' : 'Todavía no hay canciones en el servidor.';
    return papuMusic.error || 'No se pudo cargar la música.';
}

function _musicShowStatus() {
    const msg = _musicMessage();
    const box = document.getElementById('playlist-container');
    if (box && !papuPlaylist.length) box.innerHTML = '<div class="playlist-empty" style="padding:14px;color:var(--text-muted);font-size:13px;text-align:center;">' + escHTML(msg) +
        (papuMusic.state === 'error' || papuMusic.state === 'offline' ? ' <button class="btn btn-secondary" style="font-size:11px;margin-left:6px;" onclick="loadPapuMusicCatalog(true)">Reintentar</button>' : '') + '</div>';
    const rows = document.getElementById('pv-rows');
    if (rows && !papuPlaylist.length && msg) rows.innerHTML = '<div class="pv-empty">' + escHTML(msg) +
        (papuMusic.state === 'error' || papuMusic.state === 'offline' ? ' <button class="pv-chip" onclick="loadPapuMusicCatalog(true)">Reintentar</button>' : '') + '</div>';
    if (!papuPlaylist.length && msg && papuMusic.state !== 'loading' && papuMusic.state !== 'idle') {
        const t = document.getElementById('player-track-title'); if (t) t.textContent = msg;
        const ft = document.getElementById('pv-title'); if (ft) ft.textContent = 'Música no disponible';
        const fa = document.getElementById('pv-artist'); if (fa) fa.textContent = msg;
    }
}

async function _musicFetchCatalog() {
    const headers = { 'Accept': 'application/json' };
    const tok = window._apiToken || localStorage.getItem('papubank_jwt');
    if (tok) headers['Authorization'] = 'Bearer ' + tok;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    let res;
    try { res = await fetch(PAPU_MUSIC_API.replace(/\/$/, '') + '/v4/music/catalog', { headers, signal: ctrl.signal, cache: 'no-store' }); }
    catch (e) { clearTimeout(timer); const err = new Error('offline'); err.kind = 'offline'; throw err; }
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) { const err = new Error('auth'); err.kind = 'auth'; throw err; }
    if (!res.ok) { const err = new Error('http ' + res.status); err.kind = res.status === 404 ? 'nomodule' : 'http'; throw err; }
    return res.json();
}

function loadPapuMusicCatalog(force) {
    if (papuMusic.promise && !force) return papuMusic.promise;
    if (papuMusic.state === 'ready' && !force && Date.now() - papuMusic.loadedAt < 30 * 60000) return Promise.resolve(papuPlaylist);
    papuMusic.state = 'loading';
    _musicShowStatus();
    papuMusic.promise = _musicFetchCatalog().then((data) => {
        const list = Array.isArray(data) ? data : (data.tracks || []);
        const prevFile = papuPlaylist[curPapuTrack] ? papuPlaylist[curPapuTrack].file : null;
        const oldLyrics = {};
        papuPlaylist.forEach(t => { if (t.lyrics) oldLyrics[t.file] = t.lyrics; });
        papuMusic.mt = data.mediaToken || null;
        papuMusic.mtExp = data.mediaTokenExpires || 0;
        _musicSetMediaBase(data.mediaBase);
        papuPlaylist.length = 0;
        list.forEach(t => {
            papuPlaylist.push({
                id: t.id, file: t.file || t.id, title: t.title || t.file || 'Sin título', artist: t.artist || 'Desconocido',
                album: t.album || '', duration: t.duration, audio: t.audio, lrc: t.lrc || null, cover: t.cover || null,
                lyricOffset: typeof t.lyricOffset === 'number' ? t.lyricOffset : undefined,
                lyrics: oldLyrics[t.file] || ''
            });
        });
        const keep = prevFile ? papuPlaylist.findIndex(t => t.file === prevFile) : -1;
        curPapuTrack = keep >= 0 ? keep : 0;
        papuMusic.state = 'ready'; papuMusic.error = ''; papuMusic.loadedAt = Date.now();
        // Si todavía no hay nada cargado en el <audio>, se prepara la canción actual
        if (papuPlaylist.length && pAudio && !pAudio.getAttribute('src')) loadPapuTrack(curPapuTrack);
        renderPlaylist();
        if (typeof populateFeaturedSongSelect === 'function') populateFeaturedSongSelect();
        _musicShowStatus();
        _musicNotify();
        return papuPlaylist;
    }).catch((e) => {
        papuMusic.state = e.kind === 'offline' ? 'offline' : 'error';
        papuMusic.error = e.kind === 'offline' ? 'La música no está disponible: el servidor de PapusBank (la PC) no responde. Inténtalo más tarde.'
            : e.kind === 'auth' ? 'Inicia sesión para ver la música.'
            : e.kind === 'nomodule' ? 'El servidor todavía no tiene la música instalada.'
            : 'No se pudo cargar la música del servidor.';
        _musicShowStatus();
        _musicNotify();
        return papuPlaylist;
    }).then((r) => { papuMusic.promise = null; return r; });
    return papuMusic.promise;
}

// Renueva el mediaToken si caducó o está por caducar
async function _musicEnsureToken() {
    if (!papuMusic.mt) return;
    if (papuMusic.mtExp && Date.now() > papuMusic.mtExp - 5 * 60000) {
        try {
            const data = await _musicFetchCatalog();
            papuMusic.mt = data.mediaToken || null;
            papuMusic.mtExp = data.mediaTokenExpires || 0;
            _musicSetMediaBase(data.mediaBase);
        } catch (e) {}
    }
}

function loadPapuLyrics(track) {
    if (!track || track.lyrics || !track.lrc) return Promise.resolve(track ? track.lyrics : '');
    if (papuMusic.lyricsPending[track.file]) return papuMusic.lyricsPending[track.file];
    const p = _musicEnsureToken().then(() => fetch(_musicWithToken(_musicAbs(track.lrc)), { cache: 'default' }))
        .then(r => r.ok ? r.text() : '')
        .then(txt => { track.lyrics = txt || ''; return track.lyrics; })
        .catch(() => '')
        .then(r => { delete papuMusic.lyricsPending[track.file]; return r; });
    papuMusic.lyricsPending[track.file] = p;
    return p;
}

function _musicLyricsArrived(track) {
    if (papuPlaylist[curPapuTrack] !== track) return;
    const lyricsEl = document.getElementById('lyrics-panel');
    if (lyricsEl) lyricsEl.textContent = (track.lyrics || 'Sin letra disponible.').replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim();
    _parsedLyricsCache = null; _currentLyricsIdx = -1;
    if (floatingLyricsVisible) buildFloatingLyrics();
    _musicNotify();
}

// Si el audio falla:
//  1) si venía de la base rápida (mediaBase), se reintenta al momento por la API de siempre (Serveo)
//     y la base rápida se deja de usar 10 minutos;
//  2) si no, se renueva el token (token caducado, servidor reiniciado…) y se reintenta una vez.
let _musicRetried = '';
let _musicErrSeq = 0;
function _musicHookErrors() {
    if (!pAudio || pAudio._papuMusicErr) return;
    pAudio._papuMusicErr = true;
    pAudio.addEventListener('error', async () => {
        const track = papuPlaylist[curPapuTrack];
        if (!track || !track.audio || !pAudio.getAttribute('src')) return;
        const failedSrc = pAudio._papuSrc || pAudio.getAttribute('src') || '';
        const seq = ++_musicErrSeq;
        if (_musicIsMediaUrl(failedSrc)) {
            papuMusic.mediaBaseBadUntil = Date.now() + 10 * 60000;
            console.warn('[música] la base rápida falló; se usa la API de siempre');
            const wasPlaying0 = pIsPlaying, pos0 = pAudio.currentTime || 0;
            pAudio._papuSrc = papuTrackSrc(track, true);
            pAudio._papuTrack = track;
            pAudio.src = pAudio._papuSrc;
            pAudio.load();
            if (pos0) { try { pAudio.currentTime = pos0; } catch (e) {} }
            if (wasPlaying0) pAudio.play().catch(() => {});
            return;
        }
        if (_musicRetried === track.file + '@' + papuMusic.mt) {
            if (typeof showToast === 'function') showToast('No se pudo reproducir la canción (¿servidor apagado?)', '#ff4466');
            return;
        }
        const wasPlaying = pIsPlaying, pos = pAudio.currentTime || 0;
        try {
            const data = await _musicFetchCatalog();
            papuMusic.mt = data.mediaToken || null; papuMusic.mtExp = data.mediaTokenExpires || 0;
            _musicSetMediaBase(data.mediaBase);
        } catch (e) {}
        if (seq !== _musicErrSeq || papuPlaylist[curPapuTrack] !== track) return;
        _musicRetried = track.file + '@' + papuMusic.mt;
        pAudio._papuSrc = papuTrackSrc(track, Date.now() < papuMusic.mediaBaseBadUntil);
        pAudio.src = pAudio._papuSrc;
        pAudio.load();
        if (pos) { try { pAudio.currentTime = pos; } catch (e) {} }
        if (wasPlaying) pAudio.play().catch(() => {});
    });
}


let curPapuTrack  = 0;
let pAudio        = null;
let pIsPlaying    = false;
let pVisualizerAF = null;
let lyricsVisible = false;

function initMediaPlayer() {
    pAudio = document.getElementById('papu-bg-music');
    if (!pAudio) return;
    if (pAudio._papuInit) { if (papuMusic.state !== 'ready') loadPapuMusicCatalog(); return; }
    pAudio._papuInit = true;
    // fast-music: solo metadatos hasta que se pulse play (menos datos y menos túnel ocupado)
    try { pAudio.preload = 'metadata'; } catch (e) {}
    _musicHookErrors();
    loadPapuMusicCatalog();

    // Auto-advance to next track when current ends
    pAudio.addEventListener('ended', () => {
        curPapuTrack = (curPapuTrack + 1) % papuPlaylist.length;
        loadPapuTrack(curPapuTrack);
        // loadPapuTrack already calls play() if pIsPlaying; just sync UI
        if (pIsPlaying) {
            _syncPlayButton(true);
            _startFakeVisualizer();
        }
    });

    // Sync lyrics to playback position
    pAudio.addEventListener('timeupdate', () => {
        syncLyrics(pAudio.currentTime);
    });
    pAudio.addEventListener('seeked', () => {
        _currentLyricsIdx = -1;
        syncLyrics(pAudio.currentTime);
    });
    loadSavedPlayerSkin();

    if (papuPlaylist.length) loadPapuTrack(curPapuTrack);
    renderPlaylist();
    _musicShowStatus();
}

function loadPapuTrack(idx) {
    const track = papuPlaylist[idx];
    if (!pAudio || !track) { _musicShowStatus(); return; }

    // Si la base rápida falló hace poco, se usa la de siempre
    const wantSrc = papuTrackSrc(track, Date.now() < papuMusic.mediaBaseBadUntil);
    if (pAudio._papuSrc !== wantSrc || !pAudio.getAttribute("src")) {
        pAudio._papuSrc = wantSrc;
        pAudio._papuTrack = track;
        pAudio.src = wantSrc;
        pAudio.load();
    }
    _musicSchedulePrefetch();
    if (track.lrc && !track.lyrics) loadPapuLyrics(track).then(() => _musicLyricsArrived(track));

    // Update mini-player title
    const titleEl = document.getElementById('player-track-title');
    if (titleEl) titleEl.textContent = track.title + ' — ' + track.artist;

    // Update full player title
    const fullTitleEl = document.getElementById('full-player-track-title');
    if (fullTitleEl) fullTitleEl.textContent = track.title;
    const fullArtistEl = document.getElementById('full-player-track-artist');
    if (fullArtistEl) fullArtistEl.textContent = track.artist;

    // Update lyrics
    const lyricsEl = document.getElementById('lyrics-panel');
    if (lyricsEl) lyricsEl.textContent = (track.lyrics || 'Sin letra disponible.').replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim();

    // Rebuild floating lyrics panel
    _parsedLyricsCache = null;
    _currentLyricsIdx = -1;
    if (floatingLyricsVisible) buildFloatingLyrics();

    // Update playlist active state
    document.querySelectorAll('.playlist-item').forEach((el, i) => {
        el.classList.toggle('active', i === idx);
    });

    if (pIsPlaying) {
        pAudio.play().catch(() => {});
    }
}

function togglePapuMusic() {
    if (!pAudio) { pAudio = document.getElementById('papu-bg-music'); }
    if (!pAudio) return;
    if (!papuPlaylist.length) {
        loadPapuMusicCatalog(papuMusic.state !== 'loading');
        if (typeof showToast === 'function') showToast(_musicMessage() || 'Cargando música…', 'var(--primary)');
        return;
    }
    if (!pAudio.getAttribute('src')) loadPapuTrack(curPapuTrack);

    if (pIsPlaying) {
        pAudio.pause();
        pIsPlaying = false;
        _syncPlayButton(false);
        _stopFakeVisualizer();
    } else {
        pAudio.play().then(() => {
            pIsPlaying = true;
            _syncPlayButton(true);
            _startFakeVisualizer();
        }).catch(e => {
            console.warn('Audio play blocked:', e.message);
            showToast('Activa el audio con el botón ▶', 'var(--primary)');
        });
    }
}

function nextPapuSong() {
    if (!papuPlaylist.length) return;
    curPapuTrack = (curPapuTrack + 1) % papuPlaylist.length;
    loadPapuTrack(curPapuTrack);
    if (pIsPlaying) pAudio.play().catch(() => {});
}

function prevPapuSong() {
    if (!papuPlaylist.length) return;
    curPapuTrack = (curPapuTrack - 1 + papuPlaylist.length) % papuPlaylist.length;
    loadPapuTrack(curPapuTrack);
    if (pIsPlaying) pAudio.play().catch(() => {});
}

function playPapuTrack(idx) {
    if (!papuPlaylist[idx]) return;
    curPapuTrack = idx;
    loadPapuTrack(curPapuTrack);
    if (!pIsPlaying) togglePapuMusic();
}

/* ── fast-music: precarga de la siguiente canción (solo una a la vez) ─────────
   Cuando la canción actual ya puede sonar, se precarga la siguiente con un <audio> oculto.
   Así, al pasar de canción, el navegador la saca de su caché (el servidor manda Cache-Control
   y ETag). No se precarga si el usuario pidió ahorro de datos o usa 2G. */
let _musicPrefetch = { url: '', el: null, timer: null };
function _musicSameFile(a, b) {
    const strip = (u) => String(u || '').replace(/^https?:\/\/[^/]+/i, '').replace(/[?&]mt=[^&]*/, '');
    return !!a && !!b && strip(a) === strip(b);
}
function _musicDataSaver() {
    const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    return !!(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || '')));
}
function _musicPrefetchNext() {
    if (!papuPlaylist.length || papuPlaylist.length < 2 || _musicDataSaver()) return;
    const next = papuPlaylist[(curPapuTrack + 1) % papuPlaylist.length];
    if (!next || !next.audio) return;
    const url = papuTrackSrc(next, Date.now() < papuMusic.mediaBaseBadUntil);
    if (!url || _musicPrefetch.url === url) return;
    if (!_musicPrefetch.el) {
        const el = new Audio();
        el.preload = 'auto';
        el.muted = true;
        _musicPrefetch.el = el;
    }
    _musicPrefetch.url = url;
    try { _musicPrefetch.el.src = url; _musicPrefetch.el.load(); } catch (e) {}
}
function _musicSchedulePrefetch() {
    if (!pAudio) return;
    clearTimeout(_musicPrefetch.timer);
    const start = () => { clearTimeout(_musicPrefetch.timer); _musicPrefetch.timer = setTimeout(_musicPrefetchNext, 1500); };
    if (pAudio.readyState >= 3) start();
    else pAudio.addEventListener('canplay', start, { once: true });
}

/* ── Lyrics toggle (floating panel) ─────────────── */

let floatingLyricsVisible = false;

function toggleFloatingLyrics() {
    floatingLyricsVisible = !floatingLyricsVisible;
    const panel = document.getElementById('floating-lyrics');
    const miniBtn = document.getElementById('lyrics-toggle-mini');
    if (panel) panel.style.display = floatingLyricsVisible ? 'flex' : 'none';
    if (miniBtn) miniBtn.style.color = floatingLyricsVisible ? 'var(--primary)' : 'var(--text-muted)';
    if (floatingLyricsVisible) buildFloatingLyrics();
}

function parseLRC(lrcText, skipTitle) {
    if (!lrcText) return [];
    const lines = lrcText.split(/\r?\n/);
    const result = [];
    const plain = [];
    const tsRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
    for (const line of lines) {
        const matches = [...line.matchAll(tsRegex)];
        if (matches.length) {
            const text = line.replace(tsRegex, '').trim();
            if (!text) continue;
            for (const m of matches) {
                const min = parseInt(m[1], 10);
                const sec = parseInt(m[2], 10);
                const ms  = m[3] ? parseInt(m[3].padEnd(3, '0'), 10) : 0;
                const time = min * 60 + sec + ms / 1000;
                if (skipTitle && time === 0 && /[—-]|_/.test(text) && result.length === 0) continue;
                result.push({ time, text });
            }
        } else if (line.trim()) {
            plain.push({ time: null, text: line.trim() });
        }
    }
    if (!result.length && plain.length) return plain;
    result.sort((a, b) => a.time - b.time);
    return result;
}

let _parsedLyricsCache = null;
let _currentLyricsIdx  = -1;

const DEFAULT_LYRIC_OFFSETS = {
    'i wanna be your boyfriend.mp3': 0,
    'nuts.mp3': 4.8,
    'kissme.mp3': -2.5,
    'harvey.mp3': 21.8,
    'olvidar.mp3': 22,
    'Intruso.mp3': 19.4,
    'Lovers Rock.mp3': 4.4,
    'MARETU_Unknown.mp3': 4,
    'Meant To Be.mp3': -3,
    'pupsies - misery. (Lyrics).mp3': 2,
    'The Rare Occasions  Origami (Lyric Video).mp3': 5.8
};

function _lyricOffsetKey() {
    const track = papuPlaylist[curPapuTrack];
    return 'papu_lyric_offset_' + (track ? track.file : 'none');
}

function getLyricOffset() {
    const key = _lyricOffsetKey();
    const saved = localStorage.getItem(key);
    if (saved !== null && saved !== '') return parseFloat(saved) || 0;
    const track = papuPlaylist[curPapuTrack];
    if (track && typeof track.lyricOffset === 'number') return track.lyricOffset;
    if (track && DEFAULT_LYRIC_OFFSETS.hasOwnProperty(track.file)) return DEFAULT_LYRIC_OFFSETS[track.file];
    return 0;
}

function shiftLyrics(delta) {
    const track = papuPlaylist[curPapuTrack];
    if (!track || !track.lyrics) return;
    const offset = Math.round((getLyricOffset() + delta) * 10) / 10;
    localStorage.setItem(_lyricOffsetKey(), String(offset));
    _refreshLyricOffsetDisplay();
    _currentLyricsIdx = -1;
    if (pAudio) syncLyrics(pAudio.currentTime);
}

function resetLyricsOffset() {
    localStorage.removeItem(_lyricOffsetKey());
    _refreshLyricOffsetDisplay();
    _currentLyricsIdx = -1;
    if (pAudio) syncLyrics(pAudio.currentTime);
}

function _refreshLyricOffsetDisplay() {
    const el = document.getElementById('lyric-offset-display');
    if (!el) return;
    const off = getLyricOffset();
    el.textContent = (off ? (off > 0 ? '+' : '') + off.toFixed(1) : '0.0') + 's';
}

function buildFloatingLyrics() {
    const body = document.getElementById('floating-lyrics-body');
    if (!body) return;
    const track = papuPlaylist[curPapuTrack];
    if (!track || !track.lyrics) { body.textContent = 'Sin letra disponible.'; _parsedLyricsCache = null; return; }

    const parsed = parseLRC(track.lyrics, true);
    _parsedLyricsCache = parsed;
    _currentLyricsIdx = -1;
    _refreshLyricOffsetDisplay();

    if (!parsed.length) { body.textContent = 'Sin letra disponible.'; return; }
    body.innerHTML = parsed.map((line, i) =>
        `<div class="lyric-line" data-idx="${i}" ${line.time !== null ? `onclick="seekToLyric(${line.time})"` : ''} style="padding:4px 6px;border-radius:6px;cursor:${line.time !== null ? 'pointer' : 'default'};transition:all 0.25s;color:var(--text-muted);font-size:13px;">${escHTML(line.text)}</div>`
    ).join('');
}

function syncLyrics(currentTime) {
    if (!floatingLyricsVisible || !_parsedLyricsCache || !_parsedLyricsCache.length) return;

    const offset = getLyricOffset();
    const t = currentTime - offset;

    let idx = -1;
    for (let i = _parsedLyricsCache.length - 1; i >= 0; i--) {
        if (_parsedLyricsCache[i].time !== null && t >= _parsedLyricsCache[i].time) { idx = i; break; }
    }
    if (idx === _currentLyricsIdx) return;
    _currentLyricsIdx = idx;

    const body = document.getElementById('floating-lyrics-body');
    if (!body) return;
    const lines = body.querySelectorAll('.lyric-line');
    lines.forEach((el, i) => {
        if (i === idx) {
            el.style.color = 'var(--primary)';
            el.style.fontWeight = '700';
            el.style.fontSize = '15px';
            el.style.textShadow = '0 0 12px rgba(0,212,255,0.4)';
        } else if (Math.abs(i - idx) <= 1) {
            el.style.color = 'var(--text-main)';
            el.style.fontWeight = '500';
            el.style.fontSize = '13px';
            el.style.textShadow = 'none';
        } else {
            el.style.color = 'var(--text-muted)';
            el.style.fontWeight = '400';
            el.style.fontSize = '13px';
            el.style.textShadow = 'none';
        }
    });

    // Auto-scroll to active line
    if (idx >= 0 && lines[idx]) {
        const container = body;
        const el = lines[idx];
        const offset = el.offsetTop - container.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
        container.scrollTo({ top: offset, behavior: 'smooth' });
    }
}

/* ── Full page lyrics toggle (media page) ──────── */

function toggleLyrics() {
    lyricsVisible = !lyricsVisible;
    const lyricsPanel = document.getElementById('lyrics-panel');
    const toggleBtn = document.getElementById('lyrics-toggle-btn');
    if (lyricsPanel) lyricsPanel.style.display = lyricsVisible ? 'block' : 'none';
    if (toggleBtn) toggleBtn.innerHTML = lyricsVisible ? '<i class="fa-solid fa-eye-slash"></i> Ocultar letra' : '<i class="fa-solid fa-music"></i> Mostrar letra';
}

/* ── Playlist render ───────────────────────────── */

function renderPlaylist() {
    const container = document.getElementById('playlist-container');
    if (!container) return;
    container.innerHTML = '';
    if (!papuPlaylist.length) { _musicShowStatus(); return; }
    papuPlaylist.forEach((track, idx) => {
        const item = document.createElement('div');
        item.className = 'playlist-item' + (idx === curPapuTrack ? ' active' : '');
        item.onclick = () => playPapuTrack(idx);
        item.innerHTML = `
            <div style="display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:8px;background:${idx === curPapuTrack ? 'rgba(0,212,255,0.1)' : 'transparent'};transition:all 0.2s;">
                <div style="width:36px;height:36px;border-radius:8px;background:${idx === curPapuTrack ? 'var(--primary)' : 'rgba(0,0,0,0.2)'};display:flex;align-items:center;justify-content:center;color:${idx === curPapuTrack ? '#000' : 'var(--text-muted)'};font-weight:700;font-size:13px;flex-shrink:0;">${idx + 1}</div>
                <div style="flex:1;min-width:0;">
                    <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:${idx === curPapuTrack ? 'var(--primary)' : 'var(--text-main)'};">${escHTML(track.title)}</div>
                    <div style="font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHTML(track.artist)}</div>
                </div>
                <button class="btn-icon" title="Poner como Canción de Perfil" onclick="event.stopPropagation(); setProfileAnthem('${track.file.replace(/'/g, "\\'")}')" style="font-size:12px;color:${currentUser && currentUser.profileAnthem === track.file ? 'var(--secondary)' : 'var(--text-muted)'};"><i class="fa-solid fa-user-music"></i><i class="fa-solid fa-compact-disc"></i></button>
                <i class="fa-solid fa-play" style="color:var(--text-muted);opacity:0;transition:opacity 0.2s;"></i>
            </div>
        `;
        item.onmouseenter = () => item.querySelector('i').style.opacity = '1';
        item.onmouseleave = () => item.querySelector('i').style.opacity = '0';
        container.appendChild(item);
    });
}

/* ── UI helpers ─────────────────────────────── */

function _syncPlayButton(playing) {
    const btn = document.querySelector('#play-btn i');
    if (btn) btn.className = playing ? 'fas fa-pause' : 'fas fa-play';
    const fullBtn = document.getElementById('full-play-btn');
    if (fullBtn) fullBtn.innerHTML = playing ? '<i class="fa-solid fa-pause"></i>' : '<i class="fa-solid fa-play"></i>';
}

/* Fake visualizer — canvas bars that dance even without AudioContext */
function _startFakeVisualizer() {
    // Mini player canvas
    const canvas = document.getElementById('wave-canvas');
    if (canvas) {
        const ctx = canvas.getContext('2d');
        canvas.width  = canvas.offsetWidth  || 80;
        canvas.height = canvas.offsetHeight || 30;
        if (!canvas._drawing) {
            canvas._drawing = true;
            function draw() {
                if (!canvas._drawing) return;
                pVisualizerAF = requestAnimationFrame(draw);
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                const bars = 12;
                const barW = (canvas.width / bars) * 0.6;
                const gap  = (canvas.width / bars) * 0.4;
                for (let i = 0; i < bars; i++) {
                    const h = Math.max(4, Math.abs(Math.sin(Date.now() / 200 + i * 0.7)) * canvas.height * 0.85);
                    const x = i * (barW + gap);
                    const y = (canvas.height - h) / 2;
                    ctx.fillStyle = `rgba(0,212,255,${0.4 + Math.abs(Math.sin(Date.now()/300+i)) * 0.5})`;
                    ctx.fillRect(x, y, barW, h);
                }
            }
            draw();
        }
    }
    // Full player canvas
    const fullCanvas = document.getElementById('full-wave-canvas');
    if (fullCanvas) {
        const ctx = fullCanvas.getContext('2d');
        fullCanvas.width  = fullCanvas.offsetWidth  || 400;
        fullCanvas.height = fullCanvas.offsetHeight || 60;
        if (!fullCanvas._drawing) {
            fullCanvas._drawing = true;
            function drawFull() {
                if (!fullCanvas._drawing) return;
                fullCanvas._raf = requestAnimationFrame(drawFull);
                ctx.clearRect(0, 0, fullCanvas.width, fullCanvas.height);
                const bars = 24;
                const barW = (fullCanvas.width / bars) * 0.6;
                const gap  = (fullCanvas.width / bars) * 0.4;
                for (let i = 0; i < bars; i++) {
                    const h = Math.max(4, Math.abs(Math.sin(Date.now() / 180 + i * 0.5)) * fullCanvas.height * 0.85);
                    const x = i * (barW + gap);
                    const y = (fullCanvas.height - h) / 2;
                    ctx.fillStyle = `rgba(0,212,255,${0.3 + Math.abs(Math.sin(Date.now()/250+i)) * 0.6})`;
                    ctx.fillRect(x, y, barW, h);
                }
            }
            drawFull();
        }
    }
}

function _stopFakeVisualizer() {
    if (pVisualizerAF) { cancelAnimationFrame(pVisualizerAF); pVisualizerAF = null; }
    const canvas = document.getElementById('wave-canvas');
    if (canvas) {
        canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
        canvas._drawing = false;
    }
    const fullCanvas = document.getElementById('full-wave-canvas');
    if (fullCanvas) {
        if (fullCanvas._raf) { cancelAnimationFrame(fullCanvas._raf); fullCanvas._raf = null; }
        fullCanvas.getContext('2d').clearRect(0, 0, fullCanvas.width, fullCanvas.height);
        fullCanvas._drawing = false;
    }
}

/* ── Full player page loader ───────────────────── */

async function loadMediaPage() {
    if (!currentUser) return;
    if (papuMusic.state !== 'ready') await loadPapuMusicCatalog(papuMusic.state === 'offline' || papuMusic.state === 'error');
    // Re-render playlist in case of dynamic changes
    renderPlaylist();
    // Ensure current track info is displayed
    if (papuPlaylist.length && (!pAudio || !pAudio.getAttribute('src'))) loadPapuTrack(curPapuTrack);
    else if (papuPlaylist.length) {
        const t = papuPlaylist[curPapuTrack];
        if (t && t.lrc && !t.lyrics) loadPapuLyrics(t).then(() => _musicLyricsArrived(t));
    }
    // Sync full player play button state
    const fullBtn = document.getElementById('full-play-btn');
    if (fullBtn) fullBtn.innerHTML = pIsPlaying ? '<i class="fa-solid fa-pause"></i>' : '<i class="fa-solid fa-play"></i>';
    // Start full player visualizer if playing
    if (pIsPlaying) _startFakeVisualizer();
    renderPlayerSkinBar();
    loadSavedPlayerSkin();
    populateFeaturedSongSelect();
    loadFeaturedCommunitySong();
}

function seekToLyric(timeSec) {
    if (!pAudio || timeSec === null || timeSec === undefined) return;
    pAudio.currentTime = Math.max(0, timeSec + getLyricOffset());
    _currentLyricsIdx = -1;
    syncLyrics(pAudio.currentTime);
    if (!pIsPlaying) togglePapuMusic();
}

function playTrackByFile(file) {
    const idx = papuPlaylist.findIndex(t => t.file === file);
    if (idx === -1) {
        if (typeof showToast === 'function') showToast('Canción no encontrada en la playlist', '#ff4466');
        return;
    }
    playPapuTrack(idx);
}

/* ── Feature 1: Canción de Perfil ──────────────── */
async function setProfileAnthem(file) {
    if (!currentUser || !window._db) return;
    const track = papuPlaylist.find(t => t.file === file);
    if (!track) return;
    try {
        await apiFetch('PUT', '/users/' + currentUser.nick, { profileAnthem: file });
        currentUser.profileAnthem = file;
        renderPlaylist();
        if (typeof showToast === 'function') showToast('🎵 Canción de perfil: ' + track.title, '#00ffaa');
    } catch (e) {
        if (typeof showToast === 'function') showToast('Error: ' + e.message, '#ff4466');
    }
}

/* ── Feature 6: Skins del Reproductor ──────────── */
const PLAYER_SKINS = [
    { key: 'default',  label: 'Clásico',         cls: '' },
    { key: 'vinyl',    label: 'Vinilo Giratorio', cls: 'player-skin-vinyl' },
    { key: 'cassette', label: 'Cassette Retro',  cls: 'player-skin-cassette' },
    { key: 'miku',     label: 'Miku Cyber',      cls: 'player-skin-miku' },
    { key: 'party',    label: 'Modo Fiesta RGB', cls: 'player-skin-party' }
];

function getUnlockedPlayerSkins() {
    try {
        const arr = JSON.parse(localStorage.getItem('papubank_player_skins') || '["default"]');
        return Array.isArray(arr) ? arr : ['default'];
    } catch (e) { return ['default']; }
}

function unlockPlayerSkin(skinKey) {
    const unlocked = getUnlockedPlayerSkins();
    if (!unlocked.includes(skinKey)) {
        unlocked.push(skinKey);
        localStorage.setItem('papubank_player_skins', JSON.stringify(unlocked));
    }
    applyPlayerSkin(skinKey);
}

function applyPlayerSkin(skinKey) {
    const skin = PLAYER_SKINS.find(s => s.key === skinKey) || PLAYER_SKINS[0];
    const allCls = PLAYER_SKINS.map(s => s.cls).filter(Boolean);
    ['full-player-card', 'mini-player'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        allCls.forEach(c => el.classList.remove(c));
        if (skin.cls) el.classList.add(skin.cls);
    });
    localStorage.setItem('papubank_active_player_skin', skin.key);
    renderPlayerSkinBar();
}

function loadSavedPlayerSkin() {
    const saved = localStorage.getItem('papubank_active_player_skin') || 'default';
    applyPlayerSkin(saved);
}

function renderPlayerSkinBar() {
    const bar = document.getElementById('player-skin-bar');
    if (!bar) return;
    const unlocked = getUnlockedPlayerSkins();
    const active = localStorage.getItem('papubank_active_player_skin') || 'default';
    bar.innerHTML = PLAYER_SKINS.map(s => {
        const isOwned = unlocked.includes(s.key);
        const isActive = active === s.key;
        if (!isOwned) {
            return `<button class="btn btn-secondary" onclick="showPage('market')" style="font-size:10px;padding:4px 8px;opacity:0.6;" title="Compra esta skin en la Tienda">🔒 ${s.label}</button>`;
        }
        return `<button class="btn ${isActive ? 'btn-primary' : 'btn-secondary'}" onclick="applyPlayerSkin('${s.key}')" style="font-size:10px;padding:4px 8px;">${isActive ? '✓ ' : ''}${s.label}</button>`;
    }).join('');
}

/* ── Feature 7: Canción Destacada de la Comunidad ─ */
const FEATURED_SONG_COST = 5000;

async function loadFeaturedCommunitySong() {
    const box = document.getElementById('featured-song-box');
    if (!box || !window._db) return;
    try {
        const snap = await window._fbGetDocs(window._fbCollection(window._db, 'board'));
        const reqs = [];
        snap.forEach(d => {
            const data = d.data() || {};
            if (typeof data.title === 'string' && data.title.startsWith('[DESTACADA]|')) {
                reqs.push({ id: d.id, ...data });
            }
        });
        reqs.sort((a, b) => new Date(b.created || b.created_at || 0) - new Date(a.created || a.created_at || 0));
        if (!reqs.length) {
            box.innerHTML = '<span style="color:var(--text-muted);font-size:12px;">Nadie ha destacado una canción todavía. ¡Sé el primero por 5,000 PPC!</span>';
            return;
        }
        const latest = reqs[0];
        const file = latest.title.split('|')[1] || '';
        const track = papuPlaylist.find(t => t.file === file);
        const label = track ? `${track.title} — ${track.artist}` : file;
        box.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
                <div>
                    <div style="font-size:13px;font-weight:700;color:var(--gold);">🌟 ${escHTML(label)}</div>
                    <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">Pedida por <strong>${escHTML(latest.author || 'Anónimo')}</strong>: "${escHTML(latest.body || '')}"</div>
                </div>
                ${track ? `<button class="btn btn-primary" onclick="playTrackByFile('${track.file.replace(/'/g, "\\'")}')" style="font-size:11px;"><i class="fa-solid fa-play"></i> Escuchar</button>` : ''}
            </div>
        `;
    } catch (e) {
        box.innerHTML = '<span style="color:var(--text-muted);font-size:11px;">No se pudo cargar la canción destacada.</span>';
    }
}

async function requestFeaturedSong() {
    if (!currentUser || !bankAccount || !window._db) return;
    if ((bankAccount.balance || 0) < FEATURED_SONG_COST) {
        showToast('Necesitas ' + FEATURED_SONG_COST.toLocaleString() + ' PPC para destacar una canción', '#ff4466');
        return;
    }
    const sel = document.getElementById('featured-song-select');
    const msgEl = document.getElementById('featured-song-msg');
    const file = sel ? sel.value : '';
    const msg = (msgEl ? msgEl.value : '').trim() || '¡Temazo recomendado para el clan!';
    if (!file) return;

    const ok = await showConfirm('🌟 Destacar Canción', `¿Gastar <strong>${FEATURED_SONG_COST.toLocaleString()} PPC</strong> para destacar esta canción para todo el clan?`);
    if (!ok) return;

    try {
        await window._fbUpdateDoc(window._fbDoc(window._db, 'bank_accounts', currentUser.nick), {
            balance: window._fbIncrement(-FEATURED_SONG_COST)
        });
        await window._fbAddDoc(window._fbCollection(window._db, 'board'), {
            title: '[DESTACADA]|' + file,
            body: msg,
            author: currentUser.nick,
            created: window._fbServerTimestamp()
        });
        if (typeof addTx === 'function') {
            await addTx({ type: 'Música Clan', from: currentUser.nick, to: 'Comunidad', amount: FEATURED_SONG_COST, note: 'Canción destacada: ' + file });
        }
        if (msgEl) msgEl.value = '';
        showToast('🌟 ¡Canción destacada para todo el clan!', '#00ffaa');
        loadFeaturedCommunitySong();
    } catch (e) {
        showToast('Error: ' + e.message, '#ff4466');
    }
}

function populateFeaturedSongSelect() {
    const sel = document.getElementById('featured-song-select');
    if (!sel) return;
    sel.innerHTML = papuPlaylist.map(t => `<option value="${escHTML(t.file)}">${escHTML(t.title)} — ${escHTML(t.artist)}</option>`).join('');
}
