# PapuAdmin v2 · instalar y volver atrás

Paquete local. No toca GitHub por sí solo.

## Instalar (en la PC, fuera del cgroup de papusbank)
```bash
cd /tmp && tar xzf papuadmin-v2.tgz && cd papuadmin-v2
sudo -n systemd-run --unit=papuadmin-v2-install --collect --uid=mmmmmm -E HOME=/home/mmmmmm bash "$PWD/install.sh"
sleep 45; tail -40 /home/mmmmmm/papubank-push/papuadmin-v2.log   # debe terminar en: PAPUADMIN_DONE OK
```
(También sirve `bash install.sh`: se relanza solo en segundo plano.)

Qué hace: respaldo con fecha en `<API>/backups/papuadmin-v2-<fecha>/`, copia la ruta `src/routes/papuadmin_v2.js` y el `admin-app.html` nuevo, monta la ruta en `src/app.js` (idempotente), revisa herramientas de control (instala ydotool/playerctl/brightnessctl solo si `sudo -n` funciona), detecta cómo corre el API (systemd de sistema o de usuario, pm2 o node plano) y lo reinicia igual. Si algo falla, vuelve solo al respaldo.

Revisión 2: antes de tocar nada comprueba `/api/health` = 200 y que `/api/control/status` responda (200, o 401/403 sin clave). Al final hace una autocomprobación (`/api/health`, `/api/control/status`, `v2/ping` = 401 y que `/admin-app` sirva exactamente el panel v2); si falla, ejecuta `rollback.sh` solo y termina en `PAPUADMIN_DONE FAIL`. Si se reinstala encima de v2, conserva el respaldo original anterior a v2. No instala paquetes del sistema salvo `PA_INSTALL_TOOLS=1`.

## Volver atrás
```bash
cd /tmp/papuadmin-v2 && bash rollback.sh
sleep 30; tail -20 /home/mmmmmm/papubank-push/papuadmin-v2.log   # PAPUADMIN_ROLLBACK_DONE OK
```

## Contenido
- `files/admin/admin-app.html`: panel nuevo
- `files/routes/papuadmin_v2.js`: backend del asistente y del centro rápido (`/api/admin/system/v2`, solo con Clave de control)
- `patch_app_papuadmin_v2.py`: monta la ruta (idempotente, `--dry-run`)
- `papuadmin-v2.bundle`: commit en la rama `papuadmin-v2`
- `tests/`: pruebas (unit.js, e2e.mjs, mockserver.js)
