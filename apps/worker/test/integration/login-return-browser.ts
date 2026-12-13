import {activateWithKeyboard,assertAuditSurface} from "../fixtures/spa-browser.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {circleFixture} from "../fixtures/circle.ts";
import {launchBrowser,spaContext} from "../fixtures/spa-browser.ts";
import {hashPassword} from "../../src/auth/password.ts";

test("formal login checks return resources and separates access loss from temporary failure",async t=>{
  const origin="http://127.0.0.1:18899";
  const f=await circleFixture(t,{runtime:true,origin,github:{GITHUB_CLIENT_ID:"synthetic-client",GITHUB_CLIENT_SECRET:"synthetic-secret"}});
  const password="synthetic-login-return-password-1";
  for(const member of ["owner","alice"]){
    await f.db.prepare("INSERT INTO password_credentials(member_id,password_hash,changed_at) VALUES(?,?,?)").bind(f.ids[member],await hashPassword(password),Math.floor(Date.now()/1000)).run();
  }
  const createSource=async (who:string,name:string)=>{
    const response=await f.request("/sources",who,"POST",{name,kind:"manual",nodes:[{name:"Node",protocol:"ss",server:"example.invalid",port:443,cipher:"aes-128-gcm",password:"synthetic"}]});
    assert.equal(response.status,201);
    return response.json();
  };
  const source=await createSource("alice","My return destination");
  const privateSource=await createSource("bob","Private other-member source");
  const response=await f.request("/subscriptions","alice","POST",{name:"Return subscription",target:"clash-meta",inputs:[{source_id:source.id,required:true,selector:{mode:"all"}}]});
  assert.equal(response.status,201);
  const subscription=await response.json();
  const browser=await launchBrowser();
  t.after(()=>browser.close());
  for(const language of ["zh-CN","en"]){
    const en=language==="en";
    const context=await spaContext(browser,f,origin,language);
    await context.clearCookies();
    const page=await context.newPage();
    const destination="/profiles/"+subscription.id+"?tab=code";
    const returnURL=(target:string)=>origin+"/#/login?returnTo="+encodeURIComponent(target);
    let writes=0;
    page.on("request",(request:any)=>{if(!request.url().endsWith("/subscriptions/preview")&&request.url().includes("/api/v1/")&&!['GET','HEAD'].includes(request.method()))writes++;});
    try {
      await page.goto(returnURL(destination));
      await page.locator("#login-email").waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`login-${language}.png`),fullPage:true,animations:"disabled"});
      await page.getByRole("button",{name:en?"Show password":"显示密码"}).click();
      assert.equal(await page.locator("#login-password").getAttribute("type"),"text");
      await page.getByRole("button",{name:en?"Hide password":"隐藏密码"}).click();
      await page.locator("#login-email").fill("alice@example.invalid");
      await page.locator("#login-password").fill(password);
      await activateWithKeyboard(page.getByRole("button",{name:en?"Sign in with email and password":"使用邮箱密码登录",exact:true}));
      await page.waitForURL("**/#/subscriptions/"+subscription.id+"?tab=code");
      await page.getByRole("button",{name:en?"Developer options":"开发者选项",expanded:true,exact:true}).waitFor();
      const baseline=writes;
      for(const target of ["/sources/"+privateSource.id,"/sources/"+crypto.randomUUID(),"/subscriptions/"+crypto.randomUUID(),"/machines/"+crypto.randomUUID(),"https://example.invalid", "/admin"]){
        await page.goto(returnURL(target));
        await page.waitForURL("**/#/subscriptions");
        await page.getByRole("heading",{name:en?"My subscriptions":"我的订阅",exact:true}).waitFor();
        assert(!(await page.content()).includes(privateSource.name));
      }
      let transient=true;
      const endpoint="/api/v1/sources/"+source.id;
      await page.route(origin+endpoint,async(route:any)=>{
        if(transient)return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({request_id:crypto.randomUUID(),error:{code:"internal_error",message:"Unavailable",retryable:true,next_action:"retry"}})});
        return route.fallback();
      });
      await page.goto(returnURL("/sources/"+source.id+"?tab=nodes"));
      await page.getByRole("alert").waitFor();
      assert(page.url().includes("/#/login?"));
      if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`login-return-retry-${language}.png`),fullPage:true,animations:"disabled"});
      transient=false;
      await activateWithKeyboard(page.getByRole("button",{name:en?"Check again":"重新检查",exact:true}));
      await page.waitForURL("**/#/sources/"+source.id+"?tab=nodes");
      await page.getByRole("heading",{name:source.name,exact:true}).waitFor();
      await page.unroute(origin+endpoint);
      // A previous success must not authorize the next login attempt.
      await page.route(origin+endpoint,(route:any)=>route.fulfill({status:403,contentType:"application/json",body:JSON.stringify({request_id:crypto.randomUUID(),error:{code:"forbidden",message:"Unavailable",retryable:false,next_action:"request_access"}})}));
      await page.goto(returnURL("/sources/"+source.id+"?tab=nodes"));
      await page.waitForURL("**/#/subscriptions");
      assert.equal(writes,baseline);
    } finally {await assertAuditSurface(page);await page.close();await context.close();}
  }
});
