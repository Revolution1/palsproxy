# 原计划验收进度复核

2026-11-08 SS2022 ChaCha独立成员端口已接通公开契约、Worker稳定槽位分配、容量等待、正式分享/订阅和双语页面。一个节点仍是一个资源，最多64个端口；容量不足保留有效成员，新成员无凭证，扩容一次保存。正式Mihomo和sing-box各1/1通过TCP/UDP、逐人用量、撤权/重入与暂停；正式API/分配/来源兼容专项5/5通过。浏览器发现并修复公布端口段缺失、手机容量数字错位，双语流程与截图对照已完成；本批唯一完整JS回归796/796通过、零跳过；Agent全包race的core通过，但原探测VLESS/gRPC失败。确定性复现gRPC异步绑定误报成功后已修复；十轮绑定/关闭专项通过，伴随探测矩阵另有一次VLESS/WS出口失败，修复后受影响core/probe完整包race通过（151.214s/2.389s），不将原全包写成通过，也不把VLESS/WS间歇失败归因于gRPC修复。最终类型/构建、skill和许可指纹已核对，308版本/190原文，原3项告知缺失仍非零报告。原49/55、88.5%保持，A5.7其余组合与公网门槛未关闭。


2026-11-08 连接复用批次已继续贯通共享契约、Agent快照/Fleet、Mihomo/sing-box输出、Clash导入、脱敏与来源/自建双语表单。两客户端各三个复用格式及三个协议共18个正式订阅组合通过，另有两客户端各3个无TLS/Vision/Reality组合通过，合计24项；含TCP/UDP、计量、撤权/重入与暂停；双语浏览器六个自建编辑和两个来源编辑/实际下载通过。截图对照后修正来源标签垂直间距，最终双语页面通过；唯一完整JS回归793/793。Agent全包首次有一处旧XHTTP/UDP超时，单项5轮及完整XHTTP高级组合10轮未再现，相关core包保留原断言/超时复验通过（162.175秒）；仍保留首次间歇失败记录，不将首次全包记为通过；Linux tcp-brutal仍未实测，A5.7整体与原49/55、88.5%保持。完整边界与证据见client-compatibility.md。


已完成 **XHTTP高级参数** 原矩阵批次的当前本地范围。来源/自建已共用32 KiB已知字段JSON、加密保存/安全标记、普通编辑保留/替换/清除、服务端与客户端角色投影及双语只读文件预览。真实Mihomo高级6组合和不支持目标2组合通过，覆盖双成员TCP/UDP、计量、撤权/重入/暂停与独立下载地址；Agent三协议高级内核和关闭专项连续五轮race通过。真实测试定位Xray关闭仅停监听、保留HTTP/2连接的缺陷，已改标准Server.Close；并修复并发closed标志竞态、Mihomo填充默认值及路径尾斜杠语义。中英来源/自建2/2通过，截图对照后修复窄屏预览撑宽。本批唯一全站回归771项：770通过、0失败、1项可选原生配置检查跳过（/tmp/palsproxy-xhttp-extra-full.log，457512ms）；Agent全包race通过（/tmp/palsproxy-xhttp-extra-agent-full.log，core150.542s），最终类型/构建和中英页面2/2通过，下载skill已核对。许可指纹已更新并核对305版本/188原文一致，原3项缺失仍非零报告。原49/55、88.5%保持。

2026-11-06。此表替代长期未更新的60%工程暂估。范围沿用原对齐计划，未删除D01–D39/F01–F04或协议组合。

2026-11-07 gRPC复杂路径原矩阵批次：旧服务名兼容，来源绝对单消息路径、自建可选多消息别名、共享角色校验、Agent自动派生独立方法和客户端投影已贯通。Mihomo自定义路径三协议3/3及自动别名1/1、sing-box标准绝对路径三协议3/3完成双成员TCP/UDP/用量/撤权/暂停；无法表达的sing-box嵌套路径据真实失败明确409拒绝3/3。内核单/多消息含UDP、正式API6/6及双语页面2/2通过，截图已对照演示，保留Neutral与双P。本批唯一全站回归763项：762通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-grpc-path-full.log，437252ms）；Agent全包race通过（/tmp/palsproxy-grpc-path-agent-full.log，core148.825s），类型/构建通过，下载skill同步。无新依赖/迁移，A5.7整体未签收，原49/55、88.5%保持。

2026-11-07 VLESS额外加密原矩阵批次：来源公开encryption、自建结构化设置、私钥加密保存/Agent下发、Mihomo输出与sing-box明确拒绝已贯通。普通编辑保留整条密钥链，认证链变化或关闭再启用换钥；独立成员UUID保持。API2/2、导入输出3/3、Go格式/绑定及18组真实内核专项、中英来源/自建页面2/2通过；正式Worker→Agent→Mihomo共12组合TCP/UDP/计量/撤权/暂停通过，sing-box不支持专项1/1。默认1-RTT；显式0-RTT在重载后首次旧票据请求会失败，确认没有载荷转发，下一次新握手成功。截图已对照既有演示，保持Neutral、双P与节点内连接/DNS布局。本批唯一全站回归756项：755通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-vless-encryption-full.log，441361ms）；Agent全包race通过（/tmp/palsproxy-vless-encryption-agent-full.log，core150.357s）。最终双语页面2/2补验、类型/构建通过，下载skill已同步；许可指纹核对305版本/188原文一致，原3项缺失继续非零报告。A5.7整体未签收，原49/55、88.5%保持。

2026-11-07 H2多Host原矩阵增量已贯通：兼容单值、列表完整导入/输出，真实5组合TCP/UDP/计量/撤权和双语流程通过。集中751项回归750通过、0失败、1可选项跳过，Agent全包race通过；截图复核补齐节点摘要传输名称，单独补页面验证。Mihomo VLESS/H2 UDP原缺口仍保留，其他原协议与公网范围继续；原49/55、88.5%不变。证据见[兼容矩阵](../client-compatibility.md)。

2026-11-07 Trojan Reality原矩阵增量：来源、自建配置、密钥生命周期、Agent/Fleet、Mihomo/sing-box及双语页面接通；两客户端各1/1完成双成员TCP/UDP、逐人用量、撤权/重入/暂停。唯一整站回归745项：744通过、0失败、1可选项跳过；Agent全包race通过。截图对照后将目标地址与SNI成组、隐藏无关证书/传输字段；共享Trojan/VLESS布局专项2/2通过。原49/55、88.5%保持，A5.7其他原范围继续。 证据见[客户端兼容矩阵](../client-compatibility.md)。

2026-11-07无TLS原矩阵增量：VMess／标准VLESS来源、自建、导入输出、Agent/Fleet及双语页面完成当前本地范围；Mihomo10组合、sing-box8组合真实TCP/UDP/计量/撤权通过。集中JS回归741项（740通过、0失败、1可选项跳过），Agent全包race通过；WS查询路径兼容修复后只做相关专项。客户端不能表达的组合明确拒绝，H2/VLESS UDP等原缺口继续保留。详见[兼容矩阵](../client-compatibility.md)；原49/55、88.5%不变，不提前关闭A5.7。

## 计分口径

原计划A0–A6、A8的主需求条目及A7的11行页面要求固定为55个核对单元。各单元须满足其完整条款及对应验收条件才记1，部分实现或缺证记0。一个单元可以由多个测试、代码和截图记录共同证明。A8全站/公网门槛独立计分，不能重复扣到每个已验收的业务页面。每批先计算已证实比例，再对九批等权平均。记录、测试数、代码量和新增容易完成的功能不加分。

“已证实”表示该原条款的本地业务交付已有直接证据，不代表整个批次、生产部署或全站验收完成。本次为当前代码和既有直接证据复核，未重跑回归。最近整站回归为633/633，其后Hysteria增量有63/63专项及Agent/真实客户端/双语浏览器证据。

## 结果

| 批次 | 已证实/原条目 | 批次比例 |
| --- | --- | --- |
| A0 | 5/5 | 100.0% |
| A1 | 6/6 | 100.0% |
| A2 | 6/6 | 100.0% |
| A3 | 5/5 | 100.0% |
| A4 | 6/6 | 100.0% |
| A5 | 4/7 | 57.1% |
| A6 | 4/4 | 100.0% |
| A7 | 11/11 | 100.0% |
| A8 | 2/5 | 40.0% |

**当前原计划验收进度为 88.5%，日常汇报取约89%。** 共49/55个条款已证实。整体值采用九批等权，不能直接用49/55代替。2026-11-07已关闭A8.3完整角色任务抽查及A8.2本地逐页验收，依据当前逐页矩阵、行为测试、成对截图和独立审查。A8.1/A8.4/A8.5保持未完成。

## A0

| 编号 | 原要求摘要 | 状态 | 证据入口 | 当前结论/精确缺口 |
| --- | --- | --- | --- | --- |
| A0.1 | 登录目标、邀请落地与失败恢复 | 已证实 | `apps/web/src/features/circle/login-destination.tsx`；`apps/web/src/lib/login-return.ts`；`apps/worker/test/integration/login-return-browser.ts`；`docs/records/2026-11-02-alignment-a0.md` | 当前资源授权决定登录后目标，拒绝/不存在回退，网络错误可重试。正式邮箱密码与既有邀请落地均有证据，公网OAuth仍归A8。 |
| A0.2 | 正式路由及旧共享/域名/池入口 | 已证实 | `apps/web/src/features/circle/workspace.tsx`；`apps/web/test/integration/alignment-navigation.cjs` | /sharing、/domains、/pools有明确入口与说明，不猜测资源ID。 |
| A0.3 | 旧页签映射至对应的新功能 | 已证实 | `apps/web/src/features/subscription-library/navigation.ts`；`apps/worker/test/integration/subscription-legacy-navigation-browser.ts`；`apps/web/test/machine-navigation.test.ts` | 旧code/test→advanced、nodes→inputs、endpoints→overview；旧profiles地址替换到正式订阅地址。中英直接打开/刷新/前进后退及键盘零写入已验证，既有机器旧页签映射继续保留。 |
| A0.4 | 统一草稿、失败、字段错误、危险确认与成本操作 | 已证实 | `docs/records/2026-11-02-alignment-a0.md`；`apps/web/test/integration/alignment-forms.cjs`；`apps/worker/test/integration/resource-access-recovery-browser.ts` | 通用保护、成本独立保存、冲突保留及授权失败清理有分模块验证。全站组合抽查仍归A8。 |
| A0.5 | 固定账号、隔离夹具和页面比较基线 | 已证实 | `docs/test-accounts.md`；`apps/worker/test/fixtures/circle.ts`；`docs/records/2026-11-02-page-by-page-design-audit.md` | 使用正式认证和隔离D1。原要求没有自动seed命令条件，不额外增加。 |

## A1

| 编号 | 原要求摘要 | 状态 | 证据入口 | 当前结论/精确缺口 |
| --- | --- | --- | --- | --- |
| A1.1 | 来源分类、查询、节点计数与多选用于订阅 | 已证实 | `docs/records/2026-11-03-a1-requirements-review.md`；`apps/worker/test/integration/source-cards-browser.ts`；`apps/worker/test/integration/source-subscription-browser.ts` | 服务端筛选、保留选择、检查后保存及实际订阅输出有证据。 |
| A1.2 | URL/手动创建、默认私有和保存后同步恢复 | 已证实 | `apps/worker/test/integration/source-create-browser.ts`；`apps/worker/test/integration/source-sync-browser.ts` | 提交丢回执、唯一来源、后台同步失败保留与重试已验证。 |
| A1.3 | 刷新周期、只写请求头与同步状态 | 已证实 | `apps/worker/test/integration/source-refresh-browser.ts`；`apps/worker/test/integration/source-headers-browser.ts`；`apps/worker/test/integration/source-import-settings-browser.ts` | 正式scheduled及执行入口有域测试，公网Cloudflare调度属于环境验收。 |
| A1.4 | 详情分区、手动节点维护与托管节点入口 | 已证实 | `apps/worker/test/integration/source-nodes-browser.ts`；`apps/worker/test/source-nodes.test.ts` | 分区、引用影响、秘密保留、托管节点跳转有直接断言。 |
| A1.5 | 统一分享、分组、IP策略、使用口径与逐人停止 | 已证实 | `apps/worker/test/integration/source-sharing-browser.ts`；`apps/worker/test/integration/source-usage-browser.ts` | 预览与保存分离，名额口径、授权途径、逐人撤权和旧链接拒绝已验证。 |
| A1.6 | 暂停、归档、删除、恢复与撤权失效 | 已证实 | `apps/worker/test/integration/source-lifecycle-browser.ts`；`apps/worker/test/distribution.test.ts`；`docs/records/2026-11-03-a1-requirements-review.md` | 生命周期、并发版本及分发失效有证据；完整协议范围继续归A5。 |

## A2

| 编号 | 原要求摘要 | 状态 | 证据入口 | 当前结论/精确缺口 |
| --- | --- | --- | --- | --- |
| A2.1 | 列表筛选、基础节点数与复制/暂停/删除 | 已证实 | `docs/records/2026-11-03-a2-page-review.md`；`apps/worker/test/integration/subscription-list-browser.ts`；`apps/worker/test/integration/subscription-actions-browser.ts` | 基础候选数与真实下载裁剪区分，副本链接独立。 |
| A2.2 | 单页创建、原位添加、保留草稿与一次提交 | 已证实 | `apps/worker/test/integration/subscription-inline-source-browser.ts`；`apps/worker/test/integration/subscription-create-recovery-browser.ts` | 失败重试、原草稿保留、一次订阅写入与唯一成功结果有直接断言。 |
| A2.3 | 成功概览、默认链接、二维码与复制失败恢复 | 已证实 | `apps/worker/test/integration/subscription-overview-browser.ts` | 默认不读取秘密，显示/隐藏/二维码与剪贴板拒绝后恢复已验证。 |
| A2.4 | 保存前变更预览、选择规则与别名 | 已证实 | `apps/worker/test/integration/source-subscription-browser.ts`；`apps/worker/test/integration/subscription-rules-browser.ts`；`apps/worker/test/integration/subscription-aliases-browser.ts` | 自动规则、稳定ID、别名与原链接保留分别有证据。 |
| A2.5 | 命名链接、独立停用/重置与删除影响 | 已证实 | `apps/worker/test/integration/subscription-links-browser.ts`；`apps/worker/test/integration/subscription-actions-browser.ts` | 逐链接与整订阅暂停、独立复制及删除失效已验证。 |
| A2.6 | 共用更新服务、高级/历史贯通与真实客户端目标 | 已证实 | `apps/worker/test/integration/subscription-script-binding-browser.ts`；`apps/worker/test/integration/subscription-restore-browser.ts`；`apps/worker/test/integration/subscription-client.ts` | A4固定绑定/恢复已接入，现有目标包含 Mihomo 与 sing-box；Naive 的 sing-box 正式客户端链路见兼容矩阵。更多协议与平台继续归A5。 |

## A3

| 编号 | 原要求摘要 | 状态 | 证据入口 | 当前结论/精确缺口 |
| --- | --- | --- | --- | --- |
| A3.1 | 公开成员目录、分组筛选和可见分享 | 已证实 | `apps/worker/test/integration/member-directory-browser.ts`；`apps/worker/test/integration/group-roster-browser.ts`；`apps/worker/test/member-groups.test.ts` | 普通成员授权、公开资料与名单分页有直接证据。 |
| A3.2 | 分组影响、扩员确认与归档/删除 | 已证实 | `apps/web/src/features/circle/groups.tsx`；`apps/worker/test/integration/group-impact-pages-browser.ts`；`apps/worker/test/integration/group-delete-browser.ts` | 归档/恢复入口实际存在，预览、取消、失效重试及删除保留成员已验证。 |
| A3.3 | 我的分享统计与来源详情一致操作 | 已证实 | `docs/records/2026-11-04-a3-my-shares-review.md`；`apps/worker/test/integration/my-shares-browser.ts` | 服务端筛选、逐人停止及整源停止与现有链接结果一致。 |
| A3.4 | 资料、头像与真实会话管理 | 已证实 | `apps/worker/test/integration/member-profile-browser.ts`；`apps/worker/test/integration/member-avatar-browser.ts`；`apps/worker/test/integration/sessions-browser.ts` | 上传/删除、公开安全读取、会话取消与撤销有证据。 |
| A3.5 | 活动筛选、结果、授权跳转和分页 | 已证实 | `apps/worker/test/integration/activity-browser.ts`；`apps/worker/test/integration/activity-targets-browser.ts`；`apps/worker/src/repositories/subscription-generations.ts` | 生成终态已原子关联历史序号，旧文档中“缺少结果活动”已过时。 |

## A4

| 编号 | 原要求摘要 | 状态 | 证据入口 | 当前结论/精确缺口 |
| --- | --- | --- | --- | --- |
| A4.1 | 固定模板/脚本与参数迁移、实际组合执行 | 已证实 | `apps/worker/test/subscription-template.test.ts`；`apps/worker/test/subscription-script.test.ts`；`apps/worker/test/subscription-full-configuration.test.ts` | 固定绑定及组合运行有直接验证。 |
| A4.2 | 高级页代码/参数、来源逻辑别名与已保存/未保存试运行上下文 | 已证实 | `apps/worker/test/integration/subscription-script-binding-browser.ts`；`apps/worker/test/integration/subscription-parameters-browser.ts`；`apps/worker/test/source-aliases.test.ts`；`apps/worker/test/integration/recipe-source-alias-browser.ts` | 11月7日复核纠正早期将来源别名和节点显示别名混淆的证据缺口。本批补齐source_alias、模板/SDK、保存下载/复制恢复和双语填写；试运行未应用时订阅保持原修订。未另增计分项。 |
| A4.3 | 资产分类、兼容/依赖与分区详情 | 已证实 | `apps/worker/test/integration/recipe-library-browser.ts`；`apps/worker/test/integration/recipe-catalog-browser.ts`；`apps/worker/test/integration/recipe-sharing-browser.ts` | 内置、私有、共享和固定版本路径有证据。 |
| A4.4 | API上传、本地工具/SDK与真实代码类型 | 已证实 | `apps/worker/test/recipe-upload.test.ts`；`apps/worker/test/script-cli.test.ts`；`apps/worker/test/integration/subscription-configuration-browser.ts` | JSON模板、JS脚本、生成YAML区分，网站只读。 |
| A4.5 | 目标订阅预览应用、复制与固定版本删除保护 | 已证实 | `apps/worker/test/integration/recipe-apply-browser.ts`；`apps/worker/test/integration/recipe-version-deletion-browser.ts`；`apps/worker/test/integration/recipe-sharing-browser.ts` | 取消、显式应用、依赖保护和共享撤回已验证。 |
| A4.6 | 更新历史、差异、失败与重新授权恢复 | 已证实 | `apps/worker/test/integration/subscription-history-preview-browser.ts`；`apps/worker/test/integration/subscription-restore-browser.ts`；`docs/records/2026-11-06-generation-activity.md` | 恢复幂等、失效预览、权限复核、原链接和精确生成结果跳转有证据。 |

## A5

| 编号 | 原要求摘要 | 状态 | 证据入口 | 当前结论/精确缺口 |
| --- | --- | --- | --- | --- |
| A5.1 | 服务器列表健康/问题摘要与连续接入 | 已证实 | `apps/web/src/features/machine-library/library.tsx`；`apps/worker/src/repositories/machines.ts`；`apps/worker/test/machine-certificate-summary.test.ts`；`apps/worker/test/integration/machine-attention-browser.ts`；`apps/worker/test/integration/machine-setup-browser.ts` | 列表自动聚合控制/配置/证书问题，按需查看节点深链。与既有配对、目录/配置/启动、真实ACK和失败继续证据共同满足原条款。独立协议探测仍归A5.6。 |
| A5.2 | 诊断/托管区分、可执行命令与秘密处理 | 已证实 | `apps/web/src/features/machine-library/setup.tsx`；`apps/worker/test/integration/machine-agent.ts`；`docs/records/2026-11-05-a5-machine-setup.md` | 命令包含实际配置和目录准备，短期凭证通过安全输入，不能把手动命令本身当成未实现。 |
| A5.3 | 服务器详情、成本和可交互监控 | 已证实 | `apps/web/src/features/machine-library/detail.tsx`；`apps/web/src/features/machine-library/traffic-plot.tsx`；`apps/worker/test/integration/machine-detail-browser.ts` | 五类任务、指标/时间、Tooltip/Brush/采样表和缺失段断线已存在。 |
| A5.4 | 独立节点详情、维护和同步状态 | 已证实 | `apps/web/src/features/machine-library/node-detail.tsx`；`docs/records/2026-11-05-a5-node-pause.md`；`apps/worker/test/integration/managed-protocol-agent.ts` | 逐人用量、暂停/恢复、修改/归档与真实Agent ACK有证据。 |
| A5.5 | 节点DNS、签发部署续期与真实环境 | 部分 | `docs/records/2026-11-05-a5-certificate-workflow-design.md`；`apps/worker/test/integration/certificate-agent.ts` | 本地CA两次换证、调度和DNS持久流程已有；原条款要求的授权公网ACME/Cloudflare DNS链路仍待验。 |
| A5.6 | 分层健康与受限协议探测 | 部分 | `apps/worker/src/services/node-health.ts`；`docs/records/2026-11-05-a5-node-health-evidence.md` | 十二类协议已接通独立身份、Worker任务、执行器、分层结果及双语页面；本机跨进程实际公共HTTPS出口、丢回执恢复、撤销和计量隔离有证据。SS2022探测因共享密钥传递边界保持禁用；部署后的公网执行器入口仍待验收。当前集中回归与精确证据见client-compatibility统一探测章节，不将部分完成签收整项。 |
| A5.7 | 完整协议×传输×TLS×客户端矩阵 | 部分 | `docs/client-compatibility.md`；`apps/worker/test/integration/managed-protocol-agent.ts` | TUIC v5的ALPN和native/quic UDP模式已贯通并由两客户端验证；SS来源obfs/v2ray-plugin已有72个原生组合证据，ShadowTLS2/3与RestlsTLS1.3另18/18；自建插件、未声明旧版本不据导出映射自动扩成新功能。Hysteria v1 XPlus/v2 Salamander均已完成真实客户端/控制面/来源输出与双语页面；两代跳端口已完成本机客户端与页面验证；Reality两种flow已完成来源/自建及真实Mihomo链路；Mieru单端口TCP/UDP已通过正式链路及双语页面；Naive HTTP2/HTTP3 TCP及UDP-over-TCP已通过正式Worker/Agent/sing-box及页面验证；Mieru多端口本地正式链路已验收；SS2022 ChaCha独立成员端口已通过两客户端正式链路及双语页面；Linux Brutal、其他原组合和公网转发仍待完成，当前批次全包回归见client-compatibility。 |

## A6

| 编号 | 原要求摘要 | 状态 | 证据入口 | 当前结论/精确缺口 |
| --- | --- | --- | --- | --- |
| A6.1 | 实例信息、安装指导与任务示例 | 已证实 | `apps/web/src/features/circle/automation-guide.tsx`；`docs/records/2026-11-05-a6-automation.md`；`docs/records/2026-11-06-skill-acceptance.json` | 下载包、环境与四类任务、独立安装执行有证据。 |
| A6.2 | Key任务预设、最小范围、期限/使用摘要 | 已证实 | `apps/worker/test/integration/automation-browser.ts`；`docs/records/2026-11-05-a6-automation.md` | 显式资源授权、切换清空、可见名称/ID和最近使用已验证。 |
| A6.3 | 能力发现、恢复确认与秘密领取/撤销 | 已证实 | `skills/palsproxy/SKILL.md`；`apps/worker/test/integration/automation-browser.ts`；`docs/records/2026-11-05-a6-automation.md` | 按实例capabilities/OpenAPI行动，明确预览/应用，秘密首次显示及撤销已验证。 |
| A6.4 | 受限Key与网页任务对等 | 已证实 | `docs/records/2026-11-05-a6-automation.md`；`docs/records/2026-11-06-skill-acceptance.json` | 同资源来源/节点与资产/订阅路径有API和网页对等证据，负面scope/范围/撤权独立验证。 |

## A7

| 编号 | 原要求摘要 | 状态 | 证据入口 | 当前结论/精确缺口 |
| --- | --- | --- | --- | --- |
| A7.1 | 后台概览摘要、问题和跳转 | 已证实 | `apps/web/src/pages/admin.tsx`；`docs/records/2026-11-06-a7-overview-audit.md` | 已显示实际统计、近期同步失败与五类当前来源问题，数量/筛选和精确治理入口一致；生成/脚本故障汇总及按状态筛选已通过专项与双语浏览器；服务器运行摘要及所有权区分入口已通过状态一致性与双语浏览器验证，整批642/642回归通过。 |
| A7.2 | 用户管理与最后owner/停用恢复 | 已证实 | `apps/worker/test/member-administration.test.ts`；`apps/worker/test/integration/admin-member-details-browser.ts` | 最后owner并发保护，停用撤销和恢复不复活已验证。 |
| A7.3 | 邀请创建/领取/撤销与单次消费 | 已证实 | `apps/worker/test/integration/admin-members-invites-browser.ts`；`docs/records/2026-11-05-a7-invitation-recovery.md` | 原创建者领取、关闭清除、并发单次消费有证据。 |
| A7.4 | 后台分组与分享扩员影响 | 已证实 | `apps/web/src/features/circle/groups.tsx`；`apps/worker/test/integration/group-impact-browser.ts` | 共用规则与显式确认，新增成员不自动扩分享。 |
| A7.5 | 站点设置、预览取消、语言与时区 | 已证实 | `apps/worker/test/integration/site-settings-browser.ts`；`apps/worker/test/integration/site-timezone-browser.ts`；`docs/records/2026-11-05-a7-site-settings.md` | 持久化、旧实例迁移和跨日期Intl行为已验证。 |
| A7.6 | 访问策略、环境上界与自锁恢复 | 已证实 | `docs/records/2026-11-06-a7-access-implementation.md`；`apps/worker/test/integration/access-settings-browser.ts` | 环境上界、epoch、自锁保护、恢复及审计已验证。 |
| A7.7 | 预算、用量和实际执行 | 已证实 | `docs/records/2026-11-06-a7-limits-contract.md` | 降额/恢复、实际抓取脚本预算、迁移和页面均有证据，完整回归633/633已结束。 |
| A7.8 | 资源治理、脱敏隔离和解除 | 已证实 | `apps/worker/test/source-governance.test.ts`；`apps/worker/test/integration/governance-browser.ts` | 解除后仍须所有者明确恢复；旧产物/名单不会自动恢复。 |
| A7.9 | 运行任务、重试取消与错误定位 | 已证实 | `docs/records/2026-11-06-a7-operations.md`；`apps/worker/test/integration/operations-browser.ts` | 正式执行器、取消竞态、失效租约、幂等与任务跳转有证据。 |
| A7.10 | 公告草稿、受众、发布撤下 | 已证实 | `apps/worker/test/integration/notices-browser.ts`；`docs/records/2026-11-06-a7-notices.md` | 成员看不到草稿，撤下及时生效，注入按纯文本呈现。 |
| A7.11 | 管理审计、筛选脱敏和请求关联 | 已证实 | `apps/worker/src/repositories/admin-audit.ts`；`apps/worker/src/repositories/agent-audience.ts`；`apps/worker/src/repositories/source-refresh-schedules.ts` | 后台来源/Agent/生成/证书关联已入同一事务，正式API、历史迁移和重复请求验证通过；双语详情及权限拒绝清理通过。 |

## A8

| 编号 | 原要求摘要 | 状态 | 证据入口 | 当前结论/精确缺口 |
| --- | --- | --- | --- | --- |
| A8.1 | D01–D39/F01–F04逐项收口 | 部分 | `docs/records/2026-11-02-page-by-page-design-audit.md`；`docs/design-implementation-alignment-plan.md` | 本表保留具体未完成项，F03与A5原范围尚未全部关闭。 |
| A8.2 | 逐页字段/操作/状态与演示对照 | 已证实 | `docs/records/2026-11-07-a8-task-matrix.md` A8.2签收节；原逐页审计；当前业务断言及截图 | D01–D39/F01–F04本地页面证据已汇总，D03/D09/D29/D18恢复缺口均补验；临时失败保草稿与明确失权清理分开。原A5功能/协议和公网要求不由本项替代。 |
| A8.3 | 全角色、手机/英文/键盘/减少动画/慢网任务 | 已证实 | `docs/records/2026-11-07-a8-task-matrix.md`；`docs/records/2026-11-07-skill-acceptance.json` | 原19类任务及登录/邀请、生命周期/历史恢复、DNS/证书/探测、资产版本、后台分组与节点编辑归档已按统一条件复验；独立API agent完成规范脚本绑定和显式升级。慢网抽查为200ms API延迟，公网验收独立保留在A8.5。逐页所有字段和人工视觉签收继续归A8.2。 |
| A8.4 | 真实能力矩阵、迁移备份、限制与证据 | 部分 | `docs/client-compatibility.md`；`docs/local-backup.md`；`docs/deployment.md` | 本地当前122项迁移/完整性/外键/重复执行已核验；正式CLI恢复2/2新增独立插件凭证、Surge目标/链接及原撤销保护验证；309版本依赖清单与509份原文已生成，目标原生Rust构建图已归档，五个所需版本原文及两个完整bundle/实际发布范围仍待核对；协议组合尚待完成。 |
| A8.5 | 授权外部OAuth/Cloudflare/DNS/CA/网络与许可验收 | 未验证 | `docs/deployment.md`；`apps/agent/third_party/README.md` | 2026-11-08已按明确授权部署正式Cloudflare Worker/D1/域名，122迁移、HTTPS与认证拒绝检查通过；真实GitHub Owner绑定及会话已通过，预算和原DNS/CA/网络/许可门槛未全部完成。 |

## 后续执行顺序

1. A0登录失权回退和旧页签已完成本地验收，继续作为后续跨页回归基线。
2. A5服务器列表自动摘要与A7.1概览问题及任务入口已完成，作为后续全站验收基线。
3. 后台审计任务/配置关联已完成，继续受控协议探测与原协议矩阵缺口。
4. 执行A8最终逐页任务核对与交付清单。环境相关验证按既有授权边界推进。

旧计划和记录中的历史“未实现”描述用于说明当时状态。判断当前缺口须以本表及所列当前代码为准，尤其是生成终态活动、分组归档、监控图表和API任务对等均已有后续实现。

## A0旧页签收口（2026-11-06）

旧入口与页签映射使用独立纯函数，沿用现有机器页签模块形式。浏览器复现自动激活导致一次点击产生重复历史项，现用Radix公开activationMode=manual，方向键/Home只移动焦点，Enter明确激活，返回操作恢复原页签且无写入。旧profiles地址改为replace到正式订阅地址，修正面包屑错误显示我的账户。

单元1/1、高级绑定/历史预览/旧导航组合3/3通过（/tmp/palsproxy-legacy-nav-batch.log，31724ms）。追加所有旧页签、规范地址与键盘后的最终中英浏览器1/1通过（/tmp/palsproxy-legacy-nav-complete.log，13117ms）。类型检查与构建通过。已查看subscription-legacy-en并与subscription-pair-advanced-demo-mobile对照，继续使用Neutral、同一表单/页签组件，保留模板与脚本的真实配置选择。全站回归未重复。该条计分由0变1，九批等权从76.1%升至78.3%。

## A0登录回退收口（2026-11-06）

2026-11-06 A0.1登录目标回退收口。独立loginReturn模块限定可导航页面及只读元数据探测地址，保留安全查询参数，旧profiles目标规范到subscriptions；探测不附带页面查询，也不能变为链接秘密领取或写操作。登录后按当前身份重新检查资源，明确拒绝/不存在回到我的订阅；临时失败显示共用错误/重新检查与返回入口。探测只缓存布尔结果，按身份隔离且卸载即清理，等待本次读取结束后跳转，旧成功不能覆盖新403。正式邮箱密码登录中英浏览器1/1通过（/tmp/palsproxy-login-return-browser-final.log，10033ms），覆盖有效旧页签、他人私有来源、不存在来源/订阅/服务器、外部目标、成员后台访问、503恢复和成功后403；登录后目标检查全程零写入。已查看login-return-retry-en，使用现有ResourcePage/QueryView、Neutral与正确面包屑，手机无横向溢出。最终类型检查/构建与登录片段/目标/页签专项通过，全站回归未重复。原计划45/55条已证实，九批等权80.5%；外部OAuth及A5/A7/A8仍保留。

## A5.1自动摘要收口（2026-11-06）

2026-11-06 A5.1自动列表问题汇总收口。0114新增非秘密node_connection_metadata投影，配置发布同一事务更新TLS要求。服务器列表在原有owner/Key资源过滤和事务守卫下，用同一SELECT聚合当前节点与安全证书元数据，返回计数及有效期，不解密配置、不返回证书指纹/域名或成员列表。前端自动显示缺失、过期、临近过期、旧证书保留和未生效数量，沿用详情共享分类函数；样本过期或越过证书状态边界后回到未知。历史HTTP/SOCKS无法从旧明文元数据判断TLS时暂记待核对，正常Agent配置拉取复用已解密配置并在最终版本/权限事务中批量INSERT DO NOTHING补齐，单独补齐不会改变配置修订。测试先调和夹具既有分享成员，再验证补齐版本稳定，避免把既有成员调和误算为新投影副作用。正式上报、成员/受限Key隔离、脱敏、过期和TLS切换专项通过；集中初测16/17通过，夹具顺序修正后专项1/1通过。最终唯一完整回归639/639通过（/tmp/palsproxy-inventory-summary-full.log，376907ms），类型检查与构建通过；服务器列表/按需详情中英组合2/2（/tmp/palsproxy-inventory-summary-browser.log，23595ms），最终首屏截图采集1/1通过。已查看machine-summary-zh-CN/en并对照machine-inventory-demo-mobile，沿用双P、Neutral和响应式列表卡片。轻量代码review未发现范围内具体缺陷。A5.1按原条款完成，45/55项已证实，九批等权82.1%；管理概览、审计关联、受控探测、完整协议矩阵与A8继续保留。


2026-11-06 A7.1后台概览收口。新增machineOperationView在同一授权批次中汇总服务器控制/运行状态，返回问题总数及优先故障的前五台安全元数据，排除已上报当前运行与已确认空闲机器。状态专项逐项对照既有machineInventoryState，覆盖配对/撤销、过期/未来报告、故障、诊断、待应用、停止空闲和90秒边界。修复按秒采样误判刚收到的毫秒报告为未来时间，服务一次捕获毫秒时间并传入查询。页面本人服务器进入既有详情，其他所有者打开既有公开资料Sheet，关闭恢复焦点；管理身份不能读取他人服务器配置。API组合7/7通过（/tmp/palsproxy-machine-operation-api-final.log，5060ms），中英桌面/手机服务器入口与原任务导航4/4通过（/tmp/palsproxy-machine-operation-browser.log，13238ms），新导航零写入。已查看admin-machine-attention-zh-CN/en并对照此前admin-overview-demo，双P、Neutral、桌面双栏问题卡及手机单列延续；实际数据比演示多，最终全站布局组合归A8。轻量只读review提出停止状态计数口径疑问，经核对machines.ts中current/paused均排除归档且paused限定0/1，与SQL条件等价，没有证实差异。来源/任务/服务器概览整批最终检查、构建通过，唯一完整回归642/642通过（/tmp/palsproxy-admin-summary-full.log，378924ms）。A7.1原条款完成，A7为10/11，原计划46/55条已证实，九批等权83.1%。审计关联A7.11、A5剩余及A8最终验收继续推进。


2026-11-06 A7.11审计关联批次收口。0115新增task_id与resource_revision，历史记录仅在来源任务ID和资源均准确匹配时补关联，其余保持未知。共用auditPrincipal/write保留服务器生成的原request_id并允许内部资源版本/任务关联；手动与周期来源替换保存任务及提交后版本，来源成功/失败/取消记录保留任务ID；Agent名单调和在同一配置事务记录已封存修订；订阅生成以实际历史插入为条件记录原task_id与配置版本；证书阶段、完成、取消及续期记录对应证书任务。核对当前14处直接审计INSERT均有请求、任务或版本关联字段，HTTP业务Principal从服务端requestId传递，授权与事务边界沿用原实现。审计API与只读详情同步字段和双语，旧响应缺失字段兼容null，权限拒绝时关闭详情并清除缓存选择。来源/Agent/管理审计组合19/19（/tmp/palsproxy-audit-correlation-api.log，28245ms）、证书后台组合15/15（/tmp/palsproxy-audit-background-api.log，18526ms）、生成及证书关联18/18（/tmp/palsproxy-audit-generation-api.log，22931ms）、迁移/原请求重试/管理授权3/3（/tmp/palsproxy-audit-final-api.log，3667ms）通过，各组有重叠，不按累计数量计进度。浏览器初轮使用不完整错误响应，按正式错误契约修正后，中英文详情关联字段及403清理2/2通过（/tmp/palsproxy-audit-correlation-browser-accepted.log，10399ms）；检查与构建通过。已查看admin-audit-detail-zh-CN/en及admin-audit-demo，沿用双P、Neutral与原详情弹窗，手机无横向溢出。A7.11原关联缺口关闭，A7为11/11，原计划47/55、九批等权84.1%。最近全量642/642覆盖此前概览批次，本批集中专项验收未重复全站回归；A5剩余协议/受控探测/公网证书与A8继续保留。


2026-11-07 A5.6外部执行器、派发与节点页面整批。新增probe-serve，私有端点注册、固定公共目标IP/DNS一致性、Bearer验证、严格请求与四项并发上限；持久回执恢复模式在记录缺失时只返回未知，避免不确定重试重新产生流量。0117保存30秒领取租约、尝试次数和执行器配置摘要；Worker scheduled复核版本/Key/机器授权，首次执行后只恢复原请求，取消或撤权后拒绝迟到结果，终态清空身份密文并保存关联审计。公开API返回分层结果、位置/目标/时间/延迟与cleanup_pending，身份确认清理前禁止新检查。节点概览提供一次点击检查、取消、历史、双语和临时错误反馈，当前版本样本进入分层健康证据并在90秒后过期，仍不推导全局健康。截图发现同秒完成未刷新健康卡片，依赖增加任务状态后复验通过。OpenAPI、skill和部署文档同步。集中完整回归650/650通过（/tmp/palsproxy-probe-batch-full.log，396952ms）；Agent go test -race ./...通过（/tmp/palsproxy-probe-batch-agent.log，部分包复用有效缓存）；最终类型检查与构建通过（/tmp/palsproxy-probe-dispatch-check.log、/tmp/palsproxy-probe-dispatch-build.log）。健康/检查双语浏览器2/2通过（/tmp/palsproxy-probe-browser-final.log），刷新修复后检查页双语专项1/1通过（/tmp/palsproxy-probe-browser-accepted.log，11558ms）。已查看node-probes-zh-CN/en并对照既有demo-node-overview截图，沿用双P、Neutral、节点内归属及手机无横向溢出。浏览器使用受控执行器响应，Go网络核心有独立本机验证，尚未完成Worker到真实Agent和执行器的完整跨进程/公网验收。A5.6仍部分完成，原条款47/55、等权84.1%保持。


2026-11-07 A5.6真实跨进程探测验收。新增受显式环境变量控制的node-probes-agent集成入口与Go测试桥，正式Workers API准入、真实Go Panel配置拉取/managed.SyncProbes/Fleet/SOCKS运行层和HTTP执行器共同运行。节点实际访问cp.cloudflare.com的公共HTTPS 204目标，系统证书校验保留；执行器首次响应丢失后以原ID和recover_only恢复原结果，验证只有两次HTTP调用且第二次读取原回执。Agent确认清理后本地样本归零、Worker身份密文清空，持久探测上传/下载均大于零；普通成员长连接与epoch保持，成员计数各10字节，未混入探测量。测试桥只映射执行器到本机节点的路由/DNS与本地HTTP入口，未修改生产地址校验或添加运行时后门。本机DNS使用测试网段映射，核验公共DoH A记录后使用104.16.132.229完成本次外部目标访问，此IP不固化为产品默认配置。最终专项1/1通过（/tmp/palsproxy-probe-real-agent-final.log，9881ms，Go -race），类型检查通过（/tmp/palsproxy-probe-real-check.log）。本轮只增加集成验证与文档，沿用上一批650项完整回归及页面截图，不重复全站测试。部署后的公网执行器HTTPS、其他协议身份及多地址/外部环境覆盖仍待完成；A5.6保持部分，原计划47/55条、84.1%。


2026-11-07 A5.6 HTTP探测整批。HTTP入站复用已锁定sing HTTP处理器，抽出account_proxy_listener与SOCKS共用账号/TLS/监听/关闭及计量，保留普通Basic、CONNECT、可选TLS、大请求体、keep-alive和Upgrade。动态HTTP探测只允许固定公共IP:443的一次CONNECT，拒绝其他方法/目标，沿用8秒/64KiB、撤销、独立计量与原成员连接/epoch。Worker准入、版本/Key守卫、派发协议、启用状态与OpenAPI/skill同步；HTTP内嵌probe配置未新增，动态身份沿用现有API。定向测试发现锁定sing的Upgrade路径转发Proxy-Authorization，真实本机用例复现后增加认证完成立即清除该头的一处补丁；原源码、GPL许可证、模块校验及修改SHA保留于third_party/sing，go.mod本地replace，其他文件与原模块一致。HTTP/探测定向、双成员及TLS生命周期通过；正式Worker→真实Go HTTP/SOCKS→公共HTTPS目标与丢回执恢复最终2/2通过（/tmp/palsproxy-http-probe-real-final.log，24017ms），成员计数隔离与确认清理均通过。中英两协议四种浏览器场景1/1通过（/tmp/palsproxy-http-probe-browser.log，25535ms），查看node-probes-http-zh-CN/en并对照demo-node-overview，保持双P、Neutral、节点内入口和手机无横向溢出。唯一后台完整回归651/651通过（/tmp/palsproxy-http-probe-full.log，403056ms），最终Agent全包race通过（/tmp/palsproxy-http-probe-agent-final.log）；依赖补丁发生后只追加Agent复验，未重启后台全量。检查/构建通过（/tmp/palsproxy-http-probe-check.log、/tmp/palsproxy-http-probe-build.log）。A5.6仍需其他协议及部署后的公网执行器覆盖，原计划47/55条、九批等权84.1%保持。


2026-11-07 A8.4依赖交付清单批次。新增pnpm licenses:export/licenses:check，复用pnpm已安装工作区许可解析及go list -deps，覆盖254个npm版本、44个Linux amd64/arm64 Agent依赖模块和1组Go标准库/vendor，共299项。生成docs/third-party/manifest.json、NOTICE.txt及177份去重原文，保留锁文件/各工作区清单/Go模块/本地替换源码树/生成器/上游原文SHA。12个安装包缺少原文，按精确npm gitHead或对应发布标签解析提交并保存原文、版本来源与包完整性字段；sources.json固定来源，正常生成与核对离线运行。首次pnpm索引读取受本机缓存访问限制，授权读取后恢复，未安装或升级依赖。仍有sharp-libvips两个版本及react-remove-scroll-bar一个版本共3项原始告知缺口，明确保留非零退出；未把sharp-libvips构建仓库Apache许可证替代二进制所含原生库告知。生成目录先完整暂存再替换，只接受本生成器标识，拒绝无标识目录/符号链接，失败恢复旧输出。语法检查、逐文本SHA及生成器指纹核对通过；篡改原文/清单负向测试均被拒绝，恢复后只报告已知3缺口（/tmp/palsproxy-license-negative.log）。最终licenses:check仍按设计因缺口退出1（/tmp/palsproxy-license-check-final.log），不计为发布验收通过。工程入口、部署文档与依赖告知说明已更新。本轮无页面或业务运行逻辑修改，沿用651项业务回归与既有截图，不重复全站测试。原生嵌入依赖、项目发布许可、实际产物范围及A5/A8其余条款继续保留，原计划47/55、84.1%。


2026-11-07 A5.7 Hysteria2 Salamander整批。复用sing-quic既有实现，接通自建settings.obfs_enabled、后台自动生成/加密保存的独立obfs_password、Go启动前绑定校验、授权成员订阅投影和Mihomo输出；普通编辑/受众调和保留密钥，关闭保存后再次开启换新。公共设置不接受或返回自建私密密钥。手动来源/URI/Clash支持成对salamander与密码，单节点GET隐藏密钥、留空保留、关闭移除，脱敏预览替换。节点与来源共用ObfuscationFields，基于现有Checkbox/Input/Label和双语词条，不增设资源或额外步骤。旧Agent未启用配置省略新增字段，原低层salamander_password仍兼容；旧手动Hysteria2输入不注入默认字段，保留既有规范化与请求重放形状。真实Worker→managed Agent→Mihomo混淆组合双成员TCP/UDP、信任失败、用量、撤权及暂停1/1通过（/tmp/palsproxy-obfs-native.log，106989ms）。节点/来源中英浏览器各1/1通过（/tmp/palsproxy-obfs-node-browser.log、/tmp/palsproxy-obfs-source-browser.log），已查看hysteria2-obfs-create-zh-CN/en并对照原Hysteria2表单，保持双P、Neutral、字段间距及移动端滚动。唯一后台完整回归654/654通过（/tmp/palsproxy-obfs-full.log，393564ms），Agent全包race通过（/tmp/palsproxy-obfs-agent-full.log），配置/源组合13/13通过；最终旧来源形状与往返/脱敏5/5通过（/tmp/palsproxy-obfs-source-final.log），检查/构建通过（/tmp/palsproxy-obfs-check.log、/tmp/palsproxy-obfs-build.log）。最后兼容性调整使用专项复验，未重复全站回归。无新增依赖或迁移。Hysteria v1混淆、两代跳端口及Naive/Mieru/Reality等原矩阵继续保留，原计划47/55条、84.1%。


2026-11-07 A5.7 Hysteria v1 XPlus扩展。核对参考Xboard与官方URI/Mihomo实现，直接接sing-quic已有XPlusPassword，无新增协议实现或依赖。两代共用obfuscationFields、私密密钥生成/保留/关闭后换新、Agent旧配置字段省略、单节点详情脱敏、编辑留空保留及ObfuscationFields组件；v1URI采用obfs=xplus与obfsParam，Clash/Mihomo采用obfs密码字段，空模式兼容普通节点。正式Worker→managed Agent→Mihomo双成员TCP/UDP、证书信任、用量、撤权/重入/暂停1/1通过（/tmp/palsproxy-xplus-native.log，106425ms）；API/订阅组合17/17（/tmp/palsproxy-xplus-focused.log）与订阅全模块51/51（/tmp/palsproxy-xplus-subscriptions.log）通过，二者含重叠。受影响Go core/nodeconfig/managed/control race通过（/tmp/palsproxy-xplus-agent.log，core32.615s）；类型检查与构建通过。节点/手动来源中英浏览器各1/1通过（/tmp/palsproxy-xplus-node-browser.log、/tmp/palsproxy-xplus-source-browser.log），查看hysteria-obfs-create-zh-CN/en并对照原Hysteria创建表单，复用双P、Neutral及响应式字段间距。协议矩阵仍在推进，本轮不单独重复全站回归，沿用上批654项全站基线，下一组矩阵收齐后统一复验。两代混淆均已接通，跳端口仍待转发配置/客户端集合/实际迁移验证，Naive/Mieru/Reality等其余原要求保留；原计划47/55条、84.1%。

2026-11-07 A5.7 Hysteria 两代端口跳跃整批。来源手动填写/编辑、URI/Clash导入、自建设置、成员订阅投影、Mihomo输出及双语页面接通 ports/hop_interval，旧输入保持字段缺省。共享组件复用现有 shadcn 控件，节点标题显示公网端口集合，连接页说明 UDP 转发归属。核实 Mihomo 最多 28 段限制并在共享契约校验，拒绝反向/越界/空区间；Hysteria2至少5秒。Agent继续接收单监听端口，端口集合仅保留于控制面与客户端配置。真实Worker→Agent→Mihomo两代客户端2/2通过（/tmp/palsproxy-hopping-native-final.log，106929ms），使用16个测试UDP转发入口，验证同一TCP连接跨端口持续传输、双成员TCP/UDP、计量、撤权和暂停。两代节点/来源中英浏览器4/4通过（/tmp/palsproxy-hopping-hysteria-browser.log、/tmp/palsproxy-hopping-hysteria2-browser.log），检查真实中文创建/英文手机连接截图并对照演示节点页，保持双P、Neutral与节点内归属。类型检查和构建通过。集中完整回归664/664通过（/tmp/palsproxy-hopping-full.log，392022ms），Agent全包通过（/tmp/palsproxy-hopping-agent.log），最终类型检查通过（/tmp/palsproxy-hopping-check-final.log），构建通过（/tmp/palsproxy-hopping-build.log）。生产防火墙/LB端口映射由运维配置，公网转发尚待验收。无新增依赖或迁移。原计划47/55、九批等权84.1%保持。

2026-11-07 A5.7 Reality运行层推进。新增严格Reality传输适配，复用锁定Xray、VLESS UUID、Runtime修订/撤权及计量；服务端目标仅接受host:port，私钥为规范32字节Base64URL，short ID为最多8字节小写hex，拒绝混用WS及本地TLS证书，错误保持固定脱敏。真实本机TLS1.3目标与Xray客户端覆盖普通flow和Vision双成员转发、未知UUID/错误short ID拒绝、撤权后旧成员拒绝/剩余成员可用，以及独立19字节双向计量和修订epoch更新。内核冷启动会等待异步目标探测，源码显示5秒检查间隔，首次2秒客户端期限不足；专项改为8秒后通过，未跳过握手或认证校验。集中core race通过（/tmp/palsproxy-reality-core-race.log）；此前实际握手专项通过（/tmp/palsproxy-reality-core-final.log）。配置下发/Fleet、加密密钥生命周期、来源导入输出、页面及Mihomo完整链路仍待接通，当前未声明面板可用。未变更Web，本批沿用664项全站基线，待相关业务接齐再统一回归。SS2022 ChaCha自建多成员仍因现有内核缺少扩展身份支持保留，未改为共享成员凭证。原计划47/55条、84.1%保持。

2026-11-07 A5.7 Reality Agent配置与Fleet接通。私密Node新增reality_private_key，VLESS公开传输设置使用security/reality_target/reality_short_id；TLS旧配置维持缺省行为。realityconfig共用规范密钥、目标及short ID校验，配置入口拒绝跨协议字段、null、WS、本地证书别名与签发证书绑定；固定错误不回显私钥。Fleet复用原VLESS Runtime并直接加载Reality，不请求证书文件或生成已加载证书元数据。原真实客户端测试升级为完整Snapshot解析→Fleet→Xray路径，普通flow/Vision的两成员TCP、未知身份及错误short ID、撤权、独立19字节双向用量、修订与epoch变更全部通过。nodeconfig/core/managed集中race通过（/tmp/palsproxy-reality-fleet.log，core41.731s），最终null与错误脱敏专项通过（/tmp/palsproxy-reality-admission-final.log）。Worker端密钥生成/加密保管、API创建、订阅导入输出、页面及Mihomo端到端继续待办；当前仅Agent可以加载此私密配置。无Web变更，沿用664项全站基线，未重复全量回归。原计划47/55、84.1%保持。

2026-11-07 A5.7 Reality来源整批。共享契约新增VLESS security/reality_public_key/reality_short_id/client_fingerprint，严格区分TLS与Reality参数、只允许TCP，拒绝私钥和不支持的指纹；规范Base64URL与short ID校验覆盖创建/编辑/安全详情。URI pbk/sid/fp、Clash reality-opts、Mihomo输出及预览脱敏接通，旧TLS缺省输入保持。来源表单复用shadcn Select/Input/Label，双语安全方式、公钥/short ID/指纹及上游说明，Reality切换清理WS参数，切回TLS清理Reality字段。57项订阅模块、8项来源API检查通过（/tmp/palsproxy-reality-subscriptions.log、/tmp/palsproxy-reality-source-api.log）；Reality和原TLS中英浏览器各1/1通过，最终Reality覆盖编辑留空保留UUID、保存后订阅输出及切回TLS参数移除（/tmp/palsproxy-reality-source-browser-final.log、/tmp/palsproxy-vless-tls-source-browser.log）。Mihomo加载10种声明指纹的Reality配置通过（/tmp/palsproxy-reality-mihomo-config.log），此项仅为配置解析。检查/构建通过，查看中文桌面及英文手机Reality编辑截图并对照演示来源页的Neutral/间距/品牌，手机表单滚动可达且无横向溢出。API/skill说明同步。Worker自建密钥生命周期、托管创建页及Mihomo真实Reality传输仍待接通，未重复全站回归。原计划47/55、84.1%保持。

2026-11-07 A5.7 Reality自建整批。正式创建/更新API接通security/reality_target/reality_short_id与SNI，Worker原生Web Crypto生成X25519密钥对，私钥和公钥置于加密私密配置，公共创建/详情省略私钥。普通编辑与受众调和保留密钥，TLS切换清除、重新启用换新；成员UUID保持独立。投影仅输出公钥与当前成员凭证，Agent解析校验公私钥匹配；显式TLS下发省略新增security字段以兼容旧Agent。连接元数据按实际TLS需求记录，Reality证书列表及签发入口省略，节点内展示目标、Short ID、SNI与DNS。创建/连接页复用现成控件、Neutral及双P，中英桌面/手机浏览器均通过，并查看真实截图对照既有演示节点布局。真实Workers密钥生命周期及旧TLS下发专项通过（/tmp/palsproxy-reality-managed-compat.log），nodeconfig/core/managed race通过（/tmp/palsproxy-reality-managed-agent.log，core41.619s）。正式Worker→真实Agent→Mihomo普通flow和Vision双成员TCP/UDP、用量、撤权/重新加入/暂停各1/1通过（/tmp/palsproxy-reality-plain-native.log，104363ms；/tmp/palsproxy-reality-native.log，103706ms）。本批唯一全站回归667/667通过（/tmp/palsproxy-reality-full.log，388692ms），类型检查与构建通过；最终兼容小调整另做专项，未重启全量。Agent全包收口检查通过（/tmp/palsproxy-reality-agent-all.log）。无新增依赖或迁移。公网目标与其他平台仍待最终验收，Naive/Mieru/SS2022 ChaCha自建及其余原矩阵保留，原计划47/55、84.1%。

2026-11-07 A5.7 Mieru运行层。锁定官方Mieru v3.39.0，沿用官方Mux、请求和PacketOverStreamTunnel编解码，复用账号验证、Runtime修订/epoch、连接关闭及独立计量。Mieru逐连接读取首个请求后再读取已认证UserContext，修复首次TCP会话身份尚未就绪的时序；请求解析由既有并发连接生命周期持有，慢/坏请求不会串行阻塞Accept。TCP/UDP两种底层传输均验证双成员TCP/8KiB UDP、错误密码拒绝、撤权及已有连接关闭、剩余成员可用和计量epoch。首次32KiB实网UDP测试失败，只读核实macOS maxdgram=9216后保留8KiB实网验证，并新增65507字节最大有效载荷的双向协议帧测试，未修改系统设置。Mieru专项race通过（/tmp/palsproxy-mieru-capacity.log，49.791s），最终Agent全包race通过（/tmp/palsproxy-mieru-agent-final.log）。轻量只读review未发现可证实代码问题，主机数据包上限由主线程另行核实。依赖要求btree从1.1.2更新至1.1.3，清单已更新300版本/183原始文本；licenses:export因原有3项缺失继续退出1（/tmp/palsproxy-mieru-licenses.log），未计作发布验收通过。Agent配置/Fleet、Worker来源/自建API、页面及正式Mihomo链路仍待接通，当前仅运行层具备Mieru能力。无Web变更，沿用667项全站基线；原计划47/55、84.1%保持。

2026-11-07 A5.7 Mieru Agent配置与Fleet接通。私密配置支持protocol=mieru与transport=tcp/udp，命名账号共用现有用户名、成员UUID及64hex凭证校验；拒绝缺失/未知传输、跨协议transport、TLS证书/SNI、WS、cipher、flow和重复身份。新增UsesNamedAccounts供身份校验与空受众过滤使用，HTTP/SOCKS原TLS行为保持。Fleet将已校验配置映射到Mieru Runtime，零成员停止监听，受众恢复按新修订加载；无需证书文件并保持证书元数据为空。既有官方客户端测试升级为Snapshot解析→Fleet→实际TCP/UDP载体，覆盖双成员TCP/8KiB UDP、独立计量、错误密码、已有连接撤权、旧成员拒绝/剩余成员可用、epoch变化和零受众停机恢复。nodeconfig/core/managed集中race通过（/tmp/palsproxy-mieru-fleet.log，core84.564s）。Worker的来源/自建API、持久化约束、订阅投影、页面与正式Mihomo纵向链路仍待接通，未声明面板可用。无Web变更，沿用667项全站基线，原计划47/55、84.1%保持。

2026-11-07 A5.7 Mieru控制面与页面整批。共享契约、能力发现、筛选和脚本预览协议枚举接通Mieru；0118保留节点ID/配置历史/来源绑定扩展约束，已有数据升级及外键检查通过。正式来源手动输入/Clash导入、单端口或端口范围、复用及握手模式、订阅输出与脱敏接通；范围首端口与规范化port一致，输出严格二选一。同服务器/用户名/密码跨端口、范围及传输共用HMAC预算身份，用户名分离，防止变更连接参数重新获得分发预算。自建API生成独立加密用户名/密码并复用既有受众和撤权；普通编辑保留身份。来源/自建表单共用MieruFields与现成控件，双语提示区分底层传输和转发UDP，提示按钮不改变复选框状态。节点内连接页显示TCP/UDP与DNS。61项订阅模块、20项迁移/账户/能力API专项通过（/tmp/palsproxy-mieru-subscriptions.log、/tmp/palsproxy-mieru-api.log）。正式Worker→Agent→Mihomo TCP和UDP载体双成员TCP/UDP、用量、撤权/重入/暂停2/2通过（/tmp/palsproxy-mieru-native.log，111998ms）。最终节点/来源中英浏览器2/2通过（/tmp/palsproxy-mieru-browser-final.log，19392ms），查看中文来源编辑及英文手机连接截图并对照此前演示，保留双P、Neutral与字段间距。唯一全站回归673项中672项通过（/tmp/palsproxy-mieru-full.log，393608ms），唯一失败为既有能力列表断言缺少新增Mieru；补齐固定预期后原授权/发现用例专项1/1通过（/tmp/palsproxy-mieru-discovery-final.log），未重复全站回归。最终类型检查/构建与Agent全包通过（/tmp/palsproxy-mieru-check-final.log、/tmp/palsproxy-mieru-build-final.log、/tmp/palsproxy-mieru-delivery-agent.log）。自建多端口发布/映射及外部环境继续按原矩阵验收；Naive/SS2022 ChaCha自建等其余范围保留，原计划47/55、84.1%。

2026-11-07 A5.7 Naive运行层与客户端边界。核对参考Xboard，Naive由SingBox协议输出，当前Mihomo单目标不足以形成Naive使用流程；sing-box目标适配纳入原协议矩阵的前置依赖。固定并保留sing-box v1.14.4的独立Naive编解码文件及完整GPL-3.0-or-later许可，原文件SHA-256 f61dd34c47421d06dc04c407016cc9984714bb511cf4f7afe8fa30c8c164d3a2与Go校验模块逐字一致；单独bridge暴露构造器，沿用现有sing API。Agent薄适配复用TLS证书验证、独立账号、Runtime修订/epoch和流量转发，HTTP1/H2 CONNECT均要求认证与Padding，真实连接IP取自RemoteAddr。HTTP2流由关闭门闩计入worker生命周期，节点替换关闭存活请求。受信任本机TLS及HTTP1/H2客户端测试覆盖双成员10轮填充转发、填充结束后原始流、407错误凭证、400缺Padding、排除填充字节的独立计量、存活连接伪造X-Forwarded-For隔离、撤权/剩余成员真实传输及不可信证书拒绝。专项race通过（/tmp/palsproxy-naive-core.log），最终Agent全包race通过（/tmp/palsproxy-naive-agent.log，core85.495s）。此验证使用Go HTTP客户端与上游编解码，官方Naive/Chromium客户端、HTTP3/UDP-over-TCP、私密配置/Fleet、Worker来源与自建API、sing-box订阅目标和页面仍待完成。许可清单与指纹校验更新至301版本/184原始文本，原3项缺失继续非零报告（/tmp/palsproxy-naive-license-check.log），未计发布通过。无Web变更，本轮沿用上一批673项回归与唯一枚举专项修复结果。原计划47/55、84.1%保持。

2026-11-07 A5.7 Naive Agent配置与证书加载接通。私密配置识别Naive命名账号与必需TLS，严格拒绝缺少证书/SNI、越界证书别名、WS/network、UDP transport、额外cipher/flow/padding及非法/重复身份。Fleet复用既有安全证书存储和TLS加载，再映射独立账号到Naive Runtime；零受众过滤沿用共享生命周期。既有HTTP1/H2真实TLS测试升级为Snapshot解析→证书文件读取→Fleet路径，验证已加载证书元数据、双成员填充转发/独立计量、错误身份、存活连接撤权、剩余成员继续传输、不可信证书拒绝、零受众端口关闭及恢复后的实际数据。nodeconfig/core/managed集中race通过（/tmp/palsproxy-naive-fleet.log，core84.620s）。公开Worker/API、sing-box订阅目标与页面、官方Naive客户端、HTTP3及UDP-over-TCP继续待办，尚未开放Naive能力声明。本轮无Web变更，沿用上一批673项回归与唯一枚举专项修复结果。原计划47/55、84.1%保持。

2026-11-07 A5.7 sing-box 输出整批。订阅创建/编辑、默认及额外链接、自动生成、完整配置与脱敏预览已按 target 接通 sing-box JSON；Mihomo YAML 保持原响应形状。SDK v1 引用型计划沿用历史 clash-meta 声明，由显式适配保留节点、select 分组、嵌套、DOMAIN/DOMAIN-SUFFIX/MATCH、REJECT 和客户端设置。来源授权、IP 预算、受限 Key、版本及撤权复用原流程，不兼容已选连接在分发准入前失败。0119 在同一迁移事务保存并恢复全部级联子表和外部引用触发器，已有链接、历史、生成任务及内容用量逐行保持并检查外键。页面复用现成选择框、Neutral 和双 P，中英创建/摘要/过滤/JSON 高亮与下载接通。官方 sing-box v1.14.4（release SHA-256 已核对）协议组合配置专项6/6通过，含SS2022、WS、Reality、Hysteria跳端口/混淆和分组拒绝；此项证明配置解析，实际 sing-box 代理流量仍待验证。正式API/迁移/固定模板与隔离脚本专项3/3通过。中英浏览器首轮2/3通过，创建用例的旧按钮定位更新后专项1/1通过，查看中文桌面创建与英文手机JSON截图并对照既有演示。唯一全站回归682项中681通过、0失败、1项原生客户端校验因默认未设置二进制路径跳过（已另行6/6专项验证），403233ms。类型检查/构建通过。依赖清单与指纹校验为301版本/184原文，原3项告知缺失仍非零报告。证据位于 /tmp/palsproxy-sing-box-{full,api,native,browser,create-browser,check-final,build-final,license-check}.log。Naive公开控制面/官方客户端、原协议矩阵其余组合及公网/A8继续待办。未部署或迁移用户现有实例。原计划47/55、84.1%保持。

2026-11-07 A5.7 Naive公开链路整批。手动来源、naive+https与Base64 URI、严格TCP/TLS/SNI/命名账号契约、来源编辑脱敏、自建配置/成员身份/0120迁移、sing-box输出与Mihomo拒绝已接通。来源预算按服务器/用户名/密码关联，端口和SNI变化保留账户预算。复用既有证书存储、分享受众、独立计量和撤权。官方sing-box v1.14.4经正式Worker→真实Agent，验证双成员TCP、默认不信任测试证书、显式测试根、面板逐人用量、撤权/重入/刷新/暂停，1/1通过（/tmp/palsproxy-naive-native.log，96406ms）。共享测试客户端复用既有连接与清理，sing-box配置刷新通过重启隔离客户端执行，避免其Clash API PUT /configs无操作造成假通过；原Mihomo HTTP纵向专项1/1通过（/tmp/palsproxy-naive-client-compat.log）。18项来源/契约/迁移专项通过；新增Naive独立身份保留用例纳入最终回归，URI显式0端口专项2/2通过。中英来源浏览器通过，首次自建浏览器发现证书候选SQL重复硬编码协议，已移除并复用服务层usesManagedTLS判定，复核1/1通过。来源表单统一字段顶端对齐，修正密码提示造成SNI错位；最终来源浏览器1/1通过。查看中文来源编辑及英文手机连接截图，对照既有演示，保留Neutral、双P、节点内DNS/证书与适当间距。订阅规则筛选修复多协议误标为Trojan及缺少协议选项，来源和订阅共用完整协议名称表。最终唯一全站回归687项中686通过、0失败、1项可选sing-box配置check因未设置环境变量跳过（本批已有实际sing-box纵向传输），407123ms，/tmp/palsproxy-naive-full.log。类型检查/构建通过（/tmp/palsproxy-naive-check-final.log、/tmp/palsproxy-naive-build-final.log）。轻量只读review未发现Naive契约/输出的可证实问题。Agent代码与依赖未改，无重复Agent全包回归；沿用上一批许可清单，原3项告知缺失继续待办。HTTP3、UDP-over-TCP、其余原协议矩阵、公网及A8未完成，未部署或迁移用户实例。原计划47/55、84.1%保持。

2026-11-07 A8跨角色任务复核与三项实际UI修复见[任务矩阵](2026-11-07-a8-task-matrix.md)。完整回归687项中686通过、0失败、1可选原生配置项跳过，最后共享读取保护的相关四项浏览器4/4。保留原条款完整关闭条件，47/55、84.1%保持。


2026-11-07 A5.6统一协议探测整批：已从原HTTP/SOCKS扩展至十二类，Xray公开UserManager与成熟库用户快照/客户端复用同一注册表、任务、固定出口门禁、独立计量和实际撤销；七种新增库/载体专项保持普通会话与epoch。十二类有独立正式Worker→Go→公共固定HTTPS目标证据，新增六类首次5/6，Hysteria2单独复核通过。集中修复CachedConn关闭及旧H2响应写入竞态后，唯一全站782项781通过/0失败/1可选跳过，Agent全包race通过，24个中英页面组合通过并人工对照截图，类型/构建和下载skill通过。完整日志与边界见client-compatibility统一探测章节。SS2022探测未向执行器开放共享密钥；自动审批拒绝该出口后保留禁用，并验证不会创建任务。公网执行器部署位置及原3项许可原文缺口保留，A5.6不签收整项，原49/55、88.5%不变。


2026-11-07 ECH三协议本地批次：ECH三协议本地批次已集中验收：TLS Trojan/VMess/VLESS的正式Worker API、加密密钥保留/轮换、Agent快照/Fleet、URI/Clash导入、Mihomo/sing-box输出、脱敏预览及双语页面均已接通。两客户端各3/3完成正式订阅TCP/UDP、计量、撤权/重入/暂停，另各1/1证明错误ECH不会转发载荷或降级；实测组合为VMess/VLESS TCP与Trojan WS。来源清除ECH后原订阅更新及六个节点编辑流程通过，最终双语浏览器1/1（/tmp/palsproxy-ech-browser-final2.log，11208ms）；已对照截图调整字段到安全模式/传输之后，并在连接详情展示外层域名。唯一全站回归788/788、零失败零跳过（/tmp/palsproxy-ech-full.log，468560ms）；Agent全包race通过（/tmp/palsproxy-ech-agent-full.log，core171.521s），最终探测客户端互斥补验core/probe通过（/tmp/palsproxy-ech-client-guard-final.log），类型/构建和下载skill通过。其他原协议/组合、复用能力及公网门槛仍按原矩阵保留，未签收A5.7，原49/55、88.5%不变。 详细路径、日志与当前范围见client-compatibility的ECH正式API/客户端/页面章节。

2026-11-08 H2已知客户端失败反馈收口：正式Mihomo VLESS/H2与H2C启用yamux仍失败，未将替代方案算作原组合完成。产品明确409拒绝UDP或复用组合，不改UDP、不删节点，保留草稿并允许用户切换TLS sing-box。正式API/输出专项8/8、双语桌面/手机恢复流程1/1，已看截图并对照演示。唯一完整JS回归798/798、零跳过（/tmp/palsproxy-h2-guard-full.log），类型/构建/下载skill通过；Agent未改不重复全包。状态入口缩为当前结论与六项原剩余门槛，1830行旧记录完整移至status-history.md，不删除历史证据或改变原范围/分母。A5.7不签收，原49/55、88.5%保持。

2026-11-08 Agent监听生命周期批次：为定位原WS出口间歇失败，100次单项及50轮原矩阵未复现；200轮压力捕获另一项VLESS/H2监听失败。确定性占用端口用例复现H2异步绑定误报成功，已同步绑定/返回错误/立即关闭socket；共用gRPC/H2C测试覆盖占用与各30次重绑，20轮race通过，原探测矩阵50轮通过。唯一Agent全包race通过（/tmp/palsproxy-h2-listener-agent-full.log，core172.555s、probe4.747s），Linux双架构静态构建通过，未证明Linux执行或公网结果。前端/Worker未改，沿用798/798基线；告知308/190指纹一致，原3缺口非零保留。原WS出口问题和Mihomo H2 UDP缺口不因此关闭；原49/55、88.5%保持。

2026-11-08 A8.4交付原文增量：以官方新增LICENSE提交及两准确npm tarball逐文件同源证明，补齐react-remove-scroll-bar@2.3.8原文；不冒称找到了其npm声明gitHead。来源与完整文件树纳入离线哈希验证，四项篡改/越界负例被拒，恢复后308版本/191原文指纹一致，原文缺口3→2。剩余两个sharp-libvips包及实际产物范围、原生嵌入依赖、项目发布许可继续跟踪。无业务/页面变更，不重复业务回归；原49/55、88.5%保持，A8.4未提前签收。

2026-11-08 A8.4原生告知整批：两准确npm tarball按SHA-512验证并逐文件对比安装内容；每版28/28组件、合计45个原生源码版本已有原文，Rust锁文件保守集合565/576和准确nightly标准库详细版权页归档。独立只读复核核对版本/上游标识表边界。原生来源、包身份与原文接入离线检查及交付索引，五项篡改/假完成负例被拒；308版本/506份原文，两完整bundle仍partial，精确Rust链接范围及相关缺项未冒充完成。无业务/页面变更，不重复798项业务或Agent全包；原49/55、88.5%保持。

2026-11-08 A8.4目标构建图增量：按固定sharp配方重现两版librsvg特性及cargo workspace更新，registry版本/来源/checksum零漂移，locked macOS ARM64 normal/build图分别167/165个registry条目，原文162/161个，剩余五个不同版本。完整保守集合568/576；原始源授权头与其明确引用的官方标准文本分开归档，未编造版权。原/更新锁文件、图全文和摘要随交付索引保存，离线校验拒绝图篡改、外部漂移及虚增覆盖并恢复输入。308版本/509原文，两个完整bundle仍partial；原49/55、88.5%保持，不重复业务回归。Cloudflare只读确认本机已有登录，不代表用户选定账号或授权部署。详见dependency-notices.md。

2026-11-08 A5.7 TUIC参数整批：来源/自建共享ALPN、relay模式和拥塞控制校验及表单，URI/Clash导入、两目标输出、Agent/Fleet/诊断客户端和连接摘要贯通；省略字段兼容旧记录，更新保留成员UUID/密码，无迁移或新依赖。正式Mihomo两模式2/2、sing-box两模式2/2，另Mihomo仅quic的无h3列表1/1，验证双成员TCP/UDP、逐人用量、撤权/重入/暂停。28项专项及中英页面1/1通过，8张截图与演示对照，手机参数取景补验1/1；轻量只读review无确认缺陷。唯一全站回归801/801、零失败零跳过（/tmp/palsproxy-tuic-full.log，466343ms）；Agent全包race通过（/tmp/palsproxy-tuic-agent-full.log，core151.398s、probe4.431s），类型/构建/下载skill通过。告知308版本/509原文指纹一致，两个完整bundle缺口保持非零。SS插件、Linux Brutal、Mihomo H2已知失败及原公网范围继续保留，原49/55、88.5%不变。详见client-compatibility.md的TUIC章节。

2026-11-08 A5.7 SS来源插件首批：共享结构化字段、URI/Clash导入、Mihomo/sing-box投影、Surge obfs、脱敏、capabilities/OpenAPI/skill及双语共用表单接通；无插件旧对象不变，私有读取保持404，编辑保留密码，连接参数变更使旧固定引用失效，关闭插件确实移除。API专项3/3、双语业务浏览器1/1和6张截图对照通过。正式插件服务器→SS后端及两客户端覆盖6cipher×6模式，72个实际组合已有通过证据，首次默认mux夹具失败与AES128负例密钥长度失败均保留并只补相关组合；准确分段数字见client-compatibility。唯一全站803/804、零跳过（/tmp/palsproxy-ss-plugin-full.log，475002ms），唯一旧负例仍把新增obfs当作不支持，改为未知插件后受影响3文件6/6通过；不是单次804/804。类型/构建/下载skill通过，Agent未改不重复全包；产品无新增依赖，308版本/509原文核对一致，原2个完整bundle缺口非零。ShadowTLS/Restls、自建插件、其他未测模式、Linux/公网及原A5/A8门槛继续保留，原49/55、88.5%不变。


2026-11-08 A5.7认证来源插件整批：ShadowTLS 2/3及Restls TLS1.3共用来源表单/契约、URI/Clash导入、Mihomo输出、API/skill；插件独立密码保存后不回显，同类型留空保留、跨类型要求新密码，安全预览脱敏。原生6cipher×3模式18/18通过，含TCP/UDP、错误插件密码只阻断TCP、错误SS密钥同时阻断TCP/UDP及恢复；Restls隔离测试pin含错误拒绝，没有新增产品跳过校验。8/8专项、中英桌面/手机1/1及6张截图对照通过，类型/构建/下载skill通过。唯一完整JS回归809项808通过、1项旧断言失败、零跳过（/tmp/palsproxy-auth-plugin-full.log，470542ms）。旧断言把plugin_password_configured配置标记当作密码字段，现改为逐一禁止password/plugin_password/obfs_password实际字段并确认配置标记存在；受影响文件8/8定向补验通过（/tmp/palsproxy-auth-plugin-regression-final.log，22485ms），未重跑第二轮全站。Agent产品未改，不重复Go全包；依赖308版本/509原文及两个完整bundle缺口不变。自建插件、旧版本、Linux、已知H2及公网范围继续保留，原49/55、88.5%不变。准确范围、首次Restls信任失败及本地测试工具来源见client-compatibility.md。


2026-11-08 原范围与部署包复核：按原A5.7、页面规格、自建设计和固定参考代码区分SS来源导出与自建运行；Xboard-Node明确忽略inbound插件，不能把面板有导出字段当作自建插件服务器原要求，也未找到ShadowTLS1/RestlsTLS1.2或所有平台全覆盖的原始承诺。未声明能力继续公开，原矩阵已知失败、Linux Brutal、Surge原生、公网及其他A5/A8门槛不变。当前矩阵集中到client-compatibility首节，保留全部历史证据；没有签收原条款或提高进度。最新部署示例仅本地dry-run通过（/tmp/palsproxy-delivery-current-worker.log），3840.69 KiB/gzip860.38 KiB、63静态文件，DB/ASSETS/认证/分发变量和WASM识别成功；entry.js SHA256 d2461067b442a7144b35fcc64718f59eb21c7b6c251680014507cddbb390b612。无业务/页面改动，不重复全站或浏览器回归；原49/55、88.5%保持。


2026-11-08 A5.7 Linux缺Brutal运行状态整批：只读发现已有OrbStack Ubuntu ARM64（7.2.12内核，仅reno/cubic），真实复现Trojan/VMess/VLESS缺模块仍ACK running，修复前3协议均触发回归。共用启动能力检查复用sing-mux实际socket选项与原Runtime状态，不改内核、sysctl或正常复用。修复后Linux三协议三轮拒绝/不推进ACK/释放端口/显式关闭Brutal重试恢复通过，普通复用三协议×三格式×padding两值18组合的原数据/计量/撤权断言通过；macOS专项三轮race通过。Agent本批唯一全包race通过（/tmp/palsproxy-brutal-agent-full.log，core161.133s、probe4.184s），没有重复全站JS或截图回归；skill包已同步能力提示。VLESS/WS定向500轮race未再现，仍不宣称根治；Mihomo H2已知客户端失败保持。正向tcp-brutal、Surge原生及公网/许可门槛继续，原49/55、88.5%不变。详见client-compatibility当前批次。


2026-11-08 A8.4当前迁移与恢复：原恢复用例扩展到SS独立插件凭证、设置不回显、Surge目标和原分发链接，仍检查模板解密、快照不含明文及撤销Key/会话/重置链接不能复活。正式CLI专项2/2（/tmp/palsproxy-current-backup-restore.log，7259ms）与类型检查通过。全新临时D1由正式Wrangler应用122项迁移，记录数122、外键空、重复无待应用项；D1拒绝integrity_check后保留原失败，用Node SQLite只读检查临时文件得ok，没有改授权。准确证据见local-backup.md，未读取或变更用户现有8788数据。原111项仅为历史值。没有业务/页面/Agent改动，不重复完整回归；未用本地恢复证明云端恢复或关闭原A5/A8，原49/55、88.5%保持。


2026-11-08 A8.4真实产物范围：首次按实际二进制审计发现macOS Agent的purego未被原Linux-only清单登记；修复生成器加入darwin/arm64及准确CGO开启范围，manifest schema2逐目标记录。309版本/509原文，原两个完整原生bundle缺口保持非零；不是许可检查全绿。Worker740源文件直接匹配、21上游映射，前端57生成文件与dist字节匹配及60静态文件哈希，三平台Go实际模块/CGO与清单一致；171归因组件告知原文哈希匹配，原始模块记录与范围快照持久归档。没有以sharp未嵌入这批运行产物来删除构建依赖或判定发布合规；项目许可证与完整源/告知交付继续保留。证据与准确边界见dependency-notices.md。无业务/页面/Agent改动，不重复回归，原49/55、88.5%保持。


2026-11-08 sub2api完整核心/Naive恢复批次：指定Linux测试机以既有镜像运行低资源、非root只读无网络容器，完整core首次52/53顶层通过，子项215通过4失败（均Naive停启后旧池首请求）。保留该结果，服务端测试补停机旧客户端不得200及新连接恢复，6模式Linux三轮与macOS race三轮通过；最终Linux夹具产物与该通过版本SHA相同。额外诊断同一Go HTTP3池在macOS恢复超时仍未根治，未把其替代为已通过。正式Worker/Agent/sing-box Cronet四种Naive模式新增同一进程/配置暂停恢复4/4通过（270305ms），双成员数据/计量/撤权原断言保留。两类客户端证据明确区分；未改产品代码、未重跑第二轮完整包或全站，远端容器已清理且现有服务保持。原公网端到端、其他协议及许可门槛继续，原49/55、88.5%不变。完整日志及实际运行平台见client-compatibility。


2026-11-08公网面板部署阶段：用户明确确认完整清单后，个人账号palsproxy-production D1/Worker与palsproxy.revol.one已实际创建/绑定，122迁移及外键检查通过。四项独立目标秘密已上传，GitHub ready、密码与脚本执行关闭；匿名私有API401、错误初始化秘密401、跨站初始化403、关闭的密码登录403均按预期。当前版本3095138a-0ce2-4eaa-b584-7394ab409734；初始化入口补批准双P及主邮箱提示，类型/构建与真实桌面/手机、中英切换通过。Owner确认和真实OAuth流程仍待完成，不把入口成功等同完整公网验收；A8.5未签收，原49/55、88.5%保持。见deployment.md。


2026-11-08真实GitHub验收补记：首次实际回调失败定位为RFC9207 issuer配置不匹配，正确issuer固定为https://github.com/login/oauth，沿用库校验而非删除iss或放松state/PKCE。三个受影响文件12/12通过后部署ac9b5ef9-afef-4624-b5c1-7c705de2a8c1。用户实际重试成功，浏览器进入我的订阅并显示Revolution1／站点所有者，公开接口确认owner_binding_required=false且密码关闭。该子门槛完成，A8.5其余原预算/DNS/CA/网络/许可仍未全部签收，原49/55、88.5%不变。
