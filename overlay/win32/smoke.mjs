// Run on Windows with a temporary profile and the files that users actually install.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const root=resolve(process.env.COMPASS_ROOT || '.');
const exe=resolve(root,'overlay/windows/compass-overlay-win32.exe');
for (const u of ['https://127.0.0.1/', 'http://example.com/', 'http://guest@127.0.0.1/']) {
  const p=spawn(exe,[u],{windowsHide:true,timeout:12000});
  assert.deepEqual(await once(p,'close'),[1,null]);
}
console.log('PASS rejected nonlocal and unexpected origins');
const session=randomUUID();
const assets=new Map();
for(const name of ['index.html','client.js','style.css','enhanced-catalog.json','release-history.json','discussions.json']){
 const path=name.endsWith('.json')?'data':'dist';
 assets.set(name==='index.html'?'/':'/'+name,await readFile(resolve(root,path,name),'utf8'));
}
const probe=String.raw`
const start=performance.now();
const timer=setInterval(async()=>{
 if(performance.now()-start>20000){clearInterval(timer);await fetch('/fail',{method:'POST'});return}
 const input=document.querySelector('.un-cmp-spotlight-input');
 const close=document.querySelector('.native-close');
 if(!input||!close||!document.querySelector('.un-cmp-card'))return;
 if(!input.value){
   input.value='想接入微信和QQ';input.dispatchEvent(new Event('input',{bubbles:true}));
   input.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Enter'}));return;
 }
 const groups=[...document.querySelectorAll('section.un-cmp-need-group')];
 if(groups.length!==2||!groups[0].textContent.includes('微信')||!groups[1].textContent.includes('QQ'))return;
 clearInterval(timer);
 await fetch('/seen',{method:'POST',body:JSON.stringify({width:innerWidth,height:innerHeight,ua:navigator.userAgent,groups:groups.length,close:!!close})});
 close.click();
},150);
`;
assets.set('/native-test.js',probe);
let seen,shared=0;
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1/').pathname;
 if(path==='/library'&&req.method==='POST'&&req.headers['x-compass-session']===session){
   shared++;res.writeHead(200,{'Content-Type':'application/json'}).end('{"favorites":[],"following":[],"notifyFollowed":true}');return;
 }
 if(path==='/seen'||path==='/fail'){
   let s='';for await(const chunk of req)s+=chunk;
   if(path==='/seen')seen=JSON.parse(s);else console.error('page did not become usable');
   res.writeHead(200).end('ok');return;
 }
 let body=assets.get(path);
 if(!body){res.writeHead(404).end();return}
 if(path==='/')body=body.replace('</body>','<script src="/native-test.js"></script></body>');
 const mime=path==='/'?'text/html':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'application/json';
 res.writeHead(200,{'Content-Type':mime+'; charset=utf-8','Content-Security-Policy':"default-src 'self'; connect-src 'self'; img-src 'self'; media-src 'none'"});res.end(body);
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port+'/#overlay='+session;
const child=spawn(exe,[url],{stdio:['ignore','pipe','pipe'],windowsHide:true});
let stdout='';const start=Date.now();let readyMs;
child.stdout.setEncoding('utf8').on('data',chunk=>{stdout+=chunk;if(!readyMs&&stdout.includes('READY'))readyMs=Date.now()-start});
child.stderr.pipe(process.stderr);
const timeout=setTimeout(()=>child.kill(),35000);
try{
 const status=await once(child,'close');
 console.log('window result',status,'readyMs',readyMs,'session reads',shared,'page',seen);
 assert.deepEqual(status,[0,null]);assert.match(stdout,/^READY\r?\n$/);
 assert.ok(readyMs>0&&readyMs<15000);assert.equal(seen?.groups,2);assert.ok(seen.close&&seen.width>100);
 assert.ok(shared>0);console.log('PASS native WebView2 startup, shared library, two search groups, close');
} finally{clearTimeout(timeout); server.close();server.closeAllConnections()}


// Exercise the shipped launcher, including a forced close by the World.
const { CompassOverlay } = await import(pathToFileURL(resolve(root, 'src/world/overlay.ts')).href);
const before = new Set(await readdir(tmpdir()));
const pendingProfiles = async () => (await readdir(tmpdir()))
  .filter(name => name.startsWith('compass-window-') && !before.has(name));
const overlay = new CompassOverlay();
try {
  assert.equal(await overlay.open(), 'overlay');
  assert.equal((await pendingProfiles()).length, 1);
} finally {
  await overlay.close();
}
for (let i = 0; i < 45 && (await pendingProfiles()).length; i++) await delay(200);
assert.deepEqual(await pendingProfiles(), []);
console.log('PASS packaged World launch, forced close and temporary profile cleanup');
