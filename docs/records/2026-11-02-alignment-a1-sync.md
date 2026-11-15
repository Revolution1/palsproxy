# A1 来源保存、同步与失败恢复

日期 2026-11-02。对应 D09 保存/同步与 D10 状态提示的部分实现，完整 A1 和 D09–D13 尚未交付。

## 已实现

- URL 来源先保存名称、分享、记录、空加密快照和加密 URL，同事务创建持久化任务及幂等收据。201 仅表示保存，初始无有效快照；响应不等待上游。
- Worker 响应后启动任务，定时入口恢复排队/过期租约。每源一个活动任务，60 秒租约，最多 3 次执行；旧执行不能覆盖新租约结果。
- 节点经原有 Go 受控抓取和解析路径导入，保留相同连接的稳定 ID、不可变快照及同账户名额合并。成功快照/revision/同步状态/任务状态原子提交；失败保留已有有效节点，更换 URL 失败保留原链接。
- 身份上下文与候选 URL 加密，不保存原始调用令牌；终止时清除任务中的授权与候选密文。执行前和最终提交校验身份、成员状态、来源版本/所有权、Key 当前 scope/资源及账户关联权限。
- 添加成功进入真实来源详情，列表/详情按活动任务轮询；失败可原位重试。首次尚无节点与陈旧有效节点分开提示，不把保存等同可用，不生成成功统计。复用 shadcn/tooltip，含 zh-CN/en。
- 0037 迁移允许首次同步时间/格式为空，并保留已有 remote 记录、加密快照及其他引用。共享 schema/OpenAPI、API 文档和产品 skill 同步。

## 验证

- `pnpm check`、`pnpm build` 通过；完整默认回归 197 项通过、无跳过。之后补充旧 remote 数据迁移用例，单独复验来源与任务共 14 项通过、无跳过。
- 覆盖首次失败/重试、幂等不重抓、保留旧 URL/快照、并发单任务、租约接管、旧执行拒绝提交、来源变化/停用/Key scope/资源/撤销、创建 Key 范围授予及中断上限。
- `PALSPROXY_TEST_WORKER=1 go test ./internal/fetcher -run TestWorkerIntegration -count=1 -v` 通过：真实 Worker/D1/Go 固定 TLS 抓取，初始后台导入与后续失败恢复均验证。
- `apps/worker/test/integration/source-sync-browser.ts` 在隔离 D1/正式会话/真实 Worker/构建 SPA 上通过。外部抓取响应为明确的合成夹具，未修改人工预览资源；验证保存即进入详情、同步中刷新页面、失败保留来源、重试生成节点、零节点禁用用于订阅、无原生可见 select、无页面错误及英文手机无横向溢出。
- 桌面中文与手机英文的失败/成功截图已检查，位于本机 `/Users/revol/Documents/Codex/2026-10-29/wo/source-sync-{failed,ready}-{zh-CN,en}.png`。页面仍沿用当前详情结构，完整分区布局另由 D10 收口，未用这些截图代替整页验收。

日志：`/tmp/palsproxy-source-sync-full-tests.log`、`/tmp/palsproxy-source-sync-final-focused.log`、`/tmp/palsproxy-source-sync-go-integration.log`、`/tmp/palsproxy-source-sync-browser.log`。

## 仍待完成

刷新周期和允许请求头、添加时 IP 策略、详情任务页签、逐节点维护/影响预览、统一分享/限制与成员使用详情、暂停刷新/暂停分发/删除，以及通用后台任务管理。手动 refresh/upstream 暂仍等待任务返回，初始同步使用异步保存；不宣称周期自动刷新已实现。没有提交、推送、部署或修改实际上游配置。
