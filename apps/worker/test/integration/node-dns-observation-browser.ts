import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {circleFixture} from '../fixtures/circle.ts';
import {sharedManagedSource} from '../fixtures/managed-record.ts';
import {NodeDNSService} from '../../src/services/node-dns.ts';
import {digest} from '../../src/services/setup.ts';
import {launchBrowser,spaContext} from '../fixtures/spa-browser.ts';
test('saved DNS checks reload, expire, invalidate after node edit and recover through the real check API',async t=>{
 const origin='http://127.0.0.1:18894',f=await circleFixture(t,{runtime:true,origin}),p={id:f.ids.alice,role:'member' as const,kind:'session' as const,created_at:100,hash:await digest(f.cookies.alice.split('=')[1])};
 const browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ['zh-CN','en']){
  const en=lang==='en',id=await sharedManagedSource(f),snapshot=await(await f.request('/machines/'+id+'/nodes','alice')).json(),node=snapshot.items[0];
  await new NodeDNSService(f.env,p,{resolve:async()=>[{type:'A',state:'resolved',dnssec_verified:false,records:[{address:'192.0.2.25',ttl:120}],error:null},{type:'AAAA',state:'no_records',dnssec_verified:false,records:[],error:null}]}).check(id,node.node_id);
  const context=await spaContext(browser,f,origin,lang),page=await context.newPage(),path=`/#/machines/${id}/nodes/${node.node_id}?tab=connection`;
  await page.goto(origin+path);await page.getByText(/192\.0\.2\.25 ·/).waitFor();await page.reload();await page.getByText(/192\.0\.2\.25 ·/).waitFor();
  const current=en?'Last DNS observation is within its observation window; it does not confirm the expected server address.':'上次解析观测仍在有效窗口内，但不代表地址与预期服务器一致。';
  await page.getByText(current,{exact:true}).waitFor();
  await page.clock.setFixedTime(new Date(Date.now()+121000));await page.getByText(en?'This DNS observation has expired. Check again before using it.':'解析观测已过期，请重新检查。',{exact:true}).waitFor();
  await page.clock.setFixedTime(new Date());
  assert.equal((await f.request(`/machines/${id}/nodes/${node.node_id}`,'alice','PUT',{node_revision:node.revision,name:node.name,settings:{...node.settings,server:'192.0.2.10'}},{'If-Match':`"${snapshot.machine_revision}"`})).status,200);
  const changedHealth=await(await f.request(`/machines/${id}/nodes/${node.node_id}/health`,'alice')).json();assert.equal(changedHealth.layers.find((row:any)=>row.layer==='dns').state,'unknown');
  await page.reload();await page.getByText(en?'Node configuration changed. The results below belong to an earlier version; check again.':'节点配置已变化，下方是旧版本的解析结果，请重新检查。',{exact:true}).waitFor();
  await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();window.scrollTo({top:0,behavior:'instant'});});
  if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`dns-observation-changed-${lang}.png`),fullPage:true});
  await page.getByRole('button',{name:en?'Check DNS':'检查解析',exact:true}).click();
  const literal=en?'The node uses an IP address; no DNS lookup is required.':'节点使用 IP 地址，无需 DNS 解析。';await page.getByText(literal,{exact:true}).waitFor();await page.reload();await page.getByText(literal,{exact:true}).waitFor();assert.equal(await page.getByText(/192\.0\.2\.25 ·/).count(),0);
  const literalHealth=await(await f.request(`/machines/${id}/nodes/${node.node_id}/health`,'alice')).json();assert.equal(literalHealth.layers.find((row:any)=>row.layer==='dns').state,'not_applicable');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const url=origin+`/api/v1/machines/${id}/nodes/${node.node_id}/dns-check`;
  await page.route(url,(route:any)=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'internal_error',message:'Unavailable'}})}));await page.reload();await page.getByRole('alert').first().waitFor();assert.equal(await page.getByText(literal,{exact:true}).count(),0);
  await page.unroute(url);await page.getByRole('button',{name:en?'Check again':'重新检查',exact:true}).click();await page.getByText(literal,{exact:true}).waitFor();
  await page.evaluate(()=>{(document.activeElement as HTMLElement)?.blur();window.scrollTo({top:0,behavior:'instant'});});
  if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`dns-observation-${lang}.png`),fullPage:true});
  await context.close();
 }
});
