import test from 'node:test';
import assert from 'node:assert/strict';
import { circleFixture } from './fixtures/circle.ts';
import { MachineRepository } from '../src/repositories/machines.ts';
import { NodeConfigService } from '../src/services/node-configs.ts';
import { digest } from '../src/services/setup.ts';
import type { Principal } from '../src/services/principal.ts';

test('node creation receipt is atomic, concurrent-safe and rechecks current authorization',async(t)=>{
 const f=await circleFixture(t),machine=crypto.randomUUID();
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machine,{name:'test'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine).run();
 const input={name:'node',settings:{protocol:'trojan',listen:'127.0.0.1',port:8443,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main'},member_ids:[f.ids.alice,f.ids.bob]};
 const create=(body:unknown=input,key='node-create-test-0001')=>new NodeConfigService(f.env,p).createIdempotent(machine,1,body,key);
 await assert.rejects(()=>create(input,''),{code:'idempotency_key_required'});
 const [first,second]=await Promise.all([create(),create({...input,member_ids:[...input.member_ids].reverse()})]);
 assert.deepEqual(first,second);
 assert.equal(await f.db.prepare('SELECT count(*) AS n FROM node_instances').first('n'),1);
 assert.equal(await f.db.prepare('SELECT count(*) AS n FROM operation_receipts').first('n'),1);
 assert.equal(await f.db.prepare("SELECT count(*) AS n FROM audit_events WHERE action='node.configuration_published'").first('n'),1);
 assert.deepEqual(await create(),first);
 await assert.rejects(()=>create({...input,name:'different'}),{code:'idempotency_conflict'});
 await assert.rejects(()=>create(input,'node-create-test-0002'),{code:'revision_conflict'});
 assert.equal(await f.db.prepare('SELECT count(*) AS n FROM operation_receipts').first('n'),1);
 await f.db.prepare("UPDATE members SET status='suspended' WHERE id=?").bind(f.ids.bob).run();
 await assert.rejects(()=>create(),{code:'idempotency_unavailable'});
 await f.db.prepare("UPDATE members SET status='active' WHERE id=?").bind(f.ids.bob).run();
 const key=await f.createKey('alice');
 const kp:Principal={...p,kind:'key',hash:await digest(key.token)};
 const keyed=()=>new NodeConfigService(f.env,kp).createIdempotent(machine,2,{...input,name:'key node',settings:{...input.settings,port:8444}},'node-key-create-0001');
 const keyedResult=await keyed();assert.deepEqual(await keyed(),keyedResult);
 await new NodeConfigService(f.env,kp).updateFromSharing(machine,keyedResult.node_id,keyedResult.machine_revision,{
   name:'renamed',settings:keyedResult.settings,node_revision:keyedResult.revision,
 });
 await assert.rejects(()=>keyed(),{code:'idempotency_unavailable'});
 assert.deepEqual(await create(),first);
 await f.db.prepare("UPDATE api_keys SET revoked_at=unixepoch() WHERE token_hash=?").bind(kp.hash).run();
 await assert.rejects(()=>keyed(),{code:'revision_conflict'});
 await f.db.prepare("UPDATE machines SET enrollment_state='revoked' WHERE id=?").bind(machine).run();
 await assert.rejects(()=>create(),{code:'idempotency_unavailable'});
});
