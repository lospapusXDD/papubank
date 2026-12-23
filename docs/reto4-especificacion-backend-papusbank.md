# Reto 4 — Especificación de backend de papusbank (40 mejoras)

Escrita el 2026-12-23 por el lado web. El backend (servidor `papusbank-api` + PostgreSQL) lo hace la sesión de la PC.
Valen igual las **reglas comunes** del reto 2 y del reto 3:

- Las dos bases (papus y sunlit). **Solo añadir**: `CREATE TABLE IF NOT EXISTS` y `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. Copia (`pg_dump`) antes. No borrar ni cambiar datos que ya existen.
- Rutas bajo `/api/v4/...` con `requireAuth` (`req.user.nick`), como `backend-patches/routes/*_v4.js`. Sin token → 401.
- Errores `{ "error": "texto en español" }`. Nicks con `lower()`.
- **Dinero**: cada movimiento de PPC en una sola transacción SQL con `SELECT ... FOR UPDATE` en `bank_accounts`, saldo nunca negativo, cuenta congelada (por admin **o** por el usuario, S15) bloquea, fila en `transactions` y en `money_audit` como en `atomic_v4`. Montos enteros > 0. **No tocar los PPC reales de nadie en las pruebas** (solo cuentas `zzpt_`).
- Avisos: fila en `notifications` (como en el reto 2). Trabajos periódicos con `setInterval` y `FOR UPDATE SKIP LOCKED`, zona `America/Bogota`.
- **Sin leer ni mostrar `.env` ni claves.** Cuentas de prueba `zzpt_`, borradas al final. **Que ninguna prueba mande avisos reales al grupo de WhatsApp.**
- Al terminar: resumen con las rutas reales y diferencias con esto.

## Qué hace la web sola (sin servidor nuevo)
Deshacer envío en 10 s (espera antes de mandar), aviso al enviar a alguien nuevo, enviar a varios (una transferencia normal por persona), calculadora en el monto, retos de ahorro (usan las metas del reto 3), gastos hormiga, este mes contra el anterior, proyección de fin de mes, calendario de pagos (lee programados, préstamos, pedidos y vencimientos que ya existen), pagos repetidos, puntaje del mes, cuentas claras por contacto, recibo como imagen, link de propinas, tus récords, cierre de sesión por inactividad, bandeja de avisos (usa `GET /api/v4/notifications/mine`) y elegir qué avisos ver. Plantillas, apodos, frase anti estafa y ajustes se guardan con S1.

---

## S1. Estado de la app guardado en la cuenta
Tabla: `pb_user_state(nick text, key text, value jsonb not null, updated_at timestamptz default now(), PRIMARY KEY(nick, key))`.
- `GET /api/v4/state` → `{ "<key>": {value, updated_at}, ... }` (solo las mías).
- `PUT /api/v4/state/:key` `{value}` → `{updated_at}`. `key` `^[a-z0-9_]{1,24}$`, máx. 12 keys por persona, `value` JSON de máx. 16 KB. Límite 30/min.
- El servidor no lo interpreta (la web lo valida). Nunca devolverlo a otra persona.

## S2. Foto o ticket adjunto a una transferencia
Tabla: `pb_tx_files(id bigserial PK, tx_id text not null, nick text not null, mime text not null, data bytea not null, size int not null, created_at timestamptz default now())` + índice `(tx_id)`.
- `POST /api/v4/tx/:id/file` `{data_url}` → `{id}`. Solo quien envió o recibió esa transacción. `data_url` = `data:image/(jpeg|png|webp);base64,...`, máx. 1,5 MB ya decodificado. Máx. 3 por transacción. Comprobar los bytes del inicio (que de verdad sea JPEG/PNG/WEBP).
- `GET /api/v4/tx/:id/files` → `[{id, mime, size, created_at, nick}]` (solo los dos de la transacción).
- `GET /api/v4/tx-file/:fileId` → la imagen con su `Content-Type`, `Cache-Control: private, max-age=86400`, `X-Content-Type-Options: nosniff`. Solo los dos de la transacción (si no, 404).

## S3. Sobre sorpresa y lluvia de PPC
Tabla: `pb_envelopes(code text PK, owner text not null, kind text not null check (kind in ('single','rain')), total bigint not null check (total > 0), parts int not null default 1, left_amount bigint not null, left_parts int not null, note varchar(80), created_at timestamptz default now(), expires_at timestamptz not null, closed_at timestamptz)` y `pb_envelope_claims(code text, nick text, amount bigint not null, claimed_at timestamptz default now(), PRIMARY KEY(code, nick))`.
- `POST /api/v4/envelopes` `{kind, total, parts?, note?, hours?}` → `{code, expires_at}`.
  - `single`: `parts = 1` (el primero que lo abre se lo lleva). `rain`: `parts` de 2 a 50, y `total >= parts`.
  - `hours` ∈ {1, 24, 72, 168} (por defecto 24). Máx. 1 000 000 PPC por sobre y máx. 5 sobres abiertos por persona.
  - En la misma transacción: se **descuenta** `total` de mi saldo (dinero apartado), fila en `transactions` (`'Sobre sorpresa'` o `'Lluvia de PPC'`, de mí a `sobre:<code>`). `code` = `randomToken` base64url de 10 caracteres.
- `GET /api/v4/envelopes/:code` → `{owner, kind, total, parts, left_parts, note, expires_at, closed, already_claimed, my_amount?}`. Límite 30/min.
- `POST /api/v4/envelopes/:code/claim` → `{amount}`. No puede el dueño (403). Una vez por persona (409). Si ya no quedan partes, vencido o cerrado → 410.
  - `single`: se lleva todo. `rain`: si es la última parte, `amount = left_amount`; si no, al azar entre 1 y `2 * left_amount / left_parts` (con `crypto.randomInt`), dejando al menos 1 PPC por cada parte que falta.
  - En la misma transacción con `FOR UPDATE` del sobre: suma a mi saldo, resta de `left_amount`/`left_parts`, fila en `transactions` (de `sobre:<code>` a mí) y en `pb_envelope_claims`. Aviso al dueño: `"<nick> abrió tu sobre (+X)"`.
- `GET /api/v4/envelopes` → mis sobres (abiertos y de los últimos 30 días) con quién reclamó y cuánto.
- `DELETE /api/v4/envelopes/:code` → solo el dueño: lo cierra y devuelve `left_amount` a su saldo.
- Trabajo cada 5 min: sobres vencidos sin cerrar → devolver `left_amount` al dueño, `closed_at = now()`, aviso.

## S4. Envío que se abre en una fecha (regalo)
Tabla: `pb_timed_gifts(id bigserial PK, from_nick text not null, to_nick text not null, amount bigint not null check (amount > 0), note varchar(120), open_at timestamptz not null, created_at timestamptz default now(), delivered_at timestamptz, canceled_at timestamptz)`.
- `POST /api/v4/timed-gifts` `{to, amount, note?, open_at}` → el regalo. `open_at` entre 10 min y 1 año en el futuro. El `to` tiene que existir y no tenerme bloqueado (S16). En la misma transacción: se descuenta de mi saldo y fila en `transactions` (`'Regalo con fecha'`, de mí a `regalo:<id>`). Aviso al que recibe: `"<nick> te mandó un regalo 🎁 que se abre el <fecha>"` (sin monto).
- `GET /api/v4/timed-gifts` → `{sent: [...], received: [...]}`. En `received`, mientras no se abra, **no** mandar `amount` ni `note` (solo `from_nick` y `open_at`).
- `DELETE /api/v4/timed-gifts/:id` → el que lo mandó, antes de `open_at`: devuelve el dinero.
- Trabajo cada minuto: regalos con `open_at <= now()` sin entregar → suma al que recibe, fila en `transactions` (de `regalo:<id>` a él, con la nota), `delivered_at = now()`, aviso `"¡Se abrió tu regalo de <nick>: +X PPC! 🎁"`.

## S5. Agradecer un envío
Tabla: `pb_tx_thanks(tx_id text, nick text, emoji text, text varchar(140), created_at timestamptz default now(), PRIMARY KEY(tx_id, nick))`.
- `POST /api/v4/tx/:id/thanks` `{emoji, text?}` → la fila. Solo quien **recibió** esa transacción. `emoji` de máx. 8 caracteres. Una por transacción (upsert). Aviso al que envió: `"<nick> te dio las gracias <emoji>"`.
- `GET /api/v4/tx/thanks?ids=1,2,3` (máx. 200) → `{ "<tx_id>": {nick, emoji, text, created_at} }` de transacciones mías.

## S6. Ahorro automático a la bóveda o a una meta
Tabla: `pb_auto_save(id serial PK, nick text not null, amount bigint not null check (amount > 0), every text not null check (every in ('day','week','month')), target text not null, next_run timestamptz not null, paused boolean default false, created_at timestamptz default now(), last_run timestamptz, last_error text)`.
- `target` = `'vault'` (mi bóveda personal, la misma de `bank_accounts.vault_balance`) o `'goal:<id>'` (una meta mía del reto 3).
- `GET /api/v4/auto-save` → los míos. `POST /api/v4/auto-save` `{amount, every, target}` → máx. 5 por persona, `amount` ≤ 1 000 000. `PATCH /api/v4/auto-save/:id` `{paused?, amount?}`. `DELETE /api/v4/auto-save/:id`.
- Trabajo cada 5 min: los que tocan → mover de saldo a la bóveda o a la meta (misma regla de dinero que el depósito de metas del reto 3). Sin saldo → `last_error = 'Saldo insuficiente'`, aviso, y pasar al siguiente período (no reintentar seguido). `next_run` + 1 día / 7 días / 1 mes.

## S7. Meta con candado hasta una fecha
Columna: `ALTER TABLE pb_goals ADD COLUMN IF NOT EXISTS locked_until date`.
- `PATCH /api/v4/goals/:id` acepta `locked_until` (fecha futura, máx. 3 años). **No se puede quitar ni adelantar** mientras no llegue (solo alargar).
- `POST /api/v4/goals/:id/withdraw` y `DELETE /api/v4/goals/:id` → 423 `"Esta meta tiene candado hasta el <fecha>"` si `locked_until > hoy (Bogotá)`.
- `GET /api/v4/goals` devuelve `locked_until`.

## S8. Etiquetas, notas privadas y ocultar movimientos
Tabla: `pb_tx_meta(nick text, tx_id text, tags text[] default '{}', note varchar(200), hidden boolean default false, updated_at timestamptz default now(), PRIMARY KEY(nick, tx_id))`.
- `PUT /api/v4/tx/:id/meta` `{tags?, note?, hidden?}` → la fila. Solo transacciones mías. `tags`: máx. 5, cada una `^#?[\p{L}\p{N}_-]{1,20}$`. Solo yo la veo.
- `GET /api/v4/tx/meta?ids=1,2,3` (máx. 200) → `{ "<tx_id>": {tags, note, hidden} }`.
- `GET /api/v4/tx/meta/tags` → `[{tag, count}]` mis etiquetas.
- `hidden` solo lo esconde de mi historial en la web; **no** cambia saldos ni extractos.

## S9. Muro de actividad de amigos (sin montos, solo quien quiera)
Tabla: `pb_feed_optin(nick text PK, opt_in boolean not null default false, updated_at timestamptz default now())`.
- `PUT /api/v4/feed/optin` `{opt_in}`.
- `GET /api/v4/feed?limit=50` → `{opted_in, items: [{from_nick, to_nick, emoji, created_at}]}`: transferencias normales de las últimas 72 h donde **los dos** tienen `opt_in = true`, sin montos ni notas (solo el emoji del reto 3 si la nota empieza con `[:codigo:]`), y sin gente que me bloqueó o bloqueé. Si yo no tengo `opt_in`, `items = []`.

## S10. Perfil público del banco
Columna en `pb_feed_optin`: `ALTER TABLE pb_feed_optin ADD COLUMN IF NOT EXISTS public_profile boolean default false` (o tabla aparte, como prefieras).
- `PUT /api/v4/public-profile` `{on}`.
- `GET /api/v4/public-profile/:nick` (con sesión) → si está activado: `{nick, avatar, rank, level, member_since, badges_count, tx_count_30d, tips_on: true}`; si no → 404. **Nunca** saldo, deudas ni movimientos.

## S11. Misiones diarias (premios que pone el admin)
Tablas: `pb_missions(id serial PK, title varchar(60) not null, kind text not null, goal int not null check (goal > 0), reward bigint not null check (reward >= 0 and reward <= 100000), active boolean default true, created_by text, created_at timestamptz default now())` y `pb_mission_claims(mission_id int, nick text, day date, claimed_at timestamptz default now(), PRIMARY KEY(mission_id, nick, day))`.
- `kind` ∈ `send_count` (envíos a otras personas hoy), `send_people` (personas distintas a las que envié hoy), `save_amount` (PPC que metí a bóveda/metas hoy), `login` (entrar hoy), `thanks` (agradecimientos dados hoy, S5).
- Admin: `GET/POST/PATCH/DELETE /api/v4/admin/missions` (solo `req.user.isAdmin`). Máx. 6 activas.
- `GET /api/v4/missions` → `[{id, title, kind, goal, reward, progress, claimed}]` del día (Bogotá). El servidor calcula `progress`.
- `POST /api/v4/missions/:id/claim` → si `progress >= goal` y no la reclamé hoy: suma `reward` a mi saldo (dinero creado, con fila en `money_audit` y respetando el tope diario de recompensas de `atomic_v4`), fila en `transactions` (`'Misión diaria'`). Si no → 409.

## S12. Banco en vivo (datos del clan)
- `GET /api/v4/bank-live` → `{ppc_total, accounts, transfers_today, ppc_moved_today, active_today, top_hour, updated_at}`. Solo totales, sin nicks. Caché de 60 s en el servidor.

## S13. Duelo de ahorro semanal
Tabla: `pb_duels(id serial PK, a text not null, b text not null, week_start date not null, status text not null default 'pending' check (status in ('pending','active','declined','done')), a_saved bigint default 0, b_saved bigint default 0, winner text, created_at timestamptz default now())`.
- `POST /api/v4/duels` `{to}` → reto para la semana actual (lunes Bogotá). Máx. 3 activos/pendientes por persona. Aviso al retado.
- `POST /api/v4/duels/:id/answer` `{accept}` → solo `b`.
- `GET /api/v4/duels` → mis duelos con `a_saved`/`b_saved` = PPC que cada uno metió a bóveda + metas desde que se aceptó (lo calcula el servidor). Sin saldos.
- Trabajo: el lunes 00:05 Bogotá cierra los de la semana anterior (`done`, `winner`) y avisa a los dos. **Sin premio en dinero.**

## S14. Aviso de inicio de sesión nuevo
- Al iniciar sesión bien (y al refrescar token si es otra sesión): si el par (navegador/sistema del `User-Agent` resumido, primeros 2 octetos de la IP) no está en las sesiones de los últimos 90 días de esa persona → aviso `"Nuevo inicio de sesión en tu cuenta: <navegador> en <sistema>. Si no fuiste tú, ciérrala en Seguridad."` y fila en S17. No guardar la IP completa en el aviso.

## S15. Congelar mi cuenta con un toque
Columna: `ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS self_frozen_at timestamptz`.
- `POST /api/v4/self-freeze` → `self_frozen_at = now()`. Mientras esté, **ningún envío, pedido, sobre, regalo ni retiro de bóveda** sale de mi cuenta (recibir sí). Fila en S17.
- `POST /api/v4/self-unfreeze` `{password}` → comprueba la contraseña como el login (mismo hash) y quita `self_frozen_at`. Si tengo 2FA, pedir también `code` como en el login. Límite 5/15 min. **No** quita el congelado que puso un admin (`frozen`).
- `GET /api/v4/security` (reto 2) devuelve también `self_frozen_at`.

## S16. Bloquear a alguien (no te envía ni te pide)
Tabla: `pb_blocks(nick text, blocked text, created_at timestamptz default now(), PRIMARY KEY(nick, blocked))`.
- `GET /api/v4/blocks` → `[blocked]`. `POST /api/v4/blocks` `{nick}` (máx. 200). `DELETE /api/v4/blocks/:nick`.
- Si `X` bloqueó a `Y`: `Y` no puede transferirle (`/bank/transfer` → 403 `"Esta persona no recibe envíos tuyos"`), ni pedirle PPC, ni meterlo en un dividir, cobro a grupo, regalo con fecha o duelo. Lo que ya existe sigue igual.

## S17. Registro de actividad de la cuenta
Tabla: `pb_account_log(id bigserial PK, nick text not null, kind text not null, detail varchar(200), created_at timestamptz default now())` + índice `(nick, created_at desc)`.
- Escribir fila en: inicio de sesión (y si es nuevo, S14), cierre de sesiones, cambio de PIN o límite diario (reto 2), activar/quitar 2FA, congelar/descongelar (S15), cambio de contraseña, bloqueos (S16). `detail` corto, sin IP completa ni datos sensibles.
- `GET /api/v4/activity-log?limit=100` → las mías, más nuevas primero.

## S18. Descargar mis datos
- `GET /api/v4/my-data` → JSON con: cuenta (nick, saldo, bóveda, rango, nivel, creado), mis transacciones (máx. 5000), metas, programados, pedidos, sobres, regalos, etiquetas (S8), estado (S1), avisos (100), registro (S17). **Nunca** el hash de la contraseña, secretos de 2FA, tokens ni datos de otras personas aparte del nick con quien hice cada transacción. Límite 3/hora. Fila en S17.

---

## Resumen de tablas y columnas nuevas (en las dos bases)
`pb_user_state` (S1) · `pb_tx_files` (S2) · `pb_envelopes`, `pb_envelope_claims` (S3) · `pb_timed_gifts` (S4) · `pb_tx_thanks` (S5) · `pb_auto_save` (S6) · `pb_goals.locked_until` (S7) · `pb_tx_meta` (S8) · `pb_feed_optin` (+ `public_profile`) (S9, S10) · `pb_missions`, `pb_mission_claims` (S11) · `pb_duels` (S13) · `bank_accounts.self_frozen_at` (S15) · `pb_blocks` (S16) · `pb_account_log` (S17).

## Pruebas que conviene dejar
Mínimo: sin token → 401 en todas; adjunto rechaza un archivo que no es imagen y a alguien ajeno a la transacción; sobre: el dueño no lo abre, cada uno una vez, la lluvia reparte exactamente `total` entre `parts`, el vencido devuelve lo que sobra; regalo: el que recibe no ve el monto antes de abrir y se entrega a la hora; agradecer solo el que recibió; ahorro automático sin saldo no deja saldo negativo; meta con candado da 423; etiquetas no se ven entre cuentas; muro sin montos y solo con opt-in de los dos; perfil público 404 si está apagado; misión no se reclama dos veces el mismo día ni pasa del tope; congelado propio bloquea envíos y no se quita sin contraseña; bloqueado no puede transferir; my-data sin hash ni secretos; ningún saldo negativo; cuentas `zzpt_` borradas al final.
