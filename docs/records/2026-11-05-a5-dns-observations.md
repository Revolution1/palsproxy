# DNS 检查结果保存与版本失效

节点连接页的检查结果从一次性网页状态改为服务端保存的只读观测。POST 检查节点已保存地址并写入最新结果，GET 同一路径读取；刷新网页、API 和健康页读取同一份证据。没有新增任意 host 测试入口，也没有增加 DNS 写入能力。

0065_node_dns_observations 为每个节点保留最后一次结果和开始时间，记录绑定节点配置版本。保存时在同一身份 guard 批次复核所有权、Key 当前 machines:read scope/服务器范围、节点未归档及当前 sealed 配置版本。检查期间改配置或撤权不能留下可冒充当前的结果；并发较旧请求晚完成不会覆盖较新结果，新配置版本优先。域名/IP 和 DNS 记录是所有者可读的安全观测投影，不保存凭证、客户端 IP 或原始连接配置。

共享 nodeDNSObservation 根据版本和时间给出 never/current/stale/configuration_changed/not_applicable。正向记录取最短 TTL、上限五分钟；无记录/解析错误的一分钟是产品观测窗口，不冒称 DNS 负缓存 TTL。直接 IP 不执行 DNS 查找。记录解析成功不表示目标地址符合预期，也不等于监听、TLS 或协议出口可用；错误 AAAA 与预期地址匹配仍需后续绑定及诊断。

连接页用 QueryView 保留加载/错误恢复，检查成功后重新读取保存结果。旧版本结果保留供查看，但用组件库 Alert 明确标记；没有把旧结果继续显示为当前。读取失败隐藏旧数据。节点健康层读取同一持久结果，变更/过期不沿用已上报；直接 IP 标为不适用。证书说明同步纠正，避免仍称 DNS 查询完全未接入。

验证覆盖空表升级保留原节点、TTL/未来时间/版本变化、并发顺序、权限撤销、归档后提交拒绝、GET/POST OpenAPI 并存。中英浏览器从保存结果刷新、时钟过期、通过正式节点 API 改地址、旧版本提示，到正式 POST IP 检查、刷新保留、503 隐藏/恢复及健康层状态均验证。初始域名解析为受控 resolver fixture，未声称完成真实外部 DNS/证书环境验收。

截图位于 /Users/revol/Documents/Codex/2026-10-29/wo：dns-observation-changed-{zh-CN,en}.png、dns-observation-{zh-CN,en}.png；与已有 node-detail-demo-{zh-CN,en}.png 的连接/健康入口对照。保持共享品牌和 Neutral，过期/版本变化使用标准提示框。没有对人工预览数据库执行迁移，没有提交或部署。

尚未完成受限 DNS 凭证、DNS 写入及外部修改冲突、预期地址核验、CA staging/部署/续期、独立协议探测及完整组合矩阵。A5 及 A0–A8 全计划仍未关闭。最终验证结果见下。

最终验证：pnpm check 与 build 通过（/tmp/palsproxy-dns-observation-check.log、/tmp/palsproxy-dns-observation-build.log）；完整 pnpm test 416 项通过，0 失败/跳过（/tmp/palsproxy-dns-observation-tests.log）。末尾空结果 TTL 回退、提示框和证书说明调整后，最终 5 项专项通过（/tmp/palsproxy-dns-observation-focused-verified.log），中英浏览器和健康联动断言通过（/tmp/palsproxy-dns-observation-browser-verified.log），最终手机/桌面截图已复核。初次浏览器失败是测试使用了不存在的通用重试文案，已按实际“重新检查 / Check again”修正并完整复跑。
