# A1 上游请求头：只写设置、原子替换与账户关联

日期：2026-11-03。对应 D09 的服务端允许请求头与 D39 局部表单恢复。本地主线已验收；周期刷新仍未实现，D09/A1 及整体 A0–A8 保持执行中。

## 用户操作

URL 来源创建、概览导入设置和更换上游链接共用“可选：上游请求头”组件，采用库 Collapsible/Select/Input/HelpTip；保留、重新填写并替换全部、清空三种操作。已保存值永不回填，只有配置名称可见；留空字段不加入替换对象。创建类型切换保留内存草稿，手动请求不提交 URL 头；校验失败打开高级区并关联字段。成功后清除输入，失败保留当前输入，不写持久浏览器存储。

保存导入设置不抓取，取消零写入；版本冲突需要明确核对，写入秘密的表单不自动推进基线。更换链接仅在抓取/校验成功后一起保存新 URL/头/节点，失败全部保留原有效值。跨 origin 且已有头时，必须明确清空或重填；省略返回 source_headers_origin_changed，且在发起请求前拒绝。不会自动把旧站点凭证用于新站点。

保持 shadcn Neutral 与静态异步页面。截图发现旧演示全局 label/p 间距及 portal 外边框样式干扰，已用局部 source-form-fields 和语义 border token 修复；英文手机清空操作与保存按钮能同时可见，长替换表单仍可在 Dialog 内滚动。浏览器测试等待真实刷新响应，避免把上次成功标记误当成本次同步完成。

## 契约与存储

创建 URL 来源、updateSourceImportSettings、updateSourceUpstream 新增可选 `upstream_headers`。省略保留原值，`{}` 清空，否则替换全部。只允许规范名称 User-Agent/Accept/Authorization，非空可打印 ASCII，最大长度分别 256/512/2048；拒绝 Cookie、Host、转发/压缩头、任意名称和控制字符。省略保持原规范化正文，不改变旧幂等键语义。更换上游仍无幂等回执，不确定先读取；创建按原同正文/同键规则确认结果。

0040 给 source_remote 增加 sealed_headers/header_names，给同步任务增加 replacement_headers_sealed。旧来源默认无自定义头，旧快照、URL、组授权、预算和任务保持。来源值绑定 `[source-headers,id]` 加密，待替换值另绑定 `[source-sync-headers,sourceId,jobId]`；任务成功、失败、取消均清除临时授权/URL/头密文与租约。响应只含 remote.header_names，审计/历史/回执不含值，秘密请求摘要仍为 HMAC。

修改设置和成功替换复用当前身份、Key 写 scope/资源、来源版本、任务租约及最终事务检查。设置变更、生命周期或撤权使旧结果不能提交。授权、存储或格式错误不允许用旧凭证/快照回退来掩盖失败。

## 受控网络与名额

Worker 只在受信任抓取请求的正文中发送显式头，服务 Authorization 使用独立配置；不继承浏览器/API 请求头。Go 再次独立检查白名单与值，在每一跳继续执行公网 DNS 全量检查、固定拨号 IP、原域名 TLS 和正文限制。相同 origin 保留显式头，跨 origin 永久移除，后续返回原站也不恢复。新请求体上限为 16 KiB，容纳 URL 与有界头的 JSON 转义；并发 4、12 秒、3 次跳转及压缩前后 1 MiB 保持。

Authorization 规范化认证方案及空白后，以 URL origin 绑定的 HMAC 加入账户历史，供同站点不同路径、跨所有者账户关联；不授予对方来源访问，也不返回其 ID/名称。不同 origin 不仅凭同一认证字符串关联，但已有节点/URL 身份仍可关联。原 URL/节点历史保留，清空或换头不回收 IP 或放宽既有严格策略。

新增头导致同所有者预算合并时，Key 必须有 sources:policy 和全部受影响本地来源，准备后撤销 scope/资源也会整体回滚。不能通过换 UA、路径、清空或新建来源清除账户历史；未知上游账户关联仍不能宣称完整识别或保证不触发上游限制。

主要位置：contracts/source-import-settings 与 sources；0040 迁移；Worker source-fetch、来源服务/仓库、同步/生命周期及 source-identities；Go internal/fetcher 的 headers/fetcher/server；网页 header-fields、创建/设置/更换链接模型和双语词条。OpenAPI、产品 skill、抓取部署与来源说明同步。升级需先更新 Go fetcher 再使用新头；旧服务拒绝新字段时明确失败，不降级防护。

## 验证证据

- `pnpm check`、`pnpm build` 通过，日志 `/tmp/palsproxy-source-headers-final-{check,build}.log`。
- `pnpm test` **249 项通过、零失败、零跳过**，日志 `/tmp/palsproxy-source-headers-final-tests.log`。新增 9 项头契约/业务/迁移测试，覆盖非法字段不落库、不回显，加密/上下文隔离，保留/替换/清空，跨源换 URL 与失败原子保留，认证账户严格关联/跨所有者隐私/不同 origin，受限 Key 与准备后撤销，及在途旧替换失效。
- 最后 22 项定向通过，日志 `/tmp/palsproxy-source-headers-final-focused.log`，含上述 9 项、6 项格式设置和 7 项任务/迁移。历史迁移用例在恢复当前读取器前补齐 0040 列，不伪造旧表集合。
- `go test ./...` 全部 9 包通过，日志 `/tmp/palsproxy-source-headers-go-all.log`。新增 Go 用例验证同源携带、跨源永久丢弃且回原站不恢复、无 Cookie/转发头、边界/控制字符/白名单、16 KiB 入口上限及服务/浏览器头隔离。
- `PALSPROXY_TEST_WORKER=1 go test -race -count=1 ./internal/fetcher` 通过，日志 `/tmp/palsproxy-source-headers-go-integration.log`。实际执行原抓取联调与新请求头联调两个 opt-in 流程，分别确认 5 次/4 次真实 TLS 请求；新流程包含保存零抓取、仅替换 Auth 后恢复默认 UA、跨 origin 省略阻断、显式重填和清空。只用测试 DNS/拨号/信任注入，生产无跳过防护开关。
- 最终 5 项真实 Chrome/隔离 Worker/D1 浏览器通过，日志 `/tmp/palsproxy-source-headers-final-browser.log`，含新头流程、原创建、换链接、格式设置与同步。新流程中文 1440×1000、英文 390×844，覆盖字段错误、类型切换保留、保存后输入清空/只显示名称、保留时省略、整组替换、取消零写入、跨站点失败保留输入与显式清空后成功；无 pageerror/横向溢出。
- 已查看最终 `/Users/revol/Documents/Codex/2026-10-29/wo/source-headers-{zh-CN,en}.png`，局部间距、Neutral 边框、提示和手机按钮布局已复核。

未提交、推送、部署或修改人工预览实例数据。新增迁移仅在隔离库验证，不能据此宣称人工预览/云端实例已升级。下一步继续真实周期调度与来源级后台授权，不将有限任务恢复当成定时刷新。
