# A7 运行与任务

对应既有 /admin/operations：真实同步、生成、脚本执行记录，配置观察与可安全操作的取消/重试。没有加入任意任务执行器或重放有外部副作用的阶段。

来源同步展示独立任务；取消使租约失效并清除密封授权，最终提交继续受原租约检查保护，已发出的上游请求不能收回，未来自动刷新不因此关闭。订阅生成展示当前状态；仅失败且无有效租约的有效订阅可按当前版本重新排队，后续执行仍校验来源授权、隔离和用量。脚本执行只记录 ID、开始/结束时间、状态和固定错误代码；不记录代码、参数、节点、结果或异常消息。记录失败不改变脚本成功结果或原异常。七天之外的脚本记录清理；超过五分钟未结束展示未知，不能声称还在线执行。

控制 API 与页面共用 manager/site:manage 授权；当前身份与 Key scope 在事务复查。控制回执按调用身份、认证、任务和 Idempotency-Key 绑定，内容冲突拒绝，成功回执与状态改变同事务提交。七天内重复请求只返回回执，不重新排队；清理过期回执限制存储增长。管理员只读任务元数据，不读取私人配置或生成输出。脚本不提供直接重放和中止按钮。

组件区明确显示配置存在、定时调度和配对服务器数量，不伪称健康或在线数量。源同步历史按任务，生成按当前配置状态，脚本为执行元数据；时间缺失用横线，不从租约推造开始时间。

## 当前证据与剩余验收

专项与受影响脚本流程 7/7（/tmp/palsproxy-operations-targeted.log）；中英文真实浏览器取消流程 2/2（/tmp/palsproxy-operations-browser.log）。已查看 operations-demo.png、operations-zh-CN.png、operations-en.png（位于 /Users/revol/Documents/Codex/2026-10-29/wo），统一双 P 品牌、Neutral 和卡片层级；真实数据较演示空态增加筛选、阶段、时间与操作提示，手机无横向溢出。

尚需核对集中完整回归、迁移兼容、管理 Key 撤权/并发取消最终提交与生成重试完整浏览器流程；A7未关闭。A7页面/API接入已为11/11，但这不是验收完成率，整体工程仍为60%暂估，不因接入全数就声称实现全部设计。

类型检查通过（/tmp/palsproxy-operations-check.log）；最新构建通过（/tmp/palsproxy-operations-build.log）。资源治理与运行任务合并完整回归已启动，日志 /tmp/palsproxy-a7-governance-operations-full.log，执行会话 71187。结果尚未返回，不能按全绿记录或重启；后续先轮询该会话并检查日志结尾。

## 概览到处理结果的闭环补验

撤权、并发取消、记录分页/保留窗口专项3/3通过（/tmp/palsproxy-operations-boundaries.log）。补验定位并修复了回执读取的错误映射：权限撤销仍被拒绝，但现在明确返回 forbidden，不再成为通用存储错误。同步在上游响应返回前取消后，旧结果不能写入快照。生成重新排队后已通过正式执行器完成，双语取消/重排浏览器4/4（/tmp/palsproxy-operations-browser-complete.log）。

概览已增加24小时内最近五次同步失败，并通过task_id直接跳至对应任务；任务可跳至同一对象的管理审计。概览统计与任务明细专项2/2（/tmp/palsproxy-a7-drilldown-api.log）；双语概览跳转2/2（/tmp/palsproxy-a7-drilldown-browser.log）。同时补齐概览最终查询的当前Key scope检查。共享错误展示将固定代码翻译成说明，代码放入tooltip，时间使用站点统一格式。已查看admin-overview-demo.png与overview-failures-zh-CN.png、overview-failures-en.png，并核对operations-retry-en.png。

合并完整回归仍沿用会话71187，未重启。已出现两项历史迁移夹具失败：重建旧sources列集时未卸载0097新增触发器。现先保存/移除这些后续触发器，重建后按原SQL装回；对应两项已2/2通过（/tmp/palsproxy-a7-migration-compatibility.log），不修改生产迁移或放宽隔离约束。等待全量终态，不能提前记全绿。

## 本批最终验证

2026-11-06 合并回归已结束：564/566，耗时898529ms；两项失败为历史迁移夹具未移除0097后续触发器，修正后2/2通过。后续撤权/并发取消/记录窗口3/3、概览对账2/2、最终双语浏览器6/6均通过，类型检查与构建通过。没有重跑全套，不能记为单次566/566。整体仍60%暂估，A7未关闭。

完整日志 /tmp/palsproxy-a7-governance-operations-full.log，会话71187已终止，退出1。修正后的迁移验证 /tmp/palsproxy-a7-migration-compatibility.log；最终边界 /tmp/palsproxy-operations-boundaries-final.log（含取消响应与审计request_id一致）；最终页面 /tmp/palsproxy-a7-followup-browser.log（6/6）；类型与构建 /tmp/palsproxy-a7-followup-check.log、/tmp/palsproxy-a7-followup-build.log。概览跳转、权限错误映射和显示改进在全量启动后完成，以上定向与页面验证覆盖这些后续改动，不把早先全量结果声称为这些代码的完整回归。

A7原11页缺口盘点已记入主计划A7表后；下一批优先用户详情与停用/恢复闭环，审计全写入路径、Agent真实应用等原要求保留。
