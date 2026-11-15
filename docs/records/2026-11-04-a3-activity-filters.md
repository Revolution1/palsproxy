# D26 个人活动筛选与页面对照

## 已交付范围

依据页面规格第 10 节、逐页审计 D26 和 A3 计划，接通个人活动对象类型、单个对象与时间范围筛选。所有条件在服务端、分页前生效。网页提供全部时间和最近 1/7/30 天，选择时把明确起止时间保存到 URL；刷新与下一页沿用同一时间窗口。API 同时支持指定 UTC 起止时间，from 包含、to 不包含。改变筛选回到第一页，可清除筛选、移除单对象限制。

## 工程与权限

- 共享契约新增 activity.ts。查询实现从 CircleService/CircleRepository 拆为 ActivityService/ActivityRepository，HTTP 入口只处理身份、查询与响应。
- GET /api/v1/activity 仍只返回本人操作。支持 object、resource_id、from、to、cursor，拒绝未知参数和倒序范围，响应 private,no-store。
- 当前凭证有效性及 Key 的 activity:read 在最终读取事务再次检查。管理员不会因角色自动获得他人的个人活动。
- 活动 ID 兼容既有 UUID 和会话撤销的 64 位不透明标识，分页同样接受两种。修复会话撤销后活动响应无法通过旧 UUID-only 契约的问题；事件标识用于引用，不用于认证。
- result 根据事件的明确结尾映射 failed/queued/cancelled/succeeded，其余为 recorded。兼容现有 source.sync_failed 等命名。写入操作记录不代表后台任务或节点已完成；帮助提示说明统计边界。
- OpenAPI 同步查询参数；前端复用查询 hook、分页、SelectField、Button、Badge、HelpTip、Heading 和 URL 更新模块。没有新增数据库迁移。

## 页面对照

演示使用标题和时间线卡片。真实页面沿用该层级，加入真实筛选和结果，保留全站 Logo 与 Neutral token。截图发现分隔线过重、手机状态标签独占一行，已改为 divide-border 并将标签与标题并排。顶部导航从误显示“我的账号”修为“我的活动”。补齐订阅、服务器、模板等现有操作的双语名称。

桌面 1440×1000 与手机 390×844 的截图位于 /Users/revol/Documents/Codex/2026-10-29/wo，文件 activity-real-{zh-CN,en}.png 与 activity-demo-{zh-CN,en}.png。演示采用成员视角且保持原中文，真实页使用隔离数据库中的 55 条合成同步事件验证分页；数据数量不同，比较的是层级、品牌、间距和移动端排版。

## 验证

activity.test.ts 覆盖 55 条跨页、不重复、时间边界、对象组合、陌生参数、本人隔离、会话事件与分页兼容、Key scope 及凭证在最终读前撤销。浏览器覆盖中英文筛选、50+5 分页、刷新保留、单对象筛选重置页码、无匹配、清除条件及读取失败重试。手机检查无横向溢出。

pnpm check、pnpm build 通过；全量 336 项回归通过，日志 /tmp/palsproxy-activity-final-all.log。最终定向两项通过，日志 /tmp/palsproxy-activity-final-targeted.log。中英文浏览器流程通过，日志 /tmp/palsproxy-activity-browser-final.log；最终桌面/手机真实截图及两张演示图已查看，边框、结果布局和顶部标题修正已确认。文档链接检查通过。首次全量检查发现英语单数词条缺少中文对应的 count 插值，已修正。浏览器重试定位已按现有统一按钮文案修正。

## 仍需完成

D26 保持开放。当前行仍展示对象标识，下一步补基于当前权限的对象名称和详情跳转；删除、失权和历史对象需要明确状态。错误关联标识、完整事件覆盖、任务失败来源及长内容/键盘/慢网的完整矩阵继续按 A3/A8 验收。当前个人活动以本人审计事件为输入，后台任务记录和管理员跨用户审计按对应批次补齐。
