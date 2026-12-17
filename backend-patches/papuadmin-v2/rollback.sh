#!/usr/bin/env bash
# PapuAdmin v2 · volver a la versión anterior (usa el último respaldo de install.sh)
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
# Llamado desde install.sh (auto-rollback): corre aquí mismo, sin relanzarse, con el respaldo indicado.
if [ "${PA_FROM_INSTALL:-0}" = 1 ] && [ "${1:-}" != "--inner" ]; then set -- --inner "${2:-}"; fi
if [ "${1:-}" != "--inner" ]; then
  if command -v systemd-run >/dev/null && systemd-run --user --collect --unit="papuadmin-v2-rb-$(date +%s)" bash "$HERE/rollback.sh" --inner "${2:-}" >/dev/null 2>&1; then echo "Rollback en segundo plano. Mira: tail -f $LOG"
  else setsid nohup bash "$HERE/rollback.sh" --inner "${2:-}" >/dev/null 2>&1 < /dev/null & echo "Rollback en segundo plano. Mira: tail -f $LOG"; fi
  exit 0
fi
exec >>"$LOG" 2>&1
echo "===== $(date '+%F %T %Z') PapuAdmin v2 rollback ====="
if [ "${PA_FROM_INSTALL:-0}" != 1 ]; then
  exec 9>"$PUSH/.papuadmin-v2.lock"
  if command -v flock >/dev/null && ! flock -w 120 9; then echo "Hay una instalación en curso; no pude tomar el turno en 120 s."; echo "PAPUADMIN_ROLLBACK_DONE FAIL"; exit 0; fi
fi
done_() { echo "PAPUADMIN_ROLLBACK_DONE $1"; exit 0; }
BK="${2:-$(cat "$PUSH/papuadmin-v2.last-backup" 2>/dev/null)}"
[ -n "$BK" ] && [ -f "$BK/manifest" ] || { echo "No hay respaldo ($BK)"; done_ FAIL; }
api_pid() { ss -ltnpH "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2; }
read -r MODE UNIT PM2NAME < "$BK/run-mode" || MODE=none
PID="$(api_pid)"
[ -n "$PID" ] && [ "$MODE" = node ] && [ -r /proc/$PID/cmdline ] && { rm -f "$BK/node-cmdline" "$BK/node-environ"; cat /proc/$PID/cmdline > "$BK/node-cmdline"; cat /proc/$PID/environ > "$BK/node-environ"; readlink /proc/$PID/cwd > "$BK/node-cwd"; }
echo "Respaldo: $BK · modo=$MODE $UNIT $PM2NAME"
while read -r kind rel; do
  if [ "$kind" = kept ]; then cp -a "$BK/$rel" "$API/$rel" && echo "restaurado $rel"; else rm -f "$API/$rel" && echo "quitado $rel (no existía antes)"; fi
done < "$BK/manifest"
case "$MODE" in
  pm2) pm2 restart "$PM2NAME" ;;
  systemd-user) systemctl --user restart "$UNIT" ;;
  systemd-system) if [ "$(id -u)" = 0 ]; then systemctl restart "$UNIT"; else sudo -n systemctl restart "$UNIT"; fi ;;
  node)
    [ -n "$PID" ] && { kill -TERM "$PID"; for i in $(seq 1 20); do kill -0 "$PID" 2>/dev/null || break; sleep 0.5; done; }
    python3 - "$BK" <<'PY'
import sys, os, subprocess
d = sys.argv[1]
argv = [a.decode() for a in open(os.path.join(d,'node-cmdline'),'rb').read().split(b'\0') if a]
env = dict(x.decode().split('=',1) for x in open(os.path.join(d,'node-environ'),'rb').read().split(b'\0') if b'=' in x)
cwd = open(os.path.join(d,'node-cwd')).read().strip() or '/'
log = open(os.path.join(d,'relaunch.log'),'ab')
subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
PY
    ;;
  *) sudo -n systemctl restart papusbank 2>/dev/null || systemctl --user restart papusbank 2>/dev/null || true ;;
esac
for i in $(seq 1 40); do curl -fsS -o /dev/null -m 3 "http://127.0.0.1:$PORT/api/health" && { echo "API sano"; V=$(curl -sL -m 8 "http://127.0.0.1:$PORT/admin-app" | grep -c 'id="pa3-js"'); echo "/admin-app = $(curl -sL -o /dev/null -w '%{http_code}' -m 8 "http://127.0.0.1:$PORT/admin-app") · panel servido es v2: $V (0 = versión anterior)"; done_ OK; }; sleep 1; done
echo "El API no responde"; done_ FAIL
