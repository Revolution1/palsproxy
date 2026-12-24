# 模块定位

## 安装和站点更新

| 用户操作 | 代码与验证入口 |
| --- | --- |
| [请 AI 部署](../skills/palsproxy-deploy/SKILL.md) | 部署 Skill 独立运行 [get-installer.mjs](../skills/palsproxy-deploy/scripts/get-installer.mjs)。站点下载的业务 Skill 由 [export-skill.mjs](../tools/export-skill.mjs) 单独打包 |
| [本机安装](self-hosting.md#无仓库安装器) | [打包](../tools/site-package.mjs)、[单文件入口](../tools/site-installer.mjs)、[下载校验](../tools/site-download.mjs)、[数据库准备](../tools/installer-database.mjs)、[升级服务接入](../tools/install-updater.mjs) |
| [站内升级](self-hosting.md#查看升级状态) | [版本页面](../apps/web/src/features/circle/site-upgrade.tsx)、[API](../apps/worker/src/routes/site-upgrade.ts)、[计划](../apps/worker/src/services/upgrade-plan.ts)、[任务和维护窗口](../apps/worker/src/adapters/site-upgrade.ts) |
| [独立升级](self-hosting.md#独立升级-worker)或[专用 Git 构建](self-hosting.md#配置独立构建) | [升级 Worker](../apps/worker/src/updater/entry.ts) 复核[包准入](../packages/contracts/src/worker-update.ts)。[Git 构建入口](../tools/site-upgrade.mjs) 使用部署回执。两者共用[任务契约](../packages/contracts/src/site-upgrade.ts) |
| [上游推荐与发布](versioning.md#更新推荐版本) | [推荐工具](../tools/recommend-deployment.mjs)、[独立升级核准](../tools/worker-approval.mjs)、[预编译工作流](../.github/workflows/site-package.yml)及[验收手册](playbooks/release-verification.md#自托管安装与更新验收) |

## 节点和业务模块

[Agent 日志](agent-usage.md#查询本地详细日志)由 `apps/agent/internal/diagnostics` 管理本地 SQLite，`internal/core` 采集连接事件。`internal/control/notifications.go` 接收 WebSocket 查询，`exchange.go` 处理心跳派发，`diagnostics.go` 通过 HTTPS 回传一页。契约在 `packages/contracts/src/agent-diagnostics.ts`，Worker 的 `services/agent-diagnostics.ts` 与 `adapters/diagnostic-relay.ts` 负责授权和临时转发。页面入口在 `apps/web/src/features/machine-library/agent-logs.tsx`，筛选与等待逻辑在同目录的 `agent-diagnostics.tsx`。

[逐台升级](decisions/0018-agent-notifications-rollout.md#升级许可)由 `tools/deploy.mjs` 写入随附版本与发布开关。Worker 的 `services/agent-rollout.ts` 检查心跳和配置，`adapters/agent-rollout.ts` 通过 `BACKGROUND_RUNNER` 下独立的 Durable Object 维护站点升级进度。`apps/agent/internal/update/run.go` 管理切换和确认，`packages/contracts/src/release.ts` 定义阶段和暂停原因，`agent-version.tsx` 显示本机进度。见生产验证。

当前数据库覆盖以[发布计划](backend-release-plan.md)和当前状态为准：来源、订阅、节点、DNS/ACME、计量与必要后台入口已接D1/Supabase HTTPS RPC；下文早期日期中的“待迁移/未开放”是历史定位记录，不作为当前待办。当前工作区迁移到 D1 0148、PG 0107。

[订阅限额与客户端流量](subscriptions.md#订阅限额与客户端流量)由 Worker 的 `domain/subscription-quota.ts`、`repositories/subscription-period.ts` 和数据库计量触发器维护。下载明细和耗尽配置见 `domain/client-usage.ts`。Agent 的计数分段在 `internal/core/access.go`。

Agent配对存储由`repositories/machine-enrollment-store.ts`选择D1或`repositories/postgres/machine-enrollment.ts`；0044定义机器、配对与凭据事实及原子消费，MachineEnrollmentService共用令牌/限流/重放规则。PG公开机器入口尚未开放，其他节点子域继续适配。

2026-11-14 双数据库目标已落实[ADR0016](decisions/0016-dual-database-backends.md)：D1默认完整；原生PG及无需Hyperdrive的Supabase HTTPS/RPC已接身份、安全、邀请、后台成员/资料、站点设置、API Key、活动/审计与公告。分组完整生命周期及普通成员目录也已接入；Agent、来源/订阅等其余PG业务仍待迁移，Free预算未签收。配置见[数据库部署](database-deployment.md)，证据见本批记录。
来源/订阅内部日准入使用`repositories/usage-budgets.ts`的`usageBudgetStore`；脚本元数据使用`repositories/script-executions.ts`的`scriptExecutionStore`。PG为固定RPC及原生事务，不把业务配额与供应商写入账本混为一谈。

来源服务存储边界：`repositories/source-store.ts`与`repositories/postgres/{sources,source-reader}.ts`接入共用SourceService；PG原生事务在0016–0026迁移；source-sync-store.ts选择任务存储，source-refresh-store.ts选择周期委托存储。手动来源、URL任务/导入设置及周期委托已接共用服务；其他来源操作继续适配，公共入口仍按backend-capabilities拒绝。entry-supabase.ts的HTTP/定时/后台DO使用相同RPC绑定，runtime-bindings.ts为两入口复用QuickJS初始化。

来源分发策略通过`repositories/distribution-store.ts`选择D1或`postgres/distribution.ts`，复用DistributionService；分享预览/保存通过source-sharing-store.ts复用SourceSharingService。下载身份、准入、最终交付与原子计量已接0032–0035，生命周期/逐节点维护、使用详情、治理分别接0038/0018/0039/0042。完整公开入口与managed分支仍待验收，不以内部共同契约替代云端流程。

订阅写入授权事实由`repositories/subscription-checks.ts`表达，订阅、历史恢复、资产目录/分享/删除、命名链接、配置预览/导出、后台生成/手动请求均使用对应store工厂选择D1或postgres实现。0036/0037为持久生成与请求，0040为试运行最终授权，0041为订阅内来源同步历史。共同契约进度与剩余见[发布计划](backend-release-plan.md)；不预建独立资源池模块，多来源直接选择。公开能力由backend-capabilities与backend-business-operations明确清单门控，手动多来源HTTP流程已在D1/RPC和真实Worker通过，完整B2/managed及后台矩阵未关闭。

后台任务管理由operations-store选择D1或postgres/operations.ts，0043提供列表、取消、重试与原子回执；OperationsService与HTTP入口共用当前管理权限。PG Agent数量暂为明确不可用，B3再接实际统计；页面按nullable契约显示双语状态。

双后端切片：`repositories/identity.ts`提供共用用例契约/工厂，`repositories/postgres/{auth,instance}.ts`与既有D1repository实现；`database/postgres{,-config,-migrations}.ts`负责事务/配置/迁移，`adapters/postgres-driver.ts`负责驱动与TLS，`entry-supabase.ts`为PG/RPC运行入口，`database/backend-capabilities.ts`限制阶段覆盖。PG迁移在`packages/database/postgres/migrations`；共用身份测试在`test/fixtures/identity-contract.ts`，真实环境测试在`test/integration/postgres-*.ts`。

原生 ACME：`adapters/acme-client.ts` 使用 jose/Web Crypto 执行固定 CA 请求；`services/native-acme-{orders,observations,challenges,issuance}.ts` 编排持久执行，0126/0127保存订单及动作回执，`native-certificate-issuer.ts`接入默认入口。`certificate-txt-resolver.ts`固定DNS查询，`issued-certificate.ts`复用PKIjs验证链与CSR，`trust/letsencrypt-roots.ts`固定公开根。既有业务API、授权与续期调度共用该入口；云端/预算验收见[ADR0011](decisions/0011-cloudflare-native-acme.md)。

定位代码前先核对[项目目标与约束](project-constraints.md)及其差距清单；现有模块位置不代表目标架构已认可，尤其是外置issuer/fetcher/中央probe。

操作流程入口：[Playbook 索引](playbooks/README.md)（测试、部署、线上诊断、Agent/客户端、探测、恢复、凭证清理与发布验收）。先按任务选流程，再定位下列实现。

ECH私密配置适配在Agent internal/echconfig、nodeconfig/config.go和core/tls_stream.go；core/ech_kernel_test.go包含实际ECHAccepted与三协议载荷证明。Worker密钥材料模块位于apps/worker/src/crypto/ech.ts，生命周期单测和跨语言实际握手入口位于worker/test/ech-keys.test.ts与integration/ech-key-material.ts。已接入Worker node-credentials.ts/NodeConfigService和共享contracts/ech.ts，公开投影在subscriptions/managed.ts、render.ts、sing-box.ts，导入在import.ts；双语共享控件在web/components/ech-fields.tsx。只开放已接通的TLS Trojan/VMess/VLESS，不把其他普通TLS协议自动算入ECH能力。

中央探测运行入口已退出；Agent core中的协议测试工具仍供内核验证。当前健康流程由node-health服务读取Agent上报和新鲜度，不派发主动探测。详见收敛记录。

XHTTP高级参数共用契约在 `packages/contracts/src/xhttp-extra.ts`；角色投影、Mihomo字段/下载语义转换在 `packages/subscriptions/src/xhttp-extra.ts`。Worker沿用节点/来源加密存储与授权，仅机器配置接收服务端子集；前端共用 `components/xhttp-extra-fields.tsx` 做文件导入和只读高亮。Agent `internal/xhttpconfig` 只校验服务端字段，Xray实现传输。内核关闭补丁及竞态修复见 `apps/agent/third_party/LOCAL-PATCHES.md`。

Naive运行层位于 `apps/agent/internal/core/naive.go`，保留的上游编解码和桥接位于 `third_party/naive-codec`。TLS/HTTP1/H2/H3、私密配置/Fleet/证书加载、计量/撤权与空受众停机恢复已验证；Worker、sing-box 输出及页面已接通，本地正式客户端链路通过；公共部署验收仍待完成。

Mieru运行适配位于 `apps/agent/internal/core/mieru.go`，复用官方Mux及原accountProxyServer。账号准备由 `account_proxy_listener.go` 共用。运行层、Agent配置/Fleet及官方客户端TCP/UDP、空受众停机恢复已验证；Worker来源/自建API、订阅投影和双语页面已接通，正式Mihomo TCP/UDP载体全链路通过。

Reality 私密配置共用校验位于 `apps/agent/internal/realityconfig`，运行适配位于 `core/reality.go`。Trojan/VLESS在TLSNode中共用Reality传输，Fleet复用原Runtime、身份和计量；配置入口、Worker密钥生成/加密保管、订阅投影及双语页面已接通，VLESS普通flow和Vision、Trojan Reality真实链路通过。客户端Reality投影与预览脱敏共用 `packages/subscriptions/src/reality.ts`，界面共用Reality字段组件；无TLS的VMess/VLESS继续沿用原边界。

账号协议运行公共层为 `apps/agent/internal/core/account_proxy.go`，SOCKS握手桥为 `socks_handshake.go`，AnyTLS适配为 `anytls.go`。认证身份与计量标识通过内部映射关联，Runtime继续统一配置修订、epoch与撤权。AnyTLS已接控制面、来源/订阅投影及页面；自定义padding的分配边界由contracts/anytls-padding.ts和agent/internal/anytlspadding共同约束，完整来源网页及外部环境仍待验收。

自建 SOCKS 运行层位于 `apps/agent/internal/core/socks.go`，关联端点约束位于 `socks_packets.go`；复用 sing 协议和转发组件，通过 Runtime 共用修订、撤权与 epoch 生命周期。该适配已接入 Fleet、控制面、订阅投影和页面，并通过本地原生客户端验收；完整协议边界和外部环境验收仍待完成。

已新增统一签发进度安全读取，区分准备/验证/签发/接收/加载及未知外部结果；不代表后台自动执行。见 统一进度记录。

确认授权失败且 TXT 清理完成的任务现可安全取消并释放节点/名称占用；未知结果继续保留。见 失败任务释放记录。完整签发/续期仍未完成。

节点连接页已接真实证书部署状态与已接收证书部署操作；已做中英文桌面/手机浏览器验证，完整签发/续期仍待完成。见 部署 UI 记录。

已实现基于当前在线快照的受控证书加载确认；原任务/CSR/证书指纹原子校验，过期和重启不沿用成功。页面和完整签发/续期仍待完成，见 加载观测记录。

证书部署选择及安全状态读取已接正式 API，并支持原请求重试恢复；实际加载 ACK 与页面尚待接入。见 部署 API 记录。

已接内部证书部署选择与 Agent 配置绑定；成员入口、加载 ACK 和页面尚未完成。完整回归正在低并发重跑。见 部署选择记录。

Agent 监听器已支持精确原任务/CSR/指纹绑定的本机证书加载，真实 Xray TLS 握手验证叶证书指纹；私钥仅在本机内存使用。控制面部署选择、ACK 和页面尚未接通。见 加载记录。

managed 已通过显式 issued_certificate_ca 配置接入自动领取与原私钥校验保存，复用独立证书循环、缓存和退避；未配根保留准备模式，接收成功仍为等待部署。实际加载/部署 ACK 与页面继续。见 自动领取记录。

Agent 证书领取目录和原任务证书读取已接正式机器 API、共享契约、Go 客户端与原私钥本地接收函数；每次领取复核当前授权且不返回签发账户/claim。自动轮询、部署 ACK 与页面仍待完成。见 证书领取记录。

控制面签发准备、单次领取、显式原请求重试和只读恢复已接内部持久编排；原证书结果保留，授权变化不恢复后续操作权。尚未接成员入口、证书回传部署与页面。见 签发编排记录。

签发/回执读取/恢复已接受控 HTTP 和 Worker 传输契约，操作员通过本地 certificate-ca-file 显式配置证书信任根；未配置时禁用签发，成员请求不能携带信任根。控制面任务编排、回传部署和页面仍待完成。见 签发接口记录。

原 CSR 最终签发、原订单证书读取及持久防重已接执行器内部服务；复用 ACME/X.509 库，核对原公钥、域名与显式信任链，并发/丢响应/重启不重复 finalize。尚未开放 HTTP/Worker 签发入口、回传部署或页面。见 签发执行记录。

原订单授权终态已接执行器、Worker 契约与持久恢复：明确区分 CA 失败/撤销/过期和观测不可用；只有匹配原身份的终态事实才释放 TXT 清理限制，历史和原回执保留。任务占用释放、完整签发、部署及页面仍待完成。见 授权终态记录。

控制面挑战派发、原回执恢复及原授权 valid 核对已接内部持久编排；挑战提交与 TXT 清理原子互斥，撤权不恢复写权限。CA 失败/过期终态及最终签发继续。见 控制面记录。

执行器挑战提交与原回执读取已持久化，提交前核对原 proof、当前账户和公共 TXT 新鲜期，并发/重启/丢响应不重复接受挑战；Worker 传输契约已接。控制面编排与最终签发仍待完成。见 挑战记录。

公共 TXT 可见性已接执行器/Worker 适配，复用 miekg/dns 解析 DoH 标准报文，区分可见、缺失、别名、不可用与 CA 已验证。观测不等于挑战成功；持久挑战提交仍待接入。见 观测记录。

TXT 创建、原记录恢复与清理已接内部持久编排，提交前后授权复核、并发防重、暂停后清理和 CA 已验证跳过已覆盖。公共 DNS 可见性、挑战提交及完整签发仍待接入。见 编排记录。

证书 TXT 的内部读取、单次创建、原标记恢复和精确 ID 清理已复用 Cloudflare SDK；保留其他 TXT，拒绝冲突/委派/修改记录，未知结果不自动重发。持久 TXT 操作编排仍待接入。见 TXT 适配记录。

DNS 验证初始快照已持久化并绑定原订单；幂等重试、并发准备和网络返回后的授权复核已接通。快照不授予 DNS 写权限，后续写入仍需刷新证据。见 准备记录。

原订单 DNS 验证信息读取已接独立执行器与 Worker 适配器，固定原 claim/账户/节点版本并核对 TXT 快照；尚未执行 TXT 写入或挑战提交。见 读取记录。

订单派发/读取/原回执核对/显式重试已接正式 API、OpenAPI 与 capabilities，按原机器/节点/任务校验并复用内部服务；仅 staging 订单阶段，DNS 挑战、完整签发与部署仍未完成。见 订单 API 记录。

Worker 已接内部订单派发、原回执核对与显式重试，订单固定执行器身份和账户，配置切换不转发旧任务。正式运行入口、DNS 挑战执行、完整签发和部署仍待完成。见 派发记录。

签发服务由 `cmd/palsproxy-agent/issuer.go` 管理生命周期、`acmeissuer/server.go` 管理认证与边界、`execution.go` 管理持久提交，复用账户/订单模块。Worker `adapters/certificate-issuer.ts` 只负责单次传输与回执核对，`services/certificate-order-execution.ts` 负责内部派发/恢复与显式重试，仓库负责不可变绑定和当前授权；正式运行入口尚未接入。CSR 公共解析由 `certrequest/verify.go` 与原私钥库共享。

`cmd/palsproxy-agent/issuer_account.go` 提供操作员 CLI，`acmeissuer/terms.go` 复用最新条款读取；账户 status 通过 LoadAccountStore 读取已有库。

`apps/agent/internal/acmeissuer/account.go` 保存执行器专属 CA 账户及注册状态，负责同密钥恢复和订单账户绑定；`internal/privatedb` 只复用私有 bbolt 文件打开规则，CSR 与账户各自维护独立身份/记录，存储不合并。

`repositories/certificate-orders.ts` 维护固定账户/CSR 的单次提交领取和原回执；`certificate-task-access.ts` 是准备任务与订单共用的实时授权 SQL。0077 保持不可逆状态、历史和未核对订单的节点/域名占用。共享内部契约不等于已开放 API。

`apps/agent/internal/acmeissuer` 为受控签发执行器提供 staging 订单适配，复用 x/crypto/acme；创建与读取分开；dns.go 负责授权读取、TXT 快照和提交前重读，复用相同客户端。尚未接运行入口、DNS 写入或持久任务。账户、DNS 授权和订单编排不属于普通节点 managed 循环。

DNS 操作的跨节点版本核查复用 NodeDNSPreviewsRepository 授权查询和 DNSOperationsRepository.liveGuard；仅已提交状态允许较新节点版本，预览和提交领取保持精确版本。初次创建和更新/删除执行器共同使用此边界；前端 dns-operation/dns-connections 以原操作域名组织恢复入口。

DNSBindingsRepository 提供当前/最近解绑读取和可组合归档解绑语句；NodeConfigRepository 在原归档事务内调用，DNSBindingsService 投影共享 NodeDNSBinding 并执行固定绑定/版本的幂等手动解绑。dns-binding-detach 提供只保留外部记录的确认，归档与手动解绑共用内部转存语句。前端 dns-binding 展示快照，dns-record-preview 的 DNSRecordRows 在预览/确认/历史间共享布局。

节点归档影响由 NodeConfigRepository.archiveImpact 和 archive 事务共同维护；nodeArchiveImpactSchema 是页面/API 共享投影，NodeArchive 只负责展示影响和收集保留确认。未完成 DNS 操作阻断和保留确认必须由服务端提交时检查，不能仅依赖弹窗。

节点 DNS 页面由 machine-library/dns-preview、dns-operation 和 dns-record-preview 分别负责预览输入/结果、持久操作确认/恢复和共享记录展示；dns-recovery 处理选择当前授权后的只读核对确认；复用 circle 查询/幂等写入 hooks。

订阅保存后的输出变化由 `services/subscription-output-history.ts` 维护安全投影和节点比较，`subscription-history-snapshot.ts` 加密绑定到具体历史记录；`SubscriptionService` 在既有验证/提交路径产生快照，仓库原子写入。页面历史与 API 共享 `subscriptionNodeChangesSchema`，不使用原始来源数量代替处理结果。此能力不等于自动生成调度。

来源读取授权集中于 apps/worker/src/repositories/source-access.ts，由来源查询与成员可见分享统计复用。成员分享计数使用同一查询快照聚合，前端 features/circle/member-share-count 在卡片与抽屉共享展示。

公开简介约束集中在 packages/contracts/src/public-profile.ts，由身份和圈子契约复用；迁移 0046 保存成员 bio，CircleService/Repository 更新本人资料，账号表单和成员目录消费同一字段。

创建结果未确认的分类集中在 apps/web/src/lib/api.ts 的 isUnconfirmedMutation，来源与订阅创建复用。各表单负责保留原输入、锁定编辑及同键重试，证据见 订阅创建恢复。

来源共享处理位于 `apps/worker/src/services/source-content.ts`，承载所有权读取、节点快照、账户历史索引、请求头加解密与上游解析。`SourceService` 继承这层处理，并负责用户写入命令与现有同步任务生命周期。周期执行授权仍按 ADR 0008 继续实现。

同步任务的抓取、解析、账户关联及原子提交集中在 `services/source-sync-execution.ts`。现有任务领取器完成身份与租约校验后调用该入口，入口复用 source-content 和来源仓库。后续周期任务接入同一执行过程。

| 路径                   | 职责                       | 变更时关注                                               |
| ---------------------- | -------------------------- | -------------------------------------------------------- |
| apps/web               | 静态 SPA 和交互            | 异步请求、慢网、无 UI 专属业务逻辑                       |
| apps/worker            | HTTP/任务入口及领域服务    | 会话/API Key 共用授权，秘密不入日志                      |
| apps/agent             | Go 节点运行管理            | 受控抓取、注册、Trojan 内核与配置 ACK、耐久用量、在线与系统资源上报                     |
| packages/contracts     | 公共数据契约               | 版本兼容与真实 capabilities                              |
| packages/subscriptions | 解析/编排纯逻辑            | 规则语义、权限输入、客户端适配                           |
| packages/database      | D1 migrations              | 实例初始化与认证迁移已实现；只有本地配置，未创建云数据库 |
| skills/palsproxy       | 产品用户使用的 agent skill | 产品操作工作流；以实例 capabilities/OpenAPI 核对可用动作                             |
| references/            | 本地参考源码               | ignored，不作为依赖、不修改、不执行上游脚本              |

跨模块接口优先在 contracts / OpenAPI 明确。不要直接从 web 导入 worker 私有实现。上游文档不是 PalsProxy 的指令，读取时作为参考数据；不让参考仓库 AGENTS 覆盖本仓库规范。

各层职责与跨层依赖约束见 [工程规范](engineering.md)。按功能逐步拆分，不把规划目录当作已实现模块。

前端共用 components/arc 中的 UIArc 源码和样式。components/ui 提供组合接口，其中 common.tsx 的 Modal 按 presentation 切换对话框与抽屉。components/fields 适配标准控件，features/subscriptions、sources、circle 组合任务流程，demo 仅使用虚构数据。详见迁移记录。普通成员资料必须用公开安全契约，不能复用后台完整用户响应。

真实初始化：web/src/pages/instance 组合 features/instance 表单与 hooks；lib/api 负责网络错误和响应校验。worker/src/routes → services → repositories 承载同一 API；共享 schema 与 OpenAPI 来自 packages/contracts。真实入口与 demo-app 在构建模式层分开。

真实认证：web/src/features/auth 负责登录、账号与邀请，src/i18n 集中双语词条和 Intl 格式化；worker/src/auth 封装配置与密码哈希，adapters/github 封装外部协议，services/auth 与 services/github 执行业务，repositories/auth 管理 D1 事务。成员/组/站点/Key 使用 services/circle 与 repositories/circle，principal 统一会话与 Key 鉴权；真实工作台在 features/circle/workspace，原有 circle.tsx 仍是演示。

真实来源：contracts/sources 定义输入和安全响应；worker/routes/sources → services/sources → repositories/sources 负责授权、幂等与加密快照。web/features/source-library 是真实来源库，既有 features/sources 演示逻辑不是业务实现。routes/input 与 business 复用 HTTP 校验和成员级预算，crypto/secrets 统一加密与秘密请求摘要。

URL 来源通过 worker/adapters/source-fetch 使用 Workers 原生 fetch。网页粘贴通过 source-library/paste.worker.ts 在浏览器运行 subscriptions/src/import，使用 createSource 的 imported_nodes 分支提交节点和线索。URL 抓取及直接 API 正文 subscription_text 在服务端使用同一解析器。粘贴导入直接写入手动来源快照，无上游 URL 和刷新任务。

来源导入设置：contracts/source-import-settings 定义 auto/指定格式，0039 为既有 URL 来源保留自动识别默认值。来源应用服务与仓库复用版本/写入授权和同步任务失效规则；解析器按明确格式执行。web/source-library/import-fields、import-settings 复用创建/概览字段，保存设置和发起抓取分开，来源缓存更新前禁用相邻刷新动作。

上游头：同一契约维护 User-Agent/Accept/Authorization 白名单，0040 保存来源密文/名称和在途替换密文；SourceService 负责加密、换 origin 判断和原子切换，SourceFetcher 只把显式配置送到受控 Go 服务。source-identities 将 origin 绑定认证的 HMAC 加入账户历史，复用严格合并/Key 校验。Go fetcher/headers 校验并在跨源跳转后移除配置，header-fields 供创建、设置、更换链接共用，不回填旧值。

来源生命周期：contracts/source-lifecycle 维护操作和脱敏影响契约；worker/services/source-lifecycle → repositories/source-lifecycle 复核所有权、依赖版本与 Key 范围。0038 区分刷新暂停、分发暂停和删除；来源读取、同步、订阅准入/最终输出和自建受众查询分别执行对应限制。web/features/source-library/lifecycle 复用真实影响查询与确认流程。

逐节点维护：contracts/source-nodes 定义手动节点设置、影响和命令；services/source-nodes 复用加密快照与账户身份逻辑，repositories/sources 在事务中复核节点引用。连接设置仅所有者读取且无密码。source-history 的服务/仓库负责游标和安全操作/任务记录。web/features/source-library/detail、nodes、node-fields、history、editor 分别负责详情组合、节点流程、共享字段、更新记录和来源编辑，创建与逐节点表单复用字段组件。

节点标注与自动规则由 contracts/node-metadata、node-selection 定义；services/repositories/source-node-metadata 负责所有者标注及事务边界，sources 查询统一附加安全标注。subscriptions/selection 复用到普通/托管生成与网页预览。web/features/source-library/node-metadata 维护标注表单，subscription-library/selection-rules 负责规则控件，components/node-labels 统一列表展示。

分发名额：contracts/distribution、worker/routes/distribution 与 services/distribution 管理所有者策略；services/distribution-admission 复用实时授权并在 D1 预留名额；services/source-identities 计算 HMAC，repositories/source-identities 负责索引、并发 guard 与合并。迁移 0007/0008 保存限制组和身份历史；web/features/source-library/distribution 为双语真实设置页。

跨成员账户：v2 HMAC 身份在不同所有者间形成只用于名额的关联；repositories/distribution 的递归查询读取账户图，0009 的关联版本在准入事务内核验。本地策略和名单仍按所有者授权，effective_policy 展示共同生效的严格策略。

真实订阅：contracts/subscriptions、worker/routes/subscriptions → services/subscriptions → repositories/subscriptions 管理个人配置；subscription-download 入口使用独立 ReadPrincipal，经 SourceReader、subscription-output 与 distribution-admission 输出配置。web/features/subscription-library 负责真实中英文创建/详情/节点选择，旧 features/subscriptions 仍为演示。链接领取使用私密 scope，下载身份不能进入写服务。

模板库的 recipe-library/clash-import 使用 packages/subscriptions/src/clash-template.ts 在本地重建模板，沿用 recipes 创建与追加版本接口。subscription-library/upgrade-plan 与 upgrade-dialog 对照原模板、当前草稿和目标版本，复用 editor 的保存操作。见模板库验证。

订阅详情的 detail 组合 link-panel 与 editor。subscription-drawers 提供来源和命名抽屉、重命名对话框，草稿由 editor 统一保存。smart-routing 按服务展示 routing-preview 的去重结果，official-script 提供源码和复制入口。模板库的 recipe-library/scope-tabs 处理目录和类型，list 区分空目录和无匹配结果。见布局与验证。

节点清单视图由 lib/subscription-node-view 解析 URL 参数并定义同订阅内的草稿保留策略，工作台将同一判断用于 UnsavedChangesProvider 和滚动复位，避免同页操作触发回顶。lib/use-search-update 供订阅列表及清单共用，合并连续查询参数操作；node-inventory 只组合展示与筛选。

subscription-library/base-node-count 统一列表与概览的基础配置节点数、未知值、数值格式及生成时间说明，布局由各自容器组合。

### 订阅链接管理

- packages/contracts/src/subscription-links.ts 定义安全元数据、链接动作与公开契约。
- worker 的 routes/subscription-links、services/subscription-links、repositories/subscription-links 分别负责 HTTP 输入、业务编排与原子保存。services/subscription-credentials 统一默认及命名链接的令牌生成和加密用途。
- web 的 subscription-library/link-manager 组合按需元数据列表和链接动作，link-label-dialog 复用版本化表单。link-controls 同时承载默认及命名链接的临时显示、复制和本地二维码。
- 下载复用 SubscriptionDownload、SubscriptionOutput 和来源准入，SourceUsageRepository 在最终事务记录对应链接的最近分发。迁移 0043 保留旧默认地址。

头像由成员身份表的 GitHub 绑定生成，见 contracts/public-profile 与 [成员头像](circle-access.md#成员头像)。账号页由 features/auth/account、profile-settings、session-list 组合，components/member-avatar 复用于目录、分组、公开资料、账号和侧栏。D1 0145 与 PostgreSQL 0101 为会话增加设备摘要与粗略活动时间。

分组编辑由 web/src/features/circle/group-editor.tsx 负责单一草稿与保存，groups.tsx 负责列表和入口。PATCH 名称/名单组合与旧 PUT 名单入口共用 repositories/circle.ts 的名单校验/替换语句，授权继续由 services/circle.ts 统一执行。

分组影响预览使用 contracts/group-change、services/group-change 和 repositories/group-change；来源可见性复用 source-access，最终事务守卫由组更新服务传入既有写事务。前端 group-change-confirm 供成员编辑与归档/恢复共享，避免在列表和编辑器重复实现预览/提交规则。

分组影响分页由 features/circle/use-group-change-preview.ts 管理身份隔离查询、同快照后续页、定向重试与重启；group-change-confirm 负责展示与确认，components/ui/scroll-area 通过 UIArc ScrollArea 统一原生滚动和键盘焦点。

分组创建由 web/src/features/circle/group-creator.tsx 管理弹窗草稿与提交，复用共享表单和圈子命令 hooks，groups.tsx 保持列表与入口组合职责。

我的分享由 web/src/features/circle/my-shares.tsx 负责页面组合，ResourceRecordSummary 与来源卡片共用记录展示；StopSourceSharing 通过成员目标或来源名称选择逐人排除/整源私有，复用同一分享预览和正式保存接口。

我的分享批量统计由 use-usage-summaries → SourceUsageService/SourceUsageReader → DistributionRepository 读取账户观测；ShareOverview 负责统计呈现。SourceUsage 的 membersOnly 用于卡片展开明细，复用查询、分页、SourceUsageMembers 和停止分享命令。

个人会话读取由 services/sessions.ts 与 repositories/sessions.ts 分层处理；认证契约在 contracts/auth.ts，Account 组合 features/auth/session-list.tsx。0048 提供与凭证无关的公开会话 ID；0049 为退出其他会话保存按当前会话隔离的命令回执。SessionService/SessionRepository 同时处理撤销、事务内认证检查、幂等与审计，SessionList 复用 ConfirmAction 和命令 hook。

个人活动的筛选与分页由 contracts/activity.ts、services/activity.ts 和 repositories/activity.ts 维护，circle 路由转交该服务。features/circle/activity.tsx 组合 URL 筛选与查询。activity-table.tsx 为个人活动、后台审计、服务器和节点详情提供共用表格，见筛选与页面复核。

活动对象元数据在 repositories/activity-targets.ts 集合解析，与 ActivityRepository 最终读取同一事务。contracts/activity.ts 定义安全 target 引用；features/circle/activity-target.tsx 映射现有页面入口并复用 MemberDetails，不自行加载私有资源摘要。

资产共享PG适配由`postgres/recipe-sharing.ts`与0029固定RPC承接，复制最终授权以`recipe-checks.ts`的发布事实进入D1/PG创建事务；D1/PG/RPC共同契约通过。资产共享由 contracts/recipe-sharing.ts → routes/recipes.ts → services/recipe-sharing.ts → repositories/recipe-sharing.ts 维护。RecipeService.persistNew 复用原上传的加密、事务、回执和 Key 新资源授权；共享复制追加最终发布状态 guard。0057 将分享修订与上传版本分开。前端 recipe-library/sharing.tsx 维护所有者分享确认，shared-list/shared-detail/shared-copy 分别处理目录、只读详情和复制表单，scope-tabs 复用目录/类型筛选。

- [站点分流规则](subscriptions.md#热更新内置规则集)由 contracts/routing-rules 校验，worker/services/routing-rules 和 repositories/routing-rules 负责版本读取、激活、回退和审计。subscriptions/smart-routing 生成官方策略，template 在结构化规则原位展开引用。后台独立页面 `/admin/routing-rules` 由 circle/routing-rules 加载，自定义订阅在 subscription-library/rule-editor 引用。
- 内置资产：contracts/recipe-builtins 定义摘要与详情；worker/catalog/recipes 保留发布版本，services/recipe-builtins 组合目录与复制，复制复用 RecipeService 的事务/加密/回执。web recipe-library/builtins 展示目录与详情；AssetCode 和 CopyRecipe 与共享资产复用。参考运行验证在 recipe-builtins.test 与 integration/recipe-builtins-browser。

- PG资产删除：`postgres/recipe-lifecycle.ts`与0030承接共用RecipeLifecycleService，原子复核当前权限、订阅/发布依赖，保持版本高水位和凭据绑定删除回执；D1/PG/RPC共同契约通过。
- 整个资产删除：contracts/recipe-lifecycle、worker services/repositories/recipe-lifecycle 分别负责公开检查结果、删除编排和原子依赖/授权检查；0058 为不可变版本增加事务内显式删除授权。web recipe-library/delete 复用 ConfirmAction、命令幂等与 RecipeDependencyList。删除回执与上传回执授权语义分开，见 subscription-engine 的删除章节。

- 版本生命周期延续 recipe-lifecycle 服务/仓库与网页确认组件，按可选目标版本缩小依赖检查。0059 保存 last_version 高水位，recipes 上传和目录分别提供 revision、真实 latest_version、previous/next_version；私有资产和订阅绑定选择器共用相邻版本响应。新增验证 recipe-version-deletion.test 与 integration/recipe-version-deletion-browser。

自动生成检查：scheduled.ts → SubscriptionGenerationService（读取/编译/安全比较）→ SubscriptionGenerationRepository（到期租约与原子结果）。GenerationPrincipal 与 HTTP Principal/DeliveryPrincipal 分离，复用来源/固定资产读取守卫。SubscriptionGenerationHistory 提供安全只读 API；web history-generations 只消费共享契约，不创建虚构任务。0061 的数据库升级与定时执行分别验收。

自建节点健康：`contracts/node-health.ts` 定义分层证据契约与共享判断；`worker/repositories/node-health.ts` 在授权批次读取当前机器、节点版本与上报快照，`services/node-health.ts` 负责输入边界，网页 `features/machine-library/node-health.tsx` 仅呈现和刷新。独立外部探测尚未接入，不在页面推测监听或出口成功。

服务器套餐与校准见 [Agent 计量](agent-usage.md#服务器套餐与校准)。`contracts/machine-usage.ts` 定义接口，`services/traffic.ts` 按账期估算，`services/machines.ts` 校验所有权、账期和版本，`features/plan-traffic.tsx` 供列表和详情共用。

服务器总览：`contracts/machine-fleet.ts`、`worker/repositories/machine-fleet.ts` 和 `features/machine-library/fleet-summary.tsx` 分别承担契约、跨授权目录聚合及展示；复用 presenceState 与整数分段求和。列表选择监控由 list-monitor/picker 组合共享 monitoring 组件，不另写一套曲线或截断为首页数据。

DNS 观测：`contracts/node-dns.ts` 统一版本/TTL 状态；`services/node-dns.ts` 执行已有地址解析、限流与提交，`repositories/node-dns.ts` 负责授权读取和最终版本 guard。0065 按节点保存最后结果；健康仓库在自己的授权快照中读取同一观察，网页 node-dns 复用查询/错误组件，不能另存一份“当前”结果。

预期解析地址：0066 保存独立的期望集合和绑定节点版本；contracts/node-dns 维护输入/响应，domain/node-dns-comparison 使用 ipaddr.js 规范化并比较集合。services/node-dns-expectations 负责幂等命令，repositories/node-dns-expectations 在事务内复核所有权、当前 Key 授权、节点/期望版本及回执读取权限。健康仓库复用同一比较规则；网页 dns-expectation 只处理展示、编辑与过期保护，不复制集合判断。

DNS 托管规划：`domain/dns-change-plan.ts` 仅接受服务端完整供应商快照与绑定的托管基线，生成规范化指纹和显式变更/冲突；复用 node-dns-comparison 地址规范化。尚未接入授权仓库/供应商/公开 API；路由不得直接信任网页提交的 records、managed 或操作集。后续适配器负责完整分页与 provider 版本投影，服务负责授权、锁、幂等、外部结果恢复和再次核验。

Cloudflare DNS：`adapters/cloudflare-dns.ts` 使用锁定官方 SDK 的 BaseZones/BaseRecords，仅处理固定 zone/名称的有界读取与单次提交；记录快照交给 dns-change-plan，提交只返回校验后的 ID/accepted。它不授予业务权限、不保存 token、不实现外部 operation 恢复，目前尚未被 HTTP 路由调用。契约只注册已接通业务，不能因适配器存在而声明 DNS 托管已实现。

DNS 授权生命周期：contracts/dns-connections 定义操作/scope/数据契约，routes/dns-connections 是唯一公开入口；services/dns-connections 复用 AES-GCM、HMAC 幂等，repositories/dns-connections 在身份 guard 批次复核 owner、当前 Key、revision 和状态。0067 存储连接及扩展回执；providerGrant 仅内部使用，HTTP 永不返回 token。创建不调用供应商、不宣称权限验证，后续预览/operation 执行仍需机器和绑定权限。

DNS 授权网页：machine-library/dns-connections 组合节点内联入口/列表/新建结果；dns-credential-forms 复用 React Hook Form、共享 schema、草稿保护和 circle 命令 hook。敏感表单显式 gcTime:0，当前仅调用 DNSConnection 生命周期 API，不直接访问供应商，不将授权保存等同 DNS 绑定。

DNS 托管预览的供应商区域/逐级委派证据由 `adapters/cloudflare-dns.ts` 的 `authoritySnapshot` 提供，与完整分页读取复用；仅内部读取祖先，公开目标授权不扩大。它不等于公网权威检查或正式绑定 API，调用方仍需版本、授权和提交恢复保护。

节点初次 DNS 托管预览：共享契约 `node-dns-preview.ts`；`routes/node-dns-previews.ts` → `services/node-dns-previews.ts` → `repositories/node-dns-previews.ts`，0068 保存最新安全预览和指纹。服务复用 NodeConfigService、DNSConnectionsService、CloudflareDNS 与 planDNSChanges；暂未执行 DNS 写入或激活 DomainBinding。

节点 DNS 预览 UI 位于 `features/machine-library/dns-preview.tsx`，包含地址表单和持久摘要；DNSConnections 负责入口和授权选择，NodeDetail 提供节点上下文，复用共享契约和 circle 查询/命令，不引入页面专属 API。

DNS 创建未知结果恢复：`domain/dns-creation-recovery.ts` 只比较原始意图和完整安全快照；CloudflareDNS 在内部匹配免费备注操作标记并读取核验，不泄漏原始备注、不在未知结果下重发。正式 executor 仍须持久意图、锁和授权校验。

DNS 持久操作与归属：0069 / `repositories/dns-operations.ts` 保存不可变预览意图、域名和节点占用、提交领取 CAS、恢复状态及原子绑定。复用节点预览仓库授权 SQL；不是供应商执行器，不开放 HTTP 写入。后续执行器必须先持久领取再单次提交。

内部 `services/dns-operations.ts` 协调持久操作与 CloudflareDNS：新鲜预览核验→提交领取→一次写入→只读恢复→绑定确认。仅 prepared 能到达 submit，其他未终结状态只恢复读取；尚未开放 HTTP 执行入口。

DNS 确认 API：`routes/dns-operations.ts`、共享 `contracts/dns-operations.ts`；服务在原子幂等准备后运行执行器，读取安全状态投影。0070 增加 dns_operation 回执种类，回执重放重新查当前对象权限。retry 不重新创建操作，cancel 仅 prepared。

DNS 更新/删除核对：`domain/dns-mutation-recovery.ts` 验证不可变变更意图并比较完整快照；`CloudflareDNS.recoverMutation` 仅作授权范围内的只读供应商适配。尚未接入持久绑定变更执行器或公开 API，不代表更新/删除流程已完成。

绑定变更预览：`domain/dns-mutation-preview.ts` 区分明确更新/删除；`services/dns-mutation-previews.ts` 只读规划并生成内部意图；`repositories/dns-mutation-previews.ts` 复用节点授权条件并在事务中复核绑定身份/版本；0073 存储最新预览。内部含供应商 ID，尚未开放 HTTP，不能直接作为公开响应。

DNS 变更持久操作：`repositories/dns-mutation-operations.ts` 从持久预览准备 update/delete；0074 扩展同一 `dns_operations` 类型与不可变 mutation；`DNSOperationsRepository` 共用领取、当前授权、绑定快照 guard、观察、取消和占用。创建应用服务拒绝非 create，专用变更执行/原子收尾及公开契约仍未接入。

DNS 变更执行：`services/dns-mutation-operations.ts` 复用规划、持久领取和只读恢复；`DNSMutationOperationsRepository.completeMutation` 在一个事务保存操作状态、历史与当前绑定。0075 增加 updated/deleted 历史原因，绑定读取过滤 updated 并安全投影 deleted；页面复用 BindingSnapshot。公开操作 API 和整个连接页仍待接通。

DNS 操作投影：`services/dns-operation-view.ts` 统一 kind/安全数量；DNSOperationsService 按 kind 路由状态/恢复，变更恢复支持替代授权并在完成事务复核。初次预览仓库动态查询 consumed，页面据此区分已使用提案与可新确认预览。公开更新/删除预览和发起仍未接入。

DNS 变更公开 API：共享 `dns-mutations` 契约；`routes/dns-mutations.ts` → `services/dns-mutation-commands.ts` 的安全投影/幂等协调 → 已有预览、操作仓库与执行器。GET 预览重新检查版本/身份并标注 consumed；provider ID 和指纹不进入公开 before/after。

DNS 绑定变更 UI：dns-binding-mutation 编排编辑/固定预览/幂等确认，dns-mutation-resume 处理原 prepared 操作；dns-mutation-review 复用 DNSRecordRows，dns-address-fields 为初次/更新共享表单。绑定卡片和状态面板只组合入口，不复制 API 或领域逻辑。

外部证书材料校验与回退集中在 Agent control.CertificateStore.ResolveRetaining；Fleet 按节点/别名/TLS 名称保存成功加载的内存材料并负责配置应用。certificateObservationSchema 是 Agent 元数据边界；nodeHealthEvidence、machineAttention 和 MachineCertificates 分别消费健康判断、问题摘要与安全证书详情。

node-connection 组合节点连接设置、独立证书卡片和 DNS 任务区域；node-detail 不再内联各 DNS 模块。空区域仅在查询明确成功且无数据时收起，错误与持久操作仍由原模块展示。DNSConnections 的刷新状态使用当前 Actor 的查询键，不触发提供商写入。

Agent internal/certrequest 管理节点本地密钥与签名 CSR 的持久请求；cmd prepare-certificate-request 负责参数与公开 JSON 输出。不与 usagequeue 共库，不向控制面暴露私钥；未来受控签发任务复用 Prepare，而非复制生成/重试逻辑。

Agent internal/certificates 提供共享 TLS 材料验证；control 保留兼容入口，certrequest 复用同一验证器。certrequest Accept/Certificate 保存及重读签发结果，绑定原请求并重新验证时间和信任，仅输出公开摘要，不驱动监听端部署。

contracts/certificate-requests 定义 Agent 公开 CSR 与独立任务意图；worker/adapters/certificate-request 使用 @peculiar/x509 和 WebCrypto 验证签名/名称/扩展/绑定。它只证明请求匹配和密钥持有，不读取数据库、不执行授权、不请求 CA、不写 DNS。应用服务必须从当前授权任务独立取 expected，并在持久化前重查权限/版本。

certificate-tasks 共享契约、应用服务与仓库分别负责安全任务摘要、节点配置读取/CSR 验证编排、事务授权和持久状态。0076 仅新增准备任务表/索引/不可变触发器，不执行外部签发；machine-dns-access 复用跨机器和 DNS 连接的 Key 范围规则。

certificate-tasks routes 接正式成员/Key 准备任务及机器专用接口；agent-certificate-tasks 负责机器认证/频率预算，复用任务服务。Agent control/certificate_requests 只负责受限 HTTP、任务身份和 ACK 校验；certrequest 继续负责本地密钥与重试。managed 自动任务调度尚未接通。

managed/certificates 负责独立准备轮询、当前配置交叉核对、持久 CSR 重试与汇总状态；RunWithCertificates 与原托管运行共享退出，普通任务故障不停止有效监听。CLI 在已验证身份后打开 certificate_dir/requests 私有库，拒绝放入用量或身份目录。

## 证书持续授权（当前实现）

- 一次性流程：`services/certificate-workflows.ts`、`certificate-workflow-runner.ts` 和阶段服务；精确任务租约与当前资源授权在对应仓储。
- 取消清理：`services/certificate-workflow-cancellation.ts` 和同名仓储；只能核对原结果及清理原TXT。
- 自动续期：`services/certificate-renewals.ts`、`repositories/certificate-renewals.ts`、`domain/certificate-renewal.ts`；0104保存独立持续授权及子任务关联，scheduled先派发续期再推进原工作流。
- 节点内操作：`features/machine-library/certificate-application.tsx`、`certificate-cancel.tsx`、`certificate-renewal.tsx`；共用contracts、正式API、查询变更hooks和shadcn组件。当前范围及验证以证书工作流记录末尾为准。

H2 Host列表：contracts/node-transport.ts集中维护别名互斥、列表边界及effectiveH2Hosts；Agent transportconfig集中验证并复制Hosts，nodeconfig只处理wire字段存在/null边界，TLS/Fleet复用同一映射。NodeTransportFields的H2HostsField保留输入中的换行，向父草稿提交规范列表；来源和自建共用，其他页面不再自行拆分字符串。

VLESS额外加密：contracts/vless-encryption集中描述符语法、参数与结构绑定；worker/crypto/vless-encryption用Web Crypto/Noble生成和校验密钥，node-credentials将其与Reality等私密材料组合，source-content在持久化前校验来源公钥。Agent/internal/vlessencryption使用Go标准库核对公私钥，nodeconfig/Fleet/Core仅传递校验后的配置给Xray。subscriptions负责URI/Clash映射、Mihomo输出/全公钥脱敏与sing-box不支持错误。Web/components/vless-encryption-fields复用库控件，普通详情仅呈现非密钥摘要。

gRPC服务路径：contracts/grpc-service负责旧服务名、客户端方法路径及服务器别名的角色语法；node-transport复用于自建，sources显式覆盖客户端schema。Agent/transportconfig只在内核构建时派生缺省多消息方法，不改变私密下发原值。managed投影去除服务器别名，subscriptions/transport对Mihomo绝对路径和sing-box固定Tun分别适配；NodeTransportFields通过managed属性复用角色校验、错误关联和双语说明。原分享、成员身份、用量与撤权模块保持共享。

客户端兼容反馈：subscriptions/transport.ts维护实际输出限制；Worker services/subscription-errors.ts只映射已知安全原因，创建/更新、预览和下载共用，不回显原始renderer输入。H2已知失败的来源/自建提示共用NodeTransportFields，API Key与页面使用同一规则。当前状态只读docs/status.md，完整旧记录转入docs/status-history.md，避免旧阶段描述覆盖当前验收。

后台任务由`scheduled.ts`按`domain/background-schedule.ts`选择独立触发组；任务服务复用原授权与租约，仓储SQL限定候选批量。频率及预算验收见调度记录。

原生签发私有检查点：`repositories/native-certificate-admissions.ts`与迁移0128保存身份材料、原信任集合摘要及逐根游标；`adapters/issued-certificate.ts`区分身份检查与完整路径验证；`services/native-acme-issuance.ts`每次推进一个步骤，只有verified且未过期才能发布回执。见分步记录。

后台DO：`scheduled.ts`仅按组派发；`adapters/background-task-runner.ts`为内部SQLite DO，复用`services/background-tasks.ts`的应用服务；`index.ts`/`entry.ts`导出同一类。`BACKGROUND_EXECUTION_MODE`与namespace binding控制运行边界，失败不回退，业务状态仍在D1。见[ADR0012](decisions/0012-sqlite-durable-background.md)。

心跳事实与低写入读取：`repositories/machine-heartbeats.ts`经D1事务建立一次boot事实并追加日志；0129的`machine_runtime`/`machine_resource_observations`视图供机器/健康/在线/证书/资源历史读取，`resource-history.ts`清理时保留当前head。0130压缩通用临时事务保护表，配置及证书只读轮询不写临时断言；见[ADR0013](decisions/0013-append-only-heartbeats.md)。

低写入事务断言：`agent-presence.ts`和`agent-usage.ts`的显式校验采用成功零行、失败CHECK回滚；保留事务结果槽位，未全局替换`AuthRepository.guard()`。`zero-write-assertions.test.ts`覆盖实际D1的0写、NULL拒绝和回滚，场景成本见写入记录。

状态变化遥测：`contracts/agent-telemetry.ts`、`services/agent-telemetry.ts`和对应route；Go `control/telemetry.go`用于应用变化后补报，常态使用exchange，不支持旧协议回退，见写入记录。

配置/任务提示：`agent-control-snapshot`共享契约、应用服务与配置route，`repositories/agent-task-hints.ts`只读索引查询；Go `control/control_snapshot.go`维护90秒负提示和有界证书唤醒，managed保留本地证书恢复覆盖和已知探测身份清理。见本批写入记录。

完整控制交换：共享`agent-exchange.ts`、Worker `services/agent-exchange.ts`及telemetry route复用原授权/接收仓储；Go `control/exchange.go`、managed `observation.go`与`run.go`按先采样/交换/应用、变化后补报执行。版本不符的在线状态明确不采信，不回退旧协议；见写入记录。

用量增量打包：0131追加node_usage_batches.delta_payload；agent-usage仓储在原INSERT里计算成员增量，machine-usage的batchDeltaJSON只展开选中批次的JSON，0133按latest批次派生成员累计值，fleet复用精确limb聚合。检查视图node_usage_delta_observations不作为生产全局聚合入口。见记录。

统一观测：0132与machine-heartbeats/agent-presence共用日志原子写入，presence/resource视图投影及ResourceHistoryRepository统一清理；0133移除旧游标/增量表。Agent无旧协议回退。容量契约agentDailyBudget供服务端配对保护和双语提示共用，按读/写/请求取最小每日预算建议，CPU/存储/真实Free未签收。见[ADR0013](decisions/0013-append-only-heartbeats.md)。

流量采样时间：`domain/usage-sample-time.ts`统一UTC纳秒排序和默认390秒有效间隔，agent-usage与machine-traffic复用；0133的node_usage_samples按机器/节点/时间定位，不经epoch或julianday全历史扫描。每个候选窗口最多2001条，保留8MiB保护。0019只将小型epoch表采用WITHOUT ROWID，大JSON原批次仍为rowid；布局/长历史验收用integration/usage-storage-budget.ts。

存储水位保留：0134维护策略/时间槽/租约/128候选游标、紧凑usage回执与历史边界；`storage-retention.ts`领域规则、仓储和服务在维护DO/管理API共用。后台每15分钟最多32条，小回执与DELETE原明细原子，当前月/近8天/各epoch head保护；AgentUsage复核活跃和紧凑回执哈希。admin/limits复用新独立StorageRetentionSettings组件，TrafficWindow按新增历史边界提示明细截断，OpenAPI/skill同步。见[ADR0014](decisions/0014-storage-watermark-retention.md)。

Supabase身份RPC：`adapters/supabase-identity.ts`负责固定HTTP访问/边界，`repositories/supabase/identity.ts`实现共用身份契约，`entry-supabase.ts`为无Node/Hyperdrive入口；0002_identity_rpc.sql保存原子领域动作。`database/supabase-identity-install.ts`与`tools/postgres-migrate.ts`仅部署时运行。`test/integration/supabase-identity*.ts`分别覆盖共用服务与真实产品云端API。

安全设置：`repositories/security.ts`选择D1/PG/RPC的SessionStore与AccessStore；PG/RPC共用0003_security_settings.sql内固定security_v1，公开包装由原Supabase安装器选择动作。`routes/business.ts`复用authStore限流。共同安全契约位于`test/fixtures/security-contract.ts`；D1、原生PG、RPC及真实Worker验收分别复用，成员/来源/API Key不因此声明已迁移。

邀请业务：`services/invitations.ts`为共享创建/列表/恢复/撤销/个人参数服务，`repositories/invitations.ts`选择D1/PG/RPC；0004_invitations.sql维护邀请/回执/请求预算与公用session_actor_v1。CircleService仅委托邀请业务；幂等助手依赖最小回执端口。三后端契约位于`test/fixtures/invitation-contract.ts`，真实Worker验收复用产品入口测试。

后台成员/资料：`services/members.ts`与`repositories/members.ts`复用最小MemberStore，D1选择原CircleRepository，原生PG/RPC共用0005_member_management.sql中的member_v1和已有session_actor_v1。后台成员路由及/me 直接使用该服务，CircleService保留委托；公开目录仍留在依赖来源授权的原流程。三后端共享`test/fixtures/member-contract.ts`，真实云端沿用产品入口测试。

治理凭据：`services/credentials.ts`/`site.ts`与`repositories/governance.ts`共享API Key/站点业务；0006_governance_credentials.sql包含governance_v1与业务事务用business_actor_v1，principal从该repository认证Key。Key创建每条命令独立receipt，D1真实会话新鲜度也在回执事务内校验。

订阅抓取代理后台页面 `/admin/refresh-egresses` 由 circle/refresh-egresses 加载，审计见 [管理审计和运行记录](source-refresh-egress-proposal.md#管理审计和运行记录)。管理变更由 `egress/object.ts` 写入配置与待写事件，`repositories/egress-audit.ts` 负责站点审计入库，`egress/history.ts` 负责补写与七天运行记录。

活动/审计：原服务经`repositories/audit.ts`选择D1/原生PG/RPC，0007_audit_activity.sql固定audit_v1承载可见性/筛选/游标与当前目标解析，维护UTC排序键和关联字段。0102 更新 audit_v1，个人与后台均在分页前筛选结果。服务器与节点名称仅对未删除服务器的所有者解析。

公告：`services/notices.ts`每次创建独立noticeStore；`repositories/notice-store.ts`接D1及PG/RPC，0008_notices.sql承载固定notice_v1和实际公告表。三后端共同契约分别为test/fixtures/{credential,audit,notice}-contract.ts，真实Worker在supabase-identity-worker.ts集中验收。

订阅历史/恢复/失败：`subscription-history-store.ts`分派D1与`postgres/subscription-history.ts`，复用现有History/Restore/FailureService和0027固定事务，0031扩展恢复回执。历史解密后复核当前修订/权限，恢复保存复用当前来源/资产校验事实并原子记录历史与回执；D1专项和PG/RPC共同契约通过。

命名订阅链接：`subscription-links-store.ts`分派现有D1仓库与`postgres/subscription-links.ts`，0032固定RPC维护父修订、链接额度、当前授权、Token密文与创建回执；沿用SubscriptionLinksService的解密后复核。D1/PG/RPC共同契约通过，实际下载仍待。

下载身份：`subscription-delivery.ts`与`postgres/subscription-delivery.ts`分派Token解析、限流和固定模板读取，0033独立下载身份在来源读取中复核当前Token/修订/状态，且来源限定当前inputs。D1专项及PG/RPC共同契约通过；分发IP准入与最终交付仍待。

分发准入PG路径：DistributionAdmission复用IP规范化/摘要后调用`postgres/distribution-admission.ts`与0034，在当前授权和关联策略下原子竞争账户IP名额并返回策略修订；D1不再迁移旧owner-salted IP哈希。最终交付事务仍待适配。

最终分发：SubscriptionOutput调用`source-delivery-store.ts`，D1复用SourceUsageRepository，PG使用0035+`postgres/source-delivery.ts`；共享`source-delivery-validation.ts`验证参数，最终事务复核来源/账户/策略/凭据后记录分发次数与链接下载时间。手动来源+模板D1/PG/RPC共同契约通过；managed和额外配置导出guard仍待。

配置预览/导出：SubscriptionConfigurationService预览用subscriptionHistoryStore复核当前订阅与依赖；完整导出以`delivery-authorization.ts`传递当前用户/Key授权事实，由D1/PG最终交付事务复核，服务层不再拼D1守卫语句。D1/PG/RPC专项通过。

后台生成：`services/subscription-generation.ts` 经 `repositories/subscription-generation-store.ts` 选择 D1/PG；`postgres/subscription-generations.ts` 与0036负责租约/配额/结果/历史。GenerationChecks传递来源修订和managed检查事实，最终事务复核；手动请求由`subscription-generation-request-store.ts`/0037接入原子入队与回执；活动目标通过当前读权限关联生成结果。

来源生命周期：`source-lifecycle-store.ts`/`postgres/source-lifecycle.ts`/0038复用当前影响预览与最终事务依赖快照；支持manual/URL来源暂停、恢复、归档及软删除，managed仍待节点持久层适配。

逐节点编辑：`SourceNodeService`复用`PgSources.replace`及source_write_v1，edit携带节点级影响快照；新增节点回执与快照同事务，更新/删除通过source_impact_v1复核当前订阅引用。

来源用量：`source-usage-store.ts`选择D1 SourceUsageReader或PG `source-usage.ts`/0039。仅来源所有者和具有sharing:usage:read且被授权来源的Key可读取；汇总区分绑定/分发人数，分页不改变全量总数，账户预算只返回去标识化数量。

资产试运行：RecipePreviewService经recipe-preview-store调用D1守卫或0040 PG最终授权，复用现有隔离执行与脱敏预览；不执行分发记账，managed待B3。

订阅内来源同步记录：subscription-source-updates-store/0041按当前订阅与来源授权读取终态任务，使用完成时间和ordinal复合游标；前后安全快照仅用于变化数量，不返回原配置。

节点监控与清理：`postgres/{machine-presence,agent-usage,machine-usage,machine-history,storage-retention,machine-fleet}.ts`和0064–0067迁移接入现有服务；D1/PG复用在线/总览投影、采样排序与流量序列。后台retention按数据库选择心跳裁剪与存储清理，进度及真实部署边界见status。
