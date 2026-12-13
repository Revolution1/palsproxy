import test from 'node:test';import assert from 'node:assert/strict';import {circleFixture} from './fixtures/circle.ts';import {CircleService} from '../src/services/circle.ts';import {digest} from '../src/services/setup.ts';
test('managed member detail reports only safe account metadata and live credential counts',async t=>{
 const f=await circleFixture(t);const key=await f.createKey('alice');const path='/admin/members/'+f.ids.alice;let response=await f.request(path,'owner');assert.equal(response.status,200);assert.match(response.headers.get('cache-control')!,/no-store/);let detail=await response.json();assert.equal(detail.active_sessions,1);assert.equal(detail.active_keys,1);assert.equal(detail.email,'alice@example.invalid');assert.equal(detail.last_active_owner,false);for(const forbidden of ['token_hash','resource_policy','password','sealed_token'])assert.ok(!JSON.stringify(detail).includes(forbidden));assert.equal((await f.request(path,'alice')).status,403);
 assert.equal((await(await f.request('/admin/members/'+f.ids.owner,'owner')).json()).last_active_owner,true);
 for(const status of ['suspended','active']){response=await f.request(path,'owner','PATCH',{role:'member',status},{'If-Match':'"'+detail.revision+'"'});assert.equal(response.status,200);detail=await(await f.request(path,'owner')).json();assert.equal(detail.status,status);assert.equal(detail.active_sessions,0);assert.equal(detail.active_keys,0);assert.equal((await f.request('/members',key.token)).status,401);assert.equal((await f.request('/members','alice')).status,401);}
});
test('member administration rechecks the current management role and revoked credential',async t=>{
 const f=await circleFixture(t), key=await f.createKey('admin');
 const p={id:f.ids.admin,role:'admin' as const,kind:'key' as const,hash:await digest(key.token),created_at:Math.floor(Date.now()/1000),key_id:key.key.id};
 const service=new CircleService(f.env,p);
 assert.equal((await service.managedMember(f.ids.alice)).id,f.ids.alice);
 assert.equal((await f.request('/admin/members/'+f.ids.bob,key.token)).status,200);
 await f.db.prepare("UPDATE members SET role='member' WHERE id=?").bind(f.ids.admin).run();
 await assert.rejects(()=>service.managedMember(f.ids.alice),{code:'forbidden'});
 await assert.rejects(()=>service.members('',true),{code:'forbidden'});
 await assert.rejects(()=>service.updateMember(f.ids.alice,1,{role:'member',status:'suspended'}),{code:'revision_conflict'});
 assert.equal((await f.db.prepare('SELECT status FROM members WHERE id=?').bind(f.ids.alice).first())!.status,'active');
 await f.db.prepare("UPDATE members SET role='admin' WHERE id=?").bind(f.ids.admin).run();
 assert.equal((await service.managedMember(f.ids.alice)).id,f.ids.alice);
 await f.db.prepare("UPDATE api_keys SET revoked_at=1 WHERE id=?").bind(key.key.id).run();
 await assert.rejects(()=>service.managedMember(f.ids.alice),{code:'forbidden'});
 await assert.rejects(()=>service.members('',true),{code:'forbidden'});
 await assert.rejects(()=>service.updateMember(f.ids.alice,1,{role:'member',status:'suspended'}),{code:'revision_conflict'});
});
