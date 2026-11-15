# A5 受控签发 HTTP 与 Worker 传输

## 实现

issuer 增加 --certificate-ca-file，启动时从操作员本地普通文件读取不超过 1 MiB 的 PEM 根包，不接受成员请求或上游响应提供的根。共享 certificates.ParseTrustRoots 使用 Go X.509/PEM，整包严格校验、最多 20 个 CA、拒绝重复/非 CA/私钥/混杂文本；handler 克隆根池固定服务生命周期的配置。省略文件保留订单/挑战能力，但签发和恢复返回 issuer_trust_not_configured；历史回执读取仍可用。此配置只验证签发结果，不修改 CA API HTTPS 信任、系统根或节点信任配置。

专用 Bearer 保护的 POST /v1/orders/issue、/issue-lookup、/issue-recover 复用原 CreateClaim、严格 32 KiB 请求、单处理槽和 30 秒预算。issue 调用既有持久防重服务；lookup 只返回历史事实；recover 只读取原订单，不重新 finalize。请求不能覆盖信任配置，原始错误和秘密不进入响应。

共享契约增加 private certificateIssuedChainSchema/certificateIssuanceReceiptSchema，明确 submitted 不含证书、issued 必须有原绑定证书；Worker 校验实例/账户/原订单/节点版本/CSR/日期与 PEM 外形，签发响应单独限 2 MiB，其他响应仍 8 KiB。密码学信任、公钥和精确域名验证由 Go 签发器完成；最终 Agent 接收时仍需独立验证，不把传输 schema 通过当成证书信任或部署成功。

## 验证

- Worker 传输定向 7/7 通过，覆盖提交/读取/恢复、错误原绑定/域名/版本/CSR/日期、异常 PEM、超限响应和无隐式重试。
- go test ./... 与 acmeissuer/certificates 竞态检查通过；测试包含未配根/缺凭证/请求注入根拒绝、丢响应 HTTP submitted、原回执恢复、重启不重复以及非法本地根文件不创建账户或监听。
- pnpm check、pnpm build 通过；完整 pnpm test 521/521 通过，耗时约 400 秒，日志 /tmp/palsproxy-issuance-http-{build,full}.log。
- 无真实 CA/DNS 请求，无预览数据库迁移，无页面变更或新增截图声明。

## 剩余

受控服务和传输不等于成员签发操作已开放。继续控制面持久任务、当前授权复核、安全公开状态、Agent 领取/加载和 ACK、失败任务释放与续期，以及对应页面和真实网络验收。完整 A0–A8 范围保持不变。
