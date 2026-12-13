# 全量前端深度 Review 执行记录

> 历史证据：保留当时发现、建议与确认过程。2026-11-16现行规则见[产品规则](../product-rules.md)，唯一整改顺序及M01–M33见[综合清单](../frontend-review-summary.md)；早期待确认/建议不覆盖后续决定，历史通过不等于新规则通过。

## 当前证据索引

本节是收敛后的覆盖索引；后续章节为按时间保留的执行日志，“在途/待验”描述只代表当时状态，最终结论以[总清单](../frontend-review-plan.md)与本索引为准。测试名称可在`apps/worker/test/integration/`找到；临时定位/故障注入副本的差异在正文记录，未修改仓库测试。所有批次终态见[结果清单](assets/2026-11-15-frontend-deep-review/batch-results.json)。

| 单元 | 主要证据与可追溯范围 |
| --- | --- |
| <a id="d01"></a>D01 · 通用导航与路由 | nodes-crosspage：navigation-accessibility；24入口surfaces；workspace路由核对。深链/刷新/返回、键盘焦点、减少动态效果通过；导航与页签层级不统一。 |
| <a id="d02"></a>D02 · 我的订阅列表 | resource-gaps：subscription-list；首轮列表截图与surfaces。服务端筛选/刷新/历史通过；轻量资源卡偏重，新用户空态缺下一步。 |
| <a id="d03"></a>D03 · 创建订阅 | use-share-local；source-subscription；live-user-chain；首轮未就绪对照。预选、一次创建、未知响应恢复、真实客户端链通过；未就绪来源报通用冲突。 |
| <a id="d04"></a>D04 · 订阅概览与链接 | remaining-management：subscription-links/link-capacity；link-actions；概览截图。独立链接停用/重置与容量竞争通过；顶部复制保留，编辑入口偏后。 |
| <a id="d05"></a>D05 · 订阅来源与节点 | lifecycle：subscription-nodes；live-user-chain：source-subscription。草稿/筛选/丢弃、批选加入、保存后原链接及客户端重载通过；表单过长。 |
| <a id="d06"></a>D06 · 订阅高级设置 | advanced-account；lifecycle：full-configuration；final-access；cross-boundaries。固定资产应用、显式导出及实际撤权拒绝通过；关闭预览请求不取消。 |
| <a id="d07"></a>D07 · 更新记录与恢复 | lifecycle：subscription-restore；final-coverage：subscription-history；同基线后端记录。历史列表/刷新、恢复取消/过期/未知响应通过；恢复重验当前权限为服务端契约。 |
| <a id="d08"></a>D08 · 来源库 | resource-gaps：source-cards；live-user-chain；surfaces。选择/过滤保持、创建/加入路径通过；首次使用引导和概念说明偏重。 |
| <a id="d09"></a>D09 · 添加与编辑来源 | tasks-next：inline-source；upstream-after-interval；upstream-live-final。URL/手动输入、内联导入、失败/冲突/秘密保留通过；等待窗口与真正失败分开。 |
| <a id="d10"></a>D10 · 来源概览与节点 | resource-gaps：source-nodes；首轮来源概览截图。手动节点增删改/秘密保留/依赖影响，自建节点直达通过；操作等重。 |
| <a id="d11"></a>D11 · 分享与限制 | use-share-local：source-sharing；coverage-corrections：source-usage；group-change契约复用。受众/冲突/待确认扩权/撤权通过；固定预览再保存暴露内部步骤。 |
| <a id="d12"></a>D12 · 来源使用情况 | coverage-corrections：source-usage-current；social-advanced-gaps：my-shares-states。空/绑定/已分发、窗口满额、分组跳转、停止指定成员与分页恢复通过。 |
| <a id="d13"></a>D13 · 来源更新与生命周期 | lifecycle：source-lifecycle；remaining-management：source-refresh；upstream-live-final；后端Cron记录。刷新/失败恢复/周期设置及暂停/归档/删除通过；停止影响需统一表达。 |
| <a id="d14"></a>D14 · 成员目录与公开资料 | governance-social：member-directory；social-advanced-gaps：member-details；resource-gaps：member-profile。搜索/筛选/公开简介/可见分享、失败恢复与焦点通过；无邮箱和私人来源。 |
| <a id="d15"></a>D15 · 朋友圈分组 | group-review/roster；final-coverage：group-impact-pages/group-delete；group-change契约复用。普通成员名单、分页/键盘，管理员变更影响/并发/归档/删除通过。 |
| <a id="d16"></a>D16 · 我的分享 | social-advanced-gaps：my-shares-states；coverage-corrections：source-usage-current。汇总、统一分享入口、51条分页/失败恢复/末页撤权回首页通过。 |
| <a id="d17"></a>D17 · 模板与脚本列表 | advanced-account：recipe-library；resource-gaps：recipe-sharing；surfaces。类型/固定版本/只读代码、分享/私有复制/撤回通过；普通订阅无需上传说明明确。 |
| <a id="d18"></a>D18 · 资产版本与试运行 | advanced-account：recipe-composition-preview；social-advanced-gaps：recipe-apply/version-deletion。隔离组合试运行、显式应用/取消、参数失效与版本删除依赖通过；嵌套过深。 |
| <a id="d19"></a>D19 · 服务器列表 | final-coverage：machine-inventory；surfaces；server-live-chain。控制连接/配置状态分开、统计跳转与拒绝旧缓存通过；空监控抢首次接入任务。 |
| <a id="d20"></a>D20 · 服务器接入 | tasks-next：machine-setup；live-user-chain：machine-agent；server-live-chain。同资源网页创建/配对令牌→真实CLI enroll→节点→Agent/客户端通过；说明过长。 |
| <a id="d21"></a>D21 · 服务器详情 | resource-gaps：machine-detail；nodes-crosspage：economy-traffic；live-user-chain。设置/深链/事件、实际配置应用/计量/离线/撤权通过；成本记录优先级过高。 |
| <a id="d22"></a>D22 · 独立节点详情 | nodes-crosspage：node-detail/health；server-live-chain；live-user-chain。网页创建/修改/暂停/归档、身份与过期证据通过；状态需说明处理人和下一步。 |
| <a id="d23"></a>D23 · 域名与证书 | dns-browser；renewal-state/cleanup；certificate-deployment；同基线原生CA/公网记录。DNS授权/预览/变更恢复、证书加载/续期策略通过；取消待清理仍可启用并报通用冲突。 |
| <a id="d24"></a>D24 · API与自动化 | advanced-account：automation；cross-boundaries；导出显式清单与共享契约核对。任务预设、skill下载、Key越scope拒绝和网页撤销后401通过；权限展开过重。 |
| <a id="d25"></a>D25 · 个人资料与安全 | coverage-corrections：member-avatar；sessions；auth-refresh；resource-gaps：member-profile。头像/简介/会话/近期认证恢复通过；有效会话临时读取失败导致草稿丢失。 |
| <a id="d26"></a>D26 · 个人活动 | coverage-corrections：activity-stable；social-advanced-gaps：activity-targets。类型/时间/对象筛选、分页/刷新/历史与失效对象跳转通过。 |
| <a id="d27"></a>D27 · 登录与接受邀请 | remaining-management：login-return；social-advanced-gaps：invitation-join；认证开关契约。正式密码登录返回目标、OAuth/PKCE邀请过期/重试/单次消费通过；GitHub响应合成。 |
| <a id="d28"></a>D28 · 后台概览 | governance-social：admin-operation-attention；surfaces。真实合成失败任务可跳转；手机九项库存卡先于待办。 |
| <a id="d29"></a>D29 · 用户管理 | tasks-next：admin-members-invites；nodes-crosspage：navigation；governance-social。成员搜索/详情/治理与只读角色边界通过；手机详情动作在横向表格远端。 |
| <a id="d30"></a>D30 · 后台邀请 | tasks-next：admin-members-invites/access-settings；invitation-join。创建/未知响应恢复/期限/撤销与正式接受入口通过。 |
| <a id="d31"></a>D31 · 后台分组 | 同D15；final-coverage：group-impact-pages/group-delete。与成员页共用规则；名单/影响/并发/删除及响应丢失恢复通过。 |
| <a id="d32"></a>D32 · 站点设置 | remaining-management：site-settings；targeted-clarifications；surfaces。双语保存/取消与当前权限失败隐藏通过；品牌预览把保存推后。 |
| <a id="d33"></a>D33 · 注册与访问 | tasks-next：access-settings；targeted-clarifications。保存/冲突/只读管理员与成员邀请策略通过；服务端认证开关独立。 |
| <a id="d34"></a>D34 · 用量与限制 | remaining-management：database-budget/storage-retention；targeted-clarifications。真实配置余量/预留/水位校验、存储保留/恢复及独立表单授权通过。 |
| <a id="d35"></a>D35 · 资源治理 | governance-social：governance；治理双角色截图。隔离/解除、所有者交接通过；Active与隔离/暂停多状态缺主次。 |
| <a id="d36"></a>D36 · 运行与任务 | admin-operation-attention；operations；dns-browser；renewal-cleanup。摘要筛选/跳转、取消/生成重试、DNS未知响应与取消清理通过；待完成状态解释不足。 |
| <a id="d37"></a>D37 · 后台公告 | governance-social：notices；resource-gaps：asset-notice-access；final-access。草稿/编辑/发布/撤下、XSS纯文本及分组受众真实授权通过。 |
| <a id="d38"></a>D38 · 审计 | remaining-management：admin-audit；surfaces；activity源码。双语筛选/分页/安全详情通过；首次按成员查找要求内部ID。 |
| <a id="d39"></a>D39 · 通用记录与恢复 | governance-social：resource-record-drafts；多批恢复；auth-refresh；首轮样式证据。记录独立保存/取消/清空、确认与未知响应通过；认证丢稿/泛化确认文案待改。 |
| <a id="d40"></a>D40 · 成员公告 | notices；final-access；surfaces。公开公告及分组可见范围、移出组隐藏、撤下/空态通过。 |
| <a id="d41"></a>D41 · 成员邀请 | tasks-next：access-settings；invitation-join；surfaces。政策允许/禁止创建、个人有效期及接受路径通过；与后台路由区分。 |

## 范围与基线

目标：U1–U7、D01–D41及横向质量完整review；允许提出重做方案，不修产品、不提交或部署。当前基线9310ea648cda293f5f5c26b7a7fa8c445097ebfa，保留已有未提交文档。使用当前构建SPA、隔离workerd/D1、正式会话和合成数据；不访问真实用户资源。

2026-11-15：pnpm build通过，产生当前浏览器评审产物；构建有依赖use client指令告警，不作为体验通过证据。已检查spa-browser夹具：API请求转交实际隔离Worker，不是伪造成功响应；静态资产由浏览器路由提供，因此不能证明生产网络/CDN行为。

## 使用与分享批次（进行中）

已读取并启动source-sharing-browser.ts和subscription-create-recovery-browser.ts，串行执行，日志在忽略目录work/frontend-deep-review/use-share.log。运行结果尚待确认，不标通过。

- 分享脚本覆盖中文桌面、英文手机、键盘选择、预览后保存、策略冲突草稿及成员撤权。脚本沿用旧流程，所以即使通过也不能证明“用户一次保存意图”的新目标达成。
- 创建恢复脚本让真实创建成功后模拟响应丢失，再检查沿原请求身份恢复并打开唯一结果。故障注入是网络响应丢失，不是伪造业务成功；仍不证明真实客户端连接。
- 工具复用/private/tmp中的既有Playwright和本机Chrome；E06可复现入口缺口仍保留，未新增依赖或改锁文件。

下一步：确认在途运行终态，检查实际截图与页面，继续使用/分享链的完整任务及未覆盖分支。其他清单项保持未验，不将准备工作当作全量review完成。

### 当前源码核对：U3/U5的流程组织

- `apps/web/src/features/source-library/use-source.tsx`：已有订阅加入路径先打开选择弹窗，选择订阅后跳转`?tab=inputs&edit=1&addSource=...`；创建新订阅携带来源预选。预选能力可复用，但加入路径仍进入通用编辑器，未形成新方案的紧凑增删任务。仅一个订阅也没有自动预选（selected初值为空）。这是源码确认，实际点击负担待本轮浏览器观察；归入既有R04，不新增重复问题。
- `source-library/sharing.tsx:115–306`：预览与保存是两个独立用户动作，保存携带preview_token。内部版本与授权检查应保留；界面将预览固定为必经步骤不符合当前普通一次保存意图的目标。归入U3设计差距，关闭要求为自动内部检查，只有具体影响需要决定时才展示确认，并验证实际授权结果。
- 原测试仍在运行：进程检查确认本轮node测试父子进程存在，首次检查运行约77秒，未发现对应workerd/Chrome进程，日志尚为空。尚不能归因产品失败；不重复启动，等待既定180秒超时结果后定位启动阶段。

### 启动失败定位与恢复

首次运行终态：分享项180秒失败，错误为`listen EPERM 127.0.0.1`；创建恢复项在未进入浏览器时主动停止，记cancelled。父进程退出1，日志work/frontend-deep-review/use-share.log。该失败是本地监听权限问题，不归产品缺陷。随后用允许本地监听的执行环境启动相同两项，截图输出到records/assets/2026-11-15-frontend-deep-review，日志use-share-local.log；结果待核验。没有修改产品或测试断言。

### 使用/分享定向结果（已核验）

允许本地监听后，两项测试退出0，2通过/0失败，耗时18.63秒。分享9.84秒，创建未知结果恢复6.66秒；失败的首次运行仍保留。截图位于[本轮资产目录](assets/2026-11-15-frontend-deep-review/)。

已人工查看source-sharing-en.png与subscription-create-unconfirmed-zh-CN.png：前者是主动展开高级IP设置后的预览态，不应误报为默认所有字段展开。手机界面先展示使用入口与Only me当前值，再显示Entire circle草稿，保存位于预览区底部；当前值与待保存值的关系需要用户自行拼接。预览和保存确为两个动作。后者明确显示“结果尚未确认”及“重试同一请求”，已保存结果恢复可复用；截图为滚动后的错误态，不用于计算首次首屏高度。

覆盖：D11分享保存、字段错误、冲突保草稿；组新增成员待确认且读取404；D12按成员停止分享及私人订阅名称不泄漏；D03中文/英文创建响应丢失恢复唯一结果。分享测试中的接收者创建/下载通过正式API完成，不是接收者浏览器完整路径；不能据此关闭U1/U3客户端验收。键盘只覆盖脚本实际操作控件，不声明全站可访问性通过。

结论：D03/D11/D12对应上述子路径功能通过，整体体验仍有问题且其余分支未验。U3设计差距沿用上节，未知结果恢复机制建议保留。

### 全站页面观察（在途）

work/frontend-deep-review/surfaces.ts复用既有正式隔离夹具，采集13个成员入口及11个管理入口，中文桌面/英文手机分角色。只读取页面与截图，不修改业务资源；输出surfaces.json记录标题、动作、页面尺寸与错误。它只补页面状态观察，后续必须人工看图并补实际动作，不能将捕获退出0等同全量review通过。

### 页面观察第一组：实际截图判断

24入口捕获终态退出0，24项均有稳定标题，无捕获异常；数据与尺寸见[原始观察JSON](assets/2026-11-15-frontend-deep-review/surfaces.json)。只证明页面加载，不证明业务操作。已人工查看下列9张截图（其余待看）：

| 单元 | 截图文件（同资产目录） | 结论及影响 | 关闭条件 |
| --- | --- | --- | --- |
| D02 | alice--subscriptions.png | 有问题/P2：无来源环境仍以创建订阅为唯一强动作，未区分“有来源可用”与“需要添加/等待分享” | 新用户空态直达实际可完成的下一步 |
| D08 | alice--sources.png | 有问题/P2：空态只建议添加自己节点，没有等待/发现朋友分享的说明；重复解释来源/订阅模型 | 同D02归为首次使用引导，减少必读概念 |
| D14 | alice--circle.png | 当前列表观察通过：四个成员公开名、角色与对我可见分享数，未展示邮箱；详情/权限待验 | 补资料详情与授权变化后再整体签收 |
| D17 | alice--recipes.png | 当前空态观察通过：网页API上传边界和普通订阅不需模板明确；默认为我的上传，内置入口存在 | 版本/试运行/应用仍需操作验证 |
| D24 | alice--automation.png | 观察通过：Key、能力、skill入口与一次显示说明存在；说明较长但属于进阶页面，暂不据长度判缺陷 | Key实际权限/撤销与指南任务待验 |
| D19 | alice--machines.png | 有问题/P2：零服务器仍展示概览、搜索、空列表、监控选择；未说明普通使用无需服务器；预算缺配置有明确管理员提示，可保留 | 首次接入任务优先，空监控不占主区域 |
| D28 | owner--admin.png | 有问题/P2：9项库存指标先占满手机首屏，需处理对象在其后；零问题也展示长解释卡 | 异常与可执行任务优先，指标为次级摘要；补有故障状态验证 |
| D29 | owner--admin-users.png | 有问题/P2：390px成员表只见姓名/角色/邮箱，DOM存在Details但截图中主要操作在横向内容外 | 手机能直接定位成员详情动作，不仅要求页面无横向溢出；补实际滚动操作 |
| D33 | owner--admin-access.png | 观察通过：登录部署限制及保存影响明确；disabled GitHub有原因。DOM采集的空按钮文本是复选控件，不能据此直接判无可访问名称 | 实际保存、锁死保护和键盘待验 |

上述P2归入统一根因“界面围绕库存和表结构，缺少角色/阶段优先级”，不因每张卡片再拆问题。没有将页面高度本身作为不通过条件。D14/D17/D24/D33仅当前截图维度通过，不是整个单元通过。

后续已启动隔离任务：subscription-inline-source、machine-setup、admin-members-invites、access-settings，串行执行，日志tasks-next.log。上游返回使用合成响应，不验证真实机场；服务器创建不等于真实Agent配对。

### 页面观察第二组与交互结果

24入口截图已全部人工查看（本次补齐15张）。D15组空态说明新增成员不自动获权；D16我的分享有管理来源入口；D26活动、D40公告、D41邀请为空时未伪造记录，邀请禁止创建说明明确。D30/D31/D35/D37空态有清楚任务或范围，D36明确Configured不等于健康。上述仅当前状态观察通过，非全功能签收。

D32站点设置手机预览大卡置于保存前，只有少量字段仍需穿过品牌预览才能保存：P2，归R07页面主次，关闭要求预览为辅助且保存可达。D34限制页3545px包含业务配额、写保护和历史保留，分区与独立保存真实存在；长度不单独判缺陷，仍需验证超限恢复。D25资料/会话/密码分区明确，当前邮箱仅本人账户展示不属于公开目录泄漏，草稿和认证异常仍待验。D03无来源创建页已有“请朋友分享”说明，修正R09范围：缺口在订阅首页和来源库，不是所有入口都无此提示。

D38审计新增R11/P2：手机筛选直接要求Actor ID，普通管理员需先获得内部ID；源码activity.tsx:107–120确认直接传actor_id。已有记录可按操作者快捷过滤（266–278），不能误报完全没有便捷筛选。建议复用成员选择，ID留扩展条件；关闭需从成员姓名找到对应审计且保留范围授权。

第二批串行终态：7通过/0失败/0取消，60.51秒，日志work/frontend-deep-review/tasks-next.log。执行源文件为subscription-inline-source-browser.ts、machine-setup-browser.ts、admin-members-invites-browser.ts、access-settings-browser.ts，均复用当前SPA与隔离真实业务API。

- U2/D09：合成上游503→修正后导入，保留订阅草稿、表单提交隔离、仅同步成功后选中。未验证公网来源或客户端连接。
- U4/D20：创建服务器进入设置，丢响应沿原创建恢复。未启动Agent，不能算完整贡献服务器闭环。
- D29/D30：中英文后台成员与邀请恢复脚本通过；手机表格动作可被自动定位不等于首次用户容易发现，R10仍成立。
- D33/D41：访问策略冲突返回409且草稿值保留；重载/取消、只读管理员、成员按策略创建邀请、Key可选有效期受限均通过。邮箱开关开启的合成环境不证明实际GitHub外部登录。

下一步继续有内容详情、进阶资产、生命周期、身份刷新及跨页状态；当前仍不足以关闭全部U任务。

### 下一批验证范围

订阅生命周期批次已启动（lifecycle.log）：复制/暂停/恢复/删除订阅、来源暂停/归档/删除影响、历史恢复冲突及响应丢失、节点筛选草稿、完整配置显式读取。只使用合成节点，不连接公网；结束后按测试断言与截图限定结论。

已准备E02动态复现脚本work/frontend-deep-review/auth-refresh.ts：不改产品或时钟，等待实际60秒会话刷新，仅阻断该读取响应，观察工作区和草稿，恢复网络后重试。待当前批次结束再执行，避免同时运行完整回归。源码screen.tsx错误分支与hooks.ts的60秒刷新仍存在。

生命周期批次终态：5通过/0失败/0取消，43.21秒，日志lifecycle.log。确认来源影响确认/取消无写/冲突，订阅独立复制与暂停恢复删除，节点选择草稿丢弃与保存，以及历史恢复不重复执行。完整配置脚本验证每次读取/下载计数、关闭后不保留秘密；其403分支由浏览器响应注入，证明拒绝后的界面行为，不是实际撤权竞态证据。新截图待人工查看后补体验结论。当前E02动态复现已开始，日志auth-refresh.log，使用真实60秒轮询。

### 生命周期视觉复核与E02夹具修正

已看subscription-nodes-en、history-restore-confirm-en、source-lifecycle-impact-en、full-configuration-confirm-en、subscription-actions-menu-en。节点页手机仍有三行页签、层层卡片和长筛选区，延续R04/R07；菜单已有复制/暂停图标与红色删除，可保留这种克制的语义辅助。恢复、完整配置和来源操作的确认按钮统一写Confirm action，需要依靠标题判操作，列为R07动作可读性补充，建议具体动词；影响和隐私边界说明仍保留。来源截图中的灰色确认仅为捕获时状态，不能据此判操作无法执行。

E02首次动态脚本等待“重试”80秒超时，未生成结论。核对词条发现common.retry实际为“重新检查”，属评审定位错误，不是产品结果。已只修正临时脚本文案定位后重试；不更改应用源码、轮询时钟或断言。

用户新增美观要求已进入统一标准和清单：适度字体颜色和icon提高扫读，保留Neutral、语义一致与可访问性。此次只定review要求，未改UI。

### 进阶与账号批次（在途）

已检查脚本覆盖并启动recipe-library、recipe-composition-preview、automation、sessions，日志advanced-account.log。模板组合使用临时夹具显式开启隔离脚本执行，仅验证本地目标运行时；不代表线上脚本开关或Free预算验收。会话测试验证实际撤销和原幂等身份，不是只隐藏列表。E02使用独立夹具等待自然轮询，与本批数据无共享；未运行全量回归。

总清单D03/D05–D07/D09/D11–D13/D20/D29/D30/D33/D38已更新为当前具体子路径结果与剩余边界，仍不整体勾选完成。

### E02动态复现确认（P1）

修正定位后的运行退出0，64.34秒完成观察。真实60秒会话轮询的一次请求被abort，服务端会话仍有效；工作区消失，整页仅显示网络失败与重新检查。恢复网络重试后，名称从“未保存的编辑草稿”回到默认“我的日常订阅”。[结构化结果](assets/2026-11-15-frontend-deep-review/auth-refresh.json)、[错误截图](assets/2026-11-15-frontend-deep-review/auth-refresh-error.png)。测试通过表示缺陷复现成功，不是产品通过。

E02从代码风险升级为已动态复现的草稿丢失，优先级P1不变。关闭需临时读取失败保留工作区/草稿，并另外证明真实会话失效及时撤去受保护内容；本轮不修复。

### 进阶与账号结果及视觉判断

advanced-account.log终态：7通过/0失败，44.49秒。D17/D18资产类型、固定版本路由、双语只读代码；模板+固定脚本与独立参数试运行产生真实隔离执行结果且不创建订阅；读取失败时禁止继续试运行。D24实际下载skill包及预设Key的scopes/资源范围核验通过；D25自己的会话列表、撤销其他会话、未知响应原身份重试不撤销随后登录、旧登录重新认证后撤销通过。这些不证明全部Key动作或外部GitHub流程。

已看asset-library-en、asset-parameters-en、asset-composition-preview-en、automation-preset-en、account-sessions-en：

- D17资产列表类型/版本可辨，普通订阅无需上传的说明明确，可保留。
- D18组合试运行的页面嵌套层数深，单一来源、模板参数和脚本参数分多层卡片，说明重复。属于R07信息组织问题，需用来源/处理/结果明确分区，固定版本与试运行不应用边界继续清楚；不能因高级页面长就删除必要参数。
- D24新增R12/P2：Key有任务预设，但keys.tsx:314–349仍无条件展示完整权限选择器，截图出现多组权限长列表与滚动弹窗，预设没有减少需要扫描的配置。默认建议保留任务、范围、有效期与权限摘要，详细scope主动展开；自定义权限完整保留，不能扩大预设授权。
- D25账号手机把公开资料长表单放在会话管理之前，查异常会话需滚动越过资料区；同R07任务分区问题，建议资料与安全分别直达。当前会话徽章可辨，但可增加一致的状态图标/字体层级，不能只依赖灰色卡片区分。

R12关闭：选预设能直接检查任务权限摘要、资源范围和有效期并创建，修改细粒度权限可找到，真实Key授权与现在一致；桌面/手机及键盘验证。

社交与管理批次已启动：group-review、notices、governance、admin-operation-attention、member-directory、resource-record-drafts，日志governance-social.log。均隔离合成数据；只验证脚本覆盖动作，不将合成任务视为生产故障。

### 社交/治理批次结果

governance-social.log退出0：9通过/0失败，73.95秒。覆盖组分页/刷新/键盘菜单与普通成员访问、成员目录搜索筛选/历史恢复、公告发布撤下双角色、治理隔离后交接所有者、任务摘要筛选跳转，以及成本记录取消/清空/独立保存。实际断言范围分别在同名integration脚本，不扩展为整个权限矩阵通过。

人工看图：governance-form-en字段错误为红色文字+边框，已有语义辅助可保留；但通用“检查格式或范围”用于空隔离理由，不如“填写隔离原因”具体，归R07文案层级。governance-owner-en明确要求管理员解除隔离，但同时Active徽章、Distribution paused、Refresh paused、Quarantined多状态并列，主状态需要整合为当前可做什么；恢复分发按钮不等于可解除隔离，不能将截图当作越权证据。归R06/R07状态解释根因，需以当前阻塞与处理人优先。

notices-admin-en/notices-reader-en的合成XSS字符串作为纯文本呈现，功能断言验证未执行；不是产品文案或真实恶意内容。发布/受众/撤下含义清楚，保留。operation-summary-en在存在失败任务时依然先显示九个库存卡，进一步支持R10异常应优先的判断。group-menu-en删除用红色，菜单键盘退出恢复焦点已由测试验证；分组卡单项信息占幅较大但未因此单独新增缺陷。

节点/横向批次已启动：node-detail、node-health、certificate-deployment、economy-traffic、navigation-accessibility、query-access。证书夹具和心跳种子为合成证据，只证明页面如何表现状态，不是本轮实际Agent/CA链路。旧node-health测试含历史分层预期，若失败先核对当前产品简化约束，不恢复已删除中央探测功能来迎合测试。

### 节点与跨页批次结果

nodes-crosspage.log终态：8项中7通过、1失败，83.56秒。节点身份在编辑/页签/归档中保持；证书等待加载与当前加载状态、过期/失败读取恢复、合成计量增量显示通过。导航键盘焦点、历史与减少动态效果脚本通过，覆盖限于脚本明确断言。Agent心跳和证书内容为夹具种子，不代表真实签发或外部连接。

query-access在limits页面的首次form定位命中两个表单，尚未走到该页面拒绝访问分支；这是测试定位过时，不判产品失败。临时副本仅将等待form改为first，拒绝后form数量为0的原断言不变，与链接/登录/后台设置批次合跑；不改仓库测试文件。

已看certificate-deployment-waiting-en、certificate-deployment-loaded-en、economy-traffic-en-390、navigation-admin-details-en。证书等候与加载有准确文字，但全灰徽章不便扫读；建议以文本加图标和适度语义色区分，不把已加载涂成整体连通成功。手机流量图绘图区和时间标签明显拥挤，待实际尺寸核对；没有横向溢出不能证明图表可读。合成超大字节值用于精度边界，不作为真实流量宣称。管理弹窗可见键盘焦点、角色/状态和保存按钮，结构可保留。

### 链接、登录与后台设置批次

remaining-management.log终态：13项中12通过、1失败，116.83秒。命名链接独立停用/重置、最终名额竞争保留名称草稿、正式密码登录返回目标、双语审计与站点设置、来源周期刷新设置、数据库预算/预留显示、历史保留水位校验/保存与回收提示通过。登录测试的访问丢失分支采用响应注入，不代表真实撤权全部路径。来源刷新设置保存不代表云端Cron调度完成。

query-access副本解决多form定位后仍在“全页form必须为0”失败。源码usage-settings.tsx与storage-retention.tsx表明limits页有两个独立授权读取：/admin/limits和/admin/storage-retention。脚本只拒绝前者，仍获授权的保留设置不应被当成越权表单；下一步按对应表单单独核对，不将现有失败升级成安全缺陷。

继续补查成员资料、我的分享分页恢复、邀请接受、活动目标跳转、任务与资产版本操作；图表尺寸测量同批。

### 社交与进阶遗漏分支补查

social-advanced-gaps.log终态：12通过/0失败，115.30秒。成员公开资料不显示私人来源/邮箱、失败不冒充空分享；我的分享51条分页失败/恢复、末页撤权后回首页；活动跳当前对象与已移除对象；邀请过期、短暂读取失败、单次消耗后进入订阅；运行任务取消/生成重试；资产显式应用预览、取消、参数变化失效及版本删除依赖/丢响应恢复均有实际浏览器断言。邀请走正式OAuth/PKCE/cookie路径，但GitHub提供商响应为合成，不宣称外部GitHub联调通过。

图表复测稳定后容器与SVG宽度在390px视口均316px，1440px视口1072px；没有确认持续的布局压缩。初始截图可能拍在Recharts异步resize尚未完成时；另补稳定后局部截图辨认，暂不新增缺陷。

本机旧/tmp/palsproxy-mihomo已不存在；现有source-subscription-browser要求该已验证官方客户端，未直接执行或借不可信二进制替代。客户端链路仍须恢复经校验的工具再验，不能把合成example.invalid节点的配置载入称为真实连接。

已保存脱敏[批次结果](assets/2026-11-15-frontend-deep-review/batch-results.json)，原始日志留忽略目录；结果仅按断言范围解释。

### 两项疑点最终澄清

targeted-clarifications.log：2通过/0失败，20.11秒。按Usage and limits对应表单断言后，site/access/limits缓存表单在其读取拒绝时隐藏，重新检查恢复。未被拒绝的独立历史保留表单保留属于正确行为；先前两次测试失败不列产品缺陷，也不能用这次注入代替真正角色撤权矩阵。

[稳定后的手机流量图](assets/2026-11-15-frontend-deep-review/chart-stable-en-390.png)人工查看可正常占满区域，时间轴不再堆叠；此前窄图属于异步resize尚未完成的截图时机，不立新问题。科学计数法对应合成10字节/5分钟的小值，不能据此声称真实流量难读。后续截图应等待图表自身布局稳定，仅检查页面无横向溢出不充分。

当前全部浏览器批次已结束。未修改产品或仓库测试代码，无提交、推送、部署。剩余重点仍为完整U任务的客户端/真实Agent证据、未覆盖功能分支，以及最终逐项结论与文档一致性收敛。

### 来源、服务器与资产剩余操作

resource-gaps.log：11项中10通过、1失败，122.50秒。补齐来源卡选择/过滤保持、手动节点增删改及秘密保留/依赖影响、自建来源跳现有节点入口、来源同步记录与失权、订阅列表服务端筛选/历史、服务器页签深链/设置/用量、成员资料纯文本、组名单分页，以及资产固定版本分享/私有复制/撤回。资产/公告草稿临时失败保留与拒绝关闭专项通过，拒绝分支仍为响应注入。

source-upstream在合成上游422后等待弹窗alert超时；尚未定位，补页面和请求计数观察，不当作成功或直接定安全缺陷。

人工看source-nodes-en：节点行主要动作完整，但Edit labels/Edit node/Delete node三个等重按钮占满每行，删除缺少菜单分组；沿R05/R07收敛日常维护与危险操作层级。machine-detail-settings-en的撤销凭据红色明确且有后果说明，保留；成本记录仍在设置之前重复占首屏。source-selected-paused-en同时Active与Distribution paused，延续R06状态主次问题；选择保留本身有价值，不能仅因选中暂停来源就判越权。asset-sharing-detail-en明确只复制代码/参数、私有副本且需显式应用，主动作清晰，可保留。

### 真实客户端补证启动

旧工具不存在，已从官方固定v1.19.33发布恢复Mihomo，压缩包SHA-256与GitHub资产digest一致；[来源与二进制摘要](assets/2026-11-15-frontend-deep-review/client-provenance.json)。只恢复隔离验收工具，不升级项目依赖。

live-user-chain批次包含正式CLI配对/撤销、浏览器批选与已有订阅更新后原生客户端载入，以及改编既有managed-agent测试：接收者真实SPA选择分享/创建后，用真实Agent和Mihomo传输、撤权及恢复。环回测试CA显式受信、不跳TLS；机器初始身份与节点为夹具准备，不能称完整网页接入与公网CA链路。原生链路尚在运行。

### 上游失败定位结论

upstream-observe：一次PUT后弹窗已关闭、fetches仍1，页面明确等待刷新间隔；没有执行新的失败抓取。SourceService.refresh先入队再运行，而间隔准入允许任务等待；旧测试错误假定首次导入后可以立即再次抓取。

仅在临时测试副本调用现有afterSourceInterval推进该隔离来源的窗口后，原上游失败/旧URL保留/冲突草稿/显式再次保存断言均通过（1项，7.38秒）。不改产品、站点限额或全局时钟；窗口等待状态与真正抓取失败分别记录。排队状态可见，不把原超时报为产品缺陷。

### 既有真实生命周期证据的复用范围

已核对[候选manifest](2026-11-15-backend-candidate-manifest.json)、[候选说明](../backend-release-candidate.md)及[双后端记录末尾](2026-11-13-dual-database.md)：9310ea6基线绑定修复版Agent与当前源码；2026-11-15实际Cloudflare/Supabase、Cron、production DNS/CA加载、Mac sing-box公网443请求、计量、成员撤权与所有者持续可用、归档回收和清理已有记录。此次工作树产品源码未变，复用其后端/公网生命周期范围，不重做真实供应商写入。它不证明本轮网页完成接入，也不证明Free预算；该Free发布边界继续保留。旧external-test签发浏览器夹具不再作为首版架构验收依据。

### 本轮真实使用链结果

live-user-chain.log终态：3通过/0失败，273.16秒。正式Go CLI配对幂等、心跳及凭据撤销退出；来源批选→SPA创建/加入已有订阅→显式保存后原链接不变→Mihomo实际加载新配置；真实managed Agent链路均通过。接收者bob在SPA选贡献者分享后创建，随后同一订阅进入Mihomo实际传输，CA明确注入隔离客户端，默认不信任时先验证失败。

实际数据面进一步覆盖：成员不同凭据、无效凭据拒绝、流量增量、撤权后旧下载/旧代理拒绝且所有者继续使用、重新分享凭据轮换/客户端刷新、节点暂停恢复、控制面离线停止监听、同一身份重启队列回放不重复计量、离线期间撤权不复活、机器撤权退出。机器/节点初始准备部分仍为仓储夹具，未冒充完整网页安装；网页接入衔接与CLI配对证据须组合解释。

已查看live-friend-created-en截图：顶部明确有复制订阅链接，不能笼统声称“复制入口被埋”；R03/R04聚焦重复链接区、手动检查区/成本区占位和编辑入口偏后。图标复制/显示/二维码已有适当辅助，可保留。手机页签三行、主内容多层卡片仍需重组。底部大空白可能来自捕获时页面尺寸变化，未据此单独立缺陷。

### DNS与续期批次结果

dns-browser.log：9项中7通过、2失败，72.11秒。DNS授权创建/未知响应原身份恢复、Token替换/撤销/草稿保护；DNS变更丢响应/准备态续接；额外AAAA检测、预期地址保存恢复和过期比较；DNS预览刷新/失败/过期证据隐藏均通过。供应商为合成，不写真实DNS。

两项失败均是续期：启用→关闭→停止任务通过，但随后重新启用返回409。首次诊断误把line26归于停止，捕获明确STOP_RESULT=200；第二次准确捕获重新启用响应（renewal-reenable.log），仍需核对旧签发夹具与当前原生CA约束。不能将旧external-test夹具的结果直接宣称为原生生产续期缺陷，也不能直接抹掉；D23此分支保留未验/需定位。服务端重新启用校验当前已完成部署、选择与未结束任务，界面恢复说明须与具体原因对应。

### 续期409根因与体验结论

renewal-state明确：停止请求200后，新任务仍awaiting_csr、工作流cancel_requested，策略disabled且active_request_id仍指向该未清理任务。configure的NOT EXISTS未结束任务准入正确阻止重新启用。调用当前既有runner完成取消清理后，工作流/任务cancelled，再启用200（renewal-cleanup：1通过，11.13秒）。测试将scheduled派发误认为内联完成清理；不据此判生产续期失效。

界面问题仍成立：CertificateRenewal的canEnable受已有policy绕过，待清理时仍能点击启用，只显示revision_conflict。归R06/R07状态解释，需显示取消清理中的阻塞、等待/刷新入口；清理完成后可启用。不要通过放松服务端未结束任务准入修UI。此结论只覆盖取消后再启用，实际CA续签证据继续区分原生与合成。

### Key授权与共享查询边界

cross-boundaries：1通过，7.33秒。[结构化结果](assets/2026-11-15-frontend-deep-review/cross-boundaries.json)。受限members:read Key访问成员200、越scope读取来源403；从真实网页确认撤销后同Key读取401。秘密未写截图或结果。

E03动态确认：单次来源改名后除了相关来源列表/详情，额外读取auth/methods、auth/session、system/status。本场景3个无关读取是实际观测，不推算全站请求/CPU/账单。E05关闭预览抽屉后请求仍继续，未观察取消，返回结果未显示在已关闭页面；确认取消信号缺口，不声称跨身份泄漏。原E04仍是源码分层判断，不要求为了评审重构。

### U4同一资源的网页到客户端闭环

server-live-chain：1通过，21.42秒。普通贡献者SPA添加服务器→生成配对令牌→真实Go CLI enroll→SPA添加Trojan节点→真实managed Agent加载本地测试证书→接收者SPA创建个人订阅→Mihomo导入并实际传输。不是拼接不同资源的截图；令牌未输出/截图。接收者分享授权设置沿既有API，分享UI另有同规则证据。此路径为手动TLS、环回传输，自动DNS/正式CA/公网范围继续明确复用同基线记录。

U2连续链首次运行确认初次导入与真实传输后，更新节点名断言失败；加入本次刷新响应等待后仍失败。移除不相关稳态等待的诊断运行另遇Mihomo tunnel closed，尚不能归产品或网络；保留原失败，并补抓取次数、任务状态和分阶段传输观察，不反复盲跑。

### U2更新断言根因与新增可读性问题

upstream-live-diagnostic的fetchCalls=2，当前同步succeeded且无错误，输出节点名已变为Imported-rename；并非更新未生效。render.ts:55–60在完整不透明ID后只保留用户名称前15字符，测试错误匹配完整Imported-renamed。已按实际输出契约修正断言，并保留首次与更新后真实传输断言；旧失败记录不删除。此前单次Mihomo tunnel closed仍保留为本地链路偶发观察，未把后续成功追溯替代该失败。

新增R13/P2：真实输出和Mihomo实际载入名称中，长内部标识优先、可读名称截短，用户在客户端辨认线路受影响。证据是生成配置中的名称，不冒充已观察客户端GUI。稳定身份、重名及DIRECT等保留策略隔离是必要约束；建议调整显示名组织与辨识方式时保留这些约束，不直接删唯一ID或随顺序重编号。

### U2最终连续链结论

upstream-live-final：1通过，14.87秒。SPA保存URL来源→导入→从详情继续创建订阅→Mihomo实际传输→SPA刷新上游→同一链接得到更新配置→Mihomo重载后实际传输；抓取2次，最终任务succeeded。外部上游响应为合成，Agent/TLS/客户端传输真实环回。此范围通过；命名可读性R13和已记录的一次本地tunnel closed不掩盖。

本阶段所有运行均已终态，正式源码没有改动。后续收敛逐项结论与证据索引，不再为已证明的同一事实重复运行。

## 最终覆盖补验与完成审计

final-coverage为4通过2失败：分组删除/影响、机器状态与缓存拒绝、订阅历史通过；活动筛选因请求未结束读取瞬态列表失败，使用情况末尾仍查旧Usage弹窗失败。未修改产品来迎合断言。final-access首次使用不存在的单组GET接口失败，修正为现有分组列表查询并取得revision。

coverage-corrections为4通过0失败（48.75秒）：活动等待请求稳定后保留原断言；使用情况改验当前Member usage内联入口；头像上传/非法SVG/取消/失败/公开展示/删除；公告对分组内外成员和移除成员的实际可见性，以及实际撤权后完整配置导出409（subscription_required_source）且秘密不显示。授权结果见final-access.json。上述旧失败仍保留在批次清单，不算产品缺陷或偷偷改写成功。

link-actions为1通过（5.32秒）：网页复制将当前有权链接交给隔离clipboard.writeText替身，QR生成SVG；源码确认QR使用相同URL，关闭后秘密内容隐藏。没有操作系统剪贴板或摄像头扫码验收声明。见link-actions.json。

最终人工查看machine-inventory-en、activity-real-en、subscription-history-en、source-usage-en、avatar-form-en截图：保留清楚的复制图标、黑色主动作、失败红色徽章、真实空值和焦点框；服务器页统计与说明过长、订阅三行页签、来源横向页签及密集灰色解释、账号安全动作靠后仍需改。归既有R02/R04/R06/R07/R09，不新增重复编号。用语义色和辅助图标建立扫读层级，同时压缩解释和卡片，不以增加颜色数量作为美观完成。

本轮最终结论见文首41项证据索引和frontend-review-plan.md的7条任务、41项能力及跨页面表。产品源码未变，复用同基线后端契约与公网生命周期，不重复全量回归。各运行均终态，问题合并到R01–R13/E01–E06，关闭条件与实施批次统一在综合结论。review已完成，缺陷未修复；Free、全协议组合、外部真实OAuth、原生客户端GUI、摄像头扫码及完整读屏不在本次已验声明内。
