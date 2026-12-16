import test from "node:test";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {circleFixture} from "../fixtures/circle.ts";
import {sharedManagedSource} from "../fixtures/managed-record.ts";
import {launchBrowser,spaContext} from "../fixtures/spa-browser.ts";
import {digest} from "../../src/services/setup.ts";

test("inventory attention loads node details on demand and links verified issues without writes",async t=>{
  const origin="http://127.0.0.1:18896";
  const f=await circleFixture(t,{runtime:true,origin});
  const id=await sharedManagedSource(f);
  const snapshot=await (await f.request('/machines/'+id+'/nodes','alice')).json();
  const token='pm_'+'e'.repeat(64);
  await f.db.prepare('INSERT INTO machine_credentials(id,machine_id,token_hash,created_at) VALUES(?,?,?,100)').bind(crypto.randomUUID(),id,await digest(token)).run();
  assert.equal((await f.request('/agent/heartbeat','unknown','POST',{boot_id:crypto.randomUUID(),sequence:1,sampled_at:new Date().toISOString(),agent_version:'test',applied_revision:snapshot.desired_revision,core_state:'running'},{Authorization:'Bearer '+token})).status,200);
  await f.request('/machines','bob','POST',{name:'Private Bob server'});
  const browser=await launchBrowser();t.after(()=>browser.close());
  for(const language of ['zh-CN','en']){
    const en=language==='en',context=await spaContext(browser,f,origin,language),page=await context.newPage();
    let detailReads=0,certificateReads=0,writes=0;
    page.on('request',(request:any)=>{
      const path=new URL(request.url()).pathname;
      if(path===`/api/v1/machines/${id}/nodes`||path===`/api/v1/machines/${id}/certificates`)detailReads++;
      if(path===`/api/v1/machines/${id}/certificates`)certificateReads++;
      if(path.startsWith('/api/v1/')&&!['GET','HEAD'].includes(request.method()))writes++;
    });
    try {
      await page.goto(origin+'/#/machines');
      const inspect=page.getByRole('button',{name:en?'Inspect issues for Travel server':'查看 Travel server 的问题',exact:true});
      await inspect.waitFor();
      const summary = page.getByRole("button", { name: en ? /Needs attention · TLS 1/ : /需要关注 · 证书 1/ });
      await summary.scrollIntoViewIfNeeded();
      if(en) await summary.click();
      else await summary.hover();
      const tip = page.getByRole("tooltip");
      await tip.waitFor();
      assert.ok((await tip.innerText()).includes(en ? "Certificate observations unavailable · 1" : "证书观察缺失或过期 · 1"));
      await page.keyboard.press("Escape");
      assert.equal(certificateReads,0); // The existing monitor separately reads its node selector.
      assert.equal(await page.getByText('Private Bob server',{exact:true}).count(),0);
      if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`machine-summary-${language}.png`),fullPage:true,animations:'disabled'});
      await inspect.click();
      const sheet=page.getByRole('dialog');
      const issue=sheet.getByRole('link',{name:/Travel node/});
      await issue.waitFor();
      assert.equal(certificateReads,1);
      assert(detailReads>=2);
      assert.equal(await issue.getAttribute('href'),`#/machines/${id}/nodes/${snapshot.items[0].node_id}?tab=connection`);
      if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`machine-attention-${language}.png`),fullPage:true,animations:'disabled'});
      await page.keyboard.press('Escape');await sheet.waitFor({state:'hidden'});
      await inspect.and(page.locator(':focus')).waitFor();
      await inspect.click();await issue.waitFor();
      let fail=true;
      const endpoint=origin+`/api/v1/machines/${id}/certificates`;
      await page.route(endpoint,(route:any)=>fail?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({request_id:crypto.randomUUID(),error:{code:'internal_error',message:'Unavailable',retryable:true,next_action:'retry'}})}):route.fallback());
      await sheet.getByRole('button',{name:en?'Refresh issues':'刷新待处理事项',exact:true}).click();
      await sheet.getByRole('alert').waitFor();
      assert.equal(await issue.count(),0);
      fail=false;
      await sheet.getByRole('button',{name:en?'Check again':'重新检查',exact:true}).click();
      await issue.waitFor();await issue.click();
      await page.waitForURL(`**/#/machines/${id}/nodes/${snapshot.items[0].node_id}?tab=connection`);
      await page.getByRole('heading',{name:'Travel node',exact:true,level:1}).waitFor();
      assert.equal(writes,0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    } finally {await page.close();await context.unrouteAll({behavior:'wait'});await context.close();}
  }
});
