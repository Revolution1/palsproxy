# 发布验收 Playbook

完成判定先过[目标与约束](../project-constraints.md)门槛：默认部署不能要求外置中央服务，声明的套餐预算须有对应证据。把完整用户流程、架构、成本、生命周期与实际上线状态分别核对；不能用打包成功或临时链路通过替代缺失项。

用于确认交付的是实际验证过的产物，并区分“代码可构建”“线上已运行”“可以完整分发”。部署步骤见 [部署](deployment.md)，原范围和剩余项以 当前状态、[对齐计划](../design-implementation-alignment-plan.md) 为准。

## 按阶段记录结果

- PR 阶段记录目标分支、提交、`verify` 和实际覆盖的业务流程。
- [发布版本](../versioning.md#准备一次发布)时核对标签指向的提交、GitHub Release 的草稿和预发布状态、附件与摘要。此时只报告版本已发布。
- [推进生产分支](deployment.md#上游生产分支)前记录原流量版本、数据库迁移和回退条件。上线后逐项比对目标提交、构建提交、实际承载流量的 Worker 与站点版本。发现不一致先查构建和流量，不临时从开发目录上传。
- 线上记录和实例标识保留在本地忽略目录。公开 PR 与发布说明只写通用结论。

## 个人站点验收

[版本与发布](../versioning.md#面板候选与晋级)列出每次操作的命令。个人站点承接真实流量，使用真实数据库。试用会影响所有访问该站点的成员。常规 PR 和候选演练均无需云端账号、数据库连接串或站点登录凭据。

### 一次性准备

- 上游个人站点由所有者进入「站点设置 → 版本信息 → 版本与更新」。发布通道默认仅正式版，可选「正式版和预览版」。自动升级跟随已授权的 `production` 推送，手动确认可直接允许检测到的面板版本，也可撤销许可。未授权的版本会跳过。首页「管理后台」旁的「有新版本」可直达更新页。上游只从 GitHub 最近 30 条发布里选取所选通道的更高面板版本，忽略草稿、Agent 和非 RC 预发布。检测到新版本不表示已通过生产检查。保存偏好不触发构建。配置[上游站点立即升级](deployment.md#上游站点立即升级)后，已就绪的版本可在页面直接触发构建。否则若已跳过，请核对当前生产提交后在 Cloudflare 重试相同构建。退回正式通道不会降级，允许从同系列较早 RC 跟随已锁定的正式版。
- 首次接入还没有此页面时，可在 [Workers Builds 构建变量](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) 设置 `PP_TRIAL_ENABLED=true` 引导预览通道。保留生产分支与 `INSTANCE_BRANCH` 为 `production`。接入后构建继承首次通道标记，站内保存的策略优先，后续无需维护旧开关。切勿删除标记或清空站点的 Durable Object。自托管清单、独立升级 Worker 和 Agent 更新均有各自的验收与授权。
- 构建只读检查目标版本是否获准，切流前再次检查。读失败停止，策略跳过时保留现有流量。自动跟随不代替数据库准备、候选演练、主线检查、生产分支授权或试用确认。
- 在上游仓库 Settings → Secrets and variables → Actions 添加仓库 Secret `PP_TRIAL_ORIGIN`，填个人站点的规范 HTTPS 地址，例如 `https://panel.example.invalid`。不带结尾斜杠、路径、查询参数或凭据。确认任务需要能从 GitHub 访问该地址。无需额外 Worker 或 Supabase 项目。

### 验证站内设置驱动的自动升级

首次接入只能验证构建变量。要验证已保存的策略，选择同一目标正式版的下一候选，保留原稳定清单和 Agent。

1. 所有者读取 `GET /api/v1/admin/site-upgrade`，核对 `status=upstream`、当前版本和 `upstream.policy`。自动试用要求 `channel=preview`、`mode=automatic`，并且设置已经保存（`revision` 非空）。记录设置修订，核对原 Worker 已有 `PP_UPSTREAM_CHANNEL` 绑定。保留设置和构建变量原值。
2. 按下节发布和演练候选。确认候选提交可以使 `production` 实际前进。同一提交再打标签或重复推送不会触发分支构建。获授权后按[试用部署](deployment.md#个人站点试用)快进，观察该提交自动产生的 Workers Builds 检查。如果需要人工重试，单独记录原因与结果。
3. 对照[构建判断](../../tools/site-trial.mjs)和[部署入口](../../tools/deploy.mjs)，核对目标版本与原版本不同。可在构建期间只观察目标版本的 `GET /api/internal/release-allowed` 状态码和时间，避免主动探测混入记录。构建分别在部署检查和切流前读取决定。日志可能缺样，HTTP 200 也可能表示跳过。
4. 切换后复核实际流量、版本与提交、原稳定清单摘要、Agent 和设置修订。再次检查原订阅链接及新心跳。若策略跳过，核对原流量版本未变。不要用同版本配置重建或单独调用判断接口代替升级验收。

### 先演练，再试用

[候选工作流](../../.github/workflows/candidate.yml)从指定的预发布标签构建，核对主线检查、GitHub 预发布、版本、OpenAPI 和 Worker 打包结果。[演练用例](../../apps/worker/test/integration/candidate-rehearsal.ts)用临时 TLS PostgreSQL 分别从空库、清单中的稳定版和 v0.1.12 迁移，验证重复执行、登录、权限拒绝、规则更新与回退、预览和原订阅链接。数据全部合成，RPC 以服务角色执行，Data API 传输由本地适配器模拟。

按[试用部署](deployment.md#个人站点试用)切换后，维护者核实 Workers Builds 和实际流量，在浏览器登录，检查日常来源、预览、原链接在客户端的更新及 Agent 新心跳。只做已授权的业务操作。需要造数、破坏性故障演练或恢复备份的场景留在临时库。发现问题不确认，先按[回退流程](deployment.md#回退与结束)恢复兼容版本，修复后使用下一个候选。

所有者用完整候选标签新建确认运行。[只读检查](../../tools/confirm-trial.mjs)核对生产分支、站点版本与提交、稳定清单摘要、API、Agent 和初始化状态。它无法代替人工检查登录、流量、心跳或客户端。两次运行必须依次成功，各自从任务结束起有效 7 天。最新一次对应运行失败、跳过、排队中、过期或候选变更都会阻止晋级。过期的演练需重新执行，确认必须新建，不能重跑旧确认。

本流程不开放浏览器新装、站点托管升级或自动补丁。它们保留各自的云端验收要求。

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
