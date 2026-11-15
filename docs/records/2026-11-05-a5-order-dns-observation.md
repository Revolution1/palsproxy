# A5 原订单 DNS 验证信息读取

## 实现

独立签发执行器新增内部 POST /v1/orders/dns，复用专用认证、单请求并发上限、严格 JSON、请求/响应预算和超时。请求仍是完整原 claim，不接受额外订单 URL。AccountStore.ReadOrderDNS 先读取持久原回执，要求 order_known，再重新核对账户状态，通过现有 x/crypto/acme DNS 适配器读取原订单和授权。

返回原订单回执与精确 DNSProof。Worker CertificateIssuer.dns 复用相同 HTTP 传输和身份核对，额外验证完整机器/节点/任务版本/域名，以及控制面传入的原订单 URL。pending 必须包含精确 _acme-challenge 名称、TXT 值和挑战状态；已获 CA 验证的 valid 不携带待写入 TXT 数据。

读取不会创建新 CA 订单，不会接受挑战、写入/清理 TXT 或安装证书。账户当前不可用时拒绝继续，原事实回执仍可独立查询。当前只接内部执行器与 Worker 适配器，尚未接持久挑战编排或成员页面，不增加面向成员的签发成功声明。

## 验证

- 本地 TLS CA 桩与真实执行器 HTTP handler 验证原账户 POST-as-GET、持久订单绑定、未知/被替换任务拒绝、账户撤销拒绝、原回执保留；订单创建计数不增加。
- Worker 适配测试 3/3，覆盖原订单 URL、节点/版本/域名、授权状态、TXT 格式及外部挑战 URL 的拒绝和 valid 无 TXT 情况。
- go test ./...、go test -race ./internal/acmeissuer、pnpm check、pnpm build 通过。
- 完整 pnpm test 494/494 通过（360517 ms），日志 /tmp/palsproxy-order-dns-full.log。
- 未调用真实 CA，未改 DNS、预览数据库或 UI；没有新增截图验收结论。
