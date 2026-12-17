
import { launch, sleep } from './cdp.mjs';
const port=8942, out='/workspace/papuadmin-v2-shots';
const mob = process.argv[2]==='mob'; const [w,h]=mob?[412,915]:[1366,850]; const tag=mob?'movil':'pc';
const b=await launch({w,h,mobile:mob,port,fake:true}); await b.go('http://127.0.0.1:'+port+'/admin-app',4500);
await b.shot(out+'/'+tag+'-01-inicio.png');
console.log('tiles', await b.ev("[...document.querySelectorAll('#pa3-tiles .pa3-tile')].map(t=>t.innerText.replace(/\\n/g,' | ')).join(' || ')"));
await b.ev("paAsst.open()"); await sleep(700); await b.shot(out+'/'+tag+'-02-asistente.png');
for (const t of ['qué hora es en Tokio','clima en Medellín','partido de Arsenal']) { await b.ev("paAsst.send("+JSON.stringify(t)+")"); await sleep(4500); }
await b.shot(out+'/'+tag+'-03-asistente-info.png');
await b.ev("paAsst.send('apaga la pc')"); await sleep(1500); await b.shot(out+'/'+tag+'-04-asistente-confirmar.png');
await b.ev("paAsst.answer(false)"); await sleep(800);
await b.ev("paAsst.close(); openLiveCamModal()"); await sleep(3000); await b.shot(out+'/'+tag+'-05-camara.png');
console.log('ERR', b.errors.length, JSON.stringify(b.errors.slice(0,8))); console.log('LOG', JSON.stringify(b.logs.filter(l=>!/favicon/.test(l)).slice(0,8)));
await b.close(); process.exit(0);
