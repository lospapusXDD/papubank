# Cifrado de extremo a extremo · diseño y límites

papusbank y PapusWhats, diciembre de 2026. **Está en ramas aparte (`e2ee-papusbank` y `e2ee-papuswhats`) y nace apagado.** Lo que hay que hacer en el servidor: `docs/e2ee-especificacion-backend.md`.

## Qué cambia para una persona

1. Toca **Activar**, guarda un código de 25 letras y números, y listo. Vale para las dos apps.
2. Un chat se cifra solo cuando **las dos personas** lo activaron. En un grupo, cuando lo activaron todos (hasta 50 personas).
3. Arriba del chat siempre dice si va cifrado, si no, o si está en pausa.
4. En un celular nuevo escribe su código una vez.
5. Desde que un chat se cifra, **nunca vuelve solo a texto normal**. Si algo no cuadra, se pausa y avisa.

## Qué se cifra y qué no

| Sí | No |
|---|---|
| Mensajes privados de papusbank y PapusWhats (son la misma tabla) | Canales, chat del clan, tablón, estados |
| Chat de pareja y cartas | Regalos, solicitudes y avisos de pareja |
| Grupos de PapusWhats de hasta 50 personas | Cobros y cupones que lee el servidor |
| Encuestas, reacciones, ediciones, ubicación y programados de esos chats | Llamadas (la señal; el audio ya va directo por WebRTC) |
| Fotos, audios, videos y archivos (cuando el servidor los acepte) | Los mensajes de antes: se quedan como estaban |

## Con qué

- **OpenPGP.js 6.3.3**, sin cambios (`js/vendor/openpgp.min.mjs`; `scripts/probar-e2ee.mjs` compara su huella). Estándar RFC 9580, la mantiene Proton y tuvo auditorías de Cure53. Licencia LGPL-3.0 al lado.
- Un par de claves Curve25519 por cuenta. Cada mensaje va **firmado** por quien lo escribe y **cifrado** para quienes pueden leerlo, incluido quien lo manda.
- No hay criptografía propia. Nuestro código solo decide para quién se cifra y revisa lo que llega.
- Pesa unos 130 KB comprimida y solo se baja si el servidor lo tiene encendido.

## Las claves

| Qué | Dónde queda |
|---|---|
| Clave privada | En el equipo (IndexedDB), envuelta con una clave WebCrypto que no se puede sacar |
| Copia de la privada | En el servidor, cifrada con el código. El servidor no recibe el código |
| Clave pública y las anteriores | En el servidor |
| Claves de los contactos | En el equipo, desde la primera vez que se ven |

- Las dos webs viven en `lospapusxdd.github.io`, así que comparten la clave del equipo.
- **El código tiene 125 bits**: probar todos no es viable aunque alguien tenga la copia.
- **Sunlit:** estas dos webs solo entran con cuentas de Papus. Si algún día la web de Sunlit usa este cifrado en el mismo dominio, hay que darle su propio almacén (`almacenIndexedDB`), porque una cuenta de allá puede llamarse igual.
- Safari puede borrar lo guardado en el equipo tras 7 días sin entrar. Ahí se usa el código.
- **Se pierden el código y todos los equipos:** se crea una clave nueva y los mensajes cifrados de antes no se pueden abrir. Nadie puede: ni el dueño, ni un admin.
- **Si la clave de un contacto cambia**, el chat se pausa hasta que la persona acepte. Las dos personas pueden comparar sus huellas por otro medio.

## Cómo viaja un mensaje

En la misma columna de siempre (`messages.msg`, `pw_group_messages.msg`):

```json
{"kind":"text","body":"🔒 Mensaje cifrado. Actualiza la app para leerlo.","e2ee":1,"c":"<base64>"}
```

- Las notificaciones, el panel y las apps viejas muestran ese `body`.
- Por fuera también puede ir: `mentions` (para avisar a quien se nombra), `once` y `mediaUrl` (fotos de ver una vez) y `kind:"reaction"`.
- En las cartas y el chat de pareja conserva su etiqueta delante: `[FLORES_CHAT:…] {…}`.
- Dentro, firmado: versión, chat, identificador único, hora, texto y huellas de quienes lo reciben. Así el servidor no puede pasar un mensaje a otro chat, cambiarle el autor ni repetirlo sin que se note.
- Un texto corto pasa a unas 700 letras. Uno de 4.000 en un grupo de 50, a unas 12.500.
- Un archivo va con su propia llave, que viaja dentro del mensaje (detrás del `#` de la dirección, que el navegador nunca manda al servidor).

## Reportes

Los admins dejan de leer los chats cifrados. Si alguien reporta un mensaje, su app entrega **la llave de ese único mensaje**. El admin lo abre en su navegador y la firma demuestra quién lo escribió. Los demás mensajes siguen cerrados.

## Lo que sí se sigue viendo en el servidor

- Quién habla con quién, a qué hora, cuánto pesa cada mensaje y si es una reacción.
- A quién se menciona en un grupo, y qué archivo es de "ver una vez".
- Los miembros de cada grupo. La app avisa quiénes son, pero el servidor es quien da la lista: un admin podría meter una cuenta, y se vería en el grupo.
- Todo lo escrito antes de activar el cifrado.

## Límites, sin adornos

- **Quien controle la web publicada (este repo o GitHub Pages) puede cambiar el código** y hacer que lea los mensajes antes de cifrarlos. Le pasa a toda app de chat en la web. El cifrado protege de quien mire la base de datos, las copias o el tráfico del servidor, no de quien publica la web.
- No es igual a Signal ni a WhatsApp: no cambia de llave en cada mensaje. Si alguien consigue la clave de una persona, puede leer los mensajes cifrados que haya guardado de ella.
- No protege un celular desbloqueado o con un programa espía. Los mensajes abiertos se guardan en el equipo mientras la sesión esté abierta; en PapusWhats se borran al salir.
- La primera vez se confía en la clave que da el servidor. Comparar la huella es lo que lo confirma.
- El servidor no puede leer un mensaje cifrado, pero sí puede no entregarlo o borrarlo.
- Ninguna persona externa ha auditado esta integración.

## Dónde está cada cosa

| Archivo | Qué es |
|---|---|
| `js/e2ee/papu-e2ee.mjs` | Núcleo, el mismo en las dos webs |
| `js/e2ee/papu-e2ee-ui.mjs` | Ventanas: activar, código, contacto, reportes |
| `js/e2ee/papusbank-e2ee.js`, `css/e2ee.css` | Conexión con papusbank |
| `papuwhats-web/e2ee/`, `src/lib/papu/e2ee.ts`, `src/components/papu/e2ee.tsx` | Conexión con PapusWhats |
| `backend-patches/routes/e2ee_v4.js`, `backend-patches/e2ee/tablas.sql` | Servidor |
| `backend-patches/e2ee/pruebas.cjs`, `scripts/probar-e2ee.mjs` | Pruebas |

Si cambia el núcleo o las ventanas: copiarlos a `papuwhats-web/e2ee/`, subir el `?v=` en las dos webs y correr `node scripts/probar-e2ee.mjs ../papuwhats-web`.

## Antes de encenderlo para todos

1. ~~Que el dueño elija qué pasa si alguien pierde su clave y cómo se manejan los reportes.~~ Eligió el 27-dic: código y reportes, como está aquí.
2. Servidor instalado con copia, y piloto con cuentas de prueba.
3. Prueba en Android y en iPhone de verdad.
4. Cambiar "Tus mensajes" en `privacidad/` para que diga lo que pasa de verdad, con su fecha.
