# 80/443 公网节点批次验收

2026-11-09（Asia/Shanghai）。用户明确表示已停原Caddy并授权使用80/443，暂不购买Workers Paid；本批保持SCRIPT_EXECUTION_ENABLED=false，不部署Worker、不修改业务代码、不新增依赖、不重复全站回归。正式版本仍e5906b1c-1e04-4c14-88c9-22a3f3e8d03e；原49/55、88.5%保持。

## 环境与授权

预检80/443 TCP/UDP均空闲；原五个sub2api/Caddy/Postgres/Redis/Watchtower容器均已停止，测试Agent的--rm容器已不存在。未替用户重启或更改这些服务。复用保留的state-v2身份及用量数据库，正式机器凭证继续正常配对；没有修改D1或注入身份。Agent二进制和镜像沿用之前核验的版本，非root、只读根目录、cap-drop ALL、no-new-privileges、0.5CPU/384MiB；仅项目目录可写。临时Linux Mihomo仅监听127.0.0.1:35401/35402，已关闭。

最终运行映射：80 TCP/UDP→SS内部53381，443 TCP/UDP→VLESS Reality内部53382。节点公开端口与内部监听端口分别记录，现有机器id ee67f001-7f44-4b9e-bcec-2d6c7bd9e694，SS节点e9180f21-1c41-432a-84cc-324ec09b4ef7，VLESS节点58c96ff8-6013-4630-991b-ecd57ffb9921。最终desired/applied均9、core running。原Caddy等服务保持用户停止状态。

## 真实客户端矩阵

| 协议/入口 | 客户端 | HTTPS出口及64KiB下载 | UDP DNS | 结论 |
| --- | --- | --- | --- | --- |
| SS AES-256-GCM / 443（首轮） | Mac Mihomo v1.19.33、sing-box v1.14.4 | 两者通过，出口5.223.87.185 | 两者超时 | 首轮TCP通过，不能声明稳定全通 |
| SS / 80 | 同上 | 两者通过 | 两者超时；本机上游代理对照仍超时 | 保留外部UDP路径问题 |
| SS / 443，显式物理网卡en7 | 同上 | Mihomo HTTPS通过但下载超时（5513/65536字节）；sing-box通过 | 未全部完成/超时 | 保留物理网络差异 |
| SS / 443（切回复测） | 同上 | 两者SSL_ERROR_SYSCALL | 未继续 | 不覆盖首轮成功，按不稳定保留 |
| SS / 80 | Linux官方Mihomo v1.19.33 | 65536字节通过 | transaction1234、rcode0、2答案 | 同机代理/UDP链路通过，不替代外部UDP路径 |
| VLESS security=none / WS / 443 | 两个Mac官方客户端 | 两者通过 | 两者通过、2答案 | 真实公网TCP及TCP承载UDP通过；不是公开CA TLS证明 |
| VLESS Reality / TCP / 443 | 两个Mac官方客户端 | 两者通过 | 两者通过、2答案 | 当前保留供手动测试的443入口 |

均使用正式API生成的订阅和独立成员身份，没有DIRECT回退。Reality保持公钥认证与原TLS相关校验，未设置skip-cert-verify/insecure；server_name与reality_target为www.cloudflare.com及www.cloudflare.com:443，不需要创建本项目域名或上传证书。此路径不能代替ACME/DNS签发、续期验收。Surge无可用原生客户端，只验收其正式配置下载。

错误的Reality UUID：两个客户端均拒绝；同一客户端reload正确配置后，HTTPS trace恢复测试机出口，排除仅凭网络失败判定授权拒绝。记录work/deploy/public-reality-auth-results.json。

## 在线、计量、暂停与链接

VLESS WS持续下载49152字节时，正式presence=current从active_ips=0更新为1；传输完成后另一次current快照为0。记录采用采样时间，不把有item等同在线，也不把unavailable/stale计为0。正式用量按reported_epoch_high_watermarks读取：最终采样时VLESS上传5431/下载356477、SS上传20559/下载905520字节；为观测累计口径，不冒称月流量或应用净载荷。

正式API暂停VLESS节点后，两个原默认链接下载均返回409 subscription_required_source，未发出旧配置。随后同一VLESS节点从WS/none改为Reality/TCP，继续服务端生成及加密保管Reality密钥，恢复节点及订阅，正式ACK9。订阅改名为Reality并固定选择VLESS节点，原链接身份保持不变；Surge订阅显式固定选择支持的SS节点，正式下载200/704字节，没有静默删除不支持协议。两份Reality订阅id：a077cee2-de82-4962-9afe-0e03843b1b59、1cb177eb-97c8-464a-8681-ea371d6b49d5，私密URL不写入文档。

原节点不允许直接更换协议，API正确拒绝400；测试随后依产品约束新建VLESS节点。第一次容器将root私有父目录整个挂载到非root进程而无法访问二进制，已改为只读挂载单个已核验文件，未放宽目录权限。Linux DNS的最初Bash诊断用dd bs=1分次读取，导致丢弃UDP报文余下内容并超时；修正为一次读取完整数据报后，直连与代理DNS均通过，保留第一次错误探针而不把它当产品故障。

## 证据和剩余范围

主要私密记录均在Git忽略、0600的work/deploy：public-native-80-default-results.json、public-native-443-physical-results.json、public-native-443-final-results.json、public-native-vless-ws-443-results.json、public-native-vless-reality-443-results.json、public-presence-acceptance.json、public-vless-pause-results.json、public-ports-final.json。首轮443发生在部分结果字段补录前；其失败阶段为udp-dns，HTTPS出口和下载断言均已在此前通过，不把整条记录误称全绿。现场Linux DNS和容器清理结果已观察，不伪造并不存在的原生Surge运行证据。

只进行真实资源/API/客户端/Agent及负向权限验收；源码、依赖和产物均未改，沿用上批810通过/0失败/2跳过、类型/构建基线，不重新跑完整JS/Go或部署。测试客户端全部退出，仅palsproxy-test-managed保留；临时Key未扩权，原一日期限与最终撤销约定保持。没有升级套餐、开启脚本、修改防火墙/内核或恢复原服务。

尚未关闭：SS外部UDP路径及切回443的失败根因、Surge原生、原剩余协议/运行能力矩阵、部署探测执行器/SS2022安全身份、真实DNS/ACME与许可缺口。正常控制心跳不代表所有这些路径成功。
