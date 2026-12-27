# Cifrado de extremo a extremo · lo que necesita el servidor

Para papusbank-api (papus y sunlit). Diseño: `docs/e2ee-diseno.md`. Rama: `e2ee-papusbank`.

**No instalar hasta que el dueño lo apruebe.** Reglas: copia antes, solo añadir tablas, no borrar ni cambiar ningún mensaje, no abrir mensajes reales y probar con cuentas `zzpt_`. El servidor **nunca** cifra ni descifra.

## Paso 0 · Copia

`pg_dump` de las dos bases y copia de los archivos que se tocan: `src/app.js`, `core_plus.js`, `plus2.js`, `papuwhats_plus.js`.

## Paso 1 · Tablas

Correr `backend-patches/e2ee/tablas.sql` en papusbank y en sunlitbank. Crea `e2ee_config`, `e2ee_claves`, `e2ee_respaldos` y `e2ee_reportes`. Se puede repetir sin daño. Nace apagado.

## Paso 2 · Rutas de las claves

Copiar `backend-patches/routes/e2ee_v4.js` a `src/routes/` y montarlo en `src/app.js`, donde ya existen `requireAuth` y el `pool` que elige la base según el clan:

```js
app.use('/api/v4/e2ee', require('./routes/e2ee_v4')({ pool: require('./config/db'), requireAuth }));
```

Usa `makeLimiter` de `./_v4_common`, que ya está. Comprobar que también responde en sunlit (`/clansunlit/v4/e2ee/estado`).

| Ruta | Qué hace |
|---|---|
| `GET /estado` | `{ encendido, medios, clave, respaldo }` de quien pregunta |
| `GET /claves?nicks=a,b` | Claves públicas, activas y anteriores (60 como mucho) |
| `POST /clave` | Publica la clave y su copia cifrada. 409 si ya hay una y no viene `reemplazar` |
| `GET` y `PUT /respaldo` | La copia cifrada propia. Nunca la de otra persona |
| `POST /reportes` | La llave de un mensaje que quien reporta recibió |
| `GET /reportes` | Solo admins |

## Paso 3 · Mensajes: que quepan y que avisen bien

Un sobre es un JSON con `"e2ee":1` (con o sin etiqueta `[FLORES_…]` delante). Se guarda tal cual en `msg`.

| Dónde | Cambio |
|---|---|
| `POST /api/messages` (core_plus.js:42) | El límite pasa de 5.000 a 20.000 **solo si es un sobre**. El texto normal se queda en 5.000 |
| Programados (plus2.js:660 y 943) | De 4.000 a 20.000, solo si es un sobre |
| "Solo menciones" (plus2.js:293-313) | Que también mire el arreglo `mentions` de afuera, como ya hace plus2.js:152-178. `@todos` sigue valiendo solo para admins del grupo |
| Notificación push | Mostrar el `body` de afuera: "🔒 Mensaje cifrado…". Revisar que no mande `c` |
| Respuesta de ausente | Sin cambio: sale en texto normal y la app la marca como "llegó sin cifrar" |
| Búsqueda en todos los chats (reto4.js:215) | Saltarse los sobres (`msg NOT LIKE '%"e2ee":1%'`). Lo cifrado no se puede buscar en el servidor |
| PapuAdmin, lista de mensajes | Mostrar "🔒 Mensaje cifrado" y no el base64 |

Para saber si es un sobre, sin leer nada más:

```js
function esSobre(t) {
  const m = /^(?:\[FLORES_[A-Z_]+:[^\]\n]{1,130}\] )?(\{[\s\S]*\})\s*$/.exec(String(t || ''));
  if (!m) return false;
  try { const o = JSON.parse(m[1]); return o.e2ee === 1 && typeof o.c === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(o.c); } catch { return false; }
}
```

No hace falta tocar: enviar en privado (10.000), enviar en grupo (20.000), borrar, fijar, destacar, mensajes que vencen, leído ni bots.

## Paso 4 · Archivos cifrados

Sin este paso, los chats cifrados solo mandan texto y la app lo explica.

En `/papuwhats/media` (plus2.js:338-376):

1. Aceptar `Content-Type: application/octet-stream`, con el mismo tope de 15 MB y los mismos límites por persona.
2. No buscarle tipo por contenido: son bytes al azar.
3. Al entregarlo: `Content-Type: application/octet-stream`, `Content-Disposition: attachment` y `X-Content-Type-Options: nosniff`. Nunca como imagen, HTML o SVG.
4. Permitir que la web lo baje con `fetch` desde `https://lospapusxdd.github.io` (la misma regla CORS de la API).
5. "Ver una vez" sigue igual: el sobre trae `once` y `mediaUrl` por fuera.

Cuando funcione: `UPDATE e2ee_config SET medios = true WHERE id = 1;` en las dos bases.

Sunlit hoy no tiene web con este código: allá las tablas solo quedan listas y apagadas.

## Paso 5 · Probar

```bash
# Con una base vacía de prueba, nunca con las reales
PG_PRUEBA=postgres://usuario@127.0.0.1:5432/e2ee_prueba node backend-patches/e2ee/pruebas.cjs
```

Necesita `openpgp@6.3.3`, `express` y `pg`. Son 34 pruebas, entre ellas: en la base solo queda texto cifrado, otra cuenta no puede abrirlo, el servidor no puede cambiar el autor ni el chat, un celular nuevo entra con el código, y una clave cambiada pausa el chat.

Ya instalado, **sin encender**:

1. `GET /api/v4/e2ee/estado` sin sesión da 401.
2. Con sesión de una cuenta `zzpt_` da `encendido:false`, y `POST /clave` da 403.
3. Las dos webs siguen igual que antes.

## Paso 6 · Piloto y encendido (solo con el sí del dueño)

```sql
UPDATE e2ee_config SET piloto = '{zzpt_uno,zzpt_dos}' WHERE id = 1;  -- solo esas cuentas
UPDATE e2ee_config SET encendido = true WHERE id = 1;                -- todos
```

## Para volver atrás

- `encendido = false` y `piloto = '{}'`: nadie nuevo lo activa. **Quien ya lo activó sigue leyendo y escribiendo cifrado**, porque apagarlo no puede dejar a la gente sin sus chats.
- No borrar `e2ee_claves` ni `e2ee_respaldos`: sin ellas se pierden los mensajes cifrados de todos.
- Si las rutas fallan, los chats cifrados se pausan. Nunca se manda en texto normal.
