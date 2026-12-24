# PalsProxy 版本与发布

后续改进及验收范围见[候选发布与站点升级计划](release-and-upgrade.md)。本文描述当前可用的流程。

## 我运行的是哪一版

侧栏底部显示 PalsProxy 版本与渠道。管理后台的「站点设置 → 版本信息」提供构建提交、版本上传时间、随附 Agent 和双语更新记录。上传时间来自当前 Worker 版本，可能早于流量切换。没有该绑定时显示构建时间。含本地改动的构建会标注，提交号只表示基线。

「自建服务器 → 选择服务器 → Agent 日志」分别显示最后心跳上报的运行版本、本站清单的目标版本和最近更新结果。心跳超时先核对时间。出现回退后，目标版本可能暂时高于运行版本。目标版本更低时不会自动降级。

| 需要核对的内容 | 权威来源 |
| --- | --- |
| PP 产品版本 | 根目录 `package.json` 的 `version`，对应 `/api/v1/capabilities` 的 `release` 和 OpenAPI 的 `info.version` |
| 当前面板构建 | 站点 `/release.json` 的 `commit`、`channel`、`dirty`、`built_at`、`version` 和 `agent_version` |
| Git 部署清单 | 锁定构建的 `/release.json` 中，`deployment_commit` 是本站构建提交，`deployment_sha256` 是实际使用的清单摘要。面板和 Agent 代码分别看 `commit`、`agent_commit` |
| Agent 程序版本 | `apps/agent/release.json` 的 `version`。打包后按站点 `/downloads/agent/release.json` 的 `version`、`channel`、`commit` 和分架构 `sha256` 核对 |
| 自动升级阶段 | 本机所有者查询 `getAgentRollout`，区分等待、已放行、试运行和暂停原因 |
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
- 自托管用户默认按[推荐记录](../pp.recommended.json)在自己的仓库[按需同步](self-hosting.md#跟随稳定部署)一份 `pp.site.lock.json`。该文件存在时优先于上游清单，在本站任意构建分支上生效。构建机需访问 GitHub，节点仍只向配对站点请求安装包和升级许可。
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

1. **本地试跑**。运行 `pnpm release:rc v0.1.14-rc.1 --test`。临时副本只改根版本和更新记录首项，构建后自动清理。不加选项只预览和打包。测试需要 Docker 和 OpenSSL，覆盖空库、清单指定的稳定版和 v0.1.12 的数据库升级。不会生成云端验收记录。
2. **发布候选**。获授权后将 `v0.1.14-rc.1` 标签指向通过主线检查的提交并推送。运行 `pnpm release:rc v0.1.14-rc.1 --publish`。只创建 GitHub 预发布。已有正式标签的版本不能再发候选。
3. **隔离验收**。按[验收手册](playbooks/release-verification.md#隔离候选验收)准备环境。获授权后运行 `gh workflow run candidate.yml --ref v0.1.14-rc.1`。同一提交发生网络故障可重跑。代码有修改需再次合入主线并用下个序号。
4. **晋级前核对**。在原提交执行 `pnpm build:web` 和 `pnpm release:panel --check-rc`。只读检查数值序号最大的远端候选、预发布状态、提交、主线检查和最近一次对应的云端任务及验收步骤。记录自验收完成起有效 7 天，超时重新跑验收。缺失、排队、失败、跳过或出现新候选都会阻止晋级。
5. **正式发布**。获授权后在同一提交创建并推送 `v0.1.14`，检出正式标签重新构建，执行 `pnpm release:panel --publish`。发布命令再次检查验收结果。清单更新与生产切流另行进行。

完整 PP 的候选命令加 `--bundle`，工作流加 `-f bundle=true`，正式版使用 `pnpm build` 和 `pnpm release:github`。验收覆盖面板业务和随附包的构建检查，节点安装与逐台升级仍须独立验收。

### 更新推荐版本

推荐记录由上游 `main` 独立维护。生产切流前保留原推荐。按[线上验收](playbooks/deployment.md#线上验收)核对实际流量、版本和摘要、授权业务、原订阅下载及 Agent 心跳。只有完成上述检查，才能登记当前生产提交。私有验收证据留在本地。

**浏览器新装和自动补丁分别验收。** 目前均未开放。下面两个参数只在 `--accepted` 更新推荐的 PR 中使用，表示维护者已经核实对应的隔离云端证据。它们不会自动收集验收结果，不能代替候选晋级检查。撤回推荐时两项许可一起移除。

- `--browser-install-sha256 <64 位小写摘要>`。按目标面板和 Agent 构建，用 `shasum -a 256 apps/web/dist/install/palsproxy.sql` 核对产物。先在全新 Free 账号和独立 Supabase 项目验证[完整向导](self-hosting.md#浏览器新装与接管)，包括模板分支和首次 Worker 权限、SQL Editor 完整执行、真实 Data API、OAuth 回调、退出重登、测试订阅和恢复资料。再用已有站点确认不会覆盖数据库或密钥。
- `--automatic-patch-from <起点生产提交>`。该起点必须已通过同一目标的 `--site-upgrade-from` 验收。还需验证同主次版本补丁、Agent 不变、无需修改数据库或 RPC、旧链接有效、维护窗口到期和撤权能阻止切流，以及可回退到原版本。存在停写、凭据轮换或人工步骤时不得添加。

**站点确认升级单独验收。** 目前没有线上路径开放。仅在独立 Free 站点完成 Hook 身份、构建隔离、备份恢复、真实 Data API 权限、旧版兼容、原订阅、心跳、流量和中断复核后，才可在下面的 `--accepted` 命令追加 `--site-upgrade-from <起点生产提交>`。该参数记录维护者验收，需通过同一 PR 审核。只允许已有记录的直接起点或已通过跨版验证的起点。两端均需支持站点回执协议。撤回时移除对应的 `site_upgrade_from`。普通推荐或 `verified_from` 本身不会开放一键升级。详见[站点配置与恢复](self-hosting.md#站点所有者确认升级)。

1. 在最新主线的干净工作分支执行 `pnpm deployment:recommend --accepted <生产提交>`，传入完整 40 位 SHA。命令核对生产分支头、正式组件和六个附件摘要。登记意味着维护者已核实线上结果。脚本不能代替这项验收。
2. 标准起点取自生产清单的 `from`。只有从额外起点完成真实站点验收后，才可追加 `--verified-from <原生产提交>`，多个起点可重复传入。只允许同一 Agent、面板更早的明确组合。只跑过本地数据库测试时不登记。
3. 执行 `git fetch origin production` 和 `pnpm deployment:recommend --verify`，核对记录与生产历史。只提交 `pp.recommended.json`，经 PR 审核合入主线。该操作不会部署 Worker。检查通过后可执行 `pnpm deployment:recommend --latest <生产提交>` 预览，取得授权后加 `--publish` 更新 GitHub Latest。若中途失败，核对目标再重试。用户端一直以推荐记录为准。
4. 发现问题时用 `pnpm deployment:recommend --withdraw <生产提交> --zh "中文原因与处理办法" --en "English reason and remedy"` 准备撤回 PR。撤回当前推荐会暂停默认安装和升级，不会改标签、删除 Release、改写本站清单或切换现网。不要删除历史记录。修复版本仍可明确允许从问题版本升级。

`deployment_commit` 指向上游生产历史中的清单提交，`deployment_sha256` 对应该提交原始 `pp.lock.json` 的字节。实际部署用本站提交标识构建，面板和 Agent 分别核对其版本与提交。UI 仅在用户发起检查时显示建议，部署前从 Git 再次核对。旧版工具、手动绕过本站清单的操作不会自动获得这些检查。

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
2. 使用仅更新 Agent 的清单。现有站点须开启自动升级，保留登录和其他设置。原面板的数据库与 RPC 保持不变。经单独授权后走[生产分支流程](playbooks/deployment.md#上游生产分支)。仍会部署一版带新下载资源和目标版本的 Worker。
3. 核对面板提交未变，下载清单的提交对应 `agent_commit`。按[逐台升级进度](#查看逐台升级进度)确认每一台的安装结果、代理连通性、重连和用量。失败时先保留暂停状态。部署脚本只能核对站点分发的版本，不能证明各机器已装好。
4. 涉及协议变更时，等相关机器均已确认，再用下一次清单变更更新面板。按清单的面板提交准备备份、迁移和 RPC。涉及逐订阅凭证时执行[专用迁移](playbooks/subscription-access-migration.md)。发布脚本不会改库。新清单可以引用较早发布的组件提交，生产分支始终向前快进。

从双进程版首次发布单进程 Agent 时，原启动器会拒绝缺少 `supervise --check` 的包，保留当前服务并在冷却后重试。发布前安排[一次性迁移](playbooks/agent-and-clients.md#切换到单进程-agent)。面板更新成功不能代替逐台迁移和入口验证。

## 回退

单进程 Agent 在试运行确认前保留原启动链接。新版启动或确认失败时，systemd 会从原版重启。失败版本与更低版本不会再次自动安装。发布修复版时使用比失败版本更高的 Agent 版本，必要时可将原来可用的代码重新打包为修复版。具体时限和中断范围见[自动更新与回退](self-hosting.md#agent-自动更新与回退)。

面板回退前确认旧 Worker 能读取当前数据库、接受已升级 Agent 的心跳和配置协议。回退 Worker 不会恢复数据库、改写已有的 systemd 服务或退回全部节点程序。
