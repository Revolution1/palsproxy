# 用 Cloudflare Workers 和 Supabase 自托管 PalsProxy

[浏览器新装与旧站接管](self-hosting.md#浏览器新装与接管)仍待新账号云端验收。以下命令行流程适用于新建独立站点。以下示例使用 `panel.example.org` 和 GitHub 登录。你需要 Cloudflare 账号、Supabase 项目、GitHub 账号和一台能运行部署命令的电脑。发布后电脑可以关机。只有托管代理节点时才需要 Linux 服务器。

首次建议用账号下的 `https://<Worker 名>.<账号子域>.workers.dev`。将全文示例站点地址替换为同一个 HTTPS 地址。也可用同一账号托管的空闲自定义域名。v0.1.0 在新云账号上的完整安装流程、真实 OAuth 和免费额度下的负载尚待实测。模板使用四条 Cron，先核对账号剩余名额和 [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)。检查 [Supabase 套餐和配额](https://supabase.com/pricing)，尤其是出站流量和数据库容量。

已有 D1 数据的站点请先停在这里。下面的迁移命令只创建或升级 PostgreSQL 结构，**不会搬运 D1 数据**。直接切换会得到空站点。已有站点请先备份并演练数据转换。

## 1. 申请账号并准备域名

| 服务 | 要做什么 | 保存什么 |
| --- | --- | --- |
| [Cloudflare](https://dash.cloudflare.com/sign-up) | 开通 Workers，确认账号子域名。仅自定义域名需要添加域名、更新 NS，等区域变为 Active，选择未占用的[自定义域名](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)，避免与已有 CNAME 或 Worker 冲突 | Account ID、站点地址 |
| [Supabase](https://supabase.com/dashboard) | 创建组织和独立项目，选择区域，生成并保存数据库密码。创建前检查套餐与费用。等待项目就绪 | 项目 URL、数据库连接串、CA 证书、服务端密钥 |
| [GitHub OAuth App](https://github.com/settings/applications/new) | 填应用名称，Homepage URL 填 `https://panel.example.org`，Authorization callback URL 填 `https://panel.example.org/api/v1/auth/github/callback`。注册后生成 Client secret | Client ID 和 Client secret |

在 Supabase 项目中分别获取以下配置。

- 打开 **Connect**，复制项目 URL 和 [Postgres 连接 URI](https://supabase.com/docs/guides/database/connecting-to-postgres)。优先使用 Direct connection，只有 IPv4 时选 Session pooler。保留面板给出的用户名、主机、端口和数据库名。把密码占位符换成经过 URL 编码的数据库密码。
- 在数据库设置的 SSL 配置中下载服务器根证书，保存为 `supabase-ca.crt`。迁移工具会校验证书和主机名。
- 在 **Settings → API Keys** 创建 [Secret key](https://supabase.com/docs/guides/api/api-keys)，必须以 `sb_secret_` 开头。旧版 service_role JWT 和 publishable key 都无法通过本项目的校验。保持 Data API 开启并允许访问 public 下的 RPC，业务 schema 无需公开。

## 2. 准备本地环境

安装 Git、Node.js 24 或更高版本、package.json 指定的 pnpm、[Go 工具链](../apps/agent/go.mod)、Bash、tar 和 sha256sum 或 shasum。以下命令在 macOS 或 Linux 的同一个终端运行。下例仅用于独立实例。新装默认选择[推荐记录](../pp.recommended.json)中的面板和 Agent。下列命令只在本地新建的独立副本执行，保留默认分支提供的部署工具。构建时从已锁定的正式提交取面板和 Agent。若推荐暂停或无法读取记录，先停止。

```bash
git clone https://github.com/Revolution1/palsproxy.git || exit 1
cd palsproxy || exit 1
pnpm install --frozen-lockfile || exit 1
pnpm deployment:prepare --follow recommended || exit 1
cat pp.site.lock.json
```

核对上一步的清单和来源后，仅在新副本本地提交选定的组合，无需向上游推送。构建会准备对应版本的数据库工具。

```bash
git add pp.site.lock.json
git commit -m "Pin the reviewed site deployment" -- pp.site.lock.json || exit 1
pnpm build || exit 1
pnpm exec wrangler login
pnpm exec wrangler whoami
```

核对 Account ID。为这个实例创建独立私有目录，下面的初始化命令只运行一次。若目录已存在，请检查原文件或换新目录。

```bash
DIR="$HOME/.palsproxy-panel"
node skills/palsproxy-deploy/scripts/init-instance.mjs "$DIR" github
```

默认用 GitHub 登录。只用密码时将最后的 `github` 改成 `password`，两种都开用 `both`。密码模式需要实测目标套餐 CPU 预算。脚本创建权限 0700 的目录和三份 0600 文件。用本地编辑器填写空值，不要把内容发到聊天或工单。

| 文件 | 需要填写的内容 |
| --- | --- |
| `migration.env` | 仅填 DATABASE_URL。数据库连接串只在迁移时使用 |
| `supabase-ca.crt` | 自行把下载的服务器根证书放到此处 |
| `instance.json` | CLOUDFLARE_ACCOUNT_ID、INSTANCE_NAME、INSTANCE_ORIGIN、INSTANCE_SUPABASE_URL。网址均不带路径或尾斜杠。项目引用为 20 位小写字母或数字 |
| `install.json` | SUPABASE_SECRET_KEY，启用 GitHub 时再填 GITHUB_CLIENT_ID 和 GITHUB_CLIENT_SECRET。保留新生成的 SETUP_SECRET 和 DATA_ENCRYPTION_KEY |

把这个目录加密备份。丢失 DATA_ENCRYPTION_KEY 会导致已加密数据无法读取。不要用另一个项目的密钥，也不要在升级时重新生成。实例字段均为字符串，可用选项见[接管说明](../skills/palsproxy-deploy/references/maintenance.md)。

## 3. 创建数据库和 RPC

```bash
PANEL=work/agent-panel-$(node -p "require('./pp.site.lock.json').panel.commit")
node "$PANEL/apps/worker/tools/postgres-migrate.ts" --schema palsproxy --supabase-identity-function palsproxy_identity_v1
node "$PANEL/apps/worker/tools/postgres-migrate.ts" --schema palsproxy --supabase-identity-function palsproxy_identity_v1 --env-file "$DIR/migration.env" --apply
```

第一条离线列出这一版本的全部迁移，不会查询目标库的待执行差异。确认目标项目后执行第二条，检查输出中 `mode` 为 `applied`、`rpc_installed` 为 true。连接失败先检查网络、密码编码和 CA 文件。不要关闭 TLS 校验。

## 4. 发布 Worker

首次用本地命令发布。若已选择[在 Cloudflare 页面发布](self-hosting.md#首次安装)，完成数据库步骤后走该入口，跳到第 5 步，不重复本节。

```bash
pnpm run deploy --instance "$DIR/instance.json" --install-secrets "$DIR/install.json"
```

上面的命令只检查文件格式并打包，无法验证 API 密钥、数据库连通性、实际额度或域名归属。核对账号、域名、项目、登录方式、密钥备份及 Worker 名称，确认全新实例后才执行下面的命令。脚本会先检查同名 Worker，已有实例会拒绝首次密钥覆盖。

```bash
pnpm run deploy --instance "$DIR/instance.json" --install-secrets "$DIR/install.json" --apply
```

等待 HTTPS 生效。手动、部署 Skill 和 Workers Builds 均使用根目录发布脚本，由脚本填写本次构建的 Agent 版本和 Worker 版本元数据。直接发布模板会漏掉构建生成的绑定。不要将数据库密码交给 Worker。需要限制节点数时，可在 Worker 的 DATABASE_LIMITS_JSON 中配置 `{"agent_limit":10}`，默认没有应用层配对上限。

## 5. 初始化和验证

把命令里的域名换成自己的。

```bash
node skills/palsproxy-deploy/scripts/verify.mjs https://panel.example.org github
```

新站点应显示 `Setup required`。打开站点，在初始化页面使用 install.json 中的 SETUP_SECRET，初始化邮箱填写 GitHub 已验证的主邮箱，用对应账号绑定首位所有者。退出再登录，重新运行检查并创建一份订阅，确认客户端可以下载。若登录回调失败，逐字比对 GitHub 回调地址、APP_ORIGIN 和浏览器地址。若提示数据库不可用，核对项目是否运行、密钥所属项目和 RPC 安装结果。

可选的[自建服务器接入](self-hosting.md#linux-agent-安装包)需要单独配对。面板域名的 HTTPS 证书只用于面板，节点自动域名和 ACME 还需[单独配置](deployment.md#站点托管-dns-配置)。

重新登录成功后，从 Worker Secrets 移除 SETUP_SECRET。再用一个普通成员验证私有来源默认不可见，分享后可以订阅，撤销后旧链接无法继续交付该来源。完整构建的验证脚本还会下载并校验 Agent 源码，检查版本元数据和 Agent 版本绑定。用密码登录或同时启用两种方式时，把命令末尾的 `github` 换成相应模式。

## 6. 后续升级

[自动发布](self-hosting.md#升级与恢复)必须在推送前完成数据库准备。本地升级先检查是否有其他自动触发器，记录原版本，备份数据库与加密密钥并确认可恢复。按[跟随稳定部署](self-hosting.md#跟随稳定部署)核对并固定目标，执行 `pnpm install --frozen-lockfile` 和 `pnpm build`。恢复原 DIR，按第 3 步用相同 schema 和 RPC 名迁移。保留原项目和域名。

引入批量读取的面板依赖 RPC 的 `read_batch` 操作。即使没有待执行的表迁移，也要先用目标版本的迁移工具重新安装同名函数，确认 `rpc_installed` 为 true 后再升级面板。新函数保留原有单次读取，旧面板可以继续工作。

```bash
DIR="$HOME/.palsproxy-panel"
pnpm run deploy --instance "$DIR/instance.json"
```

升级预检需要 Wrangler 登录或 CLOUDFLARE_API_TOKEN，以只读方式核对账号下现有 Worker 的绑定。检查输出中的变更字段、登录修订、脚本开关和 Agent 升级范围。保留非模板普通变量及已有 Secrets，另行核对路由、触发器和自定义资源绑定。更改登录方式前保留所有者可用的登录路径，并提高 INSTANCE_AUTH_REVISION。新增 GitHub 登录时提前配置 OAuth Secrets。不要再次传入 install.json。

```bash
pnpm run deploy --instance "$DIR/instance.json" --apply
```

重复第 5 步，验证原订阅和节点心跳。回滚前检查目标 Worker 是否兼容现有数据库。需要恢复数据库时，先停止写入并确认增量处理方式。
