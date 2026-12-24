# 测试 Playbook

当前部署使用 [Supabase HTTPS RPC](../supabase-self-hosting.md)，D1 预算用例只覆盖旧环境。
验收范围必须覆盖[目标与约束](../project-constraints.md)中的部署架构和预算，不只覆盖业务响应。证据注明本地/Cloudflare、Free/Paid、模拟/真实、网络路径及外置helper；Cloudflare原生验收必须证明停用外部中央helper后流程仍可完成。预算记录目标负载、CPU/请求/D1/调度及余量，无法测量就明确未验证。

用于本地开发和批次验收。先读 [操作索引](README.md)；环境准备见 [开发流程](../development.md)、[本地实例](../local-instance.md)。所有命令从仓库根目录执行，标明例外的除外。

网络超时专项应覆盖子阶段早于总context截止的情形：DNS、响应头和正文独立超时均需返回稳定错误码，不能仅测试总context取消。Cloudflare容器实验的实例列表可能滞后，清理需分别核对应用、Worker、namespace和镜像；失败路径也尽量先保存指标，明确未执行用例，不用本地RSS替代云端观测。一次实验授权不延伸到追加复验。证据见来源实验。

验收弹窗和抽屉时保持浏览器读取的构建目录不变，避免并行构建清除已加载页面引用的分包。按角色等待内容，测量布局前等待 CSS 进场动画结束，并检查 Motion 抽屉的 transform 已归位。仅关闭截图动画无法保证弹簧位移结束。另验 Escape、触发控件焦点回归、窄屏滚动和减少动态效果。见UIArc 实测。

跨订阅复用先用同名别名指向不同来源，检查按来源身份匹配。再尝试缺失上游组、重名组和撤销，保存后回读订阅，逐项比较来源、规则及 DNS。见按用途复用模板。

检查紧凑策略菜单时，分别用桌面和手机视口确认选项文字只有一行，不能用桌面行高限制手机触控区。切换策略后核对 YAML 不残留专用参数，保存后对照渲染配置。见组策略与测速。

用 `template-clash-browser.ts` 检查本地导入、原始连接字段未上传、固定版本、冲突取消和三个客户端的规则出口。确认框与页面触发按钮同名时，取消后先等对话框移除并检查焦点回到原按钮，再测试键盘重开。见模板库验证记录。

用 `subscription-layout-browser.ts` 核对方案库的首次空状态、筛选无匹配、桌面导入区、手机节点摘要、详情抽屉和返回焦点。设置 `PALSPROXY_SCREENSHOT_DIR` 留存脱敏图。来源与命名使用草稿，用例先在抽屉点“完成”，再检查主页面的变更和保存。智能分流在主页面断言候选数，打开对应服务的抽屉后再核对节点名。用 `smart-routing-browser.ts` 验证调整、阻断提醒和保存后的实际下载。检查滚动时先将控件置于视口中部，等待操作结果显示和浏览器绘制后比较滚动位置。收起内容后以新的最大可滚动距离为上限。见双语布局验收。

验收来源批量改名时，用同一连接的两个别名互换名称，核对节点 ID、上游线索、标注、固定选择和原凭据。浏览器预览测试等待订阅影响加载完毕再截图，确认已选、取消选择、筛选外节点的实际保存结果。见批量改名验证。

验收来源粘贴更新时，先保存一条带筛选或部分勾选的改名规则。重载详情后用同一批合成节点的 YAML、Base64 连续更新，检查前后缀只出现一次、未选名称和固定引用不变。核对请求无原文、关闭预览零写入，截图避开输入框。见重新粘贴更新。

订阅编辑器改动先按本地试用记录核对两条路径。一次撤销应一起恢复新增来源与成员。验证多组匹配时分别检查候选数、规则路径和预览结果。

验收上游策略组时，分别验证保留策略和仅跟随节点。先保持组名并替换成员，刷新来源后检查实际输出。再改组名，确认原引用提示重新绑定且没有自动扩大选择。用合成连接验证跨页全选、搜索后保留已选项和撤销，真实来源原文与凭据不进入试用库或截图。

验收规则模板与 DNS时，保留一个重复条件和不同的原出口，核对草稿、撤销、回读、客户端预览和下载。用隔离目录与合成连接运行客户端检查。预置规则集通过语法校验、客户端实际拉取、到期自动更新是三项不同的证据。

验证结构化 DNS时，用一份共同支持的方案核对三端，再检查专用选项的阻断提示。若预览先报策略组不兼容，换用手动选择组单独核对解析设置。分别检查同一域名的查询出口和访问出口。Mihomo 校验 GeoSite 时在隔离目录提供本地地理数据，避免改写个人客户端目录。 验证推荐 DNS时，区分创建时省略 routing 和显式传空对象。用同一份订阅按目标格式分别预览，隔离目录不放 GeoSite 来确认默认方案的依赖。另用自建组作为 DNS 出口，比较预览和实际下载的组名。

订阅规则改动用 `subscription-local-routing-browser.ts` 对照表格和 YAML。用多页规则测试末行报错、放弃与撤销、预览、保存后回读。历史类浏览器用例先切换对应的页签，刷新按钮位于共用工具栏。见订阅规则与诊断验收。

验证分组时，在 `[data-slot="composition"]` 内检查搜索框、具体节点行及其组链接可见。仅检查行数或页面首张表格可能漏掉清单高度归零。

订阅输出格式用 `subscription-formats-browser.ts` 检查菜单边界、图标加载和选中后的名称宽度。设置 `PALSPROXY_SCREENSHOT_DIR` 后，对照 `format-menu-*` 和 `selected-*` 查看展开与收起状态。见菜单验收。

## 选择最小有效验证

检查订阅导出名称时，运行 `apps/worker/test/integration/subscription-aliases-browser.ts`，用同一条链接对照开关两端的下载和跨格式预览。用 `surge-cli --check` 分别检查方括号、同名、保留策略和组名冲突。见导出命名验收。

| 改动 | 开发中 | 批次结束 |
| --- | --- | --- |
| 文档、说明与导航 | 链接、命令与差异核对 | 文档检查；涉及下载内容则用 `node tools/export-skill.mjs` 重打包，再运行 `node --test apps/worker/test/skill-artifact.test.ts` 核对包内链接及示例 |
| Worker/共享契约/权限 | 相关 `node --test` 文件，含正负例 | `pnpm check`、`pnpm test`、`pnpm build` |
| 页面/交互/双语 | 对应浏览器流程、语言及错误状态 | 上述检查，加定稿页面截图对照 |
| Agent/协议/计量 | 相关 Go 包与跨进程测试 | 在 `apps/agent` 执行 `go test ./...`，相关 JS/原生联调 |
| 部署绑定、原生 Workers API | 本地检查及无生产绑定的受控远端预览 | 按部署 playbook 验证真实环境 |

改动在线 Skill 时，使用本地 Wrangler 访问 `/skills/palsproxy/SKILL.md` 和它的相对引用。要核对内容类型及文件内容，静态站点回退可能让不存在的文件返回 200 和首页 HTML。对照压缩包的公开文件清单检查一致性。本地核验记录

先完成一个相关业务批次再集中验收；同一时间最多一套完整回归。没有新改动或新风险，不重复全套。`pnpm dev:web` 是演示，真实前端使用 `pnpm dev:live` 加独立 Worker；不能把演示数据当实现证据。

`pnpm test` 在每次启动时执行一次完整 D1 迁移。普通用例各用一份独立的临时数据库副本。历史升级、指定迁移、备份恢复和直接执行 `node --test` 的用例仍按文件初始化。要复现 [CI](../development.md#ci-检查范围) 的某组失败，先运行 `node tools/export-skill.mjs` 生成下载包。复现第二组可执行 `NODE_OPTIONS=--test-shard=2/4 pnpm test`。新增直接引用 Web 代码的 Worker 测试时，在 [CI 的前端任务](../../.github/workflows/ci.yml) 中一并列出。

单文件专项设置与预期耗时匹配的 `--test-timeout`；没有进展时检查本轮进程和依赖，不无限等待或叠加新测试。中断记为 cancelled/未完成，不能算通过；只停止已确认属于本轮的进程。

## 中文工作目录

将文件 URL 用作 Vite 别名或传给子进程时使用 Node 的 fileURLToPath。直接取 URL.pathname 会保留中文和空格的百分号编码，文件存在也可能报告找不到模块。HTTP 路由仍按 URL 处理。见本地构建和备份检查。

## 常用定向入口

订阅输出变更可用 `node --test packages/subscriptions/test/client-output.test.ts apps/worker/test/subscription-exports.test.ts` 比较同一份输入的预览、导出和链接。Base64 先解码再检查脱敏，通用链接单独验证客户端识别、固定格式优先级和响应类型。用带目标地址限制的必选来源验证列表无法绕过限制。见多格式输出验收。

服务器列表用 `machine-inventory-browser.ts` 与 `machine-attention-browser.ts` 检查计数链接、提示、异常重试和按需展开。桌面同时检查表格容器与页面的横向滚动，页面没有溢出时仍可能看不到末列。首版订阅链接按 [M02](../product-rules.md) 运行 `subscription-overview-browser.ts` 验证默认链接，`subscription-links-browser.ts` 依赖后置的多链接管理入口。见状态与密度复核。

列表筛选与选择保留可复用 `source-cards-browser.ts` 和 `subscription-list-browser.ts`。从列表进入订阅详情会触发只读的 `POST /api/v1/subscriptions/preview`。按路径和动作核对请求，单独断言列表筛选无写入。见列表与页签复核。

```sh
# 例：探测诊断、GitHub 诊断、备份恢复；按当前改动选文件
node --test --test-timeout=90000 apps/worker/test/probe-diagnostics.test.ts
node --test --test-timeout=90000 apps/worker/test/github-diagnostics.test.ts
node --test --test-timeout=90000 apps/worker/test/local-backup.test.ts

# 跨进程真实 Go ↔ Worker，使用独立临时数据库
node --test --test-timeout=90000 apps/worker/test/integration/usage-agent.ts
node --test --test-timeout=420000 apps/worker/test/integration/managed-agent.ts
```

原生客户端入口与环境变量见 [开发流程](../development.md)。二进制从官方来源获取并核对摘要；测试不会替你下载安装。`subscription-client.ts` 配置校验与启动客户端实际传输是不同证据层级，后者读 [Agent 与客户端](agent-and-clients.md)。模板/脚本本地计划测试也不代表实际连接通过。

临时Worker验收也须带上产品入口所需的WASM加载规则；即使本轮不开启脚本，入口静态导入仍需要CompiledWasm规则。复用supabase-rpc-worker夹具和source-subscription-http共同流程，区分本地HTTP、真实Worker与Free验收。不要把同Worker自引用下载链接当成普通外部URL来源的成功抓取证据；该夹具曾返回source_http_error，具体平台原因未断言。后续使用公共HTTP回显服务的纯合成Trojan URI完成真实URL导入/刷新；仅隔离数据回拨上次尝试时间模拟间隔到期，不降低生产刷新限额，不向回显服务发送真实订阅或凭据。见公开入口验收记录。

## 可复现的浏览器验收

Surge 默认指纹可固定节点 ID，对比指定指纹与未指定指纹的预览和下载，检查输出一致、兼容性清单无额外条目，另查 Mihomo 与 sing-box 是否保留原值。AnyTLS 空闲会话设置也用此方法覆盖 Surge 与 Surge (macOS)，另选仅含这类节点的必选来源验证复制链接。客户端离线检查使用合成配置。验证 Surge VLESS 时先核对 Mac 客户端版本至少为 6.12.0，再用 `surge-cli -c` 分别检查完整配置与脱敏预览。

Base64 与节点别名需分别核对解码条数、唯一连接数、实际保存和下载的条数。说明行放在合成节点列表开头，分别检查原文、Base64、强制格式和粘贴路径，确认说明不占节点序号且不随网页创建请求发送。用同参数不同名称的合成节点检查别名保留，核对未指定、显式关闭和显式启用证书校验的差异。上游参考代码不接触真实正文。

混合订阅与客户端参数用合成配置同时覆盖全部失败、部分失败和全量可用。检查未确认时没有创建请求、改动正文后清除跳过选择、确认后请求中没有诊断数据。对照下载配置检查显式 0、false 和时间单位。截图前遮盖正文。验证用户文件时用离线浏览器加载已构建的 Web Worker，只读取计数和字段比对结果，不连接节点。

本地解析粘贴内容使用 `apps/worker/test/integration/source-create-browser.ts`。从创建订阅页添加来源，检查无效输入恢复、切换后的草稿隔离、保存后自动选择和下载内容。大规则表用合成 ClipboardEvent 触发实际粘贴处理，核对插入长度、创建请求体和下载结果，避免用逐字输入模拟粘贴。截图留在输入前，避免保留正文。数据库专项使用 `source-import-settings.test.ts` 和 `source-nodes-contract.ts`。本地隔离 PostgreSQL 运行迁移时需预建 Supabase 的 anon、authenticated、service_role 角色。

运行 `pnpm install --frozen-lockfile` 后，用 `pnpm exec playwright install chromium` 安装浏览器，再执行 `pnpm test:browser`。Playwright 版本已在开发依赖及锁文件固定，命令先构建真实 SPA，再使用临时本地 Worker 与 D1 依次验证来源创建、个人脚本、密钥签发和成员治理。测试使用合成账号，结束后销毁临时实例。

已有本机 Chrome 时，可通过 `PALSPROXY_CHROME_BIN` 指定可执行文件，复用同一受维护命令。运行时会从项目依赖加载 Playwright。桌面来源/订阅创建与编辑入口为 `apps/worker/test/integration/source-subscription-desktop-browser.ts`，两种语言都用 1440 × 1000，核对保存动作可见、来源变化检查及原链接保持不变；截图可通过 `PALSPROXY_SCREENSHOT_DIR` 指定保存目录。

## 权限与用户流程

原生 ACME：先运行 `acme-client.test.ts`、`acme-client-runtime.test.ts`、`native-acme-orders.test.ts`；签名在无 Node 兼容层的 workerd 执行，D1 验证先持久领取再发请求、并发单次提交和重启恢复。可选真实 CA 只读检查用 `PALSPROXY_TEST_ACME_LIVE=1 node --test --test-timeout=60000 apps/worker/test/integration/native-acme-live.ts`；本地网络需代理时显式设置 `NODE_USE_ENV_PROXY=1`、`HTTPS_PROXY` 和环回 `NO_PROXY`。该测试只查找不存在的临时账户，不注册、不接受条款、不签发；必须核对真实 CA 的 `accountDoesNotExist`，不能把任意网络失败算成功。见验证记录。

对照 [信息架构](../information-architecture.md)、[页面规格](../page-specifications.md)、逐页审计。覆盖所有者、可见成员和无权成员；检查一次提交生成默认链接、分享范围变化、旧链接失效、版本冲突、幂等重试、部分失败。来源分发 IP 窗口不能当作真实设备在线数。

UI 验收包含桌面/移动端、深链接刷新、zh-CN/en、键盘和慢网下的加载/空/错误状态。API 通过不能代替视觉和操作验收；截图一致不能代替真实授权与数据。测试账号只用于隔离环境，不导入正式站点。

## 结果与收尾

记录执行命令、代码/部署身份、通过/失败/跳过、耗时及未覆盖范围。保留失败对照，不用后一次成功覆盖前一次失败；条件不满足的可选客户端测试必须写成跳过。停止本轮创建的进程、清理合成夹具，保留用户正在手测的实例与真实来源。证据按 [索引维护规则](README.md) 收入同批记录。

## 后台SQLite DO与Free预算

分步服务测试使用`native-acme-issuance.test.ts`，DO运行边界使用`background-durable.test.ts`；后者运行真实workerd SQLite namespace并经正式API创建Trojan来源/订阅。inline用于本地对照不能替代durable模式。云端分别采集父Worker与DO的CPU/墙钟，注明对应版本和样本数；DO等待I/O也可能计duration，估算按128MB及全日调用频率，并核对账户其他用量。DO默认CPU与普通Free Worker不同，不能用同一10ms覆盖值测出错误结论。合成校验证明计算边界，真实D1/CA与实际Free套餐仍需独立验证。依据见[ADR0012](../decisions/0012-sqlite-durable-background.md)及分步记录。

## 首版观测与预算验证

使用heartbeat-journal、agent-presence、presence-retention、resource-history专项验证同一日志、boot栅栏、最新head与每轮10000有界清理；用agent-telemetry/exchange验证匹配观测整体回滚、配置变化不采信旧版本证据与撤权。Go测试只模拟当前exchange/control-snapshot/telemetry，不模拟旧端点回退。

packed-usage、derived-usage与agent-usage-storage验证原批次不可变、未知ACK重放、最新采样而非到达时间、计数倒退/同时点冲突、大整数和无关epoch索引边界。生产汇总先按机器/时间筛批次再展开，不全表聚合。旧存储表应不存在，不保留混合读取验证。

跨进程managed-agent.ts使用真实Go与workerd验证Trojan TLS、稳定单控制请求、分享撤权/重入、暂停恢复、断网停机、SIGKILL后原批次原内容重放和机器撤销。浏览器集中验证容量、列表、详情、双语/手机/桌面/键盘。预算来自正式API D1 meta并包含限流与索引；区分冷/暖态、清理、规划预留和实测，CPU/长期存储及真实Free不因本地通过而签收。证据见写入记录。

用量频率/时间索引改动须验证300秒有效区间、390秒抖动边界、真实断档与纳秒from,to)边界；machine-traffic.test.ts保留owner/Key撤权及过密采样的有界拒绝。`node --test --test-timeout=180000 apps/worker/test/integration/usage-storage-budget.ts`以本地D1四Agent/四成员/31天35712条历史测meta与EXPLAIN，并对比相同payload的rowid/聚簇布局；必须记录真实成员数、增量JSON和物理size_after，不能以单成员或字符串字节冒充完整存储。此测试不证明云端CPU/Free或整日运行。默认五分钟页面用economy-traffic-browser.ts从正式API上报并检查双语精确区间表；监控曲线位于服务器详情overview中的监控区。见[写入记录。

自动retention用storage-retention.test.ts验证真实物理size_after下降、80/60滞回、时间槽重派抑制、旧epoch head下128候选游标、本月/近8天/最新基线、在途策略撤销、哈希冲突和清理后继续增量。不要仅把JSON设空或量逻辑字节后宣称释放物理空间。长历史入口usage-storage-budget.ts另验证四Agent/31天原明细回收与月总量；storage-retention-browser.ts验证新管理区域、明细截断提示、真实数据表和保护告警。旧usage-browser的保存/取消定位到有名称的原表单，不跨两个独立表单取同名按钮。清理读写、租约/状态及新增索引纳入预算；每15分钟最多32条且时间槽去重，不能用并行手动调用冒充正常调度吞吐。见记录。

写入保护专项使用真实workerd/SQLite DO并发预占和D1 meta，不只测内存计数。必须从SPA启动验证普通池熔断后仍可打开管理员恢复页面：system/status也是恢复依赖。修改保留间隔时使用绝对时间桶，验证快→慢切换无长期停摆；并将DO自身请求/行写成本纳入Agent容量，勿只看D1。原记录见数据库预算批次。

## 安装与升级文档验证

从 README、[自托管入口](../self-hosting.md#选择安装方式)和两套 Skill 分别走一遍。核对路径、标题锚点、命令参数与开放状态。站点的 `/install`、安装器的 `web` 和命令行 `install` 使用不同授权与建库步骤。检查文档中的示例不含真实凭据。

- 修改[业务 Skill](../../skills/palsproxy/SKILL.md)或随包用户文档时执行 `node tools/export-skill.mjs` 和 `node --test apps/worker/test/skill-artifact.test.ts`。核对在线目录、压缩包和文件清单一致。只引用包内存在的相对路径。
- [部署 Skill](../../skills/palsproxy-deploy/SKILL.md)不从面板分发。复制该目录到独立位置，检查脚本、相对引用及来源证明。运行 `node --test tools/site-package.test.mjs tools/site-upgrade.test.mjs tools/worker-update.test.mjs` 覆盖推荐撤回、附件缺失、摘要变化、安装器接入和维护窗口。可信正式附件缺失时应在执行前停止。
- 浏览器回归先构建网页，再执行 `node --test --test-concurrency=1 apps/worker/test/integration/install-browser.ts apps/worker/test/integration/site-upgrade-browser.ts`。详细的数据库演练和模拟云接口见下节。它们不能替代[真正的云端授权和切流验收](release-verification.md#自托管安装与更新验收)。

## 双数据库定向验证

浏览器新装先运行 `bash tools/test-postgres-release.sh --install`，需要本地 Docker、OpenSSL 和 psql。在隔离 TLS PostgreSQL 中执行完整 SQL，检查账本、固定 RPC、首位所有者绑定、退出再登录和重复初始化保护。CI 的 build 和 panel 任务在构建后使用 `PALSPROXY_TEST_BUILT_SQL=1 bash tools/test-postgres-release.sh --install`，先比对实际下载文件与迁移来源，再执行文件。构建后运行 `node --test apps/worker/test/integration/install-browser.ts`，用本机 Chrome 检查中英文新装、恢复文件、错误 SQL 拦截与重试、接管和维护窗口。版本、云数据库状态和策略保存使用浏览器模拟响应。定时授权和真实数据库变更拦截由下列站点升级测试覆盖。真实新账号验收见[推荐版本](../versioning.md#更新推荐版本)。

站点确认升级的专项验证使用 `node --test tools/site-upgrade.test.mjs`、`bash tools/test-postgres-release.sh --upgrade` 和构建后的 `node --test apps/worker/test/integration/site-upgrade-browser.ts`。数据库演练需在 PATH 提供 PostgreSQL 17 或更新客户端、tar，使用临时测试库和本地对象副本测试备份损坏、恢复到空库、迁移中断、补装 RPC 和只读复查。浏览器用真实本地登录验证权限和手动入口，再模拟升级回执验证确认与重开。以上不提供云端验收证据。

本机网页授权运行 `node --test tools/web-installer.test.mjs`、`pnpm build:installer` 和 `node apps/worker/test/integration/web-installer.mjs`。浏览器使用项目 Playwright，已有 Chrome 可通过 `PALSPROXY_CHROME_BIN` 指定。桌面新装、手机接管、取消、重复提交与跨站拒绝使用合成数据和本机回调，外部导航由测试拦截。数据库事务和所有者绑定另用上面的 `--install` 验证。真实账号验收按[本机网页授权](../self-hosting.md#本机网页授权)，只使用获授权的隔离资源。核对回环地址能否注册、授权范围、Wrangler 上传、SQL 长度与事务、登录和单版本流量，验证中途撤权阻止写入、完成后旧令牌失效、接管前后原链接和版本不变。模拟通过不能作为云端验收。

[云端迁移演练](../../apps/worker/test/fixtures/cloud-upgrade.mjs)复用预编译工作流的 `bash tools/test-postgres-release.sh --installer work/packages/*.tar.gz work/packages/*-installer.mjs`，参数必须是同批构建并核验过的归档和安装器。面板升级使用临时 TLS PostgreSQL、实际包内迁移与禁网 Docker 恢复。以合成站点验证并发拒绝、备份损坏、无有效所有者、迁移完成但切流前恢复点失效、丢失上传回执和独立恢复命令。R2 和流量接口均为模拟。另在已获授权的独立资源验证真实 R2 私有访问、令牌权限、恢复成本、旧版兼容性、单版本流量和故障恢复。未通过时不得开放推荐路径。

`pnpm deployment:package --test` 验证归档去重、离线清单及迁移，并用[解包后的面板](../../apps/worker/test/integration/prebuilt-panel.mjs)实际访问两种架构的默认与摘要路径，核验登录、创建来源、订阅和下载。记录第二次 Wrangler dry-run 的 gzip、静态路径合计、归档、冷下载与更新包字节。

独立升级另跑 `node --test tools/worker-update.test.mjs`。用本次构建产生的归档，在新的私有目录解出 `updater/`，按 [Prebuilt site 工作流](../../.github/workflows/site-package.yml) 运行 `independent-update.mjs`。本地 workerd 使用实际更新包，Cloudflare、GitHub、面板及流量都是模拟响应。验收覆盖只认已核准摘要、授权撤回、禁止迁移、切换结果不明时不重放写入、原版回退和第三方变更保护。真实站点开放前另验收 CPU、内存、子请求、DO 读写与流量。每次最多 8 个上传批次、12 MiB 压缩体积、25 MiB 解压体积，失败关闭。记录完整安装器回退路径。

测量增量时，可给 `independent-update.mjs` 追加第三个参数，指向上次解包的 `assets/` 或同配置的旧版 `dist/`。省略时模拟平台已有全部大文件、缺少全部小文件。指定时按内容 ID 计算缺失项，大文件缺失则停止。分别记录更新包下载、创建上传会话、资源上传和提交版本的请求体字节。只读对照目录，不改变版本准入。

在仓库根目录运行 `bash tools/test-postgres-release.sh`，需要已安装项目依赖、本地 Docker 和 OpenSSL。脚本创建启用 TLS 的临时 PostgreSQL 17 容器，只监听本机随机端口，退出时清理。无需配置外部测试库、Supabase 密钥或 Wrangler 登录。此检查在 CI 的 `panel` 或 `build` 任务中运行一次，独立于 `pnpm test`。

[升级用例](../../apps/worker/test/integration/postgres-release.ts)按迁移文件还原空库、v0.1.11 和 v0.1.12 的数据库结构，使用当前代码写入合成数据。在 0113 上先复现库所有者可读、服务角色得到 `42501`。升级后检查原会话、公共 RPC 的执行权限、服务角色保存和回退规则，以及重复迁移和安装 RPC 后保留的数据。这里直接调用 PostgreSQL 函数，未运行旧版 Worker 或 Supabase Data API，云端验收另行执行。

D1保持常规本地回归。PG身份阶段使用`test/fixtures/identity-contract.ts`的同口径契约；真实PG测试单独显式提供`PALSPROXY_TEST_POSTGRES_ENV`私密文件路径，不将连接串放命令行。只用随机项目schema，迁移前校验SHA256和归属，清理只触及自建schema。云端Hyperdrive测试须显式`PALSPROXY_TEST_HYPERDRIVE=1`，会创建/删除独立短期Worker、受限角色及Hyperdrive/公共CA；核对环境和既有授权，不误部署正式实例。

Supabase可能默认OrioleDB beta；本项目迁移局部使用heap，不能以关闭FK/降低隔离绕过事务错误。Node连接成功不代表Workers能使用相同CA：当前自定义CA直连明确拒绝，云端使用已验证的Hyperdrive verify-full路径并关闭查询缓存。仅服务器确认40001/40P01终止的SQL-only事务可有限重试，未知COMMIT不重放。原文对照、失败保留、清理和验收范围见双后端批次。

Supabase HTTPS验收入口为`test/integration/supabase-rpc-http.ts`，显式环境PALSPROXY_TEST_POSTGRES_ENV指向忽略的私密文件；加PALSPROXY_TEST_RPC_WORKER=1才创建短期Worker。它会创建唯一public包装函数及随机schema，原子撤销公开角色权限，仅service_role调用，按归属评论精确清理；没有通用SQL执行函数。fixture依赖的public包装函数必须在测试主体finally清理，不能排到schema/连接after钩子之后。Workers不支持redirect:error；使用manual并显式拒绝3xx，不能跟随跨源携带Secret。实测证据见同批记录。

正式身份RPC契约入口为`test/integration/supabase-identity.ts`；产品入口云端验收为`supabase-identity-worker.ts`（显式PALSPROXY_TEST_RPC_WORKER=1）。三种后端共用identity-contract，不创建万能会话；会话夹具必须符合64位hex格式。标准fetch保存为对象属性时保留globalThis接收者。准备/上传阶段先核对Wrangler授权，短期Worker发布后仅只读就绪有界等待，写请求保留原幂等身份。

本地PG直连不稳时可显式PALSPROXY_TEST_PG_PROXY=127.0.0.1:10808；测试夹具用系统nc承载严格TLS原始字节，指定原目标SNI/官方CA。该可选路线只为本机验收，不进入Worker或正式适配器，不等于Workers原生支持Supabase CA。最终用独立连接核对已记录函数/schema不存在，不能只信fixture清理标记。见本批证据。

安全设置共同契约为`test/fixtures/security-contract.ts`，由D1/原生PG/RPC专项复用，云端在产品入口测试中验证会话撤销和访问策略。特别检查原请求重放后新会话存活、50+条稳定游标、防所有者锁死，以及真实数据库会话时间变旧而缓存Principal仍新鲜的情况；服务检查不能替代数据库原子条件。测试调用app.request须带与APP_ORIGIN一致的完整URL，不因夹具相对地址失败而放宽产品Origin校验。见安全设置记录。

邀请三后端共同契约位于`test/fixtures/invitation-contract.ts`。覆盖同服务实例并发命令的独立回执、密文存储、消费/撤销/权限变化后原链接不可恢复、owner不能恢复他人链接、请求预算按数据库UTC日计数。提取服务时不能把内部策略读取错误改成site:manage，从而破坏普通成员受限邀请Key；完整D1回归需保留该反例。PG公开能力/规范须按真实支持收敛；在Key未适配的历史阶段session_or_key应为session，0006之后才按已实测操作开放Key，不能只改顶层api_keys布尔值。证据见同批记录。

成员三后端契约位于`test/fixtures/member-contract.ts`，入口为member-contract.test.ts、integration/postgres-members.ts及supabase-members.ts，云端复用supabase-identity-worker.ts。检查管理员不能升权/编辑所有者、最后所有者保护、真实分组筛选/Key计数、并发revision、停用及恢复后旧凭据不复活；头像检查规范化、错误hash、删除和非法图片的原子拒绝。造数Key仅用于统计/撤销，不作为Key认证成功证据。RPC大图边界测试须同时验证普通动作仍64KiB，不能因支持头像全局放宽；公开目录须等来源授权迁移。见同批记录。

凭据/站点、审计及公告共同契约分别是`test/fixtures/{credential,audit,notice}-contract.ts`，D1与原生PG/RPC用相同正反例。检查创建命令并发的receipt独立性、原Token密文、真实会话变旧、Key scope/名单/角色在服务对象创建后被撤回、20个Key上限；数量上限可批量填槽，最后溢出必须走正式服务。审计验证秒/毫秒同秒顺序、55条稳定游标、他人游标不可访问、请求/任务/版本关联及当前权限决定的目标。公告验证动态分组/归档、发布后禁止编辑、撤回立即收权、旧回执失效与可见游标；普通响应不得含作者/分组名单。

云端夹具中的Wrangler上传可能刷新本地OAuth；清理前重读当前凭据，禁止沿用上传前缓存。清理失败记录安全HTTP状态与精确manifest，保留业务断言/整轮失败的区别；按唯一Worker名恢复清理并现场确认404，再重验集中流程。PG代理握手失败后的清理必须有界并释放nc，不让client.end无限悬挂。上述经验与失败保留见治理批次记录。

## 原生来源与退役服务测试

来源用source-fetch.test.ts验证边界，integration/source-fetch.ts及source-headers-fetch.ts使用真实workerd和合成上游；不再启动外置抓取器。多次刷新使用隔离source-interval夹具推进该来源窗口，不关闭产品限流。浏览器刷新后等待最新页面修订再提交，避免旧修订影响下一步。签发HTTP回执替身仅允许在test/fixtures/external-issuer.ts，产品使用原生ACME。见本批证据。

Supabase隔离Worker测试若在上传前返回Cloudflare 401/10000，先使用官方Wrangler刷新现有OAuth会话；不要自行实现刷新或输出凭据。测试夹具已在401时执行一次官方刷新并重读凭据。新workers.dev域名的只读就绪检查可做有界网络重试，不能将TLS失败算业务通过。修改操作复用原幂等身份，结束按manifest核对清理。见双库记录。

来源双数据库契约位于`test/fixtures/source-service-contract.ts`及`source-refresh-contract.ts`：复用实际SourceService验证节点加密/稳定ID、当前Key权限、分享撤权、URL任务租约与设置变更、周期委托版本/退避及受限Key身份合并。只在隔离夹具中调整到期时间和租约，不等待自然周期；数据库提交仍执行真实当前授权检查。

`source-refresh-runtime.ts`运行实际`entry-supabase.ts`的workerd scheduled→SQLite后台DO→真实隔离RPC，不绑定D1；合成上游与代理转发仅属测试。来源任务需检查SQL状态和下一版本，不能仅凭scheduled调用成功断言业务完成。HTTP/定时/DO统一初始化RPC与QuickJS，打包同时检查D1和Supabase示例的WASM规则。此证据不能替代Cloudflare云端/Free预算及其余后台任务验收。见本批记录。

资产与订阅绑定共用`test/fixtures/recipe-service-contract.ts`，D1及真实PG/RPC入口分别为`recipe-service.test.ts`与`integration/postgres-recipe-service.ts`。上传不执行脚本；订阅实际绑定指定版本，切换到脚本使用真实QuickJS和Trojan输入；校验后撤销资产读取权限必须使整个订阅写入失败。目录查询验证版本顺序/游标、按版本引用、绑定切换和当前Key撤权，不能以总引用数替代授权后的订阅详情。见双库批次。

资产共享跨库契约为`recipe-sharing-contract.test.ts`和`integration/postgres-recipe-sharing.ts`，使用同一`fixtures/recipe-sharing-contract.ts`。检查发布版本固定、复制私有独立、撤回后的已成功回执重放，以及读取后撤回在最终复制事务回滚。PL/pgSQL行变量避免与表别名同名，42702需定位SQL而非放宽RPC错误处理；原失败及修复见双库记录。

资产生命周期双库测试复用`recipe-service-contract.ts`：先绑定/发布验证拒删，再撤回后删除最高版本并追加，必须跳过已删除版本号；整体删除后原删除请求可重放、上传回执不可重放，撤销Key后删除回执也拒绝。另直接执行UPDATE/DELETE检查不可变约束，失败后读回原密文内容，防止仅服务层拒绝却数据库未保护。原生PG测试只使用随机schema，详见双库记录。

订阅历史/恢复共用`subscription-service-contract.ts`的D1/PG/RPC契约：检查历史修订分页、解密详情、恢复确认、原子历史+回执和成功请求重放，再撤回来源分享验证预览阻塞、恢复失败且订阅修订不变。失败事件只收录确定业务错误，Key撤销及跨所有者历史读取必须拒绝；D1原有restore/history/failures专项保留，见双库记录。

命名链接共同契约`subscription-links-contract.ts`覆盖默认/命名凭据隔离、回执重放、标签/状态/轮换、父暂停、跨所有者和Key撤销后最终Secret拒绝；入口为`subscription-links-contract.test.ts`及`integration/postgres-subscription-links.ts`。既有`subscription-links.test.ts`还验证D1最后容量槽的并发，必须按实际后端区分该证据；链接管理成功不能代替下载准入验证。见双库记录。

下载身份共同契约为`subscription-delivery-identity-contract.ts`，入口`subscription-delivery-identity.test.ts`与`integration/postgres-subscription-delivery-identity.ts`。用真实Trojan来源与固定模板版本检查解析及准备，另建圈内可见但未选中的来源证明下载授权范围受inputs限制；暂停、轮换、父修订和分享撤回后旧身份必须拒绝。此专项不执行最终分发IP准入，不能报告完整下载通过；完整D1下载证据仍来自`subscription-download.test.ts`。见双库记录。

分发准入共同契约`distribution-admission-contract.ts`由D1与`integration/postgres-distribution-admission.ts`复用，检查跨所有者重复凭据关联、共享IP账本、最后名额并发、规范化IP、未知IP拒绝、撤权和窗口到期。有效窗口取所有关联组的最大值，即使某组未启用限制，夹具也须显式配置其窗口；不能改业务规则迎合测试。当前模型只采用账户级IP摘要，不运行旧owner-salted升级兼容测试。证据见双库记录。

最终交付共同契约`subscription-delivery-contract.ts`由D1及`integration/postgres-subscription-delivery.ts`复用。用共享Trojan+固定模板实际生成配置，读取分发计数与默认/命名链接下载时间；在admission返回后撤分享、更新策略或轮换链接，必须整体拒绝输出且不增加交付次数。IP准入账本与交付次数是不同事实，不要求已准入但未交付的IP名额退还。见双库记录。

配置输出共同契约`subscription-configuration-contract.ts`区分脱敏预览与完整导出：预览不能泄露节点主机/密码或计分发，links-only Key可以按权限导出但不能冒充配置读取；在链接读取后、最终交付前撤销该Key，必须拒绝输出且计数不变。D1最终预览竞态hook使用SubscriptionHistoryRepository.assertCurrent，对应共用授权事实入口；不再hook旧RecipePreviewRepository。证据见双库记录。

临时Cron验收需要给平台调度传播留出有界时间；以真实状态变化证明执行，不以已注册Cron证明任务运行。先关闭调度，再按exports删除声明退休本轮SQLite DO namespace，核对namespace和Worker都不存在。长测试清理遇401时可由官方Wrangler刷新既有OAuth并继续清理；保留测试失败与清理恢复的独立证据，不为恢复清理重跑业务。见云端后台记录。

### 官方分流与登录回调

- 官方脚本使用 `packages/subscriptions/src/official-routing.ts`。首版发布前运行 `node tools/official-routing.mts` 生成目录源码，使用 `recipe-builtins.test.ts` 对比实际生成结果并试运行副本。发布后行为修改需创建新版本并保留旧源码。
- 浏览器 fixture 拦截请求时，重定向后的请求可能绕开本地路由。模拟提供方可使用新导航返回本地回调，断言 Worker 的状态码与 Location 后再打开目标地址，另验会话、邀请消费和重放。见验证记录。

### 订阅详情单页

用普通成员合成来源在相同视口核对首屏来源名、客户端和复制按钮。切换格式后核对链接 target，排除节点后核对原链接输出，并另加一个匹配节点确认仍能自动跟随。检查页面读写时分别记录 subscriptions/preview 和 configuration-preview 两个只读 POST，不能把这两项当作保存或放行其他写请求。见本地验证。

## 订阅抓取代理


先跑 `node --test apps/worker/test/refresh-egress.test.ts apps/worker/test/source-fetch.test.ts`，设备程序在 `apps/egress` 运行 `go test ./...`。本地 HTTPS 联调若需临时 CA，用隔离构建的测试模块和模拟 WSS 对端，保持分发模块使用公共根证书。统计两次刷新实际直连次数，模拟首选断线后复查备用设备的成功时间、快照、路径和用量，另核对 429 冷却。截图避开配对码。

安装命令改动时运行 `node --test apps/worker/test/install-download.test.ts`，确认两种命令的站点地址仅出现一次，脚本仅凭一个配对码还原设备 ID，下载链接不含配对码。用隔离的 systemd 测试机和带 init 的临时 OpenRC 容器分别验证 Worker 返回的抓取代理安装脚本，将隔离剪贴板复制的一行测试命令送入 shell 后关闭输入，核对无需额外输入、失效配对码不会破坏现有服务。禁止保存未脱敏命令。systemd 下检查 is-enabled 和 is-active，再重启临时测试机，确认新进程复用设备凭据重新连接。仅用 sleep 作为 PID 1 会留下僵尸进程，影响 OpenRC 停止与重启测试。核对服务已加入 default 后，先停服务再进入该运行级别，确认进程重新连接且无需输入配对码。
