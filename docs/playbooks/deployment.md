# Cloudflare 部署 Playbook

正式站点已按[生产切换记录](../records/2026-12-15-supabase-production.md)使用 Supabase。对已连接的 postgres Worker，先核对项目、schema、RPC 与 Secret 绑定，沿用现有设置，跳过下文 D1 迁移步骤。切换后先比对原订阅链接，再核对新心跳、用量和真实代理请求。不要直接回退到停止同步的旧库。

生产构建使用根目录 `pnpm run build`，包含[双架构 Agent](../self-hosting.md#linux-agent-安装包)。发布前在 apps/web/dist/downloads/agent 下执行 `sha256sum -c SHA256SUMS`（macOS 用 `shasum -a 256 -c SHA256SUMS`）。发布后核对线上文件摘要、HTTPS 配对入口和实际心跳。仅构建页面用 `pnpm run build:web`，不会提供安装命令。

用户自托管与本地按版本发布优先走[部署 Skill](../../skills/palsproxy-deploy/SKILL.md)，无需模拟 CI 环境变量。已有站点先核对[接管参数](../../skills/palsproxy-deploy/references/maintenance.md)。

2026-11-13首版目标已收窄为D1或Supabase HTTPS RPC，节点健康采用Agent上报；无需外置抓取/探测/签发服务。产品默认路径已按[发布计划B1](../backend-release-plan.md)清理，云端部署与验收状态见当前记录；旧测试证据不作为部署选项。

2026-11-12 数据库部署参数与写入保护见[配置与边界](../database-deployment.md)：私有SQLite预算DO、三池准入、Cron同步与可选PostgreSQL边界；D1为默认完整后端，PG/RPC阶段覆盖以[数据库部署](../database-deployment.md)及最新状态为准。
执行部署前先按[项目目标与约束](../project-constraints.md)核对所有必要中央依赖。测试机、个人电脑和Tunnel不能升级为长期控制面；已有外置实现通过验收也不满足此门槛。Paid是当前环境事实，不等于Free预算签收或新增成本授权。

用于已明确目标环境和部署范围的构建、迁移与发布。配置字段与历史资源身份见 [部署文档](../deployment.md)，实际权限以本轮授权为准。本文件不会触发自动部署。

## Workers Builds 持续部署

[自托管与升级](../self-hosting.md) 覆盖一键安装和 Fork。现有生产实例按 Fork 路径配置，使用原有 Worker 名称、APP_ORIGIN、DB 的 database_id 和原账号，保留原秘密。已有 Worker 接入标准仓库时先留空实例构建变量，自动读取 DB 和当前运行参数。确认目标为 palsproxy-production、域名正确且 SCRIPT_EXECUTION_ENABLED 继承为 true。无法定位时只补 INSTANCE_NAME；设置读取失败时检查令牌权限。核对当前域名、运行变量、资源档位、D1 迁移及可恢复点，先用 `pnpm run deploy --dry-run` 对照绑定。开启后每次生产分支更新都会尝试应用待执行迁移，再发布 Worker。下文私有配置路径仅用于手动操作。

维护者新增 D1 迁移时先检查对旧 Worker 的兼容性、恢复方式及空库安装。只有可自动执行的迁移才能推进 tools/deploy.mjs 的 reviewed 上界。破坏性操作先单独安排维护和备份，不能靠推进上界放行。保持迁移文件按编号追加，不修改已发布的 SQL。

[本地预检记录](../records/2026-12-14-workers-builds.md)

## 预检

1. 核对 Git 工作区，保留无关改动；确定本轮代码、站点、Cloudflare 账号、Worker、D1、域名与 `APP_ORIGIN`。读取现有部署版本、触发器、绑定及功能开关作为回退基线。
2. 使用 `apps/worker/wrangler.deploy.jsonc` 的真实配置；示例 ID/域名不可部署。不要读取或输出整份秘密文件。`wrangler whoami` 核对身份；登录失效由操作者执行 `wrangler login`，不能把工具认证失败误判为服务故障。
3. 按当前用户决定核对套餐和脚本开关；2026-12-14 用户要求开启生产个人脚本。核对实际开关、capabilities.script_sdk_versions 和隔离预览。不得自动变更套餐或将付费等同于脚本预算验收。不能从 `default_usage_model=standard` 或偶发成功推断 Paid/CPU 余量。
4. 新建资源、迁移和秘密操作须属于已授权范围。已有 D1 变更前确认供应商侧可恢复点、恢复方法和对应加密密钥；本地备份 CLI 不覆盖远程 D1。记录当前迁移，不硬编码历史总数。
5. 部署包与许可检查见 [发布验收](release-verification.md)。缺口保留；既有范围内的限时验收不能被描述为完整公开发布。

## 执行顺序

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

启用 Workers Builds 的实例手动发布后，核对后续发布是否覆盖本次改动。若线上页面和验收结果不一致，先对比最新 deployment、首页入口哈希和 OpenAPI，再判断是否是缓存。参见[模板发布复核](../records/2026-12-14-template-format.md#我的方案与发布复核)。

## 回退与结束

发现回归先界定影响，按已授权范围回退到已记录的兼容 Worker 版本/配置。数据库迁移、外部写入、认证 epoch 和撤销记录不会随代码回退；先验证旧代码兼容当前 schema，不能盲目降库或降低认证版本。否则停止扩大变更，走 [备份与恢复](backup-and-recovery.md)。

再次检查线上身份、登录和代表性请求；撤销临时凭证、恢复本轮调整的计划/开关。记录实际部署版本、验证结果、回退位置和未完成项，不以本地构建成功宣布上线完成。


## 原生ACME部署

仅支持原生ACME，无模式开关；先应用0126/0127/0128迁移，再配置已注册账户的绑定与JWK Secret。离线迁移使用Agent的`issuer-account export-native`，不启动HTTP签发服务。公开根已按环境固定随代码打包，默认无需根证书配置值；staging根不能用于production。外置HTTP回执替身仅在测试目录中使用。初次签发、响应丢失恢复、Agent换证及实际CPU预算分别验证；Paid环境10ms限额测试不能直接报告Free套餐验收。经验与限制见[原生ACME记录](../records/2026-11-11-native-acme-foundation.md)。

遇到D1绑定生成10021时，先只读核对当前deployment与数据库仍在运行，再有限重试；不要删除/重建数据库来绕过上传错误。保留旧版本事实，并区分本地优化与真正上线优化。CPU预算使用实际tail/指标样本，不仅看配置或成功状态。上述两项现场经验见同一原生ACME记录。

分步签发版本还须应用0128，不能仅上传代码；该迁移添加私有准入检查点和issued发布门槛。既有issued回执不强制回填。当前预算与真实验收边界见[分步记录](../records/2026-11-11-native-acme-admission-steps.md)。

后台部署须同步`BACKGROUND_EXECUTION_MODE=durable`、`BACKGROUND_RUNNER`绑定和`BackgroundTaskRunner`类导出，DO使用exports声明sqlite，不与旧migrations并用。缺binding会拒绝派发；只上传旧Cron配置或仅设置CPU覆盖值都不能代替执行边界验收。生命周期变更与回退方法见[ADR0012](../decisions/0012-sqlite-durable-background.md)。


## 首版统一观测部署边界

首版未发布，只维护完整当前schema/Worker/Agent；0132统一心跳、在线和历史，0133累计值从最新批次派生且移除旧表，无旧协议回退、混合读取或自动逆迁移。历史迁移是开发结构演进，不保证转换任意存量测试数据。部署仍需先明确目标环境、版本、凭证和可恢复点；本手册不授权清空或重置既有实例。需要保留的测试数据须单独规划转换，不能用兼容层维持双模型。Free容量4是每日预算建议，部署后仍需核实CPU、长期存储和整日额度。见[ADR0013](../decisions/0013-append-only-heartbeats.md)。

自动历史保留须应用0134及配套Worker/UI，不能仅部署后台代码。默认500MB/80%/60%/8天，策略由site:manage维护；部署前核对目标方案、原始历史需求与可恢复点，清理不可逆但保留原ID/哈希、当前月和最新基线。先在隔离环境核对真实size_after回收和DO时间槽，Free单库限制不得以Paid成功代替；不在生产手工绕过DELETE保护或盲目VACUUM。保护数据超预算时调整授权预算/工作负载，不擅删必要事实。详见[ADR0014](../decisions/0014-storage-watermark-retention.md)。

数据库预算保护：新部署同步DATABASE_BUDGET的SQLite binding/export及DATABASE_*变量，先dry-run再按授权发布；已有私有配置不自动改写。预算从账本启用时开始，不包含当天旧版/手工写入，建议UTC新日启用或保守降低实例分配额。配置Cron同时修改trigger、映射和maintenance_slot_seconds。不得清空DO账本来绕过日额度；降低预算不重置spent/held。经验与限制见[记录](../records/2026-11-12-database-budget.md)。
