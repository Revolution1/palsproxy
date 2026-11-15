# A8 跨角色任务与页面复核

## 范围与状态

本批属于原 A8.2/A8.3 和 D01–D39 的验收工作。新增验收环境只影响浏览器测试夹具。产品修复集中在分享与订阅的读取就绪保护、来源详情的键盘页签切换、分组预览会话和节点返回上下文。补验并核对完整任务目录后，A8.3已签收；A8其余四项继续，原计划验收48/55、86.3%。

使用正式 Worker、隔离 D1、正式会话与受限 Key。每个行为测试继续核对保存结果、请求次数、修订、秘密清理或权限结果。截图用于复核排版和品牌。

## 统一条件

- spaContext 固定中文桌面 1440×1000、英文手机 390×844。
- PALSPROXY_UI_AUDIT=1 启用减少动画，并在正式 API 转发前增加 200ms 延迟。此条件验证延迟下的操作，带宽限制及公网网络仍需另行验证。
- assertAuditSurface 检查实际减少动画偏好、持续动画、页面宽度，以及浏览器记录中的延迟 API 响应。
- activateWithKeyboard 使用 Playwright 的可见、启用条件和真实焦点，再发送 Enter 或 Space。每个任务采样其提交、确认或导航操作，保留各专项原有的输入、复选框、拖拽等检查。
- 查询初始骨架、前进后退、错误重试和失权清理继续由 navigation-accessibility-browser 与 resource-access-recovery-browser 验证。
- API agent 的终端执行以业务权限、恢复和幂等为验收维度。手机、语言和键盘条件应用于其网站配置与指导入口。

## 本批任务证据

下表文件均位于 apps/worker/test/integration。各行通过上述统一条件及原有业务断言。

| 任务与角色 | 对应原项 | 实际核对 | 文件 |
| --- | --- | --- | --- |
| 成员创建来源 | D09 | 类型草稿、隐藏字段校验、失败后同一请求重试、无重复资源 | source-create-browser.ts |
| 分享者管理来源 | D11–D12 | 策略冲突草稿保留、等待最新读取、分组扩员待确认、使用页撤回单人授权 | source-sharing-browser.ts |
| 成员创建订阅 | D03、D05 | 单次保存、隐藏选择展开校验、固定节点、响应式摘要 | subscription-create-layout-browser.ts |
| 成员管理命名链接 | D04 | 独立停用、改名、重置、取消零提交、默认链接隔离 | subscription-links-browser.ts |
| 成员应用模板与脚本 | D06、D17–D18 | 双阶段预览、固定版本与参数、显式应用、冲突及丢回执恢复 | recipe-apply-browser.ts |
| 管理者创建分组 | D15、D31 | 草稿保护、取消、请求结果不确定时幂等重试 | group-create-browser.ts |
| 成员维护公开资料 | D14、D25 | 本人简介保存、其他成员读取、文本注入隔离 | member-profile-browser.ts |
| 成员维护登录会话 | D25 | 真实会话列表、取消、撤销其他会话、丢回执重试、旧登录重新认证 | sessions-browser.ts |
| API 操作者配置 Key | D24 | skill 实际下载、任务预设、明确资源范围、秘密显示清理、资源名失权恢复 | automation-browser.ts |
| 服务器所有者接入 | D20 | 创建丢回执恢复、正式配对与上报状态、接入路径连续性 | machine-setup-browser.ts |
| 服务器所有者选择监控对象 | D19、D21 | 独立分页、搜索、选中恢复、失权后观测隐藏 | machine-monitor-picker-browser.ts |
| 管理员管理成员与邀请 | D29–D30 | 成员筛选、邀请领取与恢复、秘密清理 | admin-members-invites-browser.ts |
| 管理员设置站点 | D32 | 语言与资料保存、取消草稿、刷新后的持久值 | site-settings-browser.ts |
| 所有者设置访问规则 | D33 | 冲突、取消、普通管理员只读、成员邀请及 Key 限制 | access-settings-browser.ts |
| 管理员设置预算 | D34 | 降低限制影响、取消、保存和重载后的真实策略 | usage-browser.ts |
| 管理员治理来源 | D35 | 隔离、解除后交还所有者、保持暂停与私有边界 | governance-browser.ts |
| 管理员处理任务 | D36 | 同步取消、生成重新排队、实际任务终态及审计入口 | operations-browser.ts |
| 管理员发布公告 | D37 | 草稿、发布、成员可见、撤下、修改后的可见范围 | notices-browser.ts |
| 管理员查审计 | D38 | 筛选、详情、焦点、权限撤回后的数据清理 | admin-audit-browser.ts |

追加 subscription-rules-browser.ts 核对规则选择、固定选择、连续编辑及订阅链接保持。新读取保护的最终复验同时包括来源分享、订阅创建和失权恢复。

## 发现与修复

### 分享冲突后的旧策略基线

原来预览返回版本冲突后异步刷新来源与策略，恢复按钮立即可用。200ms 延迟下可在策略读取完成前保留旧草稿基线，再次生成冲突。

来源和策略读取成功前禁用恢复与提交，草稿继续保留。测试明确挂起策略 GET，检查恢复和预览按钮禁用，释放读取后保留草稿并实际保存。

### 订阅保存后重新进入旧缓存

原来保存成功返回概览后，新的 GET 尚未完成即可再次编辑。连续修改规则时，会用旧修订初始化表单，并把自己的保存误当作外部冲突。

编辑入口等待当前读取成功，高级编辑的恢复与提交也使用读取就绪状态。useVersionedForm 接收可选 readReady，使加载最新和保留草稿共用同一保护。已有调用默认行为保留，两个已确认受影响的流程接入此状态。

### 来源页签聚焦提前导航

来源详情曾在聚焦页签时自动切换，未保存草稿的离开确认会在 Enter 前打开。现与订阅详情一致，显式激活才切换。测试检查只聚焦使用页签时仍保留分享页且不出现确认，再按 Enter 验证取消离开。

### 测试夹具清理与键盘等待

延迟放大了请求结束时页面关闭的竞态。夹具在等待前读取请求头，只忽略已确认关闭页面或浏览器取消的响应。键盘工具等待控件启用，避免向加载中的禁用按钮发送无效按键。页签需要产生中间页面时，测试等待实际选中状态再继续。

## 视觉检查

本批截图位于 /Users/revol/Documents/Codex/2026-10-29/wo/a8-task-matrix。

- brand-alignment-browser 精确比较演示与真实页面的 logo 资源、字形尺寸、间距、字重及 favicon，覆盖桌面与手机。
- source-design-pairs-browser 采集相同来源任务的创建、详情及手机元数据布局。真实表单增加了已定稿的格式、同步、记录等字段，沿用宽度与分区层级，长表单通过内容滚动和固定操作区保持可操作。
- subscription-design-pairs-browser 覆盖列表、详情、创建、输入和高级页的桌面/手机配对。真实高级页采用折行页签与单列卡片，页面宽度检查通过。演示高级手机页仍有横向溢出，此差异明确保留在对照结果中。
- 已查看来源创建桌面配对、订阅高级手机配对，以及前序 Naive 来源与服务器连接页的截图。其他本批截图按任务文件保留，完整逐页人工签收仍待继续。

## 验证记录

- /tmp/palsproxy-a8-task-matrix.log 首批 26 项报告中 18 通过、8 失败，包含夹具关闭错误。读取和键盘等待修正后，受影响任务组 /tmp/palsproxy-a8-task-recheck.log 为 10/10。
- /tmp/palsproxy-a8-sharing-security.log 扩展批次 10/11 通过。分享场景用于定位并修复实际读取竞态与页签行为，最终 /tmp/palsproxy-a8-sharing-final.log 为 1/1。
- /tmp/palsproxy-a8-navigation-recovery.log 为 3/4，订阅连续编辑揭示旧缓存问题。最终 /tmp/palsproxy-a8-version-readiness.log 四项全部通过，覆盖规则、创建、分享及失权恢复。
- 类型检查与构建使用 /tmp/palsproxy-a8-check-final.log、/tmp/palsproxy-a8-build.log。全站只运行一次，687项中686通过、0失败、1项可选原生配置校验因未设置环境变量跳过，411661ms，结果记录在 /tmp/palsproxy-a8-full.log。最后的共享读取逻辑调整使用上述四项专项复验。

## 生命周期、加入与独立 API 整批补验

沿用上述统一条件，追加以下任务。相关截图在 /Users/revol/Documents/Codex/2026-10-29/wo/a8-lifecycle-matrix。

| 角色与任务 | 核对结果 | 证据 |
| --- | --- | --- |
| 新成员加入及登录返回 | 过期邀请、检查失败重试、GitHub 回调后加入、一次消费、回调重放拒绝、已用邀请提示 | invitation-join-browser、login-return-browser |
| 来源所有者同步与生命周期 | 后台同步成功/失败/重试、取消、影响预览、版本冲突、暂停及删除 | source-sync-browser、source-lifecycle-browser |
| 成员恢复订阅 | 历史恢复、过期预览、取消与丢回执幂等恢复 | subscription-restore-browser |
| 资产所有者维护版本 | 固定版本浏览、上一版本、只读代码、绑定版本保护、删除与丢回执恢复 | recipe-library-browser、recipe-deletion-browser、recipe-version-deletion-browser |
| 服务器所有者维护域名证书 | DNS 六类恢复/分离操作，证书申请与恢复、节点探测 | dns-operation-browser、certificate-workflow-browser、node-probes-browser |
| 管理员及普通成员维护分组 | 后台概览下钻、独立后台分组编辑、取消草稿、删除影响与恢复、普通成员分页查看名单 | admin-overview-drilldown-browser、group-editor-browser、group-delete-browser、group-roster-browser |
| 独立 API agent | 从已构建 skill 发现能力，以受限 Key 上传脚本、真实预览、创建 sing-box 订阅、显式升级版本、保留链接并下载；越权来源和后台操作拒绝 | 2026-11-07-skill-acceptance.json |

邀请测试使用正式 Worker OAuth/PKCE、状态 Cookie、成员绑定与会话路径，供应商响应由受控夹具提供。公网 GitHub 验收仍归 A8.5。浏览器清除 Cookie 后重新加载页面，避免把旧内存会话当成新访问者。共享夹具保留重定向及多个 Set-Cookie。

实际修复分组影响确认关闭后立即重开复用旧快照的问题。每次确认会话使用独立查询键，分页只在当前确认会话内复用。订阅恢复测试的模拟时钟与重载不会再丢失慢请求证据，夹具按上下文记录已完成的延迟请求。

独立 skill 验收发现旧指南把新脚本写入 template 字段。指南已改为 script 字段，保留旧绑定兼容说明；重建包后独立执行成功。实际输出为一个连接、一个选择组和 DIRECT，报告保留规范路径和旧兼容路径的区别。

生命周期首轮 22 项中 18 项通过，修正后失败的四项定向复验 4/4。邀请 1/1（含中英），后台与分组 5/5，独立后台入口复验 1/1，资产库通过。已人工查看英文手机邀请和证书申请截图，布局无横向溢出。集中回归 /tmp/palsproxy-a8-batch-full.log 为687项，686通过、0失败、1项可选原生配置检查跳过，415022ms。类型检查与构建通过。最终构建解包内容与独立agent实际读取的skill逐文件一致，压缩包时间戳导致的哈希变化不代表内容改变；隔离服务与临时凭证已清理。

归档节点在慢网下加载前立即返回曾丢失归档筛选。列表现在把筛选上下文传入详情，返回和页签切换都保留它；测试等待真实详情路由和返回链接挂载后执行返回，避免操作旧页面的同名链接。最终 /tmp/palsproxy-a8-node-final.log 1/1通过，覆盖中英、编辑/暂停恢复/归档、失效身份及受限Key结果。节点修复后类型检查与构建通过，完整回归未重复启动。

## 仍待签收

### 后台与资产页面成组对照

本批新增 admin-design-pairs-browser，统一采集后台概览、用户、邀请、站点、访问、公告、治理、预算、运行、审计十页的演示/真实桌面与手机截图，共40张。最终手机视口采用规格要求的375px，桌面1440px；隔离API创建来源、邀请、分组，来源进入实际排队状态。布局观察记录同时保存标题层级和页面宽度。资产库、代码/参数与服务器接入继续使用已有专项截图。

人工对照确认后台导航原来缺少演示的四组结构，用户管理多了一层整页卡片。现复用同一导航数据渲染桌面/手机，恢复概览、用户与邀请、站点、资源与运行四组，并使用对应Lucide图标；独立成员分组入口保留。用户管理改为页面级标题、说明与邀请主动作，表格独立成区，现有角色/状态/分组筛选继续保留。

已查看概览、用户、站点、访问、预算、治理、运行、邀请、审计及资产库截图。真实概览采用九项明确口径统计与来源/任务/服务器关注区，满足实际管理信息密度；模板资产按内置/上传/共享分类并区分JSON模板和JS脚本。站点预览使用已定稿双P品牌，演示遗留的p字母标识不作为当前品牌依据。真实界面省略演示环境横幅，标题位置因此上移。以上差异明确保留。

这一批截图证明已检查的布局及列表状态。公告生命周期、成员停用恢复、邀请秘密清理与键盘错误反馈仍引用行为用例结果；其余逐页字段/状态签收继续开放。新增后台布局、管理成员/邀请及表单可访问性集中6/6通过，资产与服务器接入专项2/2通过，最终375px采集1/1通过（/tmp/palsproxy-a8-admin-pairs-final.log）。截图还发现服务器接入和来源提示沿用早期仅Trojan/三种SS的说明，现双语改为按所选协议填写、查兼容矩阵及按需配置证书，避免旧提示误导当前已实现能力。文案后服务器接入复验1/1（/tmp/palsproxy-a8-setup-copy.log）。本批唯一全站回归687项，686通过、0失败、1项可选原生检查跳过，411339ms（/tmp/palsproxy-a8-layout-full.log）。最终类型检查、构建及diff空白检查通过；本批自启演示服务已停止。

A8.3的统一条件任务抽查已覆盖原角色目录，独立只读复核未发现遗漏的原任务类型。A8.2继续逐页人工对照和字段/状态签收。

- 所有页面字段/状态签收；后台概览及独立分组入口已分别人工对照，不能继续重复列为未检查。
- 原 A5 协议与公网缺口保留，已通过的本地 DNS/证书任务不重复计作待实现。

原 A8.4/A8.5 的能力矩阵、发布许可、外部 OAuth、Cloudflare、DNS/CA 和真实网络验收继续独立跟踪。未部署或修改用户现有实例。

### 分组、成员资料与资产组合复核

2026-11-07继续核对D14–D26的实际组件、原规格和行为断言。分组桌面/手机、创建/编辑以及成员资料共16张演示/真实截图重新采集；分组另在375px采集后台独立入口。已人工查看分组桌面对照、手机编辑对照、后台分组手机和成员资料手机对照。真实分组保留头像名单、有效成员数和归档状态，以两列卡片利用可用宽度；手机单列且编辑底部保存/取消可见。成员资料使用规格允许的侧栏Sheet，显示真实可见分享、分组与简介，区别于演示居中Dialog；不复制演示伪节点数。

检查发现分组列表授权失败后，列表内容虽隐藏，外层编辑窗口仍持有旧组名和草稿。Groups现复用queryAccessDenied，403/身份失效或失去管理身份时隐藏并清除创建、编辑和生命周期操作；503仍保留草稿。中英零写入、503保留、403关闭、重试不重开旧窗口专项通过（/tmp/palsproxy-a8-group-recovery.log，1/1）。首次用例错误地通过可访问角色查找已被模态窗口隐藏的背景提示，改用明确DOM定位后复验，产品逻辑未因此改动。

资产详情原来无法选择schema_version=2模板必需的脚本，现复用固定版本选择器和参数组件，两个阶段参数分别传入正式preview API；缺少脚本时不可试运行，改变参数清除旧结果，选择不自动应用。脚本选择后收起候选列表，避免手机重复堆叠。初次组合及原应用/成员分组流程4/4通过（/tmp/palsproxy-a8-composition-browser.log）；收起选择器后的组合及375px分组对照2/2通过（同批另一恢复用例的夹具定位修正见上），日志/tmp/palsproxy-a8-group-final.log。已查看英文375px组合试运行截图。

本次还确认原A4.2的“来源逻辑别名”不能由节点output_aliases证明；早期模型记录的措辞过宽。来源company/daily与source_id的映射、模板绑定及SDK上下文必须共同实现和验证，不能只加网页输入。该项正在本批完整补齐，最终结果以当前状态与原条款表为准。本节的截图/定点验证不单独构成A8.2全部签收。

本批最终补齐结果：来源别名已进入同一输入契约、授权后候选、SDK、本地测试工具、模板显式绑定、保存/下载/复制/恢复与差异展示。双语资产缺失/重复绑定及组合试运行2/2、订阅高级填写/试运行不应用/保存刷新/原链接输出1/1通过；已看source-alias-preview-en与asset-composition-preview-zh-CN。词条初次误置嵌套导致浏览器失败，移到根级后仅重验两项。脚本版本选择收起候选列表，来源别名显示当前可读取的名称和字段旁错误，沿用现有控件与中性色。唯一全站回归692通过、0失败、1可选项跳过；原A4.2证据缺口补正，不另加进度分数。A8.2其余逐页字段/状态仍按原要求继续签收。

## D03 已有失败来源恢复与本地 SDK 对齐

创建订阅的来源列表已显示远程同步状态，自有无节点的订阅来源可直接重试，沿用正式刷新间隔与版本校验；朋友来源不显示所有者操作。列表按排队状态轮询，重试不会自动选择曾被用户选择“稍后”的来源，草稿和最终一次创建保持。subscription-inline-source-browser.ts 不再通过 API 绕过网页恢复：中文桌面/英文手机均通过新建失败→稍后→列表重试→手动选择边界验证，正式保存仍一次。测试仅将夹具上次尝试时间移过站点冷却期，不改变产品限制。日志 /tmp/palsproxy-source-recovery-browser-accepted.log，截图沿用 a8-final-pairs/subscription-inline-failed-{zh-CN,en}.png，已检查英文手机排版。

本地脚本与模板工具使用 RecipeInputNode 安全元数据，支持共享契约全部协议，拒绝同源别名不一致或跨源复用别名；实际渲染保留完整节点类型。CLI 定向 10/10 通过。此批补齐具体缺口，不据此将整个 A8.2 视为已签收。

本批集中验收：pnpm check / build 通过；唯一全量 pnpm test 为 697 项、696 通过、0 失败、1 可选原生检查跳过，411.5 秒（/tmp/palsproxy-sdk-recovery-full.log）。D03 恢复与创建布局各 1/1 通过（/tmp/palsproxy-source-recovery-browser-accepted.log、/tmp/palsproxy-source-picker-layout.log）。未改 Agent，未重复其完整回归。

## D27–D39 当前管理员页面复核

复核正式 `features/circle/workspace.tsx` 路由及其组件，不以演示 `pages/admin.tsx` 或 11 月 2 日的缺失表作为当前实现。下表记录当前具体证据；不将代码审查冒充本轮重新运行。

| 页面 | 字段、操作、权限及恢复证据 | 当前结论 |
| --- | --- | --- |
| D27 登录/加入 | login-return-browser / invitation-join-browser：目标授权、临时错误、邀请过期、领取一次与进入订阅 | 原“成功落到不存在页面”缺口已有修复证据 |
| D28 管理概览 | AdminOverview / admin-overview-drilldown-browser：真实问题、任务深链、清除筛选 | 已有业务入口，不再是用户页重定向 |
| D29 用户 | Members / admin-member-details-browser：搜索/角色/状态/加入时间，停用、恢复不复活会话与 Key、角色调整、最后 owner、焦点恢复 | 本轮补齐详情与列表失权清理，见下方专项 |
| D30 邀请 | Invitations / admin-members-invites-browser：创建者、有效期、按需领取链接、关闭秘密、撤销确认与旧路由 | 按需恢复链接已实现，旧缺口不再适用 |
| D31 分组 | Groups administration / group-access-recovery-browser / group-roster-pairs-browser | 复用圈内组逻辑，已有后台入口和失权恢复证据 |
| D32 站点 | SiteEditor / site-settings-browser：名称/说明/帮助/时区/语言、预览、保存重载与取消 | 完整字段已实现；时区文本允许合法 IANA 值，不照搬演示有限选项 |
| D33 访问 | AccessSettings / access-settings-browser：环境门控、owner 编辑、admin 只读、冲突/取消、影响说明 | 登录环境约束不由面板绕过，恢复说明可见 |
| D34 用量 | UsageSettings / usage-browser：真实采样，资源/执行/存储预算，降低影响及取消 | 按业务分区替代演示单列短表，保留全部原任务 |
| D35 治理 | SourceGovernance / governance-browser：错误、隔离/解除，失权清理 | 解除后仍待所有者处理，不恢复分享或泄露凭证 |
| D36 运行 | Operations / operations-browser：真实任务取消/重试及终态、组件配置状态 | 运行配置不冒充健康；可操作性由真实任务决定 |
| D37 公告 | Notices / notices-browser：草稿、受众、发布、成员可见、撤下、修改 | 与订阅的一次保存流程分开 |
| D38 审计 | admin-audit-browser：URL 筛选、脱敏详情、403清理、焦点 | 保留只读边界 |
| D39 通用 | admin-form-accessibility-browser：错误关联、键盘、零写入；managed-record-browser：记录归属 | 这些证据仅覆盖相应子项，其他页面仍按原清单逐项签收 |

本轮人工查看既有 `a8-page-pairs` 成对截图：site/users/limits/notices 的桌面、access/resources/operations/audit 的手机，共 16 张。保留双 P、Neutral、独立后台侧栏、卡片/表格层级；正式用量的分区与采样、任务的真实状态及治理的权限说明均是设计任务的落实，不回退为演示数据。站点预览使用批准双 P，演示旧预览字母标不作为复刻目标。普通用户表与后台账户表的身份字段有意不同。概览/邀请和全部字段状态不以这 16 张截图替代完整验收。

D29 实际修复：详情重新读取 503 时保留角色草稿、显示统一错误/请求编号与重试，禁止保存未确认状态；详情或列表返回 403 时卸载弹窗与表单、清除详情草稿，恢复不自动重开。明确重新打开会先重读，缓存旧 403 不阻止恢复，也不会短暂展示失权数据。复用 QueryView、queryAccessDenied、Feedback 及原版本化表单，不另建权限机制。

新增 admin-member-access-recovery-browser.ts 覆盖中英上述状态、恢复后角色回到持久值、零写入；与原 admin-member-details-browser.ts 集中 3/3 通过（/tmp/palsproxy-admin-recovery-browser-final.log，21.9秒）。类型/构建通过（/tmp/palsproxy-admin-recovery-{check,build}.log）。已查看最新英文手机异常详情截图 `a8-final-pairs/admin-member-read-recovery-en.png`。这次只改两个前端组件，沿用上一批 696 通过/1跳过的全量基线，只复验受影响流程，无重复全站回归。A8.2 仍待其余页面整体签收；原计划 86.3% 保持。

## D01–D13 与 D39 当前复核

本批只读对照正式组件、原页面规格及具体浏览器断言，修复下述 D09 实际缺口；下表不表示重新运行所有历史用例，也不把原条款缩减成表中抽样。

| 原项 | 当前具体证据（integration 下测试文件） | 当前结论 |
| --- | --- | --- |
| D01/F03 | subscription-legacy-navigation-browser，URL 页签及旧地址零写入映射 | 原旧地址缺口有修复证据；全站导航由 A8 汇总 |
| D02 | subscription-list-browser、subscription-actions-browser | 服务端搜索/客户端/状态、URL恢复、基础节点数/更新、生命周期已覆盖 |
| D03/F01 | subscription-create-recovery-browser、subscription-inline-source-browser | 一次创建、丢响应同键重试、原位添加、已有失败来源恢复已覆盖 |
| D04 | subscription-overview-browser、subscription-links-browser | 概览、按需秘密/二维码、独立命名链接、重置暂停、成本流程已覆盖 |
| D05 | subscription-rules-browser、subscription-aliases-browser、subscription-source-updates-browser | 自动规则/固定ID/别名、变更检查、保存与原链接保留已有证据 |
| D06 | subscription-script-binding-browser 及参数专项 | 只读源码、固定版本、组合与参数、试运行零持久修改、显式应用已覆盖 |
| D07 | subscription-restore-browser 及 history/configuration 专项 | 差异预览、取消、过期预览和丢回执一次恢复已有证据；不以活动页替代 |
| D08 | source-cards-browser | 分类/搜索/卡片、多选、详情及用于订阅已有证据 |
| D09 | source-create-browser、headers/import-settings/refresh 专项；本轮 resource-access-recovery-browser | 保留原私有默认、同步阶段与参数；补齐名称编辑期间503可见反馈和重试 |
| D10 | source-nodes-browser 与正式 SourceDetail | 独立节点操作、所有者页签、托管跳转及凭证不展示已有证据 |
| D11 | source-sharing-browser | 分享/IP共同预览、明确保存、冲突保草稿、逐人撤回及下载拒绝已有证据 |
| D12 | source-usage-browser | 绑定/获取/空态、授权途径与窗口口径已有证据，不冒充在线人数 |
| D13 | source-lifecycle-browser、SourceHistory 及 nodes 历史断言 | 影响确认/取消、暂停保留、删除与历史分页已有证据 |
| D39 记录 | subscription-overview-browser、managed-record-browser；新增 resource-record-drafts-browser | 本批补来源/服务器取消、清空仅草稿、独立保存与来源分享/节点不变的中英实测 |

D09修复复用 QueryView 和原 useVersionedForm：读取503时保留名称草稿、显示错误/请求编号与重试，在成功重读前禁保存和冲突确认；重试成功后保持草稿、恢复保存。403依旧清除编辑器，恢复后不自动重开。SourceEditor 接收 readReady 和反馈插槽，不新增请求或后端权限逻辑。错误提示放在原编辑页标题下；ResourcePage 增加可选返回文案，来源名称编辑显示“返回来源详情”，其他调用保持原标签。

D39专项只记录正式网络写入：取消修改和清空草稿均零请求，第一次保存与最终清空保存各一次独立 /record PUT。服务器界面在保存后的正常异步刷新完成后再编辑；来源记录保存不改 sharing、nodes、status。中文桌面与英文手机通过（/tmp/palsproxy-resource-record-final.log，1/1，12.3秒）。来源恢复增强用例验证503提示、禁保存、重试保草稿、403清理与恢复不重开；最终截图与结果见 /tmp/palsproxy-source-read-layout-final.log。类型/构建通过 /tmp/palsproxy-source-final-{check,build}.log。本轮没有重复全站回归，沿用最近697项基线并验证受影响流程；A8.2整体尚不提前签收，原计划86.3%。

## A8.2 本地逐页签收（2026-11-07）

本节是当前结论，前文“仍待签收”保留为各批次时点记录。原范围不变：D01–D39、F01–F04，每页的入口、字段、操作、状态、权限、保存/成功/恢复和演示布局分别依据本文件逐页矩阵、具体行为断言及成对截图复核。独立只读审查结合当前组件和测试断言确认，最近 D03/D09/D29 以及下述 D18 缺口修复后，已有证据足以签收 A8.2 的本地页面条款，不再因历史“待签收”字样重复开启同一轮审查。

### D14–D26 补充证据归属

| 页面 | 行为/恢复证据 | 布局与边界 |
| --- | --- | --- |
| D14–D16 | member-directory、member-profile、member-groups、group-roster、group-impact/delete、my-shares 各专项及本文件分组恢复补验 | 目录/资料与分组成对截图；公开资料不显示邮箱/私人订阅；分享统计是绑定/获取，不冒充在线 |
| D17–D18 | asset-library、recipe-versions、recipe-apply、recipe-composition-preview、recipe-source-alias 专项 | 内置/上传/共享分类、独立版本页与只读代码；模板与脚本固定绑定，测试不应用；下面新增503恢复证据 |
| D19–D20/F04 | machine-attention、machine-setup、machine-monitor-picker；真实Agent/客户端纵向记录 | 列表分层健康、接入连续流程、短期令牌、正式enroll、上报与运行；界面与实际运行证据分开 |
| D21–D23 | machine-detail、node-detail、machine-access-recovery，DNS/证书申请/恢复/续期专项及本文件生命周期矩阵 | 五任务页签、独立节点、真实用量/记录、内联DNS/证书；暂停/恢复、503降级、403清理；公网链路另归原A5/A8.5 |
| D24–D26 | automation、member-profile/avatar、sessions、activity/targets 专项及独立skill执行记录 | 真实Key范围/一次性秘密/skill下载，个人资料与会话、只读活动及授权目标跳转 |

D01–D13/F01–F03 与 D27–D39 的逐页字段及行为见前两节，不以单次截图或“页面存在”替代。布局证据还包括来源/订阅成对、成员与分组16张、后台40张采集及16张当前人工对照、资产应用/参数、服务器接入/监控/节点和品牌专项。按已确认决定保留真实状态、手机排版、Sheet资料视图及批准双P；不复刻演示占位数据或旧字母标。

### D18 最后恢复缺口及验证

RecipeDetail 原先对任何读取错误清掉 data，503 会卸载 RecipePreview 并丢失来源、别名、脚本固定版本和参数。本批改为只在明确失权时清除；复用 QueryView 保留临时失败的输入。RecipePreview 接收上层读取就绪状态，并结合来源查询状态禁运行、清除旧结果；成功重读不自动执行。来源权限明确失败时清除选择/别名；资产403卸载整个预览，恢复后不沿用旧输入。

增强 recipe-composition-preview-browser.ts 使用正式双阶段预览，验证中文桌面/英文375px：503保留来源勾选、daily别名、Port=7899、脚本版本与Group name；运行禁用、旧结果消失；重试后输入保持且不自动执行；403清除，恢复显示默认参数、空选源；整个过程只一次preview请求、零订阅写入。与原来源别名用例集中2/2通过（/tmp/palsproxy-asset-recovery-browser.log，19.5秒）。类型与构建通过（/tmp/palsproxy-asset-recovery-{check,build}.log）。已查看 a8-final-pairs/asset-preview-read-error-en.png 的最终手机排版，原组合试运行截图同步更新。

### 签收范围与进度

**A8.2 已证实，A8 为2/5；原计划49/55条，九批等权88.5%。** 最近完整回归697项中696通过、1可选原生check跳过；其后D29/D09/D18和记录专项按受影响流程验证，没有因小改动重跑全站。API/权限仍复用原服务，无后端能力改变。

此结论不关闭 A8.1（依赖原A5功能范围），也不关闭 A8.4/.5。A5.5公网DNS/CA、A5.6其他协议身份及公网探测、A5.7原兼容矩阵剩余组合、外部OAuth/Cloudflare实际环境、三项依赖原文告知仍保留。页面本地签收不代表已部署、真实公网验证或整个产品完成。
