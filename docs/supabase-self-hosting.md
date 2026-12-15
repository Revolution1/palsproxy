# 用 Cloudflare Workers 和 Supabase 自托管 PalsProxy

适用于新建独立站点。以下示例使用 `panel.example.org` 和 GitHub 登录。你需要 Cloudflare 账号、Supabase 项目、GitHub 账号和一台能运行部署命令的电脑。发布后电脑可以关机。只有托管代理节点时才需要 Linux 服务器。

下文的本地配置示例使用自定义域名。使用[部署按钮](self-hosting.md#首次安装)或[部署 Skill](../skills/palsproxy-deploy/SKILL.md)也可以选择账号下的 workers.dev 地址。选定后，全文使用同一个站点地址，包括 OAuth 回调。

已有 D1 数据的站点请先停在这里。下面的迁移命令只创建或升级 PostgreSQL 结构，**不会搬运 D1 数据**。直接切换会得到空站点。已有站点请先备份并演练数据转换，参考[生产迁移记录](records/2026-12-15-supabase-production.md)。

## 1. 申请账号并准备域名

| 服务 | 要做什么 | 保存什么 |
| --- | --- | --- |
| [Cloudflare](https://dash.cloudflare.com/sign-up) | 添加自己的域名，按提示在注册商更新 NS，等区域变为 Active。开通 Workers，选一个未占用的[自定义域名](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)，避免与已有 CNAME 或 Worker 冲突 | Account ID、站点地址 |
| [Supabase](https://supabase.com/dashboard) | 创建组织和独立项目，选择区域，生成并保存数据库密码。创建前检查套餐与费用。等待项目就绪 | 项目 URL、数据库连接串、CA 证书、服务端密钥 |
| [GitHub OAuth App](https://github.com/settings/applications/new) | 填应用名称，Homepage URL 填 `https://panel.example.org`，Authorization callback URL 填 `https://panel.example.org/api/v1/auth/github/callback`。注册后生成 Client secret | Client ID 和 Client secret |

在 Supabase 项目中分别获取以下配置。

- 打开 **Connect**，复制项目 URL 和 [Postgres 连接 URI](https://supabase.com/docs/guides/database/connecting-to-postgres)。优先使用 Direct connection，只有 IPv4 时选 Session pooler。保留面板给出的用户名、主机、端口和数据库名。把密码占位符换成经过 URL 编码的数据库密码。
- 在数据库设置的 SSL 配置中下载服务器根证书，保存为 `supabase-ca.crt`。迁移工具会校验证书和主机名。
- 在 **Settings → API Keys** 创建 [Secret key](https://supabase.com/docs/guides/api/api-keys)，必须以 `sb_secret_` 开头。旧版 service_role JWT 和 publishable key 都无法通过本项目的校验。保持 Data API 开启并允许访问 public 下的 RPC，业务 schema 无需公开。

## 2. 准备本地环境

安装 Git、Node.js 24 或更高版本、package.json 指定的 pnpm、[Go 工具链](../apps/agent/go.mod)、Bash、tar 和 sha256sum 或 shasum。以下命令在 macOS 或 Linux 的同一个终端运行。

```bash
git clone https://github.com/Revolution1/palsproxy.git
cd palsproxy
pnpm install --frozen-lockfile
pnpm build
pnpm exec wrangler login
pnpm exec wrangler whoami
```

核对 Account ID。为这个实例创建独立私有目录，下面的初始化命令只运行一次。若目录已存在，请检查原文件或换新目录。

```bash
umask 077
DIR="$HOME/.palsproxy-panel"
mkdir -m 700 "$DIR" && node - "$DIR" <<'JS'
const fs = require('node:fs')
const random = () => require('node:crypto').randomBytes(32).toString('hex')
const save = (name, data) => fs.writeFileSync(process.argv[2]+'/'+name, data, { flag:'wx', mode:0o600 })
save('migration.env', 'DATABASE_URL=\n')
save('worker.json', JSON.stringify({
  SETUP_SECRET: random(), DATA_ENCRYPTION_KEY: random(),
  SUPABASE_SECRET_KEY: '', GITHUB_CLIENT_ID: '', GITHUB_CLIENT_SECRET: ''
}, null, 2))
JS
```

用本地编辑器填写 `migration.env` 的 DATABASE_URL 和 `worker.json` 中三个空值。把 CA 证书放到同一目录。数据库密码和连接串仅在迁移时使用，Worker 只接收 worker.json。将文件加密备份，勿发到聊天、提交到 Git 或放入前端。丢失 DATA_ENCRYPTION_KEY 会导致已有密文无法解密。

## 3. 创建数据库和 RPC

```bash
node apps/worker/tools/postgres-migrate.ts --schema palsproxy --supabase-identity-function palsproxy_identity_v1
node apps/worker/tools/postgres-migrate.ts --schema palsproxy --supabase-identity-function palsproxy_identity_v1 --env-file "$DIR/migration.env" --apply
```

第一条离线列出迁移计划。确认目标项目后执行第二条，检查输出中 `mode` 为 `applied`、`rpc_installed` 为 true。连接失败先检查网络、密码编码和 CA 文件。不要关闭 TLS 校验。

## 4. 发布 Worker

**一键发布**可直接转到[部署按钮填写说明](self-hosting.md#首次安装)，使用前面准备的项目 URL 和五个密钥，完成后跳到第 5 步。按钮会创建仓库副本并发布 Worker，不需要重复运行下面的本地命令。

**本地发布**适用于不需要自动部署的站点。

```bash
CFG=apps/worker/wrangler.supabase.local.jsonc
cp -n apps/worker/wrangler.supabase.example.jsonc "$CFG"
```

编辑这个副本，保持它在 apps/worker 目录，确保相对路径正确。

| 配置 | 示例或取值 |
| --- | --- |
| name | 账号内唯一的 Worker 名称，例如 palsproxy-circle |
| account_id | wrangler whoami 显示的 Account ID |
| routes[0].pattern | panel.example.org，只填主机名，保留 custom_domain 为 true |
| vars.APP_ORIGIN | https://panel.example.org，末尾不加斜杠 |
| vars.SUPABASE_URL | https://你的项目编号.supabase.co，末尾不加路径 |

保留模板中的 `DATABASE_PROVIDER=postgres`、`POSTGRES_FEATURE_SET=identity-preview`、`DATABASE_WRITE_BUDGET_MODE=off`、RPC 名称、Durable Object 和定时任务。这里的 off 仅关闭应用的 D1 写入预算。Cloudflare 和 Supabase 各自仍有套餐限制。默认不限制 Agent 数量。如需限制，把 DATABASE_LIMITS_JSON 设为 JSON 字符串，例如 `{"agent_limit":10}`。

[Supabase 套餐](https://supabase.com/pricing)列出的 API 请求次数不限。Free 仍有 500 MB 数据库容量、5 GB 常规出站流量和共享计算资源限制。关注数据库大小和出站流量，保留历史清理任务。

```bash
pnpm exec wrangler deploy --config "$CFG" --dry-run
pnpm exec wrangler deploy --config "$CFG" --secrets-file "$DIR/worker.json"
```

第一条只预检打包。确认目标账号和域名后再运行第二条。等待域名和 HTTPS 证书生效。两条发布路径只选一条，避免重复部署。

## 5. 初始化和验证

把命令里的域名换成自己的。

```bash
node skills/palsproxy-deploy/scripts/verify.mjs https://panel.example.org github
```

新站点应显示 `Setup required`。打开站点，在初始化页面使用 worker.json 中的 SETUP_SECRET，初始化邮箱填写 GitHub 已验证的主邮箱，用对应账号绑定首位所有者。退出再登录，重新运行检查并创建一份订阅，确认客户端可以下载。若登录回调失败，逐字比对 GitHub 回调地址、APP_ORIGIN 和浏览器地址。若提示数据库不可用，核对项目是否运行、密钥所属项目和 RPC 安装结果。

可选的[自建服务器接入](self-hosting.md#linux-agent-安装包)需要单独配对。面板域名的 HTTPS 证书只用于面板，节点自动域名和 ACME 还需[单独配置](deployment.md#站点托管-dns-配置)。

## 6. 后续升级

按钮安装的站点按[自动发布说明](self-hosting.md#升级与恢复)升级。使用本地发布时，备份数据库并确认可恢复，保留原目录、密钥、域名和 schema。重新打开终端后，在仓库根目录重新设置 `DIR="$HOME/.palsproxy-panel"` 和 `CFG=apps/worker/wrangler.supabase.local.jsonc`。切换到目标代码版本，重新安装依赖并构建，按第 3 步检查和执行迁移，再核对新模板与本地副本的差异。复用原 Worker，执行第 4 步预检后用 `pnpm exec wrangler deploy --config "$CFG"` 发布，保留已有 Secrets。重新验证登录与原订阅。若接入 Workers Builds，先手动完成 PostgreSQL 迁移，构建脚本只继承已接入的 Supabase Worker 设置。
