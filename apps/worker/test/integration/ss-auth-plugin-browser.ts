import test from "node:test";
import assert from "node:assert/strict";
import {parse} from "yaml";
import {resolve} from "node:path";
import {circleFixture} from "../fixtures/circle.ts";
import {launchBrowser,spaContext} from "../fixtures/spa-browser.ts";

test("SS auth plugin edits never reveal passwords and require a new credential after switching type",async(t)=>{
 const origin="http://127.0.0.1:18914",f=await circleFixture(t,{runtime:true,origin}),browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ["zh-CN","en"]){
  const en=lang==="en",context=await spaContext(browser,f,origin,lang),page=await context.newPage();page.setDefaultTimeout(10000);await page.setViewportSize({width:1440,height:1000});
  const created=await f.request("/sources","alice","POST",{name:"Auth plugin "+lang,kind:"manual",nodes:[{name:"Auth SS",protocol:"ss",server:"node.invalid",port:443,cipher:"aes-128-gcm",password:"synthetic-ss-ui"}]});assert.equal(created.status,201);const source=await created.json();
  await page.goto(origin+`/#/sources/${source.id}?tab=nodes`);
  const open=async()=>{await page.getByRole("button",{name:(en?"Edit node ":"编辑节点 ")+"Auth SS",exact:true}).click();return page.getByRole("dialog");};
  const select=async(dialog:any,label:string,option:string)=>{await dialog.getByRole("combobox",{name:label,exact:true}).click();await page.getByRole("option",{name:option,exact:true}).click();};
  const shot=async(name:string)=>{assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`${name}-${lang}.png`),animations:"disabled"});};
  const pluginLabel=en?"SS plugin":"SS 插件",secretLabel=en?"Plugin shared password":"插件共享密码";
  let dialog=await open();await select(dialog,pluginLabel,"ShadowTLS");await dialog.getByLabel(en?"Plugin TLS Host":"插件 TLS Host",{exact:true}).fill("mask.invalid");assert.equal(await dialog.getByLabel(secretLabel,{exact:true}).getAttribute("required"),"");await dialog.getByLabel(secretLabel,{exact:true}).fill("synthetic-shadow-ui");await dialog.getByLabel(secretLabel,{exact:true}).scrollIntoViewIfNeeded();await shot("shadowtls-new");
  const save=async()=>{await dialog.getByRole("button",{name:en?"Review node changes":"检查节点变更",exact:true}).click();await page.getByRole("alertdialog").getByRole("button",{name:en?"Confirm action":"确认操作",exact:true}).click();await dialog.waitFor({state:"hidden"});};await save();
  const subscription=await(await f.request("/subscriptions","alice","POST",{name:"Auth output "+lang,target:"clash-meta",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]})).json();assert(subscription.id);const link=await(await f.request(`/subscriptions/${subscription.id}/link`,"alice")).json();const proxy=async()=>parse(await(await f.request(new URL(link.url).pathname.replace("/api/v1",""),"unknown")).text()).proxies[0];assert.equal((await proxy())["plugin-opts"].password,"synthetic-shadow-ui");
  dialog=await open();assert.equal(await dialog.getByLabel(secretLabel,{exact:true}).inputValue(),"");assert.equal(await dialog.getByLabel(secretLabel,{exact:true}).getAttribute("required"),null);await select(dialog,en?"Protocol version":"协议版本","ShadowTLS 3");await dialog.getByLabel(secretLabel,{exact:true}).scrollIntoViewIfNeeded();await shot("shadowtls-preserved");await save();assert.equal((await proxy())["plugin-opts"].password,"synthetic-shadow-ui");assert.equal((await proxy())["plugin-opts"].version,3);
  dialog=await open();await select(dialog,pluginLabel,"Restls");assert.equal(await dialog.getByLabel(secretLabel,{exact:true}).inputValue(),"");assert.equal(await dialog.getByLabel(secretLabel,{exact:true}).getAttribute("required"),"");await dialog.getByLabel(en?"Plugin TLS Host":"插件 TLS Host",{exact:true}).fill("mask.invalid");await dialog.getByLabel(secretLabel,{exact:true}).fill("synthetic-restls-ui");await dialog.getByLabel(en?"Restls traffic padding rules":"Restls 流量填充规则",{exact:true}).fill("300?10<1,400~10");await page.setViewportSize({width:390,height:844});await dialog.getByLabel(secretLabel,{exact:true}).scrollIntoViewIfNeeded();await shot("restls-mobile");await save();const output=await proxy();assert.equal(output["plugin-opts"].password,"synthetic-restls-ui");assert.equal(output.password,"synthetic-ss-ui");assert.equal(output["plugin-opts"]["restls-script"],"300?10<1,400~10");
  dialog=await open();assert.equal(await dialog.getByLabel(secretLabel,{exact:true}).inputValue(),"");await dialog.getByRole("button",{name:en?"Cancel":"取消",exact:true}).click();await dialog.waitFor({state:"hidden"});await context.close();
 }
});
