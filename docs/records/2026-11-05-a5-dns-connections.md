# DNS 授权的加密生命周期与正式 API

新增所有者私有的 DNSConnection，按原设计在节点连接流程中复用，未新增全站 DNS 页面。当前完成正式 API 的创建、安全摘要列表/读取、凭证轮换与撤销；下一步再接节点绑定、供应商预览/提交和页面。不能把授权保存称作供应商认证或 DNS 变更成功。

## 模块与数据

contracts/dns-connections 维护五个操作、请求/响应及 scope 映射；routes/dns-connections 只处理正文大小/认证/输入；services/dns-connections 负责幂等、规范化和密文；repositories/dns-connections 负责同事务授权、版本、容量和写入。0067 建立 owner 索引与 active/revoked 密文约束，扩展回执类型并保留旧回执。未修改人工预览库。

复用 AES-GCM，additionalData 绑定授权 ID、所有者和 revision；密文不可跨对象或旧版本使用。创建/轮换的幂等请求指纹使用已有 HMAC secretDigest，不把供应商 token 变成公开可校验的普通摘要。回执只有安全响应，审计仅动作和对象 ID；列表/详情 SQL 不读取 token_sealed。解密只由未路由的 providerGrant 给后续执行器使用，同时复核当前成员、会话或 Key、授权归属、状态和 revision。下载/后台任务身份不能伪装为管理身份。

撤销递增版本、清除本地密文、保留摘要，后续内部读取拒绝。它不删除 DNS、不替用户撤销 Cloudflare token，也不保证取消已在供应商执行的请求。创建/轮换回执在连接撤销后失效，撤销回执可幂等重放；重试不会把旧令牌或旧版本恢复。

## 权限与操作

新增 dns:read / dns:write 与可选 resource_policy.dns_connections（existing_ids、allow_create）；旧 Key 没有隐式授权。所有数据读取/变更在 DB 批次内重新检查当前 scope 和明确 ID，不能用缓存 Principal 恢复撤权。创建需要 allow_create 且 Key 资源上限有余量，在同事务把新 ID 只加入该 Key；每个所有者最多 20 个有效连接。站点 owner 不因管理角色自动读取其他成员秘密。

POST 创建需要 zone ID、zone 名称、完整允许名称集合、token。规范小写/去重，拒绝后缀混淆；只有供应商 cloudflare。GET 列表分页每页 50，GET 详情返回 verification=not_checked。PUT credential 只轮换 token，不隐式调整区域/名称权限；POST revoke 只撤销本地授权。写操作共用 If-Match（创建除外）和 Idempotency-Key。OpenAPI 声明 token writeOnly、独立 scope、版本与重试语义，capabilities 只公布这五个已实现操作。

API Key 的通用创建 API 可配置新范围，skill 已给出操作与边界。网页密钥任务预设与内联 DNS 授权编辑仍待接入，不能把本轮 API 完成当作页面验收。新增双语 scope/审计词条，未改变当前页面。

## 验证

隔离 Worker/D1 专项覆盖非空旧回执迁移保留、创建幂等、无明文 DB/响应/审计、HMAC 请求指纹、跨成员/管理员拒绝、版本绑定解密、轮换重试、撤销清密文与回执恢复边界；Key 创建自动纳入自身范围、其他 Key 不得访问、并发轮换一成功一冲突、缓存 Principal 在 scope/范围撤销后不能使用。最初专项失败是迁移测试相对路径多一级，修正后两项完整生命周期测试通过。

仍未实现的 DNS 授权验证、父级 NS 委派核验、域名绑定占用、预览/确认、外部副作用恢复和 CA 自动化继续列入 A5。既有演示/真实连接页截图差异保持，未对外部供应商发请求，未提交或部署。完整回归和最终检查结果见下方补记。

最终验证：pnpm check、pnpm build 通过，完整 pnpm test 431 项通过、0 失败/跳过，日志 /tmp/palsproxy-dns-connections-tests.log。完整运行启动后修正 OpenAPI 创建成功码为 201，并增加 writeOnly、scope、If-Match/Idempotency-Key、列表隔离及身份边界断言；最终两个专项重新通过（/tmp/palsproxy-dns-connections-focused-final.log），检查与构建也重跑通过。旧回执保留测试写入非空 sentinel 后重做迁移，避免仅凭空表升级声称兼容。
