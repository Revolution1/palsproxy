# 限时探测执行器 Playbook

2026-11-11边界更新：本手册外置执行器与临时隧道仅用于明确授权的测试/诊断，不构成长期开设中央服务的方案。生产中央探测须按[Cloudflare原生约束](../project-constraints.md)重新审计实现位置；合法节点本地检查不等于允许向Agent转移任意中央职责。

用于验证正式面板 → Agent 临时身份 → 后台派发 → HTTPS 执行器 → 结果与清理的完整链路。契约先读 [Agent API 用法](../agent-usage.md)，运行命令见 [Agent README](../../apps/agent/README.md) 的 probe-serve；案例见 [Free 探测验收](../records/2026-11-09-free-probe-acceptance.md)。

## 边界与配置

确认节点、固定目标、预算、到期和传输路径属于本轮授权。历史“一次限时验收”不是未来无限复用授权；新增公网路径携带凭证时应有明确范围。已授权范围内的常规任务不反复询问。

执行器使用独立服务令牌，与用户 API Key、机器令牌及日常成员凭证分离。注册表仅允许本轮节点和固定目标。SS2022 检查保持关闭，不向执行器发送其服务端共享密钥。配置与令牌放私有目录，秘密以受控输入传递。

`probe-serve --config <私有配置文件> --listen 127.0.0.1:9791` 仅监听环回。公开入口使用正常 TLS 和独立认证；Quick Tunnel 域名随机且临时，不能沿用旧地址。核对 cloudflared 官方来源和摘要，先证明匿名请求 401，再发送授权数据。确认节点/目标白名单拒绝、额外字段拒绝与未知回执读取不会触发流量。

配置固定 HTTPS 204 目标，例如 `https://cp.cloudflare.com/generate_204`；预先核对当次响应和公共 IP，按执行器的主机/IP 绑定要求注册。不要从本地 TUN 假地址推导公共绑定，不跟随未知重定向。`PROBE_DAILY_LIMIT` 使用批准的上限；历史验收上限为 12/日，不能自动提高。

Worker 配置使用 `PROBE_TARGET_URL`、`PROBE_EXECUTOR_URL` 与 Secret `PROBE_EXECUTOR_TOKEN`。记录本轮变更前的开关与 Cron，按 [部署](deployment.md) 验证实际生效配置。

## 正式生命周期

1. 读取实时 enabled、机器授权及当前 node_revision。通过 `POST /api/v1/machines/{id}/nodes/{nodeId}/probes` 提交新的 request_id(UUID) 与 node_revision；过期版本应 409。
2. 等待 Agent 安装临时身份并 ACK ready，由正式定时派发领取租约。普通用户 Key 不可伪造 Agent ACK 或结果，不通过改 DB/手动造回执绕过后台。
3. 读取原任务，核对 listener、handshake、egress、latency 与 sampled_at。`succeeded` 后仍需 `cleanup_pending=false`；失败和取消也要等待清理确认。
4. 对同一 request_id 重试原请求，确认原结果且任务数量不变；丢响应/未知结果应查询原任务或恢复原回执，不能换 ID 发新探测。执行器持久回执查询本身不启动流量。
5. 单独创建取消用例，读取 cancelled 且清理完成。保留失败尝试与原因，不将 unknown 解释为通过。

ready 等待先查计划、租约与过期时间；Cron 有传播延迟，流程见 [线上调试](production-debugging.md)。单次 Free 成功不能说明持续 CPU 保证。节点 probe 只证明指定时间/目标路径，不能替代所有协议、入口或健康层级。

## 撤销与验收结束

停止接收新任务，核对本轮全部任务终态及 cleanup_pending=false。恢复原计划/禁用开关，删除独立服务 Secret 并通过供应商 API 核对其名字已不存在，原有秘密仍在。停止并移除本轮执行器/隧道，删除本地与远端明文令牌、临时身份配置；保留脱敏结果与必要回执证据。检查已保存的历史结果仍可读取、当前功能开关符合基线。详见 [凭证与清理](credentials-and-cleanup.md)。
