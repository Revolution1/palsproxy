import {parse,stringify} from 'yaml';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSecureServer,type ServerHttp2Stream} from 'node:http2';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {startMihomo} from './mihomo-client.ts';
import {renderMihomo} from '../../../../packages/subscriptions/src/render.ts';
import {manualNodeSchema} from '@palsproxy/contracts';

// Isolated upstream-client diagnostic. No real source or private credential is used.
for(const encoding of ['xudp','packetaddr'])test('reproduce Mihomo 1.19.33 H2 concurrent read/write opening independent request bodies: '+encoding,async t=>{
 const executable=process.env.PALSPROXY_MIHOMO_BIN;assert(executable);
 const dir=await mkdtemp(join(tmpdir(),'palsproxy-h2-handoff-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 await promisify(execFile)('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem')]);
 const ca=await readFile(join(dir,'cert.pem')),key=await readFile(join(dir,'key.pem'));
 const server=createSecureServer({key,cert:ca});
 const requests:Array<{bytes:number;opened:number}>=[];const sessions=new Set<import('node:http2').ServerHttp2Session>();
 server.on('session',s=>{sessions.add(s);s.on('close',()=>sessions.delete(s));s.on('error',()=>{});});
 server.on('stream',(stream:ServerHttp2Stream)=>{
  const record={bytes:0,opened:Date.now()};requests.push(record);stream.on('error',()=>{});
  stream.on('data',chunk=>{record.bytes+=chunk.length;});
  // Delay response headers briefly, making overlapping initial Read/Write deterministic.
  const timer=setTimeout(()=>{if(!stream.destroyed){stream.respond({':status':200});stream.write(Buffer.from([0,0]));}},100);
  stream.on('close',()=>clearTimeout(timer));
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{for(const s of sessions)s.destroy();await new Promise<void>(resolve=>server.close(()=>resolve()));});
 const port=(server.address() as {port:number}).port;
 const node=manualNodeSchema.parse({name:'Synthetic H2',protocol:'vless',server:'127.0.0.1',port,password:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sni:'127.0.0.1',network:'h2',h2_path:'/test',h2_host:'localhost',udp:true});
 const generated=renderMihomo([{source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node:{...node,udp:false}}]);
 // Synthetic upstream diagnostic deliberately restores UDP after the product guard rejects this known-broken combination.
 const parsed=parse(generated);parsed.proxies[0].udp=true;parsed.proxies[0]['packet-encoding']=encoding;const config=stringify(parsed);
 const client=await startMihomo(executable,join(dir,'client'),config,ca);t.after(()=>client.close());
 // This server observes stream ownership only; it intentionally does not emulate XUDP.
 await assert.rejects(client.transferUDP(12345,Buffer.from('synthetic-packet')));
 const summary={encoding,requests:requests.length,bodiesWithData:requests.filter(r=>r.bytes>0).length,emptyBodies:requests.filter(r=>r.bytes===0).length};
 console.log({...summary,requestGapMs:requests.length>1?requests[1].opened-requests[0].opened:null});
 assert.equal(summary.requests,2,'a single UDP association unexpectedly used a different number of H2 streams');
 assert(summary.bodiesWithData>0);
 assert(requests[1].opened-requests[0].opened<100,'requests did not overlap initial response delay');
});
