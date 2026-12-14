# 线上调试 Playbook

用于故障定位与已授权范围内的修复。先核对实例、时间范围、当前部署版本和最后一次变更；从只读信号开始，一次改变一个变量。保留现有会话与用户手测环境。

## 按症状选择信号

| 症状 | 首先检查 | 不能据此下结论 |
| --- | --- | --- |
| 登录后回到绑定/登录页 | 正式回调阶段码、会话接口、Owner 绑定状态、认证配置版本 | HTTP 303/页面 200 不等于已登录 |
| 来源同步/订阅失败 | 任务状态、授权/分发裁剪、源版本、构建错误码、Agent 新鲜度 | 下载返回 200 不代表节点可用 |
| 节点不可用 | desired/applied 配置、监听、心跳、握手、真实出口分层检查 | SSH/心跳/容器 running 不能代表端到端可用 |
| 任务一直 ready | 实际 Cron、创建/过期时间、租约、固定 dispatch 阶段 | 等待不自动等于 CPU 超限 |
| 监控在线为零或流量不符 | sampled_at/valid_until、统计口径、epoch 与累计字符串 | unavailable/stale 不是 0，累计不是月度 |
| 浏览器报错很多 | 请求所属域、发起方、正式 API 响应、静态包版本 | 扩展请求 404 不等于站点故障 |

只采集固定阶段、状态、HTTP 状态码、任务/request ID、时间与计数。Tail/错误 SDK 可能包含 URL、请求头和原始异常，须在输出前白名单投影；不要先把原始日志落盘再脱敏。证据目录权限 0700，私有文件 0600。

来源同步先对照同一来源的任务状态、最近错误和最后成功时间。带数字的 `source_http_NNN` 表示上游实际响应状态，详情和更新记录均可查看。旧版 `source_http_error` 只能定位到非成功 HTTP 响应；没有当次状态证据时不推断具体码，也不从当前排队状态推断上次抓取尚未执行。独立本地实例可复查当前链接，但请求的时间和出口可能不同。[来源排查与本地验证](../records/2026-11-27-source-refresh.md#正式站反馈的来源为何同步失败)

订阅只有兜底规则时，先核对下载配置的策略组和目的地规则数，再查来源最近实际识别的格式。纯 URI/Base64 节点列表没有上游策略；完整 Clash 配置可与本地缓存做脱敏对照，分别核对能解析的规则和最终生成的规则。部分服务通过专用订阅链接选格式。[来源格式与默认分流实测](../records/2026-12-02-subscription-routing.md)

同一订阅在桌面客户端成功而 Worker 失败时，先用无凭据的回环接收端对照实际请求，再按同域名核对分流和上游公开的网络条件。Cloudflare 机房代码与出口国家是两个指标。只有确切的上游事件或响应才能归因到特定防护规则。客户端已有缓存可独立验证解析、快照和配置生成。[实测记录](../records/2026-11-27-source-refresh.md#下载请求对照与导入修复本地)

排查上游 403 时，结合响应类型、明确的拦截页标记，以及上游实际给出的错误编号和诊断头（如 `cf-error-type`、`cf-error-origin`）确认失败阶段。只记录这些固定字段。仅有 Cloudflare 的 `Server` 或 Ray ID 无法区分源站与边缘错误。验证导入兼容性时，同时考虑桌面客户端拿到的格式，以及上游给未识别客户端的默认格式。[403 与通用格式实测](../records/2026-11-27-source-refresh.md#403-复核与-xboard-通用格式)

## GitHub 登录

使用 `/api/v1/auth/methods`、`/api/v1/auth/session` 与安全阶段日志区分 start、authorization response、token、用户资料和会话提交。Owner 初始化成功不等于 GitHub 首次绑定成功；检查已验证主邮箱及原绑定要求，不改数据库成员身份。

历史故障中回调 `iss` 要求为 `https://github.com/login/oauth`；适配器位于 [github.ts](../../apps/worker/src/adapters/github.ts)，专项见 [github-diagnostics.test.ts](../../apps/worker/test/github-diagnostics.test.ts)。需要修改时先复核当前 provider 契约，保留 state/PKCE/issuer 校验，不用关闭检查恢复登录。保留正确 issuer 正例及错误/重复 issuer、错误 state 的拒绝用例。

敏感操作提示近期认证不足时，走账号页正常 GitHub 再认证，保留当前有效会话；不主动注销 Owner、不注入 Cookie/会话或伪造令牌。1Password 等扩展的图片 404 与站点回调分开判断。

## Workers 原生运行时与探测

Node mock 通过而线上失败时，在不绑定生产 DB/秘密的受控远端预览中做同一输入对照。已确认案例：保存原生 `fetch` 后以对象方法调用产生 TypeError，而全局调用或绑定 `globalThis` 可达执行器。修复见 [probe-executor.ts](../../apps/worker/src/adapters/probe-executor.ts)，回归见 [probe-diagnostics.test.ts](../../apps/worker/test/probe-diagnostics.test.ts)。不能在未看到错误原文时断言具体报错为 Illegal invocation。

诊断按 profile/configuration 解密、绑定/授权校验、executor 请求、receipt 提交分层；执行器区分 fetch、response、receipt body/validation、binding validation。仅记录固定阶段码，不记录正文或异常文本。目标需要 204，200 trace 页面不是有效成功目标。

Cron 变更历史上可延迟约 15 分钟；查供应商计划、实际派发和任务期限后等待或恢复，不换 request_id 重复创建任务。CPU 判断使用实际 outcome/异常类别与采样；Free 偶发超过名义预算仍成功，不证明持续可靠，也不授权开启脚本或付费。

## 收敛

区分事实、推测和待验证；根因需要受控对照，网络不通不能直接归咎供应商防火墙。完成最小修复及定向回归，再按批次做必要上线验收。停止预览和 tail、恢复诊断开关并清理临时凭证。模板见 [经验维护规则](README.md)，案例见 [Free 探测记录](../records/2026-11-09-free-probe-acceptance.md)。


D1 Free当日写入额度是账户范围；新建独立数据库不能绕过，迁移也会消耗写入。只读SELECT成功不代表业务请求可用：读取配置等路径可能先写入限流或访问时间。配额错误与业务500同时出现只构成线索，仍须区分直接错误证据与推测；不得为恢复请求跳过授权/限流，也不自动升级套餐。依据：[站点DNS扩展验收](../records/2026-11-10-site-managed-dns.md)。


## 原生ACME停在DNS准备

先查看业务阶段和原生订单持久状态，确认是否已有原订单；不要以重新申请绕过错误。真实CA可能返回客户端未使用的新挑战类型，必须只对所选DNS-01严格校验token，不假定所有挑战都有该字段。诊断只输出挑战类型、字段名和状态，不输出token、CSR或账户私钥。2026-11-11的dns-persist-01兼容修复与原订单恢复见[原生ACME记录](../records/2026-11-11-native-acme-foundation.md)。


## 分任务CPU与SQL计时

按[调度分组](../records/2026-11-11-background-scheduling.md)分别测空队列与真实待办，并记录每类已接收样本数、峰值、结果及负载；tail样本可能不完整，不能把成功请求数当作CPU样本数。D1侧SQL耗时和调用Worker CPU分开，检查扫描/返回行数及索引，优先让SQL返回有界候选并原子领取。限制到单项前检查无效队首是否会阻塞有效任务；筛选和领取均复核授权。HTTP调用调度服务只验证服务CPU，不代替真实Cron配置生效和触发验证。

D1迁移返回7429时按实际消息和官方DB overloaded说明处理，先退避并从迁移表记录断点继续；不把它等同Worker CPU超限或日额度耗尽。即使消息提到account load，也不能据此定位某个业务SQL；排队、窗口负载与平台暂态均可能参与。若低负载反复出现，结合SQL执行指标与平台状态调查。退避后迁移成功的证据见[分步签发真实云端验收](../records/2026-11-11-native-acme-admission-steps.md)。

服务器列表出现 database_write_budget_exceeded 时，先查看管理页各池已用、预占、熔断与重置时间，再区分普通业务、读取计数和平台额度。GET 也可能执行限流与计数写入。见[复现记录](../records/2026-12-14-machine-budget.md)。
