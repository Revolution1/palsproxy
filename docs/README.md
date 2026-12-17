# 文档入口

| 我想做什么 | 从这里开始 |
| --- | --- |
| 加入朋友的站点，导入客户端 | [首次使用](../README.md#已经收到朋友的邀请) · [订阅与下载](subscriptions.md) · [输出格式](subscriptions.md#选择输出格式) · [客户端兼容性](client-compatibility.md) |
| 分享节点或管理成员 | [来源库](source-library.md#从用户角度操作) · [粘贴更新](source-library.md#重新粘贴更新节点) · [批量改名](source-library.md#批量重命名节点) · [朋友圈与权限](circle-access.md) |
| 接入服务器、排查故障 | [安装节点 Agent](self-hosting.md#linux-agent-安装包) · [自动更新与回退](self-hosting.md#agent-自动更新与回退) · [Agent 日志](agent-usage.md#查看-agent-日志) · [监控与用量](agent-usage.md) |
| 搭建或升级站点 | [准备 Supabase](supabase-self-hosting.md) · [版本与发布渠道](versioning.md) · [选择发布方式](self-hosting.md) · [部署 Skill](../skills/palsproxy-deploy/SKILL.md) |
| 导入 Clash 配置、复用分组与规则 | [跨订阅复制与另存](subscriptions.md#复用和另存) · [DNS 设置](subscriptions.md#dns-设置) · [模板库](subscriptions.md#模板库) · [升级模板](subscriptions.md#升级模板) · [设计决定](decisions/0018-template-library.md) |
| 编写分流方案、交给 Agent 修改 | [批量编辑规则 YAML](subscriptions.md#批量编辑分流规则) · [方案 ID、说明与参数](subscriptions.md#给方案和参数写说明) · [脚本示例和工作流](../skills/palsproxy/references/recipes.md) |
| 通过 API 管理订阅 | [配置凭据与发现接口](agent-api-design.md#当前实现与调用入口) · [业务 Skill](../skills/palsproxy/SKILL.md) |
| 开发或排障 | [本地开发](development.md) · [模块地图](module-map.md) · [操作手册](playbooks/README.md) · [当前状态](status.md) |

## 设计与历史记录

[即时日志与逐台升级验证](records/2026-12-17-agent-notifications-rollout.md) · [通知与升级许可设计](decisions/0018-agent-notifications-rollout.md)

[订阅编辑器、模板复用与推荐 DNS 验证](records/2026-12-17-subscription-draft.md) · [模板库的 Clash 导入、版本升级和多客户端预览验证](records/2026-12-16-template-library.md)

[Agent 本地详细日志、查询授权与断线恢复验证](records/2026-12-17-agent-diagnostics.md)

[单进程 Agent、安装迁移与 systemd 回退验证](records/2026-12-16-agent-single-process.md) · [Agent 通过心跳发现更新、断线检查与回退验证](records/2026-12-16-release-versions.md#随心跳检查更新)

[分流方案库、订阅详情与智能分流布局，234 节点桌面和手机对照](records/2026-12-16-layout.md)

[UIArc 全站迁移和弹窗、抽屉对照截图](records/2026-12-16-uiarc.md) · [前端组件分层与选用](engineering.md#2-前端分层)

[导出节点名和可选短 ID](subscriptions.md#导出节点名) · [双语截图与 Surge 离线校验](records/2026-12-16-node-names.md)

[订阅内编排与分流方案复用（设计与首版范围）](subscription-routing-design.md) · 内置预设、同页编辑、按组或规则复用、另存个人方案及验收场景

[订阅编辑器设计与本地试用](subscription-draft-design.md) · 从出口选线路、查看匹配原因、统一草稿与 YAML 往返，见[验证记录](records/2026-12-17-subscription-draft.md)

[来源库、分享与加入订阅截图对照](records/2026-12-16-source-library.md)

[API 与自动化接入、密钥和桌面截图](records/2026-12-15-automation.md)

[桌面订阅列表与子页面导航截图对照](records/2026-12-15-subscription-navigation.md)

[个人空间和管理后台的页签、筛选与帮助截图对照](records/2026-12-15-workspace-filters.md)

以下按项目演进保留。部署以本页上方的自托管指南为准，接口以目标实例的 OpenAPI 为准。

当前整改以[综合进度](frontend-review-summary.md#实施进度)为准。2026-11-27 起优先设计和验收桌面网页，1440 × 1000 为主视口，手机保留基础可用性检查。下列日期条目及逐页原始结论保留历史职责，不能覆盖当前状态。

2026-11-16定稿入口：[产品规则](product-rules.md)按业务模块统一M01–M33；[Review综合清单](frontend-review-summary.md)统一问题证据、决策映射和I1–I4实施/验收顺序。原始评审保留历史证据职责，不另排整改。各批已实施、已验证和待办范围见[当前状态](status.md)。

2026-11-15文档定稿与合并：以[产品规则](product-rules.md)为业务基准，[Review综合结论](frontend-review-summary.md)为问题入口，[统一标准](frontend-review-standard.md)与[深度清单](frontend-review-plan.md)用于逐条评审。清单补齐成员公告/邀请，共41个能力单元；已完成清单范围深度review并追加[三轮业务模型复审](records/2026-11-15-business-model-review.md)，未改产品代码，发现问题仍开放。

当前前端首要入口：[产品易用性重审](frontend-product-usability-review.md)。先从使用线路与贡献线路定义U1–U7闭环，可推翻旧页面和导航；截图与工程化评审作为证据，不限定重做规模。

前端工程化复审：[标准](frontend-engineering-review-standard.md)、[源码抽查与六项问题](records/2026-11-15-frontend-engineering-review.md)。与任务改版合批，复用适用技术基础，允许重写页面与流程。

当前前端工作以[Review标准](frontend-review-standard.md)和[逐页复审清单](frontend-review-plan.md)为准；首轮实际截图与问题见[截图评审](records/2026-11-15-frontend-review.md)。后端基线已本地提交为`9310ea6`，未推送。本轮仅评审，尚未修改UI。

后端开发顺序统一以[后端发布计划](backend-release-plan.md)的当前结果与剩余边界为准：节点撤权/回收、公网Trojan443及候选材料已完成，独立Free实测缺口保留。下列日期条目是历史记录，不追加独立工作包或重复验收。预算进一步重构已后置。候选安装与验收边界见[候选交付说明](backend-release-candidate.md)。

2026-11-13 B1代码与本地集成已收敛：来源原生fetch、Agent上报健康、原生ACME，Worker数据库仅D1/Supabase RPC。旧中央探测和外置服务运行入口已退出。集中回归的7项旧夹具/断言失败已定向修复，类型、构建、打包及受影响双语页面通过；未部署，云端/Free声明仍待验证。下一步B2/B3补Supabase业务。见[本批证据](records/2026-11-13-native-default-paths.md)与[发布计划](backend-release-plan.md)。

2026-11-13最新：用户已采纳进一步简化，按[后端发布计划](backend-release-plan.md)执行。先收敛默认路径，再适配Supabase来源/订阅与Agent/计量，闭合脚本部署，简化预算保护并集中验收。产品只保留D1/Supabase RPC；旧外置服务和其他连接路径待代码清理。本轮仅更新文档，未部署或改动运行逻辑。

2026-11-13后端发布重新规划：以[后端首版发布计划](backend-release-plan.md)的六个工作包为当前执行口径，首版按D1与Supabase同版考虑；旧88.5%不代表新增双数据库目标的完成度。本计划供用户确认，未开始新部署。

2026-11-13 双数据库目标已落实[ADR0016](decisions/0016-dual-database-backends.md)：D1默认完整；原生PG及无需Hyperdrive的Supabase HTTPS/RPC已接身份、安全、邀请、后台成员/资料、站点设置、API Key、活动/审计与公告。公开成员目录、分组变更、Agent和其余PG业务仍待迁移，Free预算未签收。配置见[数据库部署](database-deployment.md)，证据见[本批记录](records/2026-11-13-dual-database.md)。
当前开发顺序和复杂度取舍见[收敛计划](records/2026-11-13-scope-simplification.md)。URL抓取改为Workers原生fetch；[容器方案已撤回](decisions/0017-cloudflare-native-source-fetching.md)，不再安排复验。
跨模块目标、部署硬边界、Free预算与完成标准统一见[项目目标与约束](project-constraints.md)。先检查本批是否缩小目标差距；历史记录不能作为偏离目标的授权。

站点统一托管节点域名：见[决策与实施边界](decisions/0010-site-managed-node-dns.md)和[本批开发记录](records/2026-11-10-site-managed-dns.md)。

Cloudflare 原生签发迁移：见[原生 ACME 决策](decisions/0011-cloudflare-native-acme.md)与[实现验证记录](records/2026-11-11-native-acme-foundation.md)；外置 Go 验收不能代替原生实现。

签发细分步骤与CPU实测：见[原生证书准入记录](records/2026-11-11-native-acme-admission-steps.md)。

后台SQLite DO的Free边界与恢复：见[ADR0012](decisions/0012-sqlite-durable-background.md)。

按存储水位自动保留历史：见[ADR0014](decisions/0014-storage-watermark-retention.md)与[实现验收](records/2026-11-12-storage-retention.md)。

首版统一观测/批次累计派生与每日预算：见[ADR0013](decisions/0013-append-only-heartbeats.md)。

每Agent请求/写行预算、KV/DO取舍与首轮削减：见[写入增量记录](records/2026-11-12-agent-write-budget.md)。

后台任务频率与SQL预算：见[分时调度记录](records/2026-11-11-background-scheduling.md)。

先读 [项目状态](status.md)，再按任务选择最少必要文档。设计文件描述目标，代码和验证记录描述实际状态。

测试、部署、线上调试及日常维护先读 **[Playbook 索引](playbooks/README.md)**，按任务选择流程；其中包含历史故障经验入口、验收标准和记录维护规则。

| 任务                                     | 权威入口                                                                                                                                                                   |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A8 跨角色任务、慢网/键盘条件与截图复核 | [任务矩阵](records/2026-11-07-a8-task-matrix.md) |
| 第三方依赖、原文告知与发布缺口 | [依赖告知](dependency-notices.md) |
| 定稿与真实页面逐页差异 | [逐页审计与修复清单](records/2026-11-02-page-by-page-design-audit.md) |
| 设计与实现对齐的执行总览、逐页核对、批次与验收 | [设计与实现对齐计划](design-implementation-alignment-plan.md) |
| 访问策略部署误配置恢复 | [访问恢复手册](access-recovery.md) |
| A5 控制面挑战编排与 TXT 清理互斥 | [控制面记录](records/2026-11-05-a5-challenge-control.md) |
| A5 挑战单次提交与持久回执 | [挑战记录](records/2026-11-05-a5-challenge-execution.md) |
| A5 公共 TXT 可见性与 DoH 报文 | [观测记录](records/2026-11-05-a5-txt-visibility.md) |
| A5 TXT 持久创建/恢复/清理 | [编排记录](records/2026-11-05-a5-txt-operations.md) |
| A5 证书 TXT 提供商读取/创建/清理 | [TXT 记录](records/2026-11-05-a5-certificate-txt-adapter.md) |
| A5 DNS 初始快照持久化与授权复核 | [准备记录](records/2026-11-05-a5-dns-preparation.md) |
| A5 原订单 DNS 验证信息与账户绑定 | [读取记录](records/2026-11-05-a5-order-dns-observation.md) |
| A5 订单 API、授权与原回执恢复 | [订单 API 记录](records/2026-11-05-a5-certificate-order-api.md) |
| A5 执行器身份绑定与内部派发 | [派发记录](records/2026-11-05-a5-issuer-dispatch.md) |
| A5 独立执行器、持久提交与回执恢复 | [执行记录](records/2026-11-05-a5-issuer-execution.md) |
| A5 签发账户 CLI 与真实进程验证 | [命令记录](records/2026-11-05-a5-issuer-account-cli.md) |
| A5 签发账户、同密钥恢复与订单绑定 | [账户记录](records/2026-11-05-a5-issuer-account.md) |
| A5 订单持久状态、单次领取与回执 | [持久状态记录](records/2026-11-05-a5-certificate-order-ledger.md) |
| A5 ACME DNS 验证快照与单次提交 | [DNS 验证记录](records/2026-11-05-a5-acme-dns.md) |
| A5 ACME 订单单次创建与恢复读取 | [订单记录](records/2026-11-05-a5-acme-orders.md) |
| A5 Agent 自动准备与真实 CLI 联调 | [自动准备记录](records/2026-11-05-a5-certificate-agent-poll.md) |
| A5 证书准备 API 与 Agent 客户端 | [接口记录](records/2026-11-05-a5-certificate-task-api.md) |
| A5 证书准备任务与持久授权检查 | [任务记录](records/2026-11-05-a5-certificate-tasks.md) |
| A5 控制面 CSR 校验与 Workers 兼容 | [CSR 校验记录](records/2026-11-05-a5-csr-admission.md) |
| A5 签发结果本地校验与保存 | [签发结果记录](records/2026-11-05-a5-issued-certificate.md) |
| A5 本地密钥与持久 CSR 基础 | [CSR 记录](records/2026-11-05-a5-local-csr.md) |
| A5 连接页任务层级与空状态 | [布局记录](records/2026-11-05-a5-connection-layout.md) |
| A5 外部证书更新失败与恢复 | [证书记录](records/2026-11-05-a5-certificate-retention.md) |
| A5 节点配置变化后的只读 DNS 恢复 | [恢复记录](records/2026-11-05-a5-dns-version-recovery.md) |
| A5 活动绑定更新、删除和继续确认页面 | [页面记录](records/2026-11-05-a5-dns-mutation-ui.md) |
| A5 更新/删除公开预览和确认 API | [API 记录](records/2026-11-05-a5-dns-mutation-api.md) |
| A5 变更状态、恢复与已使用预览 | [状态与恢复记录](records/2026-11-05-a5-dns-mutation-status.md) |
| A5 变更执行与绑定历史原子收尾 | [执行记录](records/2026-11-05-a5-dns-mutation-executor.md) |
| A5 绑定变更持久操作与占用 | [持久操作记录](records/2026-11-05-a5-dns-mutation-operations.md) |
| A5 绑定变更持久预览 | [变更预览记录](records/2026-11-05-a5-dns-mutation-previews.md) |
| A5 DNS 更新/删除结果核对基础 | [核对记录](records/2026-11-05-a5-dns-mutation-recovery.md) |
| A5 活动节点独立 DNS 解绑 | [独立解绑记录](records/2026-11-05-a5-dns-binding-detach.md) |
| A5 归档解绑与绑定快照 | [绑定历史记录](records/2026-11-05-a5-dns-binding-history.md) |
| A5 节点归档的 DNS 影响 | [归档影响记录](records/2026-11-05-a5-node-archive-dns-impact.md) |
| A5 更换 DNS 授权后的恢复 | [恢复授权记录](records/2026-11-05-a5-dns-recovery-access.md) |
| A5 DNS 确认、取消与恢复页面 | [确认页面记录](records/2026-11-05-a5-dns-operation-ui.md) |
| A5 DNS 确认、状态和恢复 API | [确认 API 记录](records/2026-11-05-a5-dns-operation-api.md) |
| A5 DNS 持久操作、占用与绑定归属 | [持久操作记录](records/2026-11-05-a5-dns-operation-persistence.md) |
| A5 DNS 新增记录标记与未知结果恢复 | [恢复记录](records/2026-11-05-a5-dns-creation-recovery.md) |
| A5 节点 DNS 预览页面与截图 | [预览页面记录](records/2026-11-05-a5-node-dns-preview-ui.md) |
| A5 节点 DNS 初次托管预览 API | [节点预览记录](records/2026-11-05-a5-node-dns-preview-api.md) |
| A5 DNS 区域和祖先委派检查 | [区域检查记录](records/2026-11-05-a5-dns-authority-snapshot.md) |
| A5 节点内联 DNS 授权页面与截图 | [授权页面记录](records/2026-11-05-a5-dns-credentials-ui.md) |
| A5 DNS 授权加密、版本、撤销与正式 API | [DNS 授权记录](records/2026-11-05-a5-dns-connections.md) |
| A5 官方 Cloudflare DNS 适配与 Workers 验证 | [适配器记录](records/2026-11-05-a5-cloudflare-dns-adapter.md) |
| A5 DNS 托管变更规划与外部冲突 | [变更预览记录](records/2026-11-05-a5-dns-change-planning.md) |
| A5 预期地址、错误 AAAA 与版本绑定 | [预期地址记录](records/2026-11-05-a5-dns-expectations.md) |
| A5 DNS 检查保存、版本失效和健康联动 | [DNS 观测记录](records/2026-11-05-a5-dns-observations.md) |
| A5 节点分层健康证据与恢复入口 | [健康证据记录](records/2026-11-05-a5-node-health-evidence.md) |
| A5 全部授权服务器、在线去重和本月用量总览 | [总览记录](records/2026-11-05-a5-fleet-summary.md) |
| A5 列表监控、服务器选择及深链接 | [列表监控记录](records/2026-11-05-a5-list-monitor.md) |
| A5 服务器搜索与状态筛选 | [筛选记录](records/2026-11-05-a5-machine-filters.md) |
| A5 服务器列表的节点数量与配置观察 | [列表记录](records/2026-11-05-a5-machine-inventory.md) |
| A5 今日／本月收到的用量 | [用量摘要记录](records/2026-11-05-a5-received-usage.md) |
| A5 概览问题摘要与节点状态 | [问题摘要记录](records/2026-11-05-a5-attention-summary.md) |
| A5 离线、重启与真实用量重放 | [故障验证记录](records/2026-11-05-a5-offline-restart.md) |
| A5 归档节点清单与历史详情 | [归档历史记录](records/2026-11-05-a5-node-archive-read.md) |
| A5 节点暂停、恢复与真实 Agent 确认 | [暂停记录](records/2026-11-05-a5-node-pause.md) |
| A5 独立节点详情与节点级用量/在线观察 | [节点详情记录](records/2026-11-05-a5-node-detail.md) |
| A5 服务器详情、五页签与监控布局 | [详情记录](records/2026-11-05-a5-machine-detail.md) |
| A5 服务器创建、配对与托管启动指引 | [接入记录](records/2026-11-05-a5-machine-setup.md) |
| A4 主动检查、幂等回执与概览状态 | [主动检查记录](records/2026-11-05-a4-generation-request.md) |
| A4 自动生成任务、独立结果与页面对照 | [自动生成记录](records/2026-11-05-a4-automatic-generation.md) |
| A4 保存后的输出节点变化、迁移与页面对照 | [输出历史记录](records/2026-11-05-a4-output-history.md) |
| A2 节点输出别名与页面对照 | [输出别名记录](records/2026-11-03-a2-output-aliases.md) |
| A2 节点清单、配置摘要与放弃修改 | [节点预览记录](records/2026-11-03-a2-node-inventory.md) |
| A2 保存前逐节点新增、移除与改名 | [节点变化记录](records/2026-11-03-a2-node-changes.md) |
| A2 名称与协议自动选择、共享生成逻辑 | [自动规则记录](records/2026-11-03-a2-selection-rules.md) |
| D26 同步任务结果、历史回填与追踪 | [同步活动记录](records/2026-11-04-a3-sync-activity.md) |
| D26 请求失败编号 | [请求关联记录](records/2026-11-04-a3-error-references.md) |
| D26 活动对象名称与授权入口 | [活动对象记录](records/2026-11-04-a3-activity-targets.md) |
| D26 活动筛选、分页与页面对照 | [活动筛选记录](records/2026-11-04-a3-activity-filters.md) |
| D25 退出其他会话、账户布局与重试 | [会话撤销记录](records/2026-11-04-a3-session-revocation.md) |
| D25 本人登录会话读取与迁移 | [会话列表记录](records/2026-11-04-a3-session-list.md) |
| D16 我的分享逐项复核与下一步 | [D16 复核](records/2026-11-04-a3-my-shares-review.md) |
| 自建来源与服务器同一份成本记录 | [共享记录修正](records/2026-11-04-managed-source-record.md) |
| A3 我的分享分页、刷新与记录偏差 | [分页复核](records/2026-11-04-a3-share-pagination-review.md) |
| A3 分享成员资料与逐人停止 | [成员操作记录](records/2026-11-04-a3-share-member-actions.md) |
| A3 我的分享批量统计与卡片内成员明细 | [统计与明细记录](records/2026-11-04-a3-my-shares-summary.md) |
| A3 我的分享成本、设置与整源停止 | [分享操作记录](records/2026-11-04-a3-my-shares-actions.md) |
| A3 分组逐项复核、管理菜单与 URL 分页 | [分组复核](records/2026-11-04-a3-group-review.md) |
| A3 分组删除、影响确认与旧链接撤权 | [删除记录](records/2026-11-04-a3-group-delete.md) |
| A3 分组创建弹窗、草稿与响应丢失恢复 | [创建记录](records/2026-11-03-a3-group-create-dialog.md) |
| A3 分组影响完整分页、跨页一致性和恢复 | [完整分页记录](records/2026-11-03-a3-group-impact-pagination.md) |
| A3 分组变更的分享影响与过期确认 | [影响记录](records/2026-11-03-a3-group-change-impact.md) |
| A3 分组名称/名单一次保存与演示对照 | [原子编辑记录](records/2026-11-03-a3-group-atomic-edit.md) |
| A3 分组编辑关闭与名称/成员草稿保护 | [分组草稿记录](records/2026-11-03-a3-group-editor-drafts.md) |
| A3 分组摘要、完整名单与归档组读取 | [分组名单记录](records/2026-11-03-a3-group-roster.md) |
| 服务器详情与运行监控 | [本地桌面截图与监控范围](records/2026-12-16-server-monitoring.md) |
| 入口健康状态与许可核对 | [桌面截图、证书恢复和两版原生包告知](records/2026-12-16-node-health-and-notices.md) |
| 服务器列表与跨页状态提示 | [桌面密度、告警详情与状态颜色截图](records/2026-12-16-server-inventory.md) |
| 我的活动与操作审计 | [紧凑表格、筛选与订阅跳转截图](records/2026-12-16-activity.md) |
| 账号设置与 GitHub 头像 | [桌面与移动端复核](records/2026-12-16-account-settings.md) · [头像说明](circle-access.md#成员头像) |
| A3 头像上传历史记录（已移除） | [头像记录](records/2026-11-03-a3-member-avatar.md) |
| A3 可见分享数、来源查询一致性与页面对照 | [分享统计记录](records/2026-11-03-a3-member-share-count.md) |
| A3 成员分组标签、Key 边界与长名称 | [分组标签记录](records/2026-11-03-a3-member-groups.md) |
| A3 成员资料抽屉、分享入口及成对截图 | [成员抽屉记录](records/2026-11-03-a3-member-drawer.md) |
| A3 公开简介编辑、读取与旧数据兼容 | [公开简介记录](records/2026-11-03-a3-member-bio.md) |
| A3 分组后续页、深链接与错误恢复 | [目录恢复记录](records/2026-11-03-a3-directory-recovery.md) |
| A3 成员筛选页面与桌面手机对照 | [目录页面记录](records/2026-11-03-a3-directory-ui.md) |
| A3 成员目录服务端搜索与分组筛选 | [目录筛选记录](records/2026-11-03-a3-directory-filters.md) |
| A2 订阅创建响应丢失与原请求恢复 | [创建恢复记录](records/2026-11-03-a2-create-recovery.md) |
| A2 D02–D05 逐项复核与最新成对截图 | [订阅逐页复核](records/2026-11-03-a2-page-review.md) |
| A2 节点选择模式切换与标注并发保存 | [规则切换记录](records/2026-11-03-a2-rule-switching.md) |
| A2 来源选择上限与外部加入检查 | [来源容量记录](records/2026-11-03-a2-source-capacity.md) |
| A2 原位添加的响应丢失、稍后选择与固定反馈 | [添加恢复记录](records/2026-11-03-a2-inline-recovery.md) |
| A2 命名链接上限、并发竞争与草稿恢复 | [链接上限记录](records/2026-11-03-a2-link-capacity.md) |
| A2 清单筛选恢复、返回导航与草稿保护 | [视图恢复记录](records/2026-11-03-a2-node-view-state.md) |
| A2 来源节点标注、地区/标签规则与筛选 | [节点元数据记录](records/2026-11-03-a2-node-metadata.md) |
| A0 路由、草稿保护和记录操作的当前进展 | [A0 实施与验收](records/2026-11-02-alignment-a0.md) |
| A1 来源库分类、搜索和批量用于订阅 | [A1 来源库实施记录](records/2026-11-02-alignment-a1-library.md) |
| A1 来源保存后同步与失败重试 | [A1 同步记录](records/2026-11-02-alignment-a1-sync.md) |
| A1 来源生命周期与依赖影响 | [A1 生命周期记录](records/2026-11-02-alignment-a1-lifecycle.md) |
| A1 逐节点维护、来源详情分区与更新记录 | [A1 节点与详情记录](records/2026-11-02-alignment-a1-nodes.md) |
| A1 分享/限制统一保存、受众预览与逐人停止 | [A1 分享与限制记录](records/2026-11-03-alignment-a1-sharing.md) |
| A1 来源使用的授权途径、全量统计与窗口名额 | [A1 使用情况记录](records/2026-11-03-alignment-a1-usage.md) |
| A1 添加时策略、类型草稿、响应丢失及更换上游恢复 | [A1 添加与表单记录](records/2026-11-03-alignment-a1-create.md) |
| A1 指定导入格式、独立设置与旧同步失效 | [A1 导入格式记录](records/2026-11-03-alignment-a1-import-format.md) |
| A1 只写上游头、跨源隔离与账户名额关联 | [A1 上游请求头记录](records/2026-11-03-alignment-a1-upstream-headers.md) |
| 周期刷新的持续授权、状态转换与调度验收 | [周期刷新决策](decisions/0008-source-refresh-delegation.md) |
| 产品怎么用、资源与操作定义、主导航       | [信息架构](information-architecture.md)                                                                                                                                    |
| Cloudflare 部署配置与运行验收 | [部署准备](deployment.md) |
| 本地 D1 备份与恢复 | [本地备份恢复](local-backup.md) |
| 产品范围                                 | [产品约定](product.md)                                                                                                                                                     |
| GitHub 登录、邮箱密码开关与自动化测试    | [实际认证配置](authentication.md)、[登录方式决策](decisions/0004-login-methods.md)                                                                                         |
| 本地 owner / 普通成员账号密码            | [测试账号约定](test-accounts.md)                                                                                                                                           |
| 真实成员、分组、管理与 API Key           | [圈子与权限](circle-access.md)                                                                                                                                             |
| 真实手动/URL 来源、分享与节点摘要 | [来源库](source-library.md) |
| 真实个人订阅管理 API 与权限 | [订阅管理](subscriptions.md) |
| 来源分发名额、重复关联与实际 API | [分发名额实现](source-distribution.md) |
| 中英文、文案与本地化                     | [多语言基础](internationalization.md)                                                                                                                                      |
| 领域对象、授权、状态与流程               | [业务设计](business-design.md)                                                                                                                                             |
| 自建节点健康、用量、在线成员、域名与证书 | [自建节点设计](self-hosted-nodes.md)                                                                                                                                       |
| 页面、慢网与异步交互                     | [页面规划](pages-and-flows.md)                                                                                                                                             |
| 页面字段、按钮和逐步操作                 | [页面操作规格](page-specifications.md)                                                                                                                                     |
| API Key、版本化 API、agent 工作流        | [API 契约设计](agent-api-design.md)                                                                                                                                        |
| 朋友圈分组、订阅节点、谁在使用我的分享   | [分组、节点与分享使用记录](groups-nodes-sharing-usage.md)                                                                                                                  |
| 第三方来源分享范围、设备限制与名额       | [第三方来源共享与名额](source-sharing-capacity.md)                                                                                                                         |
| 表结构、索引与权限矩阵                   | [数据与授权](data-and-access.md)                                                                                                                                           |
| 模板、脚本 SDK 与输入输出                | [订阅引擎](subscription-engine.md)                                                                                                                                         |
| 队列、并发、发布与撤销                   | [构建发布](build-and-release.md)                                                                                                                                           |
| 技术边界与数据路径                       | [架构](architecture.md)                                                                                                                                                    |
| 初版本地验收证据与边界 | [本地验收核对](records/2026-11-02-local-acceptance.md) |
| 实施次序和阶段验收                       | [实施计划](implementation-plan.md)                                                                                                                                         |
| 组件复用、前后端分层与质量约束           | [工程规范](engineering.md)                                                                                                                                                 |
| 第一版复审与当前切片验证                 | [用户设计复审](records/2026-10-30-user-design-review.md)、[实例基础验证](records/2026-10-30-instance-foundation.md)                                                        |
| 启动真实本地实例                         | [迁移与初始化](local-instance.md)                                                                                                                                          |
| 如何开始一个变更                         | [开发流程](development.md)                                                                                                                                                 |
| 源码位置与职责                           | [模块地图](module-map.md)                                                                                                                                                  |
| 参考源码                                 | [参考代码指引](references.md)                                                                                                                                              |
| 已确认架构取舍                           | [基础决策](decisions/0001-foundation.md)、[组件优先决策](decisions/0002-component-first-engineering.md)、[用户流程简化决策](decisions/0003-user-centered-subscriptions.md) |

保持单一事实来源：产品约定写需求，业务设计写规则，页面文档写交互，API 文档写机器契约，status 只写已实现状态和下一步；其他位置链接而不重复详细定义。

节点源手动录入、共享编辑及分发 IP 窗口：[调研与补充设计](source-distribution-policy.md)。
