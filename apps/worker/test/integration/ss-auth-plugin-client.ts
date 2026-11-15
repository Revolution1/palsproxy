import test,{describe} from "node:test";
import assert from "node:assert/strict";
import {createServer,connect} from "node:net";
import {createSocket} from "node:dgram";
import {spawn,execFile} from "node:child_process";
import {once} from "node:events";
import {promisify} from "node:util";
import {mkdtemp,mkdir,readFile,writeFile,rm,chmod} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {setTimeout as pause} from "node:timers/promises";
import {stringify} from "yaml";
import {sourceShadowsocksCipherSchema,shadowsocksKeySize,type ShadowsocksPlugin} from "@palsproxy/contracts";
import {circleFixture} from "../fixtures/circle.ts";
import {realityTarget} from "../fixtures/reality-target.ts";
import {udpPortForwarding} from "../fixtures/udp-port-forwarding.ts";
import {startMihomo,startSingBox} from "./mihomo-client.ts";

const variants=["shadowtls2","shadowtls3","restls"];
describe("Authenticated SS plugin native matrix",{concurrency:2},()=>{
for(const variant of variants.filter(v=>!process.env.PALSPROXY_SS_PLUGIN_CASES||process.env.PALSPROXY_SS_PLUGIN_CASES.split(",").includes(v)))for(const cipher of sourceShadowsocksCipherSchema.options.filter(v=>!process.env.PALSPROXY_SS_PLUGIN_CIPHERS||process.env.PALSPROXY_SS_PLUGIN_CIPHERS.split(",").includes(v)))test(variant+" / "+cipher,{timeout:150000},async(t)=>{
 const mihomo=process.env.PALSPROXY_MIHOMO_BIN,singbox=process.env.PALSPROXY_SING_BOX_BIN,restls=process.env.PALSPROXY_RESTLS_SERVER_BIN;assert(mihomo&&singbox&&restls,"Provide verified native test executables");
 const f=await circleFixture(t,{runtime:true}),dir=await mkdtemp(join(tmpdir(),"palsproxy-ss-plugin-"));t.after(()=>rm(dir,{recursive:true,force:true}));
 const echo=createServer(socket=>socket.pipe(socket));await new Promise<void>(r=>echo.listen(0,"127.0.0.1",r));t.after(()=>new Promise<void>(r=>echo.close(()=>r())));const echoPort=(echo.address() as {port:number}).port;
 const udp=createSocket("udp4");udp.on("message",(data,peer)=>udp.send(data,peer.port,peer.address));await new Promise<void>(r=>udp.bind(0,"127.0.0.1",r));t.after(()=>udp.close());const udpPort=udp.address().port;
 const reserve=createServer();await new Promise<void>(r=>reserve.listen(0,"127.0.0.1",r));const backendPort=(reserve.address() as {port:number}).port;await new Promise<void>(r=>reserve.close(()=>r()));
 const password=shadowsocksKeySize(cipher)?randomBytes(shadowsocksKeySize(cipher)).toString("base64"):"synthetic-only-ss-plugin-password";
 const server=await startMihomo(mihomo,join(dir,"upstream"),stringify({proxies:[{name:"direct",type:"direct"}],rules:["MATCH,DIRECT"],listeners:[{name:"ss-in",type:"shadowsocks",listen:"127.0.0.1",port:backendPort,cipher,password,udp:true}]}));t.after(()=>server.close());
 const forwarding=await udpPortForwarding(t,backendPort,1),port=Number(forwarding.ports),tls=true;
 const pluginSecret="synthetic-plugin-auth-only";
 const plugin:ShadowsocksPlugin=variant==="restls"?{type:"restls",host:"127.0.0.1",version_hint:"tls13",restls_script:"123",client_fingerprint:"chrome"}:{type:"shadow-tls",host:"127.0.0.1",version:variant==="shadowtls2"?2:3,client_fingerprint:"chrome"};
 const certificate=join(dir,"cert.pem"),key=join(dir,"key.pem");
 await promisify(execFile)("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.1","-keyout",key,"-out",certificate]);await chmod(key,0o600);const ca=await readFile(certificate);
 const mask=await realityTarget(t,await readFile(key),ca),maskPort=Number(mask.split(":").at(-1));
 let args:string[],executable:string;
 if(plugin.type==="shadow-tls"){
   const path=join(dir,"shadowtls-server.json");await writeFile(path,JSON.stringify({log:{level:"error"},inbounds:[{type:"shadowtls",tag:"shadow-in",listen:"127.0.0.1",listen_port:port,version:plugin.version,...(plugin.version===2?{password:pluginSecret}:{users:[{name:"test",password:pluginSecret}]}),handshake:{server:"127.0.0.1",server_port:maskPort}}],outbounds:[{type:"direct",tag:"backend"}],route:{rules:[{inbound:["shadow-in"],action:"route",outbound:"backend",override_address:"127.0.0.1",override_port:backendPort}]}}),{mode:0o600});executable=singbox;args=["run","-c",path];
 }else{executable=restls;args=["-s","127.0.0.1","-l","127.0.0.1:"+port,"-f","127.0.0.1:"+backendPort,"-p",pluginSecret,"--script","123","--log-level","error"];}
 const child=spawn(executable,args,{env:{...process.env,PALSPROXY_TEST_HANDSHAKE_PORT:String(maskPort)},stdio:["ignore","pipe","pipe"]});let diagnostics="";for(const stream of [child.stdout,child.stderr])stream.on("data",data=>{diagnostics=(diagnostics+data).slice(-4000);});
 t.after(async()=>{if(child.exitCode!==null||child.signalCode!==null)return;const stopped=once(child,"exit");child.kill("SIGTERM");await Promise.race([stopped,pause(1000).then(()=>{if(child.exitCode===null)child.kill("SIGKILL");})]);});
 const deadline=Date.now()+10000;let ready=false;while(Date.now()<deadline&&!ready){if(child.exitCode!==null)throw Error("plugin server exited "+child.exitCode);ready=await new Promise<boolean>(r=>{const socket=connect(port,"127.0.0.1");socket.once("connect",()=>{socket.destroy();r(true);});socket.once("error",()=>r(false));});if(!ready)await pause(30);}assert(ready,"plugin server did not listen");
 const node={name:variant,protocol:"ss",server:"127.0.0.1",port,cipher,password,plugin,plugin_password:pluginSecret,udp:true};const sourceResponse=await f.request("/sources","alice","POST",{name:variant,kind:"manual",nodes:[node]});assert.equal(sourceResponse.status,201);const source=await sourceResponse.json();
 const clients=[];
 for(const target of ["clash-meta"] as const){
  const subResponse=await f.request("/subscriptions","alice","POST",{name:variant+target,target,inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]});assert.equal(subResponse.status,201);const sub=await subResponse.json(),link=await(await f.request(`/subscriptions/${sub.id}/link`,"alice")).json(),path=new URL(link.url).pathname.replace("/api/v1","");
  const download=async()=>{const r=await f.request(path,"unknown");assert.equal(r.status,200);return r.text();};
  const client=await(target==="clash-meta"?startMihomo:startSingBox)(target==="clash-meta"?mihomo:singbox,join(dir,target),await download());t.after(()=>client.close());
  if(tls){await assert.rejects(client.transfer(echoPort,Buffer.from("untrusted certificate")));await client.reload(await download(),ca);}
  const payload=randomBytes(8192);try{assert.deepEqual(await client.transfer(echoPort,payload),payload);assert.deepEqual(await client.transferUDP(udpPort,payload.subarray(0,512)),payload.subarray(0,512));}catch(error){if(variant==="restls")await writeFile("/tmp/palsproxy-restls-server-diagnostic.log",diagnostics.replaceAll(pluginSecret,"REDACTED").replaceAll(password,"REDACTED"));t.diagnostic(JSON.stringify({variant,cipher,target,pluginServerTLS:/TLS|tls/i.test(diagnostics),client:client.diagnostics()}));throw error;}
  if(variant==="restls"&&cipher==="aes-128-gcm"){
    const decoyCert=join(dir,"decoy.pem"),decoyKey=join(dir,"decoy-key.pem");
    await promisify(execFile)("openssl",["req","-x509","-newkey","ec","-pkeyopt","ec_paramgen_curve:P-256","-nodes","-days","1","-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.1","-keyout",decoyKey,"-out",decoyCert]);
    await client.reload(await download(),await readFile(decoyCert));await assert.rejects(client.transfer(echoPort,Buffer.from("wrong test pin")));
    await client.reload(await download(),ca);const confirmed=Buffer.from("correct test pin");assert.deepEqual(await client.transfer(echoPort,confirmed),confirmed);
  }
  clients.push({client,download});
 }
 assert.equal((await f.request(`/sources/${source.id}/nodes`,"alice","PUT",{nodes:[{...node,plugin_password:"wrong-plugin-secret"}]},{"If-Match":'"1"'})).status,200);
 for(const {client,download}of clients){await client.reload(await download(),ca);await assert.rejects(client.transfer(echoPort,Buffer.from("wrong plugin password")));const data=Buffer.from("SS UDP does not use plugin password");assert.deepEqual(await client.transferUDP(udpPort,data),data);}
 assert.equal((await f.request(`/sources/${source.id}/nodes`,"alice","PUT",{nodes:[node]},{"If-Match":'"2"'})).status,200);
 const wrong=shadowsocksKeySize(cipher)?randomBytes(shadowsocksKeySize(cipher)).toString("base64"):"wrong-synthetic-password";
 assert.equal((await f.request(`/sources/${source.id}/nodes`,"alice","PUT",{nodes:[{...node,password:wrong}]},{"If-Match":'"3"'})).status,200);
 for(const {client,download}of clients){await client.reload(await download(),ca);await assert.rejects(client.transfer(echoPort,Buffer.from("wrong credential")));await assert.rejects(client.transferUDP(udpPort,Buffer.from("wrong credential")));}
 assert.equal((await f.request(`/sources/${source.id}/nodes`,"alice","PUT",{nodes:[node]},{"If-Match":'"4"'})).status,200);
 for(const {client,download}of clients){await client.reload(await download(),ca);const payload=Buffer.from("restored plugin credential");assert.deepEqual(await client.transfer(echoPort,payload),payload);assert.deepEqual(await client.transferUDP(udpPort,payload),payload);}
 assert.deepEqual(forwarding.failures,[]);
});
});
