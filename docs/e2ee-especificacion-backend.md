# Cifrado de extremo a extremo · lo que necesita el servidor

Para papusbank-api (papus y sunlit). Diseño: `docs/e2ee-diseno.md`. Rama: `e2ee-papusbank`.

**El dueño ya eligió (27-dic): código de recuperación y reportes de un solo mensaje. Se instala apagado, con copia, y se prueba con cuentas de prueba. Encenderlo para la gente espera otro sí suyo.** Reglas: copia antes, solo añadir tablas, no borrar ni cambiar ningún mensaje, no abrir mensajes reales y probar con cuentas `zzpt_`. El servidor **nunca** cifra ni descifra.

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

## Paso 3 · Mensajes: que quepan enteros y no enseñen nada

Un sobre es un JSON con `"e2ee":1`, con o sin etiqueta `[FLORES_…]` delante. **Se guarda tal cual**: si se corta o se envuelve en otro JSON, ya nadie lo puede abrir.

Copiar `backend-patches/e2ee/sobre.js` a `src/lib/e2ee_sobre.js` (o donde vayan las ayudas) y usarlo así:

| Dónde | Cambio |
|---|---|
| `POST /api/messages` (core_plus.js:42) | Hoy hace `.slice(0, 5000)`. Si `porQueNoCabe(msg)` devuelve texto, responder 400 con él. Si `esSobre(msg)`, guardar entero, sin `slice`. El texto normal sigue igual que hoy |
| Programados, crear y editar (papuwhats_plus2.js:677 y 944) | Si `esSobre(text)`: `msg = text`, sin envolver en `{kind:'text',body}`, y el tope es `porQueNoCabe`. El texto normal sigue igual |
| Vista previa y notificación (papuwhats_plus.js:130-134) | Lo primero: `const p = previa(texto); if (p) return p;`. Así tampoco sale el base64 de los que llevan `[FLORES_…]` |
| PapuAdmin, lista de mensajes | Lo mismo: `previa(texto) || texto` |
| "Solo menciones" (plus2.js:293-313) | Que también mire el arreglo `mentions` de afuera, como ya hace plus2.js:152-178. `@todos` sigue valiendo solo para admins del grupo |
| Búsqueda en todos los chats (reto4.js:215) | Saltarse los sobres (`msg NOT LIKE '%"e2ee":1%'`) |
| Respuesta de ausente | Sin cambio: sale en texto normal y la app la marca como "llegó sin cifrar" |

`esSobre` mira la forma, no comprueba la firma. Alguien podría disfrazar texto normal de sobre para saltarse el tope de 5.000 o la búsqueda; a quien lo recibe la app le dice que no se pudo comprobar. No da acceso a nada.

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

Necesita `openpgp@6.3.3`, `express` y `pg`. Son 35 pruebas, entre ellas: en la base solo queda texto cifrado, otra cuenta no puede abrirlo, el servidor no puede cambiar el autor ni el chat, un celular nuevo entra con el código, y una clave cambiada pausa el chat.

Ya instalado, **sin encender**:

1. `GET /api/v4/e2ee/estado` sin sesión da 401.
2. Con sesión de una cuenta `zzpt_` da `encendido:false`, y `POST /clave` da 403.
3. Las dos webs siguen igual que antes.

## Paso 6 · Prueba con dos cuentas de prueba

Dos cuentas nuevas, `zzpt_e2e_a` y `zzpt_e2e_b`, en papus. Solo ellas ven el cifrado:

```sql
UPDATE e2ee_config SET piloto = '{zzpt_e2e_a,zzpt_e2e_b}' WHERE id = 1;
```

```bash
# desde una copia de papubank en la rama e2ee-papusbank; no necesita instalar nada
node backend-patches/e2ee/prueba-en-vivo.mjs /ruta/a/papusbank-api zzpt_e2e_a zzpt_e2e_b
```

Activa el cifrado en las dos, manda mensajes por las dos apps, uno largo, uno de pareja y uno programado, entra desde un "celular nuevo", hace un reporte y, si `medios` está en true, prueba un archivo. Mira en la base que todo quedó entero y cifrado. No imprime tokens ni códigos, solo acepta cuentas `zzpt_` y borra lo que creó.

## Paso 7 · Encender (solo con otro sí del dueño)

```sql
UPDATE e2ee_config SET encendido = true WHERE id = 1;
```

## Para volver atrás

- `encendido = false` y `piloto = '{}'`: nadie nuevo lo activa. **Quien ya lo activó sigue leyendo y escribiendo cifrado**, porque apagarlo no puede dejar a la gente sin sus chats.
- No borrar `e2ee_claves` ni `e2ee_respaldos`: sin ellas se pierden los mensajes cifrados de todos.
- Si las rutas fallan, los chats cifrados se pausan. Nunca se manda en texto normal.
