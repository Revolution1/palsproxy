# API 操作与字段参考

按操作名搜索。路径省略的前缀为 `/api/v1`。参数和权限以目标实例的 OpenAPI 为准。

## Agent 日志与升级状态

以下操作只读本人服务器。先用 `getMachine`（`GET /machines/{id}`）查看 `heartbeat.logs` 摘要和最后一次成功上报时间。

- `queryAgentDiagnostics`（`POST /machines/{id}/diagnostics`）按 Unix 秒提交 `from`（含）、`until`（不含），跨度最多 24 小时。`filter` 取 `all`、`problems`、`connections` 或 `control`。`wait_for_agent=false` 只走实时通道，`true` 允许等待心跳，省略时自动选择。每页最多 50 条，翻页时保持时段和筛选不变，把非空的 `next` 原样传给 `before`。`unavailable=true` 表示本机存储不可读。
- `getAgentRollout`（`GET /machines/{id}/rollout`）返回 `target`、`state` 和可选的 `reason`。阶段有 `waiting` 等待许可、`offered` 已放行、`trial` 试运行、`current` 已达目标版本、`disabled` 未启用或不适用、`unavailable` 暂不可查、`paused` 已暂停。暂停原因有 `staging` 准备失败、`health` 运行检查失败、`rollback` 回退、`timeout` 确认超时。
- `getSiteAgentRollout`（`GET /admin/agent-rollout`）仅站点所有者或管理员可读。共享许可的 `waiting` 也可能表示所有机器均已更新。准备失败可能带有 `detail`（清单、下载、校验、归档、版本、配置或本机存储）和 `paused_at`（Unix 毫秒）。保留时间戳原值。

## 站点升级

仅站点所有者可调用 `getSiteUpgrade`（`GET /admin/site-upgrade`）。`current` 为实际服务组合，`plan` 是可确认计划或 null，`receipt` 是最近任务及数据库进度。只有取得明确升级授权后才能用 `startSiteUpgrade`（`POST /admin/site-upgrade`）原样提交计划。不能传 Hook、下载地址、命令、SQL 或密钥。

| `status` | 处理 |
| --- | --- |
| `current` | 当前组合已是推荐版本 |
| `ready` | `plan` 中的 `source`、`target`、`previous` 及可选的 `worker_sha256` 共同确定可提交的计划。带有该摘要时通过独立升级服务处理 |
| `busy` | 先核对 `receipt.state`、`step` 和 `reason`。禁止并发启动第二项升级 |
| `manual` | 按 `manual_reason` 区分历史 D1、未锁定版本、配置未接通、Agent 开关或无已验收路径 |
| `unavailable` | 目前无法确认版本信息，保留原部署并稍后复查 |
| `upstream` | 只处理上游发布通道，版本取自 `upstream` |

所有者可用 `getAvailableUpdate`（`GET /admin/site-upgrade/available`）只读检查版本。上游站点按已保存的通道返回更高的面板版本或 null，自托管站点按推荐清单返回目标和适用状态。unverified 表示无法识别当前构建，unavailable 表示检查失败。此结果不代表允许部署。

仅当上游站点已保存手动模式，且 `getAvailableUpdate` 的 `version` 和 `deployment` 均非空，才可在用户明确要求立即升级到该版本时使用 `startUpstreamBuild`（`POST /admin/site-upgrade/upstream`）。提交这两个原值和 `getSiteUpgrade.upstream.policy.revision`，不传 Hook、令牌或其他参数。缺少 deployment 表示无可用入口，null 表示生产目标未就绪。用 `getSiteUpgrade.upstream.build` 核对 running、succeeded、failed 或 expired。网络失败后先查状态，不重复触发。撤销时用最新修订保存手动模式和 approved=null，已通过最终检查的切流可能继续。

仅当 `getSiteUpgrade` 返回 `status=upstream` 和 `upstream` 时，上游站点所有者可用 `setReleasePolicy`（`PUT /admin/site-upgrade/channel`）。从 `upstream.policy` 读取 `revision`，保留该值并提交 `channel`（stable 或 preview）、`mode`（automatic 或 manual）和 `approved`（手动允许的更高面板版本号，不带 v，或 null）。自动模式必须为 null，手动模式 null 暂停。只允许用户明确选择的通道和升级方式，保存不触发构建。冲突后重读。当前版本见 `upstream.version` 和 `upstream.agent`。

仅所有者可用 `setAutomaticPatches`（`PUT /admin/site-upgrade/patches`）。读取 `getSiteUpgrade.patch_policy`，用其中的 `revision`（首次为 null）和 `hour_utc`（0–23 的整数为每天一小时窗口的 UTC 起点，null 关闭）提交。没有策略字段时请核对站点配置。该设置只覆盖已验收的稳定面板补丁。独立升级服务还需有效的更新包准入，不能借设置维护窗口绕过。`manual_reason` 说明手动处理原因，`patch_eligible` 表示当前推荐路径是否允许自动补丁，`receipt.automatic` 标识由维护窗口触发的任务。`receipt.reason` 是可选的脱敏失败码。遇到 `manual_database` 时需要人工检查数据库或 RPC 变更。`unknown` 状态下即使已有原因也须先核对实际流量。

## Refresh egresses

管理员读取的 `items` 按优先级返回，每项有 `id/name/enabled/paired/online/last_success_at`。写操作 `action=add` 需要唯一的 `name`，其他操作 `rotate/disable/enable/promote/remove` 需要设备 `id`。仅添加和重新配对返回一次性 `pairing.id/code/expires_at`，十分钟内有效。重新配对会断开旧设备并撤销旧凭据。成员可见的 URL 来源字段 `remote.refresh_route` 为只读的 `direct` 或 `cn`，不包含设备信息。

## 协议与客户端

节点状态使用 getNodeHealth（GET /api/v1/machines/{id}/nodes/{nodeId}/health）读取 Agent 上报与已保存的 DNS/证书证据，服务器须属于当前成员。按有效期和各层状态解释结果；本机自检不等于公网端到端连通。首版不提供中央连接探测 API。详见[Agent API文档](../../../docs/agent-usage.md)。

XHTTP高级参数可用xhttp_extra上传32 KiB内已知字段JSON。GET不回显内容，仅顶层xhttp_extra_configured；普通编辑省略保留，{}清除，完整对象替换，改传输移除。Agent只取服务端字段，Mihomo只支持VLESS且使用扁平xhttp-opts；独立下载和路径不能等价表达时明确拒绝。文件可能含headers凭证，勿写日志。字段与例子见[Agent API文档](../../../docs/agent-usage.md#xhttp高级参数2026-11-07)。

gRPC路径：grpc_service_name接受旧服务名或/friends/nested/Stream。仅自建可带|MultiStream服务器别名，省略则Agent派生独立多消息方法；来源只填客户端单消息路径。Mihomo可用绝对路径；sing-box仅服务名或/单段服务名/Tun，嵌套/自定义方法明确409，不静默改路。URI用serviceName、VMess分享JSON用path、Clash用grpc-opts.grpc-service-name。详细语法和取消/更新规则见[Agent API文档](../../../docs/agent-usage.md#grpc服务名与绝对路径2026-11-07)。

VLESS额外加密：自建settings.encryption省略为关闭，{}启用ML-KEM-768/native/1rtt/600秒；可选authentications（有序1–8项x25519/mlkem768）、mode（native/xorpub/random）、rtt、reuse_seconds/reuse_seconds_max和双侧padding。服务端生成并加密私钥，不上传decryption。普通编辑/受众调和保留密钥；改变认证链或关闭再启用换钥，之后刷新客户端订阅。来源只上传公开encryption描述符，URI/Clash可导入；Mihomo支持，sing-box明确409。0-RTT重载后首个旧票据请求可能失败，下次连接重新握手；默认1-RTT，不自动重放用户流量。字段边界和例子见打包的[Agent API文档](../../../docs/agent-usage.md#vless额外加密2026-11-07)。

Naive sources accept required username/password/SNI and udp=false by default. Set udp=true for UDP-over-TCP v2 on a supporting upstream. Import supports naive+https URI (optional single sni, quic=true/false and udp-over-tcp=true/false query parameters) and Base64 URI. Use subscription target=sing-box with a Naive-capable client. Managed Naive nodes require server_name and certificate_ref; independent member identities follow source sharing. Set optional quic=true on a source or managed node for HTTP/3; omission preserves HTTP/1.1 and HTTP/2. HTTP/3 uses UDP on the node port to forward TCP destinations. Managed nodes opt in with udp_over_tcp=true. The sing-box output uses udp_over_tcp={enabled:true,version:2}. Existing omitted fields preserve TCP-only behavior. Never convert Naive into a plain HTTP proxy. Unsupported protocols are excluded for the selected output target and reported in previews; a required source with no compatible node or an empty final result blocks output.

Persisted subscription defaults are clash-meta, sing-box or surge. For live output use client_targets on links and preview/full configuration requests. Full profiles include clash-meta, sing-box, surge and surge-mac. Node lists include stash, egern, shadowrocket (YAML), json (proxy array), surfboard, loon, quantumult-x, uri and v2ray (Base64 URI lines). The auto link detects the client at download time. Unknown clients and auto web exports use V2Ray unless a generic download asks for application/json. Configuration format values yaml, json, conf and txt use the yaml, json, conf and text fields respectively. Keep existing SDK v1 bundle/context/plan target=clash-meta for uploaded templates and scripts; the selected subscription target explicitly converts their reference-only plan. Protocols unsupported by the requested target are excluded before generation and listed in previews. A required source without compatible nodes or an empty final result blocks generation. Unsupported settings, transports or invalid template references still fail validation; never rewrite them to different connection behavior. Downloads and full configuration continue to enforce current source permissions and distribution limits.

## 服务器观测

机器在线快照接收接口：reportAgentPresence（POST /api/v1/agent/presence）仅接受机器凭证，不接受用户 API Key。必须先有对应 boot/sequence 的运行中心跳；上报完整当前节点/成员集合，不包含 IP 原文。请求限制与 90 秒新鲜度规则见 docs/agent-usage.md；此上报接口不用于读取在线用户；查询使用 getMachinePresence。

在线快照查询已提供 getMachinePresence（GET /api/v1/machines/{id}/presence），仅服务器所有者可读取。只在 state=current 时解释 items 中的 active_ips；stale/unavailable 不代表零在线。分页、采样覆盖和权限边界见 docs/agent-usage.md。

流量、在线成员和主机资源历史查询遇到 HTTP 409 `traffic_range_too_large` 时，缩短时间范围再查。需要完整覆盖时可按相邻时间段分次查询。

节点流量区间：getMachineTraffic（GET /api/v1/machines/{id}/traffic），由服务器所有者提供 node_id/from/to 查询参数。from/to 为毫秒 UTC，最多 24 小时。points 是采样区间增量，不是瞬时速率或精确窗口总量；按 epoch 分线、缺失点断线。详细口径见 docs/agent-usage.md。

在线历史：getPresenceHistory（GET /api/v1/machines/{id}/presence/history），仅服务器所有者可读取，from/to 为毫秒 UTC、最长 24 小时。省略 node_id 查看整机去重人数，指定则查看该节点；retained_from 之前无结果。null 表示当时没有该节点观测，不是零；历史不代表当前在线。不能跨重启或采样缺口连线。详见 docs/agent-usage.md。

证书元数据：getMachineCertificates（GET /api/v1/machines/{id}/certificates），仅服务器所有者可读取。分别检查 observation_state 和 validity；valid 不代表当前上报新鲜，更不代表公网 TLS 验证。local 信任库不等于普通客户端信任；certificate=null 表示未知。只读元数据，不提供私钥或证书下载。详见 docs/agent-usage.md。

检查节点解析：checkNodeDNS（POST /api/v1/machines/{id}/nodes/{nodeId}/dns-check），请求 {}，仅服务器所有者可调用。只能检查节点已保存的连接地址，不接受任意目标；12 次/分钟，429 按 Retry-After 重试。分别解释 A/AAAA，mode=literal 表示未查询 DNS；结果不证明节点连通或与期望入站 IP 一致。详见 docs/agent-usage.md。

## 来源与订阅

订阅 `quota.mode` 可选 `unlimited`、`once`、`monthly`。有限额时仅允许纯自建来源，`bytes` 为正十进制整数字节字符串，可附显示单位 `unit` 为 GB、GiB 或 B。每月另传 `reset_day`（1–31）和 `timezone`（IANA）。`expires_at` 为访问到期 Unix 秒或 null。`disclose_usage` 默认 false，仅控制向客户端披露自有机场套餐，不关闭订阅自身计量。

返回的 `usage` 包含 `period`、`reset_at`、`extra`、`limit`、`remaining`、实际流量 `up/down`、已用额度 `charged_up/charged_down` 和采样时间。关注 `partial`、`expired`、`exhausted`。服务器记录 `billing_direction` 为 unknown、in、out、both，只有 both 按 2×。机场记录 `traffic_account` 是合并同一账户读数的私有标识，勿填凭证。

`adjustSubscriptionQuota` 调用 POST /subscriptions/{id}/quota-adjustments，带当前 If-Match、稳定的 Idempotency-Key 和正文 `{period, bytes}`。按月追加下期清零，一次性永久增加。失败后先读取最新状态，不能将上期操作自动转入新周期。


普通 TLS 的 Trojan 来源节点可传 `udp`、`client_fingerprint` 和 `skip_cert_verify`。仅当可信来源明确要求跳过证书校验时才保留 `skip_cert_verify: true`，默认省略并校验证书。Reality 禁止跳过校验。导入 URI 时 `sni` 与 `peer` 同时非空需一致。Surge 使用默认客户端指纹，保留节点。

AnyTLS 来源节点支持可选的 `client_fingerprint`、`idle_session_check_interval`、`idle_session_timeout`（两项时间均为正整数秒）、`min_idle_session`（0–100）与布尔值 `tfo`。Mihomo 和 sing-box 可输出这些选项。Surge 和 Surge (macOS) 保留 TFO，使用默认客户端指纹和空闲会话设置。上述三项会话参数不影响节点导出，也不产生不兼容提示。直接提交 `subscription_text` 或订阅链接时，任何无效节点都会阻止整批导入。仅网页粘贴提供逐项检查和确认跳过。

编排版本上传已提供 createRecipe（POST /api/v1/recipes）、appendRecipeVersion（POST /api/v1/recipes/{id}/versions）、listRecipes（GET /api/v1/recipes）和 getRecipeVersion（GET /api/v1/recipes/{id}/versions/{version}）。有效成员可使用普通 Key 上传、读取与修改自己的模板或脚本。资产和来源按当前成员的实际访问权读取。两个 POST 都需要 Idempotency-Key；追加另需 If-Match，值为当前资产 revision 的带引号整数（不能用 version 或 latest_version 代替）。

创建 body 为 {name,bundle}，追加 body 为 bundle；bundle 包含 sdk_version:"1"、target:"clash-meta" 和 payload。JS payload 为 {kind:"script",language:"javascript",source}；分流模板推荐 {kind:"template",format:"yaml",source}，source 为保留 # 注释的 YAML 原文，也可传 format:"json" 和 JSON 原文。正文上限 64 KiB UTF-8，HTTP JSON 请求上限 512 KiB；TS 请在本地编译后再上传。返回 state=stored 只代表保存，不代表编译/语义验证、试运行、发布或应用。先读取 capabilities.script_sdk_versions，包含 "1" 时可试运行已上传的 JavaScript。代码内容可能含私人资料，避免打印完整正文或写入日志。

模板真实数据试运行：previewRecipeVersion（POST /api/v1/recipes/{id}/versions/{version}/preview），body 为 {inputs}，inputs 与订阅来源选择相同（source_id、required、selector）。普通 Key 使用成员本人的编排和当前可用来源。接受已保存的结构化 YAML 或 JSON 模板。站点开启 SCRIPT_EXECUTION_ENABLED=true 后，也接受默认导出 async build(ctx) 的 JavaScript，ctx 含 sdkVersion、target、nodes(ref/name/protocol)。返回值遵循 RecipePlan。执行预算包括 32 MiB WASM 硬上限、中断及 Promise 作业各 1000 次。script_busy 返回 503、Retry-After=1，可退避重试，recipe_script_failed 需修改代码或输入。返回 state=preview，只含安全节点引用/名称、组、规则及省略原因；distribution_checked=false 表示没有预留或验证 IP 分发名额，不保证下载时仍可用。结果使用安全节点摘要，试运行结束会复核权限。权限变化时重新读取输入后重试。 正文可通过 target 选择 clash-meta、sing-box 或 surge。试运行按该格式检查配置，incompatible 返回脱敏排除对象。

订阅使用单一分流方案。分流模板使用 template:{recipe_id,version}，JavaScript 使用 script:{recipe_id,version}，不可同时指定。创建时省略两者使用官方智能分流，更新时省略两者保留已选方案，两者都传 null 恢复官方方案。个人脚本需要 capabilities.script_sdk_versions 包含 "1"。升级前检查版本和用户授权。下载会在名额准入后使用获准节点重新执行脚本。详见 [订阅文档](../../../docs/subscriptions.md) 和 [脚本指南](recipes.md)。

以下本地检查命令需要完整 PalsProxy 仓库及已安装依赖；下载的 skill 本身不是 SDK 安装包。没有仓库时使用线上 preview API，勿运行未隔离的替代执行器。

仓库本地模板验证：`node packages/subscriptions/tools/template-check.ts template.yaml context.json`。context 只包含 sdkVersion:"1"、target:"clash-meta" 和安全 nodes(ref/name/protocol)，参见打包的 packages/subscriptions/examples/context.json。成功返回 local-preview/plan/settings，失败退出 1 并只返回错误码。禁止把真实凭证写入 fixture；本地结果没有线上授权、名额或连通性保证。验证后仍走上传、真实来源试运行及显式版本绑定，不自动应用。

本地脚本检查使用 `node apps/worker/tools/script-check.ts script.js context.json`，context 与模板命令相同。示例位于 packages/subscriptions/examples/recipe.js。执行器在 WASM 中运行默认导出的 build(context)，支持 Promise，外层子进程有 10 秒超时。退出 0 的 JSON 含 local-preview/plan/settings，退出 1 的 stderr 为稳定错误码。检查成功后按既有 API 上传、真实输入试运行及固定版本绑定流程继续。

系统资源历史通过 getResourceHistory（GET /api/v1/machines/{id}/resources/history）读取，仅服务器所有者可读取。from/to 为 UTC ISO 毫秒时间，最多 24 小时，按面板 received_at 查询左闭右开区间。保留窗口由 retained_from 指明。resources 或 cpu/memory 为 null 时保持未知，展示时在 boot_id 变化、序号缺失或超过 90 秒的间隔处断线。采样时间与面板接收时间分别保留，CPU 为采样区间平均比例，memory.used_percent 表示总量减可用量的比例。

有效成员可以用 Key 列出、创建和管理本人的普通订阅。创建后以返回的订阅 ID 调用 GET /subscriptions/{id}/link 取得默认链接。创建和完整更新时，所有选中的来源必须仍对本人可用。个人资产、额外链接及历史操作的要求见各自接口。

### 个人订阅记录

用户要求记录费用、流量额度或备注时，写入对应上游来源或自建服务器。个人订阅可组合多个来源，查看用量时分别读取各输入的上游报告及最近成功读取时间。

来源的成本与流量记录使用 updateSourceRecord，PUT /api/v1/sources/{id}/record，携带当前 If-Match，仅来源所有者可操作。请求为monthly_cost、currency、monthly_traffic_gb 和 notes 四字段对象；清空时金额/流量用 null、备注用空字符串并保留或明确指定币种。不通过修改分享设置来保存记录，不改变来源状态、节点或分发策略。

URL 来源创建可选 input_format:auto/clash/uri/base64-uri，省略为自动；不适用于手动来源。发现 updateSourceImportSettings 后，可通过 PUT /sources/{id}/import-settings 保存 {input_format}，需要来源所有者和来源 If-Match。更改格式或请求头会保存设置并立即触发重新导入。只调整周期不会新增抓取任务。成功前保留旧节点和上游 URL；响应不确定先 getSource 核对，不盲目重放。remote.input_format 为指定设置，remote.format 为最近成功实际格式，首次成功前后者可为 null。source_format_mismatch 不应自动改 auto 或忽略错误，应按用户意图核对格式再刷新。旧节点保留不等于可连。周期设置通过同一导入设置操作的 refresh_interval_seconds 字段保存，省略保留当前委托，null 关闭，3600/21600/43200/86400 选择周期并明确重新授权。会话委托退出登录后继续；Key 委托依赖原 Key 仍然有效及用户当前拥有来源，撤权或到期后须显式重新授权。所有者读取 remote.refresh 查看状态、预计检查时间、最近尝试与失败计数，字段缺失表示没有周期记录。实际启动受五分钟定时检查和队列影响。共享成员响应不含委托信息。URL 创建 API 同样接受 refresh_interval_seconds，省略默认 21600 秒，显式 null 为手动。首次同步照常排队，周期委托和来源原子保存，重复提交不会重建委托。创建页与导入设置页已支持周期选择；编辑默认保留当前设置，只有显式选择周期并保存才重新授权。

URL 创建、updateSourceImportSettings 与 updateSourceUpstream 可传 upstream_headers，仅 User-Agent/Accept/Authorization 三个规范名称，非空可打印 ASCII，最长分别 256/512/2048。省略保留，{} 清空，否则替换全部，不能把未返回的旧值补成空字符串。remote.header_names 只含名称，值永不读取/打印。跨源重定向移除全部自定义头，更换上游 origin 且原有头非空时，须按用户意图明确清空或重填，不能在 source_headers_origin_changed 后盲目把旧凭证发往新站点。成功导入前不保存替换 URL/头；失败保留原节点和设置。Authorization 按 origin 关联账户预算，合并时全部受影响的已有本地来源须属于当前成员；换头/清空不回收历史名额。不要把本站 Key、Cookie 或服务认证头当作上游凭证。

添加 URL 来源返回 201 表示来源已保存，不代表上游导入成功。检查 remote.sync 的 queued/running/succeeded/failed/cancelled；用 getSource 有界退避读取，确认成功且 nodes 非空后再选入订阅。首次 last_success_at/checked_at/format 可为 null。创建幂等重放返回原保存结果（可能仍是 queued），当前状态以 getSource 为准；失败不要重复创建，修正抓取服务/上游后携带当前 If-Match 调用 refreshSource。刷新失败保留上次有效快照，更换上游失败保留原 URL。任务执行前和提交时均复核原调用身份及来源归属；身份失效或来源变更会取消任务，重新读取后以有效凭证重试。此任务恢复机制不表示已支持周期刷新或通用后台任务 API。

创建来源可同时提供 distribution:{enabled,max_unique_ips,window_seconds}，与来源原子保存；省略保持关闭默认值。重复账户关联仍保留严格策略和 IP 历史，全部受影响的已有本地来源须属于当前成员；不得换凭证/新建来源规避。用 getSourceDistribution 查看实际共同生效策略。创建响应丢失时只重试相同正文和原 Idempotency-Key，更改内容前先核对来源库；原 URL 不回显、也不支持用空值读取或清除它，更换链接必须提供新 HTTPS URL 并成功同步。

邀请链接使用 `/#/join?invite=...`，兼容旧 `/#invite=...`。令牌仅作为秘密保管，勿写日志或工单。可通过公开的 inspectInvitation（POST /api/v1/auth/invitations/inspect，请求体 invitation）查看脱敏的圈子名、状态和有效期；此操作不消费邀请、不返回邮箱，也不授予成员资格。真正加入仍经 GitHub OAuth，并在完成时重新核验、单次消费。

查看某位成员的分享时，可使用 listSources 的 owner_id 查询参数，并按 next_cursor 翻页。返回内容仍限定为当前身份可见的来源。将来源加入已有订阅需要先读取当前输入与 revision，展示拟加入的来源并按用户意图保存，保留原输入和固定编排版本；不要用来源分享操作替代订阅编辑。

listSources 还支持 view=all/mine/friends/shared、q、kind、status。分类、名称搜索在分页前执行；后续 cursor 请求保留全部筛选，shared 只查询自己的正在分享来源。批量用于订阅通过既有输入数组完成，最多 50 个来源；先去重并保留已有输入，检查后再提交，不能把网页预选当作已保存。遇到 fields 字段错误按 path 修正输入；遇到 revision_conflict 先读取最新资源，保留草稿并核对，禁止盲目重试覆盖。

来源暂停、归档、恢复和删除使用 getSourceImpact → updateSourceLifecycle。先向用户展示引用数量和可读的个人订阅，其他成员只显示数量；提交 {action,impact_token} 及预览 revision 的 If-Match。pause_refresh/resume_refresh 只适用于 URL 来源，pause_distribution/resume_distribution 控制所有成员的后续分发；archive/restore 不重置独立暂停标记。delete 不能撤销且不删除别人的订阅，生成的自建来源须到服务器节点内管理。所有生命周期动作取消当前同步结果；正在发出的上游请求不保证中止。source_impact_changed 要重新核对影响，禁止自动刷新标记后重放危险操作。删除或重加不能清空原有账户名额；不要声称可回收已下载的第三方凭证，自建连接撤回以 Agent ACK 为准。

手动来源的所有者可用 renameSourceNodes 批量改名。先取 getSourceImpact，再用对应的 If-Match 和 impact_token 调用 PATCH /api/v1/sources/{id}/nodes，正文为 `{"renames":[{"id":"<节点 UUID>","name":"HK-01"}],"impact_token":"<来源影响令牌>"}`。每批 1–100 个不同的节点 ID，名称去除首尾空白后为 1–80 个字符。仅提交需要改名的节点，保留 ID、凭证和标注。

renameSourceNodes 可附带 rule，包含 find、replacement、regex、prefix、suffix。按 query 子串（忽略大小写）与 protocol 筛选，或用 only 数组限制到指定 name、protocol 与同名同协议的 occurrence（从 0 开始）。普通替换为字面量，正则使用 JavaScript 全局 Unicode 模式和捕获组。先替换再加前后缀并去掉首尾空白。仅在有超时保护的本地环境运行正则。

getSourceRenameRules 仅向来源所有者返回 revision 和 rules。粘贴更新时由调用者按顺序执行规则并提交最终名称。replaceSourceNodes 使用 PUT /api/v1/sources/{id}/nodes，发送 kind 为 imported_nodes、nodes、来源 impact_token 与 If-Match，可附带按原名索引的 upstream_groups 和 upstream_routes，名称有变化时用 upstream_names 保留一一对应的原名。仅明确删除规则才发送 clear_rename_rules 为 true。省略 kind 的普通整体替换只写指定节点。两者都会移除新列表中缺少的节点。

手动来源支持逐节点操作：createSourceNode 发送 {node}、来源 If-Match 和 Idempotency-Key；getSourceNode 只返回所有者的非密码设置。更新先 getSourceNodeImpact 核对全部/固定选择引用，再 updateSourceNode 发送 {node,impact_token} 与预览基线的 If-Match。node.password 省略才表示保留原值，空字符串/null 无效；不要把未返回的密码补成空值。改名保留 ID，连接变化会产生新 ID，检查响应 node_id，并提醒固定选择重新核对，不能代改他人的订阅。deleteSourceNode 使用 DELETE 与 JSON {impact_token}，删除最后节点会留下空来源；后续不能假定订阅仍有可用输出。新增幂等重放为原操作结果，当前状态用 getSource 复核。

getSourceHistory 用 next_cursor 翻页安全操作与同步结果，不从记录恢复秘密。自建来源通过 managed_machine_id 跳到服务器节点管理；节点管理须由当前服务器所有者执行。所有节点操作仍需当前服务器所有权，URL 来源的节点只读，不得用逐节点命令绕过上游同步。

getSourceUsage 仅来源所有者可查看。summary 是分页前全量汇总，包含自用，翻页不要重复相加；绑定、分发记录、授权途径和在线含义分开。authorization 显示当前 owner/circle/groups/none，is_excluded 不因暂停/归档而消失；access_reason 解释当前权限/来源状态。预算 budget 仅含账户关联去重的窗口计数与共同生效策略，自建来源为 null，原始 IP/账户身份/其他来源不返回。index_pending 统计可能不完整，full 仅说明新 IP 名额满，不能推断某成员实际 IP、是否受限或在线。分别保留响应与预算 observed_at；node_count=null 保持未知。旧实例字段缺失时按发现契约报告能力不可用，不补零。停止某人的分享复用下述预览/保存流程，暂停时也不需要先恢复来源。

只改分享范围时直接 saveSourceSharing，提交 {sharing,distribution:null} 和来源 revision 的 If-Match。改共用 IP 策略先预览受影响的账户及来源，再用返回的 proposal、preview_token 和原来源 revision 保存。策略使用自己的 revision。响应中断后先读取实际状态。

分组分享覆盖当前及未来有效成员。明确排除成员时保留原范围，把该成员加入 excluded_member_ids；取消全部分享时将范围设为 private。显式排除优先，多个有效分组取并集。预览人数只反映当前授权变化。

### 管理订阅链接

独立计量使用不同订阅，同一订阅的链接共用自建节点身份。重置访问凭证使用 resetSubscriptionCredentials，POST /subscriptions/{id}/credentials/reset，正文 {}，当前父版本 If-Match。重试使用原 Idempotency-Key。操作同时替换所有地址和自建节点凭证，保留用量和暂停状态。GET /subscriptions/{id} 的 managed_usage 返回节点内短编号、累计上下行、最后采样时间和执行状态。pending 或 unconfirmed 时不可宣称旧连接已断开。第三方节点需在上游撤销。

先发现 listSubscriptionLinks/createSubscriptionLink/renameSubscriptionLink/setSubscriptionLinkStatus/resetSubscriptionCredentials/getSubscriptionLinkSecret 能力。读取 /subscriptions/{id}/links 得到安全元数据和父订阅 revision。所有操作均检查父订阅属于当前成员。linkId 为 default 或返回的 UUID。

创建提交 label、当前父订阅 If-Match 和 Idempotency-Key。丢响应时保留原正文、版本与键重试，得到回执后再读列表，不能把旧回执状态当成当前状态。其他写动作使用当前父订阅 If-Match，冲突或丢响应先读当前列表再决定下一步，不自动再次重置地址。最多 50 条链接含默认，满额时重用或重命名已有链接。

仅在用户明确需要地址时领取 secret，响应含父订阅 revision 与有效 status。禁止在日志、公开文档或共享输出中打印地址。独立停用只影响对应链接；整份订阅暂停影响全部链接，恢复不会重新启用单独停用的链接。重置后所有客户端都需重新导入。last_download_at 只代表服务端最近成功分发记录，null 保持未知，不能推断在线或流量。所有链接共用来源名额，禁止把新增链接描述为增加设备额度。

listSubscriptions 使用 q/status/target 组合查询，先根据当前发现的目标填写 target，目前仅 clash-meta。q 为最多 80 字符的字面包含，% 和 _ 不作为通配符。分页时保持相同筛选并使用 next_cursor，修改筛选须清除 cursor。total 是授权范围内全部匹配数，不能把各页 total 相加或当作圈内总量。没有结果时检查筛选与当前资源归属。

订阅列表/详情的 base_node_count、base_generated_at 是上次成功保存配置后经过处理及输出验证的摘要。null/null 保持未知，不用 source_count 替代，也不为了补显示值自动保存订阅。成本、链接操作和动态下载不会更新此摘要；updated_at 与 base_generated_at 口径不同。需要刷新基础配置时，明确读取并检查当前输入，再按正常更新契约显式保存。

### 复制与删除订阅

发现 cloneSubscription/deleteSubscription 能力后，先读取原订阅及 revision，向用户说明影响。复制提交 {name}、原 If-Match 和稳定 Idempotency-Key，需要原订阅属于本人，且来源与绑定资产当前可用。副本保留输入/客户端/固定代码版本，为新的私有已启用订阅，只含新默认链接，成本记录为空。不要复制旧令牌。返回 201 后使用新 ID，领取本人副本的默认链接时使用 GET /subscriptions/{id}/link。遇到丢响应用原正文/键重试，并读取当前结果核实；原订阅已删除或回执失效时先查询列表，不能盲目再创建。

暂停通过 setSubscriptionStatus，确认影响全部链接，恢复保留单链接停用。删除前读当前名称、link_count 和 revision，说明所有链接及订阅配置/成本记录移除、来源与历史名额保留，再用 DELETE 和 If-Match 提交。冲突需重新读取并核对影响后再次确认。删除返回 Ok，重复 404 表示当前无可访问资源；未知结果先读详情核实。删除后本人会话、Key 和旧链接均不能继续访问该订阅，也不能重用旧创建回执恢复它。

### 节点输出别名

创建或完整更新订阅时，可在每项 inputs 中提供 output_aliases，将稳定节点 UUID 映射到 1–80 字符名称，最多 100 项。先读取可访问来源的节点 ID，保留原选择方式；设置别名不会选中节点。完整更新省略映射会清除已有别名，更新前读取当前配置并使用 If-Match。别名在模板或脚本前应用。导出时保留方括号，重名或与策略冲突时加序号。要给每个名称追加 8 位短 ID，在订阅的 routing 对象中设置 append_node_id 为 true，保留已有分流设置。默认关闭。未选中或不可用节点的别名不产生额外输出，来源内容保持原样。

### 保存前检查订阅选择

修改前读取订阅及当前可访问的来源元数据，比较来源增删、固定节点 ID、别名、必选设置和处理版本，向用户说明变化后按既定授权执行。来源元数据预览不执行脚本/模板或 IP 准入，不能当作最终下载清单；读取失败保留未知状态，不把旧缓存作为当前授权依据。未选中的固定 ID 不纳入，固定选择含已消失 ID 时由正式保存/下载校验决定必选失败或可选省略。没有独立的新“节点预览”写接口，读取不会保存草稿或占用分发名额。

逐节点比较时，让旧选择和新选择使用同一份当前来源元数据，以来源 ID 加节点 ID 作为身份。分别列出新增、移除、改名及不完整来源，避免按名字合并不同节点，避免把上游自动更新算成用户修改。该比较是脚本/模板前候选的变化，历史生成配置与最终下载仍按各自接口和授权语义处理。

自动节点规则使用 selector={mode:"rules",name_contains:"Tokyo",protocols:["ss"]}。name_contains 为最长 80 字符的普通包含文本，忽略大小写，以来源原名匹配；protocols 支持 ss/trojan，列表内 OR、与名称 AND，空条件不限制。保存与下载重新按当前来源匹配，别名不影响规则。必选来源零匹配返回 subscription_required_source，可选来源省略，全部为空返回 subscription_empty。all/fixed 继续可用；regions 和 tags 可选，值来自节点 metadata，组内 OR、组间 AND；未知不匹配指定值。

节点标注使用 updateSourceNodeMetadata，PUT /api/v1/sources/{id}/nodes/{nodeId}/metadata，正文 {region:"JP",tags:["fast"]}，读取最新来源 revision 后提供 If-Match 与稳定 Idempotency-Key。仅来源所有者可写。region 为两位地区代码或 null；tags 最多 10 个唯一标签、各 32 字符；{region:null,tags:[]} 清空。向用户说明会影响规则订阅，下游仍要显式保存选择规则。丢响应以相同正文和键重试，版本冲突重新读取核对，不能自动覆盖。标注为所有者维护的参考标签，禁止推定出口地理位置。刷新保留同一稳定身份标注；新连接身份保持未知。

成员目录 listMembers 支持 q（最多 80 字，昵称字面包含、ASCII 忽略大小写）和 group_id（有效分组 UUID），两者同时指定时取交集，筛选后再分页。未指定分组仍能浏览全部有效成员。公开目录按当前成员身份筛选；所有成员只可查看和管理自己创建的分组，含归档组。来源分享和管理员定向公告只能选择自己的有效分组，接收方看不到名单。翻页须保留原筛选，修改筛选后清空 cursor。

公开资料 updateMyProfile 接受 display_name 和可选 bio，bio 为最多 280 字的纯文本。省略 bio 保留原简介，空字符串显式清空；网页与有效 Key 共用本人资料更新服务。成员目录返回公开 bio，禁止把邮箱、凭证或私人配置写入公开简介。

## 成员与活动

成员目录的 groups 仅含调用者创建且目标成员已加入的有效分组 id/name。会话与所属成员的有效 Key 使用相同规则，按 group_id 翻页时保留相同筛选。后台成员响应继续使用独立契约。

成员目录 visible_share_count 是对当前身份可见的有效非私有来源总数，包含所有分页。查看对应列表使用 listSources 的 view=visible_shared 与 owner_id，翻页保留两者。不含私有、归档、删除或失去访问权的来源，暂停分发仍可发现，不表示可下载或在线。调用方获准读取成员目录时，分享数与当前成员在来源目录实际可见的分享一致。

### 成员头像

已绑定 GitHub 的成员使用只读的 avatar_url，由绑定的数字 ID 生成。无绑定或头像加载失败时可显示昵称首字。修改头像请前往 GitHub 个人设置，PATCH /me 只接受 display_name 与可选 bio。不要发送图片、头像地址或凭证给外部服务。

分组列表 member_preview 仅为至多三人的摘要，完整名单调用 listMembers 并传 group_id，继续翻页时保留该条件。Key 与会话读取相同的当前有效组员摘要。每位成员均可查看自己创建的有效组和归档组名单。

我的分享统计可调用 getSourceUsageSummaries（POST /api/v1/source-usage/summaries），先读取当前来源页，再传 sources: [{id, revision}]，1–50 个唯一来源。所列来源均须属于当前成员。409 时重读来源页再查询；不混合旧版本统计。summary 包含全量最近分发 last_distributed_at，null 表示无记录，budget 为账户窗口观测，自建来源为 null。不得把统计解释为代理在线或成员设备数。明细使用 getSourceUsage 分页。

getPublicMember（GET /api/v1/members/{id}）读取单个有效成员公开资料。会话和有效 Key 的可见字段、分组标签和分享数与 listMembers 一致。停用或不存在返回 404，不回退到管理接口查询私人资料。

自建来源的成本/流量 record 来自服务器，只读展示。服务器所有者通过 updateMachineRecord 维护，不要调用 updateSourceRecord。updateSource 的 record 可省略，元数据编辑省略该字段；自建来源传入不同 record 会返回 source_kind_mismatch，来源访问权不授予服务器管理权。

listMySessions（GET /api/v1/auth/sessions）仅使用本人浏览器会话认证，API Key 不适用。分页原样回传 next_cursor；只解释有效登录会话与当前标记，不推断在线设备或代理连接。不得把公开会话 ID 当凭证，勿记录 Cookie。revokeOtherSessions（POST /api/v1/auth/sessions/revoke-others）同样只接受近期浏览器会话，正文 {} 与 Idempotency-Key；不得尝试用 Key 替代或收集 Cookie。用户从账户页确认操作。响应丢失可由原会话用同一键重试，保留首次操作后新登录的会话；新操作需新键。reauthentication_required 需要用户重新登录。

listActivity 可用 object/resource_id/result/from/to 筛选本人事件，result 可选 recorded、failed、queued、cancelled、succeeded，筛选在分页前执行，from 包含、to 不包含，保持条件并原样传回 next_cursor。页面与 Key 均按当前成员本人读取。记录结果 recorded 表示事件已写入，不能据此推断节点健康或任务完成；failed/queued/cancelled/succeeded 依据具体事件。不要把事件 ID 当作凭证或资源 ID。

活动 target 是当前权限下的元数据引用，可为 null。以 kind/id/parent_id 选择业务读取操作，不把所有 resource_id 当来源或订阅 ID。读取时重新检查资源归属和当前分享，目标失权后不猜测名称或沿用已缓存私有名称。target.version 是当前可读资产版本，不代表事件发生时的版本。

同步终态记录使用任务 UUID 作为事件 id，resource_id 仍是来源 ID；按 resource_id 筛选来源全部操作，再按事件 id 定位任务。error_code 仅在当前有权读取该来源时返回，否则为 null；不得据此推断其他来源的状态。失败后先读取来源当前同步状态，确认配置或授权问题，再显式请求刷新，不能把历史失败当作当前失败或自动无限重试。

仅用于调试、不支持订阅绑定的组合试运行可对 schema_version=2 草案绑定模板调用 POST /recipes/{id}/versions/{version}/preview，body 为 {inputs,script:{recipe_id,version}}。需要两个资产和所有输入来源的读取权限。响应只含脱敏预览且 distribution_checked=false，不代表已应用或可分发。该模板绑定 script.nodes/script.groups/script.rules，不能把任意原生配置直接上传后期望透传。订阅已支持 template/script 分别固定版本，普通更新省略字段保留绑定、显式 null 清除；绑定可包含 params，省略整个绑定保留原参数；传 params={} 重置为该固定版本默认值。

## 分流方案与生成记录

内置处理使用 previewBuiltinSubscription（POST /api/v1/subscriptions/preview），body 为 {inputs}，沿用订阅 inputs 的节点筛选、输出别名和 required 设置。有效成员会话或 Key 可直接用当前可见的来源试运行，无需先创建订阅。不得传入 template/script；自定义处理使用上述资产版本接口。结果不含连接凭证、不保存订阅、不预留 IP 名额，distribution_checked=false。可选来源不可用见 omitted；必需来源不可用返回错误。试运行后若要应用，仍须显式调用创建或版本化更新订阅 API，并按最新权限重新校验。

试运行 diagnostics 是授权和筛选后的候选节点与本次输出之间的比较，包含 candidate_count/output_count、removed 安全节点信息、renamed 的 before/after 名称。不要解释成相对已保存订阅的历史增减，也不要将未纳入输出解释成节点离线或猜测脚本过滤原因。omitted 表示整个可选来源被跳过；source_unavailable 不区分不存在与失权。名称只能用当前授权读取结果，读取失败不得沿用缓存私有名称。

方案说明放在 payload.description（可选，非空，最多 2000 字符）。参数定义放在上传 payload.parameterDefinitions，每个参数可加 description（最多 400 字符）。label 和说明接受纯文本或同时包含 zh-CN 和 en 的对象。说明与定义随源码版本加密保存。资产版本 preview 可传 params；组合模板另传 script_params，对应 script 指定版本。支持 group 分组、字符串枚举 control:"region" 和受限 string/number/boolean/multiselect 定义（含默认值、必填、枚举及边界），不传任意 JSON Schema/远程引用。模板 source 中 parameter_bindings 当前仅能将参数名绑定到 mixed-port/allow-lan/log-level。参数错误返回 invalid_recipe_parameters 或输入格式错误，不自动降级到默认配置。订阅 template/script 绑定均可包含 params，自定义值经保存校验后用于下载；复制保留绑定和值。组合 preview 的 script 仅传 recipe_id/version，值单独放在 script_params，不把订阅绑定对象原样传入。不要将预览成功报告成参数已应用，仍须显式保存。参数不是秘密存储，不要传入凭证。


查看脱敏配置使用 previewSubscriptionConfiguration：POST /api/v1/subscriptions/{id}/configuration-preview，body 可指定 client_targets 中的 target。省略时使用已保存的默认格式。使用当前成员的 Key 查看本人订阅，服务端核对所选来源、绑定资产及固定版本。返回 redacted=true、distribution_checked=false；连接地址、端口与密码是替代值，不能作为客户端配置交付。generated_at 是本次生成时间，revision 是当前订阅修订，不是历史资产版本。不会保存订阅或占用分发名额；不能请求 redacted=false。客户端可在同一订阅链接加 ?target= 后接 client_targets 中的一项，同一凭证共用分发策略及计数。权限/版本冲突后先重新读取，不继续使用旧预览。 登录预览因协议不兼容而返回 409 时，查看 `error.incompatible` 中的排除节点名与协议，可更换 target。匿名下载错误不返回节点明细。


独立完整配置使用 getFullSubscriptionConfiguration：POST /api/v1/subscriptions/{id}/configuration，body 可指定与预览相同的 target，订阅须属于当前成员。按格式返回包含真实连接凭证的配置，redacted=false、distribution_checked=true；等同一次默认链接分发，受暂停、可信请求 IP、跨订阅账户名额及当前来源权限约束，获取仍检查当前来源访问和实际分发限制。先说明完整获取可能占名额及产生分发记录，按用户明确查看/下载任务执行；不要写入日志或提交到 Git，不自动公开分享。每次下载重新调用，不用旧产物绕过撤权。Key 在生成中撤权会拒绝返回。失败不要自动循环重试。

订阅配置历史：listSubscriptionHistory / getSubscriptionHistory 读取本人订阅的历史配置，不返回连接凭证或完整生成文件。分页原样传 next_cursor（十进制字符串），不要当 UUID；新记录通过刷新首屏获取。current_revision 是并发控制用订阅修订，current_configuration_revision 是当前配置快照修订，两者可能不同。baseline 仅表示升级后首次保存时捕获的旧配置，actor_id=null，不能声称是原始发布时间。历史恢复须使用下述预览和确认提交，不得把历史输入直接自动提交，也不要宣称可恢复已撤销来源的权限。

previewSubscriptionRestore：POST /subscriptions/{id}/history/{historyId}/restore-preview，正文 {}，只读。订阅及固定资产须属于当前成员，所选来源须当前可用。changes 是配置输入差异，validation=valid 不表示下载已获 IP 准入，blocked 保留配置阻断原因，并在 dependency_issues 列出所有经检查不可用的来源/节点选择与固定版本引用（kind/id/version，无私有资料）；先修复引用再刷新做完整配置校验，不把可用性检查视作脚本或分发已通过，其他鉴权/存储/并发问题仍按请求错误处理。不会改变订阅、历史、链接、暂停状态或记录；不得把预览成功报告为恢复成功。恢复使用下述独立提交 API，不自动用历史输入调用普通更新绕过确认流程。

restoreSubscription 已提供 API：先调用 previewSubscriptionRestore 向用户说明 current→historical 的差异与校验结果，在明确确认后以其 preview_token、current_revision（If-Match）和新 Idempotency-Key 提交 POST /subscriptions/{id}/history/{historyId}/restore。有效确认仅五分钟，绑定同一会话/Key；blocked 不发令牌。服务端复核订阅与固定资产的当前归属以及来源当前可用性。409 或依赖变化必须重新预览并再次确认，不自动换令牌重放。网络丢响应可用完全相同请求标识/正文/修订重试；成功结果为原动作回执，不代表它仍是当前配置。恢复保留链接、暂停标记和记录，不触发实际分发。不要记录确认令牌。网页也通过独立确认调用同一 API；按当前 capabilities/OpenAPI 发现能力。


listSubscriptionFailures：GET /subscriptions/{id}/failures，读取本人订阅，通过 next_cursor 分页。失败记录仅含安全错误代码，不能作为可恢复历史版本；确定失败保持原配置，已有链接仍受当前来源权限约束。网络未知结果不标成失败，没有记录不证明成功。更新失败应先重新读取订阅/依赖、检查冲突，再决定是否重新提交；恢复继续使用独立预览确认和同键重试流程。


listSubscriptionSourceUpdates：GET /subscriptions/{id}/source-updates，订阅须属于当前成员，所选来源须仍对本人可用。next_cursor 不透明，直接回传。结果是当前选中且仍可访问来源的同步任务（包含选入前记录），changes 是整个来源的新增/移除/改名数量，null 表示缺少前后快照或任务未成功。不能把同步成功报告为订阅重建完成、客户端已获取或连接成功。不得用此接口绕过分享授权读取旧快照。


listRecipes 可按 kind=template/script 筛选，next_cursor 原样回传。列表 target/sdk_version 是已接受 bundle 的声明，不代表运行成功；subscription_count 统计本人当前绑定任意版本的订阅，会话与 Key 均按当前成员本人统计。固定版本页面链接为 /recipes/{id}/versions/{version}；浏览或上传新版本不自动升级订阅绑定。

发现 listRecipeVersions 后使用 GET /recipes/{id}/versions 按 next_cursor 遍历固定版本，latest_version 是最新上传而非已应用版本。每行 subscription_count 只统计该版本当前可读订阅（含暂停）。发现 listRecipeDependencies 后使用 GET /recipes/{id}/dependencies，可加 version 筛选，按 next_cursor 读取全部绑定。会话和普通 Key 均读取本人依赖。依赖响应只有订阅名称、状态和版本引用，不含配置或凭证；读取/翻页不修改绑定。要换版本仍须显式预览并按当前 revision 更新订阅，不能自动升级所有依赖。

从资产应用到已有订阅时，先读取目标订阅当前 revision、inputs、template/script 和参数。使用所选方案替换原方案，保留来源筛选与别名。不同资产或版本的参数按新版本默认值重新检查，不能盲目复制旧版本参数。调用固定版本 preview 时带入目标订阅的全部实际输入和所选方案的参数；展示预览及替换对象后，按用户明确意图使用原 revision 的 If-Match 更新订阅。更新正文只含 name/target/inputs/template/script，不改链接、暂停或记录。预览成功不代表分发名额已检查。遇到冲突重新读取与预览；响应不确定先核对当前版本和参数，不自动重试写入或升级所有依赖订阅。

发现 getRecipeSharing/setRecipeSharing/listRecipeShares/getRecipeShare/copyRecipeShare 后，可操作朋友圈共享资产。发布前 GET /recipes/{id}/sharing 读取独立分享 revision，PUT 同路径 {published_version:固定版本} 并使用它的 If-Match；不要用上传 revision 替代分享 revision。先检查将公开的完整代码和参数定义，明确说明已有独立副本无法收回；新上传不会自动公开。published_version:null 只停止未来读取/复制。

读取共享目录 GET /recipe-shares，可传 kind，按 next_cursor 遍历当前已发布的版本。GET /recipe-shares/{id} 返回当前共享版本，私有 GET /recipes/{id}/versions/{version} 不因共享开放。复制使用 POST /recipe-shares/{id}/copies、{name,version}、share_revision 的 If-Match 及稳定 Idempotency-Key。副本默认私有/version=1，不含作者的订阅输入、来源绑定或链接；后续自行试运行并明确应用。响应丢失保留原正文/修订/幂等键核对，不能改名再次创建。作者撤回或共享修订变化时重新读取，不猜测旧版本仍可复制。

### 使用内置模板与脚本示例

站点规则由 `getRoutingRules`、`previewRoutingRules`、`updateRoutingRules` 管理。后两项要求管理员权限和当前版本的 If-Match。见[规则集工作流](recipes.md#built-in-rule-sets)。最新版官方智能分流可以在源码和复制接口附加 `?rules=active`，把当前站点数据固定在副本内。

1. `GET /api/v1/builtin-recipes?kind=template|script` 读取摘要；不传 kind 列出全部。会话和普通 Key 均可读取。
2. `GET /api/v1/builtin-recipes/{slug}/versions/{version}` 查看固定版本代码、参数和兼容说明。独立模板与需要脚本的草案绑定模板不能混用。
3. `POST /api/v1/builtin-recipes/{slug}/copies`，正文 `{name,version}`、Idempotency-Key。复制后的资产属于当前成员。同键重试不重复创建。
4. 返回私有资产 version=1 后，沿用既有试运行、预览与明确更新订阅步骤；复制本身不应用，也不创建订阅。内置代码更新通过新版本提供，不升级已有副本。

### 删除整个模板或脚本资产

先调用 `GET /api/v1/recipes/{id}/deletion` 检查全部版本、共享和订阅依赖。可读依赖由 `/recipes/{id}/dependencies` 查询；暂停订阅仍持有绑定。明确解除绑定、停止共享后重新检查，不自动替换版本或删除订阅。

明确确认后 `DELETE /api/v1/recipes/{id}`，If-Match 使用检查返回的 revision，并保留 Idempotency-Key。409 必须重新读取并核对；网络结果未知时保留原修订和同一个键核对。成功删除全部版本，返回 ok。原凭据仍有效且回执在有效期内时，可用相同请求核对。引用这些版本的旧配置无法恢复。此接口删除整个资产，不是单版本删除。

### 删除单个固定版本和继续上传

`GET /api/v1/recipes/{id}/versions/{version}/deletion` 检查选中版本的绑定/共享，以及是否还有其他版本。只解除目标版本的依赖，不影响其他版本的使用。最后一个版本请明确走整个资产删除，不能自动代做。

确认后 `DELETE /api/v1/recipes/{id}/versions/{version}`，带检查返回的资产 revision（If-Match）和 Idempotency-Key。成功返回 remaining_version，可用于打开仍存在的内容。未知结果同键核对；冲突重读并重新确认。

私有资产读取响应的 revision 用于并发控制，version 是当前代码版本，latest_version 是当前最高可用版本。删除也增长 revision，二者不再保证相等。追加上传必须重新取得 revision。已删除编号永不复用，使用 previous_version/next_version 或完整版本列表导航，禁止假定版本连续。删除不更新已有订阅绑定，历史引用失效需明确处理。

历史读取的 node_changes 表示与上次成功保存相比、经过筛选/别名/模板/脚本后的节点新增、移除和改名计数。null 表示没有可比较的旧输出，不等于零变化；三项均零也不保证规则或连接参数相同。它不是客户端下载或定时生成成功的证明，不调用完整配置接口来补造历史。

listSubscriptionGenerations：GET /subscriptions/{id}/generations，读取本人订阅，按 next_cursor 读取。pending/paused/succeeded/failed 是当前配置的最近自动检查状态，in_progress 表示有进行中的租约；事件仅在结果变化时记录，checked_at 仍会更新。成功只证明检查时可生成，不表示客户端已下载，也不检查或占用 IP 名额。刷新 GET 不会启动任务；主动检查使用 requestSubscriptionGeneration，不得调用完整配置下载来冒充检查。

requestSubscriptionGeneration：POST /subscriptions/{id}/generation-requests，空 JSON、If-Match=当前订阅 revision 和稳定 Idempotency-Key，订阅须属于当前成员。202 只表示请求被接受；用 listSubscriptionGenerations 查看 queued/in_progress 和最近检查结果（需要 read 权限）。结果不确定时保持同一正文、修订及 Key 重试，不换请求标识重复入队；409 时重新读取订阅再判断，429 等待提示的时间。暂停订阅先由用户明确恢复，不能为了检查自动恢复。每成员每分钟最多 3 个新请求，同键回执重放不重新执行。

## 节点与证书

### 单个自建节点的观察

`getMachineUsage` 和 `getMachinePresence` 可附加 `node_id=<uuid>`，服务端检查父服务器属于本人。筛选在服务端分页前执行，沿用 `next_cursor`，后续页保留相同 node_id；不要只过滤整机第一页。未匹配节点返回空 items，不能据此推断节点是否存在或无人使用。用量包含已归档节点的已接收累计，在线观察仍受整体配置、采样时效和运行状态约束。节点网页地址为 `/machines/{machineId}/nodes/{nodeId}`；它不额外授予权限，连接与证书页只反映已存设置和 Agent 已上报证书，不等于公网探测通过。

### 暂停和恢复自建节点

先用 listNodes 读取当前 node revision、machine_revision 和 paused。调用 `setNodeState`（PUT `/api/v1/machines/{id}/nodes/{nodeId}/state`），body 为 `{node_revision,paused:true|false}`，If-Match 为当前 machine_revision，服务器须属于当前成员。暂停保留配置、来源绑定和端口预留，并立即阻止后续分发；不等同归档。恢复仍按当前成员/分享权限配置。命令是版本保护的状态设置：响应丢失后先重新读取当前状态/修订，不把 409 当作执行失败后盲目反转状态。成功仅表示面板意图已保存。

以 getMachine 的新鲜心跳及 applied_revision=最新 desired_revision 判断配置确认。暂停时整机 running（还有其他节点）或 stopped（空节点配置）都可能是正确确认；旧修订、过期、failed/not_configured 不能当作确认。离线时旧连接可能继续，不能承诺操作瞬间终止远端代理。

### 归档节点的只读查看

`listNodes` 默认 `status=active`；历史清单传 `status=archived`，每页至多 100 条，使用 `next_cursor` 继续，并保留 status。单节点使用 `getNode`（GET `/api/v1/machines/{id}/nodes/{nodeId}`），当前或归档都可读取，仅父服务器所有者可读取。响应仅含安全配置摘要，不含成员密码。`archived_at` 非空时只读，不再调用编辑、暂停/恢复、归档命令；历史用量沿用 node_id 筛选。归档时间与历史记录不证明远端进程已经停止，不能把整机的当前版本/在线观察解释为归档节点状态。

### 服务器问题排查摘要

网页“需要关注”使用 getMachine、listNodes（当前节点）与 getMachineCertificates 的授权响应，不引入新的健康承诺。先核对控制上报时效及 desired/applied revision，再读取与节点 revision 一致的新鲜证书观察；缺失/过期上报为未知，不沿用旧证书的到期结论。7 天内到期提示人工检查证书部署。暂停意图必须有当前全量配置 ACK 才能称已确认；空节点组允许 stopped 确认。未发现这些问题不代表 DNS、握手或出口验证通过。任何读取失败都应报告无法判断，不能把缓存摘要当作当前结论。

### 服务器今日／本月收到的用量

`getMachineUsageSummary`（GET `/api/v1/machines/{id}/usage-summary`）仅服务器所有者可读取。返回 basis=received_deduplicated_deltas、timezone=UTC、observed_at、day/month 的 from/upload_bytes/download_bytes/total_bytes/batch_count。所有字节数是十进制字符串，应使用 BigInt，不转 Number 做精确求和。按面板接收时间归属周期，含补报、跨 epoch 增量及已归档节点，不等于实际发生时间、计费流量或手工额度。批次重放不重复累计。batch_count=0 时应说“此期间未收到上报”，不能推断无人使用；不要把逐人列表第一页相加充当全机汇总。当前 UTC 当日/月从起点统计至 observed_at，刷新后再使用新结果，读取失败不返回旧值为当前状态。

### 服务器清单中的节点数量

listMachines/getMachine 的 node_counts 包含 current（未归档，包含暂停）、paused（current 的子集）、archived。不是三组可相加的健康节点数量，也不是在线用户数。旧实例字段缺失时契约归一为 null，保持未知，不补 0。配置是否已应用仍比较当前 desired_revision 与新鲜 heartbeat；已配对并有匹配停止 ACK、且 current=paused 时可说明无待运行节点已停止。仅控制连接正常不说明代理可用。读取清单时服务端重查原 Key 的有效性及服务器归属，不能继续用旧资源列表判断读取权限。

### 搜索与筛选服务器

listMachines 支持 q（去空白后最多 80 字，名称字面子串）与 connection=all/pending/connected/stale/unknown/revoked。查询在当前所有权内先筛选再分页；继续翻页保留 q 和 connection，仅更新 cursor。% 与 _ 没有通配含义。状态按读取时的控制心跳接收时间判定：90 秒内为 connected，超过为 stale，缺失或未来接收时间为 unknown；pending/revoked 优先。connected 不代表内核、协议或出口可用。条件变化重新从第一页读；时间经过后可刷新以重新计算结果集，不用缓存清单判断当前访问权限。

### 预期解析地址核验

getNodeDNSExpectation：GET /api/v1/machines/{id}/nodes/{nodeId}/dns-expectation，仅服务器所有者可读取。setNodeDNSExpectation：PUT 同路径，由服务器所有者操作，If-Match 使用期望对象 revision（不是机器版本），Idempotency-Key 在响应丢失重试时保持不变。请求 {node_revision, ipv4, ipv6}，绑定当前节点版本，每族最多 16 个地址。先读取再编辑，409 后重新读取并让用户检查；不能用旧配置自动覆盖。地址由服务端规范化去重。一个地址族留空表示预期该族无记录；两族都空则关闭比较。match/mismatch 仅在当前版本与有效 DNS 观测窗口内成立；needs_review 需要重新确认预期地址，unavailable 需要重新检查 DNS。missing/unexpected 解释缺失或多余记录，不代表节点协议可用。此命令只保存核验基准，不修改 DNS 提供商、运行配置或订阅源。

### DNS 授权凭证（当前 API 已实现）

在具体节点连接流程中使用；这是所有者私有的供应商授权，不是成员共享资源，也不授予服务器运维权。普通 Key 可通过 listDNSConnections/getDNSConnection/createDNSConnection/rotateDNSConnection/revokeDNSConnection 管理本人拥有的 DNS 连接。创建的连接属于当前成员；读取和修改已有连接时重验其归属。

POST /api/v1/dns-connections 输入 {name,provider:"cloudflare",zone_id,zone_name,names,token}；names 为此 zone 内允许使用的完整名称，规范为小写去重。token 为只写秘密，不回显、不放入 URL/终端日志/会话记录。返回 {id}，随后 GET 同 ID 获取安全摘要。创建仅保存加密授权，verification=not_checked，不表示已验证供应商可读/可写或 DNS 已生效。当前每人最多 20 个有效连接，列表使用 next_cursor 分页。

PUT /api/v1/dns-connections/{id}/credential 输入 {token}，If-Match 使用连接 revision。POST /api/v1/dns-connections/{id}/revoke 输入 {}，同样带 If-Match。三种写操作都要求 Idempotency-Key，响应丢失时保持原键和原正文重试；修改正文换键前先读取当前状态。409 重新读取并让用户检查，不盲目覆盖。轮换只替换 token，zone/允许名称不隐式变化。撤销清除本地密文并使新使用失败，不删除已有 DNS 记录，也不会去 Cloudflare 撤销原 token；需要彻底撤销供应商令牌时用户在供应商处处理。撤销回执可重试，旧创建/轮换回执在撤销后不可恢复凭证。

初次绑定、已有绑定变更、独立解绑与替换授权恢复使用下节列出的正式接口，不通过自造 endpoint 使用。公开接口从不返回解密 token。

### 节点初次 DNS 托管预览

previewNodeDNSBinding：POST `/api/v1/machines/{id}/nodes/{nodeId}/dns-preview`，输入 `{node_revision,connection_id,connection_revision,ipv4,ipv6,ttl}`。先读取节点与 DNS 授权的当前版本；服务端检查服务器和 DNS 连接都属于当前成员。无需 If-Match 或 Idempotency-Key；每次请求会重新观察供应商，受每用户每分钟 6 次限流。只读外部 DNS，保存本地最新预览，不执行绑定或记录变更。

mode=initial_binding；地址至少一个、每族最多 16 条，ttl=1 或 60–86400。域名取节点当前配置，不接受 host、managed 或任意记录所有权。state=blocked 时向用户解释 conflicts，不尝试覆盖已有记录；state=changes 仅说明拟创建哪些 DNS-only A/AAAA，不能称已经配置成功。五分钟有效期和节点/授权版本均须保持有效。

getNodeDNSPreview：GET 同路径，服务器与 DNS 连接均须属于当前成员。读取最近一份预览，409 表示版本或期限失效，应重新读取节点/授权后生成；404 表示没有可访问预览，不回显缓存旧结果。响应丢失可先 GET；重新 POST 会生成新预览而非重放旧检查。用户已明确授权记录变更后，可通过下节确认 API 执行；预览本身不授权写入。不自行用供应商 token 绕过面板，也不把预览接入普通订阅生成。

### 确认初次 DNS 托管及恢复

confirmNodeDNS：POST `/api/v1/machines/{id}/nodes/{nodeId}/dns-operation`，正文 `{preview_id}`，必须带 Idempotency-Key。使用当前节点最近一次未过期、无冲突的预览；仅提交用户已授权的记录变更。服务器和 DNS 连接须均属于当前成员。操作与加密回执在同一事务保存，然后执行；返回安全状态，不返回 token、内部意图或供应商记录快照。

响应超时/丢失时保持原请求键与正文重试，或先 GET 同路径（getNodeDNSOperation，服务器与 DNS 连接均须属于当前成员）查询 `{operation}`。无可见操作为 null；响应中的 id 对应持久操作，幂等重试返回同一个 id 的当前状态。不要换请求键创建另一份意图来绕过域名占用。confirmed 只表示供应商记录与意图一致，仍须独立检查公共解析和节点连通。

retryNodeDNSOperation：POST `/api/v1/machines/{id}/nodes/{nodeId}/dns-operation/{operationId}/retry`，正文 `{}`，If-Match 使用操作 revision。prepared 在重新核验当前授权、预览和供应商快照后最多提交一次；submitting/unconfirmed/conflict 只读取恢复、不再次写入。confirmed/cancelled 返回终结状态。409 先 GET 刷新，不能凭旧版本强行继续。此接口不要求 Idempotency-Key，安全重试依靠持久状态和版本条件，每次仍应读取当前 revision。非终结执行/恢复每用户最多 6 次/分钟。

cancelNodeDNSOperation：POST `.../{operationId}/cancel`，正文 `{}`，If-Match 为操作 revision，另带 Idempotency-Key。只能取消 prepared；撤销/轮换授权或修改节点后，仍可在当前对象管理权限下取消尚未提交的操作。submitting、unconfirmed 或 conflict 不能取消或通过超时释放占用；缺失记录不能证明外部写入没有发生。

凭证轮换/撤销后的未确认操作可用 recoverNodeDNSOperation：先 GET 当前操作状态，仅 submitting/unconfirmed/conflict 可处理；以 If-Match 提交 connection_id 和 connection_revision，明确选择同区域同域名的当前有效授权。需要原操作和替代连接的显式 Key 资源权限；只读取原记录，绝不重发。丢响应先 GET 状态再使用当前版本核对，不清锁。成功绑定使用替代连接，原操作意图/版本证据不变。独立解绑和绑定更新/删除 API 已实现，按下节先预览再确认。网站已在节点连接页接入预览确认、未提交取消与结果核对，复用同一 API。

节点归档前调用 getNodeArchiveImpact（服务器须属于当前成员）。有 dns_operation_pending 时先在节点连接页取消未提交操作或核对提交结果，不尝试绕过；retained_dns_records>0 时向用户明确说明将解除活动绑定、保留外部 DNS 及历史证据，获知此保留选择后 archiveNode 正文增加 retain_dns_records:true。使用当前 node_revision 和机器 If-Match。没有绑定时仍可省略保留字段。归档不等于删除记录或远端进程停止，事务会重查影响，409 重新读取，不直接循环重试。

getNodeDNSBinding 返回 active 和 latest_detached（最近一次解绑或已确认删除，依 reason 区分）；只返回当前成员拥有的服务器与 DNS 连接。归档后活动绑定为空，历史继续可读，本地授权撤销不删除历史。快照不证明当前服务商记录、DNS 传播或节点健康；不能根据旧快照直接发删除请求。绑定更新/删除按下节使用正式预览与确认，不直接重放快照。

活动节点解绑使用 detachNodeDNSBinding：先 getNodeDNSBinding 展示 active 的域名和记录，明确仅解除管理、不删除外部 DNS、不停止节点。确认后 POST /machines/{id}/nodes/{nodeId}/dns-binding/detach，正文 operation_id 为所展示 active.operation_id、retain_dns_records:true；If-Match 使用 active.revision，必须有 Idempotency-Key。服务器和实际 DNS 连接均须属于当前成员。未知结果保留原键/原体/原版本重试；已知权限或版本变化先刷新，不自动解绑新绑定。有未完成操作时先处理结果。解绑后的旧记录仍会阻断新预览，不自行删除或接管；原地更新与删除按下节预览并明确确认。

DNS 操作响应 kind 为 create/update/delete；GET 状态、retry、cancel 和 recover 已支持这些持久操作类型，使用同一作用域/版本规则。confirmNodeDNS 仍仅用于初次创建，更新/删除使用下节的 confirmNodeDNSMutation。delete confirmed 的记录数为 0，代表托管记录缺席及历史已保存，不是创建空绑定。GET 初次预览返回 consumed=true 时不要重新确认；原 prepared 操作仍可按原 ID 继续。替换授权核对成功后活动绑定使用新连接，原操作意图不变。latest_detached.reason=deleted 表示删除前快照，manual/node_archived 表示仅解绑；updated 版本历史不会伪装成解绑。

已有绑定变更：先 GET 绑定、节点和 connection 当前版本。POST `/api/v1/machines/{id}/nodes/{nodeId}/dns-mutation-preview`，携 binding_operation_id/binding_revision/node_revision/connection_id/connection_revision；update 另带 ipv4/ipv6/ttl（至少一个地址），delete 不带地址。GET 同路径读取最新预览；过期/版本变化 409 后重新检查，consumed=true 不作新确认。展示 before/after 和冲突；blocked/unchanged 不确认。用户确认后 POST `/api/v1/machines/{id}/nodes/{nodeId}/dns-mutation`，正文 `{preview_id,action}`，delete 必须另带 `acknowledge_dns_deletion:true`，并带稳定 Idempotency-Key。明确说明删除可能影响依赖该域名的客户端，不会停止服务器或立即清空公网缓存。预览固定全部版本，确认不另需 If-Match。响应为 DNSOperation；丢响应保留相同键/体重试或读取最新操作，之后用原操作的 retry/recover/cancel。不要用新确认请求核对旧操作。预览、确认和读取均检查服务器与 DNS 连接属于当前成员。

网页已在活动绑定卡片接入更新/删除/解绑；更新和删除先检查差异，删除显式勾选影响。prepared 操作可从状态区继续确认原操作；API agent 同样读取原预览/当前 revision 后 retry，不用新 preview/confirm 代替恢复。确认未知结果保留原 Idempotency-Key 和正文；返回状态后只核对已提交操作。


节点配置更新不应阻断成员撤权或使已提交 DNS 操作永久无法核对。prepared 仍绑定精确节点版本，版本变化后只能取消并重新预览；submitting/unconfirmed/conflict 允许当前节点版本高于原版本，只读核查原域名/原意图。所有者、有效身份、DNS 授权版本、区域/域名和绑定 CAS 仍在提交时复核。成功后保存原操作版本的绑定快照，不覆盖当前节点配置，不重发外部写入。替换授权按原操作域名选择，而非新节点域名。

读取服务器证书与节点健康时检查 reload_state。retained_previous 表示新证书未部署；引导检查本机证书、私钥和续期任务，通过后再次读取新鲜指纹。不要上传私钥、关闭 TLS 校验或将旧证书回退解释为续期成功。自动 ACME 签发沿用下述已发现的自动证书流程，状态上报本身不触发签发。

机器证书领取目录与详情属于 machine 认证 API，普通成员 API Key 不可替代机器凭证。取得证书不代表 Agent 已保存或加载；managed 可由操作员通过 issued_certificate_ca 显式开启自动接收，awaiting_deployment 只表示保存成功，须继续核对部署选择与新鲜 loading 观测。不要在对话或日志输出证书原始响应，更不要上传节点私钥。

机器接收回执 `ackAgentCertificateReceived`（POST `/api/v1/agent/issued-certificates/{taskId}/received`）仅使用 machine 认证。body 为 request_id、csr_sha256、fingerprint_sha256；只在 Agent 原私钥/当前信任链验证并保存后发送。重复回执保留首次接收时间，不代表监听器已加载。部署选择与加载查询见下文；只有当前匹配的 loading 观测才能说明 Agent 已加载。

证书部署选择：getCertificateDeployment / selectCertificateDeployment 使用 `/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/deployment` 的 GET/POST。GET 和 POST 均检查服务器与 DNS 连接属于当前成员。POST 无正文、If-Match 使用机器版本；原请求重试只返回历史部署意图，不重新激活或增加配置版本。received_at 是接收事实，deployment.selected/configuration_current 是选择与版本匹配，不是实际加载 ACK；不可据此报告部署成功。

加载确认：getCertificateDeployment 的 loading 是当前观测，state 为 loaded/stale/unavailable。loaded 只表示当前 Agent 成功加载且上报与原任务/CSR/证书指纹及运行版本匹配，非公网握手验证。sampled_at 和 valid_until 标示新鲜度；过期、重启或配置变化后不得沿用 loaded。deployment.selected 和 received_at 仍不能替代 loading。

cancelCertificateTask 可在未提交外部订单前取消；已提交订单仅在原 CA 授权确认终态失败、TXT 清理确认完成且未进入签发时释放。使用任务版本 If-Match，重复原版本请求保持历史与版本；超时/未知结果/任务过期不代表可安全释放。不得通过新建任务绕过原订单或 DNS 清理核对。

getCertificateProgress（GET `/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/progress`）只读汇总原任务进度，服务器与 DNS 连接均须属于当前成员。phase 是用户阶段，attention 指明待处理原因，unresolved_external 独立标记外部结果待核对，cleanup 是清理事实而非清理授权。GET 不启动/重试订单、DNS 或签发；不能仅据 phase=preparing/issuing 推断后台已运行；自动任务另读取 workflow 状态。loaded 仅是仍有效的匹配 Agent 观测，按 loading.valid_until 及时降级。

## 邀请与站点管理

邀请链接恢复：revealInvitation（POST /api/v1/invitations/{id}/reveal，body {}）普通 Key 与网页登录均可恢复本人创建的邀请。浏览器会话需要十分钟内认证。邀请未使用/未撤销/未过期、原加密创建回执在 24 小时内才可恢复原链接；恢复不延长任何期限。自动化创建遇到丢响应时，也可使用原 Key、原请求正文和原 Idempotency-Key 重试 createInvitation；不得换请求标识盲目重复创建。恢复不可用时先让用户检查并撤销旧邀请，再明确创建新邀请。链接只经安全渠道交付，不记录或公开。

站点设置 updateSite：PATCH /api/v1/admin/site 要求当前管理角色和 If-Match。body 必填 site_name，可选 description（500字符）、help_url（HTTPS或空）、default_language（zh-CN/en）、timezone（有效IANA时区）。省略新字段保留原值；显式空字符串清除介绍/帮助。GET 同接口读取 revision 与当前设置。先展示影响再保存，冲突重新读取而非盲目覆盖。system/status 只返回公开站点偏好，不含管理秘密。

管理概览与审计：GET /api/v1/admin/overview 返回带 sampled_at 的实际计数，不代表节点健康。GET /api/v1/admin/audit 需要当前 owner/admin 角色，只读，不提供导出权限。可组合 object、resource_id、actor_id(UUID)、result(recorded/failed/queued/cancelled/succeeded)、from/to(UTC，左闭右开)和 cursor；每页最多50条，使用 next_cursor 继续。个人 /activity 仍只读本人记录，不因管理角色扩大。审计不返回资源配置/凭证/邮箱；request_id 来自实际 HTTP 上下文，历史或尚未接入的写入路径为 null，不得用事件ID替代或推测。result 是事件记录结果，不是任务当前状态。

注册与访问：GET /api/v1/admin/access 需当前管理身份，PATCH 同路径需当前 owner 角色和 If-Match。浏览器另需10分钟内认证；owner Key可自动化，不能关闭最后一个实际可用的owner登录方式。输入字段为 invitations_enabled、invitation_days(1–30)、member_limit(1–1000)、session_days(1–90)、key_days(定期密钥的天数上限，1–365)、member_invitations、password_allowed、github_allowed；环境开关为硬上界。期限仅影响新建凭证；关闭登录方式立即废止对应旧会话，重新开启不恢复旧会话。变更前说明成员准入/凭证影响，冲突后重新读取，不盲目覆盖。

创建密钥需要用户使用近期验证的浏览器会话。expires_in_days 必填，可选 1 到 key_days 天，明确选择永不过期时传 null，返回 expires_at=null。不要在聊天中索取密钥。

GET /api/v1/me/access 返回本人 can_invite、invitation_days、key_days（有效会话或 Key）。有效 Key 沿用所属成员当前的邀请管理权限。普通成员仅在站点允许时创建自己的邀请，可查看/撤销自己的历史邀请，不获得其他成员邀请信息。恢复邀请链接仍需创建者近期浏览器认证；自动化应在创建时安全保存返回链接，或以原幂等请求恢复。成员名额由接受邀请的事务检查，未使用邀请不预占名额。

站内公告：GET /api/v1/notices 仅返回当前成员可见的已发布正文，GET /api/v1/admin/notices 与写操作需当前管理角色。POST /api/v1/admin/notices 携带 Idempotency-Key 创建草稿，输入 title、body（纯文本，最多3000字符）、audience（all/groups）、group_ids（all时为空，groups时为公告创建者自己的有效分组）。分组公告限创建者管理，全体公告可由管理员共同管理。PATCH /api/v1/admin/notices/{id} 携带 If-Match 编辑未发布公告；POST 同资源 /publish 或 /withdraw 携带 If-Match 和空对象完成发布或撤下。保存不发布，已发布内容须先撤下再编辑。遇到版本冲突重新读取并确认，不能盲目覆盖；创建幂等回执仅在首版草稿且创建者仍有权限时恢复。此功能不发送邮件或站外消息，无预约发布能力。

用量与限制：GET /api/v1/admin/limits 返回 policy、sampled_at 和 usage，需要当前管理身份。PATCH 同路径提交全部九个策略字段与当前 If-Match；降低限制前说明影响，冲突重新读取，不盲目覆盖。字段为 sources_per_member、subscriptions_per_member、refresh_minutes、concurrent_builds、daily_builds、daily_fetches、daily_scripts、daily_requests、content_bytes；范围以OpenAPI为准，content_bytes为字节。每日次数按UTC日记录已准入尝试，失败不退款；来源/订阅暂停或归档仍占数量。内容存储是加密快照、资产版本及订阅产物/历史的实际字节，不是Cloudflare账单容量。降低不删除资源或取消已领取任务。请求预算不阻断登录和管理恢复；usage_budget_exceeded按Retry-After等待或经授权提高预算。来源 sync.eligible_at 表示自动刷新最早可执行的时间。所有者手动刷新可以立即尝试，复用已排队的任务。


Hysteria2混淆使用现有节点创建/更新API。自建节点的settings.obfs_enabled控制Salamander，密码由面板生成并私密下发；普通编辑保留，关闭并保存后再次开启会生成新密码，客户端需刷新订阅。用户API不接收自建obfs_password。手动来源节点使用obfs_enabled与obfs_password，首次启用必须提供密码；单节点编辑省略密码表示保留已有值，关闭会移除。GET节点设置及脱敏预览保持密码隐藏。导入URI/Clash要求salamander与密码成对出现，其他混淆算法拒绝。继续检查当前资源归属、版本与影响确认，不增加独立混淆资源。

Hysteria v1也支持obfs_enabled。自建节点复用自动生成、私密保存、普通编辑保留和关闭后重新启用换新的策略；手动来源采用同一obfs_password字段。v1链接使用obfs=xplus与obfsParam，Mihomo/Clash使用obfs密码字段。v2继续使用Salamander对应格式。普通节点读取与预览隐藏密码，单节点编辑留空保留；跳端口仍未开放。

Managed Mieru ranges: optional `settings.listen_port_end` and `settings.server_port_end` extend `port` and `server_port` inclusively. Omission keeps a single port. Both ranges must have equal length, up to 64 ports per node. Configure the complete firewall/NAT mapping separately; the API does not modify it. Subscription output uses the published `port_range`. Range changes use the existing node update and revision checks, preserving per-member identities.

### Reusable source aliases

Set optional `inputs[].source_alias` when uploading reusable logic that selects particular input sources. Aliases must start with an ASCII letter, contain only letters/digits/underscore/hyphen, be at most 48 characters, and be unique within the input list. A v1 YAML or JSON template can use `{ "kind": "nodes", "source_alias": "daily" }`; scripts can read optional `ctx.nodes[].source_alias`. Missing template bindings fail closed. Keep the real `source_id` and current authorization; an alias grants no access. Preview with the same input bindings before explicitly saving. Ordinary subscriptions need no aliases; `output_aliases` separately renames nodes.

本地 `script:check` / `template:check` 的 context fixture 支持共享契约声明的全部节点协议，节点仅需 ref（source_id:node_id）、name、protocol 及可选 source_alias，不需要连接地址或密码。同一来源的 alias 必须一致，不同来源不可复用 alias；本地计划测试不代表真实协议连通性验证。


ECH配置复用既有来源/节点操作，具体字段和保留/换钥语义见references/workflow.md与docs/agent-usage.md的ECH章节；读取实时OpenAPI并保持机器/节点版本，不把服务端密钥发送给普通 API。

数据库写入保护：getDatabaseBudget（GET /api/v1/admin/database-budget）需要当前管理身份，返回本项目启用后的UTC日ordinary/recovery/retention预算、spent/held/tripped；不是Cloudflare余额，当前管理请求未结算。database_write_budget_exceeded按Retry-After退避，不循环建新任务或重放未知外部写入。database_budget_unavailable/database_configuration_invalid检查部署绑定/参数，不绕过保护。Supabase 默认关闭 D1 预算保护。配对容量以 GET /api/v1/machines/capacity 为准，recommended_max_agents 为 null 表示没有配置上限。
