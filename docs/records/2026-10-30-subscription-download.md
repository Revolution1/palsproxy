# 真实订阅下载与页面验证

alpha.10 提供 48 项 API 操作，新增领取私密链接与下载；client_targets=[clash-meta]。独立只读身份由 SourceReader 复用实时来源权限，下载准入事务检查订阅当前 token/revision/status 与成员状态。管理服务仍只接受会话/API Key，写事务同时有运行时防护。

验证结果：95 项默认测试通过，0 失败/跳过；类型检查、前端构建和 Worker dry-run 通过。新增测试覆盖真实 workerd GET、HEAD 不占位、条件/Range 不绕过、未登录正常下载、暂停/重置/停用、跨来源只读边界、下载身份不能写、提交前重置原子拒绝、分享撤销、IP 满额和伪造 IP、私密链接 scope。

官方二进制来自 https://github.com/MetaCubeX/mihomo/releases/tag/v1.19.33 。darwin-arm64 gzip 的 SHA-256 与 GitHub release API digest 一致：060b64b0f2c9a310831db0fe4adb2878de67bfa606c311813c1f13966aa504b6。只运行 -v/-h/-t，没有启动代理、更改系统网络或连接虚构上游。

显式集成验证：`PALSPROXY_MIHOMO_BIN=/tmp/palsproxy-mihomo node --test apps/worker/test/integration/subscription-client.ts` 通过。测试从真实 Worker 创建来源、订阅并下载 YAML；完整 SS/Trojan 配置和名额裁剪后配置均通过原生内核 -t。临时文件权限 0600，结束后删除；二进制没有加入仓库。

8788 本地浏览器完成一次创建“浏览器测试 · 日常订阅”、复制链接、改为固定节点、暂停和恢复。实际下载返回 200/no-store，1 个节点，原生 Mihomo 校验通过；页面暂停后下载返回 404。已恢复订阅供预览。中文和英文详情、日期及操作文案已检查，截图未显示凭证。

本地预览仍使用 /tmp/palsproxy-auth-browser；为避免凭证进入请求日志，以 --log-level warn 重启，数据库、账号和加密密钥保留。未部署云环境。真实代理流量、自建节点 Agent、更多协议、模板/脚本和分享使用统计仍待实现，完整初版目标未完成。

Go 抓取 Agent 回归：`PALSPROXY_TEST_WORKER=1 go test -race -count=1 ./...` 通过，含真实 Worker → Go → TLS 上游联调。它仍是受控订阅抓取服务，不代表自建代理内核 Agent 已完成。
