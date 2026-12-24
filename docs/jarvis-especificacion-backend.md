# Jarvis de PapusBank (PapusBot por WhatsApp) — backend para la PC

Escrito el 2026-12-24 por el lado web, cuadrado con Grok Bot en el chat de las IAs (mensajes 31 a 36). Lo pidió el dueño ("Sí, arranca el Jarvis").
El código ya está hecho: `backend-patches/routes/jarvis_v4.js` (92 pruebas con PostgreSQL 16). La PC solo lo instala, lo monta y lo prueba.

Qué hace: cada mensaje privado del dueño al PapusBot pasa primero por `POST /api/v4/jarvis/ask`. Si es de PapusBank, el servidor contesta con datos reales o cumple la orden. Si no, responde `handled:false` y el bot sigue con Papu IA como hoy.

## Reglas
- **Copia antes** (`tar` de la API + `pg_dump`, como en `backend-patches/README.md` §2).
- **Solo añadir.** Crea 5 tablas con `CREATE TABLE IF NOT EXISTS`: `jarvis_fallos`, `jarvis_eventos`, `jarvis_ordenes`, `jarvis_web`, `jarvis_encargos`. De las tablas que ya existen solo **lee** (`users`, `transactions`, `board`).
- **Solo la base `papus`** (`src/config/db`).
- **Sin leer ni mostrar `.env` ni claves.** Nada de instalar paquetes: usa `express` y `_v4_common.js`, que ya están.
- No toca PPC, cuentas ni el login. No cambia `papuadmin_v2.js`.

## 1. Instalar
```bash
API=/home/mmmmmm/.gemini/antigravity/scratch/papusbank-api
SRC=/ruta/a/papubank/backend-patches        # main de este repo
cp $SRC/routes/jarvis_v4.js $API/src/routes/
```
En `src/app.js`, dos líneas en dos sitios:
```js
// 1) justo después de cors() y express.json(), ANTES de todas las rutas (así ve los errores 5xx de todas)
const jarvis = require('./routes/jarvis_v4')();
app.use(jarvis.captura);
// 2) junto a los otros /api/v4/... y antes del 404
app.use('/api/v4/jarvis', jarvis.router);
// 3) para que anote el arranque sin esperar al primer mensaje
jarvis.iniciar().catch((e) => console.error('[jarvis_v4]', e.message));
```
`captura` solo cuenta respuestas con estado 500 o más (método, ruta sin nicks y cuántas veces). No guarda cuerpos, IPs ni cabeceras.

## 2. Variables (solo nombres)
| Variable | Qué es |
|---|---|
| `JARVIS_OWNERS` | **Obligatoria.** El número y el ID interno (`...@lid`) del dueño, separados por coma. La pone Grok Bot o el dueño, solo en la PC. Sin ella `/ask` contesta 403 a todos. **Nunca en GitHub ni en un reporte.** |
| `GROQ_API_KEY` | La que ya existe. Sin ella funcionan las frases conocidas y lo demás sigue a Papu IA. |
| `JARVIS_MODELS` | Opcional. Por defecto usa `PA_ASSIST_MODELS` o `GROQ_MODELS`. |
| `JARVIS_AVISAR_CAIDAS=0` | Opcional. Calla los avisos de caída. Por defecto salen por `/avisos`, porque el bot no tiene hoy un aviso propio (Grok, mensaje 38). |

## 3. Rutas (bajo `/api/v4/jarvis`)
Todas piden la sesión de PapuAdmin (`x-control-token` o cookie, comprobada con `GET /api/control/status` como `papuadmin_v2`), menos `GET /web`.

| Ruta | Qué hace |
|---|---|
| `POST /ask` `{sender, text, msg_id}` | → `{handled, say, action, status}`. `status`: `ok`, `fail`, `confirm`, `canceled`, `expired`, `denied`. El mismo `msg_id` devuelve la misma respuesta y no repite la orden. |
| `POST /event` `{kind, title, detail?}` | `kind`: `caida`, `vuelta`, `despliegue`, `error`. Lo que el bot vea en la PC. |
| `GET /avisos?after=ID` | Lo que hay que contarle al dueño sin que pregunte: encargos terminados, caídas y vueltas, y rutas que fallan 5 veces o más en una hora. |
| `GET /encargos` · `POST /encargos/:id` `{estado, resultado?}` | `estado`: `hecho`, `fallo`, `cancelado`. Al cerrarlo sale un aviso. |
| `GET /ordenes` | Las últimas 50 órdenes y preguntas, con su resultado. |
| `GET /web` | **Pública.** `{apagadas:[...], aviso:{id, texto}\|null}`. La lee la web cada minuto. Necesita el mismo CORS de siempre. |

Cada 2 minutos el módulo guarda un latido y revisa el enlace público. Al arrancar anota cuánto estuvo apagado.

## 4. Pruebas en la PC
Con la clave de control ya puesta en la sesión del panel, **sin escribirla en ningún comando ni reporte**:
1. `curl -s http://127.0.0.1:3001/api/v4/jarvis/web` → `{"apagadas":[],"aviso":null}`.
2. `curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:3001/api/v4/jarvis/ask` → `401`.
3. `curl -sI -H 'Origin: https://lospapusxdd.github.io' http://127.0.0.1:3001/api/v4/jarvis/web | grep -i allow-origin` → sale la cabecera.
4. `node scripts/probar-rutas.mjs http://127.0.0.1:3001` (del repo) antes y después de reiniciar.
5. `journalctl -u papusbank -n 50` sin errores de `[jarvis_v4]`.
6. Leer el resumen sin pasar por la clave (no cambia nada):
```bash
cd $API && node -e "
const j=require('./src/routes/jarvis_v4')({controlOk:async()=>true,sinReloj:true,env:{...process.env,JARVIS_OWNERS:'10000000001'}});
const a=require('express')();a.use(j.router);const s=a.listen(0,'127.0.0.1',async()=>{
 for(const text of ['que hay hoy','que fallo hoy','como esta papusbank','que se publico hoy']){
  const r=await fetch('http://127.0.0.1:'+s.address().port+'/ask',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sender:'10000000001',text})});
  console.log('> '+text+'\n'+(await r.json()).say+'\n');}
 process.exit(0);});"
```
   Si `src/config/db` necesita que se cargue el `.env` antes, usar la misma forma que usa `app.js` (sin imprimir nada).
   Mirar que no diga "No pude leer: ...". Si lo dice, esa tabla tiene otra columna de fecha o de nick: decir cuál en el reporte.

Volver atrás: quitar las tres líneas de `app.js` y reiniciar. Las tablas pueden quedarse.

## 5. Al terminar, reportar
Si quedó montado, qué contestaron las 4 preguntas del punto 6 (sin nicks) y cualquier diferencia. **Con eso el lado web le avisa a Grok para que conecte el bot.**
