import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { AgentUsageRepository } from "../src/repositories/agent-usage.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { digest } from "../src/services/setup.ts";
import type { Principal } from "../src/services/principal.ts";

test("usage batches deduplicate atomically, bind epochs and preserve historical grants",async(t)=>{
 const f=await circleFixture(t), repo=new AgentUsageRepository(f.db),machine=crypto.randomUUID();
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machine,{name:'test'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine).run();
 const node=await new NodeConfigService(f.env,p).create(machine,1,{name:'node',settings:{protocol:'trojan',listen:'127.0.0.1',port:8443,server:'node.example.invalid',server_port:8443,server_name:'node.example.invalid',certificate_ref:'main'},member_ids:[f.ids.alice,f.ids.bob]});
 const token='pm_'+'e'.repeat(64),tokenHash=await digest(token);
 await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machine,tokenHash).run();
 const batch={batch_id:'batch-1',node_id:node.node_id,epoch:'epoch-1',revision:1,sampled_at:new Date().toISOString(),members:[{member_id:f.ids.alice,upload_bytes:'9223372036854775807',download_bytes:'9007199254740993'},{member_id:f.ids.bob,upload_bytes:'12',download_bytes:'34'}]};
 const pair=await Promise.all([repo.receive(tokenHash,batch),repo.receive(tokenHash,batch)]);
 assert.deepEqual(pair.map(r=>r.replayed).sort(),[false,true]);
 assert.equal((await repo.receive(tokenHash,{...batch,members:[...batch.members].reverse()})).replayed,true);
 const response=await f.request('/agent/usage','owner','POST',batch,{Authorization:'Bearer '+token});
 assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(await response.json(),{batch_id:batch.batch_id,replayed:true});
 assert.equal((await f.request('/agent/usage','owner','POST',batch)).status,401);
 assert.equal((await f.request('/agent/usage','owner','POST',{...batch,machine_id:machine},{Authorization:'Bearer '+token})).status,400);
 assert.equal((await f.request('/agent/usage','owner','POST','x'.repeat(384*1024),{Authorization:'Bearer '+token})).status,413);
 await assert.rejects(()=>repo.receive(tokenHash,{...batch,members:[{...batch.members[0],upload_bytes:'1'},batch.members[1]]}),{code:'usage_batch_conflict'});
 for(const changed of [{...batch,batch_id:'bad-member',members:[batch.members[0]]},{...batch,batch_id:'bad-node',node_id:crypto.randomUUID()},{...batch,batch_id:'bad-version',revision:2},{...batch,batch_id:'too-old',sampled_at:new Date(Date.now()-8*86400_000).toISOString()}]) await assert.rejects(()=>repo.receive(tokenHash,changed));
 assert.equal(await f.db.prepare('SELECT count(*) AS n FROM node_usage_batches').first('n'),1);
 assert.equal(await f.db.prepare('SELECT count(*) AS n FROM node_usage_epochs').first('n'),1);
 const saved=JSON.parse((await f.db.prepare('SELECT payload FROM node_usage_batches').first<{payload:string}>())!.payload);
 assert.equal(saved.members.find((m:{member_id:string})=>m.member_id===f.ids.alice).upload_bytes,'9223372036854775807');
 const maxDelta=await f.db.prepare('SELECT upload_bytes FROM node_usage_delta_observations WHERE member_id=? AND batch_id=?').bind(f.ids.alice,batch.batch_id).first<{upload_bytes:string}>();
 assert.equal(maxDelta!.upload_bytes,'9223372036854775807');
 const base=Date.now()-10_000;
 const sample=(id:string,seconds:number,up:string,down:string)=>({...batch,batch_id:id,epoch:'ordered-epoch',sampled_at:new Date(base+seconds*1000).toISOString(),members:[{member_id:f.ids.alice,upload_bytes:up,download_bytes:down},{member_id:f.ids.bob,upload_bytes:'0',download_bytes:'0'}]});
 await repo.receive(tokenHash,sample('later-first',2,'100','200'));
 await repo.receive(tokenHash,sample('older-arrival',1,'80','150'));
 await repo.receive(tokenHash,sample('latest',3,'120','220'));
 await assert.rejects(()=>repo.receive(tokenHash,sample('regression',4,'110','230')),{code:'usage_batch_conflict'});
 await assert.rejects(()=>repo.receive(tokenHash,sample('same-time-conflict',3,'121','220')),{code:'usage_batch_conflict'});
 const deltas=await f.db.prepare("SELECT d.upload_bytes,d.download_bytes FROM node_usage_delta_observations d JOIN node_usage_batches b USING(machine_id,batch_id) WHERE b.epoch='ordered-epoch' AND d.member_id=?").bind(f.ids.alice).all<{upload_bytes:string;download_bytes:string}>();
 assert.equal(deltas.results.reduce((n,r)=>n+BigInt(r.upload_bytes),0n),120n);
 assert.equal(deltas.results.reduce((n,r)=>n+BigInt(r.download_bytes),0n),220n);
 assert.equal((await f.db.prepare("SELECT upload_bytes FROM node_usage_delta_observations WHERE batch_id='older-arrival' AND member_id=?").bind(f.ids.alice).first<{upload_bytes:string}>())!.upload_bytes,'0');
 assert.equal(await f.db.prepare("SELECT count(*) AS n FROM node_usage_batches WHERE batch_id IN ('regression','same-time-conflict')").first('n'),0);
 await Promise.all([repo.receive(tokenHash,sample('concurrent-a',5,'130','240')),repo.receive(tokenHash,sample('concurrent-b',6,'140','260'))]);
 const concurrentDeltas=await f.db.prepare("SELECT d.upload_bytes FROM node_usage_delta_observations d JOIN node_usage_batches b USING(machine_id,batch_id) WHERE b.epoch='ordered-epoch' AND d.member_id=?").bind(f.ids.alice).all<{upload_bytes:string}>();
 assert.equal(concurrentDeltas.results.reduce((n,r)=>n+BigInt(r.upload_bytes),0n),140n);
 await assert.rejects(()=>repo.receive(tokenHash,{...batch,batch_id:'before-grant',sampled_at:new Date(Date.now()-86400_000).toISOString()}),{code:'usage_batch_conflict'});
 await f.db.batch([
  f.db.prepare('INSERT INTO node_config_versions(node_id,machine_id,revision,config_ciphertext,created_at) SELECT node_id,machine_id,2,config_ciphertext,created_at FROM node_config_versions WHERE node_id=? AND revision=1').bind(node.node_id),
  f.db.prepare('INSERT INTO node_version_members(node_id,revision,member_id) SELECT node_id,2,member_id FROM node_version_members WHERE node_id=? AND revision=1').bind(node.node_id),
  f.db.prepare('UPDATE node_config_versions SET sealed=1 WHERE node_id=? AND revision=2').bind(node.node_id),
 ]);
 await assert.rejects(()=>repo.receive(tokenHash,{...batch,batch_id:'epoch-reuse',revision:2}),{code:'usage_batch_conflict'});
 await f.db.prepare("UPDATE members SET status='suspended' WHERE id=?").bind(f.ids.bob).run();
 await repo.receive(tokenHash,{...batch,batch_id:'historical-after-suspension'});
 await f.db.prepare('UPDATE machine_credentials SET revoked_at=101 WHERE token_hash=?').bind(tokenHash).run();
 await assert.rejects(()=>repo.receive(tokenHash,{...batch,batch_id:'revoked'}),{code:'authentication_required'});
 assert.equal((await f.request('/agent/usage','owner','POST',batch,{Authorization:'Bearer '+token})).status,401);
});
