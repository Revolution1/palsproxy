import { reconciledSeeds } from "./fixtures/managed-seeds.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { sourceSchema, sourcesResponseSchema, nodeCreationSchema, privateNodeConfigSchema } from "@palsproxy/contracts";
import { circleFixture } from "./fixtures/circle.ts";
import { MachineRepository } from "../src/repositories/machines.ts";
import { NodeConfigService } from "../src/services/node-configs.ts";
import { AgentConfigService } from "../src/services/agent-configs.ts";
import { digest } from "../src/services/setup.ts";
import { seal, unseal } from "../src/crypto/secrets.ts";
import type { Principal } from "../src/services/principal.ts";

test("node creation generates separate encrypted member credentials and returns only safe settings",async(t)=>{
 const f=await circleFixture(t), machineId=crypto.randomUUID();
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machineId,{name:'test'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machineId).run();
 const input={name:'TLS node',settings:{protocol:'trojan',listen:'0.0.0.0',port:8443,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main'},member_ids:[f.ids.alice,f.ids.bob]};
 const result=await new NodeConfigService(f.env,p).create(machineId,1,input);
 const row=await f.db.prepare('SELECT config_ciphertext FROM node_config_versions WHERE node_id=?').bind(result.node_id).first<{config_ciphertext:string}>();
 const config=privateNodeConfigSchema.parse(JSON.parse(await unseal(f.env.DATA_ENCRYPTION_KEY,row!.config_ciphertext,`node:${result.node_id}:1`)));
 assert.equal(config.members.length,2); assert.notEqual(config.members[0]!.password,config.members[1]!.password);
 assert.equal(config.settings.port,8443); assert.equal(config.settings.server_port,443);
 const publicText=JSON.stringify(result);
 for(const member of config.members) { assert.equal(publicText.includes(member.password),false); assert.equal(row!.config_ciphertext.includes(member.password),false); }
 await assert.rejects(()=>unseal(f.env.DATA_ENCRYPTION_KEY,row!.config_ciphertext,`node:other:1`));
 for(const settings of [{...input.settings,certificate_ref:'../../private.key'},{...input.settings,private_key:'secret'},{...input.settings,listen:'example.com'},{...input.settings,allow_insecure:true}])
   assert.equal(nodeCreationSchema.safeParse({...input,settings}).success,false);
 const token='pm_'+'c'.repeat(64), agent=new AgentConfigService(f.env);
 await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machineId,await digest(token)).run();
 const delivered=await agent.read('Bearer '+token);
 assert.equal(delivered.machine_id,machineId); assert.equal(delivered.revision,1);
 assert.deepEqual(delivered.nodes,[config]);
 const response=await f.request('/agent/configuration','owner','GET',undefined,{Authorization:'Bearer '+token});
 assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(await response.json(),delivered);
 assert.equal((await f.request('/agent/configuration','owner')).status,401);
 await assert.rejects(()=>agent.read('Bearer pp_'+'c'.repeat(64)),{code:'authentication_required'});
 await f.db.prepare("UPDATE members SET status='suspended' WHERE id=?").bind(f.ids.bob).run();
 await assert.rejects(()=>agent.read('Bearer '+token),{code:'node_configuration_unavailable'});
 await f.db.prepare("UPDATE members SET status='active' WHERE id=?").bind(f.ids.bob).run();
 const otherMachine=crypto.randomUUID(),otherToken='pm_'+'d'.repeat(64);
 await new MachineRepository(f.db).create(p,otherMachine,{name:'other'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(otherMachine).run();
 await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),otherMachine,await digest(otherToken)).run();
 assert.deepEqual((await agent.read('Bearer '+otherToken)).nodes,[]);
 const mismatched=await seal(f.env.DATA_ENCRYPTION_KEY,JSON.stringify({...config,revision:2,machine_id:otherMachine}),`node:${result.node_id}:2`);
 await f.db.prepare('INSERT INTO node_config_versions(node_id,machine_id,revision,config_ciphertext,created_at) VALUES(?,?,2,?,?)').bind(result.node_id,machineId,mismatched,new Date().toISOString()).run();
 // Unsealed draft is not delivered.
 assert.equal((await agent.read('Bearer '+token)).nodes[0]!.revision,1);
 await f.db.batch([
   f.db.prepare('INSERT INTO node_version_members(node_id,revision,member_id) SELECT node_id,2,member_id FROM node_version_members WHERE node_id=? AND revision=1').bind(result.node_id),
   f.db.prepare('UPDATE node_config_versions SET sealed=1 WHERE node_id=? AND revision=2').bind(result.node_id),
 ]);
 await assert.rejects(()=>agent.read('Bearer '+token),{code:'node_configuration_unavailable'});
 await f.db.prepare('UPDATE machine_credentials SET revoked_at=101 WHERE machine_id=?').bind(machineId).run();
 await assert.rejects(()=>agent.read('Bearer '+token),{code:'authentication_required'});
 assert.equal((await f.request('/agent/configuration','owner','GET',undefined,{Authorization:'Bearer '+token})).status,401);
});

test('managed SS upgrade preserves node history and delivers independent credentials',async(t)=>{
 const {readFile}=await import('node:fs/promises');
 const {migrationStatements}=await import('./fixtures/migration-statements.ts');
 const f=await circleFixture(t, {migrationsThrough:"0146_personal_groups.sql",extraMigrations:["0151_refresh_route.sql"]}),machineId=crypto.randomUUID();
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machineId,{name:'SS upgrade'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machineId).run();
 const service=new NodeConfigService(f.env,p);
 const existing=await service.create(machineId,1,{name:'Existing TLS',settings:{protocol:'trojan',listen:'0.0.0.0',port:8443,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main'},member_ids:[f.ids.alice]});
 const before=await f.db.prepare('SELECT * FROM node_config_versions').all();
 const migration=await readFile(new URL('../../../packages/database/migrations/0105_managed_shadowsocks.sql',import.meta.url),'utf8');
 // Recreate the original constraint with populated history, then perform upgrade.
 await f.db.batch(migrationStatements(migration.replace("protocol IN ('trojan','shadowsocks')","protocol='trojan'")).map(sql=>f.db.prepare(sql)));
 await f.db.batch(migrationStatements(migration).map(sql=>f.db.prepare(sql)));
 assert.deepEqual((await f.db.prepare('SELECT * FROM node_config_versions').all()).results,before.results);
 assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 assert.equal((await service.get(machineId,existing.node_id)).node.settings.protocol,'trojan');
 const settings={protocol:'shadowsocks',listen:'0.0.0.0',port:8388,server:'node.example.invalid',server_port:8388,cipher:'aes-256-gcm'};
 const created=await service.create(machineId,2,{name:'SS',settings,member_ids:[f.ids.alice,f.ids.bob]});
 assert.equal((await f.db.prepare('SELECT protocol FROM node_instances WHERE id=?').bind(created.node_id).first<{protocol:string}>())!.protocol,'shadowsocks');
 const row=await f.db.prepare('SELECT config_ciphertext FROM node_config_versions WHERE node_id=?').bind(created.node_id).first<{config_ciphertext:string}>();
 const config=privateNodeConfigSchema.parse(JSON.parse(await unseal(f.env.DATA_ENCRYPTION_KEY,row!.config_ciphertext,`node:${created.node_id}:1`)));
 const sourceResponse=await f.request('/sources/'+machineId,'alice');assert.equal(sourceResponse.status,200);
 const source=sourceSchema.parse(await sourceResponse.json());assert.equal(source.nodes.find(n=>n.id===created.node_id)?.protocol,'ss');
 const sourceList=await f.request('/sources','alice');assert.equal(sourceList.status,200);sourcesResponseSchema.parse(await sourceList.json());
 assert.equal(config.settings.protocol,'shadowsocks');assert.notEqual(config.members[0].password,config.members[1].password);
 assert.equal(JSON.stringify(created).includes(config.members[0].password),false);
 await assert.rejects(()=>service.update(machineId,existing.node_id,3,{name:'Changed',settings,node_revision:1,member_ids:[f.ids.alice]}),{code:'invalid_input'});
 const history=await f.db.prepare('SELECT * FROM node_config_versions ORDER BY node_id,revision').all();
 const bindings=await f.db.prepare('SELECT * FROM source_managed_nodes ORDER BY source_id,node_id').all();
 const vmessMigration=await readFile(new URL('../../../packages/database/migrations/0106_managed_vmess.sql',import.meta.url),'utf8');
 await f.db.batch(migrationStatements(vmessMigration).map(sql=>f.db.prepare(sql)));
 assert.deepEqual((await f.db.prepare('SELECT * FROM node_config_versions ORDER BY node_id,revision').all()).results,history.results);
 assert.deepEqual((await f.db.prepare('SELECT * FROM source_managed_nodes ORDER BY source_id,node_id').all()).results,bindings.results);
 assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 const vmess=await service.create(machineId,3,{name:'VMess upgrade',settings:{protocol:'vmess',listen:'0.0.0.0',port:9443,server:'node.example.invalid',server_port:9443,server_name:'node.example.invalid',certificate_ref:'main'},member_ids:[f.ids.alice]});
 assert.equal((await service.get(machineId,vmess.node_id)).node.settings.protocol,'vmess');
 const preservedHistory=await f.db.prepare('SELECT * FROM node_config_versions ORDER BY node_id,revision').all();
 const preservedNodes=await f.db.prepare('SELECT * FROM node_instances ORDER BY id').all();
 const preservedBindings=await f.db.prepare('SELECT * FROM source_managed_nodes ORDER BY source_id,node_id').all();
 const vlessMigration=await readFile(new URL('../../../packages/database/migrations/0107_managed_vless.sql',import.meta.url),'utf8');
 await f.db.batch(migrationStatements(vlessMigration).map(sql=>f.db.prepare(sql)));
 assert.deepEqual((await f.db.prepare('SELECT * FROM node_config_versions ORDER BY node_id,revision').all()).results,preservedHistory.results);
 assert.deepEqual((await f.db.prepare('SELECT * FROM node_instances ORDER BY id').all()).results,preservedNodes.results);
 assert.deepEqual((await f.db.prepare('SELECT * FROM source_managed_nodes ORDER BY source_id,node_id').all()).results,preservedBindings.results);
 assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 const vless=await service.create(machineId,4,{name:'VLESS upgrade',settings:{protocol:'vless',flow:'xtls-rprx-vision',listen:'0.0.0.0',port:10443,server:'node.example.invalid',server_port:10443,server_name:'node.example.invalid',certificate_ref:'main'},member_ids:[f.ids.alice]});
 assert.equal((await service.get(machineId,vless.node_id)).node.settings.protocol,'vless');
 const tables=['node_config_versions','node_instances','source_managed_nodes'];
 const prior=await Promise.all(tables.map(table=>f.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));
 const httpMigration=await readFile(new URL('../../../packages/database/migrations/0109_managed_http.sql',import.meta.url),'utf8');
 await f.db.batch(migrationStatements(httpMigration).map(sql=>f.db.prepare(sql)));
 for(let index=0;index<tables.length;index++)assert.deepEqual((await f.db.prepare('SELECT * FROM '+tables[index]+' ORDER BY rowid').all()).results,prior[index].results);
 assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 const http=await service.create(machineId,5,{name:'HTTP upgrade',settings:{protocol:'http',tls_enabled:false,listen:'127.0.0.1',port:11443,server:'node.example.invalid',server_port:11443},member_ids:[f.ids.alice]});
 assert.equal((await service.get(machineId,http.node_id)).node.settings.protocol,'http');
 const beforeSocks=await Promise.all(tables.map(table=>f.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));
 const socksMigration=await readFile(new URL('../../../packages/database/migrations/0110_managed_socks.sql',import.meta.url),'utf8');
 await f.db.batch(migrationStatements(socksMigration).map(sql=>f.db.prepare(sql)));
 for(let index=0;index<tables.length;index++)assert.deepEqual((await f.db.prepare('SELECT * FROM '+tables[index]+' ORDER BY rowid').all()).results,beforeSocks[index].results);
 assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 const socks=await service.create(machineId,6,{name:'SOCKS upgrade',settings:{protocol:'socks',tls_enabled:false,listen:'127.0.0.1',port:12443,server:'node.example.invalid',server_port:12443},member_ids:[f.ids.alice]});
 assert.equal((await service.get(machineId,socks.node_id)).node.settings.protocol,'socks');
 const beforeAnyTLS=await Promise.all(tables.map(table=>f.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));
 const anytlsMigration=await readFile(new URL('../../../packages/database/migrations/0111_managed_anytls.sql',import.meta.url),'utf8');
 await f.db.batch(migrationStatements(anytlsMigration).map(sql=>f.db.prepare(sql)));
 for(let index=0;index<tables.length;index++)assert.deepEqual((await f.db.prepare('SELECT * FROM '+tables[index]+' ORDER BY rowid').all()).results,beforeAnyTLS[index].results);
 assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 const anytls=await service.create(machineId,7,{name:'AnyTLS upgrade',settings:{protocol:'anytls',listen:'127.0.0.1',port:13443,server:'node.example.invalid',server_port:13443,server_name:'node.example.invalid',certificate_ref:'main',padding_scheme:['stop=2','0=30-30']},member_ids:[f.ids.alice]});
 assert.equal((await service.get(machineId,anytls.node_id)).node.settings.protocol,'anytls');
 const beforeQUIC=await Promise.all(tables.map(table=>f.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));
 const quicMigration=await readFile(new URL('../../../packages/database/migrations/0112_managed_quic.sql',import.meta.url),'utf8');
 await f.db.batch(migrationStatements(quicMigration).map(sql=>f.db.prepare(sql)));
 for(let index=0;index<tables.length;index++)assert.deepEqual((await f.db.prepare('SELECT * FROM '+tables[index]+' ORDER BY rowid').all()).results,beforeQUIC[index].results);
 assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
 let machineRevision=8;
 for(const protocol of ['hysteria2','tuic']) {
  const created=await service.create(machineId,machineRevision,{name:protocol,settings:{protocol,listen:'127.0.0.1',port:14000+machineRevision,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main'},member_ids:[f.ids.alice]});
  assert.equal((await service.get(machineId,created.node_id)).node.settings.protocol,protocol);
  machineRevision++;
 }
 const beforeHysteria=await Promise.all(tables.map(table=>f.db.prepare("SELECT * FROM "+table+" ORDER BY rowid").all()));
 const hysteriaMigration=await readFile(new URL("../../../packages/database/migrations/0113_managed_hysteria.sql",import.meta.url),"utf8");
 await f.db.batch(migrationStatements(hysteriaMigration).map(sql=>f.db.prepare(sql)));
 for(let index=0;index<tables.length;index++)assert.deepEqual((await f.db.prepare("SELECT * FROM "+tables[index]+" ORDER BY rowid").all()).results,beforeHysteria[index].results);
 assert.deepEqual((await f.db.prepare("PRAGMA foreign_key_check").all()).results,[]);
 const legacy=await service.create(machineId,machineRevision,{name:"Hysteria",settings:{protocol:"hysteria",listen:"127.0.0.1",port:15000,server:"node.example.invalid",server_port:443,server_name:"node.example.invalid",certificate_ref:"main",send_bps:9375000,receive_bps:3125000},member_ids:[f.ids.alice]});
 assert.equal((await service.get(machineId,legacy.node_id)).node.settings.protocol,"hysteria");
 const beforeMieru=await Promise.all(tables.map(table=>f.db.prepare("SELECT * FROM "+table+" ORDER BY rowid").all()));
 const mieruMigration=await readFile(new URL("../../../packages/database/migrations/0118_managed_mieru.sql",import.meta.url),"utf8");
 await f.db.batch(migrationStatements(mieruMigration).map(sql=>f.db.prepare(sql)));
 for(let index=0;index<tables.length;index++)assert.deepEqual((await f.db.prepare("SELECT * FROM "+tables[index]+" ORDER BY rowid").all()).results,beforeMieru[index].results);
 assert.deepEqual((await f.db.prepare("PRAGMA foreign_key_check").all()).results,[]);
 const mieru=await service.create(machineId,machineRevision+1,{name:"Mieru",settings:{protocol:"mieru",transport:"udp",listen:"127.0.0.1",port:16000,server:"node.example.invalid",server_port:16000},member_ids:[f.ids.alice]});
 assert.equal((await service.get(machineId,mieru.node_id)).node.settings.protocol,"mieru");
 const beforeNaive=await Promise.all(tables.map(table=>f.db.prepare("SELECT * FROM "+table+" ORDER BY rowid").all()));
 const naiveMigration=await readFile(new URL("../../../packages/database/migrations/0120_managed_naive.sql",import.meta.url),"utf8");
 await f.db.batch(migrationStatements(naiveMigration).map(sql=>f.db.prepare(sql)));
 for(let index=0;index<tables.length;index++)assert.deepEqual((await f.db.prepare("SELECT * FROM "+tables[index]+" ORDER BY rowid").all()).results,beforeNaive[index].results);
 assert.deepEqual((await f.db.prepare("PRAGMA foreign_key_check").all()).results,[]);
 const naive=await service.create(machineId,machineRevision+2,{name:"Naive",settings:{protocol:"naive",listen:"127.0.0.1",port:17000,server:"node.example.invalid",server_port:443,server_name:"node.example.invalid",certificate_ref:"main"},member_ids:[f.ids.alice,f.ids.bob]});
 assert.equal((await service.get(machineId,naive.node_id)).node.settings.protocol,"naive");






});

for(const protocol of ['vmess','vless'] as const) test(protocol+' creates private UUIDs and Agent reconciliation preserves and rotates the right members',async(t)=>{
 const f=await circleFixture(t),machineId=crypto.randomUUID();
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machineId,{name:'VMess'});await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machineId).run();
 const service=new NodeConfigService(f.env,p);
 const created=await service.provisionIdempotent(machineId,1,{name:protocol,settings:{protocol,listen:'127.0.0.1',port:8443,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main'}},crypto.randomUUID());
 const token='pm_'+'f'.repeat(64);await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machineId,await digest(token)).run();
 const initial=(await reconciledSeeds(f.env,token)).nodes[0];
 assert.equal(initial.settings.protocol,protocol);assert.match(initial.members[0].password,/^[a-f0-9-]{36}$/);assert.notEqual(initial.members[0].password,f.ids.alice);assert.equal(JSON.stringify(created).includes(initial.members[0].password),false);
 const share=async(visibility:string)=>{const source=await(await f.request('/sources/'+machineId,'alice')).json();const changed=await f.request('/sources/'+machineId,'alice','PATCH',{name:source.name,record:source.record,status:'active',sharing:{visibility,groups:[],excluded_member_ids:[]}},{'If-Match':`"${source.revision}"`});assert.equal(changed.status,200);};
 await share('circle');const shared=(await reconciledSeeds(f.env,token)).nodes[0];
 const alice=shared.members.find(m=>m.member_id===f.ids.alice)!,bob=shared.members.find(m=>m.member_id===f.ids.bob)!;
 assert.equal(alice.password,initial.members[0].password);assert.match(bob.password,/^[a-f0-9-]{36}$/);assert.notEqual(alice.password,bob.password);
 await share('private');const removed=(await reconciledSeeds(f.env,token)).nodes[0];assert.deepEqual(removed.members,[alice]);
 await share('circle');const rejoined=(await reconciledSeeds(f.env,token)).nodes[0];assert.notEqual(rejoined.members.find(m=>m.member_id===f.ids.bob)!.password,bob.password);assert.equal(rejoined.members.find(m=>m.member_id===f.ids.alice)!.password,alice.password);
});

for(const protocol of ["http","socks","mieru","naive"]) test(protocol+" control plane seals distinct accounts and preserves them on owner updates",async t=>{
 const f=await circleFixture(t),machineId=crypto.randomUUID();
 const principal:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(principal,machineId,{name:'HTTP machine'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machineId).run();
 const service=new NodeConfigService(f.env,principal);
 const settings={protocol,...(protocol==="naive"?{server_name:"node.example.invalid",certificate_ref:"main"}:protocol==="mieru"?{transport:"udp"}:{tls_enabled:false}),listen:'127.0.0.1',port:8080,server:'node.example.invalid',server_port:8080};
 const created=await service.create(machineId,1,{name:'HTTP',settings,member_ids:[f.ids.alice,f.ids.bob]});
 const read=async(revision:number)=>{const row=await f.db.prepare('SELECT config_ciphertext FROM node_config_versions WHERE node_id=? AND revision=?').bind(created.node_id,revision).first<{config_ciphertext:string}>();return privateNodeConfigSchema.parse(JSON.parse(await unseal(f.env.DATA_ENCRYPTION_KEY,row!.config_ciphertext,'node:'+created.node_id+':'+revision)));};
 const original=await read(1);
 assert.equal(original.members.length,2);assert.notEqual(original.members[0].username,original.members[1].username);
 for(const member of original.members){assert(member.username);assert.notEqual(member.username,member.member_id);assert(!JSON.stringify(created).includes(member.username!));assert(!JSON.stringify(created).includes(member.password));}
 await service.update(machineId,created.node_id,2,{name:'Renamed',settings,node_revision:1,member_ids:[f.ids.alice]});
 const next=await read(2);assert.deepEqual(next.members,[original.members.find(m=>m.member_id===f.ids.alice)]);
 const token='pm_'+'d'.repeat(64);
 await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machineId,await digest(token)).run();
 assert.deepEqual((await new AgentConfigService(f.env).read('Bearer '+token)).nodes[0].members,next.members);
 assert.deepEqual((await f.db.prepare('PRAGMA foreign_key_check').all()).results,[]);
});

test('SS2022 control plane seals server keys and preserves or rotates identities with cipher changes',async t=>{
 const f=await circleFixture(t),machineId=crypto.randomUUID();
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machineId,{name:'SS2022'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machineId).run();
 const service=new NodeConfigService(f.env,p);
 const settings={protocol:'shadowsocks',cipher:'2022-blake3-aes-128-gcm',listen:'127.0.0.1',port:8389,server:'example.invalid',server_port:8389};
 const created=await service.create(machineId,1,{name:'SS2022',settings,member_ids:[f.ids.alice,f.ids.bob]});
 const read=async(revision:number)=>{const row=await f.db.prepare('SELECT config_ciphertext FROM node_config_versions WHERE node_id=? AND revision=?').bind(created.node_id,revision).first<{config_ciphertext:string}>();return privateNodeConfigSchema.parse(JSON.parse(await unseal(f.env.DATA_ENCRYPTION_KEY,row!.config_ciphertext,'node:'+created.node_id+':'+revision)));};
 const first=await read(1);assert.equal(atob(first.server_key!).length,16);assert.equal(new Set([first.server_key,...first.members.map(m=>m.password)]).size,3);assert(!JSON.stringify(created).includes(first.server_key!));
 await service.update(machineId,created.node_id,2,{name:'Updated',settings,node_revision:1,member_ids:[f.ids.alice]});
 const second=await read(2);assert.equal(second.server_key,first.server_key);assert.deepEqual(second.members,[first.members.find(m=>m.member_id===f.ids.alice)]);
 await service.update(machineId,created.node_id,3,{name:'256-bit',settings:{...settings,cipher:'2022-blake3-aes-256-gcm'},node_revision:2,member_ids:[f.ids.alice]});
 const third=await read(3);assert.equal(atob(third.server_key!).length,32);assert.equal(atob(third.members[0].password).length,32);assert.notEqual(third.server_key,second.server_key);assert.notEqual(third.members[0].password,second.members[0].password);
 await service.update(machineId,created.node_id,4,{name:"Legacy",settings:{...settings,cipher:"aes-256-gcm"},node_revision:3,member_ids:[f.ids.alice]});
 const legacy=await read(4);assert.equal(legacy.server_key,undefined);assert.match(legacy.members[0].password,/^[a-f0-9]{64}$/);
 await service.update(machineId,created.node_id,5,{name:"Back to SS2022",settings,node_revision:4,member_ids:[f.ids.alice]});
 const restored=await read(5);assert.equal(atob(restored.server_key!).length,16);assert.notEqual(restored.server_key,first.server_key);assert.notEqual(restored.members[0].password,first.members[0].password);
});

for(const protocol of ['hysteria','hysteria2'] as const) test(protocol+' obfuscation keys are private, retained through edits and rotated after disable',async t=>{
 const f=await circleFixture(t),machineId=crypto.randomUUID();
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machineId,{name:'obfs'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machineId).run();
 const service=new NodeConfigService(f.env,p),settings={protocol,listen:'127.0.0.1',port:443,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main',obfs_enabled:true};
 const created=await service.create(machineId,1,{name:'obfs',settings,member_ids:[p.id]});
 const read=async()=>{const row=await f.db.prepare('SELECT revision,config_ciphertext FROM node_config_versions WHERE node_id=? ORDER BY revision DESC LIMIT 1').bind(created.node_id).first<{revision:number;config_ciphertext:string}>();return privateNodeConfigSchema.parse(JSON.parse(await unseal(f.env.DATA_ENCRYPTION_KEY,row!.config_ciphertext,`node:${created.node_id}:${row!.revision}`)));};
 const original=await read();assert.match(original.obfs_password!,/^[a-f0-9]{64}$/);assert(!JSON.stringify(created).includes(original.obfs_password!));
 const update=async(enabled:boolean)=>{const current=await service.get(machineId,created.node_id);await service.updateFromSharing(machineId,created.node_id,current.machine_revision,{name:'changed',settings:{...settings,obfs_enabled:enabled},node_revision:current.node.revision});};
 await update(true);assert.equal((await read()).obfs_password,original.obfs_password);
 await update(false);assert.equal((await read()).obfs_password,undefined);
 await update(true);assert.notEqual((await read()).obfs_password,original.obfs_password);
 assert(!JSON.stringify(await service.get(machineId,created.node_id)).includes('obfs_password'));
});

for(const protocol of ['hysteria','hysteria2'] as const) test(protocol+' disabled obfuscation retains the legacy Agent payload',async t=>{
 const f=await circleFixture(t),machineId=crypto.randomUUID();
 const p:Principal={id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machineId,{name:'legacy'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machineId).run();
 await new NodeConfigService(f.env,p).create(machineId,1,{name:'legacy',settings:{protocol,listen:'127.0.0.1',port:443,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main',obfs_enabled:false},member_ids:[p.id]});
 const token='pm_'+'d'.repeat(64);
 await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machineId,await digest(token)).run();
 const delivered=await new AgentConfigService(f.env).read('Bearer '+token);
 assert(!JSON.stringify(delivered).includes('obfs_'));
});

for (const protocol of ['hysteria', 'hysteria2'] as const) test(protocol + ' public hopping metadata stays outside the Agent listener payload', async t => {
 const f = await circleFixture(t), machineId = crypto.randomUUID();
 const p: Principal = {id:f.ids.alice,role:'member',kind:'session',hash:await digest(f.cookies.alice.split('=')[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machineId,{name:'hopping'});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machineId).run();
 const service = new NodeConfigService(f.env,p);
 const created = await service.create(machineId,1,{name:'hopping',settings:{protocol,listen:'127.0.0.1',port:443,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main',ports:'10000-10010,20000',hop_interval:10},member_ids:[p.id]});
 const current = await service.get(machineId,created.node_id);
 assert(current.node.settings.protocol === 'hysteria' || current.node.settings.protocol === 'hysteria2');
 assert.equal(current.node.settings.ports,'10000-10010,20000');
 assert.equal(current.node.settings.hop_interval,10);
 const token = 'pm_'+'d'.repeat(64);
 await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machineId,await digest(token)).run();
 const delivered = JSON.stringify(await new AgentConfigService(f.env).read('Bearer '+token));
 assert(!delivered.includes('"ports"'));
 assert(!delivered.includes('hop_interval'));
 assert(delivered.includes('"port":443'));
});

test("TUIC options update once, reach the Agent and preserve existing member credentials",async(t)=>{
 const f=await circleFixture(t),machineId=crypto.randomUUID();
 const p:Principal={id:f.ids.alice,role:"member",kind:"session",hash:await digest(f.cookies.alice.split("=")[1]),created_at:100};
 await new MachineRepository(f.db).create(p,machineId,{name:"TUIC options"});
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machineId).run();
 const service=new NodeConfigService(f.env,p),settings={protocol:"tuic",listen:"127.0.0.1",port:18443,server:"node.invalid",server_port:443,server_name:"node.invalid",certificate_ref:"main"};
 const created=await service.provisionIdempotent(machineId,1,{name:"TUIC",settings},crypto.randomUUID());
 const token="pm_"+"9".repeat(64);await f.db.prepare("INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)").bind(crypto.randomUUID(),machineId,await digest(token)).run();
 const agent=new AgentConfigService(f.env),before=(await agent.read("Bearer "+token)).nodes[0]!;
 await service.updateFromSharing(machineId,created.node_id,2,{name:"TUIC",settings:{...settings,alpn:["palsproxy-test","h3"],udp_relay_mode:"quic",congestion_control:"bbr"},node_revision:1});
 const after=(await agent.read("Bearer "+token)).nodes[0]!;
 assert.deepEqual(after.members,before.members);assert.equal(after.revision,2);
 assert.equal(after.settings.protocol,"tuic");if(after.settings.protocol!=="tuic")throw Error();
 assert.deepEqual(after.settings.alpn,["palsproxy-test","h3"]);assert.equal(after.settings.udp_relay_mode,"quic");
 const detail=await service.get(machineId,created.node_id);assert.deepEqual(detail.node.settings,after.settings);
 await assert.rejects(()=>service.updateFromSharing(machineId,created.node_id,3,{name:"TUIC",settings:{...settings,udp_relay_mode:"tcp"},node_revision:2}),{code:"invalid_input"});
 assert.deepEqual((await agent.read("Bearer "+token)).nodes[0],after);
});
