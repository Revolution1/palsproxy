import test from "node:test";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {circleFixture} from "../fixtures/circle.ts";
import {launchBrowser,spaContext} from "../fixtures/spa-browser.ts";

test("SS plugins use shared controls, retain cancelled drafts and credentials, and can be removed in both languages",async(t)=>{
 const origin="http://127.0.0.1:18913",f=await circleFixture(t,{runtime:true,origin}),browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ["zh-CN","en"]){
  const en=lang==="en",context=await spaContext(browser,f,origin,lang),page=await context.newPage();page.setDefaultTimeout(10000);
  const shot=async(name:string)=>{assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`${name}-${lang}.png`),animations:"disabled"});};
  const response=await f.request("/sources","alice","POST",{name:"SS plugin "+lang,kind:"manual",nodes:[{name:"Plugin SS",protocol:"ss",server:"upstream.invalid",port:443,cipher:"aes-128-gcm",password:"synthetic-only-plugin-password"}]});assert.equal(response.status,201);const source=await response.json();
  await page.goto(origin+`/#/sources/${source.id}?tab=nodes`);
  const open=async()=>{await page.getByRole("button",{name:(en?"Edit node ":"编辑节点 ")+"Plugin SS",exact:true}).click();return page.getByRole("dialog");};
  const select=async(dialog:any,name:string,option:string)=>{await dialog.getByRole("combobox",{name,exact:true}).click();await page.getByRole("option",{name:option,exact:true}).click();};
  let dialog=await open();const pluginLabel=en?"SS plugin":"SS 插件";await select(dialog,pluginLabel,"simple-obfs");await select(dialog,en?"Obfuscation mode":"混淆模式","TLS");await dialog.getByLabel(en?"Plugin Host (optional)":"插件 Host（可选）",{exact:true}).fill("obfs.invalid");await dialog.getByRole("combobox",{name:pluginLabel,exact:true}).scrollIntoViewIfNeeded();await shot("obfs-draft");
  await dialog.getByRole("button",{name:en?"Cancel":"取消",exact:true}).click();await page.getByRole("alertdialog").getByRole("button",{name:en?"Discard and leave":"放弃修改并离开",exact:true}).click();await dialog.waitFor({state:"hidden"});
  dialog=await open();assert.equal(await dialog.getByRole("combobox",{name:pluginLabel,exact:true}).innerText(),en?"No plugin":"不使用插件");
  await select(dialog,pluginLabel,"v2ray-plugin · WebSocket");await dialog.getByLabel(en?"Plugin Host (optional)":"插件 Host（可选）",{exact:true}).fill("plugin.invalid");await dialog.getByLabel(en?"WebSocket path":"WebSocket 路径",{exact:true}).fill("/friends");await dialog.getByRole("checkbox",{name:en?"Enable plugin TLS":"启用插件 TLS",exact:true}).check();await dialog.getByRole("checkbox",{name:en?"Enable plugin multiplexing":"启用插件连接复用",exact:true}).check();
  await dialog.getByRole("combobox",{name:pluginLabel,exact:true}).scrollIntoViewIfNeeded();await shot("websocket-edit");await page.setViewportSize({width:390,height:844});await dialog.getByLabel(en?"WebSocket path":"WebSocket 路径",{exact:true}).scrollIntoViewIfNeeded();await shot("websocket-edit-mobile");
  const save=async()=>{await dialog.getByRole("button",{name:en?"Review node changes":"检查节点变更",exact:true}).click();await page.getByRole("alertdialog").getByRole("button",{name:en?"Confirm action":"确认操作",exact:true}).click();await dialog.waitFor({state:"hidden"});};await save();
  const created=await f.request("/subscriptions","alice","POST",{name:"Plugin output "+lang,target:"sing-box",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]});assert.equal(created.status,201);const subscription=await created.json(),link=await(await f.request(`/subscriptions/${subscription.id}/link`,"alice")).json();
  const download=async()=>{const r=await f.request(new URL(link.url).pathname.replace("/api/v1",""),"unknown");assert.equal(r.status,200);return r.json();};let config=await download(),outbound=config.outbounds.find((o:any)=>o.type==="shadowsocks");assert.equal(outbound.password,"synthetic-only-plugin-password");assert.equal(outbound.plugin,"v2ray-plugin");assert(outbound.plugin_opts.includes("tls"));assert(outbound.plugin_opts.includes("mux=1"));
  dialog=await open();assert.equal(await dialog.getByLabel(en?"Node password":"节点密码",{exact:true}).inputValue(),"");assert.equal(await dialog.getByLabel(en?"WebSocket path":"WebSocket 路径",{exact:true}).inputValue(),"/friends");await select(dialog,pluginLabel,en?"No plugin":"不使用插件");assert.equal(await dialog.getByLabel(en?"WebSocket path":"WebSocket 路径",{exact:true}).count(),0);await save();config=await download();outbound=config.outbounds.find((o:any)=>o.type==="shadowsocks");assert.equal(outbound.plugin,undefined);assert.equal(outbound.password,"synthetic-only-plugin-password");
  await context.close();
 }
});
