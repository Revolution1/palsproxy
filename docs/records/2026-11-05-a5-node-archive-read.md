# A5 归档节点的历史入口

归档原先让节点详情变成不可访问，用户无法从服务器找到历史记录。现在节点清单分为当前与已归档，筛选与分页保存在 URL；归档详情可刷新直达，返回列表保留归档筛选。归档列表不再显示当前授权人数或运行版本，详情隐藏编辑、暂停/恢复、归档、在线观察、DNS 检查和实时证书组件，保留安全配置、历史用量及节点操作事件。提示明确归档不等于远端进程停止确认。

API 新增 getNode，复用原有服务与事务所有权/Key 范围检查；listNodes 增加 active/archived 筛选与游标，在 SQL 限制 101 行，最多解密返回 100 行。内部更新/协调仍默认仅查询未归档节点。OpenAPI、共享契约与 skill 同步；没有新增迁移或改变用户手动预览库。

## 验证

- pnpm check、pnpm build 通过，日志 /tmp/palsproxy-archive-{check,build}.log。
- pnpm test 完整 406 项通过，日志 /tmp/palsproxy-archive-tests.log。
- 专项验证 owner/其他成员/只读 Key/无资源授权 Key、归档后拒绝写入、安全摘要、101 条分页和 OpenAPI；/tmp/palsproxy-archive-focused.log。
- 浏览器覆盖中英桌面/手机独立详情、刷新、读失败恢复、暂停/恢复、编辑/归档和归档列表；最终返回筛选验证见 /tmp/palsproxy-archive-browser-final.log。
- 已查看 node-archived-list-zh-CN.png、node-archived-en.png 与 node-detail-demo-en.png（均在 /Users/revol/Documents/Codex/2026-10-29/wo）。保持双 P、Neutral、独立页签与卡片；归档不照搬演示中的实时健康。移除隐藏实时字段后留下的空卡片，修正归档列表“运行节点”标题。手机长页签换行，内容无横向溢出。
- 浏览器初次失败是未限定节点清单，误把同页整机证书区域里的另一个当前节点算进归档列表；限定到实际清单后通过，不移除独立证书信息来迎合断言。

## 范围

这次补历史发现与只读路径，不提供取消归档，不声称永久保留监控样本（仍遵守已有保留周期）。离线/重启、完整运行事件、健康分层、DNS/证书生命周期和协议矩阵仍待推进；D22/A5 与 A0–A8 全计划不关闭。
