# backend-patches — cambios para el backend de PapusBank y PapuAdmin (v4)

Estos archivos **no se usan en GitHub Pages**. Son para la PC donde corre la API:

- Carpeta de la API: `/home/mmmmmm/.gemini/antigravity/scratch/papusbank-api`
- Servicio systemd: `papusbank` (puerto **3001**)
- Backups: `/home/mmmmmm/papusbank-backups`

El frontend nuevo **funciona aunque todavía no apliques esto**: si una ruta `/api/v4/...` responde 404,
la página vuelve al comportamiento viejo. Pero la seguridad real solo llega cuando el backend tiene estos módulos.

---

## 1. Qué va en cada sitio

| Archivo de esta carpeta | Destino en la PC (dentro de `papusbank-api/`) | Para qué sirve |
|---|---|---|
| `routes/_v4_common.js` | `src/routes/_v4_common.js` | Funciones comunes (límite de intentos, IP, comparación segura, tokens). |
| `routes/ai_v4.js` | `src/routes/ai_v4.js` | PapuBot v3: la clave de Groq vive en el servidor y las instrucciones las arma el servidor (`POST /api/v4/ai/papubot`). |
| `routes/papubot_guide.js` | `src/routes/papubot_guide.js` | Guía del PapuBot (copia exacta de `js/core/papubot-guide.js`). Ver `docs/papubot-v3-especificacion-backend.md`. |
| `routes/admin_gate_v4.js` | `src/routes/admin_gate_v4.js` | Clave maestra del panel admin de la app, verificada en el servidor (`/api/v4/admin-gate`). |
| `routes/auth_v4.js` | `src/routes/auth_v4.js` | Sesión sin hash: token de renovación, cambiar contraseña, reset por admin (`/api/v4/auth`). |
| `routes/atomic_v4.js` | `src/routes/atomic_v4.js` | Movimientos de dinero en una sola transacción SQL, con reglas y auditoría (`/api/v4/atomic`). |
| `routes/vault_ops_v4.js` | `src/routes/vault_ops_v4.js` | Historial de bóvedas en la base de datos (`/api/v4/vault-ops`). |
| `routes/notifications_v4.js` | `src/routes/notifications_v4.js` | Notificaciones solo del usuario (`/api/v4/notifications/mine`). |
| `middleware/control_guard.js` | `src/middleware/control_guard.js` | Blindaje de PapuAdmin: límite de intentos, 2º factor opcional, lista de IPs, protege `/api/devices` y `/api/video-url`, log de auditoría. |
| `patch_app_v4.py` | (no se copia; se ejecuta) | Monta todo lo anterior en `src/app.js` (idempotente, hace copia `app.js.bak-v4`). |
| `admin/admin-app.html` | el `admin-app.html` que hoy está en `public/` | PapuAdmin móvil: cierra XSS, quita la clave vacía por defecto, 2º factor, modo fluido. |
| `admin/app-admin.js` | el `app-admin.js` que hoy está en `public/` | Panel de escritorio: cierra XSS, no consulta con la pestaña oculta. |
| `admin/webs.html` | (sin cambios, solo de referencia) | Copia del original. |

Para ubicar los archivos de PapuAdmin dentro de `public/`:

```bash
cd /home/mmmmmm/.gemini/antigravity/scratch/papusbank-api
find public -maxdepth 3 \( -name 'admin-app*.html' -o -name 'app-admin.js' -o -name 'webs.html' \)
```

Los commits `backend-patches/admin: copia original...` y el siguiente permiten ver exactamente qué cambió en PapuAdmin
(`git diff 19813d8 -- backend-patches/admin`).

## 2. Antes de tocar nada: backup

```bash
API=/home/mmmmmm/.gemini/antigravity/scratch/papusbank-api
BK=/home/mmmmmm/papusbank-backups; TS=$(date +%Y%m%d-%H%M%S); M=v4
cd /home/mmmmmm/.gemini/antigravity/scratch
tar czf $BK/api-pre-$M-$TS.tgz --exclude=papusbank-api/node_modules papusbank-api   # incluye public/ esta vez
set -a; . $API/.env; set +a
PGPASSWORD=$DB_PASSWORD pg_dump -h ${DB_HOST:-localhost} -p ${DB_PORT:-5432} -U $DB_USER $DB_NAME | gzip > $BK/db-pre-$M-$TS.sql.gz
```

(Ojo: el tar de `backend-v3/DEPLOY.md` excluye `public/`; aquí no, porque también cambian archivos de PapuAdmin.)

## 3. Copiar y montar

```bash
SRC=/ruta/a/papubank/backend-patches          # donde tengas este repo
cp $SRC/routes/*_v4*.js $SRC/routes/_v4_common.js $API/src/routes/
cp $SRC/middleware/control_guard.js $API/src/middleware/
python3 $SRC/patch_app_v4.py $API --dry-run   # muestra qué haría, no escribe
python3 $SRC/patch_app_v4.py $API             # escribe (copia en src/app.js.bak-v4)
# PapuAdmin (reemplaza los archivos que encontraste con find; ejemplo):
cp $SRC/admin/admin-app.html $API/public/admin-app.html
cp $SRC/admin/app-admin.js  $API/public/app-admin.js
```

El script inserta 4 middlewares justo **después** de `app.use(express.json(...))` y 6 rutas después de
`app.use('/api/loans', require('./routes/loans'));`. Si no encuentra esas líneas, falla sin tocar nada.

## 4. Revisar 2 cosas del código actual (importante)

1. **Firma del JWT** — `auth_v4.js` debe firmar el token igual que `src/routes/auth.js`:
   ```bash
   grep -rn "jwt.sign\|JWT_SECRET\|expiresIn" $API/src/ | head
   ```
   Si el payload no es `{ nick, isAdmin }` o el secreto no se llama `JWT_SECRET`, ajusta `signAccessToken()` en
   `src/routes/auth_v4.js` (está marcado). Comprueba también que `jsonwebtoken` esté en `node_modules` (`ls $API/node_modules/jsonwebtoken`).
2. **Formato del hash de contraseñas** — `auth_v4.js` usa el mismo `hashPass` del frontend (prefijo `s2_`, sal = `hash_salt` del usuario o el nick).
   Verifica con `grep -rn "s2_" $API/src/ | head` que coincide.

## 5. Variables del `.env` (solo nombres; nunca subas los valores a GitHub)

Obligatorias para que funcione lo nuevo:

| Variable | Qué poner |
|---|---|
| `GROQ_API_KEY` | Una clave **NUEVA** de Groq (la vieja estaba pública en el repo: revócala en console.groq.com). |
| `ADMIN_PANEL_KEY_SCRYPT` | (recomendado) la clave maestra del panel en forma `sal:hash`. Generarla: `node -e "const c=require('crypto');const k=process.argv[1];const s=c.randomBytes(16);console.log(s.toString('hex')+':'+c.scryptSync(k,s,32).toString('hex'))" 'TU-FRASE-LARGA'` y luego borra esa línea del historial (`history -d`). |
| `ADMIN_PANEL_KEY` | (alternativa más simple) la frase en claro, mínimo 8 caracteres. Usa solo una de las dos. |
| `CONTROL_MIN_KEY_LEN` | Pon `16` y usa una clave de control de 16+ caracteres. Por defecto solo bloquea la clave vacía. |

Opcionales (recomendadas cuando ya todo funcione):

| Variable | Efecto |
|---|---|
| `DISABLE_HASH_LOGIN=1` | Rechaza el viejo auto-login `{nick, hash}`. Actívalo unos días después, cuando la gente ya tenga token de renovación. |
| `RESTRICT_NOTIFICATIONS=1` | `GET /api/notifications` solo devuelve las del usuario (o todas si es admin). |
| `ADMIN_PANEL_ENFORCE=1` | Las rutas `/api/admin` de la app exigen el token de la clave maestra (cabecera `X-Admin-Panel`). PapuAdmin no se ve afectado. |
| `V4_ATOMIC_STRICT=1` | Modo estricto del dinero: solo movimientos con reglas conocidas. Con `0` (por defecto) acepta lo viejo pero igual todo va en una transacción y queda en `money_audit`. En estricto, el "dividir cuenta" y préstamos P2P viejos pueden dar 403. |
| `V4_SELF_REWARD_DAILY_CAP` / `V4_SELF_REWARD_DAILY_CAP_USD` | Tope diario de premios que el usuario se da a sí mismo (por defecto 250000 PPC / 50 USD). |
| `REFRESH_TOKEN_DAYS` | Duración del token de renovación (60). |
| `PAPUBOT_PER_MIN`, `PAPUBOT_PER_DAY`, `GROQ_MODELS` | Límites y modelos de PapuBot (6/min, 120/día). |
| `CONTROL_TOTP_SECRET` | Activa 2º factor en PapuAdmin (secreto base32 de una app autenticadora). La puerta pide el código de 6 dígitos. |
| `CONTROL_IP_ALLOWLIST` | IPs permitidas para PapuAdmin, separadas por coma. |
| `CONTROL_PROTECT_DEVICE_DETAIL=1` | También protege `/api/devices/:id`. |
| `CONTROL_DISALLOW_QUERY_TOKEN=1` | No acepta la clave en la URL (`?token=`). Ojo: la cámara/pantalla de PapuAdmin todavía la usa; actívalo solo si no usas eso. |
| `CONTROL_AUDIT_FILE` | Archivo del log de auditoría (por defecto `./logs/control-audit.log`). |

## 6. Comprobar y reiniciar

```bash
cd $API && for f in src/app.js src/routes/*_v4*.js src/routes/_v4_common.js src/middleware/control_guard.js; do node --check $f || echo "FALLA $f"; done
node -e "require('./src/app')" 2>&1 | head -5     # si tu app.js arranca el servidor al cargarse, sáltate esta línea
```

Si algo falla, **no reinicies**: restaura `src/app.js.bak-v4` o el tar del paso 2.

Reinicio (igual que en `backend-v3/DEPLOY.md`, porque `systemctl restart` da "Access denied"): se mata el proceso y systemd lo levanta.

```bash
kill $(systemctl show papusbank -p MainPID --value)
sleep 20; curl -sf http://127.0.0.1:3001/api/health && systemctl show papusbank -p MainPID --value
```

Si `/api/health` no responde: rollback manual (el automático del script de DEPLOY.md no llega a correr):

```bash
cd /home/mmmmmm/.gemini/antigravity/scratch && tar -xzf $BK/api-pre-$M-$TS.tgz && chown -R mmmmmm:mmmmmm papusbank-api
kill $(systemctl show papusbank -p MainPID --value)
```

Las tablas nuevas (`auth_refresh_tokens`, `money_audit`) se crean solas la primera vez que se usan (`CREATE TABLE IF NOT EXISTS`). `vault_ops` ya existe en el servidor (id, vault_id, nick, type, amount, note, created_at) y `vault_ops_v4.js` solo la lee: no crea ni cambia nada (en papus la tabla es del usuario `postgres`, así que cualquier cambio de esquema allí fallaría).

## 7. Pruebas rápidas después del reinicio

```bash
B=http://127.0.0.1:3001/api
curl -s -o /dev/null -w "%{http_code}\n" -X POST $B/v4/ai/papubot          # 401 = montado (pide login)
curl -s -o /dev/null -w "%{http_code}\n" -X POST $B/v4/admin-gate/unlock    # 401
curl -s -o /dev/null -w "%{http_code}\n" $B/devices                         # 401 sin clave de control
curl -s -o /dev/null -w "%{http_code}\n" -X POST $B/control/session -H 'Content-Type: application/json' -d '{"token":""}'   # debe ser 400/401, NUNCA 200
```

Luego en la app: iniciar sesión, cerrar y reabrir (debe entrar sola), abrir el panel admin con la clave maestra,
hacer una transferencia pequeña y preguntarle algo a PapuBot. En PapuAdmin: entrar con la clave (y el código si activaste 2º factor).

## 8. Qué del frontend depende de esto

| Función en la web | Sin parches (hoy) | Con parches |
|---|---|---|
| PapuBot | Respuestas fijas de respaldo (ya no hay clave en la web) | IA real vía servidor |
| Clave maestra del panel admin | "Modo compatibilidad": entra si tu cuenta ya es admin en el servidor | Clave verificada en servidor, 5 intentos y bloqueo |
| Sesión guardada | Igual que antes pero sin guardar el hash (pide login al caducar el JWT, salvo migración única) | Token de renovación de 60 días, rotativo |
| Dinero (bóvedas, préstamos P2P, dividir) | Pasos uno tras otro (débito primero) | Una sola transacción SQL + auditoría |
| Historial de bóvedas | Solo en este navegador | En la base de datos |
| Notificaciones | Filtradas en el navegador | Filtradas en el servidor |
| Cambiar contraseña / reset por admin | Verifica la contraseña vieja con /auth/login y guarda el hash | En el servidor |

---

## 9. Música servida desde la PC (rama `musica-en-pc`)

Las 119 canciones ya no viven en GitHub: se guardan en la PC y la API las entrega en `/api/v4/music`.
Las letras, que antes estaban escritas dentro de `js/social/media-player.js`, ahora son archivos `.lrc` en la PC.

**Orden recomendado:** primero dejar la música y el módulo funcionando en la PC, comprobar, y **después** publicar el frontend nuevo.
Si se publica el frontend antes, el reproductor mostrará "El servidor todavía no tiene la música instalada" hasta que se monte el módulo.

### 9.1 Carpetas en la PC

| Carpeta | Para qué |
|---|---|
| `/home/mmmmmm/papusbank-media/music` | Biblioteca (`MUSIC_DIR`): `audio/`, `lyrics/`, `covers/`, `catalog.json`, `informes/` |
| `/home/mmmmmm/papusbank-media/nuevas` | Aquí dejas las canciones nuevas que descargues (mp3, m4a, opus…) |

### 9.2 Pasar las 119 canciones actuales

```bash
SRC=/ruta/a/papubank/backend-patches/music      # esta carpeta del repo
bash $SRC/migrar_musica.sh --dry-run            # solo muestra qué haría
bash $SRC/migrar_musica.sh                     # clona el repo y saca assets/audio del commit 9e549f3 (antes de borrar la música)
# o, si ya tienes una copia vieja del repo:  bash $SRC/migrar_musica.sh --repo /ruta/a/copia-vieja
```

Copia los MP3 a `music/audio/`, las letras a `music/lyrics/` y crea `music/catalog.json` (títulos, artistas, duración,
letra y los desfases de letra que tenía el reproductor). No pisa archivos existentes y se puede repetir.
Comprueba: `ls /home/mmmmmm/papusbank-media/music/audio | wc -l` → 119.

### 9.3 Montar el módulo en la API

```bash
API=/home/mmmmmm/.gemini/antigravity/scratch/papusbank-api
BP=/ruta/a/papubank/backend-patches
cp $BP/routes/music_v4.js $API/src/routes/
python3 $BP/patch_app_music.py $API --dry-run
python3 $BP/patch_app_music.py $API            # copia en src/app.js.bak-music
cd $API && node --check src/app.js && node --check src/routes/music_v4.js
```

Luego reiniciar igual que en la sección 6 (`kill $(systemctl show papusbank -p MainPID --value)`).

Variables opcionales en el `.env` de la API:

| Variable | Efecto |
|---|---|
| `MUSIC_DIR` | Carpeta de la música (por defecto `/home/mmmmmm/papusbank-media/music`). |
| `MUSIC_PUBLIC=1` | Cualquiera puede escuchar sin iniciar sesión. Por defecto la música pide sesión. |
| `MUSIC_TOKEN_HOURS` | Horas que vale el permiso de audio que recibe el reproductor (por defecto 6). |
| `MUSIC_SECRET` | Secreto propio para firmar ese permiso; si falta usa `JWT_SECRET`. |

### 9.4 Cómo funciona el acceso

- `GET /api/v4/music/catalog` pide el JWT del usuario (`Authorization: Bearer …`) y devuelve la lista y un `mediaToken` de 6 h.
- El `<audio>` del navegador no puede mandar cabeceras, así que el reproductor pone `?mt=<mediaToken>` en la URL del audio, la letra y la portada.
- El `mediaToken` solo sirve para leer archivos de música; no da acceso a nada más de la API.
- Los archivos se entregan por partes (HTTP Range, respuestas 206), así se puede adelantar la canción sin bajarla entera.
- Límites: 60 peticiones/min al catálogo y 1500/min a archivos por IP (cada salto en la barra abre una petición nueva).

Pruebas:

```bash
B=http://127.0.0.1:3001/api/v4/music
curl -s $B/health                                              # {"ok":true,"tracks":119,...}
curl -s -o /dev/null -w "%{http_code}\n" $B/catalog              # 401 = pide sesión
curl -s -o /dev/null -w "%{http_code}\n" "$B/file/audio/505.mp3"  # 401 sin mt
curl -s -o /dev/null -w "%{http_code}\n" "$B/file/..%2f..%2fsrc/app.js"   # 404
```

Rollback: `cp src/app.js.bak-music src/app.js` y reiniciar. La música en `papusbank-media` no hace falta borrarla.

### 9.5 Agregar canciones nuevas (las ~600 de tu playlist)

1. Deja los archivos descargados en `/home/mmmmmm/papusbank-media/nuevas/` (sirven los nombres de yt-dlp como `Artista - Título (Official Video) [videoid].mp3`).
2. Ejecuta:

```bash
python3 $SRC/ingerir_musica.py --dry-run     # enseña cómo quedaría cada canción y si encuentra letra
python3 $SRC/ingerir_musica.py              # lo hace de verdad
```

Para cada archivo: lee duración y etiquetas (ffprobe), limpia título y artista, convierte solo lo que el navegador no
reproduce bien (flac, wav…) a mp3 192k (`--formato mp3|opus|m4a|conservar`), saca la portada incrustada o la busca en iTunes
(solo si coincide título y artista), busca la letra sincronizada en LRCLIB, guarda todo con nombre limpio
`Artista - Título.ext` en `music/` y lo agrega a `catalog.json` sin duplicados. Los originales pasan a `nuevas/procesadas/`
(o `duplicadas/`, `fallidas/`). Si se corta, al volver a ejecutarlo sigue con lo que falta. El informe queda en
`music/informes/ingesta-FECHA.txt` (con letra sincronizada, solo texto, sin letra, sin portada, duplicadas, fallidas).

Opciones: `--sin-red` (no consulta internet), `--sin-portadas`, `--limite N`, `--entrada`, `--dest`,
`--rehacer-letras` (reintenta letras de canciones que quedaron sin letra sincronizada).

No hace falta reiniciar la API: el catálogo se vuelve a leer cuando cambia `catalog.json`.
Revisa a mano los títulos raros del informe (por ejemplo cuando el archivo se llama "Título - Artista" al revés).

El script **no descarga nada de YouTube**; solo ordena los archivos que ya están en la carpeta.

## PapuAdmin v2 (remodelación del panel)
- `admin/admin-app.html`: panel remodelado (Centro rápido, Papu IA, Cámara IA, ayuda y recorrido).
- `routes/papuadmin_v2.js`: API `/api/admin/system/v2` (solo con Clave de control): resumen, registros, reinicio del API, asistente con lista permitida, confirmación para lo delicado, hora/clima/fútbol.
- `patch_app_papuadmin_v2.py`: monta la ruta en `src/app.js` (idempotente).
- Instalar/volver atrás: ver `papuadmin-v2/README-INSTALAR.md`.
