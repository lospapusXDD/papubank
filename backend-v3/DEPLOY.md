# Despliegue seguro del backend v3 (PapusBank)

El backend vive en la PC del usuario: `/home/mmmmmm/.gemini/antigravity/scratch/papusbank-api` (servicio systemd `papusbank`, puerto 3001).
Estos archivos de `backend-v3/` se copian a `src/routes/` y se montan con una línea en `src/app.js`.

| Módulo | Archivo | Montaje | Tabla nueva |
|---|---|---|---|
| Tragaperras | `casino_v3.js` | `/api/v3/casino` | `slot_spins` |
| Préstamos v2 | `loans_v3.js` (+ `patch_legacy_loans.py`) | `/api/v3/loans` | `loans_v2` |
| Cosméticos (color de nick / título) | `patch_users_cosmetics.py` (parchea `src/routes/users.js`) | — | — |

Las tablas se crean solas al arrancar (`CREATE TABLE IF NOT EXISTS`). No se altera ninguna tabla existente.

Estado: **tragaperras desplegada** (2 dic 2026, PR #21). **Préstamos y cosméticos NO desplegados**: la página nueva de Préstamos/Deudas
llama a `/api/v3/loans`, así que el backend se despliega **antes** de mergear el PR del frontend (`M=loans` y luego `M=users`).

Preparación: copiar `backend-v3/*` del repo a `/tmp/pbstage/` en la PC (`casino_v3.js`, `loans_v3.js`, `patch_app.py`,
`patch_legacy_loans.py`, `patch_users_cosmetics.py`).

## Pasos (por módulo; `M=casino`, `M=loans` o `M=users`)

```bash
TS=$(date +%Y-%m-%d-%H%M); BK=/home/mmmmmm/papusbank-backups; API=/home/mmmmmm/.gemini/antigravity/scratch/papusbank-api
# 1) Backup del código y de la base de datos
cd /home/mmmmmm/.gemini/antigravity/scratch
tar czf $BK/api-pre-$M-$TS.tgz --exclude=papusbank-api/node_modules --exclude=papusbank-api/public \
    --exclude=papusbank-api/uploads --exclude=papusbank-api/data papusbank-api
set -a; . $API/.env; set +a
PGPASSWORD=$DB_PASSWORD pg_dump -h ${DB_HOST:-localhost} -p ${DB_PORT:-5432} -U $DB_USER $DB_NAME | gzip > $BK/db-pre-$M-$TS.sql.gz
# 2) Script de reinicio con rollback apuntando a ESTE backup
sed "s#api-pre-[A-Za-z0-9-]*\.tgz#api-pre-$M-$TS.tgz#" $BK/post-restart-kill.sh > $BK/post-restart-kill-$M.sh && chmod 700 $BK/post-restart-kill-$M.sh
# 3) Copiar y montar (los parches son idempotentes y fallan si no encuentran el ancla)
if [ "$M" = users ]; then
  #  nick_color / active_title en PUT /api/users/:nick, validados contra user_inventory
  python3 /tmp/pbstage/patch_users_cosmetics.py $API
else
  cp /tmp/pbstage/${M}_v3.js $API/src/routes/ && python3 /tmp/pbstage/patch_app.py $API $M
fi
#    solo préstamos: la aprobación admin vieja no pisa préstamos v2
[ "$M" = loans ] && python3 /tmp/pbstage/patch_legacy_loans.py $API
chown -R mmmmmm:mmmmmm $API/src
# 4) Chequeo antes de reiniciar
cd $API && node --check src/app.js && node --check src/routes/loans.js && node --check src/routes/users.js && { [ "$M" = users ] || node --check src/routes/${M}_v3.js; }
# 5) Reinicio: systemctl restart da "Access denied"; se mata el proceso y systemd (Restart=always) lo levanta.
#    Si /api/health no responde en 60 s, restaura el tar del paso 1 y vuelve a matar el proceso.
setsid nohup bash $BK/post-restart-kill-$M.sh >/dev/null 2>&1 &
sleep 25; curl -sf http://127.0.0.1:3001/api/health && systemctl show papusbank -p MainPID --value   # PID nuevo + health OK
```

> **Ojo (visto en el deploy de la tragaperras, 2 dic 2026):** el `post-restart-kill-*.sh` lanzado desde el shell admin
> muere junto con el proceso de Node (systemd mata todo el cgroup), así que su rollback automático **no llega a ejecutarse**
> y en `/tmp/pb-post-restart.log` solo queda la línea `restart`. Después del reinicio hay que comprobar el health a mano
> y, si falla, hacer el rollback manual de abajo (o lanzar el script desde una terminal de la PC, fuera del servicio).

## Verificación

- `GET /api/health` → 200.
- Con una cuenta de prueba `zzpb*`: `GET /api/v3/casino/slots/info`, `POST /api/v3/casino/slots/spin {"bet":10}`; el saldo baja la apuesta y sube el premio.
- Préstamos: `GET /api/v3/loans/state`, `POST /api/v3/loans/take {"amount":1000,"days":7}`, `POST /api/v3/loans/pay {"amount":1030}`;
  `POST /api/loans/:id/approve` (admin) devuelve 409 si la cuenta ya tiene un préstamo v2 activo.
- Cosméticos: `PUT /api/users/<nick> {"nick_color":"fire"}` → 403 si no tiene `nick_fire` en el inventario, 200 si lo tiene;
  `{"active_title":"<id del título>"}` igual; `null` o `""` lo quita; valores raros → 400.
- Borrar la cuenta de prueba y sus filas en `slot_spins` / `loans_v2` / `user_inventory`.

## Rollback manual

```bash
cd /home/mmmmmm/.gemini/antigravity/scratch && tar -xzf $BK/api-pre-$M-$TS.tgz && chown -R mmmmmm:mmmmmm papusbank-api
kill $(systemctl show papusbank -p MainPID --value)    # systemd lo relanza
```
Las tablas nuevas pueden quedarse (no las usa nadie más) o borrarse con `DROP TABLE slot_spins;` / `DROP TABLE loans_v2;`.

## Límites (para ajustar en el código)

- Tragaperras: apuesta 10–250.000 PPC, 1 giro cada 0,7 s por usuario, RTP teórico 93,24 %, premio máximo x100.
  Los giros no suman a `total_in`/`total_out` (no inflan logros); solo los premios ≥ x9 van al historial.
- Préstamos: 7/14/30 días al 3/6/10 % fijo, mora 1 %/día del capital (tope 50 %), límite por rango (+bono JJK, +10 % por préstamo pagado, máx. 10).
