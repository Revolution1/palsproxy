# A5 原订单授权终态

## 实现

Go 执行器复用原订单读取和 authorization URL/精确域名校验，新增只读 authorization 观测。使用现有 x/crypto/acme 状态常量，区分 pending、valid、failed；失败原因包括订单 invalid/过期、授权 invalid/revoked/deactivated/expired。账户或网络不可用仍为读取错误，不伪造终态。

Worker 传输层验证原 claim、执行器、账户、CSR、订单、节点版本、域名与观测时效；共享契约重新推导状态和原因，拒绝矛盾回执。挑战恢复将确认失败写入 authorization_failed，保留首份事实；重复恢复/重试不重新发送挑战。TXT 清理仅解除挑战占用，仍须满足现有清理授权和原记录匹配。

0082 迁移重建挑战表，保留既有字段与记录，增加 failure_receipt_json、终态不可回退及回执不可变约束，并恢复 TXT 互斥触发器。已验证含 prepared/submitted/accepted/authorization_valid 记录的升级。

## 验证

- 挑战服务定向 7/7；迁移与传输契约 7/7 通过。
- Go acmeissuer 定向、go test ./...、go test -race ./internal/acmeissuer、pnpm check 和 pnpm build 均通过；完整 pnpm test 520/520 通过，耗时约 396 秒（/tmp/palsproxy-authorization-full.log）。
- 未调用真实 CA/DNS，未迁移预览数据库；无页面变更，未新增截图验收声明。

## 剩余范围

本阶段只确认原授权事实，不代表证书签发或任务生命周期完成。完整 finalize/下载/回传/部署、失败任务占用释放、续期、自动编排、安全公开状态及页面继续按完整对齐计划推进。authorization_valid 是已记录的历史验证里程碑，最终签发前仍须重新核对当前 CA 状态。
