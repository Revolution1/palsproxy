import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {createSocket} from 'node:dgram';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,readFile,chmod,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stringify} from 'yaml';
import {circleFixture} from '../fixtures/circle.ts';
import {startMihomo} from './mihomo-client.ts';

test('HTTP and SOCKS sources transfer through authenticated or anonymous plain/TLS upstreams', {timeout:120000},async t=>{
 const executable=process.env.PALSPROXY_MIHOMO_BIN;assert(executable);
 const directory=await mkdtemp(join(tmpdir(),'palsproxy-proxy-sources-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const f=await circleFixture(t,{runtime:true,ipMode:'local'});
 const certificate=join(directory,'cert.pem'),privateKey=join(directory,'key.pem');
 await promisify(execFile)('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',privateKey,'-out',certificate]);
 await chmod(privateKey,0o600);const ca=await readFile(certificate),keyPEM=await readFile(privateKey,'utf8');
 const echo=createServer(socket=>socket.pipe(socket));await new Promise<void>(resolve=>echo.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise<void>(resolve=>echo.close(()=>resolve())));const echoPort=(echo.address() as {port:number}).port;
 const udp=createSocket('udp4');udp.on('message',(data,peer)=>udp.send(data,peer.port,peer.address));await new Promise<void>(resolve=>udp.bind(0,'127.0.0.1',resolve));t.after(()=>udp.close());const udpPort=udp.address().port;
 for(const protocol of ['http','socks'])for(const tls of [false,true])for(const authenticated of [false,true]){
  const name=[protocol,tls?'tls':'plain',authenticated?'auth':'anonymous'].join('-');
  const reserve=createServer();await new Promise<void>(resolve=>reserve.listen(0,'127.0.0.1',resolve));const port=(reserve.address() as {port:number}).port;await new Promise<void>(resolve=>reserve.close(()=>resolve()));
  const username=authenticated?'fixture-user':'',password=authenticated?'fixture-password':'';
  const server=await startMihomo(executable,join(directory,name+'-server'),stringify({proxies:[{name:'direct',type:'direct'}],rules:['MATCH,DIRECT'],listeners:[{name:'upstream',type:protocol,listen:'127.0.0.1',port,users:authenticated?[{username,password}]:[],...(protocol==='socks'?{udp:true}:{}),...(tls?{certificate:ca.toString('utf8'),'private-key':keyPEM}:{})}]}));
  t.after(()=>server.close());
  const response=await f.request('/sources','alice','POST',{name,kind:'manual',nodes:[{name,protocol,server:'127.0.0.1',port,username,password,tls,udp:protocol==='socks'}]});assert.equal(response.status,201);const source=await response.json();
  const created=await f.request('/subscriptions','alice','POST',{name,target:'clash-meta',inputs:[{source_id:source.id,required:true,selector:{mode:'all'}}]});assert.equal(created.status,201);const subscription=await created.json();
  const link=await(await f.request('/subscriptions/'+subscription.id+'/link','alice')).json();
  const download=await f.request(new URL(link.url).pathname.replace('/api/v1',''),'unknown');assert.equal(download.status,200);const text=await download.text();
  if(tls){const untrusted=await startMihomo(executable,join(directory,name+'-untrusted'),text);try{await assert.rejects(untrusted.transfer(echoPort,Buffer.from('must reject')));}finally{await untrusted.close();}}
  const client=await startMihomo(executable,join(directory,name+'-client'),text,tls?ca:undefined);
  try{
   const payload=Buffer.alloc(4096,65);assert.deepEqual(await client.transfer(echoPort,payload),payload);
   if(protocol==='socks'){const packet=Buffer.alloc(512,66);assert.deepEqual(await client.transferUDP(udpPort,packet),packet);}
  }catch(error){t.diagnostic(JSON.stringify({name,client:client.diagnostics(),server:server.diagnostics()}));throw error;}finally{await client.close();await server.close();}
  t.diagnostic(name+' passed');
 }
});
