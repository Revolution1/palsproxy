# A7 管理概览与操作审计批次

范围：既定 `/admin`、`/admin/audit`，以及共享活动筛选和审计记录基础。未增加新的产品范围。

## 用户流程与实现

- 概览读取当前有效/停用成员、邀请、来源、订阅、服务器与同步任务数量，标明采样时间及统计口径。配对数不冒充健康数；管理入口链接既有页面。
- 管理员从侧栏进入操作审计，按对象、时间、结果和操作人组合筛选，筛选状态随 URL 刷新恢复；点击事件的“只看此操作人/仅看此对象”即可追踪，无需先查 UUID。ID 输入只作为精确查询入口。
- 详情展示事件、操作人、资源、操作、请求引用及错误代码，不提供原始资源数据、凭证或导出。保持个人活动的本人可见边界。
- 后端 HTTP、服务、仓库、契约分层；共用绑定参数筛选，复用已有活动 UI 与 shadcn 控件。最终读取事务内复核成员、凭证和 Key scope；普通成员与 activity:read Key 不可读取管理审计。
- 0089 追加可空 request_id 与操作人时间索引。共享 CircleRepository.auditPrincipal 写入实际 HTTP 上下文 ID；没有接入的路径和历史事件保持 null。未迁移人工预览数据库。

## 已有验证

- 类型检查、生产构建通过。
- 本批 API 定向4/4：审计跨用户查询、55条分页无遗漏/重复、组合筛选、非法输入、个人记录隔离、Key范围、角色变化、请求关联、脱敏；同时复核原活动与概览。
- 审计中文桌面/英文手机浏览器2/2：角色登录、筛选、刷新恢复、详情、Escape关闭、无页面错误和横向溢出。
- 日志 `/tmp/palsproxy-admin-audit-tests.log`、`/tmp/palsproxy-admin-audit-browser.log`。
- 截图目录 `/Users/revol/Documents/Codex/2026-10-29/wo/`：`admin-audit-demo.png`、`admin-audit-zh-CN.png`、`admin-audit-en.png`、`admin-audit-detail-en.png`；均已查看。对照确认双P品牌、Neutral、侧栏/页头/卡片层级一致。真实页增加必要筛选和详情，不复制演示的本地记录标签。截图发现审计资源不应套用“已移除”提示，已改为中性资源编号，最终浏览器2/2复验通过（11505ms，`/tmp/palsproxy-admin-audit-browser-final.log`）；最终截图已查看。

## 未完成与进度

A6/A7累积改动的集中全量回归已完成：545/545通过，816276ms，日志 `/tmp/palsproxy-a6-a7-batch-full.log`。运行期间仅调整概览排版和事件标签，其最终构建与受影响浏览器流程另行通过，没有重启第二套全量回归。审计未覆盖所有写入路径的请求关联，也不代表所有失败请求均有持久审计。轻量只读review确认权限事务与个人活动隔离成立，并指出请求引用覆盖缺口及事件ID误标；已将通用错误事件的“任务编号”标签改为“事件编号”，不冒充请求ID。管理概览尚无完整问题列表和任务深链。A7 的访问策略、用量限制、资源治理、任务、公告等原要求继续保留。

整体暂估60%保持不变；这是原估计而非逐项完成率。本批可证明概览和审计的上述流程，不足以关闭A7，更不关闭A5或A8。无需为本批每个字段单独运行完整回归。

概览截图检查补充：原手机布局九个指标纵排过长，数值继承全局段落灰色，标签也受全局h2字号覆盖。已改为手机两列、数字使用独立强调元素、指标标签明确小字号，并加入已实现审计入口；只重验受影响的管理页面，不重启正在运行的全量回归。

最终概览复验：中文桌面/英文手机2/2通过（16927ms，`/tmp/palsproxy-admin-overview-layout-browser.log`）；构建通过。已查看 `admin-overview-demo.png` 与更新后的 `admin-overview-zh-CN.png`、`admin-overview-en.png`，数字对比和手机信息密度修正生效。演示中的问题列表、治理深链仍是待补项，没有用统计卡替代这些要求。

## 2026-11-06 请求关联补齐

审查所有直接写 audit_events 的仓储发现，通用 CircleRepository 已记录请求编号，但认证操作、退出其他会话、订阅保存失败绕过了该入口。现已给认证仓储传入服务端请求编号，其他两条路径复用 Principal.request_id；幂等退出仍保留第一次操作的编号。定向2/2、类型检查通过，日志 `/tmp/palsproxy-a7-audit-correlation.log` 与 `...-check.log`。验证客户端伪造请求头不会替代服务端编号、重放不覆盖原记录、失败响应编号与审计一致。

仍有初始化、Agent名单调和、后台来源同步和定时替换节点的独立路径。后台执行不等于一次浏览器请求，应区分任务身份与HTTP请求关联；此处未声称全部审计路径完成。

累计管理回归在运行中被共享模块的短暂参数属性语法错误污染；该语法已改为Node可擦除字段声明。原日志 `/tmp/palsproxy-a7-management-batch-full.log` 的失败文件为模块加载失败，不计验收通过。已从日志提取失败文件清单 `/tmp/palsproxy-a7-recovery-files.json`，仅对这些文件补跑，日志 `/tmp/palsproxy-a7-management-recovery.log`；尚无终态。恢复期间冻结被测代码。

审计独立写入路径只读分类：instance.initialize 是HTTP初始化，应传入服务端请求编号；认证/会话/订阅失败三条已补。source-sync 的取消/终态事件以 job.id 作为事件ID，可回到真实同步任务，不应改成最后一次轮询请求。source-refresh-schedules 的 nodes_replaced 和 agent-audience 的成员调和是后台结果，尚需明确显示/追溯任务或配置版本，不能捏造浏览器请求。通用 CircleRepository.auditPrincipal 已覆盖正常用户写入。此分类用于继续补齐原审计验收，不新增日志产品。

补跑终态：382/382通过，768877ms；原运行193项通过和这次补跑须分别保留，不能写成单次全绿。初始化仓储和setup HTTP入口也已传递服务端请求编号，新增幂等重试保留首个编号断言；setup历史夹具补0089真实迁移。初始化/认证专项6/6（`/tmp/palsproxy-a7-close-test.log`），类型检查/构建通过（`/tmp/palsproxy-a7-close-{check,build}.log`）。后台任务/配置版本的关联口径仍待收口，未关闭全部审计验收。

## 当前来源问题与治理深链（2026-11-06）

2026-11-06 A7概览当前来源问题批次。sourceAttentionExpression统一概览总数/前五项与资源治理分页筛选，覆盖隔离、等待所有者确认、周期刷新受阻、最近同步失败及等待首次同步，每个来源按优先级只计一次，删除资源排除。新增attention/source_id受控筛选并同步OpenAPI，概览可查看全部问题或按稳定ID精确定位资源，继续使用site:manage与管理角色最终事务检查，只返回现有治理元数据。API/受限Key一致性、脱敏、计数/筛选及治理原流程专项7/7通过（/tmp/palsproxy-admin-attention-api.log，12936ms）。同时修复AdminOverview在QueryView外保留失权失败列表的问题，以及SourceGovernance缓存编辑器的403关闭/恢复不重开。浏览器组合原任务跳转与治理4项通过，新项因测试使用错误刷新文案失败，校准实际文案和手机卡片定位后通过；最终版中英概览→精确资源→全部问题→筛选/刷新→权限清理零写入1/1（/tmp/palsproxy-admin-attention-layout.log，14825ms）。检查/构建通过。已查看admin-source-attention-zh-CN/en并对照admin-overview-demo，桌面当前来源问题与近期失败双栏，手机纵向，保留双P与Neutral。生成/脚本故障及服务器运行问题的概览汇总仍需补齐，A7.1保持部分完成，整体45/55、九批等权82.1%。本批定向验证，最近639项全站回归属于此前服务器摘要批次，未重复全站回归。


2026-11-06 A7任务异常概览批次。新增operationView共享固定采样时间与状态投影，概览和运行任务筛选统一计算24小时内同步失败、当前生成失败、7天内脚本失败及超过5分钟未完成的未知结果。概览按三类计数、最多展示五项，支持按类型查看全部异常及稳定任务ID跳转；API同步state筛选与OpenAPI，继续沿用site:manage最终授权检查。任务页面使用现有SelectField，切换条件清除旧游标/任务ID，权限拒绝时关闭已有操作确认。新增API专项覆盖时间窗口、生成租约、未知脚本、Key范围撤销及秘密排除，组合9/9通过（/tmp/palsproxy-operation-summary-api.log，16059ms）。中英桌面/手机概览→筛选→刷新→返回→精确任务与原同步跳转4/4通过（/tmp/palsproxy-operation-summary-browser.log，18477ms），新流程零写入。类型检查与构建通过，日志/tmp/palsproxy-operation-summary-check.log和/tmp/palsproxy-operation-summary-build.log。已查看operation-summary-zh-CN/en并对照admin-overview-demo，双P、Neutral、桌面双栏和手机纵向保留；实际统计比演示更多，最终全站布局验收仍归A8。服务器运行问题汇总及审计关联继续待补，A7.1保持部分完成，45/55、九批等权82.1%。本批仅定向验证，最近639项完整回归覆盖此前服务器汇总批次。


2026-11-06 A7.1后台概览收口。新增machineOperationView在同一授权批次中汇总服务器控制/运行状态，返回问题总数及优先故障的前五台安全元数据，排除已上报当前运行与已确认空闲机器。状态专项逐项对照既有machineInventoryState，覆盖配对/撤销、过期/未来报告、故障、诊断、待应用、停止空闲和90秒边界。修复按秒采样误判刚收到的毫秒报告为未来时间，服务一次捕获毫秒时间并传入查询。页面本人服务器进入既有详情，其他所有者打开既有公开资料Sheet，关闭恢复焦点；管理身份不能读取他人服务器配置。API组合7/7通过（/tmp/palsproxy-machine-operation-api-final.log，5060ms），中英桌面/手机服务器入口与原任务导航4/4通过（/tmp/palsproxy-machine-operation-browser.log，13238ms），新导航零写入。已查看admin-machine-attention-zh-CN/en并对照此前admin-overview-demo，双P、Neutral、桌面双栏问题卡及手机单列延续；实际数据比演示多，最终全站布局组合归A8。轻量只读review提出停止状态计数口径疑问，经核对machines.ts中current/paused均排除归档且paused限定0/1，与SQL条件等价，没有证实差异。来源/任务/服务器概览整批最终检查、构建通过，唯一完整回归642/642通过（/tmp/palsproxy-admin-summary-full.log，378924ms）。A7.1原条款完成，A7为10/11，原计划46/55条已证实，九批等权83.1%。审计关联A7.11、A5剩余及A8最终验收继续推进。


2026-11-06 A7.11审计关联批次收口。0115新增task_id与resource_revision，历史记录仅在来源任务ID和资源均准确匹配时补关联，其余保持未知。共用auditPrincipal/write保留服务器生成的原request_id并允许内部资源版本/任务关联；手动与周期来源替换保存任务及提交后版本，来源成功/失败/取消记录保留任务ID；Agent名单调和在同一配置事务记录已封存修订；订阅生成以实际历史插入为条件记录原task_id与配置版本；证书阶段、完成、取消及续期记录对应证书任务。核对当前14处直接审计INSERT均有请求、任务或版本关联字段，HTTP业务Principal从服务端requestId传递，授权与事务边界沿用原实现。审计API与只读详情同步字段和双语，旧响应缺失字段兼容null，权限拒绝时关闭详情并清除缓存选择。来源/Agent/管理审计组合19/19（/tmp/palsproxy-audit-correlation-api.log，28245ms）、证书后台组合15/15（/tmp/palsproxy-audit-background-api.log，18526ms）、生成及证书关联18/18（/tmp/palsproxy-audit-generation-api.log，22931ms）、迁移/原请求重试/管理授权3/3（/tmp/palsproxy-audit-final-api.log，3667ms）通过，各组有重叠，不按累计数量计进度。浏览器初轮使用不完整错误响应，按正式错误契约修正后，中英文详情关联字段及403清理2/2通过（/tmp/palsproxy-audit-correlation-browser-accepted.log，10399ms）；检查与构建通过。已查看admin-audit-detail-zh-CN/en及admin-audit-demo，沿用双P、Neutral与原详情弹窗，手机无横向溢出。A7.11原关联缺口关闭，A7为11/11，原计划47/55、九批等权84.1%。最近全量642/642覆盖此前概览批次，本批集中专项验收未重复全站回归；A5剩余协议/受控探测/公网证书与A8继续保留。
