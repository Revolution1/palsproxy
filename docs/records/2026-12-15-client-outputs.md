# 订阅输出格式验收

对照 [Sub-Store 输出模块](https://github.com/sub-store-org/Sub-Store/tree/08f69a5e8e132034d49133108f1fa2f21dfb5c32/backend/src/core/proxy-utils/producers) 与客户端识别逻辑，使用现有来源模型、分流处理、分发授权与自有序列化实现。无新增运行时依赖。见[使用说明](../subscriptions.md#选择输出格式)和[适配范围](../client-compatibility.md#节点列表与通用链接)。

## 选择和下载

- 订阅列表和详情保留原有选择器，分为通用订阅、4 个完整配置、9 个节点列表。选择仅影响当次输出。创建、编辑仍保存原有的三种默认目标，不带目标的旧链接沿用已保存值。
- 本地 Chrome、SPA、隔离 Worker 和 D1 使用合成节点、延迟响应和减少动态效果。检查[中文桌面 1440 × 1000](assets/2026-12-15-client-outputs/targets-zh-CN.png)、[英文手机 390 × 844](assets/2026-12-15-client-outputs/targets-en.png) 和[手机脱敏预览](assets/2026-12-15-client-outputs/uri-en.png)。桌面一次显示 14 项，手机可滚动选择，页面没有横向溢出。
- `subscription-formats-browser.ts` 的 `extended output` 用例验证复制 Quantumult X 时仅检查剪贴板地址的目标参数，选择 Loon 后请求对应预览并显示二维码。URI 预览隐藏地址与凭据，确认下载后校验 `Travel.txt` 的完整内容。开发者选项中选择 V2Ray 试运行，显示处理后的节点与协议，不显示规则表。截图仅取菜单和脱敏内容。
- `subscription-list-browser.ts` 验证列表筛选、刷新与返回，以及格式切换不会修改筛选条件或写入订阅。

## 输出与授权

- `client-output.test.ts` 校验各客户端的字段与名称、规则省略、重名、非法行、端口跳跃和账号位置。11 种协议的示例经过 URI 导出再导入，比较再次导出结果，并校验 V2Ray 解码内容与 URI 逐字一致。覆盖中文、IPv6、保留字符、SS 插件、WS 和 gRPC。
- `subscription-exports.test.ts` 对 14 项逐一比较脱敏预览、完整导出和链接下载，核对 MIME、禁用缓存、Surge 托管更新地址、通用链接识别和固定格式优先。校验非所有者拒绝、未知目标拒绝，以及加入目标地址限制后必选来源不能通过 JSON 或 Loon 列表导出，Mihomo 完整配置仍可用。
- 列表省略分组、路由、安全限制无法表达的节点和客户端设置。Surge (macOS) 使用 Surge 原生协议集，不启用外部程序。浏览器和接口测试未覆盖各原生客户端的实际导入或连接。

## 运行范围

每次下载沿用一次链接请求与既有的鉴权、实时读取、分发 IP 和预算检查，不引入额外上游请求、存储、后台任务或外部转换服务。每次最多 1000 个输入节点，列表正文上限 1 MiB，包含 Base64 编码后的大小。此次未部署或访问线上 Supabase，未测 Cloudflare Free 的 CPU 与用量。

## 批次检查

`pnpm check`、`pnpm build`、`git diff --check` 及上述浏览器专项通过。`pnpm test` 共 1012 项，1009 通过，0 失败。自动节点域名浏览器用例与官方 sing-box、Mihomo 客户端用例共 3 项按环境条件跳过。
