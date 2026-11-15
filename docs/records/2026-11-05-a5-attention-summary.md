# A5 服务器问题摘要与节点状态

服务器概览增加“需要关注”，把可观察问题与处理入口放到监控之前。复用 getMachine、listNodes、getMachineCertificates 与现有查询缓存；没有新授权途径、健康写入或部署。状态分类独立于页面组件，复用接入状态与暂停 ACK 判断。

- 未配对/撤销进入设置；缺少新鲜上报、诊断模式、内核失败、配置待确认进入展开的接入步骤（setup=1）。
- 暂停未确认进入节点详情；已确认暂停与空节点组 stopped 不误报为运行故障。
- 证书缺少当前观察、尚未生效、过期、7 天内到期，进入该节点的连接与证书页。必须匹配节点版本，且机器及证书观察均新鲜；旧上报不继续得出当前证书结论。
- 摘要刷新同时刷新机器、节点和证书；读取失败隐藏旧结论，不显示“没有问题”。无问题文案明确只针对现有上报，不表示 DNS/握手/出口健康。
- 节点概况复用状态徽标，名称与状态同组，地址在旁边或手机换行；保持 Neutral 与双 P，不发明新的品牌色。

## 验证

类型检查与构建通过：/tmp/palsproxy-attention-{check,build}.log。状态专项覆盖版本错配、采样过期、到期、暂停未 ACK 与空组停止，最终 2 项通过：/tmp/palsproxy-attention-focused-final.log。

中英桌面/手机最终浏览器通过：/tmp/palsproxy-attention-browser-verified.log。覆盖实际点击证书入口、接入步骤展开、无新心跳自动过期，以及证书读取失败隐藏旧条目、恢复后重新显示。截图位于 /Users/revol/Documents/Codex/2026-10-29/wo/machine-detail-overview-{zh-CN,en}.png 和 machine-offline-{zh-CN,en}.png。已查看桌面与手机，与既有 machine-setup-demo-en.png 的问题摘要/节点概况层次对照；修正了状态与名称分散两端的问题。测试数据来自隔离 API，不是公网实测证书。

完整回归 408 项通过，见 /tmp/palsproxy-attention-tests.log；末尾入口与排版调整后另通过上述状态专项、检查/构建与最终浏览器。后续完整运行事件、今日/月实际用量摘要、列表健康、缺口上报、DNS/证书生命周期、协议矩阵和 A0–A8 全部未完成范围保留；此摘要不替代这些能力。

## 列表按需问题入口（2026-11-06）

2026-11-06 A5服务器列表问题入口批次。列表新增控制/配置问题说明与直达处理入口，machineControlAttention与详情复用同一状态规则。节点/证书详情通过现有shadcn Sheet按需加载，复用MachineAttention、现有授权API和证书时效判断，关闭返回原按钮焦点，查询失败隐藏旧问题并允许重试。无TLS的SS/HTTP/SOCKS节点跳过证书判断，修复此前certificateUnknown误报。模型/接入状态专项8/8通过（/tmp/palsproxy-inventory-attention-unit-final.log）；原服务器列表浏览器在组合中通过，新入口初测对已有监控的节点选择查询作了错误零请求假设，校准为新增证书查询打开前为0后，最终中英浏览器1/1通过（/tmp/palsproxy-inventory-attention-browser-final.log，8132ms），验证按需加载、问题深链、503恢复、键盘焦点和零写入。检查/构建通过，已查看machine-inventory-en、machine-attention-en并与machine-inventory-demo-mobile对照，沿用Neutral与共享品牌，移动列表为卡片。初屏节点与证书问题仍需打开详情读取，跨服务器自动分层问题汇总与后台概览继续待做，A5.1保持部分完成。整体44/55、九批等权80.5%保持，无重复全站回归。

## 自动汇总与批次验收（2026-11-06）

2026-11-06 A5.1自动列表问题汇总收口。0114新增非秘密node_connection_metadata投影，配置发布同一事务更新TLS要求。服务器列表在原有owner/Key资源过滤和事务守卫下，用同一SELECT聚合当前节点与安全证书元数据，返回计数及有效期，不解密配置、不返回证书指纹/域名或成员列表。前端自动显示缺失、过期、临近过期、旧证书保留和未生效数量，沿用详情共享分类函数；样本过期或越过证书状态边界后回到未知。历史HTTP/SOCKS无法从旧明文元数据判断TLS时暂记待核对，正常Agent配置拉取复用已解密配置并在最终版本/权限事务中批量INSERT DO NOTHING补齐，单独补齐不会改变配置修订。测试先调和夹具既有分享成员，再验证补齐版本稳定，避免把既有成员调和误算为新投影副作用。正式上报、成员/受限Key隔离、脱敏、过期和TLS切换专项通过；集中初测16/17通过，夹具顺序修正后专项1/1通过。最终唯一完整回归639/639通过（/tmp/palsproxy-inventory-summary-full.log，376907ms），类型检查与构建通过；服务器列表/按需详情中英组合2/2（/tmp/palsproxy-inventory-summary-browser.log，23595ms），最终首屏截图采集1/1通过。已查看machine-summary-zh-CN/en并对照machine-inventory-demo-mobile，沿用双P、Neutral和响应式列表卡片。轻量代码review未发现范围内具体缺陷。A5.1按原条款完成，45/55项已证实，九批等权82.1%；管理概览、审计关联、受控探测、完整协议矩阵与A8继续保留。
