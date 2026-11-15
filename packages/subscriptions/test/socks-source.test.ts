import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'yaml';
import {manualNodeSchema,manualNodeEditSchema} from '@palsproxy/contracts';
import {parseSubscription} from '../src/import.ts';
import {renderMihomo,renderRedactedMihomo} from '../src/render.ts';
test('SOCKS authenticated sources preserve credentials, TLS and UDP without leaking preview secrets',()=>{
 for(const scheme of ['socks','socks5']){
  const node=parseSubscription(scheme+'://private-user:private%3Apass@edge.example.invalid:1080#SOCKS').nodes[0];assert.equal(node.protocol,'socks');
  for(const tls of [false,true])for(const udp of [false,true]){
   const input=[{source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node:manualNodeSchema.parse({...node,tls,udp})}];
   const text=renderMihomo(input),proxy=parse(text).proxies[0];assert.equal(proxy.type,'socks5');assert.equal(proxy.username,'private-user');assert.equal(proxy.tls,tls);assert.equal(proxy.udp,udp);assert.equal(proxy['skip-cert-verify'],false);
   const imported=parseSubscription(text).nodes[0];assert.equal(imported.password,'private:pass');assert.equal(imported.protocol,'socks');
   const redacted=renderRedactedMihomo(input);for(const secret of ['private-user','private:pass','edge.example.invalid'])assert(!redacted.includes(secret));
  }
  assert(!manualNodeSchema.safeParse({...node,username:'中'.repeat(100)}).success);
  assert(!manualNodeSchema.safeParse({...node,sni:'wrong.invalid'}).success);
 }
 assert.throws(()=>parseSubscription('socks5://user:pass@example.invalid:1080?skip-cert-verify=true'));
});

test('anonymous HTTP/SOCKS imports omit outgoing auth and edits preserve omitted passwords',()=>{
 for(const scheme of ['http','socks5']){
  const node=parseSubscription(scheme+'://anonymous.example.invalid:1080').nodes[0];
  const config=parse(renderMihomo([{source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node}]));
  assert(!('password' in config.proxies[0]));assert(!('username' in config.proxies[0]));
  assert.equal(manualNodeEditSchema.parse({...node,password:undefined}).password,undefined);
  assert(!manualNodeSchema.safeParse({...node,username:'user',password:''}).success);
  assert(!manualNodeSchema.safeParse({...node,username:'',password:'pass'}).success);
 }
});
