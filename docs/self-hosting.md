# 在 Cloudflare 自托管 PalsProxy

本文适用于独立实例。维护上游站点请走[正式发布](versioning.md#准备一次发布)和[生产分支流程](playbooks/deployment.md#上游生产分支)，不要套用本地发布命令。

## 选择安装方式

新站点优先按[Supabase 自托管指南](supabase-self-hosting.md)安装推荐的正式版本。默认使用 GitHub 登录，关闭用户脚本。已有实例请先[核对升级状态](#查看升级状态)。数据库、原始加密密钥和恢复资料由站点所有者保管。

| 方式 | 是否需要 Git | 谁准备数据库 | 何时使用 |
| --- | --- | --- | --- |
| [本地按版本发布](#本地按版本发布) | 本地使用 Git，无需 Fork | 在本机运行目标面板的迁移工具 | 当前推荐 |
| [普通 Workers Builds](#fork-与已有实例) | 自己的仓库和构建分支 | 站点维护者在推送前处理迁移和 RPC | 已有 Git 发布流程 |
| [单文件安装器](#无仓库安装器) | 不需要 Git，仍需 gh 验证发布物 | 安装器预检后执行 | 等待正式附件和云端验收 |
| [安装器的本机网页](#本机网页授权) | 不需要 Git | 本机授权后调用 Supabase | 隔离实验，需专用 OAuth 应用 |
| [站点的 /install 向导](#浏览器新装与接管) | 需要独立仓库 | 新站部署后由用户在 SQL Editor 运行已核验的 SQL | 仅限开放了浏览器安装的版本，目前未开放 |

**使用 AI 助手**。可以直接把[这段安装请求](../README.md#让-ai-助手帮你部署)发给能运行命令的助手。长期使用时将整个 [`skills/palsproxy-deploy`](../skills/palsproxy-deploy) 目录放入客户端的技能目录。说明是允许本地构建，还是只接受无仓库安装。安装 Skill 本身不会创建站点，也不会授予云账号权限。

**选择升级方式**。日常可沿用原来的[本地或 Git 流程](#升级与恢复)。站内升级待云端验收后才开放。无仓库站点可选[独立升级服务](#独立升级-worker)，使用 Git 的站点可选[专用构建和 Deploy Hook](#配置独立构建)。两条路径互斥。两者都不要求自托管用户配置上游试用开关。

## 无仓库安装器

**目前仅完成本地演练。** 正式附件、GitHub 来源证明及新账号云端流程尚待验收。未开放前请用[现行命令行指南](supabase-self-hosting.md)。以下步骤供附件发布后使用，适用于独立的 Supabase 站点。不要用它操作上游站点、迁移 D1 或并行运行其他部署流程。

默认在你的电脑上运行。需要在受控云端任务手动执行含数据库变更的升级，见[云端备份与迁移](#云端备份与迁移)。无需建仓库、安装 Git、克隆源码或编译。电脑只在部署时需要在线。仍需 [GitHub CLI](https://cli.github.com/) 读取发布信息和验证来源，Wrangler 访问自己的 Cloudflare 账号。数据库直连凭据保存在本机，升级不读取首次安装的密钥文件。

### 取得可信安装器

允许 AI 代办时，让助手按[无仓库步骤](../skills/palsproxy-deploy/references/standalone.md)在部署 Skill 目录执行 `node scripts/get-installer.mjs`。它会读取推荐记录并核对锁文件、目标组件、Release 附件和安装器来源证明，只下载到本机临时目录。将下文的 `installer.mjs` 换成返回的完整路径，路径加双引号，并将 `DIR` 设为站点的私有目录。跳过手动下载，直接进入[新装或升级](#新装或升级)。未取得可验证的文件时停止。

手动下载和 AI 代办都需要 macOS 或 Linux、Node.js 24、GNU tar 或 bsdtar、支持 `gh attestation verify` 的 GitHub CLI 和指定版本的 Wrangler。升级面板还要安装不低于数据库主版本的 `pg_dump` 与 `pg_restore`。先运行 `gh auth login` 和 `wrangler login`。也可通过当前终端提供 `CLOUDFLARE_API_TOKEN`。不要将令牌写入命令或实例文件。

**手动下载**时，在[推荐记录](../pp.recommended.json)中找到 `recommended` 指向的部署。从该面板的[正式 Release](https://github.com/Revolution1/palsproxy/releases)下载 `palsproxy-v<面板版本>-agent-v<Agent版本>-<deployment_sha256>-installer.mjs`，**先核对文件名和来源证明，再运行**。仅在空目录中保存这一个附件，以下使用 Bash。推荐暂停或撤回、附件缺失、校验失败时停止。

```bash
set -euo pipefail
files=(palsproxy-*-installer.mjs)
test "${#files[@]}" = 1
gh attestation verify "${files[0]}" --repo Revolution1/palsproxy \
  --signer-workflow Revolution1/palsproxy/.github/workflows/site-package.yml \
  --source-ref refs/heads/main --deny-self-hosted-runners
cp "${files[0]}" installer.mjs
node installer.mjs --help
DIR="$HOME/.palsproxy-panel"
```

### 新装或升级

想在站内手动更新或定时安装补丁，可在下方 `install` 或 `upgrade` 命令中加入 [`--with-updater`](#独立升级-worker)，预检和确认都要带上。已有升级服务的站点正常升级无需再次添加此参数。只打算用电脑升级时跳过这一步。

- **新装**先[准备云账号和空闲域名](supabase-self-hosting.md#1-申请账号并准备域名)，用空白 Supabase 项目和未使用的 Worker 名。执行 `node installer.mjs init "$DIR" github`，也可选择 `password` 或 `both`。按[实例文件表](supabase-self-hosting.md#实例文件表)补齐三份文件和 CA 证书，安全备份。无需运行源码版命令。执行 `node installer.mjs install "$DIR"` 预检。
- **升级**先暂停该站点的其他部署入口。使用原有目录执行 `node installer.mjs upgrade "$DIR"`。从其他流程接管时可自行准备权限 0700 的目录，只放原站的 `instance.json`、`migration.env`（均为 0600）与 `supabase-ca.crt`。保留原账号、Worker 名、站点地址、Supabase 项目及加密密钥。升级继承线上登录设置，不执行 `init`。只更新 Agent 时跳过数据库，要求站点已启用 Agent 更新。

安装器会完整解包到临时目录，请确保该目录支持硬链接。手动验包也要保留全部路径，避免漏掉按摘要下载的 Agent。

安装器自动下载推荐包，检查 Release 摘要、来源证明、内部文件和允许的升级起点。按照预检输出匹配 Wrangler 的确切版本。检查 Worker、域名、数据库项目与新旧版本后，在**同一命令**追加 `--apply <预检显示的完整部署提交>`。推荐变更时重新预检。预检不改云端，正式执行过程中请保持终端开启。

`--apply` 的值取自本次预检。不要填写面板版本号、面板源码提交或 64 位清单摘要。命令行 `install` 和 `upgrade` 使用 40 位部署提交，`cloud` 使用本次 64 位计划摘要。`web` 则在本机网页确认，不支持 `--apply` 或 `--with-updater`。

成功后，新站按[初始化和验证](supabase-self-hosting.md#5-初始化和验证)使用原 `SETUP_SECRET` 绑定所有者。旧站检查原登录、订阅链接与 Agent 心跳。已是推荐版本时普通升级不会重复部署。显式首次接入升级服务会重新发布同版本面板以添加绑定。

### 中断与恢复

- 新装已写库但尚未创建 Worker 时，保留 `install.pending` 和原配置，排除问题后重新预检。只有同一安装、未初始化的库才能续跑。若 Worker 已出现，先核对线上版本、流量与所有者绑定，不再用首次密钥覆盖。
- 升级面板前会在私有目录生成加密的 `<编号>.bin` 和 `.bin.sha256`，回读并校验后才执行迁移。单独安全保管 `backup.key`。同目录中的文件不能抵御整台电脑丢失或失陷。把备份和密钥分开转存。
- 上传超时或验收失败时先查 Cloudflare 当前版本、流量、`/release.json` 和数据库状态。切回 Worker 不会撤销迁移。需要恢复时运行 `node installer.mjs unpack "$DIR" <编号>.bin`，在新建的 `.bin.restore` 目录获得明文 `schema.dump`、RPC 定义和权限等 `metadata.json`。按[恢复手册](playbooks/backup-and-recovery.md)先在隔离库验证，单独恢复 public RPC 和权限，妥善清理明文。安装器不会自动回灌或删库。

## 本机网页授权

**实验功能，尚未开放给普通用户。** 这是单文件安装器里的本机页面，适用于隔离账号验收。仍需在电脑上启动安装器并配置专用 OAuth 应用，无需创建 Git 仓库。现有 `/install` 仍是独立的 Git 部署流程。

### 验收准备

先完成[无仓库安装器](#无仓库安装器)的来源验证，使用同样的 Node、gh 和 Wrangler 环境。选用专用测试账号和空白项目。应用配置只放本机的受保护环境中，不提交、不打进安装器、不放到上游站点。**撤销 Supabase 授权可能影响该应用在同一组织的其他连接**，不要复用其他业务的应用。按需配置一种或两种模式。

| 平台 | 注册和本机环境变量 |
| --- | --- |
| [Cloudflare](https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/) | 使用授权码、S256 PKCE 和令牌端点认证 `none`，回调 `http://127.0.0.1:18647/oauth/cloudflare`。配置 `PP_CF_CLIENT_ID`。根据实际 OAuth scopes 清单填写 Workers Scripts 写入权限 ID 到 `PP_CF_WRITE_SCOPE`（新装）或只读权限 ID 到 `PP_CF_READ_SCOPE`（接管）。每次仅申请一项，两个入口共用应用时不要把写入设为必选。若无匹配权限或回调不被接受就停止。 |
| [Supabase](https://supabase.com/docs/guides/integrations/build-a-supabase-oauth-integration) | 回调 `http://127.0.0.1:18647/oauth/supabase`。使用支持单项目授权的独立应用。新装应用注册 `projects:read`、`database:write`，配置 `PP_SUPABASE_INSTALL_ID` 和 `PP_SUPABASE_INSTALL_SECRET`。接管应用只注册 `projects:read`，配置 `PP_SUPABASE_ADOPT_ID` 和 `PP_SUPABASE_ADOPT_SECRET`。项目选择仍在私测，缺少该能力时停止。 |

### 使用流程

1. 暂停其他部署，执行 `node installer.mjs web "$DIR"`，指定尚未创建的私有目录。打开终端给出的一次性本机地址，不转发链接或端口。安装器先核对正式推荐、附件摘要和来源证明。没有与推荐记录 `browser_install_sha256` 一致的包内 `install/palsproxy.sql` 时禁止新装。
2. 选择模式并授权目标 Cloudflare 账号和唯一 Supabase 项目。核对页面上的权限、账号 ID、Worker 名称、站点地址和项目。浏览器只访问本机和授权页面。令牌交换和云 API 请求由本机处理。OAuth 令牌仅驻留在本次进程中。
3. **新装**使用账号已开通的 `workers.dev` 子域。准备站点 GitHub 登录应用，回调为站点地址加 `/api/v1/auth/github/callback`。输入该应用的 ID、密钥和 Supabase 的 `sb_secret_` 运行密钥。预检会检查同名 Worker、项目状态、既有 PalsProxy schema 和 RPC，并执行 Wrangler dry-run。仍需自己确认这是专用空项目。核对版本和提交，确认后先保存 `instance.json` 和 `install.json`，再通过 Supabase 管理 API 执行已核对的初始化事务。校验 Data API 后发布 Worker，检查版本、流量和初始化状态。按页面链接打开新站，使用私有目录中 `install.json` 的 `SETUP_SECRET` 绑定所有者，加密备份该目录。
4. **接管**使用原站地址，支持原有自定义域名。检查已初始化的正式站点、现有密钥绑定、项目、登录设置和流量，确认时复核。仅在本机创建 `instance.json`，不会创建 Worker、更换密钥、执行 SQL、安装升级器或切换流量。保留原有恢复资料。后续面板升级仍需按[升级流程](#新装或升级)准备数据库凭据和证书。

### 中断与撤权

确认前可以取消。关闭标签页不会立即撤权，可在终端按 Ctrl+C。完成、取消、失败退出和 15 分钟会话超时会尝试撤销已获取的授权。已经确认的写入会先等待结果。若进程被强制关闭、回调中断或撤权未确认，请检查两家平台的应用授权并手动移除，核对旧令牌已失效。撤权不会删除上传的 Worker、运行密钥或数据。

如果确认后中断，保留新目录与原密钥，先核对 schema、迁移账本、RPC、Worker 版本和流量。网页安装不生成命令行的续跑标记。已写库时禁止重新初始化或自动删库，先在隔离环境按[恢复手册](playbooks/backup-and-recovery.md)核对可恢复性。

## 云端备份与迁移

**仅供隔离验收，尚未开放正式站点。** 适用于已部署的独立 Supabase 站点。所有者在自己控制的一次性云端任务里运行已核验的单文件安装器。无需站点代码仓库，无需让个人电脑一直在线。仍需自行准备受信任的任务环境，并人工确认每次升级。没有配置云端任务时继续使用[本地升级](#新装或升级)。

普通 Worker 无法运行原生数据库工具。面板和独立升级 Worker 都不持有迁移凭据或备份密钥。不要把真实站点配置传给上游 Actions、第三方共享任务、PR 或预览构建。上游预编译工作流只使用合成数据演练。

### 准备一次性任务

1. 暂停其他部署入口和自动补丁，确认原站已初始化、单版本承载全部流量，站点外保有原数据加密密钥及恢复资料。仅选择正式推荐中 `site_upgrade_from` 明确允许的兼容起点，Agent 保持不变。需要停写、旧版本不兼容或涉及基础设施变更时走专项维护。
2. 使用[核验过的安装器](#取得可信安装器)、对应 Wrangler、PostgreSQL 客户端和可运行 Linux 容器的专用 Docker 环境。预先拉取[恢复工具锁定的镜像](../tools/cloud-restore.mjs)。当前演练目标为 PostgreSQL 17，容器内数据和解包临时空间合计限 1 GiB。任务工作盘还需要容纳明文归档、密文与回读副本。使用受保护的临时盘，任务结束销毁，禁止缓存或上传工作目录。
3. 在面板所在 Cloudflare 账户创建独立私有 R2 桶，关闭 r2.dev，不绑定自定义域名，也不通过 Worker 对外提供对象。按恢复需求设置保留策略。提供独立的备份令牌，须能读取桶的公开访问设置、上传并下载对象。部署用 `CLOUDFLARE_API_TOKEN` 由任务秘密注入，不能与备份令牌复用。
4. 任务启动时从站点所有者的秘密管理器把以下文件挂载到 `$DIR`。目录权限 0700，文件 0600。任务应按站点串行执行，关闭自动重试。

| 文件 | 内容 |
| --- | --- |
| `instance.json`、`migration.env`、`supabase-ca.crt` | [原站升级配置](#新装或升级)，数据库连接必须匹配项目，使用直连或会话池及验证完整证书的 TLS |
| `backup.env` | 分两行设置 `SITE_BACKUP_BUCKET` 和 `SITE_BACKUP_TOKEN` |
| `backup.key` | 单独生成并在站外备份的随机 32 字节密钥，64 位小写十六进制。不得使用站点数据密钥。此模式不临时生成密钥 |

### 预检和确认

在任务里执行 `node installer.mjs cloud "$DIR"`。检查原站地址、当前与目标版本、部署提交、备份桶和迁移版本。预检不会写入 R2、数据库或 Worker。确认后从受保护的手动任务输入提供预检给出的 64 位计划摘要，再执行以下命令。

```sh
node installer.mjs cloud "$DIR" --apply "$PLAN_SHA256"
```

不得自动把预检输出传给下一步。摘要用于绑定站点配置、服务版本、目标包、备份桶、备份密钥、账本和 RPC，任务执行权限由所有者的云端环境控制。计划变化时重新预检。

安装器先锁定数据库升级会话，使用 `pg_dump` 备份业务 schema，另存公开 RPC 定义、归属和权限。加密后上传到 `site-upgrades/<编号>.bin`，再下载并在禁网临时容器实际恢复。它会核对完整迁移账本，以服务角色读取站点，检查有效所有者，并验证匿名和普通登录角色不能执行管理 RPC。**请在独立的私有记录中保留恢复点文件名和 SHA-256。**

恢复通过后才运行包内迁移和 RPC 安装。切流前再次读取 R2 对象，复查账本、权限、推荐和线上起点。上传回执丢失时只观察实际流量和版本，不重复发布。成功后还需检查登录、原订阅和 Agent 心跳。

若确认后中断，先查看服务版本、恢复点及数据库现状。迁移和 RPC 分属两个事务，前者可能已经提交。仅在明确尚未切换且原站兼容时重新预检。不要直接重复发布或覆盖数据库。站点不可用时按[站外恢复演练](playbooks/backup-and-recovery.md#云备份站外恢复演练)验证恢复点。

## 本地按版本发布

正式站点使用[推荐的稳定组合](versioning.md#选择渠道)。开发预览请使用独立数据库。在分离 HEAD 下使用上游生产清单时，给构建和部署命令都加 `--locked`。管理后台「站点设置 → 版本信息」可核对当前构建。

本节使用本地源码副本。可手动执行，或让[部署 Skill](../skills/palsproxy-deploy/SKILL.md)在同一台电脑上代办。

1. 按[本地环境准备](supabase-self-hosting.md#2-准备本地环境)安装 Node 24、仓库指定的 pnpm 和构建工具。在独立源码副本执行 `pnpm install --frozen-lockfile`，再[锁定推荐版本](#跟随稳定部署)并执行 `pnpm build`，用 `pnpm exec wrangler whoami` 核对账号。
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

## 浏览器新装与接管

**新账号尚未完成云端验收，目前没有开放浏览器新装的推荐版本。** 正式建站请先按[命令行指南](supabase-self-hosting.md)操作。下面是隔离验收和开放后的操作流程。

1. 在包含向导的可信面板打开 `/install`。先核对推荐的面板和 Agent。用自己的账号创建空白 Supabase 项目，确定一个未占用的 Worker 地址。填写完整 HTTPS 站点地址，把页面生成的回调地址复制到新建的 GitHub OAuth App。
2. 仅为新站生成恢复资料。下载的 `palsproxy-recovery.json` 是**明文**。把 `DATA_ENCRYPTION_KEY` 和 `SETUP_SECRET` 分别转存到密码管理器，核对后删除下载副本。已有站点必须保留原数据密钥。向导无需接收任何云账号密码、数据库连接串或 OAuth 密钥。
3. 通过向导打开 [Deploy to Cloudflare](https://developers.cloudflare.com/workers/platform/deploy-buttons/)，在自己账号创建独立仓库。核对新 Worker 名、`APP_ORIGIN`、`SUPABASE_URL` 和下节的五项 Worker Secrets。使用受保护的 `main`，关闭带秘密的预览构建，清空构建命令，部署命令填向导给出的 `pnpm site:install <40 位推荐部署提交>`。默认分支只提供部署工具，实际面板和 Agent 按推荐清单构建。若无法指定命令、目标 Worker 已存在或校验失败，停止并检查资源归属。不要改用默认部署命令重试。
4. 进入新站 `/install/site`。数据库未连通时，先核对项目地址、运行密钥和服务状态。**只有确认是新空项目**才勾选并下载校验过的 SQL。审阅后将完整文件放入该项目的 Supabase SQL Editor 执行一次。脚本在一个事务内安装迁移账本、权限和固定 RPC。发现已有同名 schema 或 RPC 会中止。若执行超时，先检查原事务和数据库，勿删表重试。
5. 看到 `PalsProxy ready` 后回到站点点「重新检查」。用初始化密钥绑定首位所有者，退出后重新登录，验证测试订阅，再移除 Worker 上的 `SETUP_SECRET`。关闭首次部署触发器，保管仓库、站点配置和数据库备份。若希望在站内更新，另行[配置独立构建](#配置独立构建)。

**接管旧站。** 先备份并核实原 Worker、路由、仓库改动、密钥、数据库、面板和 Agent。旧版本需先按[跟随稳定部署](#跟随稳定部署)手动升级一次，在原站打开 `/install/site` 并用原所有者账号进入「版本与更新」。已初始化的站点没有初始化 SQL 入口。面板会提示 D1、清单无法识别、构建配置缺失、Agent 更新未启用或没有验收路径等情况。数据库连接失败不能证明是空库。

## 首次安装

正式安装请按 [Supabase 自托管指南](supabase-self-hosting.md)锁定推荐组合。下方 Cloudflare 按钮创建的是默认分支副本，适合开发预览。预览请单独建库，用相同源码执行迁移，勿接入已有数据库。

1. 按 [Supabase 指南](supabase-self-hosting.md)准备账号和独立项目，使用按钮副本对应的源码安装数据库。如果只用按钮发布，本地可跳过构建 Agent 和 Wrangler 登录，保留安装依赖、生成密钥、数据库迁移和安装 RPC。确认 `rpc_installed` 为 true。Cloudflare 按钮不会为你创建 Supabase 项目或运行 PostgreSQL 迁移。
2. 确定站点地址，例如 `https://my-circle.<你的账号子域>.workers.dev`。也可以用 Cloudflare 同账号的空闲自定义域名。GitHub OAuth 回调地址为站点地址加 `/api/v1/auth/github/callback`。
3. 点击 [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/Revolution1/palsproxy)，选择 Git 和 Cloudflare 账号。填写 Worker 名、`APP_ORIGIN`（站点 HTTPS 地址，无尾斜杠）和 `SUPABASE_URL`（项目 HTTPS 地址，无路径）。保留 postgres、supabase_rpc、identity-preview 和 off。不要把数据库连接串填进项目 URL。
4. 将 install.json 中的 **SUPABASE_SECRET_KEY、DATA_ENCRYPTION_KEY、SETUP_SECRET、GITHUB_CLIENT_ID、GITHUB_CLIENT_SECRET** 分别填入同名 Worker Secrets。不要将秘密填入普通变量、仓库或构建命令。确认下表的构建和部署命令后发布。
5. 打开站点，用 SETUP_SECRET 初始化，按提示使用预定的 GitHub 账号完成所有者绑定。退出再登录，检查订阅下载。确认可重新登录后再移除 SETUP_SECRET。

如出现 D1 创建提示，请检查是否选中了旧版仓库。旧库不会自动迁移。已运行的 D1 实例需要先备份和转换数据，不要把空的 Supabase 项目直接绑定到旧站点。

## Fork 与已有实例

仅在希望通过自己的 Git 分支发布时才需要 Fork 或独立远端仓库。新实例先完成数据库初始化，在 Cloudflare 创建 Worker 并配置上述五个 Secrets。进入 Worker → Settings → Builds → GitHub，连接自己的仓库并只启用生产分支。构建令牌需要读取目标 Worker 设置、发布和所需的域名权限。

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

使用原有 Git 自动部署时，生产分支推送会触发 Worker 发布。仅更新 Agent 时保留面板、数据库和 RPC。升级面板时，请在推送前记录版本、备份 Supabase 和密钥，按[第 3 步](supabase-self-hosting.md#3-创建数据库和-rpc)应用目标版本的迁移并更新 RPC。发布脚本不持有数据库密码。验证登录、原订阅、Cron 和 Agent 心跳。只有旧 Worker 仍兼容当前 SQL 结构时才可单独回滚代码。恢复数据库前停止写入并核对增量。

## 查看升级状态

打开「管理后台 → 站点设置 → 版本信息 → 版本与更新」。仅站点所有者可操作。先核对当前面板、随附 Agent 与目标版本。检查推荐只会读取信息，普通成员不需要更换订阅链接。

| 页面状态或现象 | 下一步 |
| --- | --- |
| 已是推荐版本 | 保持原部署。推荐版本可能落后于 GitHub 上最新发布的版本 |
| 有推荐版本，但没有确认按钮 | 检查是否为支持的稳定 Supabase 站点、是否接通升级服务、当前起点是否已验收。未开放时按原部署方式手动升级 |
| 无法获取推荐 | 核对网络和推荐是否暂停。不要改用 Latest 或自行拼装组件 |
| 可以确认升级 | 核对影响及恢复方式后确认一次。任务开始后可关页，再打开同一页面查看回执。完成前保留原授权 |
| 运行中、失败或结果待核实 | 暂停其他发布，核对单版本流量和最近回执。按[独立升级服务](#异常与撤销)或[Git 构建](#失败与复核)分别处理。未经核实不要重复提交或覆盖数据库 |
| 显示发布通道 | 这是[上游站点发布策略](playbooks/deployment.md#个人站点试用)，与独立实例的自动补丁不同 |

升级完成后验证实际登录、原订阅下载和[服务器心跳](agent-usage.md#查看-agent-日志)。随附 Agent 版本只说明面板提供了哪个安装包。每台服务器的实际升级结果要看[逐台进度](versioning.md#查看逐台升级进度)。

## 站点所有者确认升级

**目前只在本地演练，尚未开放任何线上组合。** 如果已看到推荐版本却无法确认，先[按页面状态排查](#查看升级状态)。老站先按[跟随稳定部署](#跟随稳定部署)手动接入含此功能的稳定面板和部署工具。保留数据库、加密密钥、域名、登录设置和原订阅链接。使用 D1、预览版、自定义面板、无法确认起点或需要停写的站点继续走手动流程。

站点所有者打开「站点设置 → 版本信息 → 版本与更新」。核对当前版本、目标版本和影响，点一次「确认升级」即可关页，稍后回到同一页查看。执行前和关键写入前重新检查原授权。退出登录、撤销密钥或失去权限都会阻止后续受保护步骤。Agent 逐台切换另看服务器页面。

### 独立升级 Worker

**仅完成本地演练，云端尚未开放。** 新站可在 `install` 时一并接入。已经用[无仓库安装器](#无仓库安装器)部署受支持面板的站点，可在以下条件满足后接入。旧面板必须先手动升级到支持此流程的正式版。每个站点独立配置一次，后续由所有者在「版本与更新」逐次确认，或开启[自动补丁](#自动补丁)。这两种站内操作都无需电脑在线、个人 Git 仓库或 Deploy Hook。

仅接受明确开放的预编译面板升级。原 Agent、数据库、公开 RPC、基础设施和站点配置均须保持不变。涉及迁移、Agent 更新、缺少可复用的大文件或不符合已验证路径时，使用[完整安装器](#无仓库安装器)升级。已经是目标版本时，初次接入还要求线上 `deployment_commit` 与推荐部署提交相同。源码部署的本地提交可能与它不同。若预检拒绝，沿用原部署方式，不要手改版本信息。

从旧构建首次升级时，即使抓取代理源码相同，旧二进制内的提交标记也可能造成摘要不同。这时使用完整安装器，后续版本可复用摘要相同的资源。

#### 首次接入

先在隔离站点演练。不要连接上游站点。已有站点先完成未决任务，关闭定时更新和其他发布入口。已接入 Hook、上游发布通道或其他升级服务时停止，不能同时运行两种升级方式。

1. 用于安装的 Wrangler 登录和用于后续更新的令牌分开保管。按 [Cloudflare 令牌指南](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)创建独立令牌，只选择目标账号的 Workers Scripts 编辑权限。它能读取配置、上传版本并[切换流量](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/deployments/methods/create/)，也可能影响该账号的其他脚本。不愿授予这项长期权限时，直接用不带 `--with-updater` 的安装器逐次升级。
2. 完成[新装或升级](#新装或升级)的准备工作。用密码管理器注入 `PP_UPDATER_DEPLOY_TOKEN` 或在本机 Bash 关闭命令跟踪后逐行执行下列预检。输入令牌时终端不会回显。不要将值写入命令历史、实例文件、面板或聊天。

```bash
set +x
read -rsp 'Updater token: ' PP_UPDATER_DEPLOY_TOKEN
echo
action=install  # 已有站点改用 upgrade
PP_UPDATER_DEPLOY_TOKEN="$PP_UPDATER_DEPLOY_TOKEN" node installer.mjs "$action" "$DIR" --with-updater
```

3. 核对本地账号配置，以及预检显示的面板、目标版本与 `<面板名>-updater`。只有预检成功后，才在上一条命令末尾追加 `--apply <完整部署提交>` 再执行。执行结束、报错或取消时都要运行 `unset PP_UPDATER_DEPLOY_TOKEN`。已是目标版本的站点只接入升级服务，跳过备份、迁移和首次安装密钥读取。
4. 安装器先确认面板健康，再发布无公开路由的升级 Worker，自动生成本站的随机回执密钥并配置双向[服务绑定](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)。升级 Worker 只接收 `DEPLOY_TOKEN` 与 `SITE_UPGRADE_TOKEN` 两项秘密。面板为接入绑定重新发布同版本，只增补 `SITE_UPGRADE_TOKEN`。完成后核对两端绑定、密钥名称和单版本流量。
5. 新站绑定所有者后打开「版本与更新」。默认逐次确认，选择每日维护窗口并保存后才授权持续更新。可以关页查看后续结果。单次任务在切流前仍需有效登录或 API Key，定时任务按保存的所有者授权执行。没有允许的升级路径时保持现有版本。

#### 异常与撤销

- 同名升级 Worker 已存在时安装器不会接管。接入中断后先检查两个 Worker 的版本和流量、面板的 `SITE_UPDATER`、升级服务的 `PANEL` 和双方回执密钥名称。面板已发布时不要重复新装。若两端已接通，核实站内状态即可。若仅创建了升级服务，先撤销其专用令牌，确认无调用、无绑定且确为本次新建的孤立资源后清理。保留原面板并完成所有者绑定，再通过 `node installer.mjs upgrade "$DIR" --with-updater` 流程接入。不要自动删除同名资源。

- 新版连续三次健康检查失败时，只在本次部署仍独占流量且部署记录未变化的条件下尝试[切回原版本](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)。不会修改数据库或强制覆盖别的部署。切回后核对原链接、登录、节点心跳。
- 结果不明时禁止再次升级。先查看 Cloudflare Deployments，核对版本、流量和任务编号。进入待核实状态满 90 秒后刷新页面，会比对实际部署及站点响应，只修正回执。分流、出现第三个版本或凭据失效时继续暂停。若站点无法打开，可直接在 Cloudflare 核对并回退到兼容的旧版本，再刷新状态。
- 紧急停用时先撤销 `DEPLOY_TOKEN`，已提交的请求仍需核实结果。日常移除时先完成所有回执，再解绑 `SITE_UPDATER`，撤销独立令牌及回执密钥。不要在任务未完成时删除 Durable Object。

### 配置独立构建

仅限已隔离的自托管站点。先在非生产环境演练下列配置。上游生产分支继续使用原发布流程。

1. 仅允许信任的维护者写入本站部署仓库和受保护分支，关闭所有带秘密的预览构建。安装时的本站清单和部署程序在同一提交。该提交必须与当前面板记录的 `deployment_commit` 一致。更新部署程序时重新手动对齐。关闭旧的自动部署路径，避免推送重放旧清单。
2. 在 [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) 设置站点分支。使用 Node 24、仓库锁定的 pnpm 和冻结依赖。只用 `pnpm site:upgrade` 作为部署命令。不要串接默认 Wrangler 发布命令。构建需有 Git、tar、与服务端兼容的 pg_dump 和 pg_restore，并可用 TLS 连接目标项目。缺工具、无法隔离密钥或超出构建时限时保留手动流程。
3. 配置下表的变量及秘密。建立指向同一分支的 [Deploy Hook](https://developers.cloudflare.com/workers/ci-cd/builds/deploy-hooks/)。Hook 返回的编号必须与当前构建的 `WORKERS_CI_BUILD_UUID` 一致。普通推送、重试旧构建、合并到已有排队任务或收不到 Hook 回执都不会授权部署。

按分支构建时，Cloudflare 可能把分支名写入 `WORKERS_CI_COMMIT_SHA`。安装和升级工具会核对分支及构建编号，并锁定实际检出的 Git 提交。构建期间更换提交或提供冲突的 SHA 都会中止操作。请勿手工覆盖这些内置变量。

| 位置 | 配置 |
| --- | --- |
| Worker Secret | `SITE_UPGRADE_HOOK` 只放本站 Hook URL，`SITE_UPGRADE_TOKEN` 使用本站独有的 32 随机字节小写十六进制 |
| 构建变量 | `INSTANCE_BRANCH`、`INSTANCE_NAME`、`INSTANCE_ORIGIN`、`INSTANCE_SUPABASE_URL`，与已连接站点一致。不可使用上游的 production 分支。不要添加登录或实例开关覆盖项 |
| 构建凭据 | 同一 `SITE_UPGRADE_TOKEN`，本站 Cloudflare 账户与构建令牌需能读取该 Worker 设置和部署、发布 Worker、读写独立私有备份桶。构建时必须可用 `CLOUDFLARE_ACCOUNT_ID` 与 `CLOUDFLARE_API_TOKEN` |
| 面板升级的构建秘密 | `SITE_DATABASE_URL` 为同项目的 Supabase 直连或 Session pooler，端口 5432，库 postgres，无查询参数。`SITE_DATABASE_CA` 为 PEM 内容，`SITE_DATABASE_SCHEMA` 默认 palsproxy。仅支持标准公开函数 palsproxy_identity_v1。迁移角色需要管理所选 schema、RPC 并能验证 service_role |
| 备份 | `SITE_BACKUP_BUCKET` 使用独立私有 R2 桶，`SITE_BACKUP_KEY` 使用另一份随机 32 字节小写十六进制密钥。把它与原数据加密密钥在站点外分别保管，设置备份保留策略。数据库和备份凭据不得写入 Worker、网页或 Git |

构建读取已确认的生产清单原文，不改 Git 中的本站清单。回到手动部署前先按实际服务版本对齐清单。部署脚本核对正式标签、附件、工具提交和推荐记录，打包后先做 Wrangler dry run。面板升级只在迁移账本或 RPC 有差异时备份和写入，备份含业务 schema、账本、公开 RPC 定义、归属与授权信息。核对服务角色和公开调用权限后才切换。只更新 Agent 时不连接迁移数据库。最终核对 Cloudflare 的单一 100% 流量版本、站点初始化状态、面板、API、随附 Agent 和清单摘要。

### 失败与复核

- 失败时先看任务中的原因和处理提示。例如 `database_ca` 表示构建缺少数据库根证书，`migration_history` 表示迁移账本与目标文件不一致。构建与站点之间只传固定的原因码。若回执本身无法送达，先检查构建记录，不要上传凭据或原始输出。
- 任务占用本站唯一的持久槽位，授权有效期 30 分钟。未被认领的任务过期后可重新确认。已认领且缺少结果时暂停，查看 Workers Builds 记录和[实际流量](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/deployments/methods/list/)。核对数据库和切流结果，勿凭构建进程退出码判断。
- 迁移与 RPC 分别提交。旧版仍正常且构建已明确失败时，排除故障后重新确认。下一次从现有账本和函数归属开始检查。每次写入前核对独立备份。记录恢复点的任务编号和 SHA-256，重新确认会替换上次页面回执。
- 显示「结果待核实」时，先确认原构建已结束。给受保护分支的下一次构建临时设置 `SITE_RECONCILE_ID` 为页面上的任务编号，运行同一命令后移除。该模式只验证现状和补回执，不部署或迁移。混合流量、版本不符或检查失败时继续暂停。站点不可用时从 Cloudflare 站外排查，仅在旧 Worker 仍兼容且有回退授权时手动切回。禁止自动还原旧库。
- 从私有桶取回 `site-upgrades/<任务编号>.bin`。在站点外的私有目录用 `SITE_BACKUP_KEY` 环境秘密运行 `node /path/to/tools/site-backup.mjs <备份文件> <SHA-256>`。校验后从新目录取得 `schema.dump` 和 `metadata.json`。仅在隔离库用 pg_restore 恢复并单独核对 RPC、权限与密钥。处理后安全清理明文文件。备份不得进入 Git 或公开附件。

## 自动补丁

**仍待云端验收，默认关闭。** 站点接入[独立升级 Worker](#独立升级-worker)或[独立构建](#配置独立构建)后，所有者在「版本与更新」单独选择每天一小时的 UTC 维护窗口。例如 UTC 18 点对应北京时间次日 02:00 至 03:00。选择后先查看按站点时区换算的下次检查时间，点「保存设置」才生效。调度按 UTC 固定，夏令时可能改变当地时间。保存后关页或退出登录不影响持续授权。选择关闭即可撤销后续调度，已切换的版本不会自动降级。

- 站点通过 [Durable Object 定时器](https://developers.cloudflare.com/durable-objects/api/alarms/)检查当前推荐。只允许已明确验收的起点、同一主次版本内更高的正式补丁、完全相同的 Agent。单有推荐或一键升级授权不够。无仓库升级还要求独立更新包的来源和目标清单、包摘要均获核准。升级服务在准备版本和切换流量前分别复核推荐、补丁资格和包摘要。
- 构建认领和切流前检查维护窗口、授权版本及原所有者身份。需要迁移或修改 RPC 时停止，交回所有者处理。数据库检查只读。切流后的验证可能在窗口结束后完成。
- 有未完成、失败或结果不明的任务时不再自动发起。先核对最近回执和线上版本，按上节恢复流程处理。没有可用路径时保持当前部署。

## 跟随稳定部署

已识别的自托管站点由 Worker 自动读取推荐记录，只有站点所有者会在「管理后台」旁看到适用的新版本提示。点击提示进入「版本与更新」，以页面核实的升级计划为准。「站点设置 → 版本信息」可重新检查。检查失败不会更改站点。首次安装、未识别的构建以及非所有者管理员在版本卡片中仍可手动点击「检查推荐版本」。点击后浏览器从 GitHub 获取[推荐记录](../pp.recommended.json)，不附带登录凭据或 Referer，浏览器跨域请求可能带本站 Origin。检查不会创建站点、更新数据库或切换版本。预览版、自定义构建和无法识别的起点需要先核对实际部署。

以下命令只用于本地源码和 Git 构建方式。在装有当前部署工具的独立副本中执行。无仓库用户直接使用[单文件安装器](#新装或升级)，无需创建 `pp.site.lock.json`。第一条不会改写本站清单。核对输出的面板、Agent、完整生产提交和清单 SHA-256 后，使用同一提交固定目标。

```bash
pnpm deployment:prepare --follow recommended --check || exit 1
printf '已核对的生产提交 '
read -r deployment
pnpm deployment:prepare --follow "$deployment" || exit 1
cat pp.site.lock.json
```

确认内容后，只在本站仓库提交 `pp.site.lock.json`。本地执行 `pnpm build` 和 `pnpm run deploy --instance "$DIR/instance.json"` 预检。使用 Workers Builds 的站点需在推送到构建分支前完成备份、迁移和 RPC 准备。不要将本站文件提交到上游。

- `--follow recommended` 可直接写入推荐组合，旧命令 `--follow production` 也会选用已验收的推荐记录。推荐暂停时二者均停止。全长提交只接受记录中未撤回的生产清单。
- 同步保留上游清单原始字节。首次跟随还没有本站清单，必须单独核对现网。后续同步检查上次锁定的起点。实际部署再次核对推荐记录、清单摘要、正式组件和本站运行中的面板、API、Agent。断网或被撤回时保留原站点。没有本站清单的旧脚本及直接跟随生产分支的流程不参与这项检查。
- 错过版本时，只允许原始起点、明确验收过的额外起点和同一目标重试。跨版只能跳过中间面板，Agent 必须不变，SQL 迁移仍需依次执行。没有直达路径时，可按记录中的已验收组合分段更新，每步都要验证。找不到安全路径时保留原版，不要手改 `from` 或安装已撤回的版本。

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
