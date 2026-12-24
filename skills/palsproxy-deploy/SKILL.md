---
name: palsproxy-deploy
description: 安装、自托管、升级、验证、排障、备份恢复或卸载 Cloudflare Workers + Supabase 上的 PalsProxy，配置域名、OAuth 和 Workers Builds。适用于实例部署者。成员管理订阅、来源或编写合并脚本请使用 palsproxy 业务 Skill。
---

# PalsProxy 实例维护

本 Skill 仅适用于独立实例。若目标为上游仓库维护的生产站点，转到仓库的 docs/versioning.md 和 docs/playbooks/deployment.md「上游生产分支」，禁止使用本地部署命令直接更新该站点。

从用户目标区分新装、接管已有站点、升级或只读诊断。使用用户语言。只询问无法从当前环境确认的选项，优先复用已确认的账号和授权。无明确外部写入授权时停在预检。不要把项目维护者的站点、凭证或历史试用授权用于用户实例。

## 获取版本

使用用户指定的可信源码，默认上游为 https://github.com/Revolution1/palsproxy 。新装和升级先运行 `pnpm deployment:prepare --follow recommended --check`，读取上游 main 的 pp.recommended.json。记录推荐的生产提交、清单 SHA-256 及面板和 Agent 的版本、提交。推荐暂停、记录缺失、网络失败、版本撤回或起点未经验证时保留原站点，禁止用 Latest、主分支源码或生产分支头替代。核对实际运行的面板、API 和 Agent，首次接管不能凭仓库推断现网版本。

确认目标后按 docs/self-hosting.md 使用 `pnpm deployment:prepare --follow <已核对的完整生产提交>` 固定本站清单。需要提交时按用户授权范围执行，不向上游提交本站清单。切换前复核原目标，变更需重新确认。跨版只走明确登记的 verified_from 组合，保留相同 Agent。表迁移逐项应用，按清单指定的面板检出目录核对迁移、RPC 和文档。保留现有工作区及未提交改动。

用户只要求升级 Agent 时，按 docs/versioning.md 的“固定面板滚动升级”执行。选择只变更 Agent 的清单，保留现网面板提交、数据库和 RPC。自定义仓库按 docs/self-hosting.md 的“跟随稳定部署”更新 pp.site.lock.json，先核对隔离面板目录下的下载包和版本信息。首次跟随找不到清单时停止，禁止切换到 main 代替生产提交。

使用 Node 24、package.json 指定的 pnpm，在源码根目录执行 `pnpm install --frozen-lockfile` 和 `pnpm build`。分离 HEAD 检出生产提交时，构建命令用 `pnpm build --locked`，部署命令也加 `--locked`。执行仓库脚本前核对来源。运行 `pnpm exec wrangler whoami` 确认目标账户，缺登录时由用户在浏览器授权 `pnpm exec wrangler login`。使用现有权限，不要求提供全局 API Key，不把 token、密钥、订阅地址、原始日志或备份内容写入对话、Git 或命令行参数。

先按所选源码的 docs/versioning.md 核对渠道、完整提交号及 Agent 版本。Worker 发布可能触发配对节点静默升级并短暂中断连接。

默认构建会公开分发 Linux amd64 和 arm64 节点 Agent。锁定构建下载独立发行附件，检查 GitHub 访问与六个摘要。从源码编译时检查 Git、Bash、tar、sha256sum 或 shasum 和 apps/agent/go.mod 指定的 Go 工具链。发布前核对依赖告知、源码交付范围及 apps/web/dist/downloads/agent 下的安装脚本、对应源码和两个二进制压缩包的 SHA256SUMS。只有明确不分发安装包时才用 `pnpm run build:web`。构建失败时报告原因，不静默切换。

## 选择路径

- 新站点按所选版本的 docs/supabase-self-hosting.md 准备独立 Supabase 项目，先迁移和安装 RPC，再发布 Worker。已有 D1 站点须单独转换数据。

- 新装默认使用本地按版本发布，无需 Fork，部署后不用保留本地进程。读 [首次安装](references/install.md)。
- 想随分支自动发布时，按所选源码的 docs/self-hosting.md 配置 Fork 和 Workers Builds。切换前停用旧发布触发器，保留同一账户、DB、Worker、域名和秘密。非生产分支关闭，先 dry-run。不要伪造 WORKERS_CI_BRANCH。
- 升级、改域名或认证方式、排障、备份恢复及卸载读 [实例维护](references/maintenance.md)。只诊断时不执行迁移、发布或初始化。
- 控制面使用 Workers、Supabase、Durable Objects、静态资源和 Cron。节点 Agent 配对另行处理。勿隐式升级付费计划、开启脚本、切换存储或添加外部服务。

## 交付与验证

从所选源码根目录执行 `node skills/palsproxy-deploy/scripts/verify.mjs "$ORIGIN" "$MODE"`，MODE 为 github、password 或 both。核对 Worker 版本、路由、Supabase RPC、BACKGROUND_RUNNER、四个 Cron 和待迁移项。首次站点要求用户在自己的浏览器完成初始化和绑定，再运行验证并确认真实登录。升级时抽查原订阅，避免输出链接或配置。状态接口成功不能证明登录、订阅或 Free 额度通过。

交付站点地址、代码版本、部署版本、已验证项、待完成动作、私有配置保存位置和回退方式。报告部分成功，如迁移已应用但 Worker 未发布。用户只需通过站点和本地安全渠道处理秘密。
