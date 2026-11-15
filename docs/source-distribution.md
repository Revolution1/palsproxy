# 来源分发 IP 名额：当前实现

2026-10-30，alpha.10。本页描述真实 API、页面和准入服务；当前[订阅下载](subscriptions.md)已复用准入和来源裁剪。[完整设计](source-distribution-policy.md)中的模板执行和设备暴露名额仍待实现。

## 从用户视角操作

打开来源库 → 自己的来源 →「分发 IP 名额」，设置开关、最多不同出口 IP 数、滚动窗口。默认关闭，预填 5 IP／6 小时；支持 1–1000 IP、5 分钟至 7 天。窗口统计不是代理在线设备数；多个设备可能共用一个 IP，一个设备也可能换 IP。

页面展示当前窗口计数和共用额度的来源。调整策略会影响这些来源，降低上限不删除已有记录。名额已满时内部准入拒绝新 IP，窗口内已有 IP 仍可刷新；未来输出层须按准入结果裁剪来源，再重新验证配置。关闭限制仍保留记录，不提供清零或拆分接口。

同一所有者重复导入同一 URL，或包含相同连接身份的节点，自动共用额度。身份使用协议、规范化主机、端口和密码的 HMAC，忽略名称、UDP、cipher、SNI、ALPN 等不会可靠区分上游账户的选项；URL 使用规范化 URL 的独立 HMAC。没有将 URL、密码、地址或原始客户端 IP 写入索引。v2 身份摘要用于全实例相同账户识别；同时保留所有者范围的 v1 摘要以兼容历史 URL。索引仍保存各自所有者与本地限制组，不合并来源所有权，页面不透露其他人的私有来源。

旧身份永久保留：改名、换凭证、替换节点、归档再导入都不能清空已知关联。只要输入节点集合有重叠，就合并整个来源额度；这可能比上游限制更保守。更换完全不同的账户也不自动拆分旧额度。

同账户的不同域名、端口、URL 参数或完全不同的节点集合不一定能识别。所有者应使用「与其他来源共用名额」手动关联。合并保留 IP 记录的并集，同 IP 取最近时间；采用已启用策略中最小的上限和所有组中最长的窗口。此设置不能保证不会触发上游限制，也看不到绕过 PalsProxy 的外部使用。

跨所有者分别导入相同 URL/连接身份时，各自来源、分享和策略仍独立，但分发按关联账户的 IP 并集计算。支持间接关联：A 与 B 有相同身份，B 与 C 有相同身份，则三者共同计数。有效策略取关联组中最小的已启用上限和最长窗口；任何一方关闭自己的限制都不能关闭其他方的限制。页面分别展示自己的可编辑设置与只读 effective_policy，计数按有效窗口汇总，来源名单只含本人管理的来源。账户关联只收紧容量，不授予来源读取权限。

## API 与权限

| 操作 | 接口 | 权限与版本 |
| --- | --- | --- |
| 读取策略、聚合计数和关联来源 | GET /api/v1/sources/{id}/distribution | 仅所有者；Key 需 sources:read 与组内全部来源 ID |
| 修改共同策略 | PUT /api/v1/sources/{id}/distribution | 仅所有者；sources:policy，If-Match 使用限制组 revision |
| 合并来源额度 | POST /api/v1/sources/{id}/distribution/merge | sources:policy；If-Match 为当前限制组 revision；body 提供 target_source_id、target_revision |

策略 body 为 enabled、max_unique_ips、window_seconds。读取响应包含 effective_policy 和 index_ready，不包含 IP/hash 或凭证。来源 revision 与限制组 revision 不同，不可互换。合并、自动重复识别可改变组 ID/revision，写入后重读状态；并发冲突返回 409，不重置记录来强行重试。

Key 修改共同策略必须覆盖组内所有来源。重复导入导致合并时也需要 sources:policy 及所有受影响来源 ID；不能用 allow_create 间接修改未授权的既有来源。用户会话与 Key 共用服务和 D1 事务。普通成员只能维护自己的来源；管理员身份不越过私有来源授权。

## 存储、升级和准入

迁移 0007 建立限制组、来源绑定和 IP 时间记录；0008 建立凭证身份索引与快照索引标记；0009 加入身份版本和全实例关联版本。所有新来源在创建事务内完成索引；替换、刷新在同一事务内更新节点快照和关联。发现并发身份变化时整次写入回滚，避免留下独立的第二份额度。

旧数据库需要先应用全部迁移。所有者下一次通过真实会话创建、更新、替换或刷新来源时，服务读取其历史加密快照和当前加密 URL，逐来源完成索引；不改变已有节点快照或分享范围。失败可重试，已完成的索引保留。API Key 不执行旧数据回填：返回 storage_unavailable，要求所有者先通过页面保存来源。实例内仍有未升级到 v2 的来源时，index_ready=false，内部准入整体拒绝，避免未识别的跨所有者关联漏计；每位已有来源所有者需通过正式会话保存一次来源。当前本地样本较小；大规模历史回填的分批后台任务尚未实现。

内部 DistributionAdmission 在一个 D1 batch 中复核操作者会话/Key、来源状态与 revision、实时分享/分组权限、限制组 revision，然后预留 IP 名额。事务还校验账户关联版本，避免新副本/新身份在读后并发加入时漏计；关联账户内跨所有来源、所有者、下游成员与订阅统一计数；并发争抢最后名额只准入一个新 IP。窗口为 last_issued_at > now − window_seconds，拒绝不续期；记录至少保留支持的最大窗口 7 天，增加窗口不会从零开始。没有 KV 或内存回退。

计数使用全实例 HMAC 去重；IPv4-mapped IPv6 与 IPv4 等价。历史 owner 范围的 IP 摘要不清除：请求到来时识别对应旧摘要，保留时间戳并转入新摘要，已有 IP 仍能刷新。尚未再次出现的旧摘要保守参与并集计数，直到窗口过期；跨用户同 IP 的旧记录可能暂时多计。账户关联查询最多接受 200 个限制组、50 个候选来源；超出拒绝处理，不截断或跳过限制。DISTRIBUTION_IP_MODE=cloudflare 只接受带 Cloudflare request.cf 的直接入口 CF-Connecting-IP；拒绝 CF-Worker 子请求、跨 zone 固定 Worker IP 和 Pseudo IPv4 覆盖地址。忽略 X-Forwarded-For 及任意测试 IP 头。mode=local 仅在 HTTP 环回 APP_ORIGIN 下返回固定 127.0.0.1；不能用于模拟多 IP。未配置/无法识别时，受限来源不准入，未限制来源仍可通过内部检查。该提取器尚未在云部署验证。

准入记录写入成功不等于客户端收到或使用节点。当前订阅下载已接入统一边界，校验 required 来源、订阅凭证与裁剪后配置，并禁止共享缓存/304 绕过；client_targets 声明 clash-meta。将来模板导出、真实数据试运行和历史产物也必须接入同一边界，不能另开不计数的秘密导出路径。详见 [订阅实现](subscriptions.md)。

实现选择见 [ADR 0006](decisions/0006-distribution-transactions.md)；验证见 [本轮记录](records/2026-10-30-source-distribution.md)。

## 我的分享批量统计

POST /api/v1/source-usage/summaries（getSourceUsageSummaries）读取当前来源页的统计。body 为 sources 数组，每项包含 id 与 revision，1–50 项且 ID 唯一，最多 8 KB。会话与 API Key 均要求当前来源所有者，Key 需 sharing:usage:read 及所有请求来源范围。响应 private,no-store；本接口是只读查询。

每项返回 source_id、summary、budget，顶层 observed_at。summary 为全部成员汇总，包含自用和暂停绑定，last_distributed_at 为全量最近分发，无记录为 null。预算按关联账户汇总，自建来源为 null。预算 observed_at 与响应时间分别保留；任何计数均不能解释为真实在线设备数。

来源版本或最终权限检查冲突返回 409，重新读取来源页后提交新版本，避免拼接不同版本结果。明细继续使用 GET /sources/{id}/usage 分页读取。跨所有者的账户策略会影响名额，但结果不暴露其他人的来源、收件人或原始 IP。
