# 订阅重检与活动结果追踪（D26 / A4）

## 用户流程与实现

主动重检仍一次提交，202 只表示已接受。新响应中的 request_id 是业务重检请求编号（不同于 HTTP X-Request-Id），与“已请求订阅重检”活动事件编号相同。重放使用原回执，不再次排队；旧回执可以没有新编号。多个同修订请求合并执行时，各请求都关联同一个实际结果，不丢失前一个请求。

有效租约下，生成结果、终态活动和请求关联在同一 D1 事务提交。过期执行者、失权或重复完成不能新增终态；没有变化的定时检查不刷活动，主动重检即使结果不变也保留一次结果。主动与自动终态使用不同动作名称。仅保存稳定错误码，活动不含节点、脚本、配置或原始异常。

活动目标复用现有当前权限检查，订阅所有者及 Key 实时 subscriptions:read/资源选择均需满足。删除后保留历史操作但不返回目标名称或入口。生成目标 kind=subscription_generation，id 是订阅，version 是结果 sequence；它不是当前配置修订号。前端使用 sequence+1 游标排除更新的记录，进入历史并标记所选结果；不存在则明确提示，不把别的结果冒充所选结果。重新加载保持定位，刷新最新/分页退出选中状态。

0108 增量迁移为生成结果添加可空 task_id，并建立请求关联表。旧结果保持不变，不反向制造活动。共用 CircleRepository 写入只增加可选活动 ID 参数，认证、原子性及幂等回执继续沿用原实现。没有复制另一套授权或任务引擎。共享契约自动进入 OpenAPI，skill 已补 API 追踪流程。

## 页面与证据

已查看 generation-activity-zh-CN.png、generation-selected-en.png，并对照同目录 activity-demo-zh-CN.png（本机工作目录 /Users/revol/Documents/Codex/2026-10-29/wo）。保持演示的独立标题、时间线卡片和分隔层级；采用已定稿双P而不是旧演示占位标志。真实活动增加筛选、结果与可读对象入口，手机历史纵向排列，选中结果使用 Neutral outline 标记，不增加品牌色。

- 首轮定向 18 项中 17 项通过；失败是旧 0061 迁移夹具只恢复 0062 后立即运行当前代码，缺 0108 字段，已修正升级链；新增 0108 带数据升级与旧 0061 兼容 2/2 通过（/tmp/palsproxy-generation-trace-migration.log，11575ms）。
- 新链路已通过多请求合并、主动不变结果保留、周期去重、失效租约/重复完成、Key 当前 scope 与删除脱敏的专项；最后追加超过一页的新结果后定位旧结果断言，已在累计回归中通过；只读复核曾将SQL比较方向判断反向，经重新核对确认是误报，无需改变正确的分页逻辑。
- 首轮中英桌面/手机浏览器 1/1 通过（/tmp/palsproxy-generation-trace-browser.log，13882ms），覆盖真实提交、丢响应重放、活动到历史及刷新保持。追加真实自动失败跳转后最终浏览器1/1通过（/tmp/palsproxy-generation-trace-final-browser.log，16450ms），已查看英文手机失败结果截图，原因、所选标记和历史成功结果分区清楚，无横向溢出。
- 最终检查/构建已通过，日志前缀 /tmp/palsproxy-generation-trace-final-；本批唯一完整回归已终态604/615通过（554190ms，/tmp/palsproxy-generation-trace-full.log）；11项均为本机EADDRNOTAVAIL，限定串行复查11/11通过（58276ms，/tmp/palsproxy-generation-trace-recovery.log）。这是分段验证，不是单次全绿。后续核对发现管理审计对requested的分类与个人活动不同，已抽出同一activityResultSQL复用，并追加一致性断言；最终类型检查通过；活动目标/管理审计5/5通过（/tmp/palsproxy-generation-result-tests.log，22949ms），含超过60条新结果的请求关联及审计一致性1/1通过（/tmp/palsproxy-generation-result-correlation.log，6190ms）。仅验证受影响模块，未重跑全量。Agent代码未变化，不重复Go测试。

当前尚未完成所有后台任务的 D26 事件覆盖、全站错误提示以及 A4/A8 的完整环境矩阵；本批不关闭 A3/A4 或提高整体60%暂估。
