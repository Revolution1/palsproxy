import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve,join} from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {startMihomo,startSingBox} from './mihomo-client.ts';
import {parse} from 'yaml';
import {circleFixture} from '../fixtures/circle.ts';
import {launchBrowser,spaContext} from '../fixtures/spa-browser.ts';

test('Authenticated proxy source creation and edit preserve credentials and load in Mihomo in both languages',async(t)=>{
 const selected=process.env.PALSPROXY_SOURCE_PROTOCOL;
 const protocol=selected==='naive'||selected==='mieru'||selected==='hysteria'||selected==='tuic'||selected==='hysteria2'||selected==='anytls'||selected==='socks'?selected:'http';
 const label={naive:'Naive',mieru:'Mieru',hysteria:'Hysteria',tuic:'TUIC',hysteria2:'Hysteria2',anytls:'AnyTLS',socks:'SOCKS5',http:'HTTP'}[protocol];
 const implicitTLS=['naive','hysteria','tuic','hysteria2','anytls'].includes(protocol);
 const nodeName='Manual '+label,renamedName='Renamed '+label;
 const startClient=protocol==='naive'?startSingBox:startMihomo;
 const readProxy=(text:string)=>protocol==='naive'?JSON.parse(text).outbounds.find((node:any)=>node.type==='naive'):parse(text).proxies[0];
 const executable=protocol==='naive'?process.env.PALSPROXY_SING_BOX_BIN:process.env.PALSPROXY_MIHOMO_BIN;assert(executable);
 const temporary=await mkdtemp(join(tmpdir(),'palsproxy-http-client-'));t.after(()=>rm(temporary,{recursive:true,force:true}));
 const origin='http://127.0.0.1:18803',f=await circleFixture(t,{runtime:true,origin}),browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ['zh-CN','en']){
  const en=lang==='en',context=await spaContext(browser,f,origin,lang),page=await context.newPage(),secret=crypto.randomUUID(),identity=crypto.randomUUID();
  try {
   await page.goto(origin+'/#/sources/new');
   await page.getByLabel(en?'Source name':'来源名称',{exact:true}).fill(label+' source '+lang);
   await page.getByRole('combobox',{name:en?'Source type':'来源类型',exact:true}).click();await page.getByRole('option',{name:en?'Enter nodes manually':'手动填写节点',exact:true}).click();
   await page.getByRole('combobox',{name:en?'Protocol':'协议',exact:true}).click();await page.getByRole('option',{name:protocol==='naive'?'Naive · TLS':label,exact:true}).click();
   await page.getByLabel(en?'Node name':'节点名称',{exact:true}).fill(nodeName);
   await page.getByLabel(en?'Server address':'服务器地址',{exact:true}).fill('vmess.example.invalid');
   await page.getByLabel(en?'Node password':'节点密码',{exact:true}).fill(secret);
   await page.getByLabel(en?'Port':'端口',{exact:true}).fill('443');
   if(protocol==='mieru'){
    await page.getByLabel(en?'Proxy username':'代理用户名',{exact:true}).fill('private-mieru-user');
    await page.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'UDP',exact:true}).click();
    await page.getByLabel(en?'Port range (optional)':'端口范围（可选）',{exact:true}).fill('20000-20010');
    assert.equal(await page.getByLabel(en?'Port':'端口',{exact:true}).inputValue(),'20000');
    await page.getByRole('button',{name:en?'Help for Transport':'传输方式说明',exact:true}).click();
    await page.getByRole('tooltip').filter({hasText:en?'Both TCP and UDP':'两种方式均可承载'}).waitFor();await page.keyboard.press('Escape');
    const udp=page.getByRole('checkbox',{name:en?'Enable UDP':'启用 UDP',exact:true});assert.equal(await udp.isChecked(),true);
    await page.getByRole('button',{name:en?'Help for Enable UDP':'启用 UDP说明',exact:true}).click();await page.getByRole('tooltip').waitFor();assert.equal(await udp.isChecked(),true);await page.keyboard.press('Escape');
    assert.equal(await page.getByLabel(/SNI/).count(),0);
   }else if(implicitTLS){
    if(protocol==='naive'){if(process.env.PALSPROXY_BROWSER_QUIC==='1')await page.getByRole('checkbox',{name:en?'Use HTTP/3 (QUIC)':'使用 HTTP/3（QUIC）',exact:true}).check();await page.getByLabel(en?'Proxy username':'代理用户名',{exact:true}).fill('private-naive-user');const udp=page.getByRole('checkbox',{name:en?'Enable UDP over TCP':'启用 UDP over TCP',exact:true});assert.equal(await udp.isChecked(),false);if(process.env.PALSPROXY_BROWSER_UOT==='1')await udp.check();}
    assert.equal(await page.getByRole('checkbox',{name:en?'Use TLS':'启用 TLS',exact:true}).count(),0);
    await page.getByLabel(/SNI/).fill('tls.example.invalid');
    if(protocol==='tuic')await page.getByLabel('UUID',{exact:true}).fill(identity);
   }else{
    await page.getByLabel(en?'Proxy username':'代理用户名',{exact:true}).fill('private-http-user');
    const tls=page.getByRole('checkbox',{name:en?'Use TLS':'启用 TLS',exact:true});
    await tls.uncheck();assert.equal(await page.getByLabel(/SNI/).count(),0);await tls.check();
    if(protocol==='http')await page.getByLabel(/SNI/).fill('tls.example.invalid');else assert.equal(await page.getByLabel(/SNI/).count(),0);
   }
   if((protocol==='hysteria'||protocol==='hysteria2')&&process.env.PALSPROXY_SOURCE_OBFS==='1'){await page.getByRole('checkbox',{name:protocol==='hysteria'?(en?'XPlus obfuscation':'XPlus 混淆'):(en?'Salamander obfuscation':'Salamander 混淆'),exact:true}).check();await page.getByLabel(en?'Obfuscation password':'混淆密码',{exact:true}).fill('obfs-'+secret);}
   if(process.env.PALSPROXY_SOURCE_HOP==='1'){await page.getByRole('checkbox',{name:en?'Port hopping':'端口跳跃',exact:true}).check();await page.getByLabel(en?'Public UDP ports':'公网 UDP 端口',{exact:true}).fill('10000-10010,20000');await page.getByLabel(en?'Hop interval (seconds)':'跳跃间隔（秒）',{exact:true}).fill('10');}
   const saved=page.waitForResponse((r:any)=>r.url().endsWith('/api/v1/sources')&&r.request().method()==='POST');
   await page.getByRole('button',{name:en?'Save source':'保存来源',exact:true}).click();const response=await saved;assert.equal(response.status(),201);const source=await response.json(),id=source.nodes[0].id;
   await page.goto(origin+`/#/sources/${source.id}?tab=nodes`);
   const protocolFilter=page.getByRole('combobox',{name:en?'Protocol':'协议',exact:true});
   await protocolFilter.click();await page.getByRole('option',{name:label,exact:true}).click();
   await page.reload();await page.getByRole('button',{name:(en?'Edit node ':'编辑节点 ')+nodeName,exact:true}).waitFor();
   await page.getByRole('cell',{name:label,exact:true}).first().waitFor();
   assert.equal(new URL(page.url()).hash.includes('node_protocol='+protocol),true);
   await protocolFilter.click();await page.getByRole('option',{name:'Trojan',exact:true}).click();
   await page.getByRole('button',{name:(en?'Edit node ':'编辑节点 ')+nodeName,exact:true}).waitFor({state:'hidden'});
   await protocolFilter.click();await page.getByRole('option',{name:label,exact:true}).click();
   await page.getByRole('button',{name:(en?'Edit node ':'编辑节点 ')+nodeName,exact:true}).click();
   const editor=page.getByRole('dialog');if(protocol==='tuic'){assert.equal(await editor.getByLabel('UUID',{exact:true}).inputValue(),'');assert.equal((await page.content()).includes(identity),false);}assert.equal(await editor.getByLabel(en?'Node password':'节点密码',{exact:true}).inputValue(),'');assert.equal((await page.content()).includes(secret),false);
   await editor.getByLabel(en?'Node name':'节点名称',{exact:true}).fill(renamedName);
   if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`${protocol}-source-edit-${lang}.png`),fullPage:true,animations:'disabled'});
   await editor.getByRole('button',{name:en?'Review node changes':'检查节点变更',exact:true}).click();
   const review=page.getByRole('alertdialog');await review.getByRole('button',{name:en?'Confirm action':'确认操作',exact:true}).click();await editor.waitFor({state:'hidden'});
   const created=await f.request('/subscriptions','alice','POST',{name:label+' verify',target:protocol==='naive'?'sing-box':'clash-meta',inputs:[{source_id:source.id,required:true,selector:{mode:'all'}}]});assert.equal(created.status,201);
   const sub=await created.json(),link=await(await f.request(`/subscriptions/${sub.id}/link`,'alice')).json();const download=await f.request(new URL(link.url).pathname.replace('/api/v1',''),'unknown');assert.equal(download.status,200);
   const text=await download.text();const proxy=readProxy(text);assert.equal(protocol==='hysteria'?proxy['auth-str']:proxy.password,secret);if(protocol==='naive'){if(process.env.PALSPROXY_BROWSER_UOT==='1')assert.deepEqual(proxy.udp_over_tcp,{enabled:true,version:2});if(process.env.PALSPROXY_BROWSER_QUIC==='1')assert.equal(proxy.quic,true);assert.equal(proxy.username,'private-naive-user');assert.deepEqual(proxy.tls,{enabled:true,server_name:'tls.example.invalid'});}else if(implicitTLS){assert.equal(proxy['skip-cert-verify'],false);assert.equal(proxy.sni,'tls.example.invalid');}else if(protocol==='mieru'){assert.equal(proxy.username,'private-mieru-user');assert.equal(proxy.transport,'UDP');assert.equal(proxy['port-range'],'20000-20010');assert.equal(proxy.port,undefined);}else{assert.equal(proxy.username,'private-http-user');assert.equal(proxy.tls,true);}assert.equal(proxy.type,protocol==='socks'?'socks5':protocol);
   if(protocol==='hysteria2'&&process.env.PALSPROXY_SOURCE_OBFS==='1'){assert.equal(proxy.obfs,'salamander');assert.equal(proxy['obfs-password'],'obfs-'+secret);}
   if(protocol==='hysteria'&&process.env.PALSPROXY_SOURCE_OBFS==='1')assert.equal(proxy.obfs,'obfs-'+secret);
   if(process.env.PALSPROXY_SOURCE_HOP==='1'){assert.equal(proxy.ports,'10000-10010,20000');assert.equal(proxy['hop-interval'],10);}
   if(protocol==='tuic')assert.equal(proxy.uuid,identity);
   const client=await startClient(executable,join(temporary,lang),text);await client.close();
   const current=await(await f.request('/sources/'+source.id,'alice')).json();assert.equal(current.nodes[0].id,id);
   await page.getByRole('button',{name:(en?'Edit node ':'编辑节点 ')+renamedName,exact:true}).click();
   const replacement=crypto.randomUUID();
   if(implicitTLS||protocol==='mieru')await editor.getByLabel(en?'Node password':'节点密码',{exact:true}).fill(replacement);
   else{
    await editor.getByRole('checkbox',{name:en?'Use username and password':'使用用户名和密码认证',exact:true}).uncheck();
    assert.equal(await editor.getByLabel(en?'Node password':'节点密码',{exact:true}).inputValue(),'');
   }
   await editor.getByRole('button',{name:en?'Review node changes':'检查节点变更',exact:true}).click();
   await page.getByRole('alertdialog').getByRole('button',{name:en?'Confirm action':'确认操作',exact:true}).click();await editor.waitFor({state:'hidden'});
   const anonymous=await f.request(new URL(link.url).pathname.replace('/api/v1',''),'unknown');assert.equal(anonymous.status,200);
   const anonymousProxy=readProxy(await anonymous.text());if(implicitTLS||protocol==='mieru'){assert.equal(protocol==='hysteria'?anonymousProxy['auth-str']:anonymousProxy.password,replacement);assert.equal(anonymousProxy.type,protocol);if(protocol==='tuic')assert.equal(anonymousProxy.uuid,identity);}else{assert(!('username' in anonymousProxy));assert(!('password' in anonymousProxy));}

  } finally {await page.close();await context.unrouteAll({behavior:"wait"});await context.close();}
 }
});
