import {importXHTTPExtra,storedXHTTPExtra,browserXHTTPOptions} from '../fixtures/xhttp-extra-browser.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {circleFixture} from '../fixtures/circle.ts';
import {sharedManagedSource} from '../fixtures/managed-record.ts';
import {launchBrowser,spaContext} from '../fixtures/spa-browser.ts';

test('Managed protocol creation and connection pages use protocol-specific settings in both languages',async(t)=>{
 const plain=process.env.PALSPROXY_BROWSER_PLAIN==='1',protocol=process.env.PALSPROXY_BROWSER_PROTOCOL??'shadowsocks',reality=(protocol==='vless'||protocol==='trojan')&&process.env.PALSPROXY_BROWSER_REALITY==='1',tls=!plain&&protocol!=='shadowsocks'&&protocol!=='mieru'&&process.env.PALSPROXY_BROWSER_HTTP_PLAIN!=='1'&&!reality,title='Friends '+protocol;
 const encrypted=protocol==='vless'&&process.env.PALSPROXY_BROWSER_ENCRYPTION==='1';
 const cipher=process.env.PALSPROXY_BROWSER_CIPHER??'chacha20-ietf-poly1305';
 const advanced=process.env.PALSPROXY_BROWSER_XHTTP_EXTRA==='1';
 const grpcService=process.env.PALSPROXY_BROWSER_GRPC_SERVICE??'palsproxy.browser';
 const ws=process.env.PALSPROXY_BROWSER_TRANSPORT==='ws',grpc=process.env.PALSPROXY_BROWSER_TRANSPORT==='grpc',upgrade=process.env.PALSPROXY_BROWSER_TRANSPORT==='httpupgrade',xhttp=process.env.PALSPROXY_BROWSER_TRANSPORT==='xhttp',h2=process.env.PALSPROXY_BROWSER_TRANSPORT==='h2';
 const origin='http://127.0.0.1:18889',f=await circleFixture(t,{runtime:true,origin}),browser=await launchBrowser();
 t.after(()=>browser.close());
 for(const lang of ['zh-CN','en']){
  const en=lang==='en',machine=await sharedManagedSource(f),context=await spaContext(browser,f,origin,lang),page=await context.newPage();
  try {
   await page.goto(origin+`/#/machines/${machine}?tab=nodes`);
   await page.getByRole('button',{name:en?'Add proxy endpoint':'新增代理入口',exact:true}).click();
   const dialog=page.getByRole('dialog');
   await dialog.locator('#node-name').fill(title);
   await dialog.locator('#node-protocol').click();
   await page.getByRole('option',{name:protocol==='naive'?'Naive · TLS':protocol==='mieru'?'Mieru':protocol==='http'?'HTTP':protocol==='socks'?'SOCKS5':protocol==='hysteria'?'Hysteria · QUIC':protocol==='hysteria2'?'Hysteria2 · QUIC':protocol==='tuic'?'TUIC · QUIC':protocol==='anytls'?'AnyTLS · TLS':protocol==='vless'?'VLESS':protocol==='vmess'?'VMess':protocol==='trojan'?'Trojan':tls?protocol.toUpperCase().replace('VMESS','VMess')+' · TLS':'Shadowsocks',exact:true}).click();
   if(encrypted){
    await dialog.getByRole('checkbox',{name:en?'Enable VLESS additional encryption':'启用 VLESS 额外加密',exact:true}).check();
    await dialog.getByRole('combobox',{name:en?'Encryption mode':'加密模式',exact:true}).click();await page.getByRole('option',{name:'random',exact:true}).click();
    await dialog.getByRole('combobox',{name:en?'Handshake mode':'握手模式',exact:true}).click();await page.getByRole('option',{name:'1-RTT',exact:true}).click();
    await dialog.getByRole('combobox',{name:en?'Authentication 1':'第 1 项认证',exact:true}).click();await page.getByRole('option',{name:'X25519',exact:true}).click();
    await dialog.getByRole('button',{name:en?'Add authentication':'添加认证',exact:true}).click();
    await dialog.getByRole('button',{name:en?'Session and padding settings':'会话与填充设置',exact:true}).click();
    await dialog.getByLabel(en?'Minimum session reuse (seconds)':'最短会话复用时间（秒）',{exact:true}).fill('300');
    await dialog.getByLabel(en?'Maximum session reuse (optional)':'最长会话复用时间（可选）',{exact:true}).fill('900');
    await dialog.getByLabel(en?'Client padding (optional)':'客户端填充（可选）',{exact:true}).fill('100-35-80');
   }
   if((protocol==='hysteria'||protocol==='hysteria2')&&process.env.PALSPROXY_BROWSER_OBFS==='1')await dialog.getByRole('checkbox',{name:protocol==='hysteria'?(en?'XPlus obfuscation':'XPlus 混淆'):(en?'Salamander obfuscation':'Salamander 混淆'),exact:true}).check();
   if(process.env.PALSPROXY_BROWSER_HOP==='1'){await dialog.getByRole('checkbox',{name:en?'Port hopping':'端口跳跃',exact:true}).check();await dialog.getByLabel(en?'Public UDP ports':'公网 UDP 端口',{exact:true}).fill('10000-10010,20000');await dialog.getByLabel(en?'Hop interval (seconds)':'跳跃间隔（秒）',{exact:true}).fill('10');}
   if(plain){await dialog.getByRole('combobox',{name:en?'Connection security':'连接安全',exact:true}).click();await page.getByRole('option',{name:en?'No TLS':'无 TLS',exact:true}).click();}
   if(reality){await dialog.getByRole('combobox',{name:en?'Connection security':'连接安全',exact:true}).click();await page.getByRole('option',{name:'Reality',exact:true}).click();await dialog.getByLabel(en?'Reality target address':'Reality 目标地址',{exact:true}).fill('target.example.invalid:443');await dialog.getByLabel(en?'Short ID (optional)':'Short ID（可选）',{exact:true}).fill('0123456789abcdef');}
   if(protocol==='naive'&&process.env.PALSPROXY_BROWSER_UOT==='1')await dialog.getByRole('checkbox',{name:en?'Enable UDP over TCP':'启用 UDP over TCP',exact:true}).check();
   if(protocol==='naive'&&process.env.PALSPROXY_BROWSER_QUIC==='1')await dialog.getByRole('checkbox',{name:en?'Use HTTP/3 (QUIC)':'使用 HTTP/3（QUIC）',exact:true}).check();
   if(protocol==='mieru'&&process.env.PALSPROXY_BROWSER_PATTERN==='1')await dialog.getByLabel(en?'Traffic pattern (optional)':'流量模式（可选）',{exact:true}).fill('CI4B');
   if(protocol==='mieru'){await dialog.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'UDP',exact:true}).click();}
   if(protocol==='vless'&&!plain&&!ws&&!grpc&&!upgrade&&!xhttp&&!h2){await dialog.locator('#node-flow').click();await page.getByRole('option',{name:'Vision',exact:true}).click();}
   if(h2){await dialog.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'HTTP/2',exact:true}).click();await dialog.getByLabel(en?'HTTP/2 path':'HTTP/2 路径',{exact:true}).fill('/browser-h2');await dialog.getByLabel(en?'HTTP/2 Hosts (optional)':'HTTP/2 Host 列表（可选）',{exact:true}).fill('h2.example.invalid');}
   if(h2&&process.env.PALSPROXY_BROWSER_H2_HOSTS==='1'){const hosts=dialog.getByLabel(en?'HTTP/2 Hosts (optional)':'HTTP/2 Host 列表（可选）',{exact:true});await hosts.press('End');await hosts.press('Enter');await hosts.pressSequentially('other.example.invalid');assert.equal(await hosts.inputValue(),'h2.example.invalid\nother.example.invalid');}
   if(xhttp){await dialog.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'XHTTP',exact:true}).click();await dialog.getByLabel(en?'XHTTP path':'XHTTP 路径',{exact:true}).fill('/browser-xhttp');await dialog.getByLabel(en?'XHTTP Host (optional)':'XHTTP Host（可选）',{exact:true}).fill('xhttp.example.invalid');await dialog.getByRole('combobox',{name:en?'XHTTP mode':'XHTTP 模式',exact:true}).click();await page.getByRole('option',{name:'packet-up',exact:true}).click();}
   if(xhttp&&advanced)await importXHTTPExtra(dialog,en);
   if(upgrade){await dialog.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'HTTPUpgrade',exact:true}).click();await dialog.getByLabel(en?'HTTPUpgrade path':'HTTPUpgrade 路径',{exact:true}).fill('/browser-upgrade');await dialog.getByLabel(en?'HTTPUpgrade Host (optional)':'HTTPUpgrade Host（可选）',{exact:true}).fill('upgrade.example.invalid');}
   if(grpc){await dialog.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'gRPC',exact:true}).click();await dialog.getByLabel(en?'gRPC service name':'gRPC 服务名',{exact:true}).fill(grpcService);}
   if(ws){await dialog.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true}).click();await page.getByRole('option',{name:'WebSocket',exact:true}).click();await dialog.getByLabel(en?'WebSocket path':'WebSocket 路径',{exact:true}).fill('/palsproxy?mode=browser');await dialog.getByLabel(en?'WebSocket Host (optional)':'WebSocket Host（可选）',{exact:true}).fill('ws.example.invalid');}
   if((protocol==='http'||protocol==='socks')&&!tls)await dialog.locator('#node-http-tls').uncheck();
   if(protocol==='hysteria'){await dialog.getByLabel(en?'Client upload bandwidth (Mbps)':'客户端上传带宽（Mbps）',{exact:true}).fill('25');await dialog.getByLabel(en?'Client download bandwidth (Mbps)':'客户端下载带宽（Mbps）',{exact:true}).fill('75');}
   if(protocol==='anytls'){await dialog.getByRole('button',{name:en?'Padding scheme (optional)':'Padding 方案（可选）',exact:true}).click();await dialog.locator('#node-padding').fill('stop=2\n0=30-30\n1=100-400');}
   if(protocol==='shadowsocks'){await dialog.locator('#node-cipher').click();await page.getByRole('option',{name:cipher,exact:true}).click();}
   await dialog.locator('#node-port').fill('8388');
   await dialog.locator('#node-server').fill('ss.example.invalid');
   await dialog.locator('#node-server_port').fill('8388');
   if(protocol==='mieru'&&process.env.PALSPROXY_BROWSER_RANGE==='1'){await dialog.getByLabel(en?'Last listening port (optional)':'监听结束端口（可选）',{exact:true}).fill('8389');await dialog.getByLabel(en?'Last published port (optional)':'公布结束端口（可选）',{exact:true}).fill('8389');}
   if(reality){await dialog.locator('#node-server_name').fill('target.example.invalid');assert.equal(await dialog.locator('#node-certificate_ref').count(),0);}else if(tls){if(protocol!=='socks')await dialog.locator('#node-server_name').fill('tls.example.invalid');else assert.equal(await dialog.locator('#node-server_name').count(),0);}else{assert.equal(await dialog.locator('#node-server_name').count(),0);assert.equal(await dialog.locator('#node-certificate_ref').count(),0);}
   if(xhttp&&advanced)await dialog.getByLabel(en?'Imported extra JSON preview':'已导入 extra JSON 预览',{exact:true}).scrollIntoViewIfNeeded();else if(encrypted)await dialog.getByRole('checkbox',{name:en?'Enable VLESS additional encryption':'启用 VLESS 额外加密',exact:true}).scrollIntoViewIfNeeded();else await dialog.locator('#node-name').scrollIntoViewIfNeeded();
   if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`${cipher.startsWith("2022-")?cipher:protocol}${reality?"-reality":""}${process.env.PALSPROXY_BROWSER_OBFS==="1"?"-obfs":""}${h2?"-h2":xhttp?"-xhttp":upgrade?"-httpupgrade":grpc?"-grpc":ws?"-ws":""}-create-${lang}.png`),fullPage:false,animations:'disabled'});
   await dialog.getByRole('button',{name:en?'Save':'保存',exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   const response=await f.request(`/machines/${machine}/nodes`,'alice');assert.equal(response.status,200);
   const node=(await response.json()).items.find((v:any)=>v.name===title);
   if(process.env.PALSPROXY_BROWSER_HOP==='1'){assert.equal(node.settings.ports,'10000-10010,20000');assert.equal(node.settings.hop_interval,10);}
   if(encrypted)assert.deepEqual(node.settings.encryption,{authentications:['x25519','mlkem768'],mode:'random',rtt:'1rtt',reuse_seconds:300,reuse_seconds_max:900,client_padding:'100-35-80'});
   if(plain){assert.equal(node.settings.security,'none');assert.equal(node.settings.server_name,undefined);assert.equal(node.settings.certificate_ref,undefined);}
   if(reality){assert.equal(node.settings.security,"reality");assert.equal(node.settings.reality_target,"target.example.invalid:443");}
   if(xhttp&&advanced){assert.equal(node.xhttp_extra_configured,true);assert.equal(node.settings.xhttp_extra,undefined);}
   const certs=await (await f.request(`/machines/${machine}/certificates`,'alice')).json(); assert.equal(certs.items.some((v:any)=>v.node_id===node.node_id),tls);
   if(protocol==='mieru'&&process.env.PALSPROXY_BROWSER_RANGE==='1'){assert.equal(node.settings.listen_port_end,8389);assert.equal(node.settings.server_port_end,8389);}
   assert.equal(node.settings.protocol,protocol);if(protocol==='mieru'&&process.env.PALSPROXY_BROWSER_PATTERN==='1')assert.equal(node.settings.traffic_pattern,'CI4B');if(h2){assert.equal(node.settings.network,"h2");assert.equal(node.settings.h2_path,"/browser-h2");if(process.env.PALSPROXY_BROWSER_H2_HOSTS==='1')assert.deepEqual(node.settings.h2_hosts,["h2.example.invalid","other.example.invalid"]);}if(xhttp){assert.equal(node.settings.network,"xhttp");assert.equal(node.settings.xhttp_path,"/browser-xhttp");assert.equal(node.settings.xhttp_mode,"packet-up");}if(upgrade){assert.equal(node.settings.network,"httpupgrade");assert.equal(node.settings.httpupgrade_path,"/browser-upgrade");assert.equal(node.settings.httpupgrade_host,"upgrade.example.invalid");}if(grpc){assert.equal(node.settings.network,"grpc");assert.equal(node.settings.grpc_service_name,grpcService);}if(protocol==='naive'&&process.env.PALSPROXY_BROWSER_UOT==='1')assert.equal(node.settings.udp_over_tcp,true);if(protocol==='naive'&&process.env.PALSPROXY_BROWSER_QUIC==='1')assert.equal(node.settings.quic,true);if(protocol==='hysteria'){assert.equal(node.settings.receive_bps,3125000);assert.equal(node.settings.send_bps,9375000);}if(protocol==='anytls')assert.deepEqual(node.settings.padding_scheme,['stop=2','0=30-30','1=100-400']);if(ws){assert.equal(node.settings.network,"ws");assert.equal(node.settings.ws_path,"/palsproxy?mode=browser");}if(protocol==='vless')assert.equal(node.settings.flow,plain||ws||grpc||upgrade||xhttp||h2?'':'xtls-rprx-vision');if(tls){assert.equal(node.settings.server_name,protocol==='socks'?'ss.example.invalid':'tls.example.invalid');assert.equal(node.settings.certificate_ref,'main');}else{if(protocol==='shadowsocks')assert.equal(node.settings.cipher,cipher);assert.equal(node.settings.certificate_ref,undefined);}
   await page.goto(origin+`/#/machines/${machine}/nodes/${node.node_id}?tab=connection`);
   await page.getByRole('tab',{name:tls?(en?'Connection & certificate':'连接与证书'):(en?'Connection & DNS':'连接与 DNS'),exact:true}).waitFor();
   await page.getByRole('heading',{name:title,exact:true,level:1}).waitFor();
   assert.equal(await page.getByText('Trojan · TLS',{exact:true}).count(),0);
   if(h2&&process.env.PALSPROXY_BROWSER_H2_HOSTS==='1')assert((await page.locator('main').innerText()).includes('other.example.invalid'));
   if(h2){assert.equal(await page.locator('main').getByText('HTTP/2',{exact:true}).count(),1);assert.equal(await page.locator('main').getByText('/browser-h2',{exact:true}).count(),1);}
   if(xhttp){assert.equal(await page.locator('main').getByText('XHTTP',{exact:true}).count(),1);assert.equal(await page.locator('main').getByText('/browser-xhttp',{exact:true}).count(),1);assert.equal(await page.locator('main').getByText('packet-up',{exact:true}).count(),1);}
   if(upgrade){assert.equal(await page.locator('main').getByText('HTTPUpgrade',{exact:true}).count(),1);assert.equal(await page.locator('main').getByText('/browser-upgrade',{exact:true}).count(),1);}
   if(grpc){assert.equal(await page.locator('main').getByText('gRPC',{exact:true}).count(),1);assert.equal(await page.locator('main').getByText(grpcService,{exact:true}).count(),1);}
   if(protocol==='mieru'&&process.env.PALSPROXY_BROWSER_PATTERN==='1')assert.equal(await page.locator('main').getByText('CI4B',{exact:true}).count(),1);
   if(protocol==='shadowsocks')assert.equal(await page.locator('main').getByText(cipher,{exact:true}).count(),1);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,`${cipher.startsWith("2022-")?cipher:protocol}${reality?"-reality":""}${h2?"-h2":xhttp?"-xhttp":upgrade?"-httpupgrade":grpc?"-grpc":ws?"-ws":""}-connection-${lang}.png`),fullPage:true,animations:'disabled'});
   await page.reload();await page.getByRole('heading',{name:title,exact:true,level:1}).waitFor();
   if(xhttp&&advanced){
    await page.getByRole('button',{name:en?'Edit endpoint':'编辑入口',exact:true}).click();const editor=page.getByRole('dialog');await storedXHTTPExtra(editor,en);
    await editor.getByRole('button',{name:en?'Clear advanced parameters':'清除高级参数',exact:true}).click();await editor.getByRole('status').filter({hasText:en?'will be removed':'将清除高级参数'}).waitFor();
    await editor.getByRole('button',{name:en?'Keep saved parameters':'保留已保存参数',exact:true}).click();await storedXHTTPExtra(editor,en);
    await editor.getByRole('button',{name:en?'Cancel':'取消',exact:true}).click();await editor.waitFor({state:'hidden'});assert.equal((await(await f.request('/machines/'+machine+'/nodes/'+node.node_id,'alice')).json()).node.xhttp_extra_configured,true);
   }
   if(encrypted){
    await page.getByRole('button',{name:en?'Edit endpoint':'编辑入口',exact:true}).click();
    const editor=page.getByRole('dialog'),toggle=editor.getByRole('checkbox',{name:en?'Enable VLESS additional encryption':'启用 VLESS 额外加密',exact:true});
    assert.equal(await toggle.isChecked(),true);assert.equal(await editor.getByLabel(en?'Client padding (optional)':'客户端填充（可选）',{exact:true}).inputValue(),'100-35-80');
    await toggle.uncheck();assert.equal(await editor.getByRole('combobox',{name:en?'Encryption mode':'加密模式',exact:true}).count(),0);
    await editor.getByRole('button',{name:en?'Cancel':'取消',exact:true}).click();await editor.waitFor({state:'hidden'});
    assert.deepEqual((await(await f.request('/machines/'+machine+'/nodes/'+node.node_id,'alice')).json()).node.settings.encryption,node.settings.encryption);
   }
   if(grpc&&process.env.PALSPROXY_BROWSER_GRPC_SERVICE){
    await page.getByRole('button',{name:en?'Edit endpoint':'编辑入口',exact:true}).click();const editor=page.getByRole('dialog'),field=editor.getByLabel(en?'gRPC service name':'gRPC 服务名',{exact:true});assert.equal(await field.inputValue(),grpcService);
    const transport=editor.getByRole('combobox',{name:en?'Transport':'传输方式',exact:true});await transport.click();await page.getByRole('option',{name:'WebSocket',exact:true}).click();await field.waitFor({state:'hidden'});await transport.click();await page.getByRole('option',{name:'gRPC',exact:true}).click();assert.equal(await field.inputValue(),'GunService');
    await editor.getByRole('button',{name:en?'Cancel':'取消',exact:true}).click();await editor.waitFor({state:'hidden'});assert.equal((await(await f.request('/machines/'+machine+'/nodes/'+node.node_id,'alice')).json()).node.settings.grpc_service_name,grpcService);
   }
   if(cipher.startsWith('2022-')){
    await page.getByRole('button',{name:en?'Edit endpoint':'编辑入口',exact:true}).click();
    const editor=page.getByRole('dialog');await editor.locator('#node-cipher').click();await page.getByRole('option',{name:'aes-256-gcm',exact:true}).click();
    await editor.getByRole('status').filter({hasText:en?'rotates every member':'所有成员'}).waitFor();
    const unchanged=await(await f.request('/machines/'+machine+'/nodes/'+node.node_id,'alice')).json();assert.equal(unchanged.node.settings.cipher,cipher);
    if(process.env.PALSPROXY_SCREENSHOT_DIR)await page.screenshot({path:resolve(process.env.PALSPROXY_SCREENSHOT_DIR,'ss2022-cipher-change-'+lang+'.png'),fullPage:true,animations:'disabled'});
   }

  } finally { await page.close();await context.unrouteAll({behavior:"wait"});await context.close(); }
 }
});
