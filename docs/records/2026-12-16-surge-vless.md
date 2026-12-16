# Surge 原生 VLESS 导出

## 范围

参考 Sub-Store 的 [Surge 参数映射](https://github.com/sub-store-org/Sub-Store/blob/08f69a5e8e132034d49133108f1fa2f21dfb5c32/backend/src/core/proxy-utils/producers/surge.js#L601) 和 [Mac 原生输出路径](https://github.com/sub-store-org/Sub-Store/blob/08f69a5e8e132034d49133108f1fa2f21dfb5c32/backend/src/core/proxy-utils/producers/surgemac.js)，按 [Surge VLESS 文档](https://manual.nssurge.com/policies/vless.html) 在现有渲染器内实现。客户端要求 Surge Mac 6.12.0+ 或 iOS 6.0.0+。没有外部程序、版本探测或新的出站请求。

- 两个目标共用协议列表和参数检查。保留来源授权、必选来源、节点限制、分组和分发准入。支持当前来源模型接受的 TCP、WS、HTTPUpgrade、TLS gRPC 和 XHTTP，含 TCP REALITY、Vision 及 VLESS Encryption。REALITY 使用公钥、短 ID 和 SNI，普通 TLS 默认验证证书。沿用客户端默认指纹。
- H2、明文 gRPC、关闭 UDP、普通多路复用、ECH、XHTTP 分离下载以及无法安全编码的请求头排除在输出之外。不把这些节点转换为其他传输。XHTTP 头部、路径、加密材料、连接凭据和 REALITY 参数在预览中脱敏。
- 现有订阅在下次请求目标格式时使用新逻辑，无需重新添加来源。无新增数据库访问、迁移、后台任务或依赖。未测量线上 CPU 或 Free 额度。

## 本地验证

- 使用本机 Surge Mac 6.13.0 的 `surge-cli -c` 检查 8 个合成节点的完整配置和脱敏预览，均通过。覆盖明文 TCP、REALITY + Vision、TLS + Vision、WebSocket、gRPC、HTTPUpgrade、XHTTP 与 VLESS Encryption。
- 另用六个合成来源组合 174 个 Trojan、58 个含会话参数的 AnyTLS 和两个 VLESS 节点。Surge 和 Surge (macOS) 均保留 234 个节点，完整配置与脱敏预览通过同一客户端离线检查。未下载私人订阅，未验证真实节点连通性或 iOS 客户端。
- Worker 专项验证了必选来源、失去授权后的诊断、预览脱敏、不同格式的实际链接下载与稳定节点引用。浏览器专项在中文和英文环境验证了复制 Surge (macOS) 链接时同时保留 VLESS 与 AnyTLS，其他协议的排除提示仍可见。

## 批次检查

`pnpm check`、`pnpm build`、`git diff --check` 和两项浏览器专项通过。`pnpm test` 共 1023 项，1019 通过，3 项按环境条件跳过。唯一失败项是共享来源的 D1 生命周期用例，原用例依赖普通 VLESS 在 Surge 中被排除。将两条合成输入改为 H2 并关闭 UDP，保留原有的分流拒绝、来源计数及并发授权断言，单独复跑该文件通过。未重复全量回归。
