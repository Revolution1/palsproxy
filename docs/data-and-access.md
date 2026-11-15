# 数据与授权设计 v0.2

> 2026-10-30：数据对象不等同于导航资源。默认订阅创建命令内部建立 Profile、有效 Release 和默认 Endpoint；设备登记按可选策略，Pool 暂不提供独立产品入口。高层权限仍是所有底层必要权限的交集，不能因一次提交放宽。

状态：实施提案，不是已落地的数据库 schema。本文补充业务设计中的对象定义，不重复产品范围。

## 标识与版本

对外使用不透明 ID，不能以邮箱或名字作为主键。时间以 UTC 存储、API 用 RFC3339，页面按用户时区显示。字节数使用整数，超出 JavaScript 安全整数范围时以十进制字符串传输。
可变记录有 revision；草稿 revision、授权 policy_revision、来源内容 revision 分开，单纯刷新时间变化不增加内容版本。
Profile 的 draft_revision 和 active_release_id 独立：编辑草稿不修改线上版本。

## 首批表与约束

| 表 | 关键约束和查询索引 |
|---|---|
| members | normalized_email 唯一；role/status 检查约束；变更最后一位 owner 必须原子检查 |
| invitations | token_hash 唯一；expires_at、consumed_at；消费与创建成员同一原子提交 |
| member_identities | (provider, provider_user_id) 唯一；关联 member_id，不以相同邮箱自动合并 |
| password_credentials | member_id 唯一；带盐 password_hash、credential_version、changed_at；开关不创建凭证 |
| oauth_transactions | state_hash 唯一、PKCE verifier 受保护、expires_at、consumed_at、邀请/首次 owner 绑定上下文；一次性消费 |
| sessions | token_hash 唯一；member_id、auth_method、credential/policy_version、expires_at、revoked_at；不以 cookie 内容缓存角色 |
| api_keys | token_hash 唯一；member_id 索引；scope/resource_policy 保存明确 schema |
| sources | owner_id、status、visibility、policy_revision、current_snapshot_id；按 owner/status 查询 |
| source_grants | (source_id, member_id) 唯一；不复制出一个独立来源来表达共享 |
| source_secrets | source_id 唯一；密文、key_version；只能经过秘密访问服务解密 |
| source_snapshots | (source_id, content_revision) 唯一；内容摘要和私有 object_key；last_validated_at 独立 |
| pools / pool_entries | pool_id + entry_id 唯一；entry 指向来源或节点选择器 |
| recipes / recipe_versions | (recipe_id, version) 唯一；版本不可变，代码摘要与 SDK 版本 |
| profiles / profile_drafts | owner_id 索引；每方案一个当前草稿；绑定与参数为带 schema_version 的 JSON |
| builds / build_dependencies | 每次构建锁定输入版本；dependency 可反查 source_id / pool_id / recipe_version |
| releases | profile_id、build_id；active 指针在 profiles；历史发布不可变 |
| subscription_endpoints | token_hash 唯一；另存 token_ciphertext/key_version 供本人按需复制；profile_id、member_id、revoked_at；token 不出现在列表 |
| operations / outbox | 去重键、租约、尝试次数、next_attempt_at；业务写入与 outbox 插入原子提交 |
| idempotency_records | (principal, credential, method, path, key) 唯一；body_hash、结果/operation 引用、expires_at |
| audit_events | actor_id、credential_id、action、resource_id、created_at；仅必要元数据 |

Machine、NodeInstance、连接凭证和 usage_batches 在节点切片新增，不提前建大量未使用的表。
外键必须实际启用并验证；不通过级联删除悄悄抹掉审计、依赖或当前发布引用。删除采用业务层失效后再清理。

## 权限矩阵

| 操作 | 来源所有者 | 获授权成员 | 管理员（非来源所有者） |
|---|---|---|---|
| 读取来源安全元数据与候选节点 | 是 | 是 | 仅当也获得共享授权 |
| 用来源生成自己的订阅 | 是 | 是 | 仅当也获得共享授权 |
| 读取原始订阅 URL | 是，需秘密读取权限 | 否 | 否 |
| 修改来源内容/共享范围 | 是 | 否 | 否 |
| 隔离异常来源 | 可停用自己的 | 否 | 是，仅管理元数据和隔离状态 |
| 查看他人私人方案/产物 | 否 | 否 | 否 |
| 管理公共池 | 按角色 | 按角色 | 是；不因此获得私人来源读取权 |

管理员对异常来源的管理接口独立于内容读取接口，只提供运行诊断计数和必要 ID。管理员不能用编辑来源接口实现隔离，也不能替贡献者扩大共享。

## API Key 资源约束

资源策略明确区分 existing_ids 与 allow_create；空 ID 列表表示不允许，不表示全部。all_owned 是显式选项，不隐式包含别人共享的全部来源。
指定 Profile 的 Key 不自动读取它引用的所有来源；需要显式 Source/Pool 读取和使用权限。服务端不能以“内部调用”为理由绕过 Key 的输入范围。
创建资源需 allow_create 与 write scope；服务端在同一提交中将新 ID 纳入该 Key 的资源范围。创建 Recipe 不自动允许发布或分享。
按 Profile 约束的 builds/releases/endpoints 从父资源继承范围。克隆已有方案也重验每个输入的授权。
后台自动刷新使用成员所有权和已发布自动更新授权，不依赖创建它的 API Key 长期存活；撤销 Key 不自动删除已发布方案。停用成员或关闭 auto_rebuild 则停止后续自动发布。

当前来源初始导入与手动刷新是调用者命令的延续，区别于上述未来周期自动刷新授权。0037 的 source_sync_jobs 与来源、空加密快照、加密上游 URL 在同一事务保存；每源最多一个 queued/running 任务。授权上下文和候选替换 URL 加密保存，不持久化原始会话/API 令牌，任务终止后清除授权与替换密文。执行前和最终写入重新核验身份、当前来源所有权/revision、Key scope/明确资源及关联账户范围。身份或来源变化时任务取消，不因后台恢复扩大权限。

任务以 60 秒租约和尝试计数恢复，最多 3 次执行；旧租约不能提交或覆盖新执行的结果。成功快照、来源 revision、上游状态和任务成功原子提交；失败不覆盖已有有效快照或上游 URL。remote 的首次成功时间、检查时间和格式可空，不能把空快照计为同步成功。按来源详情读取脱敏任务摘要，尚未开放通用任务历史/取消端点。

## 登录与邀请

GitHub OAuth 为默认方式，邮箱密码默认关闭，部署者和测试环境可显式开启；配置、关闭后的会话失效、账户绑定与测试隔离见 [ADR 0004](decisions/0004-login-methods.md)。密码登录不代表公开注册或邮箱已验证；统一限流和失败提示防账号枚举；不通过 GET 消费邀请。
浏览器会话用 HttpOnly、Secure、SameSite cookie；写请求验证 Origin/CSRF，不能因为与 API Key 共用领域服务就省略浏览器防护。
首次 owner 初始化使用部署秘密，一次性原子关闭；不因成员表临时为空自动重新开启。
只有 owner 可授予/撤销 admin，admin 仅管理普通成员；成员不能自改角色。降级管理员后其 Key 不保留旧角色能力。
近期重新认证用于签发 API Key、修改登录身份等凭证操作；不要求用户对普通草稿编辑反复确认。

## 删除与恢复

手动节点的逐项操作复用原不可变 source_snapshots，不新建可变明文节点表。getSourceNode 返回去掉 password 的设置，只有所有者及当前 Key source/read 范围可读，解密后再次核验凭证与快照版本。节点写入复用来源 revision、账户身份历史与事务守卫；新增带原子幂等收据，更新/删除要求绑定具体 node_id 的引用确认 HMAC，并在最终写入比较当前依赖。预览只统计包含此节点的全部/固定选择；不泄漏其他成员的私人订阅名。

连接身份规则继续沿用：只改名称保留 ID，任何连接参数变化生成新 ID，密码省略保留、显式空值拒绝；不静默将固定选择指向新的连接。删除最后节点可保留空来源，重新添加不能清空账户名额。更新记录从安全 audit_events 与终态 source_sync_jobs 投影，不含秘密；按真实时间/ID 稳定翻页，自动生成来源的节点配置/归档事件也保留，归档后不丢失关联。

0038 来源生命周期已落地：refresh_paused、distribution_paused 为独立布尔值，deleted_at 为内部软删除标记。暂停刷新阻止抓取而保留当前快照，暂停分发对所有成员（含所有者）停止输出；归档停止两条路径，恢复归档保留两个暂停设置。删除无公开恢复动作；普通读取、写入、下载和幂等重放均不能复活它。删除保留加密历史、关联账户与 IP 记录，不级联删除其他成员的订阅。自建来源由服务器节点生成，来源删除命令会拒绝该类型，应从服务器内维护节点。

来源生命周期命令先读取脱敏影响：全部引用数量、本人有权读的前 50 份订阅名称、其他成员引用数量和同步任务数。服务端对来源版本、完整依赖和活动任务生成 HMAC 确认标记；提交时重新核验并在同一 D1 事务检查依赖指纹，拒绝预览后的新增/修改引用。Key 无 subscriptions:read/具体资源时不返回个人订阅名称。生命周期变化取消当前任务并清除其授权/候选密文；正在处理的上游请求无法追溯撤回，其结果会被拒绝应用。自建受众变化经 Agent 拉取与 ACK 生效，面板保存不宣称实际连接已撤回。

软删除立即阻断访问，历史产物和幂等结果仍必须检查当前权限。恢复资源不恢复已撤销密钥或旧发布，需要重新验证和构建。
清理快照前检查活跃发布、保留期与审计引用；引用存在不代表可以无限保留秘密，应先让过期发布失效。
备份包括数据库、必要密文对象和独立管理的加密密钥；恢复测试要验证密文能解开、撤销状态不丢失。保留期与恢复目标在上线前确定。

## 来源限制组与设备名额（规划）

新增 source_limit_groups（所有者、分享范围、限制口径、上限、预留、policy_revision）、device_registrations、slot_reservations；预留以 (limit_group_id, device_id) 唯一，关联入口与不可变发布依赖。状态暴露后不能靠超时自动回收。同账户不同来源必须共用预算，事务边界与权限见 [第三方来源共享与名额](source-sharing-capacity.md)。尚未建立表或迁移。

## 分组与使用清单模型

新增组关系、来源组批准、成员排除、构建脱敏节点清单和使用聚合；未实现 schema，不能以统计表替代权威授权。 详细规则见 [分组、节点与分享使用记录](groups-nodes-sharing-usage.md)，当前均为设计。
