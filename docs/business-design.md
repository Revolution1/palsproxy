# 业务逻辑与流程 v0.1

> 2026-10-30 修订：用户操作以 information-architecture.md 和页面 v0.4 为准；下文草稿/构建/发布是内部领域阶段，不是普通创建必经按钮。创建订阅、保存并更新是统一业务命令；资源池为兼容保留对象，设备声明不是默认前置，Recipe 应区分模板/脚本类型。

状态：2026-10-29 设计基线，除健康接口外未实现。已确认需求来自产品讨论；本文中的默认值、接口和交互是实施提案。

## 1. 边界与身份

一个部署对应一个朋友圈，无组织切换。每位成员可贡献资源，也可仅使用私人订阅合并。
身份分为 owner、admin、member；贡献者就是资源的 owner_id，不是第四种全局角色。
管理员可以隔离违规/异常资源、管理邀请和成员，但不能在应用权限层读取其他人的私人凭证、改写私人方案或替所有者扩大共享。
部署所有者拥有基础设施访问能力，产品不承诺对其实现端到端保密。
最后一位空间所有者不可直接删除或降级。成员停用立即停止会话、API Key 和订阅入口使用，并触发其贡献资源及依赖方案的失效处理；恢复后必须重新构建，不能复活失效产物。

第一版采用 GitHub OAuth + 邀请制，保留默认关闭、由部署配置开启的邮箱密码登录，供自动化测试及显式启用的实例使用。开关服务端生效，不开放匿名注册；两种方式共用成员、会话与权限。部署首个 owner 使用一次性初始化授权，后续身份绑定不能仅凭邮箱认领。具体规则见 [登录决策](decisions/0004-login-methods.md)。

## 2. 业务对象

| 对象 | 主要字段/关系 | 规则 |
|---|---|---|
| Member | role、status | 资源和 API Key 的实际归属主体 |
| Invitation | email、expires_at、uses、role | 事务内消费；默认邀请普通成员 |
| Source | owner_id、kind、visibility、policy_revision、refresh_policy | external_subscription / managed_node / manual_nodes；默认 private |
| SourceGrant | source_id、member_id | selected-members 时使用，授权直接指向成员 |
| SourceSnapshot | source_id、revision、content_hash、fetched_at、expires_at | 不可变；私有对象存储保存密文；秘密不进入列表响应 |
| Node | source_id、stable_id、capabilities | 不能仅按展示名称去重，不同凭证或协议参数不能合并 |
| Pool | owner_id、kind、selector_revision | personal / circle；圈内池由管理员维护 |
| PoolEntry | source/node selector | 池不授予来源权限；解析成当前访问者可用的集合 |
| Recipe | owner_id、visibility | 可复用模板/脚本逻辑，不包含来源 URL 或密钥 |
| RecipeVersion | target、code/template、sdk_version、hash | 不可变；模板或脚本都绑定客户端目标 |
| Profile | owner_id、draft_revision、active_release_id、auto_rebuild | 私人订阅方案；引用 recipe version 与 source aliases |
| Build | profile_revision、snapshot_manifest、policy_manifest、status | 锁定输入；排队、执行、校验、成功或失败 |
| Release | build_id、recipe_version、published_at、invalidated_at | 指向成功构建的不可变产物，切换 active 指针发布 |
| SubscriptionEndpoint | profile_id、label、token_hash、token_ciphertext、status | 一台设备一个入口可选；不等同于节点连接凭证 |
| ApiKey | member_id、scopes、resource_constraints、expires_at、revoked_at | 权限交集，密钥仅创建/轮换时显示一次 |
| Machine / NodeInstance | owner_id、identity、desired/applied_revision | 注册凭证与日常通信凭证分离 |
| AuditEvent | actor、credential_id、action、resource、request_id | 记录行为元数据，不记录秘密正文 |

客户端格式对应契约 ClientTarget；uri 的 raw/base64 作为输出编码选项。所有输出目标继承 Xboard 兼容目标，但实际能力由 capabilities 声明，不把计划支持视为已支持。

## 3. 统一权限求值

允许操作 = 成员有效 ∩ 角色允许 ∩ 资源所有权/共享授权 ∩ 凭证 scopes ∩ 凭证资源约束。
浏览器会话和 API Key 都调用同一领域服务。会话不跳过资源授权，API Key 也不能绕过成员停用。
来源的“可使用”意味着可生成包含节点凭证的订阅，不代表可查看来源订阅 URL。source metadata、原始输入、生成配置分别授权。
私人方案输出与构建产物仅归方案所有者；不支持直接把含私人来源的发布链接转换成公共产物。
公共池页面为每位成员显示其可用资源，不暴露其无权访问的来源名称、所有者或节点数量。
分享 Recipe 仅分享代码与参数声明。分享前检查疑似硬编码 URL/凭证并要求移除；该检查不能证明代码安全，接收者先预览并绑定自己的来源。

## 4. 核心流程

### A. 添加私人订阅

创建来源（private）→ 密钥存储 → 提交刷新任务 → 抓取与解析 → 产生快照 → 展示节点数/能力/警告 → 绑定个人方案。
抓取仅允许声明的 HTTP(S) 来源；检查私网/环回/链路本地目的地、每次重定向和解析后的实际连接目标，限制体积与时间。无法保证目标验证时不开放任意抓取。
来源可达不等于节点可用；Cloudflare 出口探测不代表成员网络可用。401/403、解析失败、网络超时分开显示。
首次失败为 unavailable；已有快照后失败为 degraded，可在最大陈旧期限内继续使用。到期必须重新构建或阻断输出，不无限使用缓存。

### B. 分享与组成资源池

来源所有者选择 circle / selected-members → 预览影响 → 更新授权版本 → 通知相关方案重建。
权限收紧先提交权威授权状态，后续下载据此拒绝，再异步更新依赖产物状态和构建；扩大权限不修改其他用户的个人方案。
管理员将来源选择器加入公共池；成员按自己的授权使用。个人池只组织个人可访问资源。
删除来源为软删除，立即撤销使用；经过保留期清理密文快照，引用该来源的方案提示修复。

### C. 模板/脚本编排

普通流程：选择目标客户端和来源 → 使用内置处理 → 一次创建/保存并更新，内部完成校验、构建和启用。高级流程：API 上传模板/脚本固定版本 → 绑定来源和参数 → 仅试运行或显式应用；上传与试运行不自动启用。
模板定义参数与节点插槽，不默认执行表达式。JS 只能在隔离执行器中运行，第一版不允许任意 npm 安装；只有声明的 SDK。
脚本获得授权节点的脱敏引用和明确选择的上游规则/策略组，不获得连接凭证及来源 URL；可信输出器最后注入秘密。网络关闭；远程规则集作为声明的输入被统一抓取。
输出必须校验目标格式、节点/策略组引用、循环、名称冲突、空组、MATCH 顺序；具体规则遮蔽可告警但不能承诺完全判定。
保留 DIRECT/REJECT 语义。公司专用组缺节点时失败关闭，不自动回退日常线路。每个来源绑定声明 required（默认）或 optional；optional 缺失只有在结果仍满足策略约束时可发布。
脚本返回的内联节点必须归属已授权输入；用户自定义节点应先登记为私人来源，避免脚本绕过来源追踪。外部 proxy-provider/rule-provider 也必须声明并纳入依赖，不允许未追踪的动态入口。

### D. 发布与更新

Build 锁定草稿版本、Recipe 版本、来源快照和授权版本。成功只是可发布，不代表已发布。
Publish 在事务/原子校验中重验所有依赖权限、契约版本及快照有效期，以 If-Match 防止覆盖其他发布；发布期间撤销授权会使发布失败。
自动刷新使用“已发布的配方和绑定”，不能把未发布草稿带上线。来源内容变化自动重建，成功后可按已开启的 auto_rebuild 策略发布；修改代码仍需发布操作。
构建失败保留旧产物的前提：旧产物依赖仍授权且快照仍在可用期限内。
回滚也重验当前授权和陈旧期限，不能绕过撤销恢复历史秘密。

### E. 订阅下载

客户端使用独立订阅令牌 → 查询有效成员和 endpoint → 检查 active release 及依赖当前授权/期限 → 返回产物。
授权检查在 ETag/304 判断之前。令牌不得进入共享 CDN 缓存键或访问日志；响应 private/no-store。
权限改变后任何旧 R2 URL、预览链接均不能直通产物；私有存储只能通过授权分发层读取。
无有效版本时明确返回错误，不能返回空节点的 200 或借用其他成员的缓存。
撤销入口只阻止新下载；已下载的外部节点凭证无法由本平台收回。

### F. 自建节点

健康、用量/在线语义、域名与证书资源及生命周期的细化见 [自建节点设计](self-hosted-nodes.md)。

成员创建机器 → 一次性注册令牌 → Agent 绑定机器身份 → 创建节点实例 → 发布配置版本 → Agent 应用并回报。
desired_revision 与 applied_revision 分开显示。用户授权独立凭证，停用触发删除用户及连接关闭（按内核能力）。
用量使用持久化 batch_id，服务端唯一键与计量提交原子完成后 ACK。重试不重复计量。
第一版额度为周期汇总的软限额；跨节点严格硬限额和真正设备识别不作承诺。

## 5. 可观察状态

Source：pending / ready / degraded / unavailable / disabled / deleted；共享状态独立。
Build：queued → running → validating → succeeded / failed；取消通过 cancelling → cancelled；过时任务可以 superseded，不覆盖较新结果。
Release：active / superseded / invalidated；草稿状态独立于线上状态。
Machine：pending / online / offline / revoked；NodeInstance 另有 applying / applied / failed。
API 返回稳定 code + next_action，页面呈现具体原因而非仅“失败”。

## 6. 数据生命周期

建议初始默认：刷新 30 分钟（尊重上游更严格限制）、快照最长陈旧 24 小时，允许按来源调整；不是已确认 SLA。
构建日志/历史产物设容量与保留期；删除及加密密钥轮换必须覆盖历史快照、产物与备份。
只保存运行必要的连接统计，不收集浏览历史。审计日志记录撤销、共享、密钥和发布元数据。

## 第三方共享约束补充

[分发 IP 设计](source-distribution-policy.md) 是当前优先策略：仅检查分享授权、来源状态与显式启用的分发限制，不设置上游共享许可门槛。静态设备预算仅对显式启用该策略的来源适用，不能变成普通用户的创建前置步骤；订阅下载不等于真实在线统计。

## 成员分组与分享使用

新增圈内成员组、来源级组批准与显式成员排除；分享范围/容量优先。节点候选与实际输出、授权与分发事实分开。 详细规则见 [分组、节点与分享使用记录](groups-nodes-sharing-usage.md)，当前均为设计。

## 月度成本与流量记录

服务器、导入/手动来源、个人订阅默认链接可独立保存可选记录：monthlyCost（非负，最多两位小数）、currency（CNY/USD/HKD/EUR）、monthlyTrafficGb（非负，十进制 GB，最多两位小数）、trafficNote（最多 160 字，用于计量方向、重置日或不限量等说明）。全部内容留空即清除记录；未填不等于零，零不表示不限量。年付成本由用户自行折算，产品不自动换汇、汇总重复来源或生成账单。

这些是资源附属元数据，只供查看，不属于支付、配额、流量上报或分发策略。单独保存不生成新配置版本，不重置订阅链接、不使试运行失效、不改变权限和节点可用性。服务器真实代理流量仍由监控展示，不根据本字段生成剩余流量/超额限制。

所有者可编辑；来源记录随来源可见性展示给接收者，私有来源不可越权读取。服务器记录在自身页面管理；其自建节点来源只引用同一份记录，不另建副本或重复记账。个人订阅记录仅自己可见，默认链接重置后仍随订阅保留，不写入下载配置或公开响应。未来多链接功能需再确认是否需要独立记录。

当前仅前端会话演示，刷新重置；真实持久化和授权未实现。
