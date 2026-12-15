# 数据库迁移

云端使用 [Supabase 和 PostgreSQL 迁移](../../docs/supabase-self-hosting.md#3-创建数据库和-rpc)。下面是本地 D1 测试库的历史说明，不能用于初始化 Supabase。

## 本地 D1

migrations/0001_instance.sql 创建 schema_meta、members、instance_state、audit_events；初始化所有者为 pending_verification，认证绑定后才激活。

migrations/0002_auth.sql 增加邮箱验证状态、认证配置版本、密码凭证、GitHub 身份、会话、限流、邀请、OAuth 事务和原子条件写入保护。会话、邀请及 OAuth 状态仅存摘要；密码使用 scrypt 哈希。

migrations/0003_circle.sql 增加站点 revision、成员分组/组员关系与 API Key（只存摘要及范围）。

运行 pnpm db:migrate:local 应用到独立本地 D1。wrangler.local.jsonc 的占位 ID 仅用于本地开发，未创建云数据库。不要对该配置运行远程部署或迁移。

SQL 由 repositories 层统一维护，条件状态转换使用 D1 batch 原子事务。集成测试通过 Miniflare 的真实本地 D1 验证，包括并发邀请消费与失败回滚。Drizzle 在后续领域表切片重新评估，当前未集成。

migrations/0004_operation_receipts.sql 添加原子创建重试记录；含邀请/Key 原文的重试响应加密。0005_sources.sql 添加来源、加密节点快照、批准成员表，并扩充重试种类（迁移保留旧重试记录）。所有迁移只在本机测试过，密钥必须与密文数据库一起可恢复。
