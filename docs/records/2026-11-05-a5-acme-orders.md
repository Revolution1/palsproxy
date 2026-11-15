# A5 ACME 订单适配器

新增 apps/agent/internal/acmeissuer，复用已锁定的 golang.org/x/crypto/acme v0.49.0（从间接依赖调整为直接依赖，无版本升级）。它是后续受控签发执行器的基础，不接入普通 managed 节点运行，不向节点下发 CA 账户密钥或 DNS 凭证。

CreateOnce 与 Read 分开：前者单次调用最多一个 newOrder POST；后者仅对持久订单 URL 做 POST-as-GET。显式关闭库内 5xx/429/badNonce 重试，不调用组合创建/轮询接口。调用方必须在外部请求前原子领取并保存一次性提交状态；适配器不提供跨调用幂等性。创建失败或响应不可信均返回固定 outcome unknown，不能据此自动重新创建。已有 URL 可读取；连 URL 都丢失的结果继续保留未知状态，不能声称可以自动恢复。

公开构造入口仅固定 Let's Encrypt staging；要求已有 P-256 账户签名器和同环境账户 URL，不隐式注册账户或同意条款。HTTPS 正常校验证书，禁用环境代理/跳转；实际请求和返回的订单、授权、finalize、证书 URL 均限定目录同 origin。每请求 20 秒、响应最多 1 MiB，错误不透传供应商文本。单域名精确匹配且沿用现有 Intent 校验，拒绝通配符、多名称和未知状态。Read 保持调用方原订单身份，即使响应没有 Location 也不生成新身份。

本地 TLS 测试运行真实 ACME 库，包括 ES256 JWS/KID/目标与载荷绑定检查；它是协议桩测试，不是完整 CA 签发验证。覆盖正常创建/读取、503、badNonce、创建后丢响应、307、超大响应、错误/额外名称、外部 finalize、外部目录入口与无效输入。逐例断言 newOrder 次数，测试不调用外部 CA 或 DNS。

实现依据：锁定版本的 acme/http.go、rfc8555.go 和 types.go；[官方 staging 文档](https://letsencrypt.org/docs/staging-environment/)核对目录与环境隔离。完整端到端后续需 Pebble/staging 验证，当前不声明已签发证书。

未完成：CA 账户生命周期、持久订单领取/恢复与当前成员授权、DNS-01 准备/验证及 TXT 精确清理、finalize/链获取、发行回传、Agent 激活与续期、节点页面状态。没有公开 API/capability 或 UI 变化，不以已有页面截图证明此流程完成。A5 和整个对齐计划保持进行中。

验证：go test ./... 与 go test -race ./internal/acmeissuer 通过；pnpm check、pnpm build 通过；完整 pnpm test 479/479 通过，0 失败/跳过，耗时 358316ms。首次受限执行无法监听本地端口，使用获准的本地测试权限后正常通过。日志：/tmp/palsproxy-acme-orders-go.log、/tmp/palsproxy-acme-orders-race.log、/tmp/palsproxy-acme-orders-check.log、/tmp/palsproxy-acme-orders-build.log、/tmp/palsproxy-acme-orders-tests.log。
