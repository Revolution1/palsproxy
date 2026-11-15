import test from 'node:test';import assert from 'node:assert/strict';
import {circleFixture} from './fixtures/circle.ts';
const manual={name:'Private source',kind:'manual',nodes:[{name:'Node',protocol:'ss',server:'private-upstream.invalid',port:443,cipher:'aes-128-gcm',password:'private-canary-password'}]};
async function lifecycle(f:Awaited<ReturnType<typeof circleFixture>>,id:string,action:string){const impact=await (await f.request('/sources/'+id+'/impact','alice')).json();return f.request('/sources/'+id+'/lifecycle','alice','PUT',{action,impact_token:impact.impact_token},{'If-Match':'"'+impact.revision+'"'});}

test('governance exposes only metadata and isolation cannot be undone by owner until released',async t=>{
 const f=await circleFixture(t,{runtime:true});const created=await f.request('/sources','alice','POST',manual);assert.equal(created.status,201);const source=await created.json();
 const path='/admin/resources/'+source.id+'/governance';
 assert.equal((await f.request('/admin/resources','alice')).status,403);
 const listed=await f.request('/admin/resources','admin');assert.equal(listed.status,200);const body=await listed.json();assert.equal(body.items[0].owner_id,f.ids.alice);
 for(const secret of ['private-canary-password','private-upstream.invalid','sealed_nodes','snapshot_id'])assert.ok(!JSON.stringify(body).includes(secret));
 const quarantine=await f.request(path,'admin','POST',{action:'quarantine',reason:'Check source quality'},{'If-Match':'"1"'});assert.equal(quarantine.status,200,await quarantine.clone().text());
 let current=await (await f.request('/sources/'+source.id,'alice')).json();assert.equal(current.governance.state,'quarantined');assert.equal(current.distribution_paused,true);assert.equal(current.refresh_paused,true);
 const resume=await lifecycle(f,source.id,'resume_distribution');assert.equal(resume.status,409);assert.equal((await resume.json()).error.code,'source_quarantined');
 assert.equal((await f.request(path,'owner','POST',{action:'release',reason:'Owner may inspect'},{'If-Match':'"1"'})).status,409);
 assert.equal((await f.request(path,'owner','POST',{action:'release',reason:'Owner may inspect'},{'If-Match':'"2"'})).status,200);
 current=await (await f.request('/sources/'+source.id,'alice')).json();assert.equal(current.governance.state,'review');assert.equal(current.distribution_paused,true);
 assert.equal((await lifecycle(f,source.id,'resume_distribution')).status,200);
 current=await (await f.request('/sources/'+source.id,'alice')).json();assert.equal(current.governance.state,'clear');assert.equal(current.distribution_paused,false);assert.equal(current.sharing.visibility,'private');
 const audit=await f.db.prepare("SELECT request_id FROM audit_events WHERE action='source.quarantined'").first();assert.equal(audit!.request_id,quarantine.headers.get('x-request-id'));
});

test('released URL sources require a new sync and quarantine cancels pending work',async t=>{
 const {SourceService}=await import('../src/services/sources.ts');const {SourceFetcher}=await import('../src/adapters/source-fetch.ts');
 const f=await circleFixture(t);const source=await (await f.request('/sources','alice','POST',{name:'Remote',kind:'subscription_url',url:'https://upstream.invalid/sub?token=private-canary'})).json();
 const path='/admin/resources/'+source.id+'/governance';
 assert.equal((await f.request(path,'owner','POST',{action:'quarantine',reason:'Verify upstream'},{'If-Match':'"1"'})).status,200);
 assert.equal((await f.db.prepare('SELECT state FROM source_sync_jobs WHERE id=?').bind(source.remote.sync.id).first())!.state,'cancelled');
 assert.equal((await f.request(path,'owner','POST',{action:'release',reason:'Recheck required'},{'If-Match':'"2"'})).status,200);
 const premature=await lifecycle(f,source.id,'resume_distribution');assert.equal(premature.status,409);assert.equal((await premature.json()).error.code,'source_governance_review_required');
 assert.equal((await lifecycle(f,source.id,'resume_refresh')).status,200);
 const current=await (await f.request('/sources/'+source.id,'alice')).json();
 const {digest}=await import('../src/services/setup.ts');const actor={id:f.ids.alice,role:'member' as const,kind:'session' as const,hash:await digest(f.cookies.alice.split('=')[1]),created_at:Math.floor(Date.now()/1000)};
 const fetcher=new SourceFetcher(f.env);fetcher.fetch=async()=> 'ss://'+btoa('aes-128-gcm:synthetic')+'@edge.invalid:443#Node';
 await new SourceService(f.env,actor,fetcher).refresh(source.id,current.revision);
 assert.equal((await lifecycle(f,source.id,'resume_distribution')).status,200);
 const final=await (await f.request('/sources/'+source.id,'alice')).json();assert.equal(final.governance.state,'clear');assert.equal(final.nodes.length,1);
});

test('quarantine during source preparation blocks old subscription output and release alone cannot restore it',async t=>{
 const {SourceReader}=await import('../src/services/source-reader.ts');
 const f=await circleFixture(t,{origin:'http://127.0.0.1:18842',ipMode:'local'});
 const source=await (await f.request('/sources','alice','POST',{...manual,sharing:{visibility:'circle',groups:[],excluded_member_ids:[]}})).json();
 const sub=await (await f.request('/subscriptions','bob','POST',{name:'Shared',target:'clash-meta',inputs:[{source_id:source.id,required:true,selector:{mode:'all'}}]})).json();
 const link=await (await f.request('/subscriptions/'+sub.id+'/link','bob')).json();
 assert.equal((await f.dispatch(link.url,{method:'GET',headers:{}})).status,200);
 const original=SourceReader.prototype.get;let isolated=false;
 t.mock.method(SourceReader.prototype,'get',async function(this:InstanceType<typeof SourceReader>,id:string){const row=await original.call(this,id);if(!isolated){isolated=true;const r=await f.request('/admin/resources/'+source.id+'/governance','owner','POST',{action:'quarantine',reason:'Stop current output'},{'If-Match':'"1"'});assert.equal(r.status,200);}return row;});
 const raced=await f.dispatch(link.url,{method:'GET',headers:{}});assert.equal(raced.status,409);assert.ok(!(await raced.text()).includes('private-canary-password'));
 assert.equal((await f.request('/admin/resources/'+source.id+'/governance','owner','POST',{action:'release',reason:'Owner must review'},{'If-Match':'"2"'})).status,200);
 assert.equal((await f.dispatch(link.url,{method:'GET',headers:{}})).status,409);
 assert.equal((await lifecycle(f,source.id,'resume_distribution')).status,200);
 assert.equal((await f.dispatch(link.url,{method:'GET',headers:{}})).status,200);
});

test('governance rechecks live manager Key scope inside mutation and read transactions',async t=>{
 const {SourceGovernanceRepository}=await import('../src/repositories/source-governance.ts');const {digest}=await import('../src/services/setup.ts');
 const f=await circleFixture(t);const source=await (await f.request('/sources','alice','POST',manual)).json();const key=await f.createKey('owner',['site:manage']);
 const p={kind:'key' as const,id:f.ids.owner,role:'owner' as const,hash:await digest(key.token),created_at:Math.floor(Date.now()/1000),scopes:['site:manage' as const]};
 const repo=new SourceGovernanceRepository(f.db);assert.equal((await repo.listManaged(p)).items.length,1);
 await f.db.prepare("UPDATE api_keys SET scopes='[]' WHERE id=?").bind(key.key.id).run();
 await assert.rejects(repo.govern(p,source.id,1,{action:'quarantine',reason:'No longer authorized'}),{code:'revision_conflict'});
 await assert.rejects(repo.listManaged(p),{code:'forbidden'});
 const row=await f.db.prepare('SELECT revision,distribution_paused FROM sources WHERE id=?').bind(source.id).first();assert.deepEqual(row,{revision:1,distribution_paused:0});
});

test('managed source quarantine removes desired identities and release requires owner confirmation',async t=>{
 const {MachineRepository}=await import('../src/repositories/machines.ts');const {NodeConfigService}=await import('../src/services/node-configs.ts');const {ManagedSourceAudienceRepository}=await import('../src/repositories/managed-source-audience.ts');const {digest}=await import('../src/services/setup.ts');
 const f=await circleFixture(t);const p={id:f.ids.alice,role:'member' as const,kind:'session' as const,hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};const machine=crypto.randomUUID();await new MachineRepository(f.db).create(p,machine,{name:'Managed server'});await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine).run();
 const node=await new NodeConfigService(f.env,p).create(machine,1,{name:'Managed node',settings:{protocol:'trojan',listen:'127.0.0.1',port:8443,server:'example.invalid',server_port:443,server_name:'example.invalid',certificate_ref:'main'},member_ids:[]});const repo=new ManagedSourceAudienceRepository(f.db);assert.deepEqual(await repo.desiredMembers(node.node_id),[p.id]);
 const source=await (await f.request('/sources/'+machine,'alice')).json();const path='/admin/resources/'+machine+'/governance';assert.equal((await f.request(path,'owner','POST',{action:'quarantine',reason:'Check managed node'},{'If-Match':'"'+source.revision+'"'})).status,200);assert.deepEqual(await repo.desiredMembers(node.node_id),[]);
 assert.equal((await lifecycle(f,machine,'resume_distribution')).status,409);const quarantined=await (await f.request('/sources/'+machine,'alice')).json();assert.equal((await f.request(path,'owner','POST',{action:'release',reason:'Owner to verify'},{'If-Match':'"'+quarantined.revision+'"'})).status,200);assert.deepEqual(await repo.desiredMembers(node.node_id),[]);
 assert.equal((await lifecycle(f,machine,'resume_distribution')).status,200);assert.deepEqual(await repo.desiredMembers(node.node_id),[p.id]);
});
