import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { projectManagedNode } from '../src/managed.ts';
import { renderMihomo } from '../src/render.ts';

function fixture(){
 const alice=crypto.randomUUID(),bob=crypto.randomUUID(),node=crypto.randomUUID(),machine=crypto.randomUUID();
 return {alice,bob,input:{source_id:crypto.randomUUID(),node_id:node,machine_id:machine,revision:2,name:'Private TLS',config:{node_id:node,machine_id:machine,revision:2,settings:{protocol:'trojan',listen:'0.0.0.0',port:8443,server:'public.example.invalid',server_port:443,server_name:'tls.example.invalid',certificate_ref:'local-only'},members:[{member_id:alice,password:'a'.repeat(64)},{member_id:bob,password:'b'.repeat(64)}]}}};
}

test('managed projection isolates member credentials and uses client connection settings',()=>{
 const {alice,bob,input}=fixture(),before=JSON.stringify(input);
 const a=projectManagedNode(input,alice)!,b=projectManagedNode(input,bob)!;
 assert.equal(a.node.password,'a'.repeat(64));assert.equal(b.node.password,'b'.repeat(64));
 assert.equal(a.node.server,'public.example.invalid');assert.equal(a.node.port,443);
 assert.equal(a.node_id,b.node_id);assert.equal(a.source_id,b.source_id);
 const yaml=renderMihomo([a]),output=parse(yaml);
 assert.equal(output.proxies[0].password,'a'.repeat(64));
 assert.equal(output.proxies[0].sni,'tls.example.invalid');
 // Match the listener as an address, not a substring of the private route 10.0.0.0/8.
 assert.doesNotMatch(yaml,/(?:^|[^\d.])0\.0\.0\.0(?:$|[^\d.])/);
 for(const forbidden of ['b'.repeat(64),alice,bob,input.machine_id,'local-only','8443','certificate_ref','members'])assert.equal(yaml.includes(forbidden),false);
 assert.equal(JSON.stringify(input),before);
 assert.equal(projectManagedNode(input,crypto.randomUUID()),null);
 input.config.members=input.config.members.filter(m=>m.member_id!==alice);
 assert.equal(projectManagedNode(input,alice),null);
 assert.equal(projectManagedNode(input,bob)!.node.password,'b'.repeat(64));
});

test('managed projection rejects mismatched identity/version without exposing configuration',()=>{
 const {alice,input}=fixture();
 for(const changed of [{...input,node_id:crypto.randomUUID()},{...input,machine_id:crypto.randomUUID()},{...input,revision:1},{...input,config:{...input.config,members:[input.config.members[0],input.config.members[0]]}}]){
  assert.throws(()=>projectManagedNode(changed,alice),error=>error instanceof Error&&error.message==='invalid_managed_projection'&&!error.message.includes('a'.repeat(64)));
 }
 assert.throws(()=>projectManagedNode(input,'not-a-member-id'));
});

test('managed Shadowsocks exports only the requesting member credential for each AEAD cipher',()=>{
 const {alice,bob,input}=fixture();
 for(const cipher of ['aes-128-gcm','aes-256-gcm','chacha20-ietf-poly1305']){
  const settings={protocol:'shadowsocks',listen:'0.0.0.0',port:8388,server:'public.example.invalid',server_port:8388,cipher};
  const source={...input,config:{...input.config,settings}};
  const node=projectManagedNode(source,alice)!;
  const text=renderMihomo([node]), output=parse(text).proxies[0];
  assert.equal(output.type,'ss');assert.equal(output.cipher,cipher);assert.equal(output.password,'a'.repeat(64));
  assert.equal(output.sni,undefined);assert.equal(text.includes('b'.repeat(64)),false);
  assert.equal(projectManagedNode(source,bob)!.node.password,'b'.repeat(64));
  assert.equal(projectManagedNode(source,crypto.randomUUID()),null);
  assert.throws(()=>projectManagedNode({...source,config:{...source.config,settings:{...settings,certificate_ref:'main'}}},alice));
 }
});

test('managed SOCKS projection uses only requesting member credentials and preserves TLS and UDP',()=>{
 const {alice,bob,input}=fixture();
 for(const secure of [false,true]) {
  const settings={protocol:'socks',listen:'127.0.0.1',port:1080,server:'public.example.invalid',server_port:1080,tls_enabled:secure,...(secure?{server_name:'public.example.invalid',certificate_ref:'main'}:{})};
  const config={...input.config,settings,members:input.config.members.map((member,index)=>({...member,username:'opaque-socks-user-'+index}))};
  const projected=projectManagedNode({...input,config},alice)!;
  const text=renderMihomo([projected]),proxy=parse(text).proxies[0];
  assert.equal(proxy.type,'socks5');assert.equal(proxy.username,'opaque-socks-user-0');
  assert.equal(proxy.password,'a'.repeat(64));assert.equal(proxy.tls,secure);assert.equal(proxy.udp,true);
  assert(!text.includes(bob));assert(!text.includes('opaque-socks-user-1'));assert(!text.includes('b'.repeat(64)));
  if(secure)assert.throws(()=>projectManagedNode({...input,config:{...config,settings:{...settings,server_name:'other.example.invalid'}}},alice));
 }
});

test('managed WebSocket projection follows the actual listener pathname without rewriting stored settings',()=>{
 const {alice,input}=fixture();const original={...input,config:{...input.config,settings:{...input.config.settings,network:'ws',ws_path:'/proxy?mode=client',ws_host:'ws.example.invalid'}}},before=JSON.stringify(original);
 const projected=projectManagedNode(original,alice)!;assert(projected.node.protocol==='trojan');assert.equal(projected.node.ws_path,'/proxy');assert.equal(JSON.stringify(original),before);
 const proxy=parse(renderMihomo([projected])).proxies[0];assert.equal(proxy['ws-opts'].path,'/proxy');assert.equal(proxy['ws-opts'].headers.Host,'ws.example.invalid');
});
