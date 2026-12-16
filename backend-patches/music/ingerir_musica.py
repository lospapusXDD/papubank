#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ingerir_musica.py — acomoda canciones nuevas en la biblioteca de música de PapusBank (en la PC).

Tú dejas los archivos (mp3, m4a, opus, ogg, flac, wav, webm…) en la carpeta de entrada
(por defecto /home/mmmmmm/papusbank-media/nuevas). Para cada archivo el script:
  1. lee duración y etiquetas con ffprobe;
  2. limpia título y artista (quita "[videoId]" de yt-dlp, "(Official Video)", "(Lyrics)", etc.);
  3. si hace falta, convierte el audio (--formato conservar|mp3|opus|m4a; por defecto "conservar":
     mp3/m4a/opus se quedan igual, y lo que el navegador no reproduce bien —flac, wav, webm/vorbis— pasa a mp3 192k);
  4. saca la portada incrustada o, si no hay, la busca en iTunes Search (se puede apagar con --sin-portadas);
     la guarda pequeña en covers/NOMBRE.jpg;
  5. busca la letra en LRCLIB (primero sincronizada por artista/título/duración, luego /api/search);
     guarda lyrics/NOMBRE.lrc (sincronizada) o .txt (solo texto);
  6. mueve el audio a MUSIC_DIR/audio/ con nombre limpio "Artista - Título.ext";
  7. agrega la canción a catalog.json sin duplicados (mismo archivo de origen, o mismo artista+título y duración parecida);
  8. mueve el original a nuevas/procesadas/ (o nuevas/duplicadas/, nuevas/fallidas/).
Es reanudable: si se corta, al volver a ejecutarlo sigue con lo que falta.
Al final escribe un informe en MUSIC_DIR/informes/.

NO descarga nada de YouTube: solo ordena los archivos que ya están en la carpeta.

Uso:
  python3 ingerir_musica.py                    # procesa la carpeta de entrada
  python3 ingerir_musica.py --dry-run          # muestra qué haría, sin escribir nada
  python3 ingerir_musica.py --sin-red          # no consulta LRCLIB ni iTunes
  python3 ingerir_musica.py --formato mp3      # convierte todo a mp3 192k
  python3 ingerir_musica.py --rehacer-letras   # vuelve a buscar letras de canciones del catálogo que no tienen sincronizada

Solo usa la biblioteca estándar de Python 3 y, si están, ffmpeg/ffprobe (si faltan igual funciona,
pero sin duración exacta, sin conversión y sin sacar portadas incrustadas).
"""
import argparse, hashlib, json, os, re, shutil, subprocess, sys, time, unicodedata
import urllib.parse, urllib.request, urllib.error
from datetime import datetime

AUDIO_EXTS = {'.mp3', '.m4a', '.mp4', '.aac', '.opus', '.ogg', '.oga', '.webm', '.flac', '.wav'}
BROWSER_OK = {'.mp3', '.m4a', '.opus', '.ogg', '.oga'}
UA = 'PapusBank-music-ingest/1.0 (uso personal)'
HAVE_FFPROBE = shutil.which('ffprobe') is not None
HAVE_FFMPEG = shutil.which('ffmpeg') is not None


def log(*a):
    print(*a, flush=True)


# ── utilidades ──────────────────────────────────────────────────────────────
def sha1_file(p):
    h = hashlib.sha1()
    with open(p, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def norm_key(s):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '', s)


def slug(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    s = re.sub(r'[^A-Za-z0-9]+', '-', s).strip('-').lower()
    return s[:70] or 'cancion'


def safe_filename(s):
    s = re.sub(r'[\\/:*?"<>|\x00-\x1f]', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip(' .')
    return s[:120] or 'cancion'


def http_json(url, timeout=15):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/json'})
    try:
        return json.loads(_open(req, timeout).decode('utf8'))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def _open(req, timeout):
    # un reintento si hay error temporal de red o límite (429/5xx)
    for intento in range(2):
        try:
            return urllib.request.urlopen(req, timeout=timeout).read()
        except urllib.error.HTTPError as e:
            if e.code == 404 or intento or e.code not in (429, 500, 502, 503, 504):
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if intento:
                raise
        time.sleep(2)


def http_bytes(url, timeout=20):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    return _open(req, timeout)


# ── lectura de archivos ─────────────────────────────────────────────────────
def probe(path):
    info = {'duration': None, 'tags': {}, 'has_cover': False, 'acodec': None}
    if not HAVE_FFPROBE:
        return info
    try:
        out = subprocess.run(['ffprobe', '-v', 'error', '-show_format', '-show_streams', '-of', 'json', path],
                             capture_output=True, text=True, timeout=60).stdout
        d = json.loads(out or '{}')
    except Exception:
        return info
    fmt = d.get('format', {})
    try:
        info['duration'] = round(float(fmt.get('duration')), 2)
    except Exception:
        pass
    tags = {k.lower(): v for k, v in (fmt.get('tags') or {}).items()}
    for s in d.get('streams', []):
        for k, v in (s.get('tags') or {}).items():
            tags.setdefault(k.lower(), v)
        if s.get('codec_type') == 'audio' and not info['acodec']:
            info['acodec'] = s.get('codec_name')
        if s.get('codec_type') == 'video' and (s.get('disposition') or {}).get('attached_pic'):
            info['has_cover'] = True
    info['tags'] = tags
    return info


# ── limpieza de nombres ─────────────────────────────────────────────────────
NOISE = re.compile(
    r'\s*[\(\[]\s*(?:official\s*(?:music\s*)?(?:video|audio|visuali[sz]er|lyric(?:s)?\s*video|hd\s*video)?|'
    r'official|lyrics?(?:\s*video)?|letra(?:s)?|audio(?:\s*oficial)?|video(?:\s*oficial)?|videoclip(?:\s*oficial)?|'
    r'visuali[sz]er|hd|hq|4k|mv|m/v|explicit|subtitulado|sub\s*español|con\s*letra|traducid[ao]|'
    r'prod\.?\s[^\)\]]*|clip\s*officiel|paroles)\s*[\)\]]',
    re.I)
VID = re.compile(r'\s*[\[\(]([A-Za-z0-9_-]{11})[\]\)]\s*$')


def clean_text(s):
    s = s or ''
    s = s.replace('_', ' ') if ' ' not in s and '_' in s else s
    s = VID.sub('', s)
    prev = None
    while prev != s:
        prev = s
        s = NOISE.sub('', s)
    s = re.sub(r'\s+', ' ', s).strip(' -–—.')
    return s


def guess_names(path, tags):
    stem = os.path.splitext(os.path.basename(path))[0]
    vid = None
    m = VID.search(stem)
    if m:
        vid = m.group(1)
    t_tag = (tags.get('title') or '').strip()
    a_tag = (tags.get('artist') or tags.get('album_artist') or '').strip()
    title = clean_text(t_tag) if t_tag else ''
    artist = clean_text(a_tag) if a_tag else ''
    base = clean_text(stem)
    if not title or not artist:
        parts = re.split(r'\s+[-–—]\s+', base, maxsplit=1)
        if len(parts) == 2:
            fa, ft = clean_text(parts[0]), clean_text(parts[1])
        else:
            fa, ft = '', base
        # "Título - Artista" al revés no se puede saber; se asume "Artista - Título" (formato común)
        if not artist and fa:
            artist = fa
        if not title:
            title = ft
        if artist and title and norm_key(title).startswith(norm_key(artist) + '') and not t_tag and len(parts) == 1:
            pass
    # si el título trae "Artista - Título" y el artista coincide, se quita el prefijo
    if artist and title:
        m2 = re.match(re.escape(artist) + r'\s+[-–—]\s+(.+)$', title, re.I)
        if m2:
            title = m2.group(1).strip()
    # "Artista - Topic" (canales automáticos de YouTube)
    if artist.lower().endswith(' - topic'):
        artist = artist[:-8].strip()
    return title or base or stem, artist or 'Desconocido', vid


# ── conversión ──────────────────────────────────────────────────────────────
def target_ext(src_ext, acodec, fmt):
    if fmt == 'mp3':
        return '.mp3'
    if fmt == 'opus':
        return '.opus'
    if fmt == 'm4a':
        return '.m4a'
    # conservar
    if src_ext in ('.mp3', '.m4a'):
        return src_ext
    if src_ext == '.opus':
        return '.opus'
    if src_ext in ('.ogg', '.oga') and acodec == 'opus':
        return '.opus'
    if src_ext == '.webm' and acodec == 'opus':
        return '.opus'   # se re-empaqueta sin recodificar
    if src_ext == '.mp4' and acodec in ('aac',):
        return '.m4a'
    return '.mp3'


def convert(src, dst, dst_ext, acodec):
    """Devuelve True si se escribió dst. Intenta copiar el flujo si el códec ya sirve."""
    if not HAVE_FFMPEG:
        return False
    copy_ok = (dst_ext == '.opus' and acodec == 'opus') or (dst_ext == '.m4a' and acodec == 'aac') or (dst_ext == '.mp3' and acodec == 'mp3')
    args = ['ffmpeg', '-v', 'error', '-y', '-i', src, '-map', '0:a:0', '-vn']
    if copy_ok:
        args += ['-c:a', 'copy']
    elif dst_ext == '.mp3':
        args += ['-c:a', 'libmp3lame', '-b:a', '192k']
    elif dst_ext == '.opus':
        args += ['-c:a', 'libopus', '-b:a', '128k']
    elif dst_ext == '.m4a':
        args += ['-c:a', 'aac', '-b:a', '192k']
    args += ['-map_metadata', '0', dst]
    r = subprocess.run(args, capture_output=True, text=True, timeout=900)
    return r.returncode == 0 and os.path.exists(dst) and os.path.getsize(dst) > 0


# ── portadas ────────────────────────────────────────────────────────────────
def shrink_image(data_or_path, dst, size=400):
    try:
        from PIL import Image
        import io
        im = Image.open(io.BytesIO(data_or_path) if isinstance(data_or_path, (bytes, bytearray)) else data_or_path)
        im = im.convert('RGB')
        w, h = im.size
        side = min(w, h)
        im = im.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2)).resize((size, size))
        im.save(dst, 'JPEG', quality=82, optimize=True)
        return True
    except Exception:
        pass
    if HAVE_FFMPEG:
        tmp_in = dst + '.in'
        try:
            if isinstance(data_or_path, (bytes, bytearray)):
                open(tmp_in, 'wb').write(data_or_path)
                src = tmp_in
            else:
                src = data_or_path
            r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-vf',
                                f"crop='min(iw,ih)':'min(iw,ih)',scale={size}:{size}", '-frames:v', '1', '-q:v', '4', dst],
                               capture_output=True, timeout=60)
            return r.returncode == 0 and os.path.exists(dst)
        finally:
            if os.path.exists(tmp_in):
                os.remove(tmp_in)
    return False


def embedded_cover(src, dst):
    if not HAVE_FFMPEG:
        return False
    tmp = dst + '.emb'
    try:
        r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-an', '-map', '0:v:0', '-c:v', 'copy', '-f', 'image2', tmp],
                           capture_output=True, timeout=60)
        if r.returncode != 0 or not os.path.exists(tmp) or os.path.getsize(tmp) == 0:
            return False
        return shrink_image(tmp, dst)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def itunes_cover(title, artist, dst):
    try:
        q = urllib.parse.urlencode({'term': f'{artist} {title}' if artist != 'Desconocido' else title,
                                    'entity': 'song', 'limit': 5, 'media': 'music'})
        d = http_json('https://itunes.apple.com/search?' + q)
        res = (d or {}).get('results') or []
        # Solo se acepta un resultado si el título (y el artista, si se conoce) se parecen de verdad;
        # si no, es mejor quedarse sin portada que poner una equivocada.
        best = None
        nt = norm_key(title)
        for r in res:
            rt = norm_key(r.get('trackName', ''))
            ra = norm_key(r.get('artistName', ''))
            title_ok = bool(nt) and bool(rt) and (rt == nt or (len(nt) >= 4 and (nt in rt or rt in nt)))
            na = norm_key(artist)
            artist_ok = artist == 'Desconocido' or not na or na in ra or ra in na
            if title_ok and artist_ok:
                best = r; break
        if not best or not best.get('artworkUrl100'):
            return False, None
        url = best['artworkUrl100'].replace('100x100bb', '600x600bb')
        ok = shrink_image(http_bytes(url), dst)
        alb = best.get('collectionName')
        return ok, alb
    except Exception:
        return False, None


# ── letras (LRCLIB) ─────────────────────────────────────────────────────────
def lrc_pick(cands, duration):
    best, score = None, -1
    for c in cands or []:
        if not (c.get('syncedLyrics') or c.get('plainLyrics') or c.get('instrumental')):
            continue
        s = 2 if c.get('syncedLyrics') else 1
        if duration and c.get('duration'):
            diff = abs(float(c['duration']) - float(duration))
            if diff <= 3: s += 2
            elif diff <= 8: s += 1
            elif diff > 20: s -= 2
        if s > score:
            best, score = c, s
    return best


def fetch_lyrics(title, artist, album, duration):
    """Devuelve (texto, sincronizada:bool, fuente) o (None, False, motivo)."""
    base = 'https://lrclib.net/api'
    try:
        if artist and artist != 'Desconocido' and duration:
            q = {'artist_name': artist, 'track_name': title, 'duration': int(round(duration))}
            if album:
                q['album_name'] = album
            d = http_json(base + '/get?' + urllib.parse.urlencode(q))
            if d and d.get('syncedLyrics'):
                return d['syncedLyrics'], True, 'lrclib/get'
            plain = d.get('plainLyrics') if d else None
        else:
            plain = None
        q = {'track_name': title}
        if artist and artist != 'Desconocido':
            q['artist_name'] = artist
        cands = http_json(base + '/search?' + urllib.parse.urlencode(q)) or []
        if not cands and artist and artist != 'Desconocido':
            cands = http_json(base + '/search?' + urllib.parse.urlencode({'q': f'{artist} {title}'})) or []
        best = lrc_pick(cands, duration)
        if best:
            if best.get('instrumental') and not (best.get('syncedLyrics') or best.get('plainLyrics')):
                return '[instrumental]', False, 'lrclib (instrumental)'
            if best.get('syncedLyrics'):
                return best['syncedLyrics'], True, 'lrclib/search'
            if best.get('plainLyrics'):
                return best['plainLyrics'], False, 'lrclib/search (sin tiempos)'
        if plain:
            return plain, False, 'lrclib/get (sin tiempos)'
        return None, False, 'sin letra en LRCLIB'
    except Exception as e:
        return None, False, 'error LRCLIB: ' + str(e)[:80]


def plain_from_lrc(txt):
    return re.sub(r'\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]', '', txt or '')


# ── catálogo ────────────────────────────────────────────────────────────────
def load_catalog(path):
    if not os.path.exists(path):
        return {'version': 1, 'tracks': []}
    d = json.load(open(path, encoding='utf8'))
    return d if isinstance(d, dict) else {'version': 1, 'tracks': d}


def save_catalog(path, cat):
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf8') as f:
        json.dump(cat, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def find_duplicate(cat, title, artist, duration, src_hash):
    for t in cat['tracks']:
        if src_hash and t.get('srcSha1') == src_hash:
            return t, 'mismo archivo'
        if norm_key(t.get('title')) == norm_key(title) and (artist == 'Desconocido' or t.get('artist') == 'Desconocido' or norm_key(t.get('artist')) == norm_key(artist)):
            d0 = t.get('duration')
            if not duration or not d0 or abs(float(d0) - float(duration)) <= 4:
                return t, 'mismo título/artista'
    return None, None


def unique_path(folder, name, ext):
    p = os.path.join(folder, name + ext)
    i = 2
    while os.path.exists(p):
        p = os.path.join(folder, f'{name} ({i}){ext}')
        i += 1
    return p


def move_to(src, folder, dry):
    if dry:
        return
    os.makedirs(folder, exist_ok=True)
    dst = unique_path(folder, os.path.splitext(os.path.basename(src))[0], os.path.splitext(src)[1])
    shutil.move(src, dst)


# ── principal ───────────────────────────────────────────────────────────────
def main():
    ap = argparse.ArgumentParser(description='Acomoda canciones nuevas en la biblioteca de PapusBank')
    ap.add_argument('--entrada', default=os.environ.get('MUSIC_INBOX', '/home/mmmmmm/papusbank-media/nuevas'))
    ap.add_argument('--dest', default=os.environ.get('MUSIC_DIR', '/home/mmmmmm/papusbank-media/music'))
    ap.add_argument('--formato', choices=['conservar', 'mp3', 'opus', 'm4a'], default=os.environ.get('MUSIC_FORMAT', 'conservar'))
    ap.add_argument('--sin-red', action='store_true', help='no consulta LRCLIB ni iTunes')
    ap.add_argument('--sin-portadas', action='store_true', help='no busca portadas en iTunes (sí usa la incrustada)')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--limite', type=int, default=0, help='procesa como máximo N archivos')
    ap.add_argument('--rehacer-letras', action='store_true', help='reintenta letras de canciones del catálogo sin letra sincronizada')
    ap.add_argument('--pausa', type=float, default=0.4, help='segundos de espera entre consultas a internet')
    a = ap.parse_args()

    dest = os.path.abspath(a.dest)
    cat_path = os.path.join(dest, 'catalog.json')
    for sub in ('audio', 'lyrics', 'covers', 'informes'):
        if not a.dry_run:
            os.makedirs(os.path.join(dest, sub), exist_ok=True)
    if not HAVE_FFPROBE:
        log('AVISO: no está ffprobe; no habrá duración exacta.')
    if not HAVE_FFMPEG:
        log('AVISO: no está ffmpeg; no se convertirá nada ni se sacarán portadas incrustadas.')
    cat = load_catalog(cat_path)

    if a.rehacer_letras:
        return redo_lyrics(a, dest, cat, cat_path)

    inbox = os.path.abspath(a.entrada)
    if not os.path.isdir(inbox):
        log('No existe la carpeta de entrada:', inbox)
        return 1
    files = []
    for root, dirs, names in os.walk(inbox):
        dirs[:] = [d for d in dirs if d not in ('procesadas', 'duplicadas', 'fallidas') and not d.startswith('.')]
        for n in names:
            if os.path.splitext(n)[1].lower() in AUDIO_EXTS and not n.startswith('.'):
                files.append(os.path.join(root, n))
    files.sort()
    if a.limite:
        files = files[:a.limite]
    log(f'{len(files)} archivos en {inbox}')

    rep = {'fecha': datetime.now().isoformat(timespec='seconds'), 'entrada': inbox, 'destino': dest,
           'agregadas': [], 'sincronizadas': [], 'solo_texto': [], 'sin_letra': [], 'duplicadas': [], 'fallidas': [], 'sin_portada': []}
    changed = False
    for i, src in enumerate(files, 1):
        name = os.path.basename(src)
        try:
            # archivo todavía copiándose: si cambió de tamaño hace poco, se deja para la próxima
            s1 = os.path.getsize(src); time.sleep(0.05)
            if os.path.getsize(src) != s1 or time.time() - os.path.getmtime(src) < 3:
                log(f'[{i}] {name}: parece que todavía se está copiando, se deja para la próxima')
                continue
            if os.path.getsize(src) < 1024:
                raise RuntimeError('archivo vacío o demasiado pequeño')
            info = probe(src)
            if HAVE_FFPROBE and not info['duration'] and not info['acodec']:
                raise RuntimeError('ffprobe no reconoce el archivo (¿corrupto?)')
            title, artist, vid = guess_names(src, info['tags'])
            album = clean_text(info['tags'].get('album', ''))
            dur = info['duration']
            h = sha1_file(src)
            dup, why = find_duplicate(cat, title, artist, dur, h)
            if dup:
                log(f'[{i}] {name}: duplicada de "{dup.get("artist")} - {dup.get("title")}" ({why})')
                rep['duplicadas'].append({'archivo': name, 'igual_a': f'{dup.get("artist")} - {dup.get("title")}', 'motivo': why})
                move_to(src, os.path.join(inbox, 'duplicadas'), a.dry_run)
                continue

            src_ext = os.path.splitext(src)[1].lower()
            ext = target_ext(src_ext, info['acodec'], a.formato)
            if ext != src_ext and not HAVE_FFMPEG:
                if src_ext in BROWSER_OK:
                    ext = src_ext
                else:
                    raise RuntimeError('hace falta ffmpeg para convertir ' + src_ext)
            base = safe_filename(f'{artist} - {title}' if artist != 'Desconocido' else title)
            log(f'[{i}] {name}  →  {artist} — {title}  ({dur or "?"} s, {src_ext}→{ext})')
            if a.dry_run:
                if not a.sin_red:
                    lyr, synced, srcly = fetch_lyrics(title, artist, album, dur)
                    log('      letra:', srcly)
                    time.sleep(a.pausa)
                continue

            audio_dst = unique_path(os.path.join(dest, 'audio'), base, ext)
            if ext == src_ext:
                shutil.copy2(src, audio_dst)
            else:
                if not convert(src, audio_dst, ext, info['acodec']):
                    if src_ext in BROWSER_OK:
                        audio_dst = unique_path(os.path.join(dest, 'audio'), base, src_ext)
                        shutil.copy2(src, audio_dst); ext = src_ext
                    else:
                        raise RuntimeError('falló la conversión')
            stem = os.path.splitext(os.path.basename(audio_dst))[0]

            # portada
            cover_rel, alb2 = None, None
            cover_dst = os.path.join(dest, 'covers', stem + '.jpg')
            got = info['has_cover'] and embedded_cover(src, cover_dst)
            if not got and not a.sin_red and not a.sin_portadas:
                got, alb2 = itunes_cover(title, artist, cover_dst)
                time.sleep(a.pausa)
            if got:
                cover_rel = 'covers/' + stem + '.jpg'
            else:
                rep['sin_portada'].append(f'{artist} - {title}')

            # letra
            lrc_rel, synced, srcly = None, False, 'sin red'
            if not a.sin_red:
                lyr, synced, srcly = fetch_lyrics(title, artist, album or alb2 or '', dur)
                time.sleep(a.pausa)
                if lyr:
                    lrc_rel = 'lyrics/' + stem + ('.lrc' if synced else '.txt')
                    head = f'[ti:{title}]\n[ar:{artist}]\n' if synced else ''
                    with open(os.path.join(dest, lrc_rel), 'w', encoding='utf8') as f:
                        f.write(head + lyr.strip('\n') + '\n')
            label = f'{artist} - {title}'
            rep['agregadas'].append(label)
            (rep['sincronizadas'] if synced else rep['solo_texto'] if lrc_rel else rep['sin_letra']).append(
                label if lrc_rel or synced else f'{label} ({srcly})')
            log('      letra:', srcly, '· portada:', 'sí' if cover_rel else 'no')

            tid = slug(f'{artist}-{title}')
            ids = {t.get('id') for t in cat['tracks']}
            if tid in ids:
                tid += '-' + h[:6]
            cat['tracks'].append({
                'id': tid, 'file': os.path.basename(audio_dst), 'title': title, 'artist': artist,
                'album': album or alb2 or '', 'duration': dur,
                'audio': 'audio/' + os.path.basename(audio_dst), 'lrc': lrc_rel, 'cover': cover_rel,
                'lyricsSynced': bool(synced), 'source': 'ingesta', 'srcName': name, 'srcSha1': h,
                **({'youtubeId': vid} if vid else {}),
            })
            save_catalog(cat_path, cat)
            changed = True
            move_to(src, os.path.join(inbox, 'procesadas'), False)
        except KeyboardInterrupt:
            log('Interrumpido; lo hecho ya está guardado en catalog.json.')
            break
        except Exception as e:
            log(f'[{i}] {name}: FALLÓ: {e}')
            rep['fallidas'].append({'archivo': name, 'error': str(e)[:200]})
            move_to(src, os.path.join(inbox, 'fallidas'), a.dry_run)

    if a.dry_run:
        log('--dry-run: no se escribió nada')
        return 0
    rp = os.path.join(dest, 'informes', 'ingesta-' + datetime.now().strftime('%Y%m%d-%H%M%S') + '.txt')
    with open(rp, 'w', encoding='utf8') as f:
        f.write('Informe de ingesta de música — ' + rep['fecha'] + '\n')
        f.write(f"Agregadas: {len(rep['agregadas'])} · con letra sincronizada: {len(rep['sincronizadas'])} · "
                f"solo texto: {len(rep['solo_texto'])} · sin letra: {len(rep['sin_letra'])} · "
                f"duplicadas: {len(rep['duplicadas'])} · fallidas: {len(rep['fallidas'])} · sin portada: {len(rep['sin_portada'])}\n\n")
        for k, tit in [('sincronizadas', 'CON LETRA SINCRONIZADA'), ('solo_texto', 'SOLO LETRA SIN TIEMPOS'), ('sin_letra', 'SIN LETRA'),
                       ('sin_portada', 'SIN PORTADA'), ('duplicadas', 'DUPLICADAS (no agregadas)'), ('fallidas', 'FALLIDAS')]:
            f.write(f'== {tit} ({len(rep[k])}) ==\n')
            for x in rep[k]:
                f.write('  - ' + (x if isinstance(x, str) else json.dumps(x, ensure_ascii=False)) + '\n')
            f.write('\n')
    json.dump(rep, open(rp[:-4] + '.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    log(f"Resumen: {len(rep['agregadas'])} agregadas, {len(rep['sincronizadas'])} con letra sincronizada, "
        f"{len(rep['solo_texto'])} solo texto, {len(rep['sin_letra'])} sin letra, {len(rep['duplicadas'])} duplicadas, {len(rep['fallidas'])} fallidas")
    log('Informe:', rp)
    log('Total en catálogo:', len(cat['tracks']))
    return 0


def redo_lyrics(a, dest, cat, cat_path):
    n = 0
    for t in cat['tracks']:
        if t.get('lyricsSynced'):
            continue
        lyr, synced, srcly = fetch_lyrics(t.get('title', ''), t.get('artist', ''), t.get('album', ''), t.get('duration'))
        time.sleep(a.pausa)
        if not lyr:
            continue
        stem = os.path.splitext(os.path.basename(t['audio']))[0]
        rel = 'lyrics/' + safe_filename(stem) + ('.lrc' if synced else '.txt')
        if a.dry_run:
            log('(dry-run)', t.get('title'), '→', srcly); continue
        with open(os.path.join(dest, rel), 'w', encoding='utf8') as f:
            f.write((f"[ti:{t.get('title','')}]\n[ar:{t.get('artist','')}]\n" if synced else '') + lyr.strip('\n') + '\n')
        t['lrc'] = rel; t['lyricsSynced'] = bool(synced); n += 1
        log(t.get('artist'), '-', t.get('title'), '→', srcly)
    if not a.dry_run and n:
        save_catalog(cat_path, cat)
    log('Letras actualizadas:', n)
    return 0


if __name__ == '__main__':
    sys.exit(main())
