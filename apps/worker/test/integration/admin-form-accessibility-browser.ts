import test from "node:test";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {circleFixture} from "../fixtures/circle.ts";
import {launchBrowser,spaContext} from "../fixtures/spa-browser.ts";

test("administrative form errors are keyboard reachable and linked to inputs without writes in both languages",async t=>{
 const origin="http://127.0.0.1:18921",f=await circleFixture(t,{runtime:true,origin});
 const browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ["zh-CN","en"]){
  const en=lang==="en";
  for(const [path,selector,value] of [["site","#site-site_name",""],["access","#access-member_limit","0"],["limits","#usage-sources_per_member","0"],["notices","#notice-body",""]]){
   const context=await spaContext(browser,f,origin,lang,"owner"),page=await context.newPage();
   const writes:string[]=[],errors:string[]=[];
   page.on("request",(r:any)=>{if(r.url().includes('/api/v1/')&&!['GET','HEAD'].includes(r.method()))writes.push(r.url());});
   page.on("pageerror",(e:Error)=>errors.push(e.message));
   try{
    await page.emulateMedia({reducedMotion:"reduce"});
    await page.goto(origin+"/#/admin/"+path);
    if(path==="notices"){
     const open=page.getByRole('button',{name:en?'New announcement':'新建公告',exact:true});
     await open.focus();await page.keyboard.press('Enter');
     await page.locator('#notice-title').fill('Keyboard draft');
    }
    const input=page.locator(selector);await input.fill(value);
    const save=page.locator('form').filter({has:input}).getByRole('button',{name:path==='notices'?(en?'Save draft':'保存草稿'):(en?'Save':'保存'),exact:true});
    await save.focus();await page.keyboard.press('Enter');
    await page.waitForFunction((id:string)=>document.querySelector(id)?.getAttribute('aria-invalid')==='true',selector);
    const described=await input.getAttribute('aria-describedby');assert(described);
    await page.locator('#'+described).waitFor();assert.equal(await page.locator('#'+described).getAttribute('role'),'alert');
    // Registered fields return focus to the first invalid control.
    await page.waitForFunction((id:string)=>document.querySelector(id)===document.activeElement,selector);
    if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`admin-form-${path}-${lang}.png`),fullPage:true,animations:'disabled'});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(path==='notices'){
     await page.keyboard.press('Escape');await page.getByRole('alertdialog').waitFor();
     await page.getByRole('button',{name:en?'Keep editing':'继续编辑',exact:true}).click();
     await page.getByRole('alertdialog').waitFor({state:'hidden'});
     assert.equal(await page.locator('#notice-title').inputValue(),'Keyboard draft');
     await page.keyboard.press('Escape');await page.getByRole('alertdialog').waitFor();
     await page.getByRole('alertdialog').getByRole('button').last().click();
     await page.getByRole('dialog').waitFor({state:'hidden'});
    }
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   }finally{await context.unrouteAll({behavior:'wait'});await context.close();}
  }
 }
});
