# A5 证书订单持久状态

0077 新增 certificate_orders，仅保存内部 staging 订单状态、固定账户 URL/公钥指纹、原 CSR 指纹与领取标识，不存 CA 私钥。公钥指纹定义为 P-256 公钥 DER SubjectPublicKeyInfo 的 SHA-256；未来执行器须从实际账户公钥计算并比较，不能信任外部随意填写的摘要。准备必须对应 csr_ready 任务。prepared → submitted → order_known 不可逆；submitted 表示一次提交权已被领取，外部结果可能未知，不表示 CA 已受理。任务/账户/CSR 固定，确认后的 URL 不可替换，历史不可删除。

CertificateOrdersRepository 复用 CircleRepository 的当前身份事务检查、审计及 machineDNSAccess 双对象权限。certificate-task-access 提取原准备任务的实时授权 SQL，准备、领取和后续读取共用，不复制节点版本、DNS 授权、创建者 Key 与成员状态规则。领取先持久写入随机标识，只有胜出的调用可得到 CSR 与标识；再次领取（即使同进程、同账号或仓库实例重建）失败。响应在领取后丢失时保留 submitted，不能凭超时重发。

普通读取仅返回固定摘要与当前授权，不返回 CSR 或领取标识。提交给执行器的内部契约独立，所有运行时校验放共享 contracts；不增加 Worker 的直接 Zod 依赖，也不声明新的公开 API/capability。当前尚无受控执行器认证、账户配置、自动派发或调用 ACME 的运行入口。

recordCreated 只接受原领取标识与同 staging origin 的 URL，相同回执可重放，不同回执拒绝。真实回执可在撤权后落库作为事实证据，但 authorization_current 保持 false，不能据此继续 DNS 或完成签发。此内部方法不是公开授权接口，未来接入必须认证执行器；原标识不得进入成员响应或审计元数据。

取消规则：没有外部提交的 prepared 可沿用原任务取消；submitted/order_known 阻止取消释放域名/节点占用，API 返回现有 revision_conflict，数据库触发器兜底。结果未知不能当作失败自动删除、取消重建或换账户。后续需要补原订单核对、终态与精确 TXT 清理，才能开放完整取消流程。当前不伪造这些终态，也不开放新页面按钮。

专项 10 项通过，包括既有准备任务的 6 项回归与新增 4 项：并发领取唯一成功、仓库实例重建仍不可再领、同账户重试/不同账户拒绝、未知订单保留占用、精确回执幂等、非法跳转/重写/删除拒绝、DNS 撤权、跨所有者与 Key 双范围。最初验证发现契约依赖放置错误和测试直接改 DNS 状态违反其密钥清除约束；已将契约移至共享包，并使用正式 DNS 撤销服务，最终专项通过。

迁移仅在隔离测试数据库中应用；没有修改已有预览实例或远端数据库。无 Go/UI 改动，不能把本次持久层验证等同签发成功或页面验收。A5 与完整对齐计划继续。

最终 pnpm check、pnpm build 通过；pnpm test 483/483 通过，0 失败/跳过，356381ms。专项 10/10 通过。日志：/tmp/palsproxy-certificate-orders-check.log、/tmp/palsproxy-certificate-orders-build.log、/tmp/palsproxy-certificate-orders-tests.log、/tmp/palsproxy-certificate-orders-focused.log。
