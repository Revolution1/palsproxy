# A5 订单正式 API

## 行为与边界

在已准备 CSR 的原任务下开放 /order 读取，以及 /order/start、/order/recover、/order/retry 三个 POST 动作。全部复用 CertificateOrderExecutionService；HTTP 层只做身份、参数、请求上限和响应处理。服务先验证完整机器/节点/任务归属，再读取执行器配置或发出请求，不能通过替换 URL 资源操作另一任务。

开始/重试需要 machines:read/write 和 dns:write；读取/核对需要 machines:read、dns:read，均须拥有机器和 DNS 连接的明确 Key 范围。会话 POST 继续验证 Origin。回执不含 CSR、claim ID 或私钥，响应 no-store。

恢复仅核对原回执，不发起新 CA 订单；显式重试保留原 claim 和执行器绑定。未配置执行器返回 503，不准备/领取订单。submitted 表示结果未确认，order_known 只表示原订单 URL 已确认，都不表示签发或部署成功。

这些是可由 coding agent 使用的底层动作，不把多个手动步骤重新强加给普通用户。后续普通页面应由自动流程串起准备、订单、DNS、签发和部署；未完成能力继续保持未声明。

## 验证

- 真实 Workers 运行时定向测试 2/2：错误所有者/节点/匿名拒绝且无外部调用；开始丢失回执后原 claim 核对；只读 Key 可恢复、不可重试；重复开始无额外创建；安全响应、OpenAPI 权限、capabilities；缺配置不消耗订单。
- pnpm check 与 pnpm build 通过；完整 pnpm test 493/493 通过（360362 ms）。日志 /tmp/palsproxy-order-api-{check,build,full}.log。
- 没有真实 CA/DNS 操作，没有预览数据库迁移，没有页面改动或新增截图结论。
