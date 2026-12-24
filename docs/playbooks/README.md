# 操作 Playbook 索引

所有分支共同遵循[项目目标与约束](../project-constraints.md)。先检查操作能否推进目标架构；旧手册的外置执行器步骤只描述测试或待迁移实现，不授予长期部署授权。

面向在本仓库工作的 coding agent 与维护者。先读根 [AGENTS.md](../../AGENTS.md)，再按任务读取下表对应流程。公开手册应能在全新检出中独立使用，不依赖本地状态和历史记录。

| 当前要做什么 | Playbook | 完成的判断 |
| --- | --- | --- |
| 本地开发、专项测试、批量回归、页面对照 | [测试](testing.md) | 明确通过、失败、跳过及未覆盖范围 |
| 上游发布版本和上线 | [版本与发布](../versioning.md#准备一次发布) → [生产分支](deployment.md#上游生产分支) | 主线检查通过，线上构建对应生产分支提交，面板和 Agent 分别匹配清单锁定的正式版 |
| 自托管构建、迁移、上传秘密、部署或回退 Worker | [部署](deployment.md#自托管部署) · [部署 Skill](../../skills/palsproxy-deploy/SKILL.md) | 目标身份正确，实际版本及代表性请求已验证 |
| 核验无仓库安装与自动补丁 | [本地验证](testing.md#安装与升级文档验证) · [隔离验收](release-verification.md#自托管安装与更新验收) | 分开记录打包、账号接入、手动升级、自动切流和恢复证据 |
| 登录失败、订阅异常、后台不运行、CPU/网络故障 | [线上调试](production-debugging.md) | 有受控对照支撑根因，修复与副作用已验证 |
| Linux Agent、80/443、Mihomo/sing-box/Surge 联调 | [Agent 与客户端](agent-and-clients.md) | 真实传输、权限变化、在线与流量分别有证据 |
| 限时真实节点连接检查、执行器与公网隧道 | [探测执行器](probe-executor.md) | 正式任务终态且临时身份清理已确认 |
| 从共用凭证升级自建订阅 | [存量订阅迁移](subscription-access-migration.md) | 保留链接，旧凭证拒绝，已确认独立计量 |
| D1、机器身份、用量队列恢复或登录策略恢复 | [备份与恢复](backup-and-recovery.md) | 新目标恢复验证通过，撤销记录没有复活 |
| 临时 API Key、秘密轮换、验收结束清理 | [凭证与清理](credentials-and-cleanup.md) | 服务端撤销和本地/远端残留均核对 |
| 发布材料、线上产物、依赖告知与验收交付 | [发布验收](release-verification.md) | 实际分发范围可追溯，缺口明确保留 |

## 开始前的共同规则

1. 写明本轮目标、环境、允许变更的对象和预算。复用会话内已明确的授权，不为常规步骤反复确认；新付费操作、扩大访问范围或新增携带凭证的公网传输路径不从旧授权推导。
2. 核对现场版本、配置、身份和资源状态。历史域名、容器、临时 Key、SSH 到期时间及测试结果都可能变化；不能复制旧记录后当作当前事实。
3. 使用现有工具和正式 API。公开 API skill 不授予 Cloudflare/SSH 管理权限；机器 API 不接受普通成员 Key 替代机器身份。忽略目录里的旧 helper 不是受维护入口，执行前检查其副作用。
4. 公开示例只用合成数据。环境标识、任务 ID 和精确运行时间仅在本地排查确有需要时保留。不得输出秘密、完整订阅、连接配置、请求头、Cookie 或异常原文。
5. 遇到自动审批拒绝，保留原因并缩小范围；不能换路径间接完成被拒绝的同一动作。继续不受影响的工作；仍需用户决定时说明具体动作与原因。

## 已积累经验的查找入口

| 症状或经验 | 先读 | 原始证据 |
| --- | --- | --- |
| Agent 日志查询慢、升级等待或暂停 | [日志与升级排查](agent-and-clients.md#日志查询和逐台升级)、[升级状态](../versioning.md#查看逐台升级进度) | 逐台升级与测速 |
| Worker 原生 fetch 存为对象方法后失败、204 目标契约、Cron 延迟 | [线上调试](production-debugging.md)、[探测](probe-executor.md) | Free 探测验收 |
| 本地正常但外部 UDP 不通、系统 TUN 干扰、暂停后旧链接 | [Agent 与客户端](agent-and-clients.md) | 公网端口验收 |
| GitHub 回调回到绑定页、实际 Owner 登录 | [线上调试](production-debugging.md) | [部署及认证经过](../deployment.md)、[GitHub 适配器](../../apps/worker/src/adapters/github.ts) |
| 本地快照、旧撤销凭证拒绝、用量队列重放 | [备份与恢复](backup-and-recovery.md) | [备份验证范围](../local-backup.md) |
| 线上 JS 与本地包一致，但远端 WASM 未核对 | [发布验收](release-verification.md) | [产物来源](../third-party-sources/release-artifact-provenance.json) |

## 如何沉淀新经验

完成一个业务或诊断批次后，在本地忽略目录 `docs/records/` 按批次记录必要的脱敏证据、清理结果和剩余缺口。本地进度更新到 `docs/status.md`。不要把原始日志、凭据或用户配置写入记录。

只把验证过的通用步骤、判断方法和结论写入对应 playbook，长期取舍写入 `docs/decisions/`。引用已跟踪的公开文档或测试，禁止链接、嵌入或复制本地记录和截图。修改入口或命令时核对调用方和下载 skill 的显式打包清单，执行[提交前检查](../development.md#提交前检查)。

验证文档时检查相对链接、实际命令入口和打包内容；纯文档改动无需启动完整业务回归。只有改变运行逻辑或出现新风险时才扩大验证。
