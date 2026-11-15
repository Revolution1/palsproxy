import test from 'node:test';
import assert from 'node:assert/strict';
import {parse,stringify} from 'yaml';
import {manualNodeSchema,manualNodeEditSchema,manualNodeSettingsSchema} from '@palsproxy/contracts';
import {parseSubscription} from '../src/import.ts';
import {renderMihomo,renderRedactedMihomo} from '../src/render.ts';
const credential='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
for(const flow of ['', 'xtls-rprx-vision'] as const) test('VLESS TLS preserves UUID and flow through URI, Clash and redacted output: '+flow,()=>{
 const input={name:'VLESS TLS',protocol:'vless',server:'node.example.invalid',port:443,password:credential,flow,sni:'tls.example.invalid',alpn:[],udp:true};
 const node=manualNodeSchema.parse(input),entry={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node};
 const output=renderMihomo([entry]),proxy=parse(output).proxies[0];
 assert.equal(proxy.uuid,credential);assert.equal(proxy.password,undefined);assert.equal(proxy.tls,true);assert.equal(proxy.flow,flow);
 assert.equal(proxy.alterId,undefined);assert.equal(proxy.cipher,undefined);
 assert.deepEqual({...parseSubscription(output).nodes[0],name:input.name},node);
 const uri=`vless://${credential}@${input.server}:443?security=tls&type=tcp&encryption=none&sni=${input.sni}&flow=${flow}#VLESS%20TLS`;
 assert.deepEqual(parseSubscription(uri).nodes[0],node);
 const preview=renderRedactedMihomo([entry]);
 assert.equal(preview.includes(credential),false);assert.equal(preview.includes(input.server),false);assert.equal(parse(preview).proxies[0].flow,flow);
 for(const change of [{tls:false},{network:'grpc','grpc-opts':{'grpc-service-name':'invalid/name'}},{flow:'unknown'},{'skip-cert-verify':true},{password:'extra secret'},{'reality-opts':{}}])assert.throws(()=>parseSubscription(stringify({proxies:[{...proxy,...change}]})));
 for(const suffix of ['&security=tls','&fp=chrome','&allowInsecure=1'])assert.throws(()=>parseSubscription(uri.replace('#VLESS%20TLS',suffix)));
 for(const [from,to] of [['security=tls','security=reality'],['type=tcp','type=unmodeled'],['encryption=none','encryption=unsupported']])assert.throws(()=>parseSubscription(uri.replace(from,to)));
 const {password,...publicSettings}=node;
 assert.equal(manualNodeSettingsSchema.safeParse(publicSettings).success,true);
 assert.equal(manualNodeSettingsSchema.safeParse(node).success,false);
 assert.equal(manualNodeEditSchema.safeParse(publicSettings).success,true);
 assert.equal(manualNodeEditSchema.safeParse({...node,password:'not-a-uuid'}).success,false);
});

for (const flow of ['', 'xtls-rprx-vision'] as const) test('VLESS Reality preserves public transport settings and redacts previews: '+flow,()=>{
 const publicKey=Buffer.alloc(32,23).toString('base64url');
 const node=manualNodeSchema.parse({name:'Reality',protocol:'vless',server:'node.example.invalid',port:443,password:credential,flow,sni:'target.example.invalid',security:'reality',reality_public_key:publicKey,reality_short_id:'0123456789abcdef',client_fingerprint:'chrome'});
 const entry={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node};
 const output=renderMihomo([entry]),proxy=parse(output).proxies[0];
 assert.equal(proxy['reality-opts']['public-key'],publicKey);
 assert.equal(proxy['reality-opts']['short-id'],'0123456789abcdef');
 assert.equal(proxy['client-fingerprint'],'chrome');
 assert.deepEqual({...parseSubscription(output).nodes[0],name:node.name},node);
 const uri=`vless://${credential}@node.example.invalid:443?security=reality&type=tcp&encryption=none&sni=target.example.invalid&pbk=${publicKey}&sid=0123456789abcdef&fp=chrome&flow=${flow}#Reality`;
 assert.deepEqual(parseSubscription(uri).nodes[0],node);
 const preview=renderRedactedMihomo([entry]);
 for(const value of [publicKey,credential,'0123456789abcdef','target.example.invalid'])assert(!preview.includes(value));
 assert.equal(parse(preview).proxies[0]['client-fingerprint'],'chrome');
 const {password,...settings}=node;
 assert(manualNodeSettingsSchema.safeParse(settings).success);
 assert(manualNodeEditSchema.safeParse(settings).success);
 for(const change of [{security:'tls'},{network:'ws',ws_path:'/'},{reality_public_key:undefined},{reality_public_key:'private-secret'},{reality_public_key:'A'.repeat(42)+'B'},{reality_short_id:'abc'},{client_fingerprint:'unsupported'},{reality_private_key:publicKey}]) {
  assert(!manualNodeSchema.safeParse({...node,...change}).success);
  assert(!manualNodeEditSchema.safeParse({...settings,...change}).success);
 }
 for(const change of [{'reality-opts':{'private-key':publicKey}},{'reality-opts':{'public-key':publicKey,'short-id':'xyz'}},{'client-fingerprint':'unsupported'}])assert.throws(()=>parseSubscription(stringify({proxies:[{...proxy,...change}]})));
 const noShortID=parseSubscription(uri.replace('&sid=0123456789abcdef','')).nodes[0];
 assert.equal(noShortID.protocol,'vless');
 const defaults=parseSubscription(uri.replace('&sid=0123456789abcdef','').replace('&fp=chrome','')).nodes[0];
 assert.equal(parse(renderMihomo([{...entry,node:defaults}])).proxies[0]['client-fingerprint'],'chrome');
});
