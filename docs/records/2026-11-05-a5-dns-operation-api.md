# A5：DNS 确认、状态、重试及取消 API

## 用户任务

对最新预览明确确认后执行初次 DNS 托管，响应丢失后找回同一操作。预览不自动确认，页面尚未开放确认按钮；本次补正式 API，网站接入继续。

共享契约位于 `packages/contracts/src/dns-operations.ts`，路由只负责参数和身份解析；DNSOperationsService 复用既有仓库、外部适配与恢复逻辑。OpenAPI、capabilities 和产品 skill 同步声明四个已验证端点。

- POST `/machines/{id}/nodes/{nodeId}/dns-operation`：输入 preview_id，Idempotency-Key 必需。事务原子保存操作及加密回执后执行；同请求重试定位相同操作并返回当前状态。并发 CAS 冲突可能返回 409，此时 GET 当前状态，不重新创建。
- GET 同路径：返回最后一个当前有权限查看的操作或 null；先验证当前节点访问权。只有安全 ID、版本、域名、状态、时间和已确认记录数量，不回传原始意图、指纹、记录 ID/快照或凭证。
- POST `.../{operationId}/retry`：空正文、If-Match 为操作版本；prepared 可在新鲜核验后领取一次提交，其他未终结状态只读恢复，终结状态不执行供应商请求。
- POST `.../{operationId}/cancel`：空正文、If-Match 和 Idempotency-Key，只取消 prepared；取消回执可重复读取，不恢复旧操作。

写操作需要 machines:read/write + dns:write 和明确机器/授权范围，读取需要 machines:read + dns:read。跨所有者/节点 ID 不可访问；回执重放重新查询当前权限。读取不授予写入能力。每次非终结执行/恢复共用每用户 6 次/分钟预算，单个请求体最多 4 KiB。

## 幂等与失败

0070 扩展 operation_receipts 的种类检查为 dns_operation，保留所有既有回执字段和索引。确认的回执只保存 operation ID 并加密，不缓存“已成功”状态；读取当前操作后继续或恢复。供应商检查失败时操作仍可通过 GET 查询，未提交的操作可以取消；写入已开始后的未知状态保留占用，不能重发或强行取消。

请求可能长于浏览器等待时间，超时不能视作取消。保持原键重试或 GET / retry 核对；confirmed 仅代表供应商记录匹配，不是公共解析或代理健康证明。

## 验证

真实 Workers 路由 + 官方 SDK fixture，验证供应商已保存但回执 500 后只写一次并恢复确认、相同请求重试、并发确认一个操作/回执、缺失/错误版本、取消后原确认重试不重启、Key 撤权、跨所有者/节点拒绝、请求体限制、安全响应及 OpenAPI 参数。0070 对已有 source/DNS/操作等非空回执再次执行后逐行比较一致。未使用真实凭证、未更改外部 DNS。

## 剩余

页面确认与操作进度、失败恢复交互继续；凭证版本变化后的重新授权修复、绑定更新/解绑、记录删除影响检查、证书完整生命周期及 A0–A8 其他待验范围保持完整。没有将初次确认主线当成全部自建节点对齐完成。

最终验证：完整回归 450 项全部通过，无失败或跳过；`pnpm check`、`pnpm build` 通过。初始 7 项 API/执行仓库专项和最终 3 项 API 专项通过。日志 `/tmp/palsproxy-dns-operation-api-{tests,check,build,focused,focused-final}.log`。本次无页面改动，未新增截图验收，未操作真实 DNS、未修改手工预览库、未提交/推送/部署。
