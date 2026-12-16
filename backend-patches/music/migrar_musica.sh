#!/usr/bin/env bash
# migrar_musica.sh — pasa las 119 canciones de PapusBank (assets/audio del repo) a la PC
# y deja listo MUSIC_DIR con audio/, lyrics/ y catalog.json.
#
# Uso (en la PC):
#   bash migrar_musica.sh [opciones]
# Opciones:
#   --repo RUTA        copia del repo que TODAVÍA tiene assets/audio (antes de borrar la música)
#   --ref COMMIT       si no hay --repo, saca assets/audio con "git archive" de un clon (por defecto 9e549f3)
#   --clone URL        clon de donde sacar --ref (por defecto https://github.com/lospapusXDD/papubank.git)
#   --dest RUTA        MUSIC_DIR (por defecto /home/mmmmmm/papusbank-media/music)
#   --dry-run          solo muestra qué haría
#
# No borra nada del repo ni de GitHub. Se puede volver a ejecutar sin duplicar nada.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="${MUSIC_DIR:-/home/mmmmmm/papusbank-media/music}"
REPO=""; REF="9e549f3"; CLONE="https://github.com/lospapusXDD/papubank.git"; DRY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --repo) REPO="$2"; shift 2;;
    --ref) REF="$2"; shift 2;;
    --clone) CLONE="$2"; shift 2;;
    --dest) DEST="$2"; shift 2;;
    --dry-run) DRY=1; shift;;
    -h|--help) sed -n 2,14p "$0"; exit 0;;
    *) echo "Opción desconocida: $1"; exit 1;;
  esac
done

command -v python3 >/dev/null || { echo "Falta python3"; exit 1; }
[ -f "$HERE/catalog.json" ] || { echo "Falta $HERE/catalog.json (debe estar junto a este script)"; exit 1; }

TMP=""
cleanup() { [ -n "$TMP" ] && rm -rf "$TMP"; }
trap cleanup EXIT

SRC=""
if [ -n "$REPO" ]; then
  SRC="$REPO/assets/audio"
  [ -d "$SRC" ] || { echo "No existe $SRC"; exit 1; }
else
  command -v git >/dev/null || { echo "Falta git (o usa --repo)"; exit 1; }
  TMP="$(mktemp -d)"
  echo "Descargando assets/audio de $CLONE ($REF)…"
  git clone --quiet --no-checkout "$CLONE" "$TMP/repo"
  git -C "$TMP/repo" archive "$REF" assets/audio | tar -x -C "$TMP"
  SRC="$TMP/assets/audio"
fi

N=$(find "$SRC" -maxdepth 1 -type f -iname '*.mp3' | wc -l)
echo "Origen: $SRC ($N mp3)"
echo "Destino: $DEST"
if [ "$DRY" = 1 ]; then echo "--dry-run: no se copia nada"; exit 0; fi

mkdir -p "$DEST/audio" "$DEST/lyrics" "$DEST/covers"
# -n: no pisa archivos que ya existan
cp -n "$SRC"/*.mp3 "$DEST/audio"/
if [ -d "$HERE/lyrics" ]; then cp -n "$HERE/lyrics"/*.lrc "$DEST/lyrics"/ 2>/dev/null || true; fi

# catalog.json: si ya existe (por ejemplo porque ya se agregaron canciones nuevas), se mezclan
# las canciones del repo que falten, sin tocar las demás.
python3 - "$HERE/catalog.json" "$DEST" <<'PY'
import json, os, sys, shutil, time
src, dest = sys.argv[1], sys.argv[2]
new = json.load(open(src, encoding='utf8'))
cp = os.path.join(dest, 'catalog.json')
if os.path.exists(cp):
    cur = json.load(open(cp, encoding='utf8'))
    tracks = cur['tracks'] if isinstance(cur, dict) else cur
    have_files = {t.get('file') for t in tracks}
    have_ids = {t.get('id') for t in tracks}
    added = 0
    for t in new['tracks']:
        if t.get('file') in have_files or t.get('id') in have_ids: continue
        tracks.append(t); added += 1
    shutil.copy(cp, cp + '.bak-' + time.strftime('%Y%m%d-%H%M%S'))
    out = cur if isinstance(cur, dict) else {'version': 1, 'tracks': tracks}
    if isinstance(cur, dict): out['tracks'] = tracks
    print(f'catalog.json ya existía: se agregaron {added} canciones del repo')
else:
    out = new; tracks = new['tracks']
    print(f'catalog.json creado con {len(tracks)} canciones')
missing = [t['audio'] for t in tracks if not os.path.exists(os.path.join(dest, t['audio']))]
nolrc = [t['lrc'] for t in tracks if t.get('lrc') and not os.path.exists(os.path.join(dest, t['lrc']))]
tmp = cp + '.tmp'
json.dump(out, open(tmp, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
os.replace(tmp, cp)
print(f'Total en catálogo: {len(tracks)} · audio faltante: {len(missing)} · letras faltantes: {len(nolrc)}')
for m in missing[:10]: print('  falta', m)
PY

echo
echo "Listo. Contenido de $DEST:"
du -sh "$DEST"/audio "$DEST"/lyrics 2>/dev/null || true
echo "Siguiente paso: montar el módulo de música en la API (ver backend-patches/README.md, sección Música)."
