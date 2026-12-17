#!/usr/bin/env bash
# PapuAdmin v2 · instalador (se relanza solo en segundo plano)
# Uso en la PC:  cd <carpeta descomprimida>/papuadmin-v2 && bash install.sh
# O desde fuera del cgroup de papusbank:
#   sudo -n systemd-run --unit=papuadmin-v2-install --collect --uid=mmmmmm -E HOME=/home/mmmmmm bash "$PWD/install.sh"
# Revisión 2 (16-dic-2026): preflight (/api/health y /api/control/status), respaldo que no se pisa al reinstalar,
# autocomprobación final que ejecuta rollback.sh si falla, sin instalar paquetes salvo PA_INSTALL_TOOLS=1.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
OWNER_HOME="${PA_HOME:-/home/mmmmmm}"
PUSH="$OWNER_HOME/papubank-push"
LOG="$PUSH/papuadmin-v2.log"
API="${PA_API:-$OWNER_HOME/.gemini/antigravity/scratch/papusbank-api}"
PORT="${PA_PORT:-3001}"
export PATH="/home/mmmmmm/.local/bin:$PATH"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
mkdir -p "$PUSH"

if [ "${1:-}" != "--inner" ]; then
  if command -v systemd-run >/dev/null && systemd-run --user --collect --unit="papuadmin-v2-$(date +%s)" bash "$HERE/install.sh" --inner >/dev/null 2>&1; then
    echo "Instalación lanzada en segundo plano (systemd --user). Mira: tail -f $LOG"
  else
    setsid nohup bash "$HERE/install.sh" --inner >/dev/null 2>&1 < /dev/null &
    echo "Instalación lanzada en segundo plano. Mira: tail -f $LOG"
  fi
  exit 0
fi

exec >>"$LOG" 2>&1
echo "===== $(date '+%F %T %Z') PapuAdmin v2 install (rev2) ====="
finish() { echo "PAPUADMIN_DONE $1"; exit 0; }
BASE="http://127.0.0.1:$PORT"
code() { curl -s -o /dev/null -w '%{http_code}' -m 5 "$BASE$1" 2>/dev/null; }

exec 9>"$PUSH/.papuadmin-v2.lock"
if command -v flock >/dev/null && ! flock -n 9; then echo "Ya hay una instalación o rollback de PapuAdmin v2 en curso. No hago nada."; finish FAIL; fi

api_pid() { ss -ltnpH "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2; }
MODE=none; UNIT=""; PM2NAME=""
detect() {
  local pid cg u; pid="$(api_pid)"
  MODE=none; UNIT=""; PM2NAME=""
  [ -z "$pid" ] && { echo "No hay proceso escuchando en :$PORT"; return; }
  if tr '\0' '\n' < /proc/$pid/environ 2>/dev/null | grep -q '^pm_id='; then
    MODE=pm2; PM2NAME="$(tr '\0' '\n' < /proc/$pid/environ | sed -n 's/^name=//p' | head -1)"; [ -z "$PM2NAME" ] && PM2NAME="$pid"
  else
    cg="$(cat /proc/$pid/cgroup 2>/dev/null)"
    u="$(echo "$cg" | grep -o '[^/]*\.service' | grep -v '^user@' | tail -1)"
    if [ -n "$u" ] && echo "$cg" | grep -q 'user@'; then MODE=systemd-user; UNIT="$u"
    elif [ -n "$u" ]; then MODE=systemd-system; UNIT="$u"
    else MODE=node; fi
  fi
  echo "API pid=$pid modo=$MODE ${UNIT:+unidad=$UNIT} ${PM2NAME:+pm2=$PM2NAME}"
}
save_node_launch() {
  rm -f "$2/node-cmdline" "$2/node-environ"; cat /proc/$1/cmdline > "$2/node-cmdline" 2>/dev/null; cat /proc/$1/environ > "$2/node-environ" 2>/dev/null
  readlink /proc/$1/cwd > "$2/node-cwd" 2>/dev/null
}
start_plain_node() {
  [ -s "$1/node-cmdline" ] || { echo "No hay datos para relanzar node plano"; return 1; }
  python3 - "$1" <<'PY'
import sys, os, subprocess
d = sys.argv[1]
argv = [a.decode() for a in open(os.path.join(d,'node-cmdline'),'rb').read().split(b'\0') if a]
env = dict(x.decode().split('=',1) for x in open(os.path.join(d,'node-environ'),'rb').read().split(b'\0') if b'=' in x)
cwd = open(os.path.join(d,'node-cwd')).read().strip() or '/'
log = open(os.path.join(d,'relaunch.log'),'ab')
subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
print('relanzado:', ' '.join(argv), 'en', cwd)
PY
}
sys_restart() {  # $1 = user|system, $2 = unidad
  if [ "$1" = user ]; then systemctl --user restart "$2"
  elif [ "$(id -u)" = 0 ]; then systemctl restart "$2"; else sudo -n systemctl restart "$2"; fi
}
restart_api() {
  local pid t0; pid="$(api_pid)"; t0=$(date +%s)
  [ -n "$pid" ] && [ "$MODE" = node ] && save_node_launch "$pid" "$BK"
  case "$MODE" in
    pm2) pm2 restart "$PM2NAME" ;;
    systemd-user) sys_restart user "$UNIT" ;;
    systemd-system) sys_restart system "$UNIT" ;;
    node)
      kill -TERM "$pid"; for i in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
      kill -0 "$pid" 2>/dev/null && kill -KILL "$pid"
      start_plain_node "$BK" ;;
    *) if systemctl cat papusbank >/dev/null 2>&1; then sudo -n systemctl start papusbank || systemctl start papusbank
       elif systemctl --user cat papusbank >/dev/null 2>&1; then systemctl --user start papusbank
       else echo "El API no estaba corriendo y no encontré el servicio papusbank"; fi ;;
  esac
  for i in $(seq 1 40); do curl -fsS -o /dev/null -m 3 "$BASE/api/health" && break; sleep 1; done
  echo "Reinicio del API ($MODE): $(( $(date +%s) - t0 )) s hasta responder"
}
health() {
  local ok=0 c
  for i in $(seq 1 40); do curl -fsS -o /dev/null -m 3 "$BASE/api/health" && { ok=1; break; }; sleep 1; done
  [ $ok = 1 ] || { echo "/api/health no responde"; return 1; }
  c="$(code /api/admin/system/v2/ping)"
  echo "health OK · v2/ping sin clave = $c (se espera 401)"
  [ "$c" = 401 ]
}

# ── comprobaciones previas: no se toca nada si algo no cuadra ──
for f in files/routes/papuadmin_v2.js files/admin/admin-app.html patch_app_papuadmin_v2.py rollback.sh; do
  [ -f "$HERE/$f" ] || { echo "Falta $HERE/$f (paquete incompleto)"; finish FAIL; }
done
if [ -f "$HERE/sha256sums" ]; then
  (cd "$HERE" && sha256sum -c --quiet sha256sums >/dev/null 2>&1) && echo "sha256 del paquete OK" || { echo "sha256 del paquete NO coincide (archivo dañado o cambiado). No instalo."; finish FAIL; }
fi
grep -q 'id="pa3-js"' "$HERE/files/admin/admin-app.html" || { echo "El admin-app.html del paquete no parece v2"; finish FAIL; }
[ -d "$API/src" ] || { echo "No encuentro el backend en $API (usa PA_API=...)"; finish FAIL; }
[ -f "$API/src/app.js" ] || { echo "No encuentro $API/src/app.js"; finish FAIL; }
HC="$(code /api/health)"; CS="$(code /api/control/status)"
echo "Antes de instalar: /api/health = $HC · /api/control/status sin clave = $CS"
[ "$HC" = 200 ] || { echo "El API no está sano antes de instalar (/api/health = $HC). No toco nada."; finish FAIL; }
case "$CS" in
  200|401|403) ;;
  *) echo "/api/control/status respondió $CS (se esperaba 200, o 401/403 sin clave). No toco nada."; finish FAIL ;;
esac

TS="$(date +%Y%m%d-%H%M%S)"
BK="$API/backups/papuadmin-v2-$TS"
[ -e "$BK" ] && BK="$BK-$$"
mkdir -p "$BK"
detect
echo "$MODE $UNIT $PM2NAME" > "$BK/run-mode"
[ "$MODE" = node ] && save_node_launch "$(api_pid)" "$BK"

mapfile -t HTMLS < <(find "$API/public" -maxdepth 3 -name admin-app.html 2>/dev/null)
[ ${#HTMLS[@]} -eq 0 ] && mapfile -t HTMLS < <(find "$API" -maxdepth 4 -name admin-app.html -not -path '*/node_modules/*' -not -path '*/backups/*' 2>/dev/null)
[ ${#HTMLS[@]} -eq 0 ] && { echo "No encontré admin-app.html"; finish FAIL; }
echo "admin-app.html: ${HTMLS[*]}"
grep -rn "admin-app" "$API/src" --include=*.js 2>/dev/null | head -3

: > "$BK/manifest"
backup() { if [ -e "$1" ]; then mkdir -p "$BK/$(dirname "${1#$API/}")"; cp -a "$1" "$BK/${1#$API/}"; echo "kept ${1#$API/}" >> "$BK/manifest"; else echo "new ${1#$API/}" >> "$BK/manifest"; fi; }
for f in "${HTMLS[@]}"; do backup "$f"; done
backup "$API/src/routes/papuadmin_v2.js"
backup "$API/src/app.js"
echo "Respaldo nuevo: $BK"; cat "$BK/manifest"

# Si ya estaba instalado v2, el respaldo nuevo contiene v2: el rollback debe seguir usando el respaldo ORIGINAL (anterior a v2).
PREV="$(cat "$PUSH/papuadmin-v2.last-backup" 2>/dev/null)"
KEEP_PREV=0
if [ -n "$PREV" ] && [ -f "$PREV/manifest" ] && [ "$PREV" != "$BK" ]; then
  for f in "${HTMLS[@]}"; do
    rel="${f#$API/}"
    if grep -q 'id="pa3-js"' "$f" && grep -qx "kept $rel" "$PREV/manifest" && [ -f "$PREV/$rel" ] && ! grep -q 'id="pa3-js"' "$PREV/$rel"; then KEEP_PREV=1; fi
  done
fi
if [ $KEEP_PREV = 1 ]; then
  echo "PapuAdmin v2 ya estaba instalado: conservo el respaldo original $PREV para el rollback (el nuevo $BK queda solo de referencia)."
else
  echo "$BK" > "$PUSH/papuadmin-v2.last-backup"
fi
RB_BK="$(cat "$PUSH/papuadmin-v2.last-backup")"

rollback_now() {
  echo "FALLO durante la instalación: ejecuto rollback"
  auto_rollback
}
auto_rollback() {
  echo "AUTO-ROLLBACK: lanzo rollback.sh --inner $RB_BK"
  if [ -f "$HERE/rollback.sh" ]; then
    PA_FROM_INSTALL=1 bash "$HERE/rollback.sh" --inner "$RB_BK"
    echo "AUTO-ROLLBACK: rollback.sh terminó (rc=$?)"
  else
    echo "AUTO-ROLLBACK: no encuentro rollback.sh; restauro a mano"
    while read -r kind rel; do
      if [ "$kind" = kept ]; then cp -a "$RB_BK/$rel" "$API/$rel"; else rm -f "$API/$rel"; fi
    done < "$RB_BK/manifest"
    restart_api
  fi
  HC="$(code /api/health)"; A="$(curl -sL -m 8 "$BASE/admin-app" 2>/dev/null | grep -c 'id="pa3-js"')"
  echo "AUTO-ROLLBACK resultado: /api/health = $HC · panel servido es v2 = $A (0 = volvió el anterior)"
  finish FAIL
}

cp "$HERE/files/routes/papuadmin_v2.js" "$API/src/routes/papuadmin_v2.js" || rollback_now
for f in "${HTMLS[@]}"; do
  if grep -q 'id="pa3-js"' "$f"; then echo "$f ya es v2, se reemplaza igual"; fi
  cp "$HERE/files/admin/admin-app.html" "$f" || rollback_now
done
node --check "$API/src/routes/papuadmin_v2.js" || rollback_now
python3 "$HERE/patch_app_papuadmin_v2.py" "$API" || rollback_now
node --check "$API/src/app.js" || rollback_now
(cd "$API" && node -e "require('./src/routes/papuadmin_v2.js'); console.log('ruta v2 carga bien')") || rollback_now

MISS=(); for t in ydotool wtype xdotool playerctl wpctl pactl brightnessctl spectacle; do if command -v $t >/dev/null; then echo "herramienta $t: OK"; else echo "herramienta $t: falta"; MISS+=($t); fi; done
if [ "${PA_INSTALL_TOOLS:-0}" = 1 ]; then
  PKGS=(); for t in "${MISS[@]}"; do case $t in ydotool|playerctl|brightnessctl) PKGS+=($t);; esac; done
  if [ ${#PKGS[@]} -gt 0 ] && command -v pacman >/dev/null && sudo -n true 2>/dev/null; then
    echo "Instalo (sin actualizar el sistema): ${PKGS[*]}"
    timeout 300 sudo -n pacman -S --needed --noconfirm "${PKGS[@]}" || echo "No se pudieron instalar; sigo igual"
  elif [ ${#PKGS[@]} -gt 0 ]; then echo "No instalo ${PKGS[*]}: sudo sin contraseña no disponible"; fi
  if command -v ydotoold >/dev/null && systemctl --user list-unit-files 2>/dev/null | grep -q '^ydotool\.service'; then
    systemctl --user enable --now ydotool.service || true
  fi
else
  echo "No instalo paquetes del sistema (solo con PA_INSTALL_TOOLS=1). Faltan: ${MISS[*]:-ninguna}"
fi

restart_api
if ! health; then
  echo "El API no quedó sano"
  rollback_now
fi

# ── autocomprobación final ──
echo "----- autocomprobación final -----"
BAD=()
HC="$(code /api/health)"; echo "  /api/health = $HC"; [ "$HC" = 200 ] || BAD+=("/api/health=$HC")
CS="$(code /api/control/status)"; echo "  /api/control/status sin clave = $CS"; case "$CS" in 200|401|403) ;; *) BAD+=("/api/control/status=$CS");; esac
PG="$(code /api/admin/system/v2/ping)"; echo "  /api/admin/system/v2/ping sin clave = $PG (401 esperado)"; [ "$PG" = 401 ] || BAD+=("v2/ping=$PG")
WANT="$(sha256sum "$HERE/files/admin/admin-app.html" | cut -d' ' -f1)"
TMPF="$(mktemp)"
AC="$(curl -sL -m 10 -o "$TMPF" -w '%{http_code}' "$BASE/admin-app" 2>/dev/null)"
GOT="$(sha256sum "$TMPF" | cut -d' ' -f1)"
echo "  /admin-app = $AC · tamaño $(wc -c < "$TMPF") bytes · es el panel v2 del paquete: $([ "$GOT" = "$WANT" ] && echo sí || echo NO)"
[ "$AC" = 200 ] || BAD+=("/admin-app=$AC")
[ "$GOT" = "$WANT" ] || BAD+=("/admin-app no sirve el panel v2")
for f in "${HTMLS[@]}"; do cmp -s "$f" "$HERE/files/admin/admin-app.html" || BAD+=("$f no es el panel v2"); done
grep -q "require('./routes/papuadmin_v2')" "$API/src/app.js" || BAD+=("app.js no monta la ruta v2")
rm -f "$TMPF"
if [ ${#BAD[@]} -eq 0 ]; then
  echo "AUTOCOMPROBACIÓN OK: API sano y panel v2 servido."
  echo "Listo. Para volver atrás: bash $HERE/rollback.sh   (respaldo: $RB_BK)"
  finish OK
fi
echo "AUTOCOMPROBACIÓN FALLÓ: ${BAD[*]}"
auto_rollback
