# 初版本地验收核对

> 本记录的完成判断已由后续[逐页审计](2026-11-02-page-by-page-design-audit.md)修正。现有证据保留为已实现路径的测试记录，完整定稿交付仍有缺口。

本表按 implementation-plan.md 的切片和用户操作整理。集中复验的默认回归为 183 项通过。本表区分本地开发测试、外部环境验收及后续产品扩展。当前线程的“完成初版前后端还有 agent 端的本地开发测试”已完成；线上发布与完整协议矩阵仍保留原计划。

## 最新集中复验

在当前代码、0036 迁移和前端构建上完成以下检查，均通过。

| 检查 | 本轮结果 |
| --- | --- |
| pnpm check / pnpm test / pnpm build | 类型检查、183 项默认回归、静态页面构建通过 |
| PALSPROXY_TEST_WORKER=1 go test -race -count=1 ./... | 9 个 Go 包通过，包含真实受控抓取联调 |
| 原生客户端与 Agent 集中检查 | machine-agent、usage-agent、managed-agent、subscription-client、ss-client 共 5 项通过，无跳过，153.7 秒 |
| QuickJS 独立资源探针 | 完整父进程看门狗流程通过，含真实 workerd 与编排恢复检查；云端生产就绪仍未声明 |
| 保存到仓库的浏览器脚本 | slow-network、sharing-journey、invitation-entry 全部通过 |
| DNS API | 经本地代理真实解析 example.com A/AAAA，通过 |
| Wrangler 部署示例 dry-run | 识别 DB/ASSETS 和变量，gzip 525.33 KiB；未发生云端部署 |

DNS 成功记录现已补齐中英文手机浏览器验收。浏览器将真实请求分发到隔离 workerd，显示并逐项核对真实解析器返回的 A/AAAA 地址和 TTL，检查无横向溢出。已有浏览器失败证据继续保留。外部 GitHub 回调、Cloudflare 实际绑定/预算以及后续协议范围不能由此次本地复验推断完成。

## 本轮实际联调

在仓库根目录执行以下命令，全部 3 项通过，无跳过，耗时 138.5 秒。

```sh
PALSPROXY_MIHOMO_BIN=/tmp/palsproxy-mihomo node --test --test-concurrency=1 \
  apps/worker/test/integration/machine-agent.ts \
  apps/worker/test/integration/usage-agent.ts \
  apps/worker/test/integration/managed-agent.ts
```

本机 Mihomo 为已核验的 v1.19.33 darwin-arm64；其他环境须自行准备官方二进制并核验摘要。测试使用临时 D1、回环监听和生成的测试凭证。

| 用户操作 | 本轮验证到的行为 |
| --- | --- |
| 注册服务器 | 正式配对 API、同身份重试、本地身份保存、真实 Go control 心跳 |
| 查看系统资源 | 真实内存采样、首次 CPU 未知、资源历史 API 返回上报点 |
| 撤销服务器 | API 撤销后 Agent 退出，机器令牌未出现在输出中 |
| 为朋友运行节点 | 真实 managed CLI 加载 Trojan TCP+TLS，两名成员分别获得独立凭证并传输数据 |
| 查看用量 | 双成员流量分别累计，Mihomo 转发的 16 KiB 流量归属正确 |
| 撤销分享与重新分享 | 收回 Bob 后旧连接拒绝，Alice 仍可连接；重新分享生成新凭证，旧凭证持续拒绝 |
| 刷新客户端 | 原生 Mihomo 导入下载配置，拒绝未受信证书，显式测试 CA 后传输成功，刷新新凭证后恢复 |
| 机器彻底撤权 | 运行中的 managed 退出，原生客户端及直接测试客户端均无法继续连接 |
| 恢复用量队列 | 已确认批次的快照恢复后重新发送，数据库仍只有一个批次，精确字节数 9007199254740993/42 不重复计费 |

## 按初版切片索引证据

以下为需要持续维护的核对入口。各测试的断言覆盖范围应与具体需求共同阅读。

| 切片 | 当前本地证据入口 | 仍需区分的边界 |
| --- | --- | --- |
| 初始化 | setup.test.ts，初始化页面记录 | 真实 Cloudflare 绑定与线上初始化单独验收 |
| 身份与圈子 | auth.test.ts、circle.test.ts、operations.test.ts；固定账号页面登录记录 | GitHub 外部真实回调尚无实测，现有测试使用供应商夹具 |
| 来源与共享 | sources/remote-sources/distribution/source-usage 测试，Go 受控抓取联调 | 第三方请求 IP 预算不证明其代理在线设备数；更多协议输入仍需扩展 |
| 订阅闭环 | subscriptions/subscription-download/subscription-output 测试，慢网浏览器脚本，Mihomo 客户端矩阵 | 当前输出目标 clash-meta；其他客户端目标尚未实现 |
| 高级编排 | recipe/script/subscription-template/subscription-script 测试，QuickJS 独立资源探针记录，API Key 自动化测试 | 云端 CPU/内存预算需部署后验证；本地证据不能替代云端限额实测 |
| 自建节点 | 本轮三项联调，machine/node/presence/traffic/resource-history 测试和浏览器记录 | 首个实测组合 Trojan TCP+TLS；自动 DNS/ACME、更多协议和公网探测按后续阶段推进 |
| 成本与流量记录 | 来源、服务器和个人订阅 API 测试；中英文手机记录表单实测 | 元数据仅用于记录 |
| 发布准备 | local-backup.test.ts、用量快照恢复、slow-network.cjs、Wrangler dry-run | 云端绑定、就绪、真实 OAuth、依赖发布许可清单仍待对应发布验收 |

## 后续验收任务

- 对照当前真实页面逐项核对开放动作，保留成功/失败、语言与窄屏的证据。已有 API 成功测试不等于该页面成功分支已验收，DNS 成功与失败页面的证据已分别补齐。
- 继续核对需求文档与当前接口，发现实际功能缺口时补实现和回归，避免以历史演示充当完成证据。
- 完整协议与客户端目标仍以原产品需求为准，首个内测组合的通过不代表 Xboard 基线已全覆盖。

## 多成员页面验收补充

sharing-journey.cjs 已通过真实本地浏览器验收。Alice、Bob、Carol 分别使用独立上下文，Bob 从页面选择 Alice 分享的来源并一次创建订阅，实际下载成功；Carol 的列表与详情访问均受排除策略限制。Alice 使用摘要显示 Bob，同时不显示 Bob 的私人订阅名称。Alice 通过页面改为私有后，Bob 的原链接返回 409，订阅详情显示来源不可访问。测试结束退出全部会话。首次脚本把关闭使用摘要误当作关闭整个来源详情，修正定位后完整复跑通过。

分组扩权页面也已通过同一脚本验证。Owner 将 Carol 加入测试组后，Carol 仍无法读取 Alice 的来源；Alice 编辑页展示当前确认人数与新增待确认人数，点击确认并保存后 Carol 才能读取。Owner 将 Bob 移出后立即拒绝其读取。最后来源恢复私有，四个账号全部退出。

## 本地交付结论

核对依据为 implementation-plan.md 的 v0.1-01 至 v0.1-06，以及 v0.1-07 的本地打包、恢复、日志、成本和慢网检查。原计划明确首个自建节点阶段交付一个实测协议组合，当前组合为 Trojan TCP+TLS。完整 Xboard 协议/客户端基线仍为产品后续范围。

| 交付要求 | 权威证据 | 本地结果 |
| --- | --- | --- |
| 初始化与版本化存储 | 0036 及之前迁移、setup.test.ts 的并发/回滚/缺失存储断言、真实初始化页面记录 | 通过 |
| 认证、邀请与管理 | auth/circle/operations 测试，固定账号真实登录、四账号分享与邀请入口浏览器脚本 | 通过；GitHub 外部身份网络使用供应商夹具 |
| 私有来源、手动与 URL 输入、分组授权 | sources/remote-sources/distribution 测试，Go/Worker 受控抓取，分享扩权/撤销浏览器流程 | 通过 |
| 分发名额与秘密出口 | distribution/subscription-output/download 测试，原生完整和 IP 裁剪配置验证 | 通过；计数含义保持订阅请求 IP |
| 一次创建订阅、固定节点、稳定链接与记录 | subscriptions/template/script 测试，真实页面创建/修改/重置/暂停及成本记录证据 | 通过 |
| Agent-friendly API 与 skill | OpenAPI、capabilities、产品 skill、automation-journey 与撤权竞态测试 | 通过 |
| 模板与脚本 | 不可变版本、API 上传、本地 CLI、真实数据试运行、版本固定/升级，QuickJS 资源与并发探针 | 通过 |
| 自建 Agent 与监控 | Go 竞态、真实双成员传输/撤销、资源/流量/在线历史 API 和图表页面记录 | 通过 |
| 域名与外部证书 | 证书元数据与 TLS 测试，真实 DNS 成功/失败及手机页面 | 通过；自动签发和写入 DNS 为后续功能 |
| 工程化、双语与慢网 | pnpm check/test/build、字典覆盖断言、shadcn 组件页面、中英文手机及慢网浏览器脚本 | 通过 |
| 备份恢复与本地部署准备 | local-backup.test.ts、usage-agent 快照恢复、Wrangler dry-run、部署示例和说明 | 通过 |

人工预览入口为 http://127.0.0.1:8788/，固定账号见 test-accounts.md。预览数据库位于临时目录，清理后需按文档重建。真实数据和测试脚本使用范围已在各文档注明。

### 保留的外部验收与后续功能

- 真实 GitHub OAuth App 的外部登录回调。
- Cloudflare 实际账户绑定、域名、D1、部署版本与云端脚本/密码 CPU 预算。
- 更多节点协议、传输与客户端目标，以及自动 DNS 写入、证书签发/续期和公网探测。
- 对外发布前的项目许可证决定与完整依赖许可清单。

这些项目保持未完成状态。本地交付不把 dry-run 当作已部署，也不把当前协议矩阵当作完整产品协议支持。仓库尚未提交或推送。
