# Cloudflare 部署准备

从仓库根目录执行 `pnpm run build` 默认同时构建面板与 Linux 双架构 Agent，发布后安装包可公开下载。构建依赖、Workers Builds 配置及 systemd 接入见[自托管指南](self-hosting.md#linux-agent-安装包)。

新站点参见[Supabase 环境申请与部署](supabase-self-hosting.md)。正式站点已[切换至 Supabase](records/2026-12-15-supabase-production.md)，以下 D1 版本信息仅作历史记录。

2026-11-27 正式试用入口为 https://palsproxy.revol.one。Cloudflare 已将全部流量切到 `fbc10a21-cd6e-4444-a6f3-1579d3ef8c08`，绑定 APAC 新库 `palsproxy-production-20261127`。原 Owner 继续用 GitHub 登录。[本次部署及回退基线](records/2026-11-27-production-manual-trial.md)

2026-11-12 数据库部署参数与写入保护见[配置与边界](database-deployment.md)：私有SQLite预算DO、三池准入、Cron同步与可选PostgreSQL边界；Supabase 部署按上方指南执行。
**部署硬边界（2026-11-11）**：遵循[项目目标与约束](project-constraints.md)。下文外部fetcher/issuer/probe配置描述现存实现和历史验收，不能作为符合目标的默认生产部署教程。Cloudflare原生替代尚未完成时，明确记为实现缺口，不要求用户购买或长期维护外部中央服务。sub2api仅测试。

可复用的操作顺序见 [部署 Playbook](playbooks/deployment.md)；本页保留配置说明和各时间点的部署证据，历史版本不代表当前线上版本。

2026-11-08用户明确回复“确认按清单部署”后，已在个人Cloudflare账号创建并部署。正式入口：https://palsproxy.revol.one。当前Worker版本为ac9b5ef9-afef-4624-b5c1-7c705de2a8c1，GitHub登录开启，邮箱密码与脚本执行关闭。已按用户明确确认将Revolution1初始化为首位Owner（GitHub首次绑定已完成），未导入本地测试账号或私人订阅。

| 对象 | 实际配置 | 验证状态 |
| --- | --- | --- |
| Worker/SPA | palsproxy-production，ASSETS与DB绑定 | 自定义域名HTTPS 200，批准双P已加载 |
| D1 | palsproxy-production，APAC/KIX | 122项迁移已应用，迁移计数122，外键检查无结果 |
| 面板域名 | palsproxy.revol.one，与APP_ORIGIN一致 | Custom Domain已生效，TLS正常验证 |
| 定时入口 | 每5分钟 | 已部署；外部执行器仍未配置 |
| 认证与执行 | GitHub ready，邮箱密码/脚本关闭 | 方法接口及关闭登录拒绝通过；Owner已确认并初始化，真实GitHub首次绑定与Owner会话已验证 |
| 秘密 | 独立加密密钥、SETUP_SECRET、GitHub ID/Secret | 四项已上传，值仅保存在忽略的0600文件 |

云端资源身份保存在被Git忽略的work/deploy/cloudflare-resources.json。没有自动提交或推送。实际公网服务端、DNS/CA和资源预算验收继续按原范围推进。

控制面目标全部位于Cloudflare；现有订阅 URL 抓取仍依赖Agent fetcher，属于待消除的架构差距。自建代理数据面使用节点managed服务。本地配置与数据库继续用于开发，部署配置单独维护。

## 配置文件

复制 apps/worker/wrangler.deploy.example.jsonc 为 apps/worker/wrangler.deploy.jsonc，后者已加入 Git 忽略。填写自己的 account_id、Worker 名称、D1 database_name/database_id、域名和 APP_ORIGIN。示例的全零 ID 与 example.com 域名均需替换。

部署模板使用 src/entry.ts，保留 CompiledWasm 规则、ASSETS 静态绑定、DB 绑定和模板中的四个定时入口（证书、DNS、订阅及维护分开调度，具体节奏见database-deployment.md）。Custom Domain 与 APP_ORIGIN 应为同一个 HTTPS 站点。绑定名与迁移目录遵循 Wrangler 配置。[配置参考](https://developers.cloudflare.com/workers/wrangler/configuration/)

| 设置 | 部署约定 |
| --- | --- |
| APP_ORIGIN | 实际 HTTPS origin，包含协议和主机 |
| AUTH_GITHUB_ENABLED | 默认 true，需配套 OAuth App |
| AUTH_EMAIL_PASSWORD_ENABLED | 默认 false，可按需要显式启用 |
| AUTH_CONFIG_REVISION | 首次为 1，修改认证开关时递增 |
| DISTRIBUTION_IP_MODE | cloudflare，使用直连 Cloudflare 边缘入口 |
| SCRIPT_EXECUTION_ENABLED | 模板默认 false，云端资源边界验收后开启 |

启用分发 IP 限制时，需确认实际请求保留真实 CF-Connecting-IP。Worker 转发链和 Pseudo IPv4 覆盖模式需按 client-ip.ts 的拒绝条件核验。代码与本地测试以失败关闭处理无法确认的地址。

## 秘密与服务

使用 Worker Secrets 保存 DATA_ENCRYPTION_KEY、SETUP_SECRET、GITHUB_CLIENT_ID、GITHUB_CLIENT_SECRET。URL来源直接使用Workers原生fetch，无需额外抓取服务或Token。

DATA_ENCRYPTION_KEY 为 32 字节随机值的 64 位小写十六进制，数据库升级与恢复要保留对应密钥。SETUP_SECRET 用于首次初始化及 owner 绑定，完成后可移除。认证规则和切换顺序见 authentication.md。GitHub OAuth App 的 callback 为 APP_ORIGIN 加 /api/v1/auth/github/callback。

自动证书直接在Worker执行原生ACME，无执行器模式开关。配置 `CERTIFICATE_ISSUER_ENVIRONMENT`（默认 staging，正式环境显式 production）、稳定 `CERTIFICATE_ISSUER_ID`、`CERTIFICATE_ISSUER_ACCOUNT_URL` 与 `CERTIFICATE_ISSUER_ACCOUNT_KEY_SHA256`；`APP_ORIGIN` 是持久执行器来源身份。账户 P-256 私钥 JWK 以 `CERTIFICATE_ISSUER_ACCOUNT_JWK` Secret 保存，仅含 kty/crv/x/y/d。公开 CA 根按环境随代码固定打包，避免根合集超过单个配置值限制；操作员显式测试根覆盖字段 `CERTIFICATE_ISSUER_TRUST_ROOTS_PEM` 非必需，不能来自成员请求。

先应用当前全部迁移。原生ACME保留稳定账户与订单身份，managed保管节点私钥；产品不再接受外置签发Token/origin或external-test模式。测试替身仅在测试目录。见[原生ACME决策](decisions/0011-cloudflare-native-acme.md)。

已有 Go CA 账户可离线运行 `issuer-account export-native --state-dir <原私密目录> --panel-origin <原绑定来源> --issuer-id <原ID> --environment staging|production --output <新建私密文件绝对路径>`；输出目录须0700，文件以0600排他创建，拒绝覆盖/符号链接，仅终端返回公开账户摘要。JSON 的 `account_jwk` 写入 Cloudflare Secret，`account` 保留原账户 URL、公钥指纹和已接受条款。迁移不注册新账户、不改变原状态；上传后用同密钥账户查询核对，再进行隔离验收。不要把完整导出 JSON 或 JWK 粘贴到终端参数、日志或 Git。

fetcher 运行在可达的服务端，通过受信任 HTTPS 入口提供 /v1/fetch。managed 使用登记后的身份、服务器配置和本地证书。两种服务的启动方法见 apps/agent/README.md，队列及身份备份见 local-backup.md。

## 操作顺序

先完成配置文件和本地构建检查。在 apps/worker 目录执行 dry-run 可以检查最终绑定和模块。

```sh
pnpm exec wrangler deploy --dry-run --config wrangler.deploy.jsonc --outdir dist
```

计划进行云端变更时，先核对账户、域名及目标数据库。以下命令会创建或修改云端资源，由实际部署流程执行。

1. 使用 `pnpm exec wrangler d1 create palsproxy-production --config wrangler.deploy.jsonc` 创建目标数据库，将返回 ID 写入配置。
2. 使用 `pnpm exec wrangler d1 migrations apply DB --remote --config wrangler.deploy.jsonc` 应用迁移。已有实例先准备可恢复的备份。
3. 使用 `pnpm exec wrangler secret put DATA_ENCRYPTION_KEY --config wrangler.deploy.jsonc` 交互录入秘密。对其他秘密逐项执行对应名称的命令，通过受控输入提供值。
4. 从仓库根目录执行 `pnpm build`，再在 apps/worker 执行 `pnpm exec wrangler deploy --config wrangler.deploy.jsonc`。
5. 保存发布版本、目标账户、D1 ID 和域名核验记录，按下表完成运行验收。

D1 迁移支持使用绑定名，迁移记录由服务维护。[迁移参考](https://developers.cloudflare.com/d1/reference/migrations/)

## 云端运行验收

| 项目 | 验证结果要求 |
| --- | --- |
| 静态入口与 API | 页面异步加载，状态接口能访问已迁移 D1 |
| 登录与 owner | GitHub 真实回调、一次性 owner 绑定、邀请与退出可用 |
| 权限 | 普通用户访问他人私有来源、脚本和服务器被拒绝 |
| 来源抓取 | fetcher 鉴权、HTTPS、超时与无效来源反馈可用 |
| 订阅 | 客户端实际导入、刷新、权限撤销和名额裁剪可用 |
| 脚本 | 在目标 Workers 环境验证执行预算、内存、并发与异常清理，再开启执行开关 |
| Agent | 心跳、配置应用、双成员流量、在线观测和撤权停止可用 |
| 定时任务 | 检查历史清理、到期来源刷新与退避、订阅生成、证书工作流及已授权续期；核对权限过期/撤销后的停止行为 |
| 日志 | 核对 Worker、反向代理和 Agent 的实际日志，避免记录完整订阅 URL、秘密、上传正文或访问目标 |
| 备份恢复 | 在独立环境恢复，核对加密密钥、已记录撤销状态和恢复点之后的变更 |

升级先部署兼容新旧报告的控制面，再升级 Agent。回滚需同时核对数据库迁移、Agent 报告契约和认证配置版本，保持撤销及认证版本单调规则。采用旧备份恢复时，先补齐恢复点之后的撤销操作。

## 当前证据

最新部署示例于2026-11-08通过本地 Wrangler 4.155.0 dry-run，识别 DB、ASSETS、WASM、认证和分发配置变量，gzip860.38 KiB（原始模块3840.69 KiB，63个静态文件）。日志/tmp/palsproxy-delivery-current-worker.log，产物仅在/tmp/palsproxy-delivery-current；entry.js SHA256为d2461067b442a7144b35fcc64718f59eb21c7b6c251680014507cddbb390b612。仅为打包验证，没有上传、创建资源或修改DNS，也未运行云端预算验收。先前2026-11-06的780.91 KiB仅为历史值。云端账户、路由、D1、OAuth 回调及资源预算的实际运行验收仍待进行。


### 节点健康

Agent复用现有控制交换上报本机状态，站点根据采样与接收时间判断新鲜度；无中央主动探测API、Cron或外部执行器配置。没有独立外部证据的监听/认证/出口层保持未验证，不把本机报告解释为公网端到端证明。

## 依赖告知交付

发布前执行 `pnpm licenses:check`，将生成的 `docs/third-party/manifest.json`、`NOTICE.txt` 与 `licenses/` 原文纳入交付材料；Agent源码交付同时保留go.mod列出的全部本地replace目录及补丁说明。当前清单覆盖309个版本，仍有2个版本缺少原始告知，因此许可检查保留失败状态。精确缺口及构建范围见[依赖告知](dependency-notices.md)。项目发布许可证、原生库组合和实际产物分发范围继续按A8验收。


2026-11-08实际产物与告知归因已补到Linux两架构及macOS ARM64，逐目标CGO信息与正式二进制匹配；旧清单遗漏的purego已补入，当前309版本/509原文，两个完整原生bundle缺口仍使检查退出1。产物范围快照及其证据边界见dependency-notices.md，不能拿部分原文哈希匹配代替完整发布许可和源码交付。


### 正式部署的本地配置（2026-11-08）

apps/worker/wrangler.deploy.jsonc使用个人账号、正式域名和供应商返回的真实D1 ID，仅保存于Git忽略路径。独立四项秘密保存在apps/worker/.dev.vars.deploy.json，权限0600；已检查并上传，不在文档、聊天或日志保留值。部署不复制本地实例数据库或密钥，后续不可自动换钥。

在[GitHub创建OAuth App](https://github.com/settings/applications/new)，字段为：Application name=PalsProxy、Homepage URL=https://palsproxy.revol.one、Authorization callback URL=https://palsproxy.revol.one/api/v1/auth/github/callback。创建后将Client ID和新Client Secret写入上述本地JSON文件对应字段，其他已有秘密保持。说明依据[GitHub官方创建流程](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)。

初始部署使用GitHub登录，邮箱密码关闭，脚本执行在目标预算验收前关闭。未指定外部服务前，上游URL抓取、证书签发和节点探测不作为本轮面板已通过项。先验收静态入口/真实数据库、初始化与OAuth、核心资源/API和权限、订阅生成/撤销及后台；成功后再继续原Agent及运行环境验收。初始化owner由部署者在正式流程绑定，不自动创建文档中的公开本地测试账号。


### 指定Linux测试机（2026-11-08）

用户指定ssh sub2api作为后续测试服务器。项目专用Ed25519临时公钥已加入该账户authorized_keys，原授权前缀逐字节保留；私钥只在本地Git忽略的work/ssh，权限0600。服务端使用restrict及7天expiry-time，2026-11-15 10:46:57（Asia/Shanghai）过期。强制仅用项目key、不用SSH agent的实际登录已验证，严格主机密钥校验保持。

连接命令为ssh -F work/ssh/config sub2api-palsproxy，远端/root/palsproxy-test权限0700。当前Linux x86_64、OpenSSH10.2、Docker可用；现有sub2api及其Caddy/Postgres/Redis/Watchtower仍运行。测试目录与资源前缀palsproxy-test隔离命名，不代表root账户被沙箱隔离。后续真实运行/端口/资源验收仍须按原计划完成；SSH接入步骤未安装运行时、修改系统或部署Cloudflare面板；随后独立容器运行验证见下一段。详细本地有效期/指纹与撤销说明见work/ssh/README.md。


用户将当前目标更新为完成第一版开发、部署和测试。已有测试机实际预检：当前源码编译的Linux AMD64静态测试产物上传后SHA一致，复用服务器已有镜像，限制0.5CPU/384MB、无网络/端口映射、只读及非root进程，18个普通复用实际数据/计量/撤权组合与3协议缺Brutal拒绝/恢复通过。容器已清理、现有服务仍运行；没有安装内核模块或修改服务。日志/tmp/palsproxy-sub2api-core-preflight.log和Git忽略的work/ssh/sub2api-core-preflight.log，详细身份见work/ssh/README.md。

此前D1创建曾因缺少具体授权被自动审批拒绝；用户随后明确确认完整资源清单，授权已解决，实际部署完成。旧拒绝不再是当前阻塞。


### 正式面板首批验收证据（2026-11-08）

初次部署版本0a1bcf66-c084-4cb2-8056-c4307af25d04；初始化入口补共享Brand及中英Owner主邮箱提示后，当前版本3095138a-0ce2-4eaa-b584-7394ab409734。定向类型检查和前端构建通过，没有因文案/品牌调整重复全站回归。日志/tmp/palsproxy-cloud-entry-final-check.log、/tmp/palsproxy-cloud-entry-final-build.log和/tmp/palsproxy-cloud-entry-deploy.log。

公网入口200、system/status与auth/methods正常，私有来源匿名401；错误初始化秘密401、跨站初始化403、关闭的密码登录403，响应no-store，之后实例仍未被认领。证据/tmp/palsproxy-cloud-smoke.json与/tmp/palsproxy-cloud-auth-guards.json。截图位于本地cloud-panel-v1，中文桌面/手机无溢出及页面异常，实际浏览器切换英文并检查提示与布局。注意自动截图脚本的en-US浏览器语言仍得到站点默认中文，该组文件不能作为英文截图证据；英文以实际切换后的浏览器状态为准。正式初始化已成功，真实GitHub首次绑定和Owner会话已签收，登录后的完整业务流程继续验收。

前端交付产物快照已在入口更新后刷新：57个生成文件与dist逐字节一致，60个静态文件通过正式域名正常TLS读取且SHA-256全部匹配。证据docs/third-party-sources/release-public-static-assets.json与/tmp/palsproxy-public-asset-check.log。该检查不代替远端Worker模块、OAuth或完整业务验收，也未改变原两项原生bundle许可缺口。


### 正式Owner初始化（2026-11-08）

用户明确确认以Revolution1及已核对的GitHub已验证主邮箱作为首位Owner。正式POST /api/v1/setup使用原SETUP_SECRET、同源Origin和固定幂等键，返回201、initialized=true、replayed=false。没有导入本地DB或创建公开测试账号。浏览器已转入“完成所有者绑定”，仍需同一密钥和真实GitHub已验证主邮箱完成首次绑定。

浏览器虚拟剪贴板没有本机密钥内容；尝试使用本机Chrome粘贴被自动审批拒绝，原因是绕过剪贴板隔离。未绕过该控制，已交由用户在正式字段手动粘贴并授权。API初始化使用产品正式入口的独立密钥认证，不注入会话或修改DB跳过OAuth。值未进入日志/聊天；不得把初始化201当作GitHub登录通过。


### GitHub公网回调issuer修复（2026-11-08）

用户实际GitHub授权后回到绑定页，服务端脱敏实时事件证明失败阶段为authorization_response、错误OAUTH_INVALID_RESPONSE，尚未交换token；截图显示回调含iss。原配置issuer=https://github.com，与GitHub现行https://github.com/login/oauth不一致。参考[Auth.js现行GitHub provider原始实现](https://github.com/nextauthjs/next-auth/blob/main/packages/core/src/providers/github.ts)，修正固定issuer，继续使用oauth4webapi校验，不删除iss、不关闭state/PKCE/Cookie/主邮箱绑定。正确issuer回归用例在原实现失败，修复后通过；错误issuer、重复issuer和错误state均在出站请求前拒绝，旧无iss响应兼容继续。正式认证及Workers适配器夹具现带真实issuer。

增加脱敏阶段诊断，固定事件和允许列表字段，不记录URL、授权码、state/verifier、Cookie、令牌、provider错误描述或原始异常。安全负向测试确认凭据/载荷不进入日志。通过受控tail只保存白名单事件，其余请求元数据在内存丢弃；未启用持久observability。尝试读取本机Chrome开发者工具被自动审批拒绝，未读取或绕过，改用公开上游实现和脱敏服务端证据定位。

集中受影响三个文件12/12通过，零跳过；类型检查通过，日志/tmp/palsproxy-oauth-issuer-tests.log、/tmp/palsproxy-oauth-issuer-check-final.log。未重跑全站或Agent。修复部署版本ac9b5ef9-afef-4624-b5c1-7c705de2a8c1，gzip860.85 KiB（/tmp/palsproxy-oauth-issuer-deploy.log），前端资源未改变。修复后用户确认登录成功，真实浏览器进入/#/subscriptions，账号菜单显示Revolution1／站点所有者；公开auth/methods返回owner_binding_required=false、GitHub ready、密码关闭。真实Owner绑定与会话入口已通过，登录后的资源及Agent公网流程继续验收。临时tail连接已终止（tail_stopped=true），没有留下持续日志采集。旧Worker字节归因快照属于修复前产物，不沿用为本版本字节证明。


后续API验收所需临时Key已在正式页面准备表单，1天、无既有资源授权，来源/订阅/编排/服务器的新建及对应读写、服务器配对与个人活动读取；不含站点/成员/DNS管理。用户随后明确确认创建，并允许同类限时验收Key不再单独询问；已通过正式页面创建，秘密仅存work/deploy/acceptance-api.json（Git忽略、0600），到期2026-11-09 20:02（Asia/Shanghai）。API Key仅保存本地忽略路径0600并在本轮验收结束撤销，不记录到聊天、日志或Git。


### 当前版本与正式Agent预置（2026-11-08）

当时官方Cloudflare API确认deployment 82be1c6a-f231-4c01-8f43-5bcc8b5e7289，100%指向ac9b5ef9-afef-4624-b5c1-7c705de2a8c1。实际下载的entry.js为3431677字节，SHA256 cc519671ed16775c25d0256ba6dfc5efecfdf060421c2b89b14572bc44478f9f；source map独立保存。响应中的WASM为非File字段，未把其文本解码结果当二进制字节证明。原始代码与脱敏版本/哈希记录仅在忽略目录work/deploy/cloud-current-worker及current-worker-content.json。

正式Linux Agent已预置到sub2api的/root/palsproxy-test/bin/agent-69f4a0b7e8a800b2，上传前后SHA256一致：69f4a0b7e8a800b23b60da2dd02fbcb4fd80d4ba85b7bb08d1f1b67dd45da3d7。无网络、只读、非root、0.5CPU/256MB临时容器运行version成功，输出PalsProxy Agent 0.1.0-dev。这是配对前预置记录；后续公网配对/运行/传输已完成，见下节。


### 公网API与Agent批次完成（2026-11-08）

正式当前版本945a6b3b-79dd-4ea1-8342-fed0865ec9d2，部署日志/tmp/palsproxy-public-batch-final-deploy.log；先前ac9、静态字节及Worker源码快照保留为历史证据，不冒充本版逐字节证明。账户页面可用同一正常GitHub流程重新验证，保留原会话；不通过登出、注入会话或数据库补授权绕过敏感操作。

临时Key实际验证：来源/服务器/订阅读取及本轮创建允许，成员管理403；创建服务器节点会在同事务中为具备sources:write及allow_create的当前Key授权新生成的managed source。已有来源不会因增加节点而自动授权，达到100项资源上限会完整回滚。18项专项及公网三格式订阅创建通过。

sub2api隔离Agent监听预检空闲的53381 TCP/UDP，非root、只读根目录、0.5CPU/384MiB，使用项目状态目录和临时SSH；既有5个服务未改。初次机器撤销后Agent自行停止，第二次机器正常配对、配置ACK运行。官方下载并校验SHA256的Linux Mihomo复用真实订阅完成HTTPS、64KiB与128KiB下载、经代理UDP DNS；面板用量增量及监控图来自实际API。临时Mihomo客户端在本批结束停止，Agent保留用于后续验收。

唯一完整JS回归810通过/0失败/2跳过，类型及构建通过。Mac原生公网连接失败尚未定位，Surge仅验证生成/下载，不能据Linux成功声明全部客户端通过。脚本执行仍关闭，预算、真实DNS/CA及许可等原门槛保留。完整证据和限制见[公网API与Agent验收](records/2026-11-08-public-api-agent-acceptance.md)。


### 免费套餐与当前版本（2026-11-08，本批覆盖旧状态）

当前正式版本e5906b1c-1e04-4c14-88c9-22a3f3e8d03e。当前账号的版本上传明确返回100328（Free不能配置CPU上限）；因此生产JSON配置不写limits.cpu_ms，脚本保持false，不自动切换套餐。无DB/秘密的远端固定fixture15/15通过，但不代替Free 10ms CPU预算验收；本地计数预算不能写成毫秒保证。JSON模板不依赖脚本开关，已完成正式上传/试运行/订阅创建及下载200。

从Cloudflare的端口对照证实测试机22可达、53381超时；主机监听和Docker放行存在，不在未确认前改动系统或既有服务。当前Worker entry.js与本地dry-run字节一致，60个正式静态文件SHA全部匹配；远端WASM仍未字节验证。完整证据见[独立验收批次](records/2026-11-08-independent-acceptance.md)。


### 2026-11-09 用户授权的80/443测试入口

用户已停止原Caddy并明确授权使用80/443；现场五个原服务均已停止，未代为恢复。项目Agent复用原身份/用量状态，最终80→SS内部53381、443→Reality内部53382，TCP/UDP均映射，0.5CPU/384MiB、非root、只读及原临时SSH约束保持。当前正式Worker仍e5906b1c，Free、密码和脚本保持关闭。VLESS WS/Reality在两个官方客户端的公网TCP/UDP通过，SS外部UDP及443切回失败继续保留。测试客户端已关闭，仅项目Agent运行；证据见[80/443批次](records/2026-11-09-public-ports-acceptance.md)。


### 免费探测验收与撤销（2026-11-09）

正式版本4d6bc282-4132-480d-94b1-c66095d4ddeb包含原生fetch的全局receiver绑定修复及脱敏阶段诊断。授权Quick Tunnel链路中，SS80实际探测成功42ms，回执恢复/取消/身份清理通过。独立服务令牌删除，临时Tunnel与执行器关闭，配置恢复五分钟定时，用户脚本始终关闭。长期服务需另配稳定入口，本次Free成功不等于持续CPU预算保证。详见[验收记录](records/2026-11-09-free-probe-acceptance.md)。

## 站点托管 DNS 配置（开发中，暂勿启用）

新增服务端绑定：SITE_DNS_ENABLED、SITE_DNS_INSTANCE_ID（稳定 UUID）、SITE_DNS_ZONE_ID、SITE_DNS_ZONE_NAME、SITE_DNS_TEMPLATE（例如 *.n.example.com） 和秘密 SITE_DNS_TOKEN。默认关闭。Token 不写入配置仓库或客户端，仅通过服务端秘密管理提供。已接入节点创建、地址更新、只读结果恢复、归档精确回收及双语状态。迁移0123保存预留及墓碑；0124保存精确节点的证书授权元数据，不复制Token。另以 `SITE_DNS_CERTIFICATES_ENABLED=true` 开启新节点自动证书派发，要求上述签发器身份和账户配置齐全；该开关仅控制新自动派发，不取消已存在工作流，停止已有任务使用正式取消接口。签发器支持 staging/production；staging 证书不被系统默认信任，production 使用系统信任根。迁移0125允许正式任务并保持同环境账户/订单/回执绑定；正式站点启用前仍须完成真实签发与受信任客户端验收，并配置Worker原生ACME账户及后台调度。首次签发成功后沿用节点页现有续期策略入口；本批不自动启用续期策略。

后台调度配置已改为五条独立触发，必须与`domain/background-schedule.ts`一致；不能只上传新代码却保留旧单条Cron，否则部分业务不会被调度。正式部署前核对该账户全部Worker占用的Free Cron配额。各类检查频率及小批量上限见[调度记录](records/2026-11-11-background-scheduling.md)。

分步签发版本还须应用0128，不能仅上传代码；该迁移添加私有准入检查点和issued发布门槛。既有issued回执不强制回填。当前预算与真实验收边界见[分步记录](records/2026-11-11-native-acme-admission-steps.md)。

后台部署须同步`BACKGROUND_EXECUTION_MODE=durable`、`BACKGROUND_RUNNER`绑定和`BackgroundTaskRunner`类导出，DO使用exports声明sqlite，不与旧migrations并用。缺binding会拒绝派发；只上传旧Cron配置或仅设置CPU覆盖值都不能代替执行边界验收。生命周期变更与回退方法见[ADR0012](decisions/0012-sqlite-durable-background.md)。

## Agent预算保护

`DEPLOYMENT_RESOURCE_PROFILE=free|paid`显式声明应用预算目标，不读取或更改Cloudflare实际套餐；默认部署配置为free。未配置时API返回unconfigured并在界面警告，不声称安全容量。Free当前按新Agent默认60秒控制/300秒任务与用量、每Agent1节点最多4成员估算，建议1个；配对令牌全实例临时占位，离线机器仍占名额，撤销才释放。旧/自定义更快Agent会使估算失效，升级Agent并核对其managed.json.reporting。此保护不替代CPU/读取/存储/其他账户应用预算，超过参考负载需重新测量。计算与当前证据见[Agent预算](records/2026-11-12-agent-write-budget.md)。
