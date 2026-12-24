# Agent 用量接收与补报

## 服务器套餐与校准

在「自建服务器」列表查看本期预计用量、剩余流量和月费。未设额度时，只展示本月代理流量，点「设置月流量额度」进入服务器设置。月流量用十进制 GB，默认每月 1 日 00:00 UTC 重置，遇到短月取最后一天。

1. 对照服务商面板，在列表或服务器的成员用量页点「校准」。选择已用或剩余流量，直接填写本期读数，无需手动乘倍率。超出套餐上限时请填已用量。
2. 保存后以该读数为起点，按面板记录时间累计之后的代理流量。双向计费按 2× 估算，其他方向按 1×。例如校准为已用 30 GB，之后双向节点传输 1 GB，预计已用 32 GB。补报有延迟，协议开销、其他服务的流量也可能造成差异。以服务商面板为准。
3. 再次校准会替换原读数。「清除校准」恢复按本期全部代理流量和当前倍率估算。跨期、取消额度、修改重置日或计费方向后，旧校准失效。缺少本期记录且未校准时，剩余流量未知。
4. 只有服务器所有者可以查看和修改校准。服务器估算仅供参考，不会停机，也不修改成员流量、订阅已用额度或客户端统计。订阅与服务器各按自己的周期重置。

## 订阅额度的时间边界

服务器用量页按面板记录时间统计实际代理流量。订阅额度使用 Agent 计数段的 UTC 采样时间。两者不应重复相加。详情见[订阅限额](subscriptions.md#订阅限额与客户端流量)。

1. 面板把每台机器的计费方向变更记入版本历史，向 Agent 下发 `meter_revision` 和生效中的月度边界 `meter_boundaries`。未设置方向时按 1×，双向按 2×。
2. Agent 在边界或配置变化时将旧段最后一次累计值写入持久队列，再换新段、重设计数基线。仍获授权的会话保持连接。面板未下发计费版本时不发送 `control_revision`，便于先升级 Agent。
3. 同一计数段使用同一计费版本。账本按订阅和节点累计高水位，只将新增流量计入额度，旧段补报沿用旧倍率。跨月重算按计数段首个已知采样归属，未能切段的跨期数据标出覆盖不足。
4. 额度耗尽或恢复会推动相关机器更新授权。检查最新采样时间、计数段、应用版本和实际连接。节点离线或上报积压时，面板和实际断连可能不同步。

## 在面板查看

打开「自建服务器」，点服务器名称查看运行概览、最近心跳，以及今日和本月的代理流量。点该行的「运行监控」直接看趋势。也可以从代理入口详情点「查看完整监控」，自动选中这个入口。

在运行监控中，流量图显示单个入口的区间平均速率，在线成员可选单个入口或整机去重，主机资源始终按整台服务器显示。点击页首的服务器名称，在下拉菜单中直接切换。服务器较多时，可以输入名称搜索。切换后保留指标和最近 1、6 或 24 小时的选择，重新确定入口。图例列出最近有效值。查看某一时段时，悬停读数或展开采样数据表。页面顶部的「刷新状态」更新服务器状态，「刷新图表」重新读取当前时间范围。如果提示监控数据量过大，将最近 24 小时改为最近 6 小时或 1 小时。

「成员用量」可按成员和入口筛选，下方的订阅明细列出每个订阅在该入口的用量。自己的订阅可见名称，其他成员的订阅只显示入口内稳定的短编号。下方的累计流量包含历史周期与归档入口。今日和本月按 UTC 接收时间统计，离线补报可能跨日。订阅明细已经算在成员总量里，不能再加一次。

同一订阅的不同下载链接共用节点身份，多人共用无法拆分。希望单独记账时，请分别创建订阅。重置访问凭证保留历史用量，作废旧链接和旧节点凭证，节点端以 Agent 确认版本为准。旧成员流量没有订阅归属时只保留成员统计，不能倒推。

心跳反映面板与 Agent 的联系。遇到超时，先检查最近一次上报时间和系统服务，再通过客户端单独验证连接。已在运行的节点遇到可重试的控制请求错误会保留监听，但无法即时收到撤权。离线冷启动无法恢复授权，排查期间请勿贸然重启。

## 查看 Agent 日志

打开「自建服务器 → 选择服务器 → Agent 日志」。排查断连可以[查询本地详细日志](#查询本地详细日志)。「最近运行日志」显示上次心跳带回的启动、配置同步、入口监听、证书任务和用量重试摘要。面板上的人工操作另见「操作记录」。只有服务器所有者能读日志，分享入口不会分享服务器日志。

默认每分钟同步一次，页面打开时每 15 秒检查一次面板数据。「刷新状态」立即重读面板，无法强制离线服务器上报。先看最近心跳时间。事件时间来自服务器时钟。运行摘要会合并连续相同的事件，每个进程最多保留最近 12 条。断线期间的摘要要等下次成功上报才能看到，重启后重新计数。

新版一键安装会自动更新 Agent，日志页显示最后上报的运行版本、本站目标版本、自动更新状态和最近更新结果。目标版本取自面板分发清单，可能与上次心跳中的版本不同。尚未启用自动更新的一键安装可在原主机执行日志页提供的启用命令。自管进程需要使用支持日志的 `managed` 版本。首次心跳前启动失败、进程崩溃等情况，请在服务器上检查本地服务日志。一键安装使用 `sudo journalctl -u palsproxy-agent-<服务器ID>.service -n 50`，先替换服务器 ID，避免分享未经脱敏的输出。

使用会话或本人 API Key 调用 `getMachine`（`GET /api/v1/machines/{id}`），先检查 `last_received_at`、`heartbeat.agent_version` 和 `heartbeat.auto_update`，再看可选的 `heartbeat.last_update`（Unix 秒 `at`、事件码 `code` 和可选的目标 `version`）。更新结果独立于最近日志，已确认升级和回退结果可跨服务重启保留。读取可选的 `heartbeat.logs`，按记录顺序从旧到新。每条只有 Unix 秒 `at`、固定事件码 `code`，以及适用时的配置版本 `revision` 或 HTTP 状态码 `status`。失败事件里的版本是尝试应用的版本，已生效版本以 `heartbeat.applied_revision` 为准。服务器列表不返回日志。

### 查询本地详细日志

在「Agent 日志 → 本地详细日志」选择时段和事件类型，点「查询日志」。默认查询最近一小时，自定义时段按当前设备时区输入，跨度最多 24 小时。每页最多 50 条，点「查看更早的日志」翻页。

**排查间歇性断连时**，先查故障前后各五分钟的「仅异常」，再看同一时段的「代理连接」和「Agent 运行」。如果客户端会自动选择节点，先确认当时实际使用的入口。无法确认时，分别查看候选服务器的记录。Agent 看不到客户端的选路决定。

| 查询时的情况 | 可以怎么做 |
| --- | --- |
| rc.5 及以上，心跳正常 | 默认通过实时连接派发，服务端最多等待 Agent 8 秒。实际耗时还包括建连、鉴权和响应传输。 |
| 实时连接不可用或查询超时 | 点「重试」，或点「等待 Agent 响应」，让 Agent 在重新连接或下一次心跳时接收请求。服务端最多等 80 秒，期间可点「取消等待」。仅实时连接中断不会停止代理。 |
| 心跳超时 | 先查看面板已有的摘要，待心跳恢复后再查断线期间的本地记录。 |
| 仍在使用旧版 | rc.4 的页面查询会自动等心跳。rc.3 及更早版本需先升级才能查询本地详细日志。 |

每台托管 Agent 在私有用量目录的独立文件 `diagnostics.sqlite` 保留最多 100 MB，优先清理最旧记录，正常重启后仍可查。写入异步批处理，队列满时可丢弃日志，异常断电可能丢失近期记录。文件不可用时代理继续运行。请将它排除在用量备份之外。

连接接入与出口连接成功按入口、分钟汇总，按分钟起点筛选。失败逐条记录。Xray TCP 可观察到识别用户前的握手失败、Reality 拒绝和直连出口结果。其他内核只记录已接入共用转发路径的 TCP 事件。未到达服务器的流量、部分底层传输失败和客户端自动选路不可见。握手失败也可能来自探测或提前关闭连接，不能单凭一条记录认定某个用户断线。

详细记录没有访问目标、来源 IP、成员标识、凭证、请求内容或异常原文。Agent 不会随心跳上传详细日志。查询时面板可以读取并转发这一页脱敏结果，不入库、不缓存。关闭页面后不会继续自动查询。

已运行的代理遇到面板暂时不可达、限流、服务端 5xx 或成功响应传输中断会保留监听并重试。收到明确撤权仍会停服，完整但非法的控制响应也不会被当成成功或暂时断网。断网期间无法及时接收新配置和撤权，冷启动仍需连接面板。

### 自动更新

这里的开关只控制这台服务器上的 Linux 节点 Agent。站点所有者在「版本与更新」选择的维护窗口控制面板补丁。即使面板已是推荐版本，仍要逐台核对最后心跳和更新结果。

Agent 随心跳检查更新，默认约每分钟一次。同版不请求发布清单，也不会重启。rc.5 起，失联期间不再独立轮询清单。日志页打开时，浏览器每 30 秒刷新本站目标版本，在等待升级或试运行时也会刷新升级进度。关闭页面不影响升级。启用自动更新意味着信任配对的 HTTPS 站点以后发布的程序。

本站每次只允许一台自动升级。看到「等待升级许可」时可等下一次心跳。看到「新版正在试运行」时，先核对入口能否连接。即使运行版本已变，面板仍需收到安装成功和健康状态才能放行下一台。准备失败、运行检查失败、回退或获准后 10 分钟仍未确认，都会暂停该版本的后续升级。此时请核对最近更新结果并联系站点维护者，避免反复重装。

尚未启用自动更新的一键安装可在「Agent 日志」复制启用命令，原配对不变。已开启自动更新的 `0.1.0-rc.1` 和 `0.1.0-rc.2` 安装需在原主机执行日志页的[单进程迁移命令](self-hosting.md#agent-自动更新与回退)。手动安装的 systemd 服务也能参与逐台升级，以最近心跳的 `heartbeat.auto_update` 为准。未启用的自管进程和容器由部署者更新。

下载或校验失败时现有服务继续运行。切换程序会短暂断开连接，重启后再检查新心跳。新版须在 45 秒内应用配置并获得面板确认，再观察 70 秒且至少再成功同步一次。确认前崩溃、超时、卡死或主机重启时，systemd 从原版启动。Agent 比较独立的语义版本号。回退后会跳过这个版本和更低的版本，等待更高版本的修复。首次启用时若回退到不支持日志的旧版，请在主机检查服务日志。面板暂时离线、磁盘损坏等情况可能使恢复失败。

## 开发者入口

先读[当前 Agent 遥测与控制协议](#当前-agent-遥测与控制协议)。下方测试环境和早期采样频率只用于理解实现演进。

## 已实现的数据边界

Go usage.Encode 与 contracts/agent-usage.ts 使用同一测试样例。批次包含 batch_id、node_id、epoch、revision、sampled_at 与 members。每个成员只包含 member_id 和累计 upload_bytes/download_bytes；字节为规范十进制字符串，范围 0 至 int64 最大值，不转成 JavaScript Number。一个批次最多 1000 个不重复成员，配置版本不超过 JS 安全整数。

机器身份必须由机器凭证确定，报文没有 machine_id。在线快照不随历史用量补报；不能将过去的在线信息恢复为当前在线。Agent 本地存储保留既有字段形式，由 Encode 单独转换传输格式。

## 接收前的必要模型

0018 已提供内部节点/版本/成员关系表和封存约束；内部创建、加密、授权检查和机器配置读取 API 已接入；节点所有者可通过面板或业务 API 创建和修改节点。版本发布应在同一事务内插入配置和成员再设置 sealed=1，下发和用量接收只读取封存版本。历史明细按实例水位回收，保护补报窗口、当月统计与最新基线，见下文自动保留。

必须先有节点归属与不可变授权版本记录：机器、节点、配置版本、获授权成员以及生效/撤销时间。当前机器表不能替代这些关系。接收事务须重新检查机器凭证、所属成员状态，以及报文所指节点和授权版本的历史归属；只验证成员存在不够。历史补报不得恢复已撤销授权。

## 已实现的接收事务与后续计算规则

内部 receive 已实现机器/历史授权校验、批次去重与周期版本绑定，窗口为过去 7 天至未来 5 分钟；配置创建之前超过 5 分钟的样本拒绝。原始样本、周期高水位和增量在同一事务提交；乱序较低样本不重复增加总量，区间查询按采样窗口读取。晚于窗口的重试会拒绝，不能通过删除再重建批次绕过窗口。

- 以认证机器 ID + batch_id 去重，保存规范报文摘要；相同 ID 不同内容拒绝，不覆盖已确认批次。
- 已实现的去重记录、累计高水位与增量在同一事务提交后才返回 batch_id 和 replayed；后续时间聚合不得破坏该原子边界。网络丢失确认时，同一批次可以重试。
- 按机器/节点/epoch/成员区分累计计数。仅在同一 epoch 内计算差值，重启后的新 epoch 不与旧计数相减；处理十进制字节字符串时使用 BigInt，避免浮点转换与整数溢出。
- 迟到和乱序必须有明确处理规则；不能按接收顺序重复增加累计值，也不能因保留期清理而重新记账。同一 epoch 的较新样本计数回退应拒绝或记录故障，不隐式当成新周期。
- 采样间隔跨日/月时不得假装能精确分摊。保留区间与采样时间，需要估算时明确标记。
- 持久缺口记录涵盖队列满、采样失败、替换时未收尾、异常退出后的未采样尾部。已落盘批次恢复不代表未采样流量也能恢复。

## 实际 HTTP API 与本地验证

有订阅凭证的入口在成员累计值 `members` 之外，同时上报 `accesses`，每项包含 `access_id`、`member_id` 和十进制字符串 `upload_bytes`、`download_bytes`。接收时检查身份唯一、历史入口和成员归属、逐成员两个方向合计一致。按访问身份和运行周期 `epoch` 维护累计高水位，只计新增量。替换凭证前保存旧周期尾样本，离线补报仍归原订阅。成员和订阅明细每批各最多 1000 项。

POST /api/v1/agent/usage 使用 Bearer pm_ 机器凭证；普通登录会话与 API Key 不可替代。请求为 application/json，最大 384 KiB，每机器每分钟最多 600 次；429 返回 Retry-After: 60。成功返回 {batch_id, replayed}，响应 no-store。capabilities/OpenAPI 声明 reportAgentUsage。

Go Panel.SendUsage 仅接受批次 ID 匹配且 replayed 为布尔值的确认；Queue.DeliverOne 在确认成功后删除批次，网络失败或无效确认保留原数据。网络、429、5xx 可重试，其他 HTTP 错误为永久拒绝；过期/冲突批次的人工处置工具尚待接入，不能无限跳过错误或静默丢弃。

本地跨语言测试命令：

```sh
node --test --test-timeout=90000 apps/worker/test/integration/usage-agent.ts
```

测试启动隔离 Worker/D1，调用真实 Go 发送器，验证持久队列、首次确认丢失后的重试去重、冲突重放拒绝及 9007199254740993 字节准确入库。样本由测试构造，未声称该测试覆盖代理实际流量采集或完整托管 CLI。

托管模式的默认交换与用量发送频率见[当前协议](#当前-agent-遥测与控制协议)。

## 真实进程与代理流量验证

运行 `node --test --test-timeout=120000 apps/worker/test/integration/managed-agent.ts`，需本地 Go、OpenSSL 和监听回环端口权限。测试使用临时目录、临时证书、隔离 D1 及编译后的真实 managed 命令：两位成员独立密码传输并核对回显、错误密码拒绝、正常采样后逐成员入库、机器凭证撤销后退出及关闭监听。测试断言入库字节至少包含各自负载，不将协议开销假定为零；固定小负载 SQL 求和仅用于测试，产品跨周期总量仍应使用 BigInt。该测试不覆盖网页创建/更新节点、证书自动签发和真实公网部署。

## 服务器累计用量查询

GET /api/v1/machines/{id}/usage 要求当前服务器所有权，可使用本人有效会话或 Key。结果 no-store，按 node_id/member_id 排序，每页 50 项，cursor 使用响应 next_cursor。身份和 Key 当前权限在读取事务内复查，其他成员与站点 owner 不能代读。归档节点的历史统计保留，响应含 archived 标记。

每项包含节点/成员 ID 和显示名、已上报累计上传/下载字节字符串，以及最新采样时间；不含邮箱、IP、密码或原始报文。basis=reported_epoch_high_watermarks 表示跨运行周期高水位之和，重复上报不累计两遍；不是月度账单、精确时间区间流量或在线状态，缺失/未上报流量不计入。服务端在 SQLite 中分别汇总整数高低 32 位，再用 BigInt 合并，避免整条 int64 SUM 溢出和 JavaScript Number 丢精度。分页读取不是整个服务器在单一时刻的冻结快照。

## 在线快照上报（接收端）

POST /api/v1/agent/presence 使用机器 Bearer 凭证，不能用用户会话或 API Key 替代。请求 JSON 最大 16 MiB，每台机器每分钟 12 次；429 返回 Retry-After: 60。字段以 OpenAPI 的 reportAgentPresence 为准：boot_id、sequence 必须对应最新已接收的运行中心跳，applied_revision 必须匹配当前期望及已应用版本，sampled_at 不得来自未来或超过 90 秒。

nodes 必须包含该机器全部有效节点及各节点当前完整授权成员；每位成员上报 active_ips（允许零），不上传 IP 原文。coverage 固定 core_excludes_loopback，表示核心采样不含回环连接，不能解释为完整设备数。重复节点/成员、未知节点、缺少成员或停用成员均拒绝；同一 boot/sequence 只允许相同规范化内容。存储只保留当前快照，不进入耐久流量队列，也不用于恢复历史在线人数。

接收端及 HTTP 授权已有本地测试；Go Agent 在配置同步、实际采样及心跳成功后直接发送在线快照，使用本轮最早采样时间，不进入持久队列。409/429/5xx 按控制循环退避并重新同步/采样，不补发旧快照；发送失败沿用当前保守策略关闭监听。所有者查询已接入（见下节），服务器详情已接入在线观测表。0028 已应用独立本地人工预览。在线判定必须同时核验快照和心跳新鲜度，不能仅依据刚收到的心跳刷新旧快照。

## 在线快照查询

GET /api/v1/machines/{id}/presence 使用服务器所有者会话或其有效 API Key。事务内复核当前身份与 Key 授权，其他用户（包括站点 owner）不能代读。响应 no-store，按节点/成员排序，每页最多 50 行，使用 next_cursor 续读。items 仅包含节点名称、成员公开显示名和核心观测 active_ips，不包含 IP 原文或凭证。

state=current 才返回观测行；stale/unavailable 返回空 items 和空游标，但不表示零人在线。sampled_at 保留最近采样时间供解释。没有快照、机器撤销、核心停止、boot 或配置版本不匹配均不可用；采样或心跳超过 90 秒则过期。分页间可能发生新采样，客户端应刷新第一页而非将各页拼成固定时刻的统计。响应 valid_until 为采样和心跳的较早到期时间，非 current 时为空。前端每 30 秒刷新，并在 valid_until 到期时隐藏已显示计数。

## 流量曲线计算基础（内部）

trafficSeries 从已验证的原始累计批次按 node_id/epoch 分组，并按实际 sampled_at 排序；与接收顺序、接收时增量无关。每个运行周期首样本只建立基线，连续样本以 BigInt 相减得到精确上传/下载增量，duration_ns 保留纳秒精度。界面后续可以用增量/时长表达区间平均速率，不得称为瞬时速率。

默认每300秒发送用量，允许90秒调度抖动；超过390秒的间隔、同一时间的冲突计数、计数回退或成员/版本不一致返回空值及缺失原因。不同 epoch 不相减，重复相同采样只产生一个点；零只用于已观测到无增量的连续区间。查询端仍需限定时间范围、样本上限，并加载边界前的基线；不能对截断结果无提示地画完整曲线。内部计算及边界测试已接下节监控查询 API，服务器详情已接入流量图表，见节点流量区间查询。该模块不替代累计计费统计，也不把跨缺口总增量分摊到每分钟。

## 节点流量区间查询

GET /api/v1/machines/{id}/traffic?node_id=UUID&from=...&to=... 使用服务器所有者的会话或有效 Key。node_id 必填且必须属于该机器；归档节点允许查看历史。from/to 为毫秒精度 UTC（如 2026-11-02T00:00:00.000Z），区间为 [from,to)，大于零且最多 24 小时。响应 no-store，basis=sample_interval_deltas，points 返回精确十进制增量、duration_ns 和缺失原因，不暴露成员明细、IP 或凭证。

查询读取窗口前390秒采样作为基线，再按采样时间过滤输出；窗口第一个区间可能从 from 之前开始，不将整个区间增量当作窗口内精确总量。原始批次超过 2000 或累计 payload 超过 8 MiB 时返回 409 traffic_range_too_large，需缩小范围，不返回截断曲线。SQL使用规范化到纳秒的UTC sample_order索引精确读取[from−390秒,to)，不再对索引时间套julianday。候选最多2001条，超限判断同样有界，最终按请求的毫秒边界过滤；完整授权/大小保护仍在同一事务中。相邻 epoch 保持独立；前端必须按 epoch 分线并对缺口断线。服务器详情已接入真实 Recharts 图表，支持当前节点选择、1/6/24 小时、手动刷新、显隐曲线、悬停、区间拖动和精确采样表。图表按同图峰值统一选择 B/s、kB/s 或 MB/s。表格按区间列出传输量，悬停可查看精确字节。首次基线显示等待提示，单个有效采样显示为点，缺口不填零。可从归档入口详情打开相应的流量监控。

## 在线人数历史（存储基础）

0029 在在线快照接收的同一事务写入机器/节点人数汇总：active_ips>0 的成员计为核心观测活跃，整机按成员并集去重，不能把多个节点人数或 IP 数直接相加。记录 boot/sequence、已应用版本、采样/接收时间、每节点人数与 core_excludes_loopback 覆盖声明；不保存成员身份或 IP 原文。完整有效的零观测快照写入零，未知或失败上报不写零。

机器、boot、sequence 作为历史唯一键，重复上报不重复插点；权限、成员完整性或版本校验失败时历史和当前快照一并回滚。成功上报时清理该机器超过 24 小时的历史；这是活动机器的机会式清理；停机机器由下述全局定时任务清理。历史读取必须限制窗口，不能将保留记录解释为当前在线状态。存储、聚合与下节历史查询已实现，在线历史曲线已接入服务器详情；0029 已应用独立本地人工预览。

## 在线历史查询

GET /api/v1/machines/{id}/presence/history?from=...&to=... 要求当前服务器所有者或其有效 API Key。from/to 必须为毫秒精度 UTC，[from,to) 最长 24 小时。可选 node_id 必须属于该服务器，支持归档节点；省略表示整机去重人数。响应 no-store，不含成员身份或 IP。

retained_from 表示本次读取允许的最早时间：当前时间减 24 小时。即使停机机器的旧记录未物理清理，查询也不会返回该界限之前的样本。每个点包含 boot/sequence、已应用版本、采样时间和 online_members；某节点未出现在当时完整快照时计数为 null，不伪造零。超过 20000 个候选样本明确要求缩短范围，不截断结果。coverage=core_excludes_loopback；历史零观测不能证明所有设备离线，旧点不能当作当前在线。

服务器详情已提供在线历史曲线，支持整机与当前节点切换、1/6/24 小时、手动刷新、悬停、区间拖动和人数采样表。超过 90 秒的采样间隔、boot 或配置版本切换、节点缺失处断线；零观测保留为零，未知保留为空。图表模块懒加载，时间范围控件与流量图共用。归档节点仍需 API 查询。

## 在线历史定时保留策略

Worker scheduled 入口每 5 分钟执行全局在线历史清理，按实际执行时间删除采样早于 24 小时的记录，不依赖机器继续上报。每批 1000 行、每次最多 10 批；积压留给后续调度，故不保证到期瞬间完成物理删除。0030 的采样时间表达式索引支持跨机器扫描。当前快照、用量批次和累计计数不在此任务删除范围。

函数抛错由调度运行时报告失败，不吞掉数据库异常；下次执行可安全重试。没有公开清理 API。wrangler 配置已声明 cron；本地测试直接调用导出的 scheduled 处理函数并验证边界、上限与幂等性，尚未验证已部署 Cloudflare cron 的实际触发。本地开发默认不会按墙钟自动触发 cron，不能把处理函数测试当作线上调度验证。

## 外部证书元数据基础（Agent 内部）

受限本地证书目录的 Resolve 在已有密钥配对、证书链、名称、用途与有效期校验成功后，生成叶证书 SHA-256 指纹、server_name、not_before/not_after 和 trust_store（system/local）。不包含证书 PEM、私钥或本地文件路径；local 表示本机显式配置的信任根，不能声称普通客户端普遍信任。

Fleet 仅在整组配置应用成功后保存这些元数据，停止或配置失败会清空；读取返回独立副本，调用者不能修改内部状态。元数据描述加载到配置中的叶证书，不代表公网实际监听端握手验证，也不是整个链的最早到期时间。Agent 已通过在线快照上报，查询接口及服务器内证书展示已接入；DNS 检查已接入 API 与页面；自动签发/续期和产品化监听端指纹探测仍待实现。

在线快照每节点可携带 certificate 元数据。现行 Go Agent 要求每个运行节点都有成功应用的证书元数据后才发送；服务端对旧版未携带证书的快照保持兼容，缺失不得解释为有效证书。字段严格限定为指纹、名称、有效期与信任库；采样时间必须处于报告的有效期内。元数据与节点版本、boot/sequence、当前机器凭证在同一快照事务中校验保存，不进入在线人数历史。服务端接受 Agent 的校验报告，不会因此宣称已独立验证公网证书。

## 已上报证书查询

GET /api/v1/machines/{id}/certificates 使用服务器所有者的会话或有效 Key，事务内复核。返回当前未归档节点（最多 100）的最新版本及对应证书元数据，不返回成员明细、PEM、私钥或本地路径。旧快照节点版本与当前版本不匹配时证书为空。

observation_state=current/stale/unavailable 表示上报的新鲜度和运行/配置匹配；validity=valid/expired/not_yet_valid/unknown 只表示已报告叶证书的日期状态。这两个维度必须同时呈现，不能因为旧记录尚未到期就显示当前正常。valid_until 指示本轮观测到期时间，certificate.not_after 是另一独立期限；前端需随时间重新判定。sampled_at 保留最近上报时间，未上报 certificate=null、validity=unknown，不能伪造有效状态。旧元数据只作为已报告信息，不是当前公网握手证明。服务器详情内已接入域名与已加载证书区域，分别显示上报新鲜度和日期状态，列出校验域名、叶证书指纹、有效期及信任库。每 30 秒可见时刷新，页面停留期间更新过期状态，返回前台也刷新本地时钟。与在线观测共用计时 hook；私钥与路径不展示。

## DNS 检查适配器（内部）

DNSResolver 使用固定 https://cloudflare-dns.com/dns-query 端点，分别查询 A/AAAA，协议依据 [Cloudflare JSON DoH 文档](https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/)。这是公共递归解析器视角，不代表全球传播完成或节点可连接。JSON DoH 不是统一 RFC 格式，因此实现校验 Question、状态、截断标志和返回链，不假设不同服务商行为相同。

输入仅 DNS 名称，不接受 URL/IP；5 秒超时、响应最多 64 KiB、不跟随 HTTP 跳转、不连接返回地址。只接受当前问题的返回 CNAME 链和终点地址，拒绝循环、矛盾别名及无关地址；IPv4/IPv6 独立报告 resolved/no_records/nxdomain/error。记录 TTL 为该地址记录的原始 TTL，不是整条别名链的缓存期限；dnssec_verified 表示解析器 AD 标志，不是应用再次做密码学校验。

内部适配器及所有者授权 API 已接入，模拟解析器测试已覆盖异常与授权；通过本地代理调用真实适配器查询 example.com，A/AAAA 均返回有效记录。公开 API 到浏览器链路与页面仍待验证。未提供 DNS 写入，也不自动把解析地址视为服务器期望入站地址。

## 节点检查解析 API

POST /api/v1/machines/{id}/nodes/{nodeId}/dns-check，JSON 请求体为 {}。使用服务器所有者会话或其有效 API Key；只能查询所选节点已保存的 settings.server，不接受任意主机/解析器 URL。每成员 12 次/分钟，429 带 Retry-After: 60；请求最多 4 KiB，响应 no-store，不产生 DNS 写入。

服务先读取当前授权节点配置，完成查询后再次读取并复核权限和节点版本；检查期间节点更新或归档会拒绝返回旧结果。mode=literal 表示已配置 IP，literal_ip 为规范化地址、results=[]，没有发起 DoH；mode=dns 的 results 分别包含 A/AAAA 状态、地址记录 TTL 和解析器 DNSSEC 标志。checked_at 是查询完成时间，不表示全球解析传播完成。当前尚未与用户期望的入站 IP 比较，也不检查端口/TLS/实际代理连通性。前端入口已接入，浏览器已验证失败提示与英文移动端；独立 dns-live.ts 经显式本地代理验证真实 Worker API 的 A/AAAA 成功解析。成功解析与浏览器错误分支的证据分别记录于 status.md。

## 用量队列快照恢复

backup-usage 命令通过 managed 配置与已登记身份找到当前机器队列，要求 managed 已停止。底层 Queue.Backup 使用 bbolt 只读事务输出全新私有文件，保存待发批次、绑定与采集缺口。恢复后的批次保持原幂等身份，已确认批次重放通过服务端去重。操作流程及身份、证书配套要求见 local-backup.md。

## 系统资源当前采样

Agent 通过 gopsutil v4.26.9 读取可见系统的 CPU 累计时间及内存统计，并随 heartbeat.resources 上报。scope 固定 system_visible。CPU 输出 percent 与 interval_ms，使用相邻采样期间各 CPU 状态的累计差，Idle 与 Iowait 作为空闲，Guest 已包含于 User，计算时避免重复计数。首次采样、读取失败、计数回退、非正时间间隔和超过 5 分钟的间隔返回 cpu=null。内存独立采集 total_bytes、available_bytes 字符串和按总量减可用量计算的 used_percent，异常时返回 memory=null。采样读取设置 2 秒上下文预算。

resources为可选字段；未采集时显示未知，不假造资源指标。采集由 Reporter 串行管理，每个 Reporter 持有自己的 CPU 基线。服务器详情提供系统资源卡片，结合控制连接状态与 Agent sampled_at，90 秒内显示当前数值，过期或未来采样隐藏数值，支持 zh-CN/en 和 Intl 格式化。单位为 GiB，容器或宿主挂载环境会影响 Agent 可见范围。

当前字段通过既有机器所有者/API Key 权限读取。真实 Go→workerd 联调验证资源心跳及机器撤权，确定性测试覆盖差分、失败与时间缺口，本机真实读取覆盖内存和两次 CPU 采样。历史资源曲线见下方系统资源历史章节。库接口参考 [gopsutil 官方说明](https://github.com/shirou/gopsutil)。

## 系统资源历史

迁移 0035 将每次被接受的心跳资源写入 machine_resource_history，与当前心跳和序号推进在同一事务内完成。重复、过时及旧启动进程心跳沿用原准入规则。旧 Agent 的资源记录为 null。记录同时保留 Agent sampled_at 和面板 received_at。

getResourceHistory 使用 GET /api/v1/machines/{id}/resources/history，当前服务器所有者的身份和凭证在同一读取事务中复核。from/to 为带毫秒精度的 UTC ISO 时间，采用面板接收时间过滤，区间左闭右开，最长 24 小时。返回 retained_from 与最多 20000 个样本，超过时要求缩小范围。定时任务每轮最多清理 10000 条超过 24 小时的历史，查询同样按保留窗口裁剪。

服务器详情的历史图表使用 Recharts，支持 1/6/24 小时、刷新、CPU/内存切换、Tooltip、键盘 Brush 和原始采样表。横轴为面板接收时间，两条曲线均为百分比，Agent 采样时间在表格中另列。重启、序号缺失或间隔超过 90 秒会插入断点，未知采样保留空值。当前状态卡片与历史图表分别表达最新状态和过去观测。

## 节点详情中的逐人观察

`GET /api/v1/machines/{id}/usage` 和 `/presence` 支持可选 `node_id=UUID`。筛选在 SQL 排序和 LIMIT 之前完成，下一页必须保留同一个 node_id 与返回 cursor，不能用前端筛选整机第一页代替。服务器所有权、会话或 Key 的有效性仍在同一读取事务复查。格式错误返回 400；未匹配该服务器的节点返回空 items，不泄露其他服务器数据。用量保留归档节点历史；在线状态继续要求匹配当前配置且采样未过期。

## 节点暂停/恢复

0063 为 node_instances 增加 paused，旧节点默认未暂停。暂停保留节点配置、监听端口预留和来源绑定，增加服务器 revision/desired_revision 与来源 revision；Agent 配置、来源安全摘要、实际节点准备和最终分发 guard 均排除 paused 节点。已经准备但尚未交付的输出在最终 guard 被拒绝。恢复重新纳入配置，Agent 仍执行当前分享成员校验，不恢复已撤销授权。

`PUT /machines/{id}/nodes/{nodeId}/state` 接收 `{node_revision,paused}`，If-Match 对应 machine_revision。写入原子复查机器范围、所有权、当前身份、节点/机器修订，恢复要求已配对机器。响应丢失先读回状态；旧版本重放 409 不代表第一次未执行。该操作不归档、不删除历史，不宣称同步停止旧连接。全量配置应用后的新鲜当前修订心跳用于确认；没有其他运行节点时 Go Agent 正确上报 stopped，而非 running。

## 自建 SOCKS5 节点

通过现有服务器节点创建/更新 API 设置 `protocol: "socks"` 和显式 `tls_enabled`。其余连接字段沿用节点契约。启用 TLS 时 `server_name` 须与 `server` 一致，并提供本地 `certificate_ref`；关闭 TLS 时省略这两个字段。独立成员用户名和密码由服务端生成，分享范围决定可用成员，客户端通过本人订阅获得凭证。网站自动同步 TLS 服务名，API 调用方须按相同契约提供。TCP/UDP 与撤权已通过本地原生客户端验收，完整协议边界见 client-compatibility.md。

## AnyTLS 节点与来源

自建节点使用 `protocol: "anytls"`，提供连接地址、端口、`server_name` 与 `certificate_ref`。可选 `padding_scheme` 为逐行字符串数组，空数组使用协议默认方案。自定义方案需要唯一 `stop=0..128`，记录编号 0..127，各大小区间为 1..65535，单记录区间上限之和最多 65535 字节。成员密码由服务端生成并通过本人订阅投影，配置不含独立 username。来源支持 AnyTLS URI 或 Clash 的 `type: anytls`、密码、SNI、ALPN 和 UDP；证书验证保持开启。创建、编辑、分享及订阅沿用现有资源 API 和 Key 权限。

### VLESS额外加密（2026-11-07）

创建或更新VLESS自建节点时，在既有settings中省略encryption表示关闭，提供 `"encryption":{}` 启用默认ML-KEM-768/native/1rtt/600秒。完整例子：

```json
{
  "authentications": ["x25519", "mlkem768"],
  "mode": "random",
  "rtt": "1rtt",
  "reuse_seconds": 300,
  "reuse_seconds_max": 900,
  "client_padding": "100-35-80",
  "server_padding": "100-35-40"
}
```

authentications为按顺序1–8项，mode为native/xorpub/random，rtt为0rtt/1rtt，复用范围0–86400秒且max不小于min；padding省略使用内核默认。padding按点分隔「概率-最小值-最大值」，长度/延迟交替，概率0–100，首段概率100且长度至少35，总长度上限65553，延迟上限60000ms。页面、API和Agent共用相同边界。

服务端生成私钥，普通节点管理API不接受或返回decryption；私密配置仅向已认证且绑定该服务器的Agent下发。普通配置编辑保留密钥；改变认证链的类型或顺序、关闭后再启用会换钥，成员UUID不随普通编辑轮换。变更后刷新客户端订阅，不能把机器应用回执当作客户端已刷新。独立受众撤销仍由来源分享规则驱动。

来源手动节点使用可选公开encryption字符串；URI/Clash自动导入。与服务器私密decryption的秒数字段不同，公开描述符第三段是0rtt/1rtt。不要把真实描述符或订阅凭证写入日志。Mihomo支持此项，sing-box订阅创建返回409 subscription_render_failed，不会静默去掉加密。

1-RTT是自建默认。显式0-RTT在服务端重载后可能有一次旧票据请求失败；真实客户端测试确认该请求未到目标，下次连接重新握手成功。不要自动重放用户流量。实现、验证组合与其他原矩阵缺口见client-compatibility.md的VLESS额外加密章节。

### gRPC服务名与绝对路径（2026-11-07）

节点或来源设置network=grpc，grpc_service_name省略默认GunService。保留旧服务名；也可传 `/friends/nested/Stream`。最多2048字符，路径至少包含服务段和方法段；每段1–128字符，只接受ASCII字母/数字/`_ . ~ -`，不接受空段、`.`/`..`、百分号转义、查询或片段。

仅自建节点可传 `/friends/nested/Stream|MultiStream` 指定独立多消息方法，两个方法必须不同。省略后缀时，Agent自动派生StreamMulti，避免两种接收流重名；没有独立多消息开关。来源输入必须是客户端单消息路径，不能带服务器别名。导出的成员节点只含单消息路径，服务端设置原值仍可通过机器/节点详情读取。

Mihomo支持绝对路径。sing-box只可等价表达单段服务名的固定Tun方法，例如 `/friends/Tun` 转为service_name=friends；嵌套服务或其他方法在订阅创建时返回409 subscription_render_failed，不静默换路。URI用serviceName参数，VMess分享JSON用path，Clash用grpc-opts.grpc-service-name。模式multi在当前客户端目标没有可用输出，不能擅自改成gun导入。沿用原机器/来源范围、If-Match、编辑影响确认与授权规则。

### XHTTP高级参数（2026-11-07）

来源节点和自建节点 settings 可传可选 xhttp_extra（Xray extra 风格 JSON 对象，最多32 KiB；已知字段、范围和传输模式均由运行时schema校验）。网站支持导入本地JSON文件并只读高亮；已有内容不回显。普通GET省略整个对象，非空时返回顶层 xhttp_extra_configured:true。编辑网络仍为xhttp且省略字段时保留已有内容；显式 {} 清除，显式对象替换；切换其他传输移除该字段。保存时才生效，取消不写入。遇到保留参数与新模式冲突，应上传兼容文件或显式清除，不静默删字段。

常用字段包括 headers、xPaddingBytes/xPaddingObfsMode/xPaddingKey/xPaddingHeader/xPaddingPlacement/xPaddingMethod、sessionPlacement/sessionKey、seqPlacement/seqKey、uplinkHTTPMethod/uplinkDataPlacement/uplinkDataKey/uplinkChunkSize、scMaxEachPostBytes/scMinPostsIntervalMs、xmux，以及服务端 noSSEHeader/scMaxBufferedPosts/scStreamUpServerSecs/serverMaxHeaderBytes。范围可写整数或“最小-最大”；XMUX maxConcurrency 和 maxConnections 不能同时为正。GET或header/cookie上传要求显式packet-up。上传载荷改放请求头/Cookie后，需要匹配的单次上传与请求头预算，例如scMaxEachPostBytes:2048和serverMaxHeaderBytes:65536，不能只增加切片数量而忽略请求头总大小。原始headers可能包含凭证，勿写日志或提交示例中的真实值。

可选downloadSettings为独立Xray StreamConfig，要求address、port、network:"xhttp"；security省略为无TLS，TLS必须显式security:"tls"，可选tlsSettings.serverName/alpn/fingerprint，拒绝跳过证书验证。xhttpSettings可设置path/host/headers/xmux或extra（提供extra时替代同层headers/xmux）。stream-one不能分离下载。Mihomo下载会继承主通道，转换层显式物化TLS、SNI、ALPN、路径、Host、headers与复用，无法表示的独立填充/会话差异明确409拒绝。Mihomo不支持Xray路径查询串；会话与序号均不在path时，Xray始终补尾斜杠，转换保持该语义。不能等价表达的Mihomo原始无尾斜杠路径导入也明确失败。

URI通过extra查询参数携带JSON，VMess分享JSON的extra可为对象或JSON字符串；Mihomo使用实际扁平xhttp-opts字段（如session-placement、reuse-settings），不传extra包装。Agent只接收服务端字段，客户端headers、复用和downloadSettings不下发Agent。Mihomo仍仅支持VLESS XHTTP，sing-box拒绝XHTTP，不能以导入成功推断目标客户端可用。详细验证与限制见client-compatibility.md。

### 节点健康上报

自建节点复用Agent心跳和在线/证书观测；面板查询已保存的状态并按90秒有效窗口判断新鲜度。不提供中央主动探测的创建/取消/执行API，Agent不轮询探测任务。没有Agent或外部证据时显示未知/未验证，不伪造代理出口正常。

### ECH（当前接通 TLS 的 Trojan、VMess、VLESS）

复用节点创建/更新 API、服务器所有权、原机器/节点版本和幂等规则。在settings中增加ech:{public_name:"public.example.com"}，普通创建仍一次提交。连接地址、server_name和certificate_ref沿用原TLS流程；ECH不新增独立资源。私钥由Worker WebCrypto生成，随既有私密节点配置加密保存，仅经机器认证配置下发给Agent，普通节点响应不含私钥或公开配置全文。客户端ECHConfigList通过有权限的成员订阅投影获得。

同一外层域名的普通修改/成员调和保留整对密钥；更换外层域名或关闭后重新开启换钥，普通成员身份不变。完整settings更新不含ech表示关闭。无TLS及Reality不能与ECH混用。当前格式使用单份X25519 keyset、HKDF-SHA256和标准AEAD，不接受服务端文件路径或上传私钥。其他协议的ECH设置暂不开放，不根据普通TLS能力推断支持。

手动来源节点使用ech_config_list:Base64 ECHConfigList，网站提供公开配置字段；清空后检查变更并确认保存会移除ECH，取消保留原配置。Clash/Mihomo 导入支持静态配置和客户端 DNS 查询。对应的来源节点可提供 `ech_dns: {}` 让客户端通过节点的 TLS 服务器名称查询，或提供 `ech_dns: {query_server_name: "lookup.example.com"}` 保留独立查询域名。静态配置和 DNS 查询二选一。控制面只保存并投影这些参数，DNS 由客户端执行。Trojan/VLESS URI支持ech参数，VMess JSON支持ech字段。无效或不匹配的安全模式明确拒绝，不能忽略ECH后发布普通TLS。Mihomo与sing-box输出保留ECH，脱敏预览使用有效的占位公开配置，不包含真实密钥/外层名称。

### Surge 订阅输出

创建或更新订阅使用 `target: "surge"`，其他 inputs、template、script 和命名链接 API 不变；发现接口和 OpenAPI 会列出该目标。下载为 `palsproxy.conf`，预览/完整配置响应为 `format:"conf", conf:"…"`。普通预览脱敏；完整配置和下载仍需来源授权及分发名额校验。

参照 Xboard Surge 的协议范围：SS（不含 SS2022 ChaCha）、VMess TCP/WS、Trojan TCP、Hysteria 2、AnyTLS、SOCKS5/TLS、HTTP/HTTPS。VLESS、TUIC、Hysteria 1、Mieru、Naive，以及 ECH、Reality、gRPC/H2/HTTPUpgrade/XHTTP、Trojan WS、Hysteria 2 混淆/跳端口不输出。不能表达的配置整次报错，不静默删节点或降级。

SDK v1 模板/脚本沿用现有引用式 IR，分组转换为 select，MATCH 转 FINAL；无需新建另一份模板类型。base 的 mixed-port 在 Surge Mac 映射为 HTTP 端口和下一端口的 SOCKS5；65535 不可用，allow-lan 控制监听地址。warning/info 直接映射，debug 映射 verbose；silent/error 不可表达，须移除或调整。Surge iOS 使用自身入口设置。参数逗号使用引号；未验证的双引号、反斜杠及控制字符拒绝。证书验证保持开启。自动支持 UDP 的协议不接受 udp:false，避免改变来源语义。

Surge 订阅链接下载会附带 `#!MANAGED-CONFIG` 更新头，回指同一已授权链接，12 小时检查间隔；不反射查询参数。预览和完整配置 API 不嵌入链接凭证。

### 连接复用（multiplex）

Trojan、VMess、VLESS 的自建 settings 和手动来源节点共用可选 `multiplex` 对象。省略表示关闭；`{}` 启用默认 yamux、padding=false。可设 protocol（yamux/smux/h2mux）、可选 max_connections（整数1–32，省略用客户端默认）、padding（布尔值），以及可选 brutal 对象（up_mbps/down_mbps，各为1–1,000,000整数）。不发送 enabled；通过省略对象关闭。与节点证书、安全模式、成员凭证和分享范围分开，普通编辑仍复用原节点/来源 API，已引用来源仍先检查影响再保存。

Mihomo 输出 smux，sing-box 输出 multiplex，Clash smux 导入保留协议/并发/填充与 brutal-opts 带宽。SDK引用式模板无新字段。Surge 不支持此项，生成时报不兼容，不静默清除。其他来源协议不接受该字段。URI导入不发明非标准复用参数。

服务端允许普通连接与复用连接共存；启用 padding 时，复用连接必须带 padding。统计只计解码后的业务载荷，不计复用帧/填充；权限撤销仍终止旧连接，独立成员身份不合并。TCP Brutal 需要 Linux 和 tcp-brutal 内核模块；带宽参数不能当作精确流量配额或可用性证明。启动前使用短期本地TCP socket调用库的真实内核选项；缺模块时运行失败且不推进应用ACK，不能只凭Linux系统名确认可用。macOS和无模块Linux已验证拒绝及关闭Brutal后的恢复；已安装模块时的算法/带宽生效仍待验收。管理界面可保存设置，运行状态以Agent实际应用回报为准，不以表单保存成功代替内核支持。

### SS2022 ChaCha 自建成员端口

现有节点创建/更新 API 的 `settings` 支持 `protocol:"shadowsocks", cipher:"2022-blake3-chacha20-poly1305"`。`port`/`server_port` 为监听/公布起点，可选 `listen_port_end`/`server_port_end` 为包含在内的终点；省略为一个端口。两段长度必须相等，范围1–64，沿用整段冲突检查。客户端获得自己的实际公布端口和32字节密钥；不得自行发送成员密钥、server_key、port_offset 或 pending_member_ids。

节点响应的 `member_count`/详情 `member_ids` 表示实际分配；`pending_member_count` 为等待容量人数，不等于在线人数。容量满时保留已有分配，新成员不生成凭证；扩容仍是一次节点更新，不用重建订阅链接。Agent 拉取不会因等待成员反复发布。移除再分享轮换该成员密钥，普通编辑和扩容保留有效成员。需开放整个 TCP/UDP 范围。Mihomo/sing-box 支持此单密钥形式，Surge明确拒绝；SS2022诊断探测仍禁用。

### 已知H2客户端限制

当前Mihomo的VLESS/H2及H2C存在UDP并发初始化缺陷；标准连接复用实测也未恢复可用性。生成该组合且启用UDP或multiplex时，创建/更新及既有订阅的预览、完整配置、下载统一返回409 `mihomo_h2_vless_unavailable`，不包含节点凭证，也不静默裁剪节点或关闭UDP。保留草稿，用户可主动改为sing-box并使用TLS，或改用其他传输。UDP=false且无multiplex的普通VLESS/H2 TCP输出保留；不能让agent为了生成成功而自动改变来源的UDP或复用设置。原完整矩阵缺口仍未关闭。

TUIC v5：来源和自建 settings 支持 udp_relay_mode（native/quic，可选，默认 native）及 alpn（可选、保持顺序，留空使用 h3）；congestion_control 为 cubic/new_reno/bbr。自建 ALPN 同步服务端与成员订阅；UDP 模式为客户端参数，服务端支持两种标准载体，不是分享限额。URI 使用 udp_relay_mode，Clash 使用 udp-relay-mode，sing-box 使用 udp_relay_mode。不支持的值明确拒绝，旧记录保持原形；变更这些设置不会轮换成员凭证。

SS来源插件：在节点的 plugin 对象填写 {type:"obfs",mode:"http"|"tls",host?} 或 {type:"v2ray-plugin",mode:"websocket",host?,path:"/",tls:false,mux:false}。可直接走来源创建/节点检查后更新API；网站只提供同一组结构化参数，不上传或执行插件程序。obfs-local URI规范化为obfs；SIP003分号/等号/反斜杠转义会解析，重复/未知/服务器专用参数拒绝。URI的tls是存在即启用的标记，tls=false拒绝；不用TLS时省略该标记或在结构化JSON设tls:false。默认mux关闭，须与上游插件服务端匹配；UDP仍走上游同地址/端口的SS数据报。Mihomo/sing-box支持上述两种插件，Surge仅obfs；不支持的目标整次失败，不静默移除插件。现有密码留空编辑时保留，插件参数变更会使旧固定节点引用失效；自建Agent尚不接SS插件，未知字段拒绝。ShadowTLS/Restls仍待接通。

SS认证插件：Mihomo支持{type:"shadow-tls",host,version:2|3,client_fingerprint?}及{type:"restls",host,version_hint:"tls13",restls_script:"123",client_fingerprint?}；插件密码单独放节点顶层plugin_password，和SS password独立。源创建需同时提供；GET节点只返回plugin_password_configured，不返回原值。同类型编辑留空保留，切换类型需提供新密码；改用无密码插件/关闭时移除插件密码。更新先读节点impact，再提交当前revision与impact_token。sing-box/Surge对此两类整次拒绝，不静默删插件或关闭UDP。Clash映射外层client-fingerprint、plugin-opts.password；Restls填充规则仅接收受限数字格式（如300?10<1,400~10），不是执行脚本。插件只认证TCP包装层，UDP仍以SS密码认证。

### 当前 Agent 遥测与控制协议

首版仅支持当前协议，无旧接口自动回退。POST `/api/v1/agent/exchange`（exchangeAgentControl）携带`{heartbeat,presence?}`，返回`{accepted,presence_status,configuration,tasks}`。机器Bearer身份、no-store。presence须匹配running心跳的boot/sequence/applied_revision；匹配当前desired的心跳/在线在同一个D1事务写入同一观测行，在线授权或证书身份校验失败时该观测整体回滚。

心跳被接受后，`PalsProxy-Notifications: 1` 表示 Agent 可连接同源 `GET /api/v1/agent/notifications`。凭据与启动标识只进请求头。连接只接收 `diagnostics.query`，没有通用命令或日志推流。详细结果经 `POST /api/v1/agent/diagnostics` 返回。

服务器所有者用 `queryAgentDiagnostics`（`POST /api/v1/machines/{id}/diagnostics`）查询。提交 Unix 秒 `from`（含）和 `until`（不含），以及 `filter`（`all`、`problems`、`connections` 或 `control`）。翻页时保持时段和筛选不变，将响应的 `next` 作为下一次的 `before`，直到 `next` 为 `null`。

| `wait_for_agent` | 派发行为 | 页面请求超时 |
| --- | --- | --- |
| `false` | 只走实时通道。无连接时返回 `diagnostics_channel_unavailable`，不会自动等心跳。 | 12 秒 |
| `true` | 有实时连接就立即派发，否则等待重连或心跳。 | 95 秒 |
| 省略 | API 根据派发时是否有实时连接选择快查或等待。 | 页面总是显式传值 |

同一启动实例一次只接受一个待答查询。`diagnostics_busy` 表示已有查询在等待，`diagnostics_offline` 表示需等待心跳恢复。若响应中 `unavailable` 为真，检查本机磁盘空间和用量目录权限，不能据此判断该时段没有事件。

只有获准升级的机器收到 `PalsProxy-Agent-Version`。候选程序通过带 `PalsProxy-Update-Candidate` 的控制快照请求核验本机一次性许可。安装成功后随交换发送 `PalsProxy-Update-Ack: 1`，收到对应确认后停止附带。服务器所有者可查 `GET /api/v1/machines/{id}/rollout`，结果只包含目标版本、本机所处阶段及适用的暂停原因。见[逐台升级与回退](self-hosting.md#agent-自动更新与回退)。

服务先实时读取/必要时发布授权配置，再保存观测并返回任务提示。配置发布和观测事务相互独立，不能假定后续失败会回滚先前配置发布。presence_status为accepted、configuration_changed、not_reported或ignored；configuration_changed需先应用新配置再上报实际状态，ignored不能当新鲜在线确认。

managed常态每60秒交换一次，版本/core/运行epoch变化后补报。POST `/api/v1/agent/telemetry`（reportAgentTelemetry）提供同样观测原子接收，只返回`{accepted}`，用于状态变化即时报告。GET `/api/v1/agent/control-snapshot`（getAgentControlSnapshot）返回`{configuration,tasks:{certificate_requests,issued_certificates,probes}}`，供证书等独立流程读取。不存在404降级、旧布局兼读或旧Agent支持承诺；以当前实例OpenAPI核对实际部署能力。

配置不跨轮缓存为授权。任务负提示最多90秒，只减少空查询；已有探测身份仍做known清理，本地缺证书覆盖负提示恢复领取，新待办唤醒与失败退避保留。用量默认约300秒发送，未知回执保持原batch_id/内容耐久重放。最新累计值从原批次按采样时间索引派生，历史汇总保持十进制字节精度。

GET `/api/v1/machines/capacity` 在 Supabase 上返回 `basis=configured_limit`。部署者可显式配置 `agent_limit`。默认 `recommended_max_agents` 和 `remaining_agents` 均为 null，表示没有配置数量上限，实际负载仍受平台资源约束。

## 按存储水位自动保留

管理员GET/PATCH `/api/v1/admin/storage-retention`，需要当前管理身份，PATCH带If-Match。字段enabled、budget_bytes（字节）、high_percent、low_percent、minimum_days；默认500000000/80/60/8，低水位至少低5个百分点，最短8天。响应包含policy.revision、database_bytes、maximum_budget_bytes、effective_budget_bytes、status、protected_from、last_run_at及last_compacted_rows。预算受显式部署方案上限约束，不自动切换套餐。普通成员无此管理权限。

高水位启动，后台每15分钟最多32条，低水位停止；空间充足时无需按Agent数量调整天数。本月明细、最短保留窗口和每epoch最新累计样本受保护，小回执保留原机器/批次ID/哈希，旧ID不能重新记账。必要事实本身超预算时status=protected并告警；只清理Agent用量明细，不删除其他业务。高水位等待执行为pending，reclaiming为进行中，idle与disabled分别表示未清理/停用。提高预算不能恢复旧明细。

曲线响应新增history_removed_through（可空、UTC纳秒）与history_truncated；后者为true表示所查范围可能含已回收明细，不能把缺失当0或称为完整历史。当前日/月总量和累计基线保持，不代表无限保留所有原始样本。默认预算与验证边界见存储记录。
