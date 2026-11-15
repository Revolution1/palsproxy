import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {circleFixture} from '../fixtures/circle.ts';
import {launchBrowser,spaContext} from '../fixtures/spa-browser.ts';

test('asset application and announcement drafts survive transient failures and close on access denial',async t=>{
 const origin='http://127.0.0.1:18931',f=await circleFixture(t,{runtime:true,origin});
 const sourceResponse=await f.request('/sources','alice','POST',{name:'Draft source',kind:'manual',nodes:[{name:'Node',protocol:'ss',server:'example.invalid',port:443,password:'synthetic',cipher:'aes-128-gcm'}]});
 assert.equal(sourceResponse.status,201);const source=await sourceResponse.json();
 const assetResponse=await f.request('/recipes','alice','POST',{name:'Draft template',bundle:{sdk_version:'1',target:'clash-meta',payload:{kind:'template',format:'json',parameterDefinitions:{port:{type:'number',label:'Port',default:7894}},source:JSON.stringify({schema_version:2,base:{},parameter_bindings:{'mixed-port':'port'},bindings:{nodes:'script.nodes',groups:'script.groups',rules:'script.rules'}})}}});
 assert.equal(assetResponse.status,201);const asset=await assetResponse.json();
 const subscriptionResponse=await f.request('/subscriptions','alice','POST',{name:'Draft subscription',target:'clash-meta',inputs:[{source_id:source.id,required:true,selector:{mode:'all'}}]});
 assert.equal(subscriptionResponse.status,201);const subscription=await subscriptionResponse.json();
 const browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ['zh-CN','en']){
  const en=lang==='en';
  for(const kind of ['asset','subscription','notice']){
   const notice=kind==='notice',context=await spaContext(browser,f,origin,lang,notice?'owner':'alice'),page=await context.newPage();page.setDefaultTimeout(10000);
   const endpoint=notice?'/api/v1/admin/notices':kind==='asset'?`/api/v1/recipes/${asset.id}/versions/1`:`/api/v1/subscriptions/${subscription.id}`;
   let status=200;
   await page.route('**'+endpoint,async(route:any)=>{
    if(status===200)return route.fallback();
    return route.fulfill({status,contentType:'application/json',body:JSON.stringify({request_id:crypto.randomUUID(),error:{code:status===403?'forbidden':'internal_error',message:'Unavailable',retryable:status!==403,next_action:status===403?'request_access':'retry'}})});
   });
   const writes:string[]=[];page.on('request',(request:any)=>{if(request.url().includes('/api/v1/')&&!['GET','HEAD'].includes(request.method()))writes.push(request.url());});
   const reload=async(next:number)=>{
    await context.setOffline(true);await page.waitForFunction(()=>!navigator.onLine);status=next;
    const response=page.waitForResponse((response:any)=>new URL(response.url()).pathname===endpoint&&response.status()===next);
    await context.setOffline(false);await response;await page.locator('[role="alert"]').first().waitFor({state:'attached'});
   };
   try{
    await page.goto(origin+(notice?'/#/admin/notices':`/#/recipes/${asset.id}/versions/1/apply?subscription=${subscription.id}`));
    if(notice)await page.getByRole('button',{name:en?'New announcement':'新建公告',exact:true}).click();
    const field=page.getByLabel(notice?(en?'Announcement title':'公告标题'):'Port',{exact:true}),draft=notice?'Unsaved announcement':'7999';
    await field.fill(draft);await reload(503);
    assert.equal(await field.inputValue(),draft,kind+' draft was lost on temporary failure');
    await reload(403);assert.equal(await field.count(),0,kind+' draft remained after denial');
    if(notice)assert.equal(await page.getByRole('button',{name:en?'New announcement':'新建公告',exact:true}).count(),0);
    if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`asset-notice-denied-${kind}-${lang}.png`),fullPage:true,animations:'disabled'});
    status=200;await page.getByRole('button',{name:en?'Check again':'重新检查',exact:true}).first().click();
    if(notice){await page.getByRole('button',{name:en?'New announcement':'新建公告',exact:true}).waitFor();assert.equal(await page.getByRole('dialog').count(),0);}
    else{await field.waitFor();assert.equal(await field.inputValue(),'7894');}
    assert.deepEqual(writes,[]);
   }finally{await page.close();await context.unrouteAll({behavior:'wait'});await context.close();}
  }
 }
});
