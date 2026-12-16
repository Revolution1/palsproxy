# 客户端验证矩阵

完整配置支持 Mihomo（Clash Meta）、sing-box、Surge 和 Surge (macOS)。支持范围由共享契约和各目标序列化校验决定。已实测本地组合不代表公网、其他平台或Surge原生连接已验收。

## 节点列表与通用链接

[输出选择](subscriptions.md#选择输出格式)与本地验证覆盖 14 种选择。格式参考 [Sub-Store 输出模块](https://github.com/sub-store-org/Sub-Store/tree/08f69a5e8e132034d49133108f1fa2f21dfb5c32/backend/src/core/proxy-utils/producers)，使用本项目的节点模型和序列化代码。支持范围按协议和参数组合判断。

- 通用链接使用 `target=auto`。客户端识别覆盖 Mihomo/Clash、sing-box、Surge、Surge Mac、Shadowrocket、Stash、Surfboard、Loon、Egern、Quantumult X 和 V2Ray。未识别时，显式请求 JSON 返回节点数组，其余返回 Base64。指定具体格式优先。
- Surge (macOS) 采用与 Surge 共同支持的原生协议及配置语法，不调用外部程序。网页提供配置文件，链接下载附带同目标的托管更新地址。
- Stash、Shadowrocket、JSON 复用已有的客户端节点字段投影。Stash 的 VLESS 使用 sni。Egern 用协议名包裹节点属性。列表只包含客户端连接字段和输出名。
- URI 与 V2Ray 支持 SS、Trojan、VMess、VLESS、AnyTLS、HTTP、普通 SOCKS、Naive、Hysteria 1/2、TUIC 的可表达组合。含独立 TLS 设置的 SOCKS、要求特定跳跃间隔的节点等会被排除。
- Loon、Surfboard、Quantumult X、Egern 适配 SS、Trojan、VMess、VLESS、HTTP、SOCKS、AnyTLS、Hysteria 2 的常用组合。Surfboard 与 Egern 另支持 TUIC。复杂传输、额外插件、部分加密方式、复用、ECH 和跳端口等有各自限制，具体看当前节点的兼容性预览。
- 所有列表排除带目标地址限制的节点，保留必选来源校验。节点列表不提供策略组与分流规则，完整配置的能力见上表。各平台实机导入和连通性需分别验证。
