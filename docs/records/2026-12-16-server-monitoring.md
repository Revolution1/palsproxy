# 服务器详情与运行监控

2026-12-16，本地 Chrome、SPA 构建、隔离 Worker 与 D1 测试账号。连续趋势使用浏览器侧模拟采样，首次上报和小流量测试经过本地接口。本批仅改前端和对应测试、文档，无数据库迁移。

## 入口与层级

服务器列表初次加载只读容量、概览和列表。点击名称进入[运行概览](assets/2026-12-16-server-monitoring/overview.png)，点行内监控直达[运行监控](assets/2026-12-16-server-monitoring/traffic.png)。[入口详情](assets/2026-12-16-server-monitoring/node.png)保留一小时短趋势，完整图表打开对应入口。

页首服务器名称与下拉箭头共用浅灰描边，悬停时显示「切换服务器」提示。点击选择框任意位置展开[下拉菜单](assets/2026-12-16-server-monitoring/choose.png)，当前项由蓝点标记。超过 8 台或有分页时显示[名称搜索](assets/2026-12-16-server-monitoring/menu-many.png)。点击空白处或按 Esc 收起。

从筛选列表进入再返回保留关键词和连接条件。列表分页游标随链接保留。旧监控链接定位对应服务器。切换服务器保留指标和相对时长，清除原入口。已用第二页服务器、搜索、键盘选择、刷新、无权访问后重新选择核对。

## 图表

- [改前](assets/2026-12-16-server-monitoring/before-tooltip.png)与[改后](assets/2026-12-16-server-monitoring/tooltip.png)使用相同的区间增量。上传 14 B/s、下载 43 B/s，悬停可查区间起止。最后一条可用曲线不能隐藏。
- [仅首次上报](assets/2026-12-16-server-monitoring/machine-detail-monitoring-zh-CN.png)提示等待，保留采样表。另用 300 秒上传 10 B、下载 0 B 验证单点与零值。
- [在线成员](assets/2026-12-16-server-monitoring/members.png)缺测断线，当前观测独立展示。[整机资源](assets/2026-12-16-server-monitoring/resources6.png)显示 CPU 和内存，缩放按需开启。
- 1512 × 865 和 [1200 × 800](assets/2026-12-16-server-monitoring/monitor1200.png) 的流量图绘图区从约 395 px 开始，首屏可见完整图表。[390 px](assets/2026-12-16-server-monitoring/traffic-390.png) 无整页横向溢出。

## 检查

在 main 的 UIArc 组件上复查桌面和窄屏截图。保留独立的 Agent 日志页签与状态刷新说明，代理入口、时间范围与刷新图表在桌面同一行。列表测试在关闭前一个提示后再读取下一条，避免过渡动画期间同时匹配两项。

类型检查和打包通过。中英文服务器详情、日志和设置、列表筛选与错误恢复、跨服务器搜索与翻页、首次加载和流量采样的浏览器用例均通过。
