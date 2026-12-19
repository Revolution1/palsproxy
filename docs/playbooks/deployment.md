# Cloudflare 部署 Playbook

先区分目标。维护上游生产站点时，按[版本与发布](../versioning.md#准备一次发布)发布稳定版，再走[上游生产分支](#上游生产分支)。生产补发和紧急修复也遵循该流程。禁止从本机直接部署上游 Worker。

独立实例的手动新装和升级按 [Supabase 自托管](../supabase-self-hosting.md)使用 `pnpm run deploy --instance`。首次密钥只传给空目标，升级先读取 Worker 设置。运行 verify.mjs 核对 capabilities、版本元数据、Agent 清单与源码。

正式站点已按生产切换记录使用 Supabase。对已连接的 postgres Worker，先核对项目、schema、RPC 与 Secret 绑定，沿用现有设置，跳过下文 D1 迁移步骤。切换后先比对原订阅链接，再核对新心跳、用量和真实代理请求。不要直接回退到停止同步的旧库。

生产构建使用根目录 `pnpm run build`，包含[双架构 Agent](../self-hosting.md#linux-agent-安装包)。发布前在 apps/web/dist/downloads/agent 下执行 `sha256sum -c SHA256SUMS`（macOS 用 `shasum -a 256 -c SHA256SUMS`）。发布后核对线上文件摘要、HTTPS 配对入口和实际心跳。仅构建页面用 `pnpm run build:web`，不会提供安装命令。

用户自托管与本地按版本发布优先走[部署 Skill](../../skills/palsproxy-deploy/SKILL.md)，无需模拟 CI 环境变量。已有站点先核对[接管参数](../../skills/palsproxy-deploy/references/maintenance.md)。

2026-11-13首版目标已收窄为D1或Supabase HTTPS RPC，节点健康采用Agent上报；无需外置抓取/探测/签发服务。产品默认路径已按[发布计划B1](../backend-release-plan.md)清理，云端部署与验收状态见当前记录；旧测试证据不作为部署选项。

当前部署使用 [Supabase HTTPS RPC](../supabase-self-hosting.md)，D1 预算用例只覆盖旧环境。
执行部署前先按[项目目标与约束](../project-constraints.md)核对所有必要中央依赖。测试机、个人电脑和Tunnel不能升级为长期控制面；已有外置实现通过验收也不满足此门槛。使用 Paid 不代表 Free 预算已验证或已授权额外费用。

用于已明确目标环境和部署范围的构建、迁移与发布。配置字段与历史资源身份见 [部署文档](../deployment.md)，实际权限以本轮授权为准。本文件不会触发自动部署。

## Workers Builds 持续部署

### 上游生产分支

仅分发新版 Agent 时按[固定面板滚动升级](../versioning.md#固定面板滚动升级)核对兼容性。把相同的 `INSTANCE_PANEL_RELEASE` 设置到 Workers Builds 的生产构建、部署环境及下方本地核验环境，选择稳定 Agent 标签，沿用现网面板和库。完整 PP 上线时清除该变量。

涉及自建节点从成员共用凭证切换到逐订阅凭证时，先执行[专用预检和迁移流程](subscription-access-migration.md)。在维护窗口中完成下面的发布步骤，核验新旧连接和用量后再恢复对外服务。

上游仓库默认分支为 `main`，外部 PR 仅运行 GitHub Actions。Workers Builds 的生产分支与生产构建变量 `INSTANCE_BRANCH` 均设为 `production`，关闭预览分支构建。生产凭据留在 Cloudflare。自托管副本可按[自托管指南](../self-hosting.md)独立选择分支。

1. 确认已获上游生产部署授权，选定正式 GitHub Release。核对目标提交已通过 `verify` 并合入 `main`。确认原流量版本、备份、旧 Worker 与目标数据库的兼容性和回退方案。涉及数据库时，先按[升级与恢复](../self-hosting.md#升级与恢复)完成已授权的迁移与 RPC 更新。Workers Builds 不会代做数据库迁移。
2. 在选定标签的干净检出中，用已登录的 GitHub CLI 核对仓库、版本、远端标签和提交。若显式设置了 `INSTANCE_RELEASE`，按[渠道说明](../versioning.md#选择渠道)同步固定值。以下命令只用于获准上线的稳定版。任一校验失败就停止。

```sh
(
  set -eu
  repo=Revolution1/palsproxy
  for url in "$(git remote get-url origin)" "$(git remote get-url --push origin)"; do
    case "$url" in
      "https://github.com/$repo"|"https://github.com/$repo.git"|"git@github.com:$repo.git") ;;
      *) exit 1 ;;
    esac
  done
  git fetch origin main production --tags
  if [ -n "${INSTANCE_PANEL_RELEASE:-}" ]; then
    test -z "${INSTANCE_RELEASE:-}"
    panel_tag=${INSTANCE_PANEL_RELEASE%@*}
    printf '%s\n' "$INSTANCE_PANEL_RELEASE" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+@[0-9a-f]{40}$'
    test "$(git rev-parse "refs/tags/$panel_tag^{commit}")" = "${INSTANCE_PANEL_RELEASE#*@}"
    test "$(gh release view "$panel_tag" -R "$repo" --json isDraft,isPrerelease,tagName --jq 'select(.isDraft == false and .isPrerelease == false) | .tagName')" = "$panel_tag"
    tag="agent-v$(node -p 'require("./apps/agent/release.json").version')"
  else
    tag="v$(node -p 'require("./package.json").version')"
  fi
  printf '%s\n' "$tag" | grep -Eq '^(agent-)?v[0-9]+\.[0-9]+\.[0-9]+$'
  test "$(gh release view "$tag" -R "$repo" --json isDraft,isPrerelease,tagName --jq 'select(.isDraft == false and .isPrerelease == false) | .tagName')" = "$tag"
  commit=$(git rev-parse --verify "refs/tags/$tag^{commit}")
  remote=$(git ls-remote --exit-code --tags origin "refs/tags/$tag" "refs/tags/$tag^{}")
  test "$(printf '%s\n' "$remote" | awk 'END {print $1}')" = "$commit"
  changes=$(git status --porcelain)
  test -z "$changes"
  test "$(git rev-parse HEAD)" = "$commit"
  git merge-base --is-ancestor "$commit" origin/main
  git merge-base --is-ancestor origin/production "$commit"
  git push origin "${commit}:refs/heads/production"
)
```

3. 独立 Agent 上线时，Workers Builds 的提交应等于站点清单的 `agent_commit`，面板 `commit` 保持不变。核对 Workers Builds 的分支、提交与结果，按[线上验收](#线上验收)确认真实流量、`/release.json` 的 `stable` 渠道、版本和提交，以及 API 和 Agent 清单。构建失败时先查原因。推送相同提交不会触发新构建。需补发时在 Workers Builds 重试已核对的同一生产提交。代码修复重新走 PR 和新版本发布，禁止移动标签、强推或改用本地直传。

### 自托管部署

[自托管与升级](../self-hosting.md) 覆盖按钮与 Fork。根模板使用 Supabase HTTPS RPC。升级前核对项目 URL、实际 schema、RPC、Worker 名称、域名与 Secret 名称。对目标 schema 先应用 PostgreSQL 迁移并更新分发函数，确认版本与回退边界。按钮安装的副本从仓库读项目 URL，通用 Fork 从连接的 Worker 读取。构建过程不接触数据库密码，不执行 D1 命令。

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

首版未发布，只维护完整当前schema/Worker/Agent；0132统一心跳、在线和历史，0133累计值从最新批次派生且移除旧表，无旧协议回退、混合读取或自动逆迁移。历史迁移是开发结构演进，不保证转换任意存量测试数据。部署仍需先明确目标环境、版本、凭证和可恢复点；本手册不授权清空或重置既有实例。需要保留的测试数据须单独规划转换，不能用兼容层维持双模型。Free容量4是每日预算建议，部署后仍需核实CPU、长期存储和整日额度。见[ADR0013](../decisions/0013-append-only-heartbeats.md)。

自动历史保留须应用0134及配套Worker/UI，不能仅部署后台代码。默认500MB/80%/60%/8天，策略由site:manage维护；部署前核对目标方案、原始历史需求与可恢复点，清理不可逆但保留原ID/哈希、当前月和最新基线。先在隔离环境核对真实size_after回收和DO时间槽，Free单库限制不得以Paid成功代替；不在生产手工绕过DELETE保护或盲目VACUUM。保护数据超预算时调整授权预算/工作负载，不擅删必要事实。详见[ADR0014](../decisions/0014-storage-watermark-retention.md)。

Supabase 使用 DATABASE_WRITE_BUDGET_MODE=off，无需 DATABASE_BUDGET 绑定。已有实例曾创建的 DatabaseBudget 类须保留导出声明，删除类会影响已有数据。
