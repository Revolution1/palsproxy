# A2 订阅主流程逐页复核

## 依据与边界

以 page-specifications 第 1–3 节、逐页审计 D02–D05 及对齐计划 A2 为基线。读取当前页面、契约、服务和测试，重新采集列表、创建、概览、来源编辑的 16 张桌面/手机成对截图。角色均为 owner/Alex，尺寸分别为 1440×1000 和 390×844。真实版使用隔离数据库中的一份订阅、一个来源和一个合成节点，演示保留既有示例数据，因此比较布局与操作层级，不以节点数或列表条数比较业务一致性。

截图目录 /Users/revol/Documents/Codex/2026-10-29/wo，命名 subscription-pair-{list,create,detail,inputs}-{demo,live}-{desktop,mobile}.png。来源编辑截图显式展开真实版调整节点与别名区，演示无同等细节展开状态，此差异单列。首批 16 张已逐张查看。

## 逐项证据

| 审计 | 定稿任务 | 当前证据与判断 |
| --- | --- | --- |
| D02 | 名称/状态/客户端查询、分页与返回恢复 | library、subscription-list.test、subscription-list-browser；服务端授权后筛选，URL 保存条件，已具备 |
| D02 | 来源数、基础节点数、最近更新、成本记录 | card、subscription-base-summary.test；保存时产生基础数，旧值为未知，记录独立，已具备 |
| D02 | 复制、暂停/恢复、删除及影响 | actions、subscription-actions.test/browser；副本独立链接，删除撤销全链接并保留来源/名额，已具备 |
| D03 | 单页建议名称、分类搜索、预选、默认跟随与高级折叠 | editor、source-picker、create-layout/source-subscription browser，已具备 |
| D03 | 原位添加、同步失败重试、取消、稍后选择 | inline-source browser；真实创建响应丢失、无重复来源、草稿保留已有证据 |
| D03 | 订阅创建本身断网/响应丢失后恢复 | 已补独立浏览器真实提交后丢弃响应，锁定原输入、同键重试、仅一个结果和有效默认链接均通过；限当前页面，见 [创建恢复](2026-11-03-a2-create-recovery.md) |
| D03 | 一次保存、成功概览及默认链接 | overview-browser、subscriptions.test；创建成功提示、默认概览、按需领取，已具备 |
| D04 | 显式显示/复制/二维码，剪贴板拒绝恢复 | link-controls、overview-browser；不预读秘密，失败保留可手动复制地址，已具备 |
| D04 | 命名链接、逐链接状态和重置、父订阅暂停 | subscription-links.test/browser、link-capacity-browser；50 条上限竞争和旧默认令牌迁移已覆盖 |
| D04 | 概览来源、基础数、成本、处理方式、更新摘要 | 来源/成本/方式已有；本轮发现基础数遗漏并补齐，列表与概览复用 BaseNodeCount，时间来自保存事实 |
| D04 | 生成配置 Drawer、最近生成成功/失败与修复入口 | 仍缺，归 A4 更新/配置历史，不能以最近保存时间替代 |
| D05 | 全部/固定/自动规则、地区/标签/协议/名称、输出别名 | selected-source、selection-rules、node-preview 和共享 selection；模式切换与实际下载、标注并发保存/分发已覆盖 |
| D05 | 候选筛选、分页、逐节点变化、草稿离开保护 | node-inventory/node-changes、nodes/node-view browser；URL 恢复与未知状态有证据 |
| D05 | 外部加入先检查再保存，原链接保留 | source-subscription/source-capacity browser；超额保留候选供处理、服务端拒绝 51 来源，已具备 |
| D05 | 来源权限撤回、空候选、陈旧固定节点、并发保存 | subscription-download、subscriptions、base-summary 等回归；撤销后旧产物不可继续输出，失败提交回滚 |
| 跨批 | 完整客户端/协议、真实客户端连通性 | 当前仅声明已验证的 Mihomo SS/Trojan，完整组合与真实 Agent/外部环境留在 A5/A8 |
| 跨批 | 四页签、独立模板与脚本绑定、历史恢复 | 当前三页签仍有明确差异，保留 A4 完整交付范围 |

## 视觉复核与取舍

- 列表保留演示双列卡片、主要统计与操作区，真实版增加定稿要求的筛选、更新时间和更多菜单。手机筛选使首卡下移，按钮仍可读且无横向溢出。
- 创建页保持桌面主表单/侧摘要、手机纵向流。新增分类、容量口径及受支持协议说明符合真实任务，默认不展开节点细节和高级处理。
- 概览保留链接→成本→来源/处理方式顺序。真实版默认隐藏凭证、显式显示/二维码和命名管理增加高度，属于按真实业务必要的调整。
- 来源编辑保留可选来源列表、选择规则和下方节点清单。真实版的已保存/编辑分离、保存前检查和别名展开让页面更长，部分原因是截图有意展开高级内容。四页签和历史配置清单仍待 A4，未将三页签宣告已对齐。
- Logo、字号层级、侧栏宽度和 Neutral token 保持共享。未知地区、旧基础数与成本空值保持真实。概览基础数遗漏已用共享组件修复，并使用 Intl 格式化数值，生成时间继续放在 tooltip。

## 验证与下一步

最终 pnpm check、pnpm build 和 304 项完整回归通过，五项主要浏览器流程通过，日志为 /tmp/palsproxy-a2-audit-{check,build,tests,browser}.log。修复后重拍全部 16 张成对截图，另检查 subscription-overview-{zh-CN,en}.png 完整页面及最终列表手机图。首次复查发现概览继承列表双列摘要造成留白与 tooltip 换行，已将摘要组件排版独立并再次验证；最终概览为紧凑单列，列表保持双列。临时演示服务已关闭。随后订阅创建响应丢失恢复已验收，见 [创建恢复](2026-11-03-a2-create-recovery.md)。当前支持组合主流程可进入 A3，跨批差异继续保留。A4/A5/A8 依赖均保留，A2 与整体计划当前未关闭。
