# 开发流程

完整构建需 Git、Bash 和 [Agent 构建工具](self-hosting.md#linux-agent-安装包)。仅调试前端可执行 `pnpm run build:web`，此时运行 machine-setup-browser.ts 需设置 PALSPROXY_TEST_BUNDLED_AGENT=0。

修改接口契约或数据库支持的操作后，运行 `pnpm run build:web` 或重新启动 `pnpm dev:api`，更新[构建时生成的 OpenAPI 文档](../tools/openapi-assets.mts)。Worker 从同版 `ASSETS` 读取对应数据库的文档。验收时核对 `/api/v1/openapi.json` 与 `/api/v1/capabilities` 的版本和操作范围。

分组权限按[朋友圈与权限](circle-access.md)验证，覆盖本人管理、跨账号拒绝、分组分享与定向公告的动态撤权。

前端工程化同时遵循[工程化Review标准](frontend-engineering-review-standard.md)，问题与页面改版合批。

前端逐页验收遵循[Review标准](frontend-review-standard.md)，按[复审清单](frontend-review-plan.md)成批推进，复用已有后端证据。

测试、部署、线上诊断与维护按 [Playbook 索引](playbooks/README.md) 进入。批次结束后将通用结论写入对应流程，脱敏证据只保存在本地忽略目录 `docs/records/`。

1. 读根 [AGENTS.md](../AGENTS.md)、[项目目标与约束](project-constraints.md)和文档索引，按模块地图定位相关代码。本地有状态记录时可辅助核对。
2. 查看 git status，保留不属于本次任务的改动。
3. 先按 [工程规范](engineering.md) 检查现成组件/库及项目已有模块；遵循现成方案 → 自建复用 → 原生的优先级。新增/升级依赖核对官方最新稳定版、兼容要求与发布说明；旧版例外记录证据和解除条件，锁定实际验证版本并更新依赖告知。
4. 先确认最简单的原生方案能否满足当前需求；新增依赖或实验只解决明确需求/已复现问题，不预建框架、不把历史实验变成开发前置。后端顺序见[后端发布计划](backend-release-plan.md)，前端复审见[逐页清单](frontend-review-plan.md)，历史收敛记录不追加任务。在现有批次记录中明确目标流程、适用约束、当前差距、本批关闭项及验收证据；核对控制面运行位置、必要依赖和套餐预算，再实现完整业务切片。临时实验须写明退出条件和清理方式，不能自动转成生产方案。
5. 运行适用检查，按目标架构而非临时环境验收；区分功能实现、Cloudflare集成、资源预算、真实验收与上线状态。更新差距清单和冲突的旧入口，不把代码缺口当作缺少用户批准。

## 同步与提 PR

1. 先检查工作区、远端 URL 和目标分支。更新上游 `main` 的远端引用，使用最新提交创建工作分支。Fork 请以实际的上游远端为准。
2. 已有改动先单独备份。用 `git merge-base HEAD origin/main` 检查共同祖先。有共同历史时按分支协作方式同步并逐项解决冲突。无共同历史时先核对是否浅克隆或远端错误。历史已清理时，从干净的最新 `main` 移植审核过的改动，保留本地私有文件，禁止合并无关历史。
3. 检查最终差异和迁移编号，保留上游已发布的迁移。按[测试流程](playbooks/testing.md)验证受影响功能，完成下方隐私检查后推送工作分支并向 `main` 提 PR。
4. 用 PR 当前提交核对 [GitHub Actions 的 verify](../.github/workflows/ci.yml)，更新代码后重新核对。检查排队、失败或跳过时如实报告。提 PR 后按[授权范围](../AGENTS.md#上游分支与发布)停止。合并、[发布版本](versioning.md#准备一次发布)和生产上线分别记录结果。

### CI 检查范围

更新已有的 `pp.recommended.json` 或 `pp.worker-update.json` 且只伴随常规文档变更时，CI 对照生产历史复核清单、推荐及独立升级准入，并运行推荐与升级测试。两份记录都不触发生产发布。见[更新推荐版本](versioning.md#更新推荐版本)。

PR 和主线都需要当前提交的 `verify`。同一 PR 再次推送时取消旧任务，主线保留每次检查。[任务选择](../tools/ci-plan.mjs)只在事件基线与检出提交的第一父提交一致时缩小范围。PR 检查的是合并结果。无法确认基线、差异为空或路径未识别时执行完整检查。

| 变更 | 执行内容 |
| --- | --- |
| 仅修改现有的 `pp.lock.json` | 比对上一版组件，运行发布工具测试、正式标签和附件摘要核验、锁定构建、Worker dry-run |
| 仅常规 Markdown 文档 | 重打包业务 Skill，验证下载内容及发布工具。修改 `skills/`、安装器或随包说明时按实际文件范围选择检查 |
| 仅 `apps/web/src`、`apps/web/test` 和常规文档 | 运行 Web、订阅包、发布工具和引用前端的 Worker 测试，保留类型检查、面板构建、Worker 预览和锁定构建预检 |
| 仅 Web、Worker、数据库、订阅包及常规文档的其余组合 | 运行全部 Node 测试、类型检查、面板构建、Worker 预览和锁定构建预检，复用已发布的 Agent |
| Agent、共享契约、依赖、第三方告知、工具、工作流或其他组合 | 运行全部 Node 测试、Go 测试、类型检查、含 Agent 的源码构建、Worker 预览和锁定构建预检 |

面板和完整构建还会各自执行一次[隔离 PostgreSQL 升级检查](playbooks/testing.md#双数据库定向验证)，无需站点凭据。纯文档、纯前端和仅部署清单的检查跳过此项。

各类变更都执行一次依赖审计。完整 Node 测试分四组，与构建和适用的 Go 测试并行。`verify` 要求任务选择和所有计划任务成功。合入后可立即启动[生产预检](playbooks/deployment.md#上游生产分支)，与主线 CI 重叠。

## 提交前检查

遵循[仓库隐私规则](../AGENTS.md#提交与公开前的隐私检查)。本地检查不代表已获准提交、推送或部署。

1. 写入私有文件前，对实际路径分别执行 `git check-ignore -v -- <路径>` 和 `git ls-files -- <路径>`。确认前者命中忽略规则，后者没有输出。已跟踪文件不会因新增忽略规则自动退出版本控制。
2. 用 `git status --short` 核对新增和未跟踪文件。只选择本次变更，避免整目录暂存。用 `git diff --cached --name-status` 和 `git diff --cached` 核对整个暂存区，包含之前已暂存的内容。检查测试夹具、示例默认值、生成文件和文件名。只在本地查看，不把原始输出贴进日志或 PR。
3. 对图片、录屏和压缩包单独检查。公开演示用合成数据重新生成，检查地址栏、二维码、文件元数据和归档目录。无法确认安全的文件留在本地。发现可疑项只报告路径、位置和类型，修正后复查。
4. 推送前用 `git log --name-status <远端基线>..HEAD` 列出将发布的提交，逐个检查提交说明和补丁。新分支以实际目标分支为基线。若中间提交曾包含隐私信息，先停止推送，即使后续提交已删去内容。不要擅自重写共享历史。

## 首版模型

以 v0.1.0 为首个正式版本，直接维护当前数据模型与 API/Agent 协议；不添加旧字段/旧表双读、双写、旧协议探测回退或升级桥接。历史迁移文件不构成兼容承诺；既有测试环境的数据清理或转换仍须明确范围，不擅自删库。

## 常用命令

```sh
pnpm install --frozen-lockfile
pnpm dev:web
pnpm dev:live  # 真实页面，另需 Worker
pnpm db:migrate:local
pnpm dev:api
pnpm check
node tools/export-skill.mjs  # 全新检出时生成测试所需的下载包
pnpm test
pnpm build
pnpm check:worker
cd apps/agent && go test ./...
```

真实开发前先按 [本地实例](local-instance.md) 配置初始化密钥与数据库；dev:web 是独立演示。测试使用 Miniflare 的本地 D1，不连接远程。

直接使用现有工具，不增加额外的开发脚本框架。参考代码在 references/，按需查看；不需要同步参考仓库才能开发或构建。

权限、幂等与撤销需要正负用例；兼容测试使用虚构凭证。慢网交互需实际浏览器验证，构建通过不等于端到端验证通过。
文档变更检查链接和差异；长期规则变化更新相关设计或决策记录。真实凭证和订阅配置不得进入 Git。

## 登录测试（v0.1-02 实施约束）

按 [ADR 0004](decisions/0004-login-methods.md)，测试环境显式设置 AUTH_EMAIL_PASSWORD_ENABLED=true，可设置 AUTH_GITHUB_ENABLED=false。运行时开关与登录已实现；切换时同步递增 AUTH_CONFIG_REVISION，详细配置见 authentication.md。E2E 在独立 D1 中用正式哈希模块建立临时账号，再调用正式登录 API 取得会话；不需要真实 GitHub 账号或邮件服务，不允许公开测试造数端点或万能密码。

人工预览及跨账号 E2E 使用 [测试账号约定](test-accounts.md)。这些是公开测试凭证，不能用于正式部署。

跨语言抓取联调：安装 pnpm 依赖后，在 apps/agent 执行 `PALSPROXY_TEST_WORKER=1 go test -race -count=1 ./...`。使用真实 Workers 运行时和临时 TLS 上游，详情见 [Agent](../apps/agent/README.md)。

订阅原生客户端校验：从官方 Mihomo release 获取适合本机的二进制并核对 SHA-256，再执行 `PALSPROXY_MIHOMO_BIN=/绝对路径/mihomo node --test apps/worker/test/integration/subscription-client.ts`。此检查使用 -t 验证 Worker 输出，不启动代理或更改系统网络。测试不自动下载/执行第三方二进制。

本地 Worker 开发默认 --log-level warn，避免完整订阅 URL 进入普通请求日志；自定义启动命令应保留该选项。wrangler.local.jsonc 的 local IP 模式只接受 HTTP 环回 APP_ORIGIN，不能用于部署；正式环境需配置直接 Cloudflare 入口与 cloudflare 模式并另行验证。

## Agent 跨进程本地联调

在仓库根目录运行：

```sh
node --test --test-timeout=90000 apps/worker/test/integration/usage-agent.ts
node --test --test-timeout=240000 apps/worker/test/integration/managed-agent.ts
```

前者验证 Go 发送、确认丢失与队列恢复后的幂等重试和大整数字节。后者通过公开节点/来源/订阅 API 准备配置，编译真实 Agent，传输两名成员流量，验证共享撤销、重新加入后的凭证轮换及机器撤权退出。使用本地 Go/OpenSSL、临时证书和独立 Worker/D1，通常耗时约 100 秒。配置 PALSPROXY_MIHOMO_BIN 后还会启动原生客户端验证实际传输与配置重新加载。

## 真实 DNS 的隔离联调

本机公共解析器直连受限时，可以显式使用已有本地 HTTP 代理：

```sh
PALSPROXY_TEST_DNS_PROXY=http://127.0.0.1:10808 node --test --test-timeout=30000 apps/worker/test/integration/dns-live.ts
```

测试使用独立临时 D1 和真实 workerd，经公开 API 创建/配对服务器、添加节点并查询 DNS；Miniflare 的 outboundService 仅将 example.com 的 A/AAAA 查询交给 curl 经代理转发到固定 Cloudflare DoH。不模拟 DNS 响应、不配置代理节点，也不连接返回的 IP。此测试需要 curl、可用的本地代理与公网；没有环境变量时明确跳过，不加入离线回归套件。它验证代理辅助的本地 Worker 成功路径，不证明人工预览或部署环境的直连可用，也不替代浏览器成功分支验收。

脚本资源诊断（POSIX，仅独立本地进程组）：`node apps/worker/test/integration/script-resource-probe.ts`。当前本地 workerd 同步死循环需要 4 秒外部强制终止，命令预期退出 1；这是已发现的执行安全缺口，不是普通测试成功项。勿移除外部看门狗或在人工预览调用这类脚本。细节见 subscription-engine.md。

本地 JSON 模板检查：`pnpm template:check packages/subscriptions/examples/template.json packages/subscriptions/examples/context.json`。替换为自己的模板和安全节点上下文即可离线调试，输出为不含连接凭证的编排草案；具体输入、错误及线上验证边界见 [订阅编排](subscription-engine.md#本地-json-模板调试2026-11-02)。

QuickJS 候选隔离引擎诊断：`node apps/worker/test/integration/quickjs-resource-probe.ts`（POSIX，本地 workerd 需允许创建监听器）。固定测试源码，独立进程组/10 秒看门狗，非默认回归；结果与剩余闸门见 脚本引擎评估。不能直接用子模块命令绕过父进程看门狗执行未知脚本。

JavaScript 本地调试可运行 `pnpm script:check packages/subscriptions/examples/recipe.js packages/subscriptions/examples/context.json`。命令复用网站隔离执行器，具有独立进程超时保护，输出安全编排计划。输入格式及上传流程见 subscription-engine.md 的本地 JavaScript 调试章节。

本地 D1 快照及恢复命令为 `pnpm db:backup:local backup source.sqlite new-backup-directory` 与 `pnpm db:backup:local restore backup-directory new-target.sqlite`。恢复目标应处于独立持久化目录，并沿用原 D1 配置和加密密钥。操作步骤和快照时点范围见 [本地备份恢复](local-backup.md)。

Agent 队列恢复联调可运行 `node --test apps/worker/test/integration/usage-agent.ts`。测试由真实 Go 发送器向独立本地 Worker 上报，先确认原队列批次，再恢复快照重放，检查服务端批次数和精确流量累计。Go 全部检查使用 `go test -race ./...`。

慢网浏览器验收脚本位于 apps/web/test/integration/slow-network.cjs，使用已安装的 Playwright。PALSPROXY_PLAYWRIGHT_MODULE 可指定模块路径，PALSPROXY_CHROME_BIN 可指定 Chrome 路径，PALSPROXY_TEST_ORIGIN 默认 http://127.0.0.1:8788 并限定回环地址。先启动带固定测试账号的独立本地预览，再运行 `node apps/web/test/integration/slow-network.cjs`。脚本会创建“慢网验收”前缀的合成来源和订阅，使用受控延迟、列表请求失败和提交回执丢失验证恢复行为。每次通过正式登录执行，结束后退出。

真实客户端链路联调使用 `PALSPROXY_MIHOMO_BIN=/绝对路径/mihomo node --test apps/worker/test/integration/managed-agent.ts`，包含回环监听、真实 Trojan 传输、显式测试 CA、共享撤销与配置重新加载，测试上限 240 秒。客户端版本和验证范围见 [客户端矩阵](client-compatibility.md)。

SS 原生 TCP/UDP 密码组合联调使用 `PALSPROXY_MIHOMO_BIN=/绝对路径/mihomo node --test apps/worker/test/integration/ss-client.ts`。需先核对官方二进制，测试使用回环服务、独立 D1 和合成凭证，覆盖三种密码组合、错误密码、特殊字符及同一订阅的配置刷新。

跨成员浏览器验收脚本为 apps/web/test/integration/sharing-journey.cjs，沿用上述 Playwright/Chrome/本地地址环境变量。使用固定 Alice、Bob、Carol 测试账号，创建“跨成员页面”前缀合成来源和订阅，验证 Bob 在页面发现/创建、Carol 被排除、Alice 查看脱敏使用摘要、网页撤销分享以及 Bob 旧订阅拒绝下载和显示来源不可用。各成员使用独立浏览器上下文，测试结束退出全部会话；成功运行保留已改为私有的合成来源和引用它的测试订阅。

sharing-journey.cjs 同时使用固定 Owner 创建隔离测试分组，验证新增 Carol 在 Alice 确认前不可读、编辑页显示“当前名单已确认 1 人 / 新增待确认 1 人”、确认保存后 Carol 可读，以及移出 Bob 后立即不可读。成功结束时来源恢复私有；保留测试分组与合成订阅，避免改动已有业务资源。

邀请入口浏览器验收为 apps/web/test/integration/invitation-entry.cjs，使用相同 Playwright/Chrome/本地地址环境变量。目标预览须开启密码登录且 GitHub 不可用。脚本不创建账号，在中英文 390×844 页面检查格式错误、空值、重复邀请参数、同标签页连续链接更新、地址片段清理和 GitHub 不可用提示。它不消费真实邀请，也不替代 GitHub 外部回调验收。

DNS 成功结果的浏览器联调可在 dns-live.ts 命令上增加 PALSPROXY_TEST_DNS_BROWSER=1、PALSPROXY_PLAYWRIGHT_MODULE 和 PALSPROXY_CHROME_BIN。先 pnpm build。浏览器路由提供本地 dist，并将带真实测试会话的 API 请求保留原地址分发至隔离 workerd；解析器仍经固定本地代理查询真实 example.com A/AAAA。脚本逐项核对响应地址与 TTL，在中英文 390×844 视口检查无横向溢出；PALSPROXY_DNS_SCREENSHOT 可指定英文截图路径。测试用正式会话签发器建立临时身份，不创建生产认证入口，不写人工预览数据，不模拟解析结果。

真实前端布局与业务对齐验收使用 apps/web/test/integration/product-journey.cjs，沿用 Playwright/Chrome/回环地址变量和固定 owner。覆盖独立详情路由/刷新、侧栏与手机 Sheet、中英文、来源一次创建订阅、加入已有订阅先确认后保存和链接不变、成员可见来源及只读模板历史。可选 PALSPROXY_SCREENSHOT_DIR 保存当前视口截图。测试创建“页面还原验收”前缀的 example.invalid 来源与订阅，不修改真实代理节点；测试后退出。

A0 对齐浏览器回归使用同样的环境变量。`alignment-navigation.cjs` 覆盖登录目标、旧入口、导航/刷新/弹窗草稿保护、记录独立保存和暂停确认，创建“设计对齐 A0”合成来源与订阅。`alignment-forms.cjs` 检查账户、站点、Key 和分组表单取消，检查过程中不提交业务变更。`invitation-state.cjs` 从真实管理表单创建一条合成邮箱邀请，在中英文手机查看状态并撤销，结束保留已撤销记录；不消费邀请或连接真实 GitHub。均位于 apps/web/test/integration，退出测试会话后关闭浏览器。

`form-conflicts.cjs` 创建独立“表单冲突验收”服务器，验证名称/成本草稿分别保存、外部修改后的显式恢复、后台读取失败与字段错误；不配对或启动 Agent。`group-form-conflicts.cjs` 创建独立分组，验证改名与名单草稿分开保存、外部改名冲突与成员保留。`source-selection.cjs` 创建“来源批选验收”私有合成来源和订阅，验证服务端筛选、批量创建/加入、保存前检查、链接保持和中英文手机布局。均沿用上述本地地址、Playwright/Chrome 和截图变量，保留测试资源，不修改已有分享。

## 受控探测真实链路验收

`PALSPROXY_TEST_TARGET_IP=<当前公共IPv4> node --test --test-timeout=120000 apps/worker/test/integration/node-probes-agent.ts` 启动隔离 Workers/D1 和 Go 测试进程，执行正式节点配置拉取、managed 探测同步、SOCKS 认证、实际 HTTPS 访问、执行器回执丢失恢复与计量清理。目标固定为 `https://cp.cloudflare.com/generate_204`，先经可信 DNS 核对当前 A 记录，再传入选定地址。未设置变量时明确跳过，此项需要可访问公共目标的网络。

测试仅在 `_test.go` 中映射执行器到本机节点的路由和解析，并用本机 HTTP 替代外部执行器的 HTTPS 入口。节点出口仍连接真实公共IP，HTTPS 使用系统信任链和原目标主机名。生产代码没有测试开关或地址校验豁免。该测试证明本机跨进程业务链路，部署后的执行器公网 HTTPS、运营网络和多地址覆盖仍需独立验收。临时身份字节由实际传输产生；普通成员跨探测保持原连接和计量epoch，其上传/下载各10字节断言验证探测流量隔离。

### 原生来源抓取

默认无需独立服务或凭据。专项为source-fetch.test.ts、runtime-adapters.test.ts及integration/source-fetch.ts、source-headers-fetch.ts；后两者使用真实workerd/D1和合成上游，不宣称公网验收。

## 本地定时任务

Wrangler dev 不会自动触发 Cron。需要验证已排队的来源刷新、自动生成等任务时，使用平台本地入口并明确任务表达式，例如来源检查 `curl --get http://127.0.0.1:8788/cdn-cgi/local/scheduled --data-urlencode "cron=4-59/5 * * * *" --data-urlencode "time=240000"`。它只执行该维护槽位，其他任务表达式见 `domain/background-schedule.ts`；不再有执行整站所有任务的默认入口，也不是单来源重试接口。time只选择任务槽位，授权/冷却期仍以当前时间判断。手动同步任务仍要求原会话或 Key 有效：注销会话会使其授权失效。处于冷却期时保留真实等待，不修改任务/抓取时间戳。测试不得把 HTTP 200 的“已排队”当成节点导入成功。

2026-11-07后续核验：保留正式会话至调度结束，通过刷新API与本地scheduled入口成功导入5个真实节点，sync=succeeded、last_error=null；来源保持private，退出测试会话。Git可见文件扫描未发现订阅域名。此前0节点及冷却/会话失败为历史状态，不能覆盖本次成功结果。真实URL、路径和节点凭证未写入文档或仓库。

## 后端开发批次与验证范围

按[后端发布计划](backend-release-plan.md)顶部三个交付批次实施。按完整领域合并开发与验收，业务默认验证D1/Supabase RPC；原生PG仅用于迁移和必要事务诊断，不作为每个切片第三套全流程门槛。复用已有Cron、签发和业务证据；仅新变更或失败扩大测试。不要以小函数改动、文档更新或测试数量代替流程进展。

发布关键路径进一步收敛：预算层重构和极限优化不再预设为发布任务，仅修复当前流程或代表负载中的实际缺口。相邻批次与最终候选使用同一版本且证据适用时复用回归结果；不重复验收。状态页只维护顶部当前摘要，历史证据集中于同批记录。以 backend-release-plan.md 的“再次精简”节为准。
