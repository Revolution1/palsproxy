import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'yaml';
import {manualNodeSchema,managedNodeSettingsSchema} from '@palsproxy/contracts';
import {parseSubscription} from '../src/import.ts';
import {renderMihomo,renderRedactedMihomo} from '../src/render.ts';
import {renderSingBox} from '../src/sing-box.ts';
for(const protocol of ['trojan','vmess','vless'] as const)test(`${protocol} HTTPUpgrade import and dual client output retain distinct settings`,()=>{
 const node=manualNodeSchema.parse({name:'Upgrade',protocol,server:'node.example.invalid',port:443,password:protocol==='trojan'?'test-password':'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sni:'node.example.invalid',network:'httpupgrade',httpupgrade_path:'/private-path',httpupgrade_host:'upgrade.example.invalid'});
 const entry={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node};
 const output=renderMihomo([entry]),proxy=parse(output).proxies[0];
 assert.equal(proxy.network,'ws');assert.equal(proxy['ws-opts']['v2ray-http-upgrade'],true);
 assert.deepEqual({...parseSubscription(output).nodes[0],name:node.name},node);
 assert.deepEqual(JSON.parse(renderSingBox([entry])).outbounds.find((v:{type:string})=>v.type===protocol).transport,{type:'httpupgrade',path:'/private-path',host:'upgrade.example.invalid'});
 const preview=renderRedactedMihomo([entry]);assert(!preview.includes('/private-path'));assert(!preview.includes('upgrade.example.invalid'));
 const settings={protocol,listen:'127.0.0.1',port:8443,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main',network:'httpupgrade',httpupgrade_path:'/private-path',httpupgrade_host:'upgrade.example.invalid'};
 assert(managedNodeSettingsSchema.safeParse(settings).success);
 for(const invalid of [{ws_path:'/'},{grpc_service_name:'ignored'},{httpupgrade_path:null},{httpupgrade_host:'bad\nhost'},{network:'tcp'},{network:'ws'},{flow:'xtls-rprx-vision'}]) {
  assert(!manualNodeSchema.safeParse({...node,...invalid}).success);
  assert(!managedNodeSettingsSchema.safeParse({...settings,...invalid}).success);
 }
});
for(const protocol of ['trojan','vmess','vless'])test(`${protocol} HTTPUpgrade URI preserves path and Host`,()=>{
 const credential=protocol==='trojan'?'test-password':'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const wire={v:'2',add:'node.example.invalid',port:'443',id:credential,aid:'0',net:'httpupgrade',type:'httpupgrade',path:'/proxy',host:'upgrade.example.invalid',tls:'tls'};
 const uri=protocol==='vmess'?'vmess://'+btoa(JSON.stringify(wire)):`${protocol}://${credential}@node.example.invalid:443?security=tls&type=httpupgrade&path=%2Fproxy&host=upgrade.example.invalid`;
 const n=parseSubscription(uri).nodes[0];assert(n.protocol==='trojan'||n.protocol==='vmess'||n.protocol==='vless');
 assert.equal(n.network,'httpupgrade');assert.equal(n.httpupgrade_path,'/proxy');assert.equal(n.httpupgrade_host,'upgrade.example.invalid');assert.equal(n.ws_path,undefined);
 if(protocol!=='vmess')for(const extra of ['&serviceName=ignored','&mode=gun','&path=/duplicate','&flow=xtls-rprx-vision'])assert.throws(()=>parseSubscription(uri+extra));
 else for(const change of [{type:'grpc'},{type:'ws'},{path:'//invalid'},{host:'bad\r\nhost'}])assert.throws(()=>parseSubscription('vmess://'+btoa(JSON.stringify({...wire,...change}))));
});
