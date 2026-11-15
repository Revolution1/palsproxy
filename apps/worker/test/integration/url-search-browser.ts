import test from "node:test";
import assert from "node:assert/strict";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("URL text filters retain fast typing, clearing and restored history across resource pages", async t => {
  const origin="http://127.0.0.1:18904",f=await circleFixture(t,{runtime:true,origin});
  const source=await(await f.request("/sources","alice","POST",{name:"Keyboard source",kind:"manual",nodes:[{name:"Keyboard node",protocol:"ss",server:"example.invalid",port:443,password:"synthetic-search",cipher:"aes-128-gcm"}]})).json();
  const sub=await(await f.request("/subscriptions","alice","POST",{name:"Keyboard subscription",target:"clash-meta",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]})).json();
  const browser=await launchBrowser();t.after(()=>browser.close());
  for(const lang of ["zh-CN","en"]) {
    const en=lang==="en",context=await spaContext(browser,f,origin,lang),page=await context.newPage();
    const cases=[
      ["/sources",en?"Search source names":"搜索来源名称","q","Keyboard"],
      ["/subscriptions",en?"Search subscription names":"搜索订阅名称","q","Keyboard"],
      [`/subscriptions/${sub.id}?tab=inputs`,en?"Search node or source names":"搜索节点或来源名称","node_q","Keyboard"],
      ["/circle",en?"Search nicknames":"搜索昵称","q","alice"],
    ];
    const errors:string[]=[];page.on("pageerror",(e:Error)=>errors.push(e.message));
    try {
      for(const [path,label,param,text] of cases) {
        await page.goto(origin+"/#"+path);
        const input=page.getByRole("textbox",{name:label,exact:true});
        await input.focus();await page.keyboard.type(text);
        assert.equal(await input.inputValue(),text,path);
        await page.waitForFunction(({param,text}:{param:string;text:string})=>new URLSearchParams(location.hash.split("?")[1]).get(param)===text,{param,text});
        const saved=page.url();
        await page.goto(origin+"/#/activity");
        await page.goBack();await input.waitFor();assert.equal(page.url(),saved);assert.equal(await input.inputValue(),text);
        await page.reload();await input.waitFor();assert.equal(await input.inputValue(),text);
        await input.focus();await page.keyboard.press("ControlOrMeta+A");await page.keyboard.press("Backspace");
        await page.waitForFunction((key:string)=>!new URLSearchParams(location.hash.split("?")[1]).has(key),param);
        assert.equal(await input.inputValue(),"");
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      }
      assert.deepEqual(errors,[]);
    } finally {await context.unrouteAll({behavior:"wait"});await context.close();}
  }
});
