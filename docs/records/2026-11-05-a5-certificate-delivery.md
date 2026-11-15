# A5 Agent 证书领取

## 实现

GET /api/v1/agent/issued-certificates 返回当前机器可领取任务的有界目录；GET /api/v1/agent/issued-certificates/{taskId} 返回原任务证书材料。目录不包含证书大对象；详情只含任务身份、CSR 摘要、公开证书链、指纹和有效期，没有签发账户/claim/CA URL/私钥。响应 no-store，复用机器认证与速率预算；机器凭证、所有者、节点版本/暂停/归档、任务期限、DNS 授权和原创建 Key 都在返回材料的数据库事务内复查。普通会话或 API Key 不代替机器凭证。

共享 schema、operation/response 描述和 OpenAPI 组件已同步。AgentIssuedCertificatesRepository 负责机器范围与材料投影，AgentCertificateTasksService 复用认证/限流，路由仅做参数和响应。没有以历史 issued 状态绕过当前授权。

Go 客户端复用已有有界请求与严格 JSON 解析，目录与 CSR 任务共用解析逻辑；证书详情要求完整原 Public CSR 输入，校验任务、节点版本、域名、CSR 摘要、指纹格式、有效期顺序和大小，拒绝未知字段。返回结构明确为尚未进行本机信任验证的传输材料；新增 managed.ReceiveCertificate 读取原本地 CSR 后下载，通过 Store.AcceptWithEvidence 验证信任链、原公钥及回执 CSR/指纹/有效期后原子保存为 awaiting_deployment。ReadPublic 只读原请求，缺失时不生成密钥；回执元数据不符时不会写入证书。尚未连接自动循环或加载 ACK。

## 验证

- 真实 Worker 与数据库定向最终 2/2 通过：目录/详情可用、no-store、无内部身份泄漏、错误凭证/任务、暂停与 DNS 撤权、最终数据库机器凭证复核。初次负向测试误用了夹具有效 token，换为不同 token 后通过；没有放宽产品认证。
- go test ./... 与 control/certrequest/managed 竞态检查通过；客户端覆盖原请求、重复目录、错误节点/CSR、注入内部字段、超限、无效日期和撤销凭证。接收集成测试通过真实 HTTP 与本地 CA 签名材料验证原私钥接收、错误指纹不落盘、缺少请求不下载或新建密钥、重复领取不替换。
- pnpm check、pnpm build 已通过；完整回归 528/528 通过，0 失败；单独完整回归日志 /tmp/palsproxy-delivery-full.log，无其他重叠完整回归。
- 无真实 CA/DNS 请求、预览数据库迁移或页面变更；不声明新增截图验收。

## 剩余范围

自动轮询接收、操作员节点信任配置、部署/续期 ACK、失败任务释放、成员签发统一入口和页面状态继续；完整对齐计划的其他批次不缩减。领取接口可用不代表自动部署可用。
