import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'yaml';
import {parseSubscription} from '../src/import.ts';
import {renderMihomo,renderRedactedMihomo} from '../src/render.ts';
import {manualNodeSchema} from '@palsproxy/contracts';
test('HTTP authenticated URI and Clash imports preserve TLS and redact both credentials',()=>{
 for(const scheme of ['http','https']){
  const imported=parseSubscription(scheme+'://private-user:private%3Apassword@edge.example.invalid#HTTP');
  const node=imported.nodes[0];assert.equal(node.protocol,'http');if(node.protocol!=='http')throw Error();
  assert.equal(node.port,scheme==='https'?443:80);assert.equal(node.tls,scheme==='https');assert.equal(node.udp,false);
  const input=[{source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node}];
  const output=renderMihomo(input);const proxy=parse(output).proxies[0];
  assert.equal(proxy.username,'private-user');assert.equal(proxy.password,'private:password');assert.equal(proxy.tls,node.tls);
  const roundtrip=parseSubscription(output).nodes[0];assert.equal(roundtrip.protocol,'http');assert.equal(roundtrip.password,node.password);
  const redacted=renderRedactedMihomo(input);for(const secret of ['private-user','private:password','edge.example.invalid'])assert(!redacted.includes(secret));
  assert(!manualNodeSchema.safeParse({...node,udp:true}).success);
  assert.throws(()=>parseSubscription(scheme+'://private-user:password@edge.example.invalid?skip-cert-verify=true'));
 }
 assert.equal(parseSubscription('http://edge.example.invalid:8080').nodes[0].password,'');
 assert(!manualNodeSchema.safeParse({name:'x',protocol:'http',server:'example.invalid',port:80,username:'user',password:'pass',tls:false,sni:'example.invalid'}).success);
});
