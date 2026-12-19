import {echNodeKeys} from "../../src/crypto/ech.ts";
import {parse as parseYAML,stringify as stringifyYAML} from "yaml";
import {vlessEncryptionOptionsSchema,xhttpExtraSchema} from '@palsproxy/contracts';
import {tcpPortForwarding} from '../fixtures/tcp-port-forwarding.ts';
import {realityTarget} from "../fixtures/reality-target.ts";
import {udpPortForwarding} from "../fixtures/udp-port-forwarding.ts";
import test, {describe} from 'node:test';
import {createSocket} from 'node:dgram';
import assert from 'node:assert/strict';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,writeFile,readFile,chmod,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
import {setTimeout as pause} from 'node:timers/promises';
import {circleFixture} from '../fixtures/circle.ts';
import {digest} from '../../src/services/setup.ts';
import {startMihomo,startSingBox,proxyTestEcho} from './mihomo-client.ts';

describe('managed native protocol matrix',{concurrency:3},()=>{
for(const cipher of ['aes-128-gcm','aes-256-gcm','chacha20-ietf-poly1305','vmess','vless','vmess-plain','vless-plain','vmess-plain-ws','vless-plain-ws','vmess-plain-grpc','vless-plain-grpc','vmess-plain-httpupgrade','vless-plain-httpupgrade','vmess-plain-h2','vless-plain-h2','vless-plain-xhttp','vless-vision','vless-reality','vless-reality-plain','trojan-reality','trojan-ws','vmess-ws','vless-ws','trojan-grpc','vmess-grpc','vless-grpc','trojan-httpupgrade','vmess-httpupgrade','vless-httpupgrade','trojan-xhttp','vmess-xhttp','vless-xhttp','trojan-h2','vmess-h2','vless-h2','http','http-tls','socks','socks-tls','mieru-tcp','mieru-udp','mieru-tcp-pattern','mieru-udp-pattern','mieru-tcp-range','mieru-udp-range','naive','naive-quic','naive-uot','naive-quic-uot','hysteria','hysteria-obfs','hysteria-hop','hysteria2','hysteria2-obfs','hysteria2-hop','tuic','tuic-native','tuic-quic','anytls','2022-blake3-aes-128-gcm','2022-blake3-aes-256-gcm','2022-blake3-chacha20-poly1305'].filter(value=>!process.env.PALSPROXY_NATIVE_CASES||process.env.PALSPROXY_NATIVE_CASES.split(',').includes(value)))
test(cipher+' native subscriptions, supported transports, revocation and pause',{timeout:360000},async(t)=>{
 const singBox=cipher.startsWith('naive')||process.env.PALSPROXY_NATIVE_CLIENT==='sing-box';
 const startClient=singBox?startSingBox:startMihomo;
 const executable=singBox?process.env.PALSPROXY_SING_BOX_BIN:process.env.PALSPROXY_MIHOMO_BIN;
 assert(executable,'Provide PALSPROXY_MIHOMO_BIN for real client verification');
 const f=await circleFixture(t,{runtime:true}),dir=await mkdtemp(join(tmpdir(),'palsproxy-ss-agent-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 for(const name of ['identity','usage','certs'])await mkdir(join(dir,name),{mode:0o700});
 const plain=cipher.includes('-plain')&&!cipher.startsWith('vless-reality'),reality=cipher.includes('-reality'),ws=cipher.endsWith('-ws'),grpc=cipher.endsWith('-grpc'),upgrade=cipher.endsWith('-httpupgrade'),xhttp=cipher.endsWith('-xhttp'),h2=cipher.endsWith('-h2'),protocol=cipher.startsWith('tuic-')?'tuic':plain?(cipher.startsWith('vmess')?'vmess':'vless'):cipher.startsWith('naive')?'naive':cipher.startsWith('mieru-')?'mieru':reality?(cipher.startsWith('trojan')?'trojan':'vless'):cipher.endsWith('-hop')?cipher.slice(0,-4):cipher.endsWith('-obfs')?cipher.slice(0,-5):cipher.endsWith('-tls')?cipher.slice(0,-4):ws?cipher.slice(0,-3):grpc?cipher.slice(0,-5):upgrade?cipher.slice(0,-12):xhttp?cipher.slice(0,-6):h2?cipher.slice(0,-3):cipher==='vless-vision'?'vless':cipher;
 const multiplex=process.env.PALSPROXY_MULTIPLEX_PROTOCOL?{protocol:process.env.PALSPROXY_MULTIPLEX_PROTOCOL,max_connections:1,padding:process.env.PALSPROXY_MULTIPLEX_PADDING==="1"}:undefined;
 const ech=process.env.PALSPROXY_ECH_PUBLIC_NAME?{public_name:process.env.PALSPROXY_ECH_PUBLIC_NAME}:undefined;
 const serverName=ech?'node.example.test':'127.0.0.1';
 const encryption=protocol==='vless'&&process.env.PALSPROXY_VLESS_ENCRYPTION?vlessEncryptionOptionsSchema.parse(JSON.parse(process.env.PALSPROXY_VLESS_ENCRYPTION)):undefined;
 const grpcService=process.env.PALSPROXY_GRPC_SERVICE??'palsproxy.native',clientGRPCService=grpcService.split('|')[0]!;
 const unsupportedGRPC=singBox&&grpc&&clientGRPCService.startsWith('/')&&(clientGRPCService.split('/').length!==3||!clientGRPCService.endsWith('/Tun'));
 const tls=!plain&&(cipher.endsWith('-tls')||['naive','trojan','vmess','vless','anytls','hysteria','hysteria2','tuic'].includes(protocol));let ca:Buffer|undefined;
 if(tls){
  await promisify(execFile)('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext',ech?'subjectAltName=DNS:node.example.test,IP:127.0.0.1':'subjectAltName=IP:127.0.0.1','-keyout',join(dir,'certs/key.pem'),'-out',join(dir,'certs/cert.pem')]);
  await chmod(join(dir,'certs/key.pem'),0o600);ca=await readFile(join(dir,'certs/cert.pem'));
 }
 const target=reality?await realityTarget(t,await readFile(join(dir,'certs/key.pem')),ca!):undefined;
 const binary=join(dir,'agent');
 await promisify(execFile)('go',['build','-o',binary,'./cmd/palsproxy-agent'],{cwd:fileURLToPath(new URL('../../../agent/',import.meta.url)),timeout:60000});
 let echoConnections=0;
 const echo=createServer(socket=>{echoConnections++;socket.pipe(socket);});await new Promise<void>(resolve=>echo.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise<void>(resolve=>echo.close(()=>resolve())));
 const echoPort=(echo.address() as {port:number}).port;
 const udp=createSocket('udp4');udp.on('message',(data,peer)=>udp.send(data,peer.port,peer.address));await new Promise<void>(resolve=>udp.bind(0,'127.0.0.1',resolve));t.after(()=>udp.close());const udpPort=udp.address().port;
 let port:number;
 if(['hysteria','hysteria2','tuic'].includes(protocol)||cipher.startsWith('mieru-udp')){
 const reservation=createSocket('udp4');await new Promise<void>(resolve=>reservation.bind(0,'127.0.0.1',resolve));port=reservation.address().port;await new Promise<void>(resolve=>reservation.close(()=>resolve()));
 }else{
 const reservation=createServer();await new Promise<void>(resolve=>reservation.listen(0,'127.0.0.1',resolve));port=(reservation.address() as {port:number}).port;await new Promise<void>(resolve=>reservation.close(()=>resolve()));
 }
 const machine=await(await f.request('/machines','alice','POST',{name:'SS integration'})).json();
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine.id).run();
 const forwarding=cipher.endsWith('-hop')?await udpPortForwarding(t,port):undefined;
 const downloadForward=xhttp&&process.env.PALSPROXY_XHTTP_DOWNLOAD==='1'?await tcpPortForwarding(t,port):undefined;
 let xhttpExtra=xhttp&&process.env.PALSPROXY_XHTTP_EXTRA?xhttpExtraSchema.parse(JSON.parse(process.env.PALSPROXY_XHTTP_EXTRA)):undefined;
 if(downloadForward){const {noSSEHeader,scMaxBufferedPosts,scStreamUpServerSecs,serverMaxHeaderBytes,downloadSettings,...clientExtra}=xhttpExtra??{};xhttpExtra=xhttpExtraSchema.parse({...xhttpExtra,downloadSettings:{address:'127.0.0.1',port:downloadForward.port,network:'xhttp',security:tls?'tls':'none',...(tls?{tlsSettings:{serverName:'127.0.0.1',alpn:['h2']}}:{}),xhttpSettings:{path:'/palsproxy',host:'xhttp.example.invalid',extra:clientExtra}}});}
 const response=await f.request(`/machines/${machine.id}/nodes`,'alice','POST',{name:'Native SS',settings:{listen:'127.0.0.1',port,server:'127.0.0.1',server_port:port,...(protocol==='mieru'?{protocol,...(cipher.endsWith('-pattern')?{traffic_pattern:'CI4B'}:{}),transport:cipher.startsWith('mieru-udp')?'udp':'tcp',...(cipher.endsWith('-range')?{listen_port_end:port+1,server_port_end:port+1}:{})}:(protocol==='http'||protocol==='socks')?{protocol,tls_enabled:tls,...(tls?{server_name:serverName,certificate_ref:'main'}:{})}:(tls||plain)?{protocol,...(cipher.startsWith('tuic-')?{udp_relay_mode:cipher==='tuic-quic'?'quic':'native',congestion_control:cipher==='tuic-quic'?'bbr':'new_reno',alpn:['palsproxy-test','palsproxy-fallback']} : {}),...(cipher.startsWith('naive-quic')?{quic:true}:{}),...(cipher.endsWith('-uot')?{udp_over_tcp:true}:{}),...(forwarding?{ports:forwarding.ports,hop_interval:5}:{}),...(cipher.endsWith('-obfs')?{obfs_enabled:true}:{}),...(encryption?{encryption}:{}),...(ech?{ech}:{}),...(multiplex?{multiplex}:{}),...(protocol==='vless'?{flow:(cipher==='vless-vision'||cipher==='vless-reality')?'xtls-rprx-vision':''}:{}),...(h2?{network:'h2',h2_path:'/palsproxy',...(process.env.PALSPROXY_H2_HOSTS==='1'?{h2_hosts:['h2.example.invalid','other.example.invalid']}:{h2_host:'h2.example.invalid'})}:{}),...(xhttp?{network:'xhttp',xhttp_path:'/palsproxy',xhttp_host:'xhttp.example.invalid',xhttp_mode:process.env.PALSPROXY_XHTTP_MODE??'packet-up',...(xhttpExtra?{xhttp_extra:xhttpExtra}:{})}:{}),...(upgrade?{network:'httpupgrade',httpupgrade_path:'/palsproxy',httpupgrade_host:'upgrade.example.invalid'}:{}),...(grpc?{network:'grpc',grpc_service_name:grpcService}:{}),...(ws?{network:'ws',ws_path:'/palsproxy?mode=native',ws_host:'ws.example.invalid'}:{}),...(plain?{security:'none'}:reality?{server_name:'reality.example.invalid',security:'reality',reality_target:target,reality_short_id:'0123456789abcdef'}:{server_name:serverName,certificate_ref:'main'})}:{protocol:'shadowsocks',cipher,...(cipher==='2022-blake3-chacha20-poly1305'?{listen_port_end:port+3,server_port_end:port+3}:{})})}},{'If-Match':'"1"'});
 assert.equal(response.status,201,await response.clone().text());const node=await response.json();
 async function share(visibility:string){
  const source=await(await f.request('/sources/'+machine.id,'alice')).json();
  const changed=await f.request('/sources/'+machine.id,'alice','PATCH',{name:source.name,record:source.record,status:'active',sharing:{visibility,groups:[],excluded_member_ids:[]}},{'If-Match':`"${source.revision}"`});assert.equal(changed.status,200);
 }
 await share('circle');
 const token='pm_'+'e'.repeat(64);
 await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machine.id,await digest(token)).run();
 await writeFile(join(dir,'identity/identity.json'),JSON.stringify({panel_origin:f.runtimeURL,machine_token:token}),{mode:0o600});
 const config=join(dir,'managed.json');await writeFile(config,JSON.stringify({reporting:{sync_seconds:30,certificate_poll_seconds:30,usage_flush_seconds:30},machine_id:machine.id,identity_dir:join(dir,'identity'),usage_dir:join(dir,'usage'),certificate_dir:join(dir,'certs'),certificates:tls?{main:{certificate:"cert.pem",private_key:"key.pem",ca:"cert.pem"}}:{}}),{mode:0o600});
 const env:NodeJS.ProcessEnv={...process.env,PALSPROXY_PANEL_ORIGIN:f.runtimeURL!};delete env.PALSPROXY_MACHINE_TOKEN;
 const child=spawn(binary,['managed','--config',config,'--allow-local-http'],{env,stdio:['ignore','pipe','pipe']});
 let agentOutput='';for(const stream of [child.stdout,child.stderr])stream?.on('data',chunk=>{agentOutput=(agentOutput+chunk.toString()).slice(-2000)});
 const exited=new Promise(resolve=>{child.once('exit',resolve);child.once('error',resolve)});
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await exited;}});
 async function applied(revision:number,state='running'){
  const deadline=Date.now()+45000;
  while(Date.now()<deadline){assert.equal(child.exitCode,null,'Agent exited: '+agentOutput.replaceAll(token,'[redacted]'));const row=await f.db.prepare("SELECT json_extract(heartbeat,'$.applied_revision') AS revision,json_extract(heartbeat,'$.core_state') AS state FROM machine_runtime WHERE id=?").bind(machine.id).first<{revision:number;state:string}>();if(row?.revision===revision&&row.state===state)return;await pause(200);}assert.fail('Agent did not apply desired state');
 }
 const idle=['naive','http','socks','hysteria','hysteria2','tuic','mieru','anytls'].includes(protocol)||cipher.startsWith("2022-");
 await applied(2,idle?'stopped':'running');
 const paths:Record<string,string>={},clients:Record<string,Awaited<ReturnType<typeof startMihomo>>>={};
 for(const who of ['alice','bob']){
  const created=await f.request('/subscriptions',who,'POST',{name:'SS native',target:singBox?'sing-box':'clash-meta',inputs:[{source_id:machine.id,required:true,selector:{mode:'all'}}]});if(unsupportedGRPC||(encryption&&singBox)||(xhttp&&(protocol!=='vless'||singBox))||(h2&&((protocol==='trojan'&&!singBox)||(protocol==='vless'&&!singBox)||(plain&&singBox)))){assert.equal(created.status,409);return;}assert.equal(created.status,201);
  const subscription=await created.json(),link=await(await f.request(`/subscriptions/${subscription.id}/link`,who)).json();paths[who]=new URL(link.url).pathname.replace('/api/v1','');
  await applied(who==='alice'?3:4);
  const download=await f.request(paths[who],'unknown');assert.equal(download.status,200);
  const text=proxyTestEcho(await download.text(),singBox);clients[who]=await startClient(executable,join(dir,who),text);t.after(()=>clients[who].close());
  if(tls&&!reality){await assert.rejects(clients[who].transfer(echoPort,Buffer.from('untrusted TLS')));if(['http','socks','hysteria','hysteria2','tuic'].includes(protocol)){await clients[who].close();clients[who]=await startClient(executable,join(dir,who+'-trusted'),text,ca);}else await clients[who].reload(text,ca);}
  if(ech&&who==='alice'&&process.env.PALSPROXY_ECH_VERIFY_REJECTION==='1'){
   const wrong=await echNodeKeys(ech);let wrongText:string;
   if(singBox){const config=JSON.parse(text);const outbound=config.outbounds.find((value:any)=>value.type===protocol);outbound.tls.ech.config=['-----BEGIN ECH CONFIGS-----',...wrong.ech_config_list.match(/.{1,64}/g)!,'-----END ECH CONFIGS-----'];wrongText=JSON.stringify(config)}else{const config=parseYAML(text);config.proxies[0]['ech-opts'].config=wrong.ech_config_list;wrongText=stringifyYAML(config)}
   const invalid=await startClient(executable,join(dir,'wrong-ech'),wrongText,ca);try{const before=echoConnections;await assert.rejects(invalid.transfer(echoPort,Buffer.from('wrong ECH must fail')));assert.equal(echoConnections,before,'wrong ECH reached the application target')}finally{await invalid.close()}
   t.diagnostic('wrong ECH config rejected without application forwarding');
  }
  const payload=Buffer.alloc(who==='alice'?4096:8192,who==='alice'?65:66);try {assert.deepEqual(await clients[who].transfer(echoPort,payload,undefined,reality?10000:4000),payload);}catch(error){console.error({protocol,tls,who,diagnostics:clients[who].diagnostics()});throw error;}
  if(forwarding&&who==='alice'){let established=false;const connections=echoConnections;assert.deepEqual(await clients[who].transfer(echoPort,Buffer.from('persistent hopping stream'),()=>{if(!established){established=true;forwarding.reset();return false;}return forwarding.observed()>=2;}),Buffer.from('persistent hopping stream'));assert.equal(echoConnections,connections+1);assert.deepEqual(forwarding.failures,[]);}
  const packet=payload.subarray(0,512);if(protocol!=='http'&&(protocol!=='naive'||cipher.endsWith('-uot')))try{assert.deepEqual(await clients[who].transferUDP(udpPort,packet),packet);}catch(error){console.error({phase:'initial-udp',protocol,transport:cipher,who,diagnostics:clients[who].diagnostics(),agent:{udpMention:/udp/i.test(agentOutput),authentication:/invalid user|invalid account|authentication failed/i.test(agentOutput),timeout:/timeout|deadline/i.test(agentOutput)}});throw error;}
 }
 if(xhttpExtra)t.diagnostic('advanced XHTTP initial member TCP/UDP transfers completed');
 if(downloadForward)assert(downloadForward.observed()>0,'independent download address must receive actual connections');
 await share('private');assert.equal((await f.request(paths.bob,'unknown')).status,409);await applied(6);
 // Read the same authorized endpoint as the panel after the outgoing epoch is flushed.
 const usageDeadline=Date.now()+45000;let accounted=false;
 while(Date.now()<usageDeadline){
  const response=await f.request('/machines/'+machine.id+'/usage?node_id='+node.node_id,'alice');assert.equal(response.status,200);
  const usage=await response.json();
  const alice=usage.items.find((row:any)=>row.member_id===f.ids.alice),bob=usage.items.find((row:any)=>row.member_id===f.ids.bob);
  if(alice&&bob&&BigInt(alice.upload_bytes)>=4096n&&BigInt(alice.download_bytes)>=4096n&&BigInt(bob.upload_bytes)>=8192n&&BigInt(bob.download_bytes)>=8192n){
   assert.equal(alice.node_id,node.node_id);assert.equal(bob.node_id,node.node_id);
   for(const row of usage.items){assert.equal(row.node_id,node.node_id);if(row.member_id!==f.ids.alice&&row.member_id!==f.ids.bob){assert.equal(row.upload_bytes,'0');assert.equal(row.download_bytes,'0');}}
   accounted=true;break;
  }
  await pause(200);
 }
 assert.equal(accounted,true,'both members must appear in the panel usage API with their transferred bytes');
 if(xhttpExtra)t.diagnostic('advanced XHTTP revoked revision applied and usage accounted');

 await assert.rejects(clients.bob.transfer(echoPort,Buffer.from('revoked')));
 if(protocol!=='http'&&(protocol!=='naive'||cipher.endsWith('-uot')))await assert.rejects(clients.bob.transferUDP(udpPort,Buffer.from('revoked UDP')));
 const retained=Buffer.from('owner remains available'),beforeRetained=echoConnections;
 if(xhttpExtra)t.diagnostic('advanced XHTTP checking retained member after reload');
 try{assert.deepEqual(await clients.alice.transfer(echoPort,retained),retained);}catch(error){
  if(xhttpExtra)console.error({phase:'retained-after-reload',protocol,diagnostics:clients.alice.diagnostics()});
  if(encryption?.rtt!=='0rtt')throw error;
  // This is a deliberate server restart with unchanged encryption keys and a
  // cached client ticket, not a generic retry policy. A rejected resume must
  // forward no application bytes; the next connection must handshake afresh.
  assert.equal(echoConnections,beforeRetained,'rejected 0-RTT resume reached the target');
  assert.deepEqual(await clients.alice.transfer(echoPort,retained),retained);
  assert.equal(echoConnections,beforeRetained+1);
  t.diagnostic('0-RTT ticket expired across server reload: rejected resume forwarded no payload; next handshake succeeded');
 }
 if(protocol!=='http'&&(protocol!=='naive'||cipher.endsWith('-uot')))assert.deepEqual(await clients.alice.transferUDP(udpPort,retained),retained);
 await share('circle');await applied(7);await assert.rejects(clients.bob.transfer(echoPort,Buffer.from('stale credential')));
 const refreshed=await f.request(paths.bob,'unknown');assert.equal(refreshed.status,200);await clients.bob.reload(proxyTestEcho(await refreshed.text(),singBox),ca);assert.deepEqual(await clients.bob.transfer(echoPort,retained),retained);
 if(protocol!=='http'&&(protocol!=='naive'||cipher.endsWith('-uot')))assert.deepEqual(await clients.bob.transferUDP(udpPort,retained),retained);
 const snapshot=await(await f.request(`/machines/${machine.id}/nodes`,'alice')).json();const current=snapshot.items.find((v:any)=>v.node_id===node.node_id);
 const stopped=await f.request(`/machines/${machine.id}/nodes/${node.node_id}/state`,'alice','PUT',{paused:true,node_revision:current.revision},{'If-Match':`"${snapshot.machine_revision}"`});assert.equal(stopped.status,200);await applied(snapshot.desired_revision+1,'stopped');
 await assert.rejects(clients.alice.transfer(echoPort,Buffer.from('paused')));
 if(protocol!=='http'&&(protocol!=='naive'||cipher.endsWith('-uot')))await assert.rejects(clients.alice.transferUDP(udpPort,Buffer.from('paused UDP')));
 if(protocol==='naive'){
  const pausedSnapshot=await(await f.request(`/machines/${machine.id}/nodes`,'alice')).json();const pausedNode=pausedSnapshot.items.find((v:any)=>v.node_id===node.node_id);
  const resumed=await f.request(`/machines/${machine.id}/nodes/${node.node_id}/state`,'alice','PUT',{paused:false,node_revision:pausedNode.revision},{'If-Match':`"${pausedSnapshot.machine_revision}"`});assert.equal(resumed.status,200);await applied(pausedSnapshot.desired_revision+1);
  // Keep each real sing-box/Cronet process and its transport pools intact.
  for(const who of ['alice','bob']){assert.deepEqual(await clients[who].transfer(echoPort,retained),retained);if(cipher.endsWith('-uot'))assert.deepEqual(await clients[who].transferUDP(udpPort,retained),retained);}
  t.diagnostic('same native client processes recovered after explicit node pause/resume without config reload');
 }
});

});
