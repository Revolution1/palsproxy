import test from "node:test";
import assert from "node:assert/strict";
import {circleFixture} from "./fixtures/circle.ts";

test("SS source plugins participate in private settings, reviewed updates, fixed identity invalidation and credential retention",async(t)=>{
 const f=await circleFixture(t),password="synthetic-private-plugin-source",plugin={type:"v2ray-plugin",mode:"websocket",host:"plugin.invalid",path:"/friends",tls:true,mux:true};
 const response=await f.request("/sources","alice","POST",{name:"Plugin source",kind:"manual",nodes:[{name:"Plugin SS",protocol:"ss",server:"node.invalid",port:443,cipher:"aes-128-gcm",password,plugin}]});assert.equal(response.status,201);const source=await response.json(),nodeId=source.nodes[0].id,path=`/sources/${source.id}/nodes/${nodeId}`;
 assert.equal((await f.request(path,"bob")).status,404);
 const settings=await(await f.request(path,"alice")).json();assert.deepEqual(settings.node.plugin,plugin);assert(!JSON.stringify(settings).includes(password));assert.equal(settings.node.password,undefined);
 const sub=await(await f.request("/subscriptions","alice","POST",{name:"Fixed plugin",target:"clash-meta",inputs:[{source_id:source.id,required:true,selector:{mode:"fixed",node_ids:[nodeId]}}]})).json();assert(sub.id);
 const link=await(await f.request(`/subscriptions/${sub.id}/link`,"alice")).json(),downloadPath=new URL(link.url).pathname.replace("/api/v1","");assert.equal((await f.request(downloadPath,"unknown")).status,200);
 const impact=await(await f.request(path+"/impact","alice")).json();
 const renamed=await f.request(path,"alice","PUT",{node:{...settings.node,name:"Renamed plugin"},impact_token:impact.impact_token},{"If-Match":'"1"'});assert.equal(renamed.status,200);assert.equal((await renamed.json()).node_id,nodeId);
 const newer=await(await f.request(path,"alice")).json(),review=await(await f.request(path+"/impact","alice")).json();
 const changed=await f.request(path,"alice","PUT",{node:{...newer.node,plugin:{...plugin,path:"/new-path"}},impact_token:review.impact_token},{"If-Match":'"2"'});assert.equal(changed.status,200);const changedId=(await changed.json()).node_id;assert.notEqual(changedId,nodeId);assert.equal((await f.request(downloadPath,"unknown")).status,409);
 const auto=await f.request("/subscriptions","alice","POST",{name:"All plugin",target:"sing-box",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]});assert.equal(auto.status,201);const subscription=await auto.json(),autoLink=await(await f.request(`/subscriptions/${subscription.id}/link`,"alice")).json();
 const content=await(await f.request(new URL(autoLink.url).pathname.replace("/api/v1",""),"unknown")).json(),outbound=content.outbounds.find((o:any)=>o.type==="shadowsocks");assert.equal(outbound.password,password);assert.equal(outbound.plugin,"v2ray-plugin");assert(outbound.plugin_opts.includes("path=/new-path"));
 const unsupported=await f.request("/subscriptions","alice","POST",{name:"Surge unsupported",target:"surge",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]});assert.notEqual(unsupported.status,201);assert(!(await unsupported.text()).includes(password));
});
