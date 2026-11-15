# A5 公共 TXT 可见性

## 技术依据

复用项目已锁定的 github.com/miekg/dns v1.1.72（从间接依赖改为直接依赖，无版本变化），通过固定 https://cloudflare-dns.com/dns-query POST application/dns-message。依据 [Cloudflare 标准报文文档](https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-wireformat/) 与 [RFC 8484](https://www.rfc-editor.org/info/rfc8484/)；避免手写 DNS 压缩、TXT 分段与展示字符串转义解析。

## 实现

publicTXTResolver 只接收原订单派生的精确 _acme-challenge 名称和 SHA-256 base64url 摘要。固定端点、无环境代理/跳转/授权头，5 秒期限、65535 字节和 256 条答案限制；核对响应、问题、类型/class、完整性和状态。TXT 多段按标准拼接比较；拒绝不相关 TXT，挑战别名明确为 alias，不跟随到未授权目标。

观测分 visible/missing/alias/unavailable/not_required，包含 observed_at、ttl、dnssec_verified；HTTP Age 扣除缓存时间，TTL 为零仍表示“刚看到”，不能据此宣称有可用的新鲜期。AD 只是递归解析器的验证标识。一个公共解析器的可见性不等于所有 CA 视角传播完成。

执行器新增 /v1/orders/dns-visibility，复用原 claim/订单/账户检查及 HTTP 预算。CA 已验证时不进行多余 TXT 查询。Worker 适配沿用相同传输核对完整节点/域名/原订单，并拒绝过旧或未来时间的观测。公共解析仅观察，不写 DNS、不接受挑战、不安装证书；后续挑战提交须在原任务授权和新鲜期限内持久领取，当前仍待接。

## 验证

- Go 本地模拟标准 DNS 报文覆盖分段 TXT、其他 TXT 共存、Age、错误问题/ID/类型、截断、CD、SERVFAIL、别名、不相关答案、NXDOMAIN、空结果、超大/畸形响应、跳转和取消；原执行器 HTTP 端点同时验证原订单绑定。
- Worker 适配 4/4 通过，包含时间、TTL、状态与原 proof/订单绑定拒绝。
- go test ./...、go test -race ./internal/acmeissuer、pnpm check、pnpm build 通过。
- 完整 pnpm test 510/510 通过（379015 ms），日志 /tmp/palsproxy-txt-visibility-full.log。
- 上轮完整回归 509/509 通过。无真实 CA/DNS 请求、预览库迁移或 UI 改动，无新增截图结论。
