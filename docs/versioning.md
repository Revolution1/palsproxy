# PalsProxy 版本与发布

## 我运行的是哪一版

侧栏底部显示 PalsProxy 版本与渠道。管理后台的「站点设置 → 版本信息」提供构建提交、版本上传时间、随附 Agent 和双语更新记录。上传时间来自当前 Worker 版本，可能早于流量切换。没有该绑定时显示构建时间。含本地改动的构建会标注，提交号只表示基线。

「自建服务器 → 选择服务器 → Agent 日志」分别显示最后心跳上报的运行版本、本站清单的目标版本和最近更新结果。心跳超时先核对时间。出现回退后，目标版本可能暂时高于运行版本。目标版本更低时不会自动降级。

| 需要核对的内容 | 权威来源 |
| --- | --- |
| PP 产品版本 | 根目录 `package.json` 的 `version`，对应 `/api/v1/capabilities` 的 `release` 和 OpenAPI 的 `info.version` |
| 当前面板构建 | 站点 `/release.json` 的 `commit`、`channel`、`dirty`、`built_at`、`version` 和 `agent_version` |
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

Workers Builds 的构建分支和 `INSTANCE_BRANCH` 同为 `production` 且未设置 `INSTANCE_RELEASE` 时，完整构建要求版本标签指向当前提交。本地检出没有该标签时，构建会从上游公开仓库获取该版本标签。自托管分支有独立改动时，可显式固定自己的发行提交或选择其他分支。

- **Preview 预览版**适合持续跟进开发。选择 main 持续构建的自托管 Fork 默认使用此渠道，未标记的提交、候选版和含本地改动的构建也属于 Preview。同一产品版本下可能有多个预览构建，通过完整提交号区分。
- **Stable 稳定版**适合希望自己控制升级时点的自建站点。选择上游非预发布的 GitHub Release，核对标签与提交。检出对应标签的干净工作区再执行 `pnpm build`，版本和标签必须一致，随附的 Agent 也必须是正式版本。
- 从 Fork 运行 Workers Builds 时，将独立生产分支快进到选中版本，并配置 `INSTANCE_BRANCH`。浅克隆无法取得标签时，可将构建环境的 `INSTANCE_RELEASE` 设为已核实的 `v<PP版本>@<完整40位提交号>`。构建和部署使用同一变量。版本或提交不符、存在本地改动时会失败。每次升级同步更新固定值。固定候选版仍会显示 Preview。
- 两种渠道都只跟随配对面板分发的 Agent。站点从 Stable 切换到 Preview 可能触发更高版本的候选 Agent。切回旧面板不会强制 Agent 降级。
- `pnpm run deploy` 将本次构建校验通过的 `agent_version` 写入 Worker 的 `BUNDLED_AGENT_VERSION`。该值是本站分批升级的上限。仅向本次获准的机器发送 `PalsProxy-Agent-Version`。自定义部署应与同批安装包保持一致，保留机器控制请求和响应中的 `PalsProxy-*` 头及通知接口的 WebSocket Upgrade。详见[开关和升级顺序](self-hosting.md#发布开关)。
- `pnpm build:web` 仅构建面板，`agent_version` 为 `null`。部署时该绑定置空，心跳不提示更新。已开启自动更新的站点应持续使用完整构建，避免中断更新清单供应。

## 独立发布 Agent

面板和 Agent 可以分开发版。仅修复节点程序、或要先让现有面板带新版 Agent 运行时，选独立发行。需要同时升级控制面、前端和数据库时，使用[完整 PP 发行](#准备一次发布)。两条流程都把 GitHub 发布与站点上线分开。

| 交付内容 | 版本与双语说明 | 标签 | 本地构建和预览 |
| --- | --- | --- | --- |
| Agent | `apps/agent/release.json`、`apps/agent/release-notes.json` | `agent-v<版本>` | `pnpm build:agent` → `pnpm release:agent` |
| 完整 PP | 根 `package.json`、`apps/web/src/i18n/release-notes.json` | `v<版本>` | `pnpm build` → `pnpm release:github` |

1. Agent 实现、依赖或嵌入资源变化时，提高 Agent 版本，用 `node tools/agent-version.mjs --digest` 更新源码摘要，写明可搭配的面板、升级影响和必要操作。一个版本对应一套程序，禁止使用同一 Agent 版本分发不同的可执行文件。已经随 PP 发布的相同程序首次拆分时，核对两个架构的可执行文件。
2. 通过 PR 合入主线、核实目标提交的 verify 和[发布验收](playbooks/release-verification.md)。取得发版授权后创建并推送独立 Agent 标签，检出该标签的干净工作区。用表中命令复核，独立构建只生成 `apps/agent/bin/standalone/<版本>/` 下的六个附件，包含匹配的源码、Linux amd64 和 arm64 包、安装脚本、清单和校验文件。
3. `pnpm release:agent --publish` 核对本地和远端标签后创建 GitHub Release。预发布后缀按 Agent 自身版本判断，独立发布保留 PP 的 Latest 指向。核实附件、标签和发布状态。**止于发版时，站点和机器都保持原样。**

### 固定面板滚动升级

先用目标面板及原有数据库验证新 Agent 可解析现行配置、持续转发、补报用量及回退。标签和摘要只能证明来源，无法证明协议兼容。上线需单独授权。

1. 核实现网 `/release.json` 的稳定渠道、面板版本和完整提交，确认 `/api/v1/capabilities` 与站点清单一致，自动升级已启用。使用已发布的稳定 Agent 标签作为构建提交。将 **构建和部署环境** 的 `INSTANCE_PANEL_RELEASE` 设为现网 `v<面板版本>@<40位提交>`，移除互斥的 `INSTANCE_RELEASE`。不要将这些变量设为 Worker 运行时变量。上游按[生产分支流程](playbooks/deployment.md#上游生产分支)执行。
2. `pnpm build` 按两个标签校验来源，在 `work/agent-panel-<面板提交>/` 隔离检出面板，按原锁文件安装依赖。Vite 生成的版本信息记录两个提交。前端、Worker 和协议来自固定面板，下载目录来自 Agent 标签的构建。两个构建环境生成的归档摘要可能因打包时间不同，按各自清单验收。此阶段不执行新面板的数据库迁移或 RPC 更新。
3. 部署命令不变。仍需发布一版带有新静态资源和升级目标的 Worker。部署前校验现网面板、目标版本和站点配置，拒绝切错面板、降级、相同版本替换程序或同时改登录等设置。下载和升级授权始终由原配对站点提供，无需新增服务器、定时任务或节点入站端口。
4. 核对站点 `/release.json` 的 `commit` 等于原面板提交、`agent_commit` 等于 Agent 标签提交。下载清单的 `commit` 对应 `agent_commit`，常规整包构建则对应面板提交。检查 [逐台升级进度](#查看逐台升级进度)、旧连接断开范围、每台重连和计量。任一台失败时先保留暂停状态，按对应原因处理。
5. 如需再升级 PP，确认所有相关机器已安装并上报目标版本后，移除 `INSTANCE_PANEL_RELEASE`，选择包含该 Agent 或更新版本且可快进的正式 PP 发行。先完成该版本要求的备份、数据库迁移与验收。生产分支已经前进时，早于 Agent 发布提交的 PP 标签无法再用于快进。使用后续的 PP 稳定版，禁止回拨分支或移动标签。

## 准备一次发布

上游按开发、发版、上线分开执行。先核对[授权范围](../AGENTS.md#上游分支与发布)。候选版、草稿和未发版的 `main` 提交均不能推进 `production`。

PP 和 Agent 均使用三段版本号。小修复增加补丁号，新增功能增加次版本号，不兼容变更增加主版本号。预览和候选后缀只接受 `-preview.N` 和 `-rc.N`。PP 标签使用 `v` 前缀，独立 Agent 标签使用 `agent-v` 前缀，版本字段不带该前缀。示例顺序为 `0.1.0-preview.9 < 0.1.0-rc.2 < 0.1.0-rc.10 < 0.1.0 < 0.1.1`。

1. 在根 `package.json` 确定这次 PP 版本，在 `apps/web/src/i18n/release-notes.json` 首项维护对应中英文说明。站点和 GitHub 共用说明。发布过的版本不复用，不移动已有标签。
2. 只改面板时保留 Agent 版本。Agent 代码、嵌入资源或依赖发生变化时，单独提高 `apps/agent/release.json` 的版本并用 `node tools/agent-version.mjs --digest` 的完整输出更新 `source_sha256`。打包会核对源码摘要，避免遗漏变更。它不会代替维护者审核新版本号。测试文件与文档不参与摘要。同步维护 Agent 双语说明。只需分发 Agent 时走[独立发布](#独立发布-agent)，保留 PP 版本。
3. 按[发布验收](playbooks/release-verification.md)核对依赖告知、迁移与真实运行结果。先在预览实例确认更新及失败回退。非稳定版本只进入 GitHub 预发布。
4. 版本及说明通过 PR 合入 `main` 后，核对选定提交的完整 SHA 和 `verify` 结果。获得发布授权后，为该提交创建并推送 `v<PP版本>` 标签。检出干净的标签提交，执行 `pnpm build` 和 `pnpm release:github`。后者默认仅在本地显示发布说明并校验产物，未创建标签或发布。
5. 获得发布授权后执行 `pnpm release:github --publish`。该命令要求已登录的 GitHub CLI，本地和 origin 的标签都必须指向构建提交。上传双架构 Agent、对应源码归档、校验清单、安装脚本与 Agent 版本清单。候选版会标为预发布。核对 Release 已发布、标签提交与构建一致，检查附件及校验清单。只获准发版时到此结束。
6. 上游仓库的 `main` 用于合并 PR。取得上线授权后，维护者完成数据库备份、目标版本迁移与 RPC 核验，再按[生产分支部署步骤](playbooks/deployment.md#上游生产分支)将 `production` 快进到已发布的稳定版标签对应提交。推送该分支触发 Workers Builds。单独创建 GitHub Release 不会更新站点。
7. 核对 Cloudflare 当前流量版本、站点清单和 API 版本，抽查真实节点心跳与代理连通性。标准部署命令把渠道、PP 版本及提交写入部署说明。

从双进程版首次发布单进程 Agent 时，原启动器会拒绝缺少 `supervise --check` 的包，保留当前服务并在冷却后重试。发布前安排[一次性迁移](playbooks/agent-and-clients.md#切换到单进程-agent)。面板更新成功不能代替逐台迁移和入口验证。

## 回退

单进程 Agent 在试运行确认前保留原启动链接。新版启动或确认失败时，systemd 会从原版重启。失败版本与更低版本不会再次自动安装。发布修复版时使用比失败版本更高的 Agent 版本，必要时可将原来可用的代码重新打包为修复版。具体时限和中断范围见[自动更新与回退](self-hosting.md#agent-自动更新与回退)。

面板回退前确认旧 Worker 能读取当前数据库、接受已升级 Agent 的心跳和配置协议。回退 Worker 不会恢复数据库、改写已有的 systemd 服务或退回全部节点程序。
