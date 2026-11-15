# ADR 0012：SQLite Durable Object 承载后台任务

状态：采纳并完成本地接入；隔离云端计算边界已测，完整目标负载/真实Free账户生命周期仍需验收。日期：2026-11-11。

## 问题与必要性

分时、小批量及原生签发检查点已经降低一次叠加的工作量，但同一部署交错测量显示身份检查和完整验链仍会出现超过普通Free Worker CPU预算的峰值。继续把每次校验切成更多小函数既不能重置调用预算，也不应重写/削弱PKI路径规则。依据见[分步与预算记录](../records/2026-11-11-native-acme-admission-steps.md)。

先核对当前Cloudflare原生平台能力：[SQLite DO已支持Free](https://developers.cloudflare.com/durable-objects/platform/pricing/)，其[每次调用默认CPU限额30秒](https://developers.cloudflare.com/durable-objects/platform/limits/)；普通Free Worker仍为10ms。它符合完全Cloudflare控制面目标，不需要VPS、长期Go/Node服务或Tunnel。采用平台原生DO，无新增npm库或自建执行框架。

## 边界与授权

Cron Worker只校验任务组并通过内部DO namespace binding传递cron和scheduledTime；每组使用稳定实例名`background:<lane>`。`BackgroundTaskRunner`调用同一`runBackgroundTask`及领域服务、授权、D1原子租约和外部操作回执。不添加公开HTTP入口或能力；业务凭证/原始节点不放在派发请求里，DO使用同一站点的服务端绑定。

DO不新增业务状态数据库，不使用storage、alarms、持续定时器或WebSocket。D1仍保存工作流、原请求、CSR/根绑定和检查点；DO休眠、重建或回复丢失后由下一次调度读取D1恢复。并发、重复调用及响应未知不清空原claim，不能默认重做CA或DNS写入。DO不是用户脚本执行器；脚本仍受原隔离与功能开关约束，本次不启用脚本。

`BACKGROUND_EXECUTION_MODE=durable`显式配置并要求`BACKGROUND_RUNNER`存在；缺失或DO失败则报告未确认，不默默退回inline。`inline`保留用于本地测试/受控对照；未设置模式时，有binding用durable，无binding用inline，不能将inline成功称为Free验收。四份Wrangler配置默认durable并声明`exports.BackgroundTaskRunner`为`durable-object`/`sqlite`，不创建只适用于付费的legacy KV namespace。

## 预算与实测

本轮用合成证书在隔离云端验证：16次父Worker→SQLite DO调用成功，父Worker16个样本CPU中位1ms、最大2ms；DO11个样本中位24ms、最大52ms，分别在各自目标限额内。先前直接Worker身份/验链各模式出现12–64ms峰值，不能当作Free通过。

测试账户为Paid，诊断DO使用默认限额，不设置会同时影响DO的10ms覆盖值；这是基于官方Free可用性与独立CPU边界的实测，不是实际Free账户全配额验收。测量是合成验证，没有真实CA/DNS请求或D1业务负载。生产完整Cron Worker和真实工作流还须测量，不能由此直接宣告项目Free完成。

Free DO当前包含100000请求/天和13000 GB-s/天，超额失败，额度按账户汇总。现有计划合计2160 Cron/DO请求/天；每对象按128MB计，DO等待I/O也可能计入duration，不能只按CPU估费用。合成DO已采集平均墙钟30.82ms，若相同负载每天2160次，约8.52 GB-s/天（估算，非业务承诺）；真实来源/CA网络等待、并发和账户其他使用必须重新核对。无持续活动的对象应可休眠，不能新增常驻计时器来保持存活。

## 迁移与回退

D1先应用0128，再部署含DO类导出、binding和`exports`的匹配代码/配置。官方推荐[exports生命周期声明](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)，与旧`migrations`不可同时使用。首次DO声明是生命周期变更，不能假定任意旧Worker版本可直接回滚。

受控回退可先保留同名类和namespace，显式选择inline或关闭对应自动调度，继续保留D1事实；这不代表inline已满足Free。真正回收DO时，先停止新派发并核对在途写入，再同时移除类导出与binding并部署`deleted` tombstone；删除namespace是永久操作，生产回收需按实际授权执行，不因本ADR自动触发。诊断namespace已按该过程回收验证，D1检查点无需随DO删除。

验证补充：接入后完整回归875通过/0失败/3项可选跳过，类型、构建及正式配置dry-run通过。exports配置最终专项3项通过，真实workerd DO/正式Trojan订阅生成及输入拒绝专项通过；隔离诊断namespace/Worker已清理。原CA/DNS资源未用于本次诊断，正式部署仍未执行。

真实业务补充：2026-11-11隔离D1至0128、五条Cron、staging首签/准入/Agent加载及公网Trojan已完成；业务版本父Cron47个CPU样本最大1ms、DO47个最大230ms。此结果补齐上述合成验证的真实业务范围，仍是Paid环境且非积压/整日预算测试。分版本证据、清理及后续production验收见[本批记录](../records/2026-11-11-native-acme-admission-steps.md)。

2026-11-12续验补齐production首签/模拟到期真实续签、Agent换证及公网系统信任验证；实际业务版本父Cron/DO各105个样本全部ok，最大CPU分别2ms/134ms。D1短窗写入暴露常态预算优化线索，DO解决CPU边界不等于整个Free额度通过；实际Free账户当前缺少环境。细节与清理见同一[验收记录](../records/2026-11-11-native-acme-admission-steps.md)。
