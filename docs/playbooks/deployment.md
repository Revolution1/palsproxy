# Cloudflare 部署 Playbook

先区分目标。上游个人站点试用按[候选流程](#个人站点试用)执行。部署正式版时，先确认[清单](../versioning.md#更新部署清单)中的两个组件均已正式发布，再走[上游生产分支](#上游生产分支)。生产补发和紧急修复也遵循该流程。禁止从本机直接部署上游 Worker。

独立实例的手动新装和升级按 [Supabase 自托管](../supabase-self-hosting.md)使用 `pnpm run deploy --instance`。首次密钥只传给空目标，升级先读取 Worker 设置。运行 verify.mjs 核对 capabilities、版本元数据、Agent 清单与源码。

正式站点已按生产切换记录使用 Supabase。对已连接的 postgres Worker，先核对项目、schema、RPC 与 Secret 绑定，沿用现有设置，跳过下文 D1 迁移步骤。首次部署使用 `read_batch` 的面板前，须按 [Supabase 升级步骤](../supabase-self-hosting.md#6-后续升级)先更新同名 RPC 函数，即使没有表迁移。切换后先比对原订阅链接，再核对新心跳、用量和真实代理请求。不要直接回退到停止同步的旧库。

生产构建使用根目录 `pnpm run build`，包含[双架构 Agent](../self-hosting.md#linux-agent-安装包)。发布前在 `work/agent-panel-<面板提交>/apps/web/dist/downloads/agent` 下执行 `sha256sum -c SHA256SUMS`（macOS 用 `shasum -a 256 -c SHA256SUMS`）。发布后核对线上文件摘要、HTTPS 配对入口和实际心跳。仅构建页面用 `pnpm run build:web`，不会提供安装命令。

用户自托管与本地按版本发布优先走[部署 Skill](../../skills/palsproxy-deploy/SKILL.md)，无需模拟 CI 环境变量。已有站点先核对[接管参数](../../skills/palsproxy-deploy/references/maintenance.md)。

2026-11-13首版目标已收窄为D1或Supabase HTTPS RPC，节点健康采用Agent上报；无需外置抓取/探测/签发服务。产品默认路径已按[发布计划B1](../backend-release-plan.md)清理，云端部署与验收状态见当前记录；旧测试证据不作为部署选项。

当前部署使用 [Supabase HTTPS RPC](../supabase-self-hosting.md)，D1 预算用例只覆盖旧环境。
执行部署前先按[项目目标与约束](../project-constraints.md)核对所有必要中央依赖。测试机、个人电脑和Tunnel不能升级为长期控制面；已有外置实现通过验收也不满足此门槛。使用 Paid 不代表 Free 预算已验证或已授权额外费用。

用于已明确目标环境和部署范围的构建、迁移与发布。配置字段与历史资源身份见 [部署文档](../deployment.md)，实际权限以本轮授权为准。本文件不会触发自动部署。

## Workers Builds 持续部署

### 上游生产分支

按[更新部署清单](../versioning.md#更新部署清单)核对 `pp.lock.json`。面板和独立 Agent 都须有对应的正式 GitHub Release。只改清单无需再发版。上游仓库默认分支为 `main`，外部 PR 只运行 GitHub Actions。Workers Builds 的生产分支与 `INSTANCE_BRANCH` 均设为 `production`，关闭预览分支构建。站点凭据留在 Cloudflare。更新版本无需调整构建变量。

1. 确认已获上游生产部署授权，核对选定的完整主线提交、现有流量版本及回退方案。检查现网站点清单、API 和 Agent 清单与 `from` 或目标一致。仅变更 Agent 时按[固定面板滚动升级](../versioning.md#固定面板滚动升级)核对兼容性，保留面板、数据库和 RPC。
2. 更新面板时，核对清单中面板提交的备份、迁移和 RPC 要求。Supabase 恢复演练须以 `SET LOCAL ROLE service_role` 调用受影响的 RPC，核对读写权限，写入测试只在隔离库执行。迁移账号拥有表，可能掩盖运行时权限缺失。涉及逐订阅凭证时，先确认相关机器已升级，在维护窗口按[专用迁移流程](subscription-access-migration.md)执行并核验。Workers Builds 不会代做数据库迁移。
3. 主线 CI 启动后即可在选定提交的干净检出中并行预检。安装锁定依赖并登录 GitHub CLI。单独运行 `bash tools/preflight-production.sh` 只做预检。[脚本](../../tools/preflight-production.sh)先检查上游仓库、主线祖先关系和快进条件，执行锁定构建和 Worker dry-run，再等待该提交在 `main` 上的 push 工作流和 `verify` 均成功。返回前会重新检查检出和远端。

已获上线授权且前两步核对及所需迁移均完成时，可直接运行以下完整流程。预检成功后最后一条命令才会推送同一提交，触发 Workers Builds。

```sh
(
  set -eu
  commit=$(git rev-parse --verify HEAD)
  pnpm install --frozen-lockfile
  bash tools/preflight-production.sh
  test "$(git rev-parse --verify HEAD)" = "$commit"
  git push origin "${commit}:refs/heads/production"
)
```

4. Workers Builds 的提交应等于 `/release.json` 中的 `deployment_commit`。将 `deployment_sha256` 与该提交中清单文件的 SHA-256 比对。分别核对 `commit`、`agent_commit` 和两个组件的正式版提交，再做[线上验收](#线上验收)。生产分支指针只说明构建目标，需确认流量实际切换。失败时在 Workers Builds 重试同一生产提交，重复推送相同提交不会触发新构建。修复部署工具或清单走新 PR，只有组件变化时需要相应的新版本。禁止移动标签、强推或本地直传。

### 上游站点立即升级

适用于由上游 `production` 管理的个人站点。自托管站点继续使用[独立升级流程](../self-hosting.md#站点所有者确认升级)。

1. 在已连接 Git 的 Worker 的 Settings → Builds → Deploy Hooks 中为 `production` 创建[专用 Hook](https://developers.cloudflare.com/workers/ci-cd/builds/deploy-hooks/)。仅在该 Worker 的 Settings → Variables and Secrets 中将完整 URL 作为运行时 Secret `PP_UPSTREAM_DEPLOY_HOOK` 保存。不要放入构建变量、Git、页面或日志。不要复用自托管的 `SITE_UPGRADE_HOOK`。确认站点和生产构建脚本都已支持此功能。
2. 所有者在「版本与更新」选择「手动确认」并保存。若只发布了标签，仍需按本手册把验收通过的目标推进生产分支。正式版须有对应的清单提交，RC 须对应候选标签。页面可以先允许该版本等待推送，或等生产分支就绪后点「立即升级」。检查到的最新发布与当前生产目标不符时不会启动构建。
3. 点击后重新核对公开发布、生产提交及设置修订。Cloudflare 接收 Hook 后，只有返回的构建编号、确切提交、版本和所有者凭据都通过检查才可放行。构建使用 [Workers Builds 内置变量](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)；无需额外的管理 API 令牌。关闭页面后可返回查看，若撤销许可，已越过最后检查的切流仍可能完成。
4. 页面每 10 秒回读服务版本，30 分钟后未确认上线则许可过期。构建记录仍以 Cloudflare 为准。若触发失败、结果不确定或超时，先核对实际版本和构建记录。切勿盲目重试。页面检测到新版本后仍按[线上验收](#线上验收)复核流量和业务。移除时撤销未完成的许可并删除 Hook 和对应 Secret。

**站内校验失败时**，先查看错误码。发现版本时读取短期缓存，点击升级时重新读取 GitHub。启用 GitHub 登录且已配置 OAuth App 的上游站点在服务端使用[应用的公开数据额度](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#primary-rate-limits-for-oauth-apps)核对发布、分支和标签。未配置时使用匿名查询。以下错误都发生在触发 Hook 之前，不消耗本次许可。

| 错误码 | 处理方式 |
| --- | --- |
| `release_check_rate_limited` | GitHub 返回 429，或 403 附带限流标记。等待接口的 `Retry-After` 秒数后再试。 |
| `release_check_denied` | GitHub 拒绝请求。核对 OAuth App 配置，单凭 403 不能确定是限流。 |
| `release_check_unavailable` | 网络、响应或版本数据暂不可用，稍后重新检查。 |

**RC 构建失败时**，先核对 Workers Builds 的分支和实际检出提交。按分支触发时，`WORKERS_CI_COMMIT_SHA` 可能为分支名。仅当它与当前分支同名或为空，且有有效的 `WORKERS_CI_BUILD_UUID` 时，才允许使用 Git 检出的完整提交号代替。收到冲突的提交号时停止。始终核对上游 `production`、最新候选标签和演练结果。不要在构建设置中手填提交号或构建编号。若已确认构建失败且仍显示运行中，撤销本次许可后从站内重新发起，Cloudflare 的 Retry 不会获得新的站内许可。

### 个人站点试用

先完成[一次性配置和候选演练](release-verification.md#个人站点验收)。只对主动开启试用的上游站点生效。首次试用须从当前稳定清单对应的线上版本开始，后续可切换到同一目标版本的更高候选号。保持 `pp.lock.json` 与生产分支一致。切流前按上文第 1、2 步核对原站点、备份、迁移和回退兼容性，按候选提交判断数据库要求。演练不会更新真实数据库。

在候选标签的干净检出中安装依赖，将上方流程的预检命令换成以下命令，示例中的标签须与最新预发布一致。

```sh
bash tools/preflight-production.sh --trial v0.1.14-rc.1
```

预检只构建并运行 dry-run。获试用部署授权后才推送同一提交到 `production`，禁止强推。Workers Builds 校验候选和演练，使用试用面板及原 Agent。若站内通道或手动确认未允许这个版本，部署会跳过并保留原有流量。不能只凭构建成功确认试用。核对 `/release.json` 的 `channel` 为 `preview`、版本含对应候选号、`commit` 和 `deployment_commit` 均为该提交、清单摘要及 Agent 未变。完成[个人站点验收](release-verification.md#个人站点验收)后由所有者确认。

正式发布后保持试用开关开启，合入只更新稳定清单的 PR，按上方常规预检和快进流程部署。当前线上试用面板的源码提交必须与新清单中的正式面板一致。恢复稳定版并核验后可关闭开关。试用提交不可作为推荐记录。

### 自托管部署

先按[自托管指南](../self-hosting.md#选择安装方式)区分源码、普通 Git 构建、单文件安装器和站内更新。不要把上游试用配置用于独立实例。核对 Worker 名、域名、项目 URL、schema、RPC、原密钥名称、单版本流量和最近任务。只允许一个入口写入，切换前暂停原触发器和自动补丁，核实没有在途或待核实的任务。

- 源码和普通 Git 推送发布使用 Supabase HTTPS RPC。普通构建不持有数据库密码，面板需要迁移时在切流前单独完成数据库和 RPC 准备。只变更 Agent 时保留原库。开发预览按钮的副本从仓库读取项目 URL，通用 Fork 从连接的 Worker 继承。
- [单文件安装器](../self-hosting.md#无仓库安装器)在本机准备数据库。启用 `--with-updater` 时，新站先发布面板，后续发布独立服务并重新发布同版本面板以绑定服务。出现中断时核实两端实际版本、密钥名称和绑定，勿重新初始化。专用部署令牌只在独立升级 Worker。
- [站内更新](../self-hosting.md#站点所有者确认升级)需提前验收对应路径。独立升级 Worker 不写数据库。专用 Git 构建可使用隔离的数据库和备份凭据，按照已确认计划执行。两条路径都禁止在结果未知时盲目重试。

下方 D1 专用步骤只用于维护历史版本，不适用于当前一键部署。见按钮切换记录。

## 历史 D1 实例预检

1. 核对 Git 工作区，保留无关改动；确定本轮代码、站点、Cloudflare 账号、Worker、D1、域名与 `APP_ORIGIN`。读取现有部署版本、触发器、绑定及功能开关作为回退基线。
2. 使用 `apps/worker/wrangler.deploy.jsonc` 的真实配置；示例 ID/域名不可部署。不要读取或输出整份秘密文件。`wrangler whoami` 核对身份；登录失效由操作者执行 `wrangler login`，不能把工具认证失败误判为服务故障。
3. 按当前授权核对套餐和脚本开关。核对实际开关、capabilities.script_sdk_versions 和隔离预览。不得自动变更套餐或将付费等同于脚本预算验收。不能从 `default_usage_model=standard` 或偶发成功推断 Paid/CPU 余量。
4. 新建资源、迁移和秘密操作须属于已授权范围。已有 D1 变更前确认供应商侧可恢复点、恢复方法和对应加密密钥；本地备份 CLI 不覆盖远程 D1。记录当前迁移，不硬编码历史总数。
5. 部署包与许可检查见 [发布验收](release-verification.md)。缺口保留；既有范围内的限时验收不能被描述为完整公开发布。

## 历史 D1 实例维护

从仓库根目录构建：

```sh
pnpm build
```

以下在 `apps/worker` 执行；检查每步实际目标和结果后再进入下一步：

```sh
pnpm exec wrangler deploy --dry-run --config wrangler.deploy.jsonc --outdir dist
# 仅在确有待应用迁移、已具备备份与授权时执行
pnpm exec wrangler d1 migrations apply DB --remote --config wrangler.deploy.jsonc
# 确认构建、迁移及绑定结果后发布
pnpm exec wrangler deploy --config wrangler.deploy.jsonc
```

检查入口模块、WASM 规则、DB/ASSETS、域名、定时任务与环境开关。通用 `check:bundle` 不显式选择部署配置，不能替代此处对目标配置的 dry-run。秘密通过 `wrangler secret put <NAME> --config wrangler.deploy.jsonc` 的受控输入提供，不把值写命令参数；仅处理本轮需要的名字，不能整体覆盖秘密集合。加密密钥不能随普通发布轮换。

## Worker 启动 CPU 超限

先读完整错误。若 `10021` 同时包含 `Script startup exceeded CPU time limit`，检查 [Worker 全局初始化耗时](https://developers.cloudflare.com/workers/platform/limits/#worker-startup-time)，并确认原部署仍承接流量。优先分析失败上传的 CPU profile。没有线上采样时，在对应面板提交完成构建后，用同一入口和配置在本地对照。以下为根配置的无上传示例。

```bash
mkdir -p work/startup
pnpm exec wrangler deploy --dry-run --outfile work/startup/worker.bundle --outdir work/startup/dist
pnpm exec wrangler check startup --worker work/startup/worker.bundle --outfile work/startup/worker.cpuprofile
```

比较多次采样的 `Active` 和调用栈。固定文档等可预计算的工作放在构建阶段，避免转移到首次请求。云端耗时以实际部署的 `Worker Startup Time` 为准。

## 线上验收

核对供应商实际 deployment/version ID、绑定和触发器。正常 TLS 下读取页面、`/api/v1/system/status`、`/api/v1/auth/methods`；公开状态就绪不代表登录或业务通过。按变更范围验收正式登录、一个代表性授权操作及一个拒绝场景，敏感响应只输出安全字段。核对实际静态资源和包身份，见 [发布验收](release-verification.md)。

认证环境开关变化须按 [认证文档](../authentication.md) 单调递增 `AUTH_CONFIG_REVISION`。Cron 修改有传播延迟，先查实际计划和任务，不频繁重新部署制造重复操作。部署失败时先查询当前线上版本，不能假设供应商操作没有生效。

独立自托管实例更换发布方式后，核对后续发布是否覆盖本次改动。若线上页面和验收结果不一致，先对比最新 deployment、首页入口哈希和 OpenAPI，再判断是否是缓存。参见模板发布复核。

## 回退与结束

发现回归先界定影响，按已授权范围回退到已记录的兼容 Worker 版本/配置。数据库迁移、外部写入、认证 epoch 和撤销记录不会随代码回退；先验证旧代码兼容当前 schema，不能盲目降库或降低认证版本。否则停止扩大变更，走 [备份与恢复](backup-and-recovery.md)。

再次检查线上身份、登录和代表性请求；撤销临时凭证、恢复本轮调整的计划/开关。记录实际部署版本、验证结果、回退位置和未完成项，不以本地构建成功宣布上线完成。

## 原生ACME部署

仅支持原生ACME，无模式开关；先应用0126/0127/0128迁移，再配置已注册账户的绑定与JWK Secret。离线迁移使用Agent的`issuer-account export-native`，不启动HTTP签发服务。公开根已按环境固定随代码打包，默认无需根证书配置值；staging根不能用于production。外置HTTP回执替身仅在测试目录中使用。初次签发、响应丢失恢复、Agent换证及实际CPU预算分别验证；Paid环境10ms限额测试不能直接报告Free套餐验收。经验与限制见原生ACME记录。

遇到D1绑定生成10021时，先只读核对当前deployment与数据库仍在运行，再有限重试；不要删除/重建数据库来绕过上传错误。保留旧版本事实，并区分本地优化与真正上线优化。CPU预算使用实际tail/指标样本，不仅看配置或成功状态。上述两项现场经验见同一原生ACME记录。

分步签发版本还须应用0128，不能仅上传代码；该迁移添加私有准入检查点和issued发布门槛。既有issued回执不强制回填。当前预算与真实验收边界见分步记录。

后台部署须同步`BACKGROUND_EXECUTION_MODE=durable`、`BACKGROUND_RUNNER`绑定和`BackgroundTaskRunner`类导出，DO使用exports声明sqlite，不与旧migrations并用。缺binding会拒绝派发；只上传旧Cron配置或仅设置CPU覆盖值都不能代替执行边界验收。生命周期变更与回退方法见[ADR0012](../decisions/0012-sqlite-durable-background.md)。

## 首版统一观测部署边界

以下说明针对早期开发库。迁移 0132 统一心跳、在线和历史，0133 从最新批次派生累计值并移除旧表，不支持旧协议回退、混合读取或自动逆迁移。历史迁移是开发结构演进，不保证转换任意存量测试数据。部署仍需先明确目标环境、版本、凭证和可恢复点；本手册不授权清空或重置既有实例。需要保留的测试数据须单独规划转换，不能用兼容层维持双模型。Free容量4是每日预算建议，部署后仍需核实CPU、长期存储和整日额度。见[ADR0013](../decisions/0013-append-only-heartbeats.md)。

自动历史保留须应用0134及配套Worker/UI，不能仅部署后台代码。默认500MB/80%/60%/8天，策略由site:manage维护；部署前核对目标方案、原始历史需求与可恢复点，清理不可逆但保留原ID/哈希、当前月和最新基线。先在隔离环境核对真实size_after回收和DO时间槽，Free单库限制不得以Paid成功代替；不在生产手工绕过DELETE保护或盲目VACUUM。保护数据超预算时调整授权预算/工作负载，不擅删必要事实。详见[ADR0014](../decisions/0014-storage-watermark-retention.md)。

Supabase 使用 DATABASE_WRITE_BUDGET_MODE=off，无需 DATABASE_BUDGET 绑定。已有实例曾创建的 DatabaseBudget 类须保留导出声明，删除类会影响已有数据。
