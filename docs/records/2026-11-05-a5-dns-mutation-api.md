# A5 DNS 更新/删除公开预览与确认

## API 与用户含义

新增 GET/POST `/machines/{id}/nodes/{nodeId}/dns-mutation-preview` 和 POST `/machines/{id}/nodes/{nodeId}/dns-mutation`，均位于 `/api/v1`。契约、capabilities、OpenAPI 与 agent skill 同步；网页按钮下一步接入，不声称本轮完成网页发起流程。

先读取活动绑定和当前 node/connection 版本，再 POST 预览：action=update 提交目标 IPv4/IPv6/TTL；action=delete 不接受地址字段。二者都固定 binding_operation_id、binding_revision、node_revision、connection_id/revision。目标名和归属从服务端取得，不能提交 provider ID 或自称拥有记录。

响应仅包含地址级新增/修改/删除差异、冲突原因/名称、预览状态/版本/时间；before/after 不含记录 ID、供应商版本、token 或内部指纹。GET 在当前权限下复核绑定身份、全部版本与五分钟有效期，已使用预览标记 consumed。未终结操作仍可查看其预览；确认导致绑定版本改变或删除后，旧预览返回 409，转而读取操作状态和历史。

确认只接受 preview_id 与匹配的 action，必须有 Idempotency-Key；删除另要求 acknowledge_dns_deletion=true。调用方应展示将删除的记录并说明 DNS 依赖的连接可能受影响、不会停止服务器、不能保证公网缓存立即清空。无需再传 If-Match：预览已经固定所有版本，最终准备和提交事务重查。confirmNodeDNS 继续仅负责初次创建。

幂等回执和不可变操作原子准备，同键重放不会生成新操作，返回当前执行状态。服务商提交前不可用时保留 prepared，可以明确取消；提交后只读恢复，不重复写。作用域保持机器 read/write + dns:write（读取为机器 read + dns:read），机器与实际连接都需显式资源授权。

## 模块

输入/响应统一在 `packages/contracts/src/dns-mutations.ts`；原内部入口仅重导出，避免重复 schema。`DNSMutationCommandsService` 承担 HTTP 安全投影和幂等协调，复用既有预览服务、持久仓库和执行器；路由只做请求解析、体积限制与认证。`readMutation` 在单批授权读取中检查当前资源状态。

## 验证

`dns-mutation-api.test.ts` 使用真实 Worker/D1 路由、官方 SDK 与模拟服务商，覆盖：初次创建→地址更新→同键重放→删除预览→缺少删除确认拒绝→提交前服务商失败→已使用预览读取→取消→新预览删除→同键重放→删除历史。即使每次写入都返回模拟丢响应，最终只发生三次对应写入。另验证 safe before/after、跨成员/缺少连接范围 Key 拒绝、动作不匹配拒绝、过期绑定预览拒绝及 OpenAPI 声明。

定向测试通过；`pnpm check`、`pnpm build` 通过，完整 `pnpm test` 465/465 通过，约 330 秒。日志 `/tmp/palsproxy-dns-mutation-api-{check,build,focused,tests}.log`。没有访问真实 DNS 供应商或迁移手动预览数据库；本次未修改页面，不新增截图。

## 下一步

在活动绑定卡片接更新/删除入口，复用表单/差异组件，明确区别解绑和删除；固定确认快照、丢响应原请求重试，完成中英文桌面/手机全流程与演示对照。A5 其他未完成项继续保留。
