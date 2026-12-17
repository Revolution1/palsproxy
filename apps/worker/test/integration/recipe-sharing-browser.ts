import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {circleFixture} from '../fixtures/circle.ts';
import {launchBrowser,spaContext} from '../fixtures/spa-browser.ts';

test('members explicitly share a fixed asset, copy privately and revoke future access in both languages',async t=>{
 const origin='http://127.0.0.1:18880',f=await circleFixture(t,{runtime:true,origin}),browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ['zh-CN','en']){
  const en=lang==='en',name='Friends processing '+lang;
  const created=await f.request('/recipes','alice','POST',{name,bundle:{sdk_version:'1',target:'clash-meta',payload:{kind:'script',language:'javascript',source:'export default ctx => ({nodes:ctx.nodes});',parameterDefinitions:{label:{type:'string',label:'Group name',default:'Friends'}}}}});assert.equal(created.status,201);const asset=await created.json();
  const owner=await spaContext(browser,f,origin,lang),reader=await spaContext(browser,f,origin,lang,'bob'),page=await owner.newPage(),friend=await reader.newPage();
  const shot=async(p:any,label:string)=>{if(process.env.PALSPROXY_SCREENSHOT_DIR)await p.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`asset-sharing-${label}-${lang}.png`),fullPage:false,animations:'disabled'});};
  await page.goto(origin+`/#/recipes/${asset.id}/versions/1`);
  const publish=page.getByRole('button',{name:en?'Share version 1':'共享版本 1',exact:true});await publish.click();
  await shot(page,'publish-confirm');await page.getByRole('alertdialog').getByRole('button',{name:en?'Cancel':'取消',exact:true}).click();
  assert.equal((await (await f.request(`/recipes/${asset.id}/sharing`,'alice')).json()).published_version,null);
  for(const status of [503,403]){
   await publish.click();await page.getByRole('alertdialog').waitFor();
   const endpoint=origin+'/api/v1/recipes/'+asset.id+'/sharing';
   await page.route(endpoint,(route:any)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify({request_id:crypto.randomUUID(),error:{code:status===403?'forbidden':'internal_error',message:'Unavailable',retryable:status===503,next_action:status===403?'request_access':'retry'}})}));
   await owner.setOffline(true);await page.waitForFunction(()=>!navigator.onLine);
   const read=page.waitForResponse((response:any)=>response.url()===endpoint&&response.status()===status);
   await owner.setOffline(false);await read;
   await page.getByRole('alertdialog').waitFor({state:'hidden'});
   await page.unroute(endpoint);
   await page.getByRole('button',{name:en?'Check again':'重新检查',exact:true}).click();
   await publish.waitFor();assert.equal(await page.getByRole('alertdialog').count(),0,'old sharing confirmation reopened');
   assert.equal((await(await f.request('/recipes/'+asset.id+'/sharing','alice')).json()).published_version,null);
  }
  await publish.click();await page.getByRole('alertdialog').getByRole('button',{name:en ? "Share version 1" : "共享版本 1",exact:true}).click();
  await page.getByText(en?'Version 1 is shared with the circle':'正在向朋友圈共享版本 1',{exact:true}).waitFor();
  await friend.goto(origin+'/#/recipes?catalog=shared&part=scripts');await friend.getByRole('link',{name,exact:true}).waitFor();await shot(friend,'catalog');
  await friend.getByRole('link',{name,exact:true}).click();await friend.locator('pre').filter({hasText:'export default'}).waitFor();assert.equal(await friend.getByRole('textbox').count(),0);await shot(friend,'detail');
  await friend.getByRole('button',{name:en?'Copy to my library':'复制到我的资产',exact:true}).click();const dialog=friend.getByRole('dialog');await dialog.getByLabel(en?'Copy name':'副本名称',{exact:true}).fill('My own '+lang);await shot(friend,'copy');
  const requestKeys:string[]=[];
  if(en)await reader.route(origin+`/api/v1/recipe-shares/${asset.id}/copies`,async(route:any)=>{
    const req=route.request();requestKeys.push((await req.allHeaders())['idempotency-key']);
    if(requestKeys.length===1){const result=await f.dispatch(req.url(),{method:'POST',headers:await req.allHeaders(),body:req.postData()});assert.equal(result.status,201);await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'internal_error',message:'Lost response',retryable:true}})});}else await route.fallback();
  });
  await dialog.getByRole('button',{name:en?'Copy to my library':'复制到我的资产',exact:true}).click();
  if(en){await dialog.getByRole('button',{name:'Check copy result',exact:true}).waitFor();assert.equal(await dialog.getByLabel('Copy name',{exact:true}).isDisabled(),true);await dialog.getByRole('button',{name:'Check copy result',exact:true}).click();assert.equal(requestKeys.length,2);assert.equal(requestKeys[0],requestKeys[1]);}
  await friend.waitForURL((url:URL)=>/\/recipes\/[a-f0-9-]+\/versions\/1/.test(url.hash));
  await friend.getByRole('heading',{name:'My own '+lang,exact:true}).waitFor();
  const copyId=friend.url().match(/recipes\/([a-f0-9-]+)\/versions/)![1];
  await friend.getByText(en?'Only you can access this asset':'仅自己可见',{exact:true}).waitFor();await shot(friend,'private-copy');
  assert.equal((await f.request(`/recipes/${asset.id}/versions/1`,'bob')).status,404);
  await page.getByRole('button',{name:en?'Stop sharing':'停止共享',exact:true}).click();await page.getByRole('alertdialog').getByRole('button',{name:en ? "Stop sharing" : "停止共享",exact:true}).click();await page.getByText(en?'Only you can access this asset':'仅自己可见',{exact:true}).waitFor();
  await friend.goto(origin+`/#/recipes/shared/${asset.id}`);await friend.getByRole('alert').waitFor();assert.equal(await friend.getByRole('button',{name:en?'Copy to my library':'复制到我的资产',exact:true}).count(),0);
  assert.equal((await f.request(`/recipes/${copyId}/versions/1`,'bob')).status,200);
  assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM recipes WHERE owner_id=? AND name=?').bind(f.ids.bob,'My own '+lang).first<{n:number}>())?.n,1);
  assert.equal(await friend.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await owner.close();await reader.close();
 }
});
