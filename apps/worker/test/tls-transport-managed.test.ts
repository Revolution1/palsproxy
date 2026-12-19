import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'yaml';
import {circleFixture} from './fixtures/circle.ts';
import {AgentConfigService} from '../src/services/agent-configs.ts';
import {digest} from '../src/services/setup.ts';
import {reconciledSeeds} from "./fixtures/managed-seeds.ts";
import {projectManagedNode} from '../../../packages/subscriptions/src/managed.ts';
import {renderMihomo} from '../../../packages/subscriptions/src/render.ts';
import {renderSingBox} from '../../../packages/subscriptions/src/sing-box.ts';

for(const transport of ['grpc','grpc-path','httpupgrade','xhttp','h2','h2-hosts'] as const)for(const protocol of ['trojan','vmess','vless'])test(`${protocol} ${transport} API preserves transport through private Agent config and isolated client projection`,async t=>{
 const f=await circleFixture(t,{runtime:true});
 const response=await f.request('/machines','alice','POST',{name:'gRPC lifecycle'});
 assert.equal(response.status,201);const machine=await response.json();
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine.id).run();
 const settings={protocol,listen:'127.0.0.1',port:8443,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main',network:transport==='grpc-path'?'grpc':transport==='h2-hosts'?'h2':transport,...(transport.startsWith('grpc')?{grpc_service_name:transport==='grpc-path'?'/friends/nested/Stream|MultiStream':'palsproxy.api'}:transport.startsWith('h2')?{h2_path:'/h2-api',...(transport==='h2-hosts'?{h2_hosts:['h2.example.invalid','other.example.invalid']}:{h2_host:'h2.example.invalid'})}:transport==='xhttp'?{xhttp_path:'/xhttp-api',xhttp_host:'xhttp.example.invalid',xhttp_mode:'packet-up'}:{httpupgrade_path:'/palsproxy-api',httpupgrade_host:'upgrade.example.invalid'})};
 const createdResponse=await f.request(`/machines/${machine.id}/nodes`,'alice','POST',{name:'gRPC',settings},{'If-Match':'"1"'});
 assert.equal(createdResponse.status,201,await createdResponse.clone().text());const created=await createdResponse.json();
 assert.equal((await f.request(`/machines/${machine.id}/nodes/${created.node_id}`,'bob')).status,404);
 const token='pm_'+'c'.repeat(64);
 await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machine.id,await digest(token)).run();
 const read=()=>reconciledSeeds(f.env,token);
 const wire=await read(),config=wire.nodes[0];
 assert(config.settings.protocol==='trojan'||config.settings.protocol==='vmess'||config.settings.protocol==='vless');
 assert.equal(config.settings.network,transport==='grpc-path'?'grpc':transport==='h2-hosts'?'h2':transport);if(transport.startsWith('grpc'))assert.equal(config.settings.grpc_service_name,transport==='grpc-path'?'/friends/nested/Stream|MultiStream':'palsproxy.api');else if(transport.startsWith('h2')){assert.equal(config.settings.h2_path,'/h2-api');if(transport==='h2-hosts')assert.deepEqual(config.settings.h2_hosts,['h2.example.invalid','other.example.invalid']);else assert.equal(config.settings.h2_host,'h2.example.invalid');}else if(transport==='xhttp'){assert.equal(config.settings.xhttp_path,'/xhttp-api');assert.equal(config.settings.xhttp_mode,'packet-up');}else {assert.equal(config.settings.httpupgrade_path,'/palsproxy-api');assert.equal(config.settings.httpupgrade_host,'upgrade.example.invalid');}
 const input={source_id:machine.id,node_id:created.node_id,machine_id:machine.id,revision:config.revision,name:'gRPC',config};
 const projected=projectManagedNode(input,f.ids.alice);assert(projected);
 assert.equal(projectManagedNode(input,f.ids.bob),null);
 const unsupportedMihomo=(transport==='xhttp'&&protocol!=='vless')||(transport.startsWith('h2')&&(protocol==='trojan'||protocol==='vless'));
 if(unsupportedMihomo)assert.throws(()=>renderMihomo([projected]));
 const proxy=unsupportedMihomo?undefined:parse(renderMihomo([projected])).proxies[0];
 if(transport==='grpc-path')assert.throws(()=>renderSingBox([projected]));
 if(transport==='xhttp'){assert.throws(()=>renderSingBox([projected]));if(!unsupportedMihomo){assert.equal(proxy['xhttp-opts'].mode,'packet-up');assert.equal(proxy['xhttp-opts'].path,'/xhttp-api');}}
 const stream=(transport==='xhttp'||transport==='grpc-path')?undefined:JSON.parse(renderSingBox([projected])).outbounds.find((v:{type:string})=>v.type===protocol).transport;
 if(transport.startsWith('grpc')){assert.equal(proxy['grpc-opts']['grpc-service-name'],transport==='grpc-path'?'/friends/nested/Stream':'palsproxy.api');if(stream)assert.equal(stream.service_name,'palsproxy.api');}else if(transport==='httpupgrade'){assert.equal(proxy['ws-opts']['v2ray-http-upgrade'],true);assert.equal(proxy['ws-opts'].path,'/palsproxy-api');assert.equal(stream.type,'httpupgrade');assert.equal(stream.path,'/palsproxy-api');}
 if(transport.startsWith('h2')){assert.equal(stream.type,'http');assert.equal(stream.path,'/h2-api');if(!unsupportedMihomo){assert.equal(proxy.network,'h2');assert.deepEqual(proxy['h2-opts'].host,transport==='h2-hosts'?['h2.example.invalid','other.example.invalid']:['h2.example.invalid']);}}
 const detail=await(await f.request(`/machines/${machine.id}/nodes/${created.node_id}`,'alice')).json();
 const put=(next:unknown)=>f.request(`/machines/${machine.id}/nodes/${created.node_id}`,'alice','PUT',{name:'gRPC',node_revision:detail.node.revision,settings:next},{'If-Match':`"${detail.machine_revision}"`});
 for(const invalid of [...(transport.startsWith('grpc')?[{...settings,grpc_service_name:''}]:[]),{...settings,ws_path:'/'},{...settings,...(transport.startsWith('grpc')?{grpc_service_name:null}:transport==='xhttp'?{xhttp_mode:null}:transport.startsWith('h2')?{h2_path:null}:{httpupgrade_path:null})},{...settings,network:'tcp'}])assert.equal((await put(invalid)).status,400);
 assert.equal((await read()).revision,wire.revision);
 const {grpc_service_name,httpupgrade_path,httpupgrade_host,xhttp_path,xhttp_host,xhttp_mode,h2_path,h2_host,h2_hosts,...tcp}={grpc_service_name:undefined,httpupgrade_path:undefined,httpupgrade_host:undefined,xhttp_path:undefined,xhttp_host:undefined,xhttp_mode:undefined,h2_path:undefined,h2_host:undefined,h2_hosts:undefined,...settings};
 const changed=await put({...tcp,network:'tcp'});assert.equal(changed.status,200,await changed.clone().text());
 const updated=await read();assert(updated.nodes[0].settings.protocol==='trojan'||updated.nodes[0].settings.protocol==='vmess'||updated.nodes[0].settings.protocol==='vless');assert.equal(updated.nodes[0].settings.network,'tcp');assert.equal(updated.nodes[0].settings.grpc_service_name,undefined);assert.equal(updated.nodes[0].settings.httpupgrade_path,undefined);assert.equal(updated.nodes[0].settings.httpupgrade_host,undefined);assert.equal(updated.nodes[0].settings.xhttp_path,undefined);assert.equal(updated.nodes[0].settings.xhttp_host,undefined);assert.equal(updated.nodes[0].settings.xhttp_mode,undefined);assert.equal(updated.nodes[0].settings.h2_path,undefined);assert.equal(updated.nodes[0].settings.h2_host,undefined);assert.equal(updated.nodes[0].settings.h2_hosts,undefined);
 assert.equal(updated.nodes[0].members[0].password,config.members[0].password);
});

for(const protocol of ['vmess','vless'])test(`${protocol} plaintext and TLS switches preserve member identity and certificate admission`,async t=>{
 const f=await circleFixture(t,{runtime:true});
 const machine=await(await f.request('/machines','alice','POST',{name:'No TLS lifecycle'})).json();
 await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine.id).run();
 const settings={protocol,listen:'127.0.0.1',port:8080,server:'node.example.invalid',server_port:80,security:'none',network:'ws',ws_path:'/plain'};
 for(const extra of [{certificate_ref:'main'},{server_name:'node.example.invalid'},{flow:'xtls-rprx-vision'}])assert.equal((await f.request(`/machines/${machine.id}/nodes`,'alice','POST',{name:'Plain',settings:{...settings,...extra}},{'If-Match':'"1"'})).status,400);
 const response=await f.request(`/machines/${machine.id}/nodes`,'alice','POST',{name:'Plain',settings},{'If-Match':'"1"'});assert.equal(response.status,201,await response.clone().text());const created=await response.json();
 const token='pm_'+'c'.repeat(64);await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),machine.id,await digest(token)).run();
 const read=()=>reconciledSeeds(f.env,token);
 const initial=await read(),config=initial.nodes[0];assert(config.settings.protocol==='vmess'||config.settings.protocol==='vless');assert.equal(config.settings.security,'none');assert.equal(config.issued_certificate,undefined);
 const certs=await(await f.request(`/machines/${machine.id}/certificates`,'alice')).json();assert(!certs.items.some((c:{node_id:string})=>c.node_id===created.node_id));
 const projected=projectManagedNode({source_id:machine.id,node_id:created.node_id,machine_id:machine.id,revision:config.revision,name:'Plain',config},f.ids.alice);assert(projected);
 assert.equal(parse(renderMihomo([projected])).proxies[0].tls,false);
 const update=async(settings:unknown)=>{const d=await(await f.request(`/machines/${machine.id}/nodes/${created.node_id}`,'alice')).json();return f.request(`/machines/${machine.id}/nodes/${created.node_id}`,'alice','PUT',{name:'Plain',node_revision:d.node.revision,settings},{'If-Match':`"${d.machine_revision}"`});};
 assert.equal((await update({...settings,security:'tls',server_name:'node.example.invalid',certificate_ref:'main'})).status,200);
 const tlsWire=(await read()).nodes[0];assert(tlsWire.settings.protocol==='vmess'||tlsWire.settings.protocol==='vless');assert.equal(tlsWire.settings.security,undefined);assert.equal(tlsWire.members[0].password,config.members[0].password);
 assert.equal((await update(settings)).status,200);
 const restored=(await read()).nodes[0];assert(restored.settings.protocol==='vmess'||restored.settings.protocol==='vless');assert.equal(restored.settings.security,'none');assert.equal(restored.members[0].password,config.members[0].password);
});
