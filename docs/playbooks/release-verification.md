# 发布验收 Playbook

完成判定先过[目标与约束](../project-constraints.md)门槛：默认部署不能要求外置中央服务，声明的套餐预算须有对应证据。把完整用户流程、架构、成本、生命周期与实际上线状态分别核对；不能用打包成功或临时链路通过替代缺失项。

用于确认交付的是实际验证过的产物，并区分“代码可构建”“线上已运行”“可以完整分发”。部署步骤见 [部署](deployment.md)，原范围和剩余项以 当前状态、[对齐计划](../design-implementation-alignment-plan.md) 为准。

## 按阶段记录结果

- PR 阶段记录目标分支、提交、`verify` 和实际覆盖的业务流程。
- [发布版本](../versioning.md#准备一次发布)时核对标签指向的提交、GitHub Release 的草稿和预发布状态、附件与摘要。此时只报告版本已发布。
- [推进生产分支](deployment.md#上游生产分支)前记录原流量版本、数据库迁移和回退条件。上线后逐项比对目标提交、构建提交、实际承载流量的 Worker 与站点版本。发现不一致先查构建和流量，不临时从开发目录上传。
- 线上记录和实例标识保留在本地忽略目录。公开 PR 与发布说明只写通用结论。

## 隔离候选验收

[版本与发布](../versioning.md#面板候选与晋级)给出操作顺序。常规 PR 和主线 CI 不持有验收密钥。[候选工作流](../../.github/workflows/candidate.yml)仅接受上游仓库手动指定的候选标签，不推送提交、不发版、不操作生产分支。

### 一次性准备

使用无生产资源的 Cloudflare 测试账号和独立空白 Supabase 项目。启用 workers.dev 子域、Supabase Data API 和 public schema 的 RPC 访问。在测试项目执行一次 `CREATE SCHEMA palsproxy_rc_sandbox;` 标记用途。脚本在创建临时对象前检查该标记、连接项目标识，并拒绝检测到默认业务 schema 或固定公共 RPC 的数据库。标记不能证明资源归属，仍需人工核对独立账号和项目。

在 GitHub 创建 `release-candidate` Environment，仅允许受保护的候选标签进入，启用环境审核。放行前核对标签指向已审查的主线提交，工作流和运行脚本也在审核范围内。以下值只放在该环境的 Secrets。禁止使用仓库级通用凭据、生产凭据或浏览器可见变量。

| 环境密钥 | 用途 |
| --- | --- |
| `RC_CF_ACCOUNT_ID`、`RC_CF_API_TOKEN` | 仅能管理测试账号的临时 Worker、读取子域并清理测试脚本 |
| `RC_DATABASE_URL`、`RC_DATABASE_CA` | 对应项目的 Supabase Session pooler PostgreSQL URL 和 PEM 根证书。连接用户为 `postgres.<项目标识>`，使用 `postgresql://` 和编码后的密码 |
| `RC_SUPABASE_URL`、`RC_SUPABASE_SECRET_KEY` | 同一项目的 HTTPS 根地址和服务端密钥。临时 Worker 只通过 HTTPS 调用测试 RPC，无数据库管理密码 |

### 测试结果

[验收用例](../../apps/worker/test/integration/candidate-cloud.ts)分别从空库、当前清单指定的稳定版迁移前缀和已知问题版本 0113 开始。先比对稳定版迁移文件与当前源码的 Git 对象，再用当前代码生成合成所有者、节点和订阅。保存原链接后应用剩余迁移，重复安装 RPC，并验证无待执行迁移。没有运行历史 Worker 二进制，也没有替换真实用户配置。

每组使用随机的 schema、公共函数和临时 Worker。只绑定候选构建静态资源和测试项目，关闭调度、通知、Agent 放行和用户脚本。经真实 Data API 检查版本、登录、匿名拒绝、规则修改与回退、订阅预览以及同一链接下载内容的变化。仅对只读就绪检查重试。环境初始化失败、业务错误或清理失败均不能晋级。意外中断后在独立账号按本次执行时间与资源归属核查残留的 `palsproxy-rc-*`、`palsproxy_test_*` 和 `palsproxy_identity_test_*_v1`，禁止按前缀批量删除。

本地 `--test` 使用临时 PostgreSQL、真实业务路由和 SQL 服务角色，替换 Data API 传输。云端尚未完成首次实测，本地结果不能放行正式版。晋级检查依赖 GitHub Actions 记录，无法读取时停止。生产验收、真实客户端和 Agent 另行记录。

## 构建与来源

同时核对下载页的 licenses.txt、业务 Skill 中的 LICENSE 与 NOTICE.md、Agent 源码归档和 SHA256SUMS。将源码解压到新目录，用指定 Go 工具链、GOPROXY=off 和 tools/build-agent.sh 重建两个架构，逐个与二进制包内可执行文件比较。历史版本使用其原始构建模式，见开源预检。推送新版本时保留旧版对应源码。

先读[版本与发布](../versioning.md)。核对 Preview 或 Stable、PP 版本、Agent 版本和构建提交。面板、Agent 和完整发行分别用 `pnpm release:panel`、`pnpm release:agent` 和 `pnpm release:github` 做本地预览。清单随代码进 Git，用 `pnpm build --locked` 和 `pnpm run deploy --locked --dry-run` 验证。上线后核对 `deployment_commit` 与生产分支提交、`deployment_sha256` 与所用清单的 SHA-256。固定面板部署时，对照原面板和新 Agent 的两个提交号，确认前端、API 和下载包各自对应正确标签。发布后比较站点 `/release.json`、API 的 `release`、Worker 的 `BUNDLED_AGENT_VERSION` 与 Agent 清单，见独立版本验证。

Agent 版本有变化时，按[日志查询和逐台升级](agent-and-clients.md#日志查询和逐台升级)记录每台的自动更新状态、试运行与确认时间、配置修订和真实代理请求。分开报告 Worker 流量切换和 Agent 灰度结果。暂停时保留原因，失败回退在隔离环境验证。可参考生产验收记录。

记录代码基线/工作区差异、依赖锁文件、构建命令、运行时与输出摘要。前端包括被入口引用的 chunk、字体、品牌与 skill 下载包；Agent 包括实际二进制、镜像和本地 replace/补丁。不要把无关 work/references 私有目录打包。

锁定构建的六个附件必须与清单逐字节一致，摘要不同就停止。源码构建的 Workers Builds 和本地压缩包摘要有差异时，先校验线上 Agent 包与线上清单、安装脚本中的对应架构摘要，再比对归档内的文件名、内容和二进制版本。分别记录归档与内容的比对结果。见订阅规则发布复核。

skill 使用 `node tools/export-skill.mjs` 的显式清单。公开包只含 API 操作指南及指定文档/例子，仓库运维 playbook 和部署历史不随公开下载导出；修改后核对包目录及新入口能否独立读取。

## 线上不可变身份

查询实际 deployment/version ID 与触发器/绑定；正常 TLS 下载引用的静态资源，按字节比对摘要，不仅比文件名或页面 200。Worker 通过供应商脚本 API 核对实际 entry 与本地 dry-run，并记录组件来源。

multipart 返回值须检查实际类型：JS 字符串可以按正确编码比较文本；WASM 若不是可读取的二进制 File，不能把文本解码/重编码当作二进制一致。明确标记远端 WASM 未验证，不能因本地安装文件一致而补齐远端结论。来源记录位于 [release-artifact-provenance.json](../third-party-sources/release-artifact-provenance.json)。

## 许可与分发范围

```sh
pnpm licenses:check
```

先读 [依赖告知](../dependency-notices.md)。缺失原文、原生依赖包告知或项目许可未定均保留缺口；不能删除实际依赖、编造许可、换成上游当前文案来制造通过。`licenses:export` 会更新告知产物，只有确需重新生成时才执行并审查差异。

检查原生包时同时查看 `missing_notice_files` 与 `upstream.native_audit`。包级告知齐全时，仍需检查目标依赖里哪些仅有发布声明和配套标准全文。对照两版 sharp 核对记录。

区分 Worker/web/Agent 运行产物与开发依赖；某依赖未出现在运行包中，不等于全源码分发的告知已齐全。对每个实际交付范围给出独立结论。

## 当前首版验收边界

以[后端发布计划](../backend-release-plan.md)为准：D1/Supabase RPC、原生来源抓取、Agent自检上报及原生DNS/ACME。外置执行器、中央主动探测、Workers其他PG传输和未承诺客户端组合不再列为发布门槛。测试替身不成为产品配置。复用有效证据，变更只补受影响范围，最终候选集中验收；不等待自然证书到期，不把无关开发依赖研究扩大为所有产物的前置。已承诺功能和实际分发产物的缺口仍须如实解决。

## 用户流程与交付报告

按 [测试](testing.md) 验证权限正负例、实际页面、原生传输及真实任务清理；全协议、公共 DNS/ACME、月度统计、Free 持续预算等不能从局部成功推导。Surge 输出通过和原生客户端通过分开记录。

报告写明实际版本、变更目的、验证证据、跳过/失败项、许可/环境阻塞、回退位置及临时资源清理。进度只按原计划完成的条款更新；新增 playbook 或多跑测试不会自动增加完成百分比。将可复用结论提炼回本目录，保留原失败与证据时间。
