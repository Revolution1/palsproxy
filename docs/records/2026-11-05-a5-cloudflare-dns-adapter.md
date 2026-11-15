# Cloudflare DNS 供应商适配器

安装并锁定官方 cloudflare 7.3.0；通过 tree-shakable client 只装配 BaseZones 与 BaseRecords，复用官方类型、认证和请求实现。`adapters/cloudflare-dns.ts` 提供区域读取、精确名称的完整记录快照和一次性批量提交。尚未接入路由、凭证仓库或网页，不声明托管 DNS 已可使用。

## 已实现

- 构造参数仅允许服务端确认的 token、zone ID/名称、明确名称集合；名称必须属于该区域。固定 Cloudflare API origin 和 zone 路径，显式禁用环境 API Key/Email/ServiceKey 回退，maxRetries=0、logLevel=off。
- 每个请求最多十秒，记录列表总体十五秒；不跟随 3xx，响应体上限 2 MiB。错误只抛固定代码，丢弃供应商错误内容与 SDK 请求信息。token 使用私有字段，不通过适配器响应返回。
- SDK 分页返回的信息仍需运行时校验：page/count/total_count/total_pages、ID 去重、精确名称、总数稳定与完整结束。最多 1000 条、10 页，超过或截断拒绝，不把部分结果当完整记录。
- 记录投影保留地址/TTL/代理状态及 provider ID。元数据（修改时间、注释、标签、settings/meta）参与摘要，不直接进入安全投影；供应商元数据变化可使预览失效。
- 批量提交仅接受已规划的 A/AAAA、DNS-only、授权名称。更新使用 patches 保留 ID 和无关元数据，禁止用 puts 完整覆盖；重复/跨名称/跨类型记录 ID 在发请求前拒绝。此层不替代业务层的当前所有权、Key 权限、节点版本、绑定锁和预览指纹检查。
- 成功回执校验各操作数量、ID 格式、ID 唯一及更新/删除 ID 与提交相符，返回 created/updated/deleted ID。后续须重新读取供应商记录并保存确认基线，accepted 不表示公网解析已生效。
- 写请求网络失败、十秒超时、5xx、非法成功包或不完整回执统一 outcome_unknown，不自动重试。401/403 为 access_denied，429 为 rate_limited；不直接暴露 SDK 异常。

## Workers 验证发现

初始配置使用 redirect:error，在 Node 测试中通过，但实际 workerd 拒绝这一模式。现改为 redirect:manual 并主动拒绝 3xx。运行时测试通过 Miniflare outboundService 接收所有供应商请求，验证区域/列表/批量请求正常执行、跳转不访问外部地址，未启用 nodejs_compat。

专项还覆盖分页变化/缺页/重复/错误名称、环境凭证隔离、元数据摘要、最小 PATCH、参数越权、异常成功包、丢响应无重试、权限错误、限流、响应大小和真实十秒超时。全部测试只用虚构 token 和地址，没有读取或修改真实 DNS。

## 接入边界与下一步

区域可读不等于令牌有写权限；首次真实操作前不能显示“写权限验证通过”。连接创建/轮换/撤销需要现有 AES-GCM 存储和独立版本，密文用途绑定连接 ID 与所有者；明确名称集合为应用授权边界，不能把供应商 zone token 当作记录级授权。

正式预览服务还必须检查父级 NS 委派/区域状态（仅精确名称记录不足以证明该 zone 当前权威）、当前用户/机器/Key 权限和绑定占用，读取完整快照并生成有期限的服务端预览。确认后先写 operation 意图、取得 zone/FQDN 锁、重新读供应商快照比较；未知结果先恢复查询，不直接重放创建。丢失回执的创建归属需要 operation 标记和明确恢复策略，不能把同时出现的陌生记录自动认领。业务侧全部完成并验证后才注册 capabilities/OpenAPI 和网页操作。

供应商并发仍有前后读取之间的窗口；不得以本地锁宣称阻止 Cloudflare 控制台改动。遵循 [官方 SDK](https://github.com/cloudflare/cloudflare-typescript) 的 Workers 和重试约定，以及 [批量 DNS 变更文档](https://developers.cloudflare.com/dns/manage-dns-records/how-to/batch-record-changes/) 对传播一致性的限制。

本轮未修改页面，上一轮演示/真实连接页中的授权选择、预览和证书自动化差异继续保留；A5 与全计划未关闭。未迁移人工预览库、未提交、未部署。

验证结果：pnpm check、pnpm build 通过；完整 pnpm test 428 项通过，0 失败/跳过，日志 /tmp/palsproxy-dns-provider-tests.log。全量运行启动后补强回执 ID 校验和跳转/超时测试，最终 11 项专项（含真实 Workers 运行时及十秒超时）全部通过，日志 /tmp/palsproxy-dns-provider-focused-final.log；检查/构建也已在回执修改后重跑。未将较早完整回归称为末尾修改后的全量验证。
