import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {circleFixture} from '../fixtures/circle.ts';
import {sharedManagedSource} from '../fixtures/managed-record.ts';
import {launchBrowser,spaContext} from '../fixtures/spa-browser.ts';
test('inline DNS credentials create, retry lost responses, rotate, revoke and protect drafts in both layouts',async t=>{
 const origin='http://127.0.0.1:18896',f=await circleFixture(t,{runtime:true,origin}),browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ['zh-CN','en']){
  const en=lang==='en',machine=await sharedManagedSource(f),node=(await(await f.request('/machines/'+machine+'/nodes','alice')).json()).items[0],context=await spaContext(browser,f,origin,lang),page=await context.newPage();
  await page.goto(origin+`/#/machines/${machine}/nodes/${node.node_id}?tab=connection`);
  const region=page.getByRole('region',{name:en?'DNS connections':'DNS 授权',exact:true}),name='Cloudflare '+lang;
  await region.getByRole('button',{name:en?'Add Cloudflare access':'添加 Cloudflare 授权',exact:true}).click();let dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:en?'Save':'保存',exact:true}).click();await dialog.getByText(en?'Please check the fields you entered.':'请检查填写的内容。',{exact:true}).first().waitFor();assert.equal(await dialog.getByLabel(en?'Connection name':'授权名称',{exact:true}).getAttribute('aria-invalid'),'true');
  await dialog.getByRole('button',{name:en?'Cancel':'取消',exact:true}).click();await dialog.waitFor({state:'hidden'});await region.getByRole('button',{name:en?'Add Cloudflare access':'添加 Cloudflare 授权',exact:true}).click();dialog=page.getByRole('dialog');
  await dialog.getByLabel(en?'Connection name':'授权名称',{exact:true}).fill(name);
  await dialog.getByLabel('Cloudflare zone ID',{exact:true}).fill('a'.repeat(32));
  await dialog.getByLabel(en?'Zone domain':'Zone 域名',{exact:true}).fill('example.invalid');
  const tokenLabel=en?'Cloudflare API token':'Cloudflare API 令牌';const token='browser-fixture-token-123456789';await dialog.getByLabel(tokenLabel,{exact:true}).fill(token);assert.equal(await dialog.getByLabel(tokenLabel,{exact:true}).getAttribute('type'),'password');
  await dialog.evaluate((el:any)=>{el.scrollTop=0;});
  if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`dns-credentials-editor-${lang}.png`)});
  const url=origin+'/api/v1/dns-connections';let lose=true;const keys:string[]=[];let id='';
  await page.route(url,async(route:any)=>{if(route.request().method()!=='POST')return route.fallback();const headers=await route.request().allHeaders();keys.push(headers['idempotency-key']);if(!lose)return route.fallback();lose=false;const response=await f.request('/dns-connections','alice','POST',JSON.parse(route.request().postData()),{'Idempotency-Key':headers['idempotency-key']});assert.equal(response.status,201);id=(await response.json()).id;await route.abort('failed');});
  await dialog.getByRole('button',{name:en?'Save':'保存',exact:true}).click();await dialog.getByRole('button',{name:en?'Check save result':'核对保存结果',exact:true}).waitFor();assert(await dialog.getByLabel(tokenLabel,{exact:true}).isDisabled());
  await dialog.getByRole('button',{name:en?'Check save result':'核对保存结果',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);await page.unroute(url);
  const card=region.getByRole('article',{name,exact:true});await card.waitFor();assert.equal((await(await f.request('/dns-connections/'+id,'alice')).json()).revision,1);assert.equal((await page.locator('body').innerText()).includes(token),false);
  await card.getByRole('button',{name:en?'Replace token':'更换令牌',exact:true}).click();dialog=page.getByRole('dialog');assert.equal(await dialog.getByLabel(tokenLabel,{exact:true}).inputValue(),'');await dialog.getByLabel(tokenLabel,{exact:true}).fill('new-browser-fixture-token-123456789');await dialog.getByRole('button',{name:en?'Save':'保存',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal((await(await f.request('/dns-connections/'+id,'alice')).json()).revision,2);
  await region.getByRole('button',{name:en?'View my connections':'查看我的授权',exact:true}).click();await card.waitFor();assert.equal(await card.count(),1);
  await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();window.scrollTo({top:0,behavior:'instant'});});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`dns-credentials-${lang}.png`),fullPage:true});
  await page.route(url,(route:any)=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'internal_error',message:'Unavailable'}})}));await region.getByRole('region',{name:en?'Saved DNS connections':'已保存的 DNS 授权',exact:true}).getByRole('button',{name:en?'Refresh':'刷新',exact:true}).click();await region.getByRole('alert').waitFor();assert.equal(await card.count(),0);await page.unroute(url);await region.getByRole('button',{name:en?'Check again':'重新检查',exact:true}).click();await card.waitFor();
  await card.getByRole('button',{name:en?'Revoke access':'撤销授权',exact:true}).click();dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:en?'Revoke stored access':'撤销本地授权',exact:true}).click();await dialog.waitFor({state:'hidden'});await card.getByText(en?'Revoked':'已撤销',{exact:true}).waitFor();assert.equal(await card.getByRole('button').count(),0);assert.equal((await(await f.request('/dns-connections/'+id,'alice')).json()).status,'revoked');
  await region.getByRole('button',{name:en?'Add Cloudflare access':'添加 Cloudflare 授权',exact:true}).click();dialog=page.getByRole('dialog');assert.equal(await dialog.getByLabel(tokenLabel,{exact:true}).inputValue(),'');await dialog.getByLabel(en?'Connection name':'授权名称',{exact:true}).fill('discard me');await dialog.getByRole('button',{name:en?'Cancel':'取消',exact:true}).click();await page.getByRole('alertdialog').getByRole('button',{name:en?'Discard and leave':'放弃修改并离开',exact:true}).click();await dialog.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('browser-fixture-token')||JSON.stringify(sessionStorage).includes('browser-fixture-token')),false);
  await context.close();
 }
});
