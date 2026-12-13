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
    page.on("request",(request:any)=>{if(!request.url().endsWith("/subscriptions/preview")&&request.url().includes("/api/v1/")&&!['GET','HEAD'].includes(request.method()))writes++;});
    try {
      for(const prefix of ["profiles","subscriptions"]){
        for(const legacy of ["code","test"]){
          await page.goto(`${origin}/#/${prefix}/${subscription.id}?tab=${legacy}`);
          const advanced=page.locator('#subscription-advanced button[aria-expanded]').first();
          await advanced.waitFor();
          assert.equal(await advanced.getAttribute("aria-expanded"),"true");
          await page.reload();
          await advanced.waitFor();
          assert.equal(await advanced.getAttribute("aria-expanded"),"true");
          await advanced.press("Enter");
          assert.equal(await advanced.getAttribute("aria-expanded"),"false");
          await advanced.press("Space");
          assert.equal(await advanced.getAttribute("aria-expanded"),"true");
        }
        for(const [legacy,selector] of [["nodes","#subscription-inputs"],["endpoints",".subscription-link-panel"],["history","#subscription-history[data-state=open]"]]){
          await page.goto(origin+"/#/"+prefix+"/"+subscription.id+"?tab="+legacy);
          await page.locator(selector).waitFor();
          assert(page.url().includes("/#/subscriptions/"+subscription.id));
        }
      }
      assert.equal(writes,0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`subscription-legacy-${language}.png`),fullPage:true,animations:"disabled"});
    } finally {await page.close();await context.close();}
  }
});
