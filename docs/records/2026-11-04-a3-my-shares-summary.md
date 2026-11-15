# A3 我的分享统计与成员明细

## 范围

对应 D16。来源卡片展示真实绑定人数、最近分发、共同生效的 IP 窗口与限制状态。新增按页批量统计 API；成员明细在卡片内展开，复用来源详情的查询、表格、授权说明、分页及逐人停止分享操作。

## 用户与界面决定

保留演示的来源卡片、成本记录和成员表。汇总先加载，明细通过 Radix Collapsible 按需加载，避免对每张卡片预先请求全部成员。桌面为六列表格，手机复用双列字段卡片；沿用统一 Logo、Neutral token 和库组件。展开按钮有 aria-expanded，箭头尊重减少动画设置。

记录分发次数和时间，区分订阅绑定与当前授权。账户 IP 名额只在来源层展示，不推算每个人的设备数或实际在线。自建来源预算为 null。节点数未知保持未知；查询失败显示错误和重试。来源汇总和成员列表分别标注观测时间。

## 实现

- contracts/source-usage.ts 增加批量请求/响应与全量最近分发字段。
- worker 的 SourceUsageService/SourceUsageReader 共用汇总 SQL，DistributionRepository 批量读取账户图和窗口计数。
- POST /api/v1/source-usage/summaries 接受 1–50 个不重复的 id/revision，8 KB 请求上限。仅来源所有者，Key 需 sharing:usage:read 和所有请求来源范围。最终输出前再次检查当前身份、Key、来源修订与账户策略；任一冲突整批失败。
- 不返回收件人、订阅名、原始 IP、账户身份或其他所有者的来源 ID。跨所有者账户共同限制仍计入结果。
- web use-usage-summaries 负责批量查询和版本冲突刷新，ShareOverview 展示统计，MyShares 组合卡片。SourceUsage 的 membersOnly 复用明细，省去重复汇总与标题。无翻页动作时不保留空分页栏。

## 验证与截图

统计定向测试覆盖 50 来源、55 条历史记录与分页外最近时间、单源结果一致、空结果、跨所有者共享预算、受限 Key、最终权限撤销、修订竞争、自建来源和 OpenAPI。50 来源使用不超过 25 条数据库语句。请求超限返回结构化 413。

浏览器以隔离 Worker/D1 和真实 API 创建来源、绑定及下载，再验证统计失败重试、展开前零成员请求、明细失败局部重试、折叠/展开、成本和整源停止后的旧链接撤权。测试覆盖中英文；无人工预览数据库修改或新增迁移。

截图目录为 /Users/revol/Documents/Codex/2026-10-29/wo，my-shares-pair-{demo,live}-{desktop,mobile}.png。已检查四张成对截图。演示为两名模拟成员、未记录成本；真实为一名实际测试成员、60 USD/150 GB。实际页面增加汇总与可折叠明细，保留独立时间和权限说明。首次截图发现底部空分页留白，随后已修正。

最终测试结果见下方追加记录。

## 尚需完成

D16 继续补成员资料入口、逐人停止在本页面的完整浏览器操作、明细跨页/状态变化及未知节点状态验证，并做普通分享者全流程复核。D25/D26、A4–A8 仍按总计划执行。

## 本轮验证结果

pnpm check、pnpm build 通过；pnpm test 共 327 项通过，日志 /tmp/palsproxy-members-tests.log。最终 my-shares-browser 与 source-sharing-browser 两项通过，日志 /tmp/palsproxy-members-browser-final.log。批量请求超限的定向测试通过，日志 /tmp/palsproxy-summary-bounds.log。最终手机截图已复查空分页留白修复。
