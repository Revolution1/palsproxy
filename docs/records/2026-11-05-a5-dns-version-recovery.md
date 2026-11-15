# 节点配置变化后的 DNS 结果核查

从用户流程审查发现：已提交但尚未确认的 DNS 操作，被精确节点版本校验阻断；正常编辑域名或成员权限更新后，用户无法完成核查，也无法解除未完成操作占用。不能通过阻断节点配置发布解决，否则会阻碍成员撤权。

## 实现与边界

- prepared 预览/领取保持精确节点版本，旧版本不能触发服务商写入；用户取消后重新预览。
- submitting/unconfirmed/conflict 只读恢复允许当前已封存节点版本大于原版本。仍检查节点未归档、当前所有者/身份、Key 的机器及连接范围、DNS 授权版本、区域和原域名；更新/删除继续检查原绑定身份、版本和完整记录 CAS。
- 操作原意图、域名、版本不变；恢复仅确认原记录并保存原版本快照，不重发外部写入，不覆盖当前节点或成员权限。
- 前端保留未提交操作限制，开放已提交操作的核查；替换授权按操作原域名筛选。授权卡片直接列出具体域名，避免将旧域名称为当前节点域名。中英文解释一致。
- 复用仓库授权查询、已有执行器、shadcn Alert/Button/Dialog 和幂等流程，无新路由、新数据库迁移或新依赖。

## 验证

专项覆盖新域名及成员变更后恢复、不恢复旧成员配置、更新绑定保持原节点版本、后续删除旧域名绑定、未提交旧版本不可领取、读取期间授权撤销仍拒绝收尾。

浏览器通过真实 Worker API 修改节点到 new.example.invalid，再分别使用原授权和替换授权核查 example.invalid；断言供应商写入次数保持一次，保存确认状态。覆盖中文桌面与英文手机。截图已查看：dns-version-recovery-recover-records-zh-CN.png、dns-recovery-access-en.png（位于本任务截图目录）。对照 node-detail-demo-zh-CN.png，保持节点详情内的任务组织及 Neutral 组件样式；演示没有同等故障状态，不能宣称逐状态复刻。手机确认框无横向溢出；卡片文案发现旧域名指代歧义并修正。

最终检查与回归结果见下方追加记录。本项不关闭 A5 的证书生命周期、独立探测、协议矩阵，也不关闭 A0–A8 总计划。

最终 pnpm check、pnpm build 通过。pnpm test 共 465 项：首轮 404 通过，61 项全部因 Miniflare 本地连接 EADDRNOTAVAIL 失败；确认该进程结束后，对原失败名称逐一串行复验，61/61 通过（按原名称集合校验，无遗漏）。不能将空匹配文件的通过数当成业务测试数。新增成员收缩断言后的三项专项全部通过。日志：/tmp/palsproxy-dns-version-{check,build,tests,retry-tests,final-focused}.log。

浏览器最终 16 个用例均有通过证据：更新/删除与解绑 8 项首轮通过，另 8 项因同一 Miniflare 本地连接错误在 fixture 初始化失败；待完整回归结束后单独重跑该 8 项，全部通过。日志 /tmp/palsproxy-dns-version-final-browser.log 与 /tmp/palsproxy-dns-version-retry-browser.log。最终英文手机恢复截图已重新查看，授权卡片明确显示 example.invalid，确认框仍针对原域名，无溢出。无部署、无手动预览库迁移。
