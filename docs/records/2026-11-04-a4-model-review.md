# A4 模型复核

对照 page-specifications.md 第 3 节和 subscription-engine.md，当前订阅共享契约只有 template.recipe_id/version，数据库只有 template_recipe_id/template_version。该字段实际可绑定脚本或模板。旧订阅按原资产类型解释，升级不能把旧脚本当成模板，也不能改变既有订阅链接。

compileStoredRecipe 当前根据 payload.kind 二选一。脚本返回完整 RecipePlan，模板根据所有候选节点独立生成 RecipePlan。组合执行必须让模板消费脚本处理后的受控草案，包括节点选择、展示名、分组与规则；将两份计划拼接或让模板重新使用全部候选节点，会覆盖脚本筛选且偏离既定运行顺序。

下一步实现边界如下。

- 共享绑定契约分别表达模板和脚本的固定版本、参数、来源别名，明确省略保留与 null 清除。
- 上传 bundle 和版本读取保持旧格式可读，新增参数定义在上传、试运行、订阅保存、下载中共用校验。页面按 schema 生成参数表单。
- 组合编译器复用 NodeRef 校验和可信渲染器，模板结构绑定只能引用已授权输入与脚本草案。单模板、单脚本、默认处理保持既有行为。
- create/update/clone/list/detail/preview/download 及数据库最终事务校验一起迁移，订阅令牌和来源权限继续有效。
- 下载身份只读取当前订阅实际绑定的两个固定版本，API Key 同时满足资产和来源权限，执行前后重新校验。
- 旧脚本、旧模板、组合四种处理路径需要数据迁移和正常入口测试，再接高级页的只读代码、未保存输入试运行及显式应用。

此记录为代码与设计差异复核，A4 功能尚未实现。现有文件位置为 packages/contracts/src/subscriptions.ts、recipe-upload.ts，apps/worker/src/services/subscriptions.ts、subscription-template.ts、subscription-download.ts、recipe-compiler.ts，以及 packages/subscriptions/src/template.ts。

## 组合模板基础

recipe-template 新增 schema_version=2 的显式 script.nodes/script.groups/script.rules 绑定，compileTemplate 可接收脚本草案，并通过 prepareRecipe 对当前输入重新校验，再返回模板 base 与脚本计划。现有 schema_version=1 保持原行为。此基础支持脚本选择、展示名、分组及规则的完整传递，尚未接通订阅双绑定、参数、模板扩展合并和公开组合试运行。

测试覆盖旧模板、脚本筛选及改名、来源撤销、缺少脚本输入、非法绑定、输入未被修改。测试初次用长展示名断言完整输出失败，确认现有渲染器按既定规则截取15字符后，改为短展示名检验组合传递。

组合试运行入口已接受可选 script 固定版本绑定。RecipePreviewService 读取两个版本，仅允许脚本与 v2 草案绑定模板组合，经同一编译器执行；最终事务重验两个资产及来源。普通试运行输入保持兼容。类型检查、构建通过，recipe-preview 测试正在运行，日志 /tmp/palsproxy-combo-tests.log。新增测试使用受控执行器返回草案，验证编排与撤权，不据此声明隔离执行器资源限制已经验收。订阅持久化双绑定、参数及组合页面仍待实现。

真实 Worker Loader 与公开 preview API 组合验证通过，日志 /tmp/palsproxy-combo-runtime-test.log。覆盖脚本改名/分组/规则传递、模板 base、固定旧版本、指定失败新版本、脚本范围不足 Key、错误脱敏及无订阅/IP副作用。类型检查与构建通过，订阅引擎文档及 skill 已同步实际组合试运行边界。

组合执行已收敛到 compileStoredRecipe 的可选脚本 payload 参数，复用现有编译入口，去除 preview 内独立组合规则。试运行继续承担资产读取、来源准备和最终权限复核。检查与构建通过，回归日志 /tmp/palsproxy-pipeline-tests.log。订阅存储及下载双绑定尚未接线，不能以共享编译基础代替完整订阅流程验收。

0051 新增可空 script_recipe_id/script_version，旧 template 字段继续兼容已存脚本。创建/编辑/复制/详情与下载已接线独立 script 绑定，省略更新字段保留、null 显式清除。保存时编译两个资产并追加各自事务读取守卫，下载按订阅绑定读取固定版本并调用共享编译器。此轮尚未完成新双绑定的完整新增/清除/复制实测和页面，不能关闭该流程。

当前代码串行重跑旧订阅模板/脚本、普通与组合试运行通过，日志 /tmp/palsproxy-dual-tests.log。前次完整回归在编译接口调整期间出现两个组合失败，当前定向重跑均通过；最终完整回归仍需重新执行。0051 仅在隔离测试使用，手动预览数据库尚未升级。

真实 Worker 完整订阅流程已分别验证旧绑定、script 单绑定、template+script 双绑定，3 项通过，日志 /tmp/palsproxy-dual-flow-tests.log。覆盖创建、读取、复制、普通编辑省略字段保留、固定版本、新版本显式应用、来源撤销后动态裁剪、双字段 null 清除及原链接继续使用。组合下载的客户端 base 设置已断言。下一步仍有参数、页面、旧数据迁移专项与完整回归。

前端编辑草稿已携带 script，独立脚本选择复用现有资产选择器并过滤脚本类型；错误展开与处理变更提示包含 script。列表和概览复用 ProcessingSummary 区分默认、旧自定义、独立脚本及组合处理。检查、构建已运行，完整浏览器选择/保存及截图待验证。旧配置选择器仍兼容历史混合资产，模板/脚本完整分类、版本选择、参数与只读代码页尚待继续对齐。

完整回归 /tmp/palsproxy-dual-flow-full.log 已结束，345项通过。其后中英真实浏览器选脚本、创建订阅、读取存储绑定及概览处理方式通过，日志 /tmp/palsproxy-binding-browser.log。英文手机创建长截图已检查，发现配置区块间距紧及清除脚本文案错误，已修正并通过检查/构建。截图捕获增加回到页顶，修正后截图重跑待完成。最新页面修改尚未包含在上述完整回归中。

GET /recipes 增加可选 kind=template|script，筛选先于分页，未知类型拒绝，OpenAPI 同步。模板选择区仅请求模板，独立脚本区仅请求脚本，旧已保存绑定继续可读。初次验证发现 SQL 漏绑定 kind 参数导致500，已补参数并重跑，日志 /tmp/palsproxy-kind-test.log 与 /tmp/palsproxy-kind-browser.log。当前修正后截图仍待查看。

所选资产现在通过 RecipeBinding 复用固定版本读取、QueryView、Collapsible 和懒加载高亮组件，展示名称/真实类型，支持前后固定版本与只读源码。服务端读取失权时隐藏缓存代码。检查、构建通过，中英文浏览器上传第二版本后选择旧版本并保存，确认实际 script.version=1，通过，日志 /tmp/palsproxy-binding-code-browser.log。新代码展开截图待目视复核，模板参数、订阅独立高级页及完整状态矩阵继续。

### 代码加载与创建恢复复核

代码区原先复用了整页骨架，且截图在高亮组件完成加载前捕获，不能证明真实源码布局。现在使用局部 shadcn Skeleton，并将加载占位移到 pre 外。浏览器等待实际 code 可见并断言全文与所选版本一致后才截图。新增页面宽度断言随即暴露长脚本撑宽网格的问题，已为高级区域设置 min-w-0，让代码只在自己的区域滚动。

创建请求已保存但响应丢失时，脚本选择器原先没有跟随其余字段锁定。现在共用 fieldsDisabled，重试继续使用原请求；中英文恢复测试同时断言模板、脚本选择按钮锁定，原有同请求/同幂等键/唯一订阅断言保留。

验证：pnpm check、pnpm build 通过；两个中英浏览器流程通过（/tmp/palsproxy-binding-ready-browser.log）。重新获取列表、概览、创建、来源编辑的桌面/手机成对截图，捕获测试通过（/tmp/palsproxy-binding-ready-pairs.log）。截图位于 /Users/revol/Documents/Codex/2026-10-29/wo/，文件前缀 subscription-pair-* 与 script-binding-create-*。本轮目视检查创建页桌面/手机对照和实际代码展开截图：Logo、Neutral 主题、双栏/单栏层级一致，长代码没有撑宽页面。真实来源分类、实际支持协议说明保留；测试来源数量不同，不以总页面高度作等价判断。成对截图为普通创建状态，不能代替尚未实现的独立高级页验收。

仍需完成：独立高级设置页、参数与输入上下文、试运行后显式应用、资产入口、更新记录/恢复及完整权限状态矩阵。代码区选择列表展开后的说明仍偏长，后续调整需保持版本选择和保存语义。A4 保持进行中。

本轮完整回归已结束，pnpm test 共 345 项全部通过（/tmp/palsproxy-binding-ready-full.log）。浏览器额外覆盖上述布局与恢复修正；未修改 Agent，也未迁移手动预览数据库或执行部署。

### 独立高级设置与显式应用

订阅新增 `?tab=advanced`，概览处理方式提供入口，刷新保留页签。高级设置复用 SubscriptionEditor 的处理模式、固定版本选择和 useVersionedForm，隐藏名称/来源编辑但保存时保留其原值与版本校验。普通创建入口仍为一次保存。代码支持前往所选固定版本资产，离开时复用全站草稿保护；保存成功显示统一反馈。

ProcessingPreview 允许选择当前保存配置或未保存修改，使用订阅实际 inputs（包括筛选、必需/可选和别名）以及固定模板/脚本绑定调用已有公开 preview 接口。预览结果组件从资产试运行页面拆出共享；切换输入或绑定时按完整配置重新挂载试运行，旧结果不冒充新草稿结果。预览请求没有订阅写入，只有“保存并更新”进入既有更新 API。说明文字已按真实订阅上下文修正，不能沿用资产页“全部节点、全部必需”的提示。

浏览器验证：中英两种语言创建 script v1 绑定，进入高级页并刷新，修改为 v2 后预览；服务端订阅仍为原 revision/v1。改用已保存配置实际请求 v1，切换上下文清除旧结果；前往资产触发未保存确认并可继续编辑。显式保存后 revision 加一、script=v2，名称、来源及原链接不变。通过日志 /tmp/palsproxy-advanced-browser.log（同一次运行的成对捕获失败另见下述原因；业务用例通过）。

截图：subscription-advanced-{zh-CN,en}.png 为实际脚本配置；subscription-pair-advanced-{demo,live}-{desktop,mobile}.png 为默认配置的基准对照。桌面与手机已检查。演示自身高级页代码卡片在 390px 下撑宽视口，首轮捕获测试在该基准失败；记录截图后只将该演示场景改为诊断输出，所有真实页面及其他基准继续严格断言无溢出。重新捕获通过，日志 /tmp/palsproxy-advanced-pairs.log。真实默认配置不展示并未执行的示例代码；手机页签可换行，长代码在区域内滚动。

未完成：内置处理的独立试运行接口、参数 schema 表单、来源编辑草稿与高级页跨页保留、过滤/增减诊断、独立生成配置抽屉、更新历史恢复及完整高级页布局收口。当前不能关闭 D06–D08 或 A4。尤其默认配置当前只提示尚未接入试运行，必须继续实现，不能视作已满足设计。

检查与构建通过；完整回归 /tmp/palsproxy-advanced-full.log 结束，345 项全部通过。未更改业务数据库、Agent、部署或外部服务。

### 内置处理的真实试运行

补齐 POST /subscriptions/preview（previewBuiltinSubscription），严格输入为 {inputs}。新配置预览契约复用既有安全预览字段，去掉不存在的 recipe_id/version。服务端复用 SubscriptionOutput.prepare、来源及托管权限事务守卫；无资产时仍执行 principalGuard，不因缺少资产绑定跳过会话/Key 有效性检查。默认分组名与成员计划通过 builtinRecipe 与下载渲染共享，默认生成的链接内容命名保持兼容。

页面在无模板/脚本时调用内置接口，已移除“未接入”的提示。API/skill 已同步操作、来源读取范围、optional/required 行为和 preview 不应用的边界。预览 settings 当前表示配置覆盖项，默认 {}；完整默认配置展示仍应在生成配置抽屉中完成，不能把它解读为下载没有默认设置。

验证包括：真实来源别名、可选缺失来源 omitted、默认分组/规则、来源读取 Key 无资产权限可预览、错误 scope/其他成员不可读、严格拒绝模板字段、脱敏响应、无订阅/IP 名额副作用，以及准备后来源变化/会话撤销的事务拒绝。默认计划与实际下载分组及规则一致性测试通过。pnpm check、pnpm build 和完整 pnpm test 348 项通过，日志 /tmp/palsproxy-builtin-full.log；前置 8 项定向日志 /tmp/palsproxy-builtin-targeted.log。

中英浏览器从 script v2 清除为内置后先试运行，确认订阅仍绑定 v2，再显式保存清除脚本，并从原链接成功下载，日志 /tmp/palsproxy-builtin-browser.log。已目视检查 subscription-builtin-preview-{zh-CN,en}.png：默认 PalsProxy 选择组和 MATCH 规则实际展示，保持 Logo/Neutral，手机无横向溢出。成对页面捕获重新通过（/tmp/palsproxy-builtin-pairs.log），仍保留演示手机溢出诊断，不将演示缺陷复制到真实页。截图均在 /Users/revol/Documents/Codex/2026-10-29/wo/。

本项补齐内置预览主线，不代表完整 A4 收口。参数、跨页草稿上下文、过滤与增减诊断、生成配置查看及更新记录/恢复仍需实现；全站 A5–A8 和既有待验收项继续保留。

### 处理诊断与可选来源解释

预览契约增加 diagnostics。共享 recipeDiagnostics 只比较安全投影，返回候选/输出数量、未纳入节点和改名；输入在来源授权、筛选、别名之后，输出在模板/脚本处理之后。没有猜测脚本内部过滤原因，也不把候选以外节点作为新增。内置处理返回相同候选/输出与空变化，组合模板保留脚本处理诊断。原有响应总大小限制和最终权限事务继续适用。

前端 PreviewDiagnostics 在资产和订阅预览中复用，使用 Badge、Collapsible 与现有查询组件。未纳入/改名列表按需展开；整个可选来源的 omitted 独立解释不可用、固定节点失配、筛选无匹配及未知原因。来源读取期间/失败后不使用旧名称，只显示输入顺序编号；当前有权读取才显示名称和入口。高级页不再请求/展示不能在该页编辑的来源候选差异，也移除创建/来源编辑才需要的重复隐私说明，保留应用前处理版本变更提示；来源编辑流程原有节点差异不变。

验证：真实 Worker script-preview 将两个候选过滤为一个并改名，单脚本与组合预览诊断一致，输出中不含原始服务器/密码；builtin 诊断明确零变化。6 项定向测试通过（/tmp/palsproxy-diagnostics-targeted.log）；完整 pnpm test 348 项通过（/tmp/palsproxy-diagnostics-full.log）。随后最终前端布局调整通过 pnpm check、pnpm build 和 3 个串行浏览器用例（/tmp/palsproxy-diagnostics-verified-browser.log）。

新增浏览器场景先保存朋友共享来源，再在隔离测试数据中撤回分享：预览跳过该可选来源、显示“来源 2”与原因，不显示原私有名称/入口，订阅 revision 不变。初次测试错误地直接绑定从未有权读取的来源，创建被正确拒绝，已修正为上述实际撤权顺序；没有放宽创建授权。原脚本绑定浏览器增加两个候选、真实过滤/改名明细，并继续验证试运行不发布、保存/清除及原链接使用。

截图目录仍为 /Users/revol/Documents/Codex/2026-10-29/wo/。subscription-processing-diagnostics-{zh-CN,en}.png、preview-omissions-{zh-CN,en}.png 和刷新后的 subscription-pair-* 已获取。检查手机诊断与省略说明：标签可换行、明细文字不溢出；长图恢复页顶捕获，避免固定导航出现在中段。高级页成对对照仍保留演示本身的手机代码溢出诊断，真实页面严格无溢出。参数、跨页草稿、细分规则错误与脱敏执行日志、生成配置及历史恢复仍待完成，A4 不关闭。

### 参数契约与本地执行基础

新增 recipe-parameters 契约与共享 resolveRecipeParameters，使用既有 Zod 解析受限标量参数定义和值。定义含 label/description、required/default、string 长度及枚举、number 边界及整数约束、boolean；最多 32 项，名称与值长度有界。未知字段、类型强制转换、矛盾约束、非法默认值、重复/非法枚举、嵌套和远程/可执行 schema 均拒绝。required 指必须存在，合法默认值可满足它；false/0/空字符串不会因真假值判断丢失。调用不修改输入对象。

定向测试发现 Zod record 对 __proto__ 可能先忽略再验证，已在转换前检查原始键；保留名称现在明确失败。公开 JSON Schema 导出可用，但实际解析仍需共享运行时验证，不将受限定义描述为任意 JSON Schema。

recipeContext 增加可选安全 params 投影，QuickJS 与 Worker Loader 传递相同值，旧无参数输入保持原形；未增加宿主绑定或网络能力。Worker 入口 runner 签名贯通可选参数，现有公开业务调用尚不传入参数。script:check 的本地上下文可携带 parameterDefinitions/params，在父进程与隔离子进程都使用共享解析器，只向脚本传已校验 params，不传定义。模板本地工具继续拒绝参数上下文，避免先接受后忽略。

定向 8 项测试通过（/tmp/palsproxy-params-targeted.log）：参数默认值/类型/枚举/边界、不可执行定义、未知字段错误不回显内容、真实 Worker Loader 多语言参数、QuickJS 本地实际参数效果及旧脚本兼容。pnpm check、pnpm build 通过。新增 recipe-parameters.js/context-parameters.json 示例，实际 script:check 成功生成 My group 分组，日志 /tmp/palsproxy-params-example.log。

本轮属于参数链路基础，未修改页面，因此不新增重复截图。资产上传与固定版本中的参数定义、绑定值持久化与复制/清除/迁移、模板参数插槽、线上 preview/save/download 贯通及 shadcn 参数表单仍待完成。API capabilities 不声明参数支持，网页和上传正文不能据此接受 params。A4 及整体目标保持进行中。

完整回归已结束，pnpm test 共 351 项全部通过，日志 /tmp/palsproxy-params-full.log。无手动数据库迁移、Agent 修改或部署。

### 固定版本参数上传与真实试运行

recipeBundle 的 script/template payload 可携带 parameterDefinitions，与已有加密不可变版本共同保存，旧无定义资产保持兼容。preview 输入增加 params、script_params，后者必须有 script 绑定；编译入口分别使用固定版本定义解析两套值。脚本得到校验后的 ctx.params，参数错误统一稳定代码，不回显内容。默认值随版本固定，新版本不改变旧绑定。

模板 v1/v2 增加 parameter_bindings，仅将参数名映射到 mixed-port/allow-lan/log-level 三个既有受控设置，不开放任意路径、表达式或凭证拼接。绑定值通过最终客户端设置 schema 再校验，未绑定 base 字段保留。错误参数与模板缺失绑定映射为 invalid_recipe_parameters；模板/脚本组合共用编译器并保留各自参数边界。template:check 接通同一解析与绑定逻辑。

真实 Worker 新增验证：缺失必填、类型/空值/未知参数、旧版本默认值、新版本追加、组合模板/脚本参数分别生效、上传非法定义拒绝、无 script 却传 script_params 拒绝、他人资产拒绝、预览无订阅/IP副作用及 OpenAPI可读取。另创建只有默认参数的双绑定订阅并下载，确认固定默认组名和客户端端口实际生效。自定义值仍只作用于 preview，未扩展订阅写入契约或持久化字段。

9 项初次定向通过（/tmp/palsproxy-param-versions-targeted.log）。新增本地参数测试最初漏算模板原有 log-level:error；实现正确保留该设置，已修正断言为 base 加显式覆盖，复验 4 项通过（/tmp/palsproxy-param-versions-final-targeted.log）。pnpm check、pnpm build 通过。公开 API/skill 与引擎说明已同步，网页仅新增参数错误双语提示，没有新参数表单，因此本轮不重复截图。自定义值的持久化/复制/清除/下载、表单及浏览器验收仍需继续。

完整 pnpm test 已结束，353 项全部通过，日志 /tmp/palsproxy-param-versions-full.log。无手动数据库迁移或部署，A4 与整体计划继续进行。


## 订阅自定义参数持久化与网页试运行

新增 0052：模板与脚本分别保存参数映射，原绑定身份与不可变版本不变。共享 binding 读取函数用于响应、普通更新保留和下载，复制重用完整绑定；保存与下载共用 compileStoredRecipe。省略绑定保留旧值，空参数映射使用固定版本默认值，null 清除绑定和值。组合 preview 仍使用独立 params/script_params，网页明确投影 ID/version，避免把订阅绑定中的 params 错传为 preview 的 script 字段。

已验证自定义参数保存/读取/实际下载、复制、普通改名保留、错误参数不提交、默认值重置、清除后原链接可用、复制品独立。0052 在隔离库回退列后重放，已有订阅响应与链接保持，未绑定的参数写入被约束拒绝；未迁移手动预览库。

验证证据：
- pnpm check、pnpm build 通过，构建日志 /tmp/palsproxy-binding-params-build.log。
- 完整回归 353 项通过，/tmp/palsproxy-binding-params-full.log；该次启动后新增的迁移测试另行验证。
- 参数真实链路测试 1 项通过，/tmp/palsproxy-binding-params-targeted.log。最初命令包含一个不存在的脚本测试路径，实际只执行参数测试；随后使用正确路径补跑，未将前一次宣称为两个测试。
- 新增迁移与既有 legacy/script/combined 兼容测试共 4 项通过，/tmp/palsproxy-binding-params-compat.log。
- 最后网页映射调整后检查/构建再次通过；真实浏览器 1 项覆盖中英桌面/手机，/tmp/palsproxy-binding-params-browser.log，验证保存参数进入试运行且订阅完全不变。

截图 /Users/revol/Documents/Codex/2026-10-29/wo/subscription-saved-parameters-{zh-CN,en}.png 已目视检查。Logo、Neutral、卡片边界延续原界面，无横向溢出。本轮是新增真实参数场景捕获，并非新一轮演示/真实成对验收。截图也显示当前不足：资产卡未展示已保存参数、手机版本按钮换行使页面较长；下一步参数表单需同时解决可理解性与空间安排。参数功能、A4 和完整计划均未关闭。

## 参数表单与高级页布局

共用 ParameterFields 已用于订阅创建/编辑中的资产绑定与资产详情试运行，组合 shadcn Input、Select、Label、Button；网页不提供源码编辑。默认值仅显示，不隐式写入 overrides；逐字段重置删除对应 override，全部重置清空映射。数字未输入完整时保留无效草稿并提示，不退回旧值；布尔值与含空字符串枚举用索引选项保持实际类型。字段校验复用共享 resolver，服务端仍为最终校验。版本变化保留参数并对不兼容类型/未知键提示，不静默删除用户值。

截图发现保存前摘要只比较版本、不比较参数，已补独立参数变化提示；按字段值比较，忽略映射键顺序。参数改动重置旧预览结果，试运行不保存，保存后实际下载采用新参数。资产详情复用同一表单，仅运行当前资产版本，不修改订阅。

布局参考既有 subscription-pair-advanced-demo-desktop.png：恢复模板/脚本桌面并列，手机单列；沿用 Logo、Neutral、侧栏与卡片边界。演示未包含本轮真实参数状态，角色/数据亦不同，因此此参考只证明布局取舍，不能作为完整同状态成对验收。最终 subscription-saved-parameters-{zh-CN,en}.png 已目视检查：桌面并列减少纵向滚动，手机无横向溢出；参数默认/自定义、重置及变化摘要清楚。版本使用带可访问名称和 tooltip 的箭头，避免长英文按钮换行。参数很多时手机仍较长，后续继续完整状态布局验收。

验证：
- pnpm check、pnpm build 通过，最终构建 /tmp/palsproxy-parameter-fields-build.log。
- 本轮完整回归 354 项通过，/tmp/palsproxy-parameter-fields-full.log；此后摘要/tooltip/双列修复另行定向验证，未将旧全量结果冒充最终代码全量。
- 最终摘要测试 6 项通过，/tmp/palsproxy-parameter-summary.log，包含参数重置、独立脚本变化和键顺序。
- 最终 2 项浏览器测试覆盖中英桌面/手机参数和既有版本流程，/tmp/palsproxy-parameter-fields-layout-browser.log。验证数字错误、布尔/枚举选择、试运行/保存/下载、重置不写入、资产页试运行；期间 tooltip 组合错误已修复并重跑。

剩余：版本切换的参数不兼容完整浏览器矩阵、资产分类/详情、跨页草稿、生成配置查看、历史差异/恢复及 A5–A8。A4 与整体目标继续开放。


## 版本参数不兼容与恢复

参数区新增仅移除失效字段的操作，保留仍有定义的值；旧未知键可见但不回显其值。类型错误仍保留原输入，不隐式转换旧字符串为新数字；显示该版本数值/整数区间与文本长度范围，帮助用户修正。继续复用共享 resolver 及 shadcn 控件。

新增真实浏览器流程（中英桌面/手机）：v1 字符串参数和旧字段 → v2 数值区间与新增必填布尔值，试运行/保存均拒绝，服务端订阅完全不变；返回 v1 能恢复旧字段值；再次进入 v2，单独移除失效字段仍保留其他输入，修改数值并显式选择 false 后试运行及保存成功。/tmp/palsproxy-version-browser.log 1 项通过。检查、构建及 355 项完整回归通过（/tmp/palsproxy-version-full.log）。

截图 /Users/revol/Documents/Codex/2026-10-29/wo/parameter-version-invalid-{zh-CN,en}.png 已目视检查。错误位于对应字段及操作结果，手机无横向溢出。该错误状态演示无同数据基准，不冒充完整成对验收；Logo/Neutral/桌面双列继续沿用已确认基线。预览错误与保存错误分别保留请求编号，尚可进一步精简重复说明。

下一项生成配置 Drawer 的实现边界：按 page-specifications.md 展示目标格式、生成时间/订阅版本与脱敏标识。先核实当前生成和历史产物区别，不能拿节点候选列表当最终配置，也不能用最近保存时间冒充本次生成时间。默认脱敏路径复用编译/渲染与最终权限复核；完整查看/下载必须继续走独立授权和分发校验。随后历史差异/恢复继续按当前权限重新验证，不复活撤销来源。此处为下一实施入口，尚未实现。

本轮重新捕获 subscription-pair-{list,detail,create,inputs,advanced}-{demo,live}-{desktop,mobile}.png，共 20 张，/tmp/palsproxy-version-design-pairs.log 通过。已目视核对本轮涉及的高级页：真实页沿用桌面双列与品牌侧栏，未绑定时不展示演示占位源码；实际仅一个来源，演示两个来源，数据差异不做像素一致断言。手机真实页无横向溢出；演示高级页既有溢出继续单列。生成配置入口与历史仍缺失，截图不构成 A4 完整验收。其余新捕获页面未在本轮逐张目视重新验收。

## 当前生成配置：脱敏 API 与只读 Drawer

实现 POST /subscriptions/{id}/configuration-preview（空对象请求）及共享响应契约/OpenAPI，概览与高级设置提供查看入口。新应用服务复用 SubscriptionService 读取当前绑定、SubscriptionOutput 选择来源、compileStoredRecipe 和同一 renderMihomo；安全节点投影在 YAML 序列化前替换连接地址/SNI、端口和密码，避免先生成带秘密文本再做不完整字符串替换。输出保留实际组/规则/参数结果；生成时间为本次时间，订阅修订独立标注。此处不是历史产物，也不声称分发准入已通过。

生成末尾将订阅修订与 Key guards 放入现有来源/资产最终校验的同一事务；来源变化、版本冲突和授权撤回不返回结果。Key 需要订阅、来源及所用资产的读取范围。默认无凭证分发、不保留历史、不预留名额。完整配置仍走原订阅下载链路；Drawer 中独立完整查看/下载操作尚未实现，不能据此关闭该项全部范围。

页面复用 shadcn Sheet、TanStack Query 和现有懒加载 highlight.js，自动生成，支持重新生成；失败隐藏旧结果，关闭卸载并清除缓存，重开重新请求。使用 SheetTrigger 恢复键盘焦点，入口按钮在编辑表单内显式 type=button，避免误提交草稿。英文手机全宽，桌面右侧抽屉，代码在自身区域横向滚动。

验证与证据：
- pnpm check、pnpm build 通过，/tmp/palsproxy-config-build.log。
- 全量 356 项通过，/tmp/palsproxy-config-full.log；此后入口/焦点修复再次检查构建并定向浏览器验收，未将旧全量当作最终全部界面验收。
- API 脱敏、owner/他人不可读、Key 范围、无名额写入、生成中订阅变化 1 项通过，/tmp/palsproxy-config-test.log。
- 组合模板/脚本参数进入脱敏 YAML 与浏览器合计 2 项通过，/tmp/palsproxy-config-final-targeted.log。
- 最终概览/高级入口、失败隐藏旧 YAML、焦点恢复、重开新请求、中英桌面手机 1 项通过，/tmp/palsproxy-config-browser-verified.log。
- 最终视口截图 /Users/revol/Documents/Codex/2026-10-29/wo/subscription-configuration-{zh-CN,en}.png 已目视检查；首轮 fullPage 固定浮层截图有滚动偏移，已改为视口捕获。无横向页面溢出，代码允许局部滚动。此次未捕获演示 Drawer 同状态对照，依然保留后续成对验收。

剩余：完整查看/下载的独立授权 UI、历史产物/差异/恢复、资产完整分类及版本详情、跨页草稿和异常全矩阵；A4 和 A5–A8 仍开放。未提交、部署或修改手动预览数据库。

## 完整配置的独立授权与实际下载

POST /subscriptions/{id}/configuration 使用 subscriptions:links 与订阅资源范围（与领取订阅秘密一致）；不能以普通 read 代替。服务内部读取默认链接后复用 SubscriptionDownload，从可信入口 IP 到名额准入、来源裁剪、模板/脚本重编译及分发记录均沿用原链路。新增内部 deliveryGuards 参数传至 SourceUsageRepository 最终事务，追加原调用者 session/Key、links scope 和订阅修订检查；公开订阅下载默认空 guards，既有行为保留。在途撤权拒绝凭证并回滚成功记录，已预留名额保守保留。

返回独立 SubscriptionFullConfiguration（redacted=false/distribution_checked=true），响应关闭浏览器/CDN 缓存，不返回订阅 token。默认链接或订阅暂停时拒绝；不接受客户端自报 IP。与脱敏预览一样生成当前已保存配置，不声称历史版本或未来仍有访问权。

Drawer 新增完整查看/下载，复用 ConfirmAction 并增加非破坏性 default variant，其他原确认保持 destructive。确认说明完整获取可能占名额；取消不请求。查看成功显示完整 YAML 和明确状态，隐藏/关闭清除；下载重新调用服务端生成，不复用先前已显示的凭证来绕过当前授权。完整 mutation 设置 gcTime=0，文件 Blob URL 下载后回收。初始打开与重新打开仍默认脱敏。

验证：检查、构建及 357 项完整回归通过（/tmp/palsproxy-full-config-full.log）。2 项 API 定向验证通过（/tmp/palsproxy-full-config-test.log），覆盖无 secret scope、其他成员/owner、生成中 Key 撤权、无成功记录、账户 IP 满额、伪造入口头、暂停及脱敏互不绕过。2 项中英浏览器通过（/tmp/palsproxy-full-config-browser-verified.log），覆盖显式确认、取消、完整显示/隐藏、下载重新分发、关闭清理、拒绝反馈及原脱敏流程。初期浏览器失败来自测试按钮名称及模态层隐藏背景的 locator，按实际组件语义修正，未改业务流程去迎合测试。

截图 full-configuration-confirm-{zh-CN,en}.png 保存在 /Users/revol/Documents/Codex/2026-10-29/wo；桌面/手机确认状态已检查，继续 Neutral，手机操作按钮不溢出。截图只捕获脱敏内容与确认，不公开凭证画面。本轮无演示同场景成对捕获，不据此关闭全站视觉验收。

当前生成配置的脱敏及完整主流程已接通；历史产物、更新记录/差异/恢复、资产分类与详情、跨页草稿及完整异常矩阵仍需推进，A4/A5–A8 未关闭。未提交/推送/部署或迁移手动预览库。

补验浏览器实际下载文件名与内容（使用合成凭证，验证后删除测试文件）通过，/tmp/palsproxy-full-config-artifact.log 1 项覆盖中英；检查再次通过。

## 成功配置历史、升级与接口契约

新增 0053 配置历史表和加密快照，创建/更新与快照在同一事务保存；列表与详情 API 只允许本人和相应范围的 subscriptions:read Key。区分订阅修订与配置修订，状态/成本修改不伪造配置更新。旧订阅首次保存捕获 baseline，时间表示捕获时刻、操作者为空，不补造历史。历史明文不包含生成节点凭证或订阅令牌，密文绑定订阅/记录/所有者/修订。

本次复核发现 OpenAPI 将历史游标错误继承为 UUID，且详情缺少 historyId 参数声明，已修正并加入接口契约断言。新增实际重建 0053 表的升级测试，检查旧订阅字段、固定默认链接与下载在升级前后保持可用，首次保存同时生成 baseline 和 updated。分页通过连续 52 次真实保存检验，首屏读取后再写入第 53 次，后续页不重复或漏掉原有记录；新项由首屏刷新查看。原历史测试覆盖幂等创建、冲突回滚、状态变更导致修订跳号、角色/Key 范围、密文替换失败和删除级联。

测试过程中修正了测试自身的 nullable 类型断言；升级 baseline 明确存储 template/script=null，而原创建输入允许省略，升级断言按等价的完整旧配置核对。没有迁移手工预览实例数据库。本轮不改 UI，不把历史 API 当作页面完成；更新记录页、差异/失效依赖预览、显式恢复和失败/自动记录继续列为 A4 未完成范围。

更新记录页基线复核：演示 pages/workspace.tsx 的 history 页签目前只是按订阅名匹配演示事件并显示十条，且明确注明历史恢复未接入。真实实现应延续独立页签和紧凑列表层级，但不能照搬名称匹配或十条截断；以稳定订阅 ID、真实分页、成功配置记录为基础，继续落实 page-specifications.md 的操作人、结果、节点变化、原因及恢复预览。演示本身的占位状态不构成削减定稿功能的依据。

验证结果：pnpm check、pnpm build 通过；pnpm test 全部 360 项通过（0 失败/跳过），完整日志 /tmp/palsproxy-history-full.log。本轮新增的实际升级、分页和既有历史权限测试均在完整回归内通过。无页面修改，无新增页面截图；下一步页面实施须重新采集演示/真实同状态截图，不复用 API 证据宣布视觉验收。

## 更新记录页：真实列表与演示对照

订阅详情新增独立更新记录页签，原记录设置准确命名为“成本与流量”。历史 UI 独立模块，复用 TanStack 查询、QueryView/Pager、Radix Collapsible、shadcn Button/Badge；不复制请求、错误或分页实现。列表显示创建/更新/升级前配置、实际时间、本人或未记录操作人、保存时节点数；当前配置按 current_configuration_revision 标记，修订号在展开详情内。升级前配置解释捕获时间而非原始发布时间。无虚构流量、在线状态或节点增减；节点差异与恢复仍待实现。

分页游标写入 URL，刷新保留所在页，刷新最新记录返回第一页；过期页可返回首屏，空历史解释已有订阅下次成功保存才开始记录。失败保留已读记录并用共享错误组件提供重试。五个页签手机换行；分隔线使用主题边框 token。未添加无效恢复按钮或把页面宣称为完整历史功能。

浏览器真实接口流程通过中英文（中文桌面 1440×1000、英文手机 390×844）首次读取、当前配置/本人标识、baseline 展开、深链接刷新、503 重试，以及 52 条真实历史的下一页/刷新保留/返回最新/空态。截图输出 subscription-history-{zh-CN,en}.png 与 subscription-history-demo-{zh-CN,en}.png，目录 /Users/revol/Documents/Codex/2026-10-29/wo；四张均已目视检查。演示为 owner/中文模拟记录，真实为普通成员/真实测试数据，因此比较布局、品牌与交互结构，不把用户、记录数和文案数据差异列为缺陷。手机长截图因滚动后的固定页头产生偏移，最终改为滚回顶部的视口截图；真实页面未出现该偏移，手机页签无横向溢出。桌面 Logo/侧栏/主内容层级延续演示，真实页面没有演示提示条。

本轮验证：pnpm check / pnpm build 通过，pnpm test 360 项通过（0 失败/跳过，/tmp/palsproxy-history-ui-full.log）。完整回归期间仅将新增英文节点数文案改为不需单复数的 Saved node count，最终文案另经检查、构建和浏览器全流程复验；最终浏览器日志 /tmp/palsproxy-history-browser-final.log。最终手机截图重新目视检查，页头/标题/按钮和页签正常，记录数文案正确。未迁移手工预览库，未提交或部署。下一步实施历史配置差异与恢复链路，不能关闭 A4 或总计划。

## 历史恢复预览与共享授权检查

新增只读 previewSubscriptionRestore 操作，返回当前配置、历史配置及结构化语义差异，并按当前来源、固定资产与节点校验历史提案。历史未绑定模板/脚本显式转 null；这与普通 PUT 省略字段保留当前值的语义不同，是后续正确恢复的前提。valid 只表示配置校验；blocked 是首个已知配置阻断，不是完整失效依赖列表。来源和资产权限错误、存储/运行故障仍作为请求错误处理。响应 no-store，不包含连接文件，不占 IP、不修改订阅。

工程调整：将原前端配置差异纯函数移动至 packages/subscriptions/changes，普通编辑继续重新导出同一函数，服务端预览共用。历史列表/详情查询与最终事务检查移至 SubscriptionHistoryRepository，服务层负责输入、解密和结果。未复制差异算法或 SQL 到新恢复服务。

审查发现 SubscriptionService.validate 的旧来源状态检查依赖请求初始 Key 范围，未独立检查最终来源读取 scope/范围；同时未把已准备的自建节点 guard 带入保存事务。现使用共享 sourceReadGuards，普通保存、恢复预览和配置/资产预览在最终事务核验实时 sources:read、来源范围、来源修订/有效状态/分发暂停，自建节点另复用 currentGuard。请求期间取消权限不能留下新配置历史或返回 valid。

定向测试覆盖历史与当前名称差异、无绑定规范化、无秘密/无 IP/无订阅变更、普通成员/管理员隔离、受限 Key、来源暂停、错误正文、请求期间订阅变化。新增最终来源 scope 撤销（预览）和来源范围移除（实际更新）负例；实际更新失败保持原订阅。既有共享差异测试继续覆盖顺序、规则、参数和字段顺序等价。

本轮无 UI 改动或新增截图。下一步需把恢复预览做成真实页面差异/依赖说明，并设计绑定预览状态的显式确认提交；尚无恢复提交接口，不能报告历史恢复完成。A4、A0–A3 剩余状态验收及 A5–A8 继续保留。

后续恢复交互约束：从具体历史记录打开差异预览，按当前配置 → 历史提案展示来源增加/移除/选择变化、处理版本、参数和名称。失效来源只能显示本人历史已知引用或当前获准读取的资料，不能泄露他人已撤回的来源信息。校验失败不显示可提交状态，不自动删掉失效来源凑出成功。预览 valid 不代表实际下载 IP 准入，也不恢复历史健康/用量。确认提交需绑定当前订阅修订、目标历史记录和所见依赖状态，在事务内重新校验；失败保留当前配置和原链接，并提供刷新预览。恢复成功写入新的配置修订及 restored_from，保留原链接、独立暂停标记和成本记录，不能重用历史连接凭证。该约束仍是待实施范围，当前只读接口不返回可用于直接提交的确认凭据。

最终验证：来源 guard 补强后的代码重新执行 pnpm check、pnpm build、pnpm test，361 项全部通过（0 失败/跳过，/tmp/palsproxy-restore-final-full.log）。针对最终 Key scope 撤销与来源范围移除的负例均纳入本次回归。历史页面和脱敏配置页面浏览器回归 2 项通过（中英，/tmp/palsproxy-restore-browser.log）；本轮没有更新截图，沿用上轮仅作为布局历史证据。手工预览数据库未迁移，未提交、推送或部署。

## 历史差异页面接入

每条更新记录新增“对比配置”，使用现有 shadcn/Radix Sheet、Alert、Button 和 TanStack Query；预览缓存按 actor/id/historyId 隔离，gcTime=0，关闭卸载，重开重验，取消请求传 signal。复用 SubscriptionChangeSummary（增加可选标题/说明以区分只读预览与保存），共享语义差异保持一致。来源展示单独 HistorySources 模块，复用现有按当前用户隔离的来源查询；不能读来源时仅显示用户历史已知 ID，不使用旧缓存名称冒充当前授权。

当前/历史快照以桌面两列、手机上下排展示名称、来源、必需/可选、全部/固定/规则、输出别名、模板/脚本固定版本和参数；false、0、空字符串和缺省值不混淆。代码不引入编辑器。valid 明确不等于恢复或分发校验，blocked 只表示首个阻断原因；实际恢复按钮尚未添加，避免伪造可用操作。

截图检查修正：Sheet portal 内默认 border 呈现过重，统一显式 border-border；区块改用 grid gap，避免名称/来源与状态卡片贴靠。刷新按钮保持内容宽度和主题边框。旧通用 subscription_required_source 错误文案包含“IP 名额不足”，与本接口未校验分发不符，改用预览专用来源/节点不可用说明。Alert 长标题允许换行。

真实浏览器验证包括中英桌面/手机，来源增删与名称变化、实际固定脚本的参数差异、false/0/空字符串、来源暂停导致 blocked、503 隐藏旧快照、关闭焦点回到对应入口、重开重新校验。检查订阅内容/历史数量及 source_ip_issues 保持不变。额外检查页面与抽屉横向溢出及手机下部参数区。

截图目录 /Users/revol/Documents/Codex/2026-10-29/wo，history-comparison-{zh-CN,en}.png、history-comparison-blocked-{zh-CN,en}.png、history-comparison-parameters-en.png；同时采集 history-comparison-reference-{zh-CN,en}.png 的相同尺寸演示历史页。演示尚无对比抽屉，因此参考页用于检查导航/Logo/中性主题及卡片层级，不能声称该抽屉有一模一样的演示功能。真实数据为普通成员，演示为 owner/中文；内容和角色差异明确保留。

最终验证：pnpm check、pnpm build 通过；pnpm test 361 项通过，0 失败/跳过（/tmp/palsproxy-history-compare-full.log）。完整回归期间最后仅调整刷新按钮内容宽度与主题边框，该最终状态再经 check/build 和真实浏览器全流程通过（/tmp/palsproxy-history-compare-final-browser.log）。最终中文桌面和英文手机参数区域已复看，正常/阻断及演示参考截图此前已检查。未迁移手工预览库、未提交或部署。页面仍只读；恢复事务、完整依赖诊断与失败/自动记录继续，不能关闭 A4。

## 确认恢复提交与回执

有效历史预览附五分钟加密确认凭据，绑定当前用户/凭据、订阅/历史 ID、当前修订和校验指纹；blocked 不发凭据。指纹包含当前来源/自建状态、节点和编译结果，仅返回不可读确认令牌。提交必须 If-Match + Idempotency-Key，重新校验当前历史依赖并核对指纹；与预览不同返回冲突，不自动替换提案。历史未绑定值显式 null，避免普通更新“省略保留”的语义误用于恢复。

SubscriptionService 提取内部 saveUpdate，普通更新和历史恢复共用最终事务，恢复增加 restored/restored_from 记录；链接和状态/成本字段不参与更新。审计仍沿用 subscription.updated，详细恢复来源由配置历史记录承载。当前仅 API 提交，网页仍只读，不能把整个历史恢复功能判为完成。

定向测试首次发现创建订阅回执仅在 revision=1 可重放，不适用于恢复。新增 subscription_restore 回执种类与 0054 迁移，恢复仅核验资源仍存在且当前归属/Key 写权限和范围有效，不要求订阅启用或初始版本。旧创建回执语义保留。实际恢复与回执同事务，重复提交返回原操作结果，不能重复执行。

验证覆盖原配置恢复、旧无模板清除当前模板、来源修订改变要求重新预览、篡改/过期/跨历史/跨会话-Key 确认拒绝、暂停/独立链接暂停/成本/链接值保留、新历史引用、零 IP 预留、重复请求不新增记录。0054 在已填充旧表上执行并逐字段比较所有旧回执；受限 Key 只读不能提交，有写权限可恢复和重试，撤销写权限后不能借回执重试。完整回归和页面兼容浏览器验证待当前运行结束记入下方。

最终结果：pnpm check、pnpm build 通过；pnpm test 363 项通过（0 失败/跳过，/tmp/palsproxy-restore-submit-full.log），其中旧回执迁移原样保持、受限 Key/撤权重放和确认绑定负例均通过。历史列表/对比浏览器两项通过（/tmp/palsproxy-restore-submit-browser.log）。本轮无 UI 变更与新截图，未迁移手工预览库、未提交/推送/部署。网页确认提交仍待下一步实施，完整依赖诊断、失败/自动记录及全站其余批次不关闭。

## 网页确认恢复闭环

新增独立 HistoryRestoreAction，复用 ConfirmAction、useCircleCommand、Feedback 和现有未确认变更分类，不另造请求重试机制。预览 valid 且带确认凭据时显示恢复按钮；确认说明影响全部链接，保留暂停和记录。请求期间锁定抽屉关闭/刷新，过期前端禁用（服务端仍重验）。确定错误要求取消确认、刷新后重新查看，不能静默换令牌重放。网络/响应丢失保留相同请求签名和幂等键，禁用刷新并提示核对原操作；关闭时说明先查历史，不声称操作失败。成功展示原回执修订、toast 和真实查询刷新，不再显示旧对比作为当前配置。

实际浏览器测试：取消保持原配置；修改来源修订后确认返回冲突，保留提示并禁用旧提交；刷新后再次明确确认；真实 Worker 完成恢复后模拟丢失响应，重试携带相同 Idempotency-Key，只产生一条 restored 记录；成功后标题/历史更新、原链接保留且无 IP 分发。中英桌面/手机均执行，另快进浏览器时钟验证五分钟确认过期禁用。

首轮测试的 route.fetch 绕过了既有隔离 Worker 转发，已改为 fixture.dispatch + route.fallback，与已有丢响应测试一致；不是产品联网故障。截图检查后改写抽屉说明，避免成功状态仍显示“不会恢复”的歧义；共享确认弹窗和取消按钮使用主题边框。取消按钮封装不接收 className，样式修正在其 UI 实现内部，类型检查恢复通过。

截图：history-restore-confirm-{zh-CN,en}.png、history-restore-success-{zh-CN,en}.png，位于 /Users/revol/Documents/Codex/2026-10-29/wo；同时重新采集历史页、对比正常/阻断和演示参考图。演示没有恢复弹窗，仅对照其品牌/信息层级，实际恢复以真实 API 及状态验证为准。完整依赖诊断、失败/自动记录和其他 A4/A0–A3/A5–A8 工作继续保留，不以该闭环关闭总计划。

最终验证：pnpm check、pnpm build 通过；完整 pnpm test 363 项通过（0 失败/跳过，/tmp/palsproxy-restore-ui-full.log）。全量回归期间最后仅更新文案与确认组件边框，这部分再经检查/构建及最终三个浏览器流程通过（/tmp/palsproxy-restore-ui-final-browser.log），包含前端时钟过期和丢响应重复请求断言。最终英文手机确认/成功截图已重新目视检查，取消按钮边框和说明文案正确。未迁移手工预览库、未提交或部署。完整依赖诊断及失败/自动记录尚未关闭。


### 恢复依赖可用性诊断

新增独立 subscription-dependencies 服务，复用实际来源准备与固定资产读取，不另造选择规则、授权或脚本执行链。完整配置校验失败后逐项检查所有来源（含可选）和固定版本；返回已知引用，不返回私密元数据，不分配 IP。存储/加密故障继续作为请求错误。旧 template 字段绑定脚本保持兼容；阻断列表不代表执行错误可穷举，也不承诺分发成功。

前端使用独立 HistoryDependencies 组件和现有来源查询显示当前可读名称，未授权引用显示 ID。复用原有 Alert、Sheet、Neutral 主题和 Logo；手机截图发现说明过长后缩短。最终中文桌面/英文手机截图已目视检查：两项失效列表不溢出，卡片间距保留，桌面配置两列、手机堆叠。演示历史页未实现对应诊断，因此只比较外层品牌、导航和层级，不声称存在一比一弹层原型。

新增接口测试覆盖两个必选/可选来源与固定资产同时失效、无私密元数据、无写入/无 IP、他人拒绝和损坏存储返回 503。中英浏览器覆盖两项诊断，另回归取消/过期/冲突及丢响应同键恢复。证据：/tmp/palsproxy-dependencies-target.log、/tmp/palsproxy-dependencies-browser-final.log；截图 history-comparison-blocked-{zh-CN,en}.png 及 history-comparison-reference-{zh-CN,en}.png 位于 /Users/revol/Documents/Codex/2026-10-29/wo。最终全量结果另附。

最终验证：pnpm check、pnpm build 通过；pnpm test 364 项通过，0 失败/跳过（/tmp/palsproxy-dependencies-full.log）。最终两项浏览器测试通过（/tmp/palsproxy-dependencies-browser-final.log）；多来源条目已目视检查。回归期间校正诊断对旧 template 脚本绑定的兼容性，最终类型检查通过；全量测试中的恢复诊断于该修正后执行并通过。未迁移手工库、未提交、推送或部署。A4 和全站对齐保持未关闭。


### 保存与恢复失败的用户记录

从页面规格“结果、原因、失败不成为当前版本”推进：复用 audit_events 增加安全 error_code，独立 repository 负责授权事务和分页，service 负责错误白名单，普通更新和确认恢复复用记录函数。确定失败才能记录，未知结果不伪装失败；不能用失败日志吞掉原请求错误。0055 保留原审计事件，无第二套事件表、无提交配置/凭证落日志。

新增 GET /subscriptions/{id}/failures，契约/OpenAPI/skill 同步；只需本人订阅读权限和范围，不额外要求 activity:read。活动页复用相同 ID 与错误。网站在历史页以独立“未应用的修改”区显示时间/原因，不能对比或恢复为配置，独立分页/刷新，复用 QueryView/Pager/查询与组件。来源自动同步和配置重新生成仍需各自真实事件，不把此次失败列表当作全部更新记录完成。

测试覆盖本人保存失败、恢复冲突、原配置/历史/链接不变、未知存储错误无假失败、他人/只读 Key 拒绝、读取 Key 移出范围、填充数据上应用 0055、50 条分页期间新事件、活动共用事件及 OpenAPI。浏览器检查中英桌面/手机历史页，失败记录无当前标记和对比入口，原恢复取消/冲突/过期/丢响应重试回归。

截图：subscription-failures-{zh-CN,en}.png、subscription-history-{zh-CN,en}.png、subscription-history-demo-{zh-CN,en}.png，位于 /Users/revol/Documents/Codex/2026-10-29/wo。已目视检查两种尺寸的失败区：统一 Logo/Neutral/边框、桌面操作右置、手机换行无横溢出，延续卡片间距。演示只有成功历史占位，新增失败区按真实业务扩展，不照搬演示数据。最终验证结果另附。

最终验证：pnpm check、pnpm build 通过；pnpm test 365 项通过（0 失败/跳过，/tmp/palsproxy-failures-full.log）。后续补充的已填充迁移、跨页新增记录与 OpenAPI 专项再次通过（/tmp/palsproxy-failures-target-final.log），最终测试参数类型标注修正后类型检查/构建通过。中英历史页面/恢复浏览器 2 项通过（/tmp/palsproxy-failures-browser.log），最终截图和演示已目视对照。未迁移手工预览数据库、未提交或部署；自动更新与完整节点变化尚未完成。


### 来源同步终态与节点变化

核对实际链路：当前下载读取最新来源再生成，并非定时同步后已有一份独立发布产物。因此本轮明确记录真实来源同步，不能宣称 D07 的订阅级自动构建已全部实现。复用 source_sync_jobs、source_snapshots；0056 增加两个快照引用，在原有租约/修订保护的 replace 原子事务中捕获并完成。无新的任务队列和重复日志，旧记录保持未知。

新增当前所选来源历史 API，复用来源分享 SQL 与订阅读 guard，实时检查 Key 范围；返回源级变化数量及安全错误代码，不返回节点名称或连接秘密。相同秒的顺序改为稳定任务序号，游标携带终态时间/序号；不使用随机 UUID 推断先后。网页独立组件复用查询、Pager、Badge、Button；双语说明统计口径。刷新失败隐藏旧列表，撤权后清空对应资料。

真实任务测试：首次导入两个节点 → 周期同步保留并改名一个、删除一个、新增一个 → 再次周期同步失败。验证来源级变化 2→2、+1/-1/改名1，失败无变化，订阅修订/历史和 IP 记录不变。另覆盖分享撤销、受限 Key、已填充数据重放迁移、旧任务未知、50 项分页中新增事件和 OpenAPI。

截图：subscription-source-updates-{zh-CN,en}.png，及 subscription-history/对应 demo 图，位于 /Users/revol/Documents/Codex/2026-10-29/wo。已检查中英桌面/手机：Logo/Neutral 沿用、卡片间距一致、手机统计换行无溢出，失败标记明确；修正同秒排序后重新截图。演示只提供历史占位，新增区域按真实语义扩展。尚未实现的订阅级自动生成结果、处理后节点差异不能由这组源级数字替代。

后续资产页复核（当前代码证据）：recipe-library/library.tsx 的列表仍无类型/归属筛选、SDK/目标兼容与依赖数；详情用 query recipe/version，版本/代码/试运行上下堆叠；preview.tsx 已有参数输入，但输入只构造 selector=all，尚无从资产选择订阅再预览并显式应用的闭环。D17/D18 仍需按定稿补齐，不能因订阅高级页完成而关闭。

最终验证：pnpm check、pnpm build 通过；最终 pnpm test 367 项通过，0 失败/跳过（/tmp/palsproxy-sync-history-full-final.log）。专项 2 项通过（/tmp/palsproxy-sync-history-target-final.log），最终同步页面中英浏览器通过（/tmp/palsproxy-sync-history-browser-final.log），原历史页面中英浏览器此前通过；该批首次浏览器中发现背景任务抢领与错误保留旧数据，已分别修正测试调度和产品错误状态，最终重跑通过。最终手机排序截图已再次检查。未迁移手工预览库、未提交、推送或部署。全站目标与 A4 保持未完成。


### D17/D18 分类、依赖统计与独立版本页

列表服务复用既有 kind 筛选，增加客户端/SDK 声明和授权内订阅计数。SDK/target 由当前上传契约的 literal 推导（所有已接受版本均受该契约限制），避免为列表解密 50 份正文；并非运行兼容性证明。计数在同一 SQL 事务内跨 template/script 绑定、所有固定版本去重，包含暂停订阅。无 subscriptions:read 的 Key 返回 null，不能探测范围外数量。

前端将旧混合 library.tsx 拆为路由、列表、详情、参数说明和链接函数。列表类别与分页 URL 化，固定版本独立路由，旧 query 链接兼容；详情无需先拉列表再读代码，避免重复查询和依赖第一页寻找资产。使用现有 shadcn Tabs、Badge、Button、QueryView/Pager 与高亮，说明/代码/版本/试运行分区。首次点击试运行才加载来源；离开页签保留该版本试运行参数，换版本重新初始化，不自动应用。

真实浏览器覆盖中英桌面/手机、类别切换/刷新、固定版本路由、代码只读、版本切换、返回分类、旧链接及试运行参数切页签保留。截图检查发现列表嵌套子标题被旧全局 .page>.panel 规则放大，改用局部内容容器避免继承该规则；移除空 Pager 带来的留白并统一说明间距，未改动全站 CSS。演示仅有类型切换和只读占位，真实列表/详情按页面规格补齐，保留品牌/侧栏/Neutral。

截图 asset-library、asset-parameters、asset-code 的 zh-CN/en 版本及 asset-library-demo 对照，位于 /Users/revol/Documents/Codex/2026-10-29/wo。当前仍没有共享/内置资产目录、完整版本列表和应用到订阅闭环；D17/D18 不能关闭。手工预览 product-journey 的相关定位同步更新但未在手工库运行；以隔离真实浏览器流程验收本轮改动。最终结果另附。

最终结果：pnpm check、pnpm build 通过；pnpm test 368 项通过，0 失败/跳过（/tmp/palsproxy-assets-full.log）。回归期间最后仅调整列表局部布局/说明及浏览器等待方式，最终再经 check/build 和两个真实浏览器流程通过（/tmp/palsproxy-assets-browser-final.log），包含试运行参数跨页签保留断言。最终中文列表、英文手机参数/代码与演示截图已目视检查。未提交、推送、部署或修改手工预览数据库。后续版本列表/依赖与应用闭环尚未完成。

### 完整版本清单与依赖读取

固定版本分页、按版本绑定数、订阅依赖抽屉及实时权限已接通。370 项回归与中英浏览器验证通过，详见 [验证与截图](2026-11-04-a4-asset-catalog.md)。继续完成资产到目标订阅的预览确认应用，A4/D17/D18 尚未关闭。

### 私有资产应用主线

资产选择目标订阅、当前/拟替换/保留阶段比较、真实组合试运行与显式确认已接通。371 项回归、最终中英浏览器及冲突/丢响应验证通过，详见 [应用流程记录](2026-11-04-a4-asset-application.md)。D17/D18 和 A4 保持进行中；共享/内置目录、参数说明和完整异常矩阵继续。

### 2026-11-05 共享资产主线

固定版本共享、当前权限读取、独立私有复制与停止共享已接通。376 项回归与最终中英浏览器通过，详见 [共享资产记录](2026-11-05-a4-shared-assets.md)。内置目录、删除依赖与完整异常矩阵继续；A4 和全计划不关闭。

2026-11-05：内置固定版本目录、独立私有复制及真实使用已验证，见 [内置资产记录](2026-11-05-a4-builtin-assets.md)。参数约束说明另见 [参数记录](2026-11-05-a4-parameter-documentation.md)。资产删除依赖、完整矩阵和生成自动更新继续，A4 未关闭。

2026-11-05：整资产删除与依赖确认已验证，见 [删除记录](2026-11-05-a4-asset-deletion.md)。单版本删除和完整矩阵继续，D17/D18 与 A4 未关闭。

2026-11-05：单版本删除与版本号/修订分离已验证，见 [单版本删除记录](2026-11-05-a4-version-deletion.md)。完整矩阵、自动更新与输出变化继续，A4 未关闭。
