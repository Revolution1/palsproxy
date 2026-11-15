import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {circleFixture} from '../fixtures/circle.ts';
import {sharedManagedSource} from '../fixtures/managed-record.ts';
import {NodeDNSService} from '../../src/services/node-dns.ts';
import {digest} from '../../src/services/setup.ts';
import {launchBrowser,spaContext} from '../fixtures/spa-browser.ts';
test('expected DNS UI detects extra AAAA, recovers lost save replies, protects drafts and expires comparisons',async t=>{
 const origin='http://127.0.0.1:18895',f=await circleFixture(t,{runtime:true,origin}),p={id:f.ids.alice,role:'member' as const,kind:'session' as const,created_at:100,hash:await digest(f.cookies.alice.split('=')[1])};
 const browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ['zh-CN','en']){
  const en=lang==='en',id=await sharedManagedSource(f),node=(await(await f.request('/machines/'+id+'/nodes','alice')).json()).items[0];
  await new NodeDNSService(f.env,p,{resolve:async()=>[{type:'A',state:'resolved',dnssec_verified:false,records:[{address:'192.0.2.1',ttl:300}],error:null},{type:'AAAA',state:'resolved',dnssec_verified:false,records:[{address:'2001:db8::2',ttl:300}],error:null}]}).check(id,node.node_id);
  const context=await spaContext(browser,f,origin,lang),page=await context.newPage(),path=`/machines/${id}/nodes/${node.node_id}/dns-expectation`,url=origin+'/api/v1'+path;
  await page.goto(origin+`/#/machines/${id}/nodes/${node.node_id}?tab=connection`);
  const region=page.getByRole('region',{name:en?'Expected DNS addresses':'预期解析地址',exact:true}),edit=region.getByRole('button',{name:en?'Edit expected addresses':'编辑预期地址',exact:true});
  await edit.click();let dialog=page.getByRole('dialog');await dialog.getByLabel('IPv4 · A',{exact:true}).fill('192.0.2.1');
  let lose=true;const keys:string[]=[];
  await page.route(url,async(route:any)=>{if(route.request().method()!=='PUT')return route.fallback();const headers=await route.request().allHeaders();keys.push(headers['idempotency-key']);if(!lose)return route.fallback();lose=false;assert.equal((await f.request(path,'alice','PUT',JSON.parse(route.request().postData()),{'If-Match':headers['if-match'],'Idempotency-Key':headers['idempotency-key']})).status,200);await route.abort('failed');});
  await dialog.getByRole('button',{name:en?'Save':'保存',exact:true}).click();await dialog.getByRole('alert').waitFor();await dialog.getByRole('button',{name:en?'Save':'保存',exact:true}).click();
  await region.getByText(en?'DNS addresses differ from the expected set.':'解析地址与预期集合不一致。',{exact:true}).waitFor();assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);assert.equal((await(await f.request(path,'alice')).json()).revision,2);
  assert.equal(await region.getByText(en?"DNS addresses differ from the expected set.":"解析地址与预期集合不一致。",{exact:true}).count(),1);assert.equal((await region.innerText()).includes(".includes(state"),false);await region.getByText(/2001:db8::2/).waitFor();await page.unroute(url);
  await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();window.scrollTo({top:0,behavior:'instant'});});
  if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`dns-expectation-mismatch-${lang}.png`),fullPage:true});
  await edit.click();dialog=page.getByRole('dialog');await dialog.getByLabel('IPv6 · AAAA',{exact:true}).fill('2001:0db8:0:0:0:0:0:2');await dialog.getByRole('button',{name:en?'Save':'保存',exact:true}).click();
  const match=en?'Resolved addresses match the expected set.':'解析地址与预期集合一致。';await region.getByText(match,{exact:true}).waitFor();assert.equal((await(await f.request(path,'alice')).json()).ipv6[0],'2001:db8::2');
  await edit.click();dialog=page.getByRole('dialog');await dialog.getByLabel('IPv4 · A',{exact:true}).fill('192.0.2.99');await dialog.getByRole('button',{name:en?'Cancel':'取消',exact:true}).click();await page.getByRole('alertdialog').waitFor();await page.getByRole('alertdialog').getByRole('button',{name:en?'Discard and leave':'放弃修改并离开',exact:true}).click();await region.getByText(match,{exact:true}).waitFor();assert.deepEqual((await(await f.request(path,'alice')).json()).ipv4,['192.0.2.1']);
  await page.route(url,(route:any)=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'internal_error',message:'Unavailable'}})}));await page.reload();await region.getByRole('alert').waitFor();assert.equal(await region.getByText(match,{exact:true}).count(),0);await page.unroute(url);await region.getByRole('button',{name:en?'Check again':'重新检查',exact:true}).click();await region.getByText(match,{exact:true}).waitFor();
  await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();window.scrollTo({top:0,behavior:'instant'});});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert(await edit.isEnabled());
  if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`dns-expectation-${lang}.png`),fullPage:true});
  await page.clock.setFixedTime(new Date(Date.now()+301000));await region.getByText(en?'Run a new DNS check before comparing addresses.':'请重新检查 DNS 后再核对地址。',{exact:true}).waitFor();assert.equal(await region.getByText(match,{exact:true}).count(),0);
  await context.close();
 }
});
