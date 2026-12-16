# AnyTLS 来源导入和粘贴诊断

## 问题与处理

Clash 文件的 58 个节点都带有原解析器未接收的五项 AnyTLS 参数，逐项移除才能通过原有严格校验。修复目标是在原请求、节点数和 YAML 限制内导入全部节点，并保留参数到客户端输出。

参考 Sub-Store 的 [AnyTLS URI 解析](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/backend/src/core/proxy-utils/parsers/index.js#L2150)和 [sing-box 转换](https://github.com/sub-store-org/Sub-Store/blob/9a564f1c4dd68c353902a25be8319c1bbb1af68f/backend/src/core/proxy-utils/producers/sing-box.js#L1182)，在现有模块中独立实现。未引入第三方解析服务、代码或依赖。

- Clash 按协议选择校验结构。AnyTLS 的 Clash 和 URI 共用选项解析器，接受连字符和下划线写法。URI 支持 fp、insecure 和省略端口时的 443。重复、冲突、非法和未支持的连接选项拒绝导入。省略证书选项仍校验证书。
- [Mihomo](https://wiki.metacubex.one/config/proxies/anytls/) 保留原生字段。[sing-box](https://github.com/SagerNet/sing-box/blob/v1.14.4/option/anytls.go) 使用 TLS uTLS 指纹、带秒单位的两个时长、整数会话数和 tcp_fast_open。时间按正整数秒校验，最少空闲会话数采用项目上限 100，允许 0。[Surge 的 AnyTLS](https://manual.nssurge.com/policies/anytls.html) 使用[默认 TLS 指纹](https://manual.nssurge.com/policies/tls.html)，保留 TFO。空闲会话选项的导出行为见下方[更新记录](#surge-默认会话设置)。[指纹回退验收](2026-12-15-trojan-import.md#surge-默认指纹)
- 浏览器按节点收集序号、可识别协议和字段名。必须明确勾选并再次保存才能跳过无效节点，正文及来源类型变动后重置。整份内容结构非法、全部无效或超限时不能跳过。直接 API 原文和 URL 刷新保持整批校验。沿用现有保存、授权和加密，不新增迁移、后台任务或外部请求。

## 验证范围

- 用户文件仅在本机处理，不留正文、节点名、凭据或连接地址。离线 Chromium 运行构建产物，226054 字节输入得到 58 个节点、0 个错误、0 次外部请求。共享创建契约补齐默认值后的示例请求为 30973 字节，低于 128 KiB。相同正文通过远程格式解析入口，未发起抓取。
- 逐节点比较 Mihomo 输出及脱敏预览、sing-box 输出的五项参数。核对官方 SHA-256 后，使用 Mihomo 1.19.33 和 sing-box 1.14.4 检查合成配置，均通过。未连接真实节点，未验证 Surge 原生运行。
- Chrome 中文桌面与英文移动视口验证大规则表粘贴、Base64 混合输入、全部失败、显式跳过、编辑重置、一次保存、创建订阅与下载。仅使用合成数据。OpenAPI 的 createSource 请求结构已包含五个字段。
- 本地 workerd 与 D1 夹具中一次保存 58 个合成节点，来源返回 201。以所有者身份读取末项、预检改名影响、保存并重新读取，五项设置不变，读取结果无密码。
- `pnpm check`、`pnpm build` 和 `git diff --check` 通过。`pnpm test` 共 1001 项，998 通过，0 失败，跳过节点域名界面、通用 sing-box 配置与 Mihomo 插件指纹 3 项条件测试。上方 AnyTLS 原生校验和粘贴页面流程单独执行。
- 本批为本地验收，未部署、未验证线上存储或 Cloudflare Free CPU 额度。

## Surge 默认会话设置

2026-12-16，Surge 与 Surge (macOS) 在兼容性检查、预览和下载时忽略 `idle_session_check_interval`、`idle_session_timeout`、`min_idle_session`。这些参数只影响客户端的连接池，省略后由 Surge 管理。保留 TFO、SNI、证书校验和原有 UDP 限制。导入校验和存储不变，无需重新导入。没有新增请求、存储或后台任务。

- 本机用同一份 58 节点的来源文件验证两个输出目标，均保留 58 个，兼容性清单为空。固定节点 ID 后，对照仅移除以上三个字段的输入，脱敏预览与完整配置分别逐字相同。原文和输出均只在内存中处理。
- 本机 Surge Mac 6.6.0 使用 `surge-cli -c` 离线校验合成配置，58 个 AnyTLS 节点通过。单独的合成 VLESS 配置返回未知代理类型。[官方 VLESS 文档](https://manual.nssurge.com/policies/vless.html) 标注 Mac 6.12.0+ 和 iOS 6.0.0+。本次没有新增 VLESS 导出。
- `anytls-source.test.ts` 和 `subscription-exports.test.ts` 覆盖保留其他格式的会话设置、必选来源、脱敏预览、完整配置及链接下载。中文桌面与英文手机的 `subscription-formats-browser.ts` 验证复制 Surge (macOS) 链接不显示这些参数的不兼容提示。未连接真实节点或部署。
- `pnpm check`、`pnpm build`、`git diff --check` 通过。`pnpm test` 共 1015 项，1012 通过，0 失败，自动节点域名浏览器、原生 sing-box 与 Mihomo 三项按环境条件跳过。
