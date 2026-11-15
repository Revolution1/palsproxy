import test from 'node:test';
import assert from 'node:assert/strict';
import { circleFixture } from './fixtures/circle.ts';
import { MachineRepository } from '../src/repositories/machines.ts';
import { NodeConfigService } from '../src/services/node-configs.ts';
import { digest } from '../src/services/setup.ts';
import { nodesResponseSchema } from '@palsproxy/contracts';
import { unseal } from '../src/crypto/secrets.ts';
import type { Principal } from '../src/services/principal.ts';

test('node list is an owner-only safe projection with current key access and inactive grants',async(t)=>{
 const f=await circleFixture(t),machine=crypto.randomUUID();
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machine,{name:'test'});
 const path='/machines/'+machine+'/nodes';
 let response=await f.request(path,'alice');assert.equal(response.status,200);assert.deepEqual((await response.json() as {items:unknown[]}).items,[]);
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine).run();
 const node=await new NodeConfigService(f.env,p).create(machine,1,{name:'node',settings:{protocol:'trojan',listen:'127.0.0.1',port:8443,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main'},member_ids:[f.ids.alice,f.ids.bob]});
 response=await f.request(path,'alice');assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 const text=await response.text(),listed=nodesResponseSchema.parse(JSON.parse(text));
 assert.equal(listed.machine_revision,2);assert.equal(listed.desired_revision,1);assert.equal(listed.items[0].node_id,node.node_id);assert.equal(listed.items[0].name,'node');assert.deepEqual(listed.items[0].inactive_member_ids,[]);
 const ciphertext=await f.db.prepare('SELECT config_ciphertext FROM node_config_versions WHERE node_id=?').bind(node.node_id).first<string>('config_ciphertext');
 const raw=JSON.parse(await unseal(f.env.DATA_ENCRYPTION_KEY,ciphertext!,`node:${node.node_id}:1`)) as {members:Array<{password:string}>};
 for(const member of raw.members)assert.equal(text.includes(member.password),false);
 assert.equal(text.includes('password'),false);assert.equal(text.includes('config_ciphertext'),false);
 for(const who of ['owner','bob'])assert.equal((await f.request(path,who)).status,404);
 const key=await f.createKey('alice',['machines:read'],{...f.policy,machines:{existing_ids:[machine],allow_create:false}});
 assert.equal((await f.request(path,'alice','GET',undefined,{Authorization:'Bearer '+key.token})).status,200);
 const kp:Principal={...p,kind:'key',hash:await digest(key.token)};
 await f.db.prepare("UPDATE api_keys SET resource_policy=? WHERE token_hash=?").bind(JSON.stringify({...f.policy,machines:{existing_ids:[],allow_create:false}}),kp.hash).run();
 await assert.rejects(()=>new NodeConfigService(f.env,kp).list(machine),{code:'not_found'});
 await f.db.prepare("UPDATE members SET status='suspended' WHERE id=?").bind(f.ids.bob).run();
 const inactive=await new NodeConfigService(f.env,p).list(machine);assert.deepEqual(inactive.items[0].inactive_member_ids,[f.ids.bob]);
 // An active node without a sealed configuration must not silently disappear.
 const orphan=crypto.randomUUID();
 await f.db.prepare("INSERT INTO node_instances(id,machine_id,name,protocol,created_at) VALUES(?,?,?,'trojan',?)").bind(orphan,machine,'incomplete',new Date().toISOString()).run();
 await assert.rejects(()=>new NodeConfigService(f.env,p).list(machine),{code:'node_configuration_unavailable'});
 await f.db.prepare('DELETE FROM node_instances WHERE id=?').bind(orphan).run();
 // Listing stays available for repairing a stopped/revoked server.
 await f.db.prepare("UPDATE machines SET enrollment_state='revoked' WHERE id=?").bind(machine).run();
 assert.equal((await f.request(path,'alice')).status,200);
 await f.db.prepare('UPDATE sessions SET revoked_at=1 WHERE token_hash=?').bind(p.hash).run();
 await assert.rejects(()=>new NodeConfigService(f.env,p).list(machine),{code:'not_found'});
});
