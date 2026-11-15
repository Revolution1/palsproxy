import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { circleFixture } from "../fixtures/circle.ts";
import { MachineRepository } from "../../src/repositories/machines.ts";
import { digest } from "../../src/services/setup.ts";
import type { Principal } from "../../src/services/principal.ts";

test("real Go control process reports to workerd and exits after credential revocation", {timeout:60000}, async(t)=>{
  const reservation=createServer();
  await new Promise<void>((resolve,reject)=>{reservation.once("error",reject);reservation.listen(0,"127.0.0.1",resolve)});
  const port=(reservation.address() as {port:number}).port;
  await new Promise<void>((resolve,reject)=>reservation.close(error=>error?reject(error):resolve()));
  const f=await circleFixture(t,{runtime:true,runtimePort:port,origin:`http://127.0.0.1:${port}`}),repo=new MachineRepository(f.db);
  const dir=await mkdtemp(join(tmpdir(),"palsproxy-agent-test-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const binary=join(dir,"agent");
  await promisify(execFile)("go",["build","-o",binary,"./cmd/palsproxy-agent"],{cwd:new URL("../../../agent/",import.meta.url),timeout:20000});
  const p:Principal={id:f.ids.alice,role:"member",kind:"session",hash:await digest(f.cookies.alice.split("=")[1]),created_at:Math.floor(Date.now()/1000)};
  const created=await f.request("/machines","alice","POST",{name:"Go control integration"});
  assert.equal(created.status,201);
  const {id}=await created.json();
  const issued=await f.request("/machines/"+id+"/enrollment","alice","POST",{},{"If-Match":'"1"'});
  assert.equal(issued.status,200);
  const {token:pairToken}=await issued.json();
  const origin=new URL(f.runtimeURL!);origin.hostname="127.0.0.1";
  const health = await fetch(origin.origin+"/api/health",{signal:AbortSignal.timeout(5000)});
  assert.equal(health.status,200);
  const identityDir=join(dir,"identity");
  const env={...process.env,PALSPROXY_PANEL_ORIGIN:origin.origin,PALSPROXY_MACHINE_TOKEN:"",PALSPROXY_ENROLLMENT_TOKEN:pairToken};
  for(let attempt=0;attempt<2;attempt++) {
    const result=await promisify(execFile)(binary,["enroll","--allow-local-http","--identity-dir",identityDir],{env,timeout:10000});
    assert.ok(result.stdout.includes(id));
    assert.ok(!result.stdout.includes(pairToken)&&!result.stderr.includes(pairToken));
  }
  const token=JSON.parse(await readFile(join(identityDir,"identity.json"),"utf8")).machine_token as string;
  const invalid = await fetch(origin.origin+"/api/v1/agent/heartbeat",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(5000)});
  assert.equal(invalid.status,400,await invalid.text());
  const child=spawn(binary,["control","--allow-local-http","--identity-dir",identityDir],{env:{...env,PALSPROXY_ENROLLMENT_TOKEN:""},stdio:["ignore","pipe","pipe"]});
  let output="";child.stdout.on("data",v=>output+=v);child.stderr.on("data",v=>output+=v);
  const exited=new Promise<number|null>((resolve,reject)=>{child.once("exit",resolve);child.once("error",reject)});
  t.after(()=>{if(child.exitCode===null)child.kill("SIGTERM")});
  let row;
  for(let i=0;i<100;i++){
    row=(await repo.list(p))[0];if(row.heartbeat)break;
    await delay(50);
  }
  assert.equal(row!.heartbeat?.agent_version,"0.1.0-dev",output.replaceAll(token,"[redacted]"));
  assert.equal(row!.heartbeat?.core_state,"not_configured");
  assert.equal(row!.heartbeat?.resources?.scope,"system_visible");
  assert.equal(row!.heartbeat?.resources?.cpu,null);
  assert.ok(row!.heartbeat?.resources?.memory);
  assert.ok(BigInt(row!.heartbeat!.resources!.memory!.total_bytes)>0n);
  assert.equal(row!.heartbeat?.sequence,1);
  const historyResponse=await f.request('/machines/'+id+'/resources/history?'+new URLSearchParams({from:new Date(Date.now()-60000).toISOString(),to:new Date(Date.now()+1000).toISOString()}),'alice');
  assert.equal(historyResponse.status,200);const history=await historyResponse.json();assert.equal(history.points.length,1);assert.ok(history.points[0].resources.memory);
  const revoked=await f.request("/machines/"+id+"/revoke","alice","POST",{},{"If-Match":`"${row!.revision}"`});
  assert.equal(revoked.status,200);
  assert.equal(await exited,1);
  assert.ok(!output.includes(token));
  assert.equal((await repo.list(p))[0].heartbeat?.sequence,1);
});
