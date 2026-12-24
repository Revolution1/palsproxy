<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/png/lockup-horizontal-white-1024.png">
    <img alt="PalsProxy" src="assets/brand/png/lockup-horizontal-black-1024.png" width="320" height="85">
  </picture>
</h1>

PalsProxy 是一个自托管的代理面板，可以聚合已有订阅，也可以在自己的服务器上配置节点、查看运行状态和统计成员流量。

**在 Cloudflare Workers 和 Supabase 的免费额度内，面板托管费为 0。** 使用默认的 `workers.dev` 地址，无需为面板单独租 VPS 或购买域名。上游订阅和自建节点的费用另计。

比如，你有一份机场订阅，朋友有一台自建服务器。把两边的节点加到 PalsProxy 后，你们就能各自挑选节点、设置分流规则，再把生成的订阅导入 Clash/Mihomo、sing-box 或 Surge。

新添加的来源默认仅自己可见。你可以选择分享给指定分组或整个朋友圈。

[收到邀请](#已经收到朋友的邀请) · [首次部署](#首次部署) · [接入自建服务器](#接入自建服务器) · [升级已有站点](#升级已有站点)

<table>
  <tr>
    <td align="center" valign="top" width="33%">
      订阅聚合<br>
      <a href="assets/screenshots/source-library.png"><img src="assets/screenshots/source-library.png" alt="在来源库选择朋友分享的香港订阅和自己的东京、大阪服务器" width="100%"></a>
    </td>
    <td align="center" valign="top" width="33%">
      服务分流<br>
      <a href="assets/screenshots/service-routing.png"><img src="assets/screenshots/service-routing.png" alt="为 Netflix 选择日本节点，为 YouTube 选择香港节点" width="100%"></a>
    </td>
    <td align="center" valign="top" width="33%">
      客户端格式<br>
      <a href="assets/screenshots/client-formats.png"><img src="assets/screenshots/client-formats.png" alt="在我的订阅中切换客户端格式" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      代理入口<br>
      <a href="assets/screenshots/proxy-endpoints.png"><img src="assets/screenshots/proxy-endpoints.png" alt="东京服务器上的 Trojan、TUIC 和 Hysteria 2 入口" width="100%"></a>
    </td>
    <td align="center" valign="top" width="33%">
      运行监控<br>
      <a href="assets/screenshots/server-resources.png"><img src="assets/screenshots/server-resources.png" alt="东京服务器最近一小时的 CPU 和内存使用率" width="100%"></a>
    </td>
    <td align="center" valign="top" width="33%">
      成员流量<br>
      <a href="assets/screenshots/member-traffic.png"><img src="assets/screenshots/member-traffic.png" alt="按时间、入口和成员筛选上传与下载量" width="100%"></a>
    </td>
  </tr>
</table>

*点击截图可查看原图。成员、服务器、运行状态和流量均为本地演示数据。*

## 功能对比

| 使用场景 | PalsProxy | Sub-Store | Xboard |
| --- | --- | --- | --- |
| **部署与费用** | [Cloudflare + Supabase](#首次部署)，免费额度内无需支付面板托管费 | 可在[代理客户端内运行](https://sub-store-org.github.io/doc/guide/getting-started)，也可自托管后端 | 可在自己的服务器上用 [Docker Compose](https://github.com/cedar2025/Xboard#readme) 部署 |
| 订阅来源 | [合并上游订阅、朋友分享的线路和自建节点](docs/source-library.md) | 将多个订阅合并成[组合订阅](https://github.com/sub-store-org/Sub-Store/blob/master/backend/src/restful/download.js) | 按用户所在分组提供可用节点 |
| 筛选与分流 | [按服务选择出口地区](docs/subscriptions.md)，也可自定义策略组和规则 | 使用处理器或脚本筛选、改写节点 | 下载时可[按协议和关键词筛选节点](https://github.com/cedar2025/Xboard/blob/master/app/Http/Controllers/V1/Client/ClientController.php) |
| 分享与授权 | 来源默认私有，可分享给指定分组或整个朋友圈，也可排除个人 | 单个订阅和组合订阅均可[设置分享有效期](https://github.com/sub-store-org/Sub-Store/blob/master/backend/src/restful/token.js) | 管理员通过用户分组分配节点 |
| 自建节点 | 通过 [Agent](#接入自建服务器) 配置多个代理入口，查看证书状态、CPU 和内存曲线 | — | [管理服务器和节点](https://github.com/cedar2025/Xboard/blob/master/app/Services/ServerService.php)，接收节点状态和在线数据 |
| 流量统计 | 自建节点[按成员和订阅统计上传、下载量](docs/subscriptions.md#自建节点的订阅凭证和用量) | 读取上游订阅的流量和到期信息 | 按用户统计节点上报的流量，显示套餐余量 |
| 套餐与收款 | 不提供套餐销售、订单或支付 | — | 支持套餐、[订单](https://github.com/cedar2025/Xboard/blob/master/app/Services/OrderService.php)和[支付](https://github.com/cedar2025/Xboard/blob/master/app/Services/PaymentService.php) |

对比仅涵盖各项目的内置功能。「—」表示在所查公开资料中未确认对应功能。

上游订阅刷新失败时，PalsProxy 会[保留上次成功同步的节点](docs/source-library.md#url-导入和刷新)。自建节点启用 [Agent 自动更新](docs/self-hosting.md#agent-自动更新与回退)后，当前服务器通过运行检查才会升级下一台。

## 已经收到朋友的邀请？

打开邀请链接加入站点，在「来源库」选择可用的来源，点击「用于订阅」。新订阅默认使用智能分流和[推荐 DNS](docs/subscriptions.md#dns-设置)。保存后到「我的订阅」复制对应客户端的链接。请像保管密码一样保管链接。

- [添加和分享来源](docs/source-library.md#从用户角度操作) · [订阅与下载](docs/subscriptions.md) · [客户端兼容性](docs/client-compatibility.md)
- [让 AI 管理我的订阅](docs/agent-api-design.md#当前实现与调用入口) · [接入自己的服务器](#接入自建服务器)

## 贡献与发布

向上游提交改动请看[贡献指南](CONTRIBUTING.md)。面板和 Agent 分别按[版本流程](docs/versioning.md#准备一次发布)发版。维护者通过 PR 更新 [`pp.lock.json`](docs/versioning.md#更新部署清单)，检查通过后单独推进 [`production` 分支](docs/playbooks/deployment.md#上游生产分支)上线。

## 首次部署

一个朋友圈只需一人搭建站点。站点运行在 Cloudflare Workers 上，后台任务使用 Durable Objects，数据保存在 Supabase。其他成员通过邀请加入，无需注册这些云服务。只有自建节点需要在服务器上安装 PalsProxy Agent。

默认配置占用 4 个定时任务名额。部署前请核对 [Workers 的请求、CPU 和定时任务限制](https://developers.cloudflare.com/workers/platform/limits/)、[Durable Objects 额度](https://developers.cloudflare.com/durable-objects/platform/pricing/)以及 [Supabase 的数据库容量和出站流量](https://supabase.com/pricing)。Supabase 免费项目连续一周无活动会暂停。新云账号的完整安装流程和免费额度下的承载能力尚未验证。

**首次部署建议在本地按[推荐版本](pp.recommended.json)构建**。你需要 Cloudflare 账号和独立的 Supabase 项目。默认用 GitHub 登录，也可选择邮箱密码。部署完成后电脑可以关机。已有站点请直接看[升级步骤](#升级已有站点)，保留原数据库和密钥。

### 让 AI 助手帮你部署

把这句话交给能读取仓库并运行本地命令的 AI 助手，无需提前安装 Skill。

> 请用 https://github.com/Revolution1/palsproxy 里的 skills/palsproxy-deploy 帮我安装 PalsProxy，无需 Fork。先检查旧站和推荐版本，确认目标后部署并验证。不要在聊天中显示密钥。

已安装[部署 Skill](skills/palsproxy-deploy/SKILL.md) 时直接说「`$palsproxy-deploy` 帮我在 Cloudflare 安装 PalsProxy」即可。你在本机完成账号授权、填写并备份密钥，最后在站点绑定首位所有者。AI 可以代办其余的配置、构建、预检和验证。站点里下载的[业务 Skill](skills/palsproxy/SKILL.md)供成员操作已有站点，不包含部署工具。

### 自己选择发布方式

| 我想做什么 | 需要准备什么 | 操作入口 |
| --- | --- | --- |
| 搭建正式站点，不建自己的远端仓库 | 电脑上拉取上游源码，按推荐清单构建 | [从零部署](docs/supabase-self-hosting.md) |
| 通过 Git 推送发布 | 自己的仓库、受保护分支和 Workers Builds | [连接仓库](docs/self-hosting.md#fork-与已有实例) |
| 完全不拉源码 | 单文件安装器、Node.js 24、gh、Wrangler 和 tar | [无仓库安装](docs/self-hosting.md#无仓库安装器)，仍待正式附件和云端验收 |
| 预览开发分支 | 独立的测试数据库和 Git 仓库 | [按钮部署说明](docs/self-hosting.md#首次安装) |

如果要求 AI「只用单文件安装器」，它会先[核验正式附件](skills/palsproxy-deploy/references/standalone.md)。未开放、附件缺失或校验失败时会停止。浏览器向导和站内自动补丁的开放条件见[部署方式对照](docs/self-hosting.md#选择安装方式)。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Revolution1/palsproxy)

**按钮使用默认分支，适合预览。正式安装请走[推荐版本流程](docs/supabase-self-hosting.md#2-准备本地环境)。** 请先在 Supabase 中创建表并安装 RPC。填写 APP_ORIGIN、SUPABASE_URL 和[五项 Worker Secrets](docs/self-hosting.md#首次安装)。按钮要求上游仓库公开且默认分支包含部署配置。站点部署完成后，成员可用独立的[业务 Skill](skills/palsproxy/SKILL.md)管理订阅，无需 Cloudflare 凭证。

## 接入自建服务器

默认构建随面板提供 Linux x86_64 和 ARM64 安装包。打开「自建服务器」→「配对 Agent」→「生成配对令牌」→「复制安装命令」，在可信的 systemd 主机上用 Bash 执行（需要 root 或 sudo）。无需安装 Go。命令含短期令牌，请勿分享。安装后服务立即启动并开机自启，回到面板确认心跳。详见[安装和排障](docs/self-hosting.md#linux-agent-安装包)。

安装后，在「自建服务器 → 选择服务器 → Agent 日志」查看运行版本和更新进度。新的一键安装默认开启[逐台自动更新](docs/self-hosting.md#agent-自动更新与回退)。排查断连时，服务器所有者可以按时段[查询本地详细日志](docs/agent-usage.md#查询本地详细日志)。详细记录留在服务器上，面板只在查询时转发一页脱敏结果。

## 升级已有站点

站点所有者可在「管理后台 → 站点设置 → 版本信息」核对当前面板、随附 Agent 和推荐版本。发布新版本、更新推荐和切换你的站点是三个独立步骤。只检查版本不会部署。

- **本地构建或 Fork**。运行 `pnpm deployment:prepare --follow recommended --check` 核对目标，再按[已有站点升级](docs/supabase-self-hosting.md#6-后续升级)备份并预检。不要重新初始化。
- **站内升级**。接入[独立升级 Worker](docs/self-hosting.md#独立升级-worker)或[专用 Git 构建](docs/self-hosting.md#配置独立构建)并通过云端验收后，所有者才能在「版本与更新」确认。无仓库方式无需 Deploy Hook。[自动补丁](docs/self-hosting.md#自动补丁)默认关闭，和服务器上的 Agent 自动更新分别设置。目前这两种站内升级路径都未开放。
- **遇到失败**。先看[版本状态和处理方法](docs/self-hosting.md#查看升级状态)，保留原始密钥、数据库和订阅链接。不要重复发起结果不明的升级。

> 请使用 `$palsproxy-deploy` 检查我的 PalsProxy 版本和可用更新。保留原数据库、密钥、域名、登录和脚本设置，先核对可恢复点和预检结果，再按我的授权升级并验证原订阅。

## 许可与参与

PalsProxy 原创代码和文档采用 [MIT 许可证](LICENSE)。第三方代码和素材保留各自许可，详见 [NOTICE](NOTICE.md) 和[依赖告知](docs/dependency-notices.md)。

- 标准 Agent 链接了 GPL 组件，组合后的可执行文件按 [GPL-3.0-or-later](apps/agent/COPYING) 分发。对应源码和离线构建说明位于 `/downloads/agent/palsproxy-agent-source.tar.gz`，与二进制共用 SHA256SUMS。
- 网页和 Worker 使用来自 Mieru 的 [GPL 描述文件](packages/contracts/src/generated/README.md)。站点在 `/licenses.txt` 提供许可文本。重新分发时请保留适用的第三方声明并提供对应版本的源码。

- [贡献指南](CONTRIBUTING.md) · [安全问题反馈](SECURITY.md)

## 品牌素材

透明底 PNG · [双 P 黑标](assets/brand/png/mark-black-1024.png) · [双 P 白标](assets/brand/png/mark-white-1024.png) · [横版黑标](assets/brand/png/lockup-horizontal-black-2048.png) · [横版白标](assets/brand/png/lockup-horizontal-white-2048.png) · [完整素材包](assets/brand/README.md)

## 本地开发

需要 Node.js 24+、pnpm 11.25.0；默认构建还需要 Git、Bash、tar、SHA-256 工具和 [Go 工具链](apps/agent/go.mod)。

```sh
pnpm install --frozen-lockfile
pnpm dev:web  # 会话内演示，刷新重置
# 真实实例的迁移、初始化密钥和启动步骤见 docs/local-instance.md
```

真实开发入口为 pnpm dev:live；它将 /api 转发到本地 Worker 的 8787 端口。正式构建不会包含演示应用入口。

```sh
pnpm check
pnpm build
pnpm test
pnpm check:worker
cd apps/agent && go test ./... && go run ./cmd/palsproxy-agent version
```

`pnpm build` 构建面板和双架构 Agent 安装包，部署后安装包可公开下载。`pnpm run build:web` 仅构建面板，保留手动接入；`pnpm check:worker` 仅打包验证，不发布。

## 目录

- `apps/web`：React + Vite 页面。
- `apps/worker`：Hono API、Workers 静态资源入口。
- `apps/agent`：Go Agent，负责配对、节点运行、本地密钥、用量补报和健康检查。
- `packages/contracts`：版本化共享数据契约。
- `packages/subscriptions`：订阅编排纯逻辑。
- `packages/database`：PostgreSQL 迁移及本地 D1 测试迁移。
- `docs`：产品约定、架构与实施顺序。

认证配置与本地测试见 [authentication](docs/authentication.md)，中英文支持见 [internationalization](docs/internationalization.md)。

## 更多文档

[使用指南](docs/README.md) · [Coding Agent API](docs/agent-api-design.md) · [业务 Skill](skills/palsproxy/SKILL.md) · [部署 Skill](skills/palsproxy-deploy/SKILL.md) · [版本与回退](docs/versioning.md)
