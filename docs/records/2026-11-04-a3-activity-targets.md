# D26 活动对象名称与授权入口

## 用户任务与页面

活动记录展示当前可读对象名称，点击打开当前资源。成员复用公开资料抽屉，关闭后焦点回到原入口。完整对象标识置于 tooltip，短标识保留用于区分；失权或移除后显示统一不可查看状态，并保留历史操作与精确对象筛选。

来源、订阅、服务器打开现有详情；命名链接进入所属订阅概览；模板/脚本打开当前可读最新版本。节点进入所属服务器节点区，分组进入该组成员目录，Key/邀请进入对应管理列表，并明确显示去向说明。账户与站点进入各自设置。节点独立详情仍按 A5 交付，历史事件未保存版本时不会声称进入当时的版本。

沿用演示的独立标题、卡片时间线、Neutral 和全站 Logo。名称入口使用 shadcn 链接按钮与方向图标；当前名称和历史记录的区别放入标题帮助。刷新失败时不继续展示缓存的对象名称及链接。

## 查询与授权

- ActivityRepository 在同一受保护事务内分页并解析元数据；activity-targets.ts 集中处理对象元数据映射。网页 ActivityTarget 只负责跳转和复用资料抽屉，后端返回领域引用而非网页 URL。
- target 为可空的受限元数据对象，含 kind/id/name/parent_id/version。name 可为空；当前没有合适公开名称的邀请使用本地化类型名。返回中没有节点配置、订阅令牌、邀请邮箱或 URL、脚本内容。
- 来源使用既有 sourceReadAccess 分享授权；Key 的 scope 和资源选择从事务内最新 api_keys 行读取，不信任请求开始时的缓存选择。
- 订阅/链接、机器/节点和资产按所有权及各自读取权限过滤；节点检查父服务器，链接检查父订阅。
- 成员使用公开有效成员边界，普通成员只解析有效分组。账号和 Key 元数据仅浏览器会话；邀请及站点遵循管理角色和对应 scope，邀请仍遵循 owner/创建者范围。
- 失权、删除或无法解析均返回 target=null，不通过状态区别暴露对象是否存在。本人历史事件保持可读。
- 每页一次集合查询，无逐行网络请求。测试中发现 D1 对 compound SELECT 的限制，已将对象查询分为三个 MATERIALIZED CTE，每组四类，再合并结果。现有 ActivityService 的最终凭证/活动 scope 检查保留。

## 验证与截图

activity-targets.test.ts 覆盖名称实时更新、source 分享/删除、Key 无读取 scope/无资源选择、缓存 Principal 遇到 live scope/资源收紧、订阅与命名链接父级、机器、资产版本、成员停用、分组归档、节点父级、邀请及站点边界。私密节点密码、邀请邮箱和 URL 不进入活动响应。

activity-targets-browser.ts 使用正式来源创建与资料修改 API。中英文均验证来源链接进入真实详情、浏览器返回、成员抽屉关闭与焦点恢复、对象移除后的重新读取、手机无横向溢出。原活动筛选/分页/失败恢复浏览器流程同时回归。

截图位于 /Users/revol/Documents/Codex/2026-10-29/wo。

- activity-targets-{zh-CN,en}.png 展示可读名称、真实入口和短标识。
- activity-unavailable-{zh-CN,en}.png 展示对象移除后的安全状态。
- activity-demo-{zh-CN,en}.png 为同尺寸成员视角演示，activity-real-{zh-CN,en}.png 为较多历史记录下的布局。演示本身仍为中文。

pnpm check、pnpm build 通过，最终全量 340 项回归通过，日志 /tmp/palsproxy-target-final-all.log。四项对象定向测试通过，日志 /tmp/palsproxy-target-tests3.log。活动与对象两项双语浏览器通过，日志 /tmp/palsproxy-target-browser-final.log。最终桌面/手机的名称与不可查看状态截图均已检查，名称入口的对比度与方向图标已修正。八份文档链接检查通过。最后补入父引用/版本缺失时不生成失效地址的防御，构建后对象浏览器再次通过，日志 /tmp/palsproxy-target-browser-verified.log。早期查询的 D1 compound SELECT 错误已通过分组修正；测试分组输入与 Key policy 默认值已按共享契约修正。

## 剩余范围

D26 仍需错误关联标识、后台任务失败的完整记录来源和整体事件覆盖复核。A5 独立节点详情、A7 完整管理详情、A8 外部及全站矩阵继续按原计划。没有新增迁移，验证使用隔离数据库。
