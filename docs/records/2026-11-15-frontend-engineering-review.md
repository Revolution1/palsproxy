# 首轮前端工程化 Review

> 历史证据：保留当时发现、建议与确认过程。2026-11-16现行规则见[产品规则](../product-rules.md)，唯一整改顺序及M01–M33见[综合清单](../frontend-review-summary.md)；早期待确认/建议不覆盖后续决定，历史通过不等于新规则通过。

归档说明：本文件保留当时观察与证据；整改顺序、合并问题及当前规则统一见[Review综合结论](../frontend-review-summary.md)，下文历史建议不另起工作包。

后续修订：用户允许重做首版前端。此前“无需推倒重写”仅是代码基础可复用的判断，不构成产品布局/流程的保留要求；以[产品重审](../frontend-product-usability-review.md)为准，E01–E06随目标实现收敛，不先精修即将替换的旧页面。

2026-11-15，产品代码基线`9310ea6`。仅评审与文档，未修改运行代码，未提交或部署新增评审材料。标准见[工程化标准](../frontend-engineering-review-standard.md)，工作项见[逐页计划](../frontend-review-plan.md)。

## 范围与结论

抽查真实入口main/instance/auth/workspace、订阅创建/编辑/详情/配置预览、来源编辑、节点状态模型、公共Query/API/版本化表单、样式及测试入口。复用[上一轮截图](2026-11-15-frontend-review.md)的视觉和浏览器证据，不重复拍相同页面；本轮主要是源码审查，没有新增故障注入实验、请求计数或性能跑分。

**基础架构已具备，不需要换框架；主要问题是共享层边界失守与约定执行不一致。** API客户端95行、样式3176行、订阅编辑411行只是定位信息，不是质量评分。最大的pages/admin.tsx属于演示入口，不能把它当作真实后台的巨型页面问题。

值得保留：

- `lib/api.ts`统一超时、同源凭据、响应schema和错误码；`Feedback`使用翻译映射，不直接把原始API message当产品文案。
- `circle/hooks.ts`已有带actor的查询、取消信号和幂等写入；`use-versioned-form.ts`复用RHF/Zod并保护版本冲突和草稿。
- `workspace.tsx`已有业务路由懒加载；节点图表、高亮按需加载；`ResourcePage`、`QueryView`、协议字段等已有复用基础。
- `QueryView`能保留普通刷新失败时的旧内容，并对认证/权限/不存在错误隐藏内容。这种边界应被其他共享层一致采用。
- `main.tsx`区分演示与真实JS入口；这不代表其共用CSS也已经隔离。

## E01 · P1 · 全局样式覆盖组件契约（已观察＋代码确认）

证据：`apps/web/src/style.css:1696`把所有`[data-slot="label"]`设置为`display:block`；`components/ui/label.tsx`却声明flex布局。后续多个表单各自补display/margin覆盖，订阅表单末尾只补margin。三个`:root`块及重复`.panel`声明使覆盖顺序难以判断。主入口对演示和真实应用都加载同一style.css。

上一轮浏览器计算样式已确认来源Label实际为block，辅助文字10px，截图R02显示布局被撑长。这不是只凭CSS行数推测。

最小修法：先移除/限定会反转基础组件布局的全局规则，保留单一主题定义和必要基础样式；演示特有规则按入口或作用域隔离，真实业务样式随整改收敛。不要一次把3176行全部改写成另一套框架。

关闭：来源选择、普通字段、复选行的计算样式与双语桌面/手机截图一致；相关页面无新增局部覆盖补丁。关联D01/D03/D05/D39、R02/R07。

## E02 · P1 · 认证后台查询失败会卸载工作区（代码确认，动态影响待复验）

证据：`features/auth/hooks.ts`会话每60秒刷新；`features/auth/screen.tsx`在methods或session的`isError`为真时直接返回错误页，判断位于`Workspace`之前，未区分已有有效会话数据下的暂时网络失败与真实认证失效。`use-versioned-form.ts`的草稿在组件状态中。

从分支可确认：错误状态渲染时Workspace会被移除；结合内存草稿可推导编辑丢失风险。本轮没有在浏览器注入60秒刷新失败，不能报告为已复现丢稿事故。它与`QueryView`保留旧数据的规则不一致。

最小修法：认证查询对“无有效会话/真实失效”与“已有会话的暂时刷新失败”分别处理，后者保留工作区并提示恢复；服务端授权继续执行，不能用旧缓存绕过真实失效。

关闭：编辑草稿时让会话刷新暂时失败，恢复后草稿仍在；真实退出/失效及时撤去受保护内容；提交不绕过服务端授权。关联D27/D39。

## E03 · P2 · 普通变更触发过宽缓存失效（代码确认，成本未测）

证据：`features/circle/hooks.ts`的`useCircleCommand.onSuccess`无条件invalidate `[circle]`、`[auth]`和`[instance-status]`。59个TSX文件引用该公共command；这不是59个请求的计数。来源改名、订阅保存也走此路径。

后果：活跃的无关查询可能一起重取，放大E02触发机会，也使Free请求预算和页面刷新行为难以按业务解释。不能从源码直接报额外请求数、CPU或账单。

最小修法：让现有command接受简单的失效范围，相关feature定义资源/列表及必要关联更新；身份/权限操作保留相应失效，普通内容修改不刷新登录方法和实例配置。不新增缓存管理框架，也不全局提高staleTime掩盖问题。

关闭：对普通改名/保存记录实际请求，相关详情和列表更新，无关认证/实例请求不被触发；分享撤销等跨资源影响仍刷新。关联D03/D09/D11/D39。

## E04 · P2 · 业务请求和页面表单仍耦合（代码确认）

证据：`features/subscription-library/editor.tsx`同时负责表单、API路径/HTTP方法、未知结果处理、成功跳转和大块JSX；`features/source-library/editor.tsx`重复在提交回调拼端点与revision。只有通用command并不能代表业务hooks分层已落实。

最小修法：随订阅/来源改版，将实际复用的创建/更新用例及缓存范围内聚到对应feature hook；页面保留用户流程和布局。继续复用统一API及版本化表单，不为每个字段建hook，不以拆文件数量验收。

关闭：同一业务变更的端点/失效策略有明确归属，UI不散落重复提交协议；创建一次提交、未知结果重试与冲突草稿行为不退化。关联D03/D05/D09。

## E05 · P2 · 配置预览绕开公共查询约定（代码确认，未证明泄漏）

证据：`features/subscription-library/configuration-drawer.tsx:57`使用独立key `[subscription-configuration-preview,id]`，没有actor；queryFn也没有将Query的signal传给api。相比之下`history-preview.tsx`包含actor并传signal。

已有缓解必须保留：预览只在抽屉开启时挂载，gcTime为0；完整配置保存在局部state。故不能仅凭key缺actor宣称跨账号泄漏。可以确认取消和身份命名空间约定不一致，抽屉关闭时请求不因该query的signal而终止。

最小修法：沿用现有actor和signal约定，不增加新预览服务。客户端取消不等于服务端任务取消，文案和测试不能混淆。

关闭：关闭抽屉/切换身份不展示上一上下文结果，取消信号贯通；脱敏预览与显式完整配置读取边界保持。关联D06/D39。

## E06 · P2 · 浏览器验证工具尚未形成可复现的仓库依赖入口（代码确认）

证据：根`package.json`的test仅覆盖顶层*.test.ts，不包含`apps/web/test/integration/*.cjs`；代表性脚本及`apps/worker/test/fixtures/spa-browser.ts`从环境变量或`playwright`解析工具。根/web依赖与锁文件没有Playwright条目。上一轮实际使用`/private/tmp/palsproxy-budget-browser-tools/node_modules/playwright`与本机Chrome。

这不表示没有浏览器测试：现有product-journey、form-conflicts、slow-network及相关运行手册均有价值。欠缺是新机器不能仅凭仓库锁文件重建同一工具环境，普通pnpm test成功也不能代表浏览器通过。

最小修法：整理一个明确的代表性浏览器验收入口，声明并锁定所需工具及浏览器来源，复用现有正式授权夹具和清理逻辑。选版本时再查官方稳定版；本轮不安装或升级依赖，不把所有场景塞进默认单测。

关闭：按文档在干净环境启动一个核心流程，记录工具/浏览器版本、命令、结果和清理；一次代表性验证足够，不为工程化review重跑全部业务。

## 未验范围

没有全仓组件审计、依赖最新版本核验、构建体积/网络瀑布测量或全浏览器可访问性测试。未发现证据不等于这些项全部通过。没有为了凑问题把现有Query、RHF、路由懒加载或演示代码整体列为重写目标。

执行顺序：共享样式E01与编辑保护E02优先；订阅/来源批次一并处理E03/E04，配置预览涉及E05；E06只补复现入口。合并到已有四批前端计划，不另开后端发布矩阵。
