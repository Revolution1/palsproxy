# 客户端验证矩阵

完整配置支持 Mihomo（Clash Meta）、sing-box、Surge 和 Surge (macOS)。支持范围由共享契约和各目标序列化校验决定。以下保留逐批历史，较早段落的“当前仅Mihomo/两种目标”等阶段描述不覆盖新增正式结果。已实测本地组合不代表公网、其他平台或Surge原生连接已验收。

## 订阅 DNS 与策略组

下表说明 PalsProxy 导出完整配置时的支持范围。推荐 DNS 按下载格式自动选择。改成自定义 DNS 后，切换客户端时请重新预览。

| 目标 | 推荐 DNS | 常见导出限制 |
| --- | --- | --- |
| Mihomo | Fake-IP，按域名和出口选择解析器 | 自定义 DNS 引用的策略组必须存在。组名要能用于解析器地址。 |
| sing-box | 真实 IP，阿里 DoH | 自定义 DNS 每组限一个解析器，引导地址最多一个。不支持导出故障转移组、负载均衡组或 GEOIP 规则。 |
| Surge 和 Surge (macOS) | 真实 IP，阿里 DoH | 不支持指定 DNS 走某个策略组或单独配置节点解析。需另查所选节点的传输方式。 |

以上推荐方案均将局域网后缀交给系统解析。自定义 DNS 的 Fake-IP、GeoSite 和按分流规则发送查询（`via: RULES`）只可导出到 Mihomo。切换回推荐方案可以解除 DNS 设置造成的限制。节点传输、组策略和分流规则仍需分别满足目标格式要求。

见[设置与切换 DNS](subscriptions.md#dns-设置)和[生产验证范围](records/2026-12-17-subscription-draft.md#生产发布与存量订阅复核)。

## 节点列表与通用链接

[输出选择](subscriptions.md#选择输出格式)与[本地验证](records/2026-12-15-client-outputs.md)覆盖 14 种选择。格式参考 [Sub-Store 输出模块](https://github.com/sub-store-org/Sub-Store/tree/08f69a5e8e132034d49133108f1fa2f21dfb5c32/backend/src/core/proxy-utils/producers)，使用本项目的节点模型和序列化代码。支持范围按协议和参数组合判断。

- 通用链接使用 `target=auto`。客户端识别覆盖 Mihomo/Clash、sing-box、Surge、Surge Mac、Shadowrocket、Stash、Surfboard、Loon、Egern、Quantumult X 和 V2Ray。未识别时，显式请求 JSON 返回节点数组，其余返回 Base64。指定具体格式优先。
- Surge (macOS) 采用与 Surge 共同支持的原生协议及配置语法，不调用外部程序。网页提供配置文件，链接下载附带同目标的托管更新地址。
- Stash、Shadowrocket、JSON 复用已有的客户端节点字段投影。Stash 的 VLESS 使用 sni。Egern 用协议名包裹节点属性。列表只包含客户端连接字段和输出名。
- URI 与 V2Ray 支持 SS、Trojan、VMess、VLESS、AnyTLS、HTTP、普通 SOCKS、Naive、Hysteria 1/2、TUIC 的可表达组合。含独立 TLS 设置的 SOCKS、要求特定跳跃间隔的节点等会被排除。
- Loon、Surfboard、Quantumult X、Egern 适配 SS、Trojan、VMess、VLESS、HTTP、SOCKS、AnyTLS、Hysteria 2 的常用组合。Surfboard 与 Egern 另支持 TUIC。复杂传输、额外插件、部分加密方式、复用、ECH 和跳端口等有各自限制，具体看当前节点的兼容性预览。
- 所有列表排除带目标地址限制的节点，保留必选来源校验。节点列表不提供策略组与分流规则，完整配置的能力见下表。各平台实机导入和连通性需分别验证。

## 当前矩阵与范围边界（2026-11-08复核）

本节是当前入口，下方各日期章节保留完整成功/失败证据。表内“输出”只表示产品可生成相应客户端配置；真实连接按对应章节的已测组合认定，不能从协议名推断所有参数、系统平台或原生客户端均已验收。Mihomo/sing-box固定版本分别为1.19.33/1.14.4；Surge尚无原生实测。

| 协议或配置组 | Mihomo输出 | sing-box输出 | Surge输出 | 本地证据/重要限制 |
| --- | --- | --- | --- | --- |
| SS三种AEAD、SS2022 | 支持 | 支持 | AEAD、2022 AES；不含2022 ChaCha或超过两段密钥链 | 来源及自建已有TCP/UDP、用量/撤权证据；ChaCha自建使用独立成员端口 |
| SS simple-obfs、v2ray-plugin WS/WSS | 支持 | 支持 | 仅simple-obfs | 六cipher×六模式×两客户端的72组合分段通过，首轮夹具失败保留 |
| SS ShadowTLS 2/3、Restls TLS1.3 | 支持 | 本产品SS插件投影拒绝 | 拒绝 | 18/18 Mihomo实际组合；独立插件密码不会随安全设置读取返回 |
| Trojan、VMess、VLESS TCP/WS | 支持，受安全模式约束 | 支持，受安全模式约束 | VMess TCP/WS、Trojan TCP；支持 [VLESS](https://manual.nssurge.com/policies/vless.html)（客户端要求 Mac 6.12.0+ 或 iOS 6.0.0+） | 双成员、逐人用量、撤权及来源/自建页面按各章节验收；Vision不支持WS。[Trojan 普通 TLS](records/2026-12-15-trojan-import.md) 保留显式证书校验设置，Surge 使用默认客户端指纹 |
| gRPC、HTTPUpgrade | 三协议支持，按已测路径 | 三协议支持；gRPC自定义路径有限制 | VLESS 支持 HTTPUpgrade 和 TLS gRPC | 嵌套gRPC路径不能在sing-box表达时明确拒绝，不改写路径 |
| H2/H2C | VMess支持；Trojan拒绝；VLESS仅TCP且无复用 | 三协议TLS H2；VMess/VLESS明文H2拒绝 | 拒绝 | VLESS/Mihomo的UDP或复用已知失败继续未签收；不静默关UDP |
| XHTTP与extra | 仅VLESS | 拒绝 | 仅 VLESS，排除分离下载 | 自建三协议运行与客户端输出范围不同；高级参数已测范围见对应章节 |
| Reality、ECH、VLESS额外加密、复用 | 按对应协议/传输投影 | 额外加密拒绝；其余按对应协议/传输投影 | 支持 VLESS TCP REALITY 和 VLESS Encryption，排除 ECH 与普通复用 | 不能做任意交叉积推断；Linux tcp-brutal真实内核运行待验 |
| Hysteria 1/2 | 支持含已测混淆/跳端口 | 支持含对应参数投影 | 仅标准单端口Hysteria2 | v1/v2实际客户端、端口范围与恢复证据见下文；不把Surge输出当作连接验证 |
| TUIC v5 | 支持 | 支持 | 拒绝 | 两UDP模式、ALPN、拥塞控制已有两客户端本地证据；不扩展TUIC旧版本 |
| AnyTLS | 支持 | 要求 UDP 启用 | 要求 UDP 启用，使用默认指纹与默认空闲会话设置 | 默认校验证书，保留上游显式设置。Mihomo 与 sing-box 支持指纹、空闲会话参数和 TFO，Surge 可保留 TFO。[离线校验](records/2026-12-15-anytls-import.md) |
| SOCKS5、HTTP | 明文/TLS | SOCKS仅明文；HTTP含TLS | 明文/TLS | 凭证、信任及逐人用量按来源/自建证据；HTTP不是UDP代理 |
| Naive、Mieru | 仅Mieru | 仅Naive | 拒绝 | Naive HTTP2/3与UoT、Mieru多端口/流量模式已有本地证据；公网转发待验 |

2026-11-27 本地验收补充。外部 VLESS 来源明确设置的普通 TLS 客户端指纹及跳过节点证书校验选项可保留，默认仍校验证书。Mihomo XHTTP 相对路径按客户端规则规范化，DNS ECH 查询域名可保留。源链接的 HTTPS 校验独立于节点配置。[真实来源的 28 节点验收](records/2026-11-27-source-refresh.md#下载请求对照与导入修复本地)

原范围以[计划A5](design-implementation-alignment-plan.md)正文和固定参考快照为准：Xboard e68fec50ef48d86f7666c5ff5e758f2a6e9fa313、Xboard-Node 0a29338e1f102a462363ce3527417029f89bab28。来源导出与自建运行分别判断：ClashMeta.php:307–319映射ShadowTLS/Restls，singbox/config.go:532–533则明确忽略SS inbound插件。原页面规格与自建设计未单列插件服务器功能，故不能仅由导出参数推导必须新增自建插件服务器。产品仍严格拒绝自建plugin，不复制参考的静默忽略。

ShadowTLS1、RestlsTLS1.2和未列平台继续记作未声明/未验收能力；没有原始明确依据，不自动升级为强制新增开发项。也不承诺参考文件任意未知plugin_opts的透传或所有字段的任意交叉组合。该复核不删除任何原已列功能或已知失败，不签收A5.7、不上调49/55与88.5%。轻量只读复核已核对上述区分。

仍须关闭的具体矩阵门槛：已知Mihomo VLESS/H2 UDP/复用失败、原probe VLESS/WS间歇出口失败、Linux tcp-brutal运行与已列目标的公网环境验证，以及Surge原生导入/连接。公网DNS/ACME、探测身份与部署、依赖告知另保留在原A5.5/A5.6/A8，不用本地成功替代。

## sub2api完整核心与Naive暂停恢复（2026-11-08）

用户指定的sub2api现有Linux x86_64服务器已通过项目临时key连接。复用已有镜像，在0.5CPU/384MB、UID65534、只读、无网络/端口映射的临时容器内运行当前源码编译的完整core包；没有安装工具或模块、改变系统或已有服务。首次结果53个顶层测试52通过，Naive组失败；子项215通过、4失败、无跳过。4项均发生于整个监听停启后继续复用旧Go HTTP2/3客户端的恢复首次请求，错误unexpected EOF/H3_NO_ERROR；原日志/tmp/palsproxy-sub2api-core-linux-full.log保留，不能说本次完整包全绿。

服务端恢复夹具现额外检查零受众期间旧客户端请求不能成功，完整停启后的服务端新连接断言使用新transport。原身份/计量/撤权、监听释放、5秒超时和载荷断言不变，产品代码未改。受影响6模式Linux三轮通过（/tmp/palsproxy-sub2api-naive-restore-final.log），macOS三轮race通过（/tmp/palsproxy-naive-restore-mac-final.log，33.002s）。最终还原的Linux测试产物与该已测版本逐字节一致，SHA256 be6e1da64af64f30055cc22c0c2a79de9694c7b49ef479b890f7a9cdf251f644。没有重跑第二轮完整core或全站回归。

另做同一Go transport观察停止后自行恢复的诊断：Linux6模式三轮通过；macOS的HTTP3/HTTP3-UoT三轮均在恢复阶段超时（/tmp/palsproxy-naive-same-client-mac.log），HTTP1/2通过。每连接独立UDP及等待握手的两个诊断配置也未消除该现象（/tmp/palsproxy-naive-per-connection-udp-mac.log、/tmp/palsproxy-naive-handshake-complete-mac.log），均未保留为产品或夹具绕行设置。不能宣布默认Go HTTP3 transport旧池恢复已验证，也未证实唯一根因。轻量只读review确认新连接测试不能替代旧池恢复命题，故分别记录，不把失败涂掉。

为核对实际用户端，正式Worker→Agent→官方sing-box1.14.4的Naive HTTP2/HTTP3及各自UoT共4组合4/4通过（/tmp/palsproxy-naive-native-pause-resume.log，270305ms、零跳过）。每项原有双成员流量、用量、撤权/重入和信任检查保持，新增暂停→确认stopped→两类请求拒绝→恢复ACK→Alice/Bob原进程继续TCP及相应UDP成功；整个恢复阶段没有重载客户端配置或替换进程。正式客户端使用Cronet，而非上述Go HTTP3测试transport，依据[固定官方实现](https://github.com/SagerNet/sing-box/blob/v1.14.4/protocol/naive/outbound.go)。因此实际已选目标客户端恢复有独立证据，不能从测试库现象推断该客户端也失败，亦不能反向推断所有HTTP3库均正常。

该正式客户端链路在本机隔离数据执行，Linux完整核心在sub2api受限容器执行，二者不可混称公网端到端或Linux原生客户端认证。所有远端测试容器已删除，现有5个服务保持运行。源码/夹具改动只在测试，类型检查独立执行；UI与产品运行代码未改，不重跑浏览器截图、JS全站或Agent全包。原49/55、88.5%、默认Go HTTP3池已知边界及其他原协议/公网/许可门槛保持。Cloudflare持久资源创建因自动审批要求的具体确认仍未执行。

## Linux缺少Brutal时的真实运行状态（2026-11-08）

本机已有运行中的OrbStack Ubuntu ARM64，内核7.2.12-orbstack-00394-gbecdd6130068，只读核对可用拥塞算法为reno/cubic，无tcp-brutal；未安装或加载模块、未修改sysctl、未启动/重启虚拟机。macOS交叉编译后在该Linux执行测试，不依赖或更改Linux Go安装。

实际发现sing-mux的BrutalAvailable仅是Linux编译标记，NewService没有检查内核模块，导致Trojan/VMess/VLESS启用Brutal后都被Runtime标为running并推进AppliedRevision。修复前同一真实Linux回归三协议全部失败，日志/tmp/palsproxy-brutal-linux-before.log。最初测试夹具未配置测试根导致证书校验前置失败，已补与其他真实核心测试一致的独立根后才取得上述有效红例，没有把证书失败当作能力证明。

现在共用verifyBrutalCapability在服务创建前调用成熟sing-mux的真实SetBrutalOptions，仅操作一对短期本地TCP socket，使用已校验发送带宽，连接/监听均关闭。未启用Brutal不创建socket；能力或本地检查失败使用固定错误，不附原始配置。没有通过禁用Brutal、修改带宽或回退算法来冒称成功。Runtime原有failed与desired/applied边界继续复用，控制面保存不等于运行ACK。

真实Linux三协议×三轮通过，验证缺能力拒绝、不推进ACK、释放生产端口，显式关闭Brutal保留普通mux后同一失败版本可重试；/tmp/palsproxy-brutal-linux-fixed.log。macOS同专项三轮race通过（/tmp/palsproxy-brutal-darwin-fixed.log，1.966s）。Linux普通复用18组合（三协议×yamux/smux/h2mux×padding开关）均通过双成员TCP/UDP、计量/撤权及生命周期原断言（/tmp/palsproxy-brutal-linux-ordinary-mux.log，0.18s）。这是新增Linux实际执行证据，不是交叉编译结果；仍没有已安装tcp-brutal环境下的正向算法/带宽生效证明。

VLESS/WS原间歇出口失败另定向500轮race未再现（/tmp/palsproxy-probe-vless-ws-current.log，9.734s），不能因此关闭原缺陷；Mihomo H2既有双请求复现和兼容拒绝保持。轻量只读review未发现已证实的socket生命周期或ACK边界缺陷。Agent本批唯一全包race通过（/tmp/palsproxy-brutal-agent-full.log，core161.133s、probe4.184s）；无前端/Worker/依赖改动，不重复JS全站、浏览器截图或许可证收集。macOS ARM64与Linux ARM64/AMD64正式Agent构建通过，前两者实际version入口通过；两个Linux产物为静态ELF。构建日志/三个SHA256见/tmp/palsproxy-brutal-agent-artifacts.log，实际Linux测试二进制SHA256为64e1969819f5695c0d232f77f6617188afb4f15c8150f4939b26ea741005c89d；不声称AMD64执行或公网部署。skill导出及本地静态下载包已同步。原49/55、88.5%以及公网、Surge原生和许可门槛保持。

## ShadowTLS / Restls 来源认证插件（2026-11-08）

沿用同一来源plugin对象，不新增资源或操作步骤。Mihomo输出支持ShadowTLS 2/3和Restls TLS1.3；sing-box/Surge在本产品SS插件投影中明确拒绝，不删除包装或改UDP。自建节点仍不接SS插件。ShadowTLS 1、Restls TLS1.2及其余未测组合未宣称支持，不能据本批关闭完整A5.7。

插件共享密码置于节点顶层plugin_password，和SS password分开；原始URI/Clash解析会拆分秘密与安全元数据。新建必须提供，同类型更新留空保留，跨类型必须显式提供新密码；关闭或改用无密码插件时移除。GET单节点剥离该密码，只返回plugin_password_configured，私有来源对其他成员继续404。错误仅含受限字段路径，页面可定位plugin_password，不输出Zod原始输入。Mihomo原输出包含已授权的两种密码，预览分别替换并保留类型/版本/指纹/填充行为。

Clash字段按标准映射外层client-fingerprint及plugin-opts.password/version/version-hint/restls-script；不把证书pin和浏览器指纹混为一项。未知、服务器专用、skip-cert-verify及非标准内部字段拒绝。Restls填充规则限定数字DSL和记录/响应上限，不在Worker执行脚本。专项发现非法规则在正则失败后仍进入refine导致空匹配异常，已补空值判断，非法输入正常拒绝。

原生正式Worker→来源→订阅→Mihomo→成熟插件服务器→SS后端共18/18通过（/tmp/palsproxy-auth-plugin-native-matrix.log，121767ms），覆盖3模式×6种cipher，含TCP/UDP、无信任拒绝、错误插件密码、错误SS密码、更新恢复。特别验证插件密码只认证TCP包装：错插件密码时TCP拒绝，SS UDP仍由独立SS密码认证；错SS密码时两者都拒绝。实际握手使用chrome指纹；默认及chrome/firefox/safari/ios配置另经官方Mihomo解析验证，不能将解析通过扩大成其他指纹真实握手。

初轮ShadowTLS 2/3两项通过、Restls一项失败，随后Restls仍报告unknown authority；累计诊断已改为重载后清空。固定Mihomo Restls实现会在构造时持有证书池，隔离自签测试采用已知证书pin加明确名称验证，产品输出没有加入跳过校验选项。错误测试pin拒绝、正确pin恢复也包含在最终矩阵。保留/tmp/palsproxy-auth-plugin-native-initial.log及/tmp/palsproxy-restls-native-trust-diagnostic.log，不把首次写成全绿，也不把测试信任当作公网CA验收。

插件服务器复用固定官方sing-box的ShadowTLS入站与路由，以及官方Restls提交d3d7c87ec2a52992b4fcca293d5854a90bae058a。后者CLI固定握手443，本机非特权绑定被拒；可选测试入口仅将握手目标限定到本机高端口，原协议源码与Cargo.lock逐文件核对未改。入口、BSD原文、来源/源码/编译器/实际二进制摘要及复现步骤已归档于[测试工具](../tools/test-fixtures/restls/README.md)，没有新增产品Rust模块或生产依赖。

API/导入/秘密/拒绝及既有插件兼容8/8通过（/tmp/palsproxy-auth-plugin-focused-final.log），含原生配置检查，零跳过；中英桌面/手机新建认证插件、版本修改留空保留、切换类型清空并要求新密码、保存后不回显及真实下载1/1通过（/tmp/palsproxy-auth-plugin-browser.log，8684ms）。ss-auth-plugin-ui共6张截图，已查看中文ShadowTLS新建/保留及英文Restls手机；对照上批SS表单与来源演示，保持双P、Neutral、分组间距和手机单列，没有新增在线代码编辑器。轻量只读审查未发现已证实的凭证边界缺陷。

类型/构建和下载skill通过，本机8788只读capabilities已返回四类SS来源插件；没有写入真实来源或部署云端。唯一完整JS回归809项808通过、1项旧断言失败、零跳过（/tmp/palsproxy-auth-plugin-full.log，470542ms）。旧断言把plugin_password_configured配置标记当作密码字段，现改为逐一禁止password/plugin_password/obfs_password实际字段并确认配置标记存在；受影响文件8/8定向补验通过（/tmp/palsproxy-auth-plugin-regression-final.log，22485ms），未重跑第二轮全站。Agent产品未改不重复Go全包。产品依赖告知仍308版本/509原文，原两个完整bundle缺口保留；原49/55、88.5%及其他原门槛不变。

依据：[固定Mihomo SS适配](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/adapter/outbound/shadowsocks.go)、[Restls客户端构造与规则](https://github.com/MetaCubeX/restls-client-go/blob/v0.1.9/restls_utils.go)、[官方Restls服务端](https://github.com/3andne/restls/tree/d3d7c87ec2a52992b4fcca293d5854a90bae058a)。

## SS 来源插件首批（2026-11-08）

按Xboard当前映射推进simple-obfs（http/tls）和v2ray-plugin（WebSocket、有/无TLS及mux）；ShadowTLS、Restls和未测插件模式仍为原缺项。本批不把参考Node静默忽略SS inbound插件的行为搬过来：自建节点settings继续严格拒绝plugin，不显示假安装或运行成功。

共享契约使用节点plugin结构化对象，type为obfs/v2ray-plugin；obfs-local URI规范化为obfs。来源手动/API、URI/Clash导入和当前源同步共用校验。SIP003参数映射只保存已理解字段；重复、冲突、服务器专用、未知及跳过证书验证参数明确拒绝，错误不输出原始输入。URI先URL解码一次再处理SIP003反斜杠转义，符合[SIP002](https://shadowsocks.org/doc/sip002.html)；转义分号/等号路径及旧整串Base64带plugin查询均有测试，不对百分号再次解码。URI的tls=false拒绝，避免存在即启用的TLS标记被误解释为关闭。

Mihomo投影plugin/plugin-opts，sing-box投影其内置SIP003参数字符串；两者v2ray mux都显式投影为同一个布尔意图。Surge仅输出obfs/http或tls，不支持v2ray-plugin时整次失败，不丢弃包装。无插件的旧SS对象保持原形。脱敏预览保留插件类型、TLS、mux等行为，替换host/path和凭证；当前原生范围见下方证据，不把配置解析成功当作真实连接。

用户在原有节点表单内选择插件、Host、模式/路径和TLS/mux即可。复用ShadowsocksPluginFields及shadcn Select/Input/Checkbox/HelpTip，不增加执行程序上传、在线编辑器、额外资源或发布步骤。tooltip说明插件只包装TCP、UDP仍是同一地址/端口的SS数据报；simple-obfs TLS模式是混淆而非证书TLS。来源检查后保存沿用原流程，取消保留生产状态，已有密码不回显且留空保留；插件连接参数变更产生新节点ID，使旧固定引用失效。关闭插件会移除对应输出，密码保持。

API/导入/投影/拒绝专项3/3通过（/tmp/palsproxy-ss-plugin-api-final.log）。私有来源对Bob返回404；最初夹具误预期403，按现有隐匿存在性规则改正，未修改业务授权。中英浏览器取消→重开→检查后保存→实际sing-box下载→移除插件1/1通过（/tmp/palsproxy-ss-plugin-browser.log，8349ms）。ss-plugin-ui共6张截图，已查看中文桌面和英文手机表单并对照source-pair-create-demo-desktop；保持字段间距、Neutral、双P及桌面两列/手机单列，未恢复旧演示占位图标。

原生测试使用官方插件服务器、既有官方Mihomo v1.19.33及sing-box v1.14.4，正式Worker来源→订阅下载→原生客户端→插件→SS服务端；每项验证TCP/UDP、错误密码拒绝、更新后恢复，WSS先证明不信任失败再加入隔离测试CA。默认两cipher首轮12项8通过/4失败（/tmp/palsproxy-ss-plugin-native.log）；定位到官方服务端默认mux=1，夹具未按非复用模式关闭，并非把客户端失败改成支持。修正夹具按所选模式传入mux后，相关6/6复核通过（含2个重复）；移除不必要的测试pin后，首次失败的4/4再通过（/tmp/palsproxy-ss-plugin-native-final.log，29401ms）。所有TLS产品输出继续验证证书，隔离CA仅写入客户端测试配置。

其余四种cipher首轮24项18通过/6失败（/tmp/palsproxy-ss-plugin-native-ciphers.log，145258ms）；六项均为新增AES-128-2022负例夹具误造32字节而非16字节错误密钥，接口按设计400拒绝。修正夹具后仅该cipher六项6/6通过（/tmp/palsproxy-ss-plugin-native-aes128-final.log，47671ms），未放宽密钥校验。合并各独立通过证据覆盖6种cipher×6模式×两客户端共72个实际组合；不是冒称某一轮36/36，失败与重叠复验均保留。唯一全站804项803通过、1失败、零跳过（/tmp/palsproxy-ss-plugin-full.log，475002ms）；唯一失败是旧导入负例仍把obfs当作不支持，改为真正未知插件后受影响3文件6/6通过（/tmp/palsproxy-ss-plugin-regression-final.log），没有启动第二轮全站。类型、构建和下载skill通过，capabilities.source_inputs.shadowsocks_plugins只声明已接通两类。Agent产品代码未改，不重复Go全包。依赖告知仍308版本/509原文，原两个完整bundle缺口保留。原49/55、88.5%及其他A5/A8门槛不变。

测试工具仅解包在/tmp，不作为产品依赖或提交：

| 工具 | 固定来源/校验 |
| --- | --- |
| v2ray-plugin 1.5.0 darwin-arm64 | [官方发布](https://github.com/shadowsocks/v2ray-plugin/releases/tag/v1.5.0)，归档SHA-256 75812dddb360aed4148b5860998e5e9c4f7a7e622a4ab235fd6b26c068b4f571，与release digest一致 |
| simple-obfs 0.0.5_1 ARM64 Sequoia | [Homebrew官方元数据](https://formulae.brew.sh/api/formula/simple-obfs.json)，bottle SHA-256 6e40cb731be9ffcc73a3a058968fbb776cc5be006a11fc069c123720b4449c2f |
| libev 4.33 ARM64 Sequoia | [Homebrew官方元数据](https://formulae.brew.sh/api/formula/libev.json)，bottle SHA-256 67740e5ba01e82c140ceadc512aa26a3990bfadaef0f4b545ba7f9aaf24c50bf |

obfs-server的Homebrew前缀仅在临时副本重定位至同批libev并本机临时签名，未安装到系统；实际测试副本SHA-256 147b0c80df46200d39d2e72f51f5f7e3b2baa7c914c6be84d99f7c60f3f85c87。原归档校验和修改后工具身份分别保留，不把后者称为原发布文件。测试入口ss-plugin-client.ts显式要求四个二进制路径，不自行联网下载或执行用户插件。

参数依据：[Mihomo SS](https://wiki.metacubex.one/en/config/proxies/ss/)、[sing-box SS/SIP003](https://sing-box.sagernet.org/configuration/outbound/shadowsocks/)。静态复核关于“URL解码过早”的疑点已由官方SIP002与转义用例反证，不据此改成错误的双重解析。

## TUIC v5 ALPN 与 UDP relay mode（2026-11-08）

按固定Xboard Server.php字段补齐，不新增资源或业务步骤。来源和自建设置共用ALPN/relay/congestion校验；udp_relay_mode可选native/quic，省略沿用native，ALPN省略或空列表使用h3。自建有序ALPN同时进入服务端、成员订阅和受控探测客户端；relay是订阅客户端参数，成熟服务端支持两种标准载体，不将其误作服务器准入、分享名额或流量额度。cubic/new_reno/bbr沿用既有字段。当前认证是TUIC v5的UUID+密码；不将v4 token当作UUID处理。

URI使用udp_relay_mode，Clash使用udp-relay-mode，sing-box使用udp_relay_mode。来源URI/Clash导入、手动创建/编辑、脱敏和私密配置投影均保留参数；旧记录省略字段时不注入新字段，不改变请求重放形状。普通更新保留每名成员的UUID与密码。无迁移、新依赖或自写协议实现。

来源/自建复用TuicFields及shadcn Select/Input/HelpTip，桌面两列、手机单列；节点连接页展示真实保存的参数。中英浏览器取消草稿→重开、一次保存、来源检查后应用、UUID/密码留空保留及实际sing-box订阅下载1/1通过（/tmp/palsproxy-tuic-browser.log，9126ms）。补拍手机参数取景后同流程1/1通过（/tmp/palsproxy-tuic-browser-final.log，8240ms）。截图tuic-options-ui共8张，已查看中文自建编辑、英文手机来源，并对照node-detail-demo-zh-CN的双P、Neutral、导航及卡片层级；长表单保留滚动与独立字段间距。未借用演示健康状态或流量。

正式Worker→Agent→官方客户端证据：Mihomo两模式2/2（/tmp/palsproxy-tuic-mihomo-native.log，约110秒），sing-box两模式2/2（/tmp/palsproxy-tuic-singbox-native.log，约99秒），含new_reno/bbr、双成员TCP/UDP、真实面板用量、撤权/重入/暂停。Mihomo首次ALPN列表含自定义项与h3，随后仅复验quic一项，ALPN列表完全不含h3仍通过（/tmp/palsproxy-tuic-mihomo-custom-only.log，约104秒）；sing-box两项均不含h3，避免默认回退掩盖参数未应用。先前cubic默认组合证据仍保留，不把两种拥塞参数实测推断为任意性能保证。

导入/投影/API及凭证专项28/28通过（/tmp/palsproxy-tuic-focused-final.log）；Go定向及全包race通过（/tmp/palsproxy-tuic-agent-full.log，core151.398s、probe4.431s）。轻量只读review未指出已证实问题，不替代实际测试。类型、构建、下载skill通过；告知仍为308版本/509原文、原两个完整bundle缺口非零。本批唯一全站回归801/801通过、零失败零跳过（/tmp/palsproxy-tuic-full.log，466343ms），没有因单个字段重复全量。A5.7其余原组合及公网门槛保持，原49/55、88.5%不变。

参数依据：[sing-box TUIC](https://sing-box.sagernet.org/configuration/outbound/tuic/)、[Mihomo TUIC](https://wiki.metacubex.one/en/config/proxies/tuic/)，实际实现复用锁定sing-quic。Xboard的Shadowsocks插件映射另包含obfs/obfs-local、v2ray-plugin、shadow-tls、restls；本产品尚未接通这些来源插件参数，仍为原范围缺项，不能因普通SS/SS2022通过就关闭。参考Node会忽略不支持的SS inbound插件；本产品不以静默忽略作为实现。


## Naive 正式链路

UDP-over-TCP已接通来源udp开关、自建udp_over_tcp开关、URI的udp-over-tcp=true/false参数、Agent/Fleet和sing-box v2输出。默认关闭，已有记录沿用TCP-only；明确启用后HTTP1/2/3均通过已认证流承载UDP。运行层与AnyTLS共用sing/uot编解码和逐人数据包计量，只按解码后的载荷计数，保留当前成员权限和撤权关闭。请求头有10秒期限，超时回调已启动时直接终止，避免将正在关闭的流交给数据包转发。

本批唯一全站回归689项，688通过、0失败、1项可选原生配置检查跳过（/tmp/palsproxy-naive-uot-full.log，411839ms）。最终类型检查与构建通过，skill包同步来源字段、URI参数与自建开关。

官方sing-box经正式Worker→Agent验证naive-uot与naive-quic-uot两组合，双成员TCP/UDP、独立计量、错误旧身份拒绝、撤权/重入/暂停2/2通过（/tmp/palsproxy-naive-uot-native.log，99305ms）。运行层HTTP1/2/3分别验证UDP开关、8KiB数据包和精确载荷计量；AnyTLS复用路径与超时专项race通过（/tmp/palsproxy-naive-uot-core-final.log，12.127s）。Agent全包race通过（/tmp/palsproxy-naive-uot-agent.log，core91.729s），最后超时修复仅重跑相关专项。中英来源和自建页面2/2通过（/tmp/palsproxy-naive-uot-browser.log），已查看来源编辑桌面与节点连接手机截图。公网和其他客户端平台继续待验。

官方 sing-box v1.14.4 的 Naive/Cronet 出站通过正式 Worker 订阅连接本地真实 Agent。测试根只加入隔离客户端配置，默认不信任先验证拒绝。双成员各自传输、面板用量归属、撤权、重入后旧凭证拒绝、更新订阅及暂停均通过。测试夹具复用原客户端连接/清理工具；sing-box 的 Clash API PUT /configs 在该固定版本为无操作，因此夹具更新配置时重启隔离客户端，明确验证新进程读取新订阅。原 Mihomo HTTP 刷新与撤权专项也通过。

执行时设置PALSPROXY_SING_BOX_BIN，使用node --test --test-name-pattern='^naive' apps/worker/test/integration/managed-protocol-agent.ts。naive与naive-quic验证HTTP/2与HTTP/3的TCP-only模式，naive-uot与naive-quic-uot同时验证TCP与UDP目标。HTTP/3最初TCP-only链路1/1通过（/tmp/palsproxy-naive-h3-native.log，96721ms），UDP链路见上方最新记录。

可选quic布尔字段贯穿手动来源、URI导入、自建设置、私密Agent配置和sing-box出站。旧记录省略该字段时行为延续。Agent复用锁定的quic-go/http3和现有Naive编解码、身份、计量与TLS证书存储；启用后监听同端口UDP并保留原TCP监听。UDP端口占用时启动回滚TCP监听，空受众关闭两种监听；HTTP1/2/3双成员、padding后计量、存活连接撤权和恢复由同一Fleet测试验证。页面共用NaiveFields，连接详情标明HTTP/3与QUIC。中英来源/自建浏览器2/2通过（/tmp/palsproxy-naive-h3-browser.log），已查看桌面来源编辑与手机连接页截图。

本批Agent全包race通过，core84.213s（/tmp/palsproxy-naive-h3-agent.log）；契约/导入/API5/5通过。全站集中回归688项，687通过、0失败、1项可选原生配置检查跳过（/tmp/palsproxy-naive-h3-full.log，411207ms）。最后类型检查与构建通过。轻量只读审查未发现请求范围内的具体缺陷。告知清单更新为同样301依赖版本和184原文，现有3项原文缺失继续报告非零，发布许可门槛保持未完成。


## sing-box 输出验证边界

适配依据官方 sing-box v1.14.4 的 option 与协议注册源码。官方 darwin-arm64 压缩包 SHA-256 为 0d8c7f5ed5d587b0f1a5e9772a708ec3bfa4ac4c9329604b01d8d9c2ba406838，已与 GitHub release asset digest 核对。包含 SS 三种 2022 密钥、WS、Reality、Hysteria 跳端口/混淆、分组 REJECT 的完整配置通过官方 check。实际代理数据传输和更多平台仍需继续验收。[固定版本源码](https://github.com/SagerNet/sing-box/tree/v1.14.4)

可显式设置 PALSPROXY_SING_BOX_BIN 后运行 packages/subscriptions/test/sing-box.test.ts。测试仅使用临时虚构凭证，不自动下载客户端。


当前输出目标为 Mihomo（Clash Meta）与 sing-box。本地验证使用官方 Mihomo v1.19.33 darwin-arm64，压缩包 SHA-256 已与 release digest 核对，执行前再次确认解压内容与本地二进制一致。

| 输入/运行组合 | 已有验证 | 待验证或扩展 |
| --- | --- | --- |
| 手动 SS，AES-128-GCM | 原生 Mihomo TCP/UDP、错误密码拒绝、特殊字符密码、配置刷新 | 其他上游实现与平台 |
| 手动 SS，AES-256-GCM / ChaCha20-IETF-Poly1305 | 原生 Mihomo TCP/UDP、错误密码拒绝、特殊字符密码、配置刷新 | 其他上游实现与平台 |
| URL SS | 受控抓取、解析、快照和输出校验 | 更多实际上游样例 |
| 手动/URL Trojan TLS | 解析、凭证及 TLS 字段保留、原生配置校验 | 更多独立上游样例 |
| 自建 Trojan TCP+TLS | 真实 Agent、双成员连接、流量归属、共享撤销、凭证轮换、机器撤权 | 更多传输组合 |
| 自建 Trojan → Mihomo | 下载配置、实际转发、TLS 未受信拒绝、显式测试 CA 信任、撤销拒绝、加载刷新后的凭证 | 其他客户端核心和 GUI 客户端 |
| 自建 SS → Mihomo（三种AEAD） | 正式Worker订阅、真实Go Agent、双成员TCP/UDP、共享撤销、重入凭证轮换与客户端刷新、节点暂停；3/3（113960ms） | SS2022、插件/混淆及其他客户端平台 |
| 手动/自建 VMess TCP/TLS → Mihomo | URI/Clash 导入、双语创建与留空保留 UUID、正式订阅输出；真实 Agent 双成员 TCP/UDP、默认 TLS 信任拒绝、撤权/重入刷新及暂停 | 其他传输/TLS 模式、v2ray 别名及其他客户端平台 |
| Trojan / VMess / VLESS 标准 flow，WS + TLS | URI/Clash 往返、共享表单；正式 Worker→Agent→Mihomo 三组合 TCP/UDP、逐成员用量、撤权/重入/暂停 3/3（114134ms） | 早期数据、其他头字段、其他传输/TLS模式；Vision不兼容WS |
| JSON 模板与 JS 固定版本 | 原生完整及 IP 裁剪配置校验、版本固定、升级与解除绑定 | 更丰富规则/协议字段 |

## 原生客户端实际运行

```sh
PALSPROXY_MIHOMO_BIN=/absolute/path/mihomo node --test apps/worker/test/integration/managed-agent.ts
```

设置该环境变量后，托管 Agent 联调额外启动 Mihomo，仅监听回环地址。客户端读取真实订阅下载结果，测试只覆盖本地监听端口、控制 API 和测试 CA 配置。节点、分组与规则来自订阅输出。通过客户端 HTTP CONNECT 向本地回显服务传输 16 KiB 数据，并在面板侧验证对应成员流量。

测试首先验证自签证书在默认信任下被拒绝，然后显式加入测试 CA。Mihomo v1.19.33 的配置字段实际拼写为 custom-certifactes，测试按该固定版本源码使用此字段。随后验证共享撤销后的旧客户端连接被拒绝，重新分享后通过控制 API 加载最新订阅，最后验证机器凭证撤销后的连接失败。[版本源码](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/config/config.go)、[控制 API](https://wiki.metacubex.one/en/api/)

测试生成的证书、凭证、配置及二进制工作目录均为隔离临时数据。设置了 Mihomo 路径时，测试结果会明确输出原生客户端导入/传输和重新加载的验证记录。

## SS 密码组合联调

```sh
PALSPROXY_MIHOMO_BIN=/absolute/path/mihomo node --test apps/worker/test/integration/ss-client.ts
```

为 AES-128-GCM、AES-256-GCM 和 ChaCha20-IETF-Poly1305 分别启动回环 SS 服务端及客户端，双方均使用 Mihomo v1.19.33。通过真实 Worker API 添加来源和创建订阅，客户端加载下载结果，完成 16 KiB TCP 和 512 字节 UDP 回显。密码包含前后空白、冒号、换行与中文。随后通过节点替换 API 设置错误密码，TCP/UDP 均被拒绝，恢复正确密码并加载同一订阅的新配置后，两种传输均恢复。

UDP 测试采用最多 8 次、间隔 250 ms 的有界数据报重发，总超时 4 秒。早期单次发送曾出现一次超时，追加定位运行未复现，记录保留在本轮验证状态中。服务端配置参考 [Mihomo SS 监听器](https://wiki.metacubex.one/en/config/inbound/listeners/ss/)。

## A5 原目标协议清单与当前缺口（2026-11-06）

上面的表是已实现组合的证据，不是原目标全集。用户要求按 Xboard 支持范围设计；本次只读核对本地参考快照：Xboard `e68fec50ef48d86f7666c5ff5e758f2a6e9fa313` 的 `app/Models/Server.php`（VALID_TYPES/PROTOCOL_CONFIGURATIONS），Xboard-Node `0a29338e1f102a462363ce3527417029f89bab28` 的 `internal/kernel/singbox/config.go` 和 `internal/kernel/xray/xray.go`。这是范围依据，不表示复制其实现、继承许可证或承诺所有客户端支持全部组合。

本表为早期范围盘点，保留原目标类别；各行的旧阶段描述不能覆盖本页按日期追加的后续正式验收。当前批次以status.md和本页最新记录为准。

| 原目标协议类别 | 来源导入/保存/输出现状 | 自建 Agent 现状 | 尚未完成的原范围 |
| --- | --- | --- | --- |
| Shadowsocks | 三种普通AEAD及SS2022 AES128/AES256/ChaCha来源已通过原生TCP/UDP、拒绝和恢复 | 普通AEAD、SS2022 AES及ChaCha独立成员端口已接Agent、用量、撤权和页面 | 插件/混淆组合 |
| Trojan | TCP/TLS、WS/TLS 导入与输出已有链路 | 两种传输已有真实 Agent/Mihomo TCP/UDP 证据 | 其他传输/TLS模式逐组合核对与实现 |
| VMess（含v2ray别名） | TCP/TLS、WS/TLS URI/Clash 导入、输出及 UUID 脱敏 | 两种传输的下发、成员同步及正式 Mihomo TCP/UDP 已通过 | 其他传输/TLS组合、别名兼容、其他客户端平台 |
| VLESS | Reality来源已接URI/Clash导入、手动创建/编辑、双语页面与Mihomo输出及脱敏，普通flow与Vision已通过真实Mihomo TCP/UDP；TCP/TLS两种flow的契约、URI/Clash导入、编辑脱敏与Mihomo输出已接，专项与双语浏览器通过；两种flow正式Mihomo TCP/UDP验收通过 | 已接TCP/TLS内核、Agent配置解析/Fleet分派与证书加载；两种flow内核双成员验证通过，Worker下发及成员UUID生命周期已接，正式Mihomo端到端2/2通过（110056ms），包括撤权/重入刷新/暂停 | Reality公网目标/更多客户端、其余传输/TLS组合；额外加密的本地验证及重载边界见本页最新批次；标准 flow 的 WS/TLS 已完成，Vision 不允许 WS |
| Hysteria / Hysteria2 | v1/v2 URI/Clash、手动来源与Mihomo输出已接；v1带宽方向与默认ALPN已验证 | 两版本控制面/页面及真实Worker→Agent→Mihomo双成员TCP/UDP、用量、撤权/重入/暂停通过 | 跳端口、其他带宽与客户端组合；v1 XPlus/v2 Salamander已验证 |
| TUIC | UUID+密码URI/Clash、手动创建/编辑保留凭证、Mihomo输出与脱敏已验证 | 控制面/页面与真实Worker→Agent→Mihomo双成员TCP/UDP、用量、撤权/重入/暂停通过 | 额外版本、ALPN/UDP模式及拥塞控制组合、其他客户端 |
| AnyTLS | URI/Clash、手动契约、TLS/UoT输出与脱敏已实现 | 已接Fleet/控制面与页面，正式Worker→Agent→Mihomo TCP/UDP、计量、撤权/重入/暂停通过 | 自定义padding的更多原生组合与公网环境；来源页面创建/编辑/原链接更新及Mihomo加载已验收 |
| SOCKS | SOCKS5 URI/Clash、认证/匿名、明文/TLS及TCP/UDP正式来源链路已验证 | 明文/TLS自建多成员、正式订阅、TCP/UDP、用量、撤权/重入/暂停本地链路已验证 | 完整UDP容量已做库拷贝验证，分片丢弃/端点约束已验证；公网大报文及其他客户端待验 |
| Naive | 手动与naive+https/Base64 URI来源、sing-box JSON输出，可选HTTP/3及UDP-over-TCP | 正式Worker→Agent→官方sing-box HTTP/2及HTTP/3双成员TCP/UDP、TLS信任、独立计量、撤权/重入/暂停；中英来源/自建页面；HTTP1/H2/H3运行层与空受众恢复已有race验证 | 外部公网、其他平台 |
| HTTP | 认证URI/Clash导入、手动创建编辑、Mihomo输出、凭证脱敏及双语页面已验证 | 明文/TLS独立成员身份、Fleet生命周期、正式Worker到Agent到Mihomo的TCP转发/用量/撤权已验证 | 累计回归收口、普通公网证书环境验证及其余客户端平台 |
| Mieru | 手动/Clash来源、端口范围、复用/握手参数、编辑及订阅输出/脱敏通过；范围配置已由Mihomo加载 | 单端口TCP/UDP载体正式Worker→Agent→Mihomo双成员TCP/UDP、用量、撤权与暂停通过，双语页面通过 | 更多客户端/公网环境（本机自建多端口已补验，见下方范围记录） |

当前 `packages/contracts/src/node-configs.ts` 自建设置支持TCP/TLS与WS/TLS的Trojan、VMess、标准VLESS，TCP/TLS的VLESS Vision，以及三种普通AEAD与两种SS2022 AES Shadowsocks、可选TLS的HTTP和SOCKS5；Runtime/Fleet共用生命周期并按协议启动内核。不能将已引用Xray库等同于支持其全部协议。参考Node在sing-box分派处列出上述11类，Xray分派只覆盖其中部分；一个内核可用不等于所有协议/传输可用。

后续按完整纵向流程交付，每组合都必须覆盖：共享契约/秘密字段与版本迁移 → 手动及URL来源 → 订阅处理和目标客户端输出 → Agent配置与成员身份 → 逐人在线/用量和撤权 → 实际连接、重启与拒绝路径。复用现有身份、用量、健康、DNS/证书及版本确认，不为每种协议复制控制面；内核适配使用成熟内核而非手写协议。未通过组合不得出现在可用选项或capabilities中，不能只放宽schema宣称实现。

SS自建可复用既有三种AEAD来源/导出作为第一条完整新增运行链路；VMess/VLESS与其他协议仍保留在原范围，不因排序而删除。公开目标客户端目前仅Mihomo；某协议不能在该目标输出时须明确阻止并保留兼容缺口，不静默丢节点或把未支持协议改成其他类型。最终协议×传输×TLS×客户端矩阵仍未完成，A5不得关闭，整体进度不按上述行数提高。

### 自建 SS 接入检查清单（实施前定位，当前结果见下）

现有依赖锁定Xray `v1.260327.0`。本机已安装模块的 `infra/conf/shadowsocks.go` 接受多个clients，每项包含独立password/method/email/level；`proxy/shadowsocks/server.go` 将认证用户带入TCP/UDP请求上下文。这支持复用成员ID作为统计标识的适配方向，但源码检查不是逐人用量/在线验证，必须以真实两成员链路证明。

以下是实施前定位的硬编码边界，用于回查覆盖：

- `packages/contracts/src/node-configs.ts` 的创建、更新、公开摘要和机器私有配置均直接绑定Trojan设置；需要共享协议判别联合，不能在其中任意允许未知字段。
- `apps/agent/internal/nodeconfig/config.go` 明确拒绝非Trojan，当前同时强制SNI与证书别名；SS须有独立cipher字段规则，拒绝无关TLS/已签发证书绑定，不能通过填假证书兼容。
- `apps/agent/internal/core/runtime.go`、`fleet.go` 的生命周期和流量epoch可复用，启动分派需协议适配；独立成员凭证继续由现有共享授权生成。不得将来源上游密码误用为所有成员共用密码。
- `apps/worker/src/repositories/node-configs.ts` 新节点INSERT写死trojan；持久protocol必须与已验证settings一致，并核对旧节点/协议切换、监听端口占用、历史用量和未决证书任务。
- `packages/subscriptions/src/managed.ts` 导出写死Trojan。SS导出须继续当前授权/ACK/新鲜心跳门槛，并使用当前成员自己的凭证；不得仅在页面改标签。
- 页面创建/编辑表单、连接说明和健康区需按协议呈现。SS不要求TLS证书，DNS地址核验仍与server字段相关；TLS缺失不能显示为SS健康故障。

这批验收必须含三种已有AEAD、两成员不同凭证、TCP/UDP传输、逐人用量、错误凭证、暂停/撤权/恢复、配置刷新/重启、同订阅导出及真实Mihomo连接；已有Trojan证书/ACK链路必须保持。先完成这条纵向运行链，再推进矩阵中的其他原目标；没有将SS2022或其他协议排除出原范围。

### SS内核适配进展（2026-11-06）

`apps/agent/internal/core/shadowsocks.go` 已新增三种普通AEAD的Xray适配，独立成员email/password、TCP/UDP监听配置；复用核心实例启动/关闭及成员校验。现有Trojan使用同一成员校验和实例构造，没有新增协议实现库或手写加密。

`shadowsocks_test.go` 对三种cipher实际启动Xray服务端和客户端，双成员分别TCP回显、错误密码拒绝、独立uplink/downlink计数通过；同包Trojan测试通过（/tmp/palsproxy-a5-ss-core-verified.log，Go core包0.910s）。以上为首轮内核证据。后续已完成三种AEAD真实TCP/UDP及独立计数、Runtime/Fleet分派和网络撤权、Worker契约/存储迁移、成员导出、双语页面及截图对照。正式Worker→Go Agent→Mihomo的AES-256-GCM TCP双成员、撤权、重入刷新及暂停测试1/1通过（/tmp/palsproxy-ss-native-agent-fixed.log，98950ms）；已修复非TLS节点上报被强制要求证书的问题。尚不能把单一cipher客户端链路证据扩大为所有组合。A5不关闭、整体60%暂估不提高。

托管SS原生验收入口：`PALSPROXY_MIHOMO_BIN=/absolute/path/mihomo node --test apps/worker/test/integration/managed-protocol-agent.ts`。测试不使用手填客户端密码，直接加载正式订阅下载；证书目录为空且无证书别名。

2026-11-06 托管SS三cipher矩阵3/3通过：`/tmp/palsproxy-ss-native-matrix.log`，113960ms。每组合均使用正式Worker配置下发、Go托管进程与Mihomo订阅，验证两成员TCP/UDP、撤权后拒绝、重入刷新及暂停后拒绝。来源库将私有协议标识shadowsocks映射为公共ss，来源详情/列表共享契约专项1/1通过（/tmp/palsproxy-ss-source-projection.log）。限定范围只读复核未确认其他实质缺陷；这不替代A5其余协议和全站验收。

VMess当前实现TCP/TLS和WS/TLS组合：alterId=0，来源security为auto/aes-128-gcm/chacha20-poly1305；不支持的传输和TLS关闭显式拒绝。私有配置仍使用password字段承载规范UUID，公共Mihomo输出映射为uuid且不输出password；预览替换为固定无效凭证，不暴露成员UUID。正式客户端联调使用统一managed-protocol-agent.ts，VMess定向1/1已通过（105819ms，/tmp/palsproxy-vmess-native-agent.log）：双成员TCP/UDP、不受信TLS拒绝与显式信任、撤权拒绝、重入刷新及暂停均验证。限定范围独立只读复核未确认凭证泄漏或协议降级问题。

## VLESS 接入边界（保留实施依据与未完成范围）

本地 Xboard 的 VLESS 配置还包含 flow、encryption/decryption、传输及 Reality，不能将 TCP/TLS 首个组合当成 VLESS 全集完成。现有 Xray 配置接入点是 infra/conf/vless.go：入站客户使用独立 id（UUID），flow 仅接受空值或内核定义的 Vision；客户端 encryption 不得混入入站客户对象。后续仍复用 VMess 的 UUID 生命周期与托管协议验收，不复制分享、计数或撤权控制面。

- TCP/TLS：复用当前证书验证与加载；明确 flow 和客户端 encryption 映射，不能将 VLESS 当成 VMess 输出。
- Reality：须区分客户端公开参数与服务端私钥；订阅、来源摘要、成员接口和预览不得包含私钥。现有 Xray Reality 校验报错可能含原输入，适配器继续仅返回固定脱敏错误。证书页面不能把 Reality 的密钥状态伪装为传统证书签发状态。
- Xboard 的额外 encryption/decryption 与其他传输保留为独立待实现组合。禁止用字段接收成功代替实际支持，默认值不可静默切换协议或绕过 TLS 校验。
- 每个开放组合沿用完整验收：来源导入/编辑/脱敏、订阅输出、正式 Agent 下发、双成员 TCP/UDP、撤权/恢复、用量归属与客户端信任失败路径；对内核/目标不支持的组合明确返回错误。

上述是实施约束；TCP/TLS 两种 flow 与标准 flow 的 WS/TLS 已有证据，Reality 和额外加密/传输仍未完成。本批累计回归已结束，结果见status.md。

2026-11-06 VMess及VLESS标准/Vision逐成员用量原生联调3/3通过（/tmp/palsproxy-uuid-native-usage-retry.log，114760ms）：正式订阅→Mihomo→Go Agent→Worker上报→面板usage API，两名使用者分别达到各自传输量门槛，其余授权成员为零；同时覆盖TCP/UDP、撤权、重入刷新与暂停。首次误将所有授权成员行数限定为2，修正夹具断言后通过，不涉及业务代码变更。回环联调不证明公网在线IP计数，原OnlineCoverage口径保持。

### HTTP / SOCKS 接入前边界核对（2026-11-06，只读）

原参考 Server.php 对 HTTP、SOCKS 均含 TLS 开关，不能只交付 TLS 子集后删除明文组合。当前锁定 Xray v1.260327.0 的 infra/conf/http.go、socks.go 均接用户名/密码账户表；HTTP server.go 认证后把用户名写入 inbound.User.Email，SOCKS protocol.go 的 TCP 握手也将用户名写入 MemoryUser.Email。这提供复用成员统计标识的入口，但不是运行证据。

特别注意 SOCKS UDP：server.go 的认证 TCP 路径仅向 udpFilter 添加远端地址并保持关联连接；独立 handleUDPPayload 解码数据报后交给 dispatcher，所读代码没有把 TCP 用户身份直接恢复为该 UDP 数据报的成员身份。故不能据此承诺逐成员 UDP 统计或同 NAT 多用户隔离。接入前必须用两成员（含同源 IP）、TCP/UDP、撤权及旧关联关闭验证；若锁定内核无法满足，应选有明确身份能力的成熟实现并记录适配边界，不能靠猜测 IP 归属或把 UDP 用量记为零来宣称完成。

HTTP 与 SOCKS 的来源用户名/密码、TLS 开关、客户端输出、托管成员配置及健康口径必须成批实现。HTTP 的能力不得冒称为 UDP 转发。现阶段二者仍未实现、未开放；本段仅记录本地依赖源码核对结果，不计入完成率。

### HTTP内核接入依据（2026-11-06）

固定Xray版本的HTTP accounts接受user/pass，认证用户名被写入Inbound.User.Email。新增core/http_accounts_test.go以两个独立不透明用户名运行真实回环CONNECT，分别发送4096/8192字节，验证各自uplink/downlink计数、交叉密码拒绝、未知账号拒绝及未生成未知账号统计。专项通过，日志/tmp/palsproxy-http-account-probe.log，0.824s。

后续控制面必须保存独立username/password并将用户名统计映射回成员ID。HTTP空accounts会关闭认证，零成员必须停用监听，不能直接应用空列表。该协议仍需可选TLS、节点契约/迁移、来源导入输出、成员凭证轮换、Agent生命周期、页面和正式客户端完整验证。当前保持未开放。

2026-11-06 A5 HTTP内核适配已落地。core/http.go提供独立成员ID/username/password、非空认证账户、重复身份/密码/用户名校验，TCP及可选TLS分支复用现有证书校验与公共启动配置。拒绝空账号匿名监听、WS字段及明文模式夹带TLS材料。原HTTP回环测试现走StartHTTP真实入口，双账号连接/独立计数/错误凭证和空账号拒绝通过（/tmp/palsproxy-http-adapter.log，0.582s）。共享内核包集中通过（/tmp/palsproxy-http-core-batch.log，17.118s）。HTTP自身TLS组合、Runtime统计映射/Fleet、契约迁移、来源输出及页面仍待接通，能力保持未开放。整体60%暂估。

2026-11-06 A5 HTTP运行层已接通ApplyHTTP与独立用户名到成员ID的计数映射。共享Runtime在成功配置周期中替换映射，其他协议使用原成员索引。真实回环验证Alice/Bob分别归属用量、移除Alice后旧凭证拒绝/Bob保持可连接、计数epoch更新/旧成员退出统计、空账号替换失败后旧监听关闭且Usage不可读。core包集中通过（/tmp/palsproxy-http-runtime-batch.log，17.138s）。Fleet/nodeconfig/控制面契约迁移及UI尚待接入，HTTP自身TLS与重入重启矩阵仍需验证。整体60%暂估。

2026-11-06 A5 HTTP明文/TLS Fleet生命周期已获得真实回环验证。http_fleet_test.go覆盖双成员HTTP转发/各自流量归属、TLS不可信根及错误服务名拒绝、移除成员407/保留成员200、零成员停止监听、重新加入保留成员恢复、Fleet重启后撤权仍有效。两组合专项通过（/tmp/palsproxy-http-fleet-lifecycle-fixed.log，0.637s）。首次测试证书临时目录权限不符，改为0700后通过。现有CONNECT专项另覆盖隧道传输，完整Worker→Agent→Mihomo HTTP纵向链路仍需控制面契约/迁移、来源输出及UI接入。整体60%暂估。

2026-11-06 A5 HTTP来源基础链路已接入共享契约、URI/http(s)及Clash导入、Mihomo输出和双凭证脱敏。要求显式认证账号，HTTP为TCP且udp=false，TLS关闭拒绝SNI，拒绝跳过证书验证参数。编辑契约支持保留密码，安全节点摘要和脚本候选协议包含http。类型检查通过（/tmp/palsproxy-http-source-check-fixed.log），HTTP往返/脱敏/非法字段及原有导入输出8/8通过（/tmp/palsproxy-http-source-tests.log）。网页HTTP账号/TLS专属字段、正式API持久化及原生客户端组合仍待验，控制面自建协议迁移亦待接入。整体60%暂估。

2026-11-06 A5 HTTP控制面契约、0109协议约束迁移、独立随机用户名生成、私有成员校验及托管订阅投影已接入。明文/TLS字段分开校验，明文证书任务拒绝，公共详情仅返回设置。正式服务专项验证创建两个独立加密账号、修改保留Alice完整身份/移除Bob、Agent读取一致及外键检查通过（/tmp/palsproxy-managed-http-api.log，4152ms），类型检查通过（/tmp/palsproxy-managed-http-final-check.log）。带历史数据升级、TLS证书监控口径、自建创建UI及正式Worker→Agent→Mihomo链路仍待完成。整体60%暂估。

2026-11-06 A5 HTTP完整Worker→Go Agent→Mihomo联调取得证据。明文组通过（/tmp/palsproxy-http-native.log，105077ms），TLS组最终通过（/tmp/palsproxy-http-tls-pinned-test.log，100369ms），覆盖正式订阅TCP转发、双成员面板用量、撤权/重新加入刷新凭证及暂停。HTTP不支持UDP，测试按协议能力跳过UDP。TLS首次因Mihomo HTTP适配私有根不受信任失败，启动CA及SSL_CERT_FILE均未解决；最终仅测试夹具对合成证书设置客户端支持的SHA256指纹固定，保留未信任证书拒绝验证。未启用skip-cert-verify，生产订阅输出不含测试指纹。尝试的ALPN修改已撤回。完整历史升级专项通过（/tmp/palsproxy-http-upgrade.log，5229ms），保留四种已有协议节点、配置历史和来源绑定，外键检查通过。最终类型检查通过（/tmp/palsproxy-http-native-final-check.log）。健康分层及累计回归仍待收口，整体60%暂估。

2026-11-06 HTTP累计回归已收口。原运行560/620通过、60失败，530426ms（/tmp/palsproxy-http-batch-full.log），其中57项明确EADDRNOTAVAIL，3项为结果/状态码断言。按原失败名串行补跑60/60通过，358558ms（/tmp/palsproxy-http-batch-recovery.log），未改业务代码。证据为原运行加专项补跑，不能记作单次620/620。类型检查/构建通过（/tmp/palsproxy-http-batch-{check,build}.log），Agent全包通过（/tmp/palsproxy-http-batch-go.log）。只读复核限定检查HTTP凭证、成员统计、TLS版本过滤和空成员Fleet索引，未确认新缺陷。会话32957、23807、57667均已终态，解除代码冻结。HTTP兼容矩阵已更新到当前已验证链路；原A5其他协议、外部环境验证及A8逐页收口继续，整体60%暂估。

2026-11-06 A5 SS2022 AES内核适配已开始。复用Xray及共享成员验证，新增严格base64/密钥字节长度校验、独立服务器/成员密钥及非空受众。两种AES真实双成员TCP、错误密钥拒绝与独立计数已加入原SS测试，连同Trojan/HTTP共享校验定向通过（/tmp/palsproxy-ss2022-core-fixed.log，6.930s）。首次运行卡在错误密钥读取，已通过堆栈确认Xray内存连接截止时间不足，测试增加context超时关闭后通过。原全包运行被诊断信号终止，不能计为全包通过。UDP、Runtime/Fleet/控制面、来源导入输出和UI继续；锁定Xray多成员SS2022只支持AES，ChaCha组合保留原范围待解决。整体60%暂估。

2026-11-06 A5 SS2022运行层及UDP验证推进。新增ApplyShadowsocks2022复用Runtime替换和计数epoch。原SS TCP/UDP矩阵加入2022-blake3-aes-128-gcm/256-gcm，双成员真实转发、错误密钥拒绝和独立计数通过（/tmp/palsproxy-ss2022-transports.log，21.839s）。运行层替换专项覆盖成员集合/epoch更新、旧版本拒绝、空成员失败后释放监听及拒绝旧Usage，通过（/tmp/palsproxy-ss2022-runtime.log，0.586s）。这批未运行完整回归。下一步私有配置与Fleet接入，服务器密钥必须存于加密私有配置而非公开settings；控制面、来源/输出、页面、正式Mihomo和ChaCha组合继续，整体60%暂估。

2026-11-06 A5 SS2022私有配置/Fleet已接通。server_key置于Node私有字段，公开Settings仅含cipher；节点解析和内核复用ss2022keys标准base64/长度校验，普通协议拒绝夹带服务器密钥，成员密钥不得等于服务器密钥。Fleet按cipher分派，零成员SS2022移出监听清单。core/nodeconfig/managed集中通过（/tmp/palsproxy-ss2022-config-batch.log，30.335s/0.611s/3.433s）；Fleet实际配置、成员用量身份、无证书投影、零成员停用/恢复和无效密钥阻断专项通过（/tmp/palsproxy-ss2022-fleet.log，0.637s）。控制面密钥生成/加密保留、来源导入输出、UI和正式客户端纵向验证继续，ChaCha组合仍待解决，整体60%暂估。

2026-11-06 A5 SS2022共享密钥契约和控制面已接通。新增共享cipher/标准base64长度校验，私有配置server_key、成员密钥约束及托管订阅server:member组合投影，预览使用合成密钥。成员生成改为按完整settings选择算法，创建生成独立随机服务器/成员密钥，原cipher编辑保留，cipher变化轮换所有成员及服务器密钥。正式服务专项通过（/tmp/palsproxy-ss2022-control-api.log，4323ms），现有节点配置5/5及类型检查通过（/tmp/palsproxy-ss2022-issuance-tests.log、check.log）。来源往返/编辑完整校验、页面算法选项和正式Agent/Mihomo联调继续，整体60%暂估。

2026-11-06 SS2022 AES正式纵向链路通过。两种AES从Worker创建、私有配置到Go Agent、正式订阅到Mihomo，TCP/UDP双成员转发、面板各自用量、撤权/重入刷新及暂停2/2通过（/tmp/palsproxy-ss2022-native.log，108578ms）。URI/Clash单密钥及密钥链往返、非法格式/编辑校验、预览脱敏与旧导入输出8/8通过（/tmp/palsproxy-ss2022-source-tests.log）。来源与自建表单复用共享cipher选项及双语密钥/轮换说明，AES128中英创建→连接页刷新1/1通过（/tmp/palsproxy-ss2022-browser.log，12455ms），英文手机连接截图已查看，保持节点内DNS与Neutral布局。类型检查/构建通过。ChaCha2022、插件/混淆、其他协议及累计验收仍继续，整体60%暂估。

2026-11-06 SS2022算法切换边界收口。编辑任何SS cipher变更时显示所有成员凭证更新及刷新原订阅的明确提示，包括2022切回普通AEAD。正式控制面验证128→256→普通AEAD→128切换，保留/清除/重新生成server_key及成员密钥正确，通过（/tmp/palsproxy-ss2022-boundary-api.log，4393ms）。双语浏览器确认提示可见、保存前配置不变，1/1通过（/tmp/palsproxy-ss2022-boundary-browser.log，11807ms），英文手机截图已查看。类型检查/构建通过；只读AES范围review未发现确认问题，覆盖共享校验、密钥保留、受众同步、逐成员投影及Fleet空成员索引。原剩余协议与全站验收继续，整体60%暂估。

2026-11-06 SS2022 ChaCha外部来源已接通。来源cipher与自建cipher分别声明，来源支持32字节标准Base64单密钥ChaCha并拒绝身份密钥链，自建仍限定已验证AES多成员。URI/Clash往返、编辑校验和脱敏2/2通过（/tmp/palsproxy-chacha-source-tests.log），类型检查通过。六种SS算法的真实Worker来源→正式订阅→Mihomo TCP/UDP、错误密钥拒绝和恢复矩阵1/1通过（/tmp/palsproxy-ss-source-native-matrix.log，31330ms）。本地参考Xboard列出ChaCha，现有sing-shadowsocks协议库拒绝ChaCha扩展身份头，因此自建多成员组合仍保留待解决项。整体60%暂估。

2026-11-06 SS2022与夹具优化累计验收完成。单次完整回归624/624通过，365252ms（/tmp/palsproxy-ss2022-batch-full.log），本轮零失败/未见EADDRNOTAVAIL。对比上一轮原运行530426ms，本次总耗时约减少31%，且无需失败补跑；这是两轮实测观察，未断言连接问题根因已永久消除。类型检查/构建通过（/tmp/palsproxy-ss2022-batch-{check,build}.log），Agent全包通过（/tmp/palsproxy-ss2022-batch-go.log）。HTTP/SS2022 API自动化流程已同步并随构建打包。会话91038、57840均终态，解除代码冻结。剩余协议/传输、外部环境及A8全站收口保持原范围，整体60%暂估。

2026-11-06 A5 SOCKS认证来源链路开始接入。共享契约支持socks、用户名密码UTF8各255字节限制、TLS和UDP，URI支持socks/socks5、Clash支持socks5输出；预览显式脱敏服务器/用户名/密码，拒绝未知SNI和跳过验证参数。按固定Mihomo v1.19.33官方adapter/outbound/socks5.go核对TLS使用Server名称。导入输出/边界与原有测试8/8通过（/tmp/palsproxy-socks-source-tests.log），最终类型检查通过（/tmp/palsproxy-socks-source-final-check.log）。页面选择/编辑、原生TCP/UDP及能力发现待完成，无认证来源和自建多成员/UDP归属亦保留待办。整体60%暂估。

2026-11-06 SOCKS认证来源页面和原生传输已接通。复用用户名/TLS控件，支持UDP，协议筛选/能力声明同步；截图发现列表错标Trojan后改为共用协议名称映射。最终中英创建→筛选→留空保留密码→正式下载→Mihomo加载1/1通过（/tmp/palsproxy-socks-final-browser.log，8072ms），英文手机修复截图已查看，检查/构建通过。七种来源原生矩阵包括SOCKS明文TCP/UDP、错误凭证拒绝及恢复通过（/tmp/palsproxy-socks-native-matrix.log，36140ms）。SOCKS TLS实际连接、无认证来源及自建多成员UDP归属仍待完成，整体60%暂估。

2026-11-06 HTTP/SOCKS无认证来源与共用认证开关已接通。用户名/密码均空表示匿名，单边缺失拒绝，导入默认匿名，输出省略认证字段。明确关闭认证发送空值清除凭证；编辑省略密码保留原值，移除内部default以避免隐式清空。契约/往返/编辑3/3、类型检查及构建通过（/tmp/palsproxy-proxy-auth-final-{tests,check}.log）。HTTP与SOCKS中英页面分别1/1通过，覆盖认证创建/留空保留→关闭认证→原订阅输出无凭证（/tmp/palsproxy-anonymous-http-browser.log，8305ms；/tmp/palsproxy-anonymous-socks-browser.log，8464ms）。匿名原生连接、SOCKS TLS连接和自建多成员继续，整体60%暂估。

2026-11-06 HTTP/SOCKS外部来源八组合真实连接矩阵通过。正式Worker来源创建与订阅下载→Mihomo客户端→真实Mihomo上游，覆盖两协议×明文/TLS×认证/匿名，全部TCP及SOCKS UDP通过，TLS未信任证书拒绝后采用合成证书SHA256固定验证（/tmp/palsproxy-proxy-source-matrix-fixed.log，16297ms）。首次TLS测试服务端证书加载未成功，改为向隔离服务端传入测试PEM后通过，生产代码未降低证书验证。类型检查通过（/tmp/palsproxy-proxy-source-matrix-check.log）。自建SOCKS多成员尤其UDP归属仍待实现，其他协议/A8继续，整体60%暂估。

2026-11-06 自建SOCKS内核归属实验已完成。固定Xray双账号同地址UDP均真实回显成功，但随后成员计数断言缺alice uplink（/tmp/palsproxy-socks-udp-attribution.log，0.806s）。诊断用例保留为显式build tag xray_socks_attribution_probe，普通测试不运行这项已知依赖限制实验。当前Xray UDP路径无法作为成员流量验收依据。已核对现有间接依赖sing v0.5.1 protocol/socks/handshake.go，认证用户放入上下文，UDPAssociate按TCP关联分配独立UDP端口并把上下文交给NewPacketConnection，下一步用真实双账号实验验证此替代适配路径。该版本库错误文本可能含用户名密码，适配层必须丢弃原错误文本；依赖LICENSE为GPL-3.0-or-later，原发布许可证检查继续跟踪。整体60%暂估，自建SOCKS保持未验收。

### AnyTLS 固定适配依据

运行适配使用 sing-anytls v0.0.11 的认证用户上下文和多路流回调，复用现有账号运行层，禁止输出第三方错误原文。该版本要求 sing v0.6.1，共享升级已完成 Agent 全包验证。Mihomo v1.19.33 的 AnyTLS 使用 UoT v2，后续正式客户端验收按此覆盖 TCP 与 UDP。服务端 padding 与客户端连接字段分别管理。[固定服务端接口](https://raw.githubusercontent.com/anytls/sing-anytls/v0.0.11/service.go) · [固定客户端实现](https://raw.githubusercontent.com/MetaCubeX/mihomo/v1.19.33/adapter/outbound/anytls.go)

## QUIC 批次验证（2026-11-06）

Hysteria2/TUIC 使用 sing-quic v0.6.5。真实客户端矩阵2/2通过（/tmp/palsproxy-quic-native-lifecycle.log，107075ms），包括不可信证书拒绝、TCP/UDP、独立成员用量、撤销、重新加入与暂停。客户端测试对本地证书增加精确指纹信任，未关闭证书校验；字段依据 [Mihomo Hysteria2 实现](https://raw.githubusercontent.com/MetaCubeX/mihomo/v1.19.33/adapter/outbound/hysteria2.go) 与 [TUIC 实现](https://raw.githubusercontent.com/MetaCubeX/mihomo/v1.19.33/adapter/outbound/tuic.go)。

协议库关闭监听时会保留已接收的QUIC会话，本项目通过库公开的ServerConfig/Listener扩展管理这些会话，配置替换时明确断开，避免旧客户端停留于失效会话。TUIC UDP池对象回调竞态由同系列v0.6.5上游修复。已建立客户端跨修订继续连接与撤权race专项通过（/tmp/palsproxy-quic-retained-session.log）。

中英节点创建/连接页面两组通过，TUIC手动来源创建、筛选、编辑留空保留UUID/密码、显式换密码后原订阅更新通过。已查看桌面tuic-connection-zh-CN、手机hysteria2-connection-en与tuic-source-edit-en，比较dns-connection-demo-desktop；使用同一品牌、侧栏与分区卡片，证书/DNS继续归属节点。

批次收口完成一次完整回归633/633（367510ms），检查/构建和最终Agent全包通过；旧数据库0112升级保持现有节点、配置历史及来源绑定。Hysteria2手动来源中英浏览器也已通过（/tmp/palsproxy-quic-hy2-source-browser.log），最终TUIC控件宽度截图复核通过（/tmp/palsproxy-quic-tuic-layout-browser.log）。完整协议组合与公网验收仍按原表推进。

## Hysteria v1 验证（2026-11-06）

v1采用独立协议标识hysteria，客户端auth-str与上下行带宽使用 [Mihomo官方实现](https://raw.githubusercontent.com/MetaCubeX/mihomo/v1.19.33/adapter/outbound/hysteria.go) 的字段与125000换算。网页以客户端视角显示Mbps，默认各100Mbps且可修改。运行、控制面、113迁移和来源/订阅链路已接通，实际客户端1/1、双语节点/来源各1/1及集中63/63验证通过。原生客户端默认等待服务端响应，已在共享转发层目标连接建立后显式回报握手成功；失败仅回报脱敏原因。

日志为 /tmp/palsproxy-hysteria-native-final.log、/tmp/palsproxy-hysteria-focused.log、/tmp/palsproxy-hysteria-agent.log、/tmp/palsproxy-hysteria-alpn.log。Hysteria与TUIC未选择ALPN时输出协议默认值，避免空列表导致握手失败。全站回归沿用上一批633/633，后续累计批次再集中运行。

### HTTP 动态探测与共用计量（2026-11-07）

HTTP 入站改为复用锁定 sing HTTP 处理器，与 SOCKS 共用监听/TLS/账号校验、连接关闭和计量模块。HTTP 和 SOCKS 的动态探测均走 Runtime.InstallProbe，无需更换普通成员配置或计量 epoch。HTTP 普通请求保留 Basic 认证、CONNECT、可选TLS、请求体、keep-alive和Upgrade；临时探测身份只允许向固定公共IP:443发起一次CONNECT，其他方法/域名/端口在转发前拒绝，按原8秒/64KiB约束独立计量。在线IP始终来自真实连接，不接受HTTP转发头改写。

原Xray HTTP实现按用户名计数，动态临时身份无法直接复用已有SOCKS目标/连接/流量限制。选择已依赖的sing处理完整HTTP协议，项目仅组合标准请求解析与探测准入，共用认证和流量模块。升级测试确认库的Upgrade路径透传Proxy-Authorization，保留原版本/许可证并增加删除认证头的最小本地补丁，说明及校验值见Agent third_party/LOCAL-PATCHES.md。

集成测试已覆盖HTTP/SOCKS从真实Worker到Go同步器、运行内核、执行器、公共HTTPS目标和回执清理；普通成员保持原连接/epoch，探测计量独立。该证据仍使用本机执行器入口映射，生产公网入口、多地址和其他协议探测继续保留。

### Hysteria2 Salamander（2026-11-07）

Hysteria2 已增加 Salamander 混淆的完整来源与自建路径。手动节点及导入支持 `obfs_enabled`、私密 `obfs_password`；URI 接受成对的 `obfs=salamander` 与 `obfs-password`，Clash/Mihomo 接受同名字段，缺失配对或未知算法明确拒绝。普通节点详情省略密码，编辑留空保留原值，关闭后移除；脱敏预览替换混淆密码。

自建设置只暴露 `obfs_enabled`。Worker 自动生成64位十六进制随机密钥，存入加密配置的独立 `obfs_password` 字段；普通编辑及受众同步保留，关闭后再次启用换新。订阅按当前授权成员投影密钥，公共节点设置和列表保持安全字段。Agent 沿用现有 sing-quic Salamander 实现，在启动监听前验证开关与密钥绑定，拒绝跨协议/缺密钥/双重配置。旧 Agent 接收到的未启用配置省略新增字段；原低层 `salamander_password` 配置继续兼容。

真实 Mihomo 与 managed Agent 的混淆组合已验证两成员TCP/UDP、证书信任失败、撤权和暂停，日志 /tmp/palsproxy-obfs-native.log。自建与手动来源的中英文页面、留空保密、保存和订阅加载分别通过。Hysteria v1混淆、跳端口及其余原协议矩阵继续保留。

### Hysteria v1 XPlus（2026-11-07）

Hysteria v1混淆已复用sing-quic的XPlusPassword能力，沿用两代协议共用的obfs_enabled/私密obfs_password、加密配置、保留/关闭/重新启用换新与成员订阅投影。URI接受obfs=xplus及obfsParam，空模式与空参数按未启用处理，未知模式或非空密码缺少模式时拒绝。字段依据官方URI定义。 [Hysteria v1 URI规范](https://v1.hysteria.network/docs/uri-scheme/)

Mihomo/Clash的Hysteria v1使用obfs保存XPlus密码；Hysteria2继续使用obfs=salamander和obfs-password。两者导入、编辑留空保留、节点详情隐藏密码及脱敏预览共用现有流程。字段映射与运行行为已通过真实Mihomo双成员TCP/UDP、用量、撤权和暂停验证。 [Mihomo Hysteria实现](https://raw.githubusercontent.com/MetaCubeX/mihomo/v1.19.33/adapter/outbound/hysteria.go)

本轮仅运行受影响模块及实际客户端/浏览器流程，完整全站基线沿用上批654项。Hysteria两代混淆已接通，跳端口仍在原矩阵内。参考面板发布客户端端口集合，Agent监听单一UDP端口；后续实现须同时明确转发配置、客户端端口集合和实际迁移验证，当前不声明跳端口可用。

### Hysteria 端口跳跃

两代协议的手动来源与自建节点均接受可选 `ports`、`hop_interval`。`ports` 使用逗号分隔端口或闭区间，例如 `10000-10010,20000`，每个端口在 1–65535 内，最多 28 段，匹配当前 Mihomo 的限制。间隔单位为秒，v1 至少 1 秒，v2 至少 5 秒。省略字段保留旧单端口配置，关闭跳跃时删除两个字段。

自建节点的 `port` 是 Agent 的 UDP 监听端口，`ports` 是客户端使用的公网 UDP 端口集合。运维人员须在防火墙或负载均衡器上将全部公网端口转发到同一个监听端口，并完成连通性验证。面板保存及订阅生成会保留端口集合，Agent 配置仅接收监听端口。客户端会通过订阅获取 `ports` 与 `hop-interval`。

导入支持 Clash/Mihomo 端口字段、两代 URI 的 `mport` 参数，以及 Hysteria2 URI authority 内的端口集合。重复声明不一致时拒绝导入。预览将真实端口集合替换为 `1-2`。本机集成测试通过测试专用 UDP 转发器检查同一 TCP 流跨公网端口持续传输，公网防火墙及负载均衡器配置仍需部署验收。

### VLESS Reality运行层（2026-11-07）

普通flow与Vision已通过本机Xray真实握手、两成员TCP、错误身份/short ID拒绝、修订撤权及独立计量，受影响core模块race通过。运行适配复用原Runtime与VLESS入口，新增可选私密Reality设置。目标为运维指定的TCP TLS端点，密钥和short ID严格校验；传统证书及WebSocket设置冲突时拒绝。配置下发、来源及订阅、页面和Mihomo纵向链路继续待办。

锁定Reality实现通过后台目标探测填充握手信息，首次连接可能等待5秒检查周期；本机测试覆盖冷启动并使用8秒连接期限。运行状态与真实连接健康仍须分别展示。官方配置依据见 [XTLS Reality](https://github.com/XTLS/REALITY)。

Reality Agent配置与Fleet已接通，配置入口和运行层共用 `internal/realityconfig`。私钥位于Node根私密字段 `reality_private_key`，`settings.security` 为 `reality`，目标与short ID为 `reality_target`、`reality_short_id`。证书别名及签发绑定冲突时拒绝，普通TLS旧输入保留缺省。真实Snapshot/Fleet路径双flow、双成员与撤权/计量race通过。Worker生成密钥及API、订阅与页面仍待接入，当前能力声明继续保留未完成状态。

### Reality来源（2026-11-07）

手动来源与URI/Clash导入支持TCP Reality。API字段为 `security: "reality"`、必需 `reality_public_key`、可选 `reality_short_id` 和 `client_fingerprint`，SNI使用上游提供值。输出默认chrome指纹。短ID可为空或最多8字节小写hex，公钥须为32字节规范Base64URL。私钥、WS和混杂TLS参数被拒绝。编辑保留UUID的既有流程复用，切回TLS时删除Reality字段；预览替换公钥与short ID。订阅57项、来源API8项、中英Reality/TLS页面及Mihomo配置加载通过，详见当前状态中的日志。托管Worker密钥及正式Mihomo网络链路继续推进。

### 自建Reality配置与密钥生命周期（2026-11-07）

正式节点API接受 `protocol: "vless"`、`security: "reality"`、`reality_target`、`server_name`、可选 `reality_short_id`，其余地址/端口/flow沿用VLESS。Reality配置省略 `certificate_ref` 与WS字段，证书清单依据TLS需求过滤。Worker自动生成X25519密钥对并保存于加密私密配置，创建及详情响应只返回公开设置。生成使用 [Workers Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/)。普通编辑及分享受众调和保留密钥；保存为TLS时移除，之后重新启用Reality生成新密钥。成员UUID沿用原独立身份。

成员订阅投影只包含公钥与本成员UUID，Agent下发携带私钥，并验证提供的公钥与私钥匹配。旧TLS输入保留原缺省形状。真实Workers API生成、加密保留、TLS切换及轮换专项通过；Agent配置/core/managed race通过。创建及连接页已做中英文桌面/手机验证，域名解析仍归属于节点，Reality参数集中于连接设置。正式Worker→Agent→Mihomo普通flow和Vision双成员TCP/UDP、用量及撤权/暂停均通过，本批全站667/667通过，证据见当前状态。

### Mieru运行层（2026-11-07）

锁定官方 `github.com/enfein/mieru/v3 v3.39.0`，复用协议Mux与数据包帧实现。请求头读取由既有逐连接生命周期管理，读取完成后取得官方UserContext中的认证用户名，再映射到内部成员计数。TCP连接复用现有转发与计量，UDP复用官方PacketOverStreamTunnel及既有SOCKS包编解码。HTTP/SOCKS和Mieru共用账号验证，原输入规则保持。

TCP及UDP两种底层传输的官方客户端双成员TCP/UDP、错误密码拒绝、撤权、新计量epoch与原有连接关闭专项通过。真实UDP使用8 KiB数据包，本机只读确认 `net.inet.udp.maxdgram=9216`，32 KiB实网测试超出主机限制；未调整系统设置。独立内存连接验证65507字节UDP有效载荷在Mieru完整帧中的双向传输，保留最大帧容量验证。日志为 /tmp/palsproxy-mieru-capacity.log。

Agent私密配置/Fleet、Worker来源与自建API、页面及正式Mihomo链路仍待接通。官方接口及运行实现来源见 [Mieru v3.39.0](https://github.com/enfein/mieru/tree/v3.39.0)。依赖同步要求 btree 从1.1.2升级至1.1.3，许可证清单更新为300个版本/183份文本，原有3项缺失继续保留。

Mieru私密Agent配置已接入 `protocol: "mieru"`、`transport: "tcp" | "udp"` 与独立成员username/password，证书字段被拒绝。Fleet实际加载及零受众停机/恢复已通过官方客户端网络验证。Worker尚未提供Mieru创建入口，完整实现状态以当前矩阵为准。

### Mieru控制面与客户端（2026-11-07）

来源手动/Clash、单端口/端口范围、复用与握手参数已接通。导出按Mihomo规则仅携带port或port-range，范围首端口保存在规范化节点port中。未列入契约的字段导入时明确报错。源预算按服务器、用户名和密码聚合Mieru账号，端口、范围和传输变化维持同一预算。

自建单端口TCP/UDP正式Worker→Agent→Mihomo双成员传输、用量、撤权/重入和暂停2/2通过。节点及来源中英浏览器通过。0118已有数据迁移及外键检查通过；当前范围和更多环境的证据边界见上表。API与skill已同步。

### Naive运行层与输出依赖（2026-11-07）

固定的Naive编解码源文件和许可证保存在 `apps/agent/third_party/naive-codec`，UPSTREAM.md记录原模块校验、来源与文件SHA-256，编解码源文件保持原样，单独bridge提供构造器。运行层复用项目现有TLS、成员身份、连接关闭和计量，计数发生在解码后的应用流。HTTP1和HTTP2均完成本机双成员认证/数据、撤权、原始IP隔离与证书信任测试，最终Agent全包race通过。此处仍需官方Naive客户端互操作证据。

Naive客户端目标按参考Xboard的SingBox输出路径实现。后续应把目标选择、模板/脚本目标绑定、内置订阅构建、预览/下载响应和客户端兼容检查一起接通，沿用原有来源授权与分发预算。Naive尚未进入公开能力列表，配置/Fleet、HTTP3及UDP-over-TCP仍保留在完整矩阵中。上游来源见 [sing-box Naive](https://github.com/SagerNet/sing-box/tree/v1.14.4/protocol/naive)。

Naive Agent私密配置与Fleet证书加载已接通，TLS/HTTP1/H2通过真实本机客户端的双成员、认证、计量、撤权及空受众停机恢复。配置入口沿用证书别名和命名账号，禁止把其他协议的传输字段混入Naive。Worker能力声明与客户端输出继续待接，当前完整边界以上表为准。

## SS2022 ChaCha 自建的参考实现核对（2026-11-07）

Xboard-Node 的 sing-box builder 在 references/xboard-node/internal/kernel/singbox/config.go 为 ChaCha 也生成服务器密钥与多成员 users；Xray builder 使用相同多成员形状。固定 sing-box v1.14.4 的 inbound_multi.go 将这些设置交给 shadowaead_2022.NewMultiServiceWithPassword，但当前 sing-shadowsocks service_multi.go 只接受两种 AES 方法。参考 Xray builder 的注释也注明 ChaCha 仅单用户，当前 Xray 配置解析在 users 非空时拒绝它。该声明无法证明一个可启动的多成员实现。原计划中的独立成员凭证、用量与撤权要求继续保留，尚需可工作的适配路径。

### Mieru 自建端口范围（本地完整链路已验收）

自建配置保留 `port`/`server_port` 为监听/公布起始端口，新增可选 `listen_port_end`/`server_port_end`。省略表示单端口，两段长度必须一致且每节点最多 64 个端口，防止单次配置无界分配 socket。端口映射由服务器所有者配置；面板不会自动改变防火墙/NAT。订阅投影沿用来源 `port_range`。

追加确定端点证据：TestMieruMembersAndRevocation固定Alice连接首端口、Bob连接尾端口，两人均执行TCP与8KiB UDP、精确独立计量和撤权/恢复，race通过48.503s（/tmp/palsproxy-mieru-range-endpoints.log）。0121另有真实单端口记录升级保留及外键检查，连同区间占用专项2/2通过（/tmp/palsproxy-mieru-migration-final.log）。这些为本地实际代理证据，不替代公网NAT/防火墙验证。

0121 将已有监听占用回填为单端口区间，发布事务检查整段相交；Agent Fleet 独立检查相交。复用 Mieru 官方端口展开及监听工厂接口，先预绑定完整区间，失败全部释放，停止时同步关闭监听，不依赖库的异步监听回收。区间契约、数据库冲突/回滚和 TCP/UDP 监听/部分失败释放已定向验证。正式 Worker→Agent→Mihomo 的 TCP/UDP 两种范围载体均完成双成员流量、用量、撤权及暂停（/tmp/palsproxy-mieru-range-native.log，2/2）。中英桌面/手机创建及详情 1/1 通过（/tmp/palsproxy-mieru-range-browser-final.log）；截图复核后结束端口字段移到起始参数之后，纠正 Mieru 被误称为 Shadowsocks 的非 TLS 提示。IPv6 展开/mapped 地址按上游相同方式规范化，最终范围生命周期与地址 race 专项通过（/tmp/palsproxy-mieru-range-final-go.log）。其余协议/公网及 A8 未完成，不关闭整个 A5.7。

## 剩余传输范围定位与 gRPC 运行层（2026-11-07）

本轮按本地参考实际 builder 明确剩余范围，避免把任意 network 字符串当作无限支持清单：

| 项目 | 参考依据 | 当前待办 |
| --- | --- | --- |
| gRPC | xboard-node singbox/config.go:826、xray/config.go:496 | VMess/标准VLESS/Trojan共享传输纵向接通 |
| HTTPUpgrade、H2/HTTP | singbox/config.go:832/839、xray/config.go:507/519 | path/host、别名归一、控制面/来源输出/实际客户端 |
| XHTTP/SplitHTTP | xray/config.go:532 | Xray专属配置及mode/extra；不冒充sing-box能力 |
| VMess/标准VLESS无TLS | Server.php:229/238；singbox/config.go:556/589 | 当前托管TLS限制以外的明确组合 |
| Trojan Reality | Server.php:224；singbox/config.go:621 | 当前Reality仅VLESS，需独立完整链路 |
| VLESS额外加密 | Server.php:241–247；xray/config.go:270–276 | 加解密密钥归属、输出和Xray实现；sing-box有不支持提示 |
| ECH | xray/config.go:575–577/830 | 服务端秘密、客户端配置与真实握手 |
| multiplex/padding/brutal | singbox/config.go:955–975 | 不混同Mieru复用参数，需运行与客户端范围验证 |
| Mieru traffic_pattern | Server.php:321；singbox/config.go:472–473 | 当前端口范围之外的参数支持 |

参考差异说明：SS plugin/plugin_opts只由面板声明，singbox/config.go:532–533明确忽略，不能称为参考Agent已实现的插件入站。SS2022 ChaCha多成员仍是本项目独立成员要求与内核支持之间的真实缺口，参考Xray的注释亦说明AES才支持多成员。TUIC builder没有历史版本分派，不擅自扩成所有历史版本；面板udp_relay_mode字段未被该入站builder消费。原来源导入/输出范围仍保留。Hysteria跳端口和Mieru多端口的本地验证已完成，旧表不应重复列为未实现。当前公开输出还包含sing-box，旧“仅Mihomo”说明是历史状态。

gRPC运行层本批复用锁定Xray transport/internet/grpc，无新增内核或协议实现。TLSNode新增内部GRPCServiceName，NormalizeWithService拒绝WS字段混用与跨传输忽略服务名，默认GunService；当前内部支持1–128位字母/数字/点/下划线/连字符服务名，复杂自定义路径尚未建模。TLS启用h2 ALPN，Vision继续只允许TCP。实际本机Xray客户端覆盖VMess/标准VLESS/Trojan gRPC两成员转发和未知凭证拒绝，连同已有TCP/WS专项通过（/tmp/palsproxy-grpc-core.log）。此阶段尚未接Worker契约、私密配置/Fleet、来源导入/输出或页面，不声明gRPC面板可用，不关闭A5.7；下一批完成同一传输的纵向接通及用量/撤权/客户端证据。

随后race验证发现明确失败：/tmp/palsproxy-grpc-core-race.log 中 TestUUIDTLSMembers/vmess/grpc 报数据竞争，栈涉及锁定Xray的 transport/internet/grpc/encoding/hunkconn.go:148 调用 grpc clientStream.CloseSend。transportconfig边界测试通过，但普通转发通过不能替代并发安全。该竞争现已修复：单/多消息路径共享发送锁和一次性关闭，先取消阻塞发送再执行CloseSend。新增阻塞发送、8路并发关闭、关闭后写入拒绝测试；连同三协议真实连接及TCP/WS、配置边界，race连续5轮通过（/tmp/palsproxy-grpc-close-fixed.log）。没有关闭检测或跳过用例；仍需控制面纵向扩展和用量/撤权验证，不关闭A5.7。

Agent配置接通（2026-11-07）：私密快照Settings接收grpc_service_name，Fleet传入TLSNode。仅Trojan/VMess/标准VLESS接纳gRPC；拒绝Vision、WS字段（包括显式空值）、服务名null、跨传输携带服务名及不支持协议。新三协议快照边界与既有配置/核心专项race通过（/tmp/palsproxy-grpc-config.log）。这只证明Agent解析和适配已接通，不替代gRPC经Fleet实际用量/撤权测试；Worker契约、来源导入输出和页面仍待本批后续完成。

共享契约与输出接通（2026-11-07）：手动/托管节点共用grpc_service_name边界，非对应协议移除该字段，Vision拒绝非TCP。托管投影保留服务名，Mihomo grpc-opts和sing-box transport输出已覆盖；Clash导入支持默认GunService及显式服务名，预览对服务名脱敏。共享前端组件补双语gRPC输入，切换传输或Reality时清除不适用字段。pnpm check/build通过，gRPC/WS/VMess/VLESS/托管投影15项通过（/tmp/palsproxy-grpc-output-batch.log）；旧测试的“所有gRPC都拒绝”更新为拒绝非法服务名，URI拒绝测试暂保留。尚待URI导入、正式Worker API、Fleet用量/撤权、真实客户端配置加载与页面截图；本批不能关闭A5.7或声称页面已验收。

URI增量（2026-11-07）：Trojan/VLESS支持type=grpc、serviceName及mode=gun，缺省服务名GunService；拒绝重复键、空/非法服务名、WS字段、mode=multi与跨传输携带gRPC字段，Vision仍拒绝gRPC。13项gRPC/VMess/VLESS/WS专项通过（/tmp/palsproxy-grpc-uri.log），类型检查通过（/tmp/palsproxy-grpc-uri-check.log）。VMess Base64 URI的gRPC字段映射尚未接入；不会将Clash导入成功等同于所有订阅格式完成。

gRPC Fleet生命周期（2026-11-07）：新增TestGRPCFleetMemberLifecycle，经正式快照解析、证书存储及Fleet应用，实际Xray客户端对VMess/标准VLESS/Trojan完成双成员TLS转发；独立成员上传/下载计数非零且身份匹配。应用新修订撤销Alice后，已建立连接停止响应、Alice凭证新连接失败，Bob继续可用。空成员数组应用后样本成员清空；依照现有UUID/Trojan行为仍保留监听，不将其描述成停止监听。连续3轮race通过（/tmp/palsproxy-grpc-fleet.log）。此测试未使用Mihomo/sing-box生成配置，也未覆盖正式Worker链路与网页截图，余项保留。

gRPC Worker API增量（2026-11-07）：grpc-managed.test.ts使用正式机器/节点创建和更新路由，三协议3/3通过（/tmp/palsproxy-grpc-worker.log）。服务名保留在AgentConfigService私密响应和成员专属Mihomo/sing-box投影；Bob对Alice节点返回404且无法生成成员投影；WS混用、null服务名和TCP携带服务名返回400且不推进Agent修订；切回TCP移除服务名并保留身份凭证。类型检查通过（/tmp/palsproxy-grpc-worker-check.log）。该测试仅直接调用投影与renderer，未将其标记为订阅下载URL或原生客户端端到端验收。

gRPC原生Mihomo验收（2026-11-07）：PALSPROXY_NATIVE_CASES=trojan-grpc,vmess-grpc,vless-grpc，managed-protocol-agent.ts三项3/3通过，106.5秒，日志/tmp/palsproxy-grpc-native-only.log。正式订阅链接下载到Mihomo，证书不信任时拒绝、导入测试CA后双成员TCP/UDP成功；面板usage API按成员返回传输字节；取消分享使Bob下载失败且旧客户端失效，Alice可继续；恢复分享后旧凭证仍失败，重新下载可用；暂停后TCP/UDP拒绝。未据此声称sing-box原生链路已通过。

VMess URI按references/xboard/app/Protocols/General.php buildVmess的net=grpc/type=grpc/path服务名映射接通，兼容none/gun单消息标记，拒绝multi、混入Host和无效服务名。14项相关测试和类型检查通过（/tmp/palsproxy-grpc-uri-final.log）。详情页新增gRPC服务名并修复传输标签，不将类型检查等同于截图验收。

gRPC sing-box与浏览器（2026-11-07）：复用同一原生矩阵，PALSPROXY_NATIVE_CLIENT=sing-box选择客户端及订阅target，三协议TCP/UDP、TLS信任拒绝、面板用量、撤权/恢复凭证与暂停3/3通过，109.2秒（/tmp/palsproxy-grpc-sing-box.log）。VLESS gRPC双语手动来源/托管节点浏览器2/2通过（/tmp/palsproxy-grpc-browser.log），构建和类型检查通过。截图位于工作区grpc-ui目录，已查看中文桌面创建、英文手机详情和来源编辑；详情标签/服务名无溢出，品牌延续双P与Neutral。来源编辑截图尚未滚动到服务名，后续补该状态而不将首屏截图当完整视觉证明。

gRPC页面与自动化文档收尾（2026-11-07）：来源编辑增加服务名回读、gRPC→WS→gRPC清理旧字段与最终订阅输出断言，双语专项通过（/tmp/palsproxy-grpc-browser-switch.log）；已查看grpc-ui/vless-grpc-source-edit-en.png滚动后的手机截图，服务名、Flow、ALPN、动作布局无横向溢出。skills/palsproxy/references/workflow.md同步三传输及导入字段规则。当前单消息TLS gRPC本地链路完成；复杂服务路径、多消息模式不在已验证范围，原A5.7其他矩阵仍保留，不变更总体88.5%。

## HTTPUpgrade运行层（2026-11-07）

按参考xboard-node/internal/kernel/xray/config.go的httpupgradeSettings.path/host复用锁定Xray传输。TLSNode使用独立HTTPUpgradePath/HTTPUpgradeHost，NormalizeTLS复用已有路径/Host校验并拒绝WS/gRPC字段混用及跨传输残留；保持旧TCP/WS/gRPC参数兼容。HTTPUpgrade固定http/1.1 ALPN。TestUUIDTLSMembers新增Trojan/VMess/标准VLESS双成员实际TLS转发及未知凭证拒绝；传输边界连同旧组合race通过（/tmp/palsproxy-httpupgrade-core.log）。此阶段未接控制面快照、Fleet、Worker、导入输出或UI，不计为完整HTTPUpgrade验收；A5.7和总88.5%不变。

HTTPUpgrade Agent配置/Fleet（2026-11-07）：Settings新增httpupgrade_path/httpupgrade_host，拒绝null、跨传输残留及非Trojan/VMess/VLESS协议携带，Fleet透传到TLSNode。将gRPC生命周期测试统一为tls_stream_fleet_test.go，复用同一证书/成员/计量/撤权流程覆盖两个传输、三协议；实际成员上下行计量、旧连接中断、旧凭证重连拒绝、保留成员可用通过race（/tmp/palsproxy-httpupgrade-fleet.log），同时配置/传输边界通过。未接Worker契约、导入输出和UI，原范围与88.5%不变。

HTTPUpgrade共享契约与输出（2026-11-07）：使用httpupgrade_path/host独立字段；非对应协议omit，跨传输、Vision和混用字段拒绝。Mihomo按参考ClashMeta.php映射network=ws及ws-opts.v2ray-http-upgrade=true，sing-box使用transport.type=httpupgrade；Clash导入恢复独立字段，预览对路径/Host脱敏。测试发现VMess/VLESS后置network覆盖并已修正。复用双语传输组件，切换清除不适用字段，Reality切换同步清理，详情显示HTTPUpgrade。12项相关专项、类型检查和构建通过（/tmp/palsproxy-httpupgrade-output.log、/tmp/palsproxy-httpupgrade-ts-check.log、/tmp/palsproxy-httpupgrade-build.log）。尚待URI导入、正式API及原生客户端/页面验收，不关闭A5.7。

HTTPUpgrade URI与原生测试启动（2026-11-07）：Trojan/VLESS使用type=httpupgrade、path、host；VMess Base64使用net/type=httpupgrade及path/host。拒绝混入gRPC服务名/模式、重复参数、Vision和非法路径/Host。15项HTTPUpgrade/gRPC/WS测试与类型检查通过（/tmp/palsproxy-httpupgrade-uri.log、/tmp/palsproxy-httpupgrade-uri-check.log）。现有managed-protocol-agent矩阵加入三协议HTTPUpgrade并显式筛选，Mihomo正式端到端运行日志/tmp/palsproxy-httpupgrade-native.log；启动不算验收通过，待收结果。

HTTPUpgrade Mihomo/页面验证（2026-11-07）：三协议原生端到端3/3通过（/tmp/palsproxy-httpupgrade-native.log，109.3秒），覆盖正式API、订阅下载、双成员TCP/UDP、TLS信任拒绝、面板计量、撤权/重新分享换凭证及暂停。VLESS HTTPUpgrade双语来源/托管节点浏览器2/2通过（/tmp/palsproxy-httpupgrade-browser.log），类型检查通过；已查看httpupgrade-ui/vless-httpupgrade-source-edit-en.png和connection-zh-CN.png，路径/Host正确，手机控件与动作无横向溢出，详情与品牌延续既有布局。sing-box三协议专项正在运行/tmp/palsproxy-httpupgrade-sing-box.log，未计为通过。

HTTPUpgrade本地闭环完成与共享模块收尾（2026-11-07）：sing-box三协议正式订阅/Agent/TCP/UDP/计量/撤权与暂停3/3通过，100.3秒（/tmp/palsproxy-httpupgrade-sing-box.log）。HTTPUpgrade/gRPC正式API测试合并为tls-transport-managed.test.ts，六组合验证独立字段、非所有者404、非法更新不推进修订和切回TCP清理，6/6通过（/tmp/palsproxy-transport-api-batch.log）。客户端transport投影提取到packages/subscriptions/src/transport.ts，避免render中的深层条件表达式和后置network覆盖；24项输出专项通过（/tmp/palsproxy-transport-output-batch.log）。自动化workflow同步HTTPUpgrade字段。

下一项边界：锁定Xray-core/infra/conf/transport_internet.go的TransportProtocol.Build明确将h2/h3/http返回removed-feature错误，因此参考Agent builder存在H2配置不代表当前内核可执行。原H2要求保留，需成熟实现或受控版本适配；不能把旧H2配置悄悄转换为不同线协议的XHTTP。A5.7其余原组合和A8交付要求未完成，总进度88.5%不变。

## XHTTP运行层初验（2026-11-07）

复用锁定Xray splithttp，新增TLSNode独立XHTTPPath/Host/Mode，h2 ALPN。共享传输校验新增结构化Settings，模式只接受auto/stream-one/stream-up/packet-up，拒绝其他传输字段残留；边界测试通过（/tmp/palsproxy-xhttp-boundary.log）。三协议×三显式模式实际双成员转发/未知凭证拒绝加入TestUUIDTLSMembers，race执行失败（/tmp/palsproxy-xhttp-core.log），不可标记可用。明确竞争包括splithttp/client.go WaitReadCloser.Set/Read、upload_queue.go关闭/读以及dialer.go uploadWriter.Write向HTTP请求移交buffer后访问Len。保留失败用例，未关闭race或删去失败模式；下一步修生命周期并补回归。尚未接快照/Fleet、Worker、输出或页面，不关闭A5.7，88.5%不变。旧H2/HTTP不能用XHTTP替换。

XHTTP并发修复（2026-11-07）：WaitReadCloser通过锁保护响应体发布/关闭且晚到响应体及时关闭；uploadQueue以取消信号先唤醒满队列生产者再收写锁，原子关闭状态与独立reader锁避免Read/Close竞争；uploadWriter在移交buffer前读取长度。新增延迟Set、并发Close、满队列生产者中断及stream reader取消测试，三协议×三模式实际TLS和旧传输race连续3轮通过（/tmp/palsproxy-xhttp-fixed.log）。补丁来源/文件SHA-256见Agent third_party/LOCAL-PATCHES.md。Agent统一race检查正在运行/tmp/palsproxy-xhttp-agent-batch.log，启动不作为通过。快照/Fleet、Worker、客户端输出与页面仍未接，不关闭A5.7。

XHTTP Agent配置与Fleet（2026-11-07）：上一批Agent统一go test -race ./...已通过（/tmp/palsproxy-xhttp-agent-batch.log）。Settings新增xhttp_path/xhttp_host/xhttp_mode，切换为结构化传输验证；拒绝显式null、跨传输残留、非对应协议与Vision混用。Fleet保留独立字段并通过现有证书/成员应用流程。三协议×三模式复用TLS生命周期专项，真实双成员计量、旧活动连接终止、旧凭证拒绝、保留成员正常及空成员样本清理通过race（/tmp/palsproxy-xhttp-fleet.log），快照边界同时通过。后者是新改动后的定向验证，不将之前整批结果称作新改动的全量验收。Worker契约、导入输出、页面与原生订阅仍待完成，88.5%不变。

XHTTP契约与输出（2026-11-07）：来源/托管节点共用xhttp_path/xhttp_host/xhttp_mode，模式auto/stream-one/stream-up/packet-up；跨传输和Vision混用拒绝。Mihomo按参考ClashMeta生成xhttp-opts，Clash导入严格恢复三字段，未知extra拒绝；预览脱敏路径/Host并保留模式。锁定sing-box v1.14.4 option/v2ray_transport.go的schema/解码器没有XHTTP，使用共享RenderError明确报sing_box_unsupported_transport，禁止默默退成TCP。RenderError提取独立文件，避免传输投影与render模块循环依赖。19项相关专项、类型检查通过（/tmp/palsproxy-xhttp-output.log、/tmp/palsproxy-xhttp-contract-check.log）。这不等同Mihomo配置已实际加载；URI、正式API/原生下载和页面仍待完成，A5.7未关闭。

XHTTP URI/API及真实客户端边界（2026-11-07）：Trojan/VLESS URI使用type=xhttp、path/host/mode；VMess Base64使用net/type=xhttp、mode。重复参数、gRPC残留及非法模式拒绝。相关18项、正式API九组合和类型检查通过（/tmp/palsproxy-xhttp-uri.log、/tmp/palsproxy-xhttp-api-final.log、/tmp/palsproxy-xhttp-api-check.log），包括模式传入Agent、成员隔离与TCP切换清理。

Mihomo原生packet-up首次三项1通过2失败（/tmp/palsproxy-xhttp-native-packet.log）：VLESS实际订阅/TCP/UDP/计量/撤权/恢复凭证/暂停通过；Trojan/VMess首次连接失败。核对固定版本官方源码确认VLESS具XHTTPOpts与transport/xhttp，Trojan/VMess选项与出站没有该支持：[VLESS](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/adapter/outbound/vless.go)、[VMess](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/adapter/outbound/vmess.go)、[Trojan](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/adapter/outbound/trojan.go)。输出层现对这两个组合抛mihomo_unsupported_transport，不能把Agent/Xray支持等同于Mihomo支持；sing-box同样明确拒绝。原生矩阵对不支持组合改为验证订阅创建409，尚待执行该负向用例；VLESS其他模式/UI也待验收，原范围与88.5%不变。

XHTTP页面与stream-one（2026-11-07）：共享传输组件新增路径/Host/模式现成控件，双语说明Mihomo仅VLESS及sing-box不支持，切换传输/Reality清理XHTTP字段，详情显示三参数。双语来源/托管节点浏览器2/2通过（/tmp/palsproxy-xhttp-browser.log），类型检查和构建通过；已查看xhttp-ui手机编辑及详情英文截图，布局无横向溢出，模式选择器宽度随后统一w-full。原生矩阵3/3通过（/tmp/palsproxy-xhttp-native-stream-one.log）：Trojan/VMess验证不支持订阅创建409；VLESS stream-one验证真实TLS信任、TCP/UDP、成员用量、撤销/恢复分享与凭证轮换及暂停。VLESS stream-up在/tmp/palsproxy-xhttp-native-stream-up.log运行中，尚未计通过。全范围A5.7仍未完成，88.5%不变。

XHTTP模式及切换清理（2026-11-07）：VLESS stream-up原生闭环1/1通过，101.5秒（/tmp/palsproxy-xhttp-native-stream-up.log），包括TLS信任、TCP/UDP、计量、撤权/恢复与暂停；来源编辑XHTTP→WS→XHTTP双语专项通过（/tmp/palsproxy-xhttp-switch-browser.log），旧路径/Host/模式清除，重新选择默认auto，保存后投影正确。更新构建通过，workflow明确Agent与客户端支持范围；默认auto原生专项/tmp/palsproxy-xhttp-native-auto.log运行中，未计通过。旧H2可参考sing-box v1.14.4 transport/v2rayhttp，但Server依赖adapter/tls/options/handler接口，仍需独立接入，不能因XHTTP已通而关闭H2原项。

XHTTP auto与H2候选（2026-11-07）：VLESS默认auto原生完整闭环1/1通过，103.9秒（/tmp/palsproxy-xhttp-native-auto.log）。从Go校验的官方Xray v1.8.24恢复旧transport/internet/http六个原始源码到锁定内核，编译通过（/tmp/palsproxy-h2-compat-build.log）；独立UPSTREAM.md及原许可证记录版本、文件哈希与未启用状态。当前没有运行入口导入，也未修改JSON构建器，不能声称H2已可用；下一步检查真实客户端/TLS/计量/撤权和关闭行为。该兼容候选不替代旧H2需求或升级当前内核。

H2运行适配（2026-11-07）：本地内核恢复h2/http查找及仅host/path的JSON构建入口，TLSNode独立H2Path/H2Host、h2 ALPN与结构化边界验证。初次实际连接race失败（/tmp/palsproxy-h2-core.log），响应体发布/读取与已修XHTTP同源；提取common/buf.DelayedReadCloser供两传输共同复用，H2仅修改原dialer对应别名，避免并行维护修复。三协议双成员转发/未知凭证拒绝、旧TLS传输和XHTTP关闭专项连续3轮race通过（/tmp/palsproxy-h2-core-fixed.log）。UPSTREAM与本地补丁哈希已更新。未接H2快照/Fleet、产品API、输出或页面，不关闭原项或提升88.5%。

H2快照/Fleet与输出（2026-11-07）：独立h2_path/h2_host接入Agent快照与Fleet，拒绝null/跨传输残留和Vision混用；三协议双成员计量、旧连接终止、旧凭证拒绝、保留成员可用与原传输共享专项race通过（/tmp/palsproxy-h2-fleet.log）。共享契约、托管成员投影、Mihomo h2-opts与sing-box transport.type=http输出接通，21项相关测试及类型检查通过（/tmp/palsproxy-h2-output.log、/tmp/palsproxy-h2-contract-check.log）。Mihomo Trojan没有H2出站，输出明确拒绝；sing-box三协议原生正式订阅专项/tmp/palsproxy-h2-sing-box.log运行中，不能提前计通过。H2空Host不强制空字符串匹配；导入、正式API专项与页面仍待接，A5.7未关闭。

H2导入/API与sing-box（2026-11-07）：三协议sing-box正式订阅/Agent/TCP/UDP、TLS信任拒绝、成员计量、撤权/恢复凭证和暂停3/3通过（/tmp/palsproxy-h2-sing-box.log，112.7秒）。URI与VMess Base64支持h2/http别名映射为H2独立字段；Clash h2-opts.path/host严格导入，当前Host仅单值，数组超过1明确拒绝以防丢失（多Host仍属于未覆盖边界）。跨传输残留/模式/重复参数拒绝。24项专项通过（/tmp/palsproxy-h2-import.log）。正式API扩为四传输×三协议12/12，验证私密配置、成员隔离、拒绝客户端及TCP清理（/tmp/palsproxy-h2-api.log），类型检查通过。Mihomo VMess/VLESS正向及Trojan订阅409专项正在/tmp/palsproxy-h2-mihomo.log运行；H2页面仍未接，A5.7与88.5%不变。

H2页面与Mihomo失败定位（2026-11-07）：共享双语表单新增H2独立路径/Host，切换其他传输/Reality清理字段，详情显示HTTP/2；兼容提示说明Trojan需sing-box。来源/托管节点双语浏览器2/2、类型检查和构建通过（/tmp/palsproxy-h2-browser.log、/tmp/palsproxy-h2-ui-check.log、/tmp/palsproxy-h2-ui-build.log），已查看h2-ui手机英文编辑及详情截图，无横向溢出。

Mihomo矩阵2通过1失败（/tmp/palsproxy-h2-mihomo.log）：Trojan不支持订阅409通过，VMess完整原生闭环通过，VLESS TCP可用但首次UDP超时。增加脱敏阶段诊断后单独VLESS用例再次复现（/tmp/palsproxy-h2-vless-diagnostic.log，initial-udp）；Agent分类诊断未看到认证或超时文本，客户端累计证书诊断包含此前预期的不受信任测试，不能据此推断当前UDP失败是证书问题。该组合保持未验收，下一步定位HTTP/2 UDP封装/复用与客户端行为；不能降低UDP断言或改为TCP-only收口。总88.5%不变。

Mihomo VLESS/H2 UDP根因证据（2026-11-07）：新增隔离诊断integration/mihomo-h2-handoff.ts，用本地合成证书、HTTP/2服务和真实Mihomo1.19.33，仅记录请求数量及请求体是否有数据。单次UDP关联稳定打开2请求、1非空/1空，复现断言通过（/tmp/palsproxy-h2-handoff.log），类型检查通过（/tmp/palsproxy-h2-handoff-check.log）。该诊断服务不模拟XUDP，因此不将它当完整转发测试；结合正式完整链路持续超时与客户端源码，可归因为并发懒建请求将读写分离。

官方[v1.19.33 H2代码](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/transport/vmess/h2.go)在Read/Write各自调用establishConn且无同步，[VLESS UDP路径](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/adapter/outbound/vless.go)采用XUDP并行读写；本轮获取的[Meta分支代码](https://github.com/MetaCubeX/mihomo/blob/Meta/transport/vmess/h2.go)仍含同样实现，不能直接宣称升级可解决。服务端/传输替换、放宽UDP断言均不能修复该客户端交接问题。保留失败组合为未完成，需后续客户端修复或经验证的兼容处理；sing-box三协议及Mihomo VMess/H2已有成功证据不受该结论覆盖。

H2标准UDP封装对照（2026-11-07）：在隔离测试客户端通过PALSPROXY_TEST_PACKET_ENCODING选择packetaddr，正式订阅保留原始输出。完整业务仍在initial-udp超时（/tmp/palsproxy-h2-packetaddr-native.log），因此没有将该实验配置写进产品renderer。隔离诊断扩展XUDP/packetaddr及请求时序，两者均在100ms响应延迟前打开两请求，观测间隔1–3ms；请求体落在哪条流并不稳定，原“1非空1空”是首次观测而不是恒定协议性质。复现断言改为响应前并发双流与至少一条有数据（/tmp/palsproxy-h2-handoff-encodings-final.log），不根据不稳定体分布推断已解决。类型检查通过。该组合保持未完成，不能降低UDP要求来验收。

## Mieru traffic_pattern运行层（2026-11-07）

复用现有Mieru v3.39.0的apis/trafficpattern.Decode/NewConfig/Validate与Mux.SetTrafficPattern，不新增协议库或自写protobuf解码。新增internal/mierupattern，限制规范Base64、8KiB、禁止空白与根级未知字段，语义沿用官方校验；默认省略保持官方默认。Settings仅允许Mieru携带traffic_pattern并拒绝null，Fleet透传到Runtime。

扩展已有TestMieruMembersAndRevocation，对默认/显式seed各测TCP/UDP；客户端与服务端使用相同官方pattern对象，保留端口范围、独立成员、转发计量与撤权断言。race通过（/tmp/palsproxy-mieru-pattern.log，core98秒）；官方语义/格式/大小专项通过（/tmp/palsproxy-mieru-pattern-validation.log）。此阶段尚未接Worker契约的完整语义校验、来源/客户端输出及页面，不关闭A5.7或提高88.5%。

Mieru traffic_pattern共享语义校验（2026-11-07）：contracts新增@bufbuild/protobuf v2.11.0，使用固定Mieru官方schema导出的最小描述，不动态生成代码、不手写wire parser。描述、相关枚举和原GPL许可证保存在contracts/src/generated，Go exporter与样本生成命令一并维护。共享校验包含规范Base64/8KiB、无未知字段、官方fragment/nonce/padding/entropy边界；用于来源节点与托管节点设置。

官方Go Validate生成9组有效/无效样本，TypeScript结果逐项一致（/tmp/palsproxy-mieru-pattern-parity.log）；正式Worker中非法输入400且不改变版本，合法输入201、非所有者404，私密Agent配置完整保留编码（/tmp/palsproxy-mieru-pattern-api.log）。类型检查与构建通过。该阶段未接客户端模式参数投影、导入输出与页面，A5.7保持未完成。新依赖已进入锁文件，其发布许可证仍由原A8交付条款统一验收，不能把保留Mieru许可证当全部依赖验收完成。

Mieru模式客户端与托管页面（2026-11-07）：按固定[Mihomo官方MieruOption](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/adapter/outbound/mieru.go)的traffic-pattern字段输出，Clash严格导入，托管成员投影保留模式；预览省略原模式。6项校验/往返测试通过（/tmp/palsproxy-mieru-pattern-output.log），类型与构建通过。正式Worker→Agent→Mihomo自定义seed在TCP/UDP两种底层传输下验证应用TCP/UDP、成员计量、撤权/恢复与暂停2/2通过（/tmp/palsproxy-mieru-pattern-native.log，113.5秒）。

复用MieruFields新增双语可选输入及tooltip，托管保存/详情正确保留编码；双语浏览器通过（/tmp/palsproxy-mieru-pattern-browser.log），已查看mieru-pattern-ui的中文桌面创建与英文手机详情截图，品牌与既有卡片布局一致，无横向溢出。手动来源编辑/清空模式的浏览器专项仍待补齐；不将该局部完成等同于A5.7整体验收。

Mieru手动来源模式清空收尾（2026-11-07）：新增真实双语创建→修改模式→确认影响→清空模式→下载订阅专项，发现并修复NodeFields外层合并旧对象使traffic_pattern清空后回流的问题。修改/清空时节点连接身份更新，已存密码不回显且最终下载仍保留原凭证；输出正确添加/移除traffic-pattern。双语专项通过（/tmp/palsproxy-mieru-source-pattern-browser.log），类型/构建通过（/tmp/palsproxy-mieru-clear-check.log、/tmp/palsproxy-mieru-clear-build.log）。已查看手机清空视口截图，改用视口而非整页截图避免固定浮层拼接失真。本地模式参数当前链路完成，A5.7其他协议缺口不受此局部结论覆盖。

## VMess／标准VLESS 无TLS（2026-11-07）

原参考矩阵的无TLS配置已接入同一来源／自建／订阅流程，没有新增独立发布步骤。来源VMess用tls:false，security仍表示载荷加密；来源VLESS用security:"none"。托管两协议用security:"none"，省略server_name/certificate_ref。旧API省略字段仍默认TLS；导入URI按格式约定识别VMess空/缺省tls及VLESS缺省security为无TLS。无TLS拒绝SNI、非空ALPN、证书绑定、Reality及Vision混用。编辑切回TLS重新补SNI/证书；成员UUID、授权、计量及撤权沿用现有服务。显式TLS下发省略新security字段，兼容旧Agent。

Agent复用Xray传输、原快照校验及Fleet；TLS与无TLS使用同一字段映射，只有TLS分支加载证书。无TLS不上报加载证书，不进入签发列表，DNS仍属于节点。原H2C监听复用成熟x/net/http2，旧客户端适配只在没有TLS/Reality时启用AllowHTTP，保留TLS握手验证。Agent真实TCP/WS/gRPC/HTTPUpgrade/H2C及XHTTP模式的双成员、未知身份、已建立连接撤权和独立用量专项通过（/tmp/palsproxy-no-tls-agent.log）；配置拒绝边界专项通过（/tmp/palsproxy-no-tls-admission.log）。本批唯一Agent全包race通过（/tmp/palsproxy-no-tls-agent-full.log，core147.757s）。

正式Worker→Go Agent→Mihomo v1.19.33：两协议TCP/WS/gRPC/HTTPUpgrade共8组合，加VMess H2C、VLESS XHTTP packet-up共10组合通过。包含双成员TCP/UDP、面板逐人计量、撤权/重新分享后旧凭证拒绝、刷新恢复及暂停。日志为/tmp/palsproxy-no-tls-native.log（VLESS TCP/WS成功）、/tmp/palsproxy-no-tls-native-fixed.log（VMess两项及两协议gRPC/HTTPUpgrade共6/6）、/tmp/palsproxy-no-tls-h2-xhttp-native.log（2/2）。初次VMess创建被内部出版契约的硬编码TLS要求拦截，已改为复用实际tlsRequired并通过API专项；未放宽协议参数校验。

同链路sing-box v1.14.4的TCP/WS/gRPC/HTTPUpgrade两协议共8组合通过。初轮6/8，WS两项返回404；上游[WS客户端](https://github.com/SagerNet/sing-box/blob/v1.14.4/transport/v2raywebsocket/client.go)把配置path传给URLSetPath，因此查询串成为路径文本。自建Xray监听只匹配URL pathname，托管投影现与监听一致，并保留原已存配置；来源渲染保持外部查询语义，sing-box无法表达时明确拒绝，Mihomo继续原样输出。修复后的WS两项2/2通过（/tmp/palsproxy-no-tls-sing-box-ws-fixed.log）；其余六项见/tmp/palsproxy-no-tls-sing-box.log。未把失败重试前的整套结果写成全绿。

无TLS H2C不能映射为sing-box的HTTP/1.1：[官方客户端](https://github.com/SagerNet/sing-box/blob/v1.14.4/transport/v2rayhttp/client.go)在tlsConfig为nil时选dialHTTP。原生两项实测失败（/tmp/palsproxy-no-tls-h2-sing-box.log），因此该目标明确报sing_box_unsupported_transport，不退回TLS或TCP。Mihomo VLESS/H2的UDP并发交接问题仍沿用上节缺口；本批没有将其签收。XHTTP目标限制、复杂gRPC、多Host、extra、Trojan Reality及其他原范围继续保留。

本批一次完整JS回归741项：740通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-no-tls-full.log，448987ms）。WS修复后只补投影/导入输出8项及兼容下发2项专项，未重复全站回归。类型与构建通过；中英来源创建/编辑/切回TLS及自建创建/连接页4项浏览器通过，最终去重文案的自建两协议2/2复验通过。截图在/Users/revol/Documents/Codex/2026-10-29/wo/no-tls-ui；人工对照node-detail-demo-zh-CN.png与page-design-audit/demo-node-connection.png，保留节点内DNS/证书、Neutral与相扣双P；没有把旧演示通用Network图标带回正式页面。创建弹窗改用视口截图避免整页拼接伪影。原计划49/55、88.5%保持，A5.7尚未整体完成。

WS查询路径修复额外回归：正式Worker→Agent→sing-box的VMess TLS/WS实际TCP/UDP、证书默认拒绝/显式测试根、独立计量与撤权/暂停1/1通过（/tmp/palsproxy-ws-query-tls-native.log）；未因明文兼容修复放宽TLS校验。

## Trojan Reality（2026-11-07）

按参考Server.php:224及xboard-node/singbox/config.go:621，Trojan新增security:"reality"。来源使用现有公钥/Short ID/指纹/SNI字段；自建使用目标地址/SNI/Short ID，复用Web Crypto X25519生成与加密密钥保管。所有者普通编辑和分享受众调和保留密钥，改TLS清除，重新启用换新；每位成员继续独立密码，不复用VLESS UUID或成员ID。公开配置不含服务端私钥，订阅不含目标地址，仅包含当前授权成员密码及公钥。Trojan仍没有无TLS选项，Reality仅TCP，拒绝证书绑定与其他传输字段。

Agent把Reality设置放入TLSNode，Trojan/VLESS共用同一校验及传输，不复制第二套内核。Fleet继续原Runtime、用量与撤权；Realm节点不加载/上报本地证书。契约抽出纯TLS基底，避免其他协议继承Trojan专属Reality字段。客户端输出与预览脱敏共用packages/subscriptions/src/reality.ts。Trojan URI读取security/pbk/sid/fp，Clash读取reality-opts/client-fingerprint，导入仍逐节点执行完整共享契约，非TCP Reality明确拒绝。显式TLS下发省略新增security，保持旧Agent线形兼容。

官方[Mihomo Trojan出站](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/adapter/outbound/trojan.go)和[sing-box Trojan出站](https://github.com/SagerNet/sing-box/blob/v1.14.4/protocol/trojan/outbound.go)复用其Reality TLS配置。正式Worker→真实Agent→Mihomo与sing-box分别1/1通过双成员TCP/UDP、面板逐人计量、撤权后旧凭证拒绝、重新分享/刷新恢复及暂停（/tmp/palsproxy-trojan-reality-mihomo.log，103.9s；/tmp/palsproxy-trojan-reality-sing-box.log，95.1s）。这是真实本机TLS1.3目标与代理进程验证，未将其替代公网目标验收。

Trojan/VLESS官方Xray客户端共用目标的运行/Fleet与配置race专项通过（/tmp/palsproxy-trojan-reality-agent.log，core12.740s；/tmp/palsproxy-trojan-reality-admission.log）；包含独立19字节双向用量、未知身份、错误Short ID、撤权及剩余成员保持。16项正式Worker API/传输专项通过（/tmp/palsproxy-trojan-reality-api.log），验证密钥公私匹配、公开私钥脱敏、TLS切换清除、重新Reality换新且成员密码保留；11项输出/导入/无TLS兼容检查通过（/tmp/palsproxy-trojan-reality-output.log）。轻量只读review提出的Clash非TCP绕过疑问，经fromClash→node→manualNodeSchema→validRealityClient调用链和直接Clash断言排除，未留下待修可证实问题。

中英来源创建/编辑保留密码/切回TLS及自建创建/连接页通过；原测试固定用Trojan作为空过滤条件与新协议冲突，改选VMess后只复验失败来源流程（/tmp/palsproxy-trojan-reality-browser.log中的自建通过、/tmp/palsproxy-trojan-reality-source-browser.log）。截图复核后，Reality目标地址改占整行，与对应SNI/Short ID成组；证书与多余传输控件省略，DNS保留节点内归属，去掉误用的Shadowsocks提示。Trojan与VLESS共享布局中英专项2/2通过（/tmp/palsproxy-trojan-reality-layout-browser.log）；图片在/Users/revol/Documents/Codex/2026-10-29/wo/trojan-reality-ui，已查看中文创建/来源编辑与英文手机连接页，对照此前node-detail-demo-zh-CN与demo-node-connection的层级，保持Neutral、间距与相扣双P。

本批唯一全站JS回归745项：744通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-trojan-reality-full.log，432452ms）；Agent全包race通过（/tmp/palsproxy-trojan-reality-agent-full.log，core149.008s）。布局调整后仅做受影响浏览器复验，检查/构建通过。无新依赖、迁移、提交、推送或部署。A5.7尚含VLESS额外加密、ECH、复用及剩余参数/客户端范围，原49/55、88.5%保持。

## H2 多 Host（2026-11-07）

原参考singbox/config.go:839–847直接传递host列表；当前实现补齐h2_hosts数组，保留既有h2_host单字符串，不修改旧记录。二者互斥；列表1–16项、非空、大小写不重复，拒绝null/跨传输残留/非法Host。旧单值仍按原形式读写，界面输入一项沿用旧字段，多项使用新字段，清空时省略两字段。Host列表与SNI、实际连接地址分开，不新增DNS资源或证书绑定。

共享effectiveH2Hosts用于Mihomo h2-opts.host与sing-box transport.host，完整保留顺序和全部Host。Clash数组不再只取首项；URI H2 host逗号列表映射为数组，旧单值保持。预览仍使用合成Host，不回显原列表。非H2字段与非TLS协议严格拒绝新字段。Agent在transportconfig规范化并复制Hosts，私密wire校验显式null/双字段冲突，TLSNode/Fleet复用同一传输映射；原成熟HTTP/2监听已支持Host列表，没有另写H2服务器。

Go真实Xray专项强制Alice用第一Host、Bob用第二Host；TLS/H2C均验证两者通过、未列出Host拒绝、独立计量、活跃连接撤权及保留成员可用。新旧Host/wire边界race通过（/tmp/palsproxy-h2-hosts-agent.log，core2.028s）。原生Worker→Agent→Mihomo VMess TLS/H2C两组合2/2通过（/tmp/palsproxy-h2-hosts-mihomo.log，110.4s）；sing-box Trojan/VMess/VLESS TLS三组合3/3通过（/tmp/palsproxy-h2-hosts-sing-box.log，112.2s）。各组合包含双成员TCP/UDP、面板逐人计量、撤权/重入/刷新/暂停。没有以成功的VMess替代Mihomo VLESS/H2 UDP缺陷验收，也没有解除sing-box无TLS H2C及Mihomo Trojan H2限制。

6项正式API（3协议×新旧字段）验证完整私密快照、成员隔离投影与改TCP后新旧字段清理（/tmp/palsproxy-h2-hosts-api.log）；9项导入/输出/URI/边界检查通过（/tmp/palsproxy-h2-hosts-output.log）。中英文来源/自建浏览器2/2验证实际按Enter新增第二行、清空、切换WS再回H2清理字段、保存下载完整列表及节点详情（/tmp/palsproxy-h2-hosts-browser.log）。H2HostsField复用shadcn Textarea及共享Zod校验，局部文本状态保留输入中的换行，父表单草稿实时收到规范列表，避免受控输入吞掉Enter。截图检查发现节点摘要只列WebSocket、遗漏H2/gRPC/HTTPUpgrade/XHTTP，已统一补齐；相应双语页面专项1/1通过（/tmp/palsproxy-h2-hosts-label-browser.log）。轻量只读复核未发现可证实的绕过、残留或截断。

截图位于/Users/revol/Documents/Codex/2026-10-29/wo/h2-hosts-ui，已查看中文来源编辑与英文手机连接页，沿用此前演示的节点内连接/DNS/证书分区、Neutral和双P。路径与多行Host采用整行，详情逐行展示，移动端无横向溢出。原说明中“TLS始终开启”已改为由独立连接安全选项决定。

本批唯一完整JS回归751项：750通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-h2-hosts-full.log，437396ms）；Agent全包race通过（/tmp/palsproxy-h2-hosts-agent-full.log，core149.972s）。完整回归期间只追加只读摘要显示修复并定向复验，没有重启全量。类型/构建通过，无新依赖或迁移，未提交/推送/部署。原49/55、88.5%保持，原A5.7其他协议/传输范围继续。

### VLESS额外加密：密钥生命周期和实际客户端（2026-11-07）

共享契约仅在VLESS接受来源节点的可选 `encryption` 字符串（留空/none关闭），支持 `mlkem768x25519plus.<native|xorpub|random>.<0rtt|1rtt>.[padding.]<public keys>`。URI和Clash完整保留公开认证链；拒绝服务器seconds/private格式、非规范Base64URL和错序padding。来源持久化边界复用成熟Web Crypto X25519与Noble ML-KEM-768校验，低阶X25519和非规范ML-KEM公开编码不能保存。Mihomo完整输出，安全预览替换全部公钥而保留结构；sing-box明确返回不支持，正式创建订阅为409，不忽略字段。

自建settings.encryption省略为关闭，传{}启用默认ML-KEM-768/native/1rtt/600秒；可配置按顺序1–8项X25519/ML-KEM认证、三种模式、0/1-RTT、0–86400秒复用范围及独立客户端/服务端填充。私有配置顶层vless_decryption和vless_encryption仅加密保存并通过机器认证下发；创建、详情与表单不接收/返回服务器私钥。普通端口/传输/TLS/Reality/模式/握手/TTL/padding更新及受众调和保留同一认证链；链的类型/顺序变化或关闭再启用生成新密钥，保留成员UUID。Agent用Go标准库派生并核对每个公私钥，再交锁定Xray握手实现，错误不拼入原配置。未修改上游协议实现。

API生命周期和来源密钥准入2/2（/tmp/palsproxy-vless-encryption-api.log）、URI/Clash/脱敏/禁用兼容/设置边界3/3（/tmp/palsproxy-vless-encryption-output.log）；Go格式对照锁定Xray及私密绑定race通过（/tmp/palsproxy-vless-encryption-{format-go,config}.log）。内核18组（X25519、ML-KEM、混合链×3模式×2握手）真实独立成员、重复连接、未知UUID、流量归属与撤权通过（/tmp/palsproxy-vless-encryption-core.log；批次收口覆盖新增计量断言）。

正式Worker→Agent→官方Mihomo1.19.33共12个完整TCP/UDP/成员计量/撤权/重入旧凭证拒绝/暂停组合通过：

| 认证链/模式/握手 | 实际组合 | 日志 |
| --- | --- | --- |
| X25519+ML-KEM / native / 0rtt | 无TLS TCP、TLS Vision、Reality Vision | /tmp/palsproxy-vless-encryption-0rtt.log，3/3 |
| X25519+ML-KEM / xorpub / 1rtt | 无TLS TCP、TLS Vision、Reality Vision | /tmp/palsproxy-vless-encryption-1rtt.log，3/3 |
| X25519 / random / 1rtt，双侧填充 | TLS WS、gRPC、HTTPUpgrade | /tmp/palsproxy-vless-encryption-x25519-native.log，3/3 |
| ML-KEM / random / 1rtt，300–900秒 | 无TLS XHTTP、TLS Vision、Reality普通flow | /tmp/palsproxy-vless-encryption-mlkem-native.log，3/3 |

sing-box正式链路明确不支持1/1（/tmp/palsproxy-vless-encryption-sing-box.log）。这不是全部笛卡尔积；H2原UDP缺陷、其他参数与外部环境继续独立保留。

**0-RTT重载边界**：首次实测在服务端撤权重载后，仍授权成员的下一次旧票据请求失败。对照1-RTT三组均直接恢复；针对0-RTT三组确认失败请求没有建立目标连接，下一次连接重新握手并成功，原被撤销成员仍不能连接。默认选择1-RTT避免这个已观测的中断，0-RTT仍可显式选择。页面/skill明确提示首次请求可能失败；没有在产品中加入自动重放或静默刷新。此行为与[锁定Xray的失效票据响应](https://github.com/XTLS/Xray-core/blob/v1.260327.0/proxy/vless/encryption/server.go)及[Mihomo客户端清除票据](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/transport/vless/encryption/common.go)对应。

前端复用shadcn Checkbox/Select/Input/Textarea/Collapsible；连接安全和Flow在额外加密之前，会话/填充收为高级设置，详情只显示认证/模式/握手摘要。中英来源创建→编辑→下载、自建创建→连接→刷新→编辑取消2/2通过（/tmp/palsproxy-vless-encryption-browser.log），截图目录 /Users/revol/Documents/Codex/2026-10-29/wo/vless-encryption-ui。已查看中文自建表单及英文手机连接页并对照node-detail-demo-zh-CN.png，保留Neutral、双P、节点内证书/DNS和适当间距；最终字段顺序/默认文案的受影响页面2/2补验通过（/tmp/palsproxy-vless-encryption-browser-final.log），截图已更新。

密钥算法复用Go crypto/ecdh、crypto/mlkem与固定[@noble/post-quantum 0.7.1](https://github.com/paulmillr/noble-post-quantum/releases/tag/0.7.1)，不在前端加载后量子库。本批依赖清单305版本/188原文，精确protobuf2.11.0发布提交的Apache与原始BSD头已补齐；原三个告知缺口仍非零报告。本批唯一全站回归756项：755通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-vless-encryption-full.log，441361ms）；Agent全包race通过（/tmp/palsproxy-vless-encryption-agent-full.log，core150.357s）。最终双语页面2/2补验、类型/构建通过，下载skill已同步；许可指纹核对305版本/188原文一致，原3项缺失继续非零报告。A5.7整体及公网门槛未关闭，88.5%保持。

最终来源字段顺序与自建一致，连接安全/Flow先于额外加密；仅补跑来源中英创建→编辑→下载专项1/1通过（/tmp/palsproxy-vless-encryption-source-order-browser.log，8313ms），未重复全站回归。最终类型/构建通过，下载skill内容已检查，Git可见文件再次扫描无真实订阅域名。

### gRPC复杂服务路径与双接收方法（2026-11-07）

参考Xboard-Node的gRPC构建器只下发serviceName/service_name，没有独立multi-mode设置。锁定Xray监听器同时注册Tun与TunMulti；这是接收方法，不是另一个节点资源。本批沿用原资源/操作，补路径及实际双方法验证，不新增所有客户端都无法使用的模式开关。

共享字段grpc_service_name保留旧服务名（1–128字符），并支持最多2048字符的绝对方法路径 `/friends/nested/Stream`。分段仅接受ASCII字母、数字、下划线、点、短横线和波浪号，拒绝空段、`.`/`..`、编码斜杠、查询、片段和控制字符。自建允许 `/friends/nested/Stream|MultiStream` 指定独立多消息方法；来源只接收客户端单消息路径，拒绝服务器别名。URI/VMess分享JSON/Clash导入保留客户端路径；现有源ID、预算、分享及凭证策略不变。

Agent共用transportconfig校验。未提供别名的绝对自建路径自动为多消息方法添加Multi后缀，保留原单消息方法；否则Xray会以同名注册两种流，后一个覆盖前一个。显式不同别名按原值使用，同名别名拒绝。私密API保留原设置，只有构建内核配置时派生别名；来源投影移除服务器别名。单消息和多消息使用同一节点、独立成员认证与既有用量策略。

目标支持按实际客户端区分：

| 配置 | Mihomo1.19.33 | 官方sing-box1.14.4默认lite gRPC |
| --- | --- | --- |
| 旧服务名，如palsproxy | 保持原值 | 保持原值 |
| `/friends/Tun` | 使用绝对路径 | 等价输出service_name=friends |
| `/friends/nested/Stream` | 使用绝对路径 | 明确不支持，不把Stream改成Tun |
| `/friends/nested/Tun` | 使用绝对路径 | 明确不支持，默认lite客户端将服务名内部斜杠转义导致路径不匹配 |
| 服务器 `|MultiStream` 后缀 | 管理端保留；订阅只下发单消息路径 | 同样先移除后缀，再按上述客户端边界判断 |

这里没有将sing-box的自定义路径作为已支持。官方二进制不含with_grpc构建标签，使用lite实现；精确源码：[Mihomo绝对路径处理](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/transport/gun/gun.go)、[sing-box lite的PathEscape](https://github.com/SagerNet/sing-box/blob/v1.14.4/transport/v2raygrpclite/client.go)、[Xray服务/方法拆分](https://github.com/XTLS/Xray-core/blob/v1.260327.0/transport/internet/grpc/config.go)。没有为了适配而补写第三方gRPC实现或修改上游。

验证证据：

- 共享契约/URI/VMess/Clash/输出及脱敏10/10（/tmp/palsproxy-grpc-path-output.log）；后续标准绝对路径输出和嵌套Tun拒绝断言纳入整批回归。
- 正式API新旧路径6/6（/tmp/palsproxy-grpc-path-api.log），包括配置下发原值、订阅移除别名、跨成员拒绝、残留参数/空值拒绝及切换TCP保留成员UUID。新增显式空串用例纳入整批回归。
- Xray真实内核覆盖三协议旧服务名、显式/派生多消息别名、嵌套标准Tun，Alice单消息与Bob多消息，含TLS及VMess/VLESS显式无TLS。复杂路径两种流的实际UDP也通过；配置/transport专项race通过（/tmp/palsproxy-grpc-path-core-udp.log）。
- 正式Worker→Agent→Mihomo：三协议自定义路径+显式别名3/3（/tmp/palsproxy-grpc-path-mihomo.log，108789ms），VLESS自动派生别名1/1（/tmp/palsproxy-grpc-path-auto-alias.log，104312ms）。均覆盖双成员TCP/UDP、用量、撤权/重新加入/旧凭证拒绝及暂停。
- 官方sing-box三协议标准绝对路径3/3（/tmp/palsproxy-grpc-path-sing-box-canonical.log，107586ms），同样覆盖完整生命周期。嵌套路径首次真实传输失败（/tmp/palsproxy-grpc-path-sing-box-nested.log），据此增加明确不支持判断；正式三协议创建订阅409拒绝3/3（/tmp/palsproxy-grpc-path-sing-box-rejection.log），没有略过失败后把该组合标支持。
- 中英来源创建→编辑→错误别名反馈→切换清理→下载1/1、自建创建→详情→刷新→编辑取消1/1（/tmp/palsproxy-grpc-path-{source,managed}-browser.log）。截图位于 /Users/revol/Documents/Codex/2026-10-29/wo/grpc-path-ui，已查看中文创建/英文手机连接并对照既有demo-node-connection，保留Neutral与批准的双P，不恢复旧演示Network图标；连接/证书/DNS分区与间距沿用已验收布局。

本批无新依赖或迁移，未修改第三方源码。本批唯一全站回归763项：762通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-grpc-path-full.log，437252ms）；Agent全包race通过（/tmp/palsproxy-grpc-path-agent-full.log，core148.825s），类型/构建通过，下载skill同步。原49/55、88.5%保持，gRPC当前本地范围不代表整个A5.7已关闭。

剩余范围再核对：XHTTP extra在参考xray/config.go:532–550实际下发，ECH在同文件:575–577/830及singbox/config.go:990之后消费，仍为真实待办。multiplex/padding/brutal由singbox/config.go:955–980生成，并从VMess/VLESS/Trojan入站用户构建调用（如538–554），属于入站能力，不能误归为仅出站而跳过。SS插件的入站忽略与来源/客户端导入范围继续分开；SS2022 ChaCha独立成员要求继续保留，不以共享凭证替代。此次仅核对下一批依据，未调整原A5.7验收边界。

## XHTTP extra 原矩阵（2026-11-07）

原参考Xboard-Node在xray/config.go:532–550真实下发extra，本批以锁定Xray v1.260327.0的SplitHTTPConfig为已知字段依据，拒绝任意StreamConfig透传。headers可能包含凭证，整块保存在现有加密配置中，普通metadata/幂等回执/脱敏预览不回显，只返回可选xhttp_extra_configured:true。普通编辑省略保留，{}清除，对象替换，切换传输清除；成员UUID/密码沿用原独立身份。

共享契约校验模式、范围、大小、请求头/键与下载TLS。服务端取请求元数据、缓冲/请求头上限、SSE/stream时限等子集；客户端取headers、GET/POST数据位置、填充、复用与独立下载。Mihomo没有extra包装，逐字段映射到实际kebab-case xhttp-opts和reuse-settings。上游JSON builder会填充默认键，Mihomo直接读取部分原始字段，因此输出显式物化填充默认值和header/cookie数据默认键。会话和序号均不走path时，Xray仍补尾斜杠；转换保留其语义。

独立downloadSettings要求address/port/network，省略security为none，TLS显式指定并保持验证。Mihomo会继承主通道，转换显式输出server/port/TLS/SNI/ALPN/指纹/path/Host/headers/复用，避免意外继承；独立padding/session线级设置不等价、Xray路径查询串、Mihomo不能映射的无尾斜杠字面路径明确拒绝。stream-one不支持下载分离；header/cookie载荷需要匹配单次上传和请求头预算。目标边界仍为Mihomo仅VLESS，sing-box不支持XHTTP。依据为[固定Mihomo VLESS选项](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/adapter/outbound/vless.go)、[XHTTP客户端配置](https://github.com/MetaCubeX/mihomo/blob/v1.19.33/transport/xhttp/config.go)及仓库保留的Xray固定源码，不把新上游独有字段扩入原范围。

真实闭环发现服务端Close只关闭监听而没有关闭已接受HTTP/2连接；XMUX复用因此访问旧处理器，保留者在reload后失败。直接H2C测试证明关闭后仍能响应（/tmp/palsproxy-xhttp-extra-close-before.log），现复用http.Server.Close并处理Serve启动竞争；连续五轮race验证通过（/tmp/palsproxy-xhttp-extra-close-after.log）。并发上传终止进一步暴露DefaultDialerClient.closed数据竞争，现用标准atomic.Bool；补丁来源、原许可及当前hash记录在Agent third_party/LOCAL-PATCHES.md。修复未通过重放业务流量或放宽撤权断言掩盖失败。

当前正式Worker→Agent→官方Mihomo：TLS/无TLS packet-up高级请求头载荷、填充/会话/序号/复用2组合，独立TLS下载+Cookie上传1组合，stream-up、stream-one、auto各1组合，共6个实际传输组合通过；另Trojan/VMess不支持目标创建409两组合通过。日志分别为/tmp/palsproxy-xhttp-extra-native-{packet,download,stream-up,stream-one,auto}-fixed.log。独立下载使用第二本地TCP入口到同一会话表，并断言该入口实际接收连接。保持双成员TCP/UDP、逐人面板用量、旧凭证撤销/重新分享/刷新和暂停全部断言。基础独立下载、填充/会话/单项诊断日志仅作排查证据，不替代最终组合。

契约/URI/VMess/Clash转换和边界6项通过（/tmp/palsproxy-xhttp-extra-output-final.log），Worker秘密与编辑生命周期2项通过（/tmp/palsproxy-xhttp-extra-api.log），Agent配置三包race通过（/tmp/palsproxy-xhttp-extra-config.log）。中英来源和自建浏览器2/2通过（/tmp/palsproxy-xhttp-extra-browser-final.log），包括非法文件、只读高亮/XSS转义、已存内容不回显、切换后重导入、保留/清除取消和内部滚动。截图位于本地wo/xhttp-extra-ui，已对照原节点详情/连接演示及此前定稿截图；修正min-width防止长代码撑宽，保留Neutral、双P和节点内DNS/证书层级。本批唯一全站回归771项：770通过、0失败、1可选原生配置检查跳过（/tmp/palsproxy-xhttp-extra-full.log，457512ms）；Agent全包race通过（/tmp/palsproxy-xhttp-extra-agent-full.log，core150.542s）。最终类型检查/构建和skill包校验通过；许可指纹已更新为305版本/188原文且一致，原3项告知缺失仍非零报告（/tmp/palsproxy-xhttp-extra-license-check-final.log）。A5.7其他原缺口及88.5%保持。

## 统一受控探测收口（2026-11-07）

运行中原矩阵仍按A5.6推进。沿用Xboard-Node公开UserManager与内核配置路径，新增Agent core/xray_probes.go与core/probe_client.go；标准协议认证及TCP/WS/gRPC/HTTPUpgrade/H2/XHTTP全部由锁定Xray内核执行，没有单独实现协议握手。动态身份和出口限制复用既有probe_registry/probe_usage及任务/回执状态机。Worker的domain/probe-protocols.ts统一服务准入与最终SQL，HTTP/SOCKS旧请求结构保持；四类Xray新增connection注册配置与私密一次性身份。

当前六类接通范围：HTTP、SOCKS、VMess、VLESS、Trojan、普通AEAD SS。四类Xray动态安装/重复安装/错误目标/独立计量/撤销存活连接/ACK防复活/普通成员会话及epoch专项通过；成熟客户端19个协议×传输组合通过（/tmp/palsproxy-probe-unified-matrix.log）。Worker12项专项通过（/tmp/palsproxy-probe-unified-worker.log），包括新四协议最终授权、加密身份、单次派发、清理与越权拒绝。注册配置不可篡改、独立下载私网阻断与字节预算专项通过；跨MultiBuffer截断曾因库返回顺序错误失败，按真实API语义修复并复验（/tmp/palsproxy-probe-unified-boundaries.log）；并未放宽预算。

正式Worker→Go Fleet/SyncProbes/执行器→固定公共HTTPS目标联调：首次六项5通过，Trojan因测试私钥文件权限失败（/tmp/palsproxy-probe-unified-native.log）；修正隔离文件为0600后仅复验Trojan通过（/tmp/palsproxy-probe-unified-native-tls.log）。六类均验证实际目标响应、持久回执、清理、成员连接与计量epoch保持。节点地址/DNS在隔离测试中映射到本机，出口真实访问cp.cloudflare.com的固定公开目标；它不替代公网部署位置验收。

中英六协议共12页面流程通过（/tmp/palsproxy-probe-unified-browser.log），复用同一shadcn连接检查组件，一次创建、后台推进、结果分层、等待清理、失权隐藏；当前页面没有对应Agent/证书证据时继续未知，不由探测结果伪造整体健康。已查看wo/unified-probe-ui中VLESS英文手机与Trojan中文桌面并对照此前节点演示，保留Neutral、双P、独立节点详情与卡片间距。类型/构建通过，skill已同步。

同一整批已继续接通AnyTLS、Hysteria两代、TUIC、Mieru、Naive；合计十二类。core/library_probes.go共用完整身份快照，library_probe_client.go使用AnyTLS、sing-quic及Mieru官方客户端；Naive组合标准HTTP CONNECT与既有padding。AnyTLS/三QUIC服务的用户快照锁以及sing CachedConn关闭竞态均保留原版本最小补丁。七种实际库/载体生命周期专项通过（/tmp/palsproxy-probe-library-lifecycle-fixed.log，13.287s），保持普通连接/epoch、错误目标拒绝、独立5字节计量、存活连接撤销、ACK及防复活。

新增六类正式Worker→Go→固定公共HTTPS目标首次5/6通过，Hysteria2已经认证但公共出口失败（/tmp/palsproxy-probe-complete-native.log）；未放宽检查，仅单独复核Hysteria2通过（/tmp/palsproxy-probe-complete-hysteria2-recheck.log）。与既有六类结合为十二类独立闭环证据，不声称同次12/12。集中传输验证另复现旧H2响应写入与handler退出竞态，修复后19组合连续两次通过（/tmp/palsproxy-probe-transports-fixed.log）。Worker十八项专项通过（/tmp/palsproxy-probe-complete-worker.log）；SS2022禁用专项加入本批集中回归。

SS2022诊断需要额外传递服务端共享密钥，自动审批拒绝该敏感密钥出口，本批移除该传递路径并保留禁用。剩余仅SS2022诊断及公网执行器部署位置验收，不扩大为其他普通协议缺失。本批唯一全站回归782项：781通过、0失败、1可选原生检查跳过（/tmp/palsproxy-probe-unified-full.log，465349ms）。Agent全包race通过（/tmp/palsproxy-probe-unified-agent-full.log，core162.449s/probe3.161s），最终类型与构建通过。SS2022禁用及零任务副作用专项在全站回归通过。中英十二类共24页面流程1/1通过（/tmp/palsproxy-probe-unified-browser-final.log，93106ms），查看wo/unified-probe-ui中的Naive中文桌面和Mieru英文手机并对照page-design-audit/demo-node-overview.png；保留Neutral、当前批准双P、节点内分区/间距及真实未知状态，手机无横向溢出。下载skill的三项说明已核对，8788手动测试入口返回200。许可清单305版本/188原文指纹已核对，原3项缺失仍非零报告（/tmp/palsproxy-probe-unified-license-check.log）。无提交、推送或部署。A5.6保持部分，原49/55、88.5%不变。


交付核对增量（2026-11-07）：修正Agent README和version帮助中“仅Trojan”以及Naive H3/UoT未实现的过期描述，补齐probe/probe-serve命令和多协议运行说明。当前源码Linux amd64/arm64与darwin arm64三平台CGO_ENABLED=0构建通过，Linux为静态ELF，未声称Linux运行或公网部署通过。命令专项通过（/tmp/palsproxy-delivery-command-check.log，3.285s）；官方sing-box原生配置检查已显式开启，所在文件6/6通过、0跳过（/tmp/palsproxy-delivery-native-check.log），补充此前全站的可选跳过项，不改写原回归数字。未启动重复全站回归，原49/55、88.5%保持。

临时构建产物SHA-256：linux/amd64 `0634c128f6b41c3c5f4c20a4fbd5e3a3d88fef8cb2e72827fee53547663ed233`；linux/arm64 `4cdf1af06bf9c3f26e39f088487ee2157b88f840e666987b5ce3ebcaab9699b6`；darwin/arm64 `e901df70a5c65cd7caa2997156d73b733e88ce648789f16c3afcfb58a749b491`。路径为/tmp/palsproxy-delivery-{os}-{arch}，不属于发布包或Git资源。


## ECH成熟内核复用验证（2026-11-07，适配批次进行中）

ECH原范围推进：已新增内核实测（internal/core/ech_kernel_test.go），锁定Xray/Go TLS直接完成Trojan、VMess、VLESS三协议ECH握手及真实载荷，明确断言ECHAccepted，并拒绝不匹配的客户端ECH配置，未回退普通TLS。race专项通过（/tmp/palsproxy-ech-kernel-proof-final.log，1.992s）。这只是确定成熟实现路径，尚未接通用户配置、密钥生命周期、Agent快照、客户端投影及双语页面；未开放能力、未签收A5.7，原49/55、88.5%保持。继续在同一兼容适配批次合并这些工作，不启动全站回归。

依据本地参考xboard-node/internal/kernel/xray/config.go的echServerKeys与extractECHServerKeys，复用现有Xray TLS字段和标准Go ECH握手，不另写ECH协议。测试仅在内存生成合成X25519密钥和RFC格式夹具，服务端由锁定内核解析，正常协议认证/转发仍使用原内核。服务端私密keyset与客户端公开ECHConfigList严格分开；下一步沿用节点私密配置加密保存与版本发布，不把私钥放入普通节点元数据或探测执行器。用户上传无效材料必须明确失败，不能沿用参考代码返回空字符串后继续普通TLS的行为。TLS与Reality/无TLS互斥沿用现有语义，客户端不支持应明确拒绝，不丢弃ECH设置。


ECH Agent私密配置已接：internal/echconfig用锁定Xray解析keyset并校验X25519公私钥绑定、标准配置及外层域名，派生公开ECHConfigList；nodeconfig拒绝未启用时携带私钥、公开配置/域名不匹配、无TLS/Reality混用，Fleet传入共用TLS适配。三协议真实ECH/载荷、错误配置拒绝、损坏/非规范密钥和秘密错误脱敏专项race通过（/tmp/palsproxy-ech-private-config-final.log，core1.992s）。控制面契约/生成保留策略、来源与客户端输出、双语页面仍在同批待办；未开放产品能力、未签收A5.7，原49/55、88.5%保持。

当前内核与私密快照格式支持一份X25519 keyset、HKDF-SHA256及标准AEAD套件。这里尚无用户可用配置，不自动接受未知套件、远程ECH DNS查询或文件路径。密钥验证使用Go ecdh与Xray ConvertToGoECHKeys；项目只检查边界和生成公开配置列表，握手继续由成熟内核完成。


ECH同批推进：Worker crypto/ech.ts已完成WebCrypto X25519生成、私密keyset/公开配置分离、同外层域名保留整对密钥、换域名或关闭后重开换钥；保留材料用X25519基点派生校验绑定，损坏或非规范编码明确失败。Node执行Worker模块→Agent快照→三协议实际ECHAccepted/载荷专项和密钥生命周期2/2通过（/tmp/palsproxy-ech-worker-agent-keys.log，6181ms），类型检查通过。该模块尚未并入NodeConfigService和公开契约，不宣称正式Worker HTTP/API或页面已可用；客户端输出/来源和双语页面仍在同一批待办。A5.7未签收，原49/55、88.5%保持，不重复全站回归。

后续输出字段依据已核对的固定客户端源码：[Mihomo v1.19.33 VLESS字段与ECH调用](https://raw.githubusercontent.com/MetaCubeX/mihomo/v1.19.33/adapter/outbound/vless.go)、[ECH TLS适配](https://raw.githubusercontent.com/MetaCubeX/mihomo/v1.19.33/component/ech/ech.go)、[sing-box v1.14.4 TLS/ECH选项](https://raw.githubusercontent.com/SagerNet/sing-box/v1.14.4/option/tls.go)。源码定位不是输出能力验收；仍需将正式投影、导入和真实客户端与页面合并验收，不能仅凭字段存在开放能力。


## ECH正式API、客户端与页面批次（2026-11-07，本地验收）

ECH三协议本地批次已集中验收：TLS Trojan/VMess/VLESS的正式Worker API、加密密钥保留/轮换、Agent快照/Fleet、URI/Clash导入、Mihomo/sing-box输出、脱敏预览及双语页面均已接通。两客户端各3/3完成正式订阅TCP/UDP、计量、撤权/重入/暂停，另各1/1证明错误ECH不会转发载荷或降级；实测组合为VMess/VLESS TCP与Trojan WS。来源清除ECH后原订阅更新及六个节点编辑流程通过，最终双语浏览器1/1（/tmp/palsproxy-ech-browser-final2.log，11208ms）；已对照截图调整字段到安全模式/传输之后，并在连接详情展示外层域名。唯一全站回归788/788、零失败零跳过（/tmp/palsproxy-ech-full.log，468560ms）；Agent全包race通过（/tmp/palsproxy-ech-agent-full.log，core171.521s），最终探测客户端互斥补验core/probe通过（/tmp/palsproxy-ech-client-guard-final.log），类型/构建和下载skill通过。其他原协议/组合、复用能力及公网门槛仍按原矩阵保留，未签收A5.7，原49/55、88.5%不变。

正式API生命周期3/3见/tmp/palsproxy-ech-managed-api-final.log，最终含预览及共用序列化4/4见/tmp/palsproxy-ech-api-output-final.log；URI/VMess JSON/Clash往返和错误模式拒绝2/2见/tmp/palsproxy-ech-import-output-final.log。六个原生链路见/tmp/palsproxy-ech-{mihomo,singbox}-native.log（各3/3），错误ECH的真实客户端各1/1见/tmp/palsproxy-ech-{mihomo,singbox}-rejection.log。两者均保留证书验证；测试只向本机合成TCP/UDP目标传输，非公网部署验收。Worker材料生成→Agent真实ECHAccepted的跨语言专项保持；正式探测客户端已共用该公开配置路径，19个原传输及ECH专项通过/tmp/palsproxy-ech-probe-client.log。

最终双语浏览器1/1覆盖六个节点编辑流程及两组来源创建/清除/原订阅更新，见/tmp/palsproxy-ech-browser-final.log（19678ms）。截图位于本地wo/ech-ui；已看VLESS英文手机和来源中文桌面，沿用Neutral、批准双P、原详情及表单布局。初次截图中ECH早于安全模式，现已调整其顺序；重新查看最终VLESS英文手机截图确认顺序正确，来源切换Reality后隐藏/移除不兼容ECH、切回TLS重填及后续保存也已通过。来源秘密保持原密码不回显，公开ECH可编辑；节点只展示外层域名，不展示密钥。最终类型/构建、下载skill内容核对与788/788集中回归已通过；Agent全包race通过后仅补最后客户端安全模式守卫专项。公网验收未完成，不将本地批次验收记为整项A5.7完成。

## Surge 订阅输出

2026-11-08 按用户要求参照 `references/xboard/app/Protocols/Surge.php` 增加 `target:"surge"`，独立实现序列化，不复制上游默认配置或另建模板系统。原资源引用/模板脚本 IR、来源授权、分发预算、自动生成与链接流程共用；`[Proxy]`、`[Proxy Group]`、`[Rule]` 由已校验的引用产生，分组保留唯一前缀，节点按[订阅设置](subscriptions.md#导出节点名)选择是否追加短 ID，MATCH 转 FINAL。默认不打开远程控制。链接下载附带官方 MANAGED-CONFIG 更新头，回指同一链接，12 小时间隔；预览/完整配置 API 不嵌入链接凭证。

| 协议 | 当前 Surge 输出 |
| --- | --- |
| SS | 普通 AEAD、SS2022 AES；不含 SS2022 ChaCha |
| VMess | AEAD，TCP/WS，有/无 TLS；保留密码 UUID、加密、WS 路径/Host |
| Trojan | TCP/TLS |
| Hysteria 2 | 标准单端口，保留 SNI/ALPN；混淆/跳端口明确拒绝 |
| AnyTLS | 标准 TLS |
| SOCKS / HTTP | SOCKS5、SOCKS5-TLS、HTTP/HTTPS，保留独立用户名和密码 |
| VLESS | TCP、WS、HTTPUpgrade、TLS gRPC、XHTTP，支持 TCP REALITY、Vision 及 VLESS Encryption。详见[输出验证](records/2026-12-16-surge-vless.md) |
| 其他组合 | TUIC、Hysteria 1、Mieru、Naive、Trojan REALITY、ECH、H2 和 Trojan WS 不支持 |

对照官方 [代理语法](https://manual.nssurge.com/policies/overview.html)、[VMess](https://manual.nssurge.com/policies/vmess.html)、[TLS](https://manual.nssurge.com/policies/tls.html)、[UDP](https://manual.nssurge.com/policies/udp.html) 和 [General](https://manual.nssurge.com/profile/general.html)。ALPN 参数需要支持该选项的 Surge 版本（文档标注 iOS 5.20 / Mac 6.7 起）；AnyTLS 也需要对应版本支持。不表达的参数整次失败，不静默移除节点。自动 UDP 协议不输出 udp:false。含逗号的值使用引号，未验证的引号/反斜杠转义与控制字符拒绝；不修改真实密码。TLS 验证始终开启。base 参数映射及限制见 agent-usage.md。

本地证据：`/tmp/palsproxy-surge-unit-final.log` 2/2；`/tmp/palsproxy-surge-api-final.log` 1/1，覆盖现有数据/链接/历史/生成记录迁移保存、外键及用量一致性、预览脱敏、真实下载、Key 权限与暂停；`/tmp/palsproxy-surge-browser.log` 3/3，各覆盖中英文桌面/手机，含创建、预览失败恢复、完整配置确认/隐藏/下载/403 清理。截图目录 surge-ui，已对照原演示创建页面。类型、构建通过，8788 本地保留数据迁移成功。本批唯一完整 JS 回归共791项：789通过、2项旧测试仍把 Surge 当作不支持目标而失败（/tmp/palsproxy-surge-full.log）；已把负例改为真正未知目标，并增加 Surge 合法断言，受影响文件5/5定向补验通过（/tmp/palsproxy-surge-regression-fixes.log）。最终输出专项2/2、类型检查通过（/tmp/palsproxy-surge-unit-delivery.log、/tmp/palsproxy-surge-check-delivery.log）；未重跑第二轮全站回归。没有可用原生 Surge 客户端，因此配置导入与真实代理连接仍待原生验收，不能用其他客户端成功替代。

### Multiplex 内部适配进展（未完成整批）

2026-11-08。参照 Xboard-Node singbox/config.go 的 VMess/VLESS/Trojan 入站 multiplex 配置，复用 checksum-verified sing-mux v0.3.4，保留现有 sing v0.8.2 和已验证协议栈。Agent TLSNode、快照校验与 Fleet 已贯通；普通数据和 mux 解码后的数据共用成员转发/计量/在线 IP 注册表，诊断身份仍走独立一次性预算，不能借 mux 访问任意目标。

原失败为 smux 在发现 syscall.Conn 后直接向物理 socket 进行向量写，绕过 Xray/TLS 的解码连接。适配器现明确提供库的 buffered VectorisedWriter，载荷走解码连接；物理 FD 仅用于 Brutal socket 设置。Trojan/VMess/VLESS × yamux/smux/h2mux × padding false/true 共18组合通过，同一成员的两条 TCP 流及8192字节UDP共用一条认证连接；另一个成员可同时使用普通TCP/UDP。成员用量只计解码载荷，不计复用帧/padding；撤销旧连接、拒绝旧凭证、保留另一成员和更新epoch均有实际内核证据。

重复验证又复现 H2Mux 关闭 panic（/tmp/palsproxy-multiplex-wire.log）。保留模块仅 h2mux.go 与 h2mux_conn.go 两文件改变，回移固定上游版本的 reader channel 同步、sync.Once 关闭、关闭期间入站交付及 CONNECT headers 初始化；来源、原始 GPL 告知和哈希见 Agent third_party/LOCAL-PATCHES.md。修复后五轮 race 专项通过（/tmp/palsproxy-multiplex-wire-fixed.log），同时覆盖快照三个协议的合法设置和 null/未知字段/非法限额拒绝。

尚未完成 Worker 共享契约、来源导入/客户端投影、API/UI 和正式原生客户端验收，故不列为公开可用能力。Linux tcp-brutal 依赖内核环境，macOS 只证明拒绝不支持配置，不宣称 Linux 生效。交付告知更新为308依赖版本/190份原文，原3项缺失继续非零报告；未为本次内部适配单独重跑全站回归。A5.7与88.5%保持，接下来将前后端与客户端输出合成一个完整批次验收。

### Multiplex 前后端贯通与集中验收（2026-11-08）

本段更新上面的“内部适配”阶段状态。共享 `multiplexOptionsSchema` 已接通来源三协议、自建三协议、API/OpenAPI、成员专属投影、Mihomo/sing-box 序列化、Clash smux 导入、脱敏及双语可复用表单；原引用式模板/脚本 IR 不变，无数据库迁移。`multiplex` 省略关闭，`{}` 启用 yamux/padding=false，最多连接数可选1–32，Brutal参数和Linux运行边界见 agent-usage.md。Surge和其他协议明确拒绝，不丢弃设置。来源沿用检查后保存，自建一次保存；协议切换自然清除不适用字段。

两客户端共18个正式订阅组合通过：Mihomo v1.19.33 和 sing-box v1.14.4，各自 yamux/smux/h2mux，均开 padding；协议为 VMess TCP、VLESS TCP、Trojan WS。证据 `/tmp/palsproxy-multiplex-{mihomo,singbox}-{yamux,smux,h2mux}.log`，每份3/3，包含正式Worker/Agent、双成员TCP/UDP、面板计量、撤权/重新分享/凭证更新、保留成员与暂停。此外两客户端各3/3覆盖 VMess 无TLS、VLESS Vision和VLESS Reality，见 `/tmp/palsproxy-multiplex-{mihomo,singbox}-security.log`。内核18组合还覆盖不开padding及普通连接共存，五轮race通过。Brutal参数投影已接通，但Linux内核生效仍待环境验收，不能以普通复用成功替代。

输出/导入/脱敏/边界专项2/2（/tmp/palsproxy-multiplex-output.log）。双语浏览器1/1覆盖六个自建编辑保存/详情和两个来源编辑/实际下载，最终12.430秒（/tmp/palsproxy-multiplex-browser-final2.log）。截图 /Users/revol/Documents/Codex/2026-10-29/wo/multiplex-ui 已查看VLESS英文手机和来源中文桌面，对照旧 node-detail-demo-en.png，保留Neutral、双P和节点内布局；根据截图将组件改为grid gap，消除旧全局label margin覆盖造成的来源复选项拥挤。类型/构建与下载skill通过。

本批唯一完整JS回归793/793，零失败零跳过（/tmp/palsproxy-multiplex-full.log，487706ms）。Agent全包race首次有一处旧 `TestXHTTPExtraMembers/vless//xhttp/stream-one` UDP读超时，core之外通过（/tmp/palsproxy-multiplex-agent-full.log）。未把本次全包记为通过：原3秒超时和全部断言保留，失败组合5轮及整套XHTTP高级组合10轮独立复核通过（/tmp/palsproxy-multiplex-xhttp-{recheck,stress}.log），暂未再现，根因未证实。仅增加失败时context/elapsed诊断，相关core包复验通过（/tmp/palsproxy-multiplex-core-recheck.log，162.175秒），只增加了失败时的context/elapsed诊断，未修改原3秒超时或断言。首次间歇超时根因仍未证实，保留失败记录，不把后续通过改写为首次全包全绿。原A5.7及49/55、88.5%保持；剩余范围还包括Linux Brutal、SS2022 ChaCha独立成员和原公网交付门槛。

### SS2022 ChaCha 独立成员的可运行路径（2026-11-08，内部）

此前“尚需可工作的适配路径”现已推进到实际 Agent 运行验证。参照固定 Xboard-Node 的内核限制，并核对 [SIP022](https://github.com/shadowsocks/shadowsocks-org/blob/main/docs/doc/sip022.md)、[扩展身份头规范](https://github.com/Shadowsocks-NET/shadowsocks-specs/blob/main/2022-2-shadowsocks-2022-extensible-identity-headers.md) 与 [sing-box 对应问题](https://github.com/SagerNet/sing-box/issues/1652)，没有把不支持的 ChaCha `clients/users` 配置宣称为多用户。新增薄适配器复用 Xray 标准单用户入站，一条节点下每成员独立端口和32字节PSK，统一核心策略/计数器与Runtime替换；逻辑资源仍是一条节点，最多64个端口槽。

Agent 私有快照的 port_offset、严格密钥/偏移/段长检查和 Fleet 已接通。偏移不能缺失/null/负数/重复/越界，AES和其他协议禁止夹带该字段，ChaCha禁止 server_key。自建端口段与公布段必须等长；成员移除后仍保留其他成员的原槽位。零受众停止所有监听，无 TLS 证书依赖。公开 Worker/API/UI 及分配策略尚未完成，暂不加入公开 cipher 选项，也未签收原 A5.7。

运行专项三轮 race 通过（/tmp/palsproxy-chacha-ports-core-batch.log，65.265秒），覆盖独立成员TCP/8192字节UDP、跨端口错误密钥拒绝、精确用量、存活流撤销/旧身份拒绝/保留成员、epoch替换，非法配置及TCP/UDP绑定失败回滚，并同时复验五种既有SS算法。另三轮私有配置/Fleet专项通过（/tmp/palsproxy-chacha-ports-agent-batch.log，nodeconfig1.755秒、core1.764秒），覆盖两端口换算、移除后端点保留、零受众停止及释放。

专项实际复现并修复：sing-shadowsocks客户端取消时读取懒初始化Reader/Writer引发竞态；Xray默认8192字节UDP接收缓冲截断8192字节明文加密后的报文。后者仅为SS2022选择更大的有界接收缓冲，并按比例减少队列数量，保留原最大排队字节预算，其他协议保持原缓冲/分配路径。旧失败日志保留，不通过缩小报文或关闭race规避。首次被动EOF测试使用Xray内存net.Conn，不能证明真实socket关闭；已改成熟库直接包裹socket并要求一秒内关闭，撤回无需保留的TCP worker关闭改动。补丁来源、具体文件及SHA-256见Agent third_party/LOCAL-PATCHES.md。

下一批须完成稳定槽位分配、容量不足/圈内成员变化的业务反馈、公开契约/投影、API与skill、双语页面和正式客户端验收。只在完整模块收口时运行JS/Agent全回归，本次未因内部改动启动全站测试。原49/55、88.5%保持。


### SS2022 ChaCha 控制面与页面贯通（2026-11-08）

本段更新上述内部阶段：公开cipher现已支持ChaCha。复用node_listeners既有端口段，无数据库迁移；监听/公布等长1–64，整段占用原子校验。统一allocateNodeMembers用于节点编辑及Agent调和，已有槽位和密钥优先保留，初次建立时优先所有者；等待身份只存加密配置，Agent不收到等待ID，node_version_members只记录实际就绪身份。比较完整期望受众避免满额反复发布，事务仍检查完整分享受众和有效成员，不降低用量上报的精确授权。

正式API覆盖分享变化、满额、重复拉取不抖动、待分配成员无订阅凭证、用量伪造拒绝、扩容保留密钥及成员移除/重入轮换；分配器另覆盖缩容、重排和私有契约边界。专项5/5：/tmp/palsproxy-chacha-focused-final.log。旧AES来源测试原先通过动态枚举错误地对新增ChaCha尝试AES身份链，已限定为其命名的AES范围，ChaCha单密钥/拒绝链断言保留。

正式Worker→Agent→Mihomo及sing-box各1/1，通过双成员TCP/UDP、逐人用量、撤权/重入与暂停，日志 /tmp/palsproxy-chacha-managed-{mihomo,singbox}.log。内核另有8192字节UDP与跨端口错误密钥/关闭验证，不以小报文替代。

页面沿用既有节点设置、概览及连接/DNS，新增实际端口容量、已分配和等待人数，说明扩容及完整TCP/UDP防火墙要求；不是在线人数或健康证明。中英桌面/手机浏览器取消草稿、一次保存扩容、连接端口段与容量状态通过（/tmp/palsproxy-chacha-browser-delivery.log）；截图 chacha-ui，已查看中文编辑与英文连接并对照node-detail-demo，修复公布端口段缺失和窄屏数值对齐。共享ManagedPortRangeFields不增加新的资源/步骤；API和skill规则一致。类型/构建与下载skill通过。唯一完整JS回归796/796，零失败零跳过（/tmp/palsproxy-chacha-full.log，478035ms）。Agent全包race中core通过150.770s，其余包除probe外通过；probe的VLESS/gRPC监听连接失败（/tmp/palsproxy-chacha-agent-full.log）。十轮原探测复核通过，但不回写首次结果。确定性端口占用用例进一步复现Xray gRPC异步绑定误报启动成功，已改同步绑定、传播错误和立即关闭socket。绑定/关闭及两编码Close专项十轮通过；伴随探测矩阵另有一次VLESS/WS出口失败，仍如实保留（/tmp/palsproxy-grpc-bind-fixed.log），修复后受影响core/probe完整包race通过（/tmp/palsproxy-chacha-agent-affected-final.log，151.214s/2.389s）。这不是第二轮全包回归，也不证明不同的VLESS/WS间歇出口失败已根治；首次失败与压力测试失败均保留。最终类型/构建通过，下载skill包含新规则；许可308版本/190原文指纹核对一致，原3项缺失仍非零报告。SS2022探测仍禁用，Surge不支持ChaCha；原49/55、88.5%保持。

### H2已知失败的产品边界（2026-11-08）

重新核对官方Meta分支transport/vmess/h2.go，Read/Write仍各自调用无同步的establishConn；没有证据证明仅升级即可修复。用已经实现的标准yamux对正式Worker→Agent→Mihomo VLESS/H2及H2C重测，两组合仍失败（/tmp/palsproxy-h2-vless-multiplex-native.log），未把复用当作解决方案。旧XUDP/packetaddr隔离复现保留，只在合成诊断配置中显式绕过产品兼容守卫，不更改产品输出。

因此产品不再给出已知无法使用的VLESS/H2 UDP或复用配置：renderer对Mihomo明确报mihomo_h2_vless_unavailable；Worker共用allowlist错误映射，创建/更新、旧订阅预览/完整配置/下载返回安全409。无节点/凭证泄漏、不静默移除节点、不改变UDP、不新增资源。普通UDP=false且无multiplex的TCP输出保留，原完整兼容要求未关闭。TLS sing-box或其他传输是用户主动选择的替代，不能冒充原失败组合验收成功。

正式API和输出专项8/8（/tmp/palsproxy-h2-guard-api-final.log），订阅模块130项中129通过、1个未配置二进制的可选检查跳过（/tmp/palsproxy-h2-guard-subscriptions.log）；后续完整回归已显式启用sing-box原生检查。双语桌面/手机浏览器1/1通过来源提示、创建失败保留草稿、切换sing-box后一次创建成功（/tmp/palsproxy-h2-guard-browser.log，8123ms）。截图h2-compatibility-ui，已查看英文恢复提示、中文编辑提示并对照subscription-pair-create-demo-mobile，沿用Neutral/双P和表单间距。类型/构建与下载skill核对通过；本批唯一全站回归798/798，零失败零跳过（/tmp/palsproxy-h2-guard-full.log，474381ms），已显式启用sing-box原生配置检查。Agent未改，未重复其全包回归。原49/55、88.5%保持。

### Agent H2监听生命周期（2026-11-08）

为继续定位原probe VLESS/WS出口失败，在native_test.go增加仅测试侧的有界同步错误轨迹，记录拨号/读/写/TLS错误，不记录请求载荷或凭证。单独WS 100次通过（/tmp/palsproxy-probe-ws-diagnostic.log，3.470s），原完整协议矩阵50轮通过（/tmp/palsproxy-probe-matrix-diagnostic.log，24.854s）；不能据此认定原间歇故障根治。再做有界200轮，捕获另一项VLESS/H2监听阶段拒绝（/tmp/palsproxy-probe-matrix-stress.log，94.979s），不是WS出口阶段。

固定Xray transport/internet/http/hub.go与先前gRPC相同，在goroutine内绑定TCP/Unix，启动函数先返回成功；占用端口的确定性测试亦误报成功（/tmp/palsproxy-h2-bind-before.log）。现同步绑定并返回真实错误，保存socket供立即Close，即使Serve/ServeTLS尚未启动也释放端口。没有新增协议实现、重试、睡眠或放宽期限；TLS/Reality/H2数据处理保持。共享transport_listener_test.go覆盖gRPC与H2C占用端口拒绝及各30次立即关闭/重绑，连续20轮race通过（/tmp/palsproxy-h2-bind-fixed.log，1.802s）；正式探测矩阵50轮通过（/tmp/palsproxy-probe-matrix-h2-fixed.log，24.986s）。源码/原许可/哈希见LOCAL-PATCHES.md。

本批唯一Agent全包race通过（/tmp/palsproxy-h2-listener-agent-full.log，core172.555s、probe4.747s）。Linux amd64/arm64两平台CGO_ENABLED=0静态构建通过，file确认静态ELF；产物SHA-256见/tmp/palsproxy-h2-listener-builds.log。这里只证明编译，不声称Linux执行、tcp-brutal内核或公网验收。交付告知更新后本地构建通过（/tmp/palsproxy-h2-listener-artifacts.log）。前端与Worker业务无变更，沿用798/798回归及上批截图，不重复全站JS。告知308版本/190原文指纹核对一致，原三项缺失仍以非零报告。该服务端生命周期修复不能证明原WS出口间歇故障已解决，也不修复Mihomo客户端H2读写竞态；原49/55、88.5%保持。


### 2026-11-09 授权80/443公网批次

两个官方Mac客户端的VLESS WS和VLESS Reality 443均完成实际HTTPS出口、64KiB及UDP DNS；Reality错误UUID拒绝/正确身份恢复。SS 80及443首轮TCP通过，但切回443复测失败、外部UDP未通；Linux同机SS80 UDP通过，不能代替公网UDP。当前保留SS80与Reality443。在线/计量、暂停旧链接409及链接保留亦有真实证据；Surge只完成SS配置下载。完整矩阵与首次失败见[本批记录](records/2026-11-09-public-ports-acceptance.md)，不重写此前失败或扩大为全部协议通过。
