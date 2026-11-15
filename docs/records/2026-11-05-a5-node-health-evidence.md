# 节点分层健康证据

新增节点概览健康区与 GET /api/v1/machines/{id}/nodes/{nodeId}/health，区分控制通信、配置版本、代理进程、域名解析、上报证书、公网监听、协议认证及代理出口。页面先提供当前配置状态与流量曲线，再查看证据明细，链接到服务器接入及节点连接/证书处理位置。

共享契约中的 nodeHealthEvidence 是单一状态规则。后端在同一带身份 guard 的批次读取当前服务器、节点封存版本和在线/证书快照；数据库查询内重查 Key scope/resource policy 与所有权，不将分享权限当运维权限。响应只有层级状态、时间和版本标识，不返回成员、连接配置或凭证。

控制/配置/进程使用心跳接收与采样时效；证书还要求 boot、序号、已应用/期望版本与节点版本一致。过期、未来时间、版本变更与缺失数据不会变成成功。暂停仅表示维护意图；归档不再声明当前健康。已有证书在观测有效期内自然过期时显示 attention，结果仍可读取到观测时效终点，避免立即将已知失败误归为整体过期。

页面仅做证据呈现，使用共享 API、QueryView、shadcn Button/Badge/tooltip。读取失败隐藏旧卡片，停留到 valid_until 后不再显示旧“已上报”；刷新读取存储数据，不启动网络探测。没有独立监听、协议握手或出口数据，公网三个层及未保存解析结果的 DNS 层保持 unverified，整体最多 partial，不伪造演示数据里的正常状态。

已对照演示及真实节点概览的中英桌面/手机截图。保留 Neutral 和共享双 P，监控曲线移回健康明细前，明确卡片间距和恢复入口。截图目录 /Users/revol/Documents/Codex/2026-10-29/wo：node-health-{zh-CN,en}.png、node-detail-demo-{zh-CN,en}.png。浏览器覆盖八层呈现、错误隐藏与重试、过期、连接页深链接，以及原有节点暂停/恢复/编辑/归档流程。

这是既有证据的完整呈现，未完成独立受限探测器、自动 DNS 写入/冲突处理、ACME 签发/部署/续期、完整协议组合；A5 和 A0–A8 全计划仍未完成。无数据库迁移、无人工预览数据变更、无部署。最终验证结果见下。

最终验证：pnpm check / build 通过（/tmp/palsproxy-health-check.log、/tmp/palsproxy-health-build.log）；完整回归 414 项通过，0 失败/跳过（/tmp/palsproxy-health-tests.log）。末尾补 DNS 未验证证据层和页面顺序后，两项专项重新通过（/tmp/palsproxy-health-focused-final.log），最终中英桌面/手机浏览器通过（/tmp/palsproxy-health-browser-verified.log）。此前节点详情完整生命周期及演示截图对照通过（/tmp/palsproxy-health-browser.log）；最终截图再次查看，八层卡片不溢出。


2026-11-06 A5.6受控探测执行核心。新增Agent probe命令，私有注册表固定节点身份/修订、认证参数、15分钟内有效期与HTTPS 204目标，调用者只能指定已登记节点及attempt UUID。HTTP CONNECT与SOCKS5通过Go标准http.Transport执行真实认证隧道，分别记录监听/握手/出口，失败不输出成功耗时。节点和出口均一次解析、检查全部A/AAAA且固定实际拨号地址，TLS校验保留原名称；公共IP边界从已有fetcher提取publicnet复用，环境代理不参与。8秒总超时、8KiB响应/头部限制、拒绝重定向与非204/编码响应。复用privatedb+bbolt保存请求摘要及安全结果、每节点60秒冷却和每天最多1000次的运营配置上限，先原子预留再发请求；相同attempt恢复原结果，参数冲突拒绝，中断结果保持unknown，不自动重复外部操作。重启与并发恢复、HTTP/SOCKS真实认证出口、错误认证、不受信任TLS、混合私网DNS、重定向/过大响应已测试，race定向probe/fetcher/命令包通过（/tmp/palsproxy-probe-engine-tests-final.log）。本批没有面板改动，暂无新页面截图。此为执行核心，Worker派发/授权与结果持久回传、服务器端专用受限探测身份、探测流量独立统计及其余协议仍待接通；注册表有效期只限制执行器发起，不等于服务器自动撤销凭证。不得宣称公网健康或A5.6完成。整体47/55、九批等权84.1%保持。


2026-11-06 A5.6节点端探测身份批次。新增probeidentity共享内部契约，SOCKS配置的probe对象与members分开，验证唯一临时身份、独立用户名/密码、固定公共IP:443及不超过15分钟的有效期。节点配置解析与Fleet传递到SOCKS运行层，过期身份不阻止普通成员配置；仅有效探测身份也可运行，不制造普通成员。服务端命令前拒绝域名/其他IP/其他端口和UDP，转发前再次检查有效期并原子占用一次连接；连接期限为8秒与凭证到期中较早值，单方向最大64KiB。memberProxyCounter对探测身份不计在线成员，普通Usage排除探测记录，ProbeUsage按独立Epoch/修订提供探测字节快照，持久汇聚尚待接。SOCKS原实现提前写成功，首轮测试暴露错误成功回执；改用现成sing LazyConn，仅在目标连接成立后确认，失败返回SOCKS错误。目标拒绝用例同时断言未发生外部拨号，不能把原提前成功回执解释为已经连接被禁目标。定向race协议与配置/执行器通过（/tmp/palsproxy-probe-identity-focused.log、/tmp/palsproxy-probe-identity-final.log），Agent常规全包go test ./...通过（/tmp/palsproxy-probe-agent-full.log，core32.319s）；追加活动连接到期关闭及字节上限race通过（/tmp/palsproxy-probe-expiry-final.log，2.023s）。扩大的全core -race未通过：sing-shadowsocks v0.2.7 service.go Close/writeResponse竞态，及Xray v1.260327.0 VLESS outbound.go:288 checkptr；见/tmp/palsproxy-probe-identity-tests.log，需按独立协议路径复现修复，尚未判定与本批改动的因果。HTTP及其他协议的服务端探测身份、Worker派发授权/任务及结果回传、探测流量持久化与页面仍待完成。无前端改动，本批不重跑Web全回归。A5.6/A5.7保持部分完成，47/55、九批等权84.1%。


2026-11-06 A5.7依赖并发修复。Shadowsocks 2022 TCP关闭竞态在独立测试复现；VLESS Vision的checkptr亦单独复现（原TestVLESS筛选无用例，已改为TestUUIDTLSMembers/vless/xtls-rprx-vision/tcp）。源码核对sing-shadowsocks v0.2.7 Reader/Writer均无Close，原Close读取lazy writer没有清理作用却产生竞态，最小修改为关闭实际连接。进一步复验暴露Xray PacketConnWrapper缓存读写/关闭竞态，修复缓存所有权、停止信号、读取消与迟到缓冲释放。VLESS入/出站用unsafe.Pointer和unsafe.Add保留分配归属，并验证TLS反射字段类型。为保留现有协议组合，项目内保存原版本两个模块源码和许可证，仅四个源文件与校验过的原模块不同；go.mod本地replace、来源校验值及补丁SHA-256见apps/agent/third_party/LOCAL-PATCHES.md。目标TCP/UDP/Vision race通过（/tmp/palsproxy-protocol-race-patched.log，13.870s），最终Agent全包go test -race ./...通过（/tmp/palsproxy-agent-race-full.log，core32.568s），未关闭race/checkptr或删减用例。无Web业务和页面变更，未重跑Web全回归。此前三项已观察依赖问题关闭，原协议矩阵、受控探测与公网验证仍待完成，47/55、九批等权84.1%保持。


2026-11-07 A5.6动态探测身份生命周期。Runtime/Fleet新增按当前节点修订安装、撤销、采样和确认接口，认证仍复用sing Authenticator；额外身份独立存储，不重载监听器、不改变普通成员计量epoch。并发相同请求保持已消耗/撤销状态，同ID或用户名变更参数拒绝；时间等值比较支持跨序列化重试。撤销取消正在使用的探测连接，普通成员连接持续可用。统计确认要求已撤销/过期、连接已结束且累计计数完全一致，随后移除凭证与样本并保留24小时去重标记，迟到安装被拒；未确认样本最多100、去重记录最多2000，满额显式拒绝，不丢未确认用量。新增真实SOCKS长连接测试覆盖并发安装、旧修订拒绝、重复/变更请求、实时撤销、成员连接/epoch连续、精确确认与迟到重放。整core race途中捕获AnyTLS Stream.dieErr读写竞态，按固定v0.0.11保存原许可证源码，仅给关闭错误状态加RWMutex，补丁来源和SHA-256已记LOCAL-PATCHES。相关两个生命周期连续10轮通过（/tmp/palsproxy-probe-dynamic-repeat.log，2.118s），最终Agent go test -race ./...通过（/tmp/palsproxy-probe-registry-agent-final.log，core32.816s），此前失败日志保留。Worker任务持久化/Agent轮询与派发、结果回传和页面尚待接通；本批提供运行层能力，未宣称已可在面板操作。HTTP等其他协议的服务端专用身份仍待完成。无前端变化，未重跑Web完整回归。原计划47/55、九批等权84.1%保持。


2026-11-07 A5.6持久任务与Agent交互批次。0116保存探测请求、加密临时身份、固定目标、节点/机器版本、创建Key与审计关联；用户API支持创建/历史/单项/取消，创建202只表示等待安装。同request_id并发重试保留原身份，数据库UTC日预算原子准入，单节点等待清理与60秒冷却分开，预算耗尽429；机器修订绑定使暂停/恢复不能复活旧任务。Agent接口最后复核机器、节点、Key和目标授权，失效状态持久转为取消并清空密文，权限恢复不复活；解密后再次复核再返回身份。公开接口只返回安全元数据。Agent managed同步接动态安装/撤销与带request_id回执，8秒单轮预算，正常探测失败不重载普通节点，机器身份拒绝沿用停机边界。运行层终态标记确保字节计数停止后才提交，服务端确认后才清理本地样本；known参数允许Agent查询已完成的本地待确认任务，覆盖服务端已保存但回执丢失的恢复。公共JSON请求/严格解码提取为control共用模块，OpenAPI及双语审计标签同步。Worker组合10/10通过（/tmp/palsproxy-probe-task-batch.log，12937ms），最终任务权限/预算/回执绑定4/4通过（/tmp/palsproxy-probe-tasks-final.log，13140ms）；Go control/managed/core race通过（/tmp/palsproxy-probe-poll-agent.log，core33.135s），最终带请求ID的真实长连接/丢回执恢复通过（/tmp/palsproxy-probe-receipt-final.log，1.861s）。类型检查与构建通过。默认配置关闭，本批未派发外部网络探测、未新增页面；执行器派发/结果回传和节点页展示、其他协议服务端身份继续待办，A5.6未关闭。原计划47/55、九批等权84.1%。
