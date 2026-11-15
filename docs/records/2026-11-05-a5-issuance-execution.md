# A5 原订单签发与持久恢复

## 实现与用户语义

证书签发成功仅表示已经取得可验证的证书，不等于节点收到或已加载；依旧保留外部证书路径。本轮没有新增页面或宣称自动签发已经开放。

issuance.go 复用已锁定 x/crypto/acme 的 CreateOrderCert/FetchCert，提交前核对原授权 valid、原订单 ready 和原 CSR；下载后重读原订单核对 certificate URL。对结果使用 Go X.509 验证显式操作员信任根、有效期、serverAuth、精确域名和原 CSR 公钥；拒绝额外身份、重复证书和超限链。信任根不能来自 CA 响应或成员请求。nil 使用系统信任库，因此 staging 根没有显式配置时不会假装信任成功。每次签发/读取有 25 秒总预算，沿用同源、无跳转、无隐式重试和响应大小限制。

execution_issuance.go 复用原订单 claim/账户绑定及私有 bbolt 库，独立 issuer-certificates-v1 保存 submitted/issued。立即提交前持久领取；并发、重启和完全相同请求只读原回执。网络或证书验证错误发生在提交后时保留 submitted，不自动重发 CSR。RecoverIssuance 仅通过原订单下载，错误不删除占用；LookupIssuance 读取历史事实，不宣称当前证书有效或已部署。原请求身份变化拒绝。单库至多 1024 条记录，不自动删除历史。

## 验证

- Go 全量与 acmeissuer race 检查通过；定向覆盖原 CSR 提交、丢响应后原订单恢复、原订单完成后禁止再提交、提交前领取失败、错误订单/CSR、错误公钥、过期/不受信任/重复证书链。
- 持久层覆盖四路并发、正常/丢响应、重启复用、原账户撤销后的历史读取与节点版本变化拒绝；每个场景仅一个 finalize 和一个 newOrder。
- pnpm check、pnpm build 通过；完整 pnpm test 520/520 通过，耗时约 396 秒，日志 /tmp/palsproxy-issuance-full.log。
- 使用本地 CA 桩和真实 X.509 签名验证；未访问真实 CA/DNS、未迁移预览库、无页面修改或新增截图验收。

## 下一步和整体剩余

需要接通操作员 staging 信任根配置、受控 HTTP 与 Worker 传输/持久任务编排、安全公开投影、Agent 领取证书与部署 ACK、失败任务释放与续期；随后按完整 A5 页面与业务流程验收，A6–A8 和其他未验收项仍保持完整范围。

## 库依据

[Go ACME 官方文档](https://pkg.go.dev/golang.org/x/crypto/acme)；实现同时核对项目实际锁定 v0.49.0 的 rfc8555.go。复用库的 JWS、nonce、finalize、轮询与 PEM 下载，不自行实现 ACME 协议。
