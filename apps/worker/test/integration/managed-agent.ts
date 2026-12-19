import { controlFaultGateway } from "../fixtures/control-fault-gateway.ts";
import { startMihomo, proxyTestEcho } from "./mihomo-client.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { mkdtemp, mkdir, writeFile, readFile, rm, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { connect } from "node:tls";
import { createHash, X509Certificate } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { circleFixture } from "../fixtures/circle.ts";
import { MachineRepository } from "../../src/repositories/machines.ts";
import { parseSubscription } from "@palsproxy/subscriptions/import";
import { digest } from "../../src/services/setup.ts";
import type { Principal } from "../../src/services/principal.ts";

async function until(check:()=>Promise<boolean>, timeout=45000){
 const end=Date.now()+timeout;
 while(Date.now()<end){if(await check())return;await pause(200);}
 assert.fail("local integration condition timed out");
}

test("managed CLI applies dynamic group revocation, rotates rejoined credentials, reports traffic and stops on revocation",{timeout:520000},async(t)=>{
 const f=await circleFixture(t,{runtime:true,backgroundRuntime:true,databaseBudget:"{}"});
 const gateway=await controlFaultGateway(t,f.runtimeURL!);
 const dir=await mkdtemp(join(tmpdir(),'palsproxy-managed-'));await chmod(dir,0o700);
 t.after(()=>rm(dir,{recursive:true,force:true}));
 for(const name of ['identity','usage','certs'])await mkdir(join(dir,name),{mode:0o700});
 const exec=promisify(execFile),binary=join(dir,'agent');
 await exec('go',['build','-o',binary,'./cmd/palsproxy-agent'],{cwd:fileURLToPath(new URL('../../../agent/',import.meta.url)),timeout:60000});
 await exec('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',join(dir,'certs/key.pem'),'-out',join(dir,'certs/cert.pem')]);
 await chmod(join(dir,'certs/key.pem'),0o600);
 const ca=await readFile(join(dir,'certs/cert.pem'));
 const echo=createServer(socket=>socket.pipe(socket));
 await new Promise<void>(resolve=>echo.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise<void>(resolve=>echo.close(()=>resolve())));
 const echoPort=(echo.address() as {port:number}).port;
 const reservation=createServer();await new Promise<void>(resolve=>reservation.listen(0,'127.0.0.1',resolve));
 const port=(reservation.address() as {port:number}).port;
 await new Promise<void>(resolve=>reservation.close(()=>resolve()));
 const machine=crypto.randomUUID(),token='pm_'+'d'.repeat(64);
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machine,{name:'managed integration'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine).run();
 const created=await f.request('/machines/'+machine+'/nodes','alice','POST',{name:'local Trojan',settings:{protocol:'trojan',listen:'127.0.0.1',port,server:'localhost',server_port:port,server_name:'localhost',certificate_ref:'main'}},{'If-Match':'"1"'});
 assert.equal(created.status,201);const node=await created.json() as {node_id:string};
 const groupResponse=await f.request('/groups','alice','POST',{name:'Managed node friends'});
 assert.equal(groupResponse.status,201);
 const group=await groupResponse.json() as {id:string;revision:number};
 let groupRevision=group.revision;
 const sharing={visibility:'groups',groups:[{ id: group.id }],excluded_member_ids:[]};
 async function share(value:{visibility:string;groups:{id:string}[];excluded_member_ids:string[]}){
  const current=await(await f.request('/sources/'+machine,'alice')).json() as {name:string;record:unknown;revision:number};
  const response=await f.request('/sources/'+machine,'alice','PATCH',{name:current.name,record:current.record,status:'active',sharing:value},{'If-Match':'"'+current.revision+'"'});
  assert.equal(response.status,200);
 }
 await share(sharing);
 assert.equal((await f.request('/sources/'+machine,'bob')).status,404);
 async function members(memberIds:string[]){
  const response=await f.request('/groups/'+group.id+'/members','alice','PUT',{member_ids:memberIds},{'If-Match':'"'+groupRevision+'"'});
  assert.equal(response.status,200);
  groupRevision++;
 }
 // Future group members gain the existing share without another owner approval.
 await members([f.ids.bob]);
 assert.equal((await f.request('/sources/'+machine,'bob')).status,200);
 await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machine,await digest(token)).run();
 const applied=async(revision:number,state="running")=>{
  const row=await f.db.prepare("SELECT json_extract(heartbeat,'$.applied_revision') AS revision,json_extract(heartbeat,'$.core_state') AS state FROM machine_runtime WHERE id=? AND desired_revision=json_extract(heartbeat,'$.applied_revision')").bind(machine).first<{revision:number;state:string}>();
  return !!row && row.revision>=revision && row.state===state;
 };
 const paths:Record<string,string>={};
 async function download(who:string){
  const response=await f.request(paths[who],'unknown');assert.equal(response.status,200);
  const parsed=parseSubscription(await response.text());assert.equal(parsed.nodes.length,1);
  const connection=parsed.nodes[0];assert.equal(connection.server,'localhost');assert.equal(connection.port,port);assert.equal(connection.protocol,'trojan');
  return connection.password;
 }
 await writeFile(join(dir,'identity/identity.json'),JSON.stringify({panel_origin:gateway.origin,machine_token:token}),{mode:0o600});
 const config=join(dir,'managed.json');
 await writeFile(config,JSON.stringify({reporting:{sync_seconds:30,certificate_poll_seconds:30,usage_flush_seconds:30},machine_id:machine,identity_dir:join(dir,'identity'),usage_dir:join(dir,'usage'),certificate_dir:join(dir,'certs'),certificates:{main:{certificate:'cert.pem',private_key:'key.pem',ca:'cert.pem'}}}),{mode:0o600});
 const env:NodeJS.ProcessEnv={...process.env,PALSPROXY_PANEL_ORIGIN:gateway.origin};delete env.PALSPROXY_MACHINE_TOKEN;
 let child=spawn(binary,['managed','--config',config,'--allow-local-http'],{env,stdio:'ignore'});
 let exited=new Promise<number|null>((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)});
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');await exited;});
 await until(async()=>{
  assert.equal(child.exitCode,null,'Agent exited before listening');
  return new Promise<boolean>(resolve=>{const socket=connect({host:'127.0.0.1',port,servername:'localhost',ca});socket.setTimeout(500);socket.once('secureConnect',()=>{socket.destroy();resolve(true)});socket.once('error',()=>resolve(false));socket.once('timeout',()=>{socket.destroy();resolve(false)});});
 },10000);
 async function transfer(password:string,payload:Buffer){
  return new Promise<Buffer>((resolve,reject)=>{
   const socket=connect({host:'127.0.0.1',port,servername:'localhost',ca});let received=Buffer.alloc(0);
   socket.setTimeout(2000,()=>socket.destroy(new Error('proxy timeout')));
   socket.once('error',reject);socket.once('end',()=>{if(received.length<payload.length)reject(new Error('proxy rejected'))});
   socket.once('secureConnect',()=>{socket.write(Buffer.concat([Buffer.from(createHash('sha224').update(password).digest('hex')+'\r\n'),Buffer.from([1,1,127,0,0,1,echoPort>>8,echoPort&255,13,10]),payload]));});
   socket.on('data',data=>{received=Buffer.concat([received,typeof data==="string"?Buffer.from(data):data]);if(received.length>=payload.length){socket.destroy();resolve(received)}});
  });
 }
 await until(()=>applied(2),10000);
 const detail=await (await f.request('/machines/'+machine,'alice')).json();
 assert.ok(detail.heartbeat.logs.some((log:{code:string})=>log.code==='managed_started'));
 assert.ok(detail.heartbeat.logs.some((log:{code:string;revision:number})=>log.code==='listeners_started'&&log.revision===2));
 const firstExchange=gateway.faults.exchangeRequests,firstConfiguration=gateway.faults.configurationRequests,firstTelemetry=gateway.faults.telemetryRequests;
 await until(async()=>gateway.faults.exchangeRequests>firstExchange,45000);
 assert.equal(gateway.faults.configurationRequests,firstConfiguration,'steady exchange still polls configuration');
 assert.equal(gateway.faults.telemetryRequests,firstTelemetry,'unchanged state still posts a second report');
 const expectedFingerprint=createHash('sha256').update(new X509Certificate(ca).raw).digest('hex');
 await until(async()=>{
  const row=await f.db.prepare('SELECT payload FROM machine_presence_runtime WHERE machine_id=?').bind(machine).first<{payload:string}>();
  if(!row)return false;
  const observation=JSON.parse(row.payload).nodes.find((n:{node_id:string})=>n.node_id===node.node_id)?.certificate;
  if(!observation)return false;
  assert.equal(observation.fingerprint_sha256,expectedFingerprint);assert.equal(observation.server_name,'localhost');assert.equal(observation.trust_store,'local');assert.equal(observation.reload_state,'loaded');
  assert.deepEqual(Object.keys(observation).sort(),['fingerprint_sha256','not_after','not_before','reload_state','server_name','trust_store']);
  return true;
 },10000);
 await new Promise<void>((resolve,reject)=>{const socket=connect({host:'127.0.0.1',port,servername:'localhost',ca});socket.setTimeout(2000,()=>socket.destroy(new Error('TLS observation timeout')));socket.once('error',reject);socket.once('secureConnect',()=>{try{assert.equal(createHash('sha256').update(socket.getPeerCertificate().raw).digest('hex'),expectedFingerprint);resolve();}catch(error){reject(error);}finally{socket.destroy();}});});
 const subscriptionIds:Record<string,string>={};
 for(const who of ['alice','bob']){
  const response=await f.request('/subscriptions',who,'POST',{name:'Live managed',inputs:[{source_id:machine,required:true,selector:{mode:'all'}}]});
  assert.equal(response.status,201);const subscription=await response.json() as {id:string};
  const link=await(await f.request('/subscriptions/'+subscription.id+'/link',who)).json() as {url:string};
  paths[who]=new URL(link.url).pathname.replace('/api/v1','');
  subscriptionIds[who]=subscription.id;
  const desired=await f.db.prepare("SELECT desired_revision FROM machines WHERE id=?").bind(machine).first<number>("desired_revision");
  assert.ok(desired);
  await until(()=>applied(desired),45000);
 }
 const alicePassword=await download('alice'),bobPassword=await download('bob');assert.notEqual(alicePassword,bobPassword);
 for(const [password,size] of [[alicePassword,4096],[bobPassword,8192]] as const){const payload=Buffer.alloc(size,65);assert.deepEqual(await transfer(password,payload),payload);}
 await assert.rejects(transfer('invalid-password',Buffer.from('denied')));
 assert.equal(gateway.faults.diagnosticRequests,0);
 const now=Math.floor(Date.now()/1000);
 const query={from:now-3600,until:now+1,filter:'connections'};
 const logsPath='/machines/'+machine+'/diagnostics';
 assert.equal(gateway.faults.upgrades,1);
 assert.equal(gateway.faults.hintRequests,1);
 const start=performance.now();
 const connectionLogs=await f.request(logsPath,'alice','POST',{...query,wait_for_agent:false});
 assert.equal(connectionLogs.status,200,connectionLogs.status===200?'':await connectionLogs.text());
 t.diagnostic('First socket query '+Math.round(performance.now()-start)+'ms');

 const events=(await connectionLogs.json()).items as {id:number;code:string;node_id:string;count:number}[];
 const mihomo=process.env.PALSPROXY_MIHOMO_BIN;
 const client=mihomo?await startMihomo(mihomo,join(dir,'mihomo'),proxyTestEcho(await(await f.request(paths.bob,'unknown')).text())):null;
 if(client){
  t.after(()=>client.close());
  await assert.rejects(client.transfer(echoPort,Buffer.from('untrusted certificate')));
  await client.reload(proxyTestEcho(await(await f.request(paths.bob,'unknown')).text()),ca);
  const payload=Buffer.alloc(16384,66);assert.deepEqual(await client.transfer(echoPort,payload),payload);
  t.diagnostic('Native Mihomo imported the subscription and forwarded traffic with explicit test CA trust.');
 }
 await until(async()=>{
  // Rows are keyed by batch; join to constrain the accounting to this node.
  const totals=await f.db.prepare('SELECT d.member_id,CAST(SUM(CAST(d.upload_bytes AS INTEGER)) AS TEXT) AS upload,CAST(SUM(CAST(d.download_bytes AS INTEGER)) AS TEXT) AS download FROM node_usage_delta_observations d JOIN node_usage_batches b ON b.machine_id=d.machine_id AND b.batch_id=d.batch_id WHERE b.node_id=? GROUP BY d.member_id').bind(node.node_id).all<{member_id:string;upload:string;download:string}>();
  return totals.results.length===2&&totals.results.every(row=>BigInt(row.upload)>=BigInt(row.member_id===f.ids.alice?4096:(client?24576:8192))&&BigInt(row.download)>=BigInt(row.member_id===f.ids.alice?4096:8192));
 });
 for (const who of ["alice","bob"]) {
    const detail=await(await f.request("/subscriptions/"+subscriptionIds[who],who)).json();
    const expected=who==="alice"?4096n:8192n;
    assert.equal(detail.managed_usage.length,1);
    assert.ok(BigInt(detail.managed_usage[0].up)>=expected && BigInt(detail.managed_usage[0].down)>=expected);
 }
 assert.ok(events.some(e=>e.node_id===node.node_id&&e.code==='handshake_failed'));
 assert.ok(events.some(e=>e.node_id===node.node_id&&e.code==='outbound_connected'));
 const raw=JSON.stringify(events);
 for(const value of [alicePassword,bobPassword,'127.0.0.1','localhost',f.ids.alice,f.ids.bob,token]) assert.ok(!raw.includes(value));
 assert.equal(gateway.faults.diagnosticRequests,1);
 t.diagnostic('Real managed Agent responded to an explicit owner query with structured handshake and outbound events.');
 gateway.disconnect();
 const reconnect=await f.request(logsPath,'alice','POST',{...query,wait_for_agent:true});
 assert.equal(reconnect.status,200);
 assert.ok(gateway.faults.upgrades>=2);
 // Public group edits only; the running Agent performs normal synchronization.
 await members([]);
 assert.equal((await f.request('/sources/'+machine,'bob')).status,404);
 assert.equal((await f.request(paths.bob,'unknown')).status,409);
 // The withdrawal is persisted immediately; reconciliation removes the member seed.
 await until(()=>applied(6),45000);
 await assert.rejects(transfer(bobPassword,Buffer.from('removed member')));
 if(client)await assert.rejects(client.transfer(echoPort,Buffer.from('revoked native client')));
 const retainedPayload=Buffer.from('retained member still works');
 assert.deepEqual(await transfer(alicePassword,retainedPayload),retainedPayload);
 await members([f.ids.bob]);
 await until(()=>applied(7),45000);
 const newBobPassword=await download('bob');
 assert.notEqual(newBobPassword,bobPassword);
 assert.equal(await download('alice'),alicePassword);
 await assert.rejects(transfer(bobPassword,Buffer.from('old password after rejoin')));
 const rejoinedPayload=Buffer.from('new password works');
 assert.deepEqual(await transfer(newBobPassword,rejoinedPayload),rejoinedPayload);
 if(client){await assert.rejects(client.transfer(echoPort,Buffer.from('stale native credential')));await client.reload(proxyTestEcho(await(await f.request(paths.bob,'unknown')).text()),ca);assert.deepEqual(await client.transfer(echoPort,rejoinedPayload),rejoinedPayload);t.diagnostic('Native Mihomo reloaded refreshed credentials after revocation and rejoin.');}
 async function setPaused(paused:boolean) {
  const current=await(await f.request('/machines/'+machine+'/nodes','alice')).json();
  const item=current.items.find((n:{node_id:string})=>n.node_id===node.node_id);
  const changed=await f.request('/machines/'+machine+'/nodes/'+node.node_id+'/state','alice','PUT',{paused,node_revision:item.revision},{'If-Match':'"'+current.machine_revision+'"'});
  assert.equal(changed.status,200);
  return current.desired_revision+1;
 }
 const stopRevision=await setPaused(true);
 assert.equal((await f.request(paths.alice,'unknown')).status,409);
 await until(()=>applied(stopRevision,"stopped"),45000);
 await assert.rejects(transfer(alicePassword,Buffer.from('paused node')));
 await assert.rejects(transfer(newBobPassword,Buffer.from('paused member')));
 const resumeRevision=await setPaused(false);
 await until(()=>applied(resumeRevision),45000);
 assert.equal(await download('alice'),alicePassword);
 const resumedPayload=Buffer.from('resumed node works');
 assert.deepEqual(await transfer(alicePassword,resumedPayload),resumedPayload);
 assert.deepEqual(await transfer(newBobPassword,resumedPayload),resumedPayload);
 // Lose a committed usage ACK, then restart with the same durable queue.
 const bootBefore=await f.db.prepare("SELECT json_extract(heartbeat,'$.boot_id') AS boot FROM machine_runtime WHERE id=?").bind(machine).first<{boot:string}>();
 gateway.faults.loseNextUsageAck=true;
 const offlinePayload=Buffer.alloc(32768,71);
 assert.deepEqual(await transfer(alicePassword,offlinePayload),offlinePayload);
 await until(async()=>gateway.faults.lostBatch!==null,45000);
 const lost=gateway.faults.lostBatch!;
 const batchRows=async()=> (await f.db.prepare('SELECT member_id,upload_bytes,download_bytes FROM node_usage_delta_observations WHERE machine_id=? AND batch_id=? ORDER BY member_id').bind(machine,lost.id).all()).results;
 const committed=await batchRows();assert(committed.length>0);
 await until(async()=>gateway.faults.configurationFailures>0,45000);
 // A temporary 503 keeps an already authorized listener alive. The panel
 // can only show the last accepted heartbeat while the connection is down.
 assert.deepEqual(await transfer(alicePassword,resumedPayload),resumedPayload);
 const offline=await (await f.request('/machines/'+machine,'alice')).json();
 assert.equal(offline.heartbeat.boot_id,bootBefore?.boot);
 assert.ok(offline.heartbeat.logs.some((log:{code:string;revision:number})=>log.code==='listeners_started'&&log.revision===resumeRevision));
 child.kill('SIGKILL');await exited;
 await share({visibility:'private',groups:[],excluded_member_ids:[]});
 // An offline startup must not revive a cached configuration or open listeners.
 child=spawn(binary,['managed','--config',config,'--allow-local-http'],{env,stdio:'ignore'});
 exited=new Promise<number|null>((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)});
 assert.equal(await exited,1);
 await assert.rejects(transfer(alicePassword,Buffer.from('offline restart')));
 gateway.faults.offline=false;
 child=spawn(binary,['managed','--config',config,'--allow-local-http'],{env,stdio:'ignore'});
 exited=new Promise<number|null>((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)});
 await until(()=>applied(resumeRevision+1),15000);
 await until(async()=>gateway.faults.replayed,15000);
 assert.equal(gateway.faults.replayBodyMatches,true);
 assert.deepEqual(await batchRows(),committed,'replaying a committed batch cannot add usage');
 const bootAfter=await f.db.prepare("SELECT json_extract(heartbeat,'$.boot_id') AS boot FROM machine_runtime WHERE id=?").bind(machine).first<{boot:string}>();
 assert.notEqual(bootAfter?.boot,bootBefore?.boot);
 const history=await f.request(logsPath,'alice','POST',query);
 assert.equal(history.status,200);
 const historical=(await history.json()).items as {id:number;code:string}[];
 assert.ok(historical.some(row=>row.code==='handshake_failed'&&events.some(e=>e.id===row.id)));
 await assert.rejects(transfer(newBobPassword,Buffer.from('revoked while offline')));
 assert.deepEqual(await transfer(alicePassword,resumedPayload),resumedPayload);
 t.diagnostic('Real CLI kept listeners during a transient outage, refused offline startup, replayed a committed batch after SIGKILL without duplicate usage and applied current sharing.');
 await f.db.prepare('UPDATE machine_credentials SET revoked_at=? WHERE machine_id=?').bind(new Date().toISOString(),machine).run();
 await until(async()=>child.exitCode!==null,40000);
 assert.equal(await exited,1,'revoked machine must exit unsuccessfully');
 await assert.rejects(transfer(alicePassword,Buffer.from('after-revoke')));
 if(client){await assert.rejects(client.transfer(echoPort,Buffer.from('machine revoked')));await client.close();}
});
