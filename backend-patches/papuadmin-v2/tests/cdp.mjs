
import { spawn } from 'node:child_process'; import fs from 'node:fs';
export const sleep = t => new Promise(r=>setTimeout(r,t));
export async function launch({w=1366,h=850,mobile=false,cookie=true,port=8940,fake=false,token=true}={}) {
  const dbg = 9300 + Math.floor(Math.random()*600);
  const args=['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+dbg,'--user-data-dir=/tmp/cdp-pa-'+dbg,'--window-size='+w+','+h,'--autoplay-policy=no-user-gesture-required','about:blank'];
  if (fake) args.unshift('--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream');
  const chrome = spawn('google-chrome', args, {stdio:'ignore'});
  let wsUrl; for (let i=0;i<60;i++){ try{ const j=await (await fetch('http://127.0.0.1:'+dbg+'/json/list')).json(); const p=j.find(x=>x.type==='page'); if(p){wsUrl=p.webSocketDebuggerUrl;break;} }catch(e){} await sleep(200); }
  const ws = new WebSocket(wsUrl); await new Promise(r=>ws.onopen=r);
  let id=0; const pend=new Map(); const errors=[]; const logs=[]; const reqFail=[];
  ws.onmessage = ev => { const m=JSON.parse(ev.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);return;}
    if(m.method==='Runtime.exceptionThrown'){const d=m.params.exceptionDetails; errors.push((d.exception&&d.exception.description||d.text).split('\n').slice(0,2).join(' | ')+' :'+d.lineNumber);}
    if(m.method==='Runtime.consoleAPICalled' && m.params.type==='error') logs.push('console.error: '+m.params.args.map(a=>a.value??a.description??'').join(' ').slice(0,240));
    if(m.method==='Log.entryAdded' && m.params.entry.level==='error') logs.push('log: '+m.params.entry.text.slice(0,200)+' '+(m.params.entry.url||''));
  };
  const send=(method,params={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params}));});
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:mobile?2:1,mobile});
  if (mobile) { await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5}); await send('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'}); }
  if (cookie) await send('Network.setCookie',{name:'pb_control',value:'ok',url:'http://127.0.0.1:'+port+'/'});
  await send('Page.addScriptToEvaluateOnNewDocument',{source:(token?"try{localStorage.setItem('pb_control_token','good');":"try{")+" localStorage.setItem('pa3_seen_help','1');}catch(e){}"});
  const api = {
    errors, logs, send,
    async go(url, wait=2500){ await send('Page.navigate',{url}); await sleep(wait); },
    async ev(js){ const r=await send('Runtime.evaluate',{expression:js,awaitPromise:true,returnByValue:true}); if(r.result&&r.result.exceptionDetails) return 'EXC:'+(r.result.exceptionDetails.exception&&r.result.exceptionDetails.exception.description||r.result.exceptionDetails.text); return r.result&&r.result.result?r.result.result.value:undefined; },
    async shot(file, full=false){ const p={format:'png'}; if(full){ const m=await send('Page.getLayoutMetrics'); const c=m.result.cssContentSize; p.clip={x:0,y:0,width:c.width,height:Math.min(c.height,6000),scale:1}; p.captureBeyondViewport=true; } const r=await send('Page.captureScreenshot',p); fs.writeFileSync(file, Buffer.from(r.result.data,'base64')); },
    async close(){ ws.close(); chrome.kill('SIGKILL'); }
  };
  return api;
}
