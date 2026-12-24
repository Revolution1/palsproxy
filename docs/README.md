# 文档入口

[贡献指南](../CONTRIBUTING.md) · [安全反馈](../SECURITY.md)

| 我想做什么 | 从这里开始 |
| --- | --- |
| 加入朋友的站点，导入客户端 | [首次使用](../README.md#已经收到朋友的邀请) · [订阅与下载](subscriptions.md) · [输出格式](subscriptions.md#选择输出格式) · [客户端兼容性](client-compatibility.md) |
| 分享节点或管理成员 | [来源库](source-library.md#从用户角度操作) · [粘贴更新](source-library.md#重新粘贴更新节点) · [批量改名](source-library.md#批量重命名节点) · [朋友圈与权限](circle-access.md) |
| 接入服务器、跟踪升级 | [安装节点 Agent](self-hosting.md#linux-agent-安装包) · [自动更新与回退](self-hosting.md#agent-自动更新与回退) · [灰度进度与暂停原因](versioning.md#查看逐台升级进度) |
| 排查断连、查看日志 | [最近运行摘要](agent-usage.md#查看-agent-日志) · [查询本地详细日志](agent-usage.md#查询本地详细日志) · [监控与用量](agent-usage.md) |
| 向上游贡献或发布版本 | [同步与提 PR](development.md#同步与提-pr) · [发布版本](versioning.md#准备一次发布) · [独立发布 Agent](versioning.md#独立发布-agent) · [更新部署清单](versioning.md#更新部署清单) · [官方预编译安装包](versioning.md#官方预编译安装包) · [无仓库部署计划](release-and-upgrade.md#无仓库部署的边界) · [生产上线](playbooks/deployment.md#上游生产分支) · [发布验收](playbooks/release-verification.md) |
| 首次自托管或请 AI 代装 | [选择安装方式](self-hosting.md#选择安装方式) · [从零部署](supabase-self-hosting.md) · [一句话安装](../README.md#让-ai-助手帮你部署) · [部署 Skill](../skills/palsproxy-deploy/SKILL.md) |
| 检查或升级已有站点 | [查看升级状态](self-hosting.md#查看升级状态) · [版本与渠道](versioning.md#选择渠道) · [跟随稳定部署](self-hosting.md#跟随稳定部署) · [备份与恢复](playbooks/backup-and-recovery.md) |
| 了解安装实验（待云端验收） | [无仓库安装器](self-hosting.md#无仓库安装器) · [本机网页授权](self-hosting.md#本机网页授权) · [浏览器新装与接管](self-hosting.md#浏览器新装与接管) |
| 了解升级实验（待云端验收） | [独立升级 Worker](self-hosting.md#独立升级-worker) · [专用 Git 构建](self-hosting.md#配置独立构建) · [自动补丁](self-hosting.md#自动补丁) · [云端备份与迁移](self-hosting.md#云端备份与迁移) · [验收进度](release-and-upgrade.md) |
| 导入 Clash 配置、复用分组与规则 | [跨订阅复制与另存](subscriptions.md#复用和另存) · [DNS 设置](subscriptions.md#dns-设置) · [模板库](subscriptions.md#模板库) · [升级模板](subscriptions.md#升级模板) · [设计决定](decisions/0018-template-library.md) |
| 维护站点分流、让自定义订阅跟随更新 | [热更新内置规则集](subscriptions.md#热更新内置规则集) |
| 编写分流方案、交给 Agent 修改 | [批量编辑规则 YAML](subscriptions.md#仅编辑规则) · [方案 ID、说明与参数](subscriptions.md#给方案和参数写说明) · [脚本示例和工作流](../skills/palsproxy/references/recipes.md) |
| 通过 API 管理订阅 | [区分两套 Skill](agent-api-design.md#选择合适的助手) · [配置凭据与发现接口](agent-api-design.md#当前实现与调用入口) · [业务 Skill](../skills/palsproxy/SKILL.md) |
| 开发或排障 | [本地开发](development.md) · [模块地图](module-map.md) · [操作手册](playbooks/README.md) |

## 设计与开发

[即时日志与逐台升级设计](decisions/0018-agent-notifications-rollout.md)

UIArc 全站迁移和弹窗、抽屉对照截图 · [前端组件分层与选用](engineering.md#2-前端分层)

[导出节点名和可选短 ID](subscriptions.md#导出节点名) · 双语截图与 Surge 离线校验

[订阅内编排与分流方案复用（设计与首版范围）](subscription-routing-design.md) · 内置预设、同页编辑、按组或规则复用、另存个人方案及验收场景

[订阅抓取代理](source-refresh-egress-proposal.md)（管理员接入、多机备用、路径标记、管理审计与运行记录）

[订阅编辑器设计](subscription-draft-design.md) · 从出口选线路、查看匹配原因、统一草稿与 YAML 往返，见验证记录

以下按项目演进保留。部署以本页上方的自托管指南为准，接口以目标实例的 OpenAPI 为准。

当前整改以[综合进度](frontend-review-summary.md#实施进度)为准。2026-11-27 起优先设计和验收桌面网页，1440 × 1000 为主视口，手机保留基础可用性检查。下列日期条目及逐页原始结论保留历史职责，不能覆盖当前状态。

2026-11-16定稿入口：[产品规则](product-rules.md)按业务模块统一M01–M33；[Review综合清单](frontend-review-summary.md)统一问题证据、决策映射和I1–I4实施/验收顺序。原始评审保留历史证据职责，不另排整改。各批已实施、已验证和待办范围见当前状态。

2026-11-15文档定稿与合并：以[产品规则](product-rules.md)为业务基准，[Review综合结论](frontend-review-summary.md)为问题入口，[统一标准](frontend-review-standard.md)与[深度清单](frontend-review-plan.md)用于逐条评审。清单补齐成员公告/邀请，共41个能力单元；已完成清单范围深度review并追加三轮业务模型复审，未改产品代码，发现问题仍开放。

当前前端首要入口：[产品易用性重审](frontend-product-usability-review.md)。先从使用线路与贡献线路定义U1–U7闭环，可推翻旧页面和导航；截图与工程化评审作为证据，不限定重做规模。

前端工程化复审：[标准](frontend-engineering-review-standard.md)、源码抽查与六项问题。与任务改版合批，复用适用技术基础，允许重写页面与流程。

当前前端工作以[Review标准](frontend-review-standard.md)和[逐页复审清单](frontend-review-plan.md)为准；首轮实际截图与问题见截图评审。后端基线已本地提交为`9310ea6`，未推送。本轮仅评审，尚未修改UI。

后端开发顺序统一以[后端发布计划](backend-release-plan.md)的当前结果与剩余边界为准：节点撤权/回收、公网Trojan443及候选材料已完成，独立Free实测缺口保留。下列日期条目是历史记录，不追加独立工作包或重复验收。预算进一步重构已后置。候选安装与验收边界见[候选交付说明](backend-release-candidate.md)。

2026-11-13 B1代码与本地集成已收敛：来源原生fetch、Agent上报健康、原生ACME，Worker数据库仅D1/Supabase RPC。旧中央探测和外置服务运行入口已退出。集中回归的7项旧夹具/断言失败已定向修复，类型、构建、打包及受影响双语页面通过；未部署，云端/Free声明仍待验证。下一步B2/B3补Supabase业务。见本批证据与[发布计划](backend-release-plan.md)。

2026-11-13最新：用户已采纳进一步简化，按[后端发布计划](backend-release-plan.md)执行。先收敛默认路径，再适配Supabase来源/订阅与Agent/计量，闭合脚本部署，简化预算保护并集中验收。产品只保留D1/Supabase RPC；旧外置服务和其他连接路径待代码清理。本轮仅更新文档，未部署或改动运行逻辑。

2026-11-13后端发布重新规划：以[后端首版发布计划](backend-release-plan.md)的六个工作包为当前执行口径，首版按D1与Supabase同版考虑；旧88.5%不代表新增双数据库目标的完成度。本计划供用户确认，未开始新部署。

2026-11-13 双数据库目标已落实[ADR0016](decisions/0016-dual-database-backends.md)：D1默认完整；原生PG及无需Hyperdrive的Supabase HTTPS/RPC已接身份、安全、邀请、后台成员/资料、站点设置、API Key、活动/审计与公告。公开成员目录、分组变更、Agent和其余PG业务仍待迁移，Free预算未签收。配置见[数据库部署](database-deployment.md)，证据见本批记录。
当前开发顺序和复杂度取舍见收敛计划。URL抓取改为Workers原生fetch；[容器方案已撤回](decisions/0017-cloudflare-native-source-fetching.md)，不再安排复验。
跨模块目标、部署硬边界、Free预算与完成标准统一见[项目目标与约束](project-constraints.md)。先检查本批是否缩小目标差距；历史记录不能作为偏离目标的授权。

站点统一托管节点域名：见[决策与实施边界](decisions/0010-site-managed-node-dns.md)和本批开发记录。

Cloudflare 原生签发迁移：见[原生 ACME 决策](decisions/0011-cloudflare-native-acme.md)与实现验证记录；外置 Go 验收不能代替原生实现。

后台SQLite DO的Free边界与恢复：见[ADR0012](decisions/0012-sqlite-durable-background.md)。

按存储水位自动保留历史：见[ADR0014](decisions/0014-storage-watermark-retention.md)与实现验收。

首版统一观测/批次累计派生与每日预算：见[ADR0013](decisions/0013-append-only-heartbeats.md)。

先读 项目状态，再按任务选择最少必要文档。设计文件描述目标，代码和验证记录描述实际状态。

测试、部署、线上调试及日常维护先读 **[Playbook 索引](playbooks/README.md)**，按任务选择流程；其中包含历史故障经验入口、验收标准和记录维护规则。

| 任务                                     | 权威入口                                                                                                                                                                   |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 第三方依赖、原文告知与发布缺口 | [依赖告知](dependency-notices.md) |
| 设计与实现对齐的执行总览、逐页核对、批次与验收 | [设计与实现对齐计划](design-implementation-alignment-plan.md) |
| 访问策略部署误配置恢复 | [访问恢复手册](access-recovery.md) |
| 账号设置与 GitHub 头像 | 桌面与移动端复核 · [头像说明](circle-access.md#成员头像) |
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
| 实施次序和阶段验收                       | [实施计划](implementation-plan.md)                                                                                                                                         |
| 组件复用、前后端分层与质量约束           | [工程规范](engineering.md)                                                                                                                                                 |
| 启动真实本地实例                         | [迁移与初始化](local-instance.md)                                                                                                                                          |
| 如何开始一个变更                         | [开发流程](development.md)                                                                                                                                                 |
| 源码位置与职责                           | [模块地图](module-map.md)                                                                                                                                                  |
| 参考源码                                 | [参考代码指引](references.md)                                                                                                                                              |
| 已确认架构取舍                           | [基础决策](decisions/0001-foundation.md)、[组件优先决策](decisions/0002-component-first-engineering.md)、[用户流程简化决策](decisions/0003-user-centered-subscriptions.md) |

保持单一事实来源：产品约定写需求，业务设计写规则，页面文档写交互，API 文档写机器契约，status 只写已实现状态和下一步；其他位置链接而不重复详细定义。

节点源手动录入、共享编辑及分发 IP 窗口：[调研与补充设计](source-distribution-policy.md)。
