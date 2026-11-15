import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'yaml';
import {manualNodeEditSchema,manualNodeSettingsSchema} from '@palsproxy/contracts';
import {parseSubscription} from '../src/import.ts';
import {renderMihomo,renderRedactedMihomo} from '../src/render.ts';

test('AnyTLS URI and Clash round trip with verified TLS and credential redaction',()=>{
 const input='anytls://secret%40value@node.example.invalid:443?sni=tls.example.invalid&insecure=0#Friends';
 const node=parseSubscription(input).nodes[0];
 assert.equal(node.protocol,'anytls');assert.equal(node.password,'secret@value');
 const item={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node};
 const text=renderMihomo([item]),proxy=parse(text).proxies[0];
 assert.equal(proxy.type,'anytls');assert.equal(proxy.sni,'tls.example.invalid');assert.equal(proxy['skip-cert-verify'],false);assert.equal(proxy.udp,true);
 const imported=parseSubscription(text).nodes[0];assert.deepEqual({...imported,name:node.name},node);
 const safe=renderRedactedMihomo([item]);
 for(const secret of ['secret@value','node.example.invalid','tls.example.invalid'])assert(!safe.includes(secret));
 const {password,...settings}=node;
 assert(manualNodeSettingsSchema.safeParse(settings).success);
 assert.equal(manualNodeEditSchema.parse(settings).password,undefined);
 assert.throws(()=>parseSubscription(input.replace('insecure=0','insecure=1')));
 assert.throws(()=>parseSubscription(input.replace('?sni=','?sni=other.invalid&sni=')));
 assert.throws(()=>parseSubscription('proxies:\n- {name: bad, type: anytls, server: example.invalid, port: 443, password: test, skip-cert-verify: true}'));
});

test('AnyTLS managed padding bounds library frame allocations',async()=>{
 const {nodeProvisionSchema}=await import('@palsproxy/contracts');
 const input={name:'AnyTLS',settings:{protocol:'anytls',listen:'127.0.0.1',port:443,server:'example.invalid',server_port:443,server_name:'example.invalid',certificate_ref:'main'}};
 for(const scheme of ['','stop=0','stop=8\n0=30-30\n1=100-400,c,500-1000','stop=2\n0=65535-1'])assert(nodeProvisionSchema.safeParse({...input,settings:{...input.settings,padding_scheme:scheme?scheme.split('\n'):[]}}).success);
 for(const scheme of ['stop=-1','stop=129','stop=01','stop=2\nstop=3','0=30-30','stop=2\n0=999999999-999999999','stop=2\n0=65535-65535,1-1','stop=2\n0=0-1','stop=2\n128=1-1','stop=2\n0=1-1\n0=2-2','stop=2\n0=nope'])assert(!nodeProvisionSchema.safeParse({...input,settings:{...input.settings,padding_scheme:scheme.split('\n')}}).success);
});
