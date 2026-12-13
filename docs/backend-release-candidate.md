# 后端候选交付说明

下文记录 2026-11-15 后端候选的安装信息与当次验收。工作区后续整改及其本地验证见[当前状态](status.md)，环境验收范围见[发布计划](backend-release-plan.md)。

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

## 当前验证与产物

- 来源→刷新→分享→订阅→下载→更新→撤权、后台调度已有真实Cloudflare/Supabase证据；节点与管理入口有D1/RPC共同契约，详见[同批记录](records/2026-11-13-dual-database.md)。
- 本节点批次集中JS检查与受影响双语页面已通过；最新证书修复补验D1/RPC的选择延续、加载状态、续期和普通配置变更失效，类型检查及Go全量通过。没有因候选整理重跑全套。
- 修复版Linux amd64 Agent已构建，SHA256：`7f3891f54ea795dcc894587db8cf2d9324e4a33ea9b4e2c36b2b9a19f3b84c7a`；已上传原隔离测试机并核对同一摘要，真实成员撤权与所有者持续可用均已通过。
- 原隔离Worker验收版本为`eee8f3f8-76d4-423c-a094-f39197409cb1`，schema已到0075；正式API验证未认证访问拒绝、原选择当前有效，同时未启动Agent时不虚报loaded。验收后Worker/DO/schema及临时秘密均已清理，未改变正式站点。
- 摘要生成时工作区未提交；随后已本地提交为`9310ea6`，未推送、未打发布标签。摘要中的生成时状态保留，不将后续评审文档混入原产物基线。[候选摘要](records/2026-11-15-backend-candidate-manifest.json)绑定当次公开源码树、锁文件、Linux Agent及静态资源摘要；实际分发仍须保持产物与告知范围一致。

API/skill沿用实际能力清单。下载skill包核对仅含显式允许的9个文件，不含work、凭据、部署记录或仓库运维手册。依赖分发沿用[第三方告知](dependency-notices.md)：已有327版本/521原文核验，两个sharp开发/品牌工具原生包的告知缺口仍在，完整源码告知检查未通过；不能把未分发的开发工具研究扩大为运行包阻塞，也不能声称整个源码包告知齐全。

## 生命周期收尾与剩余边界

2026-11-15修复版Agent沿用原节点和证书，完成真实Trojan流量增量上报→成员撤权→所有者继续访问→归档DNS回收。供应商侧A/TXT空记录及已撤销机器401均独立核对。远端临时目录/进程、隔离Worker/Cron/DO、schema/RPC和本地临时凭据已清理，原常驻测试容器保留。专用SSH经用户批准续期至北京时间2026-11-22 11:58:18，restrict不变。

本轮公网补验已完成：隔离Worker版本`10a2bf94-881b-4e32-89a0-ff6bb5dd54a4`，同一候选Agent自动DNS/production证书加载后，Mac原生sing-box通过443完成默认TLS校验、真实请求、计量增量、撤权及所有者连续性。归档DNS回收、机器401、Worker/DO/schema清理和原443服务恢复均已确认。首轮夹具缺少容器切换后的就绪等待导致409，原环境续验通过；原失败日志保留，不把首轮测试改记通过。

仍未验证：

- 独立Cloudflare Free套餐预算。Paid结果与估算不能称为Free实测；该缺口不阻塞候选材料准备。

该批候选的实现、已测流程和安装材料已整理；不自动提交、推送或正式部署，公网Trojan缺口已关闭，仍不宣布Free或所有正式发布门槛通过。
