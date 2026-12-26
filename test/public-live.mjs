// Usage: node test/public-live.mjs https://your-public-deployment.example
// Bounded one-time test; opens 50 sockets and closes them once enough deliveries arrive.
const base=(process.argv[2]||'').replace(/\/$/,'');
if(!/^https?:\/\//.test(base))throw new Error('Provide the deployed base URL.');
const response=await fetch(base+'/api/matches/demo/scorecard',{signal:AbortSignal.timeout(20000)});
if(!response.ok)throw new Error('Scorecard HTTP '+response.status);
const since=(await response.json()).ball.seq;const sockets=[],arrived=new Map(),ready=new Set();let errors=0,readyAt=0,complete=null;let resolveTest;
const done=new Promise(r=>resolveTest=r);
function shut(){for(const w of sockets)try{w.close()}catch{};}
const timer=setTimeout(()=>resolveTest(null),30000);
for(let i=0;i<50;i++){
 const w=new WebSocket(base.replace(/^http/,'ws')+'/ws?matchId=demo&since='+since);sockets.push(w);
 w.addEventListener('error',()=>errors++);
 w.addEventListener('message',e=>{try{const m=JSON.parse(e.data);if(m.type==='ready'){ready.add(i);if(ready.size===50&&!readyAt){readyAt=Date.now();console.log('All 50 connected and replay-ready');}}
 if(m.type==='ball'){if(!arrived.has(m.seq))arrived.set(m.seq,{created:m.created,clients:new Map()});const row=arrived.get(m.seq);row.clients.set(i,Date.now());if(readyAt&&m.created>=readyAt&&row.clients.size===50){const times=[...row.clients.values()];complete={seq:m.seq,clients:row.clients.size,fanoutSpreadMs:Math.max(...times)-Math.min(...times),maxEndToEndMs:Math.max(...times)-m.created};resolveTest(complete);}}
 }catch{}});
}
const result=await done;clearTimeout(timer);shut();
console.log(JSON.stringify({ready:ready.size,errors,result},null,2));
if(!result||result.maxEndToEndMs>1000)process.exitCode=1;
