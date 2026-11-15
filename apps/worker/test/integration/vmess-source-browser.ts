import {importXHTTPExtra,storedXHTTPExtra,browserXHTTPOptions} from '../fixtures/xhttp-extra-browser.ts';
import {generateKeyPairSync} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {parse} from 'yaml';
import {circleFixture} from '../fixtures/circle.ts';
import {launchBrowser,spaContext} from '../fixtures/spa-browser.ts';

test('VMess manual source creation and edit preserve UUID and security in both languages',async(t)=>{
 const protocol=process.env.PALSPROXY_BROWSER_PROTOCOL==='trojan'?'trojan':process.env.PALSPROXY_BROWSER_PROTOCOL==='vless'?'vless':'vmess',label=protocol==='trojan'?'Trojan':protocol==='vless'?'VLESS':'VMess';
 const encryption=protocol==='vless'&&process.env.PALSPROXY_BROWSER_ENCRYPTION==='1'?'mlkem768x25519plus.random.1rtt.'+generateKeyPairSync('x25519').publicKey.export({format:'jwk'}).x:undefined;
 const plain=process.env.PALSPROXY_BROWSER_PLAIN==='1',reality=(protocol==='vless'||protocol==='trojan')&&process.env.PALSPROXY_BROWSER_REALITY==='1',publicKey=Buffer.alloc(32,23).toString('base64url');
 const advanced=process.env.PALSPROXY_BROWSER_XHTTP_EXTRA==='1';
 const grpcService=process.env.PALSPROXY_BROWSER_GRPC_SERVICE??'palsproxy.browser';
 const ws=process.env.PALSPROXY_BROWSER_TRANSPORT==='ws',grpc=process.env.PALSPROXY_BROWSER_TRANSPORT==='grpc',upgrade=process.env.PALSPROXY_BROWSER_TRANSPORT==='httpupgrade',xhttp=process.env.PALSPROXY_BROWSER_TRANSPORT==='xhttp',h2=process.env.PALSPROXY_BROWSER_TRANSPORT==='h2';
 const origin='http://127.0.0.1:18803',f=await circleFixture(t,{runtime:true,origin}),browser=await launchBrowser();t.after(()=>browser.close());
 for(const lang of ['zh-CN','en']){
  const en=lang==='en',context=await spaContext(browser,f,origin,lang),page=await context.newPage(),secret=crypto.randomUUID();
  try {
   await page.goto(origin+'/#/sources/new');
   await page.getByLabel(en?'Source name':'来源名称',{exact:true}).fill('VMess source '+lang);
   await page.getByRole('combobox',{name:en?'Source type':'来源类型',exact:true}).click();await page.getByRole('option',{name:en?'Enter nodes manually':'手动填写节点',exact:true}).click();
   await page.getByRole('combobox',{name:en?'Protocol':'协议',exact:true}).click();await page.getByRole('option',{name:label,exact:true}).click();
   await page.getByLabel(en?'Node name':'节点名称',{exact:true}).fill('Manual VMess');
   await page.getByLabel(en?'Server address':'服务器地址',{exact:true}).fill('vmess.example.invalid');
   await page.getByLabel(protocol==='trojan'?(en?'Node password':'节点密码'):'UUID',{exact:true}).fill(secret);
   await page.getByLabel(en?'Port':'端口',{exact:true}).fill('443');
   await page.getByLabel(/SNI/).fill('tls.example.invalid');
   if(encryption)await page.getByLabel(en?'Client encryption (optional)':'客户端加密配置（可选）',{exact:true}).fill(encryption);
   if(protocol==='vless'&&!plain&&!ws&&!grpc&&!upgrade&&!xhttp&&!h2){await page.getByRole('combobox',{name:'Flow',exact:true}).click();await page.getByRole('option',{name:'Vision',exact:true}).click();}
   else if(protocol==='vmess')await page.getByRole('combobox',{name:en?'Encryption method':'加密方式',exact:true}).click();if(protocol==='vmess')await page.getByRole('option',{name:'chacha20-poly1305',exact:true}).click();
   if(h2){await page.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'HTTP/2',exact:true}).click();await page.getByLabel(en?'HTTP/2 path':'HTTP/2 路径',{exact:true}).fill('/browser-h2');await page.getByLabel(en?'HTTP/2 Hosts (optional)':'HTTP/2 Host 列表（可选）',{exact:true}).fill('h2.example.invalid');}
   if(h2&&process.env.PALSPROXY_BROWSER_H2_HOSTS==='1'){const hosts=page.getByLabel(en?'HTTP/2 Hosts (optional)':'HTTP/2 Host 列表（可选）',{exact:true});await hosts.press('End');await hosts.press('Enter');await hosts.pressSequentially('other.example.invalid');assert.equal(await hosts.inputValue(),'h2.example.invalid\nother.example.invalid');}
   if(xhttp){await page.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'XHTTP',exact:true}).click();await page.getByLabel(en?'XHTTP path':'XHTTP 路径',{exact:true}).fill('/browser-xhttp');await page.getByLabel(en?'XHTTP Host (optional)':'XHTTP Host（可选）',{exact:true}).fill('xhttp.example.invalid');await page.getByRole('combobox',{name:en?'XHTTP mode':'XHTTP 模式',exact:true}).click();await page.getByRole('option',{name:'packet-up',exact:true}).click();}
   if(xhttp&&advanced)await importXHTTPExtra(page,en);
   if(upgrade){await page.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'HTTPUpgrade',exact:true}).click();await page.getByLabel(en?'HTTPUpgrade path':'HTTPUpgrade 路径',{exact:true}).fill('/browser-upgrade');await page.getByLabel(en?'HTTPUpgrade Host (optional)':'HTTPUpgrade Host（可选）',{exact:true}).fill('upgrade.example.invalid');}
   if(grpc){await page.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'gRPC',exact:true}).click();await page.getByLabel(en?'gRPC service name':'gRPC 服务名',{exact:true}).fill(grpcService);}
   if(ws){await page.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'WebSocket',exact:true}).click();await page.getByLabel(en?'WebSocket path':'WebSocket 路径',{exact:true}).fill('/palsproxy?mode=browser');await page.getByLabel(en?'WebSocket Host (optional)':'WebSocket Host（可选）',{exact:true}).fill('ws.example.invalid');}
   if(plain){await page.getByRole('combobox',{name:en?'Connection security':'连接安全',exact:true}).click();await page.getByRole('option',{name:en?'No TLS':'无 TLS',exact:true}).click();assert.equal(await page.getByLabel(/SNI/).count(),0);}
   if(reality){
    await page.getByRole('combobox',{name:en?'Connection security':'连接安全',exact:true}).click();await page.getByRole('option',{name:'Reality',exact:true}).click();
    await page.getByLabel(en?'Reality public key':'Reality 公钥',{exact:true}).fill(publicKey);
    await page.getByLabel(en?'Short ID (optional)':'Short ID（可选）',{exact:true}).fill('0123456789abcdef');
    assert.equal(await page.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).count(),0);
   }
   const saved=page.waitForResponse((r:any)=>r.url().endsWith('/api/v1/sources')&&r.request().method()==='POST');
   await page.getByRole('button',{name:en?'Save source':'保存来源',exact:true}).click();const response=await saved;assert.equal(response.status(),201);const source=await response.json(),id=source.nodes[0].id;
   await page.goto(origin+`/#/sources/${source.id}?tab=nodes`);
   const protocolFilter=page.getByRole('combobox',{name:en?'Protocol':'协议',exact:true});
   await protocolFilter.click();await page.getByRole('option',{name:label,exact:true}).click();
   await page.reload();await page.getByRole('button',{name:(en?'Edit node ':'编辑节点 ')+'Manual VMess',exact:true}).waitFor();
   assert.equal(new URL(page.url()).hash.includes('node_protocol='+protocol),true);
   await protocolFilter.click();await page.getByRole('option',{name:protocol==='trojan'?'VMess':'Trojan',exact:true}).click();
   await page.getByRole('button',{name:(en?'Edit node ':'编辑节点 ')+'Manual VMess',exact:true}).waitFor({state:'hidden'});
   await protocolFilter.click();await page.getByRole('option',{name:label,exact:true}).click();
   await page.getByRole('button',{name:(en?'Edit node ':'编辑节点 ')+'Manual VMess',exact:true}).click();
   const editor=page.getByRole('dialog');assert.equal(await editor.getByLabel(protocol==='trojan'?(en?'Node password':'节点密码'):'UUID',{exact:true}).inputValue(),'');assert.equal((await page.content()).includes(secret),false);
   await editor.getByLabel(en?'Node name':'节点名称',{exact:true}).fill('Renamed VMess');
   if(h2&&process.env.PALSPROXY_BROWSER_H2_HOSTS==='1'){
    const hosts=editor.getByLabel(en?'HTTP/2 Hosts (optional)':'HTTP/2 Host 列表（可选）',{exact:true});assert.equal(await hosts.inputValue(),'h2.example.invalid\nother.example.invalid');
    await hosts.fill('');assert.equal(await hosts.inputValue(),'');await hosts.fill('h2.example.invalid\nother.example.invalid');
    const transport=editor.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true});await transport.click();await page.getByRole('option',{name:'WebSocket',exact:true}).click();await hosts.waitFor({state:'hidden'});await transport.click();await page.getByRole('option',{name:'HTTP/2',exact:true}).click();assert.equal(await hosts.inputValue(),'');await hosts.fill('h2.example.invalid\nother.example.invalid');await editor.getByLabel(en?'HTTP/2 path':'HTTP/2 路径',{exact:true}).fill('/browser-h2');
   }
   if(h2){const path=editor.getByLabel(en?'HTTP/2 path':'HTTP/2 路径',{exact:true});assert.equal(await path.inputValue(),'/browser-h2');await path.scrollIntoViewIfNeeded();}
   if(xhttp){
    if(advanced){assert.equal(source.nodes[0].xhttp_extra,undefined);await storedXHTTPExtra(editor,en);}
    const path=editor.getByLabel(en?'XHTTP path':'XHTTP 路径',{exact:true});
    const host=editor.getByLabel(en?'XHTTP Host (optional)':'XHTTP Host（可选）',{exact:true});
    const mode=editor.getByRole('combobox',{name:en?'XHTTP mode':'XHTTP 模式',exact:true});
    assert.equal(await path.inputValue(),'/browser-xhttp');assert.equal(await host.inputValue(),'xhttp.example.invalid');assert.equal(await mode.textContent(),'packet-up');
    const transport=editor.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true});
    await transport.click();await page.getByRole('option',{name:'WebSocket',exact:true}).click();await path.waitFor({state:'hidden'});
    await editor.getByLabel(en?'WebSocket path':'WebSocket 路径',{exact:true}).fill('/discarded');
    await transport.click();await page.getByRole('option',{name:'XHTTP',exact:true}).click();
    assert.equal(await path.inputValue(),'/');assert.equal(await host.inputValue(),'');assert.equal(await mode.textContent(),'auto');
    await editor.getByLabel(en?'WebSocket path':'WebSocket 路径',{exact:true}).waitFor({state:'hidden'});
    await path.fill('/browser-xhttp');await host.fill('xhttp.example.invalid');await mode.click();await page.getByRole('option',{name:'packet-up',exact:true}).click();await path.scrollIntoViewIfNeeded();
    if(advanced)await importXHTTPExtra(editor,en);
   }
   if(upgrade){const path=editor.getByLabel(en?'HTTPUpgrade path':'HTTPUpgrade 路径',{exact:true});assert.equal(await path.inputValue(),'/browser-upgrade');await path.scrollIntoViewIfNeeded();}
   if(grpc){
    const service=editor.getByLabel(en?'gRPC service name':'gRPC 服务名',{exact:true});
    assert.equal(await service.inputValue(),grpcService);
    if(process.env.PALSPROXY_BROWSER_GRPC_SERVICE){await service.fill(grpcService+'|MultiStream');assert.equal(await service.getAttribute('aria-invalid'),'true');await service.fill(grpcService);}
    const transport=editor.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true});
    await transport.click();await page.getByRole('option',{name:'WebSocket',exact:true}).click();
    await service.waitFor({state:'hidden'});
    await editor.getByLabel(en?'WebSocket path':'WebSocket 路径',{exact:true}).fill('/discarded');
    await transport.click();await page.getByRole('option',{name:'gRPC',exact:true}).click();
    assert.equal(await service.inputValue(),'GunService');
    await editor.getByLabel(en?'WebSocket path':'WebSocket 路径',{exact:true}).waitFor({state:'hidden'});
    await service.fill(grpcService);await service.scrollIntoViewIfNeeded();
   }
   if(encryption){const field=editor.getByLabel(en?'Client encryption (optional)':'客户端加密配置（可选）',{exact:true});assert.equal(await field.inputValue(),encryption);await field.fill('bad');await editor.locator('[data-slot="field-error"]').waitFor();await field.fill(encryption);await field.scrollIntoViewIfNeeded();}
   if(reality&&en)await editor.getByLabel(en?'Reality public key':'Reality 公钥',{exact:true}).scrollIntoViewIfNeeded();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`${protocol}${reality?"-reality":""}${h2?"-h2":xhttp?"-xhttp":upgrade?"-httpupgrade":grpc?"-grpc":ws?"-ws":""}-source-edit-${lang}.png`),fullPage:!advanced&&!encryption&&!process.env.PALSPROXY_BROWSER_GRPC_SERVICE,animations:'disabled'});
   await editor.getByRole('button',{name:en?'Review node changes':'检查节点变更',exact:true}).click();
   const review=page.getByRole('alertdialog');await review.getByRole('button',{name:en?'Confirm action':'确认操作',exact:true}).click();await editor.waitFor({state:'hidden'});
   const created=await f.request('/subscriptions','alice','POST',{name:'VMess verify',target:'clash-meta',inputs:[{source_id:source.id,required:true,selector:{mode:'all'}}]});assert.equal(created.status,201);
   const sub=await created.json(),link=await(await f.request(`/subscriptions/${sub.id}/link`,'alice')).json();const download=await f.request(new URL(link.url).pathname.replace('/api/v1',''),'unknown');assert.equal(download.status,200);
   const proxy=parse(await download.text()).proxies[0];assert.equal(protocol==='trojan'?proxy.password:proxy.uuid,secret);if(protocol==='vmess')assert.equal(proxy.cipher,'chacha20-poly1305');else if(protocol==='vless')assert.equal(proxy.flow,plain||ws||grpc||upgrade||xhttp||h2?'':'xtls-rprx-vision');assert.equal(proxy.type,protocol);if(h2){assert.equal(proxy.network,"h2");assert.deepEqual(proxy["h2-opts"],{path:"/browser-h2",host:process.env.PALSPROXY_BROWSER_H2_HOSTS==='1'?["h2.example.invalid","other.example.invalid"]:["h2.example.invalid"]});}if(xhttp){assert.equal(proxy.network,"xhttp");assert.deepEqual(proxy["xhttp-opts"],{path:"/browser-xhttp",host:"xhttp.example.invalid",mode:"packet-up",...(advanced?browserXHTTPOptions:{})});}if(upgrade){assert.equal(proxy.network,"ws");assert.equal(proxy["ws-opts"]["v2ray-http-upgrade"],true);assert.equal(proxy["ws-opts"].path,"/browser-upgrade");assert.equal(proxy["ws-opts"].headers.Host,"upgrade.example.invalid");}if(grpc){assert.equal(proxy.network,"grpc");assert.equal(proxy["grpc-opts"]["grpc-service-name"],grpcService);}if(ws){assert.equal(proxy.network,"ws");assert.equal(proxy["ws-opts"].path,"/palsproxy?mode=browser");assert.equal(proxy["ws-opts"].headers.Host,"ws.example.invalid");}
   if(encryption)assert.equal(proxy.encryption,encryption);
   if(plain){assert.equal(proxy.tls,false);assert.equal(proxy.servername,undefined);assert.equal(proxy.alpn,undefined);}
   if(reality){assert.equal(proxy['reality-opts']['public-key'],publicKey);assert.equal(proxy['reality-opts']['short-id'],'0123456789abcdef');assert.equal(proxy['client-fingerprint'],'chrome');}
   const current=await(await f.request('/sources/'+source.id,'alice')).json();assert.equal(current.nodes[0].id,id);
   if(reality||plain){
    await page.getByRole('button',{name:(en?'Edit node ':'编辑节点 ')+'Renamed VMess',exact:true}).click();
    await editor.getByRole('combobox',{name:en?'Connection security':'连接安全',exact:true}).click();await page.getByRole('option',{name:'TLS',exact:true}).click();
    assert.equal(await editor.getByLabel(en?'Reality public key':'Reality 公钥',{exact:true}).count(),0);if(plain)assert.equal(await editor.getByLabel(/SNI/).inputValue(),'vmess.example.invalid');
    await editor.getByRole('button',{name:en?'Review node changes':'检查节点变更',exact:true}).click();
    await page.getByRole('alertdialog').getByRole('button',{name:en?'Confirm action':'确认操作',exact:true}).click();await editor.waitFor({state:'hidden'});
    const updated=await f.request(new URL(link.url).pathname.replace('/api/v1',''),'unknown');assert.equal(updated.status,200);
    const tlsProxy=parse(await updated.text()).proxies[0];assert.equal(protocol==='trojan'?tlsProxy.password:tlsProxy.uuid,secret);assert.equal(tlsProxy['reality-opts'],undefined);assert.equal(tlsProxy['client-fingerprint'],undefined);if(protocol!=='trojan')assert.equal(tlsProxy.tls,true);
   }
  } finally {await page.close();await context.unrouteAll({behavior:"wait"});await context.close();}
 }
});
