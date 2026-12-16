# 数据库部署配置与写入保护

当前[一键部署和本地发布](self-hosting.md)使用 Supabase。D1 行写入准入关闭，不根据 D1 参考读写量或请求量限制配对。需要限制 Agent 数时，可在 DATABASE_LIMITS_JSON 中显式配置 agent_limit。下文 D1 配额表仅用于历史部署。

## Supabase HTTPS RPC 安装配置

支持永不过期 API 密钥的版本需要先应用 `0100_non_expiring_keys.sql` 更新 `governance_v1`，再发布 Worker。该迁移不改已有密钥。D1 和 PostgreSQL 都用整数 9007199254740991 在非空到期时间列中表示无期限，沿用授权、名额和撤销检查。API 输入和输出用显式 `null` 表示永不过期。

运行配置参考 [Supabase 示例](../apps/worker/wrangler.supabase.example.jsonc)。保留 `identity-preview` 这一配置值。迁移清单以目标提交为准，实际执行请按[安装指南](supabase-self-hosting.md#3-创建数据库和-rpc)准备环境文件和同目录 CA。

先准备项目专用schema与固定包装函数。以下命令默认只输出计划，只有显式--apply才写库；--env-file只放文件路径，不把密码/Token放参数。新schema可以初始化；既有无PalsProxy迁移ledger的schema会拒绝接管，不能据此清空已有库。

```sh
node apps/worker/tools/postgres-migrate.ts --schema palsproxy
node apps/worker/tools/postgres-migrate.ts --env-file work/secrets/supabase.env --schema palsproxy --apply --supabase-identity-function palsproxy_identity_v1
```

这不是自动部署授权；测试用随机schema与唯一测试函数，正式目标须另核对环境。迁移使用独立DDL凭据/官方CA严格校验，运行Worker只需要Supabase Data API Secret。

运行变量：DATABASE_PROVIDER=postgres、POSTGRES_FEATURE_SET=identity-preview、DATABASE_WRITE_BUDGET_MODE=off；POSTGRES_OPTIONS_JSON={"transport":"supabase_rpc"}。SUPABASE_URL为项目标准HTTPS地址，SUPABASE_IDENTITY_FUNCTION默认palsproxy_identity_v1；SUPABASE_SECRET_KEY（现代sb_secret_…）与SETUP_SECRET放Worker Secret，不放SPA或配置vars。

RPC模式仅接受transport、connect_timeout_ms（HTTP请求超时，默认15000、1–60000）与serialization_retries（默认3、0–5）。schema绑定由部署包装函数决定；SQL执行上限当前固定8秒/事务SERIALIZABLE；RPC模式显式传schema/statement_timeout_ms/lock_timeout_ms会拒绝，避免把未生效参数伪装为可配置。原生PG仍保留原先配置字段。未知网络或提交结果不重放；只有服务器确认终止的40001/40P01才有限重试，沿用原请求体。

表/内部函数保留私有schema；public只放固定包装函数，安装事务中撤销PUBLIC/anon/authenticated执行权，仅service_role可调用，SECURITY INVOKER及实例归属标记。它不接任意SQL。产品成员权限继续由同一业务服务及原子SQL条件执行，Data API Secret本身不是成员权限证明。

运行时仅Supabase HTTPS RPC，原生PG只供迁移/必要测试。完整入口适配不等于Agent容量或Free预算已实测。见[实施与云端证据](records/2026-11-13-dual-database.md)。

## 历史 D1 配置与双库实验

以下仅用于追溯旧版行为。新站点不要添加 D1 或预算绑定。

## 当前目标与现存代码的区别

2026-11-13用户已采纳[发布计划](backend-release-plan.md)：产品仅D1/Supabase HTTPS RPC；Workers直连/Hyperdrive退出首版选项，原生PG连接仅迁移及必要测试。逐请求预算保护待简化，清理/恢复余量保留。下文配置描述现存实现和历史验证，不代表其他路径继续受首版支持；代码/示例已同步退出旧运行路径，不应先删除实际部署Secret或数据。

## 配置入口

两个Wrangler示例已绑定SQLite `DatabaseBudget` DO，变量默认 `DATABASE_PROVIDER=d1`、`DATABASE_WRITE_BUDGET_MODE=enforce`、`DATABASE_LIMITS_JSON={}`。DO没有公开URL，仅Worker私有binding调用。既有私有部署文件不会自动修改；部署时同步binding/export与变量，不只复制变量。独立单测或不绑定DO的开发环境可显式设置mode=off；未配置mode的自建环境不自动开启保护。mode仅支持enforce/off，拼写、未知参数、不合理预留/批量会拒绝运行，不能悄悄回退。

`DATABASE_LIMITS_JSON` 为JSON对象，允许只覆盖需要修改的字段：

| 参数 | 默认值 | 含义 |
| --- | ---: | --- |
| daily_write_rows / daily_read_rows / daily_requests | 100000 / 5000000 / 100000 | 实例分配的每日参考额度；读行/请求用于容量估算，**本批实时保护仅针对D1写入** |
| ledger_daily_write_rows / ledger_daily_requests | 100000 / 100000 | 预算DO自身的日额度，启用保护时一起限制Agent容量估算 |
| headroom_percent | 20 | 不分配给四个预算池的安全余量 |
| retention_write_reserve / recovery_write_reserve | 24576 / 3000 | 清理与管理恢复的独立日写行预算 |
| reads_write_reserve / reads_reservation_rows | 13824 / 16 | 服务器列表和详情的限流及每日请求计数，独立日预算与每次预占 |
| agent_report_reservation_rows | 128 | 心跳和用量上报的普通池预占，最多为普通单次预占 |
| ordinary_reservation_rows / recovery_reservation_rows / retention_reservation_rows | 1024 / 128 / 512 | 每次请求/任务执行前预占；成功后按meta.rows_written结算，不按SQL条数 |
| reservation_seconds | 300 | 预占有效期，UTC边界提前到期；未知结果/到期不退还，迟到结果只补扣不退款 |
| max_pending_reservations | 256 | 每个池每日未结算预占上限；含失联预占，限制扫描与存储；不能靠过期刷新无限重试 |
| read_reserve / request_reserve | 500000 / 5000 | 容量估算的固定保留量 |
| reference_agent_daily_writes / reads / requests | 12772 / 500000 / 5000 | 单Trojan节点、4成员、默认上报频率的容量参考；字段全名均带reference_agent_daily_前缀 |
| agent_limit | null | 显式部署名额；Free取与预算估算的较小值，Paid可选独立限额；Paid也须配置分配给实例的日额度，profile不自动扩大预算；不等于数据库供应商承诺 |
| retention_batch_rows / retention_scan_rows | 32 / 128 | 一轮最多回收明细与扫描候选数；前者也限制脚本状态触发清理；上限256 / 1024 |
| heartbeat_delete_batch_rows | 64 | 一轮过期心跳删除行数；上限1000，不再后台一次删10000行 |
| retention_interval_seconds / retention_lease_seconds | 900 / 60 | 持久slot最小间隔与回收租约；改变不重置历史或绕过时间保护 |
| background_batch_size | 1 | 单次后台处理上限，来源周期失效标记与派发也使用此值；上限16，扩大必须重新测CPU与写入预估 |
| maintenance_slot_seconds | 300 | 来源/续签/清理三类任务轮转的名义调度周期，需与maintenance Cron间隔一致 |

Supabase保留任务采用PG单事务行锁与有界扫描/删除，沿用相同水位、最短天数、本月保护、epoch基线及去重回执，不另建跨请求租约。`retention_lease_seconds`用于D1跨请求执行，PG事务由数据库提交/回滚释放锁。PG `database_bytes`取整个数据库的`pg_database_size`，包括其他schema；清理仅影响本项目表。普通DELETE释放的空间通常供后续写入复用，不保证数据库文件立即缩小，页面不能把`after_bytes`未下降解释为没有删除；不自动执行VACUUM FULL等阻塞维护。

所有行数/秒数为整数，比例为0–90整数；批次和租约有代码内安全上限。保留最短8天、本月与最新epoch基线是数据完整性边界，不是可关闭的成本开关。存储大小、水位、保留天数继续通过管理页及storage-retention API配置；D1自身Free/Paid物理上限仍不能用配置绕过。

例如为某实例只分配60000日写行，清理批量16、心跳批量32：

```json
{
  "daily_write_rows": 60000,
  "retention_write_reserve": 12288,
  "recovery_write_reserve": 3000,
  "retention_batch_rows": 16,
  "heartbeat_delete_batch_rows": 32,
  "retention_reservation_rows": 256,
  "agent_limit": 2
}
```

这只改变应用预算，不购买或提高供应商额度。降低额度不删除数据、不重置已记账值；配置发生变化时，新准入以新上限检查原spent/held，已有预占按原amount结算。改变余量/预留池期间避免在途任务，否则旧分配可能超过新分配，系统会拒绝后续准入。

Agent本机 `reporting` 已支持 `sync_seconds`、`certificate_poll_seconds`、`usage_flush_seconds`；默认60/300/300秒。改频率、节点/成员数量后，重新测算reference_agent_daily_*，不能只放宽agent_limit。来源刷新由创建者配置，建议至少30分钟。这里不把数据完整性、权限或证书安全约束变成任意开关。

## Cron与时间参数一起调整

`BACKGROUND_CRONS_JSON` 可局部覆盖certificates/dns/subscriptions/maintenance的Cron字符串；必须四个不同表达式，不再有中央探测lane。相同内容同步到Wrangler triggers.crons，Cron语法由Wrangler/Cloudflare最终验证。例如maintenance改为`4-59/10 * * * *`时，将maintenance_slot_seconds设600，三类维护任务每30分钟各跑一轮。只改变量或只改平台trigger均可能拒绝未知调度。四个trigger的Free额度与其他Worker共用情况单独核对。

retention_interval_seconds仅是额外的持久防重复阈值，不创建新定时器。轮转调度低于此频率时，实际清理频率由较慢者决定。提高频率/批量需要相应增加retention_write_reserve，并重新验证整日成本；保留策略可以继续存更多历史，不以频繁删除作为默认。

## 实时保护的语义

默认普通池38600行、读取计数13824行、清理24576行、恢复3000行，另留20000行安全余量。D1 单条 SELECT（不含分号）及全由这类语句组成的批次在首次写入前免预占。其他语句（含 WITH、混合批次）保守预占，同一作用域复用，结束按实际写入结算，每次预占和结算共两次 DO 调用。服务器列表和详情的会话权限在同一读取批次复核，限流和每日请求计数使用 reads，其他写入仍需普通池准入。其他 GET 可能包含写操作，不能假定全部免预占。读取计数耗尽仍会限流。自定义小额度部署须检查四池总量和单次预占，调整池分配宜在 UTC 日切时执行，避免已花费额度与新预留重叠。无数据库的health、capabilities不访问账本。waitUntil来源刷新与订阅生成使用自己的预算作用域，不延用已结算请求。

普通请求与非清理后台用ordinary；admin/auth/setup与启动必需的system/status用recovery，仍完整鉴权；历史清理用retention。池之间不借用，普通业务满额返回429/database_write_budget_exceeded与UTC重置Retry-After，Agent沿用可靠队列重试，Cron保留原任务身份。池剩余不足一次预占就拒绝，即使该请求最后可能只写少量行；已确认的未用预占在结算后释放。DO缺失/故障返回503，不能降级绕过保护。恢复池也有限，不承诺无穷次管理操作。

DO使用WITHOUT ROWID小表，正常预占/结算逻辑各2行写入，共4行/请求，不增加D1记账写入；DO自己的请求、SQL读写、存储与CPU也受Free额度约束。容量也预留request_reserve对应的DO开销：每请求参考4行写/2次DO调用。启用保护时默认建议由D1单独估算的4降为3Agent（(100000×80%-5000×4)/(5000×4)=3），前端显示DO成本；关闭保护时仍为原D1估算4。不是实际Agent写入升高，而是保护计账自身占用另一服务额度，不能藏掉这一成本。后台DO及其他应用共享的实际成本仍需云端量测。[官方DO额度](https://developers.cloudflare.com/durable-objects/platform/pricing/)核对日期2026-11-12：Free日100000请求、100000写行、500万读行。失联预占有界保留，当日到期全额计账，前一日记录保留用于跨UTC迟到结果；跨日结果按至少原预占量计入新日以避免低估，再清理更旧记录，不保留业务数据。

管理页“用量与限制”显示四个池的已计账、预占、限额与熔断；GET `/api/v1/admin/database-budget`需管理身份及site:manage，仅返回安全计数。快照不含当前管理请求尚未结算的成本，不是Cloudflare账户余额。

## 不能承诺的边界

- **单SQL实际写多少行只能在执行后从meta获知**，含索引/触发器。准入预占不是数据库服务器端的行配额。已执行SQL不能因超出预估就伪装成未提交；超过预占后停止该请求的后续SQL、熔断该池直到UTC重置。测试专门证明1100行低估写入会提交一次并熔断，不能宣称绝不跨供应商硬限额。
- 默认清理批次已限制，并校验其保守预估与reservation匹配；更大的业务事务应提高ordinary_reservation_rows或继续拆分。任意配置、巨大级联/触发器、多节点扩容仍需测量；不能用SQL文本正则假装可靠的成本推演。
- 计数从该账本启用开始。手工SQL、迁移、其他服务/应用、旧版本绕过账本的写入不在其中；建议UTC新日启用，或将实例日额度降低到保守可用余额并保留额外余量。不得将已有数据库本日先前用量自动假设为零。
- 若供应商余额仅N、SQL想删2N，Cloudflare官方只明确日额度耗尽后请求失败/UTC重置，未给出跨界单句可依赖的部分执行合同。本功能优先以小批次和预占降低风险，不赌这一未规定行为；保留事务、幂等回执与未知结果恢复。
- 当前Paid账户上的本地通过不能证明真实Free通过；尚无独立Free测试账户，完整云端CPU、整日、DO/D1总额度仍待验。

## D1/PostgreSQL双后端

2026-11-15：D1仍是默认完整后端；PG部署标记仍为`identity-preview`，身份、会话、安全、邀请、成员/分组、站点、API Key、活动/审计与公告已有真实Worker验证。来源创建/刷新/生命周期/分享/治理、模板脚本资产、订阅生成/历史/链接/下载的共用服务已接Supabase HTTPS RPC；对应公开操作由明确清单开放，D1/RPC的HTTP双手动来源→分享→订阅→下载→更新→撤权通过，同一手动来源流程与外部URL首次导入/再次刷新在真实Worker通过。周期刷新已有本地workerd scheduled和后台DO调用真实RPC证据。节点/Agent、管理汇总/任务、用量保留、DNS/ACME存储已接通至0075；节点公开HTTP闭环及集中回归通过。真实Cloudflare+Supabase Trojan生命周期正在验收，尚不能据此宣布部署验收完成。多来源直接选择，不预建独立资源池模块。完整边界见[发布计划](backend-release-plan.md)、[ADR0016](decisions/0016-dual-database-backends.md)和[本批记录](records/2026-11-13-dual-database.md)。

一个实例选一个后端，不双写、不自动跨库回退。业务服务/授权/契约共用，D1使用原生SQLite repository和`database/port.ts`，PG使用原生repository及`database/postgres.ts`事务；不能把D1 SQL字符串翻译成PG。PG的capabilities/OpenAPI只列已接通操作，其他业务明确503/database_feature_unavailable。既有D1数据不会因改变量自动迁移。

运行时仅支持下面的Supabase HTTPS/RPC入口；Workers直连与Hyperdrive示例及入口已移除，配置会拒绝这些transport。原生pg驱动保留给迁移和必要的数据库契约测试，不打包到默认Worker入口。历史传输实验见[双后端记录](records/2026-11-13-dual-database.md)。

迁移在`packages/database/postgres/migrations`，请求入口不自动迁移。现有迁移校验原文摘要并拒绝接管无ledger的schema；不新增旧版本兼容或在线搬迁工具。写事务和授权由固定数据库函数原子执行；未知提交结果保留原幂等身份，不自动重放外部副作用。

本次账户为Paid，完整云端CPU、整日请求与存储仍待验证，不能宣称Free达标。PG不受D1逐行写额度约束，但仍有Cloudflare请求/CPU及Supabase自身额度。

## 历史适配记录（不作为当前安装步骤）

以下按迁移发生时记录，旧的“未开放”描述已由上方当前状态替代；安装始终应用完整迁移并重新安装RPC包装。

2026-11-13安全设置已实现：完整应用PG迁移至0003并重新运行固定RPC安装后，身份预览同时支持GET /auth/sessions、POST /auth/sessions/revoke-others、GET/PATCH /admin/access。原生PG和RPC共用security_v1事务规则；无需新增运行变量或API Key权限。旧包装函数不自动更新，请求不自动迁移。API Key/成员目录等未迁移流程继续拒绝，不能把这四个操作扩大解释为全站可替换。证据见[同批记录](records/2026-11-13-dual-database.md)。

2026-11-13邀请切片：PG迁移完整应用至0004后，重新安装固定RPC包装函数，支持/invitations创建/列表/恢复/撤销与/me/access个人参数。须将DATA_ENCRYPTION_KEY（64位hex）作为Worker Secret，部署期间保持稳定，不为普通发布轮换；邀请回执加密恢复依赖此密钥。原生PG和RPC共同验证策略/角色/会话与回执，成员API Key仍未启用。非管理业务按usage_policy.daily_requests和usage_daily的数据库UTC日执行请求准入；本批未开放依赖来源/订阅统计的/admin/limits，不能声称其配置界面已适配。具体行为与验收见[同批记录](records/2026-11-13-dual-database.md)。

2026-12-16 [个人活动筛选](records/2026-12-16-activity.md)需先应用 PostgreSQL `0102_activity_result.sql`，再发布 Worker 和页面。迁移替换现有 `audit_v1` 函数，保留 RPC 签名，按结果筛选后再分页，并按当前归属解析未删除服务器和节点。D1 无新增迁移。

2026-12-16 账号设置使用 PostgreSQL 0101 或 D1 0145。Supabase 应用迁移后需重新安装 RPC 包装函数。GitHub 头像改为只读地址，上传字段和图片读取接口已移除，旧图片数据保留。

以下为 2026-11-13 成员切片的历史记录。完整应用至0005_member_management.sql并重新安装RPC包装后，支持GET /admin/members、GET/PATCH /admin/members/{id}、PATCH /me、GET /members/{id}/avatar/{hash}。后台列表只对管理角色开放，公开目录不因此启用。迁移建立真实分组关系与Key表用于筛选、统计和停用撤销，不代表支持分组成员变更/删除、Key创建或Key认证；PG仍仅session认证。头像沿用现有有界PNG规范化，单图上限128KiB；仅managed_members/member_profile/member_avatar三个固定RPC动作的传输界限为256KiB以容纳base64或分页，其余仍64KiB。SQL操作保持8秒/单事务授权与审计，未知提交结果不自动重试。后台成员停用原子撤销会话和Key，恢复不恢复旧凭据。完整证据见[同批记录](records/2026-11-13-dual-database.md)。

2026-11-13治理扩展：完整应用0006后重新安装RPC包装，支持GET/PATCH /admin/site、/api-keys创建/列表/撤销，以及已迁移业务的受限Key认证；前述“仅session”的段落描述0005之前状态。Key管理和邀请原链接恢复仍仅会话；安全设置的会话操作不接受Key。Key创建/原Token恢复要求实际会话10分钟内登录，单成员20个有效Key，寿命服从key_days；恢复只读取加密回执，撤销/过期后不可恢复。business_actor_v1在最终事务核对当前Key、成员、scope和资源名单，不相信缓存Principal。仅key_create传输上限128KiB，keys_list上限2MiB；其他原有动作上限保持。

完整应用0007/0008并重新安装包装后，支持GET /activity、GET /admin/audit，以及/notices成员读取和/admin/notices创建/编辑/发布/撤回。审计仅解析当前已迁移对象，管理响应不带资源内容；PG生成created_at_order规范化现有UTC秒/毫秒时间并索引，服务写入仍沿用审计字段。公告按实际组成员/归档状态读取，发布时再次校验活动组，已发布内容必须先撤回再编辑；原创建回执随revision变化失效。分组成员变更/删除/来源授权尚未适配，不因此宣称其UI完成。notices_list固定传输上限1MiB，先取51个可见ID再读取正文；普通RPC仍64KiB。Key和公告的触发式回执清理仅处理本人对应资源，每批64条。完整测试与清理见[本批记录](records/2026-11-13-dual-database.md)。

0009修正PG baseline错误的单所有者唯一索引：与D1一样允许多个owner，member_v1仍用SERIALIZABLE事务保护最后有效owner；实例初始化由instance_state主键保证单次建立。共用契约已验证并发自降级只成功一条、恢复与撤权，部署须应用完整迁移。
