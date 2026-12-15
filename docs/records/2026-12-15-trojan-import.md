# Trojan 与带说明行的 Base64 来源导入

## 复现与适配

浏览器能解码输入，但 51 个 Trojan 节点都显式指定了 UDP 和跳过节点证书验证。原 URI 解析器不接收 udp，且只允许 allowInsecure=0。单独去掉其中任何一个选项仍为 0/51，两项同时去掉才可导入。所有节点同时指定的 peer 与 sni 一致。验证仅在本机内存中进行，不记录正文、连接地址或凭据。

参考 Sub-Store [Trojan 解析规则](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/backend/src/core/proxy-utils/parsers/peggy/trojan-uri.js#L102)和[默认端口处理](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/backend/src/core/proxy-utils/parsers/index.js#L2615)。该项目使用 [AGPL-3.0](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/LICENSE)，[解析入口](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/backend/src/core/proxy-utils/index.js#L109)有将失败行交给日志的路径。沿用已有 URL、Zod、YAML 和浏览器 Worker，独立实现字段映射，未复制上游源码、引入依赖或调用外部解析服务。

- URI 中的 Trojan、AnyTLS 和 VLESS 复用字段别名处理。UDP 接受 0/1 和 true/false。指纹支持 fp、client-fingerprint 与下划线形式，跳过证书验证支持 allowInsecure、insecure 和 skip-cert-verify 的写法。VLESS 证书开关沿用 TLS 下 0/1 的限制。peer 与 sni 一致时保留，冲突、重复参数和未知选项拒绝导入。
- Trojan 省略端口时使用 443。普通 TLS 支持显式跳过证书校验，未指定仍正常校验。Reality 禁止跳过校验。Mihomo、sing-box 和 Surge 保留该证书设置，Surge 无法等价表达指定的客户端指纹时使用默认值。上游订阅下载的 HTTPS 验证保持不变。
- 共享节点契约覆盖 API、编辑和脱敏预览。沿用原有请求与数量限制、授权、幂等、存储及调度，不增加迁移或外部请求。

## 本地验证

- 最终构建的解析 Worker 在离线 Chrome 读取原文件，51/51 成功，0 次外部请求。订阅链接正文的严格解析入口也通过。51 个不同名称对应 49 套连接参数。填充默认参数后，测试保存请求为 11917 字节。之前的 AnyTLS 配置仍可解析 58/58。
- 逐项在内存中核对输入与标准化节点。三种输出均保留 51 个条目及证书设置，Mihomo 配置可再次导入。未连接节点或验证连通性。
- 合成配置走本地 Chrome、workerd 与 D1。英文移动视口粘贴 Base64，确认跳过一条无效项后只创建一次来源。保存与最终订阅下载均保留 51 个条目，含两项同连接别名。中文桌面继续覆盖大型 AnyTLS 配置、修改后清除确认状态及下载。
- 未部署，未实测线上存储和 Cloudflare Free 预算。
- `pnpm check`、`pnpm build`、`git diff --check` 通过。全量 `pnpm test` 共 1003 项，1000 通过，0 失败，3 项条件测试跳过。此次 Trojan 验证覆盖输出内容和 Mihomo 回读，未进行原生客户端联网测试。

## 带说明行的 URI 订阅

第二份 Base64 在解码后以 REMARKS、STATUS 和注释开头，旧解析器只检查首行，导致整份内容被判断为无效。剥离文件头后 37 个节点均可通过。现有入口改为在解码后识别列表开头的已知说明行，支持明文、Base64、自动及显式格式。保留完整输入字节限制和原始 YAML 解析，说明行不计入 100 个节点和诊断序号。未知说明、列表中间的异常项仍按原有规则处理。没有新增网络请求或后台操作。

- 构建后的 Web Worker 在离线 Chrome 中从原文件解析 37/37，未发出外部请求。原有 51 个 Trojan 和 58 个 AnyTLS 样本均复测通过。浏览器端到端合成测试确认文件头未进入请求，错误序号仍按节点计算。
- 本地严格 Base64 入口也通过，37 个节点均启用 UDP、关闭 TFO、保留证书校验。Mihomo 及 sing-box 输出逐条核对通过，Mihomo 回读 37 个。最初的 Surge 兼容性筛选排除了 32 个指定 Firefox 指纹的节点。下方记录了修正后的结果。未连接真实节点、未部署。
- 文件头适配完成后，`pnpm check`、`pnpm build`、浏览器粘贴流程与 `git diff --check` 均通过。全量 `pnpm test` 1001 项通过，0 失败，3 项条件测试跳过。

## Surge 默认指纹

按用户要求，Surge 预览和下载均省略无法等价表示的客户端指纹，由客户端使用默认值。AnyTLS 和普通 TLS 的 Trojan 节点不再因指纹被过滤，兼容性响应不返回指纹提示。其他协议、传输、会话参数和证书校验规则不变。来源内容不改写，不涉及迁移、额外请求或后台任务。

- 本地将原样本经过解析、必选来源的兼容性筛选、脱敏预览和实际配置生成。37 个节点全部保留，不兼容数和跳过来源数均为 0。两种 Surge 输出与同节点未指定指纹时逐字节相同，37 项都保留证书校验及关闭 TFO 的设置。Mihomo 与 sing-box 各自保留 32 个 Firefox 指纹。
- 真实 API 的本地预览测试覆盖携带指纹的节点与另外三项不兼容节点共存的情形。输出测试同时检查 AnyTLS 和 Trojan。用签名已核验的 Surge Mac 6.6.0 所附 `surge-cli --check` 离线验证同结构的 37 项合成配置，返回 OK。未使用真实节点联网，未部署。
- `pnpm check`、`pnpm build`、`git diff --check` 通过。全量 `pnpm test` 1002 项通过、0 失败、3 项条件测试跳过。
