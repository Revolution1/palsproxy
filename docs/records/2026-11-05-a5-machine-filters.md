# A5 服务器名称搜索与控制状态筛选

复用 shadcn Input、Select、Button，名称提交搜索，状态选择立即生效；筛选与游标进入 URL，条件变化清除游标，继续翻页保留条件。无匹配结果独立说明，不误称尚未创建服务器。清除筛选恢复全量视图。搜索仅针对已有服务器名称，不编造当前模型未存储的地区/IP 搜索。

API-first：共享 machineListQuerySchema 与 OpenAPI 声明 q/connection/cursor。名称用参数化 instr(lower(name),lower(q))，%/_ 为字面字符；ASCII 大小写由 SQLite lower 处理，不声称完整 Unicode 折叠。连接状态 CASE 在授权机器查询、LIMIT 51 前执行，复用现有分页与当前 Key 范围重查，不前端过滤第一页。连接口径与 machineConnectionState 对齐，包括恰好 90 秒、超时、未来/缺失接收时间。结果集是查询时的观察，刷新重新评估；连接不等于代理健康。

## 发现与修正

浏览器快速连续输入 Missing → all → Travel，旧 q=all 的 URL 更新晚到，原先无条件 effect 把新输入覆盖成 all。诊断日志证明 URL 和输入均回到了 all。现在只在输入仍等于上一次已提交关键词时同步 URL，保留用户的新草稿；清除与历史导航仍可同步。关键词 all 不再误用状态筛选的“全部”逻辑。

Radix Select 内部存在隐藏原生 option 用于表单兼容；显示与交互使用现成组件。原过期状态断言误匹配隐藏 option，已限定实际表格的可见状态，不移除组件的兼容行为。

## 验证

- 检查与构建通过：/tmp/palsproxy-machine-filters-{check,build}.log。
- 专项最终通过：/tmp/palsproxy-machine-filters-focused-final.log。覆盖 57 条匹配记录的跨页合并、不匹配记录在分页前剔除、%_ 字面搜索、越权隔离、非法条件、OpenAPI、时间边界。
- 完整回归 /tmp/palsproxy-machine-filters-tests.log：其余 410 项通过，新增专项初次失败来自测试记录设置 last_received_at 却缺 heartbeat，违反已有数据库约束；修正造数后该专项独立通过。没有把这轮日志描述为 411 项一次全绿。
- 最终中英桌面/手机浏览器通过：/tmp/palsproxy-machine-filters-browser-verified.log，证实最终 URL 与输入均为 Travel；/tmp/palsproxy-machine-filters-browser-layout-final.log 复核末尾下拉宽度调整。
- 已查看 machine-filters-{zh-CN,en}.png，延续前轮 machine-inventory-demo-{desktop,mobile}.png 的名称与状态筛选布局，真实桌面横排、手机纵排；保持双 P/Neutral。截图位于 /Users/revol/Documents/Codex/2026-10-29/wo。

## 后续

跨服务器汇总、列表监控、完整分层探测、异常退出缺口、运行事件、DNS/证书与协议矩阵继续。此次搜索筛选不关闭 D19/A5 或 A0–A8。
