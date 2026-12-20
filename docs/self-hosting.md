# 在 Cloudflare 自托管 PalsProxy

本文适用于独立实例。维护上游站点请走[正式发布](versioning.md#准备一次发布)和[生产分支流程](playbooks/deployment.md#上游生产分支)，不要套用本地发布命令。

推荐新站点先读[申请并配置 Cloudflare、Supabase 和 GitHub](supabase-self-hosting.md)。首次安装先初始化 Supabase，再选择[在 Cloudflare 发布 Worker](#首次安装)或本地发布。每个朋友圈独立保管数据库和密钥。默认使用 Free 配置、GitHub 登录，关闭用户脚本。尚未在新 Cloudflare 账号完成端到端验收。已有站点请按[接管与升级](../skills/palsproxy-deploy/references/maintenance.md)保留原数据库和密钥。

## 本地按版本发布

先[选择 Preview 或 Stable](versioning.md#选择渠道)。完整发行可以直接按下文构建。在分离 HEAD 下使用上游生产清单时，给构建和部署命令都加 `--locked`。管理后台「站点设置 → 版本信息」可核对当前构建。

默认推荐[部署 Skill](../skills/palsproxy-deploy/SKILL.md)。把仓库地址和 Skill 路径交给能运行本地命令的 Agent，或直接在仓库中指定该文件。需要长期使用时可将整个 `skills/palsproxy-deploy` 目录复制到客户端的 Skills 目录。安装 Skill 本身不会部署站点。

1. 用 Git 检出可信版本，安装 Node 24、pnpm 11.25.0 和[构建工具](#linux-agent-安装包)。在源码根目录执行 `pnpm install --frozen-lockfile` 和 `pnpm build`，用 `pnpm exec wrangler whoami` 核对账号。
2. 按[首次安装说明](../skills/palsproxy-deploy/references/install.md)准备 Supabase，在仓库外保存实例配置和首次密钥。以下 DIR 为该目录的绝对路径。
3. 新装预检用 `pnpm run deploy --instance "$DIR/instance.json" --install-secrets "$DIR/install.json"`。核对账号、域名、Supabase 项目和密钥备份后，追加 `--apply` 才会发布 Worker。首次预检只检查文件和打包。实际发布前检查同名 Worker 并拒绝覆盖。
4. 升级时在目标版本重新安装依赖、构建，按[升级与恢复](#升级与恢复)核对是否需要备份、迁移数据库和更新 RPC。核实 Wrangler 登录或 CLOUDFLARE_API_TOKEN 有读取 Worker 设置的权限。再使用 `pnpm run deploy --instance "$DIR/instance.json"` 预检，确认后追加 `--apply`。不传密钥文件。切换发布方式时先停掉旧触发器。
5. 用 `node skills/palsproxy-deploy/scripts/verify.mjs "$ORIGIN" "$MODE"` 检查站点和登录配置。首次按页面提示完成初始化和所有者绑定，再实际登录。部署者电脑无需常驻。

| INSTANCE_AUTH | 首次密钥文件所需字段 |
| --- | --- |
| github（默认） | DATA_ENCRYPTION_KEY、SETUP_SECRET、SUPABASE_SECRET_KEY、GITHUB_CLIENT_ID、GITHUB_CLIENT_SECRET |
| password | DATA_ENCRYPTION_KEY、SETUP_SECRET、SUPABASE_SECRET_KEY |
| both | 同 github，同时开启密码登录 |

密码登录无需 GitHub OAuth App，需实测当前套餐 CPU 预算。登录方式变化需同步递增 INSTANCE_AUTH_REVISION，先确保所有者不会失去登录方式。Fork 模式同样支持这两个构建变量。以下按钮流程以默认 GitHub 方式为例。

## 首次安装

1. 完成 [Supabase 指南第 1–3 步](supabase-self-hosting.md)。如果只用按钮发布，本地可跳过构建 Agent 和 Wrangler 登录，保留安装依赖、生成密钥、数据库迁移和安装 RPC。确认 `rpc_installed` 为 true。Cloudflare 按钮不会为你创建 Supabase 项目或运行 PostgreSQL 迁移。
2. 确定站点地址，例如 `https://my-circle.<你的账号子域>.workers.dev`。也可以用 Cloudflare 同账号的空闲自定义域名。GitHub OAuth 回调地址为站点地址加 `/api/v1/auth/github/callback`。
3. 点击 [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/Revolution1/palsproxy)，选择 Git 和 Cloudflare 账号。填写 Worker 名、`APP_ORIGIN`（站点 HTTPS 地址，无尾斜杠）和 `SUPABASE_URL`（项目 HTTPS 地址，无路径）。保留 postgres、supabase_rpc、identity-preview 和 off。不要把数据库连接串填进项目 URL。
4. 将 install.json 中的 **SUPABASE_SECRET_KEY、DATA_ENCRYPTION_KEY、SETUP_SECRET、GITHUB_CLIENT_ID、GITHUB_CLIENT_SECRET** 分别填入同名 Worker Secrets。不要将秘密填入普通变量、仓库或构建命令。确认下表的构建和部署命令后发布。
5. 打开站点，用 SETUP_SECRET 初始化，按提示使用预定的 GitHub 账号完成所有者绑定。退出再登录，检查订阅下载。确认可重新登录后再移除 SETUP_SECRET。

如出现 D1 创建提示，请检查是否选中了旧版仓库。旧库不会自动迁移。已运行的 D1 实例需要先备份和转换数据，不要把空的 Supabase 项目直接绑定到旧站点。

## Fork 与已有实例

希望跟随上游更新时优先 Fork。新实例先完成数据库初始化，在 Cloudflare 创建 Worker 并配置上述五个 Secrets。进入 Worker → Settings → Builds → GitHub，连接自己的仓库并只启用生产分支。构建令牌需要读取目标 Worker 设置、发布和所需的域名权限。

| Workers Builds 设置 | 值 |
|---|---|
| 根目录 | 仓库根目录 |
| Node / pnpm | 由 .node-version 和 package.json 的 packageManager 指定，无需手填 |
| 构建命令 | `pnpm run build`（默认包含 Agent） |
| 部署命令 | `pnpm run deploy`，首次核对可追加 `--dry-run` |
| 生产分支 | Fork 自行选择，建议用独立的 production 跟随正式版。构建变量 INSTANCE_BRANCH 必须与所选分支一致 |

- **按钮生成的副本**使用仓库中已填写的 Worker 名、站点地址和 Supabase URL，同时读取已连接 Worker 的现有设置。升级前核对副本中的配置，避免用上游占位值覆盖。
- **从上游 Fork 的仓库**保留模板 URL 占位符时，构建脚本根据 Worker 名或唯一脚本标签继承线上普通变量，保留原有 Secrets。无法定位时设置 `INSTANCE_NAME`。新空 Worker 需设置 `INSTANCE_ORIGIN` 和 `INSTANCE_SUPABASE_URL`。在此继承模式下，二者与已有实例不符时发布会中止。
- 使用 `INSTANCE_AUTH` 切换登录方式时同步提高 `INSTANCE_AUTH_REVISION`。构建变量会在后续发布持续生效。不要设置 INSTANCE_D1_ID。

## 升级与恢复

**面板从按成员共用凭证的版本升级到逐订阅凭证**时，先按[自建订阅凭证迁移](playbooks/subscription-access-migration.md)做预检、停机切换和验收。有自建入口的站点需要额外补齐存量订阅绑定。单独更新数据库结构或等待 Agent 自动灰度会留下无法刷新的旧订阅。

生产分支推送会触发 Worker 发布。仅更新 Agent 时保留面板、数据库和 RPC。升级面板时，请在推送前记录版本、备份 Supabase 和密钥，按[第 3 步](supabase-self-hosting.md#3-创建数据库和-rpc)应用目标版本的迁移并更新 RPC。发布脚本不持有数据库密码。验证登录、原订阅、Cron 和 Agent 心跳。只有旧 Worker 仍兼容当前 SQL 结构时才可单独回滚代码。恢复数据库前停止写入并核对增量。

### 跟随稳定部署

先在[上游 production 分支](https://github.com/Revolution1/palsproxy/tree/production)查看 `pp.lock.json`。若该分支尚无清单，保留原站点并等待首次清单上线。确认上游已经完成上线验收，记下所选提交。将 `from` 和目标的版本、提交与本站的 `/release.json` 和 `/downloads/agent/release.json` 对照。每次只换一个组件，已在目标版本的站点可以重试。预览版、跳步、降级和同版本不同提交会被拒绝。仅变更 Agent 的清单需要已有稳定站点。新装可使用完整 PP 发行，或已核对数据库要求的面板升级清单。

| 使用方式 | 操作 |
| --- | --- |
| 本地手动升级 | 检出上游 `production` 选定的完整提交，安装锁定依赖，执行 `pnpm build --locked` 和 `pnpm run deploy --locked --instance "$DIR/instance.json"`。核对预检后追加 `--apply`。 |
| 无本地改动的 Fork | 将自己的 `production` 分支快进到选定的上游生产提交，推送后检查 Workers Builds。 |
| 按钮副本或自定义 Fork | 首次同步含部署工具的代码并保留本站 `wrangler.jsonc` 和密钥。之后在工作分支使用下方命令更新 `pp.site.lock.json`，审查并将该文件提交到本站构建分支。 |

```sh
pnpm deployment:prepare --follow production
pnpm build
pnpm run deploy --dry-run
```

跟随命令只在执行时从上游 `production` 取清单，显示来源提交，核对正式组件和六个摘要后写入 `pp.site.lock.json`。没有清单或检查失败则保留原文件。没有自动提交或推送。也可直接从 GitHub 下载对应生产提交的 `pp.lock.json`，改名为 `pp.site.lock.json`，在自己的仓库提交单文件 PR。文件不含实例地址和密钥。

本站清单优先于仓库中的上游清单。保留该文件即可固定面板和 Agent，后续同步工具代码不会改变版本选择。构建和部署命令保持不变，无需调整 Cloudflare 版本变量。没有 `--instance` 的本地 dry-run 只检查打包。实际发布还要求清单已提交、工作区干净，核对发布组件和现网站点。

**错过多次升级时**，从[清单历史](https://github.com/Revolution1/palsproxy/commits/production/pp.lock.json)找到与本站起点一致的提交，用 `pnpm deployment:prepare --follow <完整40位提交>` 逐步跟随。每次上线验收后再继续。只接受上游生产分支历史中的提交。

变更面板时，从清单 `panel.commit` 指定的源码取迁移及 RPC。只变更 Agent 时，先确认站点和机器已启用自动升级，按[逐台升级进度](versioning.md#查看逐台升级进度)验收。打算跟随开发版的 Fork 可以在没有本站清单的 `main` 上使用 Sync fork，注意同步构建分支会直接触发发布。

参考 [Cloudflare 部署按钮](https://developers.cloudflare.com/workers/platform/deploy-buttons/) 和 [Workers Builds 配置](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)。

## Linux Agent 安装包

锁定构建从 GitHub 获取清单指定的六个独立发行附件，校验摘要后复制到隔离面板目录下的 `apps/web/dist/downloads/agent/`。源码构建使用根目录 `pnpm run build` 从当前 Git 检出构建 Linux amd64 和 arm64 安装包、可离线编译的 palsproxy-agent-source.tar.gz、SHA256SUMS、release.json 和 install.sh，输出到 `apps/web/dist/downloads/agent/`，发布后可从站点的 `/downloads/agent/` 公开下载各文件。发布前核对[依赖告知和项目许可](dependency-notices.md)及源码交付范围。仅需手动接入时可用 `pnpm run build:web`，不分发安装包或更新清单。两种方式的部署命令相同。

从源码编译 Agent 的构建机需 Git、Bash、tar、sha256sum 或 shasum，以及 [go.mod](../apps/agent/go.mod) 指定的 Go 工具链（当前 go1.27.5）。[Workers Builds 镜像](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/)提供 Go，先使用默认配置。若自动下载工具链失败，可在构建变量中指定 `GO_VERSION=1.27.5`，并检查 Go 模块下载。节点服务器无需 Go。

发布后核对线上 install.sh、SHA256SUMS 及源码和两个二进制压缩包与本次产物一致。同时检查 `release.json` 中的版本、源码和分架构摘要。将源码与相应版本的安装包一起留存。新的一键安装会自动跟随本站发布的 Agent。

在 HTTPS 面板选择「配对 Agent」→「生成配对令牌」→「复制安装命令」。仅在信任面板及其安装包时，在运行 systemd 的 Linux 主机用 Bash 执行，需 root 或 sudo，以及 useradd、runuser、curl、tar、sha256sum。面板明文显示完整命令。命令通过 HTTPS 下载脚本并直接交给 Bash 执行，执行前不再单独校验脚本摘要。脚本仍校验 Agent 压缩包的 SHA-256。命令含十分钟有效的一次性令牌，可能进入进程列表、历史记录或剪贴板，不要发给他人或贴进工单。若泄露，重新生成令牌以撤销旧的未使用令牌。面板版本变化导致校验失败时刷新面板，重新生成命令。不要对已有手动配对的服务器重复安装。

安装器为每台服务器创建独立系统账号和 `/var/lib/palsproxy-agent-<服务器ID>` 目录，配对后由 systemd 启动单个 `managed --auto-update` 进程，启用开机自启，进程退出后 2 秒重试。令牌不会保存到服务文件。关闭终端后刷新面板确认心跳。自行放置的 TLS 私钥请确保服务账号可读并设为 0600。

将下方 ID 替换为面板服务器 ID。若配对成功但启动失败，检查日志后执行最后两条命令，无需再次配对。

```bash
unit='palsproxy-agent-<服务器ID>.service'
systemctl status "$unit"
sudo journalctl -u "$unit" -n 50
sudo systemctl daemon-reload
sudo systemctl enable --now "$unit"
```

### Agent 自动更新与回退

**新的一键安装默认启用。** 在「自建服务器 → 选择服务器 → Agent 日志」核对实际运行版本与自动更新状态。更新由 Linux 上的普通服务账号执行，只访问原配对面板。自动更新意味着持续信任该站点发布的代码，SHA-256 用于检查文件是否匹配该站点清单。需要独立审核每个版本时自行部署 `managed` 进程。

**已启用自动更新的单进程服务**可以直接跟随面板逐台升级，包括已按要求配置的手动安装服务。从 rc.4 升到 rc.5 无需重新配对、重装或手动重启。安装方式和自动更新状态分别核对，后者以最新心跳的 `heartbeat.auto_update` 为准。可在面板[查看逐台升级进度](versioning.md#查看逐台升级进度)。

**旧启动器或未启用自动更新的服务**需要一次性切换。先确认面板已发布单进程版、Agent 在线，并安排能短暂断开连接的时间。使用一键安装的服务器在日志页复制「迁移命令」（`0.1.0-rc.1`、`0.1.0-rc.2` 已启用自动更新）或「启用自动更新命令」（尚未启用），在原主机执行一次。脚本检查原站点、账号、服务和配置，保留配对、证书与用量队列。它等待新进程就绪并观察 70 秒，期间请勿关闭终端。启动失败或 PID 变化时尝试恢复原服务。自行部署的服务按[手动切换步骤](playbooks/agent-and-clients.md#切换到单进程-agent)处理。

- 已有稳定站点可[固定当前面板，单独分发新 Agent](versioning.md#固定面板滚动升级)。选择对应的[稳定部署](#跟随稳定部署)，继续使用原站点的升级命令。
- `pnpm build` 生成 `/downloads/agent/release.json` 和两个 Linux 包。Agent 使用独立的语义版本号。只改面板不重启 Agent。升级只接受高于当前版本和上次回退版本的程序，正式渠道拒绝候选 Agent。详见[发版步骤](versioning.md#准备一次发布)。
- 本站逐台放行。使用标准部署配置时，从 Worker 版本上传起等两分钟再发新许可，给旧 Agent 使用的固定下载地址留出更新时间。已开启自动更新、版本较低且运行状态正常的机器，按服务端接受心跳的顺序获得许可。目标版本来自同次发布的清单。默认每分钟同步一次，心跳和清单不一致时等待下次同步。rc.5 起断线期间不自行下载升级。
- 从 0.1.1 起，安装脚本和运行中的新版 Agent 按 SHA-256 选择下载路径。Agent 在下载或摘要校验失败后分别等待 10 秒和 30 秒重读清单，最多尝试三次。服务在后台下载对应架构的包，核对 SHA-256，短暂调用候选程序的 `version` 和 `managed --check`。预检在原监听仍提供服务时完成，验证版本、配置、面板访问与本机一次性升级许可。仅访问原 HTTPS 面板，拒绝跳转。下载、校验或预检失败时保留原进程。
- 服务目录下的 `releases/current` 指向已确认的 `a` 或 `b`，每个槽位保留程序和发行包。Agent 写入另一槽位，并在 `attempt.json` 记下本次尝试。等监听和用量队列关闭后，用 `exec` 在同一 PID 中运行新版。切换会断开旧连接，客户端需要重连。
- 新版须在 45 秒内应用配置并取得面板确认，再持续运行 70 秒且至少再成功同步一次，才原子切换 `current`。观察期间新版已经提供服务。若确认前退出、超时、卡死或主机重启，systemd 从原链接启动，Agent 上报回退并跳过失败版本。安装器设置 50 秒看门狗，主进程不响应时由 systemd 终止并重启。
- 服务端首次收到试运行心跳后至少再观察 70 秒。只有同一启动实例报告 `update_installed`、运行版本与目标一致、配置已应用，且运行中入口的在线快照通过校验后，下一台才会获准。没有需运行入口的机器可处于停止状态。准备失败、回退、运行失败或取得许可 10 分钟后未确认时，站点暂停此版本。无需额外定时任务，下次查询或心跳会检查超时。请在「Agent 日志」核对原因。准备失败可按[恢复步骤](versioning.md#恢复准备失败的版本)处理，其他暂停须修复后发布更高版本。手工替换程序或重装会绕过逐台放行。
- 回退需要旧版仍可执行、存储可用，且面板可以重新授权。检查本机服务状态和 [Agent 日志](agent-usage.md#查看-agent-日志)，另用客户端验证实际入口。超出观察期才出现的故障需要诊断并发布修复版。

#### 发布开关

使用 `pnpm run deploy` 时，实例配置或 Workers Builds 环境变量支持 `INSTANCE_AGENT_ROLLOUT_ENABLED` 与 `INSTANCE_AGENT_NOTIFICATIONS_ENABLED`，取字符串 `"true"` 或 `"false"`，默认开启。对应的 Worker 变量为 `AGENT_ROLLOUT_ENABLED` 与 `AGENT_NOTIFICATIONS_ENABLED`。

- **自动升级放行**。若要先单独验证新版面板，可将 `INSTANCE_AGENT_ROLLOUT_ENABLED` 设为 `"false"`，确认现有 Agent 的心跳、日志和代理入口正常后再开启。关闭时会阻止新许可与候选预检。已通过预检的本地切换仍由看门狗保护。重新开启不会清除同一版本的暂停记录。
- **实时日志通知**。Agent 主动向面板发起 WSS 连接，无需开放新端口。若面板前有反向代理，保留 `PalsProxy-*` 请求和响应头，并允许 `/api/v1/agent/notifications` 的 WebSocket 升级。关闭 `INSTANCE_AGENT_NOTIFICATIONS_ENABLED` 后，Agent 在下次成功交换时关闭实时连接，用户仍可在[本地详细日志](agent-usage.md#查询本地详细日志)中选择「等待 Agent 响应」。

### 重新配对、删除与卸载

在「自建服务器 → 服务器详情 → 服务器设置」选择操作。

- **撤销连接凭证**会立即使当前 Agent 凭证和配对令牌失效。服务器仍在列表内。
- **重新配对**适合迁移主机或丢失身份。确认后原凭证立即失效，保留服务器 ID、节点、订阅引用和用量。若在同一主机重装，请先执行下方卸载操作。生成新安装命令并在目标主机执行，再检查新心跳和节点连接。
- **删除服务器**会移除服务器及其自建来源，归档节点，撤销全部接入凭证，保留用量和审计历史。删除不可撤销。确认前检查引用该来源的订阅、节点及关联 DNS 的节点数。订阅会失去该来源，必要时先更换来源。未完成的 DNS 操作需先处理。外部 DNS 记录由你另行清理。
- **卸载 Agent**需在删除前复制卸载命令，并在原 Linux 主机使用 root 或 sudo 执行。面板不会远程卸载。命令只适用于本项目一键安装的 systemd 服务，会停止服务、取消开机自启、移除服务文件和专用账号，并将原目录及服务文件移入仅 root 可访问的 `/var/lib/palsproxy-agent-<服务器ID>.backup.<随机后缀>/`。备份可能包含私钥，按需恢复本地证书并核对新账号权限，勿恢复旧配对身份。

升级时按[升级与恢复](#升级与恢复)执行目标版本的完整迁移。

## 自建来源流量与心跳

在「自建服务器 → 服务器设置 → 编辑记录」填写月流量额度（十进制 GB）和每月重置日。按 UTC 零点重置，短月取最后一天，默认每月 1 日。正数额度用于显示剩余量或超额，达到额度不会停服。更改重置日会根据已有上报重新计算，不清除历史。

来源库的自建来源卡片显示今日、本月流量。进入来源或服务器的「使用情况」，可按时段、节点和成员查看上传、下载与合计。所有者可查看各成员的流量及其在所选节点和时段内的占比，其他成员只看自己的用量。按连接使用的成员凭据归属，同一凭据被多人使用时无法拆分。按 UTC 收到去重增量的时间计算今日、自然月及额度周期，累计取各计数周期的最新计数并包含归档节点。未上报的流量不会计入。

服务器列表、已配对服务器详情和节点详情在前台通常每 15 秒读取一次服务器状态，切回页面会重新读取。页面里的心跳或采样超过 90 秒时，先显示「正在更新」并向面板确认。若出现「状态更新失败」，请检查浏览器到面板的连接，页面会自动重试，也可以手动刷新。若面板确认「心跳超时」或「上报已过期」，请核对最新心跳、Agent 服务及服务器时钟。
