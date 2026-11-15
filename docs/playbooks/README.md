# 操作 Playbook 索引

所有分支共同遵循[项目目标与约束](../project-constraints.md)。先检查操作能否推进目标架构；旧手册的外置执行器步骤只描述测试或待迁移实现，不授予长期部署授权。

面向在本仓库工作的 coding agent 与维护者。先读根 [AGENTS.md](../../AGENTS.md) 和 [当前状态](../status.md)，再按任务读取下表对应流程；不用一次加载全部历史记录。这里是可重复执行的流程，`docs/records/` 是有时间、范围和结论的历史证据，两者不能互相替代。

| 当前要做什么 | Playbook | 完成的判断 |
| --- | --- | --- |
| 本地开发、专项测试、批量回归、页面对照 | [测试](testing.md) | 明确通过、失败、跳过及未覆盖范围 |
| 构建、迁移、上传秘密、部署或回退 Worker | [部署](deployment.md) | 目标身份正确，实际版本及代表性请求已验证 |
| 登录失败、订阅异常、后台不运行、CPU/网络故障 | [线上调试](production-debugging.md) | 有受控对照支撑根因，修复与副作用已验证 |
| Linux Agent、80/443、Mihomo/sing-box/Surge 联调 | [Agent 与客户端](agent-and-clients.md) | 真实传输、权限变化、在线与流量分别有证据 |
| 限时真实节点连接检查、执行器与公网隧道 | [探测执行器](probe-executor.md) | 正式任务终态且临时身份清理已确认 |
| D1、机器身份、用量队列恢复或登录策略恢复 | [备份与恢复](backup-and-recovery.md) | 新目标恢复验证通过，撤销记录没有复活 |
| 临时 API Key、秘密轮换、验收结束清理 | [凭证与清理](credentials-and-cleanup.md) | 服务端撤销和本地/远端残留均核对 |
| 发布材料、线上产物、依赖告知与验收交付 | [发布验收](release-verification.md) | 实际分发范围可追溯，缺口明确保留 |

## 开始前的共同规则

1. 写明本轮目标、环境、允许变更的对象和预算。复用会话内已明确的授权，不为常规步骤反复确认；新付费操作、扩大访问范围或新增携带凭证的公网传输路径不从旧授权推导。
2. 核对现场版本、配置、身份和资源状态。历史域名、容器、临时 Key、SSH 到期时间及测试结果都可能变化；不能复制旧记录后当作当前事实。
3. 使用现有工具和正式 API。公开 API skill 不授予 Cloudflare/SSH 管理权限；机器 API 不接受普通成员 Key 替代机器身份。忽略目录里的旧 helper 不是受维护入口，执行前检查其副作用。
4. 输出采用字段白名单：环境标识、版本、任务 ID、固定阶段/状态、时间、计数或摘要。不得输出秘密、完整订阅、连接配置、请求头、Cookie 或异常原文。
5. 遇到自动审批拒绝，保留原因并缩小范围；不能换路径间接完成被拒绝的同一动作。继续不受影响的工作；仍需用户决定时说明具体动作与原因。

## 已积累经验的查找入口

| 症状或经验 | 先读 | 原始证据 |
| --- | --- | --- |
| Worker 原生 fetch 存为对象方法后失败、204 目标契约、Cron 延迟 | [线上调试](production-debugging.md)、[探测](probe-executor.md) | [Free 探测验收](../records/2026-11-09-free-probe-acceptance.md) |
| 本地正常但外部 UDP 不通、系统 TUN 干扰、暂停后旧链接 | [Agent 与客户端](agent-and-clients.md) | [公网端口验收](../records/2026-11-09-public-ports-acceptance.md) |
| GitHub 回调回到绑定页、实际 Owner 登录 | [线上调试](production-debugging.md) | [部署及认证经过](../deployment.md)、[GitHub 适配器](../../apps/worker/src/adapters/github.ts) |
| 本地快照、旧撤销凭证拒绝、用量队列重放 | [备份与恢复](backup-and-recovery.md) | [备份验证范围](../local-backup.md) |
| 线上 JS 与本地包一致，但远端 WASM 未核对 | [发布验收](release-verification.md) | [产物来源](../third-party-sources/release-artifact-provenance.json) |

## 如何沉淀新经验

完成一个业务/诊断批次后，在 `docs/records/YYYY-MM-DD-主题.md` 记录：目标与授权范围、实际版本/环境、脱敏复现步骤、预期与实际、受控对照、根因证据、修复、定向验证、清理与剩余缺口。同批次追加原记录，不为每个小改动单独建文档。

只有确认可复用的结论才提炼到对应 playbook，并链接原记录；未验证推测标记为推测。当前实现变化同步 `docs/status.md`，长期取舍进入 `docs/decisions/`。修改入口或命令时核对调用方和下载 skill 的显式打包清单。私人路径、临时地址和凭证留在 Git 忽略的私有工作目录，不复制进 playbook。

验证文档时检查相对链接、实际命令入口和打包内容；纯文档改动无需启动完整业务回归。只有改变运行逻辑或出现新风险时才扩大验证。
