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

---

# Nivel 2: Exchange, Bolsa, Inversiones y Cumpleaños (`M=eco`)

**Estado: NO desplegado.** El frontend v4 (`js/v4/*.js`) llama a `/api/v3/exchange`, `/api/v3/stocks`, `/api/v3/invest` y
`/api/v3/birthdays`: el backend va **antes** de mergear el PR del frontend. Sin el backend, esas cuatro páginas muestran error.

| Módulo | Archivo | Montaje | Tablas nuevas / cambios |
|---|---|---|---|
| Exchange | `exchange_v3.js` | `/api/v3/exchange` | — (usa `bank_accounts.balance` y `users.pusd_balance`) |
| Bolsa | `stocks_v3.js` | `/api/v3/stocks` | `v3_meta`, `stock_holdings`, `stock_trades` |
| Inversiones | `invest_v3.js` | `/api/v3/invest` | usa `investments` (filas nuevas `type='v3'`) |
| Cumpleaños | `birthdays_v3.js` | `/api/v3/birthdays` | `birthday_meta`, `birthday_claims`, `birthday_wishes` |
| Fix crítico de `/api/bank/mint` | `patch_bank_mint.py` (parchea `src/routes/bank.js`) | — | — |

**Migraciones únicas (se hacen solas en el primer request, con advisory lock):**
- Bolsa: copia `users.stocks` (JSON viejo) a `stock_holdings`, con costo = acciones × precio base. `users.stocks` se sigue
  actualizando en cada operación, así que el frontend viejo sigue viendo las acciones. Flag `stocks_migrated` en `v3_meta`.
- Inversiones: marca las filas `active` existentes con `data.legacy=true`. Al vencer pagan su `expected_return` (máx. una vez).
- Cumpleaños: copia `users.birthday` a `birthday_meta` con `set_by='legacy'` (cobran el bono el día de su cumple sin esperar 30 días).

Preparación: copiar a `/tmp/pbstage/` en la PC `exchange_v3.js`, `stocks_v3.js`, `invest_v3.js`, `birthdays_v3.js`,
`patch_app.py` y `patch_bank_mint.py`.

```bash
M=eco; TS=$(date +%Y-%m-%d-%H%M); BK=/home/mmmmmm/papusbank-backups; API=/home/mmmmmm/.gemini/antigravity/scratch/papusbank-api
# 1) Backup del código y de la base de datos
cd /home/mmmmmm/.gemini/antigravity/scratch
tar czf $BK/api-pre-$M-$TS.tgz --exclude=papusbank-api/node_modules --exclude=papusbank-api/public \
    --exclude=papusbank-api/uploads --exclude=papusbank-api/data papusbank-api
set -a; . $API/.env; set +a
PGPASSWORD=$DB_PASSWORD pg_dump -h ${DB_HOST:-localhost} -p ${DB_PORT:-5432} -U $DB_USER $DB_NAME | gzip > $BK/db-pre-$M-$TS.sql.gz
ls -la $BK/api-pre-$M-$TS.tgz $BK/db-pre-$M-$TS.sql.gz      # que no estén vacíos
# 2) Script de reinicio con rollback apuntando a ESTE backup
sed "s#api-pre-[A-Za-z0-9-]*\.tgz#api-pre-$M-$TS.tgz#" $BK/post-restart-kill.sh > $BK/post-restart-kill-$M.sh && chmod 700 $BK/post-restart-kill-$M.sh
# 3) Copiar los 4 módulos, montarlos (idempotente) y parchear /mint
cp /tmp/pbstage/{exchange,stocks,invest,birthdays}_v3.js $API/src/routes/
python3 /tmp/pbstage/patch_app.py $API eco
python3 /tmp/pbstage/patch_bank_mint.py $API
chown -R mmmmmm:mmmmmm $API/src
# 4) Chequeo de sintaxis antes de reiniciar (si algo falla, NO reiniciar: restaurar el tar del paso 1)
cd $API && for f in src/app.js src/routes/bank.js src/routes/{exchange,stocks,invest,birthdays}_v3.js; do node --check $f || echo "FALLA $f"; done
# 5) Reinicio (systemctl da "Access denied"): matar el proceso; systemd lo relanza
setsid nohup bash $BK/post-restart-kill-$M.sh >/dev/null 2>&1 &
# 6) Health check A MANO (el rollback automático del script puede no llegar a ejecutarse, ver la nota de arriba)
sleep 25; curl -sf http://127.0.0.1:3001/api/health && systemctl show papusbank -p MainPID --value
```

## Verificación (`M=eco`)

Con una cuenta de prueba `zzpb*` (y borrarla al final):
- `GET /api/v3/exchange/state` → saldos y tasa 10.000. `POST /api/v3/exchange/swap {"from":"PPC","amount":"10000"}` → −10.000 PPC, +1,00 P-USD.
  `{"from":"PUSD","amount":"0.5"}` → +5.000 PPC. Montos negativos, con letras o mayores que el saldo → 400.
- `POST /api/bank/mint` como no-admin con `pusdDeduct` 0,01 y `amount` 999999 → **400** (antes se acuñaba gratis).
- `GET /api/v3/stocks/quotes` → 8 símbolos. `POST /api/v3/stocks/trade {"sym":"papu_coin","side":"buy","shares":1,"limit":<ask×1.01>}`
  y luego `side:"sell"`: el saldo cambia y `stock_holdings` / `users.stocks` coinciden.
  `SELECT count(*) FROM stock_holdings;` > 0 si alguien tenía acciones viejas.
- `POST /api/v3/invest/open {"plan":"flex","amount":1000}` → −1.000. `POST /api/v3/invest/withdraw {"id":…}` → +1.000 (+ interés).
- `GET /api/v3/birthdays/state` → lista sin años. `POST /api/v3/birthdays/set {"date":"2000-05-05"}` → 200; un segundo set → 429 (30 días).
- Abrir las 4 páginas en el navegador: sin errores en consola.

## Rollback (`M=eco`)

```bash
cd /home/mmmmmm/.gemini/antigravity/scratch && tar -xzf $BK/api-pre-eco-$TS.tgz && chown -R mmmmmm:mmmmmm papusbank-api
kill $(systemctl show papusbank -p MainPID --value)    # systemd lo relanza
```
Las tablas nuevas pueden quedarse. Si hubo operaciones nuevas en la Bolsa, `users.stocks` ya está al día (se sincroniza en
cada orden). Las inversiones v3 abiertas quedan en `investments` con `type='v3'`; el código viejo no las paga.

## Límites (`M=eco`)

- Exchange: 1 P-USD = 10.000 PPC, mín. 100 PPC, máx. 1e15 PPC / 1e11 P-USD por cambio, 8 cambios / 10 s.
- Bolsa: diferencial 0,5 % por lado, máx. 1.000.000 acciones por orden, 10 órdenes / 10 s, la orden se frena si el precio
  se mueve más que el límite (1 % en la UI). El precio es determinista con semilla secreta en `v3_meta` y vuelve a su base.
- Inversiones: Flex 0,25 %/día (tope 30 días), Escudo 7 d +5 % (mín. 200), Cohete 14 d +15 % (mín. 1.000),
  Supernova 30 d +45 % (mín. 5.000). Romper antes cuesta 5 % del capital. Máx. 8 abiertas y 1e13 PPC por inversión.
- Cumpleaños: bono 50.000 PPC una vez al año, el día del cumple (hora de Bogotá). Cambiar la fecha: 1 vez cada 30 días;
  el bono exige que la fecha lleve 30 días puesta (o venga del sistema viejo / del admin). Felicitaciones: 1 por persona y año, 140 caracteres.
