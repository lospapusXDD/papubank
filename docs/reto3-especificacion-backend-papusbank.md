# Reto 3 — Especificación de backend de papusbank (10 funciones + 10 de personalización)

Escrita el 2026-12-22 por el lado web. El backend (servidor `papusbank-api` + PostgreSQL) lo hace la sesión de la PC.
Valen igual las **reglas comunes 1 a 12** del reto 2 (`reto2-especificacion-backend.md`):

- Las dos bases (papus y sunlit). **Solo añadir**: `CREATE TABLE IF NOT EXISTS` y `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. Copia (`pg_dump`) antes. No borrar ni cambiar datos.
- Rutas bajo `/api/v4/...` con `requireAuth` (`req.user.nick`), como `backend-patches/routes/*_v4.js`. Sin token → 401.
- Errores `{ "error": "texto en español" }`. Nicks con `lower()`.
- **Dinero**: cada movimiento de PPC en una sola transacción SQL con `SELECT ... FOR UPDATE` en `bank_accounts`, saldo nunca negativo, cuenta congelada bloquea, fila en `transactions` y en `money_audit` como en `atomic_v4`. Montos enteros > 0.
- Avisos: fila en `notifications` (como en el reto 2). Trabajos periódicos con `setInterval` y `FOR UPDATE SKIP LOCKED`, zona `America/Bogota`.
- **Sin leer ni mostrar `.env` ni claves.** Cuentas de prueba `zzpt_`, borradas al final. **Que ninguna prueba mande avisos reales al grupo de WhatsApp.**
- Al terminar: resumen con las rutas reales y diferencias con esto.

Lo que la web hace sola, sin servidor nuevo: pagar por @nick (usa `GET /api/bank/:nick`), historial con buscador y filtros, "Tu mes en PPC", logros del banco, mensaje con emoji en el envío (va dentro de la nota), y casi toda la personalización.

---

## Funciones

### B2. Metas de ahorro con barra de progreso (unidas a la alcancía)
Tabla: `pb_goals(id serial PK, nick text not null, name varchar(40) not null, emoji text, target bigint not null check (target > 0), saved bigint not null default 0 check (saved >= 0), deadline date, from_roundup boolean default false, created_at timestamptz default now(), reached_at timestamptz, closed_at timestamptz)` + índice `(nick)`.
- `GET /api/v4/goals` → `[{id, name, emoji, target, saved, deadline, from_roundup, created_at, reached_at}]` (mías, sin cerradas).
- `POST /api/v4/goals` `{name, emoji?, target, deadline?, from_roundup?}` → la meta. Máx. 10 abiertas. `target` ≤ 100 000 000. `deadline` futura y ≤ 3 años. Solo **una** meta puede tener `from_roundup = true` (al marcar otra, se desmarca la anterior).
- `PATCH /api/v4/goals/:id` `{name?, emoji?, target?, deadline?, from_roundup?}` → solo mías.
- `POST /api/v4/goals/:id/deposit` `{amount}` → pasa PPC de mi saldo a la meta (`saved += amount`). Transacción de dinero con fila en `transactions` tipo `'Meta de ahorro'` (de mí a mí) o solo en `money_audit` si así se registran los movimientos a la bóveda. Si `saved >= target` y `reached_at` es null → `reached_at = now()` y aviso "¡Cumpliste tu meta <name>! 🎯".
- `POST /api/v4/goals/:id/withdraw` `{amount}` → devuelve PPC de la meta a mi saldo (`amount <= saved`). Misma regla de dinero.
- `DELETE /api/v4/goals/:id` → cierra la meta: devuelve todo lo ahorrado a mi saldo en la misma transacción y pone `closed_at = now()`.
- **Alcancía**: donde hoy el redondeo (PB4 del reto 2) manda la diferencia a la bóveda, si el usuario tiene una meta abierta con `from_roundup = true`, la diferencia va a esa meta (`saved += diferencia`) en vez de a la bóveda, en la misma transacción. Si la meta ya se cumplió, sigue sumando (se puede pasar del objetivo).

### B4. Aviso de préstamo por vencer (1 día antes)
Tabla: `pb_due_reminders(kind text, ref_id text, nick text, sent_at timestamptz default now(), PRIMARY KEY(kind, ref_id))`.
- Trabajo cada 15 min: préstamos del banco (`/v3/loans`) activos que vencen entre ahora y ahora+24 h, y deudas entre usuarios con fecha de pago en ese rango (si la tabla de deudas tiene fecha). Para cada uno sin fila en `pb_due_reminders`: aviso al que debe, "Tu préstamo vence mañana: debes X PPC" (o "Le debes X PPC a <nick>, vence mañana"), e insertar la fila para no repetir.
- `GET /api/v4/due-soon` → `[{kind: 'loan'|'debt', ref_id, amount, due_at, to_nick?}]` lo mío que vence en las próximas 48 h (la web lo pinta en el inicio).

### B7. Ranking del clan semanal (solo quien quiera salir)
Tabla: `pb_rank_optin(nick text PK, opt_in boolean not null default false, updated_at timestamptz default now())`.
- `PUT /api/v4/weekly-rank/optin` `{opt_in}` → `{opt_in}`.
- `GET /api/v4/weekly-rank` → `{week_start, opted_in, boards: {activos: [...], generosos: [...], ahorradores: [...]}}`. Semana = desde el lunes 00:00 Bogotá. Cada lista, máx. 20, **solo gente con `opt_in = true`**:
  - `activos`: cuántas transferencias enviaron (a otras personas, sin contarse a sí mismos) → `{nick, value}`.
  - `generosos`: total de PPC enviados a otras personas → `{nick, value}`.
  - `ahorradores`: PPC que entraron a metas (B2) + alcancía esta semana → `{nick, value}`.
- Nunca mostrar saldos. Caché de 2 minutos está bien.

### B8. Cobrar a un grupo de PapusWhats
Usa los grupos de PapusWhats (`pw_groups`, `pw_group_members`) y la división de cuentas del reto 2 (`/v4/splits`).
- `GET /api/v4/pw-groups` → `[{id, name, kind, members: [nick]}]` los grupos (no canales borrados) donde soy miembro.
- `POST /api/v4/pw-groups/:id/charge` `{title, total, include_me}` → crea una división (exactamente como `POST /v4/splits`) entre todos los miembros menos yo (o contándome si `include_me`), **solo si soy miembro** del grupo; máx. 50 personas. Además inserta en el grupo de PapusWhats un mensaje de sistema `{"kind":"system","text":"<nick> pidió <parte> PPC a cada uno por <title>. Págalo en papusbank → Mi Banco+ → Pedir PPC"}`. Responde la división creada. Límite 5/min.

### B9. Verificación en dos pasos para todos
La web ya ofrece la verificación en 2 pasos a cualquier usuario (página Verificación). Revisar en el servidor que `/auth/2fa/setup|verify|confirm|backup-codes|disable|resend|email/*` **no estén limitados a admins**. Si lo están, quitar solo ese límite (que cualquier usuario con sesión pueda activarla para su propia cuenta). No cambiar cómo funciona para los admins.
- Además, si es fácil: incluir `twofa_enabled: true|false` en `GET /api/users/profile` (o en el de la cuenta) para que la web pueda recordar activarla a quien no la tiene.

### B10. Mensaje con el envío (emoji)
Sin cambios: la web manda el emoji dentro de la nota de la transferencia (`"[🎉] texto"`). Solo comprobar que `POST /api/bank/transfer` guarda la nota con emojis sin romperla (UTF-8) y que el aviso de PPC recibido incluye la nota.

---

## Personalización

### P1. Tu estilo guardado en la cuenta (+ P9 estilos guardados)
Tabla: `pb_user_prefs(nick text PK, prefs jsonb not null default '{}'::jsonb, updated_at timestamptz default now())`.
- `GET /api/v4/me/prefs` → `{prefs, updated_at}`.
- `PUT /api/v4/me/prefs` `{prefs}` → `{updated_at}`. Objeto JSON de máx. 16 KB. Límite 20/min.

### P9. Compartir un estilo con un código
Tabla: `pb_style_codes(code text PK, prefs jsonb not null, created_by text not null, created_at timestamptz default now(), uses int default 0)`.
- `POST /api/v4/styles/share` `{prefs}` → `{code}`. `code` = 8 letras/números en mayúscula sin O/0/I/1 (como los comprobantes). Máx. 4 KB. Máx. 20 códigos por persona (los más viejos se pueden borrar).
- `GET /api/v4/styles/:code` → `{prefs, created_by}` y `uses = uses + 1`. 404 si no existe.

### P6. Tarjeta con tu foto
Tabla o columna: `pb_card_images(nick text PK, data_url text not null, updated_at timestamptz default now())`.
- `PUT /api/v4/me/card-image` `{data_url}` → `{ok}`. Solo `data:image/jpeg;base64,` o `data:image/webp;base64,`, máx. 300 KB de texto. Comprobar por los primeros bytes que es imagen de verdad.
- `GET /api/v4/me/card-image` → `{data_url}` o `{data_url: null}`.
- `DELETE /api/v4/me/card-image`.

---

## Resumen de tablas nuevas (en las dos bases)
`pb_goals`, `pb_due_reminders`, `pb_rank_optin`, `pb_user_prefs`, `pb_style_codes`, `pb_card_images`. Ninguna columna nueva en tablas viejas.

## Pruebas que conviene dejar
Sin token → 401; depositar más que el saldo → 400 y saldo igual; retirar más de lo ahorrado → 400; cerrar meta devuelve todo; redondeo con meta marcada suma a la meta y no a la bóveda; el ranking no muestra a quien no se apuntó; cobrar a un grupo donde no soy miembro → 403; código de estilo inexistente → 404; tarjeta que no es imagen → 400; el aviso de préstamo se manda una sola vez; cuentas `zzpt_` borradas al final.
