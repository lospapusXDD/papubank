
// Servidor de prueba: sirve PapuAdmin con datos falsos y monta el router v2 REAL en modo prueba (no ejecuta nada en la PC)
process.env.PA_ASSIST_DRYRUN='1'; process.env.PA_ASSIST_LOG='/tmp/pa-mock/actions.log';
const port=+process.argv[3]||8940; process.env.PORT=String(port);
const fs=require('fs'), path=require('path'); const express=require('express');
const HTML=process.argv[2]; fs.mkdirSync('/tmp/pa-mock',{recursive:true});
const app=express(); app.use(express.json({limit:'2mb'}));
const authed=(q)=>/pb_control=ok/.test(q.get('cookie')||'')||q.get('x-control-token')==='good';
const now=Date.now(); const iso=(m)=>new Date(now-m*60000).toISOString();
const nicks=['said','valen','juanpa','laura_xd','kevin777','sofi','mateo','dani.p','camilo','ana'];
const users=nicks.map((n,i)=>({nick:n,rank:i===0?'owner':i<3?'admin':'user',banned:i===7,created_at:iso(i*3000),last_ip:'190.85.'+i+'.'+(10+i),is_admin:i<3}));
const banks={}; nicks.forEach((n,i)=>banks[n]={nick:n,balance:[152000,88400,41250,12000,9800,7650,5300,2100,900,15][i],frozen:i===5,usd:i*3});
const txs=Array.from({length:24},(_,i)=>({id:100+i,type:['transfer','reward','loan','slots','airdrop'][i%5],from_nick:nicks[i%10],to_nick:nicks[(i+3)%10],amount:[500,1200,75,3000,250][i%5]*(1+i%3),created_at:iso(i*47),note:i%4?'':'pago'}));
const chat=Array.from({length:8},(_,i)=>({id:i+1,nick:nicks[(i*3)%10],msg:['buenas papus','alguien para roblox?','jajaja','ya pagué el préstamo','gg','<img src=x onerror="window.__xss=1"> hola','quién juega hoy','buenas noches'][i],created_at:iso(i*13)}));
const board=Array.from({length:5},(_,i)=>({id:i+1,nick:nicks[i],msg:['Torneo el sábado 🏆','Nuevas reglas del clan','Cumple de Laura','Subimos de nivel','<svg onload="window.__xss=2">Bienvenidos'][i],created_at:iso(i*300)}));
const hist=Array.from({length:30},(_,i)=>({cpu:20+Math.round(15*Math.sin(i/3)+i%5),ram:48+Math.round(6*Math.cos(i/4)),t:now-i*5000}));
const D={
 '/api/users':users, '/api/bank_accounts':banks, '/api/admin/transactions':{total:txs.length,transactions:txs}, '/api/admin/chat':chat, '/api/admin/board':board,
 '/api/admin/messages':chat.map((c,i)=>({id:c.id,from_nick:c.nick,to_nick:nicks[(i+1)%10],msg:c.msg,created_at:c.created_at})),
 '/api/admin/conversations':[{user1:'said',user2:'valen',total_messages:42},{user1:'laura_xd',user2:'sofi',total_messages:17}],
 '/api/admin/loans':[], '/api/health':{ok:true,db:'connected',mysql:'connected'},
 '/api/admin/system/stats':{uptime:'3d 4h',cpu:{percent:23,cores:8,temp:54},ram:{percent:51,used:7.9,total:15.5},net:{rxKbSec:320,txKbSec:85,rxTotalMb:1840,txTotalMb:612},disk:{percent:62,used:'292G',total:'468G'},gpu:{temp:48,name:'GTX 1050 Ti'},history:hist,services:{papusbank:'active',postgresql:'active',ngrok:'active',sshd:'inactive'},hostname:'cachyos-said',platform:'Linux 6.12 CachyOS',loadAvg:[1.2,0.9,0.8]},
 '/api/admin/power/webcam/devices':{devices:[{device:'/dev/video2',name:'HiCamera: HiCamera',audio:true,sizes:['1280x720','1920x1080']},{device:'/dev/video0',name:'HD Webcam C270',audio:false,sizes:['1280x720']}]},
 '/api/admin/power/webcam/record/status':{recording:false}, '/api/admin/power/webcam/recordings':{recordings:[{name:'cam-2026-12-15.webm',size:4200000,mtime:iso(600)}]},
 '/api/admin/system/volume':{volume:45,muted:false}, '/api/admin/power/brightness':{brightness:70}, '/api/admin/audit-log':{entries:[{t:iso(5),action:'login',ip:'181.1.2.3'}]},
 '/api/devices':[{id:'local',name:'cachyos-said',os:'Linux',online:true}], '/api/admin/system/apps':{apps:[{id:'firefox',name:'Firefox',exec:'firefox'},{id:'org.kde.dolphin',name:'Dolphin',exec:'dolphin'}]},
 '/api/admin/system/processes':{processes:[{pid:1201,name:'node',cpu:3.1,mem:180},{pid:2333,name:'firefox',cpu:12.4,mem:900}]},
 '/api/v4/music/health':{ok:true,tracks:402},
};
app.get('/api/control/status',(q,s)=>s.status(authed(q)?200:401).json(authed(q)?{ok:true,role:'owner'}:{error:'Clave de control requerida'}));
app.post('/api/control/session',(q,s)=>{ if((q.body||{}).token==='good'){ s.setHeader('Set-Cookie','pb_control=ok; Path=/; HttpOnly'); return s.json({ok:true}); } s.status(401).json({error:'Clave de control inválida'}); });
app.post('/api/control/logout',(q,s)=>{ s.setHeader('Set-Cookie','pb_control=; Path=/; Max-Age=0'); s.json({ok:true}); });
app.use('/api/admin/system/v2', require(process.env.V2_ROUTER||'/workspace/papuadmin-v2/src/routes/papuadmin_v2.js'));
const calls=[]; app.get('/__calls',(q,s)=>s.json(calls));
app.get('/api/admin/power/webcam/stream',(q,s)=>{ if(!authed(q)&&q.query.token!=='good') return s.status(401).end(); const f='/workspace/papuadmin-v2/tests/cam.webm'; if(!fs.existsSync(f)) return s.status(404).end(); s.setHeader('Content-Type','video/webm'); fs.createReadStream(f).pipe(s); });
app.all(/^\/api\/.*/,(q,s)=>{ calls.push(q.method+' '+q.path); if(!authed(q)&&!/^\/api\/(health|users|bank_accounts|v4\/music)/.test(q.path)) return s.status(401).json({error:'Clave de control requerida'});
  if(q.method==='POST'&&q.path==='/api/admin/system/voice-command') return s.json({action:'Clásico',reply:'Modo clásico OK'});
  const k=Object.keys(D).find(k=>q.path===k||q.path.startsWith(k+'/')); s.json(k?D[k]:(q.method==='GET'?[]:{ok:true,success:true,message:'ok'})); });
const send=(s)=>{ s.setHeader('Content-Type','text/html; charset=utf-8'); s.setHeader('Cache-Control','no-store'); s.end(fs.readFileSync(HTML)); };
app.get(['/admin-app','/admin','/'],(q,s)=>send(s));
app.get('/cam-mse.js',(q,s)=>{ s.setHeader('Content-Type','text/javascript'); s.end('/* stub */'); });
app.use((q,s)=>s.status(404).send('nf'));
app.listen(port,()=>console.log('mock on',port));
