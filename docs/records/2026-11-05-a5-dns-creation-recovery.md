# A5：新增 DNS 记录的未知结果恢复

## 为什么先做恢复

确认执行不能把超时直接当作未执行：供应商可能已经写入记录，客户端或 Worker 却没有收到回执。重复 POST 可能产生重复记录；仅凭同名同地址又可能误接管他人的记录。

本次为官方 DNS 适配器的新增记录加入必需的服务端 operation UUID，写入备注 `palsproxy:v1:<uuid>`。不写入用户、凭证、订阅链接等信息；只给新记录添加备注，PATCH 保留已有备注等元数据。更新/删除仍依赖已知 provider record ID 和新鲜版本检查，本次恢复方法专用于初次创建。

## 免费部署约束

Cloudflare 记录标签在免费套餐不可用，而备注可用（免费套餐 100 字符）。标记长度小于 100，使用备注而非付费 tags。记录备注不参与 DNS 应答和传播，仅 Cloudflare 账户成员可见。

依据：[Cloudflare record attributes](https://developers.cloudflare.com/dns/manage-dns-records/reference/record-attributes/)、[Batch DNS Records](https://developers.cloudflare.com/api/resources/dns/subresources/records/methods/batch/)。供应商数据库事务不代表全网 DNS 原子传播。

## 恢复判断

- 复用受限 Cloudflare SDK 读取目标名称完整分页，并在适配器内比较备注。普通 records() 输出不返回原始备注或操作标记；未新增 HTTP 接口。
- 只有标记、域名、记录类型、规范化地址、TTL、DNS-only 和完整数量与原始意图一致，且没有其他地址/别名/委派冲突，才返回 confirmed 和可保存的记录快照。
- 无记录或仅部分记录返回 unconfirmed，禁止据此重新执行创建。
- 相同地址但无正确标记、标记被修改、内容/TTL/代理被改动、重复标记记录或额外冲突记录返回 conflict，不自动收养或删除。
- TXT/MX/CAA 等不冲突记录保持不动。操作标记不是安全授权，也不能抵抗拥有供应商账户写权限的人伪造标记；调用方仍须核对本地已保存意图、当前权限和版本。

领域比较位于 `domain/dns-creation-recovery.ts`，复用 Zod、ipaddr 和既有 DNS 安全记录契约；外部 I/O 仍只在 `adapters/cloudflare-dns.ts`。无 HTTP/页面能力扩张，无真实外部 DNS 写入。

## 完整确认流程仍待完成

提交前必须持久化操作意图和取得 zone/FQDN 锁、重新检查预览与授权；先持久标记“即将提交”，再执行一次供应商写入。未知结果锁不能因简单超时自动释放后重发；通过本次只读核验和人工冲突处理推进。核验后写 DomainBinding 的归属快照，区分供应商已确认、公共解析、证书、Agent 配置和代理连通各阶段。服务端提交 API 和页面确认按钮仍未开放，A5 与全计划保持进行中。

## 验证

专项覆盖操作标记必需、无付费 tags、原元数据保留、匹配/缺失/部分/外部/重复/修改冲突、规范化 IPv6、公开输出不泄露备注。实际 Workers fixture 模拟批量写入已保存但返回 500，随后读取恢复；计数断言只有一次写入，不使用真实 DNS 凭证。最终回归结果后附。

最终验证：`pnpm check`、`pnpm build` 通过；完整回归 442 项全部通过，无失败或跳过（约 295 秒）。先前 12 项适配器/领域专项与最终 4 项领域/Workers 运行时专项通过。日志 `/tmp/palsproxy-dns-recovery-{check,build,tests,focused,runtime}.log`。本次无页面变化，未声称新的截图验收，未操作真实供应商、未提交/推送/部署。
