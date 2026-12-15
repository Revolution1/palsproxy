import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {circleFixture} from '../fixtures/circle.ts';
import {sharedManagedSource} from '../fixtures/managed-record.ts';
import {launchBrowser,spaContext} from '../fixtures/spa-browser.ts';

test('server, node and DNS drafts survive transient reads and close on access denial',async t=>{
 const origin='http://127.0.0.1:18930',f=await circleFixture(t,{runtime:true,origin});
 const machine=await sharedManagedSource(f),node=(await(await f.request('/machines/'+machine+'/nodes','alice')).json()).items[0];
 const browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ['zh-CN','en']){
  const en=lang==='en';
  for(const kind of ['node','machine','dns']){
   t.diagnostic(lang+' '+kind);
   const context=await spaContext(browser,f,origin,lang),page=await context.newPage();page.setDefaultTimeout(10000);
   const path='/machines/'+machine+(kind==='machine'?'':'/nodes/'+node.node_id),endpoint='/api/v1'+path+(kind==='dns'?'/dns-expectation':'');
   page.on('requestfailed',(request:any)=>t.diagnostic('browser request failure: '+request.failure()?.errorText));
   const writes:string[]=[];page.on('request',(request:any)=>{if(request.url().includes('/api/v1/')&&!['GET','HEAD'].includes(request.method()))writes.push(request.url());});
   let status=200;
   await page.route('**'+endpoint,async(route:any)=>{
    if(status!==200)return route.fulfill({status,contentType:'application/json',body:JSON.stringify({request_id:crypto.randomUUID(),error:{code:status===403?'forbidden':'internal_error',message:'Unavailable',retryable:status!==403,next_action:status===403?'request_access':'retry'}})});
    return route.fallback();
   });
   const reread=async(next:number)=>{
    await context.setOffline(true);await page.waitForFunction(()=>!navigator.onLine);status=next;
    const read=page.waitForResponse((response:any)=>new URL(response.url()).pathname===endpoint&&response.status()===next);
    await context.setOffline(false);await read;
    await page.locator('[role="alert"]').first().waitFor({state:'attached'});
   };
   try{
    await page.goto(origin+'/#'+path+'?tab='+(kind==='machine'?'settings':kind==='dns'?'connection':'overview'));
    const selector=kind==='machine'?'#machine-edit-name':kind==='node'?'#node-name':'#dns-expected-v4';
    if(kind==='node')await page.getByRole('button',{name:en?'Edit endpoint':'编辑入口',exact:true}).click();
    if(kind==='dns')await page.getByRole('button',{name:en?'Edit expected addresses':'编辑预期地址',exact:true}).click();
    const draft=kind==='dns'?'192.0.2.44':'Unsaved '+kind+' draft';
    await page.locator(selector).fill(draft);
    await reread(503);
    assert.equal(await page.locator(selector).inputValue(),draft,'temporary read failure discarded '+kind+' draft');
    await reread(403);
    assert.equal(await page.locator(selector).count(),0,'access denial retained '+kind+' editor');
    assert.equal(await page.getByRole('dialog').count(),0,'access denial retained dialog');
    await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();window.scrollTo({top:0,behavior:'instant'});});
    await page.waitForFunction(()=>window.scrollY===0);
    if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`machine-access-${kind}-${lang}.png`),fullPage:true,animations:'disabled'});
    status=200;await page.getByRole('button',{name:en?'Check again':'重新检查',exact:true}).first().click();
    if(kind==='machine'){
     await page.locator(selector).waitFor();assert.notEqual(await page.locator(selector).inputValue(),draft);
    }else{
     await page.getByRole('button',{name:en?'Edit endpoint':'编辑入口',exact:true}).waitFor();
     assert.equal(await page.getByRole('dialog').count(),0,'retry reopened stale operation');
    }
    assert.deepEqual(writes,[]);
   }finally{await page.close();await context.unrouteAll({behavior:'wait'});await context.close();}
  }
 }
});
