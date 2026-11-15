# A5 服务器收到的用量摘要

概览接入今日／本月用量卡片，明确采用面板接收时间（UTC）的去重增量。当前接收器只有 epoch 高水位与接收增量，离线补报无法精确拆回发生日期，因此没有把“今日收到”冒充精确自然日消耗。总量为上传＋下载，保留方向明细、更新时间与说明；无上报显示 — 和原因，读取失败隐藏旧数值。手工成本/额度记录继续独立。

## 实现

新增 getMachineUsageSummary 及共享契约、OpenAPI。应用服务复用 MachineUsageRepository；提取共用的事务授权读取，逐人清单与汇总均重查身份、机器所有权及 Key scope/resource policy。汇总独立于明细分页，包含已归档节点和所有成员。

SQL 按 32 位高低部分分别求和，再以 BigInt 合成十进制字符串；不使用 Number 或直接 SUM 完整 int64 字节。日/月起点由服务端 UTC 计算，两组查询在同一授权批次中读取。0064 只为机器＋接收时间增加索引，不重写计数、令牌或状态。没有迁移用户手动预览库。

## 验证

- 检查/构建：/tmp/palsproxy-usage-summary-{check,build}.log。
- 最终专项：/tmp/palsproxy-usage-summary-focused-final.log，通过已有数据索引升级、两 epoch 超 int64 汇总、重复批次去重、日/月边界、月初空结果、归档记录、其他成员/管理员隔离、Key 撤权与 OpenAPI 注册。
- 浏览器：/tmp/palsproxy-usage-summary-browser.log，中英桌面/手机通过。使用实际 Agent 用量接收 API 写入并重放同批次，今日/月都显示 3,145,728 B，没有翻倍；读失败隐藏旧值，恢复后重新显示。
- 已查看 machine-detail-overview-en.png，桌面对应 machine-detail-overview-zh-CN.png，均位于 /Users/revol/Documents/Codex/2026-10-29/wo。延续已确认演示的成本、概览数字、问题摘要、监控和节点层次；手机卡片纵排、桌面双列，精确字节保留，不填演示数据。品牌仍为双 P 与 Neutral。
- 完整回归 408 项通过：/tmp/palsproxy-usage-summary-tests.log；末尾索引迁移及 OpenAPI 断言另通过最终专项与类型检查。

## 范围与后续

这是已收到增量的日/月摘要，不是跨周期准确采样拆分、硬额度、账单或缺口完整性保证。现有原始增量尚未进入清理流程；未来修改保留策略必须先引入持久周期汇总，不能让清理使月度累计倒退。列表分层健康、缺口上传、运行事件、DNS/证书、协议矩阵与 A0–A8 原有待验范围继续，A5 不关闭。
