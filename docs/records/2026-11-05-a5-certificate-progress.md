# A5：统一签发进度的安全读取

新增 `getCertificateProgress`：GET `/api/v1/machines/{id}/nodes/{nodeId}/certificate-tasks/{taskId}/progress`。需要当前会话或 Key 的 machines:read、dns:read 及明确资源范围，且任务、机器、节点、DNS 归属匹配。响应 no-store。

在同一次授权数据库快照内汇总准备任务、订单、TXT、挑战、签发、接收、部署选择及在线观测。复用原部署状态读取与加载判断，不另建一套成功布尔值。领域函数将其投影为准备、验证域名、签发、等待接收、可部署、等待加载、已加载、观测过期、配置变化、阻塞、失败或取消。

attention 表示授权变化、外部结果未知或待清理；unresolved_external 单独保留，避免授权过期掩盖正在核对的外部副作用。cleanup 仅描述已记录状态，不授予删除权限。已部署证书的当前加载观测不因准备任务期限到期被误标成运行失败。

接口只读，不派发 CA/DNS 操作，不说明后台自动执行已接通；不返回 CSR/claim、证书链、原订单地址、签发账户或 DNS 令牌。新增操作与安全响应已同步 OpenAPI/capabilities/skill。前端连续签发入口与任务租约/后台授权仍待接入。

## 验证

- 定向 8/8 通过，包含实际 Worker 返回安全阶段、其他成员拒绝、精确响应字段、只读前后机器版本不变及 OpenAPI scope/schema。
- 领域验证覆盖授权变化与未知外部结果并存、失败后 TXT 待清理、已签发待接收、接收非加载、观测过期、配置变化和取消。
- 类型检查通过，构建结果见 `/tmp/palsproxy-progress-build.log`。完整回归冻结代码后运行，日志 `/tmp/palsproxy-progress-full.log`，须确认最终结果。
- 无页面或迁移变更，没有新的截图验收；既有部署页面证据不能代替后续连续签发 UI。
