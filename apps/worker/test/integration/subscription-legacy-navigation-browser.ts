import test from "node:test";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {circleFixture} from "../fixtures/circle.ts";
import {launchBrowser,spaContext} from "../fixtures/spa-browser.ts";

test("legacy subscription code and trial links preserve navigation without writes",async t=>{
  const origin="http://127.0.0.1:18898";
  const f=await circleFixture(t,{runtime:true,origin});
  const source=await (await f.request("/sources","alice","POST",{name:"Legacy source",kind:"manual",nodes:[{name:"Node",protocol:"ss",server:"example.invalid",port:443,cipher:"aes-128-gcm",password:"synthetic"}]})).json();
  const created=await f.request("/subscriptions","alice","POST",{name:"Legacy navigation",target:"clash-meta",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]});
  assert.equal(created.status,201);
  const subscription=await created.json();
  const browser=await launchBrowser();
  t.after(()=>browser.close());
  for(const language of ["zh-CN","en"]){
    const context=await spaContext(browser,f,origin,language);
    const page=await context.newPage();
    let writes=0;
    page.on("request",(request:any)=>{if(request.url().includes("/api/v1/")&&!['GET','HEAD'].includes(request.method()))writes++;});
    try {
      for(const prefix of ["profiles","subscriptions"]){
        for(const legacy of ["code","test"]){
          await page.goto(`${origin}/#/${prefix}/${subscription.id}?tab=${legacy}`);
          const advanced=page.getByRole("tab").filter({hasText:language==="en"?"Advanced settings":"高级设置"});
          await advanced.waitFor();
          await advanced.and(page.locator('[aria-selected="true"]')).waitFor();
          assert.equal(await advanced.getAttribute("aria-selected"),"true");
          await page.reload();
          await advanced.waitFor();
          await advanced.and(page.locator('[aria-selected="true"]')).waitFor();
          assert.equal(await advanced.getAttribute("aria-selected"),"true");
          await page.getByRole("tab").first().click();
          await advanced.and(page.locator('[aria-selected="false"]')).waitFor();
          assert.equal(await advanced.getAttribute("aria-selected"),"false");
          await page.goBack();
          await advanced.waitFor();
          await advanced.and(page.locator('[aria-selected="true"]')).waitFor();
          assert.equal(await advanced.getAttribute("aria-selected"),"true");
          await page.goForward();
          await advanced.waitFor();
          await advanced.and(page.locator('[aria-selected="false"]')).waitFor();
          assert.equal(await advanced.getAttribute("aria-selected"),"false");
        }
      }
      for(const prefix of ["profiles","subscriptions"]){
        for(const [legacy,label] of [["nodes",language==="en"?"Sources & nodes":"来源与节点"],["endpoints",language==="en"?"Overview":"概览"]]){
          await page.goto(origin+"/#/"+prefix+"/"+subscription.id+"?tab="+legacy);
          await page.getByRole("tab",{name:label,exact:true,selected:true}).waitFor();
          assert(page.url().includes("/#/subscriptions/"+subscription.id));
        }
      }
      await page.goto(`${origin}/#/profiles/${subscription.id}?tab=test`);
      await page.getByRole("tab",{name:language==="en"?"Advanced settings":"高级设置",exact:true}).waitFor();
      const advanced=page.getByRole("tab",{name:language==="en"?"Advanced settings":"高级设置",exact:true});
      await advanced.focus();
      await advanced.press("Home");
      assert.equal(await advanced.getAttribute("aria-selected"),"true");
      const overview=page.getByRole("tab").first();
      await overview.and(page.locator(":focus")).waitFor();
      assert.equal(await advanced.getAttribute("aria-selected"),"true");
      assert.equal(await overview.evaluate((element:HTMLElement)=>element===document.activeElement),true);
      await overview.press("Enter");
      await overview.and(page.locator('[aria-selected="true"]')).waitFor();
      await page.goBack();
      await advanced.and(page.locator('[aria-selected="true"]')).waitFor();
      assert.equal(writes,0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`subscription-legacy-${language}.png`),fullPage:true,animations:"disabled"});
    } finally {await page.close();await context.close();}
  }
});
