import test from 'node:test';
import assert from 'node:assert/strict';
import {parse,stringify} from 'yaml';
import {parseSubscription} from '../src/import.ts';
import {manualNodeSchema,manualNodeEditSchema,manualNodeSettingsSchema,nodeProvisionSchema} from '@palsproxy/contracts';
import {renderMihomo,renderRedactedMihomo} from '../src/render.ts';
for(const protocol of ['trojan','vmess','vless'] as const)test(protocol+' preserves WS settings and rejects incompatible combinations',()=>{
 const input={name:'WS',protocol,server:'node.example.invalid',port:443,password:protocol==='trojan'?'a'.repeat(64):crypto.randomUUID(),sni:'tls.example.invalid',network:'ws',ws_path:'/private-path?token=fixture',ws_host:'host.example.invalid',...(protocol==='vmess'?{security:'auto'}:{}),...(protocol==='vless'?{flow:''}:{})};
 const node=manualNodeSchema.parse(input),entry={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node};
 const output=renderMihomo([entry]),proxy=parse(output).proxies[0];
 assert.deepEqual({...parseSubscription(output).nodes[0],name:node.name},node);
 const uri=protocol==='vmess'?'vmess://'+btoa(JSON.stringify({v:'2',ps:node.name,add:node.server,port:node.port,id:node.password,aid:0,net:'ws',type:'none',tls:'tls',sni:input.sni,scy:'auto',path:input.ws_path,host:input.ws_host})):protocol+'://'+node.password+'@'+node.server+':443?security=tls&type=ws&path='+encodeURIComponent(input.ws_path)+'&host='+input.ws_host+'&sni='+input.sni+'#WS';
 assert.deepEqual(parseSubscription(uri).nodes[0],node);
 for(const options of [{path:'/x',headers:{Authorization:'secret'}},{path:'/x','max-early-data':2048}])assert.throws(()=>parseSubscription(stringify({proxies:[{...proxy,'ws-opts':options}]})));
 assert.throws(()=>parseSubscription(stringify({proxies:[{...proxy,network:'tcp'}]})));

 assert.equal(proxy.network,'ws');assert.equal(proxy['ws-opts'].path,input.ws_path);assert.equal(proxy['ws-opts'].headers.Host,input.ws_host);
 const redacted=renderRedactedMihomo([entry]);for(const secret of [input.password,input.ws_path,input.ws_host])assert.equal(redacted.includes(secret),false);
 const {password,...publicSettings}=node;assert.equal(manualNodeSettingsSchema.safeParse(publicSettings).success,true);assert.equal(manualNodeEditSchema.safeParse(publicSettings).success,true);
 for(const change of [{network:'tcp'},{network:'grpc'},{ws_path:'//remote.invalid/path'},{ws_path:'/%GG'},{ws_host:'node.invalid\\other'},{ws_path:'/x?ed=2048'},{ws_host:'user@host.invalid'},{ws_host:'host.invalid/path'},{network:null}]){
  assert.equal(manualNodeSchema.safeParse({...input,...change}).success,false);
  assert.equal(manualNodeEditSchema.safeParse({...publicSettings,...change}).success,false);
 }
 const settings={protocol,listen:'127.0.0.1',port:8443,server:input.server,server_port:443,server_name:input.sni,certificate_ref:'main',network:'ws',ws_path:input.ws_path,ws_host:input.ws_host,...(protocol==='vless'?{flow:''}:{})};
 assert.equal(nodeProvisionSchema.safeParse({name:'WS',settings}).success,true);
 if(protocol==='vless'){
  assert.equal(manualNodeSchema.safeParse({...input,flow:'xtls-rprx-vision'}).success,false);
  assert.equal(nodeProvisionSchema.safeParse({name:'WS',settings:{...settings,flow:'xtls-rprx-vision'}}).success,false);
 }
});
