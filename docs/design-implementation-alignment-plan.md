# 设计与实现对齐计划

2026-11-15授权规则修订：用户已确认分组分享覆盖当前及未来有效成员，不再要求新增成员逐人批准。下文相关授权快照/待确认描述仅代表旧实现或历史测试，目标以[产品规则](product-rules.md)为准；代码与测试尚待调整。

当前执行：第一版部署测试阶段。sub2api完整核心首次52/53顶层通过，Naive组旧池恢复失败如实保留；服务端新连接恢复夹具定向通过，正式sing-box/Cronet四组合不重载进程/配置暂停恢复4/4通过。默认Go HTTP3旧池在macOS的超时仍未宣称修复；云端资源创建等待具体确认。原49/55、88.5%保持，证据见[兼容矩阵](client-compatibility.md)与[当前状态](status.md)。

2026-11-08 SS2022 ChaCha独立成员端口已接通公开契约、Worker稳定槽位分配、容量等待、正式分享/订阅和双语页面。一个节点仍是一个资源，最多64个端口；容量不足保留有效成员，新成员无凭证，扩容一次保存。正式Mihomo和sing-box各1/1通过TCP/UDP、逐人用量、撤权/重入与暂停；正式API/分配/来源兼容专项5/5通过。浏览器发现并修复公布端口段缺失、手机容量数字错位，双语流程与截图对照已完成；本批唯一完整JS回归796/796通过、零跳过；Agent全包race的core通过，但原探测VLESS/gRPC失败。确定性复现gRPC异步绑定误报成功后已修复；十轮绑定/关闭专项通过，伴随探测矩阵另有一次VLESS/WS出口失败，修复后受影响core/probe完整包race通过（151.214s/2.389s），不将原全包写成通过，也不把VLESS/WS间歇失败归因于gRPC修复。最终类型/构建、skill和许可指纹已核对，308版本/190原文，原3项告知缺失仍非零报告。原49/55、88.5%保持，A5.7其余组合与公网门槛未关闭。


2026-11-08 连接复用批次已继续贯通共享契约、Agent快照/Fleet、Mihomo/sing-box输出、Clash导入、脱敏与来源/自建双语表单。两客户端各三个复用格式及三个协议共18个正式订阅组合通过，另有两客户端各3个无TLS/Vision/Reality组合通过，合计24项；含TCP/UDP、计量、撤权/重入与暂停；双语浏览器六个自建编辑和两个来源编辑/实际下载通过。截图对照后修正来源标签垂直间距，最终双语页面通过；唯一完整JS回归793/793。Agent全包首次有一处旧XHTTP/UDP超时，单项5轮及完整XHTTP高级组合10轮未再现，相关core包保留原断言/超时复验通过（162.175秒）；仍保留首次间歇失败记录，不将首次全包记为通过；Linux tcp-brutal仍未实测，A5.7整体与原49/55、88.5%保持。完整边界与证据见client-compatibility.md。


ECH三协议本地批次已集中验收：TLS Trojan/VMess/VLESS的正式Worker API、加密密钥保留/轮换、Agent快照/Fleet、URI/Clash导入、Mihomo/sing-box输出、脱敏预览及双语页面均已接通。两客户端各3/3完成正式订阅TCP/UDP、计量、撤权/重入/暂停，另各1/1证明错误ECH不会转发载荷或降级；实测组合为VMess/VLESS TCP与Trojan WS。来源清除ECH后原订阅更新及六个节点编辑流程通过，最终双语浏览器1/1（/tmp/palsproxy-ech-browser-final2.log，11208ms）；已对照截图调整字段到安全模式/传输之后，并在连接详情展示外层域名。唯一全站回归788/788、零失败零跳过（/tmp/palsproxy-ech-full.log，468560ms）；Agent全包race通过（/tmp/palsproxy-ech-agent-full.log，core171.521s），最终探测客户端互斥补验core/probe通过（/tmp/palsproxy-ech-client-guard-final.log），类型/构建和下载skill通过。其他原协议/组合、复用能力及公网门槛仍按原矩阵保留，未签收A5.7，原49/55、88.5%不变。

统一探测批次本地范围已集中验收：HTTP、SOCKS、VMess、VLESS、Trojan、普通AEAD SS、AnyTLS、Hysteria两代、TUIC、Mieru、Naive共十二类共用任务、独立身份/计量与实际清理。Xray复用公开UserManager，其他后端复用成熟库用户快照/认证和客户端；普通连接与epoch保持。正式Worker到固定公共HTTPS目标十二类均有独立闭环证据；新增六类首次5/6，Hysteria2单独复核通过，不伪称同次十二类全绿。唯一全站回归782项：781通过、0失败、1可选检查跳过（/tmp/palsproxy-probe-unified-full.log，465349ms）；Agent全包race通过（/tmp/palsproxy-probe-unified-agent-full.log，core162.449s），最终类型/构建与中英24页面流程通过。已查看Naive中文桌面/Mieru英文手机并对照节点演示，保留Neutral、双P和节点内布局；skill包已核对。许可305版本/188原文指纹一致，原3项缺失仍非零报告。SS2022共享密钥探测因自动审批拒绝保持禁用，公网执行器位置待验；A5.6保持部分，原49/55、88.5%不变。

交付核对增量（2026-11-07）：修正Agent README和version帮助中“仅Trojan”以及Naive H3/UoT未实现的过期描述，补齐probe/probe-serve命令和多协议运行说明。当前源码Linux amd64/arm64与darwin arm64三平台CGO_ENABLED=0构建通过，Linux为静态ELF，未声称Linux运行或公网部署通过。命令专项通过（/tmp/palsproxy-delivery-command-check.log，3.285s）；官方sing-box原生配置检查已显式开启，所在文件6/6通过、0跳过（/tmp/palsproxy-delivery-native-check.log），补充此前全站的可选跳过项，不改写原回归数字。未启动重复全站回归，原49/55、88.5%保持。

已完成 **XHTTP高级参数** 原矩阵批次的当前本地范围。来源/自建已共用32 KiB已知字段JSON、加密保存/安全标记、普通编辑保留/替换/清除、服务端与客户端角色投影及双语只读文件预览。真实Mihomo高级6组合和不支持目标2组合通过，覆盖双成员TCP/UDP、计量、撤权/重入/暂停与独立下载地址；Agent三协议高级内核和关闭专项连续五轮race通过。真实测试定位Xray关闭仅停监听、保留HTTP/2连接的缺陷，已改标准Server.Close；并修复并发closed标志竞态、Mihomo填充默认值及路径尾斜杠语义。中英来源/自建2/2通过，截图对照后修复窄屏预览撑宽。本批唯一全站回归771项：770通过、0失败、1项可选原生配置检查跳过（/tmp/palsproxy-xhttp-extra-full.log，457512ms）；Agent全包race通过（/tmp/palsproxy-xhttp-extra-agent-full.log，core150.542s），最终类型/构建和中英页面2/2通过，下载skill已核对。许可指纹已更新并核对305版本/188原文一致，原3项缺失仍非零报告。原49/55、88.5%保持。

**当前原计划验收：88.5%（49/55条，九批等权）。** 2026-11-07签收A8.2本地逐页字段/操作/状态及演示对照，D18临时读取失败丢草稿的最后缺口已修复并通过双语组合测试。A8.1/.4/.5及原A5剩余范围继续，未自动部署。当前证据见[任务矩阵签收节](records/2026-11-07-a8-task-matrix.md#a82-本地逐页签收2026-11-07)与[原条款进度](records/2026-11-06-original-acceptance-progress.md)。以下日期条目保留为历史批次记录，旧百分比不覆盖本结论。

2026-11-07 gRPC复杂路径原矩阵批次：旧服务名兼容，来源绝对单消息路径、自建可选多消息别名、共享角色校验、Agent自动派生独立方法和客户端投影已贯通。Mihomo自定义路径三协议3/3及自动别名1/1、sing-box标准绝对路径三协议3/3完成双成员TCP/UDP/用量/撤权/暂停；无法表达的sing-box嵌套路径据真实失败明确409拒绝3/3。内核单/多消息含UDP、正式API6/6及双语页面2/2通过，截图已对照演示，保留Neutral与双P。本批唯一全站回归763项：762通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-grpc-path-full.log，437252ms）；Agent全包race通过（/tmp/palsproxy-grpc-path-agent-full.log，core148.825s），类型/构建通过，下载skill同步。无新依赖/迁移，A5.7整体未签收，原49/55、88.5%保持。

2026-11-07 VLESS额外加密原矩阵批次：来源公开encryption、自建结构化设置、私钥加密保存/Agent下发、Mihomo输出与sing-box明确拒绝已贯通。普通编辑保留整条密钥链，认证链变化或关闭再启用换钥；独立成员UUID保持。API2/2、导入输出3/3、Go格式/绑定及18组真实内核专项、中英来源/自建页面2/2通过；正式Worker→Agent→Mihomo共12组合TCP/UDP/计量/撤权/暂停通过，sing-box不支持专项1/1。默认1-RTT；显式0-RTT在重载后首次旧票据请求会失败，确认没有载荷转发，下一次新握手成功。截图已对照既有演示，保持Neutral、双P与节点内连接/DNS布局。本批唯一全站回归756项：755通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-vless-encryption-full.log，441361ms）；Agent全包race通过（/tmp/palsproxy-vless-encryption-agent-full.log，core150.357s）。最终双语页面2/2补验、类型/构建通过，下载skill已同步；许可指纹核对305版本/188原文一致，原3项缺失继续非零报告。A5.7整体未签收，原49/55、88.5%保持。

2026-11-07 H2多Host原矩阵增量已贯通：兼容单值、列表完整导入/输出，真实5组合TCP/UDP/计量/撤权和双语流程通过。集中751项回归750通过、0失败、1可选项跳过，Agent全包race通过；截图复核补齐节点摘要传输名称，单独补页面验证。Mihomo VLESS/H2 UDP原缺口仍保留，其他原协议与公网范围继续；原49/55、88.5%不变。证据见[兼容矩阵](client-compatibility.md)。

2026-11-07 Trojan Reality原矩阵增量：来源、自建配置、密钥生命周期、Agent/Fleet、Mihomo/sing-box及双语页面接通；两客户端各1/1完成双成员TCP/UDP、逐人用量、撤权/重入/暂停。唯一整站回归745项：744通过、0失败、1可选项跳过；Agent全包race通过。截图对照后将目标地址与SNI成组、隐藏无关证书/传输字段；共享Trojan/VLESS布局专项2/2通过。原49/55、88.5%保持，A5.7其他原范围继续。 证据见[客户端兼容矩阵](client-compatibility.md)。

2026-11-07无TLS原矩阵增量：VMess／标准VLESS来源、自建、导入输出、Agent/Fleet及双语页面完成当前本地范围；Mihomo10组合、sing-box8组合真实TCP/UDP/计量/撤权通过。集中JS回归741项（740通过、0失败、1可选项跳过），Agent全包race通过；WS查询路径兼容修复后只做相关专项。客户端不能表达的组合明确拒绝，H2/VLESS UDP等原缺口继续保留。详见[兼容矩阵](client-compatibility.md)；原49/55、88.5%不变，不提前关闭A5.7。

2026-11-07集中推进A4/A5/A8：Mieru自建多端口完成契约/占用迁移/Agent/客户端/页面；原A4.2来源逻辑别名补齐SDK、模板、订阅、试运行及恢复；资产详情补草案模板选择脚本，分组权限失效清理旧编辑状态。唯一全站回归692通过、0失败、1可选项跳过，实际客户端及双语流程另有专项证据，见status与任务矩阵。原计划仍48/55、86.3%，没有以局部改动关闭整个A5.7/A8或改写验收范围。

2026-11-07 A5.7 Naive UDP-over-TCP已贯通来源/自建开关、导入/输出、Agent身份计量及双语页面。复用sing/uot与AnyTLS数据包转发路径。官方sing-box HTTP/2及HTTP/3的TCP/UDP双成员、用量、撤权/重入/暂停2/2通过；当前矩阵与剩余项见client-compatibility.md。A5.7整体仍有其他协议/传输和公网缺口，原计划48/55、86.3%保持。

2026-11-07 A5.7 Naive HTTP/3已贯通来源/自建API、Agent配置与运行、sing-box出站和双语页面。官方客户端经正式Worker/Agent完成双成员TCP及计量、撤权/重入/暂停；共用运行层覆盖HTTP1/2/3、部分启动回滚及零受众停止。当前证据见client-compatibility.md。UDP-over-TCP及其他矩阵缺口保留，48/55、86.3%保持。

2026-11-07 A8.3跨角色完整任务抽查已签收。原19类任务及邀请、生命周期、历史恢复、资产版本、DNS/证书、节点运维、后台分组和独立API agent均有统一条件证据。行为、截图、验证结果及剩余项见[任务矩阵](records/2026-11-07-a8-task-matrix.md)。A0–A8及D01–D39/F01–F04范围保持，原验收48/55、86.3%；A8其余四项继续推进。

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

2026-11-06 A0.3旧订阅页签、规范地址与浏览器历史/键盘导航已修复并验收，原计划进度更新至 **78.3%（约78%）**，43/55条已证实。证据见[逐条验收表](records/2026-11-06-original-acceptance-progress.md)。登录目标失权回退及A5/A7/A8其余范围继续。

2026-11-06原计划验收进度首次逐条核算为 **76.1%（约76%）**，替代旧60%工程暂估。55个原条款中42项已证实，采用九批等权。具体证据、13项剩余缺口和执行顺序见[原计划逐条验收复核](records/2026-11-06-original-acceptance-progress.md)。原D01–D39/F01–F04及协议范围继续保留。

2026-11-06 A1/A5 Hysteria v1批次。复用sing-quic v0.6.5、现有QUIC连接生命周期/证书/成员用量，新增Hysteria v1内核与Fleet配置、0113迁移、加密成员配置、URI/Clash来源、订阅投影和网页/API能力发现。复用BandwidthFields统一来源和节点表单，客户端上传对应服务端receive_bps、下载对应send_bps；默认上下行各100Mbps，可修改，下限与库的16384B/s一致。真实Mihomo暴露等待服务端确认的握手死锁，现于目标连接建立后调用库标准ReportHandshakeSuccess，失败返回脱敏HandshakeFailure；共享SOCKS/AnyTLS/QUIC race专项通过（/tmp/palsproxy-hysteria-handshake-race.log，3.515s）。真实Worker→Agent→Mihomo v1双成员TCP/UDP、用量、撤权/重入/暂停1/1通过（/tmp/palsproxy-hysteria-native-final.log，105293ms）。中英节点与手动来源浏览器各1/1通过（/tmp/palsproxy-hysteria-browser.log、source-browser.log）；已查看hysteria-create-zh-CN和hysteria-connection-en，对照此前演示连接页，保持双P、Neutral和响应式卡片，带宽方向在详情可读。订阅/来源/节点服务及迁移集中63/63通过（/tmp/palsproxy-hysteria-focused.log，21147ms）；最终Agent全包通过，最终检查/构建通过。补充Hysteria/TUIC空ALPN使用协议默认值，最终三协议专项3/3。最近全站回归仍为前一批633/633，本批使用定向验证，未重复全站回归。混淆/跳端口、Naive/Mieru、SS2022 ChaCha自建、Reality、其他组合及公网/全站验收继续保留。整体60%仍为待逐项核算的暂估，局部协议完成不关闭A5。

2026-11-06 A1/A5 QUIC 完整接入批次。Hysteria2/TUIC共享契约、0112迁移、控制面加密成员身份、Agent下发、来源URI/Clash导入、成员专属Mihomo输出、脱敏及编辑留空保留已接通，网页/API/能力发现共用同一契约。节点创建与连接页双语复用现有shadcn布局；TUIC新增拥塞控制选项，独立UUID始终按凭证处理。真实Worker→Go Agent→Mihomo两协议2/2通过（/tmp/palsproxy-quic-native-lifecycle.log，107075ms），覆盖不可信证书拒绝、双成员TCP/UDP、用量、撤权/重入与暂停。发现配置替换后QUIC已有会话重连超时，现通过库公开Listener扩展关闭全部已接收会话；已建立客户端跨修订race专项通过。发现上游TUIC池对象回调竞态，升级同系列sing-quic v0.6.5已有修复，许可证已同步。两协议节点双语浏览器、两协议手动来源双语创建/编辑/原链接更新均通过；已查看tuic-create-en、tuic-source-edit-en、tuic-connection-zh-CN、hysteria2-connection-en并与dns-connection-demo-desktop比较，统一双P/Neutral、桌面分栏与手机卡片，修正拥塞控件宽度。本批唯一完整回归633/633通过（/tmp/palsproxy-quic-batch-full.log，367510ms），类型检查/构建与最终Agent全包通过（/tmp/palsproxy-quic-batch-check.log、build.log、/tmp/palsproxy-quic-final-agent.log）。历史升级验证保持旧节点、配置版本和来源绑定。轻量review提出的跨协议身份问题经复核被既有服务层禁止切协议规则阻断，已撤回。Hysteria1、Naive、Mieru、SS2022 ChaCha自建、Reality及其他传输/混淆组合仍属于原范围；公网环境和全站验收继续。整体60%保持未逐项核算的暂估，不能据本批测试数提高或关闭A5。

2026-11-06 A5 QUIC Agent 批次。Hysteria2/TUIC 运行层使用 sing-quic v0.6.0，sing 升至 v0.8.2；SOCKS 继续组合成熟握手/封包接口，保留原 UDP 绑定与完整包长处理。整机配置新增协议参数、TUIC 独立 UUID、字段归属和范围校验，Fleet 复用证书加载、成员用量与修订生命周期，空受众关闭 UDP 监听。Agent 全包通过（/tmp/palsproxy-quic-agent-config-batch.log，core 34.437s）；新增 Fleet 生命周期与配置边界、原 QUIC TCP/UDP 双成员转发/撤权统一 race 专项通过（/tmp/palsproxy-quic-fleet-batch.log，core 5.247s，nodeconfig 1.518s）。覆盖重复修订不重启、撤权后端口释放、重新加入以及非法传输关闭旧监听。同步保存当前 sing/sing-quic 原许可证。Worker 契约/迁移/成员凭证投影、来源导入/订阅输出、网页与原生客户端整链路仍待接入，本批没有页面变更或新截图。整体60%仍为未逐项核算的工程暂估，A5保持未验收。

2026-11-06 A4/A8资产分享确认状态修复。发布/撤下确认固定到已读取的sharing修订和资产版本，读取失败或版本变化后清除旧确认状态，重试读取成功后由用户重新打开。中英桌面/手机503与403重读→确认关闭→重试不重开旧确认→仍未发布，以及原发布、朋友私有复制、丢回执复核、撤下后拒绝新读取流程一次通过（/tmp/palsproxy-sharing-recovery-browser.log，10010ms），类型检查与构建通过。已查看asset-sharing-publish-confirm-en，继续复用原shadcn确认对话框。整体60%暂估，按原A0–A8范围推进，本批采用定向验证。

2026-11-06 A2/A4/A8历史恢复生命周期批次。恢复窗口由历史列表行提升为列表页独立受控Sheet，历史503仍隐藏旧记录，但正在进行或未确认的恢复状态不随行卸载。恢复预览改为显式刷新，断网重连不自动发起新的POST预览替换确认token；明确权限拒绝关闭窗口并清除选择。关闭后优先回到原按钮，原行已隐藏/移除时聚焦历史区域。中英历史、只读预览与恢复组合3/3通过（/tmp/palsproxy-history-lifecycle-batch.log，31901ms）；追加权限失效/重试及过期边界的最终恢复流程1/1通过（/tmp/palsproxy-history-restore-final.log，7685ms）。验证恢复提交后丢回执→重连历史503→同一幂等键重试，预览请求数不增加、只新增一次修订，链接与设置按既定规则保留；403关闭后重新授权不会重开旧预览。最终类型检查通过，构建通过，已查看history-restore-success-en截图，保留原Sheet与成功状态卡片。未重跑完整回归，整体60%暂估，原范围继续。

2026-11-06 A8本地交付命令批次。正式备份/恢复CLI在当前数据库上保持来源/模板可解密、有效订阅可生成，以及已撤销Key/会话/链接拒绝；新增失败路径验证已有目录/目标保留、非应用数据库拒绝、失败新目标清理与校验值匹配后的数据库复核，2/2通过（/tmp/palsproxy-delivery-backup-final.log，4449ms），类型检查通过。使用部署示例执行本地Wrangler dry-run成功，63个静态文件、原始模块3464.80KiB/gzip780.91KiB，DB/ASSETS/变量可识别（/tmp/palsproxy-delivery-worker.log）。真实Wrangler CLI在独立临时目录应用111个迁移，记录数111、foreign_key_check空结果、再次执行无待应用项（/tmp/palsproxy-delivery-migrations.log、migration-check与migration-repeat日志）。补齐恢复新persist目录后显式迁移步骤、正式定时入口全部职责、签发执行器配置；纠正Agent/依赖README仍只写Trojan或证书未接的过期说明。sing v0.6.1及sing-anytls v0.0.11原许可证已保留且SHA256与模块文件相同，完整发布依赖许可核对继续待办。仅本地命令与隔离数据验证，公网绑定/预算/CA/OAuth仍待验收。本批无UI改动，沿用此前截图；整体60%暂估，完整范围继续。

2026-11-06 A1/A4/A7/A8集中浏览器批次5/5通过（/tmp/palsproxy-asset-notice-batch.log，46961ms），类型检查/构建通过。AnyTLS来源复用既有代理来源流程，覆盖中英创建、协议筛选/刷新、改名留空密码保留、字段不回显秘密、正式订阅下载、Mihomo配置加载、显式改密码后原链接输出更新。使用example.invalid合成节点，本批客户端证据为配置加载；实际TCP/UDP转发沿用此前自建原生矩阵。轻量review发现模板应用的资产/订阅读取503会卸载参数草稿，公告403会保留创建入口与已打开编辑器；现均复用queryAccessDenied，临时错误保留草稿、授权失败隐藏编辑器/动作，公告清除旧编辑状态。六类中英读取失败/拒绝/重试场景保持零写入，原有模板双阶段试运行/显式应用/取消和公告发布/撤下流程复验通过。已查看anytls-source-edit-en、asset-notice-denied-notice-en及asset-apply-proposal-en，参照演示模板页的Neutral、分区卡片与移动端间距；真实固定版本应用页按定稿业务增加目标与参数信息。未重跑完整回归。整体60%暂估，原A0–A8范围继续。

2026-11-06 A0/F01/D39与A5/A8服务器恢复批次。浏览器复现节点后台503重读导致编辑窗口卸载、草稿丢失（/tmp/palsproxy-machine-access-before.log）。MachineDetail/NodeDetail复用queryAccessDenied，临时错误保留原表单；明确授权失败隐藏内容并清除操作状态。DNS预期地址编辑器也在权限失败或资源切换后退出，恢复不重开旧窗口。保持节点重读失败时不展示新的编辑/暂停/归档入口，已打开编辑器仍保留草稿。中英服务器/节点/DNS六场景、503保留、403退出、重试及零写入最终通过；已有节点编辑/暂停/归档与身份稳定流程通过（/tmp/palsproxy-machine-recovery-fixed.log，2/2，38239ms）。本批组合先3/5通过，其余为清理期间route已处理错误和新操作入口回归；调整先关闭页面再移除路由，并恢复原入口限制后，仅复验两项。原组合中服务器深链接、DNS保存/取消和来源订阅恢复三项已通过（/tmp/palsproxy-machine-recovery-batch.log），不把分段结果称为单次5/5。类型检查/构建通过，已查看machine-access-node-en与machine-access-dns-en截图。没有重跑完整回归；A8其他用户任务及原范围继续，整体60%暂估。

2026-11-06 A0/D39与A8权限恢复批次。真实浏览器先复现订阅403重读后缓存名称仍可见（/tmp/palsproxy-resource-access-before.log）。共用queryAccessDenied提取既有授权失效判断，来源与订阅页头、复制/已显示链接和来源编辑器使用同一判断，拒绝后关闭来源本地操作状态；临时读取失败保留草稿。中英桌面/手机断网→重连重读、403隐藏、503草稿保留、重试恢复与零写入专项1/1通过（/tmp/palsproxy-resource-access-final.log，8793ms），后台站点/访问/限制缓存拒绝组合此前1/1通过。类型检查/构建通过，已查看resource-access-denied-en截图。测试最初使用焦点触发，但应用明确关闭焦点重读；最终改用浏览器正式离线/在线事件，无生产轮询配置修改。本批未重跑完整回归，A8其余任务及原范围继续，整体60%暂估。

2026-11-06 A5证书与调度证据复核完成。持续续期策略/页面及真实Agent本地换证已存在，旧当前执行位置的未实现描述已迁入历史快照。证书续期专项改走正式scheduled入口，验证并发派发只生成一个子任务、关闭后不新增及旧证书保留，5/5通过（32905ms）；中英浏览器经同一入口启用/派发/关闭/停止收尾2/2通过（20714ms），类型检查通过。已查看certificate-renewal-en截图。D09既有source-refresh-dispatch/delegations也已包含scheduled入口断言，不能重复报为完全缺失。公网CA/DNS/真实签发执行器、长期故障处置和A8统一任务验收继续待办。整体60%暂估；本轮未增加完整回归。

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

2026-11-06 A5新增停止确认、取消意图、独立清理租约和后台原结果核对；未知结果不释放占用，撤销DNS/Key授权不绕过。最终相关14/14、类型检查与构建通过，桌面中文/手机英文截图已查看。取消清理窗口固定24小时，超期/撤权后人工核对、持续续期与真实外部联调仍未完成；整体仍60%暂估。见 [证书流程记录](records/2026-11-05-a5-certificate-workflow-design.md)。

2026-11-06 A5 已接一次提交的测试证书申请、脱敏状态查询和按版本恢复，节点连接页与 API/skill 共用正式服务；API 权限/重放专项1/1、最终能力发现及双语浏览器7/7通过，类型检查与构建通过。已对比演示节点连接页与真实桌面/手机截图，保留节点内归属、双P品牌与分区布局。当前仅 staging；取消清理、持续续期和真实外部端到端仍待完成，整体仍为60%暂估。见 [证书流程记录](records/2026-11-05-a5-certificate-workflow-design.md)。

2026-11-06 管理设置批次补齐旧实例升级、当前Key授权、27个功能模块的统一时区显示，以及站点分栏预览和双P标志；最终相关浏览器3/3。邀请并发与管理分组入口已复核。累计回归原193项通过；加载失败的123个文件修复后补跑382/382通过（`/tmp/palsproxy-a7-management-recovery.log`），属于分段证据，不是单次全绿。初始化及认证审计后续定向6/6通过。

2026-11-06 用户管理详情、停用/恢复和角色调整已接通，域测试16/16、最终双语浏览器2/2、公开资料抽屉复验通过；A7接入11/11不等于验收关闭。最新全量为564/566，两项历史迁移夹具修正后2/2，后续按记录定向验收。整体仍60%暂估。见 [用户记录](records/2026-11-05-a7-members.md) 与 [运行任务记录](records/2026-11-06-a7-operations.md)。

## 进度追踪与范围控制（2026-11-05）

**原计划验收进度84.1%。** 已按下方固定口径核算九批原条款，明细见[原计划逐条验收复核](records/2026-11-06-original-acceptance-progress.md)。旧60%是历史工程暂估，后续以本表逐条证据变化更新。单条交付通过不代表整个批次或全站验收关闭。

A7可核对的辅助指标：真实页面/API接入 **11/11（100%接入，非验收率）**，为概览、用户、邀请、分组、站点、访问、审计、公告、用量、资源治理、运行任务。运行任务的控制边界和全站回归仍待完整验收。这是接入覆盖，不是验收率，不能替代九批原验收项计分或忽略已接页面的缺口。

- 范围固定为 A0–A8，以及 D01–D39/F01–F04 的原始要求；不得通过删项、降低验收条件或添加容易完成的新功能提高进度。
- 核算采用 A0–A8 各自原有验收项的完成比例，再按九批等权汇总；每项仅在代码、业务流程和适用的截图/测试证据齐备后计为完成。核算结果与暂估不同须明确说明，保留修正原因。尚未核算时不发布伪精确百分比。
- 每批记录：关联计划编号、完成的用户任务、实现文件、验证证据、剩余缺口、百分比变化理由。记录文档或增加测试本身不计功能完成。
- 开工前把改动映射到已有编号；无法映射的新增功能不进入当前交付。必要的基础修复说明其服务的既有任务，避免借机扩展产品范围。
- 按完整用户流程批量完成前后端、双语、文档，再集中截图对照和验收。开发途中只运行受影响检查；批次结束统一执行 check/test/build，Agent 改动统一执行 Go 测试。小改动不重复全量回归。
- 必要时使用轻量模型子 agent 做有明确边界的 review，主 agent 负责核实结论；避免重复读取全仓或重复测试。

2026-11-06 A7访问策略及其升级/恢复/页面边界已验证；单次完整回归546/548，两条旧邀请契约断言修正后定向2/2通过，最终相关浏览器3/3通过。完整证据见 [实施记录](records/2026-11-06-a7-access-implementation.md)。整体仍为60%暂估，未关闭A7。

2026-11-06 A7 更新：概览与只读审计已接真实 API、双语页面和定向验证，见 [批次记录](records/2026-11-06-a7-overview-audit.md)。A7 尚未完整交付，整体暂估60%保持不变；权限/用量/治理/任务/公告与全站验收继续保留，不以新增测试数提高百分比。

此前批次证据：A6/A7累计批次集中全量测试545/545通过，耗时816276ms，日志 /tmp/palsproxy-a6-a7-batch-full.log。概览与审计双语浏览器已验证并查看对照截图，下一批按 [访问策略契约](records/2026-11-06-a7-access-contract.md) 整体实施。该结果只证明对应测试覆盖的行为，不代表 A5 完整签发、续期、协议矩阵或全站验收完成。下一次进度更新先按本计划既有验收项核算，不新增功能来凑进度。

已新增统一签发进度安全读取，区分准备/验证/签发/接收/加载及未知外部结果；不代表后台自动执行。见 [统一进度记录](records/2026-11-05-a5-certificate-progress.md)。

失败任务安全释放版本已完成 535/535 全量回归，迁移/正式接口验证通过。下一步统一签发状态与受限后台编排，完整计划仍未完成。见 [失败释放最终记录](records/2026-11-05-a5-certificate-failed-release.md)。

确认授权失败且 TXT 清理完成的任务现可安全取消并释放节点/名称占用；未知结果继续保留。见 [失败任务释放记录](records/2026-11-05-a5-certificate-failed-release.md)。完整签发/续期仍未完成。

最新验证：证书部署状态/操作页面完整回归 534/534 通过，中文桌面与英文手机流程通过，最终截图已查看。下一步完整签发入口/编排与失败恢复；不关闭 A5 其余要求或 A6–A8。见 [部署 UI 最终记录](records/2026-11-05-a5-certificate-deployment-ui.md)。

节点连接页已接真实证书部署状态与已接收证书部署操作；已做中英文桌面/手机浏览器验证，完整签发/续期仍待完成。见 [部署 UI 记录](records/2026-11-05-a5-certificate-deployment-ui.md)。

已实现基于当前在线快照的受控证书加载确认；原任务/CSR/证书指纹原子校验，过期和重启不沿用成功。页面和完整签发/续期仍待完成，见 [加载观测记录](records/2026-11-05-a5-certificate-loading-observation.md)。

最新完整回归：证书部署 API/接收/配置绑定版本在代码冻结后 532/532 通过。下一步是实际加载确认与对应页面；本结果不关闭 A5–A8 或前序未验收项。见 [部署 API 记录](records/2026-11-05-a5-certificate-deployment-api.md)。

证书部署选择及安全状态读取已接正式 API，并支持原请求重试恢复；实际加载 ACK 与页面尚待接入。见 [部署 API 记录](records/2026-11-05-a5-certificate-deployment-api.md)。

已接内部证书部署选择与 Agent 配置绑定；成员入口、加载 ACK 和页面尚未完成。完整回归正在低并发重跑。见 [部署选择记录](records/2026-11-05-a5-certificate-deployment-selection.md)。

Agent 已增加校验保存后的接收回执，失败后复用缓存重试；接收不会修改机器配置或声明部署完成。部署选择和加载确认仍待接通。见 [接收回执记录](records/2026-11-05-a5-certificate-received-ack.md)。

Agent 监听器已支持精确原任务/CSR/指纹绑定的本机证书加载，真实 Xray TLS 握手验证叶证书指纹；私钥仅在本机内存使用。控制面部署选择、ACK 和页面尚未接通。见 [加载记录](records/2026-11-05-a5-issued-certificate-loading.md)。

managed 已通过显式 issued_certificate_ca 配置接入自动领取与原私钥校验保存，复用独立证书循环、缓存和退避；未配根保留准备模式，接收成功仍为等待部署。实际加载/部署 ACK 与页面继续。见 [自动领取记录](records/2026-11-05-a5-certificate-receive-loop.md)。

Agent 证书领取目录和原任务证书读取已接正式机器 API、共享契约、Go 客户端与原私钥本地接收函数；每次领取复核当前授权且不返回签发账户/claim。自动轮询、部署 ACK 与页面仍待完成。见 [证书领取记录](records/2026-11-05-a5-certificate-delivery.md)。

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

独立订单执行器和 Worker 调用适配已实现，本地 HTTP/CA 桩验证防重与回执恢复；正式派发、DNS 挑战执行、完整签发和部署继续。见 [执行记录](records/2026-11-05-a5-issuer-execution.md)。

签发账户操作员 CLI 已接通，真实进程验证本地初始化与只读状态；不代表执行器服务、签发或部署完成。见 [命令记录](records/2026-11-05-a5-issuer-account-cli.md)。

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

开头条目是倒序阶段记录，不是当前剩余工作清单；较早条目中的“待接入”应结合较新记录判断。整体范围、批次和完成门槛仍以后文执行清单及 A0–A8 验收要求为准，局部通过不关闭总计划。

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

## 执行摘要：先对齐用户任务，再逐页验收

计划已进入实施，目标是完整对齐已确认的设计，包括资源定义、操作细节、业务规则和页面效果。历史实现记录不等于本次重新验证；下面的批次状态须结合当前代码和证据复核。

### 最新执行进展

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

2026-11-04 A4 资产列表与固定版本详情已推进：模板/脚本分类、URL 分页/筛选、授权内订阅使用数及目标/SDK 声明已接通。详情拆分独立路由与说明/代码/版本/试运行页签，旧链接兼容，返回保留分类，切页签保留试运行参数。已对照中英桌面/手机截图修正子标题和间距。检查/构建通过，368 项回归通过，最终两个真实浏览器流程通过。共享/内置目录、完整版本清单与依赖详情、预览后应用到订阅仍未完成，D17/D18 与 A4 不关闭。 下一步补完整版本与依赖读取，再贯通从资产选择目标订阅、预览并明确应用；全站其他批次和订阅生成层待办继续保留。

2026-11-04 A4 所选来源同步记录已接入：原有同步事务记录前后快照，显示真实定时/操作触发结果及来源级新增、移除、改名；旧任务变化未知。API 与页面按当前来源权限过滤，错误刷新隐藏旧资料，稳定排序和分页。最终检查/构建通过，367 项回归全部通过，中英同步页及历史页浏览器已验证并检查截图。此能力不等于订阅级自动重建或客户端下载历史；相关生成结果、处理后节点差异及 D17/D18 资产流程继续保留，A4 未关闭。 下一步推进资产列表/详情与应用到订阅闭环，同时继续跟踪订阅生成层的未完成项；不能以来源同步记录替代它们。

2026-11-04 A4 保存/恢复的确定失败已接入：复用审计事件保存白名单错误代码，新增本人分页读取 API；网页更新记录增加“未应用的修改”，没有当前配置标记或恢复入口。0055 保留旧事件，未知网络/存储结果不伪装成确定失败。检查、构建和 365 项回归通过；迁移/分页/OpenAPI 专项及两个中英浏览器流程通过，桌面/手机与演示截图已检查。自动更新/节点变化及资产页面等尚未完成，A4 与全站计划保持进行中。 下一步先厘清来源同步与订阅生成事件的关联、权限和时间口径，再接入真实自动更新记录，不能伪造成功更新。

2026-11-04 A4 历史恢复新增来源/固定版本可用性诊断：所有选中来源（含可选）与资产引用逐项检查，返回安全引用列表；页面显示当前有权读取的来源名称。复用实际来源与资产服务，不运行额外脚本、不预留 IP；存储故障保持错误。检查/构建通过，364 项回归通过，中英桌面/手机对比及恢复浏览器 2 项通过，最终截图已检查。执行错误的完整结果、失败/自动更新记录及 A4 其他事项继续保留；全计划未完成。 详见 [A4 实施记录](records/2026-11-04-a4-model-review.md)。下一步继续失败/自动更新记录和资产页面复核；A0–A3 待验项及 A5–A8 范围不变。

### 本次执行入口与状态口径

后续目标已授权执行全部对齐计划，既有 A0–A8 范围保持完整；当前进展以上方最新记录为准，以下入口保留全站复核顺序。

1. **先刷新差异清单。** 对照定稿演示、页面规格、当前实现与已有验证记录，逐页标记“待核对 / 有差异 / 已修复待验收 / 已验收”。同一页面分别记录视觉、交互和业务状态，不能以接口已实现代替页面已完成。
2. **先验普通主流程。** 从登录、添加来源、选择来源到一次保存获得订阅链接，再修改配置、撤回分享并验证后续下载。优先处理权限错误、数据丢失和流程偏离；已正确实现的部分保留。
3. **接续当前未完成工作。** 项目状态记载 A4 已接入历史对比与确认恢复，但本次未重新运行验证。下一实施任务先核对这些证据，再完成依赖诊断、失败/自动更新记录和资产页面等剩余项；同时复核 A0–A3 的未关闭事项。
4. **按 A5 → A6 → A7 → A8 完成其余范围。** 每个任务同时交付前端、API、权限规则、双语及相应测试，不将整个后台或自建节点留作模糊的“后续优化”。

计划交付不代表页面重新验收完成。已有测试数量仅说明对应记录时的结果；当前是否通过，以实施时实际验证为准。第一轮复核后给出按页面排列的剩余工作量和依赖，再确定各批时间安排，不预先承诺未经核实的工期。

### 第一轮具体交付

1. **建立统一对照表。** 将每个演示页面、真实页面、详情页签和弹层映射到规格与 D/F 审计编号。逐项列出“定稿要求 → 当前实现 → 差异 → 修复位置 → 验收证据”，视觉与业务分开判定。
2. **走通五条用户旅程。** 添加来源并创建订阅；分享给朋友圈/分组并查看使用者；上传模板/脚本、试运行并应用；接入服务器并查看节点运行；用受限 API Key 完成同样的操作。后台另外按 11 页逐项核对。
3. **按影响安排修复。** P0 为越权、数据丢失、旧链接撤权失效等问题；P1 为主流程阻断、定稿功能缺失和保存语义偏离；P2 为布局、信息层级、提示与状态反馈。P0 先处理，每个用户任务内一起修复业务和页面，不将视觉验收无限后移。
4. **先交付一个完整闭环。** 复核“选择来源 → 一次保存 → 获取默认链接 → 修改后沿用链接”，将实际发现和修复形成桌面/手机对照。之后接续已有 A4 工作，同时保留 A3 未完成项；不因已有局部成果重做正确实现。

### 之后的里程碑

| 里程碑 | 覆盖范围 | 可检查的完成结果 |
| --- | --- | --- |
| M1 普通使用与分享 | A0–A3：登录、来源、订阅、成员/分组、我的分享、个人账户与活动 | 普通成员能完成完整任务；权限、使用统计、保存和失败恢复符合定稿 |
| M2 高级处理 | A4：资产、独立模板/脚本版本、参数、测试、应用、历史 | 本地测试、网页试运行、保存和实际下载行为一致；仅试运行不改变订阅 |
| M3 自建运行 | A5：服务器接入、节点、域名/DNS/证书、健康与用量 | 运维操作位于所属服务器/节点；图表和逐人用量有真实数据及明确口径 |
| M4 自动化与管理 | A6–A7：任务型 Key、skill 与全部后台页面 | 网页和 API 共用授权及业务逻辑；管理设置真实生效并可追踪 |
| M5 全站验收 | A8：全部页面、角色、语言、设备、异常及兼容性 | 所有差异都有结论和证据；外部未验证项单列，不冒充已完成 |

里程碑用于组织验收，不要求等待整批结束才展示结果。每个完整任务交付一次可运行效果、成对截图、业务验证和剩余清单。API、双语与组件化随任务完成，不留到最后补。

### 不允许在实现中悄悄改变的决定

- 来源默认私有，可分享到朋友圈或分组；普通成员能浏览成员公开资料及对自己可见的分享。
- 普通订阅一次保存获得默认链接，不新增普遍必经的构建、发布或设备配置步骤。
- 模板与脚本分工明确、固定版本；代码经 API 上传，网页只读高亮和真实数据测试。
- 域名和证书属于自建服务器/节点；监控采用成熟交互图表库，不用演示数字冒充实际数据。
- 分发请求 IP、实际在线 IP 和暴露名额分别定义；成本与流量参数仅作记录，不引入支付。
- 延续确认过的 Logo、shadcn Neutral、成熟组件优先、静态异步页面和中英文支持。

本节是执行摘要；具体范围以第 5 节 A0–A8 为准，逐项差异维护在关联审计/实施记录中。计划调整不得以缺少现有 API 为理由删去定稿功能。

## 本次对齐工作约定（2026-11-04）

本次按用户要求整理执行计划。交付目标覆盖全部定稿页面、功能细节和核心业务逻辑。现有实现记录作为复核起点；每项完成状态以对应证据为准。

当前执行入口（2026-11-04）：A4 已推进固定模板/脚本、参数、真实试运行及当前生成配置脱敏/完整查看下载。成功配置历史现有加密快照与列表/详情 API，0053 升级、链接保持、分页和权限验证已通过，当前整体检查/构建及 360 项回归通过。更新记录列表页已接入并通过中英浏览器、真实分页/失败恢复验证及桌面手机演示对照。恢复只读预览 API 已返回配置语义差异和首个阻断原因，共享保存/预览最终来源授权校验已补强，最终检查/构建、361 项回归及两个浏览器流程通过。页面差异抽屉已接入，显示来源/选择、版本/参数与校验状态，已有中英浏览器及截图验证。确认恢复 API 已实现绑定预览/当前凭据的五分钟确认、重新校验、原子历史和幂等回执，0054 旧数据升级及最终检查/构建、363 项回归、两个历史浏览器流程通过。网页确认提交及成功反馈已接入，最终三个浏览器流程验证取消、冲突重看、丢响应同键重试与过期禁用，截图已检查。下一步补完整失效依赖诊断和失败/自动记录，并继续 A4 其他未完成项；单个恢复闭环不关闭整个批次或总计划。详见 [A4 实施记录](records/2026-11-04-a4-model-review.md)。A0–A3 未完成的完整状态验收与 A5–A8 全部范围继续保留。

### 设计基准与差异处理

- 先核对最新用户决定，再核对信息架构、页面操作规格与已确认演示。页面布局参考演示，资源归属、保存时点和授权语义同时对照业务文档。
- 每个页面拆到可操作任务，逐项登记入口、字段、默认值、按钮、菜单、tooltip、确认、成功去向、取消和失败恢复。详情页签、弹窗、空态与移动端均纳入清单。
- 为每项记录设计依据、实际行为、差异类别、修复批次和验收证据。类别采用“缺失”“偏离”“已实现待验收”“已验收”；视觉与业务各自记录状态。
- 设计材料冲突时先记录冲突和影响。会改变资源定义、分享范围、正常操作步骤或已定稿功能的决定，单独提交用户确认；布局与组件细节按既有规范处理并说明理由。
- 缺少接口或数据模型的定稿功能，由对应批次补齐纵向实现。尚未验证的工作区改动保留为待验收，不凭代码存在更新完成状态。

### 执行与交付顺序

| 顺序 | 工作 | 用户可检查的产出 |
| --- | --- | --- |
| 1 | 复核 D01–D39、F01–F04，并补充遗漏细节 | 每页设计与实现差异表，明确已有证据和剩余任务 |
| 2 | 核验 A0–A2 普通主流程，复核 A3 未关闭项 | 来源选择到订阅链接的完整操作、朋友圈和分享使用情况、个人安全与活动 |
| 3 | A4 高级处理 | 模板和脚本独立固定版本、参数、真实试运行、显式应用、历史差异与恢复 |
| 4 | A5 自建服务器 | 连续接入流程、独立节点详情、服务器内的 DNS/证书、真实监控与逐人用量 |
| 5 | A6 自动化、A7 管理后台 | 受限 Key 与 skill 完成同一任务，11 个后台页面和管理动作逐项可用 |
| 6 | A8 全站复核 | 全页验收表、成对截图、角色与异常测试、兼容矩阵及外部待验证清单 |

每次修复按一个完整用户任务推进，共享契约、服务端规则、页面、双语及 API/skill 同步交付。普通订阅保持一次提交获得默认链接；模板上传和试运行保持显式应用边界。来源共享权限、分发 IP 窗口与真实在线观测分别验收，域名和证书保持在服务器/节点上下文内。

### 每批验收门槛

1. 演示与真实页面采用相同角色、尺寸和可比较数据状态，提交桌面、手机及关键弹层的成对截图，检查层级、间距、Logo、Neutral 主题和组件使用。
2. 从正式页面入口完成任务并验证保存结果，覆盖取消、返回、失败重试、版本冲突和重复提交。涉及权限的动作检查普通成员、所有者、管理员及受限 Key。
3. 检查真实统计口径、加载/未知/零值、双语、tooltip、键盘焦点和慢网反馈。前端复用成熟组件，页面/API 共用业务规则。
4. 每项附实现位置、浏览器验证和针对性测试结果；代码修改按仓库规则运行检查、测试和构建。涉及 Agent 的修改追加 Go 测试和实际运行验证。
5. 视觉与业务分别通过、跨批依赖落实后关闭该项。每批报告已完成内容、截图、尚存差异和下一步，外部部署验证按授权另行执行。

详细范围沿用下方 A0–A8；当前实现进度参见 [项目状态](status.md) 和 [逐页审计](records/2026-11-02-page-by-page-design-audit.md)。

### 开始实施前的检查点

本次交付为执行计划。下列任务按顺序进入实施，既有验证结果先核对记录与当前代码，再决定是否需要重跑。

| 检查点 | 具体动作 | 完成后可检查的结果 |
| --- | --- | --- |
| 基线快照 | 列出定稿演示路由、真实路由、角色、对应规格章节；标明演示没有覆盖但规格已要求的页面 | 每页有可追溯的对照依据，旧路由和详情页签有明确去向 |
| 差异刷新 | 按 D01–D39、F01–F04 对照当前代码和最新实施记录；把历史发现与仍存在的问题分列 | 避免将已经修复的历史描述重复当作待办，避免仅凭旧记录提前关闭当前问题 |
| 主流程复核 | 普通成员添加来源、选择朋友分享、创建订阅、复制链接、修改并继续使用原链接；分享者改变范围并核对后续分发 | 一条完整流程的页面对照和实际结果；发现权限或数据丢失问题时优先修复 |
| 当前批次收口 | 复核 D25/D26 最新实施证据，补齐仍缺少的账户整页、近期登录校验及活动异常路径验收；不重复实现已验证动作 | 当前会话保留、其他会话失效，失败重试语义明确；活动记录可读且只跳转到有权对象 |
| 后续批次 | 按 A4 → A5 → A6 → A7 推进，每批验收后进入下一批 | 模板/脚本、自建节点、自动化和后台的完整任务，以及明确的跨批依赖 |
| 全站关闭 | A8 回看所有页面与共同组件，核对迁移、兼容矩阵及外部待验证项 | 全站差异清单逐项有结论，视觉与业务分别有证据 |

审计中的“当前真实实现及差异”包含早期检查快照，实施时必须同时读取该文件顶部进度与最新分项记录。待办以复核后的差异为准；历史描述、测试数量和单张截图均不能独立作为关闭依据。

## 执行清单

目标是让每个已定稿用户任务在真实产品中完整成立，同时对齐页面的信息层级、操作细节和核心业务规则。本计划沿用现有逐页审计编号，已实现部分先复核证据，再处理剩余差异。

| 批次 | 页面范围 | 用户应能完成的任务 | 交付检查点 |
| --- | --- | --- | --- |
| A0 通用基础 | 导航、登录、邀请、通用表单 | 正确进入页面，返回原任务，取消或离开时保护草稿 | 路由映射、表单与确认组件、错误恢复统一；随每批复核 |
| A1 节点源 | 来源库、添加、概览、节点、分享与限制、使用、记录 | 添加订阅或手动节点，维护来源，控制分享，查看谁在使用 | 当前支持组合已有本地证据；复核同步、撤销、IP 准入及引用影响 |
| A2 我的订阅 | 列表、创建、概览与链接、来源与节点 | 选择来源，一次保存获得链接，调整选择并继续使用原链接 | 优先完成剩余选择规则、变更预览和异常路径，逐页验收 |
| A3 分享与个人空间 | 成员、分组、我的分享、个人资料、安全、活动 | 找到朋友的分享，管理自己的分享，查看并管理个人记录 | 公开资料与私有信息分界清楚，多角色操作结果一致 |
| A4 高级处理 | 模板与脚本、资产详情、订阅高级设置、历史 | 上传固定版本，以真实数据测试，明确应用，查看差异并恢复 | 模板与脚本可组合，试运行不自动应用，恢复重新校验权限 |
| A5 自建服务器 | 服务器列表、接入、详情、节点详情 | 连续完成接入和运行，维护节点内的域名与证书，查看监控与用量 | 真实 Agent 回报、交互图表、逐人用量、DNS/证书与故障恢复 |
| A6 自动化 | API 与自动化、Key 管理、skill 指引 | 用最小权限 Key 完成与网页相同的任务 | 每批同步业务 API，本批验收任务预设、示例和完整自动化流程 |
| A7 管理后台 | 概览、用户、邀请、分组、站点、访问、限制、治理、任务、公告、审计 | 管理成员及站点，了解操作影响和实际执行结果 | 11 页逐项验收，设置实际生效，权限及审计完整 |
| A8 全站收口 | 所有页面与跨页流程 | 在不同角色、语言、设备和网络状态下完成任务 | 视觉、业务、工程及兼容性证据齐全，外部待验证项单列 |

### 每页按同一流程推进

1. **确认设计基线。** 阅读页面规格、演示及最新用户决定，写清角色、入口、资源、字段、默认值、操作和预期结果。
2. **登记差异。** 分别记录视觉、交互、业务、API 和数据模型差异；标记缺失、偏离、已实现待验收或已验收，并关联 D/F 编号。
3. **完成纵向实现。** 按同一用户任务一起修改共享契约、领域服务、API、页面与双语文案，复用既有成熟组件和模块。
4. **验证真实流程。** 从页面正常入口操作，同时核对保存结果、权限负例、取消、失败恢复及重复提交；用受限 Key 检查相同业务语义。
5. **对照页面效果。** 对相同角色和可比较状态获取演示/真实截图，检查桌面、手机、中英文、弹层、空态和失败态；记录布局调整的理由。
6. **归档并关闭。** 实施记录保存证据，审计总表链接记录，status 更新实际进度。视觉与业务分别判定，通过全部相关依赖后关闭该项。

### A3 阶段执行记录（历史入口）

以下保留 A3 阶段的执行背景，当前入口以文首为准。A1 来源管理与 A2 订阅主流程已有分项实施记录，逐项复用已验证成果，相关高级处理、协议和全站依赖继续保留。A3 的目录筛选、公开简介、资料抽屉与分组标签已有记录，可见分享统计已补 311 项回归、三项浏览器及十张截图对照，见 [分享统计记录](records/2026-11-03-a3-member-share-count.md)。头像已补保存/移除、共享展示与旧数据升级，见 [头像记录](records/2026-11-03-a3-member-avatar.md)。分组摘要与完整名单已补当前验证，见 [分组名单记录](records/2026-11-03-a3-group-roster.md)。分组编辑已统一名称与名单原子保存，并补桌面/手机对照及失败重试，见 [原子编辑记录](records/2026-11-03-a3-group-atomic-edit.md)。成员变更及归档/恢复已补可见分享影响与快照确认，见 [影响记录](records/2026-11-03-a3-group-change-impact.md)。超过50个来源的完整浏览与跨页一致性已补，见 [分页记录](records/2026-11-03-a3-group-impact-pagination.md)。创建弹窗、草稿保护与丢响应重试已补，见 [创建记录](records/2026-11-03-a3-group-create-dialog.md)。删除流程已补，见 [删除记录](records/2026-11-04-a3-group-delete.md)。D15 本地任务主线已复核，见 [分组复核](records/2026-11-04-a3-group-review.md)，A7/A8 依赖保留。D16 已接入成本和直接停止分享，见 [分享操作记录](records/2026-11-04-a3-my-shares-actions.md)。批量使用/名额汇总与卡片内成员展示已接入，见 [统计与明细记录](records/2026-11-04-a3-my-shares-summary.md)。成员资料入口与逐人停止已验证，见 [成员操作记录](records/2026-11-04-a3-share-member-actions.md)。两层分页与刷新已验证，见 [分页复核](records/2026-11-04-a3-share-pagination-review.md)。自建来源与服务器记录已统一，见 [共享记录修正](records/2026-11-04-managed-source-record.md)。D16 当前支持组合的本地主流程已复核，见 [D16 复核](records/2026-11-04-a3-my-shares-review.md)。D25 已接通本人会话列表，见 [会话列表记录](records/2026-11-04-a3-session-list.md)，退出其他会话及账户布局已接通，见 [会话撤销记录](records/2026-11-04-a3-session-revocation.md)。当前继续账户完整恢复与状态矩阵复核，D26 活动筛选、分页及页面对照已接通，见 [活动筛选记录](records/2026-11-04-a3-activity-filters.md)，对象名称和授权入口已接入，见 [活动对象记录](records/2026-11-04-a3-activity-targets.md)，继续错误关联与事件来源复核。A5/A8 等跨批依赖保留。

各分项的完成范围和验证结果以关联实施记录为准；局部验收继续保留跨批依赖。

| 执行步骤 | 具体工作 | 产出与退出条件 |
| --- | --- | --- |
| 1. 核实基线 | 对照最新用户决定、页面规格、演示及当前代码，逐项复核 D01–D39、F01–F04，补登记审计遗漏 | 每项明确设计依据、真实差异、所属批次和证据状态，保留尚未验收的工作区改动 |
| 2. 收口进行中的 A3 | 在成员资料与分享数验收基础上，补分组名单与扩员影响、我的分享、会话和活动 | 普通成员和 owner 完成各自任务，公开资料安全，统计与实际可见列表口径一致 |
| 3. 完成 A4–A7 | 依次完成高级处理、自建服务器、自动化及全部管理页面，按下文完整范围逐项推进 | 每批交付页面、业务 API、必要迁移、双语、浏览器证据及剩余依赖 |
| 4. A8 全站验收 | 回看 A0–A7，覆盖跨页任务、角色、手机、双语、慢网、旧数据及兼容矩阵 | 视觉与业务分别判定，未实现与外部未验证项清晰列出，全部条件满足才关闭计划 |

### 每批给用户查看的结果

- 页面清单及本轮修正的字段、操作和业务规则，附对应审计编号。
- 演示与真实页面成对截图，至少覆盖桌面和手机，以及本轮关键表单、弹层和错误状态。
- 可复现的用户操作步骤与真实保存结果，包含取消、失败恢复和权限负例。
- 实际验证结果、数据迁移影响、剩余差异和下一批入口。

布局沿用已确认的信息层级、Logo 与 shadcn Neutral。真实数据、双语或可访问性要求导致的调整记录具体理由。涉及资源定义、分享权限、保存时点或定稿范围的变化，先明确设计决定再实施。

### 随后按用户任务完成各批

1. **A3 分享与协作。** 从普通成员查看朋友、分组和可见分享，到分享者查看谁在使用、停止分享，再到个人资料、会话与活动。
2. **A4 高级订阅处理。** 分别选择模板和脚本的固定版本，填写参数，查看代码，以真实数据试运行，预览后应用，查看历史并恢复。
3. **A5 自建服务器。** 从添加服务器连续完成 Agent 接入和节点配置，在节点内维护域名、DNS 和证书，查看健康、交互图表、在线用户和实际用量。
4. **A6 自动化。** 补齐任务型 Key 预设和 skill 指引，用受限 Key 重走已完成的网页任务。此前每批同步交付对应 API。
5. **A7 管理后台。** 按下文 11 页清单完成用户、站点及运行管理，每项设置验证实际生效和操作影响。
6. **A8 全站验收。** 同时复核 A0 通用导航/表单与 A1 来源主线，覆盖跨页流程、权限、兼容、移动端、国际化、慢网和可访问性。

### 逐页验收记录格式

每页在其对应实施记录中使用下表；审计总表关联记录，保持一处维护详细结果。

| 核对项 | 必填内容 |
| --- | --- |
| 设计依据 | D 编号、页面规格章节、演示路由、适用的最新用户决定 |
| 用户任务 | 谁从哪里进入、操作哪个资源、期望得到什么结果 |
| 交互细节 | 字段/默认值、按钮/菜单、提交时点、成功去向、取消与失败恢复 |
| 业务约束 | 所有权、分享范围、授权、版本、链接、统计口径及并发影响 |
| 实现位置 | 页面、复用组件、API/服务、数据迁移、OpenAPI/skill |
| 视觉验收 | 相同角色/尺寸/业务状态的演示与真实截图，记录合理的数据差异和待修点 |
| 业务验收 | 浏览器正常入口、服务端结果、权限负例、重复/失败/撤销场景 |
| 结论 | 视觉状态、业务状态分别填写；未完成项、依赖批次和下一动作明确列出 |

每批交付包含可运行流程、设计差异的处理结果、验证证据和剩余项。视觉与业务均通过、相关依赖已完成后，才关闭对应审计项。

## 本轮执行约定

本轮目标是逐页对齐已定稿的设计与真实实现，同时覆盖视觉、操作细节和核心业务。以最新用户决定、页面规格和已确认演示作为设计依据，以代码与实际流程验证判断完成情况。下方历史记录保留其当时状态，具体页面关闭前重新核验，避免把已有代码或旧测试通过直接当作当前验收。

### 执行顺序

1. **建立逐页验收表。** 沿用 D01–D39 和 F01–F04，每页列出入口、角色、资源归属、字段与默认值、按钮、提交时点、成功去向、失败恢复、权限变化及布局。将每处差异标明为缺失、偏离、已实现待验收或已验收，并关联原规格。
2. **优先闭合普通用户主流程。** 复核 A0 通用导航/草稿保护和 A1 来源主线的已有证据，复核 A2“选择来源 → 保存订阅 → 获取链接 → 修改后沿用链接”的已有交付。创建页、默认概览、链接操作与列表操作逐项检查；已选来源失效、原位添加失败和取消均须有可继续的路径。
3. **补齐分享协作与高级处理。** A3 完成成员、分组、我的分享和个人空间，A4 完成模板/脚本、固定版本、真实试运行及历史恢复。逐项保留定稿操作，明确页面与 API 的相同保存语义。
4. **补齐自建服务器。** A5 按添加服务器、接入 Agent、创建节点、域名与证书、健康与用量、故障恢复的任务顺序实现。节点运行结果须有实际回报，协议组合按实测矩阵逐项验收。
5. **补齐自动化与管理后台。** 各批同步业务 API，A6 再贯通受限 API Key 与 skill 的完整任务；A7 逐页完成既定 11 个后台页面及真实管理动作。
6. **进行全站收口。** A8 回看所有页面及跨页流程，完成角色、手机、中英文、慢网、键盘、旧数据与链接兼容验证，汇总未验证的外部环境项目。

### 每页的完成条件

- **设计对照**覆盖列表、详情、创建/编辑、弹层及关键空态/失败态。演示与真实页面使用相同角色、尺寸和可比较的业务状态成对截图，明确数据量差异，逐项检查布局、间距、Logo、Neutral 主题和组件。
- **业务对照**从页面正常入口操作，核对实际保存结果、授权、撤回、重复提交与失败恢复。涉及来源分发、订阅令牌、版本绑定和 Agent 状态的变化，同时检查服务端结果。
- **工程交付**复用成熟组件和共享业务模块，补齐契约、迁移、API、双语和必要回归验证。网页与 API Key 共用业务规则，统计展示可追溯到实际数据。
- **证据归档**为每项差异记录实现位置、验证结果和截图，并更新状态。视觉与业务分别给出结果，两者均通过后关闭对应项；跨批依赖明确保留。

本轮计划编排沿用现有批次和审计编号。当前执行入口统一以文首为准，以下阶段记录保留当时的验证范围。

### 历史阶段记录

日期 2026-11-02。状态为执行中，A0 的通用表单基础、A1 来源库/保存后同步/生命周期/逐节点维护及详情分区与记录已推进，整体尚未完成。证据见 [A0 实施记录](records/2026-11-02-alignment-a0.md)、[A1 来源库记录](records/2026-11-02-alignment-a1-library.md)、[A1 来源同步记录](records/2026-11-02-alignment-a1-sync.md)、[A1 生命周期记录](records/2026-11-02-alignment-a1-lifecycle.md) 和 [A1 节点详情记录](records/2026-11-02-alignment-a1-nodes.md)。

2026-11-03 更新：A1 已补统一分享/限制、受众预览、原子保存与逐成员停止，D11 本地主线有证据，见 [A1 分享记录](records/2026-11-03-alignment-a1-sharing.md)。随后 D12 已补授权途径、独立排除、全量统计/分页、窗口名额和细分空态，本地主线验收及 227 项回归、中英文浏览器证据见 [A1 使用记录](records/2026-11-03-alignment-a1-usage.md)。D09 与整体 A1 仍在进行。

添加时可选 IP 策略、创建表单和更换上游的草稿/错误恢复已补，独立实施证据见 [A1 添加与表单记录](records/2026-11-03-alignment-a1-create.md)。该轮未覆盖导入格式、请求头与周期刷新，不能据此关闭 D09 或 A1。

随后已补自动/指定导入格式、独立设置保存、旧同步失效及保存后立即刷新的版本协调；240 项回归和中英浏览器证据见 [A1 导入格式记录](records/2026-11-03-alignment-a1-import-format.md)。D09 继续交付允许请求头和真实周期刷新，整体计划未完成。

允许请求头已补白名单、只写加密、原子替换、跨源隔离和 HTTP 账户名额关联；249 项回归、Go/TLS 联调与中英浏览器证据见 [A1 上游头记录](records/2026-11-03-alignment-a1-upstream-headers.md)。当前继续 D09 的真实周期刷新与 A1 收口，不把有限任务恢复当作周期调度。

周期执行授权基础已补单一来源/版本/委托代次绑定与事务校验，255 项完整回归通过。执行器接线、配置 API、派发与页面仍待完成，D09 保持进行中。验证日志见 status.md 的周期执行授权条目。

任务委托代次已持久化并接入共同同步链路的抓取前/最终事务校验，257 项回归与 15 项定向验证通过。持续后台身份执行、配置 API、派发、退避及页面仍待交付，D09 保持进行中。详见 status.md 的周期任务代次条目。

持续委托已接入真实同步执行，261 项完整回归与 13 项同步定向验证通过，覆盖退出登录及 Key 撤权/范围。周期配置、到期派发、退避、生命周期协调和页面仍待完成，D09 保持进行中。详见 status.md 的持续委托实际同步条目。

周期到期派发、每轮十项限额、手动任务互斥和事务内完成调度/失败退避已接入，267 项完整回归通过。配置 API、生命周期/配置变化协调、页面及完整用户入口仍待完成，D09 保持进行中。详见 status.md 的周期到期派发条目。

来源生命周期、状态编辑、导入设置及成功更换上游已接入周期调度协调，269 项完整回归通过。周期配置 API、页面及完整用户流程仍待完成，D09 保持进行中。详见 status.md 的来源状态协调条目。

周期设置已接入现有导入设置公开 API，所有者可读取调度状态，OpenAPI/skill 同步，271 项完整回归通过。创建时周期字段、前端与截图验收及完整用户流程仍待完成，D09 保持进行中。详见 status.md 的周期设置 API 条目。

创建来源时的周期字段已接入，与首次同步和 Key 新来源授权原子保存，273 项完整回归通过。周期前端控件、状态展示、截图对照和用户流程收口仍待完成，D09 保持进行中。详见 status.md 的创建周期条目。

周期创建/设置前端及实际状态展示已接入，273 项回归及中英桌面/手机浏览器通过，四张截图已检查。完整成对对照与高级状态收口仍待完成，见 [周期页面记录](records/2026-11-03-source-refresh-ui.md)。D09/A1 保持进行中。

来源创建/详情已完成同角色、目标来源同状态的桌面手机成对截图，发现创建容器、高级字段层级、手机摘要高度及导航命名差异，见 [成对对照记录](records/2026-11-03-source-design-pairs.md)。A1 继续优先修复创建 Dialog/全屏容器，不能仅据 API/周期功能完成而关闭本批。

来源创建已恢复桌面 Dialog 与手机全屏容器，保留来源列表背景、筛选、深链接及草稿保护。高级周期/请求头默认折叠，校验错误自动展开；独立滚动区与底部取消/保存操作栏已接入，边框复用 Neutral token。中英文浏览器及桌面手机成对捕获通过，完整回归结果见 [创建容器记录](records/2026-11-03-source-create-dialog.md)。表单说明密度、手机详情摘要及其他来源状态继续验收，A1 未关闭。

来源详情手机摘要已合并为紧凑标签和值，桌面保留三列；同步结果与维护按钮在中英文手机首屏可见，额度说明仍保留。中文导航统一“管理后台”。检查、构建、273 项回归和三个浏览器用例通过，成对截图与具体范围见 [详情布局记录](records/2026-11-03-source-detail-layout.md)。A1 继续完整来源流程验收，创建表单说明密度仍待整理。

来源账户额度未知提示已限定为 URL 来源，手动与托管来源不再显示。创建表单将同步/链接说明精简，复用 HelpTip 展示补充解释，更换上游的关键语义继续可见。检查、构建、273 项回归及五项浏览器验证通过，成对截图已更新，见 [类型与说明记录](records/2026-11-03-source-copy-and-types.md)。下一步逐项复核 D08–D13 的证据覆盖，A1 与整体计划尚未关闭。

D08–D13 已按需求、实现与测试逐项复核，补修已选来源暂停后无法单独取消的问题，并新增隔离批选到订阅流程验证。检查、构建、273 项回归和十五项来源浏览器用例通过，详见 [A1 逐项复核](records/2026-11-03-a1-requirements-review.md)。当前支持组合的来源本地主线已验收，下一主批进入 A2；A5 协议/独立节点和 A8 全站验收等依赖继续保留，整体计划未完成。

A2 已接入订阅内原位添加来源，保存后保留订阅草稿，真实同步失败可原地重试，成功后自动选中。来源创建与订阅提交隔离，局部取消不误清其他表单。检查、构建、273 项回归和四项浏览器流程通过，十二张订阅成对截图已逐张检查，见 [A2 原位添加与对照](records/2026-11-03-a2-inline-source-and-pairs.md)。创建页摘要/排版、默认概览、链接管理及列表查询仍待完成，A2 未关闭。

## 执行总览

来源库的表格/卡片结构差异已按定稿修复，双列/单列、分类搜索、任务说明与操作验收见 [来源卡片对照](records/2026-11-03-source-card-alignment.md)。完整同数据状态矩阵继续由各批与 A8 覆盖。

2026-11-03 补充用户验收要求。各批交付增加同尺寸、同角色、同业务状态的演示版与真实版成对截图。至少覆盖桌面与手机的主要页面、详情、表单及关键失败状态，记录对应路由、尺寸和截图位置。按页检查页头、侧栏、卡片、表格、字段和按钮之间的间距、对齐与层级，修复后更新同一组截图。

品牌检查覆盖 Logo、图标、字号、字重、圆角、边框、状态色及中英文表现。已确认的 Logo 和 shadcn Neutral token 由共享组件集中维护，逐页核对实际使用情况。视觉差异与业务差异分别记录并关联修复证据。

功能复核以用户任务组织，检查入口是否容易找到、资源归属是否清楚、默认值是否合理、操作是否有必要、提交结果是否可理解，以及取消、失败和并发变化后如何继续。前后端实现同时检查模块职责、依赖方向与重复逻辑，优先复用成熟库和项目已有组件。相同任务通过页面和 API 完成时应具有一致的授权与保存语义。

本计划把“页面像定稿”和“操作符合定稿”分别核对，并在同一批交付。已有实现只按证据计入进度；以下状态不表示整批验收完成，不把文档整理计为功能实现。

| 顺序 | 用户要完成的事 | 本批交付重点 | 当前状态 |
| --- | --- | --- | --- |
| A0 | 登录后找到功能，安全保存或放弃输入 | 导航、旧地址、登录/邀请、通用表单与确认 | 已有基础与部分验收，跨页收口继续 |
| A1 | 添加和维护来源，决定给谁用、怎么看使用情况 | 来源库、同步、节点、分享与 IP 限制、使用及生命周期 | 本地管理主线已验收；跨批协议与全站复核继续保留 |
| A2 | 从来源一次创建订阅，拿到链接并持续维护 | 创建、概览、来源选择、命名链接、复制/暂停/删除 | 主流程已有逐页记录；A4 高级处理、A5 协议与 A8 全站依赖保留，关闭前复核 |
| A3 | 找朋友、看分组、管理自己的分享和账户 | 成员资料、组名单、我的分享、会话和活动 | 进行中；目录、简介、抽屉和分组标签已有记录，其余按当前入口推进 |
| A4 | 组合模板与脚本，测试后应用，必要时恢复 | 独立版本/参数、高级设置、试运行、配置历史 | 进行中：独立绑定与试运行已有记录；参数持久化与表单主流程已有验证，高级完整流程待完成 |
| A5 | 接入自建服务器，管理节点及连接健康 | 完整托管接入、监控、节点详情、DNS/证书、协议兼容 | 待补完整流程；已有能力保留 |
| A6 | 让 coding agent 安全完成与网页相同的任务 | API Key 预设、skill 指南、能力发现与任务示例 | 随各批同步 API，之后集中验收 |
| A7 | 管理整个朋友圈和站点运行 | 后台全部 11 页及对应服务端操作 | 待完整交付 |
| A8 | 确认各角色都能按定稿完成任务 | 全站逐页复核、端到端回归、迁移和能力清单 | 前面各批完成后收口 |

每个页面使用同一份核对清单，结果附在所属批次的实施记录中：

- **资源与入口**：用户在管理什么、归谁所有，从哪里进入，成功后去哪里，旧链接是否仍有正确去向。
- **页面与字段**：对照定稿截图核对布局、页签、字段、默认值、列表列项、tooltip、组件及手机布局。
- **操作与提交**：逐个核对按钮的前提、是否写入、何时保存、影响范围和确认；取消及仅切页签必须零写入。
- **业务与权限**：分别验证所有者、普通接收者、被排除成员、管理员和受限 Key；检查分组扩员、撤回和并发变化。
- **状态与恢复**：覆盖加载、空、未知、失败、陈旧数据、重复提交、版本冲突、返回/刷新及未保存输入。
- **交付证据**：关联 D 编号、规格条目、契约/服务/页面位置、测试结果及桌面/手机截图；视觉与业务都通过后才能关闭。

一批结束时列出“已验收、仍缺什么、下一批入口”。不以增加测试数量替代需求覆盖，也不因当前 API 缺失而删去已定稿的操作。执行优先级按依赖和用户主流程确定，不预设缺乏依据的工期。

## 执行方式修正：复用参考实现与集中收口（2026-11-07）

用户指出 Agent 已有 Xboard-Node 参考但推进过慢。此前虽复用了 Xray/sing 等成熟协议库，仍独立编写了较多协议适配、配置构建与运行封装，并按高级参数分成过细批次；“按 Xboard 目标”没有及时固化为有边界的收口清单。这是实现路径和批次组织问题，不能用测试数量说明交付速度。

原A0–A8、D01–D39/F01–F04及兼容目标保持；88.5%是原条款整项验收比例，不代表每个兼容子项仍未推进，也不改成新的估算百分比。后续同时报告固定剩余条款的具体已交付/未交付内容和关闭条件，不再只重复整体百分比。

后续工作必须遵循：

1. **Agent先复用实现路径。** 参考Xboard-Node的kernel接口、模型到内核配置构建、用户更新、统计/在线回收；为PalsProxy做协议无关的配置/身份/用量适配。现有内核已经覆盖的能力，优先沿用其标准配置和接口。产品特有的机器身份、成员授权、版本ACK、幂等用量和撤权仍由PalsProxy领域层负责。参考代码路径不是要求逐个复刻其所有字段或运营功能。
2. **先固定差距再改代码。** 将原兼容矩阵剩余的协议/目标客户端与已确认高级能力列成有限清单，分别标记已支持、上游明确不支持、未实现、待外部环境验证。新看到的上游选项不自动追加为完成门槛；新增范围必须有原需求依据。该次修正时 ECH 仅完成源码调研；后续本地实现与验收已完成，以当前状态和兼容矩阵为准。
3. **按完整交付收口。** 配置和客户端转换在同一适配批次中集中处理；探测按统一执行器与身份适配完成整个原协议范围。避免每个高级字段单独经历一轮全站回归。已验证部分作为基线，不重新实现。
4. **验证分层。** 开发时用相关契约/API/运行层专项回答当前风险；协议组合共享同一真实客户端夹具。一个完整交付批次结束后集中执行一次全站JS与Agent回归。最终逐页视觉/跨角色签收沿用已确认A8.2/A8.3证据，仅补受影响页面和流程；发现实际失败再定向复验。
5. **把环境门槛显式列出。** 原剩余项是A5.5 DNS/CA公网链路、A5.6协议探测、A5.7兼容矩阵，以及依赖它们的A8.1/.4/.5交付门槛。云端OAuth/绑定/预算/网络和现有许可原文缺口不能用更多本地协议测试替代。公共部署准备做到可审阅后，再按具体环境取得操作授权。

当前可复用模块对应关系：

| 参考位置 | PalsProxy边界 | 后续处理 |
| --- | --- | --- |
| Xboard-Node internal/kernel/kernel.go | Agent internal/core及Fleet | 沿用内核/用户/用量/在线的统一能力接口，避免新建按协议重复的控制流程 |
| internal/kernel/xray/config.go、singbox/config.go | 节点契约与配置投影 | 固定原目标范围后批量映射，使用内核原生配置；公共/私密字段在面板边界分开 |
| internal/kernel/xray/xray.go的UpdateUsers等 | Runtime、成员身份与撤权 | 参考成熟用户更新路径；保留现有实际撤权与用量断言，采用前验证其对存活连接的语义 |
| internal/controlplane、panel | Agent control、managed及Worker API | PalsProxy适配自己的版本/授权协议，不为兼容旧面板而重建第二套业务资源 |
| monitor、tracker、cert | hoststats、usagequeue、证书与探测模块 | 复用成熟库和已验证模块，新增能力进入现有生命周期与数据口径 |

## 1. 目标和范围

使真实产品在资源定义、操作流程、页面细节与视觉层级上符合已确认设计。每个批次同时交付必要的数据模型、服务端业务、版本化 API、页面和验收证据，避免页面做完后才发现业务契约不能支撑。

依据为 [页面规格 v0.4](page-specifications.md)、[信息架构](information-architecture.md)、[页面与流程](pages-and-flows.md)、[订阅引擎](subscription-engine.md) 和已确认演示。差异清单以 [逐页审计 D01–D39](records/2026-11-02-page-by-page-design-audit.md) 为准。规格明确而演示缺失的页面仍须实现。遇到设计之间的冲突，先记录具体操作和取舍，再同步相关规格；涉及删减用户任务或改变分享权限须由用户决定。

保留现有正确的服务端授权、幂等、分组扩员确认、名额准入、隔离执行、不可变版本和 Agent 上报能力。当前实现不足的功能继续列入交付范围，包括完整后台、模板与脚本组合、来源生命周期、节点详情、DNS 和证书自动化。Xboard 协议与客户端兼容目标继续保留，按组合实测开放。

本计划将旧 [实施切片](implementation-plan.md) 的基础开发推进方式细化为设计差异收口批次。基础内测可用、定稿对齐完成、部署验证通过是三个分别记录的状态。

## 2. 固定产品语义

| 用户能理解的资源 | 用户主要操作 | 必须保持的边界 |
| --- | --- | --- |
| 节点源 | 添加订阅 URL 或手动节点、刷新、编辑、分享、查看使用、暂停与删除 | 默认私有；自建源来自服务器节点投影；分享范围和 IP 名额独立校验 |
| 我的订阅 | 选择来源和节点、一次创建、复制链接、修改、暂停、恢复、删除 | 默认处理无需代码；普通更新沿用链接；加入已有订阅先检查再保存 |
| 订阅链接 | 命名、显示、复制、二维码、停用、重置 | 默认链接自动创建；链接级动作与整份订阅暂停分开；令牌不进入日志 |
| 模板与脚本 | API 上传、查看固定版本、真实数据试运行、显式应用 | 模板负责配置结构，脚本负责处理；网页只读；上传或试运行不改变线上绑定 |
| 朋友圈与分组 | 浏览成员、查看可见分享、管理自己的分享、确认扩员 | 普通成员能查看安全公开资料；移出收紧立即生效；无上游共享许可选项 |
| 自建服务器与节点 | 接入、配置监听与连接、查看监控和使用、维护节点 | 域名、DNS、证书位于具体服务器/节点；分享使用权不授予运维权限 |
| 自动化与账户 | 创建受限 Key、通过 skill 执行任务、管理资料与会话 | UI 与 Key 复用服务和授权；机器身份、成员会话、订阅令牌分开 |
| 管理后台 | 用户、分组、站点、访问、预算、治理、任务、公告与审计 | 管理角色不默认取得私人来源凭证；最后 owner 保护和撤销规则保持 |

月度成本和流量参数仅供记录。订阅获取 IP 窗口、已暴露名额、代理实际在线 IP、Agent 实测流量分别展示口径，无法观测时显示未知。

## 3. 每批工作方式

1. 选取本批审计编号，列出入口、字段、按钮、权限、保存时点、成功去向和失败恢复。对照演示截图与规格，明确复用组件和缺失契约。
2. 对新增状态或动作先补契约、迁移与授权矩阵，再实现应用服务。页面、API Key、后台任务调用相同服务。
3. 接入完整页面流程，同时补齐中文/英文、加载/空/错误状态、tooltip、键盘和手机布局。沿用 shadcn Neutral，成熟组件优先，业务组件复用。
4. 验证业务结果和权限负例，检查桌面/手机截图及浏览器操作。缺失或不确定的数据保持真实状态。
5. 更新审计项、状态、OpenAPI、capabilities 和 skill。只有通过对应验收的能力才对外声明支持。

每项记录采用 `D编号 → 规格条目 → 页面/服务/迁移 → 验证证据 → 剩余问题`。状态为待设计核对、待实现、待验收、已验收或阻塞，不能用“页面已接 API”直接关闭差异。

## 4. 跨批次工程准备与兼容

以下为计划采用的实施方向，落代码前补充字段与端点契约，不视为已经存在的接口。

| 事项 | 实施方向与验收要求 |
| --- | --- |
| 页面路由 | 复用现有正式入口 `/subscriptions`、`/sources`、`/circle`、`/recipes`、`/machines`、`/automation`；活动放个人菜单。保留 `/profiles/:id` 等旧链接，显式映射页签和参数。筛选、分页和页签可刷新/返回恢复，秘密不写查询参数 |
| 草稿与确认 | 共享表单提交状态、字段错误、AlertDialog 和离开保护，覆盖侧栏、浏览器返回和关闭页面。刷新确需丢失时先提示，不将上游 URL、节点密码或上传代码草稿持久化到公共浏览器存储 |
| 列表查询 | 搜索、筛选和分页在服务端统一执行，返回稳定排序、游标及授权后的统计。我的分享不能先分页再在浏览器排除私有项 |
| 模板/脚本迁移 | 将单一 `template` 引用迁移为独立固定版本的模板、脚本及参数绑定。按旧资产类型保留其原有含义，旧记录输出不变；旧写接口经兼容适配或明确版本错误处理，不静默丢弃另一个绑定 |
| 编排顺序 | 授权候选来源 → 节点选择 → 隔离脚本处理 → 模板渲染 → 输出校验。最终下载再核验当前权限与分发准入，试运行不预占生产名额、不自动保存绑定 |
| 链接迁移 | 将既有下载令牌迁移为默认链接，保留原 URL 和暂停/撤销状态。新增命名链接独立标识和状态；订阅暂停影响所有链接，单链接停用不影响其余链接 |
| 配置历史 | 保存可恢复的配置版本、固定资产引用、结果与诊断。恢复先展示差异，再以当前授权和可用依赖重新生成；不直接重放旧秘密或绕过名额、撤销与已删除依赖 |
| 来源状态 | 分开定义暂停刷新、暂停分发、归档/删除的状态转换和依赖影响。迁移保留既有 archived 来源不可分发的行为；删除前检查依赖，禁止级联删除他人的订阅 |
| 记录字段 | 成本/流量记录使用独立契约与保存动作。取消撤销草稿，清空须保存后生效；不附带修改分享、分发或实际用量计数 |
| 新任务与后台策略 | 已有同步/构建/脚本路径接真实任务记录及幂等控制。后台预算配置必须落到实际执行检查；环境级登录禁用仍是上界，后台配置不能越过环境开关 |
| 数据迁移 | 使用增量 D1 迁移，验证旧记录、空实例、已有令牌与状态。对多步写入做原子性/幂等验证，保留备份恢复方案；迁移不自动重启分享或激活已撤销身份 |

字段定义、状态转换和业务决定分别同步到 [数据与授权](data-and-access.md)、[构建发布](build-and-release.md)、[API 设计](agent-api-design.md) 及对应领域文档。仅当出现长期架构取舍时新增 ADR，避免为普通实现制造审批前置。

## 5. 执行批次

顺序为 A0 → A1 → A2 → A3 → A4 → A5 → A6 → A7 → A8。每批先打通自己的页面与业务，再进入下一批。后台用到的任务、预算和审计记录在相应业务批次同步建立，A7 补齐管理视角和控制操作。

### A0 路由、登录和通用交互恢复

审计归属 D01、D27、D39，优先处理已复现 F01–F03。后续批次继续将通用交互应用到各自新增页面。

- 登录成功进入可用目标页，缺少或无权目标回到我的订阅。邀请落地显示圈子、有效状态、登录/加入及错误恢复，保留现有 GitHub 与邮箱密码开关。
- 建立正式路由/页签清单。`/sharing` 映射我的分享；`/domains` 引导到服务器内的域名证书入口；旧 `/pools` 提供迁移说明及来源/订阅入口。无法安全对应单个资源时明确说明去向，不猜测资源 ID。
- 已实现页签先正确映射。尚缺的高级、历史、节点详情由所属批次补齐后验收，不能把全部旧页签映射到默认页作为完成。
- 统一脏表单保护、提交/重试状态、字段错误、取消/清空后保存，以及危险动作确认与影响摘要。成本操作先从分享/状态操作中拆出。
- 建立固定测试账号、可重复测试夹具和页面比较清单。生产页面继续只读真实接口。

验收包括直接打开登录、邀请和详情链接，登录后跳转，刷新/前进/后退，以及未保存离开时保留或放弃的两条路径。只切页签不发写请求；取消危险操作零写入；表单失败保留可安全保留的输入。F01、F02 首批关闭，F03 随具体路由补齐后关闭。

#### A0 历史证据复核（已由逐条验收表更新）

整体进度仍为 **60% 暂估，非逐项审计完成率**。本次按原要求核验，未因新增协议、测试数量或文件存在而提高百分比；原 A0–A8 与 D01–D39/F01–F04 范围保持不变。批次是否关闭与局部功能是否已有证据分开记录。

| 原要求 | 已有直接证据 | 尚不能宣称完成的部分 |
| --- | --- | --- |
| 登录目标、邀请与恢复 | workspace 的站内目标白名单和默认回退；alignment-navigation、invitation-state、invitation-entry 浏览器记录 | 真实 GitHub 供应商回调及最终邀请身份交换尚无公网验收证据；fixture 不替代该验收 |
| 旧入口、详情直达及历史导航 | /sharing、/domains、/pools 显式映射；详情及旧页签按所属批次接入；A0 导航与后续页面记录 | 缺全部旧页签和详情的直达、刷新、前进、后退总矩阵；不得凭路由存在关闭 F03 |
| 草稿、失败恢复、危险操作 | 共用未保存保护和确认组件；alignment-navigation、alignment-forms、form-conflicts、group-form-conflicts 已有分模块证据 | 需把各模块所有危险动作取消零写入、失败保留安全字段逐项映射；通用组件不等于全站验收 |
| 固定账号、可重复夹具和页面对照 | test-accounts 文档、真实 Worker/D1 浏览器夹具、逐页审计记录 | 新环境账号需初始化及夹具预置；没有通用一键 seed，不承诺任意实例已有账号 |

证据入口：[A0 实施记录](records/2026-11-02-alignment-a0.md)、[逐页审计](records/2026-11-02-page-by-page-design-audit.md)、[测试账号](test-accounts.md)。此复核为只读证据核对，没有重复运行回归。后续统一补齐跨页验收矩阵；真实供应商验证与本地实现证据分别记录。

### A1 节点源完整管理

审计归属 D08–D13。涉及 `contracts`、D1、来源/分享/分发服务和真实来源页面。

- 来源库补全部可用/我添加的/朋友分享、服务端搜索筛选、节点计数及多选用于订阅。接入现有选择后检查、保存才应用的行为。
- 添加 URL/手动源时一次填写名称、可选 IP 策略和分享范围，默认私有。受控 URL 先持久化待同步来源，再执行/调度同步，失败保留该来源并可重试；明确“已保存”和“同步成功”两个结果。
- 补刷新周期和服务端允许的请求头契约，敏感值不回显。同步状态、陈旧快照、错误和重试在详情可见。
- 详情按概览、节点、分享与限制、使用情况、更新记录组织。手动源支持逐节点增改删和被引用影响，托管源跳到所属服务器节点。
- 分享页统一范围、分组确认、排除、IP 策略与受众变化预览。使用情况区分已绑定、近期获取、当前授权途径、窗口名额及受限原因；支持停止向指定成员分享。
- 落实暂停刷新、暂停分发、归档/删除及恢复规则，展示依赖影响。撤回或停分发触发现有失效机制，不能继续返回旧凭证。

验收覆盖保存后首次同步失败/重试、手动节点被引用后编辑、重复提交、并发最后名额、同上游账户多来源合并计算，以及组扩员确认、移除和逐人排除。旧下载链接、缓存、模板和 API Key 均不能绕过撤销。来源详情的成员可见信息按所有者权限脱敏。

#### D09 剩余工作与验收顺序

| 步骤 | 交付及当前状态 | 必须通过的验收 |
| --- | --- | --- |
| 添加与草稿恢复 | 创建时可选 IP 策略、默认私有、类型切换保留草稿及写时投影；本地主线已有证据 | 策略与来源原子保存；重复账户严格合并且不清历史；丢响应以相同正文/幂等键确认；隐藏的另一类秘密不提交 |
| 导入格式 | auto/指定格式契约、保存值及创建/概览入口已实现；本地主线见导入格式记录 | 自动保持现有识别行为；指定格式不匹配明确失败且保留上次有效节点，不静默切换格式；UI/API 使用相同解析路径 |
| 允许的请求头 | 有界白名单、只写加密、编辑语义与 Go 抓取器已实现；见上游头记录 | 不自动转发浏览器 Cookie 或 PalsProxy 凭证；禁止任意 Host/转发头；秘密不回显；重定向重新检查目标，跨源不泄漏头值；省略保留与显式清空分开；认证账户不因换头清除历史 |
| 周期刷新 | 持久委托、配置 API、周期执行与状态页面已接入，继续创建页和全流程对照 | 真正经定时入口运行；不依赖长期保留登录会话，不伪造会话或隐发通用 Key。明确设置时授予的后台来源权限；Key 委托检查实时范围、过期与撤销；所有者停用阻止执行 |
| 调度与在途变更 | 版本、任务占用、退避/恢复和最终授权检查已有验证 | 并发时一次有效任务；暂停/归档/删除/修改设置后旧任务不能覆盖；失败保留旧 URL/节点；账户关联与已有严格策略继续生效 |
| 页面/API 与收口 | 设置表单、同步摘要、OpenAPI/skill 已接入，创建容器与逐页验收继续推进 | 单独保存时点、取消零写入、字段错误和冲突保留草稿；中英桌面/手机；迁移旧来源为原有手动刷新语义；不把保存设置称为已经抓取成功 |

来源级后台委托的有效期、撤销与权限上界先在契约/必要 ADR 中明确，再接调度，不通过保存一份迟早过期的浏览器 Principal 冒充周期刷新。上述步骤保持 A1 原范围，完成后再进入 A2；如用户明确调整优先级则更新本表。

周期刷新的授权方式、状态转换、领取互斥、退避和验收顺序已明确，实施遵循 [ADR 0008](decisions/0008-source-refresh-delegation.md)。后续实施证据见本文顶部及周期页面记录，整体 D09 继续收口。

以下为此前各阶段记录，当前状态以上方交付表及最新记录为准。

实现准备已提取 source-content 共享处理层，并通过 249 项回归及真实 Worker/Go/TLS 联调。下一步实现委托迁移与单一来源内部授权，再接定时派发和页面。

共享同步执行入口 source-sync-execution 已接入现有任务领取器，追加 249 项回归和真实 Worker/Go/TLS 联调通过。周期授权与派发继续按 ADR 0008 实现。

0041 已加入委托持久状态及成员/Key 撤权失效处理，251 项回归通过。下一步接运行时来源委托校验和配置 API，再接实际派发与页面。周期刷新尚待完整运行验收。

定时入口已接委托有效性清理，覆盖自然到期、授权代次与来源归属变化，253 项回归通过。周期任务执行前与最终提交的授权检查、配置 API 和派发仍待实现。

### A2 我的订阅与链接主流程

审计归属 D02–D05。依赖 A1 来源查询与选择契约。

- 列表补状态/客户端筛选、基础节点数、最近更新、复制为新、暂停/恢复和删除。统计明确基础候选节点与最终下载裁剪结果的区别。
- 创建页补建议名称、来源搜索/分类、多选和原位添加来源。添加后回到原订阅草稿，保留选项；高级项折叠。普通路径只提交一次创建，内部完成校验并生成默认链接。
- 创建成功进入概览与链接，显示已创建状态、默认链接、复制、显式显示、二维码、记录摘要与处理方式。剪贴板失败保留成功结果，提供再次复制。
- 加入已有订阅展示变更预览，保存才应用；编辑沿用原默认链接。实现地区/协议/名称等受限选择规则、稳定 ID 选择、输出别名及影响摘要。
- 增加命名链接、逐链接停用/恢复与重置。复制为新生成独立链接和记录，不复制原令牌；删除展示影响并使相应链接失效。
- 与 A4 共用更新服务，先支持默认编排路径，随后接入高级绑定与历史。客户端选择仅列已真实支持的组合。

验收用普通成员从朋友来源完成一次创建与客户端导入，再更新并沿用链接。覆盖原位添加失败返回、空候选、来源撤回、并发修改、断网重试和重复提交。确认默认链接迁移后仍有效，停用一个命名链接不影响其他链接，整份订阅暂停后全部停止分发。

### A3 朋友圈、我的分享与个人空间

审计归属 D14–D16、D25–D26。依赖 A1 使用情况与分享控制，A2 订阅统计。

2026-11-03 已补成员目录昵称/有效分组服务端筛选，306 项回归通过，见 [目录筛选记录](records/2026-11-03-a3-directory-filters.md)。随后目录控件及 URL 恢复已接入，六张截图已检查并修正控件高度，见 [目录页面记录](records/2026-11-03-a3-directory-ui.md)。随后已补 51 组跨页与失败恢复，修正重试当前失败页，见 [恢复记录](records/2026-11-03-a3-directory-recovery.md)。公开简介已接通本人编辑、旧昵称调用兼容和目录读取，见 [简介记录](records/2026-11-03-a3-member-bio.md)。成员 Drawer 随后已接入并验证权限、焦点恢复、分享入口与成对截图，见 [抽屉记录](records/2026-11-03-a3-member-drawer.md)。可见分组标签随后已接通同查询聚合、Key 授权过滤与共享展示，见 [分组标签记录](records/2026-11-03-a3-member-groups.md)。可见分享统计与共享授权查询已接入，验收范围见 [分享统计记录](records/2026-11-03-a3-member-share-count.md)。头像已接通并通过 315 项回归及三项浏览器，见 [头像记录](records/2026-11-03-a3-member-avatar.md)。分组名单入口和角色区分的归档查询已补，见 [分组名单记录](records/2026-11-03-a3-group-roster.md)。下一步继续分享影响与管理流程；本批其余范围继续保留。

- 成员目录补搜索、分组筛选、头像/简介和对本人可见的分享数，资料使用公开安全契约；普通成员可查看有权查看的分组名单。
- 分组管理显示成员变化涉及哪些分享，复用扩员确认与移出收紧规则，避免通过资料或名单泄漏私人来源。按页面规格完成删除/归档入口与影响确认，删除组不删成员。
- 我的分享按来源汇总绑定人数、近期分发、名额、成本及停止操作，与来源详情复用组件和命令；使用服务端筛选消除“空页后还有分享”的问题。
- 个人资料补头像/简介；安全页补真实会话列表和退出其他会话。头像上传/引用约束、存储与清理按安全契约实现。
- 个人活动补对象/时间筛选、结果、可授权跳转和稳定分页；来源使用记录只展示产品可观测的分发信息。

验收采用 owner 与多个普通成员，覆盖不同组、排除、公开资料和会话撤销。对同一操作从我的分享和来源详情分别执行，结果一致；未授权成员不能看到邮箱、私人节点配置或其他人的会话。

### A4 模板、脚本、高级编排与历史

审计归属 D06–D07、D17–D18。依赖 A2 订阅更新服务。

- 完成独立模板/脚本固定版本绑定及参数迁移，按设计运行链组合执行。保留已有隔离器、NodeRef 和秘密边界，不能直接拼接两份 RecipePlan 冒充模板渲染。
- 订阅高级页显示处理方式、各资产只读代码、版本、schema 参数和来源别名。试运行可选择当前已保存配置或当前未保存输入，明确标注上下文，显式应用才更新。
- 资产列表补模板/脚本、内置/我的/可共享分类、目标/SDK 兼容和依赖数。详情按说明、参数、代码、版本、试运行分区。
- API 上传、本地检查工具和 SDK 契约保持一致。网站展示 JSON/YAML 模板结构、JS 脚本和生成配置的真实类型，禁止用模板 YAML 代替脚本。
- 从资产选择目标订阅后先预览再应用；复制共享资产只复制逻辑与参数，依赖中的版本删除先明确处理引用，固定版本不自动升级。
- 新增订阅更新记录、差异、失败原因、只读生成配置与恢复。恢复重新核验当前权限、依赖、协议兼容及分发策略。

验收覆盖默认处理、仅模板、仅脚本及组合四种路径，参数错误、越权 NodeRef、超时/内存/异步资源边界和来源中途撤销。验证上传/试运行不变更生产状态、未保存输入确实进入试运行、恢复不复活撤销凭证，历史失败不显示为当前版本。

#### A1–A4 历史证据复核与当时计划

当前生成终态活动和精确历史跳转已实现，以下保留当时缺口描述。当前结论见[原计划逐条验收复核](records/2026-11-06-original-acceptance-progress.md)。

只读复核确认 A1 来源管理、A2 订阅与命名链接、A3 我的分享、A4 资产和生成均已有分模块业务与浏览器记录。较早记录中的“周期刷新未实现”和“生成记录入口缺失”已被后续实现覆盖，不能继续当作当前功能缺失。仍缺全范围组合验收和真实 Cloudflare 定时环境证据；不据此关闭任何整批。

下一批集中处理原 D26 与 A4 的共同缺口：**提交订阅重检 → 后台完成或失败 → 活动看到结果 → 打开该订阅生成记录**。当前代码证据：SubscriptionGenerationRequest 使用 subscription.generation_requested 记录提交；SubscriptionGenerationRepository.finish 原子写生成结果但未写任务终态活动；activityTargets 将订阅事件指向普通订阅详情，尚未定位生成记录。这是实际连接缺口，而非缺少生成失败结果本身。

实施必须一次涵盖后端终态记录、当前权限下的目标解析、网页双语入口、API/skill 说明和集中验收：

- 只在持有有效租约、当前订阅/成员授权的同一事务中记录终态，过期执行者或重复完成不能制造假成功活动。
- 重检请求和执行结果需要真实关联，定时任务不能冒充用户点击；无变化的周期检查不能刷满活动，明确与已有历史去重规则的关系。
- 仅保存稳定错误码与受限引用，不把脚本、节点、订阅秘密或原始异常写入活动。历史事件保留不等于继续拥有资源访问权。
- 入口指向可核对的生成结果；删除、撤权、Key 失去读取 scope 或资源范围后不泄漏名称和结果。不能只跳到最新结果却声称对应原任务。
- 集中验证成功、失败、重复完成、失效租约、请求重放及当前权限变化，并对比中英桌面/手机活动和生成页截图；不为逐个字段单独跑全量。

依据：[活动目标记录](records/2026-11-04-a3-activity-targets.md)、[错误关联记录](records/2026-11-04-a3-error-references.md)、[自动生成记录](records/2026-11-05-a4-automatic-generation.md)、[主动重检记录](records/2026-11-05-a4-generation-request.md)。本批属于原范围补齐，不新增独立任务产品，不替换仍未完成的 A5–A8。

### A5 自建服务器、节点、监控与连接运维

审计归属 D19–D23，优先解决 F04 接入流程不完整。复用 Agent、真实流量和 Recharts 基础。

- 列表补节点数、分层健康和问题摘要。创建后连续进入短期配对、安装、托管配置与目录准备、启动、等待真实 ACK 和首个上报，失败可从已有服务器继续。
- 说明区清楚区分诊断心跳与托管运行，命令携带真实所需配置并对短期秘密脱敏；不能只把 `control` 文本换成 `managed` 就判定接入完成。
- 服务器详情恢复运行概览、节点、使用情况、运行记录、服务器设置；概览含成本记录。监控曲线支持时间范围、指标切换、tooltip、缩放/刷选和采样表，缺失段断线。
- 新建 `/machines/:id/nodes/:nodeId`，提供节点概览、使用、连接与证书、事件；支持暂停/恢复、修改、归档及待同步/ACK/失败状态。控制面保存不等于 Agent 已应用。
- DNS 与证书在节点内配置。补受限 DNS 授权/写入、解析核验、签发/部署/续期状态与失败重试；先 staging CA，再经授权的真实环境验证。手动 DNS 和外部证书路径继续可用。
- 区分 Agent 心跳、内核运行、监听、协议握手、出口、证书部署。外部探测经具备对应协议能力的受控探测器执行，限定目标与预算。
- 按 Xboard 目标整理协议×传输×TLS×客户端矩阵，列出已有实测项与待补项。逐组合完成配置、校验、Agent 支持、导出及真实连接测试后开放，不把现有 Trojan/Mihomo 子集当作全部目标完成。

验收至少包含两个成员真实连接、逐人用量/在线口径、撤销 ACK、离线/重启补报和重复用量去重。另覆盖错误 AAAA、DNS 外部修改冲突、签发成功未部署、续期失败、监听可达但协议失败及节点暂停未 ACK。截图和图表不能替代真实 Agent 结果。

### A6 API 与自动化完整体验

审计归属 D24。此前各批已同步 API，本批补齐用户入口、指导和跨资源任务。

- 页面补实例信息、环境配置、skill 安装/使用指引，以及添加来源、创建订阅、上传/测试/应用资产、管理自建节点等任务示例。
- Key 创建提供任务预设、最小 scope 和资源选择，列表展示范围摘要、过期和最近使用。预设不自动授予未来新增资源。
- skill 根据实例 capabilities/OpenAPI 发现能力，给出错误恢复与确认步骤。秘密首次显示/领取规则明确，撤销有影响确认。
- 通过受限 Key 重走网页核心任务，更新本地工具和示例，实例差异以能力发现为准。

验收 UI 与 Key 在相同资源上结果相同；scope 不足、资源范围外、过期、撤销和身份混用均被拒绝。示例不含真实令牌，不通过浏览器自动化绕过缺失业务 API。

### A7 完整管理后台

审计归属 D28–D38。11 个页面全部保留，复用前面建立的领域服务和查询组件。

| 页面 | 数据与操作交付 | 重点验收 |
| --- | --- | --- |
| `/admin` | 真实成员/资源/运行摘要、问题及跳转 | 与明细口径一致，无数据时真实空态 |
| `/admin/users` | 搜索、角色/状态、加入时间、邀请入口、详情及操作影响 | 最后 owner 保护；停用立即撤销；恢复不复活凭证 |
| `/admin/invites` | 创建者、有效期、使用情况、复制/重新获取规则、撤销 | 秘密按明确契约保护；关闭后提供安全恢复路径；不可重复消费 |
| `/admin/groups` | 独立管理入口、名单、关联分享和扩员影响 | 与朋友圈复用规则，新增成员不能自动获得未确认分享 |
| `/admin/site` | 名称、介绍、帮助、默认语言/时区、预览和取消 | 持久化生效、双语/Intl 默认行为一致 |
| `/admin/access` | 邀请/注册、会话和访问策略、影响提示 | 环境禁用上界、管理员防自锁恢复路径和变更审计 |
| `/admin/limits` | 抓取/脚本/存储/请求预算、实测用量和调整 | 服务端实际执行；降低预算有影响说明；不伪装为上游在线限制 |
| `/admin/resources` | 脱敏资源元数据、错误、隔离/解除 | 治理权限不泄漏私有配置；解除不自动重发已撤销授权 |
| `/admin/operations` | 同步/生成/脚本任务、组件状态、幂等重试和可支持的取消 | 取消边界明确；不能重放已产生副作用的阶段；任务失败可定位 |
| `/admin/notices` | 草稿、受众、发布时间、发布与撤下 | 草稿不可被普通用户读到；撤下及时生效 |
| `/admin/audit` | 操作人/对象/时间/结果/请求关联、筛选和脱敏详情 | 跨用户仅管理授权可读；秘密脱敏；不可修改审计记录 |

邀请秘密重新获取、访问策略与环境开关关系、任务取消可中断边界先写契约再实现。协议能力、存储账单或外部服务状态没有实际采集时不生成推算成功状态。

#### A7 历史验收缺口快照

当前按原11行要求核对为9项已证实、2项部分完成；以下保留当时状态。最新证据见[原计划逐条验收复核](records/2026-11-06-original-acceptance-progress.md)。

| 页面/任务 | 本轮已验证 | 仍需收口的原要求 |
| --- | --- | --- |
| 概览 | 失败统计与明细一致、限定任务跳转、最终Key scope、双语页面 | 更完整问题覆盖与全站角色对照 |
| 用户 | 详情元数据、角色/状态、最后owner并发、停用撤销/恢复不复活、双语与焦点已验证 | 纳入A8跨站角色/慢网/键盘全任务复核 |
| 邀请 | 恢复/撤销/过期/本人边界，真实服务及数据库的并发加入仅消费一次 | 外部GitHub适配器实际环境与A8全站复核 |
| 分组 | 管理入口双语取消/冲突/确认，扩员不自动批准来源分享 | 纳入A8跨站角色与慢网任务 |
| 站点 | 旧实例迁移、最终Key权限、统一时区跨日期、双语保存取消、演示分栏与品牌对照 | 纳入本批统一回归和A8全站任务 |
| 访问 | 环境上界、自锁、epoch、并发名额 | 外部登录供应商实际环境验证（不自动部署） |
| 限制 | 降额/恢复、实际执行、迁移、页面 | 本轮合并完整回归终态 |
| 资源治理 | 脱敏、撤权、下载竞态、重同步、托管目标名单 | Agent实际应用、升级与跨页验收 |
| 运行任务 | 取消提交竞态、回执重放、Key撤权、生成重试执行、双语与审计跳转 | 全量终态、历史迁移兼容结论汇总 |
| 公告 | 草稿/受众/发布撤下/注入/迁移/双语 | 纳入A8跨站复核 |
| 审计 | 筛选、分页、权限和安全详情；本批任务关联 | 全部审计写入路径的真实请求关联覆盖 |

以上用于定位下一步，不按“已验证”列条目数加分；整体仍60%暂估。没有将页面接入率100%替代A0–A8原验收项的完成比例。

### A8 全站对照与交付收口

- 逐项复核 D01–D39 和 F01–F04，补查定稿细节与审计遗漏，不能只依据最初 39 项数量宣布完成。
- 每页检查入口、字段、操作、状态、权限、保存/成功/恢复路径，并对照已确认演示的布局、卡片/表格层级、组件和 Neutral 主题。
- 重走普通成员、分享者、服务器所有者、管理员和 API agent 的完整任务。对手机、英文、键盘、减少动画和慢网分别抽查全部任务类型。
- 整理真实能力/兼容矩阵、迁移与备份恢复、当前限制和证据。只有尚未验证的环境相关项可以标待验，不能把未做的定稿功能隐藏到能力枚举之外后视作整体完成。
- 本地对齐完成后，发布继续执行外部 GitHub OAuth、Cloudflare 实际绑定/预算、DNS/CA 与真实网络验证及许可证检查。云端部署另按授权执行，本计划不自动部署。

## 6. 逐项归属和依赖

主交付批次按下表唯一归属。跨批依赖完成前，对应审计项不能提前关闭。

| 审计编号 | 主批次 | 关闭条件补充 |
| --- | --- | --- |
| D01 | A0 | 路由表在 A2/A4/A5 补页后再次回归，所有既定旧地址有正确去向 |
| D02–D05 | A2 | 完整创建、编辑、复制、链接与删除流程可操作 |
| D06–D07 | A4 | 组合模型迁移、高级上下文、历史/恢复和配置查看贯通 |
| D08–D13 | A1 | 来源添加、同步、节点、分享、使用和生命周期贯通 |
| D14–D16 | A3 | 普通成员与分享者的完整任务均通过 |
| D17–D18 | A4 | 资产分类、固定版本、试运行和应用均通过 |
| D19–D23 | A5 | 真实托管接入、独立节点与 DNS/证书路径通过，兼容矩阵如实记录 |
| D24 | A6 | skill 与受限 Key 可完成正式业务流程 |
| D25–D26 | A3 | 公开资料、会话和个人活动安全可用 |
| D27 | A0 | 登录和邀请落地、成功跳转及失败恢复通过 |
| D28–D38 | A7 | 后台 11 页及服务端动作逐页验收 |
| D39 | A0 | 通用实现落地，各批新增页使用同一语义，A8 再次全站检查 |

F01 草稿丢失与 F02 登录断裂归 A0；F03 地址/页签映射由 A0 管理并随 A2/A4/A5 收口；F04 托管接入归 A5。

## 7. 共同验收标准

| 层面 | 必要证据 |
| --- | --- |
| 用户流程 | 给定角色和起始数据，完成任务后验证实际资源与结果；普通创建一次提交，修改不无故更换链接 |
| 权限与业务 | UI/API Key 同规则；默认私有、分组扩员确认、撤销、历史/缓存出口与并发名额有正反例 |
| 保存与恢复 | 断网、响应丢失、重复提交、版本冲突、同步/脚本失败、取消和未保存离开均有明确结果与恢复路径 |
| 页面一致性 | 演示/真实桌面对照、手机截图和实际浏览器操作；无原生下拉等组件回退，无全屏弹窗替代独立详情 |
| 真实数据 | 统计口径可追溯；CPU/流量/在线来自实际上报；加载、陈旧、未知和零值区分 |
| 国际化与可访问性 | zh-CN/en 文案和错误映射、Intl、tooltip、焦点/键盘、手机无横向溢出、减少动画 |
| 性能 | 静态 SPA 外壳先显示，异步数据、稳定骨架与局部反馈，图表/高亮按需加载，慢网失败可恢复 |
| 迁移与兼容 | 旧订阅默认链接、已撤销身份、归档来源、固定资产版本保持语义；新旧实例均可迁移/恢复 |
| 工程验证 | 按仓库约束运行 `pnpm check`、`pnpm test`、`pnpm build`；Agent 变更运行 `go test ./...`，相关并发/原生连接变更追加针对性联调 |
| 文档与能力 | 审计编号有证据、状态准确，契约/OpenAPI/skill/能力发现同步；测试数量不单独作为完成标准 |

截图和浏览器验收使用固定合成账号与隔离数据，避免改变人工演示资源或暴露真实订阅秘密。仅文档变更验证链接与覆盖关系，不重复运行产品全量回归。

## 8. A2 历史实施起点与证据

本节保留进入 A2 时的任务和后续记录，当前执行入口见文首。

当时进入 A2 我的订阅主流程。A1 当前支持组合的来源管理已完成本地逐项复核，证据见 [A1 复核记录](records/2026-11-03-a1-requirements-review.md)。跨批依赖仍按本文各批范围执行。

1. 已建立订阅列表、创建、详情的十二张桌面/手机对照截图。创建页字段布局、来源选择卡片、右侧摘要和高级折叠已实现并经过中英文浏览器检查，状态标签与摘要间距已按截图修复，见 [创建布局记录](records/2026-11-03-a2-create-layout.md)。创建成功默认概览、默认链接操作和成本摘要已接入，见 [概览与默认链接记录](records/2026-11-03-a2-overview-and-default-link.md)。继续核验下列剩余流程。
2. 原位添加已复用来源编辑器和同步状态，草稿保留及失败重试已验收。继续补该上下文的更换链接/稍后选择/满额路径，普通创建保持一次保存生成默认链接。
3. 默认概览已支持默认链接复制、显示、二维码、重置确认/失败重试与整份订阅暂停/恢复。命名链接与元数据已接入，独立停用及默认地址兼容已有定向证据，见 [命名链接记录](records/2026-11-03-a2-named-links.md)。继续补上限/更多浏览器状态验收，随后进入列表查询和操作。高级设置和更新记录的完整分区按 A4 衔接。
4. 服务端名称/状态/客户端筛选、授权内总数、URL 状态与最近更新已接入，见 [列表查询记录](records/2026-11-03-a2-subscription-list.md)。基础配置节点摘要已按保存时输出接入，见 [基础摘要记录](records/2026-11-03-a2-base-summary.md)。更多菜单、复制及暂停/删除影响确认已交付本地主线，见 [列表操作记录](records/2026-11-03-a2-subscription-actions.md)，固定模板和旧链接兼容有定向证据。继续补选择规则/输出别名、原位添加剩余路径及异常/并发矩阵。高级绑定与更新历史按 A4 契约衔接，不能消失或改为隐式保存。
5. 同时核对来源选择器在已选来源失效时的移除行为，与来源库已修复的规则保持一致。完整用户流程继续使用隔离数据验证。

A0 跨页通用收口、A3–A8 的完整范围仍保留。A1 的本地主线验收不代表完整协议矩阵、外部环境或全站设计已经完成。
