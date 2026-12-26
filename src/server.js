import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {sqliteAdapter} from './db.js';
import {Service,INTERVAL} from './core.js';
const env=process.env;
if(existsSync('.env'))process.loadEnvFile('.env');
const db=new DatabaseSync(env.DB_PATH||'krikbuzz.sqlite');db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
const sockets=new Set();let service;
function frame(data,opcode=1){const b=Buffer.from(data);let h;if(b.length<126){h=Buffer.from([0x80|opcode,b.length]);}else if(b.length<=65535){h=Buffer.alloc(4);h[0]=0x80|opcode;h[1]=126;h.writeUInt16BE(b.length,2);}else{h=Buffer.alloc(10);h[0]=0x80|opcode;h[1]=127;h.writeBigUInt64BE(BigInt(b.length),2);}return Buffer.concat([h,b]);}
function send(c,msg){if(c.sock.destroyed)return;if(c.sock.writableLength>2e6){c.sock.destroy();return;}if(msg.type==='ball'){if(msg.seq<=c.last)return;c.last=msg.seq;}c.sock.write(frame(JSON.stringify(msg)));}
function emit(msg){for(const c of sockets){if(c.replaying){c.pending.push(msg);continue;}send(c,msg);}}
service=new Service(sqliteAdapter(db),env,emit);
await service.bootstrap();await service.tick();
const interval=setInterval(()=>service.tick().catch(e=>console.error('Simulator',e)),200);
const root=new URL('../public/',import.meta.url);
const assets={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/styles.css':'styles.css','/sw.js':'sw.js','/manifest.webmanifest':'manifest.webmanifest','/icon.svg':'icon.svg'};
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',webmanifest:'application/manifest+json',svg:'image/svg+xml'};
const server=http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost');if(url.pathname.startsWith('/api/')){let chunks=[],size=0;for await(const c of req){size+=c.length;if(size>8192){res.writeHead(413).end();return;}chunks.push(c);}const body=Buffer.concat(chunks);const request=new Request(url,{method:req.method,headers:req.headers,...(req.method!=='GET'&&req.method!=='HEAD'?{body}: {})});const response=await service.api(request);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;}
const file=assets[url.pathname];if(!file){res.writeHead(404).end('Not found');return;}res.writeHead(200,{'Content-Type':mime[file.split('.').pop()],'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(readFileSync(new URL(file,root)));}catch(e){console.error(e.message);res.writeHead(500).end('Error');}});
server.on('upgrade',async(req,sock,head)=>{const u=new URL(req.url,'http://localhost');const since=Number(u.searchParams.get('since')||0),key=req.headers['sec-websocket-key'];if(u.pathname!=='/ws'||u.searchParams.get('matchId')!=='demo'||!key||!Number.isSafeInteger(since)||since<0){sock.end('HTTP/1.1 400 Bad Request\r\n\r\n');return;}
const accept=createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');const c={sock,last:since,replaying:true,pending:[]};sockets.add(c);let incoming=Buffer.alloc(0);function parse(buf){incoming=Buffer.concat([incoming,buf]);while(incoming.length>=2){const opcode=incoming[0]&15,masked=incoming[1]&128;let n=incoming[1]&127,i=2;if(n===126){if(incoming.length<4)return;n=incoming.readUInt16BE(2);i=4;}if(n===127){sock.destroy();return;}if(!masked||n>4096){sock.destroy();return;}if(incoming.length<i+4+n)return;const mask=incoming.subarray(i,i+4);i+=4;const data=Buffer.from(incoming.subarray(i,i+n));for(let j=0;j<n;j++)data[j]^=mask[j%4];incoming=incoming.subarray(i+n);if(opcode===8){sock.end(frame(data,8));return;}if(opcode===9)sock.write(frame(data,10));}}
sock.on('data',parse);if(head?.length)parse(head);sock.on('error',()=>sockets.delete(c));sock.on('close',()=>sockets.delete(c));try{for(const b of await service.replay(since))send(c,b);c.replaying=false;for(const msg of c.pending)send(c,msg);c.pending=[];send(c,{type:'ready',seq:c.last});}catch{sock.destroy();}});
const heartbeat=setInterval(()=>{for(const c of sockets)if(!c.sock.destroyed)c.sock.write(frame('',9));},15000);
server.listen(Number(env.PORT||3000),'0.0.0.0',()=>console.log('Krikbuzz Live listening on',server.address().port));
function shutdown(){clearInterval(interval);clearInterval(heartbeat);for(const c of sockets)c.sock.destroy();server.close(()=>{db.close();process.exit(0);});}process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
