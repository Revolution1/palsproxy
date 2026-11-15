import test from 'node:test';
import assert from 'node:assert/strict';
import { circleFixture } from './fixtures/circle.ts';
import { MachineRepository } from '../src/repositories/machines.ts';
import { NodeConfigService } from '../src/services/node-configs.ts';
import { NodeConfigRepository } from '../src/repositories/node-configs.ts';
import { digest } from '../src/services/setup.ts';
import type { Principal } from '../src/services/principal.ts';

test('node listener publication prevents normalized conflicts atomically and enforces capacity',async(t)=>{
 const f=await circleFixture(t),machine=crypto.randomUUID();
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machine,{name:'test'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine).run();
 const create=(revision:number,listen:string,port=8443)=>new NodeConfigService(f.env,p).create(machine,revision,{name:'node',settings:{protocol:'trojan',listen,port,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main'},member_ids:[]});
 const first=await create(1,'127.0.0.1');
 for(const address of ['127.0.0.1','::ffff:127.0.0.1','0.0.0.0','::'])await assert.rejects(()=>create(2,address),{code:'revision_conflict'});
 assert.equal(await f.db.prepare('SELECT revision FROM machines WHERE id=?').bind(machine).first('revision'),2);
 await create(2,'127.0.0.2');
 await create(3,'2001:db8::1');
 await assert.rejects(()=>create(4,'2001:0db8:0:0:0:0:0:1'),{code:'revision_conflict'});
 const concurrent=await Promise.allSettled([create(4,'127.0.0.1',8444),create(4,'127.0.0.1',8444)]);
 assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(await f.db.prepare('SELECT count(*) AS n FROM node_listeners').first('n'),4);
 // Rejected updates must preserve the old listener projection and version.
 const ciphertext=await f.db.prepare('SELECT config_ciphertext FROM node_config_versions WHERE node_id=? AND revision=1').bind(first.node_id).first<string>('config_ciphertext');
 await assert.rejects(()=>new NodeConfigRepository(f.db).publish(p,{nodeId:first.node_id,machineId:machine,machineRevision:5,previousRevision:1,name:'update',listen:'127.0.0.2',port:8443,ciphertext:ciphertext!,members:[]}),{code:'revision_conflict'});
 assert.equal(await f.db.prepare('SELECT address FROM node_listeners WHERE node_id=?').bind(first.node_id).first('address'),'127.0.0.1');
 // Unknown legacy projections fail closed rather than assuming ports are free.
 await f.db.prepare('DELETE FROM node_listeners WHERE node_id=?').bind(first.node_id).run();
 await assert.rejects(()=>create(5,'127.0.0.1',9000),{code:'revision_conflict'});
 await f.db.prepare('INSERT INTO node_listeners(node_id,machine_id,address,port,wildcard) VALUES(?,?,?,?,0)').bind(first.node_id,machine,'127.0.0.1',8443).run();
 // Fill via real publications, including sealed configs, not just synthetic counts.
 for(let revision=5;revision<=100;revision++)await create(revision,'127.0.0.1',10000+revision);
 assert.equal(await f.db.prepare('SELECT count(*) AS n FROM node_instances WHERE machine_id=?').bind(machine).first('n'),100);
 await assert.rejects(()=>create(101,'127.0.0.1',20000),{code:'revision_conflict'});
 assert.equal(await f.db.prepare('SELECT revision FROM machines WHERE id=?').bind(machine).first('revision'),101);
 assert.equal(await f.db.prepare('SELECT count(*) AS n FROM node_listeners').first('n'),100);
});
