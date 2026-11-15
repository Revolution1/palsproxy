# A5 证书准备任务 API 与 Agent 客户端

正式注册六项准备操作：成员/Key 创建、最新可见任务、指定任务、取消；机器专用拉取与 CSR 提交。所有响应 no-store；请求体有界，用户写操作复用 businessPrincipal 的认证与频率预算，机器操作独立身份和预算。OpenAPI 描述阶段、组合 scope、request_id 重试规则、taskId 与 If-Match；capabilities 不包含虚假的签发/部署动作。

节点页面未来刷新后可读取最新任务，不要求用户记住底层 ID；指定 ID 支持原请求恢复。创建使用客户端 UUID 作为精确意图重试身份，返回 201；取消使用任务版本而非节点版本，返回 ok。无新增全站证书资源入口。

Agent GET 只返回仍然有效的 awaiting_csr 任务，原子检查机器身份；已收到 CSR 的任务退出准备列表。POST 校验真实签名、绑定与当前授权，允许原 CSR 重试，错误使用安全稳定代码。机器凭证与成员/Key 不能互换。Key 撤销后对应任务不再下发。

Go control 客户端复用既有受限传输：不跟随跳转、不经环境代理传播机器凭证；限制响应大小/任务数量，严格 JSON、去重任务与节点、确认机器归属/规范化意图，提交回执必须匹配 request_id、csr_sha256 与 csr_ready。测试验证错误回执后 Store.Prepare 保留同一请求与私钥，重试发送同一公开 CSR。

本轮没有接 managed 自动轮询、CA 订单、TXT 挑战、证书下载/部署或页面。仅有客户端方法不算自动 Agent 流程完成。没有 UI 修改，不用旧截图代替本次页面验收。0076 已在隔离测试库应用，未修改本地预览库。

验证：pnpm check、pnpm build 与 Go 全包通过；完整 pnpm test 479 项通过、0 失败/跳过。新增最新任务恢复与限流回执后，最终检查及 8 项任务/API 专项通过；移除重复 OpenAPI 描述并补充最新任务 scopes 断言后，2 项真实 Worker 契约专项再次通过。Worker dry-run 打包成功，gzip 735.24 KiB；仅验证构建，没有部署或验证云端绑定。日志：/tmp/palsproxy-certificate-api-tests.log、/tmp/palsproxy-certificate-api-final-tests.log、/tmp/palsproxy-certificate-api-contract-final.log、/tmp/palsproxy-certificate-api-go.log、/tmp/palsproxy-certificate-api-worker-bundle.log。
