# URL 来源和 Agent 受控抓取本地验证

日期：2026-10-30。阶段 v0.1-03b，完整初版仍未完成。

## 实现

- URL/手动来源统一创建；URL 通过受信任的 Go 抓取服务获取，支持 SS/Trojan URI、Base64 URI 和 Clash proxies，节点仍按当前严格契约校验。
- 加密上游 URL、不可变节点快照；刷新/更换 URL 成功才原子切换。失败保留旧链接、快照和 revision，记录安全错误码。重复连接同样记录失败。
- sources:write、明确资源 ID 和所有权控制刷新；共享只提供安全摘要。创建幂等重放不会重新抓取。
- 双语来源类型选择、URL 输入、刷新/换链接、最后成功时间和保留旧数据的错误提示。URL 不回显；切换来源类型清除不相关的旧错误。
- Go 默认只监听环回；鉴权、固定 DNS 校验后的拨号地址、正常 TLS 验证、逐跳检查、大小/超时/并发限制。
- OpenAPI/capabilities alpha.6，37 个实际操作；已同步产品 API skill。client_targets 仍为空。

## 发现并修复的问题

Node 环境中的 fetch 测试通过，实际 workerd 中却出现 Illegal invocation；调整为独立调用。同时 Workers 不支持 redirect:error，改为 manual 并拒绝服务端重定向。GitHub 适配器存在同类调用，已修复并添加真实运行时回归；不代表外部 GitHub OAuth 已验证。

刷新解析成功但发现重复连接时，之前未更新 last_error；已修复。DNS 等待超时现在返回 source_fetch_timeout。新建表单从 URL 切换为手动时，清除旧 URL 错误提示。

## 自动验证

- pnpm check：通过。
- pnpm test：57 项全部通过，无跳过。包括来源密文、幂等、权限、CAS、失败回退、解析限制、含数据迁移，以及实际 Workers runtime 的 SourceFetcher/GitHubAdapter 正常调用和重定向不泄露凭证。
- pnpm check:worker：真实前端构建和 Worker dry-run 通过；无发布。Worker 约 1224 KiB，gzip 224 KiB。
- apps/agent 下 PALSPROXY_TEST_WORKER=1 go test -race -count=1 ./...：通过。6 项 Go 抓取/鉴权/并发/网络测试和 1 项跨语言测试；没有使用缓存结果。
- 跨语言测试实际构建并运行 Worker，在隔离 D1 上调用正式业务路由，再经 Go HTTP Handler 到 TLS 上游；5 次真实 TLS 请求覆盖首次导入、刷新、上游 503、私网重定向、未知协议，检查重放/未授权不触发额外抓取及失败保留旧快照。TLS 证书和解析/拨号注入仅用于测试，不是生产跳过验证。

## 当前本地预览

原有 8788 Worker 使用 /tmp/palsproxy-auth-browser，0006 迁移已成功应用，保留四个账号及原手动来源。随机抓取密钥只保存于忽略的 .dev.vars，原 DATA_ENCRYPTION_KEY 未变。Go fetcher 监听 127.0.0.1:9790，Worker 重启后加载配置。

实际 HTTP 验证：既有来源列表仍返回 200；通过 Worker 导入环回地址返回 400/source_url_blocked；抓取 https://example.com/ 完成 HTTPS 请求后因不是节点配置返回 400/source_invalid_content。未导入真实第三方私人订阅，不把公共网页校验当作真实订阅成功。

浏览器验证：中文/英文来源入口和表单、组件库类型选择、URL 私网错误反馈及字段保留、手动字段切换。截图保存在当前任务输出目录 palsproxy-url-import-zh.png / palsproxy-url-import-en.png。正向 URL 导入和刷新由上述真实运行时集成测试覆盖，未声称已在浏览器导入实际机场订阅。

## 尚未完成

更多 Xboard 协议、自动刷新队列、账户级 IP 准入、个人订阅生成/下载/撤销和客户端导入、使用人统计、隔离模板/脚本、自建代理节点注册/内核运行/监控/域名证书仍未完成。没有远程部署。fetcher 部署需要可达的自有 HTTPS 服务，取舍见 ADR 0005。
