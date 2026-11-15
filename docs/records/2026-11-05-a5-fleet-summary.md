# 自建服务器总览

从用户视角，列表上方需要回答“我管理多少服务器、配置多少节点、有多少已知在线成员、这个月收到多少用量”。新增独立总览卡片与 GET /api/v1/machines/summary，覆盖全部授权服务器，不跟随名称筛选或清单分页变化。服务器控制连接和配置节点数均不冒充代理可用性，完整分层健康仍在 A5。

MachineFleetRepository 在同一带身份 guard 的 D1 batch 读取目录观察和汇总用量，所有者与 API Key 的当前 scope/resource policy 在查询内重新约束。没有按每台服务器发接口请求。只读取在线判断所需的快照头和仍有效的成员 ID，复用 presenceState 与 machineConnectionState；对外只返回去重人数与覆盖率，不泄露成员身份或 IP。暂停、归档、非当前节点版本及失效成员不计入已知在线。

用量复用既有 32 位分段求和，BigInt 合并后以字符串返回。按 UTC 本月接收到的去重批次增量统计，包含补报及归档历史；同 batch_id 在两台机器分别计一次，空批次也能与没有上报区分。不会将跨页数据遗漏或超安全整数转成浮点数。

页面使用独立可刷新卡片、工具提示和观察时间，观测过期后隐藏控制已连接及已知在线人数，提示重新读取；没有在线有效覆盖、没有用量上报均显示未知而非虚构零值。读取错误隐藏旧统计；切换列表筛选不影响全局总览。修正首轮渲染时 UI 时钟早于刚收到快照的短暂误报过期，以及标题/数字被旧全局样式覆盖的问题。Neutral 与共享品牌不变。

验证包括 55 台服务器跨页统计、跨两服务器同成员去重、暂停排除、未来/90 秒过期边界、UTC 接收窗口、重复批次、超过 int64 的合计、所有者隔离及缓存 Key 的授权撤销。浏览器覆盖中英桌面/手机、筛选不影响统计、503 隐藏与恢复、停留过期及监控曲线。具体最终结果见文末。

对照截图：/Users/revol/Documents/Codex/2026-10-29/wo/machine-filters-{zh-CN,en}.png、machine-list-monitor-{zh-CN,en}.png；演示对照 machine-monitor-demo-{desktop,mobile}.png。真实“已配置节点”不沿用演示未实现健康判断的“可用节点”。完整健康、DNS/证书写入与协议组合继续，D19/A5 和 A0–A8 全计划未关闭。无迁移、无修改人工预览数据、无提交或部署。

最终结果：pnpm check 与 pnpm build 通过（/tmp/palsproxy-fleet-check.log、/tmp/palsproxy-fleet-build.log）；完整 pnpm test 412 项通过，0 失败/跳过（/tmp/palsproxy-fleet-tests.log）。完整回归启动后补充的月度/暂停/Key 用量断言经最终专项复验通过（/tmp/palsproxy-fleet-focused-verified.log）；末尾页面字体及首屏时钟修正后中英浏览器通过（/tmp/palsproxy-fleet-browser-verified.log）。最终桌面和手机截图已查看，过期/失败状态未保留旧实时人数。
