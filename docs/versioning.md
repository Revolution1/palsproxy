# PalsProxy 版本与发布

后续改进及验收范围见[候选发布与站点升级计划](release-and-upgrade.md)。正式发布、上游生产部署、自托管推荐和独立升级准入分别执行。下文标注待验收的流程只供隔离演练。

## 我运行的是哪一版

侧栏底部显示 PalsProxy 版本与渠道。管理后台的「站点设置 → 版本信息」提供构建提交、版本上传时间、随附 Agent 和双语更新记录。上传时间来自当前 Worker 版本，可能早于流量切换。没有该绑定时显示构建时间。含本地改动的构建会标注，提交号只表示基线。

「自建服务器 → 选择服务器 → Agent 日志」分别显示最后心跳上报的运行版本、本站清单的目标版本和最近更新结果。心跳超时先核对时间。出现回退后，目标版本可能暂时高于运行版本。目标版本更低时不会自动降级。

| 需要核对的内容 | 权威来源 |
| --- | --- |
| PP 产品版本 | 根目录 `package.json` 的 `version`，对应 `/api/v1/capabilities` 的 `release` 和 OpenAPI 的 `info.version` |
| 当前面板构建 | 站点 `/release.json` 的 `commit`、`channel`、`dirty`、`built_at`、`version` 和 `agent_version` |
| Git 部署清单 | 锁定构建的 `/release.json` 中，`deployment_commit` 是本站构建提交（官方预编译包使用上游部署提交），`deployment_sha256` 是实际使用的清单摘要。面板和 Agent 代码分别看 `commit`、`agent_commit` |
| Agent 程序版本 | `apps/agent/release.json` 的 `version`。打包后按站点 `/downloads/agent/release.json` 的 `version`、`channel`、`commit` 和分架构 `sha256` 核对 |
| 站点升级 | 所有者查看[版本与更新](self-hosting.md#查看升级状态)和最近回执。推荐、自动补丁许可及任务成功各自独立 |
| 节点自动升级阶段 | 本机所有者查询 `getAgentRollout`，区分等待、已放行、试运行和暂停原因 |
| 实际运行的 Agent | `getMachine` 的 `heartbeat.agent_version`、`heartbeat.auto_update`、`heartbeat.last_update` 和 `last_received_at` |
| API 兼容性 | API 路径 `v1`、能力清单的 `schema_version` 与实际 `operations`。数据库迁移编号继续独立递增 |

## 查看逐台升级进度

在「自建服务器 → 选择服务器 → Agent 日志」核对最新心跳和目标版本。服务器所有者也可以调用 `getAgentRollout`（`GET /api/v1/machines/{id}/rollout`）。响应只描述本机，无法据此判断全站是否已升级完成。

| `state` | 如何判断和处理 |
| --- | --- |
| `waiting` | 尚未获准。每次只放行一台，下一台还需等自己的合格心跳。检查心跳时间、配置是否已应用以及入口状态。 |
| `offered` | 面板已放行。Agent 仍需下载、校验和预检，原版继续服务。 |
| `trial` | 新版正在试运行。先验证代理入口，等同一启动实例报告安装成功。 |
| `current` | 本机已上报目标版本且未显示试运行。验收本轮升级时，再核对对应版本的 `heartbeat.last_update.code=update_installed` 和真实代理请求。首次安装可能没有升级事件。 |
| `paused` | 本版本暂停后续升级。按 `reason` 检查准备失败（`staging`）、运行检查失败（`health`）、自动回退（`rollback`）或获准后 10 分钟未确认（`timeout`）。准备失败时按下方步骤判断能否重试，其他情况修复后发布更高的 Agent 版本。 |
| `disabled` | 核对[站点开关](self-hosting.md#发布开关)、随附版本和本机自动更新状态。运行版本高于目标时不会降级。 |
| `unavailable` | 暂时无法读取升级状态。检查 `BACKGROUND_RUNNER` 绑定和控制面服务，普通心跳可继续。 |

试运行开始、本机确认安装和面板收到确认是三个时刻。面板从第一次收到试运行心跳起至少观察 70 秒，计时与本地观察可能重叠。下一台要等面板接受上一台的确认。

### 恢复准备失败的版本

站点所有者或管理员在「站点设置 → 版本信息」核对暂停原因。检查配对站点的清单、对应架构下载包与摘要，或按具体提示处理存储、配置等问题。只有准备失败且记录了原服务器和暂停时间时，才能点「恢复逐台升级」。原服务器下次有效心跳会优先重试，其他服务器继续等待。旧记录缺少这些信息时需发布更高版本。重复部署相同版本不会清除暂停。

## 选择渠道

- 开发分支与没有本站清单的 Workers Builds `main` 默认从源码构建 Preview。可以单独检出稳定组件标签构建。仅构建页面用 `pnpm build:web`，此时 `agent_version` 为 `null`，部署会关闭升级提示。
- `production` 分支的 `pnpm run build` 和 `pnpm run deploy` 自动读取 Git 中的 `pp.lock.json`。使用分离 HEAD 或在开发分支预检清单时，两个命令都加 `--locked`。清单缺失或组件校验失败时停止，不切换到源码或 Latest。
- 上游个人站点可显式开启[候选试用](playbooks/deployment.md#个人站点试用)，仅在试用期间从已演练的候选提交构建面板，继续使用清单内的稳定 Agent。
- 自托管源码部署默认按[推荐记录](../pp.recommended.json)在本地 Git 副本或自有仓库[按需同步](self-hosting.md#跟随稳定部署)一份 `pp.site.lock.json`。该文件存在时优先于上游清单，在本站任意构建分支上生效。构建机需访问 GitHub，节点仍只向配对站点请求安装包和升级许可。
- [单文件安装器](self-hosting.md#无仓库安装器)使用同一推荐记录，直接核对正式附件和锁文件摘要。没有本站 Git 清单，不跟随上游预览版。
- `pnpm run deploy` 将本次校验通过的 `agent_version` 写入 `BUNDLED_AGENT_VERSION`。本站只向逐台获准的机器发送 `PalsProxy-Agent-Version`。自定义部署应保留机器请求和响应中的 `PalsProxy-*` 头及通知接口的 WebSocket Upgrade。见[开关和升级顺序](self-hosting.md#发布开关)。

## 准备一次发布

上游按[授权范围](../AGENTS.md#上游分支与发布)区分合入主线、发布组件和推进生产分支。先通过 PR 合入 `main`，核对选定提交的 `verify`。**面板和完整 PP 先走[候选验收](#面板候选与晋级)，通过后才打正式标签。** 独立 Agent 沿用下方流程。标签需另行授权创建和推送，脚本不创建标签。已发布的标签和版本不得复用或移动。

| 交付物 | 标签 | 本地构建与发布预览 | GitHub 附件 |
| --- | --- | --- | --- |
| 独立面板 | `vX.Y.Z` | `pnpm build:web` → `pnpm release:panel` | 面板使用标签源码 |
| 独立 Agent | `agent-vX.Y.Z` | `pnpm build:agent` → `pnpm release:agent` | 六个 Agent 附件 |
| 完整 PP 发行 | `vX.Y.Z` | `pnpm build` → `pnpm release:github` | 六个随附 Agent 附件 |

面板与完整 PP 共用 `v` 标签空间，每个版本选一种发行方式。面板版本写在根 `package.json`，双语说明写在 `apps/web/src/i18n/release-notes.json` 首项。只改面板时保留 Agent 版本。组件使用三段版本号，候选后缀仅接受 `-preview.N` 和 `-rc.N`。候选版只进预发布。按[发布验收](playbooks/release-verification.md)核对依赖告知、兼容性、迁移及回退。

预览命令默认只校验并显示说明。取得对应授权后追加 `--publish` 才会创建 GitHub Release。核对远端标签、提交、Release 状态、附件和摘要。发布时保留原 Latest，生产验收后再单独更新。仅发版到此结束，站点继续运行原版本。

### 面板候选与晋级

下例假设根版本和更新记录首项为 `0.1.14`。始终使用同一干净提交和锁定依赖。保留历史标签和 `pp.lock.json` 锁定的提交，避免浅克隆遗漏升级基线。

1. **发布候选**。需要本地排查时可先运行 `pnpm release:rc v0.1.14-rc.1 --test`，需要 Docker 和 OpenSSL。获授权后将候选标签指向通过主线检查的提交并推送，运行 `pnpm release:rc v0.1.14-rc.1 --publish` 创建 GitHub 预发布。候选只派生根版本和双语更新记录首项，不改稳定清单。
2. **演练**。运行 `gh workflow run candidate.yml --ref v0.1.14-rc.1`，留空 `confirm`。Actions 在临时 PostgreSQL 里验证空库和升级。失败先修复，源码有变需合入主线并递增候选号。
3. **试用**。按[个人站点验收](playbooks/release-verification.md#个人站点验收)完成一次性配置。获授权后按[试用部署](playbooks/deployment.md#个人站点试用)将 `production` 快进到演练通过的同一提交。试用期间继续使用已发布的 Agent 和原有订阅。核实线上流量、登录、原链接和心跳。
4. **确认**。试用满意后由仓库所有者运行 `gh workflow run candidate.yml --ref v0.1.14-rc.1 -f confirm=v0.1.14-rc.1`。工作流只读检查站点。确认不会自动发版。每次重新演练后都要重新确认。
5. **正式发布**。在原提交执行 `pnpm build:web` 和 `pnpm release:panel --check-rc`。获授权后在同一提交创建并推送 `v0.1.14`，检出正式标签重新构建，执行 `pnpm release:panel --publish`。发布命令再次核对最新候选、主线检查、试用分支和两次验收。随后单独[更新部署清单](#更新部署清单)，快进并验收正式版，最后更新推荐版本和 Latest。

完整 PP 的候选命令加 `--bundle`，演练工作流加 `-f bundle=true`，正式版使用 `pnpm build` 和 `pnpm release:github`。Actions 检查随附包，个人站点始终保留原稳定 Agent。新 Agent 安装和逐台升级仍须独立验收。

### 更新推荐版本

推荐记录由上游 `main` 独立维护。生产切流前保留原推荐。按[线上验收](playbooks/deployment.md#线上验收)核对实际流量、版本和摘要、授权业务、原订阅下载及 Agent 心跳。只有完成上述检查，才能登记当前生产提交。私有验收证据留在本地。

**浏览器新装和自动补丁分别验收。** 目前均未开放。下面两个参数只在 `--accepted` 更新推荐的 PR 中使用，表示维护者已经核实对应的隔离云端证据。它们不会自动收集验收结果，不能代替候选晋级检查。撤回推荐时两项许可一起移除。

- `--browser-install-sha256 <64 位小写摘要>`。按目标面板和 Agent 构建，用 `shasum -a 256 apps/web/dist/install/palsproxy.sql` 核对产物。先在全新 Free 账号和独立 Supabase 项目验证[完整向导](self-hosting.md#浏览器新装与接管)，包括模板分支和首次 Worker 权限、SQL Editor 完整执行、真实 Data API、OAuth 回调、退出重登、测试订阅和恢复资料。再用已有站点确认不会覆盖数据库或密钥。
- `--automatic-patch-from <起点生产提交>`。该起点必须已通过同一目标的 `--site-upgrade-from` 验收。还需验证同主次版本补丁、Agent 不变、无需修改数据库或 RPC、旧链接有效、维护窗口到期和撤权能阻止切流，以及可回退到原版本。存在停写、凭据轮换或人工步骤时不得添加。

**站点确认升级单独验收。** 目前没有线上路径开放。仅在独立 Free 站点完成 Hook 身份、构建隔离、备份恢复、真实 Data API 权限、旧版兼容、原订阅、心跳、流量和中断复核后，才可在下面的 `--accepted` 命令追加 `--site-upgrade-from <起点生产提交>`。该参数记录维护者验收，需通过同一 PR 审核。只允许已有记录的直接起点或已通过跨版验证的起点。两端均需支持站点回执协议。撤回时移除对应的 `site_upgrade_from`。普通推荐或 `verified_from` 本身不会开放一键升级。详见[站点配置与恢复](self-hosting.md#站点所有者确认升级)。

1. 在最新主线的干净工作分支执行 `pnpm deployment:recommend --accepted <生产提交>`，传入完整 40 位 SHA。命令核对生产分支头、正式组件和六个附件摘要。登记意味着维护者已核实线上结果。脚本不能代替这项验收。
2. 标准起点取自生产清单的 `from`。只有从额外起点完成真实站点验收后，才可追加 `--verified-from <原生产提交>`，多个起点可重复传入。只允许同一 Agent、面板更早的明确组合。只跑过本地数据库测试时不登记。
3. 执行 `git fetch origin production` 和 `pnpm deployment:recommend --verify`，核对记录与生产历史。只提交推荐记录变更，经 PR 审核合入主线。若新的推荐或撤回会使现有独立升级授权失效，同一 PR 将 `pp.worker-update.json` 恢复为 `null`。用 `pnpm deployment:worker --verify` 复核独立升级记录。该操作不会部署 Worker。检查通过后可执行 `pnpm deployment:recommend --latest <生产提交>` 预览，取得授权后加 `--publish` 更新 GitHub Latest。若中途失败，核对目标再重试。用户端一直以推荐记录为准。
4. 发现问题时用 `pnpm deployment:recommend --withdraw <生产提交> --zh "中文原因与处理办法" --en "English reason and remedy"` 准备撤回 PR。撤回当前推荐会暂停默认安装和升级，不会改标签、删除 Release、改写本站清单或切换现网。不要删除历史记录。修复版本仍可明确允许从问题版本升级。

`deployment_commit` 指向上游生产历史中的清单提交，`deployment_sha256` 对应该提交原始 `pp.lock.json` 的字节。源码部署用本站提交标识构建，预编译包记录上游部署提交。面板和 Agent 分别核对其版本与提交。检查推荐不会执行升级。已授权的定时任务由站点独立检查，不依赖浏览器保持在线。旧版工具、手动绕过本站清单的操作不会自动获得这些检查。

## 官方预编译安装包

[打包工具](../tools/site-package.mjs)从上游 `main` 读取当前有效的推荐记录，校验生产历史中的原始清单、正式标签和两个 Release。只接受推荐中的稳定组合。上游试用期间仍可为上一个推荐组合制作安装包。推荐暂停、撤回或构建期间切换目标都会停止打包。

### 本地构建与验包

在有完整 Git 历史和锁定依赖的上游开发副本运行。使用项目指定的 Node、pnpm、Go、Bash 和 tar。加 `--test` 需要 Docker 与 OpenSSL，会额外启动一次性 TLS PostgreSQL，使用**解包后的**迁移程序连续执行两次并核对 RPC 权限。再用本地 workerd 加载解包后的模块和静态资源，验证两种架构的 Agent 下载、登录与订阅下载。常规构建只读取公开发布信息，在临时副本内构建，不发布 Worker 或写入实例数据库。

```sh
pnpm install --frozen-lockfile
pnpm deployment:package --test
```

默认在 `work/packages/` 写出 `palsproxy-v<面板版本>-agent-v<Agent版本>-<清单SHA256>.tar.gz` 、同名 `.sha256` 文件、同一前缀的 `-installer.mjs` 及独立升级用的 `palsproxy-<清单SHA256>-worker.gz`。单独开发安装器时运行 `pnpm build:installer`，输出到 `work/installer/installer.mjs`，内含依赖和许可告知。文件名绑定组件组合和原始清单，外部校验文件绑定本次归档字节。重建时构建时间可能变化。已经发布的文件不可覆盖。

| 包内路径 | 作用 |
| --- | --- |
| `manifest.json`、`pp.lock.json` | 格式版本、Wrangler 版本、稳定版身份、逐文件字节数与 SHA-256，以及上游原始清单 |
| `modules/`、`wrangler.template.jsonc` | 预编译 Worker、WASM、GeoIP 二进制和无实例凭据的配置模板。保留 DO、定时任务和静态资源绑定 |
| `assets/` | 网页、OpenAPI、许可告知、业务 Skill（不含部署 Skill）、两种架构的 Agent 及对应源码、抓取代理和安装脚本 |
| `apps/worker/tools/postgres-migrate.mjs`、`packages/database/postgres/migrations/` | 同一面板提交的 PostgreSQL 迁移工具、RPC 安装逻辑与历史 SQL。保留原相对路径 |
| `updater/` | 可选的独立升级 Worker 与不含密钥的配置模板 |
| `README.md`、`verify.mjs` | 预检说明与可独立运行的包内完整性检查 |

预编译包使用 Wrangler 的 `--minify`，解包后用 `--no-bundle` 核对各模块字节。tar 对同摘要、同权限的文件使用硬链接，打包演练检查实际解包结果，离线验包仍按每个路径核对摘要。抓取代理构建使用 `-buildvcs=false`，避免只改面板提交号就改变两个大文件。来源仍由面板提交、清单和归档证明记录。Go 工具链、依赖或源码变化仍可能改变文件。各阶段数据见[体积基线](release-and-upgrade.md#体积优化的基线)。

此包的 `assets/release.json` 中 `deployment_commit` 指向已验收的上游部署提交。构建工具所在的提交由工作流来源证明记录。预编译包不写入站点域名、云账号或密钥。解包后的校验和部署预检无需 Git、业务源码、Go 或业务依赖安装。仍需 Node 24 和清单指定的 Wrangler。请勿直接用占位模板上线。

### 发布和下载验证

在推荐记录合入并核对主线 `verify` 后运行 [Prebuilt site](../.github/workflows/site-package.yml)。仅选择上游 `main`。留空 `publish` 会运行数据库演练并保留 7 天测试产物，不写 Release。首次正式发布前先用此模式复核文件、许可证、路径隐私及权限。

单文件安装器内嵌[本机授权向导](self-hosting.md#本机网页授权)、品牌图和许可。构建时不传入 OAuth 应用配置。发布前按[验证手册](playbooks/testing.md#双数据库定向验证)检查安装器。网页新装只接受正式推荐中已审核的 SQL 摘要，不能用本次构建自行生成摘要来启用。附件签署与网页云端验收分别记录。

[云端升级任务](self-hosting.md#云端备份与迁移)只接受 `site_upgrade_from` 中的兼容面板起点。登记前还要在授权的隔离环境确认私有 R2、恢复、RPC、部分提交和切流，记录真实资源消耗。预编译工作流只模拟云端操作，不生成准入记录。不得将需要数据库或 RPC 变化的路径加入自动补丁。

只有在获准发布附件后，仓库所有者才能在新运行中将 `publish` 填为当前推荐的完整 **部署提交**。工作流在只读任务构建和验包，用临时 TLS PostgreSQL、Wrangler dry-run 与模拟云接口[演练安装器](../apps/worker/test/integration/site-installer.mjs)，再由独立任务确认主线及推荐未变，为归档、安装器和独立升级包生成 [GitHub 构建来源证明](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations)，上传至对应的正式面板 Release，复核附件摘要。若 Release 已锁定、同名附件已存在或部分上传失败，停止核对，禁止覆盖。不会新建标签、移动 Latest、改变推荐记录或部署站点。

部署 Skill 的 [get-installer.mjs](../skills/palsproxy-deploy/scripts/get-installer.mjs) 在仓库外运行，核对同一工作流对单文件安装器的来源证明。发布后分别验证该脚本和[手动获取步骤](self-hosting.md#取得可信安装器)。下载器不执行安装器，也不会发布站点。正式附件可用不代表通过新账号安装、网页授权或自动补丁验收。

手动验包的下载者先核实推荐仍然有效，文件名中的面板、Agent 和完整清单摘要均与该记录一致。从对应面板 Release 下载包和校验文件，在只含这一组文件的目录中执行以下命令。来源证明验证失败时不得运行归档内程序。测试包没有正式来源证明。

```bash
set -euo pipefail
files=(palsproxy-*.tar.gz)
test "${#files[@]}" = 1
archive=${files[0]}
gh attestation verify "$archive" --repo Revolution1/palsproxy \
  --signer-workflow Revolution1/palsproxy/.github/workflows/site-package.yml \
  --source-ref refs/heads/main --deny-self-hosted-runners
shasum -a 256 "$archive" | cmp - "$archive.sha256"
mkdir site
tar -xzf "$archive" -C site
cd site
node verify.mjs
node apps/worker/tools/postgres-migrate.mjs --supabase-identity-function palsproxy_identity_v1
wrangler deploy --config wrangler.template.jsonc --no-bundle --dry-run
```

核对输出清单摘要与推荐记录。上面的 SQL 命令只列出全部迁移，无法判断现网待执行差异。[单文件安装器](self-hosting.md#无仓库安装器)会独立校验下载的归档。正式签署、云端上传与线上升级仍待验收。正式建站继续使用[自托管指南](self-hosting.md)。

### 核准独立 Worker 升级

**默认关闭。** 预编译包中 `updater/` 包含独立 Worker 和无凭据的配置模板。工作流还会生成 `palsproxy-<清单SHA256>-worker.gz`，在本地 workerd 演练，并在获准发布附件时为它单独生成来源证明。该文件是 gzip 压缩的 multipart 数据，包含 Worker 模块、完整静态路径表、资源行为和小文件。资源 ID 与 Wrangler 一致，单个超过 2 MiB 的静态文件须已在该站点存在。保留原有 Agent、两种架构的下载路径和许可。若[静态资源上传会话](https://developers.cloudflare.com/workers/static-assets/direct-upload/)要求补传缺失的大文件，终止本次升级，改用完整安装器。

1. 按正常流程正式发布、验收并推荐目标组合。先确认起点和目标都是已支持独立升级的正式面板，Agent 相同。仅在实际演练通过后记录 `site_upgrade_from`。该字段本身不会开放独立升级。
2. 逐项复核代码及数据语义，确认不改数据库、公开 RPC、基础设施、绑定、定时任务、权限或节点协议，新旧代码都能处理运行期间的数据。机械检查只覆盖列出的目录和文件。使用隔离测试站验证真实授权撤销、版本切换、回执丢失、健康失败回退、链接及 Free 限额。未完成前保持 [pp.worker-update.json](../pp.worker-update.json) 为 `null`。
3. 验收通过后在完整仓库运行 `pnpm deployment:worker --from <起点的40位部署提交>`。工具核对稳定 Release、附件摘要和 GitHub 来源证明，将一组起点、目标清单摘要和更新包 SHA-256 写入该文件。单独审查合入，CI 用 `pnpm deployment:worker --verify` 复核。此记录不会触发部署，所有者确认时再次锁定更新包摘要。
4. 暂停时将该文件恢复为 `null`。切换推荐或撤回相关组合时在同一 PR 清空旧记录。已有安装器仍使用原推荐格式。主站与升级器均需看到有效推荐及对应准入记录，切流前再次检查。已提交的切流不会被远程撤回自动逆转。

定时升级还要求同一来源通过 `--automatic-patch-from` 验收。用单文件安装器的 `--with-updater` 分别演练新装和原站接入，核对双向服务绑定、令牌隔离和原密钥保留。验证默认关闭、窗口内触发、撤销授权或撤回补丁资格后禁止切流、失败不重复执行。仅有手动升级或 Git 构建演练不能替代该路径的云端验收。

开发时用 `pnpm build:updater` 输出到 `work/updater/`。用户接入与故障处理见[独立升级 Worker](self-hosting.md#独立升级-worker)。升级器本身和绑定的升级始终由站点所有者单独管理，不允许自我替换。

## 独立发布 Agent

1. Agent 实现、依赖或嵌入资源变化时，提高 `apps/agent/release.json` 的版本，用 `node tools/agent-version.mjs --digest` 更新 `source_sha256`。在 `apps/agent/release-notes.json` 中英双语说明兼容面板、升级影响和必要操作。一个版本对应一套程序，已经随 PP 发布的程序首次拆分时比对两个架构的可执行文件。
2. 按[准备一次发布](#准备一次发布)生成独立标签和 Release。检查 `apps/agent/bin/standalone/<版本>/` 的安装脚本、版本清单、校验清单、源码归档、Linux amd64 和 arm64 包。只发 Agent 无需修改面板版本。

## 更新部署清单

**已有正式组件时，直接通过 PR 更新根目录的 `pp.lock.json`。** 合入主线后保留原站点版本，快进生产分支才会触发部署。用 `git log -p origin/production -- pp.lock.json` 查询清单变更。无需另建版本号、标签或 GitHub Release。

每次选择一个组件，另一组件沿用当前清单。以下两条命令分别演示更新 Agent 和面板，按需要选择一条并替换版本。首次从旧整包初始化且仓库尚无清单时，给 Agent 命令加 `--from v0.1.1`。

```sh
pnpm deployment:prepare --agent agent-v0.1.3
```

```sh
pnpm deployment:prepare --panel v0.1.2
```

生成器记录升级前的 `from`、目标组件的版本及完整提交，以及独立 Agent 六个附件的 SHA-256。检查差异、兼容性和升级顺序。推送 PR 前在工作分支预检。

```sh
pnpm build --locked
pnpm run deploy --locked --dry-run
```

CI 按[变更范围](development.md#ci-检查范围)选择检查。单独修改清单时核对上一版组件并验证目标组合。锁定构建会核对上游两个组件的正式 Release、远端标签和附件摘要。浅克隆按需获取对应标签，在 `work/agent-panel-<面板提交>/` 中使用目标面板自己的依赖、Worker、API 和配置模板构建，注入本次提交与清单摘要。下载并验证已发布的 Agent 安装包、源码和校验文件时可并行构建面板。两者都成功后才组装并校验产物，无需在站点编译 Go。

合入 `main` 后可立即启动[生产预检](playbooks/deployment.md#上游生产分支)。预检会等待该主线提交的 `verify` 通过。获得上线授权并完成升级准备后才可快进 `production`。实际部署要求工作区干净、清单匹配构建提交，两个组件仍为正式版。站点现状仅用于核对升级条件，不参与版本选择。

### 固定面板滚动升级

1. 先确认新 Agent 能解析旧面板配置、转发、补报用量及回退。核实站点为稳定版，`/release.json`、`/api/v1/capabilities`、`/downloads/agent/release.json` 与起始组合一致。重复部署允许三者已对应目标组合。
2. 使用仅更新 Agent 的清单。现有站点须开启自动升级，保留登录和其他设置。原面板的数据库与 RPC 保持不变。独立站点按原来的[源码或 Git 部署流程](self-hosting.md#跟随稳定部署)发布，已开放的单文件安装器使用 `upgrade`，不要使用只支持面板变更的独立升级 Worker。上游站点经单独授权后走[生产分支流程](playbooks/deployment.md#上游生产分支)。两种场景都会部署一版带新下载资源和目标版本的面板 Worker。
3. 核对面板提交未变，下载清单的提交对应 `agent_commit`。按[逐台升级进度](#查看逐台升级进度)确认每一台的安装结果、代理连通性、重连和用量。失败时先保留暂停状态。部署脚本只能核对站点分发的版本，不能证明各机器已装好。
4. 涉及协议变更时，等相关机器均已确认，再用下一次清单变更更新面板。按清单的面板提交准备备份、迁移和 RPC。涉及逐订阅凭证时执行[专用迁移](playbooks/subscription-access-migration.md)。发布脚本不会改库。新清单可以引用较早发布的组件提交，生产分支始终向前快进。

从双进程版首次发布单进程 Agent 时，原启动器会拒绝缺少 `supervise --check` 的包，保留当前服务并在冷却后重试。发布前安排[一次性迁移](playbooks/agent-and-clients.md#切换到单进程-agent)。面板更新成功不能代替逐台迁移和入口验证。

## 回退

单进程 Agent 在试运行确认前保留原启动链接。新版启动或确认失败时，systemd 会从原版重启。失败版本与更低版本不会再次自动安装。发布修复版时使用比失败版本更高的 Agent 版本，必要时可将原来可用的代码重新打包为修复版。具体时限和中断范围见[自动更新与回退](self-hosting.md#agent-自动更新与回退)。

面板回退前确认旧 Worker 能读取当前数据库、接受已升级 Agent 的心跳和配置协议。回退 Worker 不会恢复数据库、改写已有的 systemd 服务或退回全部节点程序。
