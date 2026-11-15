# A5 挑战持久执行

## 实现

AccountStore 扩展独立 issuer-challenges-v1 bucket；不改旧订单/账户记录格式。一个原 claim 只能关联一份 pending DNSProof。挑战记录绑定原订单回执、账户、CSR、节点/域名与完整 proof，不允许不同 proof 复用已提交身份。

ExecuteChallenge 先检查原订单与当前账户，重新获取 CA proof，再读取公共 TXT。只有 visible 且剩余 TTL > 0、观测年龄小于 TTL 和 60 秒时才可保留提交。保留后调用现有 ACME 单次接受适配；在最终 CA 接受前再检查新鲜期限。丢失、畸形或未知响应保留 submitted，不隐式重试。并发和进程重启只读取同一持久回执。CA 已验证原授权时记录 valid，不再次提交。

LookupChallenge 仅查询原持久事实，允许在账户后来撤销时恢复回执，不恢复继续签发权限。receipt 中 proof 是原提交快照，acceptance_state 是提交回执，不冒充当前 CA 授权状态；后续须单独读取当前原授权并处理终态。

独立执行器新增认证端点 /v1/orders/challenge-accept 与 /challenge-lookup，复用 body/timeout/并发预算。Worker CertificateIssuer.challenge 复用传输，验证原 claim 与完整 proof 相等。无新增成员 capability、自动轮询、最终签发/部署入口。

## 验证

- Go 覆盖并发单接受、丢响应、重启、撤销后的原回执读取、不同 proof 拒绝、不可见时不消耗本地提交、已验证授权跳过、真实 HTTP handler、TTL/未来/过期观测和最终回调阻断。
- Worker 适配 5/5 通过，接受各类合法回执阶段，拒绝错误 claim/proof/状态并避免对错误输入发送请求。
- go test ./...、go test -race ./internal/acmeissuer、pnpm check、pnpm build 通过。
- 完整 pnpm test 511/511 通过（375106 ms），日志 /tmp/palsproxy-challenge-full.log。
- 上轮完整回归 510/510 通过。无真实 CA/DNS 请求或预览数据库迁移，无页面变更和新增截图验收结论。
