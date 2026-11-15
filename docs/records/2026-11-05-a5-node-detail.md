# A5 独立节点详情与节点级观察

新增真实路由 `/machines/:id/nodes/:nodeId`，四个页签为运行概览、使用情况、连接与证书、事件，旧 domains/settings 映射到连接页。服务器节点列表、概览节点名称及活动对象均可进入；返回入口回到父服务器节点页。节点不可见或已归档时显示真实不可用提示，不保留旧编辑/归档按钮。

编辑/归档表单提取到 node-forms，服务器与节点页复用原有 API、修订、草稿保护及幂等机制。详情打开表单时保存当时的节点与整机修订快照，后台读取更新不能把旧表单升级成新修订的无冲突保存。DNS 检查、证书展示、流量曲线、在线成员与用量均复用现有组件；连接页仅展示本节点证书。节点配置应用状态明确来自整机 desired/applied revision，不声称逐节点监听、握手或出口已验证。

逐人用量和在线查询 API 新增可选 node_id，服务端在分页前筛选，保留当前机器权限事务校验；OpenAPI、skill 和 agent-usage 已同步。非法 UUID 拒绝，未匹配节点为空，不泄露外部机器。页面刷新失败隐藏旧节点及操作，恢复后可继续。用量/在线/历史曲线刷新失败不再继续显示旧记录为当前内容。

## 验证

检查、构建：/tmp/palsproxy-node-detail-{check,build}.log。
完整回归：/tmp/palsproxy-node-detail-tests.log，402 项通过，0 失败/跳过。末尾新增 OpenAPI 参数断言另经 4 项专项通过；最终检查与构建通过。
节点筛选、已有用量精度/归档保留、在线时效/权限与 OpenAPI 参数专项 4 项通过：/tmp/palsproxy-node-detail-scope-tests.log。
服务器详情兼容与节点中英桌面/手机浏览器 2 项通过：/tmp/palsproxy-node-detail-browser.log。最终节点浏览器额外覆盖缓存后读取失败隐藏、恢复、编辑原 ID 保持、归档后不可用，以及演示截图采集，通过 /tmp/palsproxy-node-detail-final-browser.log。

截图位于 /Users/revol/Documents/Codex/2026-10-29/wo/node-detail-{overview,usage,connection,events}-{zh-CN,en}.png 与 node-detail-demo-{zh-CN,en}.png。已查看真实桌面概览、手机连接证书及手机演示。保留相同双 P/Neutral、独立详情和四个任务页签；手机换行显示页签而非让末尾入口隐藏。演示的公网检查和示例曲线不能用于真实页面造数，真实无采样保持空态。

## 仍未完成

D22 尚需暂停/恢复、待停止/待应用到真实 Agent ACK 的完整状态与故障恢复；本轮只有已存在的编辑和归档动作。归档后的逐节点历史详情访问、完整运行事件、来源分享快捷入口和独立连通性分层仍需补齐。DNS 写入、签发/部署/续期和协议矩阵按 A5 原范围继续；A4 及 A0–A8 完整计划不关闭。
