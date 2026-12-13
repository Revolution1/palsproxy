import test from 'node:test';
import assert from 'node:assert/strict';
import {parse,stringify} from 'yaml';
import {manualNodeSchema,managedNodeSettingsSchema} from '@palsproxy/contracts';
import {parseSubscription} from '../src/import.ts';
import {renderMihomo,renderRedactedMihomo,RenderError} from '../src/render.ts';
import {renderSingBox} from '../src/sing-box.ts';
for(const protocol of ['trojan','vmess','vless'] as const)test(`${protocol} XHTTP projection and import preserve modes and reject unsupported client`,()=>{
 for(const mode of ['auto','stream-one','stream-up','packet-up']){
 const node=manualNodeSchema.parse({name:'XHTTP',protocol,server:'node.example.invalid',port:443,password:protocol==='trojan'?'test-password':'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sni:'node.example.invalid',network:'xhttp',xhttp_path:'/private-path',xhttp_host:'private.example.invalid',xhttp_mode:mode});
 const entry={source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node};
 if(protocol!=='vless'){assert.throws(()=>renderMihomo([entry]),(e:unknown)=>e instanceof RenderError&&e.code==='mihomo_unsupported_transport');assert.throws(()=>renderSingBox([entry]));continue;}
 const output=renderMihomo([entry]),proxy=parse(output).proxies[0];
 assert.deepEqual(proxy['xhttp-opts'],{path:'/private-path',host:'private.example.invalid',mode});
 assert.deepEqual({...parseSubscription(output).nodes[0],name:node.name},node);
 assert.throws(()=>renderSingBox([entry]),(e:unknown)=>e instanceof RenderError&&e.code==='sing_box_unsupported_transport');
 const preview=renderRedactedMihomo([entry]);assert(!preview.includes('private-path'));assert(!preview.includes('private.example.invalid'));
 const settings={protocol,listen:'127.0.0.1',port:8443,server:'node.example.invalid',server_port:443,server_name:'node.example.invalid',certificate_ref:'main',network:'xhttp',xhttp_path:'/private-path',xhttp_mode:mode};assert(managedNodeSettingsSchema.safeParse(settings).success);
 for(const invalid of [{ws_path:'/'},{httpupgrade_host:'ignored.invalid'},{grpc_service_name:'ignored'},{network:'tcp'},{xhttp_mode:'unknown'},{xhttp_path:null},{flow:'xtls-rprx-vision'}]){assert(!manualNodeSchema.safeParse({...node,...invalid}).success);assert(!managedNodeSettingsSchema.safeParse({...settings,...invalid}).success);}
 assert.throws(()=>parseSubscription(stringify({proxies:[{...proxy,'xhttp-opts':{...proxy['xhttp-opts'],extra:{arbitrary:true}}}]})));
 }
});
for(const protocol of ['trojan','vmess','vless'])test(`${protocol} XHTTP URI preserves explicit modes`,()=>{
 const password=protocol==='trojan'?'test-password':'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 for(const mode of ['auto','stream-one','stream-up','packet-up']){
 const wire={v:'2',add:'node.example.invalid',port:'443',id:password,aid:'0',net:'xhttp',type:'xhttp',path:'/proxy',host:'xhttp.example.invalid',tls:'tls',mode};
 const uri=protocol==='vmess'?'vmess://'+btoa(JSON.stringify(wire)):`${protocol}://${password}@node.example.invalid:443?security=tls&type=xhttp&path=%2Fproxy&host=xhttp.example.invalid&mode=${mode}`;
 const node=parseSubscription(uri).nodes[0];assert(node.protocol==='trojan'||node.protocol==='vmess'||node.protocol==='vless');assert.equal(node.xhttp_mode,mode);assert.equal(node.xhttp_path,'/proxy');assert.equal(node.xhttp_host,'xhttp.example.invalid');
 if(protocol!=='vmess')for(const extra of ['&mode=packet-up','&serviceName=ignored','&flow=xtls-rprx-vision'])assert.throws(()=>parseSubscription(uri+extra));
 else assert.throws(()=>parseSubscription('vmess://'+btoa(JSON.stringify({...wire,mode:'unknown'}))));
 }
});

test("Mihomo relative XHTTP routes retain their effective paths for upload and separate download", () => {
 const wire={name:"XHTTP",type:"vless",uuid:crypto.randomUUID(),server:"node.example.test",port:443,tls:true,network:"xhttp",
   "xhttp-opts":{mode:"stream-up",path:"upload","download-settings":{path:"download"}}};
 const node=parseSubscription(stringify({proxies:[wire]})).nodes[0]!;
 assert.equal(node.protocol,"vless");
 assert.equal(node.xhttp_path,"/upload");
 assert.equal(node.xhttp_extra?.downloadSettings?.xhttpSettings?.path,"/download");
 const opts=parse(renderMihomo([{source_id:crypto.randomUUID(),node_id:crypto.randomUUID(),node}])).proxies[0]["xhttp-opts"];
 assert.equal(opts.path,"/upload");
 assert.equal(opts["download-settings"].path,"/download");
 for(const path of ["//other.invalid","bad#route","bad%2","bad\\route"]) {
   assert.throws(()=>parseSubscription(stringify({proxies:[{...wire,"xhttp-opts":{path}}]})));
 }
});

test("Mihomo split XHTTP preserves the download TLS fingerprint and verification policy", () => {
  const proxy = {
    name: "Split TLS", type: "vless", uuid: crypto.randomUUID(), server: "node.example.test",
    port: 443, tls: true, network: "xhttp", "client-fingerprint": "firefox", "skip-cert-verify": true,
    "ech-opts": {enable: true, "query-server-name":"lookup.example.test"},
  };
  function project(download: Record<string, unknown>) {
    const wire = {...proxy, "xhttp-opts":{mode:"stream-up", "download-settings":download}};
    const node = parseSubscription(stringify({proxies:[wire]})).nodes[0]!;
    return parse(renderMihomo([{source_id:crypto.randomUUID(), node_id:crypto.randomUUID(), node}])).proxies[0];
  }
  const retained = project({"skip-cert-verify": false});
  assert.deepEqual(retained["ech-opts"], proxy["ech-opts"]);
  assert.equal(retained["skip-cert-verify"], true);
  const down = retained["xhttp-opts"]["download-settings"];
  assert.equal(down["skip-cert-verify"], false);
  assert.equal(down["client-fingerprint"], "firefox");
  assert(!("ech-opts" in down));
  assert.equal(project({"skip-cert-verify": false, "client-fingerprint": ""})["xhttp-opts"]["download-settings"]["client-fingerprint"], "");
  assert.throws(() => project({}), {code:"source_unsupported_node"});
});
