# 后端候选交付说明

下文记录 2026-11-15 后端候选的安装信息与当次验收。工作区后续整改及其本地验证见当前状态，环境验收范围见[发布计划](backend-release-plan.md)。

## 安装入口

一个实例只选择一个数据库，使用当前完整模型；不支持改连接串迁移已有数据，也不做旧协议兼容。

| 项目 | 默认D1 | 可选Supabase HTTPS RPC |
| --- | --- | --- |
| Wrangler模板 | `apps/worker/wrangler.deploy.example.jsonc` | `apps/worker/wrangler.supabase.example.jsonc` |
| Worker入口 | `src/entry.ts` | `src/entry-supabase.ts` |
| 11 月 15 日候选迁移末项 | `0135_certificate_member_revision.sql` | `0075_certificate_member_revision.sql` |
| 迁移工具 | Wrangler D1 migrations | `apps/worker/tools/postgres-migrate.ts`，完整迁移后安装固定RPC |
| 运行秘密 | 稳定加密密钥、初始化秘密、GitHub OAuth | 相同公共要求，另加Supabase Data API Secret |
| 后台 | SQLite DO与模板四个Cron，D1预算保护 | SQLite DO与同样的四个Cron，关闭D1行数预算保护 |

两个模板都包含静态SPA绑定；先从仓库根运行`pnpm build`生成`apps/web/dist`。替换模板账户、域名和数据库/项目占位，再使用私有配置。`POSTGRES_FEATURE_SET=identity-preview`仍为当前代码要求的字面值，实际能力以API为准。安装命令、Secret名称和初始化步骤分别见[部署](deployment.md)、[数据库部署](database-deployment.md)、[认证](authentication.md)。这些操作说明不构成自动部署授权。

自动节点域名按[站点DNS配置](decisions/0010-site-managed-node-dns.md)设置模板与Zone，服务端保存专用Token；原生ACME使用稳定账户，节点Agent保管私钥。无需外置签发器、中央探测或长期Tunnel。用户脚本默认关闭，启用仍受现有执行能力及套餐预算边界约束，不能从普通API成功推导脚本Free通过。

基本恢复使用[备份恢复手册](playbooks/backup-and-recovery.md)。数据库备份与对应加密密钥分别保存；Supabase恢复到空目标后重新安装固定RPC。已有基本恢复证据复用，不增加备份服务或跨库迁移工程。
