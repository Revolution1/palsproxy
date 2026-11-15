import test from 'node:test';
import assert from 'node:assert/strict';
import {nodeHealthEvidence,type Machine,type AgentPresence,keyPolicySchema} from '@palsproxy/contracts';
import {circleFixture} from './fixtures/circle.ts';
import {sharedManagedSource} from './fixtures/managed-record.ts';
import {NodeHealthRepository} from '../src/repositories/node-health.ts';
import {digest} from '../src/services/setup.ts';
const now=Date.parse('2026-11-05T12:00:00Z'),boot=crypto.randomUUID(),node={node_id:crypto.randomUUID(),revision:1,paused:false,archived_at:null};
const machine:Pick<Machine,'enrollment_state'|'last_received_at'|'heartbeat'|'desired_revision'>={enrollment_state:'paired',desired_revision:1,last_received_at:new Date(now).toISOString(),heartbeat:{boot_id:boot,sequence:1,applied_revision:1,sampled_at:new Date(now).toISOString(),core_state:'running',agent_version:'test'}};
const snapshot:AgentPresence={boot_id:boot,sequence:1,applied_revision:1,sampled_at:new Date(now).toISOString(),coverage:'core_excludes_loopback',nodes:[{node_id:node.node_id,revision:1,members:[],certificate:{fingerprint_sha256:'a'.repeat(64),server_name:'example.invalid',trust_store:'system',not_before:new Date(now-86400000).toISOString(),not_after:new Date(now+30000).toISOString()}}]};
test('health separates local reports from unavailable external evidence and expires version-bound certificate observations',()=>{
 const read=(m=machine,n=node,s:AgentPresence|null=snapshot,time=now)=>nodeHealthEvidence(m,n,s,time);
 let result=read();assert.equal(result.overall,'partial');assert.equal(result.valid_until,new Date(now+30000).toISOString());
 for(const layer of ['listener','handshake','egress'])assert.equal(result.layers.find(r=>r.layer===layer)?.state,'unverified');
 assert.equal(read(machine,node,snapshot,now+30001).overall,'attention');
 assert.equal(read(machine,node,snapshot,now+30001).valid_until,new Date(now+90000).toISOString());
 assert.equal(read(machine,node,snapshot,now+90001).overall,'unknown');
 assert.equal(read(machine,node,snapshot,now-1).overall,'unknown');
 assert.equal(read({...machine,desired_revision:2}).layers.find(r=>r.layer==='configuration')?.state,'pending');
 assert.equal(read({...machine,heartbeat:{...machine.heartbeat!,core_state:'failed'}}).overall,'attention');
 assert.equal(read({...machine,heartbeat:{...machine.heartbeat!,boot_id:crypto.randomUUID()}}).layers.find(r=>r.layer==='certificate')?.state,'stale');
 assert.equal(read(machine,{...node,revision:2}).layers.find(r=>r.layer==='certificate')?.state,'unknown');
 assert.equal(read(machine,{...node,paused:true}).overall,'maintenance');
 const archived=nodeHealthEvidence(machine,{...node,archived_at:new Date(now).toISOString()},snapshot,now);assert.equal(archived.overall,'archived');assert(archived.layers.every(r=>r.state==='not_applicable'));
 assert.equal(read({...machine,enrollment_state:'revoked'}).overall,'unknown');
});
test('node health is owner scoped, current-key constrained and contains no connection credentials',async t=>{
 const f=await circleFixture(t),id=await sharedManagedSource(f),n=(await(await f.request('/machines/'+id+'/nodes','alice')).json()).items[0],path=`/machines/${id}/nodes/${n.node_id}/health`;
 const response=await f.request(path,'alice');assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');const body=await response.json();assert.equal(body.overall,'unknown');assert.equal(body.node_revision,1);assert(!JSON.stringify(body).includes('example.invalid'));assert(!('settings' in body));
 for(const actor of ['owner','bob'])assert.equal((await f.request(path,actor)).status,404);
 assert.equal((await f.request(`/machines/${crypto.randomUUID()}/nodes/${n.node_id}/health`,'alice')).status,404);
 const policy={...f.policy,machines:{existing_ids:[id],allow_create:false}},key=await f.createKey('alice',['machines:read'],policy),p={id:f.ids.alice,role:'member' as const,kind:'key' as const,created_at:100,hash:await digest(key.token),scopes:['machines:read' as const],policy:keyPolicySchema.parse(policy)},repo=new NodeHealthRepository(f.db);
 assert.equal((await repo.read(p,id,n.node_id)).node_id,n.node_id);
 await f.db.prepare("UPDATE api_keys SET resource_policy=json_set(resource_policy,'$.machines.existing_ids',json('[]')) WHERE token_hash=?").bind(p.hash).run();await assert.rejects(repo.read(p,id,n.node_id),{code:'not_found'});
 await f.db.prepare('UPDATE api_keys SET resource_policy=?,scopes=\'[]\' WHERE token_hash=?').bind(JSON.stringify(policy),p.hash).run();await assert.rejects(repo.read(p,id,n.node_id),{code:'not_found'});
 const api=await(await f.request('/openapi.json')).json();assert.equal(api.paths['/api/v1/machines/{id}/nodes/{nodeId}/health'].get.operationId,'getNodeHealth');
});

test('retained certificate is a fresh warning, never an expired success',()=>{ const retained=structuredClone(snapshot); retained.nodes[0].certificate!.reload_state='retained_previous';const health=nodeHealthEvidence(machine,node,retained,now);assert.equal(health.overall,'attention');assert.equal(health.layers.find(x=>x.layer==='certificate')!.state,'warning');assert.equal(nodeHealthEvidence(machine,node,retained,now+30001).layers.find(x=>x.layer==='certificate')!.state,'failed');assert.equal(nodeHealthEvidence(machine,node,retained,now+90001).layers.find(x=>x.layer==='certificate')!.state,'stale'); });

test('non-TLS nodes exclude certificate failures and certificate expiry from health validity',()=>{
 const expired=structuredClone(snapshot);expired.nodes[0].certificate!.not_after=new Date(now-1000).toISOString();
 const health=nodeHealthEvidence(machine,{...node,tls_required:false},expired,now);
 assert.equal(health.layers.find(row=>row.layer==='certificate')?.state,'not_applicable');
 assert.equal(health.layers.find(row=>row.layer==='certificate')?.sampled_at,null);
 assert.equal(health.overall,'partial');
 assert.equal(health.valid_until,new Date(now+90000).toISOString());
 assert.equal(nodeHealthEvidence(machine,{...node,tls_required:true},expired,now).overall,'attention');
});

test('HTTP health API distinguishes plain and TLS nodes at their current revisions',async t=>{
 const f=await circleFixture(t,{runtime:true}),machine=await sharedManagedSource(f);
 for(const tls of [false,true]){
  const current=await(await f.request('/machines/'+machine+'/nodes','alice')).json();
  const created=await f.request('/machines/'+machine+'/nodes','alice','POST',{name:tls?'HTTPS':'HTTP',settings:{protocol:'http',tls_enabled:tls,listen:'127.0.0.1',port:tls?8444:8080,server:'example.invalid',server_port:tls?8444:8080,...(tls?{server_name:'example.invalid',certificate_ref:'main'}:{})}},{'If-Match':'"'+current.machine_revision+'"'});
  assert.equal(created.status,201);const node=await created.json();
  const response=await f.request('/machines/'+machine+'/nodes/'+node.node_id+'/health','alice');assert.equal(response.status,200);
  const health=await response.json();assert.equal(health.layers.find((layer:any)=>layer.layer==='certificate').state,tls?'unknown':'not_applicable');
 }
});
