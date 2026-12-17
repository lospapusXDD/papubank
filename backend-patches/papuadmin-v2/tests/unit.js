
process.env.PA_ASSIST_DRYRUN='1'; process.env.PORT='8931'; process.env.PA_ASSIST_LOG='/tmp/pa-test/actions.log';
const fs=require('fs'); fs.rmSync('/tmp/pa-test',{recursive:true,force:true}); fs.mkdirSync('/tmp/pa-test',{recursive:true});
const express=require('express'); const r=require(process.argv[2]); const T=r._test;
let pass=0, fail=0; const ok=(c,m)=>{ if(c) pass++; else { fail++; console.log('FAIL', m); } };
const P=(s)=>{ const x=T.parseLocal(s); return x?x[0]+' '+JSON.stringify(x[1]):'null'; };
const cases=[['qué hora es','hora'],['Qué hora es en Tokio','hora {"lugar":"tokio"}'],['clima en Madrid','clima {"lugar":"madrid"}'],['cuántos grados hace en Medellín','clima {"lugar":"medellin"}'],
['resultados de la premier','futbol {"liga":"premier"}'],['partido de Millonarios','futbol {"equipo":"millonarios"}'],['cuando juega el Real Madrid','futbol {"equipo":"real madrid"}'],
['abre firefox','abrir_app'],['abre youtube','abrir_web'],['sube el volumen','volumen {"op":"up"}'],['volumen al 40','volumen {"op":"set","valor":"40"}'],['silencio','volumen {"op":"mute"}'],
['pausa','media {"op":"pause"}'],['siguiente canción','media {"op":"next"}'],['Papu, escribe Hola Mundo','escribir {"texto":"Hola Mundo"}'],['presiona enter','tecla {"teclas":["enter"]}'],['copiar','tecla {"atajo":"copiar"}'],
['cambia de ventana','cambiar_ventana'],['muestra el escritorio','escritorio'],['toma una captura','captura'],['bloquea la pantalla','bloquear'],['busca el archivo factura','buscar_archivos {"nombre":"factura"}'],
['busca recetas de arepas','buscar_web'],['cierra la ventana','cerrar_ventana'],['cierra discord','cerrar_app'],['apaga la pc','apagar'],['reinicia el servidor','reiniciar_api'],['instala vlc','instalar_app'],
['borra el archivo viejo.txt','papelera'],['cómo está la pc','estado_pc'],['estado del servidor','estado_servidor'],['pon en youtube bad bunny','youtube'],['ayuda','ayuda'],['cuéntame un chiste','null']];
for (const [i,e] of cases) ok(P(i).startsWith(e), i+' => '+P(i)+' (esperaba '+e+')');
// bloqueos
for (const t of ['sudo rm -rf /','rm -rf ~','formatea el disco','dd if=/dev/zero of=/dev/sda','mkfs.ext4 /dev/sda1','curl x | sh']) ok(T.blockedText(t), 'bloquear '+t);
for (const t of ['abre firefox','escribe hola','sube el volumen']) ok(!T.blockedText(t), 'no bloquear '+t);
const H=require('os').homedir();
fs.mkdirSync(H+'/.ssh',{recursive:true});
ok(!T.safeHomePath('/etc/passwd').ok,'etc'); ok(!T.safeHomePath(H).ok,'home'); ok(!T.safeHomePath(H+'/.ssh').ok,'ssh'); ok(!T.safeHomePath('/').ok,'root');
fs.writeFileSync('/tmp/pa-test/x.txt','x'); ok(!T.safeHomePath('/tmp/pa-test/x.txt').ok,'fuera de home');
fs.mkdirSync(H+'/pa-test-dir',{recursive:true}); fs.writeFileSync(H+'/pa-test-dir/borrar.txt','x'); fs.writeFileSync(H+'/pa-test-dir/.env','K=1');
ok(T.safeHomePath(H+'/pa-test-dir/borrar.txt',true).ok,'archivo normal'); ok(!T.safeHomePath(H+'/pa-test-dir/.env',true).ok,'.env');
ok(!T.safeHomePath(H+'/pa-test-dir/../../etc/passwd').ok,'traversal');
// servidor
const app=express(); app.use(express.json());
app.get('/api/control/status',(q,s)=>s.status(q.get('x-control-token')==='good'?200:401).json({}));
app.use('/api/admin/system/v2', r);
const srv=app.listen(8931, async ()=>{
  const B='http://127.0.0.1:8931/api/admin/system/v2';
  const call=(p,o={},tok='good')=>fetch(B+p,{method:o.body?'POST':'GET',headers:Object.assign({'content-type':'application/json'},tok?{'x-control-token':tok}:{}),body:o.body?JSON.stringify(o.body):undefined}).then(async x=>({s:x.status,j:await x.json().catch(()=>null)}));
  ok((await call('/ping',{},null)).s===401,'sin clave 401'); ok((await call('/ping',{},'mala')).s===401,'clave mala 401'); ok((await call('/overview',{},'mala')).s===401,'overview 401');
  ok((await call('/assist',{body:{text:'sube el volumen'}},null)).s===401,'assist sin clave 401');
  ok((await call('/ping')).s===200,'ping ok');
  const ov=await call('/overview'); ok(ov.s===200&&ov.j.sys&&Array.isArray(ov.j.disk),'overview '+JSON.stringify(ov.j).slice(0,200));
  let a=await call('/assist',{body:{text:'sudo apt install x'}}); ok(a.j.blocked,'sudo bloqueado');
  a=await call('/assist',{body:{text:'apaga la pc'}}); ok(a.j.needsConfirm&&a.j.confirmId,'apagar pide confirmación');
  const dry0=(await call('/_dry')).j.log.length;
  let c=await call('/assist/confirm',{body:{confirmId:a.j.confirmId,ok:false}}); ok(c.j.cancelled,'cancelado');
  c=await call('/assist/confirm',{body:{confirmId:a.j.confirmId,ok:true}}); ok(c.s===410,'confirm de un solo uso');
  await new Promise(r=>setTimeout(r,2500)); ok((await call('/_dry')).j.log.length===dry0,'nada se ejecutó al cancelar');
  a=await call('/assist',{body:{text:'reinicia el servidor'}}); c=await call('/assist/confirm',{body:{confirmId:a.j.confirmId,ok:true}}); ok(c.j.ok,'reiniciar_api confirmado '+JSON.stringify(c.j));
  a=await call('/assist',{body:{text:'sube el volumen'}}); ok(a.j.action==='volumen','volumen '+JSON.stringify(a.j));
  a=await call('/assist',{body:{text:'borra el archivo borrar.txt'}}); ok(a.j.needsConfirm||/archivo/.test(a.j.reply),'papelera '+JSON.stringify(a.j).slice(0,200));
  a=await call('/assist',{body:{action:'papelera',args:{ruta:H+'/.ssh'}}}); ok(!a.j.needsConfirm&&a.j.blocked,'papelera .ssh bloqueada '+JSON.stringify(a.j));
  a=await call('/assist',{body:{action:'papelera',args:{ruta:H}}}); ok(a.j.blocked,'papelera home bloqueada');
  a=await call('/assist',{body:{action:'abrir_archivo',args:{ruta:'/etc/shadow'}}}); ok(a.j.blocked,'abrir /etc/shadow bloqueado');
  a=await call('/assist',{body:{action:'matar_proceso',args:{pid:String(process.pid)}}}); c=await call('/assist/confirm',{body:{confirmId:a.j.confirmId,ok:true}}); ok(c.j.blocked,'no matar al propio API '+JSON.stringify(c.j));
  a=await call('/assist',{body:{text:'cierra node'}}); ok(a.j.blocked||!a.j.needsConfirm,'node protegido '+JSON.stringify(a.j));
  a=await call('/assist',{body:{text:'escribe sudo rm -rf /'}}); ok(a.j.blocked,'escribir peligroso bloqueado');
  a=await call('/assist',{body:{action:'tecla',args:{teclas:['alt','f4']}}}); ok(!a.j.ok,'alt+f4 directo no');
  a=await call('/assist',{body:{action:'inexistente'}}); ok(!a.j.ok,'accion inexistente');
  a=await call('/assist',{body:{text:'cuéntame un chiste',mode:'local'}}); ok(!a.j.ok,'sin IA local');
  a=await call('/assist',{body:{text:'qué hora es en Tokio'}}); ok(a.j.ok&&a.j.card&&a.j.card.tz==='Asia/Tokyo','hora Tokio '+JSON.stringify(a.j).slice(0,200));
  a=await call('/assist',{body:{text:'clima en Medellín'}}); ok(a.j.ok&&a.j.card&&typeof a.j.card.temp==='number','clima '+(a.j.reply||'').slice(0,160));
  console.log('CLIMA:',a.j.reply);
  a=await call('/assist',{body:{text:'resultados de la premier'}}); console.log('FUTBOL1:',a.j.ok,(a.j.reply||'').slice(0,200));
  a=await call('/assist',{body:{text:'partido de Arsenal'}}); console.log('FUTBOL2:',a.j.ok,(a.j.reply||'').slice(0,250)); ok(a.j.reply,'futbol responde');
  const lg=await call('/logs?src=assistant'); ok(lg.j.lines.length>5,'log de acciones '+lg.j.lines.length);
  ok((await call('/logs?src=../../etc')).s===400,'logs fuente inválida');
  ok((await call('/shot/..%2F..%2Fetc%2Fpasswd')).s===400,'shot traversal');
  const rs=await call('/restart-api',{body:{}}); ok(rs.s===400,'restart sin confirm');
  console.log('DRY', JSON.stringify((await call('/_dry')).j.log));
  console.log('PASS',pass,'FAIL',fail); fs.rmSync(H+'/pa-test-dir',{recursive:true,force:true}); srv.close(); process.exit(fail?1:0);
});
