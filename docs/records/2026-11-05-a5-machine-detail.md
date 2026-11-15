# A5 服务器详情按用户任务组织

本轮推进 D21，保留 D19–D23 和 A5 的完整范围。服务器详情现在提供运行概览、节点、使用情况、运行记录、服务器设置五个入口。旧 connection/domains 指向节点，monitoring 指向概览；nodes/usage/events 深链接不再退回概览。页签选择使用独立纯函数，测试覆盖旧地址与未知值。

成本摘要放到页签上方，可展开编辑，切换服务器页签不丢失该草稿。SubscriptionRecord 与 MachineRecord 共用 ResourceRecordPanel 和原有版本化编辑器；原服务器设置中的重复编辑器已移除，来源仍能跳到服务器记录并编辑同一数据。该记录不参与计费、限流或实际流量统计。

概览保留接入状态和系统资源，将现有 Recharts 曲线组织为流量、在线成员、主机资源指标切换，按需挂载和加载图表。节点概况读取真实节点配置，显示配置数、当前上报状态与期望/已应用修订；不把配置数标为健康节点数。使用情况集中在线成员观察与实际用量组件。节点和域名证书仍属于服务器，不独立置于主导航。

运行记录复用 Activity 组件及现有活动 API，固定当前服务器 resource_id，隐藏可移除对象范围的操作，保留时间筛选与分页；读取仍执行现有服务端身份规则。页面明确它只含面板操作记录，不包含 Agent 运行日志及逐节点事件。后两项属于待完成范围，没有用空列表或面板审计冒充完整运行日志。

## 验证

- 检查与构建日志：/tmp/palsproxy-machine-detail-check.log、/tmp/palsproxy-machine-detail-build.log。
- 浏览器三个流程通过：服务器各页签/深链接、配对与丢响应创建、来源到服务器成本保存；/tmp/palsproxy-machine-detail-browser.log。
- 最终布局流程新增真实心跳 API 输入测试采样，验证主机资源指标与采样表、节点概况、中英桌面/手机页签及宽度；/tmp/palsproxy-machine-detail-layout.log。采样为隔离测试数据，不代表公网运行。
- 第一轮完整回归发现历史迁移测试比较了 D1 meta.duration，0/1 毫秒变化导致误报；改为比较 results，仍逐字段验证历史数据不变。完整重跑结果以 /tmp/palsproxy-machine-detail-tests-final.log 为准。
- 图片位于 /Users/revol/Documents/Codex/2026-10-29/wo/machine-detail-{overview,nodes,usage,events,settings}-{zh-CN,en}.png 与 machine-detail-chart-{zh-CN,en}.png。已查看桌面概览、手机概览/节点/实际资源曲线，参照本轮前的 machine-setup-demo-zh-CN.png：统一品牌与 Neutral、成本摘要层级、五页签、指标区域和节点概况。调整了卡片重复外边距、页签旧样式覆盖、监控区域重复上边距。截图前回顶，避免滚动后固定导航在全页截图中位置误导。

## 后续未完成

独立节点详情、暂停/恢复与 ACK、节点事件聚合、DNS 写入与证书生命周期、真实协议和故障矩阵继续按原计划完成。监控现有缓存错误状态需专门复核，不能让过期图表继续被当作当前观察。列表节点数/分层健康和问题摘要、概览跨节点汇总/问题列表也未完成。A4 完整矩阵与其他批次保留，D21/A5 不因页签恢复而整体关闭。

最终完整回归：402 项通过，0 失败/跳过。末尾仅调整时间范围说明并重跑检查、构建与有采样浏览器验证；全量结果为 /tmp/palsproxy-machine-detail-tests-final.log。
