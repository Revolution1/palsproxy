# A5 节点暂停/恢复与真实应用确认

新增版本化 `setNodeState` 命令和 0063 迁移，旧节点默认未暂停。暂停保留节点、不可变配置、来源绑定、历史和监听端口预留；不借用归档。节点与服务器修订、当前身份/机器范围在写事务中复查，增加期望配置和来源修订并记录操作。恢复要求已配对服务器。

暂停节点同时从来源安全摘要、节点准备、最终分发 guard、Agent 全量配置中排除。并发已准备结果不能在暂停后通过最终 guard。恢复后 Agent 按当前分享成员重核配置，暂停期间撤销的成员不能因恢复重新获得授权。UI 和 skill 使用同一个 API；OpenAPI 记录 body、If-Match 与 scope。响应丢失后应读回状态，旧修订重放返回 409，不重复推进或盲目反转意图。

节点详情提供确认弹窗、暂停/恢复入口，保留快照版本。列表标明面板暂停意图；详情明确区分等待确认与 Agent 已确认。进入详情及操作后进行最多 60 秒有界轮询，之后可手动刷新；确认需要新鲜心跳、当前 desired/applied revision 和正常整机状态。还有其他节点时为 running，空运行配置为 stopped，两者均可确认暂停；failed、过期、旧修订不能确认。

## 实证与修正

初次真实 Go 集成等待暂停时超时：测试和页面原先只接受 running，但 Fleet 对空节点配置正确上报 stopped。检查 Fleet/managed 实现后新增专门的暂停确认判断，不篡改 Agent 状态，也不把通用接入状态的 stopped 误认为运行中。确认规则单测覆盖空节点停止、其他节点运行、旧修订、过期与失败。

- 检查、构建通过：/tmp/palsproxy-node-state-{check,build}.log。
- 完整回归 404 项通过：/tmp/palsproxy-node-state-tests.log。末尾暂停确认修正后 5 项针对性测试通过，包括旧迁移保留、权限、分享成员撤销、最终分发 guard、Agent 配置和状态判断；/tmp/palsproxy-node-state-focused-final.log。
- 真实 Go Agent 集成最终通过：/tmp/palsproxy-node-state-managed-final.log。先验证两成员实际 TLS/Trojan 流量和用量，再暂停单节点，等到 stopped + 新修订后两成员连接均失败；恢复等新修订后两成员重新通信，最后机器撤销后退出。使用本地显式测试 CA，不证明公网或其他协议组合。
- 最终浏览器通过：/tmp/palsproxy-node-state-browser-final.log。中英桌面/手机暂停弹窗、待确认、真实心跳 API 推动自动轮询变成已确认、恢复、编辑、归档及错误刷新恢复均覆盖。此处上报为隔离测试输入，真实 Agent 另由上面的集成验证。
- 已查看 /Users/revol/Documents/Codex/2026-10-29/wo/node-paused-en.png，并生成 node-paused-zh-CN.png。沿用本轮前 node-detail-demo-{zh-CN,en}.png 的独立详情与暂停入口；动作区在手机换行，不撑宽页面。暂停待确认文案保留，未照搬演示的即时“正常/已停止”。

## 剩余范围

暂停/恢复当前 Trojan + TLS 本地主线已验证，不等于 D22 或 A5 全部完成。离线/重启补报、并发冲突完整矩阵、归档历史详情、完整运行事件、列表分层健康、DNS 写入/证书签发续期、协议矩阵与真实环境验收继续保留。没有修改用户的手动预览数据库或部署；0063 随后按对应环境迁移流程执行。A4 及 A0–A8 原目标不变。
