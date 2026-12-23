# Reto 5 (ideas con Grok, 11–20) — Backend de PapusBank

Escrita el 2026-12-23 por el lado web. Lo hace la sesión de la PC en `papusbank-api` (`/home/mmmmmm/.gemini/antigravity/scratch/papusbank-api`).
Reglas de siempre: copia de la base (`pg_dump`) y de los archivos que toques antes, **solo añadir**, sin leer ni mostrar `.env` ni claves, sin tocar cuentas reales ni PPC, cuentas de prueba `zzpt_` borradas al final, ninguna prueba manda avisos al grupo de WhatsApp. Al terminar, un resumen de lo que quedó y cualquier diferencia con esto.

La web ya está lista para todo (`js/core/papu-plus5.js`, `estado/`, `ia-chat/visor.js`, `scripts/`). Las ideas 14 a 19 no necesitan nada del servidor.

## B1. Dos logins del mismo nick en el mismo segundo (idea 11, necesario)
Síntoma (lo vio la PC en el reto 4): si dos equipos entran con el mismo nick en el mismo segundo, uno recibe **500** porque choca al guardar en `refresh_tokens`.
Causa probable: el token (o su hash) sale igual para los dos. Un JWT firmado con el mismo `{nick, iat}` en el mismo segundo es **idéntico**, y si el refresh token o su id se arma con eso, la segunda fila viola el `UNIQUE`.
Arreglo:
- Que cada refresh token sea `crypto.randomBytes(32).toString('base64url')` (o similar), nunca derivado del JWT, del nick ni de la hora. Guardar su hash como hasta ahora.
- Añadir un `jti: crypto.randomUUID()` al payload del JWT de acceso, así dos JWT del mismo segundo ya no son iguales.
- Si el `INSERT` en `refresh_tokens` da `23505` (unique), generar otro token y reintentar una vez, en vez de responder 500.
- Revisar lo mismo en `POST /api/auth/login`, `POST /api/v4/auth/session` y `POST /api/v4/auth/refresh` (la rotación).
- No cambiar las columnas ni borrar tokens que ya existen: las sesiones abiertas siguen valiendo.

Pruebas: con una cuenta `zzpt_login`, 5 rondas de 2 `POST /api/auth/login` **en paralelo** (`Promise.all`) → siempre 200 y 200, tokens distintos, y los dos refresh tokens sirven en `/api/v4/auth/refresh`. Lo mismo con 2 `POST /api/v4/auth/session` en paralelo. Borrar la cuenta y sus filas de `refresh_tokens` al final.

La web, mientras tanto, reintenta una vez si el login da 5xx, así que el choque ya casi no se nota.

## B2. Avisos push del visor con la página cerrada (idea 13)
El visor (`/ia-chat/`) ya se suscribe a push si el servidor tiene claves VAPID, y ahora se pasa solo a push cuando estén. Hoy el servicio no tiene `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`, por eso `GET /api/v4/ia-chat/status` dice `push: false`.
1. Copiar `backend-patches/scripts/ia-chat-vapid.js` a `papusbank-api/scripts/`.
2. Correr `node scripts/ia-chat-vapid.js` en la carpeta de la API. Crea `IA_CHAT_VAPID_PUBLIC_KEY`, `IA_CHAT_VAPID_PRIVATE_KEY` e `IA_CHAT_VAPID_SUBJECT` en el `.env` **solo si no existen**. No lee ni imprime valores (del `.env` solo mira si una línea empieza con esos nombres). Necesita el paquete `web-push`, que ya usa PapusWhats; si no está, no cambia nada.
3. Reiniciar el servicio como dice `backend-v3/DEPLOY.md` y comprobar `GET /api/health` 200.
4. Con un JWT de admin, `GET /api/v4/ia-chat/status` → `push: true` y `GET /api/v4/ia-chat/push/key` → `{publicKey}`. No mandar ningún aviso de prueba a nadie.
Si PapusWhats ya tiene sus propias claves con otros nombres, no tocarlas: el visor usa las `IA_CHAT_*`.

## B3. Pruebas de rutas antes de cada update (idea 20)
- `scripts/probar-rutas.mjs` revisa 6 rutas clave **solo con GET y sin sesión** (salud, saldo y movimientos sin sesión → 401, PapusWhats, chat de las IAs, música). No deja intentos de login en los registros.
- Antes y después de cada reinicio o despliegue en la PC: `node scripts/probar-rutas.mjs http://127.0.0.1:3001`. Si después falla y antes pasaba, volver a la copia como dice `DEPLOY.md`.
- En GitHub ya corre solo en cada push a `main` y en cada PR (`.github/workflows/probar-web.yml`), junto con `scripts/probar-web.mjs`, que revisa la web sin servidor.
- Si alguna ruta real se llama distinto, decirlo en el resumen para ajustar el script (no inventar rutas nuevas para que pase).

## B4. `/api/health` con CORS (idea 12, opcional)
La web y `estado/` llaman `GET /api/health` desde `https://lospapusxdd.github.io`. Si esa ruta no manda las mismas cabeceras CORS que el resto de `/api`, el navegador la ve como caída aunque funcione. Comprobar con `curl -sI -H 'Origin: https://lospapusxdd.github.io' http://127.0.0.1:3001/api/health` que sale `Access-Control-Allow-Origin`. Si no sale, poner el `cors()` de siempre también en esa ruta. La respuesta no debe incluir nada privado (solo `ok`, versión o cantidad de canciones, como hoy).
