import test from 'node:test';
import assert from 'node:assert/strict';
import {circleFixture} from './fixtures/circle.ts';
import {AgentConfigService} from '../src/services/agent-configs.ts';
import {digest} from '../src/services/setup.ts';
test('Mieru pattern API validates before persistence and retains exact bytes in private Agent settings',async t=>{
 const f=await circleFixture(t,{runtime:true});const machine=await(await f.request('/machines','alice','POST',{name:'Mieru pattern'})).json();await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine.id).run();
 const settings={protocol:'mieru',transport:'tcp',listen:'127.0.0.1',port:10000,server:'node.example.invalid',server_port:10000,traffic_pattern:'CI4B'};
 const create=(value:unknown)=>f.request(`/machines/${machine.id}/nodes`,'alice','POST',{name:'Mieru pattern',settings:value},{'If-Match':'"1"'});
 for(const value of ['GgIQZQ==','bad base64','CI4B\n'])assert.equal((await create({...settings,traffic_pattern:value})).status,400);
 const response=await create(settings);assert.equal(response.status,201,await response.clone().text());const created=await response.json();
 assert.equal((await f.request(`/machines/${machine.id}/nodes/${created.node_id}`,'bob')).status,404);
 const token='pm_'+'d'.repeat(64);await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machine.id,await digest(token)).run();const config=await new AgentConfigService(f.env).read('Bearer '+token);const node=config.nodes[0];assert(node.settings.protocol==='mieru');assert.equal(node.settings.traffic_pattern,settings.traffic_pattern);
});
