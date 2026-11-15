# A5 证书准备任务

用户最终在节点的连接与证书页选择自动证书，内部创建任务并等待 Agent，而非手工上传私钥或管理全站证书资源。本轮实现这一流程的持久准备层；尚未添加 HTTP 路由、capabilities、Agent 拉取轮询或页面按钮，不能声明自动签发可用。

0076 新增 certificate_tasks，固定所有者、机器、节点版本、DNS 连接版本、精确 TLS server_name、staging 环境与创建授权来源。域名来自解密后的当前节点设置，不接受调用者另填域名。初始状态 awaiting_csr，收到合法请求转 csr_ready；二者都尚未创建 CA 订单，可取消。每个节点/域名只允许一个未取消任务；一小时准备有效期，过期失去推进资格但不静默删除占用，所有者仍可查看并取消。原任务 ID 仅能重试相同意图，不重置期限；已取消 ID 不复活。取消原版本可重试，不改变已经确定的取消结果。

事务同时复核有效用户身份、机器所有权、节点活动/未暂停及精确 sealed 版本、DNS 所有权/活动状态/版本/名称范围。API Key 必须具有 machines:read/write、dns:write 及两份明确资源范围；读取用 machines:read/dns:read。使用共用 machine-dns-access，DNS 预览保留原规则。Key 发起任务保存内部创建 Key 哈希，Agent 推进时从数据库重新检查其有效期、撤销、scope 和资源范围，不能依赖缓存 Principal。会话创建是有期限的持久准备授权，不要求后台任务持有浏览器 Cookie；执行时仍检查成员、资源与 DNS 授权。未来 CA 下单必须继续进行同等新鲜授权及供应商控制权验证。

Agent 提交边界只接受当前活动机器凭证的哈希，按任务 ID 独立读取 expected，调用上一轮真实 CSR 校验，再在最终写入事务中复查相同绑定与凭证。允许原 CSR 重试，拒绝不同私钥/CSR 替换；签名计算期间发生撤销、暂停或配置变化不会推进状态。数据库触发器禁止修改任务意图、已存 CSR 或恢复已取消状态。公开摘要不含机器凭证、Key 哈希、DNS token 或 CSR 内容；只有绑定、状态、版本、指纹与当前授权判断。

不请求 CA、不修改 DNS、不部署证书；staging 只是固定未来环境，绝不表示 staging CA 已实测通过。接下来仍需受认证任务 API、Agent 轮询、CA 账户/订单持久恢复、TXT 精确清理、签发结果回传、监听部署与续期，以及节点内双语页面和真实截图对照。全计划仍未完成。

验证：pnpm check、pnpm build 通过，完整 pnpm test 476 项通过、0 失败/跳过；随后完善取消幂等和拆分独立过期用例，最终再次通过检查与 6 项任务专项。完整日志 /tmp/palsproxy-certificate-tasks-tests.log；最终专项 /tmp/palsproxy-certificate-tasks-final.log；检查/构建日志同名前缀 check.log/build.log。未在本地预览库执行迁移。此轮没有 UI 修改，不复用旧截图作为新验收证据。
