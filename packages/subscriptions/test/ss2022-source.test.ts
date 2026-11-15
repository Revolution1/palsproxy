import test from 'node:test';
import assert from 'node:assert/strict';
import {manualNodeEditSchema,manualNodeSchema,shadowsocksCipherSchema,shadowsocksKeySize} from '@palsproxy/contracts';
import {parseSubscription} from '../src/import.ts';
import {renderMihomo,renderRedactedMihomo} from '../src/render.ts';
test('SS2022 AES sources roundtrip URI and Clash with strict key segments and safe previews',()=>{
 for(const cipher of shadowsocksCipherSchema.options.filter(value=>value.startsWith("2022-blake3-aes-"))){
  const size=shadowsocksKeySize(cipher),key=(value:string)=>btoa(value.repeat(size));
  for(const password of [key('a'),key('s')+':'+key('a')]){
   const uri='ss://'+btoa(cipher+':'+password)+'@node.example.invalid:443#Shared';
   const node=parseSubscription(uri).nodes[0];assert.equal(node.password,password);
   const input=[{source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node}];
   const rendered=renderMihomo(input);const restored=parseSubscription(rendered).nodes[0];assert.equal(restored.password,password);assert.equal(restored.protocol,'ss');
   const safe=renderRedactedMihomo(input);assert(!safe.includes(key('a')));assert(!safe.includes(key('s')));assert(!safe.includes('node.example.invalid'));
   assert(manualNodeEditSchema.safeParse({...node,password:undefined}).success);
   for(const invalid of ['short',key('a')+'\n',key('a')+':',btoa('x'.repeat(size+1))]){
    assert(!manualNodeSchema.safeParse({...node,password:invalid}).success);
    assert(!manualNodeEditSchema.safeParse({...node,password:invalid}).success);
   }
  }
 }
});

test('SS2022 ChaCha external sources accept a single key and reject identity chains',()=>{
 const cipher='2022-blake3-chacha20-poly1305',password=btoa('c'.repeat(32));
 const node=parseSubscription('ss://'+btoa(cipher+':'+password)+'@chacha.example.invalid:443#ChaCha').nodes[0];
 const input=[{source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node}];
 assert.equal(parseSubscription(renderMihomo(input)).nodes[0].password,password);
 assert(!renderRedactedMihomo(input).includes(password));
 assert(!manualNodeSchema.safeParse({...node,password:password+':'+password}).success);
 assert(!manualNodeEditSchema.safeParse({...node,password:password+':'+password}).success);
 assert(shadowsocksCipherSchema.safeParse(cipher).success);
});
