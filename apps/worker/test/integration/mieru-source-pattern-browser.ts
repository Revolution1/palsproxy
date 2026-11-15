import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {parse} from 'yaml';
import {circleFixture} from '../fixtures/circle.ts';
import {launchBrowser,spaContext} from '../fixtures/spa-browser.ts';

test('manual Mieru pattern edit and clearing preserve credentials in both languages',async t=>{
 const origin='http://127.0.0.1:18812',f=await circleFixture(t,{runtime:true,origin}),browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ['zh-CN','en']){
  const en=lang==='en',context=await spaContext(browser,f,origin,lang),page=await context.newPage(),secret='synthetic-'+crypto.randomUUID();
  try{
   await page.goto(origin+'/#/sources/new');await page.getByLabel(en?'Source name':'来源名称',{exact:true}).fill('Mieru pattern '+lang);
   await page.getByRole('combobox',{name:en?'Source type':'来源类型',exact:true}).click();await page.getByRole('option',{name:en?'Enter nodes manually':'手动填写节点',exact:true}).click();
   await page.getByRole('combobox',{name:en?'Protocol':'协议',exact:true}).click();await page.getByRole('option',{name:'Mieru',exact:true}).click();
   await page.getByLabel(en?'Node name':'节点名称',{exact:true}).fill('Manual Mieru');await page.getByLabel(en?'Server address':'服务器地址',{exact:true}).fill('mieru.example.invalid');await page.getByLabel(en?'Port':'端口',{exact:true}).fill('443');await page.getByLabel(en?'Proxy username':'代理用户名',{exact:true}).fill('test-member');await page.getByLabel(en?'Node password':'节点密码',{exact:true}).fill(secret);
   await page.getByLabel(en?'Traffic pattern (optional)':'流量模式（可选）',{exact:true}).fill('CI4B');
   const saved=page.waitForResponse((r:any)=>r.url().endsWith('/api/v1/sources')&&r.request().method()==='POST');await page.getByRole('button',{name:en?'Save source':'保存来源',exact:true}).click();const response=await saved;assert.equal(response.status(),201);const source=await response.json();
   await page.goto(origin+`/#/sources/${source.id}?tab=nodes`);let previousID=source.nodes[0].id;
   for(const value of ['CAA=','']){
    await page.getByRole('button',{name:(en?'Edit node ':'编辑节点 ')+'Manual Mieru',exact:true}).click();const editor=page.getByRole('dialog');const pattern=editor.getByLabel(en?'Traffic pattern (optional)':'流量模式（可选）',{exact:true});assert.equal(await pattern.inputValue(),value===''?'CAA=':'CI4B');assert.equal(await editor.getByLabel(en?'Node password':'节点密码',{exact:true}).inputValue(),'');assert(!(await page.content()).includes(secret));await pattern.fill(value);await pattern.scrollIntoViewIfNeeded();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`mieru-pattern-${value?'edit':'clear'}-${lang}.png`),fullPage:false,animations:'disabled'});
    await editor.getByRole('button',{name:en?'Review node changes':'检查节点变更',exact:true}).click();const review=page.getByRole('alertdialog');await review.getByRole('button',{name:en?'Confirm action':'确认操作',exact:true}).click();await editor.waitFor({state:'hidden'});
    const current=await(await f.request('/sources/'+source.id,'alice')).json();assert.notEqual(current.nodes[0].id,previousID);previousID=current.nodes[0].id;
    const created=await f.request('/subscriptions','alice','POST',{name:'Pattern verify '+value,target:'clash-meta',inputs:[{source_id:source.id,required:true,selector:{mode:'all'}}]});assert.equal(created.status,201);const sub=await created.json();const link=await(await f.request(`/subscriptions/${sub.id}/link`,'alice')).json();const download=await f.request(new URL(link.url).pathname.replace('/api/v1',''),'unknown');assert.equal(download.status,200);const proxy=parse(await download.text()).proxies[0];assert.equal(proxy.password,secret);assert.equal(proxy['traffic-pattern'],value||undefined);
   }
  }finally{await context.close();}
 }
});
