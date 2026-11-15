import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'yaml';
import {manualNodeSchema,manualNodeEditSchema,manualNodeSettingsSchema,privateNodeConfigSchema} from '@palsproxy/contracts';
import {parseSubscription} from '../src/import.ts';
import {renderMihomo,renderRedactedMihomo} from '../src/render.ts';
import {projectManagedNode} from '../src/managed.ts';

for(const protocol of ['hysteria','hysteria2','tuic'] as const) {
 test(protocol+' import, private projection and redaction',()=>{
  const identity=crypto.randomUUID();
  const credentials=protocol==='tuic'?identity+':secret%40value':'secret%40value';
  const uri=protocol==='hysteria'?'hysteria://node.example.invalid:443?sni=tls.example.invalid&auth=secret%40value&upmbps=25&downmbps=75#Friends':protocol+'://'+credentials+'@node.example.invalid:443?sni=tls.example.invalid#Friends';
  const node=parseSubscription(uri).nodes[0];
  assert.equal(node.protocol,protocol);
  assert.equal(node.password,'secret@value');
  const source=crypto.randomUUID(),id=crypto.randomUUID(),machine=crypto.randomUUID(),member=crypto.randomUUID();
  const item={source_id:source,node_id:id,node};
  const rendered=renderMihomo([item]);
  const proxy=parse(rendered).proxies[0];
  assert.equal(proxy.type,protocol);
  assert.equal(proxy['skip-cert-verify'],false);
  if(node.protocol==='hysteria'||node.protocol==='tuic'){const defaults=parse(renderMihomo([{...item,node:{...node,alpn:[]}}])).proxies[0];assert.deepEqual(defaults.alpn,node.protocol==='hysteria'?['hysteria']:['h3']);}
  assert.deepEqual({...parseSubscription(rendered).nodes[0],name:node.name},node);
  const redacted=renderRedactedMihomo([item]);
  for(const secret of ['secret@value',identity,'node.example.invalid','tls.example.invalid'])assert(!redacted.includes(secret));
  const {password,...connection}=node;
  const settings=connection.protocol==='tuic'?(({uuid,...rest})=>rest)(connection):connection;
  assert(manualNodeSettingsSchema.safeParse(settings).success);
  assert.equal(manualNodeEditSchema.parse(settings).password,undefined);
  const config=privateNodeConfigSchema.parse({node_id:id,machine_id:machine,revision:1,settings:{protocol,listen:'127.0.0.1',port:443,server:'node.example.invalid',server_port:443,server_name:'tls.example.invalid',certificate_ref:'main'},members:[{member_id:member,password:'a'.repeat(64),...(protocol==='tuic'?{uuid:identity}:{})}]});
  const input={source_id:source,node_id:id,machine_id:machine,revision:1,name:'Managed',config};
  assert.equal(projectManagedNode(input,member)?.node.protocol,protocol);
  if(protocol==='hysteria'){assert.equal(proxy.up,'25 Mbps');assert.equal(proxy.down,'75 Mbps');assert.equal(proxy['auth-str'],'secret@value');for(const rate of ['0','0.01','1000001'])assert.throws(()=>parseSubscription(uri.replace('upmbps=25','upmbps='+rate)));}
  assert.equal(projectManagedNode(input,crypto.randomUUID()),null);
  assert.throws(()=>parseSubscription(uri.replace('#Friends','&insecure=1#Friends')));
  assert.throws(()=>parseSubscription(uri.replace('?sni=','?sni=other.invalid&sni=')));
  if(protocol==='tuic')assert(!privateNodeConfigSchema.safeParse({...config,members:[{...config.members[0],uuid:member}]}).success);
 });
}

test('Hysteria2 Salamander round-trips and redacts the independent secret',()=>{
 const uri='hysteria2://auth@node.example.invalid:443?obfs=salamander&obfs-password=obfs%40private&sni=tls.example.invalid';
 const node=parseSubscription(uri).nodes[0];assert.equal(node.protocol,'hysteria2');if(node.protocol!=='hysteria2')return;
 assert.equal(node.obfs_enabled,true);assert.equal(node.obfs_password,'obfs@private');
 const item={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node};
 const text=renderMihomo([item]);assert.equal(parse(text).proxies[0]['obfs-password'],'obfs@private');assert.deepEqual({...parseSubscription(text).nodes[0],name:node.name},node);
 assert(!renderRedactedMihomo([item]).includes('obfs@private'));
 const {password,obfs_password,...settings}=node;assert(manualNodeSettingsSchema.safeParse(settings).success);assert(!manualNodeSettingsSchema.safeParse(node).success);
 for(const value of [uri.replace('salamander','unknown'),uri.replace('&obfs-password=obfs%40private',''),uri.replace('obfs=salamander&','')])assert.throws(()=>parseSubscription(value));
});


test("legacy Hysteria2 input normalization preserves its pre-obfuscation shape",()=>{const legacy={name:"legacy",protocol:"hysteria2",server:"node.example.invalid",port:443,password:"auth",sni:"node.example.invalid",alpn:[],udp:true};assert.deepEqual(manualNodeSchema.parse(legacy),legacy);assert(!("obfs_enabled" in parseSubscription("hy2://auth@node.example.invalid:443").nodes[0]));});

test('Hysteria XPlus URI and Clash preserve the independent secret and old input shape',()=>{
 const uri='hysteria://node.example.invalid:443?auth=auth&obfs=xplus&obfsParam=xplus%40private';
 const node=parseSubscription(uri).nodes[0];assert.equal(node.protocol,'hysteria');if(node.protocol!=='hysteria')return;
 assert.equal(node.obfs_password,'xplus@private');
 const item={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node},text=renderMihomo([item]);assert.equal(parse(text).proxies[0].obfs,'xplus@private');
 assert.deepEqual({...parseSubscription(text).nodes[0],name:node.name},node);assert(!renderRedactedMihomo([item]).includes('xplus@private'));
 const {password,obfs_password,...settings}=node;assert(manualNodeSettingsSchema.safeParse(settings).success);assert(!manualNodeSettingsSchema.safeParse(node).success);
 for(const invalid of [uri.replace('xplus&','salamander&'),uri.replace('&obfsParam=xplus%40private',''),uri.replace('obfs=xplus&','')])assert.throws(()=>parseSubscription(invalid));
 const plain=uri.replace('&obfs=xplus&obfsParam=xplus%40private','');assert.deepEqual(parseSubscription(plain).nodes,parseSubscription(plain+'&obfs=').nodes);assert(!('obfs_enabled' in parseSubscription(plain).nodes[0]));
});

for(const protocol of ['hysteria','hysteria2'] as const)test(protocol+' port sets round-trip, redact and retain legacy absence',()=>{
 const uri=protocol==='hysteria'?'hysteria://node.example.invalid:443?auth=secret&mport=10000-10002,20000':'hy2://secret@node.example.invalid:443?mport=10000-10002,20000';
 const node=parseSubscription(uri).nodes[0];assert(node.protocol===protocol);assert.equal(node.ports,'10000-10002,20000');
 const item={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node:{...node,hop_interval:5}};
 const text=renderMihomo([item]);const proxy=parse(text).proxies[0];assert.equal(proxy.ports,node.ports);assert.equal(proxy['hop-interval'],5);
 assert.deepEqual({...parseSubscription(text).nodes[0],name:node.name},item.node);
 assert(!renderRedactedMihomo([item]).includes('10000-10002,20000'));
 for(const ports of ['0','65536','3-2','1-65536','1,,2','-3','1;2','1-2-3','1, 2'])assert.throws(()=>parseSubscription(uri.replace('10000-10002,20000',ports)));
 assert.equal(parseSubscription(uri.replace('10000-10002,20000','1-65535')).nodes.length,1);
 assert(!('ports' in parseSubscription(uri.replace('&mport=10000-10002,20000','').replace('?mport=10000-10002,20000','')).nodes[0]));
 if(protocol==='hysteria2')assert.throws(()=>parseSubscription(text.replace('hop-interval: 5','hop-interval: 1')));
});
test('Hysteria2 authority port sets preserve IPv6 and encoded credentials',()=>{
 const node=parseSubscription('hy2://user%3Apass@[2001:db8::1]:10000-10002,20000/?sni=tls.example.invalid').nodes[0];
 assert.equal(node.protocol,'hysteria2');if(node.protocol!=='hysteria2')return;
 assert.equal(node.server,'2001:db8::1');assert.equal(node.password,'user:pass');assert.equal(node.ports,'10000-10002,20000');assert.equal(node.port,10000);
 assert.throws(()=>parseSubscription('hy2://secret@node.example.invalid:1000-2000?mport=3000'));
});

test('Mihomo port sets enforce the client range-count boundary', async () => {
 const {portSetSchema} = await import('../../contracts/src/hysteria-ports.ts');
 assert(portSetSchema.safeParse(Array.from({length:28},(_,i)=>String(i+1)).join(',')).success);
 assert(!portSetSchema.safeParse(Array.from({length:29},(_,i)=>String(i+1)).join(',')).success);
});
