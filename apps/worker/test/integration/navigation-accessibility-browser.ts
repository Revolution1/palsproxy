import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { circleFixture } from "../fixtures/circle.ts";
import { launchBrowser, spaContext } from "../fixtures/spa-browser.ts";

test("shared source navigation preserves keyboard focus, history and reduced-motion loading in both layouts", async (t) => {
  const origin = "http://127.0.0.1:18902";
  const f = await circleFixture(t, { runtime: true, origin });
  const response = await f.request("/sources", "bob", "POST", {
    name: "Friends connection", kind: "manual",
    sharing: { visibility: "circle", groups: [], excluded_member_ids: [] },
    nodes: [{name:"Synthetic",protocol:"ss",server:"example.invalid",port:443,password:"synthetic-navigation",cipher:"aes-128-gcm"}],
  });
  assert.equal(response.status,201);
  const source = await response.json();
  const browser = await launchBrowser();
  t.after(()=>browser.close());
  for(const lang of ["zh-CN","en"]) {
    const en=lang==="en",context=await spaContext(browser,f,origin,lang),page=await context.newPage();
    await page.emulateMedia({reducedMotion:"reduce"});
    const errors:string[]=[],writes:string[]=[];
    page.on("pageerror",(error:Error)=>errors.push(error.message));
    page.on("request",(request:any)=>{if(request.url().includes("/api/v1/") && !["GET","HEAD"].includes(request.method()))writes.push(request.url());});
    let release!:()=>void, held!:()=>void, first=true;
    const gate=new Promise<void>(r=>release=r),started=new Promise<void>(r=>held=r);
    await page.route("**/api/v1/sources*",async(route:any)=>{
      if(first && new URL(route.request().url()).pathname==="/api/v1/sources") {first=false;held();await gate;}
      await route.fallback();
    });
    try {
      await page.goto(origin+"/#/sources");
      let gateTimer:ReturnType<typeof setTimeout>|undefined;
      try { await Promise.race([started,new Promise((_,reject)=>{gateTimer=setTimeout(()=>reject(Error("source gate not reached")),15000);})]); } finally {clearTimeout(gateTimer);}
      await page.getByLabel(en?"Loading…":"正在加载…",{exact:true}).first().waitFor();
      assert.equal(await page.evaluate(()=>matchMedia("(prefers-reduced-motion: reduce)").matches),true);
      const animations=await page.locator(".skeleton").evaluateAll((nodes:Element[])=>nodes.map(n=>getComputedStyle(n).animationName));
      assert(animations.length>0);assert(animations.every((name:string)=>name==="none"));
      if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`navigation-loading-${lang}.png`),animations:"disabled"});
      release();
      const card=page.locator(".source-card").filter({hasText:source.name});
      await card.waitFor();
      const checkbox=card.getByRole("checkbox");
      await checkbox.focus();await page.keyboard.press("Space");
      assert.equal(await checkbox.isChecked(),true);
      await page.keyboard.press("Space");assert.equal(await checkbox.isChecked(),false);
      const trigger=card.getByRole("button",{name:en?"Use in subscription":"用于订阅",exact:true});
      await trigger.focus();await page.keyboard.press("Enter");
      await page.getByRole("dialog").waitFor();
      await page.keyboard.press("Tab");
      assert(await page.getByRole("dialog").evaluate((node:Element)=>node.contains(document.activeElement)));
      await page.keyboard.press("Escape");await page.getByRole("dialog").waitFor({state:"hidden"});
      await page.waitForFunction((node:HTMLElement)=>node===document.activeElement,await trigger.elementHandle(),{timeout:3000});
      const open=card.getByRole("button",{name:en?"View source":"查看来源",exact:true});
      await open.focus();await page.keyboard.press("Enter");
      await page.waitForURL(new RegExp("/sources/"+source.id));
      await page.getByRole("heading",{name:source.name,exact:true}).waitFor();
      await page.goBack();await card.waitFor();
      await page.goForward();await page.getByRole("heading",{name:source.name,exact:true}).waitFor();
      await page.reload();await page.getByRole("heading",{name:source.name,exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`navigation-source-${lang}.png`),animations:"disabled"});
      let unavailable=true;
      await page.route("**/api/v1/sources*",async(route:any)=>{
        if(unavailable && new URL(route.request().url()).pathname==="/api/v1/sources") return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:{code:"internal_error",message:"Unavailable",retryable:true}})});
        await route.fallback();
      });
      await page.goto(origin+"/#/sources");
      await page.getByRole("alert").waitFor();
      unavailable=false;
      await page.getByRole("button",{name:en?"Check again":"重新检查",exact:true}).click();
      await card.waitFor();
      assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    } finally {release();await context.unrouteAll({behavior:"wait"});await context.close();}
  }
});

test("admin keyboard filters and detail focus survive history navigation without writes in both layouts", async (t) => {
  const origin="http://127.0.0.1:18903",f=await circleFixture(t,{runtime:true,origin});
  const browser=await launchBrowser();t.after(()=>browser.close());
  for(const lang of ["zh-CN","en"]) {
    const en=lang==="en",context=await spaContext(browser,f,origin,lang,"owner"),page=await context.newPage();
    await page.emulateMedia({reducedMotion:"reduce"});
    const writes:string[]=[],errors:string[]=[];
    page.on("pageerror",(e:Error)=>errors.push(e.message));
    page.on("request",(r:any)=>{if(r.url().includes("/api/v1/")&&!['GET','HEAD'].includes(r.method()))writes.push(r.url());});
    try {
      await page.goto(origin+"/#/admin/users");
      const search=page.getByRole("textbox",{name:en?"Search nicknames":"搜索昵称",exact:true});
      await search.focus();await page.keyboard.type("alice");
      const role=page.getByRole("combobox",{name:en?"Role":"角色",exact:true});
      await role.focus();await page.keyboard.press("Space");
      await page.getByRole("listbox").waitFor();
      await page.waitForFunction(()=>document.activeElement?.getAttribute("role")==="option");
      await page.keyboard.press("End");
      const lastOption=page.getByRole("option").last();
      await page.waitForFunction((node:HTMLElement)=>node===document.activeElement,await lastOption.elementHandle());
      await page.keyboard.press("Enter");
      await page.waitForURL(/role=member/);
      assert.equal(await search.inputValue(),"alice",page.url());
      const row=page.getByRole("row").filter({hasText:"alice@example.invalid"});
      const details=row.getByRole("button",{name:en?"Details":"详情",exact:true});
      await details.focus();await page.keyboard.press("Enter");
      const dialog=page.getByRole("dialog");
      await dialog.getByText("alice@example.invalid",{exact:true}).waitFor();
      await page.keyboard.press("Tab");
      assert(await dialog.evaluate((node:Element)=>node.contains(document.activeElement)));
      if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`navigation-admin-details-${lang}.png`),animations:"disabled"});
      await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});
      await page.waitForFunction((node:HTMLElement)=>node===document.activeElement,await details.elementHandle());
      const filteredURL=page.url();
      const invitations=page.locator("main").getByRole("link",{name:en?"Invite a friend":"邀请朋友",exact:true});
      await invitations.focus();await page.keyboard.press("Enter");
      await page.waitForURL(/\/admin\/invites$/);
      await page.goBack();await row.waitFor();
      assert.equal(page.url(),filteredURL);assert.equal(await search.inputValue(),"alice");
      await page.goForward();await page.waitForURL(/\/admin\/invites$/);
      await page.goBack();await row.waitFor();await page.reload();await row.waitFor();
      assert.equal(await search.inputValue(),"alice");
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    } finally {await context.unrouteAll({behavior:"wait"});await context.close();}
  }
});
