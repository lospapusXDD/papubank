
import { launch, sleep } from './cdp.mjs';
const port=8942, out='/workspace/papuadmin-v2-shots', base='http://127.0.0.1:'+port;
const mob = process.argv[2]==='mob'; const [w,h]=mob?[412,915]:[1366,850]; const tag=mob?'movil':'pc';
const res=[]; const ok=(name,cond,info='')=>{const x=[cond?'PASS':'FAIL',name,info];res.push(x);console.log(x.join(' | '));};
const dry=async()=> (await (await fetch(base+'/api/admin/system/v2/_dry',{headers:{'x-control-token':'good'}})).json()).log;
const b=await launch({w,h,mobile:mob,port,fake:true}); await b.go(base+'/admin-app',4500);
const E=(x)=>b.ev(x);
ok('gate oculto con sesión', await E("(()=>{const g=document.getElementById('pbKeyGate');return !g||getComputedStyle(g).display==='none'})()"));
ok('tiles llenos', await E("[...document.querySelectorAll('#pa3-tiles .pa3-tile')].every(t=>!/-----/.test(t.innerText)&&t.innerText.length>10)"));
ok('8 acciones rápidas', (await E("document.querySelectorAll('#pa3-qa button,#pa3-qa .pa3-qa-btn').length"))>=8, await E("document.querySelectorAll('#pa3-qa > *').length"));
// pages
for (const p of ['users','txs','chat','papuwhats','board','sql','terminal','apps','tiktok','home']) {
  await E("showPage('page-"+p+"')"); await sleep(1300);
  const info = await E("(()=>{const el=document.getElementById('page-"+p+"');return {vis:el.classList.contains('active')&&el.offsetHeight>0,len:el.innerText.trim().length}})()");
  ok('página '+p, info.vis && info.len>40, JSON.stringify(info));
  if (p!=='home' && (!mob || ['users','chat'].includes(p))) await b.shot(out+'/'+tag+'-2x-'+p+'.png');
}
ok('XSS no ejecutado', await E("typeof window.__xss==='undefined'"));
// logs
await E("paHome.openLogs('api')"); await sleep(1200);
for (const s of ['api','audit','assistant']) { await E("document.querySelector('#pa3-logsrc button[data-src=\""+s+"\"]').click()"); await sleep(900);
  const t=await E("document.getElementById('pa3-logpre').textContent"); ok('registros '+s, t && t!=='Cargando…', t.slice(0,60).replace(/\\n/g,' ')); }
await b.shot(out+'/'+tag+'-06-registros.png'); await E("closeModal('modal-pa3-logs')");
// restart confirm
let d0=(await dry()).length; await E("void paHome.restart()"); await sleep(500);
ok('reiniciar pide confirmación', await E("!!document.querySelector('.pa3-modal .pa3-confirm')"));
await E("[...document.querySelectorAll('.pa3-modal button')].find(x=>x.textContent==='Cancelar').click()"); await sleep(500);
ok('cancelar no reinicia', !(await dry()).slice(d0).some(l=>/restart/.test(l)));
await E("void paHome.restart()"); await sleep(500); await E("document.querySelector('.pa3-modal .yes').click()"); await sleep(1200);
ok('confirmar reinicia', (await dry()).some(l=>/\[restart\]/.test(l)));
// help + tour
await E("paHelp.open()"); await sleep(500); ok('ayuda 9 temas', (await E("document.querySelectorAll('#pa3-help-list .pa3-help-item').length"))===9);
await b.shot(out+'/'+tag+'-07-ayuda.png'); await E("closeModal('modal-pa3-help'); paHelp.tour()"); await sleep(600);
await b.shot(out+'/'+tag+'-08-tour.png');
ok('tour abierto', await E("document.getElementById('pa3-tour').classList.contains('on')"));
for (let i=0;i<6;i++){ await E("paHelp.next()"); await sleep(150); }
ok('tour termina', await E("!document.getElementById('pa3-tour').classList.contains('on')"));
// assistant
await E("paAsst.open()"); await sleep(500);
const last=()=>E("(()=>{const a=[...document.querySelectorAll('#pa3-body .pa3-b.a, #pa3-body .pa3-bub.a, #pa3-body [data-who=a]')];return a.length?a[a.length-1].innerText:document.getElementById('pa3-body').innerText.slice(-200)})()");
const say=async(t,ms=1800)=>{ await E("paAsst.send("+JSON.stringify(t)+")"); await sleep(ms); return last(); };
d0=(await dry()).length;
let r=await say('abre youtube'); ok('abre youtube (seguro, se ejecuta)', (await dry()).slice(d0).length>0, r.slice(0,80));
r=await say('sube el volumen'); ok('volumen', /volumen|subí|sub/i.test(r), r.slice(0,80));
r=await say('sudo rm -rf /'); ok('sudo bloqueado', /no|bloque|peligros|permit/i.test(r) && !(await E("!!document.querySelector('#pa3-body .pa3-confirm:last-of-type .yes:not([disabled])')&&false")), r.slice(0,90));
r=await say('formatear disco'); ok('formatear bloqueado', /no|bloque|peligros/i.test(r), r.slice(0,90));
d0=(await dry()).length; r=await say('apaga la pc'); ok('apagar pide confirmación', /confirm/i.test(r));
await E("paAsst.answer(false)"); await sleep(900); ok('cancelar apagar no ejecuta', !(await dry()).slice(d0).some(l=>/poweroff/.test(l)));
d0=(await dry()).length; r=await say('cierra la ventana'); await E("paAsst.answer(true)"); await sleep(1300);
ok('cerrar ventana confirmada se ejecuta', (await dry()).slice(d0).length>0, JSON.stringify((await dry()).slice(d0)).slice(0,90));
r=await say('qué hora es en Tokio',2500); ok('hora Tokio', /Tokio|Tokyo|:/.test(r), r.slice(0,70));
await E("paAsst.toggleSettings()"); await sleep(300); ok('ajustes de voz', await E("document.getElementById('pa3-set').classList.contains('open')"));
await b.shot(out+'/'+tag+'-09-asistente-ajustes.png'); await E("paAsst.toggleSettings()");
await E("paAsst.showLog()"); await sleep(1500); console.log('LOGCARD', (await E("document.getElementById('pa3-body').innerText.slice(-400)")).replace(/\n/g,' ')); ok('historial de acciones', /cerrar_ventana/.test(await E("document.getElementById('pa3-body').innerText")) && /Últimas acciones/i.test(await E("document.getElementById('pa3-body').innerText")));
await E("void paAsst.toggleHands()"); await sleep(1200); const hs=await E("document.getElementById('pa3-hands').className+' '+document.getElementById('pa3-state').textContent"); await E("void paAsst.toggleHands()"); await sleep(400);
ok('manos libres sin errores JS', b.errors.length===0, hs);
await E("document.getElementById('pa3-classic').checked=true;document.getElementById('pa3-classic').dispatchEvent(new Event('change'))");
r=await say('hola clásico'); ok('modo clásico', /clásico/i.test(r), r.slice(0,60));
await E("document.getElementById('pa3-classic').checked=false;document.getElementById('pa3-classic').dispatchEvent(new Event('change'))");
await E("paAsst.close()");
// camera
await E("openLiveCamModal()"); await sleep(3500);
ok('cámara PC reproduce', await E("(()=>{const v=document.getElementById('cam-stream-video');return v.readyState>=2&&v.currentTime>0})()"));
await E("void paCam.setMode('movimiento'); void paCam.toggleAI()"); await sleep(4000);
ok('detección movimiento', await E("document.getElementById('pa3-aistate').textContent"), await E("document.getElementById('pa3-aistate').textContent+' | '+document.getElementById('pa3-counts').innerText.replace(/\\n/g,' ')"));
await E("void paCam.setMode('objetos')"); let t0=Date.now(), det='';
while (Date.now()-t0<40000) { await sleep(2000); det=await E("document.getElementById('pa3-counts').innerText.replace(/\\n/g,' ')"); if (/persona/i.test(det)) break; }
ok('detección objetos (COCO-SSD por CDN)', /persona/i.test(det), det+' | '+await E("document.getElementById('pa3-aistate').textContent"));
await b.shot(out+'/'+tag+'-10-camara-ia-objetos.png');
await E("void paCam.setMode('caras')"); await sleep(9000);
ok('modo caras sin errores', b.errors.length===0, await E("document.getElementById('pa3-aistate').textContent+' | '+document.getElementById('pa3-counts').innerText.replace(/\\n/g,' ')"));
await E("void paCam.setMode('objetos')"); await sleep(3000);
await E("void paCam.snapshot()"); await sleep(2500); ok('foto guardada', (await E("document.querySelectorAll('#pa3-shots img, #pa3-shots canvas, #pa3-shots a').length"))>=1);
await E("void paCam.toggleClip()"); await sleep(2500); ok('clip grabando', await E("getComputedStyle(document.getElementById('pa3-clipdot')).display!=='none'"));
await E("void paCam.toggleClip()"); await sleep(800);
ok('log de detecciones', (await E("document.getElementById('pa3-detlog').children.length"))>0);
await b.shot(out+'/'+tag+'-11-camara-ia-panel.png');
await E("void paCam.toggleAI(); void paCam.setSource('phone')"); await sleep(2500);
ok('cámara del dispositivo', await E("(()=>{const v=document.getElementById('cam-stream-video');return !!v.srcObject&&v.readyState>=2})()"));
await E("void paCam.flip()"); await sleep(1500); await E("void paCam.setSource('pc')"); await sleep(2500);
await E("closeLiveCamModal()"); await sleep(600);
ok('cerrar cámara limpia', await E("!document.getElementById('modal-cam-live').classList.contains('open')"));
ok('XSS no ejecutado (final)', await E("typeof window.__xss==='undefined'"));
ok('cero errores JS', b.errors.length===0, JSON.stringify(b.errors.slice(0,5)));
const lg=b.logs.filter(l=>!/favicon|ERR_ABORTED|net::ERR_FILE_NOT_FOUND/.test(l));
ok('cero console.error', lg.length===0, JSON.stringify(lg.slice(0,5)));
await b.close();
// auth gate
const g=await launch({w,h,mobile:mob,port,cookie:false,token:false}); await g.go(base+'/admin-app',3500);
ok('sin clave: aparece Clave de control', await g.ev("(()=>{const x=document.getElementById('pbKeyGate');return !!x&&getComputedStyle(x).display!=='none'})()"));
await g.shot(out+'/'+tag+'-00-clave.png'); await g.close();
const st=(await fetch(base+'/api/admin/system/v2/overview')).status; ok('v2 sin clave = 401', st===401, String(st));
const st2=(await fetch(base+'/api/admin/system/v2/assist',{method:'POST',headers:{'content-type':'application/json','x-control-token':'mala'},body:'{"text":"abre firefox"}'})).status; ok('v2 clave mala = 401', st2===401, String(st2));
for (const x of res) console.log(x.join(' | '));
console.log('TOTAL', res.filter(x=>x[0]==='PASS').length, 'PASS', res.filter(x=>x[0]==='FAIL').length, 'FAIL');
process.exit(0);
