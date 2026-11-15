# v0.1-01 实例基础验收

范围：用户视角复审后的首个真实实现切片。不是完整可用订阅版本。未提交、推送、创建云资源或部署。

## 实现

- D1 migration 0001：永久初始化 singleton、pending_verification 所有者、审计。预编译 SQL 集中在 repository，应用服务组织幂等和事务，Hono 只处理 HTTP 边界；不为三个表增加自建 ORM。
- 5 个实际端点：health、capabilities、OpenAPI、system/status、setup。输入/输出运行时 schema 与 OpenAPI 复用 contracts；网页响应不满足 schema 时报错，不生成假状态。
- 初始化须部署密钥和幂等键；限制 Origin、JSON 与 4 KB 请求体，错误只返回安全摘要和 request_id。密钥不入数据库；所有者邮箱不在公开状态响应中。
- 静态 SPA 保持 shadcn Neutral，页面/业务表单/查询 hooks/API 客户端分层；真实数据通过 TanStack Query 异步加载，15 秒请求超时，禁止跨源重定向携带认证。正式构建剔除 demo 入口，未就绪不展示模拟业务。
- 原型继续 pnpm dev:web；移除重复空间卡。skill 使用实际 discovery，未来普通流程为一次创建/更新，预览和上传不自动启用。

## 已通过验证

- pnpm check：通过。
- pnpm test：16/16，通过。新增 5 项 Worker/D1 集成用例覆盖凭证错误、跨源、非法字段/邮箱/JSON、幂等键、超大请求、首次初始化与重放/冲突、并发单所有者、批处理失败完整回滚、删除成员后初始化锁不重开、缺绑定/缺迁移失败关闭、状态响应无邮箱/密钥、发现接口与 schema。其余 11 项原型/纯规则测试继续通过，不能视为真实订阅服务验收。
- pnpm check:worker：包含 pnpm build 和 Worker dry-run，通过；没有发布。现有 Radix use-client 模块提示不影响 SPA 构建。
- Wrangler 本地迁移成功，独立测试目录 /tmp/palsproxy-v1-review-d1；虚构 owner@example.invalid，非真实账号。错误密钥 401 后保留表单，正确提交 201，页面显示初始化完成且登录未开放。
- 浏览器刷新和 Worker 重启后状态保留；移除测试 SETUP_SECRET 后已初始化实例仍保持锁定。重启验证没有清空或重建原数据库。
- 390px 窄屏成功状态无横向溢出；浏览器无未处理错误。正式构建没有 demo.invalid 数据，演示 5173 导航正常且无重复空间卡。
- 最终前端分层/响应校验改动后再次进行类型、测试、打包，并用独立 /tmp/palsproxy-v1-final-d1 复验初始化提交。

## 边界与下一步

没有邮箱发送/验证、登录会话、用户 API Key、来源/订阅真实操作、脚本执行或 Agent 运行。未验证 Cloudflare 远程运行、真实客户端或上游；也未做部署级限流与端到端慢网矩阵。所有者仍 pending_verification，不能把初始化当登录。

下一片为身份与邀请；沿既有邮箱验证码默认设计，但供应商/身份选型待确定。基础可用内测版须继续完成来源/共享与客户端订阅闭环。启动步骤和安全重试见 [本地实例](../local-instance.md)，完整用户任务评审见 [复审记录](2026-10-30-user-design-review.md)。
