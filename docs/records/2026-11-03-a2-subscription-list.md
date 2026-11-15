# A2 订阅列表查询与布局

## 范围与实现

对应 D02 的名称搜索、状态/客户端筛选及最近更新摘要。原实现仅过滤当前页，改为数据库中先按当前所有者、Key 授权范围和筛选组合查询，再分页。total 使用同批次、同权限与条件计数。SQL 使用绑定参数和字面包含，保留 UUID 游标及默认分页行为。内部旧存储方法的调用契约继续通过兼容测试。

共享契约新增 subscriptionListFiltersSchema，公开路由执行校验，OpenAPI 与 skill 同步。响应 total 为兼容新增字段，页面仅在收到实际值时展示。

列表路由保留 q/status/target/cursor，筛选改变从第一页开始，清除按钮恢复全部查询。组件库 SelectField 负责下拉行为，只有实际支持的客户端。SubscriptionCard 从列表编排中提取，保留临时秘密领取逻辑，并显示实际最近更新时间。

浏览器发现紧接下拉选择的搜索输入会使用旧 URL 状态覆盖刚选条件，已用待提交查询引用合并更新。回归检查快速连续选择后地址和服务端结果仍同时包含 target 与 q。

## 用户与视觉检查

中文桌面、英文手机均走实际 API，检查筛选、无匹配、清除、刷新与浏览器返回。交互仅发读取请求。截图发现桌面筛选分散、标题上方额外空白和摘要叠加间距，已限定在真实订阅列表内调整。共享 Logo、Neutral token 和卡片结构沿用既有组件。

截图目录为 /Users/revol/Documents/Codex/2026-10-29/wo。

- subscription-filter-zh-CN.png 与 subscription-filter-en.png 展示真实筛选组合和最近更新。
- subscription-pair-list-{demo,live}-{desktop,mobile}.png 用相同所有者和尺寸对照。真实夹具一个来源/节点，演示多来源/节点，数据差异保留。

演示列表未提供全部规格筛选，真实版依据页面规格补齐状态与客户端。基础配置节点计数尚未接入，当前卡片明确显示绑定来源，不能将其视为节点数对齐完成。复制为新、更多菜单中的暂停及删除影响流程仍需完成。

## 验证

五项定向用例通过，覆盖 60 条自身订阅跨页、字面特殊字符、组合筛选、空页总数、其他成员与 owner 隔离、Key 范围实时缩减、非法查询、公开契约和原存储行为。

pnpm check、pnpm build、281 项完整回归和两项浏览器用例通过。日志分别为 /tmp/palsproxy-a2-list-check.log、/tmp/palsproxy-a2-list-build.log、/tmp/palsproxy-a2-list-tests.log 与 /tmp/palsproxy-a2-list-browser.log。列表四张成对截图及两张双语筛选截图已逐张查看，手机无横向溢出。成对捕获同时更新详情和创建截图，本轮没有据此重新声明其他页面完整验收。A2 和整体计划保持进行中。
