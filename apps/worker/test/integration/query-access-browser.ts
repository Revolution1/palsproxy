import test from 'node:test';
import assert from 'node:assert/strict';
import {circleFixture} from '../fixtures/circle.ts';
import {launchBrowser,spaContext} from '../fixtures/spa-browser.ts';
test('cached management forms disappear when current access is denied and recover after retry',async t=>{
 const origin='http://127.0.0.1:18925',f=await circleFixture(t,{runtime:true,origin});
 const browser=await launchBrowser();t.after(()=>browser.close());
 for(const path of ['site','access','limits']){
  const context=await spaContext(browser,f,origin,'en','owner'),page=await context.newPage();
  try{
   await page.goto(origin+'/#/admin/'+path);
   await page.locator('form').waitFor();
   let denied=true;
   await page.route('**/api/v1/admin/'+path,async(route:any)=>{
    if(denied)return route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({request_id:crypto.randomUUID(),error:{code:'forbidden',message:'Unavailable',retryable:false,next_action:"request_access"}})});
    await route.fallback();
   });
   await page.goto(origin+'/#/activity');
   await page.getByRole('heading',{level:1}).waitFor();
   await page.goto(origin+'/#/admin/'+path);
   await page.getByRole('alert').waitFor();
   assert.equal(await page.locator('form').count(),0);
   denied=false;
   await page.getByRole('button',{name:'Check again',exact:true}).click();
   await page.locator('form').waitFor();
  }finally{await context.unrouteAll({behavior:'wait'});await context.close();}
 }
});
