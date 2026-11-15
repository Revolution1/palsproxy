# A5：复用在线快照确认当前证书加载

Agent 的受控证书在 Fleet 成功加载后携带 issued_request（原任务与 CSR 指纹）。继续由 managed 原有心跳与在线快照链路上报，没有新增定时器或独立成功通知。真实 TLS 握手测试同时核对加载叶证书和上报原任务标识；外部证书不伪造该标识。

在线快照在原身份、启动标识、序号、机器/节点版本校验之外，原子核对当前部署选择、原接收 CSR/证书指纹、域名及原签发有效期。错误绑定或 retained_previous 不能确认新选择；拒绝不会覆盖上一条快照。缺少新字段的旧观测仍可兼容，但不会确认受控部署已加载。

部署查询新增 loading.state（loaded/stale/unavailable）、sampled_at、valid_until。共享领域函数复用 presenceState 的 90 秒窗口，并取证书到期时间为上界。只有当前选择、当前节点配置、匹配原任务/CSR/指纹且 reload_state=loaded 的当前运行观测才能返回 loaded；过期为 stale，启动标识改变或运行版本失配为 unavailable。此值不是永久成功状态，不代表公网连接或普通客户端信任 staging CA。

## 验证

- 定向测试 6/6 通过。
- 增强负向测试单独通过：新序号/当前心跳下的错误任务、CSR、指纹、retained_previous、延长有效期均拒绝；之后同一序号的正确报告成功，避免防重放掩盖绑定检查缺失。
- Agent `go test ./...` 通过，包含真实监听器 TLS 握手及成功加载元数据。
- 类型检查与前端构建执行结果见 `/tmp/palsproxy-load-build.log`；完整 JS 回归将冻结代码后执行，日志 `/tmp/palsproxy-load-full.log`，须核对最终结果。
- 页面未接入本次状态，未做视觉验收；无预览或生产迁移。

剩余：加载状态 UI、签发完整入口/编排、失败任务释放、版本变化再编排与续期、真实外部协议连接、其余 A5–A8 全部验收。

最终后端全量：533/533 通过，0 失败，791704 ms，session 35613 退出码 0；日志 `/tmp/palsproxy-load-full.log`。后续 UI 变更见部署 UI 记录，其验证结果独立跟踪。
