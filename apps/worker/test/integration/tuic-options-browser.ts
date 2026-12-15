import test from "node:test";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {circleFixture} from "../fixtures/circle.ts";
import {launchBrowser,spaContext,activateWithKeyboard} from "../fixtures/spa-browser.ts";

test("TUIC server and source options share controls, preserve cancelled drafts and save in both languages",async(t)=>{
 const origin="http://127.0.0.1:18912",f=await circleFixture(t,{runtime:true,origin}),browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ["zh-CN","en"]){
  const en=lang==="en",context=await spaContext(browser,f,origin,lang),page=await context.newPage();page.setDefaultTimeout(10000);
  const shot=async(name:string)=>{assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`${name}-${lang}.png`),animations:"disabled"});};
  const machine=await(await f.request("/machines","alice","POST",{name:"TUIC "+lang})).json();await f.db.prepare("UPDATE machines SET enrollment_state='paired' WHERE id=?").bind(machine.id).run();
  const created=await f.request(`/machines/${machine.id}/nodes`,"alice","POST",{name:"TUIC node",settings:{protocol:"tuic",listen:"127.0.0.1",port:20443,server:"node.invalid",server_port:443,server_name:"node.invalid",certificate_ref:"main"}},{"If-Match":'"1"'});assert.equal(created.status,201,await created.clone().text());const node=await created.json(),path=`/machines/${machine.id}/nodes/${node.node_id}`;
  await page.goto(origin+"/#"+path+"?tab=connection");
  const open=async()=>{await activateWithKeyboard(page.getByRole("button",{name:en?"Edit endpoint":"编辑入口",exact:true}));return page.getByRole("dialog");};
  let dialog=await open();assert.equal(await dialog.getByLabel("ALPN",{exact:true}).inputValue(),"h3");
  await dialog.getByLabel("ALPN",{exact:true}).fill("discarded");await dialog.getByRole("button",{name:en?"Cancel":"取消",exact:true}).click();await page.getByRole("alertdialog").getByRole("button",{name:en?"Discard and leave":"放弃修改并离开",exact:true}).click();await dialog.waitFor({state:"hidden"});
  dialog=await open();assert.equal(await dialog.getByLabel("ALPN",{exact:true}).inputValue(),"h3");
  await dialog.getByLabel("ALPN",{exact:true}).fill("palsproxy-test, palsproxy-fallback");
  const relay=en?"UDP relay mode":"UDP 转发方式";await dialog.getByRole("combobox",{name:relay,exact:true}).click();await page.getByRole("option",{name:en?"quic · Reliable streams":"quic · 可靠流",exact:true}).click();
  await dialog.getByLabel("ALPN",{exact:true}).scrollIntoViewIfNeeded();await shot("managed-edit");
  await activateWithKeyboard(dialog.getByRole("button",{name:en?"Save":"保存",exact:true}));await dialog.waitFor({state:"hidden"});
  const detail=await(await f.request(path,"alice")).json();assert.deepEqual(detail.node.settings.alpn,["palsproxy-test","palsproxy-fallback"]);assert.equal(detail.node.settings.udp_relay_mode,"quic");
  await page.getByText("palsproxy-test, palsproxy-fallback",{exact:true}).scrollIntoViewIfNeeded();await shot("managed-connection");
  const sourceResponse=await f.request("/sources","alice","POST",{name:"TUIC source "+lang,kind:"manual",nodes:[{name:"External TUIC",protocol:"tuic",server:"external.invalid",port:443,sni:"external.invalid",uuid:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",password:"synthetic-only-secret"}]});assert.equal(sourceResponse.status,201);const source=await sourceResponse.json();
  await page.goto(origin+`/#/sources/${source.id}?tab=nodes`);await page.getByRole("button",{name:(en?"Edit node ":"编辑节点 ")+"External TUIC",exact:true}).click();dialog=page.getByRole("dialog");
  assert.equal(await dialog.getByLabel("UUID",{exact:true}).inputValue(),"");
  await dialog.getByLabel("ALPN",{exact:true}).fill("palsproxy-test");await dialog.getByRole("combobox",{name:relay,exact:true}).click();await page.getByRole("option",{name:en?"quic · Reliable streams":"quic · 可靠流",exact:true}).click();
  await dialog.getByLabel("ALPN",{exact:true}).scrollIntoViewIfNeeded();await shot("source-edit");await page.setViewportSize({width:390,height:844});await shot("source-edit-mobile");
  await dialog.getByRole("button",{name:en?"Review node changes":"检查节点变更",exact:true}).click();await page.getByRole("alertdialog").getByRole("button",{name:en ? "Save node" : "保存节点",exact:true}).click();await dialog.waitFor({state:"hidden"});
  const result=await f.request("/subscriptions","alice","POST",{name:"TUIC verify "+lang,target:"sing-box",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]});assert.equal(result.status,201);const subscription=await result.json();const links=await(await f.request(`/subscriptions/${subscription.id}/link`,"alice")).json();const content=await(await f.request(new URL(links.url).pathname.replace("/api/v1",""),"unknown")).text();const outbound=JSON.parse(content).outbounds.find((o:any)=>o.type==="tuic");assert.equal(outbound.udp_relay_mode,"quic");assert.deepEqual(outbound.tls.alpn,["palsproxy-test"]);assert.equal(outbound.uuid,"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");assert.equal(outbound.password,"synthetic-only-secret");
  await context.close();
 }
});
