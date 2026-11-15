# 数据库预算保护与部署参数

2026-11-12，本地批次；未部署、提交或推送，未创建第三方数据库，无新依赖。

目标：关闭普通业务占尽清理写入额度的缺口，集中预算/批次/调度参数，抽离应用数据库端口。D1仍默认；用户本轮明确允许未来可选托管PostgreSQL，控制面仍在Cloudflare。Supabase/Neon未实现，不把端口抽离当后端可用。

实现：私有SQLite DatabaseBudget DO，ordinary/recovery/retention三池原子预占和实际D1 rows_written结算；HTTP、后台、waitUntil独立作用域。未知结果与超时保守扣留、跨UTC迟到不退款、超估后熔断。默认普通52424/清理24576/恢复3000，20%余量，预占1024/512/128；心跳后台删除10000→64，usage32/scan128与时间保护沿用。同一请求内SQL串行计账，防止并发查询在同一预占下连续超估。严格JSON部署配置同步容量估算，五Cron映射可配置且须同步平台trigger；管理员双语状态页与site:manage API。

已完成定向测试：真实workerd/SQLite DO并发8请求只准入2个1024预占、其他池仍可准入；正常只按D1实际1行结算；到期/重复迟到不退款；普通HTTP429后管理员授权查询与清理仍可用，普通成员403；缺失DO503；SQL失败全额扣留；1100行超估事务如实提交一次并熔断后续请求；既有保留/撤销/物理回收/后台专项通过。日志：/tmp/palsproxy-budget-targeted-3.log（15项）。后续增加调度配置与跨UTC专项会统一更新。

最终验证：

- pnpm check、pnpm build通过。完整pnpm test运行904项，900通过、3可选跳过、1处旧断言失败；旧断言把BackgroundTaskRunner固定为exports首项，与新增预算DO无关的导出顺序发生冲突。修正为按类名校验，并增加预算DO绑定/导出检查，专项复验通过；按批次纪律没有重复整套。完整日志/tmp/palsproxy-budget-full.log。
- 最终预算/调度/容量/后台/保留专项20/20通过（/tmp/palsproxy-budget-delivery.log）；持久slot从商值改为绝对时间桶，间隔由900改60再1800秒实际继续执行，保留与恢复8/8通过（/tmp/palsproxy-budget-cadence.log）。最终调度/预算9/9通过（/tmp/palsproxy-budget-schedules-final.log）。普通池最大未结算名额2时，恢复与清理各自仍能预占。
- Go全包通过（/tmp/palsproxy-budget-go.log）。真实Go managed CLI启用预算DO后Trojan TLS共享撤销/凭据轮换/进程SIGKILL与原未确认批次恢复/去重/机器撤权退出通过，约219秒，日志/tmp/palsproxy-budget-managed.log。
- 中英文390/1440预算页、普通池熔断后管理员真实启动与恢复、30%自定义余量、Free与Paid显式2名额均通过。浏览器最初发现system/status被ordinary池阻断，已改recovery并补接口/浏览器覆盖。Playwright按官方注册表核对1.65.0，仅安装于临时目录，使用本机Chrome；无项目依赖变更。日志/tmp/palsproxy-budget-browser-delivery-final.log；最终截图work/site-dns/database-budget-browser-final/，人工对照手机与桌面版。
- 最终本地Wrangler deploy --dry-run识别DB/ASSETS/BACKGROUND_RUNNER/DATABASE_BUDGET与变量，不上传；日志/tmp/palsproxy-budget-bundle-final.log。最终包4967.38KiB/gzip1020.92KiB（65个静态文件），以该日志为准，不从旧记录外推。

加入DO计账自身额度后，Free默认启用保护的建议名额为3，未启用保护时原D1单独估算仍4。每Agent参考5000请求/天，对应DO 20000逻辑写行与10000调用；固定请求保留量也算入DO，保留20%余量。Paid可配置显式agent_limit，前端同样显示剩余名额，余量文案读取实际参数。

计账不是供应商余额，未启用前、其他应用、手工迁移不在计数；单句成本仅执行后可知。本地Free配置不等于真实Free验证。下一步云端/整日DO与D1成本验收仍待环境；无需为保留未来PostgreSQL接入而现在要求用户开通第三方服务。

最终日志脱敏副本：work/site-dns/database-budget-logs/（Git忽略），含完整回归、专项、Go/Trojan、浏览器、类型/构建和dry-run；无凭证或真实节点配置。
