# 历史状态记录

此文件保留2026-11-08整理前的全部状态记录。旧百分比、当时的待办和“当前”字样不表示今日结论；最新状态见[项目状态](status.md)，原范围和逐条证据见[原条款进度](records/2026-11-06-original-acceptance-progress.md)。

# 项目状态

2026-11-08 SS2022 ChaCha独立成员端口已接通公开契约、Worker稳定槽位分配、容量等待、正式分享/订阅和双语页面。一个节点仍是一个资源，最多64个端口；容量不足保留有效成员，新成员无凭证，扩容一次保存。正式Mihomo和sing-box各1/1通过TCP/UDP、逐人用量、撤权/重入与暂停；正式API/分配/来源兼容专项5/5通过。浏览器发现并修复公布端口段缺失、手机容量数字错位，双语流程与截图对照已完成；本批唯一完整JS回归796/796通过、零跳过；Agent全包race的core通过，但原探测VLESS/gRPC失败。确定性复现gRPC异步绑定误报成功后已修复；十轮绑定/关闭专项通过，伴随探测矩阵另有一次VLESS/WS出口失败，修复后受影响core/probe完整包race通过（151.214s/2.389s），不将原全包写成通过，也不把VLESS/WS间歇失败归因于gRPC修复。最终类型/构建、skill和许可指纹已核对，308版本/190原文，原3项告知缺失仍非零报告。原49/55、88.5%保持，A5.7其余组合与公网门槛未关闭。


2026-11-08 连接复用批次已继续贯通共享契约、Agent快照/Fleet、Mihomo/sing-box输出、Clash导入、脱敏与来源/自建双语表单。两客户端各三个复用格式及三个协议共18个正式订阅组合通过，另有两客户端各3个无TLS/Vision/Reality组合通过，合计24项；含TCP/UDP、计量、撤权/重入与暂停；双语浏览器六个自建编辑和两个来源编辑/实际下载通过。截图对照后修正来源标签垂直间距，最终双语页面通过；唯一完整JS回归793/793。Agent全包首次有一处旧XHTTP/UDP超时，单项5轮及完整XHTTP高级组合10轮未再现，相关core包保留原断言/超时复验通过（162.175秒）；仍保留首次间歇失败记录，不将首次全包记为通过；Linux tcp-brutal仍未实测，A5.7整体与原49/55、88.5%保持。完整边界与证据见client-compatibility.md。


Surge（2026-11-08）已作为现有订阅输出目标接入，按 Xboard 协议范围实现，不增加资源或操作步骤。API/数据库迁移、脱敏/完整配置、.conf 下载、客户端选择与高亮、OpenAPI/capabilities 和 skill 已同步。专项2/2、正式API含带数据迁移/权限/暂停1/1、中英文桌面/手机创建及预览/下载浏览器3/3通过；类型/构建通过。截图在 /Users/revol/Documents/Codex/2026-10-29/wo/surge-ui，已对照旧演示。当前没有可用原生 Surge 客户端，未宣称真实连接验收；本批唯一完整 JS 回归共791项：789通过、2项旧测试仍把 Surge 当作不支持目标而失败（/tmp/palsproxy-surge-full.log）；已把负例改为真正未知目标，并增加 Surge 合法断言，受影响文件5/5定向补验通过（/tmp/palsproxy-surge-regression-fixes.log）。最终输出专项2/2、类型检查通过（/tmp/palsproxy-surge-unit-delivery.log、/tmp/palsproxy-surge-check-delivery.log）；未重跑第二轮全站回归。具体协议边界见[客户端兼容矩阵](client-compatibility.md#surge-订阅输出)。原条款计分不变。


## 当前执行位置（2026-11-08）

ECH三协议本地批次已集中验收：TLS Trojan/VMess/VLESS的正式Worker API、加密密钥保留/轮换、Agent快照/Fleet、URI/Clash导入、Mihomo/sing-box输出、脱敏预览及双语页面均已接通。两客户端各3/3完成正式订阅TCP/UDP、计量、撤权/重入/暂停，另各1/1证明错误ECH不会转发载荷或降级；实测组合为VMess/VLESS TCP与Trojan WS。来源清除ECH后原订阅更新及六个节点编辑流程通过，最终双语浏览器1/1（/tmp/palsproxy-ech-browser-final2.log，11208ms）；已对照截图调整字段到安全模式/传输之后，并在连接详情展示外层域名。唯一全站回归788/788、零失败零跳过（/tmp/palsproxy-ech-full.log，468560ms）；Agent全包race通过（/tmp/palsproxy-ech-agent-full.log，core171.521s），最终探测客户端互斥补验core/probe通过（/tmp/palsproxy-ech-client-guard-final.log），类型/构建和下载skill通过。其他原协议/组合、复用能力及公网门槛仍按原矩阵保留，未签收A5.7，原49/55、88.5%不变。

统一探测批次本地范围已集中验收：HTTP、SOCKS、VMess、VLESS、Trojan、普通AEAD SS、AnyTLS、Hysteria两代、TUIC、Mieru、Naive共十二类共用任务、独立身份/计量与实际清理。Xray复用公开UserManager，其他后端复用成熟库用户快照/认证和客户端；普通连接与epoch保持。正式Worker到固定公共HTTPS目标十二类均有独立闭环证据；新增六类首次5/6，Hysteria2单独复核通过，不伪称同次十二类全绿。唯一全站回归782项：781通过、0失败、1可选检查跳过（/tmp/palsproxy-probe-unified-full.log，465349ms）；Agent全包race通过（/tmp/palsproxy-probe-unified-agent-full.log，core162.449s），最终类型/构建与中英24页面流程通过。已查看Naive中文桌面/Mieru英文手机并对照节点演示，保留Neutral、双P和节点内布局；skill包已核对。许可305版本/188原文指纹一致，原3项缺失仍非零报告。SS2022共享密钥探测因自动审批拒绝保持禁用，公网执行器位置待验；A5.6保持部分，原49/55、88.5%不变。

交付核对增量（2026-11-07）：修正Agent README和version帮助中“仅Trojan”以及Naive H3/UoT未实现的过期描述，补齐probe/probe-serve命令和多协议运行说明。当前源码Linux amd64/arm64与darwin arm64三平台CGO_ENABLED=0构建通过，Linux为静态ELF，未声称Linux运行或公网部署通过。命令专项通过（/tmp/palsproxy-delivery-command-check.log，3.285s）；官方sing-box原生配置检查已显式开启，所在文件6/6通过、0跳过（/tmp/palsproxy-delivery-native-check.log），补充此前全站的可选跳过项，不改写原回归数字。未启动重复全站回归，原49/55、88.5%保持。

执行方式已按用户提速要求修正：停止按高级字段切分独立全站回归，先固定原兼容差距与Xboard-Node可复用模块，再集中做适配/探测收口。详见[计划执行方式修正](design-implementation-alignment-plan.md#执行方式修正复用参考实现与集中收口2026-11-07)。原范围和88.5%计分保持；ECH 后续批次已完成本地实现与验收，证据见本页当前 ECH 结论。

已完成 **XHTTP高级参数** 原矩阵批次的当前本地范围。来源/自建已共用32 KiB已知字段JSON、加密保存/安全标记、普通编辑保留/替换/清除、服务端与客户端角色投影及双语只读文件预览。真实Mihomo高级6组合和不支持目标2组合通过，覆盖双成员TCP/UDP、计量、撤权/重入/暂停与独立下载地址；Agent三协议高级内核和关闭专项连续五轮race通过。真实测试定位Xray关闭仅停监听、保留HTTP/2连接的缺陷，已改标准Server.Close；并修复并发closed标志竞态、Mihomo填充默认值及路径尾斜杠语义。中英来源/自建2/2通过，截图对照后修复窄屏预览撑宽。本批唯一全站回归771项：770通过、0失败、1项可选原生配置检查跳过（/tmp/palsproxy-xhttp-extra-full.log，457512ms）；Agent全包race通过（/tmp/palsproxy-xhttp-extra-agent-full.log，core150.542s），最终类型/构建和中英页面2/2通过，下载skill已核对。许可指纹已更新并核对305版本/188原文一致，原3项缺失仍非零报告。原49/55、88.5%保持。

最近完成 **gRPC复杂服务路径** 原矩阵批次。旧服务名兼容，来源绝对单消息路径、自建可选多消息别名、共享角色校验、Agent自动派生独立方法和客户端投影已贯通。Mihomo自定义路径三协议3/3及自动别名1/1、sing-box标准绝对路径三协议3/3完成双成员TCP/UDP/用量/撤权/暂停；无法表达的sing-box嵌套路径据真实失败明确409拒绝3/3。内核单/多消息含UDP、正式API6/6及双语页面2/2通过，截图已对照演示，保留Neutral与双P。本批唯一全站回归763项：762通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-grpc-path-full.log，437252ms）；Agent全包race通过（/tmp/palsproxy-grpc-path-agent-full.log，core148.825s），类型/构建通过，下载skill同步。无新依赖/迁移，A5.7整体未签收，原49/55、88.5%保持。

最近完成 **VLESS额外加密** 原矩阵批次。来源公开encryption、自建结构化设置、私钥加密保存/Agent下发、Mihomo输出与sing-box明确拒绝已贯通。普通编辑保留整条密钥链，认证链变化或关闭再启用换钥；独立成员UUID保持。API2/2、导入输出3/3、Go格式/绑定及18组真实内核专项、中英来源/自建页面2/2通过；正式Worker→Agent→Mihomo共12组合TCP/UDP/计量/撤权/暂停通过，sing-box不支持专项1/1。默认1-RTT；显式0-RTT在重载后首次旧票据请求会失败，确认没有载荷转发，下一次新握手成功。截图已对照既有演示，保持Neutral、双P与节点内连接/DNS布局。本批唯一全站回归756项：755通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-vless-encryption-full.log，441361ms）；Agent全包race通过（/tmp/palsproxy-vless-encryption-agent-full.log，core150.357s）。最终双语页面2/2补验，来源字段顺序最后专项1/1通过（/tmp/palsproxy-vless-encryption-source-order-browser.log），类型/构建通过，下载skill已同步；许可指纹核对305版本/188原文一致，原3项缺失继续非零报告。A5.7整体未签收，原49/55、88.5%保持。

上一批H2多Host本地范围已贯通，验证和边界见兼容矩阵。

VMess/标准VLESS无TLS和Mieru traffic_pattern此前本地范围已贯通；记录与验证见客户端兼容矩阵。整条A5.7仍含其他原协议缺口，不因局部组合通过而增加百分比。

| 原兼容矩阵增量 | 当前证据与剩余范围 |
| --- | --- |
| gRPC | 旧服务名及复杂路径、Agent单/多消息TCP/UDP、正式API、Mihomo自定义路径与sing-box可表达路径、双语页面已通过；不支持的目标明确拒绝，整批JS/Agent回归已通过 |
| HTTPUpgrade | 独立字段、API、导入输出、两客户端真实TCP/UDP/计量/撤权/暂停与双语页面完成 |
| XHTTP | 四种模式的VLESS/Mihomo本地闭环及页面通过；Agent三协议可用，但Mihomo拒绝Trojan/VMess，sing-box不支持；extra已接通已知字段/隐私保留/独立下载与真实高级链路，本批集中回归已通过 |
| 旧H2/HTTP | 官方旧传输兼容适配、快照/Fleet、API/导入输出与页面完成；sing-box三协议、Mihomo VMess通过。Mihomo VLESS UDP被客户端并发懒建双流缺陷阻塞，XUDP/packetaddr均失败；多Host本地链路与整批回归已通过 |
| Trojan Reality | 当前API/Agent/两客户端/双语页面本地链路通过；保留TCP限定与独立成员密码，整批回归通过，其他原矩阵组合继续保留 |
| VLESS额外加密 | 公开客户端描述符/服务端结构化配置及密钥生命周期已贯通；12个Mihomo完整组合和明确sing-box拒绝通过，0-RTT重载首个旧票据请求失败的边界保留；整批回归和页面补验已通过 |
| 真实私有来源 | 8788面板运行，正式登录/刷新/本地调度已成功导入5个节点，来源保持仅自己可见。可信HTTPS DNS和受控抓取保持原IP/TLS校验；地址、内容、凭证仅留本地加密数据，不进Git可见文件 |

运行证据与明确边界汇总在[客户端兼容矩阵](client-compatibility.md)；本地可信DNS启动方式见[开发指南](development.md)。新实现不改变原条款计分：只有原条款整体满足才增加百分比。

原计划验收 **88.5%（49/55条，A0–A8九批等权）**。A8.2本地逐页验收与A8.3全角色任务抽查已签收，整个目标尚未完成。当前范围和计分以[原条款进度](records/2026-11-06-original-acceptance-progress.md)为准，逐页依据与截图见[A8任务矩阵](records/2026-11-07-a8-task-matrix.md)。

最近已补齐D03失败来源重试、D09来源编辑临时失败反馈、D29用户详情失权清理、D18资产预览503保草稿与403清除，以及D39成本取消/清空的独立保存验证。共享查询反馈、版本化表单与权限边界均继续复用原模块，未新增后端能力。

最近完整回归771项：770通过、0失败、1可选原生检查跳过（/tmp/palsproxy-xhttp-extra-full.log）；Agent全包race和最终类型/构建通过，本批中英文来源/自建页面2/2通过。

| 未完成原项 | 精确剩余范围 |
| --- | --- |
| A5.5 | 授权公网ACME/Cloudflare DNS签发、部署与续期链路；本地CA及页面已验证 |
| A5.6 | 十二类节点已接通；SS2022共享密钥探测保持关闭，公网执行器位置仍待授权验收 |
| A5.7 | [原兼容矩阵](client-compatibility.md)剩余协议/传输/客户端组合，包括SS2022 ChaCha自建多成员；Mieru多端口、Reality、Naive、Hysteria跳端口的已验证本地范围不重复列缺失 |
| A8.1 | 原D01–D39/F01–F04整体收口依赖上述A5功能/真实环境要求；本地页面验收不替代它 |
| A8.4 | 完整真实能力矩阵与发布证据；三项依赖原文告知缺口，现有迁移/本地备份恢复已有证据 |
| A8.5 | 授权外部GitHub OAuth、Cloudflare实际绑定/预算、DNS/CA/真实网络及许可证验收；未部署用户实例 |

下一步推进原A5剩余矩阵与交付门槛，不再仅因旧记录写“未签收”而重复审查已签收的A8.2页面。云端部署仍另按授权执行。

以下保留历史批次证据；旧百分比和当时的待办不覆盖上面的当前结论。

## 历史批次记录

来源/订阅复核批次：D01–D13 当前证据已逐项整理到 A8 任务矩阵。修复 D09 名称编辑的后台读取503无反馈：保草稿、可重试、成功重读前禁保存，403仍清除编辑状态；返回文案明确去往来源详情。新增 D39 来源/服务器成本记录中英专项，证明取消/清空仅草稿、保存独立且不改分享和节点。类型/构建通过，受影响流程定向验证，不重复全站回归。原计划86.3%保持，A8.2需整体逐页签收。

管理员页面批次：已复核 D27–D39 的当前组件与具体行为断言，人工对照 16 张演示/正式截图。修复 D29 详情/列表失权后残留敏感详情与角色草稿的问题；临时错误保留草稿并禁保存，权限恢复不自动重开，手动重开重新读取。中英文新增恢复流程及原停用/恢复流程集中 3/3，通过类型与构建；沿用上一批全量基线，不重复跑全站。证据见 [A8任务矩阵](records/2026-11-07-a8-task-matrix.md#d27d39-当前管理员页面复核)。原计划仍为 86.3%，不提前签收 A8.2。

本批已完成本地 SDK 全协议安全元数据支持及 D03 创建订阅的已有失败来源重试入口，保留草稿、显式选择、站点冷却间隔和所有者权限。中英浏览器恢复流程已通过，CLI 定向 10/10、类型与构建通过；唯一一次集中回归 697 项：696 通过、0 失败、1 可选原生检查跳过（/tmp/palsproxy-sdk-recovery-full.log）；来源恢复和原有创建布局两个浏览器流程均通过。证据追加至 [A8 任务矩阵](records/2026-11-07-a8-task-matrix.md)。这些是原条款内的缺口修复，未将整项逐页验收提前计为完成，原计划仍为 86.3%。


原计划验收进度 **86.3%（约86%）**。按A0–A8九批等权，55个原条款中48项已证实，7项仍部分完成或待验证。本批关闭A8.3跨角色完整任务抽查，范围仍为A0–A8、D01–D39/F01–F04。证据与精确缺口见[原计划逐条验收复核](records/2026-11-06-original-acceptance-progress.md)；逐页最终签收与公网验收仍未完成。

| 主线 | 当前已有证据 | 仍需推进 |
| --- | --- | --- |
| A1 周期刷新 | 正式 scheduled 入口已有到期派发/失败退避及旧所有者委托失效测试；自然授权过期也有边界用例 | 跨页面、真实外部抓取与全站任务验收，按D09现有表核对 |
| A5 证书 | 一次申请、取消清理、明确续期授权与页面已实现；真实Go Agent经受控本地CA完成两次换证并核对TLS指纹，含丢回执恢复 | 真实外部签发执行器/公网ACME/Cloudflare DNS整链路、生产CA支持范围、超期与撤权后的运维处置验收 |
| A5 续期调度 | 本轮通过正式 scheduled 入口验证并发仅一个子任务、关闭后不新增、旧证书选择保留；中英浏览器走相同入口 | 公网持续续期及长期故障后的处置；不重复实现已存在策略或页面 |
| A5 探测 | HTTP/SOCKS动态身份、Worker持久任务与外部执行器派发、结果回传、双语节点页及撤销恢复已接通并通过本批集中验证 | 本机跨进程与真实HTTPS出口已验证；部署后公网执行器入口、其他协议身份与原矩阵 |
| A5 协议 | 已验证组合包括SS普通AEAD/两种SS2022 AES、Trojan/VMess/VLESS、HTTP、SOCKS、AnyTLS；Hysteria v1/v2与TUIC已完成控制面、来源/输出/页面与原生双成员TCP/UDP、用量及撤权链路；Hysteria v1 XPlus与v2 Salamander混淆均已完成同链路验证，Reality两种flow已通过Worker/Agent/Mihomo纵向验证及双语页面，Mieru单端口两种载体也已通过正式链路与双语页面，Naive HTTP2/HTTP3 TCP及UDP-over-TCP已通过Worker/Agent/官方sing-box与双语页面，具体边界以兼容矩阵为准 | 原计划其他协议/传输、SS2022 ChaCha自建、插件/混淆及更多客户端/外部环境 |
| A6 自动化 | API/Key、下载skill与独立执行验收有记录，AnyTLS能力发现契约已补齐 | AnyTLS来源网页/API流程已验收；继续全任务受限Key矩阵与最终交付检查 |
| A7 后台 | 11/11页面/API已接通；统一回归中的相关用例已执行 | 全部写入请求关联、治理到Agent的实际应用、外部登录适配与A8角色矩阵 |
| A8 收口 | 19类任务已做统一延迟/减少动画/键盘抽查，来源/订阅/品牌成对截图已复核 | 按原逐页任务表统一复核深链接、角色、取消零写入、慢网、减少动画与权限变化 |

### 最近验证与下一批

2026-11-07集中完成A4/A5/A8三个缺口：Mieru自建多端口、来源逻辑别名、资产模板与脚本组合试运行，并修复分组授权失败保留旧编辑窗口。Mieru可选结束端口兼容旧配置，最多64端口且发布/监听等长；0121保留旧占用，Worker/Fleet检查整段冲突。官方监听工厂预绑定保证部分失败回滚及关闭释放，IPv6按上游规则归一。正式Worker→Agent→Mihomo范围TCP/UDP两变体2/2通过；Alice固定首端口、Bob固定尾端口的实际TCP/UDP、计量、撤权和恢复专项通过（/tmp/palsproxy-mieru-range-endpoints.log，48.503s），迁移/区间事务2/2和双语页面1/1通过。

来源inputs[].source_alias与节点output_aliases分开，贯通授权候选、SDK、模板匹配、订阅高级及资产试运行。缺绑定/重复别名不可试运行，保存/下载/复制/历史恢复均保留且不换原链接。草案模板可直接选择脚本固定版本及独立参数测试，不自动应用。API/skill/本地SDK同步。早期A4记录对来源别名完成情况描述过宽，本批按原A4.2补齐，未作为新增需求计分：仍48/55、86.3%。

本批唯一全站回归693项：692通过、0失败、1可选原生check跳过，413925ms（/tmp/palsproxy-alignment-batch-full.log）。完整Agent race通过，core87.291s（/tmp/palsproxy-batch-mieru-agent.log）；后续IPv6和确定端点用例仅定向复验。来源别名API/模板5/5、本地SDK1/1、复制恢复1/1通过；资产别名/组合浏览器最终2/2（/tmp/palsproxy-alias-browser-accepted.log），订阅高级填写/保存/刷新/下载1/1（/tmp/palsproxy-alias-subscription-browser.log），分组503/403恢复1/1通过。浏览器初测发现别名词条嵌套错误，修正根级双语后只复验失败项。已查看分组/成员成对、375px后台分组、Mieru及资产试运行截图，保留Neutral和双P。最终检查/构建见/tmp/palsproxy-batch-delivery-{check,build}.log。未提交或部署，未迁移用户实例。

下一步仍按原范围推进A5其他协议/探测/公网证书及A8逐页、许可和公网验收。本地SDK合成fixture仅SS/Trojan的旧限制需与兼容矩阵继续核对，不能将alias测试扩大为所有协议本地调试已通过。三项依赖原文缺口已定点复核，仍保留。

2026-11-07 A5.7 Naive UDP-over-TCP整批接通。来源udp、自建udp_over_tcp均默认关闭，显式启用后导入/订阅/Agent/Fleet/双语页面共用一致设置。复用成熟sing/uot和AnyTLS数据包转发，实际载荷计量、旧账号失效、停用与空受众关闭保持同一生命周期。HTTP1/2/3运行层验证8KiB数据包、关闭开关拒绝、精确计量；官方sing-box经正式Worker/Agent的HTTP2及HTTP3 TCP/UDP双成员、用量、撤权/重入/暂停2/2通过（/tmp/palsproxy-naive-uot-native.log，99305ms）。全Agent race通过（core91.729s），审查发现的UOT请求头超时边界修复后专项race通过（12.127s）；中英来源/自建浏览器2/2通过，已查看两类截图。当前48/55、86.3%；其他协议/传输、公网及A8剩余范围保持。本批唯一全站回归689项，688通过、0失败、1项可选原生配置检查跳过（/tmp/palsproxy-naive-uot-full.log，411839ms）。最终类型检查、构建和diff空白检查通过，skill下载包已同步。

2026-11-07 A5.7 Naive HTTP/3整批接通。复用锁定quic-go/http3及原Naive编解码、成员身份/用量/证书，quic可选布尔字段贯穿手动来源、URI导入、自建配置、Agent/Fleet、sing-box输出与共用双语表单。旧记录省略字段保持原传输，切换QUIC沿用来源账户预算。UDP监听失败回滚TCP监听，零受众释放两种监听。正式Worker→Agent→官方sing-box HTTP/3双成员TCP、默认TLS拒绝、计量、撤权/重入/暂停1/1通过（/tmp/palsproxy-naive-h3-native.log，96721ms）；HTTP1/2/3运行层及Agent全包race通过（/tmp/palsproxy-naive-h3-agent.log，core84.213s）。契约/导入/API5/5、中英来源/自建浏览器2/2通过，已查看桌面编辑与英文手机连接截图。UDP-over-TCP和其余原协议矩阵继续，进度48/55、86.3%。本批唯一集中回归688项，687通过、0失败、1项可选原生配置检查跳过（/tmp/palsproxy-naive-h3-full.log，411207ms）。最终类型检查与构建通过。依赖告知指纹已更新，仍为301版本/184原文，原3项缺失继续报告失败；未计入发布验收。

2026-11-07 A8.3完整角色目录核对后签收，验收进度更新为48/55、86.3%。A8.2批量截取后台十页40张演示/真实桌面与375px手机图，补看资产库和服务器接入；修正后台导航分组与图标、用户管理页面层级及旧协议提示。后台布局/成员/邀请/表单集中6/6、资产与接入2/2、最终375px截图1/1、文案后接入复验1/1通过。类型检查和构建通过，本批全站回归仅运行一次，687项中686通过、0失败、1项可选原生检查跳过（/tmp/palsproxy-a8-layout-full.log）。A8剩余四项以及A5三项仍按原范围推进。

2026-11-07 生命周期与加入整批收尾。统一条件补验邀请加入/登录返回、来源同步/暂停删除、订阅历史恢复、资产版本浏览与删除、DNS六类操作、证书申请恢复、探测、后台概览和分组维护。独立API agent已用重建skill包走通规范script绑定、真实预览、sing-box订阅及显式版本升级，保留原链接并确认越权拒绝。修复分组确认立即重开复用旧预览，以及归档节点详情加载前立即返回丢失归档筛选。任务证据集中更新A8任务矩阵，完整回归只运行一轮，修复后只复验受影响流程。原计划47/55、84.1%保持，待全角色任务目录及逐页签收完成后计分。

2026-11-07 A8跨角色任务整批复核。19类任务统一抽查中文桌面/英文手机、200ms API延迟、减少动画和键盘操作，实际核对保存、取消、恢复、撤权及资源结果。修复分享冲突时过早保留旧基线、订阅保存后过早重新编辑旧缓存、来源页签聚焦提前导航。共享useVersionedForm承接读取就绪保护。失败任务按原因定向复验，最终相关四项4/4；本批唯一全站687项中686通过、0失败、1项可选原生配置检查跳过，类型检查/构建通过。品牌精确对照与来源/订阅成对截图已复核。具体任务、证据和未覆盖范围见[本批矩阵](records/2026-11-07-a8-task-matrix.md)。原计划47/55、84.1%保持，A8全页签收与公网条件继续保留。

2026-11-07 A5.7 Naive公开链路整批。手动来源、naive+https与Base64 URI、严格TCP/TLS/SNI/命名账号契约、来源编辑脱敏、自建配置/成员身份/0120迁移、sing-box输出与Mihomo拒绝已接通。来源预算按服务器/用户名/密码关联，端口和SNI变化保留账户预算。复用既有证书存储、分享受众、独立计量和撤权。官方sing-box v1.14.4经正式Worker→真实Agent，验证双成员TCP、默认不信任测试证书、显式测试根、面板逐人用量、撤权/重入/刷新/暂停，1/1通过（/tmp/palsproxy-naive-native.log，96406ms）。共享测试客户端复用既有连接与清理，sing-box配置刷新通过重启隔离客户端执行，避免其Clash API PUT /configs无操作造成假通过；原Mihomo HTTP纵向专项1/1通过（/tmp/palsproxy-naive-client-compat.log）。18项来源/契约/迁移专项通过；新增Naive独立身份保留用例纳入最终回归，URI显式0端口专项2/2通过。中英来源浏览器通过，首次自建浏览器发现证书候选SQL重复硬编码协议，已移除并复用服务层usesManagedTLS判定，复核1/1通过。来源表单统一字段顶端对齐，修正密码提示造成SNI错位；最终来源浏览器1/1通过。查看中文来源编辑及英文手机连接截图，对照既有演示，保留Neutral、双P、节点内DNS/证书与适当间距。订阅规则筛选修复多协议误标为Trojan及缺少协议选项，来源和订阅共用完整协议名称表。最终唯一全站回归687项中686通过、0失败、1项可选sing-box配置check因未设置环境变量跳过（本批已有实际sing-box纵向传输），407123ms，/tmp/palsproxy-naive-full.log。类型检查/构建通过（/tmp/palsproxy-naive-check-final.log、/tmp/palsproxy-naive-build-final.log）。轻量只读review未发现Naive契约/输出的可证实问题。Agent代码与依赖未改，无重复Agent全包回归；沿用上一批许可清单，原3项告知缺失继续待办。HTTP3、UDP-over-TCP、其余原协议矩阵、公网及A8未完成，未部署或迁移用户实例。原计划47/55、84.1%保持。

2026-11-07 A5.7 sing-box 输出整批。订阅创建/编辑、默认及额外链接、自动生成、完整配置与脱敏预览已按 target 接通 sing-box JSON；Mihomo YAML 保持原响应形状。SDK v1 引用型计划沿用历史 clash-meta 声明，由显式适配保留节点、select 分组、嵌套、DOMAIN/DOMAIN-SUFFIX/MATCH、REJECT 和客户端设置。来源授权、IP 预算、受限 Key、版本及撤权复用原流程，不兼容已选连接在分发准入前失败。0119 在同一迁移事务保存并恢复全部级联子表和外部引用触发器，已有链接、历史、生成任务及内容用量逐行保持并检查外键。页面复用现成选择框、Neutral 和双 P，中英创建/摘要/过滤/JSON 高亮与下载接通。官方 sing-box v1.14.4（release SHA-256 已核对）协议组合配置专项6/6通过，含SS2022、WS、Reality、Hysteria跳端口/混淆和分组拒绝；此项证明配置解析，实际 sing-box 代理流量仍待验证。正式API/迁移/固定模板与隔离脚本专项3/3通过。中英浏览器首轮2/3通过，创建用例的旧按钮定位更新后专项1/1通过，查看中文桌面创建与英文手机JSON截图并对照既有演示。唯一全站回归682项中681通过、0失败、1项原生客户端校验因默认未设置二进制路径跳过（已另行6/6专项验证），403233ms。类型检查/构建通过。依赖清单与指纹校验为301版本/184原文，原3项告知缺失仍非零报告。证据位于 /tmp/palsproxy-sing-box-{full,api,native,browser,create-browser,check-final,build-final,license-check}.log。Naive公开控制面/官方客户端、原协议矩阵其余组合及公网/A8继续待办。未部署或迁移用户现有实例。原计划47/55、84.1%保持。

2026-11-07 A5.7 Naive Agent配置与证书加载接通。私密配置识别Naive命名账号与必需TLS，严格拒绝缺少证书/SNI、越界证书别名、WS/network、UDP transport、额外cipher/flow/padding及非法/重复身份。Fleet复用既有安全证书存储和TLS加载，再映射独立账号到Naive Runtime；零受众过滤沿用共享生命周期。既有HTTP1/H2真实TLS测试升级为Snapshot解析→证书文件读取→Fleet路径，验证已加载证书元数据、双成员填充转发/独立计量、错误身份、存活连接撤权、剩余成员继续传输、不可信证书拒绝、零受众端口关闭及恢复后的实际数据。nodeconfig/core/managed集中race通过（/tmp/palsproxy-naive-fleet.log，core84.620s）。公开Worker/API、sing-box订阅目标与页面、官方Naive客户端、HTTP3及UDP-over-TCP继续待办，尚未开放Naive能力声明。本轮无Web变更，沿用上一批673项回归与唯一枚举专项修复结果。原计划47/55、84.1%保持。

2026-11-07 A5.7 Naive运行层与客户端边界。核对参考Xboard，Naive由SingBox协议输出，当前Mihomo单目标不足以形成Naive使用流程；sing-box目标适配纳入原协议矩阵的前置依赖。固定并保留sing-box v1.14.4的独立Naive编解码文件及完整GPL-3.0-or-later许可，原文件SHA-256 f61dd34c47421d06dc04c407016cc9984714bb511cf4f7afe8fa30c8c164d3a2与Go校验模块逐字一致；单独bridge暴露构造器，沿用现有sing API。Agent薄适配复用TLS证书验证、独立账号、Runtime修订/epoch和流量转发，HTTP1/H2 CONNECT均要求认证与Padding，真实连接IP取自RemoteAddr。HTTP2流由关闭门闩计入worker生命周期，节点替换关闭存活请求。受信任本机TLS及HTTP1/H2客户端测试覆盖双成员10轮填充转发、填充结束后原始流、407错误凭证、400缺Padding、排除填充字节的独立计量、存活连接伪造X-Forwarded-For隔离、撤权/剩余成员真实传输及不可信证书拒绝。专项race通过（/tmp/palsproxy-naive-core.log），最终Agent全包race通过（/tmp/palsproxy-naive-agent.log，core85.495s）。此验证使用Go HTTP客户端与上游编解码，官方Naive/Chromium客户端、HTTP3/UDP-over-TCP、私密配置/Fleet、Worker来源与自建API、sing-box订阅目标和页面仍待完成。许可清单与指纹校验更新至301版本/184原始文本，原3项缺失继续非零报告（/tmp/palsproxy-naive-license-check.log），未计发布通过。无Web变更，本轮沿用上一批673项回归与唯一枚举专项修复结果。原计划47/55、84.1%保持。

2026-11-07 A5.7 Mieru控制面与页面整批。共享契约、能力发现、筛选和脚本预览协议枚举接通Mieru；0118保留节点ID/配置历史/来源绑定扩展约束，已有数据升级及外键检查通过。正式来源手动输入/Clash导入、单端口或端口范围、复用及握手模式、订阅输出与脱敏接通；范围首端口与规范化port一致，输出严格二选一。同服务器/用户名/密码跨端口、范围及传输共用HMAC预算身份，用户名分离，防止变更连接参数重新获得分发预算。自建API生成独立加密用户名/密码并复用既有受众和撤权；普通编辑保留身份。来源/自建表单共用MieruFields与现成控件，双语提示区分底层传输和转发UDP，提示按钮不改变复选框状态。节点内连接页显示TCP/UDP与DNS。61项订阅模块、20项迁移/账户/能力API专项通过（/tmp/palsproxy-mieru-subscriptions.log、/tmp/palsproxy-mieru-api.log）。正式Worker→Agent→Mihomo TCP和UDP载体双成员TCP/UDP、用量、撤权/重入/暂停2/2通过（/tmp/palsproxy-mieru-native.log，111998ms）。最终节点/来源中英浏览器2/2通过（/tmp/palsproxy-mieru-browser-final.log，19392ms），查看中文来源编辑及英文手机连接截图并对照此前演示，保留双P、Neutral与字段间距。唯一全站回归673项中672项通过（/tmp/palsproxy-mieru-full.log，393608ms），唯一失败为既有能力列表断言缺少新增Mieru；补齐固定预期后原授权/发现用例专项1/1通过（/tmp/palsproxy-mieru-discovery-final.log），未重复全站回归。最终类型检查/构建与Agent全包通过（/tmp/palsproxy-mieru-check-final.log、/tmp/palsproxy-mieru-build-final.log、/tmp/palsproxy-mieru-delivery-agent.log）。自建多端口发布/映射及外部环境继续按原矩阵验收；Naive/SS2022 ChaCha自建等其余范围保留，原计划47/55、84.1%。

2026-11-07 A5.7 Mieru Agent配置与Fleet接通。私密配置支持protocol=mieru与transport=tcp/udp，命名账号共用现有用户名、成员UUID及64hex凭证校验；拒绝缺失/未知传输、跨协议transport、TLS证书/SNI、WS、cipher、flow和重复身份。新增UsesNamedAccounts供身份校验与空受众过滤使用，HTTP/SOCKS原TLS行为保持。Fleet将已校验配置映射到Mieru Runtime，零成员停止监听，受众恢复按新修订加载；无需证书文件并保持证书元数据为空。既有官方客户端测试升级为Snapshot解析→Fleet→实际TCP/UDP载体，覆盖双成员TCP/8KiB UDP、独立计量、错误密码、已有连接撤权、旧成员拒绝/剩余成员可用、epoch变化和零受众停机恢复。nodeconfig/core/managed集中race通过（/tmp/palsproxy-mieru-fleet.log，core84.564s）。Worker的来源/自建API、持久化约束、订阅投影、页面与正式Mihomo纵向链路仍待接通，未声明面板可用。无Web变更，沿用667项全站基线，原计划47/55、84.1%保持。

2026-11-07 A5.7 Mieru运行层。锁定官方Mieru v3.39.0，沿用官方Mux、请求和PacketOverStreamTunnel编解码，复用账号验证、Runtime修订/epoch、连接关闭及独立计量。Mieru逐连接读取首个请求后再读取已认证UserContext，修复首次TCP会话身份尚未就绪的时序；请求解析由既有并发连接生命周期持有，慢/坏请求不会串行阻塞Accept。TCP/UDP两种底层传输均验证双成员TCP/8KiB UDP、错误密码拒绝、撤权及已有连接关闭、剩余成员可用和计量epoch。首次32KiB实网UDP测试失败，只读核实macOS maxdgram=9216后保留8KiB实网验证，并新增65507字节最大有效载荷的双向协议帧测试，未修改系统设置。Mieru专项race通过（/tmp/palsproxy-mieru-capacity.log，49.791s），最终Agent全包race通过（/tmp/palsproxy-mieru-agent-final.log）。轻量只读review未发现可证实代码问题，主机数据包上限由主线程另行核实。依赖要求btree从1.1.2更新至1.1.3，清单已更新300版本/183原始文本；licenses:export因原有3项缺失继续退出1（/tmp/palsproxy-mieru-licenses.log），未计作发布验收通过。Agent配置/Fleet、Worker来源/自建API、页面及正式Mihomo链路仍待接通，当前仅运行层具备Mieru能力。无Web变更，沿用667项全站基线；原计划47/55、84.1%保持。

2026-11-07 A5.7 Reality自建整批。正式创建/更新API接通security/reality_target/reality_short_id与SNI，Worker原生Web Crypto生成X25519密钥对，私钥和公钥置于加密私密配置，公共创建/详情省略私钥。普通编辑与受众调和保留密钥，TLS切换清除、重新启用换新；成员UUID保持独立。投影仅输出公钥与当前成员凭证，Agent解析校验公私钥匹配；显式TLS下发省略新增security字段以兼容旧Agent。连接元数据按实际TLS需求记录，Reality证书列表及签发入口省略，节点内展示目标、Short ID、SNI与DNS。创建/连接页复用现成控件、Neutral及双P，中英桌面/手机浏览器均通过，并查看真实截图对照既有演示节点布局。真实Workers密钥生命周期及旧TLS下发专项通过（/tmp/palsproxy-reality-managed-compat.log），nodeconfig/core/managed race通过（/tmp/palsproxy-reality-managed-agent.log，core41.619s）。正式Worker→真实Agent→Mihomo普通flow和Vision双成员TCP/UDP、用量、撤权/重新加入/暂停各1/1通过（/tmp/palsproxy-reality-plain-native.log，104363ms；/tmp/palsproxy-reality-native.log，103706ms）。本批唯一全站回归667/667通过（/tmp/palsproxy-reality-full.log，388692ms），类型检查与构建通过；最终兼容小调整另做专项，未重启全量。Agent全包收口检查通过（/tmp/palsproxy-reality-agent-all.log）。无新增依赖或迁移。公网目标与其他平台仍待最终验收，Naive/Mieru/SS2022 ChaCha自建及其余原矩阵保留，原计划47/55、84.1%。

2026-11-07 A5.7 Reality来源整批。共享契约新增VLESS security/reality_public_key/reality_short_id/client_fingerprint，严格区分TLS与Reality参数、只允许TCP，拒绝私钥和不支持的指纹；规范Base64URL与short ID校验覆盖创建/编辑/安全详情。URI pbk/sid/fp、Clash reality-opts、Mihomo输出及预览脱敏接通，旧TLS缺省输入保持。来源表单复用shadcn Select/Input/Label，双语安全方式、公钥/short ID/指纹及上游说明，Reality切换清理WS参数，切回TLS清理Reality字段。57项订阅模块、8项来源API检查通过（/tmp/palsproxy-reality-subscriptions.log、/tmp/palsproxy-reality-source-api.log）；Reality和原TLS中英浏览器各1/1通过，最终Reality覆盖编辑留空保留UUID、保存后订阅输出及切回TLS参数移除（/tmp/palsproxy-reality-source-browser-final.log、/tmp/palsproxy-vless-tls-source-browser.log）。Mihomo加载10种声明指纹的Reality配置通过（/tmp/palsproxy-reality-mihomo-config.log），此项仅为配置解析。检查/构建通过，查看中文桌面及英文手机Reality编辑截图并对照演示来源页的Neutral/间距/品牌，手机表单滚动可达且无横向溢出。API/skill说明同步。Worker自建密钥生命周期、托管创建页及Mihomo真实Reality传输仍待接通，未重复全站回归。原计划47/55、84.1%保持。

2026-11-07 A5.7 Reality Agent配置与Fleet接通。私密Node新增reality_private_key，VLESS公开传输设置使用security/reality_target/reality_short_id；TLS旧配置维持缺省行为。realityconfig共用规范密钥、目标及short ID校验，配置入口拒绝跨协议字段、null、WS、本地证书别名与签发证书绑定；固定错误不回显私钥。Fleet复用原VLESS Runtime并直接加载Reality，不请求证书文件或生成已加载证书元数据。原真实客户端测试升级为完整Snapshot解析→Fleet→Xray路径，普通flow/Vision的两成员TCP、未知身份及错误short ID、撤权、独立19字节双向用量、修订与epoch变更全部通过。nodeconfig/core/managed集中race通过（/tmp/palsproxy-reality-fleet.log，core41.731s），最终null与错误脱敏专项通过（/tmp/palsproxy-reality-admission-final.log）。Worker端密钥生成/加密保管、API创建、订阅导入输出、页面及Mihomo端到端继续待办；当前仅Agent可以加载此私密配置。无Web变更，沿用664项全站基线，未重复全量回归。原计划47/55、84.1%保持。

2026-11-07 A5.7 Reality运行层推进。新增严格Reality传输适配，复用锁定Xray、VLESS UUID、Runtime修订/撤权及计量；服务端目标仅接受host:port，私钥为规范32字节Base64URL，short ID为最多8字节小写hex，拒绝混用WS及本地TLS证书，错误保持固定脱敏。真实本机TLS1.3目标与Xray客户端覆盖普通flow和Vision双成员转发、未知UUID/错误short ID拒绝、撤权后旧成员拒绝/剩余成员可用，以及独立19字节双向计量和修订epoch更新。内核冷启动会等待异步目标探测，源码显示5秒检查间隔，首次2秒客户端期限不足；专项改为8秒后通过，未跳过握手或认证校验。集中core race通过（/tmp/palsproxy-reality-core-race.log）；此前实际握手专项通过（/tmp/palsproxy-reality-core-final.log）。配置下发/Fleet、加密密钥生命周期、来源导入输出、页面及Mihomo完整链路仍待接通，当前未声明面板可用。未变更Web，本批沿用664项全站基线，待相关业务接齐再统一回归。SS2022 ChaCha自建多成员仍因现有内核缺少扩展身份支持保留，未改为共享成员凭证。原计划47/55条、84.1%保持。

2026-11-07 A5.7 Hysteria 两代端口跳跃整批。来源手动填写/编辑、URI/Clash导入、自建设置、成员订阅投影、Mihomo输出及双语页面接通 ports/hop_interval，旧输入保持字段缺省。共享组件复用现有 shadcn 控件，节点标题显示公网端口集合，连接页说明 UDP 转发归属。核实 Mihomo 最多 28 段限制并在共享契约校验，拒绝反向/越界/空区间；Hysteria2至少5秒。Agent继续接收单监听端口，端口集合仅保留于控制面与客户端配置。真实Worker→Agent→Mihomo两代客户端2/2通过（/tmp/palsproxy-hopping-native-final.log，106929ms），使用16个测试UDP转发入口，验证同一TCP连接跨端口持续传输、双成员TCP/UDP、计量、撤权和暂停。两代节点/来源中英浏览器4/4通过（/tmp/palsproxy-hopping-hysteria-browser.log、/tmp/palsproxy-hopping-hysteria2-browser.log），检查真实中文创建/英文手机连接截图并对照演示节点页，保持双P、Neutral与节点内归属。类型检查和构建通过。集中完整回归664/664通过（/tmp/palsproxy-hopping-full.log，392022ms），Agent全包通过（/tmp/palsproxy-hopping-agent.log），最终类型检查通过（/tmp/palsproxy-hopping-check-final.log），构建通过（/tmp/palsproxy-hopping-build.log）。生产防火墙/LB端口映射由运维配置，公网转发尚待验收。无新增依赖或迁移。原计划47/55、九批等权84.1%保持。

- 最近全站回归673项，672项通过；新增Mieru后的固定能力枚举预期已补齐，唯一失败用例专项通过。详见 /tmp/palsproxy-mieru-full.log、/tmp/palsproxy-mieru-discovery-final.log。最终检查/构建、双语页面、真实Mihomo与Agent全包通过。
- 本轮续期正式调度与授权专项5/5通过，32905ms；中英浏览器2/2通过，20714ms；类型检查通过。日志为 /tmp/palsproxy-renewal-scheduled-entry.log、/tmp/palsproxy-renewal-scheduled-browser.log 与 /tmp/palsproxy-renewal-scheduled-check.log。已查看 certificate-renewal-en.png，保留节点内归属、真实状态与续期操作分区。
- 真实Agent本地换证记录为 /tmp/palsproxy-real-certificate-retry.log，1/1通过，225610ms。CA签名和DNS适配为本地测试实现，该证据不覆盖公网签发执行器。
- 当前批已接外部探测执行器派发、结果回传和节点页展示并完成本地集中验收；真实跨进程及公共目标访问已验证，随后推进其他协议身份和原协议矩阵，最后按A8全站任务表统一验收。
- A8本轮已修复来源/订阅缓存权限失效时的页头、秘密展示与编辑器残留；中英断网恢复专项通过，临时错误保留草稿。
- A8服务器恢复已修复临时503丢失草稿与授权恢复重开旧操作的问题；六类中英场景和受影响节点/DNS流程已分批复验。
- 本批AnyTLS来源、模板应用和公告共5项浏览器流程一次通过，错误恢复与原操作均有证据。
- A8本地交付已有迁移、dry-run及备份恢复证据；依赖清单已覆盖299版本、177份原文，3项原文缺口及原生嵌入依赖/发布许可仍待核对，许可证检查保持失败状态。详见 docs/dependency-notices.md。
- A8历史恢复已验证回执丢失叠加列表503与重连时保持原幂等请求、一次修订及权限恢复边界。
- QUIC整批已接网页/API/订阅，原生客户端2/2与两协议双语节点/来源浏览器通过；已修复配置替换后的会话关闭和库内TUIC竞态，最终Agent全包通过。
- Hysteria v1整批新增63/63定向验证、真实客户端1/1、节点与来源中英浏览器通过；最新Agent全包通过。上一批633项全站回归覆盖至QUIC v2/TUIC，本次没有重复全站回归。
- 管理概览已补当前来源问题和治理深链，专项7/7及最终双语浏览器通过；生成/脚本与服务器运行汇总均已补齐并通过专项和中英浏览器，整批642项全站回归通过，A7.1已完成。
- Agent此前观察到的sing-shadowsocks关闭竞态、Xray UDP缓存竞态与VLESS checkptr已修复，整Agent go test -race ./...通过，日志/tmp/palsproxy-agent-race-full.log。固定来源、本地补丁和原许可证已保留。
- 动态SOCKS探测身份安装/撤销与确认已通过真实连接和epoch连续性测试，Worker派发与页面仍待接通。AnyTLS关闭错误字段竞态已修复，最新Agent全包race日志/tmp/palsproxy-probe-registry-agent-final.log。
- 本批唯一后台全量654/654、Agent全包race、Hysteria2 Salamander真实客户端及节点/来源双语流程通过。当前没有运行中的回归。

## 最近批次记录

以下条目保留各批当时事实；当前状态以上表为入口。

2026-11-07 A5.7 Hysteria v1 XPlus扩展。核对参考Xboard与官方URI/Mihomo实现，直接接sing-quic已有XPlusPassword，无新增协议实现或依赖。两代共用obfuscationFields、私密密钥生成/保留/关闭后换新、Agent旧配置字段省略、单节点详情脱敏、编辑留空保留及ObfuscationFields组件；v1URI采用obfs=xplus与obfsParam，Clash/Mihomo采用obfs密码字段，空模式兼容普通节点。正式Worker→managed Agent→Mihomo双成员TCP/UDP、证书信任、用量、撤权/重入/暂停1/1通过（/tmp/palsproxy-xplus-native.log，106425ms）；API/订阅组合17/17（/tmp/palsproxy-xplus-focused.log）与订阅全模块51/51（/tmp/palsproxy-xplus-subscriptions.log）通过，二者含重叠。受影响Go core/nodeconfig/managed/control race通过（/tmp/palsproxy-xplus-agent.log，core32.615s）；类型检查与构建通过。节点/手动来源中英浏览器各1/1通过（/tmp/palsproxy-xplus-node-browser.log、/tmp/palsproxy-xplus-source-browser.log），查看hysteria-obfs-create-zh-CN/en并对照原Hysteria创建表单，复用双P、Neutral及响应式字段间距。协议矩阵仍在推进，本轮不单独重复全站回归，沿用上批654项全站基线，下一组矩阵收齐后统一复验。两代混淆均已接通，跳端口仍待转发配置/客户端集合/实际迁移验证，Naive/Mieru/Reality等其余原要求保留；原计划47/55条、84.1%。

2026-11-07 A5.7 Hysteria2 Salamander整批。复用sing-quic既有实现，接通自建settings.obfs_enabled、后台自动生成/加密保存的独立obfs_password、Go启动前绑定校验、授权成员订阅投影和Mihomo输出；普通编辑/受众调和保留密钥，关闭保存后再次开启换新。公共设置不接受或返回自建私密密钥。手动来源/URI/Clash支持成对salamander与密码，单节点GET隐藏密钥、留空保留、关闭移除，脱敏预览替换。节点与来源共用ObfuscationFields，基于现有Checkbox/Input/Label和双语词条，不增设资源或额外步骤。旧Agent未启用配置省略新增字段，原低层salamander_password仍兼容；旧手动Hysteria2输入不注入默认字段，保留既有规范化与请求重放形状。真实Worker→managed Agent→Mihomo混淆组合双成员TCP/UDP、信任失败、用量、撤权及暂停1/1通过（/tmp/palsproxy-obfs-native.log，106989ms）。节点/来源中英浏览器各1/1通过（/tmp/palsproxy-obfs-node-browser.log、/tmp/palsproxy-obfs-source-browser.log），已查看hysteria2-obfs-create-zh-CN/en并对照原Hysteria2表单，保持双P、Neutral、字段间距及移动端滚动。唯一后台完整回归654/654通过（/tmp/palsproxy-obfs-full.log，393564ms），Agent全包race通过（/tmp/palsproxy-obfs-agent-full.log），配置/源组合13/13通过；最终旧来源形状与往返/脱敏5/5通过（/tmp/palsproxy-obfs-source-final.log），检查/构建通过（/tmp/palsproxy-obfs-check.log、/tmp/palsproxy-obfs-build.log）。最后兼容性调整使用专项复验，未重复全站回归。无新增依赖或迁移。Hysteria v1混淆、两代跳端口及Naive/Mieru/Reality等原矩阵继续保留，原计划47/55条、84.1%。

2026-11-07 A8.4依赖交付清单批次。新增pnpm licenses:export/licenses:check，复用pnpm已安装工作区许可解析及go list -deps，覆盖254个npm版本、44个Linux amd64/arm64 Agent依赖模块和1组Go标准库/vendor，共299项。生成docs/third-party/manifest.json、NOTICE.txt及177份去重原文，保留锁文件/各工作区清单/Go模块/本地替换源码树/生成器/上游原文SHA。12个安装包缺少原文，按精确npm gitHead或对应发布标签解析提交并保存原文、版本来源与包完整性字段；sources.json固定来源，正常生成与核对离线运行。首次pnpm索引读取受本机缓存访问限制，授权读取后恢复，未安装或升级依赖。仍有sharp-libvips两个版本及react-remove-scroll-bar一个版本共3项原始告知缺口，明确保留非零退出；未把sharp-libvips构建仓库Apache许可证替代二进制所含原生库告知。生成目录先完整暂存再替换，只接受本生成器标识，拒绝无标识目录/符号链接，失败恢复旧输出。语法检查、逐文本SHA及生成器指纹核对通过；篡改原文/清单负向测试均被拒绝，恢复后只报告已知3缺口（/tmp/palsproxy-license-negative.log）。最终licenses:check仍按设计因缺口退出1（/tmp/palsproxy-license-check-final.log），不计为发布验收通过。工程入口、部署文档与依赖告知说明已更新。本轮无页面或业务运行逻辑修改，沿用651项业务回归与既有截图，不重复全站测试。原生嵌入依赖、项目发布许可、实际产物范围及A5/A8其余条款继续保留，原计划47/55、84.1%。

2026-11-07 A5.6 HTTP探测整批。HTTP入站复用已锁定sing HTTP处理器，抽出account_proxy_listener与SOCKS共用账号/TLS/监听/关闭及计量，保留普通Basic、CONNECT、可选TLS、大请求体、keep-alive和Upgrade。动态HTTP探测只允许固定公共IP:443的一次CONNECT，拒绝其他方法/目标，沿用8秒/64KiB、撤销、独立计量与原成员连接/epoch。Worker准入、版本/Key守卫、派发协议、启用状态与OpenAPI/skill同步；HTTP内嵌probe配置未新增，动态身份沿用现有API。定向测试发现锁定sing的Upgrade路径转发Proxy-Authorization，真实本机用例复现后增加认证完成立即清除该头的一处补丁；原源码、GPL许可证、模块校验及修改SHA保留于third_party/sing，go.mod本地replace，其他文件与原模块一致。HTTP/探测定向、双成员及TLS生命周期通过；正式Worker→真实Go HTTP/SOCKS→公共HTTPS目标与丢回执恢复最终2/2通过（/tmp/palsproxy-http-probe-real-final.log，24017ms），成员计数隔离与确认清理均通过。中英两协议四种浏览器场景1/1通过（/tmp/palsproxy-http-probe-browser.log，25535ms），查看node-probes-http-zh-CN/en并对照demo-node-overview，保持双P、Neutral、节点内入口和手机无横向溢出。唯一后台完整回归651/651通过（/tmp/palsproxy-http-probe-full.log，403056ms），最终Agent全包race通过（/tmp/palsproxy-http-probe-agent-final.log）；依赖补丁发生后只追加Agent复验，未重启后台全量。检查/构建通过（/tmp/palsproxy-http-probe-check.log、/tmp/palsproxy-http-probe-build.log）。A5.6仍需其他协议及部署后的公网执行器覆盖，原计划47/55条、九批等权84.1%保持。

2026-11-07 A5.6真实跨进程探测验收。新增受显式环境变量控制的node-probes-agent集成入口与Go测试桥，正式Workers API准入、真实Go Panel配置拉取/managed.SyncProbes/Fleet/SOCKS运行层和HTTP执行器共同运行。节点实际访问cp.cloudflare.com的公共HTTPS 204目标，系统证书校验保留；执行器首次响应丢失后以原ID和recover_only恢复原结果，验证只有两次HTTP调用且第二次读取原回执。Agent确认清理后本地样本归零、Worker身份密文清空，持久探测上传/下载均大于零；普通成员长连接与epoch保持，成员计数各10字节，未混入探测量。测试桥只映射执行器到本机节点的路由/DNS与本地HTTP入口，未修改生产地址校验或添加运行时后门。本机DNS使用测试网段映射，核验公共DoH A记录后使用104.16.132.229完成本次外部目标访问，此IP不固化为产品默认配置。最终专项1/1通过（/tmp/palsproxy-probe-real-agent-final.log，9881ms，Go -race），类型检查通过（/tmp/palsproxy-probe-real-check.log）。本轮只增加集成验证与文档，沿用上一批650项完整回归及页面截图，不重复全站测试。部署后的公网执行器HTTPS、其他协议身份及多地址/外部环境覆盖仍待完成；A5.6保持部分，原计划47/55条、84.1%。

2026-11-07 A5.6外部执行器、派发与节点页面整批。新增probe-serve，私有端点注册、固定公共目标IP/DNS一致性、Bearer验证、严格请求与四项并发上限；持久回执恢复模式在记录缺失时只返回未知，避免不确定重试重新产生流量。0117保存30秒领取租约、尝试次数和执行器配置摘要；Worker scheduled复核版本/Key/机器授权，首次执行后只恢复原请求，取消或撤权后拒绝迟到结果，终态清空身份密文并保存关联审计。公开API返回分层结果、位置/目标/时间/延迟与cleanup_pending，身份确认清理前禁止新检查。节点概览提供一次点击检查、取消、历史、双语和临时错误反馈，当前版本样本进入分层健康证据并在90秒后过期，仍不推导全局健康。截图发现同秒完成未刷新健康卡片，依赖增加任务状态后复验通过。OpenAPI、skill和部署文档同步。集中完整回归650/650通过（/tmp/palsproxy-probe-batch-full.log，396952ms）；Agent go test -race ./...通过（/tmp/palsproxy-probe-batch-agent.log，部分包复用有效缓存）；最终类型检查与构建通过（/tmp/palsproxy-probe-dispatch-check.log、/tmp/palsproxy-probe-dispatch-build.log）。健康/检查双语浏览器2/2通过（/tmp/palsproxy-probe-browser-final.log），刷新修复后检查页双语专项1/1通过（/tmp/palsproxy-probe-browser-accepted.log，11558ms）。已查看node-probes-zh-CN/en并对照既有demo-node-overview截图，沿用双P、Neutral、节点内归属及手机无横向溢出。浏览器使用受控执行器响应，Go网络核心有独立本机验证，尚未完成Worker到真实Agent和执行器的完整跨进程/公网验收。A5.6仍部分完成，原条款47/55、等权84.1%保持。

2026-11-07 A5.6持久任务与Agent交互批次。0116保存探测请求、加密临时身份、固定目标、节点/机器版本、创建Key与审计关联；用户API支持创建/历史/单项/取消，创建202只表示等待安装。同request_id并发重试保留原身份，数据库UTC日预算原子准入，单节点等待清理与60秒冷却分开，预算耗尽429；机器修订绑定使暂停/恢复不能复活旧任务。Agent接口最后复核机器、节点、Key和目标授权，失效状态持久转为取消并清空密文，权限恢复不复活；解密后再次复核再返回身份。公开接口只返回安全元数据。Agent managed同步接动态安装/撤销与带request_id回执，8秒单轮预算，正常探测失败不重载普通节点，机器身份拒绝沿用停机边界。运行层终态标记确保字节计数停止后才提交，服务端确认后才清理本地样本；known参数允许Agent查询已完成的本地待确认任务，覆盖服务端已保存但回执丢失的恢复。公共JSON请求/严格解码提取为control共用模块，OpenAPI及双语审计标签同步。Worker组合10/10通过（/tmp/palsproxy-probe-task-batch.log，12937ms），最终任务权限/预算/回执绑定4/4通过（/tmp/palsproxy-probe-tasks-final.log，13140ms）；Go control/managed/core race通过（/tmp/palsproxy-probe-poll-agent.log，core33.135s），最终带请求ID的真实长连接/丢回执恢复通过（/tmp/palsproxy-probe-receipt-final.log，1.861s）。类型检查与构建通过。默认配置关闭，本批未派发外部网络探测、未新增页面；执行器派发/结果回传和节点页展示、其他协议服务端身份继续待办，A5.6未关闭。原计划47/55、九批等权84.1%。

2026-11-07 A5.6动态探测身份生命周期。Runtime/Fleet新增按当前节点修订安装、撤销、采样和确认接口，认证仍复用sing Authenticator；额外身份独立存储，不重载监听器、不改变普通成员计量epoch。并发相同请求保持已消耗/撤销状态，同ID或用户名变更参数拒绝；时间等值比较支持跨序列化重试。撤销取消正在使用的探测连接，普通成员连接持续可用。统计确认要求已撤销/过期、连接已结束且累计计数完全一致，随后移除凭证与样本并保留24小时去重标记，迟到安装被拒；未确认样本最多100、去重记录最多2000，满额显式拒绝，不丢未确认用量。新增真实SOCKS长连接测试覆盖并发安装、旧修订拒绝、重复/变更请求、实时撤销、成员连接/epoch连续、精确确认与迟到重放。整core race途中捕获AnyTLS Stream.dieErr读写竞态，按固定v0.0.11保存原许可证源码，仅给关闭错误状态加RWMutex，补丁来源和SHA-256已记LOCAL-PATCHES。相关两个生命周期连续10轮通过（/tmp/palsproxy-probe-dynamic-repeat.log，2.118s），最终Agent go test -race ./...通过（/tmp/palsproxy-probe-registry-agent-final.log，core32.816s），此前失败日志保留。Worker任务持久化/Agent轮询与派发、结果回传和页面尚待接通；本批提供运行层能力，未宣称已可在面板操作。HTTP等其他协议的服务端专用身份仍待完成。无前端变化，未重跑Web完整回归。原计划47/55、九批等权84.1%保持。

2026-11-06 A5.7依赖并发修复。Shadowsocks 2022 TCP关闭竞态在独立测试复现；VLESS Vision的checkptr亦单独复现（原TestVLESS筛选无用例，已改为TestUUIDTLSMembers/vless/xtls-rprx-vision/tcp）。源码核对sing-shadowsocks v0.2.7 Reader/Writer均无Close，原Close读取lazy writer没有清理作用却产生竞态，最小修改为关闭实际连接。进一步复验暴露Xray PacketConnWrapper缓存读写/关闭竞态，修复缓存所有权、停止信号、读取消与迟到缓冲释放。VLESS入/出站用unsafe.Pointer和unsafe.Add保留分配归属，并验证TLS反射字段类型。为保留现有协议组合，项目内保存原版本两个模块源码和许可证，仅四个源文件与校验过的原模块不同；go.mod本地replace、来源校验值及补丁SHA-256见apps/agent/third_party/LOCAL-PATCHES.md。目标TCP/UDP/Vision race通过（/tmp/palsproxy-protocol-race-patched.log，13.870s），最终Agent全包go test -race ./...通过（/tmp/palsproxy-agent-race-full.log，core32.568s），未关闭race/checkptr或删减用例。无Web业务和页面变更，未重跑Web全回归。此前三项已观察依赖问题关闭，原协议矩阵、受控探测与公网验证仍待完成，47/55、九批等权84.1%保持。

2026-11-06 A5.6节点端探测身份批次。新增probeidentity共享内部契约，SOCKS配置的probe对象与members分开，验证唯一临时身份、独立用户名/密码、固定公共IP:443及不超过15分钟的有效期。节点配置解析与Fleet传递到SOCKS运行层，过期身份不阻止普通成员配置；仅有效探测身份也可运行，不制造普通成员。服务端命令前拒绝域名/其他IP/其他端口和UDP，转发前再次检查有效期并原子占用一次连接；连接期限为8秒与凭证到期中较早值，单方向最大64KiB。memberProxyCounter对探测身份不计在线成员，普通Usage排除探测记录，ProbeUsage按独立Epoch/修订提供探测字节快照，持久汇聚尚待接。SOCKS原实现提前写成功，首轮测试暴露错误成功回执；改用现成sing LazyConn，仅在目标连接成立后确认，失败返回SOCKS错误。目标拒绝用例同时断言未发生外部拨号，不能把原提前成功回执解释为已经连接被禁目标。定向race协议与配置/执行器通过（/tmp/palsproxy-probe-identity-focused.log、/tmp/palsproxy-probe-identity-final.log），Agent常规全包go test ./...通过（/tmp/palsproxy-probe-agent-full.log，core32.319s）；追加活动连接到期关闭及字节上限race通过（/tmp/palsproxy-probe-expiry-final.log，2.023s）。扩大的全core -race未通过：sing-shadowsocks v0.2.7 service.go Close/writeResponse竞态，及Xray v1.260327.0 VLESS outbound.go:288 checkptr；见/tmp/palsproxy-probe-identity-tests.log，需按独立协议路径复现修复，尚未判定与本批改动的因果。HTTP及其他协议的服务端探测身份、Worker派发授权/任务及结果回传、探测流量持久化与页面仍待完成。无前端改动，本批不重跑Web全回归。A5.6/A5.7保持部分完成，47/55、九批等权84.1%。

2026-11-06 A5.6受控探测执行核心。新增Agent probe命令，私有注册表固定节点身份/修订、认证参数、15分钟内有效期与HTTPS 204目标，调用者只能指定已登记节点及attempt UUID。HTTP CONNECT与SOCKS5通过Go标准http.Transport执行真实认证隧道，分别记录监听/握手/出口，失败不输出成功耗时。节点和出口均一次解析、检查全部A/AAAA且固定实际拨号地址，TLS校验保留原名称；公共IP边界从已有fetcher提取publicnet复用，环境代理不参与。8秒总超时、8KiB响应/头部限制、拒绝重定向与非204/编码响应。复用privatedb+bbolt保存请求摘要及安全结果、每节点60秒冷却和每天最多1000次的运营配置上限，先原子预留再发请求；相同attempt恢复原结果，参数冲突拒绝，中断结果保持unknown，不自动重复外部操作。重启与并发恢复、HTTP/SOCKS真实认证出口、错误认证、不受信任TLS、混合私网DNS、重定向/过大响应已测试，race定向probe/fetcher/命令包通过（/tmp/palsproxy-probe-engine-tests-final.log）。本批没有面板改动，暂无新页面截图。此为执行核心，Worker派发/授权与结果持久回传、服务器端专用受限探测身份、探测流量独立统计及其余协议仍待接通；注册表有效期只限制执行器发起，不等于服务器自动撤销凭证。不得宣称公网健康或A5.6完成。整体47/55、九批等权84.1%保持。

2026-11-06 A7.11审计关联批次收口。0115新增task_id与resource_revision，历史记录仅在来源任务ID和资源均准确匹配时补关联，其余保持未知。共用auditPrincipal/write保留服务器生成的原request_id并允许内部资源版本/任务关联；手动与周期来源替换保存任务及提交后版本，来源成功/失败/取消记录保留任务ID；Agent名单调和在同一配置事务记录已封存修订；订阅生成以实际历史插入为条件记录原task_id与配置版本；证书阶段、完成、取消及续期记录对应证书任务。核对当前14处直接审计INSERT均有请求、任务或版本关联字段，HTTP业务Principal从服务端requestId传递，授权与事务边界沿用原实现。审计API与只读详情同步字段和双语，旧响应缺失字段兼容null，权限拒绝时关闭详情并清除缓存选择。来源/Agent/管理审计组合19/19（/tmp/palsproxy-audit-correlation-api.log，28245ms）、证书后台组合15/15（/tmp/palsproxy-audit-background-api.log，18526ms）、生成及证书关联18/18（/tmp/palsproxy-audit-generation-api.log，22931ms）、迁移/原请求重试/管理授权3/3（/tmp/palsproxy-audit-final-api.log，3667ms）通过，各组有重叠，不按累计数量计进度。浏览器初轮使用不完整错误响应，按正式错误契约修正后，中英文详情关联字段及403清理2/2通过（/tmp/palsproxy-audit-correlation-browser-accepted.log，10399ms）；检查与构建通过。已查看admin-audit-detail-zh-CN/en及admin-audit-demo，沿用双P、Neutral与原详情弹窗，手机无横向溢出。A7.11原关联缺口关闭，A7为11/11，原计划47/55、九批等权84.1%。最近全量642/642覆盖此前概览批次，本批集中专项验收未重复全站回归；A5剩余协议/受控探测/公网证书与A8继续保留。

2026-11-06 A7.1后台概览收口。新增machineOperationView在同一授权批次中汇总服务器控制/运行状态，返回问题总数及优先故障的前五台安全元数据，排除已上报当前运行与已确认空闲机器。状态专项逐项对照既有machineInventoryState，覆盖配对/撤销、过期/未来报告、故障、诊断、待应用、停止空闲和90秒边界。修复按秒采样误判刚收到的毫秒报告为未来时间，服务一次捕获毫秒时间并传入查询。页面本人服务器进入既有详情，其他所有者打开既有公开资料Sheet，关闭恢复焦点；管理身份不能读取他人服务器配置。API组合7/7通过（/tmp/palsproxy-machine-operation-api-final.log，5060ms），中英桌面/手机服务器入口与原任务导航4/4通过（/tmp/palsproxy-machine-operation-browser.log，13238ms），新导航零写入。已查看admin-machine-attention-zh-CN/en并对照此前admin-overview-demo，双P、Neutral、桌面双栏问题卡及手机单列延续；实际数据比演示多，最终全站布局组合归A8。轻量只读review提出停止状态计数口径疑问，经核对machines.ts中current/paused均排除归档且paused限定0/1，与SQL条件等价，没有证实差异。来源/任务/服务器概览整批最终检查、构建通过，唯一完整回归642/642通过（/tmp/palsproxy-admin-summary-full.log，378924ms）。A7.1原条款完成，A7为10/11，原计划46/55条已证实，九批等权83.1%。审计关联A7.11、A5剩余及A8最终验收继续推进。

2026-11-06 A7任务异常概览批次。新增operationView共享固定采样时间与状态投影，概览和运行任务筛选统一计算24小时内同步失败、当前生成失败、7天内脚本失败及超过5分钟未完成的未知结果。概览按三类计数、最多展示五项，支持按类型查看全部异常及稳定任务ID跳转；API同步state筛选与OpenAPI，继续沿用site:manage最终授权检查。任务页面使用现有SelectField，切换条件清除旧游标/任务ID，权限拒绝时关闭已有操作确认。新增API专项覆盖时间窗口、生成租约、未知脚本、Key范围撤销及秘密排除，组合9/9通过（/tmp/palsproxy-operation-summary-api.log，16059ms）。中英桌面/手机概览→筛选→刷新→返回→精确任务与原同步跳转4/4通过（/tmp/palsproxy-operation-summary-browser.log，18477ms），新流程零写入。类型检查与构建通过，日志/tmp/palsproxy-operation-summary-check.log和/tmp/palsproxy-operation-summary-build.log。已查看operation-summary-zh-CN/en并对照admin-overview-demo，双P、Neutral、桌面双栏和手机纵向保留；实际统计比演示更多，最终全站布局验收仍归A8。服务器运行问题汇总及审计关联继续待补，A7.1保持部分完成，45/55、九批等权82.1%。本批仅定向验证，最近639项完整回归覆盖此前服务器汇总批次。

2026-11-06 A7概览当前来源问题批次。sourceAttentionExpression统一概览总数/前五项与资源治理分页筛选，覆盖隔离、等待所有者确认、周期刷新受阻、最近同步失败及等待首次同步，每个来源按优先级只计一次，删除资源排除。新增attention/source_id受控筛选并同步OpenAPI，概览可查看全部问题或按稳定ID精确定位资源，继续使用site:manage与管理角色最终事务检查，只返回现有治理元数据。API/受限Key一致性、脱敏、计数/筛选及治理原流程专项7/7通过（/tmp/palsproxy-admin-attention-api.log，12936ms）。同时修复AdminOverview在QueryView外保留失权失败列表的问题，以及SourceGovernance缓存编辑器的403关闭/恢复不重开。浏览器组合原任务跳转与治理4项通过，新项因测试使用错误刷新文案失败，校准实际文案和手机卡片定位后通过；最终版中英概览→精确资源→全部问题→筛选/刷新→权限清理零写入1/1（/tmp/palsproxy-admin-attention-layout.log，14825ms）。检查/构建通过。已查看admin-source-attention-zh-CN/en并对照admin-overview-demo，桌面当前来源问题与近期失败双栏，手机纵向，保留双P与Neutral。生成/脚本故障及服务器运行问题的概览汇总仍需补齐，A7.1保持部分完成，整体45/55、九批等权82.1%。本批定向验证，最近639项全站回归属于此前服务器摘要批次，未重复全站回归。

2026-11-06 A5.1自动列表问题汇总收口。0114新增非秘密node_connection_metadata投影，配置发布同一事务更新TLS要求。服务器列表在原有owner/Key资源过滤和事务守卫下，用同一SELECT聚合当前节点与安全证书元数据，返回计数及有效期，不解密配置、不返回证书指纹/域名或成员列表。前端自动显示缺失、过期、临近过期、旧证书保留和未生效数量，沿用详情共享分类函数；样本过期或越过证书状态边界后回到未知。历史HTTP/SOCKS无法从旧明文元数据判断TLS时暂记待核对，正常Agent配置拉取复用已解密配置并在最终版本/权限事务中批量INSERT DO NOTHING补齐，单独补齐不会改变配置修订。测试先调和夹具既有分享成员，再验证补齐版本稳定，避免把既有成员调和误算为新投影副作用。正式上报、成员/受限Key隔离、脱敏、过期和TLS切换专项通过；集中初测16/17通过，夹具顺序修正后专项1/1通过。最终唯一完整回归639/639通过（/tmp/palsproxy-inventory-summary-full.log，376907ms），类型检查与构建通过；服务器列表/按需详情中英组合2/2（/tmp/palsproxy-inventory-summary-browser.log，23595ms），最终首屏截图采集1/1通过。已查看machine-summary-zh-CN/en并对照machine-inventory-demo-mobile，沿用双P、Neutral和响应式列表卡片。轻量代码review未发现范围内具体缺陷。A5.1按原条款完成，45/55项已证实，九批等权82.1%；管理概览、审计关联、受控探测、完整协议矩阵与A8继续保留。

2026-11-06 A5服务器列表问题入口批次。列表新增控制/配置问题说明与直达处理入口，machineControlAttention与详情复用同一状态规则。节点/证书详情通过现有shadcn Sheet按需加载，复用MachineAttention、现有授权API和证书时效判断，关闭返回原按钮焦点，查询失败隐藏旧问题并允许重试。无TLS的SS/HTTP/SOCKS节点跳过证书判断，修复此前certificateUnknown误报。模型/接入状态专项8/8通过（/tmp/palsproxy-inventory-attention-unit-final.log）；原服务器列表浏览器在组合中通过，新入口初测对已有监控的节点选择查询作了错误零请求假设，校准为新增证书查询打开前为0后，最终中英浏览器1/1通过（/tmp/palsproxy-inventory-attention-browser-final.log，8132ms），验证按需加载、问题深链、503恢复、键盘焦点和零写入。检查/构建通过，已查看machine-inventory-en、machine-attention-en并与machine-inventory-demo-mobile对照，沿用Neutral与共享品牌，移动列表为卡片。初屏节点与证书问题仍需打开详情读取，跨服务器自动分层问题汇总与后台概览继续待做，A5.1保持部分完成。整体44/55、九批等权80.5%保持，无重复全站回归。

2026-11-06 A0.1登录目标回退收口。独立loginReturn模块限定可导航页面及只读元数据探测地址，保留安全查询参数，旧profiles目标规范到subscriptions；探测不附带页面查询，也不能变为链接秘密领取或写操作。登录后按当前身份重新检查资源，明确拒绝/不存在回到我的订阅；临时失败显示共用错误/重新检查与返回入口。探测只缓存布尔结果，按身份隔离且卸载即清理，等待本次读取结束后跳转，旧成功不能覆盖新403。正式邮箱密码登录中英浏览器1/1通过（/tmp/palsproxy-login-return-browser-final.log，10033ms），覆盖有效旧页签、他人私有来源、不存在来源/订阅/服务器、外部目标、成员后台访问、503恢复和成功后403；登录后目标检查全程零写入。已查看login-return-retry-en，使用现有ResourcePage/QueryView、Neutral与正确面包屑，手机无横向溢出。最终类型检查/构建与登录片段/目标/页签专项通过，全站回归未重复。原计划44/55条已证实，九批等权80.5%；外部OAuth及A5/A7/A8仍保留。

2026-11-06 A0.3旧页签收口，code/test/nodes/endpoints正确映射，旧profiles地址归一化；修复页签自动激活的重复历史记录并验证键盘、直接打开、刷新、前进后退零写入。组合3/3及最终扩展中英浏览器1/1通过，检查/构建通过。已对照演示手机截图；不重复全站回归。原计划验收43/55，九批等权78.3%。

2026-11-06完成原计划55条证据复核，42项已证实，九批等权76.1%。本次只核对当前实现、直接断言与既有截图/日志，没有为更新百分比重跑测试。旧60%估计已被替代；未把A8统一门槛重复扣到每个已交付页面，也未把协议主链路覆盖等同完整协议矩阵。见[原计划逐条验收复核](records/2026-11-06-original-acceptance-progress.md)。

2026-11-06 A1/A5 Hysteria v1批次。复用sing-quic v0.6.5、现有QUIC连接生命周期/证书/成员用量，新增Hysteria v1内核与Fleet配置、0113迁移、加密成员配置、URI/Clash来源、订阅投影和网页/API能力发现。复用BandwidthFields统一来源和节点表单，客户端上传对应服务端receive_bps、下载对应send_bps；默认上下行各100Mbps，可修改，下限与库的16384B/s一致。真实Mihomo暴露等待服务端确认的握手死锁，现于目标连接建立后调用库标准ReportHandshakeSuccess，失败返回脱敏HandshakeFailure；共享SOCKS/AnyTLS/QUIC race专项通过（/tmp/palsproxy-hysteria-handshake-race.log，3.515s）。真实Worker→Agent→Mihomo v1双成员TCP/UDP、用量、撤权/重入/暂停1/1通过（/tmp/palsproxy-hysteria-native-final.log，105293ms）。中英节点与手动来源浏览器各1/1通过（/tmp/palsproxy-hysteria-browser.log、source-browser.log）；已查看hysteria-create-zh-CN和hysteria-connection-en，对照此前演示连接页，保持双P、Neutral和响应式卡片，带宽方向在详情可读。订阅/来源/节点服务及迁移集中63/63通过（/tmp/palsproxy-hysteria-focused.log，21147ms）；最终Agent全包通过，最终检查/构建通过。补充Hysteria/TUIC空ALPN使用协议默认值，最终三协议专项3/3。最近全站回归仍为前一批633/633，本批使用定向验证，未重复全站回归。混淆/跳端口、Naive/Mieru、SS2022 ChaCha自建、Reality、其他组合及公网/全站验收继续保留。整体60%仍为待逐项核算的暂估，局部协议完成不关闭A5。

2026-11-06 A1/A5 QUIC 完整接入批次。Hysteria2/TUIC共享契约、0112迁移、控制面加密成员身份、Agent下发、来源URI/Clash导入、成员专属Mihomo输出、脱敏及编辑留空保留已接通，网页/API/能力发现共用同一契约。节点创建与连接页双语复用现有shadcn布局；TUIC新增拥塞控制选项，独立UUID始终按凭证处理。真实Worker→Go Agent→Mihomo两协议2/2通过（/tmp/palsproxy-quic-native-lifecycle.log，107075ms），覆盖不可信证书拒绝、双成员TCP/UDP、用量、撤权/重入与暂停。发现配置替换后QUIC已有会话重连超时，现通过库公开Listener扩展关闭全部已接收会话；已建立客户端跨修订race专项通过。发现上游TUIC池对象回调竞态，升级同系列sing-quic v0.6.5已有修复，许可证已同步。两协议节点双语浏览器、两协议手动来源双语创建/编辑/原链接更新均通过；已查看tuic-create-en、tuic-source-edit-en、tuic-connection-zh-CN、hysteria2-connection-en并与dns-connection-demo-desktop比较，统一双P/Neutral、桌面分栏与手机卡片，修正拥塞控件宽度。本批唯一完整回归633/633通过（/tmp/palsproxy-quic-batch-full.log，367510ms），类型检查/构建与最终Agent全包通过（/tmp/palsproxy-quic-batch-check.log、build.log、/tmp/palsproxy-quic-final-agent.log）。历史升级验证保持旧节点、配置版本和来源绑定。轻量review提出的跨协议身份问题经复核被既有服务层禁止切协议规则阻断，已撤回。Hysteria1、Naive、Mieru、SS2022 ChaCha自建、Reality及其他传输/混淆组合仍属于原范围；公网环境和全站验收继续。整体60%保持未逐项核算的暂估，不能据本批测试数提高或关闭A5。

2026-11-06 A5 QUIC Agent 批次。Hysteria2/TUIC 运行层使用 sing-quic v0.6.0，sing 升至 v0.8.2；SOCKS 继续组合成熟握手/封包接口，保留原 UDP 绑定与完整包长处理。整机配置新增协议参数、TUIC 独立 UUID、字段归属和范围校验，Fleet 复用证书加载、成员用量与修订生命周期，空受众关闭 UDP 监听。Agent 全包通过（/tmp/palsproxy-quic-agent-config-batch.log，core 34.437s）；新增 Fleet 生命周期与配置边界、原 QUIC TCP/UDP 双成员转发/撤权统一 race 专项通过（/tmp/palsproxy-quic-fleet-batch.log，core 5.247s，nodeconfig 1.518s）。覆盖重复修订不重启、撤权后端口释放、重新加入以及非法传输关闭旧监听。同步保存当前 sing/sing-quic 原许可证。Worker 契约/迁移/成员凭证投影、来源导入/订阅输出、网页与原生客户端整链路仍待接入，本批没有页面变更或新截图。整体60%仍为未逐项核算的工程暂估，A5保持未验收。

2026-11-06 A4/A8资产分享确认状态修复。发布/撤下确认固定到已读取的sharing修订和资产版本，读取失败或版本变化后清除旧确认状态，重试读取成功后由用户重新打开。中英桌面/手机503与403重读→确认关闭→重试不重开旧确认→仍未发布，以及原发布、朋友私有复制、丢回执复核、撤下后拒绝新读取流程一次通过（/tmp/palsproxy-sharing-recovery-browser.log，10010ms），类型检查与构建通过。已查看asset-sharing-publish-confirm-en，继续复用原shadcn确认对话框。整体60%暂估，按原A0–A8范围推进，本批采用定向验证。

2026-11-06 A2/A4/A8历史恢复生命周期批次。恢复窗口由历史列表行提升为列表页独立受控Sheet，历史503仍隐藏旧记录，但正在进行或未确认的恢复状态不随行卸载。恢复预览改为显式刷新，断网重连不自动发起新的POST预览替换确认token；明确权限拒绝关闭窗口并清除选择。关闭后优先回到原按钮，原行已隐藏/移除时聚焦历史区域。中英历史、只读预览与恢复组合3/3通过（/tmp/palsproxy-history-lifecycle-batch.log，31901ms）；追加权限失效/重试及过期边界的最终恢复流程1/1通过（/tmp/palsproxy-history-restore-final.log，7685ms）。验证恢复提交后丢回执→重连历史503→同一幂等键重试，预览请求数不增加、只新增一次修订，链接与设置按既定规则保留；403关闭后重新授权不会重开旧预览。最终类型检查通过，构建通过，已查看history-restore-success-en截图，保留原Sheet与成功状态卡片。未重跑完整回归，整体60%暂估，原范围继续。

2026-11-06 A8本地交付命令批次。正式备份/恢复CLI在当前数据库上保持来源/模板可解密、有效订阅可生成，以及已撤销Key/会话/链接拒绝；新增失败路径验证已有目录/目标保留、非应用数据库拒绝、失败新目标清理与校验值匹配后的数据库复核，2/2通过（/tmp/palsproxy-delivery-backup-final.log，4449ms），类型检查通过。使用部署示例执行本地Wrangler dry-run成功，63个静态文件、原始模块3464.80KiB/gzip780.91KiB，DB/ASSETS/变量可识别（/tmp/palsproxy-delivery-worker.log）。真实Wrangler CLI在独立临时目录应用111个迁移，记录数111、foreign_key_check空结果、再次执行无待应用项（/tmp/palsproxy-delivery-migrations.log、migration-check与migration-repeat日志）。补齐恢复新persist目录后显式迁移步骤、正式定时入口全部职责、签发执行器配置；纠正Agent/依赖README仍只写Trojan或证书未接的过期说明。sing v0.6.1及sing-anytls v0.0.11原许可证已保留且SHA256与模块文件相同，完整发布依赖许可核对继续待办。仅本地命令与隔离数据验证，公网绑定/预算/CA/OAuth仍待验收。本批无UI改动，沿用此前截图；整体60%暂估，完整范围继续。

2026-11-06 A1/A4/A7/A8集中浏览器批次5/5通过（/tmp/palsproxy-asset-notice-batch.log，46961ms），类型检查/构建通过。AnyTLS来源复用既有代理来源流程，覆盖中英创建、协议筛选/刷新、改名留空密码保留、字段不回显秘密、正式订阅下载、Mihomo配置加载、显式改密码后原链接输出更新。使用example.invalid合成节点，本批客户端证据为配置加载；实际TCP/UDP转发沿用此前自建原生矩阵。轻量review发现模板应用的资产/订阅读取503会卸载参数草稿，公告403会保留创建入口与已打开编辑器；现均复用queryAccessDenied，临时错误保留草稿、授权失败隐藏编辑器/动作，公告清除旧编辑状态。六类中英读取失败/拒绝/重试场景保持零写入，原有模板双阶段试运行/显式应用/取消和公告发布/撤下流程复验通过。已查看anytls-source-edit-en、asset-notice-denied-notice-en及asset-apply-proposal-en，参照演示模板页的Neutral、分区卡片与移动端间距；真实固定版本应用页按定稿业务增加目标与参数信息。未重跑完整回归。整体60%暂估，原A0–A8范围继续。

2026-11-06 A0/F01/D39与A5/A8服务器恢复批次。浏览器复现节点后台503重读导致编辑窗口卸载、草稿丢失（/tmp/palsproxy-machine-access-before.log）。MachineDetail/NodeDetail复用queryAccessDenied，临时错误保留原表单；明确授权失败隐藏内容并清除操作状态。DNS预期地址编辑器也在权限失败或资源切换后退出，恢复不重开旧窗口。保持节点重读失败时不展示新的编辑/暂停/归档入口，已打开编辑器仍保留草稿。中英服务器/节点/DNS六场景、503保留、403退出、重试及零写入最终通过；已有节点编辑/暂停/归档与身份稳定流程通过（/tmp/palsproxy-machine-recovery-fixed.log，2/2，38239ms）。本批组合先3/5通过，其余为清理期间route已处理错误和新操作入口回归；调整先关闭页面再移除路由，并恢复原入口限制后，仅复验两项。原组合中服务器深链接、DNS保存/取消和来源订阅恢复三项已通过（/tmp/palsproxy-machine-recovery-batch.log），不把分段结果称为单次5/5。类型检查/构建通过，已查看machine-access-node-en与machine-access-dns-en截图。没有重跑完整回归；A8其他用户任务及原范围继续，整体60%暂估。

2026-11-06 A0/D39与A8权限恢复批次。真实浏览器先复现订阅403重读后缓存名称仍可见（/tmp/palsproxy-resource-access-before.log）。共用queryAccessDenied提取既有授权失效判断，来源与订阅页头、复制/已显示链接和来源编辑器使用同一判断，拒绝后关闭来源本地操作状态；临时读取失败保留草稿。中英桌面/手机断网→重连重读、403隐藏、503草稿保留、重试恢复与零写入专项1/1通过（/tmp/palsproxy-resource-access-final.log，8793ms），后台站点/访问/限制缓存拒绝组合此前1/1通过。类型检查/构建通过，已查看resource-access-denied-en截图。测试最初使用焦点触发，但应用明确关闭焦点重读；最终改用浏览器正式离线/在线事件，无生产轮询配置修改。本批未重跑完整回归，A8其余任务及原范围继续，整体60%暂估。

2026-11-06 A5 AnyTLS整批已接通配置下发、0111迁移、成员专属投影、URI/Clash导入输出、编辑保留与脱敏、协议选择及双语节点页面。padding使用协议库并由共享契约/Go策略限制重复键、负数、超大帧与总大小；网页可选项移到连接信息后并默认折叠，保存时清理空行。AnyTLS与升级后的SOCKS明文/TLS真实Worker→Agent→Mihomo三组TCP/UDP、用量、撤权/重入/暂停通过（/tmp/palsproxy-anytls-socks-native.log，115816ms）。来源与padding专项2/2、迁移历史保留1/1、中英桌面/手机页面1/1通过；已查看anytls-create-en、anytls-connection-zh-CN，对照dns-connection-demo-desktop，保留Neutral/双P和节点内连接证书DNS布局。单次完整回归630项中626通过、4项因能力发现tuple漏AnyTLS及旧断言失败（/tmp/palsproxy-protocol-batch-full.log，361039ms）；修复后仅复验四项，4/4通过（/tmp/palsproxy-protocol-batch-recovery.log，5908ms），未重跑全套。Agent全包通过（/tmp/palsproxy-protocol-batch-agent.log），最终check/build通过。当前无运行中的回归，解除冻结。完整来源网页流程、自定义padding更多原生组合及公网环境仍待验收；原其他协议/A8保留。整体60%暂估，下一批核对证书主线与全站用户任务的当前缺口，避免历史记录驱动重复实现。

2026-11-06 A5 AnyTLS运行层已接入固定sing-anytls v0.0.11。共享account_proxy.go复用成员计量、在线IP及连接关闭；AnyTLS使用成熟认证/多路流和UoT库，支持默认或有限长度自定义padding方案，验证证书后监听，不输出库原错误。双成员真实TLS TCP/UDP、分别计量、错误密码拒绝、撤权与保留成员、epoch及空成员失败关闭专项-race通过（/tmp/palsproxy-anytls-core-batch.log，3.462s）。依赖要求sing从v0.5.1升到v0.6.1，SOCKS通过阻塞生命周期桥适配新回调接口，保留端点过滤和关闭等待；Agent全包统一通过（/tmp/palsproxy-anytls-agent-batch.log，core 30.658s），轻量复核未发现具体回归。许可证为GPL-3.0-or-later，继续纳入发布许可检查。AnyTLS配置下发、来源导入/输出、UI、原生Mihomo正式订阅与padding边界仍待接通，能力未对外开放；升级后的SOCKS正式Mihomo链路待下一批合并复验。整体60%暂估，原范围未关闭。

2026-11-06 A5 SOCKS报文边界批次已修复。sing默认16KiB UDP缓冲可能截断大报文，现通过其PacketReadWaiter接口给双向拷贝提供完整报文容量并保留封包headroom；65507字节库拷贝专项通过。该长度验证使用内存报文夹具，真实macOS UDP已验证3–5KB，不能据此声称65507字节公网传输通过。UDP绑定前校验保留字节/完整地址，丢弃未支持的分片、非法目的地址和异源IP；无效包不占用端点，后续异端口不进入计量且回复仍发往原端点。补验不可信根/错误TLS名称、匿名及错误账号拒绝。SOCKS配置/Runtime/Fleet/报文专项-race集中通过（/tmp/palsproxy-socks-packet-boundaries.log，core 3.466s、nodeconfig 2.129s）。轻量只读review未发现已确认回归，指出Fleet单测无UDP回显断言；此前正式Worker→Agent→Mihomo矩阵已覆盖该纵向传输与计量，本轮未重复全量。整体60%暂估，公网/其他客户端与其余原协议、A8收口继续。

2026-11-06 A5 SOCKS纵向批次完成本地验收。共享契约、独立账号保留、0110协议迁移、成员专属订阅投影、Fleet下发/空成员停监听及证书列表已接通；SOCKS TLS服务名约束与连接地址一致，页面自动同步该值。控制面/投影3/3（/tmp/palsproxy-socks-control-tests.log，4882ms）、历史迁移保留节点/版本/绑定1/1（/tmp/palsproxy-socks-upgrade.log，3159ms）、Go配置/Fleet组合通过。真实Worker→Agent→Mihomo明文与TLS两组通过TCP/UDP、成员用量、撤权、重新加入与暂停（/tmp/palsproxy-socks-native.log，115755ms）。最终类型检查与构建通过，中英桌面/手机创建与连接页1/1通过（/tmp/palsproxy-socks-browser.log，9729ms）。已查看socks-create-zh-CN、socks-connection-en并对照dns-connection-demo-mobile，保留Neutral/双P品牌及服务器内的连接、证书、DNS分区，省去SOCKS重复服务名输入。UDP完整报文大小/分片边界、外部环境和A8全站收口继续待办，未将本地链路等同部署完成。整体60%暂估，完整回归留待累计批次统一执行。

2026-11-06 A5 SOCKS运行时批次已实现。复用sing认证、SOCKS封包及双向拷贝，新增固定TCP来源/UDP端点适配，回复固定到已绑定端点；库原有未绑定行为与修复后拒绝串用均有真实回环证据。StartSOCKS/ApplySOCKS接入明文和验证证书的TLS、成员独立上下行计数、去重在线IP（排除loopback）、关闭所有关联及替换失败保持撤权。共用ProxyAccount保留HTTPMember类型别名兼容。明文/TLS两组合真实TCP和3–5KB UDP回显、成员计量、撤权/保留成员、epoch及空账号拒绝，与依赖端点专项、HTTP账号专项集中-race通过（/tmp/palsproxy-socks-runtime-race.log，3.449s）。最初20KB发送被macOS系统报文限制拒绝，未计作通过；完整UDP报文大小/分片、TLS错误证书、Fleet/契约/迁移/投影/页面与正式客户端纵向验收继续待办。sing固定版本改为直接依赖，许可证发布检查仍待收口。未启动全量回归，整体60%暂估。

2026-11-06 A5 SOCKS替代库专项完成。现有sing v0.5.1通过真实双账号同IP UDP回显、认证身份传递、独立关联端口、TCP关闭后UDP停止及错误密码拒绝（/tmp/palsproxy-sing-socks-attribution.log，0.590s）。测试同时确认已建立关联接受同IP另一个未经认证UDP端点的数据，并归属原账号，因此不能直接把原始HandleConnection接入成员计量。后续适配需在转发/计数前核对认证连接来源，并绑定关联UDP端点，统一关闭、撤权、用量及在线统计生命周期。跨IP运行验证因macOS未配置127.0.0.2无法绑定，未计作通过。新增依赖行为测试socks_sing_attribution_test.go保留这些边界，未开放自建SOCKS能力。此次仅执行专项，整批完成后集中回归。整体进度60%暂估，原A0–A8范围保持待完成项。

2026-11-06 自建SOCKS内核归属实验已完成。固定Xray双账号同地址UDP均真实回显成功，但随后成员计数断言缺alice uplink（/tmp/palsproxy-socks-udp-attribution.log，0.806s）。诊断用例保留为显式build tag xray_socks_attribution_probe，普通测试不运行这项已知依赖限制实验。当前Xray UDP路径无法作为成员流量验收依据。已核对现有间接依赖sing v0.5.1 protocol/socks/handshake.go，认证用户放入上下文，UDPAssociate按TCP关联分配独立UDP端口并把上下文交给NewPacketConnection，下一步用真实双账号实验验证此替代适配路径。该版本库错误文本可能含用户名密码，适配层必须丢弃原错误文本；依赖LICENSE为GPL-3.0-or-later，原发布许可证检查继续跟踪。整体60%暂估，自建SOCKS保持未验收。

2026-11-06 HTTP/SOCKS外部来源八组合真实连接矩阵通过。正式Worker来源创建与订阅下载→Mihomo客户端→真实Mihomo上游，覆盖两协议×明文/TLS×认证/匿名，全部TCP及SOCKS UDP通过，TLS未信任证书拒绝后采用合成证书SHA256固定验证（/tmp/palsproxy-proxy-source-matrix-fixed.log，16297ms）。首次TLS测试服务端证书加载未成功，改为向隔离服务端传入测试PEM后通过，生产代码未降低证书验证。类型检查通过（/tmp/palsproxy-proxy-source-matrix-check.log）。自建SOCKS多成员尤其UDP归属仍待实现，其他协议/A8继续，整体60%暂估。

2026-11-06 HTTP/SOCKS无认证来源与共用认证开关已接通。用户名/密码均空表示匿名，单边缺失拒绝，导入默认匿名，输出省略认证字段。明确关闭认证发送空值清除凭证；编辑省略密码保留原值，移除内部default以避免隐式清空。契约/往返/编辑3/3、类型检查及构建通过（/tmp/palsproxy-proxy-auth-final-{tests,check}.log）。HTTP与SOCKS中英页面分别1/1通过，覆盖认证创建/留空保留→关闭认证→原订阅输出无凭证（/tmp/palsproxy-anonymous-http-browser.log，8305ms；/tmp/palsproxy-anonymous-socks-browser.log，8464ms）。匿名原生连接、SOCKS TLS连接和自建多成员继续，整体60%暂估。

2026-11-06 SOCKS认证来源页面和原生传输已接通。复用用户名/TLS控件，支持UDP，协议筛选/能力声明同步；截图发现列表错标Trojan后改为共用协议名称映射。最终中英创建→筛选→留空保留密码→正式下载→Mihomo加载1/1通过（/tmp/palsproxy-socks-final-browser.log，8072ms），英文手机修复截图已查看，检查/构建通过。七种来源原生矩阵包括SOCKS明文TCP/UDP、错误凭证拒绝及恢复通过（/tmp/palsproxy-socks-native-matrix.log，36140ms）。SOCKS TLS实际连接、无认证来源及自建多成员UDP归属仍待完成，整体60%暂估。

2026-11-06 A5 SOCKS认证来源链路开始接入。共享契约支持socks、用户名密码UTF8各255字节限制、TLS和UDP，URI支持socks/socks5、Clash支持socks5输出；预览显式脱敏服务器/用户名/密码，拒绝未知SNI和跳过验证参数。按固定Mihomo v1.19.33官方adapter/outbound/socks5.go核对TLS使用Server名称。导入输出/边界与原有测试8/8通过（/tmp/palsproxy-socks-source-tests.log），最终类型检查通过（/tmp/palsproxy-socks-source-final-check.log）。页面选择/编辑、原生TCP/UDP及能力发现待完成，无认证来源和自建多成员/UDP归属亦保留待办。整体60%暂估。

2026-11-06 SS2022与夹具优化累计验收完成。单次完整回归624/624通过，365252ms（/tmp/palsproxy-ss2022-batch-full.log），本轮零失败/未见EADDRNOTAVAIL。对比上一轮原运行530426ms，本次总耗时约减少31%，且无需失败补跑；这是两轮实测观察，未断言连接问题根因已永久消除。类型检查/构建通过（/tmp/palsproxy-ss2022-batch-{check,build}.log），Agent全包通过（/tmp/palsproxy-ss2022-batch-go.log）。HTTP/SS2022 API自动化流程已同步并随构建打包。会话91038、57840均终态，解除代码冻结。剩余协议/传输、外部环境及A8全站收口保持原范围，整体60%暂估。

2026-11-06 测试夹具初始化优化已落地。circleFixture从逐语句470次D1调用改为按109个迁移文件分别batch，保持文件顺序与触发器语句边界。单次前后观测3527ms→1414ms，成员种子4人、外键违规0（/tmp/palsproxy-fixture-{before,after}.log）。完整schema/默认usage与access策略/外键开启状态与旧顺序执行等价专项1/1通过（/tmp/palsproxy-fixture-schema-equivalence.log），节点历史升级、密钥保留轮换、来源生命周期和授权15/15通过（/tmp/palsproxy-fixture-batch-tests.log），类型检查通过。此结果证明调用数和该次初始化耗时降低；EADDRNOTAVAIL根因及全套失败率改善仍待下次累计回归观测。整体60%暂估，原功能范围继续。

2026-11-06 SS2022 ChaCha外部来源已接通。来源cipher与自建cipher分别声明，来源支持32字节标准Base64单密钥ChaCha并拒绝身份密钥链，自建仍限定已验证AES多成员。URI/Clash往返、编辑校验和脱敏2/2通过（/tmp/palsproxy-chacha-source-tests.log），类型检查通过。六种SS算法的真实Worker来源→正式订阅→Mihomo TCP/UDP、错误密钥拒绝和恢复矩阵1/1通过（/tmp/palsproxy-ss-source-native-matrix.log，31330ms）。本地参考Xboard列出ChaCha，现有sing-shadowsocks协议库拒绝ChaCha扩展身份头，因此自建多成员组合仍保留待解决项。整体60%暂估。

2026-11-06 SS2022算法切换边界收口。编辑任何SS cipher变更时显示所有成员凭证更新及刷新原订阅的明确提示，包括2022切回普通AEAD。正式控制面验证128→256→普通AEAD→128切换，保留/清除/重新生成server_key及成员密钥正确，通过（/tmp/palsproxy-ss2022-boundary-api.log，4393ms）。双语浏览器确认提示可见、保存前配置不变，1/1通过（/tmp/palsproxy-ss2022-boundary-browser.log，11807ms），英文手机截图已查看。类型检查/构建通过；只读AES范围review未发现确认问题，覆盖共享校验、密钥保留、受众同步、逐成员投影及Fleet空成员索引。原剩余协议与全站验收继续，整体60%暂估。

2026-11-06 SS2022 AES正式纵向链路通过。两种AES从Worker创建、私有配置到Go Agent、正式订阅到Mihomo，TCP/UDP双成员转发、面板各自用量、撤权/重入刷新及暂停2/2通过（/tmp/palsproxy-ss2022-native.log，108578ms）。URI/Clash单密钥及密钥链往返、非法格式/编辑校验、预览脱敏与旧导入输出8/8通过（/tmp/palsproxy-ss2022-source-tests.log）。来源与自建表单复用共享cipher选项及双语密钥/轮换说明，AES128中英创建→连接页刷新1/1通过（/tmp/palsproxy-ss2022-browser.log，12455ms），英文手机连接截图已查看，保持节点内DNS与Neutral布局。类型检查/构建通过。ChaCha2022、插件/混淆、其他协议及累计验收仍继续，整体60%暂估。

2026-11-06 A5 SS2022共享密钥契约和控制面已接通。新增共享cipher/标准base64长度校验，私有配置server_key、成员密钥约束及托管订阅server:member组合投影，预览使用合成密钥。成员生成改为按完整settings选择算法，创建生成独立随机服务器/成员密钥，原cipher编辑保留，cipher变化轮换所有成员及服务器密钥。正式服务专项通过（/tmp/palsproxy-ss2022-control-api.log，4323ms），现有节点配置5/5及类型检查通过（/tmp/palsproxy-ss2022-issuance-tests.log、check.log）。来源往返/编辑完整校验、页面算法选项和正式Agent/Mihomo联调继续，整体60%暂估。

2026-11-06 A5 SS2022私有配置/Fleet已接通。server_key置于Node私有字段，公开Settings仅含cipher；节点解析和内核复用ss2022keys标准base64/长度校验，普通协议拒绝夹带服务器密钥，成员密钥不得等于服务器密钥。Fleet按cipher分派，零成员SS2022移出监听清单。core/nodeconfig/managed集中通过（/tmp/palsproxy-ss2022-config-batch.log，30.335s/0.611s/3.433s）；Fleet实际配置、成员用量身份、无证书投影、零成员停用/恢复和无效密钥阻断专项通过（/tmp/palsproxy-ss2022-fleet.log，0.637s）。控制面密钥生成/加密保留、来源导入输出、UI和正式客户端纵向验证继续，ChaCha组合仍待解决，整体60%暂估。

2026-11-06 A5 SS2022运行层及UDP验证推进。新增ApplyShadowsocks2022复用Runtime替换和计数epoch。原SS TCP/UDP矩阵加入2022-blake3-aes-128-gcm/256-gcm，双成员真实转发、错误密钥拒绝和独立计数通过（/tmp/palsproxy-ss2022-transports.log，21.839s）。运行层替换专项覆盖成员集合/epoch更新、旧版本拒绝、空成员失败后释放监听及拒绝旧Usage，通过（/tmp/palsproxy-ss2022-runtime.log，0.586s）。这批未运行完整回归。下一步私有配置与Fleet接入，服务器密钥必须存于加密私有配置而非公开settings；控制面、来源/输出、页面、正式Mihomo和ChaCha组合继续，整体60%暂估。

2026-11-06 A5 SS2022 AES内核适配已开始。复用Xray及共享成员验证，新增严格base64/密钥字节长度校验、独立服务器/成员密钥及非空受众。两种AES真实双成员TCP、错误密钥拒绝与独立计数已加入原SS测试，连同Trojan/HTTP共享校验定向通过（/tmp/palsproxy-ss2022-core-fixed.log，6.930s）。首次运行卡在错误密钥读取，已通过堆栈确认Xray内存连接截止时间不足，测试增加context超时关闭后通过。原全包运行被诊断信号终止，不能计为全包通过。UDP、Runtime/Fleet/控制面、来源导入输出和UI继续；锁定Xray多成员SS2022只支持AES，ChaCha组合保留原范围待解决。整体60%暂估。

2026-11-06 HTTP累计回归已收口。原运行560/620通过、60失败，530426ms（/tmp/palsproxy-http-batch-full.log），其中57项明确EADDRNOTAVAIL，3项为结果/状态码断言。按原失败名串行补跑60/60通过，358558ms（/tmp/palsproxy-http-batch-recovery.log），未改业务代码。证据为原运行加专项补跑，不能记作单次620/620。类型检查/构建通过（/tmp/palsproxy-http-batch-{check,build}.log），Agent全包通过（/tmp/palsproxy-http-batch-go.log）。只读复核限定检查HTTP凭证、成员统计、TLS版本过滤和空成员Fleet索引，未确认新缺陷。会话32957、23807、57667均已终态，解除代码冻结。HTTP兼容矩阵已更新到当前已验证链路；原A5其他协议、外部环境验证及A8逐页收口继续，整体60%暂估。

2026-11-06 HTTP批次进入累计回归。健康分层已按当前配置版本识别TLS适用性，明文HTTP/SS证书层not_applicable且不沿用证书过期时间，TLS原报告规则保持。领域/权限4/4及正式HTTP健康API1/1通过（/tmp/palsproxy-health-tls-tests.log、/tmp/palsproxy-http-health-api.log）。本批唯一集中check/build/test会话32957，日志/tmp/palsproxy-http-batch-{check,build,full}.log；Agent全包会话23807，日志/tmp/palsproxy-http-batch-go.log，均已启动且尚未确认终态。冻结业务代码修改，下一步读取原句柄与失败清单，不能重启全量或报告全绿。整体60%暂估。

2026-11-06 A5 HTTP完整Worker→Go Agent→Mihomo联调取得证据。明文组通过（/tmp/palsproxy-http-native.log，105077ms），TLS组最终通过（/tmp/palsproxy-http-tls-pinned-test.log，100369ms），覆盖正式订阅TCP转发、双成员面板用量、撤权/重新加入刷新凭证及暂停。HTTP不支持UDP，测试按协议能力跳过UDP。TLS首次因Mihomo HTTP适配私有根不受信任失败，启动CA及SSL_CERT_FILE均未解决；最终仅测试夹具对合成证书设置客户端支持的SHA256指纹固定，保留未信任证书拒绝验证。未启用skip-cert-verify，生产订阅输出不含测试指纹。尝试的ALPN修改已撤回。完整历史升级专项通过（/tmp/palsproxy-http-upgrade.log，5229ms），保留四种已有协议节点、配置历史和来源绑定，外键检查通过。最终类型检查通过（/tmp/palsproxy-http-native-final-check.log）。健康分层及累计回归仍待收口，整体60%暂估。

2026-11-06 HTTP自建页面及证书列表接通。创建支持TLS开关，明文隐藏证书字段/操作并使用连接与DNS标签，TLS复用域名证书区域。证书服务读取当前授权节点配置并按相同revision筛选TLS节点，排除明文HTTP，保留分页。类型检查和构建通过。TLS与明文双语创建→正式节点/证书API→连接页刷新两组分别1/1通过（/tmp/palsproxy-http-node-ui-browser.log，11411ms；/tmp/palsproxy-http-plain-ui-browser.log，11180ms），两种英文手机连接页截图已查看，沿用Neutral/双P与节点内DNS证书布局。完整Worker→Agent→Mihomo、升级历史及健康分层仍待验。整体60%暂估。

2026-11-06 A5 HTTP控制面契约、0109协议约束迁移、独立随机用户名生成、私有成员校验及托管订阅投影已接入。明文/TLS字段分开校验，明文证书任务拒绝，公共详情仅返回设置。正式服务专项验证创建两个独立加密账号、修改保留Alice完整身份/移除Bob、Agent读取一致及外键检查通过（/tmp/palsproxy-managed-http-api.log，4152ms），类型检查通过（/tmp/palsproxy-managed-http-final-check.log）。带历史数据升级、TLS证书监控口径、自建创建UI及正式Worker→Agent→Mihomo链路仍待完成。整体60%暂估。

2026-11-06 A5控制面身份保留逻辑已合并。node-configs的创建/编辑和agent-configs的分享受众同步共用memberIdentity，保留完整成员对象，避免新增HTTP用户名后被仅密码映射丢弃。复用现有协议凭证生成器，撤权移除后重新加入生成新身份。类型检查通过（/tmp/palsproxy-member-identities-check.log），节点配置/受众集中专项通过（/tmp/palsproxy-member-identities-tests.log）。HTTP控制面schema/迁移及实际用户名下发仍待实现。整体60%暂估。

2026-11-06 HTTP来源双语创建/编辑保留密码/正式下载/Mihomo加载组合1/1通过（/tmp/palsproxy-http-client-ui-browser.log，10627ms）。新增TLS开关关闭时移除SNI、恢复时设置服务名验证；来源字段复用source-form-fields间距，已查看英文手机截图。类型检查和构建通过。同步能力发现、节点选择规则及页面协议过滤的HTTP枚举，能力契约类型检查通过；新增能力声明后的正式API复验留到下一批。自建控制面仍待接入，整体60%暂估。

2026-11-06 HTTP来源页面已接账号、TLS开关及协议筛选。中英浏览器创建→详情筛选→留空保留密码编辑→正式订阅下载验证通过（/tmp/palsproxy-http-source-browser-final.log，10093ms）。流程发现HTTP安全详情响应遗漏，已补manualNodeSettingsSchema，密码不进入编辑响应。已查看http-source-edit-en手机截图，复用Neutral与可滚动组件表单。类型检查及构建已有通过记录，最后契约修补通过浏览器构建。原生客户端HTTP来源加载、自建控制面及更多异常组合待完成，整体60%暂估。

2026-11-06 A5 HTTP来源基础链路已接入共享契约、URI/http(s)及Clash导入、Mihomo输出和双凭证脱敏。要求显式认证账号，HTTP为TCP且udp=false，TLS关闭拒绝SNI，拒绝跳过证书验证参数。编辑契约支持保留密码，安全节点摘要和脚本候选协议包含http。类型检查通过（/tmp/palsproxy-http-source-check-fixed.log），HTTP往返/脱敏/非法字段及原有导入输出8/8通过（/tmp/palsproxy-http-source-tests.log）。网页HTTP账号/TLS专属字段、正式API持久化及原生客户端组合仍待验，控制面自建协议迁移亦待接入。整体60%暂估。

2026-11-06 A5 HTTP明文/TLS Fleet生命周期已获得真实回环验证。http_fleet_test.go覆盖双成员HTTP转发/各自流量归属、TLS不可信根及错误服务名拒绝、移除成员407/保留成员200、零成员停止监听、重新加入保留成员恢复、Fleet重启后撤权仍有效。两组合专项通过（/tmp/palsproxy-http-fleet-lifecycle-fixed.log，0.637s）。首次测试证书临时目录权限不符，改为0700后通过。现有CONNECT专项另覆盖隧道传输，完整Worker→Agent→Mihomo HTTP纵向链路仍需控制面契约/迁移、来源输出及UI接入。整体60%暂估。

2026-11-06 A5 HTTP私有配置及Fleet已接入。配置要求显式tls_enabled，账号含独立username，拒绝跨协议TLS/WS/flow/cipher字段及无效账号。Fleet分别分派明文和TLS HTTP，复用证书材料加载，零成员HTTP节点移出实际监听列表，配置身份hash仍使用原快照。nodeconfig/core/managed集中通过（/tmp/palsproxy-http-fleet-fixed.log），新增HTTP账号与TLS字段边界专项通过（/tmp/palsproxy-http-config-test.log）。批量编辑曾产生正则字符串语法错误，已修正并经编译验证。HTTP自身Fleet暂停恢复/重启与TLS真实连接仍待验证，控制面迁移/来源输出/UI仍待实现，整体60%暂估。

2026-11-06 A5 HTTP运行层已接通ApplyHTTP与独立用户名到成员ID的计数映射。共享Runtime在成功配置周期中替换映射，其他协议使用原成员索引。真实回环验证Alice/Bob分别归属用量、移除Alice后旧凭证拒绝/Bob保持可连接、计数epoch更新/旧成员退出统计、空账号替换失败后旧监听关闭且Usage不可读。core包集中通过（/tmp/palsproxy-http-runtime-batch.log，17.138s）。Fleet/nodeconfig/控制面契约迁移及UI尚待接入，HTTP自身TLS与重入重启矩阵仍需验证。整体60%暂估。

2026-11-06 A5 HTTP内核适配已落地。core/http.go提供独立成员ID/username/password、非空认证账户、重复身份/密码/用户名校验，TCP及可选TLS分支复用现有证书校验与公共启动配置。拒绝空账号匿名监听、WS字段及明文模式夹带TLS材料。原HTTP回环测试现走StartHTTP真实入口，双账号连接/独立计数/错误凭证和空账号拒绝通过（/tmp/palsproxy-http-adapter.log，0.582s）。共享内核包集中通过（/tmp/palsproxy-http-core-batch.log，17.118s）。HTTP自身TLS组合、Runtime统计映射/Fleet、契约迁移、来源输出及页面仍待接通，能力保持未开放。整体60%暂估。

2026-11-06 A5 HTTP接入已验证固定内核的双账号CONNECT、独立用量归属和错误凭证拒绝（/tmp/palsproxy-http-account-probe.log，0.824s）。确认统计以认证用户名索引，后续需独立用户名到成员ID映射；空账号列表关闭认证，零成员必须停止监听。完整协议链路继续实现。此前来源与管理缓存修复集中2/2复验通过（/tmp/palsproxy-cache-access-combined.log，21151ms），含Mihomo原链接重载及完整403错误契约。整体60%暂估。

2026-11-06 A7/A8缓存授权处理已集中修正。共用QueryView在authentication_required/forbidden/not_found时隐藏已有缓存子树，站点/访问/用量旧编辑器退出展示，服务器详情读取失败时隐藏旧名称。三类管理页返回重读→拒绝→表单隐藏→重新授权重试恢复专项1/1通过（/tmp/palsproxy-query-access-browser-verified.log，10108ms），检查/构建通过。初次测试模拟焦点事件未触发重读，后改正常路由返回；模拟错误缺next_action及request_id导致通用错误路径，现已按契约补齐。前一来源测试的模拟403也补齐该契约，其新版本尚待下一批组合复验。整体60%暂估，原A0–A8剩余范围继续。

2026-11-06 A2朋友来源到原生客户端组合验收通过。浏览器从Bob共享来源创建Alice订阅，正式链接下载后由现有Mihomo实例加载，加入第三个来源并保存后沿用链接重新加载成功，桌面/手机1/1通过（/tmp/palsproxy-friend-client-browser.log，10098ms）。临时客户端及配置在测试结束清理。此项验证客户端配置加载，节点为example.invalid合成数据，实际代理转发沿用A5单独验收。已查看friend-unavailable-mobile并对照subscription-pair-detail-demo-mobile，保留纵向分区及链接主操作，授权错误位置隐藏旧来源摘要。补正上一条类型检查记录，旧检查存在测试dispatch参数缺失，现已补齐GET/headers，最终check通过（/tmp/palsproxy-friend-client-final-check.log）。整体60%暂估，A0–A8剩余范围继续。

2026-11-06 A2/A8朋友来源组合流程已补验。既有桌面/手机浏览器改用Bob共享来源、Alice创建订阅，验证批选创建、加入已有订阅保存前后、默认链接沿用及实际下载三节点配置。追加403授权重读验证发现SourceSummary保留旧名称/节点摘要，现已在错误时隐藏缓存内容，继续提供错误和重试入口。集中专项1/1通过（/tmp/palsproxy-source-summary-browser-fixed.log，9665ms），类型检查及构建通过。首次测试误将稳定名称前缀当作业务节点名，已修正预期。下载验证使用YAML解析，真实客户端导入仍需组合验收。整体60%暂估，原A0–A8范围继续推进。

2026-11-06 A7/A8后台表单批次完成。站点、访问、用量、公告及治理编辑器已关联字段错误与控件，复用现有RHF和shadcn校验。统一managed-form间距，公告正文最小高度160px，其他多行输入112px，修复手机聚焦被顶部导航遮挡及隐藏跳转链接在滚动截图中露出。中文桌面和英文手机的四类表单错误定位、零写入、公告草稿保留/丢弃，以及治理必填拦截和隔离/解除交接集中3/3通过（/tmp/palsproxy-admin-forms-complete-browser.log，28029ms）。此前公告发布/撤下2/2通过（/tmp/palsproxy-admin-forms-browser.log）。类型检查和最终构建通过。已查看admin-form-site-zh-CN、admin-form-notices-en、admin-form-access-en截图，并对照admin-site-demo和notices-demo，保留分栏预览、Neutral与双P品牌。治理新增断言初次误将未治理来源的缺省字段当成对象，修正后通过。完整回归留到下一阶段集中执行。整体60%暂估，A5协议/外部联调及A8其余任务仍待完成。

2026-11-06 A6独立skill演练：初次演练因下载包未包含引用示例、缺少脚本输入/RecipePlan说明而失败；已补打包示例/文档、独立脚本与组合绑定指南，并从共享契约发布RecipeContext/RecipePlan/两类模板schema。第二次agent仅凭更新包与实时API完成上传→真实预览→创建订阅→追加版本/预览不自动应用→显式升级原链接保持→下载确认新版输出。演练在隔离实际Worker上完成，来源为私有合成SS，不证明真实代理连通；前序agent得到指南修复和selector澄清，非完全无指导首跑。下载产物真实API专项1/1通过（/tmp/palsproxy-skill-artifact-test.log），证据 [脱敏演练报告](records/2026-11-06-skill-acceptance.json)。集中类型检查与构建通过（/tmp/palsproxy-skill-final-{check,build}.log）；隔离实例已停止且临时凭证已删除。未重跑完整回归，整体60%暂估保持，A0–A8原范围不变。

2026-11-06 A8交互回归终态603/615通过（572063ms，/tmp/palsproxy-a8-interaction-full.log）；12项限定串行复查12/12通过（65377ms，/tmp/palsproxy-a8-interaction-recovery.log），包含来源响应契约解析失败；其余11项首轮直接报EADDRNOTAVAIL。属于分段验证，不宣称单次全绿。A6独立agent验收实例已启动，实时capabilities/OpenAPI可读，但业务流程尚未完成，不计作验收通过。

2026-11-06 A8跨页交互批次：共用URL搜索组件已接四类资源及成员管理/目录，集中双语浏览器3/3通过，保留显式提交搜索。与本批弹窗焦点修复一起进入一次累计回归（/tmp/palsproxy-a8-interaction-full.log），结果未出前不关闭批次；整体60%暂估保持。见[逐页审计](records/2026-11-02-page-by-page-design-audit.md)。

2026-11-06 A8管理员流程已修复快速搜索丢字、刷新后详情焦点失效；双语键盘/历史流程1/1及既有成员操作/目录3/3通过，检查/构建与截图对照完成。继续同批其他任务类型，不重复全量；整体仍60%暂估。见[逐页审计](records/2026-11-02-page-by-page-design-audit.md)。

2026-11-06 A8：共享来源的中英桌面/手机键盘、前进/后退、刷新、减少动画与慢网恢复组合验收通过；受控弹窗复用焦点返回修复，原来源/成员焦点流程通过。未重复全量，其他任务类型矩阵继续；整体60%暂估不变。证据见[逐页审计](records/2026-11-02-page-by-page-design-audit.md)。

2026-11-06 D26/A4：订阅重检请求、后台终态活动与精确生成结果入口已成批接通，包含当前权限脱敏、双语页面、0108迁移和API/skill说明。最终检查/构建、两条迁移专项及包含真实成功/失败的双语浏览器已通过；唯一累计回归604/615通过（554190ms），11项EADDRNOTAVAIL失败串行复查11/11通过（58276ms）；新增链路与迁移均在全量中通过。随后统一个人活动/管理审计的结果分类，仅做受影响专项；整体仍60%暂估。见 [批次记录](records/2026-11-06-generation-activity.md)。

2026-11-06 A5 WebSocket传输批次开始：复用官方Xray WebSocket模块，TLSNode共享TCP/WS传输映射、路径/Host校验；明确拒绝Vision+WS及未建模传输参数。真实双成员测试覆盖VMess/VLESS标准模式WS与已有TCP组合、错误UUID拒绝；发现并修复Xray服务端应匹配解码路径而非带查询串原字符串的问题，专项通过（/tmp/palsproxy-ws-core-fixed.log，0.686s）。Agent配置解析与Fleet已接network/ws_path/ws_host；新增transportconfig模块供配置入口和内核共用，拒绝null字段、TCP混入WS字段、SS使用TLS传输字段和Vision+WS。nodeconfig/core/managed定向通过（/tmp/palsproxy-ws-agent-wiring.log，0.580s/17.648s/2.862s）。Worker/来源/编辑共享传输契约及托管投影、Mihomo输出已接WS，保留path/Host并对预览脱敏；拒绝TCP混入WS字段、Vision+WS等无效组合。类型检查通过，三种TLS协议契约/输出与原TCP专项6/6通过（/tmp/palsproxy-ws-contract-tests.log）。URI/Clash导入现已接三种TLS协议WS，复用传输映射，拒绝额外头/早期数据和TCP混入WS参数；往返保真及原TCP专项6/6通过（/tmp/palsproxy-ws-import-tests.log），检查通过，既有导入/输出/托管投影兼容专项通过（/tmp/palsproxy-ws-import-compat.log）。手动/托管表单复用NodeTransportFields组件及双语tooltip（挂载与浏览器结果见下文）。三种WS正式客户端联调首次因测试矩阵未识别-ws变体而错误构造SS请求，创建返回400；修正矩阵及新增测试类型访问后检查通过，限定联调3/3通过（/tmp/palsproxy-ws-native-agent-retry.log，114134ms）：Trojan/VMess/VLESS WS正式订阅TCP/UDP、两成员用量进入面板、撤权/重入刷新/暂停。共享表单现已挂载手动来源和自建节点，连接详情显示传输/path/Host；无效Vision+WS选项禁用。检查/构建通过，双语浏览器已分段通过：自建创建/连接1/1（/tmp/palsproxy-ws-browser-fixed.log，10869ms），来源创建/筛选/编辑/订阅输出1/1（/tmp/palsproxy-ws-source-browser-abort.log，10417ms）。修正HelpTip嵌入Label污染控件辅助名称；夹具对浏览器明确ERR_ABORTED的请求不再回填/抛出，其余错误仍失败，关闭前等待在途路由。已查看中文桌面创建/编辑与英文手机连接截图，保留双P/Neutral、节点内DNS证书归属及长表单滚动；skill/兼容矩阵已同步；复现并修复契约接受非法百分号转义路径及Host反斜杠而Agent拒绝的差异，边界专项3/3通过（/tmp/palsproxy-ws-admission-boundary.log）。限定只读复核无其他确认缺陷。累计检查与构建已通过；完整回归已终态592/612通过（533682ms，/tmp/palsproxy-ws-batch-full.log）。20项失败中19项直接报本机EADDRNOTAVAIL，另1项来源节点操作返回500而期望400，不能未经复查全部归为环境问题。20项限定串行复查已全部通过（113153ms，/tmp/palsproxy-ws-batch-recovery.log），包括来源节点500/400断言；这是分段验证结果，不是单次612/612全绿，不重复全量；Agent全包已通过（/tmp/palsproxy-ws-batch-agent.log）。本机稍后的只读连接快照未显示端口耗尽，故根因仍未证实。三种WS协议已通过正式Mihomo TCP/UDP联调；这不代表Reality或其他协议/传输已完成，原范围不变。整体60%暂估保持，不重复完整回归。

2026-11-06 A5 VLESS批次已开始：官方Xray TCP/TLS内核适配支持空flow与xtls-rprx-vision，VMess/VLESS共用规范UUID成员校验，TLS和Runtime复用原有生命周期。共享真实TLS测试覆盖两成员转发及未知UUID拒绝，两种VLESS flow、原VMess与Trojan专项通过（/tmp/palsproxy-vless-core.log，0.685s）。Agent配置解析、TLS观测与Fleet分派现已接VLESS；拒绝非规范UUID、未知flow及其他协议混入flow，复用签发证书绑定/重放/真实TLS呈现测试。nodeconfig/core/managed集中定向通过（/tmp/palsproxy-vless-agent-wiring.log，0.583s/17.593s/2.849s）。来源契约、UUID留空编辑/公开脱敏、URI/Clash导入与Mihomo输出已接TCP/TLS两种flow，往返、拒绝不支持参数及原VMess专项3/3通过（/tmp/palsproxy-vless-import-render.log，217ms），类型检查通过（/tmp/palsproxy-vless-source-check.log）。Worker托管契约、0107数据库协议迁移、独立UUID生成、Agent分享同步、成员专属订阅投影和证书总览已接VLESS；配置服务及共享凭证专项4/4通过（/tmp/palsproxy-vless-worker-credentials.log，20800ms），类型检查通过。真实Mihomo两种flow专项2/2通过（110056ms，/tmp/palsproxy-vless-native-agent.log），覆盖正式订阅TCP/UDP、撤权、重入刷新及暂停。带历史数据0107升级1/1通过（/tmp/palsproxy-vless-upgrade.log，6000ms），保留Trojan/SS/VMess节点、配置历史及来源绑定。页面已加入VLESS/Flow选项、UUID字段和协议标识；capabilities/skill已同步，检查/构建通过。双语浏览器创建→连接详情、来源创建→留空保留UUID→正式订阅输出2/2通过（/tmp/palsproxy-vless-browser.log，30322ms），已查看中文桌面创建、英文手机连接/编辑截图并对照演示连接页：保留双P/Neutral、节点内域名证书归属，手机卡片纵向排列；长编辑表单使用可滚动弹窗。本批累计回归已终态575/609通过（523412ms，/tmp/palsproxy-vless-batch-full.log），34项串行补跑34/34通过（196181ms，/tmp/palsproxy-vless-batch-recovery.log），是575/609原运行加34/34补跑的分段证据，不是单次609/609；完整回归冻结已解除；Agent全包通过（/tmp/palsproxy-vless-batch-agent.log），限定只读复核未确认凭证/协议降级问题。另查明来源详情协议筛选仅有SS/Trojan，缺VMess/VLESS选项（source-library/nodes.tsx），已改为直接读取safeNodeSchema协议选项；筛选/刷新/空结果双语浏览器专项1/1通过（/tmp/palsproxy-vless-filter-browser-retry.log，9762ms；首次同步断言未等待React更新，已修正等待），检查/构建通过，不重复全量。补充覆盖审计：managed-protocol-agent.ts当前仅断言TCP/UDP、撤权/重入及暂停，没有断言各成员用量进入面板；虽共用Xray按member ID计数与持久用量通路，仍不能作为VMess/VLESS逐人用量验收证据。现已在原生协议矩阵加入不同大小的双成员流量，并通过面板正式usage API验证上报归属；VMess与两种VLESS flow新增用量专项首次在行数断言失败：夹具朋友圈有4名授权成员，使用者Alice/Bob已达到独立流量门槛，其他2名合法返回零流量，错误预期只有2行。已修正为两名使用者达到各自门槛、其余成员为零；限定补跑3/3通过（/tmp/palsproxy-uuid-native-usage-retry.log，114760ms），验证VMess/VLESS标准/Vision正式Agent流量进入面板usage API、两名使用者各自达到流量门槛、其余授权成员保持零流量，同时保留TCP/UDP、撤权/重入/暂停验证。无业务修补，不将夹具断言修正视为产品功能新增。尚不宣称全量验收完成。Reality/其他传输仍未完成。整体60%暂估保持，本批未重复完整回归。

2026-11-06 A5下一协议批次：VMess TCP/TLS内核适配已接官方Xray，复用Trojan证书验证和TLS配置；独立UUID双成员真实TLS转发、未知UUID拒绝及原Trojan专项通过（/tmp/palsproxy-vmess-core.log，0.940s）。Agent私有配置已接受VMess规范UUID凭证，拒绝密码型凭证/错误TLS字段，Runtime/Fleet与在线证书观测已接协议分派；nodeconfig/core/managed集中定向通过（/tmp/palsproxy-vmess-agent-wiring.log）。来源层已接VMess TCP/TLS契约、URI/Clash导入、Mihomo UUID输出、预览脱敏、选择器及已有节点协议显示；导入/输出/不安全组合拒绝专项1/1通过（/tmp/palsproxy-vmess-import-render.log），类型检查通过。Worker自建契约/数据库升级/配置下发及成员专属输出已接VMess；面板与Agent分享同步复用协议凭证生成，保留成员UUID不变、撤权移除、重入生成新UUID专项1/1通过（/tmp/palsproxy-vmess-worker-credentials-retry.log，5302ms），类型检查通过。正式Worker→Go Agent→Mihomo的VMess TCP/UDP、TLS信任、双成员撤权/重入刷新/暂停1/1通过（105819ms，/tmp/palsproxy-vmess-native-agent.log）；复用托管协议测试，未重复SS全矩阵。限定范围只读复核无其他确认问题。已开放VMess TCP/TLS自建及手动来源表单，协议筛选与capabilities同步；升级保留已有Trojan/SS历史和来源绑定，相关3/3通过（/tmp/palsproxy-vmess-upgrade.log）。自建双语浏览器1/1通过（/tmp/palsproxy-vmess-browser-final.log，11014ms），已查看桌面/手机连接页截图，沿用双P/Neutral与节点内DNS证书布局。来源双语创建→留空编辑UUID→正式订阅输出通过，最终凭证文案/库组件复选框布局已查看截图；一次本机UND_ERR_SOCKET后专项补跑1/1通过（/tmp/palsproxy-vmess-source-browser-layout-retry.log，7483ms）。累计check/build通过；SS/VMess集中全量已终态586/606通过（521206ms，/tmp/palsproxy-protocol-batch-full.log）；19项本机EADDRNOTAVAIL、1项500/400返回码差异，仅串行补跑20/20通过（113148ms，/tmp/palsproxy-protocol-batch-recovery.log），未修改业务代码。这是586/606原运行加20/20补跑的分段证据，不是单次606/606。Agent本批go test ./...全包通过（/tmp/palsproxy-protocol-batch-agent.log）。本批回归收尾，解除代码冻结，不重复全量。其他传输/TLS组合不计完成。仍属原协议范围，整体60%暂估保持，回归终态及补跑按本段证据记录。

2026-11-06 A5 SS 批次进行中：已接 Agent 分派、共享契约、数据库协议升级、配置发布、成员专属订阅输出及双语协议/加密选择器，连接页隐藏不适用的证书操作。类型检查通过；输出与既有发布专项4/4，发现并修复带历史引用的D1迁移提交失败，迁移专项补跑1/1（/tmp/palsproxy-ss-migration-recovery.log）。三种AEAD真实TCP/UDP双成员、错误凭证及计数通过（/tmp/palsproxy-ss-tcp-udp.log），Fleet重放/成员集合撤销/暂停恢复/重启专项通过；列表、摘要与详情协议标识已统一，SS连接标签不再误称证书。双语创建/连接/刷新浏览器流程通过（/tmp/palsproxy-ss-final-browser.log，11083ms），已查看桌面与手机截图并对比演示连接页；修正SS隐藏证书后的半栏空白、协议选择器宽度及服务器证书总览误列SS。检查/构建通过，skill已同步公共创建不传member_ids。真实Xray连接撤权验证通过：存量连接断开、旧密码拒绝、保留成员可用、暂停/恢复/重启保持撤权。正式Worker→Go Agent→Mihomo联调发现并修复在线上报强制所有节点持有证书的问题；重跑已终态通过1/1（98950ms，/tmp/palsproxy-ss-native-agent-fixed.log），覆盖AES-256-GCM双成员TCP、分享撤销、重入凭证刷新及暂停。随后三cipher正式Mihomo TCP/UDP矩阵3/3通过（113960ms，/tmp/palsproxy-ss-native-matrix.log），覆盖每组合的撤权/重入刷新/暂停；来源列表协议映射遗漏已修复，来源详情与列表共享契约专项1/1通过。限定范围只读复核无其他确认问题；Agent累计全包验证已通过（go test ./...，/tmp/palsproxy-ss-agent-batch.log），含原Trojan、证书、托管运行与用量队列。整体仍为60%暂估，未运行完整回归。

2026-11-06 A6累计回归已收尾：原运行594/602通过，8项本机连接初始化失败经单并发专项补跑8/8通过（49434ms）；检查/构建通过。这是原回归加补跑的分段证据，不是单次602/602。日志 /tmp/palsproxy-a6-consolidated-full.log 与 /tmp/palsproxy-a6-consolidated-recovery.log。代码冻结期结束；下一批继续A5原协议范围，整体60%暂估保持。

2026-11-06 A6累计检查/构建通过；完整回归终态594/602，514100ms，8项均在Miniflare夹具初始化连接127.0.0.1时报EADDRNOTAVAIL，尚未执行业务断言。仅串行补跑这8项（session16919，/tmp/palsproxy-a6-consolidated-recovery.log），当前未取得补跑终态；不声称完整全绿，整体60%暂估保持。

2026-11-06 范围核对：本地Xboard参考列出11类协议，当前自建运行仅Trojan、来源/输出主要SS与Trojan。已在 [客户端兼容矩阵](client-compatibility.md) 明列原目标及未实现链路，不能以现有子集关闭A5。A6累计回归session 67537仍运行；整体60%为暂估，不是已核算验收率。

2026-11-06 A6补齐资产测试/应用与节点维护任务预设，保留只读最小权限及显式资源选择；检查/构建和双语浏览器2/2通过，已对照演示及真实桌面/手机截图。逐任务API对等验收继续，整体仍60%暂估。见 [A6记录](records/2026-11-05-a6-automation.md)。

2026-11-06 A5真实Go Agent与Worker工作流集成通过：首次申请、原CSR签名、丢回执恢复、接收与真实TLS加载、续期替换及下一轮计划，1/1（225609ms）。修复Go对等价ISO时间字符串的误拒绝，毫秒差异仍拒绝；Agent全包测试通过。CA/DNS为受控本地适配，不代表公网ACME/Cloudflare联调完成；整体仍60%暂估，A5保持未验收。

2026-11-06 A5自动续期已接独立持续授权、按证书实际寿命调度、原工作流子任务、失败恢复和节点内双语开关。最终7/7通过，覆盖完整替换/下一轮计划、Key撤权与关闭清理后重新启用；类型检查与构建通过，最终手机截图已查看。当前仅staging及本地合成外部证据，真实Agent/CA/DNS联调、完整异常处置与协议矩阵仍待验收；整体仍60%暂估，不关闭A5。

2026-11-06 已修复证书清理中断后过期租约阻止恢复、签发实例变化导致任务无提示卡住及占用调度名额的问题；清理6/6、正常调度3/3定向通过，类型检查通过。本批未重复全量与截图验证，整体仍60%暂估。

## 实施记录

以下为各阶段当时的边界；当前进度以上方为准。

Agent 监听器已支持精确原任务/CSR/指纹绑定的本机证书加载，真实 Xray TLS 握手验证叶证书指纹；私钥仅在本机内存使用。控制面部署选择、ACK 和页面尚未接通。见 [加载记录](records/2026-11-05-a5-issued-certificate-loading.md)。

managed 已通过显式 issued_certificate_ca 配置接入自动领取与原私钥校验保存，复用独立证书循环、缓存和退避；未配根保留准备模式，接收成功仍为等待部署。实际加载/部署 ACK 与页面继续。见 [自动领取记录](records/2026-11-05-a5-certificate-receive-loop.md)。

Agent 证书领取目录和原任务证书读取已接正式机器 API、共享契约与 Go 客户端；每次领取复核当前授权且不返回签发账户/claim。自动接收保存、部署 ACK 与页面仍待完成。见 [证书领取记录](records/2026-11-05-a5-certificate-delivery.md)。

控制面签发准备、单次领取、显式原请求重试和只读恢复已接内部持久编排；原证书结果保留，授权变化不恢复后续操作权。尚未接成员入口、证书回传部署与页面。见 [签发编排记录](records/2026-11-05-a5-issuance-control.md)。

签发/回执读取/恢复已接受控 HTTP 和 Worker 传输契约，操作员通过本地 certificate-ca-file 显式配置证书信任根；未配置时禁用签发，成员请求不能携带信任根。控制面任务编排、回传部署和页面仍待完成。见 [签发接口记录](records/2026-11-05-a5-issuance-http.md)。

原 CSR 最终签发、原订单证书读取及持久防重已接执行器内部服务；复用 ACME/X.509 库，核对原公钥、域名与显式信任链，并发/丢响应/重启不重复 finalize。尚未开放 HTTP/Worker 签发入口、回传部署或页面。见 [签发执行记录](records/2026-11-05-a5-issuance-execution.md)。

原订单授权终态已接执行器、Worker 契约与持久恢复：明确区分 CA 失败/撤销/过期和观测不可用；只有匹配原身份的终态事实才释放 TXT 清理限制，历史和原回执保留。任务占用释放、完整签发、部署及页面仍待完成。见 [授权终态记录](records/2026-11-05-a5-authorization-terminal.md)。

控制面挑战派发、原回执恢复及原授权 valid 核对已接内部持久编排；挑战提交与 TXT 清理原子互斥，撤权不恢复写权限。CA 失败/过期终态及最终签发继续。见 [控制面记录](records/2026-11-05-a5-challenge-control.md)。

执行器挑战提交与原回执读取已持久化，提交前核对原 proof、当前账户和公共 TXT 新鲜期，并发/重启/丢响应不重复接受挑战；Worker 传输契约已接。控制面编排与最终签发仍待完成。见 [挑战记录](records/2026-11-05-a5-challenge-execution.md)。

公共 TXT 可见性已接执行器/Worker 适配，复用 miekg/dns 解析 DoH 标准报文，区分可见、缺失、别名、不可用与 CA 已验证。观测不等于挑战成功；持久挑战提交仍待接入。见 [观测记录](records/2026-11-05-a5-txt-visibility.md)。

TXT 创建、原记录恢复与清理已接内部持久编排，提交前后授权复核、并发防重、暂停后清理和 CA 已验证跳过已覆盖。公共 DNS 可见性、挑战提交及完整签发仍待接入。见 [编排记录](records/2026-11-05-a5-txt-operations.md)。

证书 TXT 的内部读取、单次创建、原标记恢复和精确 ID 清理已复用 Cloudflare SDK；保留其他 TXT，拒绝冲突/委派/修改记录，未知结果不自动重发。持久 TXT 操作编排仍待接入。见 [TXT 适配记录](records/2026-11-05-a5-certificate-txt-adapter.md)。

DNS 验证初始快照已持久化并绑定原订单；幂等重试、并发准备和网络返回后的授权复核已接通。快照不授予 DNS 写权限，后续写入仍需刷新证据。见 [准备记录](records/2026-11-05-a5-dns-preparation.md)。

原订单 DNS 验证信息读取已接独立执行器与 Worker 适配器，固定原 claim/账户/节点版本并核对 TXT 快照；尚未执行 TXT 写入或挑战提交。见 [读取记录](records/2026-11-05-a5-order-dns-observation.md)。

订单派发/读取/原回执核对/显式重试已接正式 API、OpenAPI 与 capabilities，按原机器/节点/任务校验并复用内部服务；仅 staging 订单阶段，DNS 挑战、完整签发与部署仍未完成。见 [订单 API 记录](records/2026-11-05-a5-certificate-order-api.md)。

Worker 已接内部订单派发、原回执核对与显式重试，订单固定执行器身份和账户，配置切换不转发旧任务。正式运行入口、DNS 挑战执行、完整签发和部署仍待完成。见 [派发记录](records/2026-11-05-a5-issuer-dispatch.md)。

独立 issuer 服务已具备专用认证、持久提交和原回执查询；Worker 单次调用适配已验证，尚未接业务派发。见 [执行记录](records/2026-11-05-a5-issuer-execution.md)。

账户 CLI 已接 init/status/terms/register/recover，状态查询不创建密钥；固定 staging，未接自动签发服务。已有空私钥库拒绝重建。见 [命令记录](records/2026-11-05-a5-issuer-account-cli.md)。

以下保留各阶段当时的实现边界，较早记录中的“尚未实现”须结合后续记录读取，不能单独作为当前结论。

受控签发账户已可私有持久保存、单次注册和同密钥恢复；订单适配前核对账户指纹并读取当前 CA 状态。仅内部 staging 基础，未开放账户/签发运行入口。见 [账户记录](records/2026-11-05-a5-issuer-account.md)。

证书订单已增加持久准备、单次领取与原回执记录；共用当前任务授权，未知提交保留占用，撤权后回执不恢复签发权。仍未接执行器和完整签发。见 [订单持久化记录](records/2026-11-05-a5-certificate-order-ledger.md)。

ACME DNS-01 适配已核对原订单授权、生成绑定账户的 TXT 快照，并在单次提交前重读比对；未接实际 DNS 写入/清理、持久编排或签发部署。见 [DNS 验证记录](records/2026-11-05-a5-acme-dns.md)。

ACME 订单适配器已区分单次创建与已有订单读取，禁用隐式重试，核对精确名称及同源端点；仅内部 staging 基础，尚未接持久编排、挑战、签发和部署。见 [订单记录](records/2026-11-05-a5-acme-orders.md)。

managed Agent 已自动拉取、核对并持久准备 CSR，独立重试不阻塞心跳/用量；机器身份拒绝会停止托管。真实 CLI→Worker 联调已验证提交、停机重读与原 TLS 证书仍被使用；CA 签发和部署仍待接入。见 [自动准备记录](records/2026-11-05-a5-certificate-agent-poll.md)。

证书准备任务正式接口已接入创建、最新/指定任务查询、取消与机器拉取/CSR 提交；OpenAPI 与 capabilities 同步。Agent HTTP 客户端支持严格任务/回执检查，但 managed 自动轮询、CA 签发及部署尚未接通；见 [接口记录](records/2026-11-05-a5-certificate-task-api.md)。

证书准备任务已持久化：固定节点/域名/DNS 授权版本，唯一任务占用、原请求重试、可取消；Agent 提交 CSR 在签名验证前后复查机器凭证和当前授权。仅 staging 准备状态，未发起 CA 订单或开放页面/API；见 [任务记录](records/2026-11-05-a5-certificate-tasks.md)。

控制面 CSR 验证基础已实现：使用成熟 X.509 库核对真实 Go Agent 请求的签名、精确名称、任务绑定和 DER 指纹，并在 Workers 原生运行时通过验证。此模块不等于成员/域名授权，持久签发任务与部署仍待接通；见 [CSR 校验记录](records/2026-11-05-a5-csr-admission.md)。

签发结果本地接收已实现：固定原 CSR/私钥/节点版本与精确域名，校验当前信任链和有效期，原子保存且重试不可替换。读取重新验证，只表示 awaiting_deployment；自动签发、控制面授权和监听部署仍待接入。见 [签发结果记录](records/2026-11-05-a5-issued-certificate.md)。

节点本地 CSR 准备已实现：私钥持久保存在独立私有库，重试复用请求，CLI 仅输出公开请求。控制面授权、ACME 订单与部署仍待接入；见 [本地 CSR 记录](records/2026-11-05-a5-local-csr.md)。

节点连接页已按连接设置、已加载证书和域名解析分区；收起成功确认的重复空状态，保留错误/历史/操作以及 API 创建后的刷新入口。见 [布局记录](records/2026-11-05-a5-connection-layout.md)。

外部证书更新失败时，Agent 可在当前信任库下重新验证并继续使用此前有效的内存材料；不回滚成员配置，不延长证书有效期。reload_state=retained_previous 表示新证书未部署，健康与页面提示需要关注；不是自动 ACME 续期完成。见 [证书回退记录](records/2026-11-05-a5-certificate-retention.md)。

已提交 DNS 操作支持节点配置更新后的只读核查；未提交旧版本仍禁止写入，恢复不覆盖当前节点/成员配置。见 [版本变化恢复记录](records/2026-11-05-a5-dns-version-recovery.md)。

活动 DNS 绑定的更新/删除页面已接通共享 API，含固定差异、删除勾选、原请求重试与 prepared 继续确认；见 [页面记录](records/2026-11-05-a5-dns-mutation-ui.md)。

DNS 更新/删除的公开安全预览和幂等确认 API 已接通；网页发起入口待接入，见 [API 记录](records/2026-11-05-a5-dns-mutation-api.md)。

DNS mutation 状态、重试/取消、替换授权恢复已接通，旧预览增加已使用保护并完成全页截图；变更发起入口仍待接入，见 [状态与恢复记录](records/2026-11-05-a5-dns-mutation-status.md)。

DNS 变更内部执行器与绑定/历史原子收尾已接入，删除历史已有双语区域截图；公开操作流程和完整页面仍待接通，见 [执行记录](records/2026-11-05-a5-dns-mutation-executor.md)。

DNS 绑定变更已复用持久操作和节点/域名占用，提交领取只允许一次；专用执行器、绑定历史收尾和公开流程仍待接入，见 [持久操作记录](records/2026-11-05-a5-dns-mutation-operations.md)。

已有绑定的更新/删除内部预览已持久化并复核版本与授权；执行器、安全 API 和页面仍待完成，见 [变更预览记录](records/2026-11-05-a5-dns-mutation-previews.md)。

DNS 更新/删除结果核对的内部模块已补充，完整变更 API/页面仍待接入，见 [核对记录](records/2026-11-05-a5-dns-mutation-recovery.md)。

2026-11-05 A5 活动节点独立 DNS 解绑已接 API/页面：明确保留记录、固定绑定身份与版本、原子历史/回执、同键重试不影响新绑定；新预览仍拒绝接管外部记录。见 [独立解绑记录](records/2026-11-05-a5-dns-binding-detach.md)。绑定更新、证书与全计划继续。

2026-11-05 A5 归档已解除活动 DNS 绑定并保留不可改历史；0071 处理旧归档绑定，新增所有者/Key 范围内的绑定读取，节点连接页展示活动与最近解绑快照。见 [绑定历史记录](records/2026-11-05-a5-dns-binding-history.md)。独立解绑/更新、证书和全计划继续。

2026-11-05 A5 节点归档增加 DNS 影响检查：未完成操作阻断，已有记录明确确认保留，提交时再次检查。页面与 API 共用规则，见 [归档影响记录](records/2026-11-05-a5-node-archive-dns-impact.md)。绑定维护、证书和全计划继续。

2026-11-05 A5 DNS 更换授权后的只读恢复已接 API/页面：原意图不可变、当前有效连接显式选择、提交时双范围/版本复核，确认后绑定使用新连接。见 [恢复授权记录](records/2026-11-05-a5-dns-recovery-access.md)。绑定维护、证书及全计划继续。

2026-11-05 A5 节点 DNS 确认与恢复已接页面：固定确认内容、持久状态、未提交取消、丢响应先读取与已提交只读核对。中英视觉与验证记录见 [确认页面](records/2026-11-05-a5-dns-operation-ui.md)。重新授权修复、绑定维护与全计划继续。

2026-11-05 A5 DNS 初次确认已接正式 API：确认与加密回执原子保存、当前安全状态、版本化重试和仅未提交可取消；重复/并发不重复写入。见 [确认 API 记录](records/2026-11-05-a5-dns-operation-api.md)。页面确认、重新授权修复和绑定维护继续，全计划未关闭。

2026-11-05 A5 DNS 操作与域名归属已持久化：唯一域名/节点占用、不可变意图、一次提交领取、未知结果保留占用，确认与绑定原子写入。内部执行服务已串起新鲜核验、一次写入和恢复，专项通过，见 [持久操作记录](records/2026-11-05-a5-dns-operation-persistence.md)。正式确认 API、重试回执和页面仍待接入，全计划未关闭。

2026-11-05 A5 DNS 新增记录补操作标记和只读恢复：使用免费套餐可用的备注，丢失回执不重发，完整匹配才确认，缺失保持未知、外部记录不接管。见 [恢复记录](records/2026-11-05-a5-dns-creation-recovery.md)。持久操作/锁、绑定与正式提交仍待完成，全计划未关闭。

2026-11-05 A5 节点 DNS 预览已接页面：授权旁启动、地址输入、内联结果、刷新重读与过期/错误隐藏，保留节点内任务组织；中英桌面/手机截图对照见 [预览页面记录](records/2026-11-05-a5-node-dns-preview-ui.md)。确认执行、绑定与恢复仍待完成，全计划未关闭。

2026-11-05 A5 节点初次 DNS 托管预览已接正式 API：双对象权限、版本绑定、供应商快照与冲突、五分钟持久预览和旧请求不覆盖；尚未接网页和确认写入。见 [节点预览记录](records/2026-11-05-a5-node-dns-preview-api.md)。绑定/操作恢复与全计划继续。

2026-11-05 A5 DNS 预览前置检查补齐区域状态与逐级委派快照：阻断子域 NS／祖先 DNAME，内部祖先读取不扩大授权，生成可复核指纹。专项含 Workers 运行时 11 项通过；实际绑定、预览 API 和耐久写入恢复仍待接入，见 [区域检查记录](records/2026-11-05-a5-dns-authority-snapshot.md)。全计划未关闭。

2026-11-05 A5 DNS 授权已接入节点连接页：内联创建/轮换/撤销、可折叠列表、明确未验证状态，响应丢失锁定同请求重试。已按桌面/手机截图调整表单间距，详见 [授权页面记录](records/2026-11-05-a5-dns-credentials-ui.md)。实际托管绑定、预览与写入恢复继续，全计划未关闭。

2026-11-05 A5 DNS 授权生命周期已接正式 API：加密存储、安全摘要、版本化轮换/撤销和幂等；独立 dns scopes/明确连接范围，旧 Key 不隐式获权。0067 隔离迁移与两项生命周期专项通过；未接节点绑定/写入恢复/页面，见 [DNS 授权记录](records/2026-11-05-a5-dns-connections.md)。A5 与全计划未关闭。

2026-11-05 A5 官方 Cloudflare DNS SDK 适配器已实现：区域/完整快照读取、最小 PATCH、单次批量提交及安全错误；在 Workers 中修复 redirect:error 不兼容并验证拒绝跳转。尚未接加密授权仓库、operation 恢复与正式 API/页面，见 [适配器记录](records/2026-11-05-a5-cloudflare-dns-adapter.md)。A5 与全计划继续。

2026-11-05 A5 DNS 托管变更规划器已实现：完整快照、记录归属、外部修改冲突、规范化地址与预览指纹；尚未接供应商授权、HTTP 写入和页面，不能声明托管已可用。规则与后续恢复流程见 [变更预览记录](records/2026-11-05-a5-dns-change-planning.md)。A5 与全计划继续。

2026-11-05 A5 节点连接页已接入预期 IPv4/IPv6 集合核验：识别多余 AAAA、缺失地址，规范化 IPv6，配置变更或观测过期不沿用旧结论；独立版本和幂等保存，不修改运行配置或 DNS。检查/构建、418 项完整回归及最终两个中英浏览器流程通过，见 [预期地址记录](records/2026-11-05-a5-dns-expectations.md)。DNS 写入/冲突、证书生命周期、独立探测与协议矩阵继续，A5 和全计划未关闭。

2026-11-05 A5 DNS 检查结果已持久化并接入健康层：刷新可读取，绑定节点版本，TTL/配置变化明确失效；提交重查授权和版本，并发旧检查不覆盖新结果。0065 迁移在隔离库验证，检查/构建、416 项完整回归、最终 5 项专项及中英浏览器通过，见 [DNS 观测记录](records/2026-11-05-a5-dns-observations.md)。预期地址核验、受限 DNS 写入、证书生命周期和协议矩阵继续，全计划未关闭。

2026-11-05 A5 节点分层健康证据已接通：API/页面共用判断，分开控制、配置、进程、DNS、证书、监听、协议认证和出口；无独立验证的层保持未验证，过期/错误不沿用旧成功。检查/构建与 414 项完整回归通过，最终 2 项专项和中英浏览器通过，截图已对照；见 [健康证据记录](records/2026-11-05-a5-node-health-evidence.md)。受限外部探测、DNS/证书完整写入流程和协议矩阵继续，A5 与全计划未关闭。

2026-11-05 A5 全部授权服务器总览已接通：跨页控制连接/节点计数、有效在线成员跨服务器去重、UTC 本月收到用量；读取失败隐藏旧统计、观测过期提示刷新。检查/构建、412 项完整回归、最终专项和中英浏览器通过，截图已对照，见 [总览记录](records/2026-11-05-a5-fleet-summary.md)。完整分层健康、DNS/证书、协议矩阵及 A0–A8 其余范围继续，未关闭全计划。

2026-11-05 A5 列表监控已接通：复用详情曲线，授权服务器搜索/分页选择，URL 固定选择与列表筛选分离；修复手机页签溢出、按钮间距和监控样式。411 项回归、检查/构建与三个浏览器流程通过，详见 [列表监控记录](records/2026-11-05-a5-list-monitor.md)。跨服务器汇总、DNS/证书、协议矩阵及 A0–A8 其余范围继续，未关闭全计划。

2026-11-05 A5 服务器名称搜索与控制状态筛选已接通：授权内先筛选再分页，URL 保留条件，组件库下拉、空结果及清除流程已验证。修复快速输入被旧 URL 关键词覆盖的问题。检查/构建、最终专项与中英浏览器通过；完整回归其余 410 项通过，新增造数约束失败已修正并单独复验，见 [筛选记录](records/2026-11-05-a5-machine-filters.md)。跨服务器汇总、列表监控、DNS/证书和协议矩阵继续，D19/A5 与全计划不关闭。

2026-11-05 A5 服务器列表补当前/暂停/归档数量与独立配置上报，统计随机器读取聚合，Key 授权在查询内重查；错误刷新隐藏旧表格，游标入 URL。修复手机长状态徽标溢出，最终中英浏览器、检查/构建与 410 项完整回归通过，见 [列表记录](records/2026-11-05-a5-machine-inventory.md)。对照演示仍缺跨服务器汇总、搜索筛选与列表监控，DNS/证书、协议和全计划继续，D19/A5 不关闭。

2026-11-05 A5 概览接入今日／本月收到用量（UTC）：独立授权汇总 API，按去重增量保留精确字节，含补报和归档节点，不冒充发生时间或账单。0064 增加接收时间索引；408 项完整回归、最终迁移/精度/边界专项、检查/构建和中英浏览器通过，截图已检查，见 [用量摘要记录](records/2026-11-05-a5-received-usage.md)。列表分层健康、异常退出缺口、DNS/证书及全协议矩阵继续，A5 与全计划不关闭。

2026-11-05 A5 概览新增“需要关注”：配置/控制状态与当前证书问题链接到对应处理位置，节点概况复用暂停/运行上报状态；过期或读取失败不沿用旧结论。408 项完整回归通过，最终检查/构建、2 项状态专项与中英浏览器通过，截图已复核并调整名称/状态排版，见 [问题摘要记录](records/2026-11-05-a5-attention-summary.md)。今日/月用量、列表分层健康、缺口上报、DNS/证书及全协议矩阵继续，A5 与全计划未关闭。

2026-11-05 A5 真实离线/重启证据已补：提交后丢 ACK、停止监听、SIGKILL、同队列重启、精确批次重放去重、离线撤权后恢复均通过；中英桌面/手机验证无新心跳自动变为过期。检查/构建与 406 项回归通过，见 [故障验证记录](records/2026-11-05-a5-offline-restart.md)。启动自动托管、异常退出缺口上报、概览问题摘要、DNS/证书及协议矩阵继续；A5 和全计划未关闭。

2026-11-05 A5 归档节点已补分页清单与只读详情，保留历史配置/用量入口，隐藏实时状态与写操作；API 保持所有权及 Key 范围。检查/构建、406 项完整回归通过，中英桌面/手机截图已对照，见 [归档历史记录](records/2026-11-05-a5-node-archive-read.md)。离线/重启、运行事件、DNS/证书和协议矩阵继续，全计划未关闭。

2026-11-05 A5 节点暂停/恢复已贯通面板意图、来源/最终分发 guard、Agent 配置与有界轮询确认；0063 保留旧节点。404 项完整回归及末尾 5 项专项通过，中英浏览器和真实 Go Agent 两成员连接的停止/恢复通过，修正了空运行配置应接受 stopped 确认的判断。见 [暂停记录](records/2026-11-05-a5-node-pause.md)。继续离线/重启、归档详情、运行事件、DNS/证书与协议矩阵；D22/A5 和全计划未关闭。

2026-11-05 A5 独立节点详情已接通四个页签，复用编辑/归档、DNS/证书和观察组件；节点级用量/在线在后端分页前筛选，OpenAPI 与 skill 同步。中英桌面/手机、错误刷新恢复、编辑/归档及演示截图对照通过，见 [节点详情记录](records/2026-11-05-a5-node-detail.md)。下一步补暂停/恢复与真实 ACK 状态；归档历史详情、完整事件、DNS/证书生命周期和协议矩阵继续，整体计划未完成。

2026-11-05 A5 服务器详情已恢复五个任务页签及旧链接兼容；成本摘要上移并与订阅复用编辑组件，概览新增指标切换和真实节点配置摘要，使用情况独立，运行记录复用当前服务器操作审计。中英浏览器及有采样资源曲线已验证，截图对照后调整卡片/页签间距。见 [详情记录](records/2026-11-05-a5-machine-detail.md)。逐节点详情、完整运行日志、DNS/证书、协议/故障矩阵及全计划仍未完成。

2026-11-05 A5 创建后接入已推进：自动进入服务器详情，提供实际 ID 的托管配置、目录/配对/启动指引，区分诊断与运行上报；修正丢响应重试读取禁用字段的问题和手机代码块撑宽。401 项回归、检查/构建、中英浏览器及真实 managed Agent 本地集成通过，已对照演示与真实截图。见 [接入记录](records/2026-11-05-a5-machine-setup.md)。下一步恢复服务器五页签、概览成本与节点摘要；F04/A5、A4 完整矩阵及全计划不关闭。

2026-11-05 A4 主动检查与概览摘要已接通：网页/API 共用持久请求、202 回执、同键重试与限流，后台优先执行且 Cron 接续；状态与完成分开。概览和历史复用组件，对照截图后调整卡片顺序/间距。399 项完整回归通过，最终检查/构建及两个中英桌面/手机浏览器流程通过。见 [主动检查记录](records/2026-11-05-a4-generation-request.md)。下一步复核 A4 完整矩阵并推进 A5 自建服务器；全计划不关闭。

2026-11-05 A4 自动生成检查主线已贯通：有界 Cron 租约、固定配置真实编排、独立结果去重、安全只读 API 与中英历史页面；不占 IP 名额、不分发凭证，撤权/暂停/过期任务不能提交。395 项完整回归通过，末尾租约修正后检查/构建及 7 项专项通过，三个浏览器流程与最终错误文案截图已复核。见 [自动生成记录](records/2026-11-05-a4-automatic-generation.md)。概览摘要、主动重新检查、完整矩阵及 A5–A8 继续，全计划不关闭。

2026-11-05 A4 已保存配置的输出变化已接通：按筛选/别名/模板/脚本处理后的结果统计新增、移除、改名，独立加密安全投影，旧数据缺基准时明确未知。0060 升级、授权/原子性及不占 IP 名额已验证；检查/构建、388 项完整回归和中英桌面/手机浏览器流程通过，截图对照后修正历史条目间距。见 [输出历史记录](records/2026-11-05-a4-output-history.md)。自动生成任务与独立结果记录尚未实现，完整矩阵及 A5–A8 继续，全计划不关闭。

2026-11-05 A4 更新记录错误状态已修正：读取失败隐藏旧配置/失败记录与过期下一页，避免旧“当前配置”及恢复入口误导。修改前已复现，检查/构建、385 项回归和三个中英桌面/手机浏览器流程通过，真实/演示截图已对照。见 [历史刷新记录](records/2026-11-05-a4-history-refresh.md)。订阅自动生成与处理后节点差异、完整矩阵及 A5–A8 仍待完成，全计划保持进行中。

2026-11-05 A4 单版本删除主线已接通：只阻断选中版本依赖/共享，最后版本引导整资产删除；分离资产 revision 与版本高水位，删除不复用编号，详情/订阅设置跳过空缺。4 项专项、10 项兼容与 385 项回归通过，最终检查/构建和三个中英浏览器流程通过，截图已检查。见 [单版本删除记录](records/2026-11-05-a4-version-deletion.md)。完整状态矩阵、生成自动更新及后续批次继续，D17/D18 和 A4 未关闭。

2026-11-05 A4 整资产删除已接通：共享/所有订阅绑定阻断、明确确认、事务重查、清理 Key 授权和同键回执核对；独立副本及已解绑订阅链接保留。381 项回归通过，最终内嵌依赖与授权清理修正后检查/构建、8 项专项和两个中英浏览器流程通过，截图已复核。见 [资产删除记录](records/2026-11-05-a4-asset-deletion.md)。单版本删除、完整矩阵及后续批次仍待完成，D17/D18 和 A4 不关闭。

2026-11-05 A4 内置资产目录已接通：三种固定版本示例、只读详情、独立私有复制，复制后复用真实试运行/应用流程；普通订阅默认合并不变。目录仅加载摘要，复制和高亮组件与共享资产复用。检查/构建、378 项回归、最终 4 项定向/中英浏览器验证通过，桌面手机截图及错误恢复已复核。见 [内置资产记录](records/2026-11-05-a4-builtin-assets.md)。下一步资产/版本删除依赖；D17/D18、A4 和全计划仍未关闭。

2026-11-05 A4 固定版本参数说明已补数字/整数范围、文本长度、枚举和省略行为；私有、共享详情与参数表单共用约束组件。检查/构建和 376 项完整回归通过，中英浏览器流程及滚动后的手机长选项截图已验证。见 [参数说明记录](records/2026-11-05-a4-parameter-documentation.md)。内置目录、删除依赖、完整异常矩阵和后续批次仍待完成，A4 与全计划保持进行中。

2026-11-05 A4 朋友圈共享资产主线已接通：明确发布固定版本、共享目录/只读详情、独立私有复制、撤回未来访问；上传不自动公开。复制复用加密与幂等存储，最终校验分享状态和 Key 权限。8 项定向与 376 项回归通过，最终检查/构建、两个中英桌面/手机浏览器流程通过，截图已复核。详见 [共享资产记录](records/2026-11-05-a4-shared-assets.md)。内置目录、删除依赖及完整异常矩阵等仍待完成，D17/D18 与 A4 未关闭；A5–A8 和此前待验范围保持完整。

2026-11-04 A4 私有资产应用主线已接通：选择目标订阅，比较当前/拟替换版本与保留阶段，实际组合预览后明确确认；复用既有更新服务，保留原链接和其他设置。参数变更使预览失效，冲突不覆盖，丢响应后读取核对不重复写入。检查/构建通过，371 项回归通过，最终两个中英桌面/手机浏览器流程与截图对照通过。详见 [应用流程记录](records/2026-11-04-a4-asset-application.md)。共享/内置目录、完整异常矩阵及 A4 其他事项仍未完成，D17/D18 和全计划不关闭。

2026-11-04 品牌资产包已整理至 assets/brand：10 种 SVG 组合及常用尺寸 PNG/WebP/ICO 等 107 个导出文件，附预览页、母版、字体许可与尺寸/校验索引。pnpm brand:export 可重复生成，双次导出哈希一致；全部位图尺寸核对与预览图检查完成。详见 [资产包记录](records/2026-11-04-brand-asset-kit.md)。A4 及全站剩余业务范围继续保留。

2026-11-04 品牌纠正：按用户确认参考图，真实与演示导航、手机菜单、登录页统一使用相扣双 P，favicon 使用黑底白标。原图归档、轻量 SVG 和仓库品牌约束已落地；桌面/手机及登录浏览器对照通过。此前 Network 图标记录已标为被替代的历史。详见 [品牌记录](records/2026-11-04-approved-brand.md)。这次品牌修正不改变 A0–A8 未完成范围。

2026-11-04 A4 完整版本清单与订阅依赖已接通：可直接选择固定版本，按资产或版本查看当前可读绑定（含暂停订阅）；列表计数和详情复用实时授权，错误刷新隐藏旧资料。检查/构建通过，370 项完整回归通过；中英桌面/手机两个浏览器流程及截图对照已通过。详见 [资产版本与依赖记录](records/2026-11-04-a4-asset-catalog.md)。共享/内置目录、预览后确认应用、参数约束完整说明等仍未完成，D17/D18 与 A4 不关闭。下一步贯通资产选择目标订阅、预览变化并明确应用；A0–A3 待验项与 A5–A8 范围不变。

2026-11-04 A4 资产列表与固定版本详情已推进：模板/脚本分类、URL 分页/筛选、授权内订阅使用数及目标/SDK 声明已接通。详情拆分独立路由与说明/代码/版本/试运行页签，旧链接兼容，返回保留分类，切页签保留试运行参数。已对照中英桌面/手机截图修正子标题和间距。检查/构建通过，368 项回归通过，最终两个真实浏览器流程通过。共享/内置目录、完整版本清单与依赖详情、预览后应用到订阅仍未完成，D17/D18 与 A4 不关闭。

2026-11-04 A4 所选来源同步记录已接入：原有同步事务记录前后快照，显示真实定时/操作触发结果及来源级新增、移除、改名；旧任务变化未知。API 与页面按当前来源权限过滤，错误刷新隐藏旧资料，稳定排序和分页。最终检查/构建通过，367 项回归全部通过，中英同步页及历史页浏览器已验证并检查截图。此能力不等于订阅级自动重建或客户端下载历史；相关生成结果、处理后节点差异及 D17/D18 资产流程继续保留，A4 未关闭。

2026-11-04 A4 保存/恢复的确定失败已接入：复用审计事件保存白名单错误代码，新增本人分页读取 API；网页更新记录增加“未应用的修改”，没有当前配置标记或恢复入口。0055 保留旧事件，未知网络/存储结果不伪装成确定失败。检查、构建和 365 项回归通过；迁移/分页/OpenAPI 专项及两个中英浏览器流程通过，桌面/手机与演示截图已检查。自动更新/节点变化及资产页面等尚未完成，A4 与全站计划保持进行中。

2026-11-04 A4 历史恢复新增来源/固定版本可用性诊断：所有选中来源（含可选）与资产引用逐项检查，返回安全引用列表；页面显示当前有权读取的来源名称。复用实际来源与资产服务，不运行额外脚本、不预留 IP；存储故障保持错误。检查/构建通过，364 项回归通过，中英桌面/手机对比及恢复浏览器 2 项通过，最终截图已检查。执行错误的完整结果、失败/自动更新记录及 A4 其他事项继续保留；全计划未完成。

2026-11-04 A4 网页恢复确认已接入。复用共享确认/请求模块；取消不写入，过期或确定失败要求重新对比，丢响应保留同键核对，不重复恢复。成功显示回执并刷新列表/详情；请求期间保护抽屉关闭/刷新。检查和构建通过，363 项回归通过；最终三个中英桌面/手机浏览器流程通过（含来源冲突、实际提交后丢响应、唯一历史、保留链接、前端确认过期）。确认/成功及对照截图已检查。完整依赖诊断、失败/自动记录与其他批次仍待推进，A4 未关闭。

2026-11-04 A4 确认恢复 API 已接通：有效预览签发五分钟确认凭据，绑定当前凭据、订阅/历史和校验指纹；提交重验后原子保存新修订及 restored_from，保留链接、暂停状态与记录。0054 增加独立恢复回执，重复请求不会再次恢复；旧回执保留。最终检查、构建、363 项回归及两个历史浏览器流程通过，包含已填充数据迁移、依赖变化、确认过期/跨凭据、只读/写 Key 与撤权重试。未迁移手工库。网页确认提交、完整依赖诊断和失败/自动记录仍待完成，A4 未关闭。

2026-11-04 A4 历史记录新增“对比配置”只读抽屉，展示当前/历史来源、选择规则、固定版本、参数与共享差异摘要。复用现有 Sheet/Alert/查询与摘要，手机堆叠；失败隐藏旧结果，重开重验。修正预览错误文案对未校验 IP 名额的误导。检查、构建、361 项回归及真实浏览器流程通过，桌面/手机正常和阻断截图、手机参数截图已检查，与演示历史页对照品牌及布局层级。完整依赖诊断、确认凭据和恢复提交仍未完成，A4 保持进行中。

2026-11-04 A4 历史恢复只读预览 API 已接通，返回当前/历史配置、共享语义差异与当前校验状态，不写配置、不分发凭证。旧历史缺失的模板/脚本显式规范化为空。历史 SQL 移至 repository，配置差异共用 packages/subscriptions/changes。来源最终事务授权检查统一复用，补实时 Key scope/来源范围及自建节点 guard。最终检查、构建、361 项完整回归和两个中英浏览器流程通过。完整依赖诊断、页面差异确认与恢复提交仍未完成，A4 未关闭。

2026-11-04 A4 更新记录独立页签已接入真实成功配置列表、当前配置标记、升级前配置说明和 URL 分页。原设置页签命名为“成本与流量”，手机页签换行，统一主题边框。检查/构建及 360 项回归通过；最终浏览器验证通过中英读取、刷新、503 重试、52 条历史翻页和空态，桌面/手机真实与演示截图已检查。差异、失效依赖和恢复操作、失败/自动记录仍待实现，A4 未关闭。

2026-11-04 A4 成功配置历史已接通加密快照与列表/详情 API；更新事务保留配置记录，区分订阅和配置修订，旧订阅首次保存捕获明确标记的 baseline。修正 OpenAPI 历史游标及详情参数。类型检查、构建、360 项完整回归通过，包含已填充数据的 0053 升级、原链接下载、52 条历史跨页并发新增、权限及密文替换测试。未迁移手工预览库。本轮无 UI 改动或新截图；记录页、差异与恢复、失败/自动记录仍未完成，A4 和整体计划保持进行中。

2026-11-04 A4 完整配置独立 API 与 Drawer 查看/下载已接通，采用 subscriptions:links 权限并复用实际分发链路；最终事务追加调用者会话/Key 检查，防止在途撤权泄露。查看/下载显式确认，下载重新校验，隐藏/关闭清除完整结果。检查、构建与 357 项回归通过，权限/IP 定向验证通过，中英桌面手机浏览器流程已通过，确认截图已检查。历史差异和恢复继续，A4 未关闭。

2026-11-04 A4 已实现当前生成配置的脱敏 API 与只读 Drawer，概览/高级设置提供入口。复用固定版本编译和 YAML 渲染，连接数据在序列化前替换，返回前事务复核订阅/来源/资产授权；不修改订阅、不占分发名额。检查、构建和 356 项完整回归通过，最终入口与焦点修复另有浏览器复核。历史配置与完整查看仍未完成，详见 A4 记录。

2026-11-04 A4 版本参数恢复已补真实浏览器验证：类型变化/失效字段/新增必填导致失败时保留草稿与线上版本；可返回旧版本或仅移除失效参数后修正并保存。字段显示整数/数值/长度约束；中英桌面手机错误截图已检查。检查、构建及 355 项完整回归通过；重新采集订阅五类页面桌面/手机演示与真实截图，主要高级布局已检查。生成配置 Drawer、历史恢复和后续批次仍待完成。

2026-11-04 A4 参数表单已接入订阅高级设置与资产试运行，复用 shadcn Input/Select/Button 和共享参数校验。支持默认值、自定义值、逐项/全部重置及版本不兼容提示；参数变更已纳入保存前摘要。桌面模板/脚本并列，手机单列，版本按钮使用带 tooltip 的箭头。真实浏览器已验证数值错误、布尔/枚举、试运行不保存、保存后下载及重置草稿；详见 A4 记录，完整计划仍未关闭。

2026-11-04 A4 已补订阅模板/脚本两套自定义参数的保存、读取、复制与真实下载。省略绑定保留值，空映射恢复固定版本默认值，null 清除绑定及参数；错误参数拒绝更新。0052 仅在隔离测试迁移，旧数据/链接与三种既有脚本模式兼容测试通过。检查、构建及 353 项完整回归通过，另有新增迁移兼容测试通过。网页试运行已映射两套已保存参数，中英桌面/手机浏览器通过、两张截图已检查；参数表单仍待完成，尚未关闭 A4。

2026-11-04 A4 参数定义已随模板/脚本固定版本上传和读取；真实资产 preview 支持 params 与组合脚本独立 script_params，统一校验并传入隔离执行器。模板增加受控客户端设置参数绑定，本地模板工具共用同一规则。已验证版本默认值不随新版本改变、错误参数拒绝、组合结果与订阅默认参数下载。自定义值的订阅持久化及网页表单仍未接通；见 [A4 记录](records/2026-11-04-a4-model-review.md)。

2026-11-04 A4 参数基础已加入共享契约：受限标量定义、默认值/枚举/边界校验与拒绝未知字段，复用 Zod。QuickJS/Worker Loader 可传递安全 params，本地 script:check 已验证参数默认值、类型和错误脱敏，提供可运行示例。资产上传、订阅值持久化、模板绑定和网页表单尚未接通，参数功能仍在实施中；本轮无页面变化。见 [A4 记录](records/2026-11-04-a4-model-review.md) 和 [参数实现说明](subscription-engine.md)。

2026-11-04 A4 试运行已增加真实候选/输出数量、未纳入与改名诊断，内置/模板/脚本共享安全比较逻辑。页面分开解释跳过的可选来源，只在当前可读时显示来源名称和入口；高级页移除与此任务重复的来源候选差异，来源编辑保留。真实脚本过滤/改名、分享撤回后的省略及无发布副作用已测试，详见 [A4 记录](records/2026-11-04-a4-model-review.md)。参数、跨页草稿、规则错误细分、日志、生成配置和历史恢复仍未完成。

2026-11-04 A4 内置处理真实试运行已补齐，使用当前来源筛选、别名和必需/可选设置，返回前复核身份、来源及托管节点权限。来源读取 Key 可调用新公开 API，无须创建订阅或读取资产。浏览器已验证脚本清除后的预览不保存、显式应用后原链接继续可用；中英桌面/手机截图已检查。检查、构建及完整回归结果见 [A4 记录](records/2026-11-04-a4-model-review.md)。参数、跨页草稿、诊断呈现、生成配置及历史恢复仍待推进。

2026-11-04 A4 独立高级页、概览入口和固定版本资产链接已接入，复用订阅编辑与草稿保护。自定义模板/脚本可选择已保存或未保存配置进行真实试运行，显式保存才应用，原链接不变；中英浏览器已验证。预览结果组件与资产页共用，输入改变即清除旧结果。桌面/手机成对截图已检查，演示基准自身手机代码溢出已记录，真实页无溢出。见 [A4 记录](records/2026-11-04-a4-model-review.md)。内置试运行、参数、跨页草稿、详细诊断和历史恢复仍未完成。

2026-11-04 A4 已接通模板/脚本独立固定版本绑定、组合执行及创建页选择，当前继续完整高级流程。此次修复代码加载骨架、长代码撑宽页面和创建响应丢失时脚本仍可改的问题；检查、构建、两个中英浏览器流程及桌面/手机截图捕获通过，创建页成对截图与代码展开截图已目视检查。见 [A4 模型与页面记录](records/2026-11-04-a4-model-review.md)。独立高级页、参数、显式试运行应用、历史恢复与 A5–A8 尚未完成；不能据本轮局部修复关闭计划。

2026-11-04 D26 同步任务结果、失败原因与任务编号已完成中英文浏览器验证，手机截图已检查；0050 历史回填隔离验证通过，见 [同步活动记录](records/2026-11-04-a3-sync-activity.md)。完整串行回归仍在运行，启动后新增变更另有定向证据，尚需最终全量收口。

2026-11-04 D26 同步任务终态已接入个人活动，成功提交和失败/取消落库时在同一事务追加记录，以任务 ID 去重，来源历史保留原任务条目避免重复。类型检查和构建通过，同步定向及完整回归正在运行。随后已补生命周期及导入设置的取消事件，共用事务取消方法，并增加运行中取消断言；检查与构建通过，26 项串行同步/生命周期/周期设置测试及失败活动权限、历史去重定向测试通过。完整回归此前受本机端口连接错误影响，正在串行重跑。任务请求关联和浏览器复核继续，尚未关闭 D26。

2026-11-04 D26 错误关联已补前端 API 客户端基础，保留有效响应请求编号并在响应正文损坏时使用响应头编号，过滤非 UUID 内容。类型检查、构建及 6 项 API 客户端测试通过。完整回归 341 项通过。随后统一 Feedback 接入双语请求编号展示，检查与构建通过，活动页中英桌面/手机浏览器失败恢复通过，截图已检查。后台任务事件与全量页面错误覆盖继续。

2026-11-04 D26 已接入当前可读对象名称、资源入口和成员资料抽屉，失权时隐藏元数据，Key 读取范围在最终事务核对。见 [活动对象记录](records/2026-11-04-a3-activity-targets.md)。340 项回归、对象授权与双语浏览器通过，截图已检查；错误关联和完整事件来源继续。

2026-11-04 D26 已接通服务端对象/时间筛选、URL 分页、明确事件结果与中英文时间线页面，并修复会话撤销事件的 ID 兼容。见 [活动筛选记录](records/2026-11-04-a3-activity-filters.md)。336 项回归、双语浏览器与最终截图对照通过，继续补对象名称与授权详情入口；D25 外部恢复及 A4–A8 保留。

2026-11-04 D25 已接通退出其他会话的确认、原子撤销、近期认证与同键重试，账户布局已恢复独立标题和身份卡。334 项回归及资料/头像/会话浏览器通过，见 [会话撤销记录](records/2026-11-04-a3-session-revocation.md)。0049 仅在隔离测试应用；邮箱密码重新登录恢复已验证；GitHub 外部恢复与账户状态矩阵继续复核，随后 D26。

2026-11-04 D25 已接通真实本人会话列表、公开分页 ID 迁移与中英文页面，见 [会话列表记录](records/2026-11-04-a3-session-list.md)。退出其他会话和账户整体复核继续；0048 仅在隔离测试应用。

2026-11-04 D16 我的分享当前支持组合的本地主流程已逐项复核，见 [D16 复核](records/2026-11-04-a3-my-shares-review.md)。自建来源成本归属已修正，329 项回归通过。下一项 D25 安全会话、D26 活动；A5/A8 等跨批依赖继续。

2026-11-04 自建来源已统一读取服务器记录，维护入口与写入权限同步，见 [共享记录修正](records/2026-11-04-managed-source-record.md)。旧独立记录保留，展示以服务器记录为准；D16 最终复核与后续批次继续。

2026-11-04 D16 两层分页、失败恢复与跨页面分享状态刷新已验证，见 [分页复核](records/2026-11-04-a3-share-pagination-review.md)。发现自建来源成本记录与服务器不一致，下一步修正共享读取及维护入口；D16 仍开放。

2026-11-04 D16 已补成员资料入口及逐人停止分享的中英文完整流程，见 [成员操作记录](records/2026-11-04-a3-share-member-actions.md)。跨页和完整状态矩阵继续。

2026-11-04 D16 批量使用/名额统计及卡片内成员明细已接入，验证与剩余范围见 [统计与明细记录](records/2026-11-04-a3-my-shares-summary.md)。成员资料入口、逐人停止与跨页状态复核继续。

2026-11-04 D16 已拆分我的分享模块，接入真实成本摘要、分享设置与整源停止确认，323项回归和三项浏览器通过，见 [分享操作记录](records/2026-11-04-a3-my-shares-actions.md)。来源级使用与名额批量汇总及成员展示仍待完成。

2026-11-04 D15 分组本地用户主流程已完成逐项复核，补紧凑菜单、URL 分页与末页删除恢复，六项浏览器及桌面/手机对照有证据，见 [分组复核](records/2026-11-04-a3-group-review.md)。下一项 D16 我的分享；A7/A8 依赖保留。

2026-11-04 分组删除已接入预览确认、事务清理及丢响应重试，并验证旧订阅撤权；见 [删除记录](records/2026-11-04-a3-group-delete.md)。D15 完整管理复核及其他 A3 继续。

2026-11-03 分组创建已恢复演示弹窗入口，补统一字段校验、草稿保护和响应丢失同键重试，中英文浏览器及桌面/手机成对截图通过，见 [创建记录](records/2026-11-03-a3-group-create-dialog.md)。D15 删除及完整管理复核继续执行。

## A3 分组影响完整分页（2026-11-03）

来源影响可继续加载完整列表，各页绑定同一提案和快照。后续页失败保留已读结果并定向重试，状态变化从第一页重新预览，组版本冲突刷新组查询。新增 Radix ScrollArea、键盘滚动和手机操作区域调整，预览文案明确保存后状态。检查、构建、320项回归和四项浏览器通过，见 [完整分页记录](records/2026-11-03-a3-group-impact-pagination.md)。D15 删除、创建和完整管理复核仍待交付。

## A3 分组分享影响预览（2026-11-03）

成员变更、归档/恢复接入可见来源的授权影响预览，区分多组并集、排除、待批准和重新入组恢复。共享确认组件绑定提案和快照，过期确认被最终事务拒绝，取消保留草稿。契约、OpenAPI、skill 已同步。检查、构建、319 项回归及三项浏览器通过，八张对照/影响截图已检查，见 [影响记录](records/2026-11-03-a3-group-change-impact.md)。当前详情最多50个来源，完整浏览、删除与创建流程仍待补齐，D15 未关闭。

## A3 分组名称与名单原子保存（2026-11-03）

编辑器统一名称/组员草稿，一次保存完成；仅改名省略名单，后端复用名单校验并完整回滚失败变更。优化头像名单、边框、留白、焦点及手机布局。检查、构建、317 项回归和两项浏览器通过，八张编辑器对照/确认/重试截图已检查，见 [原子编辑记录](records/2026-11-03-a3-group-atomic-edit.md)。D15 分享影响预览、删除/归档确认及创建流程仍待完成。

## A3 分组编辑草稿保护（2026-11-03）

修复只修改分组名称后关闭窗口丢失草稿的问题，名称与成员修改均受统一确认保护。编辑器拆为独立模块。检查、构建、316 项回归及中英文浏览器通过，两张确认状态截图已检查，见 [草稿保护记录](records/2026-11-03-a3-group-editor-drafts.md)。分享影响预览、管理表单布局与删除/归档流程仍待完成，D15 保持开放。

## A3 分组摘要与完整名单（2026-11-03）

分组增加三人公开头像/昵称摘要及剩余人数，普通成员可进入完整目录，分页/刷新保留分组并清除旧筛选。Key 预览受 members:read 和组资源范围约束。管理员能查看归档组名单，普通成员继续限有效组。卡片复用头像组件，优化间距、底部对齐及长昵称手机换行。检查、构建、316 项回归及两项最终浏览器通过，六张最终截图已检查，见 [分组名单记录](records/2026-11-03-a3-group-roster.md)。本轮无新迁移，人工预览仍需此前 0046/0047。D15 的分享影响、管理表单和删除/归档流程继续交付，整体计划未完成。

## A3 成员头像（2026-11-03）

公开资料支持选图预览、更换、移除，与昵称/简介一次保存，取消零写入。API 与网页共用 profile:write 语义，读取头像需要成员身份或 members:read。服务端有界 PNG 校验、元数据清理与 D1 原子替换已接通，目录、抽屉、账户和侧栏共享 shadcn Avatar。截图修正文件选择文字的语言问题及隐藏输入造成的手机溢出，账户区块增加间距。检查、构建、315 项完整回归与三项最终浏览器通过，截图与覆盖见 [头像记录](records/2026-11-03-a3-member-avatar.md)。迁移 0047 已验证旧数据升级，人工预览仍需应用 0046/0047。继续 A3 分组名单与分享影响、我的分享、安全会话和活动，整体计划保持进行中。

## A3 成员可见分享统计（2026-11-03）

目录与资料抽屉增加跨页可见分享数，和来源查询复用授权与有效分享过滤，本人私有来源也从分享列表排除。Key 缺少读取 scope 返回未知，有 scope 时按来源范围计数。卡片数量与按钮统一底部布局，十张截图已逐张对照，英文单节点文案随后修正并复查。检查、构建、311 项完整回归及三项最终浏览器验证通过，见 [分享统计记录](records/2026-11-03-a3-member-share-count.md)。本轮无新迁移，人工预览仍需此前 0046。头像、分组名单/影响、我的分享、会话和活动继续交付，整体计划未完成。

## A3 成员可见分组标签（2026-11-03）

公开成员响应增加有效组标签，单条查询聚合，Key 受 groups:read 与资源范围约束，后台成员契约独立。卡片与抽屉复用标签组件，截图发现并修复长名称裁切，六张最终截图已检查。检查、构建、309 项回归及两项浏览器通过，见 [分组标签记录](records/2026-11-03-a3-member-groups.md)。本轮无新迁移，人工预览仍需此前 0046。头像、可见分享统计与 A3 其他页面继续交付，总计划未完成。

## A3 成员资料抽屉（2026-11-03）

成员详情独立模块复用 shadcn Sheet，桌面右侧/手机全宽，关闭焦点返回原入口。可见分享、失败恢复、来源跳转、订阅草稿及空态通过中英文真实浏览器。四张演示/真实成对截图和两张普通成员截图已检查，修正来源卡片间距。检查、构建、308 项回归及两项浏览器验证通过，见 [成员抽屉记录](records/2026-11-03-a3-member-drawer.md)。演示仍是居中弹层，本次按页面规格的 Drawer 实现。头像、分组标签与分享统计继续交付，整体计划未完成。

## A3 公开简介与资料表单（2026-11-03）

共享简介契约、迁移 0046、本人 API 编辑、会话/公开目录读取与双语表单已接通。省略简介保留原值，空字符串清空；卡片纯文本显示。截图复核后收紧资料表单宽度与字段间距，新增取消零写入。检查、构建、308 项回归及两项最终浏览器通过，四张截图已检查，见 [简介记录](records/2026-11-03-a3-member-bio.md)。迁移仅在隔离测试应用，人工预览数据库尚未升级。头像、分组标签、可见分享统计、成员 Drawer 与安全会话仍待完成，A3 和总计划保持进行中。

## A3 分组跨页恢复（2026-11-03）

51 个分组的首次/第二页失败与恢复已通过中英文真实浏览器。修正后续页失败时重试当前页，保留深链接筛选，错误区明确分组上下文。检查、构建、306 项回归和两项浏览器通过，最终两张错误状态截图已检查，见 [恢复记录](records/2026-11-03-a3-directory-recovery.md)。下一步继续公开头像/简介、分组标签、可见分享统计与成员 Drawer，A3 与总计划未完成。

## A3 目录筛选页面与成对截图（2026-11-03）

成员搜索和分组筛选已接入，URL 保留条件，切页签/刷新恢复，清除筛选回到首页；分组复用成熟无限查询并提供加载更多。六张截图已检查，修正筛选控件高度并补浏览器尺寸断言。检查、构建、306 项回归与两项浏览器测试通过，见 [目录页面记录](records/2026-11-03-a3-directory-ui.md)。头像/简介、分组标签、可见分享统计及资料 Drawer 仍待实现，分组后续页与失败恢复需进一步验收，A3 和整体计划继续进行。

## A3 成员目录查询基础（2026-11-03）

已接入共享昵称/分组筛选契约，服务端筛选后分页、有效成员/分组过滤及 Key 分组范围检查，OpenAPI 和产品 skill 同步。检查、构建与 306 项完整回归通过，定向验证公开字段、特殊字符、权限和跨页结果，见 [目录筛选记录](records/2026-11-03-a3-directory-filters.md)。目录前端控件、头像/简介、分享数量与资料 Drawer 继续交付，本轮没有新增页面截图，A3 和整体计划未完成。

## A2 创建恢复验收与 A3 入口（2026-11-03）

订阅创建结果未确认时锁定原输入并重试同一请求，来源创建共用错误分类。已重新核实检查、构建、305 项回归和三项浏览器结果，并查看中文桌面、英文手机截图。恢复限当前页面，刷新后需先核对订阅列表。详见 [创建恢复记录](records/2026-11-03-a2-create-recovery.md)。下一主批进入 A3 成员公开资料与目录，A4/A5/A8 依赖继续保留，整体计划未完成。

## A2 逐页复核与新成对截图（2026-11-03）

重新采集列表、创建、概览、来源编辑的 16 张演示/真实桌面手机截图并逐张检查，D02–D05 按用户任务整理证据和剩余项。补修概览缺少基础配置节点数，列表和概览复用 BaseNodeCount，调整紧凑排版并检查最终截图。检查、构建、304 项回归和五项主要浏览器通过，见 [逐页复核](records/2026-11-03-a2-page-review.md)。下一步补订阅创建本身响应丢失的浏览器恢复验收；A4 四页签、生成配置、历史与高级绑定等依赖保留，A2 与整体计划未关闭。

## A2 规则切换与并发保存（2026-11-03）

中英文页面验证全部/规则/固定选择切换，空固定选择阻止写入，各次保存的基础摘要与实际下载一致，原链接继续可用。固定模式补充双语说明。新增标注在校验后提交前变化的回归，旧结果拒绝且完整订阅保持不变，恢复匹配标注后显式重试成功。检查、构建、304 项回归及模式浏览器通过，截图已检查，见 [切换验收记录](records/2026-11-03-a2-rule-switching.md)。下一步 D02–D05 总复核与当前主流程成对截图，整体计划未完成。

## A2 来源选择容量（2026-11-03）

共享契约统一 50 来源上限，页面增加数量及满额/超额说明。外部加入超过容量时保留全部候选供检查、自动展开调整入口，移除后才能保存；普通追加增加边界保护。真实 API 和中英浏览器覆盖满额换选、跨搜索、外部加入超限、零写入拒绝及保存后原链接保留。检查、构建、303 项回归及最终容量/原位添加浏览器通过，截图已检查，见 [容量记录](records/2026-11-03-a2-source-capacity.md)。继续规则/标注完整矩阵和 D02–D05 总复核，整体计划未完成。

## A2 原位添加失败恢复（2026-11-03）

订阅内添加来源补验响应丢失后同请求重试且无重复来源、同步失败重试、稍后选择后恢复可用仍不自动加入，订阅草稿与最终选择均核实。截图发现保存结果说明藏在滚动区，已移至共享创建表单固定操作栏，桌面和手机视口均能看到说明及按钮。检查、构建、303 项完整回归和两项中英浏览器通过，见 [恢复记录](records/2026-11-03-a2-inline-recovery.md)。继续规则/标注完整矩阵、来源选择容量边界及 D02–D05 总复核，整体计划未完成。

## A2 命名链接满额恢复（2026-11-03）

新增双语数量上限说明，包含默认与停用链接。添加表单遇并发满额后保留草稿并禁用保存，精简无效重试提示；已有链接仍可重命名及重置。通过正式 API 验证最后名额竞争、重放与失败零版本变更，新增中英浏览器流程并逐张检查最终截图。检查、构建、303 项回归与两项浏览器通过，见 [上限验收记录](records/2026-11-03-a2-link-capacity.md)。A2 继续原位添加剩余恢复路径和规则/标注完整矩阵，整体计划未完成。

## A2 节点清单视图恢复（2026-11-03）

节点筛选和页码进入 URL，刷新、返回及编辑视图切换可恢复。同订阅内清单操作保留草稿，真正离开编辑仍走确认。列表和节点清单复用参数合并 hook，产品导航策略与通用草稿组件分离。已核实 301 项回归及最终三项浏览器通过，并检查中英文桌面/手机截图，见 [视图恢复记录](records/2026-11-03-a2-node-view-state.md)。另补标注在准入前变化的回归，验证旧结果被拒绝且不占 IP 名额；追加后检查、构建及 302 项完整回归通过。完整异常/并发矩阵继续推进，A2 与整体计划尚未完成。

## A2 地区标签与节点标注（2026-11-03）

迁移 0045 将所有者标注按来源/稳定节点身份独立保存，三类来源共用 API、事务权限/版本复核与幂等。上游刷新保留同一身份标注，未知地区保持未知。网页节点列表可编辑地区/标签，订阅可按显式标注跟随，节点清单支持地区筛选并复用标签展示。检查、构建、299 项回归、十项定向及五项浏览器通过，四张新截图已检查，见 [节点标注记录](records/2026-11-03-a2-node-metadata.md)。本地人工预览库未应用新迁移；筛选状态恢复、完整异常/并发矩阵与其余 A2 边界继续推进，整体计划未完成。

## A2 名称与协议自动跟随（2026-11-03）

订阅增加 rules 选择器，原名包含与协议条件组合，新增匹配节点自动纳入。网页候选/摘要、普通和托管来源输出复用共享选择模块；保存、复制、下载及来源依赖影响已接通。规则字段、排除原因与变更摘要提供双语，手机长说明改为短提示和 tooltip。检查、构建、297 项完整回归、两组浏览器及托管定向验证通过，最终两张中英文截图已检查，见 [自动规则记录](records/2026-11-03-a2-selection-rules.md)。地区/标签元数据及规则、筛选状态恢复与完整异常矩阵仍待完成，A2 与整体计划未完成。

## A2 逐节点变化与错误空态（2026-11-03）

保存前检查已展示候选节点新增、移除和改名，使用来源 ID 与节点 ID 比较同一份当前来源数据，未知来源明确标为不完整。清单与变化预览复用来源查询 hook。逐张检查八张桌面/手机及演示对照截图，修正加载失败时误导用户调整筛选的空态，并复查两张最新错误截图。检查、构建、294 项回归及中英文浏览器通过，见 [节点变化记录](records/2026-11-03-a2-node-changes.md)。自动规则、地区元数据、筛选状态恢复和完整异常/并发矩阵继续推进，A2 与整体计划未完成。

## A2 节点清单与保存前检查（2026-11-03）

来源与节点页增加安全元数据预览、组合筛选/分页及失效原因，区分已保存选择和未保存草稿。配置差异与外部加入来源按服务器保存基线比较，补显式放弃及继续编辑。查询配置、差异计算和展示组件分层复用。截图检查后调整固定节点间距、桌面多列、同级卡片与手机分页。检查、构建、292 项回归及三组浏览器通过，见 [节点清单记录](records/2026-11-03-a2-node-inventory.md)。继续自动规则/地区元数据、逐节点增减摘要及完整异常矩阵，A2 与整体计划未完成。

## A2 节点输出别名（2026-11-03）

来源绑定增加稳定 ID 别名映射，网页复用组件按需编辑，保存/复制/输出共用准备层，普通与托管来源均有验证。原名称、授权、选择和默认链接保持语义，清空恢复来源名称。检查、构建、290 项回归、两组浏览器及追加全页对照通过，六张最终截图已检查。英文手机说明精简为短句和 tooltip，补修既有复制文案占位符不一致。见 [输出别名记录](records/2026-11-03-a2-output-aliases.md)。继续自动筛选规则、地区元数据、节点清单/变更摘要和剩余异常矩阵，A2 与整体计划未完成。

## A2 列表复制与生命周期操作（2026-11-03）

更多菜单已接入复制为新、暂停/恢复和删除影响确认。复制复用配置校验/原子创建，固定版本和选择保留，生成私有已启用副本、新默认链接与空成本记录。删除全部链接并清理 Key 授权 ID，来源与历史 IP 名额保留，在途输出拒绝继续分发。API/OpenAPI/skill 同步。pnpm check、pnpm build、288 项回归及四组浏览器流程通过，八张列表/菜单/确认截图已检查；首次浏览器跳转等待超时后的隔离和最终复测均通过，见 [列表操作记录](records/2026-11-03-a2-subscription-actions.md)。A2 继续选择规则/别名及剩余异常与并发验收，整体计划未完成。

## A2 基础配置节点摘要（2026-11-03）

列表已展示最近成功保存配置时的实际节点数及 tooltip 生成时间。默认、固定选择、模板/脚本的验证结果与配置原子保存，成本/状态/链接操作及动态下载不改写摘要。迁移 0044 将旧记录保留为未知，下一次显式保存才生成统计。pnpm check、pnpm build、284 项完整回归及两项中英文浏览器用例通过，六张列表/筛选截图已查看，见 [基础摘要记录](records/2026-11-03-a2-base-summary.md)。A2 继续复制为新、列表更多操作、暂停/删除影响及选择规则，整体计划未完成。

## A2 订阅列表筛选（2026-11-03）

名称搜索、状态/客户端组合筛选已从当前页过滤改为服务端授权后全量查询再分页，增加匹配总数及最近更新时间。URL 保留查询与游标，修改筛选回到首页，并修复快速连续操作丢失条件。卡片从列表编排提取，复用成熟筛选控件，按六张桌面/手机截图收紧标题、摘要及筛选间距。pnpm check、pnpm build、281 项回归及两项浏览器用例通过，详见 [列表记录](records/2026-11-03-a2-subscription-list.md)。基础配置节点数、复制为新、列表暂停/删除与影响确认仍待交付，A2 及整体计划未完成。

## A2 命名订阅链接（2026-11-03）

概览新增按需展开的链接管理，支持命名、独立停用/启用、重置、显示/复制/本地二维码与最近分发记录。默认地址迁移兼容，父订阅暂停覆盖所有链接，独立状态在恢复后保留，来源名额共用。链接数量与默认停用状态接入列表和页头。契约、API、Key/skill 与模块文档同步。pnpm check、pnpm build、280 项完整回归、三项浏览器用例及追加取消/焦点/独立重置验证通过。桌面手机详情成对截图与双语链接展开截图已查看，见 [命名链接记录](records/2026-11-03-a2-named-links.md)。实现采用每份订阅最多 50 条链接（含默认），上限竞争与更多并发组合尚待验收。A2 继续列表查询/复制/删除与选择规则，整体计划未完成。

## A2 默认概览与默认链接（2026-11-03）

创建成功默认进入概览，接入默认链接显示/隐藏、本地二维码、复制失败手动恢复、重置确认/重试、整份订阅暂停/恢复，以及成本摘要与按需编辑。列表、详情和链接模块分离，创建/详情取消多余列表请求。截图复核修正日期单位、区块叠加间距和英文手机页签重叠。pnpm check、pnpm build、273 项回归及八项浏览器用例通过，桌面/手机成对截图和中英全页截图已检查，详见 [概览与默认链接记录](records/2026-11-03-a2-overview-and-default-link.md)。命名链接、列表查询/复制/删除与 A4 高级配置及历史继续交付，A2 未关闭。

## A2 订阅创建页布局（2026-11-03）

创建页已恢复桌面表单/摘要双列与手机单列、建议名称、真实客户端字段、来源卡片和按需展开的节点/高级配置。来源选择与已选来源配置提取为独立组件；截图检查后修复状态标签拉宽和摘要段落间距，新增布局与错误展开的浏览器检查。pnpm check、pnpm build、273 项回归及四项浏览器流程通过，详见 [创建布局记录](records/2026-11-03-a2-create-layout.md)。A2 继续补原位添加剩余路径、默认概览与链接、列表查询及操作；A4 组合模型仍保留。

## A2 原位添加来源与成对截图（2026-11-03）

A2 已接入订阅内原位添加来源，保存后保留订阅草稿，真实同步失败可原地重试，成功后自动选中。来源创建与订阅提交隔离，局部取消不误清其他表单。检查、构建、273 项回归和四项浏览器流程通过，十二张订阅成对截图已逐张检查，见 [A2 原位添加与对照](records/2026-11-03-a2-inline-source-and-pairs.md)。创建页摘要/排版、默认概览、链接管理及列表查询仍待完成，A2 未关闭。

## A1 逐项复核与订阅入口（2026-11-03）

D08–D13 已按需求、实现与测试逐项复核，补修已选来源暂停后无法单独取消的问题，并新增隔离批选到订阅流程验证。检查、构建、273 项回归和十五项来源浏览器用例通过，详见 [A1 逐项复核](records/2026-11-03-a1-requirements-review.md)。当前支持组合的来源本地主线已验收，下一主批进入 A2；A5 协议/独立节点和 A8 全站验收等依赖继续保留，整体计划未完成。

## 来源类型语义与创建说明（2026-11-03）

来源账户额度未知提示已限定为 URL 来源，手动与托管来源不再显示。创建表单将同步/链接说明精简，复用 HelpTip 展示补充解释，更换上游的关键语义继续可见。检查、构建、273 项回归及五项浏览器验证通过，成对截图已更新，见 [类型与说明记录](records/2026-11-03-source-copy-and-types.md)。下一步逐项复核 D08–D13 的证据覆盖，A1 与整体计划尚未关闭。

## 来源详情手机摘要与导航（2026-11-03）

来源详情手机摘要已合并为紧凑标签和值，桌面保留三列；同步结果与维护按钮在中英文手机首屏可见，额度说明仍保留。中文导航统一“管理后台”。检查、构建、273 项回归和三个浏览器用例通过，成对截图与具体范围见 [详情布局记录](records/2026-11-03-source-detail-layout.md)。A1 继续完整来源流程验收，创建表单说明密度仍待整理。

## 来源创建容器与高级设置（2026-11-03）

来源创建已恢复桌面 Dialog 与手机全屏容器，保留来源列表背景、筛选、深链接及草稿保护。高级周期/请求头默认折叠，校验错误自动展开；独立滚动区与底部取消/保存操作栏已接入，边框复用 Neutral token。中英文浏览器及桌面手机成对捕获通过，完整回归结果见 [创建容器记录](records/2026-11-03-source-create-dialog.md)。表单说明密度、手机详情摘要及其他来源状态继续验收，A1 未关闭。

## 来源成对设计对照（2026-11-03）

新增相同所有者/八节点私有来源的桌面手机成对截图脚本，八张图片已检查。确认创建容器偏离定稿 Dialog/全屏 Sheet，高级字段层级及手机详情摘要高度仍需调整；详情独立路由遵循文字定稿。检查、构建、273 项回归和浏览器捕获通过，具体待修项见 [成对对照记录](records/2026-11-03-source-design-pairs.md)。本轮未修复这些界面差异，优先继续创建容器。

## 周期异常状态与重试验收（2026-11-03）

修正阻断状态的授权措辞，补实际 Key 撤销后重新授权、一次保存失败保留草稿与重试成功的中英浏览器流程。273 项回归、检查/构建及最终浏览器运行通过，异常状态截图已更新。测试收尾增加等待最终页面状态与在途请求结束，消除关闭竞态。详见 [周期页面记录](records/2026-11-03-source-refresh-ui.md)。同页面成对对照和整体计划继续执行。

## 周期刷新页面接入（2026-11-03）

创建与导入设置页复用周期选择组件，编辑默认保留当前委托，展示实际调度与暂停/阻断状态，中英文及帮助提示已补。检查、构建、273 项回归与中英桌面/手机浏览器通过，四张截图已检查。品牌和侧栏与现有演示截图对照，完整同页面同状态成对验收仍待完成，详见 [周期页面记录](records/2026-11-03-source-refresh-ui.md)。

## 创建来源时配置周期（2026-11-03）

URL 来源创建支持可选 refresh_interval_seconds，省略或 null 保持手动，允许 3600/21600/43200/86400。周期委托与来源、首次同步任务及 Key 的新增来源范围在同一事务保存，响应的预计时间与存储保持一致。请求字段保持可选，旧请求的幂等归一化不增加默认字段。

检查、构建及 273 项完整回归通过。新增验证覆盖会话/Key 创建后实际委托与来源授权、关闭后重放原创建请求仍保持关闭、不同周期重放冲突、默认手动及非法周期无资源残留。OpenAPI、来源说明和 agent skill 已同步。日志为 `/tmp/palsproxy-period-create-{check,build,tests}.log`。

周期创建与修改 API 均已接入，前端控件、实际状态展示、成对截图和完整用户流程收口仍待完成。本轮无前端变更，无新增截图。

## 周期设置公开 API（2026-11-03）

现有 PUT /sources/{id}/import-settings 增加 refresh_interval_seconds，省略保留委托，null 关闭，3600/21600/43200/86400 显式建立或更新周期授权。沿用来源所有权、Key 写权限/资源范围和来源 If-Match。设置、委托更新、来源版本和取消旧任务在同一事务完成。

所有者的 remote.refresh 返回实际周期、状态、授权类型、预计检查时间、最近尝试、失败计数与阻断原因；无记录或其他成员响应省略该字段，不输出 Key ID 或摘要。OpenAPI、来源库说明与 agent skill 已同步。

检查、构建及 271 项完整回归通过。新增公开 API 验证覆盖开启后派发与真实同步处理、关闭、Key 撤权后保留阻断、显式重新授权、非法周期、过期版本及共享成员信息隔离。日志为 `/tmp/palsproxy-period-api-{check,build,tests}.log`。创建时周期字段、前端配置和成对截图及完整用户流程收口仍待完成。本轮无前端变更，无新增截图。

## 来源状态与周期调度协调（2026-11-03）

来源暂停刷新/归档时保留周期并清除预计时间，恢复时按当前有效委托和来源状态从现在重新计时。归档后恢复仍保留原暂停标志。删除清除预计时间、关闭委托并递增代次。暂停分发保留原刷新计划。普通来源编辑的状态变化也接入相同协调逻辑。

导入设置与成功更换上游配置在原事务内重置下次时间和连续失败次数。配置变更继续使旧任务失效；已阻断的委托不会因普通编辑、暂停/恢复而重新开启。

检查、构建及 269 项完整回归通过，新增验证通过公开生命周期和导入设置 API 覆盖暂停/归档/恢复/删除、分发暂停、旧任务取消与阻断保留。日志为 `/tmp/palsproxy-reconcile-{check,build,tests}.log`。周期委托仍由测试准备，用户配置 API、页面及完整用户流程验收继续进行。本轮无前端变更，无新增截图。

## 周期到期派发与完成调度（2026-11-03）

scheduled 已接入到期派发，按预计时间及来源 ID 排序，每轮最多新增 10 项，查询和插入均复查实时委托。手动/周期任务共用来源活动任务互斥，并发检查只建立一项。派发记录最近尝试时间，任务持久化委托代次且不携带会话密文。

成功提交节点时，在同一事务按完成时间加周期安排下一次并清零失败计数。失败终态与退避在同一事务记录，间隔按连续失败翻倍并以一天封顶，计数最多 16。权限/旧索引问题进入阻断状态。过期租约、旧委托或变化的来源版本不能修改当前调度。

检查、构建、267 项完整回归通过；其中新增 6 项派发验证覆盖并发互斥、成功调度、失败退避/封顶、暂停/归档/手动占用、旧租约/代次、真实 scheduled 失败路径和每轮十项边界。此前 24 项定向通过，完整回归另含新增的十项边界测试。日志为 `/tmp/palsproxy-dispatch-{check,build,tests,focused}.log`。

当前由隔离测试准备周期委托，配置 API、暂停/恢复和配置变化时的调度协调、页面及完整用户入口验收仍待完成。本轮无前端变更，无新增页面截图。

## 持续委托的实际同步执行（2026-11-03）

周期任务现已通过独立 SourceRefreshActor 接入共享抓取、解析、稳定节点 ID、账户关联和快照提交。后台身份从当前委托及 Key 范围解析，通用 HTTP Principal 与 CircleRepository.write 继续维持用户身份边界。来源读取被约束到委托的单一来源，周期写入只允许节点快照更新，拒绝更换上游 URL/请求头及逐节点编辑。旧数据需全量补建所有者索引时停止处理，由所有者操作恢复。

检查、构建、261 项完整回归和 13 项同步定向验证通过。新增真实同步入口验证覆盖任务无登录授权密文、退出会话后成功、抓取期间撤销 Key、拒绝后台全量补索引，以及 Key 无法借重复节点合并未授权来源账户。日志为 `/tmp/palsproxy-background-{check,build,tests,focused}.log`。

当前测试以隔离数据库准备委托和周期任务，通过 SourceService.runSyncJob 执行。用户配置 API、到期派发、调度时间/退避/生命周期协调及页面仍待完成，尚未声明周期刷新对用户可用。本轮无前端变更，无新增截图。

## 周期任务代次与同步事务（2026-11-03）

0042 为同步任务增加可空的 refresh_generation，既有任务保持原授权方式。任务租约校验同时绑定已存储的来源、来源版本和委托代次；带代次的任务在抓取前与提交快照事务中复查当前委托。省略或替换内存任务中的代次不能绕过数据库记录。委托变化后旧任务只记录自身取消结果，保留当前节点及来源错误状态。

检查、构建、257 项完整回归和 15 项定向验证通过，覆盖租约中的来源/代次篡改拒绝、事务回滚、真实同步处理期间重新授权和历史迁移兼容。日志为 `/tmp/palsproxy-generation-{check,build,tests,focused}.log`。测试通过现有用户任务挂接委托代次验证共同执行链路；持续后台身份的抓取/写入接线、配置 API、到期派发、退避和页面仍待交付。本轮无前端变更或新增页面截图，迁移仅在隔离测试库执行。

## 周期执行授权校验（2026-11-03）

来源调度仓库增加独立的 SourceRefreshAuthority，绑定单一来源、所有者、授权代次和来源版本。初次读取与事务提交校验复用同一有效性条件，检查成员状态、授权代次、Key 当前身份/到期/scope/资源范围及来源生命周期。来源版本变化时事务整体回滚；Key 自然到期即拒绝，无须等待定时清理。

检查、构建及 255 项完整回归通过，新增验证覆盖来源隔离、错误代次、版本竞态回滚、暂停/归档与 Key 到期边界。日志为 `/tmp/palsproxy-refresh-authority-{check,build,tests}.log`。本轮完成供周期执行器使用的授权与事务基础，尚未接入抓取/写入执行链路；配置 API、任务代次、派发、退避和页面仍待实现。没有前端变更，本轮无新增页面截图。

## 周期委托的定时有效性检查（2026-11-03）

scheduled 入口已接入来源委托有效性检查，每轮最多使 100 项失效委托进入阻断状态。检查成员授权代次、来源归属/删除、Key 到期、撤销、身份摘要与当前 scope/资源范围。合法暂停来源继续保留委托，失效记录清除下次时间并递增代次。

检查、构建和 253 项完整回归通过，4 项委托定向验证通过，覆盖自然到期边界、重复检查、暂停/删除和实际 scheduled 入口。日志为 `/tmp/palsproxy-refresh-expiry-{check,build,tests,focused}.log`。配置 API、周期执行授权、到期派发及页面仍待完成。

## 周期刷新授权存储（2026-11-03）

0041 增加来源刷新委托表，保存所有者授权代次、Key 身份摘要、周期、预计时间、连续失败与阻断状态。成员停用和 Key 撤权触发同事务失效，恢复成员或写权限后仍须重新授权。既有来源迁移后保持手动刷新。

检查、构建及 251 项完整回归通过，新增两项隔离数据库验证覆盖成员停用/恢复和 Key 写权限移除/恢复。日志为 `/tmp/palsproxy-refresh-storage-{check,build,tests,focused}.log`。本轮完成存储与撤销基础，运行时委托校验、配置 API、派发和页面仍待接入。人工预览与云端未应用该迁移。

## 周期刷新共享执行入口（2026-11-03）

已将任务执行过程提取到 source-sync-execution，现有任务领取器已接入。抓取、解析、原子提交和账户关联集中复用 source-content 与来源仓库，为下一步来源级后台授权提供接入位置。

检查、构建和 249 项完整回归通过，真实 Worker/Go/TLS 原抓取及请求头联调通过。日志为 `/tmp/palsproxy-sync-execution-{check,build,tests,integration}.log`。周期委托迁移、授权、实际派发及页面仍待完成。

## 来源库卡片对齐（2026-11-03）

来源库恢复定稿双列卡片与手机单列布局，分类/搜索同行，增加任务说明，保留类型/状态筛选、分页与批选。提取 SourceCard 复用既有库组件和业务入口。249 项回归、检查/构建、卡片操作和 URL 同步浏览器通过，桌面与手机截图已检查。详细对照范围见 [来源卡片记录](records/2026-11-03-source-card-alignment.md)。周期刷新及整体计划继续执行。

## 品牌组件与成对截图（2026-11-03）

演示和真实导航共享 Brand 组件，手机导航显示相同标志。相同所有者角色下的桌面/手机截图及品牌裁图已检查，字体、间距、标志尺寸、圆角和颜色比较通过。检查、构建和 249 项回归通过。主体页面仍需同数据状态对照，导航管理文案差异保留待处理。见 [品牌对照记录](records/2026-11-03-brand-alignment.md)。周期刷新与整体 A0–A8 目标继续执行。

## 周期刷新共享处理层（2026-11-03）

已将来源所有权读取、节点快照与稳定 ID、历史账户索引、头加解密及上游解析集中到 source-content 服务。现有 SourceService 继承该实现，创建、编辑和同步入口已接入，为周期执行器提供共享处理基础。

类型检查、构建和 249 项完整回归通过。真实 Worker→Go→TLS 的原抓取与请求头联调均通过。验证日志为 `/tmp/palsproxy-sync-content-{check,build,tests,integration}.log`。周期委托迁移、内部执行授权、定时派发和页面仍待实现，D09 保持进行中。

## 周期刷新实施决策（2026-11-03）

已明确来源级持续委托、Key 实时权限、成员停用后重新授权、生命周期协调、有限领取与失败退避。初始周期采用手动、1/6/12/24 小时，默认手动。实现和验证依据见 [ADR 0008](decisions/0008-source-refresh-delegation.md)。本项当前为设计进展，周期刷新代码与运行验收仍待完成。

## A1 上游请求头与受控抓取（2026-11-03）

URL 创建、导入设置、更换链接支持 User-Agent/Accept/Authorization 白名单，值只写加密，响应只含名称；保留/整组替换/清空语义独立。换 origin 须明确清空或重填，URL/头/节点成功后原子切换；Go 跨源跳转永久移除自定义头，既有 DNS/TLS/大小限制保持。认证凭证按 origin 参与 HMAC 账户关联，严格策略和 IP 历史不因换头释放，Key 合并权限在事务重查。0040 为旧来源保留无自定义头默认，旧任务终态清除替换头秘密。

检查/构建、249 项完整回归、22 项最终定向、Go 全部 9 包与两条真实 Worker→Go→TLS 竞态联调通过，最终 5 项中英桌面/手机浏览器通过，截图已检查；详见 [A1 上游头记录](records/2026-11-03-alignment-a1-upstream-headers.md)。OpenAPI/skill/部署说明同步。D09 仍缺周期刷新及 A1 收口，A2–A8 未完成。无提交/推送/部署或人工预览数据修改；新迁移只在隔离库验收，人工/云端实例未据此宣称升级。

## A1 指定导入格式与独立设置（2026-11-03）

URL 来源创建/概览支持自动、URI、Base64 URI 和 Clash YAML/JSON 的输入格式。指定设置与最近实际识别分别显示，指定不匹配不回退，失败保留原节点/URL；设置保存不抓取。0039 让旧来源保留 auto 默认，保存设置在同一事务复核写权限/版本并取消旧同步，旧在途结果无法覆盖。已修复保存后立即刷新可能使用旧缓存版本的竞态，取消/冲突/手机导航沿用统一恢复。

检查/构建、240 项完整回归、23 项首轮定向及强化后的 6 项设置测试通过；最终 6 项中英桌面/手机浏览器通过，截图已检查。API/OpenAPI/skill 同步，详见 [A1 导入格式记录](records/2026-11-03-alignment-a1-import-format.md)。D09 的允许请求头、周期刷新与 A1 收口仍未完成，A2–A8 范围保留。无 Go 变更、人工预览数据修改、提交/推送/部署。

## A1 添加时 IP 策略与创建/上游表单恢复（2026-11-03）

添加来源可同时保存可选 IP 策略，默认私有且策略未启用；重复账户合并继续取严格策略并保留 IP 历史，Key 条件 scope 与最终事务授权已验证。创建表单改用统一校验/未保存保护，类型切换保留内存草稿但只提交当前类型；折叠错误展开。响应丢失冻结原输入，以同一正文/幂等键确认同一来源。更换上游不回显原值，失败保留输入与原 URL，写入冲突须明确核对，不自动推进秘密字段基线。

检查/构建、233 项完整回归通过，5 项创建/上游/同步/节点浏览器通过，提示修正后的上游单项再次通过；中英桌面/手机截图已检查。见 [A1 添加与表单记录](records/2026-11-03-alignment-a1-create.md)。D09 的指定格式、允许请求头、周期刷新与 A1 收口仍待完成，A2–A8 保留原范围。无新迁移、Go 变更、提交/推送/部署或人工预览数据修改。

## A1 使用情况的授权、引用和窗口名额（2026-11-03）

使用分区补齐所有者/全圈/有效已批准分组途径、独立排除状态、不可分发原因、分页前全量绑定/分发统计与细分空态；账户窗口计数复用关联去重和共同生效策略。满额不推断某人的 IP 或在线，索引未就绪计数标不完整，自建和缺失节点摘要保持不适用/未知。暂停时仍能排除成员且不恢复分发。来源详情与我的分享复用，手机页签、表格和弹窗已复验，版本变化会同步刷新既有来源页头。

检查/构建、227 项完整回归及追加 8 项定向通过，中英文使用/分享浏览器通过，截图已检查。OpenAPI/skill 同步，见 [A1 使用记录](records/2026-11-03-alignment-a1-usage.md)。D12 本地主线已有证据；D09 刷新与创建设置、A1 收口及 A2–A8 仍待交付。没有新增迁移、Go 变更、提交/推送/部署或人工预览数据修改。

## A1 统一分享与限制、受众预览与逐人停止（2026-11-03）

来源详情统一编辑范围、分组批准、排除与 IP 策略，预览后明确保存，分享/策略原子提交且分别检查版本。受众变化只含公开成员摘要；最终事务复核权限、名单与账户策略。使用情况可逐人停止，组内新人待确认时不会被顺带批准，原有“仍保留批准可在重新入组恢复”约定保留，排除始终优先。名称表单使用统一恢复；手机使用表复用卡片样式。

检查/构建、222 项完整回归通过；中英文新流程与既有节点/同步浏览器流程已验证，最终手机语义定位修正后的新流程复验通过，截图已检查。契约、OpenAPI、capabilities、产品 skill 同步，见 [A1 分享记录](records/2026-11-03-alignment-a1-sharing.md)。D12 授权途径/窗口/空态、D09 刷新设置/添加时策略与其余 A2–A8 仍待完成；无新迁移、Go 变更、提交/推送/部署或人工预览数据修改。

## A1 逐节点维护与来源详情/记录（2026-11-02）

来源详情恢复五个任务分区，接收者只读概览/节点。手动节点可逐项增改删，密码不回显、省略保留；改名保留 ID，连接变化产生新 ID，并预览全部/固定引用影响。支持上限、幂等、空来源再添加及最终依赖/Key 事务校验。自建来源按真实绑定跳服务器节点；更新记录含来源和自建节点配置/归档、同步终态，归档后历史保留。节点字段复用、连续编辑缓存和关闭焦点已修复；嵌套 AlertDialog 的实际叠层已通过截图/样式验证。

检查/构建及 215 项完整回归通过，17 项定向复验通过，中文桌面/英文手机节点流程、自建跳转和既有生命周期/同步浏览器流程通过，截图已检查。见 [A1 节点与详情记录](records/2026-11-02-alignment-a1-nodes.md)。D09/D11/D12、元数据/分享表单迁移和 A2–A8 保持待交付；未提交、推送、部署或改动人工预览数据。

## A1 来源生命周期与影响确认（2026-11-02）

来源已支持独立暂停/恢复刷新、暂停/恢复分发、归档/恢复及删除。影响预览只公开依赖数量和本人可读订阅名称，最终提交复核依赖指纹；旧下载、缓存条件请求、在途生成、同步任务和自建受众均执行状态约束。恢复不会重置暂停设置，删除不清零账户名额或级联删除他人订阅，自建来源通过服务器节点维护。契约、0038 迁移、OpenAPI、产品 skill 和中英文页面同步。

完整 205 项回归、检查/构建通过，追加生命周期 9 项定向验证通过，Agent 默认全部 9 包通过（含空授权真实 TLS 拒绝旧凭证）。两项真实 Chrome/隔离 Worker 流程通过，中文桌面与英文手机截图已检查，见 [A1 生命周期记录](records/2026-11-02-alignment-a1-lifecycle.md)。D13 更新记录、D10 详情分区/节点维护及其余 A1 细节仍待完成；A2–A8 未整体交付，目标保持执行中，无提交/推送/部署。

## A1 URL 来源保存后同步与重试（2026-11-02）

URL 来源已改为先保存再后台导入，首次失败保留来源，详情可重试；已有节点和旧 URL 在失败时保留。新增持久化任务、租约恢复、原子成功提交、Key/身份/版本终态校验，列表和详情同步显示真实状态。契约、0037 迁移、OpenAPI 与产品 skill 已同步。完整 197 项回归、检查/构建及真实 Worker/D1/Go 联调通过；独立浏览器验证中文桌面/英文手机的保存、刷新、失败和重试，截图已检查。细节和追加迁移用例见 [A1 同步记录](records/2026-11-02-alignment-a1-sync.md)。

A1 仍有完整生命周期、逐节点维护、刷新配置和分享/使用细节待做；D09–D13 未整体关闭，A2–A8 保持原范围。未提交、推送或部署。

## A0 表单冲突恢复与 A1 来源库批选（2026-11-02）

通用表单采用 React Hook Form + Zod，成本、订阅、服务器/站点名称与分组表单保留未保存草稿，不以资源 revision 变化重建。字段错误关联输入并脱敏；后台读取失败保留旧数据和编辑器，版本冲突需显式核对后继续。新增服务器和分组多表单浏览器验证通过，见 [A0 记录](records/2026-11-02-alignment-a0.md)。

来源库新增服务端分类/搜索/类型/状态过滤与 URL 分页，批选可直接创建或加入自己的已有订阅。批量加入先检查并显式保存，去重且保留原链接；我的分享先筛选再分页。191 项完整回归、检查、构建通过，批选、冲突恢复、普通订阅及分享浏览器流程通过，英文手机横向溢出已修复，截图已查看，详见 [A1 来源库记录](records/2026-11-02-alignment-a1-library.md)。

A1 仍须实现保存后同步、完整生命周期、逐节点维护和分享/使用细节；A2–A8 未整体交付，计划保持执行中。无提交、推送或部署。

## 对齐计划 A0 第一轮实施（2026-11-02）

已接入真实数据路由和统一未保存保护，修复登录成功停留 /login；旧分享/域名/池入口有明确去向，主导航恢复六项。订阅/来源/服务器记录复用保存、取消、清空草稿交互，来源新增独立 updateSourceRecord，保留分享和节点。危险动作接入统一确认。证据、路由规范及未完成项见 [A0 实施记录](records/2026-11-02-alignment-a0.md)。

pnpm check、187 项回归、pnpm build 及既有浏览器回归通过。新增导航验收已验证 F01/F02、记录独立保存、取消零写入、刷新/弹窗内保护及英文手机。邀请已补独立落地、脱敏状态查询和撤销后重新打开的中英文手机验证，其他表单也已接入保护。补充浏览器覆盖和字段错误仍在收口，A1–A8 未实施，整体目标继续执行。

## 设计与实现对齐计划（2026-11-02）

新增 [设计与实现对齐计划](design-implementation-alignment-plan.md)，将 D01–D39 分配到 A0–A7 主交付批次，A8 负责全站对照和交付收口。每批同时覆盖页面、契约、数据迁移、服务端业务和验收；明确模板/脚本分离、既有默认链接兼容、来源生命周期、历史恢复及完整后台的处理方向。

下一步从 A0 的登录跳转、路由和未保存离开保护开始。所有批次仍待执行，本次仅更新计划和文档入口，未修改产品运行代码，也未关闭任何审计差异。

## 定稿逐页审计与完成判断修正（2026-11-02）

根据用户再次反馈，按页面规格 v0.4、页面流程、信息架构和订阅引擎对照演示、真实页面及运行 API。桌面浏览器采集 71 个完成加载的页面/页签视图与控件清单，读取 78 项 API；归纳 D01–D39 共 39 个页面/功能区的差异，详见 records/2026-11-02-page-by-page-design-audit.md。此前的局部测试与布局整改不足以支持定稿完整交付判断，相关历史记录已加修正说明。

实测复现未保存订阅名称离开再返回无提示丢失、/#/login 登录成功后进入不存在页面，以及旧地址/旧页签未正确映射。另核对到缺少原位添加来源、模板/脚本组合绑定、订阅概览和历史、来源逐人撤回/生命周期、独立节点详情、完整托管接入，以及后台 11 页中只有 3 页实际开放等缺口。正确的权限、幂等、分组确认、固定版本和隔离能力继续保留，不将缺失项自动改为后续需求。

本轮为只读业务审计与文档纠正，浏览器仅登录/退出、导航和填写未提交文字，未提交资源变更。未更改产品运行代码。此前 184 项测试属于已实现路径证据，本轮未用重复运行代替需求验收。当前按“已实现基础可用，定稿交付尚未完成”管理状态。

## 真实前端设计与业务流程对齐整改（2026-11-02）

用户指出真实前端偏离已确认演示，并强调业务逻辑同样必须保持一致。之前以 API/局部交互通过作为前端交付完成的判断不充分。本轮恢复演示的侧栏、页头、Neutral 卡片/表格层级、独立详情与后台路由、手机导航，页面按路由懒加载。订阅卡片、来源/订阅详情、自建服务器概览/监控/节点连接/设置、模板只读版本页面、朋友圈成员资料与我的分享均接真实业务数据。

补齐来源“用于订阅”的新建与加入已有路径，加入已有先展示待确认编辑，保存才生效并保持原链接。成员来源筛选新增 owner_id，权限和 Key 资源范围不扩大。source_count 表示绑定来源数；latest_version 仅辅助历史浏览，不更改请求版本的不可变内容。网页上传入口保持 API-only，试运行与应用分离；DNS/证书仍在自建服务器内部。

pnpm check、184 项完整回归、pnpm build 通过。真实浏览器的 product-journey、slow-network、sharing-journey、invitation-entry 通过；DNS 真实解析在新手机侧栏/节点连接页面通过。交互曲线开关、采样表、键盘 Brush 和英文手机复验通过，水平 SVG 曲线的测试改用路径/描边和容器检查，避免零高度几何边界造成误判。桌面演示对照、订阅卡片/详情、朋友圈、服务器及手机来源截图已检查。新增约束写入 AGENTS.md，对照及真实能力边界见 records/2026-11-02-live-ui-alignment.md。

本地保留“页面还原验收”和图表验收合成夹具，测试机器已撤销、会话已退出。当前订阅搜索为本页筛选，未将演示的扩展协议或后台后续规划伪装成已实现能力。本轮未修改 Agent 运行代码。

## 本地初版开发测试交付（2026-11-02）

本线程的前端、后端和 Agent 初版本地开发测试目标完成，逐项验收依据见 records/2026-11-02-local-acceptance.md。最近完整回归 183 项、9 个 Go 包竞态检查、5 项 Agent/原生客户端联调、QuickJS 资源探针、慢网/四账号分享/邀请入口浏览器流程及真实 DNS 中英文手机成功路径均通过。最后复核 pnpm check:worker 和 Agent version 命令通过，修正 README 的过期实现说明与启动检查命令。

当前来源 SS/Trojan、输出 Mihomo、自建 Trojan TCP+TLS。真实 GitHub 外部回调、Cloudflare 实际部署和运行预算、更多协议/客户端、自动 DNS/ACME 及发布许可证工作仍保留后续状态。此交付结论限于已约定的初版本地开发测试，不改变完整产品范围或线上发布闸门。固定测试账号与临时预览数据库说明见 test-accounts.md。

## DNS 成功结果浏览器验收（2026-11-02）

dns-live.ts 增加显式浏览器选项，使用本地 dist、隔离 workerd/D1 和正式签发的临时会话；保留原浏览器请求地址，沿用真实认证和 DNS 业务接口。外部解析仅经指定本地代理访问固定 Cloudflare DoH 的 example.com A/AAAA，未模拟解析内容、未修改人工预览数据。

中英文 390×844 页面分别点击检查，逐项验证真实响应的地址和 TTL 文案，无横向溢出和 pageerror。首次测试转发到 runtimeURL 改变请求地址，被站点地址校验拦截；改用夹具的真实 dispatchFetch 后通过。截图检查发现 break-all 会拆开 TTL 数字，调整记录行至 break-words 并复验通过，英文截图 palsproxy-dns-success-mobile-en.png 已检查。

pnpm check、183 项完整回归、pnpm build 通过，扩展 DNS/浏览器联调通过且无跳过。此前记录的 DNS 成功页面证据缺口已补齐。外部 GitHub 回调、Cloudflare 云端运行等边界继续保留，未部署或改变实际账户配置。

## 初版本地集中复验（2026-11-02）

按实施计划核对现有证据，并在当前代码上集中运行 pnpm check、183 项默认回归、pnpm build、9 个 Go 包的竞态检查及受控抓取联调，全部通过。原生 Mihomo 与 Agent 的 machine-agent/usage-agent/managed-agent/subscription-client/ss-client 五项通过、无跳过，耗时 153.7 秒。QuickJS 完整父进程资源探针通过；慢网、四账号分享及邀请入口三项仓库浏览器脚本通过。

真实 DNS API 的代理辅助 A/AAAA 查询通过，Wrangler 部署示例 dry-run 通过，gzip 525.33 KiB。结果更新到本地验收核对文档。当前仍缺 DNS 成功记录的浏览器展示证据，外部 GitHub 回调和云端运行闸门仍待对应环境验证，因此未将整体目标标为完成。本轮未改变产品运行代码。

## 邀请入口错误反馈与同页更新（2026-11-02）

邀请参数解析移入可测试模块，空值、损坏格式和重复参数显示中英文错误并清除地址片段。格式正确且 GitHub 不可用时提示联系管理员。浏览器验收另复现同标签页连续打开邀请不会更新的问题，AuthScreen 已监听 hashchange 并清理监听器，新的链接会重新解析和清除。

pnpm check、183 项完整回归、pnpm build 通过。仓库内 invitation-entry.cjs 在真实 Chrome 中英文 390×844 页面完整复跑通过，覆盖同页连续链接、错误反馈、地址清理和未就绪提示，无 pageerror。测试不创建账号或消费邀请；服务端过期/撤销及真实 GitHub 回调仍按各自验收证据判断，不能由本次页面测试推断完成。

## 订阅列表与详情的当前授权读取（2026-11-02）

订阅服务的公开列表/详情改用 readOwned，在同一 D1 批次复核身份、subscriptions:read 和当前资源范围。列表查询直接使用数据库中的 existing_ids，避免请求初始策略在撤权后继续暴露记录。响应显式投影订阅字段，内部存储凭证不进入列表或详情。

新增测试保留旧 Principal 后收回资源、scope 和会话，验证列表过滤、详情拒绝、会话撤销拒绝以及 token_hash/sealed_token 不在响应中。测试夹具首次类型检查缺少 sources 策略，补齐后 pnpm check 和定向回归通过；181 项完整回归、pnpm build 通过。此轮未修改前端和 Agent，整体初版验收继续。

## 订阅敏感操作撤权竞态（2026-11-02）

通过保留请求已取得的 Principal、随后移除数据库中的 Key 资源范围，复现订阅链接读取仍返回结果的问题。SubscriptionRepository 新增复用的 keyGuard，在最终 D1 批次校验当前 scope 与资源 ID；创建检查 allow_create 和容量。配置、状态、记录、链接重置及读取分别使用对应作用域，身份有效性与资源版本继续由原有 guard 检查。

新增回归覆盖五种操作与资源/scope 两种撤权，确保拒绝且订阅内容和审计数量不变；创建在验证后收回 allow_create 或 scope，确认订阅、成功审计与回执均未提交。修复前 link/resource 用例失败，修复后通过。pnpm check、180 项完整回归和 pnpm build 通过，既有受限 Key 自动化闭环保持通过。此轮未修改 Agent，整体验收继续。

## 分组扩权确认页面验收（2026-11-02）

来源编辑的分组分享区域增加中英文“当前名单已确认”和“新增待确认”人数，保存过的名单单独标注，避免组成员变化后将历史确认数误解为当前授权人数。复用现有分组列表和确认按钮，权限规则保持服务端实时检查。

sharing-journey.cjs 扩展至 Owner/Alice/Bob/Carol 四个独立会话。实际验证新增 Carol 后仍不可读，Alice 页面显示 1 人已确认/1 人待确认，点击确认并保存后 Carol 可读；移出 Bob 后立即不可读。成功后来源恢复私有，保留独立测试分组，所有会话退出。pnpm check、178 项完整回归、pnpm build 和完整浏览器分享流程通过。本轮未修改 Agent。

## 普通成员跨账号页面验收（2026-11-02）

新增可复跑 sharing-journey.cjs。真实 Chrome 使用 Alice/Bob/Carol 独立上下文，验证 Bob 发现来源并通过页面一次创建订阅、下载成功；Carol 被排除且无法直接读取来源；Alice 使用摘要能看到 Bob，但不暴露私人订阅名称。Alice 在编辑分享页面改为私有后，Bob 原下载链接返回 409，详情页显示来源不可访问。所有会话在 finally 中退出。

浏览器完整流程通过，pnpm check、178 项默认回归、pnpm build 通过。首次脚本错误理解使用摘要弹窗的返回层级导致定位超时，修正后复跑成功。成功夹具保留为私有合成来源和引用它的订阅；早期失败夹具可能仍共享，均使用 example.invalid，见 test-accounts.md。此轮增加验收脚本与文档，未修改产品运行逻辑。

## Agent 与原生客户端本地复验（2026-11-02）

在最新订阅记录迁移与代码上，顺序重跑 machine-agent、usage-agent、managed-agent 三项真实联调，显式提供 Mihomo v1.19.33，全部通过、无跳过，耗时 138.5 秒。覆盖配对重试、真实系统资源及历史、撤权退出、队列快照恢复去重、双成员 Trojan 传输/用量归属、共享撤销与重新加入凭证轮换，以及原生客户端信任校验和配置刷新。

新增 records/2026-11-02-local-acceptance.md，将本轮证据映射到用户任务，并索引各初版切片的测试和待验收边界。此轮仅更新文档，默认回归最近为 178 项通过。更多协议/客户端、真实 GitHub 回调、云端预算及发布验收仍未据此宣称完成。

## 个人订阅成本与流量记录（2026-11-02）

迁移 0036 为个人订阅增加可空 record，旧记录默认为 null。新增 updateSubscriptionRecord，复用来源记录校验，支持四字段对象或 null 清空。仅所有者及具备 subscriptions:write 和对应资源范围的 Key 可写，当前授权与 revision 在 D1 写事务内检查。配置更新保留记录，记录更新只调整元数据、revision/updated_at 和审计，不改订阅令牌、输入或编排绑定。读取与列表提供私有记录摘要，公开下载不带这些字段。

真实详情页复用 ResourceRecordFields、shadcn 控件和中英文说明，列表显示月度成本/额度。OpenAPI、产品 skill 和订阅文档同步。pnpm check、178 项完整回归和 pnpm build 通过。定向测试覆盖空记录、零金额、非法数值、跨用户/owner 越权拒绝、版本冲突、配置编辑保留、Key 清空与撤权，并比较实际成功下载的完整配置及链接均保持一致。

本地预览已应用 0036。Chrome 验证中文与英文保存、刷新恢复、清空及 390×844 手机操作，无 pageerror；英文弹窗边界为 x=15/y=42、宽360/高760，内部可滚动，截图 palsproxy-subscription-record-mobile-en.png 已检查。首次英文脚本按钮名不完整导致定位超时，修正后通过。测试使用 example.invalid 合成节点，保留“订阅记录验收”前缀夹具，测试结束后退出登录。此轮未修改 Agent，初版整体验收继续。

## 实现入口核对与 Agent 复验（2026-11-02）

核对 Agent managed 上报、Worker 路由及共享契约，修正模块地图、Agent README、用量说明和 API 设计入口中过期的未实现声明。API 文档明确旧 pools/profiles/builds/releases 等规划与当前 /subscriptions 流程的关系，实际调用以实例 OpenAPI 和产品 skill 为准。

PALSPROXY_TEST_WORKER=1 go test -race -count=1 ./... 通过，包含独立 Worker/Go 抓取联调；需要各自夹具的其他 opt-in 测试不因此视为已重跑。pnpm check、177 项完整回归、pnpm build 通过。此次未修改产品运行代码。

发现待补项：来源和服务器已经实现成本/流量记录，个人订阅的真实 subscriptionInputSchema 和页面尚无 record。该设计要求仍需补齐持久化、权限、API、页面和回归，不能据演示判定完成。初版整体目标继续保持未完成。

## 创建回执的资源授权一致性（2026-11-02）

继续审查通用回执读取，来源、分组和服务器创建回执也需检查当前 Key 的资源范围。统一补齐 source/subscription/group/machine/machine_enrollment 对应作用域及资源 ID 校验，与身份有效性和回执读取处于同一 D1 批次。服务器配对回执通过 enrollment 关联实际 machine ID。

新增来源、分组、服务器三类 API 回归，验证授权有效时原请求重试返回 201，保留 allow_create 但清空已有资源范围后返回 409 idempotency_unavailable。pnpm check、177 项完整回归、pnpm build 通过。未修改 Agent，初版其余验收仍按实施计划继续。

## 受限 API Key 自动化闭环与回执撤权（2026-11-02）

新增真实 workerd 自动化流程测试，使用受限 Key 创建手动来源、上传隔离 JavaScript、真实数据试运行、绑定版本创建订阅、幂等重试并下载配置。收回订阅资源授权后，普通读取返回 403；重放原创建请求返回 idempotency_unavailable，所有者会话仍可读取。撤销 Key 后后续请求返回 401。

测试复现并修复历史创建回执缺少当前订阅资源授权检查的问题。回执读取在同一 D1 批次内校验当前 Key 的 subscriptions:write 和资源范围，避免撤权后返回历史订阅元数据。pnpm check、176 项完整回归和 pnpm build 通过，定向 7 项测试通过。构建仍有依赖 use client 指令提示。此轮未修改 Agent，整体初版本地验收继续按实施计划核对。

## Cloudflare 部署准备与配置校验（2026-11-02）

新增独立 wrangler.deploy.example.jsonc，包含实际入口、CompiledWasm、D1、ASSETS、Custom Domain、历史清理 cron 和显式认证/IP/脚本开关。账户/数据库 ID 与域名为待填写示例，实际 wrangler.deploy.jsonc 已忽略。部署文档补齐秘密管理、fetcher/managed 配套、迁移/发布顺序、升级与恢复及云端验收矩阵，修正本地说明中的过期状态。

pnpm check、175 项完整回归、pnpm build 通过。示例配置使用 Wrangler deploy --dry-run 通过，识别 DB/ASSETS/配置变量，gzip 524.53 KiB。实际配置被 Git 忽略而示例可纳入仓库。当前证据覆盖本地打包与配置结构，云端账户/域名/D1、真实 OAuth 回调和云资源预算仍待实测。未提交、推送或部署。

## SS 三种密码组合实际传输（2026-11-02）

新增独立 ss-client 联调，通过真实 Worker 来源/订阅/节点替换 API，将配置交给 Mihomo v1.19.33 客户端并连接本地同版本 SS 服务。AES-128-GCM、AES-256-GCM、ChaCha20-IETF-Poly1305 均完成 16 KiB TCP、512 字节 UDP、错误密码拒绝及正确密码恢复后的配置重载。密码包含空白、冒号、换行和中文。UDP 工具具有最多 8 次重发及 4 秒总超时。跨其他上游实现仍待单独验证。

pnpm check、175 项完整回归、pnpm build 通过，最终特殊字符和 UDP 拒绝联调通过。早期单报文 UDP 测试发生一次超时，定位运行未复现，测试改用明确的有界重发后通过，未归因为已证实的产品缺陷。临时监听、客户端和服务端退出并清理。客户端矩阵与开发命令同步。未提交、推送或部署。

## 原生 Mihomo 实际传输与刷新（2026-11-02）

托管联调可通过 PALSPROXY_MIHOMO_BIN 加入真实客户端。测试先校验官方 v1.19.33 二进制摘要，再将公开订阅下载结果加载到回环监听的 Mihomo，保留输出节点/分组/规则，配置隔离监听与测试 CA。默认信任拒绝新生成的自签证书，显式信任后通过 HTTP CONNECT 转发 16 KiB，并在对应成员流量中确认。共享撤销后旧客户端拒绝，重新分享后旧凭证仍拒绝，通过控制 API 加载刷新配置后成功，机器撤权后连接失败。测试耗时约 100 秒，隔离进程和文件完成清理。

pnpm check、175 项完整回归和 pnpm build 通过。辅助代码类型检查发现 socket 数据可为字符串，已补兼容并通过检查。客户端矩阵新增已验证边界，README、Agent README 与开发文档移除过期的未实现说明。SS 密码组合的实际连接及其他客户端组合仍需继续验证。未提交、推送或部署。

## CPU/内存历史查询与交互曲线（2026-11-02）

迁移 0035 将接受的心跳资源与心跳/序号原子写入历史，记录 Agent 采样时间和面板接收时间。新增 getResourceHistory，所有者与当前 Key 范围同事务校验，按接收时间查询最多 24 小时，定时有界清理。旧报告保留未知值。详情页复用 Recharts 与现有时间控件，提供双曲线切换、Tooltip、Brush、采样表，重启/序号缺失/时间缺口断线。API、OpenAPI、capabilities、用户 skill 和双语文案同步。

pnpm check、175 项完整回归、pnpm build 通过。真实 D1 测试覆盖接受/重复/乱序、缺失资源、跨成员及当前 Key 范围、过期清理、历史写入冲突后的心跳与序号回滚。真实 Go→workerd 联调确认资源进入历史查询并继续验证撤权退出。Chrome 验证合成曲线、图例切换、6 条采样、键盘 Brush 和英文 390×844 布局，截图 palsproxy-resource-history-mobile.png 已检查。人工预览已应用 0035，测试机器撤销并退出账号。未提交、推送或部署。

## 系统资源当前采样与页面（2026-11-02）

Agent 采用 gopsutil 采集可见系统 CPU 差分与内存，Reporter 串行保存独立基线。首次/失败/计数回退/长间隔 CPU 为未知，内存独立采集，总量与可用量使用十进制字符串。heartbeat.resources 为可选扩展，兼容旧报告。机器详情新增双语系统资源卡片，显示百分比、采样间隔、GiB 总量与可用量，过期或未来样本隐藏数值。历史 CPU/内存曲线仍待接入。

pnpm check、174 项完整回归、pnpm build、go test -race ./... 通过。真实 Go→workerd 验证资源上报与撤权，本机真实内存及两次 CPU 读取通过，Linux amd64 CGO=0 交叉编译通过。Chrome 验证合成指标、中英文、390×844 布局及过期隐藏，截图 palsproxy-resources-mobile.png 已检查。初次浏览器标题定位受帮助按钮影响，已将按钮移到标题旁并重跑通过。测试机器已撤销。未提交、推送或部署。

## 慢网反馈与回执丢失验收（2026-11-02）

修复 API 客户端在读取响应正文时取消/超时的错误分类，统一返回 network_error，保留真实 JSON/契约异常的 invalid_response。新增 web/test API 回归并纳入默认测试。可重跑浏览器脚本使用本地固定 owner，控制来源响应延迟、列表失败以及服务端完成创建后的回执丢失。

pnpm check、173 项完整回归和 pnpm build 通过。真实 Chrome 验证延迟下页面框架/骨架、列表手动重试、提交期间按钮禁用，以及丢失回执后复用同一个 Idempotency-Key 并返回相同订阅 ID，无 pageerror。浏览器脚本首次使用缓存列表过早查找新来源，已等待真实刷新响应并复跑通过。夹具保留在本地，测试后退出。未提交、推送或部署。

## Agent 队列备份与恢复重放（2026-11-02）

新增 backup-usage 命令，复用 managed 配置及登记身份校验队列绑定，要求源库已存在并已释放进程锁。Queue.Backup 通过 bbolt 只读事务写入全新 0600 文件，验证私有父目录，执行文件和目录同步，失败清理本次文件。快照保留待发批次、采样缺口和机器绑定。恢复说明补齐身份/证书配套、单实例启动、过期批次及快照后的数据范围。

go test -race ./...、pnpm check、170 项完整回归和 pnpm build 通过。命令测试覆盖缺失源拒绝、运行中队列锁、成功备份与重复目标拒绝。队列测试覆盖权限、绑定、批次时间和缺口。真实 Go→Worker HTTP 联调在原批次确认后恢复快照重放，最终仅 1 个批次，精确累计值 9007199254740993/42 保持一致。最终快照实现再次通过该联调。首次写入因工作目录错误未创建文件，已修正后验证。未提交、推送或部署。

## 本地 D1 备份恢复验收（2026-11-02）

新增 db:backup:local 命令，使用 SQLite 一致性快照保存数据库与 SHA-256 清单。创建独立 0700 备份目录和 0600 文件，验证完整性/外键，恢复只创建新目标文件。开发文档和文档索引补齐操作流程、密钥单独保管、持久化路径映射和快照时点说明。

pnpm check、170 项完整回归、pnpm build 通过。正式 CLI 将运行中的临时 D1 备份并恢复到另一 Miniflare 持久化目录，验证来源/模板解密、有效订阅下载、旧 Key/已注销会话/重置前链接拒绝，重复目标及被修改的校验值拒绝。备份文件中的测试连接密码保持密文。覆盖本地 D1，Agent 状态与云端备份仍需各自流程。恢复较早快照需补齐快照之后的撤销操作。未提交、推送或部署。

## 本地 JavaScript 调试入口（2026-11-02）

新增 script:check 命令与可上传 recipe.js 样例，复用线上 QuickJS 执行器、安全上下文与 RecipePlan 校验。独立子进程设 10 秒超时，输出稳定 JSON 和错误码。模板/脚本本地工具共用有界文件读取及安全样例转换，按 UTF-8 流解码处理跨块文本，取消时清理子进程。开发文档和用户 skill 同步本地→上传→真实试运行→固定版本绑定流程。

pnpm check、169 项完整回归、pnpm build 通过。新增测试覆盖合法 async 脚本、死循环、未决 Promise、宿主能力拒绝、异常与凭证字段脱敏，以及 400 个中文节点跨块往返。原有模板 CLI 测试继续通过。未提交、推送或部署。

## 脚本固定版本订阅绑定（2026-11-02）

迁移 0034 扩展本人编排版本引用至脚本，API 继续使用 template 字段。保存与试运行、下载共同调用 compileStoredRecipe，沿用编排/来源授权。下载先确定所用来源并准入，再按获准节点重新执行编排与可信渲染，最终使用记录和节点数按实际输出计算。网页可选择 JSON 模板或 JavaScript、明确升级固定版本及解除绑定。执行开关关闭时绑定脚本的订阅返回不可执行状态。OpenAPI、用户 skill 与订阅说明同步。

pnpm check、166 项完整回归、pnpm build 通过，最终 OpenAPI 修改后脚本绑定定向测试通过。真实 Worker API 验证固定版本、上传不升级、主动升级、解除绑定、来源撤销和跨成员拒绝。原生 Mihomo 接受默认/模板/完整脚本及脚本 IP 裁剪配置。人工预览已应用 0034，真实 Chrome 验证选择脚本版本、升级、解除绑定、同一链接下载和英文移动端布局。测试后退出。初版其余缺口与本地脚本 SDK 继续推进。未提交、推送或部署。

## 脚本并发保护与真实试运行（2026-11-02）

执行器每个 Worker 实例同时运行 1 个脚本，忙碌返回可重试错误，所有结束路径释放名额。真实 workerd 验证 8 次同时调用的准入、死循环失败和后续恢复。新增 Workers 入口静态打包 WASM，SCRIPT_EXECUTION_ENABLED 控制注入，本地预览显式开启，生产默认关闭。capabilities 按运行状态报告 SDK v1。公开 previewRecipeVersion 接入保存的 async build 脚本，沿用来源/编排权限和返回前复核，保留节点改名，稳定映射执行失败与忙碌错误。网页支持脚本输入选择/试运行和中英文错误提示，OpenAPI 与用户 skill 同步。

pnpm check、165 项完整回归、pnpm build、Worker dry-run 打包通过，最终文案/OpenAPI 修改后三项定向 API 测试再次通过。真实 Chrome 经正式登录与 API 上传双版本脚本，验证真实来源试运行、输出脱敏、清空/版本重置及英文 390×844 布局，截图 palsproxy-script-preview-mobile.png 已检查。8788 的 capabilities 已报告 SDK v1，测试后退出账号。脚本订阅绑定、本地脚本 SDK 和其余初版缺口继续推进。未提交、推送或部署。

## 脚本内存失败清理修复（2026-11-02）

根因定位：QuickJS 包装器执行 Promise 作业时可额外创建上下文，成功作业分支也会发生，runtime.dispose 不自动释放这些对象。适配器现在通过实例级公开 newContext 方法跟踪本次所有上下文，释放仍存活对象后再释放 runtime，不依赖私有字段、不修改全局对象。恢复堆设置 8 MiB；不再依靠调低阈值或更换引擎。未使用的 NG 对照依赖已删除。

Node 内存耗尽返回正常 script_failed；真实 workerd 连续 5 轮异步内存耗尽及随后合法 build 均通过，原清理断言不再复现。最终独立资源/编排探针复跑无 Aborted 或外部强杀；pnpm check、164 项回归、pnpm build 通过。历史清理阻塞已解决；并发容量、完整业务接入和其他开放条件仍未全部满足，执行 API 保持关闭。详见 records/2026-11-02-script-engine-evaluation.md。未提交、推送或部署。

## QuickJS 内部异步编排与清理缺口（2026-11-02）

新增内部 recipe-quickjs 适配器：独立有界 WASM、受限模块加载、安全节点摘要、async build/Promise 作业预算、序列化前捕获函数、输出字节限制及授权引用验证。未接业务 API。扩展正则/toJSON/排序回调原生长操作探针全部可中断；12 项编排预期覆盖成功、越权/模块/输出拒绝、未决 Promise 和每次失败后的新实例恢复。

发现新的未通过闸门：async 模块内存耗尽后的 runtime.dispose 触发底层 GC 断言。映射为 script_runtime_failed，探针结果明确 production_ready=false；不能把错误映射或随后新实例成功当作正常释放证明。需解决异常释放/底层日志并验证完整适配器在 workerd 的语义后才可开放。详见 records/2026-11-02-script-engine-evaluation.md。

pnpm check、164 项完整回归、pnpm build 通过；独立探针按上述已知失败预期完成，不代表脚本安全验收通过。未提交、推送或部署。

## QuickJS 本地资源边界候选验证（2026-11-02）

新增独立诊断：固定源码、逐场景独立进程组、外部 10 秒看门狗。QuickJS 0.32.0 开发依赖，单独 WASM memory 最大 32 MiB，堆设置 8 MiB、栈 128 KiB、中断计数和 Promise 作业预算；不连接上传执行 API。Node 正常执行/宿主能力缺失、同步死循环、内存耗尽、递归、Promise 链和失败后恢复均通过。真实 workerd 的正常/死循环/内存场景同样通过，最大观测内存 32,047,104 字节，未触发外部强杀。上游内存统计低估说明和证据见 records/2026-11-02-script-engine-evaluation.md。

pnpm check、164 项完整回归、pnpm build 通过，格式化后独立资源探针复跑通过。诊断不纳入默认测试，不表示完整脚本运行器已交付；ES module/async build、原生长操作、输出序列化、并发容量与业务接入仍待完成。原 Worker Loader 本地失败事实保留；生产与预览执行开关未变。未提交、推送或部署。

## 本地 JSON 模板调试入口（2026-11-02）

新增 template:check 命令与安全 context.json 样例，读取有界 JSON 文件，复用线上 compileTemplate 返回 local-preview 的 plan/settings。仅接受节点引用、名称、协议，不读取或输出连接凭证，不导入用户代码、不联网、不上传或自动应用。错误只输出稳定码；文档和用户 skill 说明离线→上传→真实试运行→明确绑定流程。

pnpm check、164 项完整回归、pnpm build 通过；格式化后定向两项测试再次通过。覆盖合法编译、凭证字段拒绝、重复身份拒绝、代码文本拒绝、超大文件及错误不回显输入。此次补齐 JSON 模板离线入口，不代表用户 JS 隔离或完整本地 SDK 完成；脚本 CPU/内存闸门继续保留。未提交、推送或部署。

## 订阅固定模板绑定与网页选择（2026-11-02）

迁移 0033 为订阅保存本人 JSON 模板的固定版本，并用触发器检查归属、类型与版本存在。创建/更新支持 template 对象；更新省略保留、null 解除。保存验证当前输入与编排权限，下载按实际模板选中来源预留名额，在裁剪后重新渲染；显式引用来源缺失失败。上传新版本不改变已绑定订阅。OpenAPI、使用 skill 和订阅文档同步。真实编辑页使用现有组件，按需展开分页模板列表，可选择最新版本升级或恢复内置合并，默认流程无需模板；中英文提示解释版本固定规则。

pnpm check、162 项完整回归、pnpm build 通过；原生 Mihomo 本地集成接受默认、模板及 IP 裁剪后的配置。真实 Chrome 通过正式登录/API 创建版本 1 绑定，在页面升级到版本 2、保存、解除绑定，核对同一链接分别输出模板端口 7891 和默认端口 7890；英文 390×844 弹窗无横向溢出、无 pageerror。独立人工预览数据库已应用 0033，8788 可访问。浏览器夹具初次因旧按钮文案定位失败，已将按钮更新为“编辑订阅”并重跑通过。没有代理网络连通测试或脚本隔离验收；脚本执行仍关闭。未提交、推送或部署。

## 模板网页真实数据试运行（2026-11-02）

模板版本详情新增来源分页选择、最多 50 个全部必选来源、试运行/清空、等待与错误反馈；结果显示名称化的组成员/规则和基础设置，说明不含凭证、不检查名额、不改变订阅。输入变更清除结果，版本切换重建状态，仅模板显示控件，脚本执行保持关闭。中英文及错误映射同步。

pnpm check、160 项完整回归、pnpm build 通过。真实 Chrome 经正式登录/API 创建两版 JSON 模板与虚构来源，完成网页运行；验证节点/组/规则数量、结果无连接主机/密码、清空与版本切换后无旧预览、英文 390×844 无横向溢出和 pageerror。截图 palsproxy-template-preview-mobile.png 已检查；保留合成输入/模板供人工预览，已退出。此闭环不证明真实代理连通，也未完成模板订阅绑定或脚本 CPU/内存闸门。未提交、推送或部署。

## 模板真实输入试运行 API（2026-11-02）

新增 previewRecipeVersion（POST /recipes/{id}/versions/{version}/preview），读取已保存 JSON 模板和当前授权来源，返回安全节点、组、规则、基础设置与省略原因。最大 256 KiB，无连接地址/密码，无 IP 准入或订阅写入，distribution_checked=false。返回前同一 D1 batch 重验编排、来源版本/访问、当前 Key scope/范围及自建节点 guard。脚本明确返回 recipe_execution_unavailable，不绕过执行限制。OpenAPI/capabilities/skill 同步。

pnpm check、160 项完整回归、pnpm build 通过；补充 OpenAPI 请求体与附加 sources:read 声明后两项定向测试再次通过。测试使用正式来源上传/加密存储及本地 D1，验证脱敏、零名额/订阅副作用、来源版本变化与当前 Key scope 撤销后拒绝返回、脚本拒绝，并通过实际 Hono HTTP 路由比对预览结果。网页输入选择/试运行展示、公开接口的浏览器闭环及订阅绑定仍待接入。未提交、推送或部署。

## 结构化 JSON 模板可信渲染（2026-11-02）

新增 recipeTemplateSchema 与 compileTemplate/renderTemplateMihomo：基础端口/局域网/日志设置、select 组、结构化节点展开和 DOMAIN/DOMAIN-SUFFIX/MATCH 规则。节点只从传入的当前授权集合解析；指定来源缺失报错，全局节点裁剪后重建引用；原始连接/providers/未支持字段拒绝，无代码求值。复用草案循环/引用校验和可信凭证输出，不改变默认渲染行为。

pnpm check、158 项完整回归、pnpm build 通过；合成模板示例实际校验通过。新增测试覆盖真实 YAML 结构、参数生效、稳定名称、节点裁剪、缺失指定来源、字段注入、重复成员去重和循环组。此为纯逻辑基础，未接公开真实数据试运行或订阅绑定，不代表全部 Mihomo 字段支持。详见 subscription-engine.md 与 examples/template.json。未提交、推送或部署。

## 真实编排只读页面（2026-11-02）

工作台新增“模板与脚本”，个人列表、分页/刷新、脚本/模板类型和已保存状态；详情读取固定版本，前后切换历史，按需加载现有 highlight.js 只读高亮。页面也懒加载；使用现有组件/查询错误重试，中英文和 Intl 格式齐备。无上传表单或在线编辑，说明 API 上传和未开放执行/真实数据试运行/订阅绑定。

pnpm check、156 项回归、pnpm build 通过。真实 Chrome 经正式登录/API 创建两个合成版本，验证默认最新版本、前后切换、语法高亮、HTML 片段仅展示不执行、无编辑控件；390×844 英文弹窗无横向溢出，无 pageerror。截图 palsproxy-recipe-library-mobile.png 已检查，测试后退出；保留合成草稿用于人工预览。未提交、推送或部署。

## 编排公开 API 与 Key 页面接入（2026-11-02）

开放 listRecipes/createRecipe/appendRecipeVersion/getRecipeVersion，新增 recipes:read/write 和 recipes.existing_ids/allow_create。列表仅返回个人最新版本摘要；读取指定版本含正文；两个 POST 返回 201，需 Idempotency-Key，追加需 If-Match。OpenAPI 请求/响应、版本路径参数、权限与头部同步，skill 说明只保存、不执行，script_sdk_versions 仍为空。API Key 页面提供双语编排权限、资源选择和创建开关。

pnpm check、156 项完整回归、pnpm build 通过。真实 Worker HTTP 验证创建/读取/追加/重试、跨用户拒绝、Key 范围撤销和 OpenAPI。人工预览已应用 0031/0032；真实 Chrome 经正式登录上传并读取个人草稿，验证 Key 创建表单的编排权限、选中资源和创建开关，无 pageerror/模态框横向溢出；未提交创建 Key。保留一个无凭证合成草稿，已退出登录。编排独立只读页面、执行/预览及订阅绑定仍待接入。未提交、推送或部署。

## 编排上传应用服务与幂等（2026-11-02）

新增 recipe-upload 共享契约与内部 RecipeService，支持 JS 脚本/JSON 对象模板、64 KiB UTF-8 正文、SDK/target 固定标识及 stored 状态。create/append/read 复用加密存储，按 owner/id/version 绑定密文；追加不改变类型。迁移 0032 接入加密回执，正文摘要使用 HMAC，重试与版本提交原子，回放重新校验当前凭证与 Key 范围。只写 Key 不可读正文。

pnpm check、155 项完整回归、pnpm build 通过。新增测试覆盖并发同键只创建一次、不同内容同键冲突、追加重试、历史保留、类型/UTF-8 长度/格式拒绝、正文无明文、会话/Key 撤权后不能回放、上传不执行且不创建订阅。公开 API/OpenAPI/skill/Key schema 和只读页面尚未接入；上传成功不等于模板语义有效或脚本可执行。人工预览未迁移，未提交、推送或部署。

## 个人编排不可变版本存储（2026-11-02）

迁移 0031 与内部 RecipeRepository 保存个人 script/template 资源和加密版本正文，创建/追加与审计原子提交，当前 revision 防止并发覆盖，数据库触发器禁止修改/删除历史版本。读写同批复核成员和凭证，Key 复核当前 scope/资源范围，创建后原子授予新资源范围。公开 Key schema 尚未开放 recipes scope，API/上传服务/页面待接入，存储层不解析或执行代码。

pnpm check、152 项完整回归、pnpm build 通过。定向真实 D1 测试覆盖并发追加只成功一次、旧版本保留与密文上下文、历史更新/删除拒绝、跨成员和 owner 无权读取他人私有代码、会话撤销、Key scope/范围收回、失败事务不留下额外审计/版本。人工预览尚未应用 0031；未提交、推送或部署。

## 脚本本地 CPU 闸门失败（2026-11-02）

新增独立进程组资源探针，启动上限 10 秒、就绪后看门狗 4 秒、输出有界；只运行固定死循环测试，不对外接收脚本。实测本地 workerd 的 50 ms CPU 配置和适配器 2 秒等待未能中断同步循环，最终外部 SIGKILL 清理测试进程组，探针退出 1。没有接触人工预览。此失败是当前本地执行限制的证据，不等于云限额失败；不能将此前异步超时测试当 CPU/内存隔离验收。

脚本执行 API 保持未开放。开发文档记录诊断命令、失败含义和下一步；CPU/内存边界仍需可强制终止的本地执行方案或单独云验收。普通功能 pnpm check、150 项回归、pnpm build 通过，不包含该失败探针，不能据此覆盖它。模板版本持久化和只读展示等独立工作可以继续。未提交、推送或部署。

## Worker Loader 脚本隔离适配器（2026-11-02）

新增内部 recipe-script 适配器：独立 Dynamic Worker、每次新实例、无父绑定、禁出站网络；安全节点输入、ES module 默认 async build、结果经草案/当前节点引用校验。源码 64 KiB、输入/结果各 256 KiB，配置 CPU 50 ms/零子请求和外层 2 秒等待预算，异常只返回稳定码。未接公开 API、capabilities 或正式部署绑定。

pnpm check、150 项完整回归、pnpm build 通过。真实本地 workerd 测试验证异步脚本、父绑定/连接秘密不可见、fetch 拒绝、跨运行状态隔离、异常脱敏、超大输出拒绝、异步等待超时和未知节点拒绝。尚未验证同步死循环抢占、内存耗尽、取消后资源回收及云端限额，不能视为不可信用户执行服务已完成；边界与官方依据见 subscription-engine.md。未提交、推送或部署。

## 编排草案与可信输出器基础（2026-11-02）

新增 SDK v1 clash-meta 草案契约、安全节点投影与引用验证，可信输出器接受可选草案，支持节点过滤/排序/改名、select 组和 DOMAIN/DOMAIN-SUFFIX/MATCH 规则。草案拒绝连接字段与原始 provider；未知或已撤销节点、循环组、空组、重复引用和错误兜底顺序失败关闭。规则目标由可信引用生成，节点展示名过滤逗号，避免破坏规则字段边界。保留原有默认编排行为。

pnpm check、148 项完整回归、pnpm build 与虚构数据本地示例通过；初次测试发现新增 Node 导出缺少 .ts 后缀，已修正并完整复跑。新增测试覆盖安全投影、凭证保留、排序改名、撤销、连接字段注入、规则注入和循环。详见 subscription-engine.md。尚未接 API/版本持久化、模板绑定、隔离 JS、网页预览和订阅分发；不新增 capabilities，不把纯逻辑校验当授权或沙箱。未提交、推送或部署。

## 代理辅助的真实 Worker DNS 成功联调（2026-11-02）

新增可复跑的 apps/worker/test/integration/dns-live.ts。隔离临时 D1 + 真实 workerd，经公开 API 创建/配对机器、创建 example.com 节点并调用检查接口；测试运行时 outboundService 只允许固定解析器的 example.com A/AAAA，curl 通过显式本地代理转发真实查询。两种结果均 resolved、有记录且无错误，响应契约和 no-store 通过。未模拟解析内容，未改变应用解析器，也未修改人工预览或远端资源。

真实联调通过，pnpm check、146 项完整回归、pnpm build 通过。命令及网络依赖见 development.md；无环境变量时该公网专项测试跳过。此证据覆盖代理辅助的 Worker API 成功路径，人工预览直连问题及浏览器成功分支尚未解决，不等于完整部署验收。

## DNS 域名失败路径与英文手机验证（2026-11-02）

真实 Chrome 经正式登录及机器/节点 API 创建 example.com 节点，点击检查解析，公开 API 返回 DNS 模式，A/AAAA 分别为 resolver_failed；页面正确展示两类失败与检查时间。切换 English 并在 390×844 下重新检查，失败提示完整可读，模态框无横向溢出且无 pageerror。截图 palsproxy-dns-mobile-en.png 已人工检查；测试后撤销机器凭证并退出。此结果证明错误分支端到端，不证明真实解析成功。

网络对比：本机直连 cloudflare-dns.com TLS 连接被重置（curl 35、HTTP 000）；显式使用既有本地代理 http://127.0.0.1:10808 得到 HTTP 200。未改变应用解析器或公共 DNS 配置，也未重启人工预览。下一步在隔离本地 Worker 测试环境接代理出站，验证实际域名成功结果；不把宿主进程的 HTTPS_PROXY 直接等同于 workerd 出站代理。仅验证及文档更新，未重复运行未变化代码的完整测试。

## 节点 DNS 检查界面（2026-11-02）

服务器详情的节点卡片新增“检查解析”，使用现成 Button、Badge、HelpTip 和统一错误反馈，调用真实 DNS API。分别展示 A/AAAA 状态、地址记录 TTL、解析失败原因、检查时间；IP 直连明确无需 DNS。文案同步中英文，说明解析结果不证明端口、证书或代理健康。节点版本变化后重置检查组件，返回版本不匹配时拒绝展示，重复检查期间隐藏上次结果。

pnpm check、146 项完整回归、pnpm build 通过。真实 Chrome 经正式登录、创建/配对测试机器及节点，在节点卡片点击按钮，确认真实 API 返回的 192.0.2.10 直连说明，无 pageerror；测试后撤销机器凭证并退出。域名分支的浏览器端到端、英文/移动端专项验证仍待补充；自动 DNS 管理、签发续期和公网连通探测尚未完成。未提交、推送或部署。

## 节点 DNS 检查 API 与真实解析器验证（2026-11-02）

新增 POST /machines/{id}/nodes/{nodeId}/dns-check，仅接受 {}，查询当前授权节点已保存的 server；机器所有者和具备 machines:read/机器范围的 Key 可用。查询前后复核授权及节点版本，变更则拒绝返回旧结果；每成员 12 次/分钟、4 KiB 请求上限和 no-store。IP 地址返回 literal 模式且不发 DoH；DNS 模式分别返回 A/AAAA 状态。OpenAPI、capabilities 和 skill 同步。

pnpm check、146 项回归与 pnpm build 通过。测试覆盖模拟解析器响应、正式 API 的 IP 分支、跨用户拒绝、Key 范围收回、拒绝任意目标及检查期间配置变化。另经本地代理实际调用 DNSResolver 查询 example.com，A/AAAA 各返回 2 条记录，验证适配器兼容性；不是公开 API 到浏览器的完整真实解析验收。页面、期望入站 IP 比较和节点连通验证仍待实现。未提交、推送或部署。

## DNS 检查适配器基础（2026-11-02）

新增固定 Cloudflare JSON DoH 适配器，独立查询 A/AAAA；5 秒超时、64 KiB 上限、禁用 HTTP 重定向，仅接受 DNS 名称。校验问题和返回别名链，拒绝截断、循环、矛盾别名或无关地址；区分无记录、NXDOMAIN 与失败。IPv6 规范化去重，保留地址记录 TTL；不连接解析结果，不把解析成功视为节点健康。官方协议来源已链接在 agent-usage.md。

pnpm check、144 项完整回归和 pnpm build 通过。随后补充 IPv6 成功/去重用例，3 项 DNS 定向测试及类型检查再次通过；完整套件未重复。当前只有模拟解析器测试，真实公网解析、授权 API 和页面尚未接入。未提交、推送、部署或修改人工预览数据。

## 服务器内证书展示与到期验证（2026-11-02）

服务器详情的“域名与已加载证书”接真实查询，展示节点名称、校验域名、指纹、有效期、system/local 信任类型，分别标识上报状态与日期状态。双语说明不把 Agent 报告当公网探测，本地 CA 不代表客户端信任；没有私钥/路径。观测计时和可见时刷新提取为 hook，与在线观测共用，切回前台更新本地时钟。

pnpm check、142 项回归和 pnpm build 通过。真实 Chrome 经正式 API 上报合成证书元数据，确认指纹/本地 CA 提示、模拟时间推进后证书过期和上报过期分别发生，无 pageerror/横向溢出。截图 palsproxy-certificates-ui.png 已检查，测试机器已撤销凭证并退出。此 UI 测试不是证书签发或公网握手证明；移动端/英文尚待专项验证。DNS 解析、自动签发/续期仍未接入。未提交、推送或部署。

## 证书观测授权查询（2026-11-02）

新增 GET /machines/{id}/certificates，复核所有者、当前 Key scope/机器范围后返回最多 100 个未归档节点的版本与匹配证书元数据。observation_state 独立表达上报新鲜度/配置匹配，validity 只表达叶证书日期；未上报或节点版本不匹配返回 null/unknown。返回 valid_until 供前端及时失效，不暴露成员明细、PEM、私钥或路径。OpenAPI、capabilities 与 skill 已同步，页面仍待接入。

pnpm check、142 项完整回归及 pnpm build 通过。测试覆盖正式上报后读取、未上报未知、过期证书与过期上报并存、跨用户拒绝、Key 范围收回和 no-store。未提交、推送、部署或修改人工预览数据库。

## Agent 证书状态上报与真实 TLS 核对（2026-11-02）

在线快照节点扩展可选 certificate，严格限定叶证书指纹/域名/有效期/信任库，拒绝私钥等额外字段及采样时已无效证书。Go 托管循环从成功应用的 Fleet 元数据填充全部节点证书，缺项停止；服务端沿用同事务心跳、版本、成员完整性与机器凭证校验。旧 Agent 可不携带该字段，缺失不表示有效。OpenAPI 使用共享契约自动包含字段。读取接口和面板展示仍待接入。

Go 全套竞态测试、pnpm check、142 项回归和 pnpm build 通过。真实 CLI/Worker 联调约 97 秒通过：数据库收到的指纹与本地实际 TLS 监听证书一致，随后代理传输、分享收回/恢复、换密和机器撤销链路正常。该证明仅覆盖本地测试证书与监听，不是产品已具备公网证书探测。未提交、推送、部署或改动人工预览数据库。

## Agent 已应用证书元数据基础（2026-11-02）

本机证书 Resolve 在完整校验成功后生成叶证书指纹、名称、有效期和 system/local 信任库类型，不包含 PEM、私钥或路径。Fleet 在配置整组应用成功后保存元数据，停止/失败清空，读取返回独立副本。它证明配置加载状态，不是公网监听端握手，也不等于本地 CA 被普通客户端信任。尚未接 Agent 上报、面板查询和展示；DNS 与自动签发仍待实现。

Go 全套 go test -race ./... 通过；新增失败清空断言后 core/control 竞态测试再次通过。pnpm check、141 项回归与 pnpm build 通过。测试校验叶证书指纹/有效期、元数据不含证书私钥、调用者不能修改 Fleet 状态及失败清空。未提交、推送、部署或修改人工预览数据库。

## 在线历史 Recharts 页面（2026-11-02）

服务器详情接入整机/当前节点在线观测历史，支持 1/6/24 小时、手动刷新、悬停、Brush 和人数采样表。历史点保留 0/null 区别，boot、已应用版本变化及超过 90 秒的缺口插入断点，不将历史称为当前在线。图表懒加载、双语标签，时间范围逻辑提取为共用组件供流量和在线历史复用。

pnpm check、141 项回归和 pnpm build 通过。真实 Chrome 通过正式心跳/在线 API 提交三次合成采样，验证整机和节点切换、1/0/1 人数表、图表渲染、无 pageerror/横向溢出。截图 palsproxy-presence-history-ui.png 已检查，测试机器凭证已撤销并退出。此验证不是实际公网在线人数证明；历史图的移动端/英文与重启/缺口交互仍需专项浏览器验证。未提交、推送或部署，其他首版模块继续推进。

## 停机机器在线历史定时清理（2026-11-02）

Worker 增加 scheduled 入口，wrangler 声明每 5 分钟触发；按实际执行时间清理全部机器超过 24 小时的在线汇总，每批 1000、每次最多 10000，保留期内和恰在边界上的记录不删，积压留待后续轮次。0030 增加表达式索引并已应用独立本地预览。当前在线快照与流量统计不在删除范围。

pnpm check、141 项完整回归、pnpm check:worker（含前端构建与 Worker dry-run）通过。隔离 D1 测试验证 10005 条过期记录分轮删除、边界保留、重复清理和直接调用导出 scheduled 后继续清理，当前快照保留。尚未验证线上 cron 实际触发；本地默认不会按墙钟自动执行。未提交、推送或部署。在线历史曲线仍待接入，初版整体未完成。

## 在线历史查询 API（2026-11-02）

新增 GET /machines/{id}/presence/history，支持整机去重人数和可选节点人数，按 from/to 查询最长 24 小时。读取事务复核所有者、Key scope/机器范围与节点归属；查询总是排除当前时间 24 小时之前的旧记录。节点在样本中缺失返回 null，不填零；响应仅含人数和采样元数据，不含成员身份或 IP。超出 20000 候选样本明确拒绝，OpenAPI、capabilities、skill 同步。

pnpm check、140 项完整回归和 pnpm build 通过。定向测试覆盖真实接收后整机/节点读取、错误节点、跨用户拒绝、Key 范围撤销、逻辑保留窗口和 no-store。新增模块已格式化并重新类型检查。历史曲线与停机机器定时清理仍待接入。未提交、推送或部署。

## 在线人数历史聚合存储（2026-11-02）

0029 增加机器在线历史汇总，接收在线快照时在同一事务记录每节点人数与整机成员并集人数；仅计 active_ips>0 的核心观测成员，不把 IP 数当设备数，也不把各节点人数相加。历史不含成员身份或 IP，机器/boot/sequence 去重；零观测有效记录为零，失败或过期不上报虚构零值。成功接收时清理该机器超过 24 小时记录；停机机器的定时物理清理仍待实现。

pnpm check、140 项完整回归和 pnpm build 通过。补充保留期断言后定向在线测试再次通过并重新类型检查；覆盖跨节点去重、零节点、重复上报、冲突回滚及历史清理。0029 已应用独立本地预览；历史查询和曲线尚未接入，不声明在线历史已对用户可用。未提交、推送或部署。

## 监控图表移动端与键盘验收（2026-11-02）

真实 Chrome 使用正式 API 合成样本，验证时间范围从 1 小时改为 6 小时后重新查询、鼠标拖动 Brush 和左右方向键移动区间、语言切换为英文、390px 手机宽度图表/精确采样表显示及弹窗无横向溢出。截图 palsproxy-machine-traffic-mobile-en.png 已检查。初次脚本误用语言控件名称导致超时，修正后完整通过；测试机器均撤销凭证并退出会话。测试不代表真实公网流量或触屏手势验收。

图表容器改为 group 而非 img，避免将交互内容当作单张静态图；Brush 补中英文无障碍标签。pnpm check、139 项完整回归、pnpm build 通过。既有图表功能仍待在线历史、CPU/内存和探测数据扩展，初版整体未完成。未提交、推送或部署。

## 真实流量 Recharts 页面（2026-11-02）

服务器详情接入真实流量查询：现有节点选择、1/6/24 小时时间范围、手动刷新、上传/下载显隐、Tooltip、Brush 与精确字节采样表。Recharts 懒加载，shadcn 控件，中英文文案；区间速率近似显示，跨 epoch 与缺口不连线，不把旧数据标成实时。范围过大给出缩短范围的双语提示。归档节点历史目前仅 API 可查，选择器仍取当前节点。

pnpm check、139 项完整回归、pnpm build 通过。真实 Chrome 经正式 API 创建合成流量采样，验证图表渲染、精确表格与上传显隐，无 pageerror/弹窗横向溢出；截图 palsproxy-machine-traffic-ui.png。检查截图后增加 Y 轴上沿留白，再次类型检查、构建和浏览器验证通过；仅展示样式调整未重复整套回归。测试机器凭证已撤销，未实际代理传输。英文/移动端、拖动与键盘读数仍需专项浏览器验证；CPU/内存、在线历史和探测耗时曲线尚未实现。未提交、推送或部署。

## 节点真实流量查询 API（2026-11-02）

新增 GET /machines/{id}/traffic（node_id/from/to），服务端复核当前所有者、Key scope/机器范围及节点归属。最多 24 小时，读取窗口前基线，用实际采样生成区间增量，返回纳秒时长和缺失原因；累计字节使用 BigInt。超过 2000 批次或 8 MiB 原始数据明确返回范围过大，不静默截断。OpenAPI、capabilities 与 skill 操作说明同步，真实 Recharts 页面尚未接入。

pnpm check、139 项完整回归及 pnpm build 通过。定向测试覆盖窗口前基线、精确增量、当前 Key 范围收回、跨用户拒绝、缺失查询参数、采样上限及 no-store。未提交、推送、部署或改动人工预览数据。

## 真实流量时间区间计算基础（2026-11-02）

新增内部 trafficSeries，按节点/运行周期和实际采样时间排序累计批次，BigInt 计算相邻区间增量与纳秒时长。重复样本去重；首样本、运行周期切换、超过 90 秒缺口、同时间冲突、计数回退与成员/版本不一致不生成虚构速率。查询边界基线、数据量限制和 API/图表仍待接入，不声明真实监控曲线已完成。

pnpm check、138 项回归和 pnpm build 通过。新增测试覆盖乱序/重复、超过 Number 精度的计数、纳秒差值、缺口后恢复、运行周期切换与冲突。文档明确区间平均速率与瞬时速率的区别；未提交、推送、部署或改动本地预览数据库。

## 在线观测页面与本地浏览器验证（2026-11-02）

服务器详情加入 MachinePresence，复用表格、Badge、HelpTip、Pager 与查询状态；中英文说明明确活跃 IP 不等于设备数、回环连接不在采样范围、零不能证明离线。页面每 30 秒在可见时刷新；接口增加 valid_until（采样与心跳有效期的较早者），页面到期隐藏计数并显示过期状态。刷新返回第一页，过期不显示下一页入口。

pnpm check、136 项回归、pnpm build 通过。0028 已应用 8788 独立本地预览。真实 Chrome 通过正式 API 创建/配对测试机器，提交合成心跳与在线快照，验证显示 3 个观测 IP、模拟时间推进 91 秒后计数隐藏、无页面异常及弹窗横向溢出；截图 palsproxy-machine-presence-ui.png 已检查。初次测试标题定位未包含帮助按钮导致超时，修正定位后通过；两次测试机器凭证均已撤销并退出会话。该测试不证明公网真实在线人数；英文/移动端和多页仍待浏览器验证。未提交、推送或部署。

## 在线快照授权查询（2026-11-02）

GET /machines/{id}/presence 已接契约、服务、仓库、OpenAPI 和 capabilities；事务内复核所有者/会话及 Key 当前 machines:read 与机器范围。每页 50 行，仅返回节点和成员公开名称及核心观测 IP 计数，不返回 IP 原文。过期或不可用时不输出当前计数；当前有效快照读取时排除停用成员与已归档节点。页面仍待接入并处理展示期间过期。

pnpm check、136 项完整回归（约 63 秒）、pnpm build 通过。定向测试覆盖当前计数、过期隐藏、跨用户拒绝、Key 范围撤销、游标格式和 no-store。多页与浏览器验证尚未完成；0028 未应用人工预览。未提交、推送或部署。

## Go Agent 在线快照发送（2026-11-02）

托管循环在配置应用、采样及心跳成功后向 /agent/presence 发送完整节点成员计数。使用最早实际采样时间、固定 core_excludes_loopback 覆盖说明；快照不进入流量队列。发送失败沿用控制循环停机规则，409/429/5xx 退避后重新同步采样。发送器限制响应大小并严格确认 ok，UUID 使用已有依赖图中的 google/uuid（提升为直接依赖）。

Go 全套 go test -race ./...、pnpm check、136 项回归及 pnpm build 通过。真实 managed CLI + Worker 联调约 96 秒通过，覆盖 TLS 流量、分享收回/恢复及机器撤销；它证明新上报未破坏链路，但尚未单独断言数据库在线计数，也不能用回环连接证明公网在线人数。所有者查询、页面展示仍待接入；0028 未应用人工预览。未提交、推送或部署。

## 在线快照 HTTP 接收端（2026-11-02）

POST /agent/presence 接入机器认证、每机器 12 次/分钟限流、16 MiB JSON 上限和 no-store；共享 capabilities/OpenAPI 及 agent 操作说明同步。新增非空节点 HTTP 测试验证完整授权成员集合、遗漏/越权成员拒绝、停用成员拒绝和用户会话不能替代机器凭证。

pnpm check、完整 136 项回归（约 55 秒）、pnpm build 通过。Go Agent 发送、所有者查询与页面展示未接入；0028 未应用人工预览。未提交、推送或部署。

## 在线快照基础校验（2026-11-02）

新增在线快照契约、0028 存储迁移与内部接收仓库；在线观察独立于可补报的累计用量。接收事务核对机器凭证、当前心跳 boot/sequence/已应用版本、完整节点与成员集合；拒绝过期、冲突和撤销凭证的上报。展示判定同时检查采样与心跳的 90 秒新鲜度、运行状态和配置版本，新心跳不会让旧样本恢复为在线。

pnpm check、完整 135 项测试和 pnpm build 通过。新增测试覆盖新鲜度、重启/配置变化、重复集合、空节点机器写入、冲突回滚及凭证撤销。非空节点成员授权仍需专门覆盖；尚未接 HTTP 接口、Go Agent 上报和页面读取，不声明在线监控已完成。0028 未应用人工预览，未提交、推送或部署。

## 服务器真实累计用量表格（2026-11-02）

pnpm check、133 项回归与构建通过。真实 Chrome 使用正式 API 创建虚构服务器/节点并提交两个合成 epoch，确认 18446744073709551614 和 18014398509481986 字节在页面准确展示，无 pageerror。截图检查发现表格撑宽弹窗，补 min-w-0 后重新类型检查、构建和浏览器验证，断言弹窗无横向溢出，滚动仅发生在表格内。截图为 palsproxy-machine-usage-ui.png；这些样本仅验证展示，不是真实代理流量。测试机器凭证已撤销并退出会话，英文/移动端与多页 UI 尚待浏览器验证。未提交、推送或部署。

服务器详情接入 MachineUsage，复用 shadcn Table/Badge/Button、统一查询错误/骨架与 Pager。按节点/成员显示已上报上传下载、采样时间与归档状态；采用 Intl.NumberFormat 直接格式化 BigInt，不将十进制流量转换为 Number。中英文文案明确它是已上报累计量，不是月度量或在线状态，缺失数据不填成零；提供刷新、空态、错误重试和游标分页。此表格不替代尚待实现的时间曲线和在线快照。

## 服务器按成员累计用量 API（2026-11-02）

pnpm check、完整 pnpm test（133/133，约 54 秒）与 pnpm build 通过。未提交、推送、部署或改动人工预览数据库。

新增 GET /machines/{id}/usage，复用 machines:read，读取事务复查所有者、会话/Key 和当前机器资源范围。按节点/成员分页返回已上报累计上传/下载十进制字节字符串、最新采样时间及归档标记，不暴露 IP、邮箱或凭证；其他成员与站点 owner 无权读取。数据依据为 epoch 高水位累计，不将接收时间差值冒充小时/月用量或在线人数。SQLite 分别汇总整数 32 位高低部分，再用 BigInt 合并，支持跨 epoch 累计超过 int64/Number 精度范围。

共享响应 schema、OpenAPI、capabilities 和服务分层已接入。定向测试覆盖双 epoch int64 最大值累加、超过 2^53 的精度、批次重放、游标续读、归档历史、跨用户拒绝、Key 资源范围收回及 OpenAPI。前端用量表格、时间曲线与在线快照仍待实现。

## 公开订阅到真实代理连接联调（2026-11-02）

managed-agent.ts 改为通过公开节点 POST（不传 member_ids）、来源 GET/PATCH、订阅 POST、链接领取和匿名下载完成节点分发；测试不再读取 Agent 配置里的成员密码，不再直接修改来源分享数据库。Alice/Bob 从各自下载的 Mihomo 配置解析节点，核对地址/端口/协议，用不同密码通过真实 Agent TLS 代理完成回显并确认用量入库。

收回分享后 Bob 的既有订阅链接立即返回 409；等待正常 Agent 同步后，旧密码无法连接，Alice 仍能使用。恢复分享后，Bob 从同一个订阅链接取得新密码并能连接，旧密码仍拒绝，Alice 密码保持。最终机器凭证撤销后 Agent 停机。机器和初始认证身份仍由隔离夹具准备，浏览器操作和公网部署不在该测试范围。

pnpm check、完整 pnpm test（132/132，约 52 秒）、pnpm build 通过；真实 CLI 联调单独通过。未提交、推送、部署或改动人工预览数据库。

## 统一节点创建与来源分享（2026-11-02）

pnpm check、完整 pnpm test（132/132，约 51 秒）和 pnpm build 通过。0027 已应用 8788 独立本地预览；真实 Chrome 验证新页面创建/编辑/归档节点通过，无 pageerror，测试机器凭证已撤销。截图 palsproxy-node-ui.png 已更新。未提交、推送或部署。

公开节点 POST/PUT 改用严格 nodeProvisionSchema/nodeProvisionUpdateSchema，仅接受名称、连接设置及更新版本，不再接受 member_ids；OpenAPI 同步。新建节点初始为所有者生成身份并直接进入分享管理模式，自动加入服务器来源；已有来源的分享成员由 Agent 正常同步补齐。编辑节点按当前来源成员并集生成配置，不能从节点接口覆盖分享授权。内部显式成员构建函数保留供底层测试和历史场景验证，不对 HTTP 开放。

节点页面移除成员目录、分页和复选框，添加中英文来源分享说明；停用成员提示改为等待自动同步。0027 将已有未归档节点切换到分享管理模式并推进相关机器版本/期望版本，Agent 下次拉取按既有来源分享清理多余身份，历史授权和用量保留。迁移已应用人工预览。定向测试覆盖额外 member_ids 被拒绝、新建默认所有者身份、分享驱动编辑、scope/版本/幂等和旧节点迁移。

## 本地预览升级与自建来源浏览器验证（2026-11-02）

确认 8788 旧预览进程已停止后，备份独立测试数据到 /tmp/palsproxy-auth-browser-before-managed-20261102，再对 /tmp/palsproxy-auth-browser 应用 0022—0026。使用已有忽略的密钥配置重新启动 127.0.0.1:8788，显式开启测试邮箱密码登录并关闭 GitHub；未重置四个约定账号。

独立本地 Chrome 验证：正式 owner 登录后，用正式 API 创建/配对虚构服务器和节点，再在真实来源页面打开安全摘要、通过下拉组件修改为朋友圈分享并保存；Bob 独立登录，在 390px 手机宽度查看同一来源节点，确认无编辑入口。两边均无 pageerror。查看手机截图确认摘要/说明可读，未展示凭证。截图保存在工作目录 palsproxy-managed-source-ui.png 与 palsproxy-managed-source-mobile.png。测试机器凭证均已撤销，本轮两个虚构来源已恢复私有并归档，测试会话已退出；预览继续运行。

此次验证不包括浏览器创建订阅与真实节点下载，也未模拟代理健康。节点创建/分享流程仍需统一显式成员表单，完整首版目标尚未完成。本轮只更新文档和本地预览数据，未改运行代码，沿用上一轮已通过的 131 项回归及构建。

## 公开自建来源与订阅输出（2026-11-02）

pnpm check、完整 pnpm test（131/131，约 51 秒）和 pnpm build 通过。旧迁移回归恢复后续表结构再执行当前读取器，验证原手动来源及相关行仍保留。未提交、推送、部署或更新人工预览数据库；0026 待本地预览升级。

来源列表/详情现在返回 managed 的安全节点摘要（ID、名称、协议），不读取共用凭证快照。来源编辑复用既有所有权、scope、If-Match 和分组授权事务，同时将绑定节点交给分享成员管理，Agent 下次拉取自动同步。0026 修复早期自动来源空 record，后续创建直接写入完整默认记录。来源页面增加双语自建标识与同步说明，隐藏第三方 IP 名额按钮，仍通过既有编辑器修改名称、记录与分享范围。

SubscriptionOutput 按当前成员投影自建节点，支持全部/固定节点选择及必选/可选来源；第三方来源沿用账户准入，自建来源检查当前配置/授权/90 秒有效心跳与已应用版本，最终使用记录与版本复查在同一事务提交。公开 API 测试覆盖安全摘要、默认私有、PATCH 分享驱动 Agent 身份、两位成员分别创建订阅/领取链接/获取各自密码，撤销后旧链接拒绝及使用记录；自建来源不创建第三方 IP 名额。尚未验证浏览器整条操作和真实代理从公开订阅链接获取配置的完整流程；节点创建的显式成员表单仍待与分享模式统一。

## 分享驱动的真实 Agent 流量验证（2026-11-02）

扩展 integration/managed-agent.ts：实际编译 Agent CLI，启动独立 Worker/D1、临时 TLS 证书及本地 TCP 回显服务。节点切换到分享管理模式后，Alice/Bob 真实传输并验证用量入库；夹具只修改来源分享，不直接触发配置同步，等待 Agent 正常拉取及已应用心跳。改为私有后 Bob 原密码被实际代理拒绝，Alice 原密码仍能传输；恢复分享后 Bob 新密码可用、旧密码仍拒绝，Alice 密码保持。最后撤销机器凭证，进程退出且监听拒绝连接。

该真实联调通过（约 97 秒），pnpm check、完整 pnpm test（130/130，约 55 秒）与 pnpm build 通过。分享修改仍由隔离数据库夹具完成，进入分享管理模式仍调用内部服务，尚不证明公开来源 API/页面到订阅下载的完整用户流程。未提交、推送、部署或修改人工预览数据。

## Agent 拉取时同步分享身份（2026-11-02）

pnpm check、完整 pnpm test（130/130，约 56 秒）、pnpm build 通过。另执行 integration/managed-agent.ts，真实 Agent CLI/TLS 流量、用量入库和凭证撤销停机链路通过（约 40 秒）；该既有联调使用显式成员，分享驱动模式由本轮 Worker/Agent 配置读取集成测试覆盖，尚未做对应真实代理流量测试。未提交、推送、部署或修改人工预览数据。

0025 增加节点内部 sharing_managed 标记，旧节点默认保留显式成员模式；首次内部 reconcileMembers 成功后交由来源分享计算成员。AgentConfigService.read 在机器凭证验证后，对这类节点计算当前分享成员，保持连接设置和保留成员密码，为新增成员生成身份，并将同一服务器全部变化一次原子封存。提交时复核当前机器凭证/owner 状态、机器/节点版本和完整成员并集；期望版本每批推进一次，来源版本及专用审计一并更新。无成员变化不产生新版本，返回配置前再次核对机器和分享成员，竞态返回冲突供下次拉取重试。

定向测试验证两个节点同时变更只推进一次机器版本、并发拉取、重复读取无变化、移除后重加换密、保留成员密码以及机器凭证撤销。该自动路径已接实际配置读取服务，但公开创建/分享流程尚未切换到分享管理模式，普通来源入口仍隐藏 managed；不声明自建分享已对用户完整可用。0025 未应用人工预览。

## 分享成员身份重签发（2026-11-02）

pnpm check、完整 pnpm test（129/129，约 54 秒）和 pnpm build 通过；未提交、推送、部署或修改人工预览数据。

NodeConfigService.reconcileMembers 新增内部身份同步：在当前机器写权限及机器/节点版本校验下读取配置，计算全部来源的有效成员并集，沿用交集成员密码，为新增成员生成随机独立密码，并移除失效成员。复用现有密文配置封存、监听检查、机器期望版本推进及来源版本更新事务；NodeConfigRepository.publish 在同步模式下将 audienceGuard 合入同一事务，成员/分组/分享在准备后改变会拒绝发布。历史配置保留，撤销后重新加入产生新密码。

定向测试通过正式 Agent 配置读取验证保留/新增/撤销/重加身份，验证 stale audience 写入回滚以及只读 Key 拒绝。同步暂未自动接到来源/分组修改或 Agent 拉取入口，没有新增公开操作或 capabilities；普通节点编辑的显式成员输入仍保留，后续需统一与分享驱动授权的产品流程。

## 自建节点分享成员并集（2026-11-02）

pnpm check、完整 pnpm test（128/128，约 50 秒）、pnpm build 通过。未提交、推送、部署或变更人工预览数据库。

新增内部 ManagedSourceAudienceRepository：从节点绑定的全部有效 managed 来源计算目标成员并集。包含来源所有者和按朋友圈/当前分组成员与贡献者授权交集允许的成员，逐来源应用排除名单，过滤停用成员/来源所有者、归档来源/节点及未配对服务器。角色本身不提供额外节点身份；多个来源重复授权去重，撤销其中一个仍保留其他来源授予的访问。目标上限 1000，超限拒绝而非截断。

audienceGuard 可加入已授权的配置发布事务，重新比较排序后的完整成员集合，捕获未修改来源版本的分组成员变化。该内部查询不能作为公开成员目录或写授权；尚未接入分享修改和配置重签发，当前 Agent 成员配置行为不变。测试覆盖私有来源所有者、排除站点 owner、多个来源并集、分组退出、撤销一条来源后的剩余授权、服务器撤销及旧成员快照拒绝。

## 服务器默认自建来源生命周期（2026-11-02）

pnpm check、完整 pnpm test（127/127，约 51 秒）和 pnpm build 通过；没有提交、推送、部署或修改人工预览数据。

新增 0024_machine_sources：每台已有未归档节点的服务器回填一个默认私有 managed 来源及活动节点绑定。NodeConfigRepository.publish 在同一已鉴权事务里首次建立默认来源、追加节点绑定并推进相关来源版本；更新配置推进所有包含该节点的来源版本。归档先推进相关来源版本并移除活动绑定，同时保留密文配置、成员授权及用量历史；空来源保留，后续创建节点复用。来源初始名称取服务器名称，不保存共用密码快照；服务器改名不会隐式覆盖来源名称。创建失败不会遗留来源或绑定。

此处仍为内部生命周期，普通来源 API 继续隐藏 managed；来源分享驱动身份、普通来源页面及订阅下载接入仍待完成。0024 尚未应用人工预览。新增测试验证默认私有、单服务器复用、冲突失败不增加绑定、更新/归档推进版本和有历史归档节点时的迁移回填。

## 自建与第三方来源混合分发事务（2026-11-02）

本轮 pnpm check、pnpm test（126/126，约 50 秒）、pnpm build 全部通过；补齐此前未取得的完整回归结果。没有提交、推送或部署，也没有变更人工预览数据库。

ManagedSourceRepository.currentGuard 提供可合入同一 D1 batch 的最终校验语句；SourceUsageRepository.recordDistribution 现在支持按来源携带 managed guard，自建来源复查身份、分享、绑定、节点/机器版本及实际校验时刻的心跳，第三方来源继续校验账户图与分发策略。校验与全部接收者计数原子提交；任何来源失效均整体回滚。拒绝重复、不匹配或缺少的 managed guard，不能让自建来源借第三方路径跳过节点授权。分发记录时间仍以秒保存，心跳校验使用实际毫秒时刻，避免取整后误拒绝同秒心跳。

混合测试发现并修复旧凭证索引将 managed 当作静态来源的问题：历史索引扫描、索引写入及账户图就绪检查现在仅针对 manual/subscription_url，已有自建来源不会阻止新增或分发普通来源。定向测试覆盖混合成功、缺 guard、版本过期、节点停止、第二个来源撤销导致第一条计数回滚，及两类来源共存。尚未开放自建来源下载；自动创建/绑定、分享驱动成员身份和统一订阅输出接入仍待完成。

## 自建来源投影读取与分发前版本校验（2026-11-01）

新增内部 ManagedSourceReader.prepare：读取授权交集快照，核对密文的节点/机器/版本和完整成员关系，再生成当前成员连接参数及不含秘密的版本 guard。ManagedSourceRepository.assertCurrent 在单个 D1 事务复查当前身份、来源版本/分享、Key 当前范围、节点绑定/最新封存版本/成员授权、机器版本/paired 状态，并要求 90 秒内的非未来心跳、core_state=running、applied_revision 等于当前 desired_revision。准备之后节点修改/成员移除或状态变旧会拒绝，不能继续输出旧凭证。该门槛不是外部代理健康证明。定向测试覆盖成员密码隔离、无心跳、停止、未应用/超前版本、过期/未来心跳和准备后版本变化。两个方法仍为内部接口，尚未接入统一订阅分发事务或开放自建来源下载。类型检查和构建通过；本轮全量回归多次遇到长停顿及本地 socket 关闭，系统日志证实期间有休眠。最后一轮 126 项中 124 项通过、2 项因连接关闭失败，不能记为全量通过；上述两项随后串行定向复验均通过，仍需要在持续可运行环境补一次完整验收。

## 自建来源绑定与授权交集（2026-10-31）

0022 扩展内部 managed 来源类型，0023 新增来源到节点的多对多绑定；数据库拒绝跨所有者绑定、非 managed 来源绑定及超过 100 个节点。ManagedSourceRepository.managedSnapshot 在同一事务重新核对身份、来源状态/分享排除/分组授权与 Key 当前 sources:read/资源范围，再仅读取当前 paired、未归档且有目标成员授权的最新封存节点。站点 owner 不自动获得节点身份；返回数据仍是内部密文快照，不是可交付的订阅响应。普通 SourceRepository 暂时过滤 managed，避免走共用密码快照路径；尚无自动创建/绑定与分发终检接口。0022/0023 未应用人工预览。

定向验证包括 populated 来源类型重建、跨所有者绑定拒绝、来源可见但节点无授权、移除成员、分享排除、机器撤销和 Key scope 收回。旧远程来源迁移回归调整为移除当时不存在的新绑定触发器后再模拟 0006。全量测试曾遇本机 EADDRNOTAVAIL，测试命令限制 4 个文件并发，保留各业务并发事务测试，避免同时启动过多 workerd 耗尽本地端口。

## 自建节点按成员投影基础（2026-10-31）

subscriptions 新增内部 projectManagedNode：校验绑定的机器/节点/配置版本，从当前私密配置中只选择目标成员的密码，白名单构造 Trojan 客户端连接参数并复用 Mihomo 渲染。客户端地址/端口独立于服务端监听；不包含其他成员、机器 ID、证书别名或运行配置。无该成员授权返回空，身份/版本不一致返回无敏感信息的固定错误。定向测试验证两位成员输出凭证隔离、移除授权、输入不变、错误脱敏及客户端设置。此纯函数不是权限边界；尚未接入来源绑定、来源分享权限、订阅最终事务及缓存失效，不声明自建来源已经可用。

## 真实服务器节点管理页面（2026-10-31）

服务器详情接入 MachineNodes，使用现有 shadcn 组件及 Query/Command hooks 完成节点列表、创建/编辑表单和归档确认；中英文词条同步。展示期望/已应用版本、成员数量和停用成员提示，强调配置应用不等于健康。成员选择支持目录分页并保留跨页选择，可移除停用成员；修复公共 Pager 的下一页按钮在表单内误触提交。配置仅使用证书别名，页面明确外部证书/DNS 需要另行配置。

0018—0021 已应用到 /tmp/palsproxy-auth-browser 的 8788 独立本地预览。123 项回归、类型检查和构建通过；桌面浏览器工具不可用后使用独立本地 Chrome 验证真实 UI 创建、修改名称/监听端口、归档及空态，无 pageerror。测试服务器通过正式 API 创建/配对，结束后凭证已撤销，节点已归档，使用 example.invalid 且未启动代理。截图见本地工作目录 palsproxy-node-ui.png。英文/移动端和成员跨页交互尚未做浏览器验证，自建来源投影及实际监控 UI 仍待实现。

## 节点修改 API 与成员凭证生命周期（2026-10-31）

PUT /api/v1/machines/{id}/nodes/{nodeId} 已接入正式鉴权和发布事务。请求包含完整 name/settings/member_ids、node_revision，If-Match 为机器版本；要求 machines:write/明确机器范围，不额外要求读 scope 来完成内部更新。读取事务核对当前权限，解密并校验最新封存配置与成员关系；交集成员保留密码、新成员生成独立密码，已移除后重加生成新密码。随后机器/节点双版本 CAS 发布，端口冲突/失效成员/并发失败整体回滚，历史版本不变。响应 NodeUpdated 不含凭证；OpenAPI/capabilities/skill 同步。定向测试覆盖密码保留与换密、写 Key、跨所有者、并发、监听冲突和移除已停用成员。节点创建/列表/修改/归档 API 齐备，真实页面和来源投影仍待接入。

## 节点归档 API 与历史保留（2026-10-31）

新增 POST /api/v1/machines/{id}/nodes/{nodeId}/archive，要求机器所有权、machines:write/明确 Key 范围、当前机器 If-Match 和请求体 node_revision。同一事务归档节点、释放监听投影、推进机器/期望版本并写审计；并发归档仅一方成功。允许 paired 或 revoked 机器清理节点，不删除密文历史、成员授权历史及用量记录；既有创建回执变为不可重放，Agent 配置与活动节点列表不再包含该节点。定向测试验证历史补报、同端口重新创建、跨所有者/只读 Key 拒绝和旧版本拒绝。OpenAPI/capabilities/skill 同步；接口成功仅表示期望配置已移除，不证明远端立即停机。节点修改与页面接入仍待完成。

## 公开节点列表与安全配置摘要（2026-10-31）

GET /api/v1/machines/{id}/nodes 已开放，要求机器所有权及 machines:read/明确 Key 范围，读取事务复查当前凭证与资源策略。返回机器当前 revision、desired_revision 和最多 100 个未归档节点的安全设置/成员 ID/停用成员 ID；读取封存最新配置并核对机器、节点、版本、成员关系后只投影白名单字段，不返回密码或密文，响应 no-store。未配对空机器可读，撤销服务器仍可由所有者读取便于处理问题；非法身份/跨所有者读拒绝。NodeSummary/Nodes 契约、OpenAPI/capabilities 与 skill 已同步。节点修改/归档和服务器详情页接入仍待完成。

## 公开创建节点 API（2026-10-31）

POST /api/v1/machines/{id}/nodes 已接入 NodeConfigService.createIdempotent，复用正式会话/API Key 鉴权、服务端发布事务及监听约束。需要 machines:write 与明确机器范围、服务器 paired、当前机器 If-Match、Idempotency-Key；请求 64 KiB 上限。201 响应经 NodeCreated 契约验证，仅含节点 ID、首版号、提交后的机器版本、设置与成员数量，无密码。OpenAPI/capabilities 声明 createNode，包含请求/响应、两个必需头和 scope。HTTP 测试覆盖跨所有者拒绝、只读/无资源范围 Key、未配对、缺少头、重试、监听冲突和敏感输入拒绝。网页及节点列表/修改/归档仍待实现；创建成功表示期望配置已发布，不等于 Agent 已应用或节点已健康。

## 节点监听冲突与容量约束（2026-10-31）

0021 增加当前 node_listeners 投影；NodeConfigRepository.publish 在同一授权/版本事务中校验并更新监听投影、密文版本、成员和机器版本。复用 ipaddr.js 规范 IPv4/IPv6 与映射地址，与 Agent 的通配地址策略一致：同端口相同地址或任一通配地址冲突，不同明确地址可共用端口。每服务器最多 100 个未归档节点，更新时排除自身；旧有效节点缺少投影则拒绝新发布，不能假设端口空闲。定向测试真实发布 100 个配置，验证第 101 个拒绝、并发仅一方成功、失败更新保留原投影/版本、映射及等价 IPv6 冲突。迁移仅新增本地文件，未应用人工预览；公开路由与页面仍待接入。

## 节点创建幂等保护（2026-10-31）

0020 为操作回执增加 node 类型；内部 NodeConfigService.createIdempotent 将加密响应回执与节点配置、机器版本和审计放在同一事务。请求按机器版本、规范成员顺序和输入摘要识别；并发同请求只发布一次，响应丢失后可重取，不再次生成成员密码。回放事务重新校验当前身份、所有权、paired 状态、节点仍为首版且有效、成员有效，以及 API Key 的数据库当前 machines:write 和机器范围。失效后返回 idempotency_unavailable；同 Key 不同输入拒绝。定向测试覆盖并发唯一发布、冲突/失败回滚、停用成员、收回 Key scope 和机器撤销。公开节点路由/页面尚未接入，端口冲突与容量检查仍是开放前待办；0020 未应用人工预览。

## 真实 Agent 进程与 Worker 流量联调（2026-10-31）

新增 integration/managed-agent.ts：编译实际 Agent 二进制、启动独立 Worker/D1、生成临时 TLS 证书并通过 managed 命令运行。Alice/Bob 使用独立 Trojan 密码分别传输并核对 4/8 KiB 回显；错误密码无法获得回显；正常 30 秒采样与发送后，D1 对应节点两名成员的上传/下载累计差值均至少覆盖实际负载。撤销机器凭证后，正常同步周期内进程以失败状态退出，原监听拒绝连接。联调通过，用时约 66 秒；未缩短采样周期、未以构造计数替代代理流量。节点与机器授权仍由隔离夹具及内部创建服务准备，尚不覆盖网页创建节点/公开节点 CRUD 或真实部署。

## Agent 托管 CLI（2026-10-31）

新增 managed --config，连接配对身份、机器配置预检、本地证书别名、身份绑定用量队列及 managed.Run。启动前核对机器 ID；配置文件需私有普通文件，目录为绝对路径，证书路径仍由受限 CertificateStore 校验。提供不含凭证的 examples/managed.json；control 保留心跳诊断职责。命令入口测试验证外来机器拒绝且不创建队列、正常心跳、取消、重新启动与公开配置拒绝。完整 CLI + Worker + 实际代理流量联调仍待完成。

## 托管运行自动用量上报（2026-10-31）

managed.Run 启动独立持久队列发送循环，成功确认后删除；100ms 最小发送间隔、空队列 1 秒检查，临时网络/429/5xx 按 60–300 秒退避。永久拒绝保留批次并取消托管运行，关闭节点；取消等待发送退出，不泄漏后台循环。服务端预算调整为每机器 600 次/分钟，覆盖 100 节点每 30 秒前后采样约 400 批次/分钟并留补报空间。真实 TLS 节点测试验证 Run 自动发送、401 停止和保留批次；429/503 验证无紧密重试且取消及时。CLI 接入、真实 Worker + 代理流量全链路、异常退出缺口标记及过期批次处置仍待实现。

## 用量 HTTP API 与跨语言联调（2026-10-31）

新增 POST /api/v1/agent/usage 与 Go Panel.SendUsage，机器独立鉴权、256 KiB 请求限制、每机器每分钟 120 次及匹配批次确认后出队；契约/OpenAPI/capabilities 同步。真实隔离 Worker + D1 + Go 测试覆盖上报、丢失首次确认后重试、幂等去重、冲突拒绝及超 JS 安全整数精度。既有 117 项回归与构建通过；本轮新增联调单独执行。该测试使用构造计数，managed.Run 自动发送与 CLI 接入、实际代理全链路、用量查询/图表仍未完成；0018/0019 未应用人工预览。下方较早记录是历史状态，以本节及对应专题文档为准。

## 用量周期高水位与原子差值（2026-10-31）

尚未应用人工预览的 0019 增加 node_usage_counters/deltas。接收事务同时提交去重批次、每成员周期高水位和差值，较早且未超过高水位的补报差值为零，新高水位仅增加差额；同时间冲突、越过高水位的历史读数和最新计数回退整笔拒绝。SQLite 内部 int64 运算后转十进制 TEXT，跨周期求和需 BigInt，避免 JS 浮点丢精度。时间排序规范为 9 位小数，契约拒绝更高精度。当前差值按接收推进产生，不能直接用其接收时间绘制精确小时/日流量；时间分摊与迟到历史区间重算仍待实现。

## 服务端用量批次存储与去重（2026-10-31）

0019 增加节点计数周期与原始累计样本批次；内部 AgentUsageRepository.receive 在事务内复查机器身份、封存配置和完整历史成员集合，周期绑定节点/机器/版本。批次按机器+ID 去重、规范成员顺序摘要核对，重试返回 replayed，冲突不覆盖；原始十进制字节字符串无浮点转换。接受最近 7 天、最多未来 5 分钟的样本，授权配置创建前超过 5 分钟的采样拒绝；成员停用后允许有历史授权的补报，机器撤销后拒绝。117 项全量回归、扩展时间/epoch 定向测试、类型检查和构建通过。0019 尚未应用人工预览；仍是内部存储方法，尚无 HTTP 用量路由、周期高水位/差值汇总、图表或清理机制，不能把原始累计样本相加当作已用流量。

## 托管运行的真实采样落盘与缺口记录（2026-10-31）

Fleet.Samples 读取各节点累计计数，managed.Capture 将真实样本写入身份绑定队列；Sync 在配置应用前后采集，控制故障/退出先尝试采集再停止。缺口按原因持久聚合（采样失败、队列满、停止尾部、配置切换尾部），独立于满额批次队列，不估算丢失字节。证书轮换造成相同配置版本的新 epoch 也记录边界。测试验证真实运行节点样本落盘、故障缺口及满队列下记录重启恢复，Agent race 通过。HTTP 用量接收/上报、异常退出标记、历史缺口展示尚未完成；已记录缺口并不意味着所有未采样流量可恢复，CLI 仍未接入。

## 托管同步循环与配置读取 API（2026-10-31）

managed.Sync/Run 连接配置客户端、Fleet 和实际状态心跳：拉取→应用→报告已应用版本；任意控制故障先停止监听，临时故障退避、永久拒绝退出，取消时清理。集成测试通过 HTTP 模拟控制面启动真实 TLS 监听，并验证 503 停止/恢复、心跳 401 停止和取消清理。服务端开放 GET /api/v1/agent/configuration，机器凭证独立鉴权、每分钟 12 次限制、no-store，OpenAPI/capabilities 与 skill 同步。CLI 尚未接入，运行切换的用量收尾/缺口持久化仍待完成；此模式控制面短暂故障也会中断代理，尚不提供离线授权租期。

## 多节点运行协调（2026-10-31）

新增内部 Fleet，将机器配置、证书别名和真实 Trojan 内核连接起来；整组替换、同版本同内容不重启、空节点集停机，失败不推进已应用版本且关闭部分启动节点。发现内核端口复用可能允许冲突监听，已在启动前显式拒绝相同/通配地址端口冲突。真实 TLS 测试覆盖双节点、移除监听、幂等 epoch、冲突/外部端口占用清理及版本保护。116 项前后端回归、类型检查和构建通过。尚未接入 control/CLI、用量收尾与缺口记录；此保守策略更新时会重启整组，不宣称平滑热更新。

## Agent 本地证书别名映射（2026-10-31）

CertificateStore 使用 os.Root 将读取限制在私有目录，启动时复制本地别名映射，远端只能选择已配置别名。支持目录内相对轮换链接，拒绝越界/绝对符号链接、非普通文件、超限输入和公开可读私钥；每次 Resolve 校验证书与名称、有效期、链和私钥匹配。测试覆盖真实临时证书、映射修改隔离、错误域名、越界链接及权限。Agent race 回归通过。尚未接入 CLI 配置文件和多节点运行协调；目录需由可信本地操作者管理，不承诺抵御该操作者并发替换设备文件等行为。

## Agent 配置客户端与解析边界（2026-10-31）

Go 新增 nodeconfig 解析器与 Panel.Configuration 内部客户端，限定响应大小、机器身份、100 节点/每节点 1000 成员、版本范围、Trojan TLS 设置及证书别名；拒绝重复 JSON 字段、重复节点/成员/密码、未知安全字段和尾随内容。401/409 永久拒绝与 429/5xx 临时故障分开，错误不回显响应秘密。模拟 HTTP 与非空节点负例通过；客户端尚未接入 control，服务端配置路由也未开放，必须先实现本地证书映射、多节点协调和失败停止策略。

## Agent 配置读取隔离（2026-10-31）

新增内部 AgentConfigService/Repository：在同一 D1 事务中验证有效机器身份、所有者状态，并读取本机非归档节点的最新封存版本。解密后逐项核对机器/节点/版本和授权成员集合；未封存草稿不下发，失效成员、超过 100 节点或配置不一致时整体拒绝，避免静默截断或下发过期凭证。116 项全量回归、扩展草稿/密文身份定向测试、类型检查和构建通过。仍无公开配置路由；Agent 尚未实现授权失效时的明确停止策略，因此不能把内部读取成功称为配置同步闭环。

## 自建节点配置生成与凭证隔离（2026-10-31）

116 项回归、类型检查与构建通过，覆盖密文用途绑定、独立密码、响应无凭证及输入安全边界。开启 erasableSyntaxOnly，让类型检查拦截 Node 直接运行不支持的 TypeScript 语法；现有 ApiError 改为等价显式字段声明。

新增 Trojan 节点输入与私密配置契约，以及内部 NodeConfigService.create。每成员生成独立随机 256-bit 密码；整个配置以 node ID/版本绑定用途加密后进入已有原子发布事务，返回值只有设置/成员数量/版本，不含密码。监听地址/端口与连接地址/端口分开；外部证书使用受限别名，拒绝路径、私钥和 allow_insecure 字段。此服务尚未开放路由，公开创建前仍需幂等请求、证书别名解析、监听冲突检查、来源投影和 Agent 下发；更新时保留成员凭证也尚待实现。

## 节点配置发布事务（2026-10-31）

NodeConfigRepository.publish 提供内部发布事务：要求 paired 服务器及所有权/当前机器版本，事务内校验有效会话或 Key；Key 从数据库复查 machines:write 和明确机器范围。新增/更新节点时核对上一配置版本及有效成员，密文配置、成员名单、封存、服务器期望版本和审计一起提交。D1 测试覆盖 pending/跨所有者拒绝、并发仅一次成功、停用成员失败回滚、撤销会话和只读 Key 拒绝；历史密文可按绑定用途解密。115 项全量回归、扩展权限定向测试、类型检查和构建通过。这仍是内部数据层，调用者负责生成和加密正确配置；尚无公开节点 API、成员凭证生成、来源投影或 Agent 配置下发，不能视为业务发布已完成。

## 自建节点归属与不可变历史存储（2026-10-31）

0018 增加 node_instances、node_config_versions、node_version_members：节点绑定机器，版本关联同一机器，成员外键有效。版本先写入配置密文和成员名单再封存；封存后不可修改、替换或追加成员，归档节点仍保留历史。SQLite 约束测试与 D1 事务测试验证非法跨机器、历史改写、INSERT OR REPLACE 绕过和发布失败整体回滚。修复测试迁移加载器按分号拆坏触发器的问题，复杂迁移用显式 statement-breakpoint。113 项全量回归及随后新增的 D1 定向测试通过，类型检查与构建通过。0018 尚未应用人工预览；暂无节点 CRUD、配置生成/加密、下发或用量接收路由，数据库字段名不代表业务已接通。

## 用量共享契约与跨语言验证（2026-10-31）

contracts 新增 agentUsageBatch/acknowledgement 校验；Go 编码和 Worker 测试读取同一 fixture，验证 int64 最大字节和纳秒时间戳一致。负例覆盖非规范/超界字节、重复成员、超界版本/成员数量、自报 machine_id 和夹带在线状态。接收前必需的历史授权/事务边界记录于 agent-usage.md。目前未新增用量 HTTP 路由或能力声明，节点归属与授权版本存储仍待实现。

## 用量数据契约与确认重试（2026-10-31）

将用量类型移到独立 usage 包，解除队列对内核的依赖并保留原本地存储字段兼容。Encode 输出 snake_case、十进制字符串累计字节（测试覆盖 int64 最大值及超过 JS 安全整数范围），不夹带历史在线快照。队列入库先验证可传输性。DeliverOne 仅在发送器返回对应批次 ID 时删除；测试模拟接收端已提交但确认丢失、错误 ID、原样重试、空队列和取消。此发送器仍为内部回调接口，尚无真实 HTTP 用量接口或服务端去重实现；测试中的接收端模拟不代表端到端上报完成。

## Agent 待确认用量持久队列（2026-10-31）

新增 usagequeue，使用 bbolt v1.5.0 默认同步事务和进程锁，私有目录/0600 文件且拒绝符号链接；数据库绑定调用者提供的非秘密面板/机器标识。相同批次 ID/内容重复写入幂等，冲突拒绝；仅精确 ID 确认删除，未知确认不影响其他数据。最多 1024 批、32 MiB 逻辑数据，满额返回明确错误并保留原数据，物理文件另有数据库页开销。测试覆盖正常重开、子进程写入后未 Close 直接退出恢复、身份错误、文件权限、重复/错误确认及满额保护。Go race、111 项前后端回归、类型检查和构建通过。当前是内部存储能力，尚未连接采样器或 HTTP 上报；服务端去重、累计计数转增量、缺口持久记录和补报窗口仍待实现，不宣称端到端用量已完成。

## Agent 成员用量与在线快照采集（2026-10-31）

在线快照验证发现官方内核排除回环来源；采集结果显式带 core_excludes_loopback，回环长连接测试确认计数为零。此数不能独立证明无人在线，非回环在线增减实测仍待完成，后续页面必须标明覆盖限制。原始 IP 不出采集接口。

Runtime.Usage 返回当前运行周期 epoch、已应用版本、UTC 采样时间及成员累计上下行字节和活跃去重 IP 数，不输出原始 IP。重复读取不清零；未使用成员为零，未配置/失败/停止时返回不可用而非伪造零流量。每次启动生成新 epoch，防止将重启后的计数与旧周期相减。真实 TLS 测试验证 Alice/Bob 归属、准确 payload 字节、重复读、长连接在线快照和替换周期。Go race、111 项前后端回归、类型检查、构建通过。尚未做持久批次、用量 ACK/补报和面板监控展示；配置切换间的计数损失窗口仍需解决，不能宣称完整计费或无损采集。

## Agent 版本化运行与成员撤销（2026-10-31）

新增单节点 Runtime：串行应用递增配置版本，拒绝已应用/过时版本，失败只更新 desired 与 failed 状态，不推进 applied，也不自动恢复含旧授权的配置。替换会停止旧内核并取消连接上下文；真实 TLS 代理测试验证 Alice 已有连接断开、新连接拒绝，Bob 在新内核仍可连接；无效证书导致停止服务，同一失败版本可重试修复。重启会中断全部连接、重置内核计数，后续必须在替换前采样并记录新 epoch，当前尚无持久化用量闭环。Go race、111 项回归、类型检查与构建通过。Runtime 尚未接入 control 或面板下发，撤销 ACK 仍待实现。

## 首个真实代理内核连接（2026-10-31）

Agent 新增 internal/core Trojan TCP + TLS 适配，固定官方 Xray-core v1.260327.0（非参考仓库 fork），保留原许可证。启动前检查证书和成员凭证，拒绝重复身份/密码；只生成固定能力配置，不接受任意内核 JSON。真实本地测试中 Alice/Bob 独立凭证均通过 TLS 代理访问回环目标，错误凭证被拒绝，验证各成员上下行计数。尚未接入 control 配置拉取、面板节点资源、授权撤销、持久用量和在线快照，不能视为自建节点闭环完成。

## Agent 外部证书预检查（2026-10-31）

新增 check-certificate 本地命令，检查信任链、域名、有效期、ServerAuth 用途与私钥匹配；支持显式私有 CA、证书轮换符号链接及有界文件读取，不输出 PEM/密钥。覆盖错误域名、不受信任、过期、未生效、错误私钥、文件大小和目录输入。Go race 测试、pnpm check、pnpm test、pnpm build 均通过。此功能尚未连接代理内核、节点配置下发或面板证书状态，不能视为节点部署完成。

## 服务器页面浏览器验收与修复（2026-10-31）

8788 实测记录保存发现详情两个同级区域使用相同 revision key，导致名称表单重复；现改为 name-/record- 前缀，复验保存不再重复。已验证零成本、150 GB、备注保存，随后成本改为 12 CNY，列表显示 ¥12.00 · 150 GB。配对弹窗打开/关闭、撤销确认/取消、Key 勾选服务器权限后出现资源选择器和创建开关均已验证。未在浏览器生成凭证或执行最终撤销；令牌复制/过期、英文及移动端仍待验证。111 项回归、类型检查和构建通过。

## 服务器记录表单与共享字段组件（2026-10-31）

服务器详情增加月度成本、币种、流量额度、备注表单，列表显示 Intl 格式化摘要。来源和服务器复用 ResourceRecordFields，保留空值/零值区分及原字段边界，避免复制表单逻辑。111 项回归、类型检查及构建通过；0017 已应用 8788 隔离本地数据库。新增服务器表单及来源组件重构的浏览器操作验证尚待完成。

## 服务器成本与流量记录 API（2026-10-31）

0017 增加服务器 record，复用来源记录校验；开放 PUT /api/v1/machines/{id}/record，要求所有者或具备 machines:write 与服务器范围的 Key，以及 If-Match。成本/币种/月度流量/备注仅记录，不改变 desired_revision、心跳或配对状态；改名保留记录。OpenAPI 与 skill 已同步。111 项回归、类型检查及构建通过；记录编辑页面与人工预览迁移尚待完成。

## 配对与心跳显示的时间边界（2026-10-31）

配对弹窗使用本地时钟隐藏到期令牌，并在复制动作前重新检查到期；收到 paired/revoked 状态后清除令牌响应并显示对应提示，不自动重新签发。列表/详情共享 UI 时钟，心跳跨 90 秒边界可自行显示超时；此时钟不替代服务端鉴权，也不自动请求新的心跳数据。110 项默认回归、类型检查和构建通过；新增定时与弹窗状态的浏览器验证尚待完成。

## API Key 服务器授权表单（2026-10-31）

真实 Key 创建表单加入 machines:read/write/enroll 三项权限及自有服务器分页选择器，创建权限单独开关；未选机器权限时提交空服务器范围，不因隐藏的旧选择授予访问。复用 ResourcePicker，选择数量限制 100；双语说明明确配对权限包含签发和撤销。110 项回归、类型检查及构建通过；浏览器表单与配对/撤销交互验证仍待完成。

## 配对 Agent 页面（2026-10-31）

pending 服务器详情可打开配对弹窗，主动签发短期令牌、显示到期时间并复制；提供环境变量和 enroll/control 操作说明。签发重试固定初始版本与幂等标识，失败不自动签发；令牌仅在弹窗 mutation 中持有，gcTime=0，无 URL/浏览器存储持久化。中英文已补齐，110 项回归、类型检查和构建通过；配对弹窗、剪贴板失败与撤销确认流程的浏览器验证尚待完成。代理内核、流量/在线监控及其余初版范围仍未完成。

## 撤销连接凭证页面（2026-10-31）

服务器详情增加撤销入口和独立确认弹窗，调用真实 revoke API 并携带当前版本；确认前明确 Agent 无法上报、配对令牌失效、不证明代理停止及当前无法恢复。操作期间禁用重复提交，错误保留弹窗，成功刷新列表/详情；已撤销记录不再显示撤销按钮。中英文已补齐，110 项回归、类型检查和构建通过；本轮尚未完成浏览器确认框与撤销后的视觉验证，配对页面仍待实现。

## 服务器详情与改名页面（2026-10-31）

点击真实服务器列表名称可打开详情，查看控制连接、最近心跳、Agent 版本，并携带当前 revision 保存名称。复用公共错误/成功反馈，双语词条已补齐。110 项回归、类型检查及构建通过；8788 浏览器实际改名显示“已保存”，关闭详情后列表同步为“本地服务器 · 改名验证”。配对与撤销页面入口仍待实现。

## 真实服务器列表与创建页面（2026-10-31）

真实工作台增加“我的服务器”，复用 shadcn Table/Dialog/Input/Button、公共查询/命令与中英文词条，支持列表、分页、手动刷新、控制连接状态与创建。110 项回归、类型检查及构建通过。本地 8788 已应用 0013—0016；浏览器验证空态、创建表单和成功返回列表，留下 owner 的“本地服务器 · UI 测试”（pending，无 Agent）。配对、改名、撤销页面入口、英文与移动端浏览器检查尚待完成；没有将心跳展示当作代理监控完成。

## 服务器凭证撤销 API（2026-10-31）

开放 POST /api/v1/machines/{id}/revoke，JSON {} 与 If-Match；所有者会话或拥有 machines:enroll 及服务器资源授权的 Key 可调用。原子撤销机器/配对凭证并记录审计，旧版本重试拒绝；不代表远端代理已停止。110 项默认回归、类型检查和构建通过。真实 Go 联调现已通过公开 HTTP 完成创建、签发与撤销，撤销后下一次心跳退出；真实管理页面、重新配对及内核控制仍待实现。

## 配对令牌签发 API（2026-10-31）

开放 POST /api/v1/machines/{id}/enrollment：JSON {}、If-Match 与 Idempotency-Key；Key 独立要求 machines:enroll 和明确服务器范围。签发 10 分钟令牌并撤销旧未消费令牌，原文只在私密响应与加密幂等记录中存在；替换、消费或到期后不可从签发记录恢复。0016 扩展重试记录类型。109 项默认回归、类型检查、构建通过；真实 Go/workerd 联调通过 HTTP 创建→签发→Go 配对及重复恢复→心跳→内部撤销后退出。撤销管理 API、真实页面、代理内核及用量监控仍待实现；新迁移尚未应用人工预览。

## 服务器创建与幂等保存（2026-10-31）

开放 POST /api/v1/machines，创建 pending 服务器；要求 Idempotency-Key，同一凭证同内容并发重试返回同一记录。API Key 要求 machines:write 和 machines.allow_create=true，新 ID 原子加入其资源范围；100 个授权 ID 满额时整笔回滚。0015 扩展创建重试记录，服务器改名或进入配对后旧创建结果不再重放。OpenAPI 与 skill 已同步，108 项回归、类型检查和构建通过。迁移尚未应用人工预览；配对令牌签发 API、真实服务器页面及 Key 选择器仍待实现。

## 服务器改名 API（2026-10-31）

开放 PUT /api/v1/machines/{id}，仅接收 name，要求带引号的 If-Match；API Key 需要 machines:write 与显式服务器 ID。复用所有者事务校验和原子审计，并发相同版本仅一个成功。OpenAPI 与产品 skill 已同步；107 项回归、类型检查、构建通过，覆盖非所有者、错误 Origin、缺失版本、无 scope/资源范围、已撤销密钥及并发修改。服务器创建、配对令牌签发、真实管理页面仍待实现。

## 自建服务器读取 API（2026-10-31）

开放 GET /api/v1/machines 与 /api/v1/machines/{id}：只读自己的服务器，所有者角色不绕过资源所有权；API Key 同时要求 machines:read 和 machines.existing_ids 显式范围，旧 Key 未配置则无服务器权限。最多 50 条游标分页，响应无机器凭证与配对秘密。OpenAPI/capabilities 和产品 skill 已同步。106 项默认回归、类型检查及构建通过，包含 52 台机器分页、跨成员/错误 scope/空范围/撤销拒绝。创建、修改、配对令牌签发仍为内部服务；真实服务器页面及 Key 机器选择器尚待接入。

## Agent 配对命令与持久身份（2026-10-31）

已接通 POST /api/v1/agent/enroll 与 Go enroll 命令：机器凭证在请求前原子保存到私密目录，绑定面板地址，重复配对复用身份；control 支持只读加载身份。真实 Go → workerd → D1 联调验证首次配对、重复恢复、心跳写入与撤销后退出。Go race 测试、类型检查、105 项默认测试及前端构建通过。边界与操作见 [Agent README](../apps/agent/README.md)。以下较早记录中的“无配对路由/命令”已被本节取代；所有者管理 API/页面、代理内核及用量监控仍未完成，初版目标继续进行。

## 配对应用服务（2026-10-31）

新增 MachineEnrollmentService：配对专用 pe_ Bearer、Agent 提交 pm_ 机器凭证、输入严格校验和令牌级限频。相同凭证并发请求一个首次消费、另一个恢复原 machine_id，不增加第二个凭证；更换凭证重放被拒绝。数据库只保存摘要，返回仅 machine_id/replayed。类型检查及机器 D1 测试通过。尚无配对路由和 Agent 本地凭证保存流程。

## 真实 Agent 联调与配对恢复（2026-10-31）

真实 Go control 进程 → 回环 workerd → 隔离 D1 心跳写入已通过，撤销凭证后下一次心跳退出，日志不含令牌；认证回归 12 项通过。修复机器路由被浏览器同源认证中间件拦截的问题。集成命令：node --test --test-timeout=60000 apps/worker/test/integration/machine-agent.ts。

新增 0014 将已消费配对令牌绑定原 credential_id，支持在原令牌有效期内凭相同机器凭证确认配对结果；错误凭证、过期或撤销均不可恢复。类型检查和机器 D1 测试通过。Agent 需先安全保存拟用机器凭证再发配对请求；此交付流程和 HTTP 配对入口仍待接入，不能视为完整注册已实现。

## Go 心跳客户端（2026-10-31）

Worker 已开放机器专用 POST /api/v1/agent/heartbeat，4 KB 请求上限、机器级限频、no-store，OpenAPI 单独声明 MachineCredential；此前全量 104 项测试和构建通过。Go internal/control 新增固定地址心跳客户端，拒绝重定向，限制并严格校验 ACK，区分 401 与 429/5xx，不暴露响应正文或凭证。Go race 测试通过。尚未接入命令行与真实 Worker→Go 联调；服务器管理和配对 HTTP 入口仍缺失。

## 心跳时间规范化（2026-10-31）

接收时间默认由服务端产生，内部测试注入时间须符合 ISO 格式，统一转换 UTC 毫秒格式后比较与存储。D1 测试验证带时区偏移的时间规范化、毫秒精度、无效时间拒绝及服务器时钟回退不覆盖最新状态；重复心跳仍不续期。类型检查与定向测试通过，网络入口仍未开放。

## 心跳原子写入基础（2026-10-31）

新增内部 MachineHeartbeatRepository：事务内校验机器凭证/配对状态/所有者，按 boot_id 和 sequence 去重；重复上报不刷新接收时间，切换到新 boot 后旧 boot 迟到上报不覆盖当前状态。真实 D1 定向测试覆盖重复、新序列、重启、旧进程迟到和撤销后拒绝；类型检查通过。尚无 HTTP/Go 心跳调用，接收时间规范化、重启会话界定和保留上限仍需完善。

## 机器身份与撤销基础（2026-10-31）

内部机器身份查询仅接受有效凭证、paired 机器和 active 所有者；配对令牌不作为机器凭证。新增所有者版本校验的撤销事务，原子撤销机器凭证及配对令牌并标记 revoked，不声称远端代理停止。D1 测试覆盖所有者停用、非所有者撤销拒绝、撤销立即失效及不能直接重新签发；类型检查通过。仍未开放 HTTP 或 Go 调用，后续上报需在事务内重验身份，不能仅依赖预查询。

## 配对令牌原子消费（2026-10-31）

内部存储新增配对消费事务：核验令牌有效期、未使用/未撤销、机器 pending 与所有者 active，原子写入独立凭证摘要、消费令牌并改为 paired。真实 D1 测试覆盖到期拒绝、两个并发申请仅一个成功及再次消费拒绝；类型检查通过。尚无网络配对入口，响应丢失恢复、机器令牌生成/安全持久化及撤销流程仍需实现，不能报告 Agent 已配对。

## 服务器所有者存储与配对签发（2026-10-31）

内部 MachineRepository 支持会话所有者创建、读取、版本校验改名，以及 pending 机器的十分钟配对令牌摘要签发。签发事务撤销旧未消费令牌并递增机器版本，记录审计，不保存令牌原文。实际 D1 测试覆盖非所有者 owner 拒绝、过期版本冲突、撤销会话与令牌替换；类型检查通过。此前 0013 迁移全量回归 101 项通过。机器 Key 策略、令牌原文生成/一次性交付、消费与恢复、HTTP/Go 配对尚未接入。

## 自建服务器存储准备（2026-10-31）

新增 0013_machines：服务器、配对令牌摘要、独立机器凭证摘要和按 boot_id 的心跳序列表。每台机器只能有一个未撤销凭证，接收时间与心跳必须同时存在，序列限制为跨语言安全整数。类型检查及三项契约/存储测试通过。尚未实现一次性消费、配对恢复、心跳去重事务或 API，不把建表当作功能完成；迁移未应用人工预览。

## 自建服务器契约基础（2026-10-31）

新增 Machine/心跳共享契约：配对状态、期望/应用版本、boot_id/sequence、采样时间与服务端接收时间分开。控制连接超 90 秒标记 stale，不把心跳失联解释为代理停止；报告体不能自选机器/成员身份或上传原始日志。类型检查与两项契约测试通过。Go internal/control 已有面板地址校验、无重定向 HTTP 客户端，race 测试通过；均尚未接入配对/心跳 API 或命令行，capabilities 不声明机器管理。

## 来源使用记录切片汇总（2026-10-31）

真实下载聚合、所有者 API、双语详情表、独立 Key 权限和 Agent 工作流已接通；当前授权列及分组审批/移出/归档状态已有 D1 测试。参见 [实施与验证记录](records/2026-10-31-source-usage.md)，其中列出尚未完成的浏览器验证及产品边界。完整初版目标仍进行中。

## 使用页面与密钥授权入口（2026-10-31）

来源详情已有真实双语使用名单弹窗，复用 Table/Modal、异步错误状态和分页；浏览器验证本地 owner 来源显示 2 份启用引用、0 次分发。随后修正无历史记录文案为“暂无获取记录”，明确功能启用前下载不回填。API Key 创建页已补 sharing:usage:read 选项，单独选择此权限也展示来源资源选择器。类型、双语检查及构建通过；新密钥表单浏览器验证、英文/移动端验证与当前授权状态尚待完成。

## 使用名单 API（2026-10-31）

开放 GET /api/v1/sources/{id}/usage，复用 SourceUsageService，API Key 需 sharing:usage:read 及来源显式资源授权，来源所有者会话可查。响应 private/no-store，成员 ID 游标分页，返回启用/暂停引用数与分发聚合，不返回私人订阅信息。OpenAPI/operations 已同步（49 项操作）。全量 98 项测试通过，类型检查及前端/Worker 构建通过；使用页面、当前授权状态和 Agent 工作流说明仍待完成。

## 使用名单共享契约（2026-10-31）

增加 sourceUsageResponseSchema 与类型：成员公开身份、启用/暂停订阅引用数、分发次数及可空时间；内部查询结果统一经过契约校验。零分发必须没有获取时间，有分发必须具有顺序有效的首次/最近时间，额外隐私字段被拒绝。引用查询包含尚未下载成员，按成员去重，不返回私人订阅名称。类型检查与契约、实际 D1 查询测试通过；尚未新增 HTTP 操作或页面。

## 使用记录内部读取与权限验证（2026-10-31）

SourceUsageRepository 增加所有者限定的分发聚合分页查询，仅返回成员 ID/昵称和首次、最近时间及次数；非来源所有者的站点 owner 仍被拒绝。实际 D1 回归覆盖安全字段、游标边界、多来源后续校验失败时整批回滚、缺少资源策略的 Key 拒绝、会话撤销后的读写拒绝。此为内部数据层，HTTP usage scope、引用统计、当前授权状态与前端名单尚未接入，不新增 capabilities。类型检查通过。

## 分享使用隐私提示（2026-10-31）

真实订阅新建/编辑表单在保存按钮前增加中英文常驻提示，并通过 aria-describedby 关联按钮：说明记录归属订阅所有者、贡献者将可见的公开身份/聚合字段，以及私人订阅和浏览历史不公开。查询名单 API/页面仍待完成，使用将来时避免声称当前已经可查。上一轮分发接入的完整回归为 97 项通过、无失败或跳过，0012 已应用本地人工预览数据库；下方早期存储准备条目的待验证状态已被此结果替代。

## 分发聚合接入下载（2026-10-31）

真实订阅下载在最终渲染成功后写入 source_usage_summaries，事务重验主体、来源授权/版本和账户/策略版本；裁剪来源、必选失败及未知入口拒绝不记分发。内部生成默认不记录，下载明确启用。新增真实 D1 聚合/回滚测试和下载成功后失败请求不增计数断言。查询 API、贡献者页面和保存前隐私提示仍未实现，尚不是完整“谁在使用”功能。当前类型检查、前端及 Worker 构建通过，完整测试结果见本轮验证输出。

## 分享使用记录存储准备（2026-10-31）

新增 0012_source_usage 聚合表：按来源和成员记录首次/最近分发时间及次数，外键清理、唯一性和时间约束已有独立 SQLite 测试通过。尚未接入下载事务、读取 API 或真实页面，不能据此展示使用统计；capabilities 保持 alpha.10。迁移尚未应用人工预览数据库。类型检查通过；全量回归正在验证，不能沿用此前 95 项结果作为本次通过证据。

## 真实订阅页面与下载（2026-10-30）

alpha.10：48 项操作，支持一次创建、节点选择、私密链接复制、暂停/恢复与重置，下载复用原子 IP 准入和实时授权。95 项测试、构建和官方 Mihomo v1.19.33 完整/裁剪配置校验通过，8788 浏览器与实际下载已验证。client_targets 声明 clash-meta，仅 SS/Trojan；并不代表真实节点连通性已验证。分享使用记录、订阅成本记录、模板脚本和自建节点 Agent 等仍待完成。见 [实现](subscriptions.md)、[验证记录](records/2026-10-30-subscription-download.md)。

## 个人订阅管理 API（2026-10-30）

alpha.9 新增六项个人订阅管理操作，合计 46 项；正式会话与 API Key 共用服务，保存时核验来源与固定节点，默认凭证加密保存。90 项测试、类型检查及构建通过；本地预览已迁移 0010/0011。下载和订阅主页面尚未开放，client_targets 仍为空。见 [实现](subscriptions.md)、[验证记录](records/2026-10-30-subscription-management.md)。

## 个人订阅存储基础（2026-10-30）

新增共享订阅输入契约、0010 迁移与原子创建/更新/暂停/恢复/默认链接重置存储操作。仍未开放订阅 API 或真实页面，下载授权与应用服务待接入。详见 [验证记录](records/2026-10-30-subscription-storage.md)。

## 订阅生成内部链路（2026-10-30）

已连接真实来源授权、加密快照、跟随/固定节点选择、必选来源规则、原子 IP 准入和裁剪后输出；81 项测试通过。仍无订阅 CRUD/下载路由或真实页面，capabilities 不变。见 [验证记录](records/2026-10-30-subscription-output-pipeline.md)。

## 内置配置输出器基础（2026-10-30）

新增 SS/Trojan 到 Mihomo 配置的内部输出函数，覆盖稳定节点名、YAML 凭证序列化、裁剪后的引用和空配置拒绝。尚未接入订阅 API，也未运行真实客户端；不更新 client_targets。见 [记录](records/2026-10-30-subscription-renderer.md)。

## v0.1-03d：跨成员共同账户名额（2026-10-30）

已将重复账户计数扩展到不同来源所有者，包括间接关联、严格共同策略、原子关联版本检查和历史 IP 摘要兼容。私有来源和各自设置仍独立；双语页面显示真正生效的共同额度，名单不暴露他人来源。0009 已应用本地预览，owner 5 / Bob 2 的样例共同生效为 2；跨用户私有读取仍返回 404。验证见 [记录](records/2026-10-30-distribution-accounts.md)。当前 alpha.8、40 个操作，无真实订阅输出，完整目标保持进行中。

## v0.1-03c：来源名额与重复关联基础（2026-10-30）

已实现真实双语名额页面、3 个策略 API、D1 原子准入、同所有者重复 URL/节点凭证自动关联与历史保留。71 项测试、类型检查、构建及真实 Worker → Go 抓取链路通过；本地预览已应用 0007/0008 迁移，并验证重复来源共用 5 IP／6 小时额度。当前提供 40 个实际操作，仍没有订阅输出。跨所有者重复账户处理、配置裁剪、模板/脚本与代理节点 Agent 未完成，完整目标保持进行中。见 [实现](source-distribution.md)、[记录](records/2026-10-30-source-distribution.md)。

## v0.1-03b：URL 来源与 Go 受控抓取（2026-10-30）

已实现 HTTPS 订阅导入、手动刷新/更换链接、加密 URL 与失败保留旧快照；双语页面和 API Key 共用服务。Go Agent 新增独立 fetcher 模式；节点内核管理尚未实现。57 项测试、类型检查、构建、Go race 和真实 workerd → Go → TLS 上游联调通过；当前 8788 预览已应用迁移并接入本地 9790 抓取服务。详见 [验证记录](records/2026-10-30-url-sources.md)、[来源库](source-library.md) 和 [部署取舍](decisions/0005-controlled-source-fetching.md)。仍缺更多协议、IP 准入、个人订阅闭环、脚本隔离与自建代理节点，完整目标保持进行中。

## v0.1-03a：真实手动来源库（2026-10-30）

已接入手动 SS/Trojan、加密不可变快照、私有/圈内/分组分享、批准成员与排除、归档/恢复及成本记录；双语真实页面和受限 API Key 使用相同业务。48 项测试、构建、workerd 跨账号及浏览器验证通过。详见 [来源库](source-library.md) 与 [记录](records/2026-10-30-manual-sources.md)。当前只提供安全节点摘要，URL 抓取、更多协议、IP 准入和订阅凭证分发尚未实现。

## v0.1-02c：邀请、活动与可靠重试（2026-10-30）

真实双语页面已接入邀请列表/撤销、本人资料与本人活动；创建分组、邀请和 API Key 支持原子幂等提交，含秘密的重试结果加密存储，已撤销或过期的结果拒绝重放。业务请求按成员聚合限流。42 项测试、类型检查、构建和 Worker dry-run 通过；本地 workerd 验证见 [记录](records/2026-10-30-identity-operations.md)。来源/订阅、隔离脚本和真实节点 Agent 仍待完成。

## v0.1-02b：真实圈子与受限 API Key（2026-10-30）

已接入公开成员目录、分组维护、用户角色/停用管理、站点名称设置及受限 API Key，真实工作台双语展示。35 项测试与构建通过，本地 workerd 联调通过；详情见 [圈子与权限](circle-access.md) 和 [验证记录](records/2026-10-30-circle-access.md)。仍需邀请管理、统一幂等、业务限流、来源/订阅和节点 Agent，不能称为初版完成。

## 本地测试账号（2026-10-30）

已约定并在 8788 独立本地预览中准备 owner、Alice、Bob、Carol 四个账号；真实登录、角色与退出已验证，三个普通成员创建邀请均被 403 拒绝。账号密码及使用范围见 [测试账号约定](test-accounts.md)。未增加默认生产账号或公开造数接口。

## v0.1-02a：真实认证与多语言（2026-10-30）

- GitHub OAuth 发起/回调、state/PKCE/一次性浏览器绑定事务与邀请消费已实现；网络以受控夹具测试，真实 GitHub App 尚未配置联调。
- 可开关邮箱密码登录、首次所有者绑定、7 天数据库会话、退出、近期认证改密、服务端频率限制和单次邀请创建已实现；密码默认关闭，配置版本防旧部署/会话恢复。API Key、成员管理及分组尚未接入。
- 正式入口提供 zh-CN/en 切换，初始化/认证/账号/邀请/错误与加载均使用翻译词条，保存语言偏好并本地化日期；旧交互原型仍为中文。
- 配置见 [认证](authentication.md)，文案约束见 [多语言](internationalization.md)。本轮验收见 [记录](records/2026-10-30-auth-i18n.md)。无云部署。

## 登录方式已确定（2026-10-30，设计）

GitHub OAuth + 邀请制为默认方案；邮箱密码通过 AUTH_EMAIL_PASSWORD_ENABLED 控制，默认 false，本地/CI 可显式开启。开关、关闭后的会话失效、账号绑定与正式认证测试要求已写入 [ADR 0004](decisions/0004-login-methods.md) 和 AGENTS。此处记录原设计决定；后续实现以上方 v0.1-02a 为准。

## 第一版 v0.1-01：真实实例基础（2026-10-30）

- 用户视角全流程复审已完成：[审查与问题修正](records/2026-10-30-user-design-review.md)。普通订阅统一为一次创建/更新，已纠正文档中残留许可和普遍设备前置步骤。
- D1 迁移包含实例、待验证所有者、审计记录；一次性初始化具有永久锁、幂等重放和原子失败回滚。
- 实现 health、capabilities、OpenAPI、system/status、setup 共 5 个端点；共享请求/响应 schema。未实现能力不出现在 discovery 中。初始化密钥不等于 API Key，未验证所有者没有会话。
- 正式构建/真实开发使用异步真实 API；开发演示独立入口，失败不回退假数据。移除侧栏重复空间卡。
- 类型检查、16 项测试、前端构建与 Workers dry-run 通过；浏览器与持久化验收见 [记录](records/2026-10-30-instance-foundation.md)。
- 本地使用见 [初始化指引](local-instance.md)。尚未部署，也不是完整可用内测版。下方旧演示记录保持历史语境。

## 成本与流量记录（2026-10-30）

- 服务器、分享来源、个人订阅默认链接可添加/编辑/清空月度成本、币种、每月流量额度和流量备注；列表展示摘要，自建来源引用服务器同一份记录。
- 仅作记录，不收费、不限制流量、不重置链接、不改变配置和分享范围；来源记录对有权查看来源的成员只读。当前仍是会话内演示，刷新重置。
- 验证见 [记录](records/2026-10-30-resource-records.md)。

## 页面辅助说明（2026-10-30）

- 使用官方 shadcn/ui Tooltip，统一 HelpTip 问号入口，支持悬停、键盘聚焦、手机点击及 Escape 关闭。
- 覆盖订阅/来源定义、节点数量与链接、客户端格式、节点选择、分享范围、分发 IP 窗口、监控统计口径、域名解析、模板脚本及 API 演示边界。关键提示仍直接展示。
- 验证见 [辅助说明记录](records/2026-10-30-context-help.md)。

## 一级导航（2026-10-30）

- 移除“高级工具”下拉菜单，模板与脚本、自建服务器、API 与自动化与日常入口并列显示；桌面和手机共用导航，支持当前页面高亮。
- 账户菜单与管理后台入口保持独立。

## 自建服务器演示与交互监控（2026-10-30）

- 自建服务器改为紧凑列表、运行概览、节点、使用情况、记录和设置；节点详情包含连接与证书，移除独立域名导航，旧 /domains 重定向到服务器。
- Recharts 3.10.1 懒加载折线图：速率、区间流量、在线人数、连接耗时、CPU/内存；服务器/节点筛选、1/6/24 小时、Tooltip、Brush 缩放、曲线开关及采样数据表。
- 新增待注册服务器和节点创建演示、端口校验、DNS/证书结果场景、节点启停、来源自动投影、在线去重与历史用量展示。
- 真实监控、安装器、DNS 授权/写入、证书签发、代理内核及业务 API 未实现。全部监控曲线为固定虚构样本；普通成员视角仍是 Alex 的角色演示，不是真实鉴权。
- 验证与边界见 [本轮记录](records/2026-10-30-infrastructure-demo.md)。

## 自建节点监控与域名设计（2026-10-30）

已补充健康分层、流量口径、在线成员、域名/DNS/证书生命周期、页面及 API 权限与验收方案，见 [自建节点设计](self-hosted-nodes.md)。参考本地 xboard-stack 部署经验；后续演示实现见上方。未操作参考项目或线上资源。

## 演示主流程与中性色主题（2026-10-30）

- 创建订阅改为单页选择来源 → 一次创建 → 自动获得默认示例链接；更新使用“保存并更新”，保留链接。
- 订阅详情改为概览、来源与节点、高级设置、更新记录；支持自动跟随/固定节点、暂停/恢复、重置示例链接。
- 模板 YAML、处理脚本 JavaScript、生成结果分开展示；采用懒加载 highlight.js 只读高亮。试运行只预览，不自动应用。
- 全站移除绿色品牌主题，使用 shadcn Neutral 浅色语义 token；保留组合布局与状态色。
- 本轮仅迁移订阅主流程及模板示例页，其他页面保留已有演示能力。二维码、多链接、完整版本管理、真实模板/脚本执行与业务 API 尚未实现。
- 检查、5 项测试、构建与桌面/手机交互验证见 [本轮记录](records/2026-10-30-neutral-subscription-demo.md)。

## 文档与页面重设计 v0.4（2026-10-30）

已更新资源/操作定义、页面地图、逐页线框与状态、API 高层命令和 ADR 0003。普通流程设计为选择来源 → 一次创建 → 默认链接；模板/脚本/生成配置分离。最初只更新文档，订阅主流程现已迁移为上方演示；未覆盖页面仍按 pages-and-flows.md 逐步实施，业务 API 未实现。

更新日期：2026-10-30。此文件必须随实现状态更新，不把路线图当作完成情况。

## 节点源扩展（2026-10-30）

- 新增手动多节点基础表单（只保留安全摘要）、来源编辑、朋友圈/分组分享选择。
- 分发 IP 上限与窗口设置、虚构 IP 试验；纯准入/共享规则单测。
- 仅演示：未接真实分发、持久化原子计数、IP 识别、凭证保存或协议转换。调研及生产边界见 source-distribution-policy.md。

## 演示页面第二版（2026-10-30）

- 日常导航重整为“我的订阅 / 来源库 / 朋友圈”，高级工具折叠，活动与账户进入个人菜单。
- 新建订阅向导；候选/已发布节点清单、搜索和分页；发布复制独立演示输出清单。
- 普通成员可浏览其他成员公开资料及可见分享；分组筛选、所有者维护演示分组；我的分享展示使用人、示例占位和待释放状态。
- 官方 shadcn CLI 引入 Button/Input/Textarea/Label/Select/Checkbox/Tabs/Table/Badge/Dialog/Sheet/DropdownMenu/Skeleton/Avatar/Sonner 等；页面标准控件已替换。
- 来源添加默认私有，所有者直接选择分享范围。完整设备配额、组授权与 API 仍未实现。
- 具体范围与验证见 records/2026-10-30-prototype-v2.md。

## 已实现

- pnpm workspace、React/Vite 静态 SPA 原型、Hono `/api/health`。
- 可点击成员页面：订阅列表、工作台、来源、共享池、只读模板、演示 API Key、活动、服务器空状态与账户。
- 管理后台原型：概览、用户停用/恢复/角色、邀请、站点设置、访问策略、资源隔离、额度、任务空状态、公告、审计。
- 订阅创建和更新一次提交，自动生成示例配置及默认链接；高级试运行独立；复制、重置和暂停/恢复示例链接。数据仅存在浏览器内存中，刷新重置。
- Tailwind + Radix 基础组件、路由模块拆包、桌面/手机布局、模态框焦点管理、减少动画偏好。
- Go Agent 版本输出与受控抓取模式；无代理内核。
- 订阅来源别名校验及基础测试。
- 产品/流程/页面/API 设计、配套 skill 草案；补充数据权限、订阅引擎与构建并发设计（均未实现）；补齐页面字段、按钮状态、移动端与逐页验收。
- 文档索引、开发规范和本地 references/ 参考代码目录。

## 新增设计：第三方来源共享与设备限制

已补充账户级设备预算、原子预留与暴露名额释放设计；上游许可状态已取消。真实容量控制尚未实现，详见 [设计](source-sharing-capacity.md)。

## 新增设计：分组、节点与分享使用

已补充朋友圈成员组、订阅候选/已发布节点列表、贡献者查看使用人和名额的设计。组新成员需贡献者确认；名单不暴露他人私人配置，分发不等于在线。第二版已实现上述演示视图，真实领域服务未实现。详见 [分组、节点与分享使用记录](groups-nodes-sharing-usage.md)。

## 未实现

订阅生成/下载业务、更多协议、自动刷新、模板引擎、隔离脚本、构建队列、订阅发布、节点通信；skill 可发现实际能力并按契约初始化；订阅业务 API 尚不可调用。
无远程仓库/CI 托管配置，无云资源或部署；许可证待决定。已提供 40 个实际操作的 OpenAPI；其余 API 文档仍为设计。

## 工程规范与待迁移项

已确认“现成组件/库优先，其次自建复用，再其次直接原生”，根 AGENTS 与 engineering.md 已落地约束。早期原型存在的原生标准控件已在第二版迁移；详见 [迁移清单](engineering.md#5-现有原型迁移清单)。第二版已引入官方组件并迁移标准控件；未完成项以本轮记录为准。

## 信息架构调整（设计）

针对使用入口不清晰，新增 information-architecture.md，统一输入来源、输出订阅、设备入口、分享及高级工具定义。目标日常导航为“我的订阅 / 来源库 / 朋友圈”，第二版已迁移日常导航与向导；剩余差异见本轮记录。

## 下一切片

按 [实施计划](implementation-plan.md) 补齐协议矩阵，把已实现的跨所有者账户 IP 准入接入真实订阅闭环，再完成模板/脚本及节点 Agent 本地联调。配置真实 GitHub OAuth App 后再验证外部登录回调；已完成的认证与双语基础见 v0.1-02a。所有新增真实页面同步中英文；初始化登记不代表身份验证成功。
原型入口 pnpm dev:web，真实入口 pnpm dev:live 或构建后的 Worker；前端 demo/ 不可作为真实领域服务或鉴权。v0.1-04 完成并验证客户端导入后才称为基础内测版。

## 验证记录

见 [基础验证记录](records/2026-10-29-foundation.md)。原型范围与验证见 [原型记录](records/2026-10-29-clickable-prototype.md)。历史检查不代表新改动已验证，提交前按开发流程重跑适用检查。

## 表单简化

已彻底移除上游共享许可字段、判断及页面提示。来源默认私有，所有者可直接选择朋友圈/分组；分享范围授权和分发 IP 规则保留。


## 历史执行位置快照（已由上方当前结论替代）

整体工程进度暂估 **60%**，不是逐项验收完成率。完整范围固定为 A0–A8、D01–D39/F01–F04，核算规则见 [对齐计划](design-implementation-alignment-plan.md)。

A7 真实页面/API 接入 **11/11（100%接入，非验收率）**：概览、用户、邀请、分组、站点、访问、审计、公告、用量、资源治理、运行任务。各页剩余验收条件以主计划A7缺口表为准，不因入口齐全关闭A7。

- 用户详情与停用/恢复/角色调整已接通；域测试16/16，最终双语浏览器2/2，普通资料抽屉复验通过。详见 [用户记录](records/2026-11-05-a7-members.md)。
- 概览失败记录→指定任务→审计已接通；取消竞态、生成重排、回执与撤权已验证。详见 [运行任务记录](records/2026-11-06-a7-operations.md)。
- 来源治理、用量限制与公告已接真实服务端执行，范围和边界见 [治理](records/2026-11-06-a7-resource-governance.md)、[用量](records/2026-11-06-a7-limits-contract.md)、[公告](records/2026-11-06-a7-notices.md)。
- 最近完整回归已结束：564/566，898529ms；两项历史迁移夹具修正后2/2通过，没有再跑一套。后续修改按记录定向验证，不声称单次566/566或全部设计已完成。
- 邀请并发消费、管理分组取消/冲突/扩员边界、旧站点迁移已定向验证。站点页恢复桌面表单/预览分栏与双P品牌，27个功能模块统一站点时区，最终相关双语浏览器3/3；见 [站点记录](records/2026-11-05-a7-site-settings.md)。
- 累计管理回归原运行193项通过、123个文件因短暂语法错误加载失败；修复后这些文件补跑382/382通过（768877ms，`/tmp/palsproxy-a7-management-recovery.log`）。这是分段证据，不是一次完整全绿。后续初始化/认证审计定向6/6，类型检查与构建通过。下一步继续审计全写入请求关联、Agent实际应用及A5/A6/A8原范围。

2026-11-06 A5新增停止确认、取消意图、独立清理租约和后台原结果核对；未知结果不释放占用，撤销DNS/Key授权不绕过。最终相关14/14、类型检查与构建通过，桌面中文/手机英文截图已查看。取消清理窗口固定24小时，超期/撤权后人工核对、持续续期与真实外部联调仍未完成；整体仍60%暂估。

A5 已接一次提交的测试证书申请、脱敏状态查询和按版本恢复，节点连接页与 API/skill 共用正式服务；API 权限/重放专项1/1、最终能力发现及双语浏览器7/7通过，类型检查与构建通过。已对比演示节点连接页与真实桌面/手机截图，保留节点内归属、双P品牌与分区布局。当前仅 staging；超期/撤权后的清理处置、持续续期和真实外部端到端仍待完成，整体仍为60%暂估。见 [签发流程实现边界](records/2026-11-05-a5-certificate-workflow-design.md)。

A6 自动化入口已补任务预设、指南、范围摘要与最近使用记录，定向 API 和双语浏览器共 4 项通过；本批未收口，详见 [A6 记录](records/2026-11-05-a6-automation.md)。A5 完整签发与其他原计划缺口继续保留。

完整范围仍以 [设计与实现对齐计划](design-implementation-alignment-plan.md) 为准，尚未完成。当前推进 A7剩余后台页面，A5证书完整编排与其他批次保持原验收范围。

- 已实现证书准备、原订单与 DNS 挑战编排、签发结果持久化、Agent 原私钥验证保存及接收回执；监听器支持精确任务/CSR/指纹绑定加载。
- 已接部署选择正式 API、安全状态读取、原请求重试恢复及机器配置绑定。接收和配置选择都不代表监听器已加载。现已新增受控证书身份上报、快照原子匹配及当前 loading 状态，见 [加载观测记录](records/2026-11-05-a5-certificate-loading-observation.md)。见 [部署 API 记录](records/2026-11-05-a5-certificate-deployment-api.md)。
- 尚未完成面板账户配置、其他终态任务收尾与续期轮换、版本变化后的再编排、持续续期及其页面。自动证书流程尚不能作为完整产品能力验收。
- 证书部署 UI 版本完整回归 534/534 通过（778689 ms），日志 /tmp/palsproxy-load-ui-full.log；类型检查、构建、中英文浏览器流程通过，手机 loaded 截图修复后已复验和查看。
- 节点证书卡片已接入真实状态和已接收证书部署；中英文桌面/手机浏览器流程与截图见 [部署 UI 记录](records/2026-11-05-a5-certificate-deployment-ui.md)。全站页面、协议矩阵和实际连接仍须按计划验收。

已补确认 CA 授权失败且 TXT 清理完成后的安全任务释放，旧历史保留、未知结果不释放；见 [失败释放记录](records/2026-11-05-a5-certificate-failed-release.md)。本版全量 535/535 通过（767822 ms），日志 /tmp/palsproxy-failed-release-full.log；类型检查与构建通过。下一步按 [签发流程设计](records/2026-11-05-a5-certificate-workflow-design.md) 实现统一状态与受限后台任务。

统一签发进度已接安全只读 API，与部署读取共用授权快照和加载判断，后台授权/租约及连续签发入口尚待实现。见 [统一进度记录](records/2026-11-05-a5-certificate-progress.md)。本版定向 8/8 通过，完整回归须核对 /tmp/palsproxy-progress-full.log。


## 2026-11-08面板正式部署前状态

sub2api完整core首次52/53顶层通过、Naive旧测试池恢复组失败；服务端夹具补停止拒绝与新连接恢复后6模式Linux/macOS定向三轮通过，原失败保留。正式sing-box/Cronet四个Naive组合新增不重载客户端的暂停/恢复4/4通过；默认Go HTTP3旧池的macOS超时边界仍单列，不混称已修复。远端容器已清理，原服务保持；没有第二轮全量回归，详见[兼容证据](client-compatibility.md)。云端具体创建确认仍待答复，原进度不变。

当前目标已由用户更新为完成第一版开发、部署和测试，原对齐计划继续作为范围与55项验收参照。sub2api专用临时SSH与受限远端运行预检完成：18个复用组合和三协议缺Brutal拒绝/恢复通过，临时容器已删除，现有服务保持。Cloudflare D1创建被自动审批在执行前拒绝，具体云端创建/部署清单等待用户明确确认；没有云端变更。原49/55、88.5%保持。

用户指定sub2api测试机：专用Ed25519临时SSH公钥已安装，严格主机密钥校验且禁用agent/其他身份的实际连接通过；私钥仅在本地Git忽略目录，7天有效。远端/root/palsproxy-test已创建，已有服务未改动。后续服务端测试默认使用项目连接，规则见AGENTS.md；Cloudflare部署仍待原动作清单确认。原49/55、88.5%保持。

用户选定palsproxy.revol.one，先验收面板。个人账号下该主机名无既有Worker绑定，公开DNS为NXDOMAIN；本地忽略的部署草稿及独立0600秘密文件已准备，定向dry-run通过。D1 ID仍待获准创建后填入，GitHub OAuth凭据已本地填齐并检查；没有创建资源、部署或修改DNS。原公网Agent阶段后置不删范围，原49/55、88.5%不变。

用户重新登录后，当前个人Cloudflare账号已确认；两个候选zone均active，palsproxy名称前缀的Worker/D1无冲突。最小部署资源清单已写入[部署准备](deployment.md)；最终域名已选palsproxy.revol.one，本轮面板部署待确认，Linux测试机已指定sub2api并完成临时SSH接入；尚未创建云端资源或部署。该预检不等于公网验收，原49/55、88.5%不变。



## 2026-11-08 独立验收批次前状态快照

## 当前批次

正式站点当前版本945a6b3b-79dd-4ea1-8342-fed0865ec9d2。本批已完成受限临时Key→新建服务器/节点→Agent配对和运行ACK→生成Mihomo、sing-box、Surge订阅→Linux Mihomo真实SS TCP/UDP→实际用量与页面曲线的公网链路；首次测试机器的撤销会使Agent自行退出。真实发现并修复新建managed source未加入Key资源授权的问题，18项专项通过。同一会话GitHub重新验证及复制失败提示已补齐。唯一完整JS回归812项：810通过、0失败、2个原生可选环境用例跳过；类型检查、构建通过。详见[本批公网验收](records/2026-11-08-public-api-agent-acceptance.md)。

用户已授权创建1天临时验收Key；限本轮新资源及个人活动，秘密仅存忽略目录0600，结束验收后撤销，同类已授权限时Key无需重复确认。Linux实际代理成功不覆盖Mac原生公网失败、Surge原生未验、DNS/CA、脚本预算及许可缺口，原49/55、88.5%保持。

公网GitHub回调定位到RFC9207 issuer配置错误：原github.com与现行github.com/login/oauth不一致，oauth4webapi在令牌交换前拒绝。固定issuer已修正并部署，12/12认证专项及类型检查通过；错误issuer/state仍拒绝，未放松认证。真实GitHub回调、Owner绑定及进入我的订阅已验证，首次绑定不再要求初始化密钥，原A8.5仍未签收，百分比保持。详见deployment.md末节。

历史正式前端入口更新时的交付归因：943模块项/89个npm包集合未变化，57个发射文件匹配当前dist，60个公网静态文件正常TLS读取并全部SHA-256一致。旧快照保留于忽略目录，历史证据见dependency-notices.md；后续版本不沿用该字节快照；不以静态文件匹配代替远端Worker、OAuth或业务验收，原进度保持。

用户明确确认按清单部署后，个人Cloudflare账号已创建D1 palsproxy-production并应用122项迁移，上传四项独立目标秘密，部署同名Worker/静态SPA并绑定https://palsproxy.revol.one。当时版本ac9b5ef9-afef-4624-b5c1-7c705de2a8c1；HTTPS入口、数据库迁移/外键、认证开关和未登录/错误密钥/跨站拒绝已验证。初始化页面已复用批准双P，桌面/手机无横向溢出，实际中英切换通过。用户已确认Revolution1（已验证主邮箱）作为首位Owner，正式初始化API返回201；GitHub首次绑定及Owner会话已通过真实公网浏览器验证；脚本执行保持关闭，外部抓取/签发/探测尚未部署。该部分进展未关闭整条A8.5，原49/55、88.5%保持。详见[部署记录](deployment.md)。

sub2api完整core与Naive原失败及恢复证据继续保留，未重新跑全量回归。专用SSH已就绪，现有服务未改；Agent已在隔离测试容器中完成公网配对及SS真实传输，详见[兼容证据](client-compatibility.md)。

A8.4交付告知修复：实际macOS Agent含purego，旧清单只覆盖Linux而漏收；现补三平台与准确CGO范围，309版本/509原文。实际Worker、前端与三个Agent的范围/哈希和原文归因已归档；21个Worker上游映射项与直接源文件匹配分开。许可check仍只因两个完整原生bundle缺口退出1，没有把技术归因当作发布批准。业务未改，不重复全站/Go/页面回归，原进度保持。

A8.4当前恢复交付补验：正式CLI恢复2/2通过，新增独立插件密码密文/恢复后安全读取、Surge目标/链接及原撤销边界验证。全新临时目录正式Wrangler应用122项迁移，计数/外键/只读完整性及重复执行通过；类型检查通过。只补受影响恢复专项，未重复JS或Agent全包，未读写8788现有数据。见[恢复证据](local-backup.md)。原剩余门槛与进度保持。

A5.7 Linux运行能力修复：真实发现缺少tcp-brutal时三协议仍ACK running，现共用库的真实socket检查后拒绝并保留失败修订。Linux三协议三轮拒绝/端口释放/关闭Brutal恢复，以及普通复用18组合均通过；macOS专项race通过。唯一Agent全包race通过（core161.133s、probe4.184s）。正向tcp-brutal仍待有模块环境，原进度不变。

原范围复核与最新Workers部署包检查完成：已把来源插件导出与自建Agent运行分开，旧插件版本和所有平台不再作为无依据的强制扩展待办；未声明能力、已知失败及原验收门槛完整保留。当前矩阵见[兼容矩阵首节](client-compatibility.md)。最新部署示例本地dry-run通过，gzip860.38 KiB、63份静态资源；未部署或修改云端资源。

A5.7 ShadowTLS 2/3、Restls TLS1.3来源插件已贯通独立插件密码、私密设置/留空保留/跨类型换密钥、Mihomo输出及共用双语表单；18/18原生组合、8/8专项和双语页面/6张截图通过。唯一全站809项808通过、1项旧断言失败；修正配置标记误判后受影响文件8/8通过，未重复全站。类型/构建/skill通过；本地8788已加载四类插件能力。自建插件与未测旧版本仍未声明支持；它们是否属于必须实现的目标以原范围证据判定，不自动增加功能。

A8.4上一批已归档目标Rust构建图与509份原文，两版所需registry原文分别162/167、161/165，五个不同版本及完整发布范围仍待核，两完整bundle继续partial。证据见[依赖告知](dependency-notices.md)。

