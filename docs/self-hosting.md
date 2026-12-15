# 在 Cloudflare 自托管 PalsProxy

推荐新站点先读[申请并配置 Cloudflare、Supabase 和 GitHub](supabase-self-hosting.md)。下文的本地安装和一键创建步骤适用于 D1。每个朋友圈独立保管数据库和密钥。默认使用 Free 配置、GitHub 登录，关闭用户脚本。尚未在新 Cloudflare 账号完成端到端验收。已有站点请按[接管与升级](../skills/palsproxy-deploy/references/maintenance.md)保留原数据库和密钥。

## 本地按版本发布

默认推荐[部署 Skill](../skills/palsproxy-deploy/SKILL.md)。把仓库地址和 Skill 路径交给能运行本地命令的 Agent，或直接在仓库中指定该文件。需要长期使用时可将整个 `skills/palsproxy-deploy` 目录复制到客户端的 Skills 目录。安装 Skill 本身不会部署站点。

1. 用 Git 检出可信版本，安装 Node 24、pnpm 11.25.0 和[构建工具](#linux-agent-安装包)。在源码根目录执行 `pnpm install --frozen-lockfile` 和 `pnpm build`，用 `pnpm exec wrangler whoami` 核对账号。
2. 按[首次安装说明](../skills/palsproxy-deploy/references/install.md)创建 D1，在仓库外保存实例配置和首次密钥。以下 DIR 为该目录的绝对路径。
3. 新装预检用 `pnpm run deploy --instance "$DIR/instance.json" --install-secrets "$DIR/install.json"`。核对账号、域名、D1 和密钥备份后，追加 `--apply` 才会远程迁移及发布。上传首次密钥可能覆盖同名值，只用于全新实例。
4. 升级时在目标版本重新安装依赖、构建，使用 `pnpm run deploy --instance "$DIR/instance.json"` 预检，确认后追加 `--apply`。不传密钥文件。切换发布方式时先停掉旧触发器。
5. 用 `node skills/palsproxy-deploy/scripts/verify.mjs "$ORIGIN" "$MODE"` 检查站点和登录配置。首次按页面提示完成初始化和所有者绑定，再实际登录。部署者电脑无需常驻。

| INSTANCE_AUTH | 首次密钥文件所需字段 |
| --- | --- |
| github（默认） | DATA_ENCRYPTION_KEY、SETUP_SECRET、GITHUB_CLIENT_ID、GITHUB_CLIENT_SECRET |
| password | DATA_ENCRYPTION_KEY、SETUP_SECRET |
| both | 同 github，同时开启密码登录 |

密码登录无需 GitHub OAuth App，需实测当前套餐 CPU 预算。登录方式变化需同步递增 INSTANCE_AUTH_REVISION，先确保所有者不会失去登录方式。Fork 模式同样支持这两个构建变量。以下按钮流程以默认 GitHub 方式为例。

## 首次安装

1. 先确定地址，如 `https://my-circle.<你的子域>.workers.dev`。也可使用同账号 Cloudflare 托管的空闲自定义域名，部署脚本会绑定它并关闭 workers.dev。不要填写末尾斜杠。
2. 在 GitHub 创建 OAuth App，Homepage URL 填站点地址，Authorization callback URL 填站点地址后接 `/api/v1/auth/github/callback`。
3. 分别执行两次 `openssl rand -hex 32`，把两个不同的结果存入密码管理器。第一份作为 DATA_ENCRYPTION_KEY，与数据库一起长期备份。第二份作为 SETUP_SECRET，仅用于初始化及首次绑定。另备 OAuth App 的 GITHUB_CLIENT_ID 和 GITHUB_CLIENT_SECRET。
4. 从仓库首页点击 [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/Revolution1/palsproxy)，选择自己的 Git 账号和 Cloudflare 账号。填写 Worker 名、为 DB 创建独立 D1、把 APP_ORIGIN 换成实际站点地址，填写以上四个 Worker Secrets。保留其余默认值。核对下表后部署。
5. 打开站点，用 SETUP_SECRET 初始化，按页面提示用预定的 GitHub 账号和已验证主邮箱完成所有者绑定。确认可重新登录后移除 SETUP_SECRET。密钥不要写入 Git 或构建日志。

## Fork 与已有实例

希望跟随上游更新时优先 Fork。新实例先在 Cloudflare 创建 D1 和 Worker 并设置上述四个运行时 Secrets。已有实例使用原资源。进入 Worker → Settings → Builds → GitHub，连接自己的仓库。只启用生产分支，关闭其他分支构建。检查构建令牌具备读取目标 Worker 设置、发布、D1 迁移和所需域名权限。

| Workers Builds 设置 | 值 |
|---|---|
| 根目录 | 仓库根目录 |
| Node / pnpm | 由 .node-version 和 package.json 的 packageManager 指定，无需手填 |
| 构建命令 | `pnpm run build`（默认包含 Agent） |
| 部署命令 | `pnpm run deploy`，首次核对可追加 `--dry-run` |
| 生产分支 | 默认 main，另选分支时同步设置构建变量 INSTANCE_BRANCH |

**已有 PalsProxy 实例**直接连接现有 Worker，先不填实例构建变量。根配置没有固定库 ID 时，脚本从 Workers Builds 提供的 Worker 名称或唯一匹配的脚本标签定位站点，并用构建凭据读取当前设置。若环境未提供名称且无法按标签定位，补填 `INSTANCE_NAME`。构建令牌无法列出脚本时也可填名称以改用单站点查询。仍无法读取该站点设置时应检查权限，切勿把运行时 Secrets 复制到构建环境。

- 自动使用名为 DB 的 D1 绑定、APP_ORIGIN、登录方式和版本、个人脚本开关、资源档位及预算等模板声明的普通变量。其他普通变量由 Wrangler keep_vars 保留。Worker Secrets 保持原样。自定义域名按 APP_ORIGIN 生成，额外路由、其他资源绑定和 Cron 不在自动继承范围，发布前核对。
- `INSTANCE_ORIGIN`、`INSTANCE_SCRIPT_EXECUTION_ENABLED` 和 `INSTANCE_AUTH` 可显式覆盖。变更登录方式须同时提高 `INSTANCE_AUTH_REVISION`。已设置的构建变量会持续覆盖线上值，建议删除不再需要的覆盖项。若填写 `INSTANCE_D1_ID` 必须与 DB 一致，不能用它切库。目标不匹配、读取失败或已有站点缺少 DB 时在迁移前停止。
- **新建空 Worker** 还没有可继承的值，设置 `INSTANCE_ORIGIN` 和 `INSTANCE_D1_ID`，必要时补 Worker 名。部署按钮已经写入具体库 ID 的副本沿用其仓库配置。本地 --instance 部署仍使用实例文件。

## 升级与恢复

生产分支每次推送会先打包预检，再按 DB 绑定执行 D1 增量迁移，最后发布。迁移失败会阻止新 Worker 上线，已完成的迁移不会自动撤销。升级前记录 Worker 版本、D1 Time Travel 恢复点并确认有原加密密钥。升级后检查登录、订阅、Cron 和绑定。若新代码异常且数据库仍兼容，可回滚 Worker。涉及数据恢复请先停止写入并按[部署手册](playbooks/deployment.md)核对恢复范围。

- 跟随开发版的 Fork 可在核对差异后 Sync fork。同步生产分支会直接触发发布。
- 只跟稳定版时，在自己的 Fork 创建独立生产分支，例如 production。等上游发布 GitHub Release 后，将该分支快进到选定标签对应的提交再推送。不要将自动同步的 main 设为生产分支。
- 按钮复制的仓库没有天然的 Fork 同步关系。后续可将自己的 Worker 改连 Fork，按上文核对继承的原实例配置。先停旧触发器，避免两处同时发布。

参考 [Cloudflare 部署按钮](https://developers.cloudflare.com/workers/platform/deploy-buttons/) 和 [Workers Builds 配置](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)。

## Linux Agent 安装包

根目录 `pnpm run build` 默认从当前 Git 检出构建 Linux amd64 和 arm64 安装包、SHA256SUMS 和 install.sh，输出到 `apps/web/dist/downloads/agent/`，发布后可从站点的 `/downloads/agent/` 公开下载各文件。发布前核对[依赖告知和项目许可](dependency-notices.md)及源码交付范围。仅需手动接入时可用 `pnpm run build:web`，不分发安装包。两种方式的部署命令相同。

构建机需 Git、Bash、tar、sha256sum 或 shasum，以及 [go.mod](../apps/agent/go.mod) 指定的 Go 工具链（当前 go1.27.4）。[Workers Builds 镜像](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/)提供 Go，先使用默认配置。若自动下载工具链失败，可在构建变量中指定 `GO_VERSION=1.27.4`，并检查 Go 模块下载。节点服务器无需 Go。

发布后核对线上 install.sh、SHA256SUMS 及两个压缩包与本次产物一致。升级面板会更新下载文件，已运行的节点不会自动升级。

在 HTTPS 面板选择「配对 Agent」→「生成配对令牌」→「复制安装命令」。仅在信任面板及其安装包时，在运行 systemd 的 Linux 主机用 Bash 执行，需 root 或 sudo，以及 useradd、runuser、curl、tar、sha256sum。面板明文显示完整命令。命令通过 HTTPS 下载脚本并直接交给 Bash 执行，执行前不再单独校验脚本摘要。脚本仍校验 Agent 压缩包的 SHA-256。命令含十分钟有效的一次性令牌，可能进入进程列表、历史记录或剪贴板，不要发给他人或贴进工单。若泄露，重新生成令牌以撤销旧的未使用令牌。面板版本变化导致校验失败时刷新面板，重新生成命令。不要对已有手动配对的服务器重复安装。

安装器为每台服务器创建独立系统账号和 `/var/lib/palsproxy-agent-<服务器ID>` 目录，配对后立即启动 managed 服务并启用开机自启，异常退出后 5 秒重试。令牌不会保存到服务文件。关闭终端后刷新面板确认心跳。自行放置的 TLS 私钥请确保服务账号可读并设为 0600。

将下方 ID 替换为面板服务器 ID。若配对成功但启动失败，检查日志后执行最后两条命令，无需再次配对。

```bash
unit='palsproxy-agent-<服务器ID>.service'
systemctl status "$unit"
sudo journalctl -u "$unit" -n 50
sudo systemctl daemon-reload
sudo systemctl enable --now "$unit"
```

### 重新配对、删除与卸载

在「自建服务器 → 服务器详情 → 服务器设置」选择操作。

- **撤销连接凭证**会立即使当前 Agent 凭证和配对令牌失效。服务器仍在列表内。
- **重新配对**适合迁移主机或丢失身份。确认后原凭证立即失效，保留服务器 ID、节点、订阅引用和用量。若在同一主机重装，请先执行下方卸载操作。生成新安装命令并在目标主机执行，再检查新心跳和节点连接。
- **删除服务器**会移除服务器及其自建来源，归档节点，撤销全部接入凭证，保留用量和审计历史。删除不可撤销。确认前检查引用该来源的订阅、节点及关联 DNS 的节点数。订阅会失去该来源，必要时先更换来源。未完成的 DNS 操作需先处理。外部 DNS 记录由你另行清理。
- **卸载 Agent**需在删除前复制卸载命令，并在原 Linux 主机使用 root 或 sudo 执行。面板不会远程卸载。命令只适用于本项目一键安装的 systemd 服务，会停止服务、取消开机自启、移除服务文件和专用账号，并将原目录及服务文件移入仅 root 可访问的 `/var/lib/palsproxy-agent-<服务器ID>.backup.<随机后缀>/`。备份可能包含私钥，按需恢复本地证书并核对新账号权限，勿恢复旧配对身份。

已有实例升级时，先应用 D1 0143 或 PostgreSQL 0097 迁移。使用 Supabase 的实例还需更新 RPC 分发函数。

## 自建来源流量与心跳

在「自建服务器 → 服务器设置 → 编辑记录」填写月流量额度（十进制 GB）和每月重置日。按 UTC 零点重置，短月取最后一天，默认每月 1 日。正数额度用于显示剩余量或超额，达到额度不会停服。更改重置日会根据已有上报重新计算，不清除历史。

来源库的自建来源卡片显示今日、本月流量。进入来源或服务器的「使用情况」，可按时段、节点和成员查看上传、下载与合计。所有者可查看各成员的流量及其在所选节点和时段内的占比，其他成员只看自己的用量。按连接使用的成员凭据归属，同一凭据被多人使用时无法拆分。按 UTC 收到去重增量的时间计算今日、自然月及额度周期，累计取各计数周期的最新计数并包含归档节点。未上报的流量不会计入。

服务器列表、已配对服务器详情和节点详情在前台通常每 15 秒读取一次服务器状态，切回页面会重新读取。页面里的心跳或采样超过 90 秒时，先显示「正在更新」并向面板确认。若出现「状态更新失败」，请检查浏览器到面板的连接，页面会自动重试，也可以手动刷新。若面板确认「心跳超时」或「上报已过期」，请核对最新心跳、Agent 服务及服务器时钟。

本次更新无需更换 Agent 或新增 D1 迁移。Supabase 部署需要应用 PostgreSQL 0098 并更新 RPC 入口。
