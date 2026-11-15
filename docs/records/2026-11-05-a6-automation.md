# A6 自动化入口（进行中）

范围：计划 A6/D24；没有新增产品范围。整体进度仍暂估 60%，本批尚未完成验收，不提高百分比。

## 已实现

- 真实 Key 创建器增加维护来源、编排订阅、维护资产、只读服务器四种权限预设。切换预设清空资源与创建授权，手动修改 scope 回到自定义。
- 自动化页增加实例地址、capabilities/OpenAPI 链接、本地 skill 配置和恢复指引；双语共享组件。
- Key 列表按资源类别显示范围数量、创建授权、期限和最近使用记录。
- 0087 增加 last_used_at；成功完成身份与操作 scope 检查后记录单调时间。不代表资源授权或业务动作成功；旧 Key 没有历史记录时显示未知，从升级起采集。迁移仅在隔离测试中应用。

## 已有验证

- pnpm check、pnpm build 通过（范围摘要最近调整仍待浏览器复验）。
- /tmp/palsproxy-a6-key-tests.log：授权与使用记录定向测试 2/2，7583 ms。
- /tmp/palsproxy-a6-browser.log：中英文真实 Worker 浏览器 2/2，14688 ms。
- 截图目录 /Users/revol/Documents/Codex/2026-10-29/wo：automation-{zh-CN,en}.png、automation-preset-{zh-CN,en}.png。已查看英文手机入口截图；其他截图及演示成对比较继续。

## 未完成

完整任务示例与能力联动、DNS Key 授权入口、预设对应各任务完整验收、完整资源范围可读性、演示/真实截图比较、批次统一回归。不能把新增入口或上述定向测试当作 A6 全部通过。

## 集中验收更新

已补四类双语任务示例与 DNS scope/已有连接选择入口。最新构建通过；circle + automation-journey 共 12/12 通过（32379 ms，/tmp/palsproxy-a6-batch.log），覆盖受限 Key 完成脚本订阅主流程及撤权、过期等边界。浏览器加入四类任务切换、DNS scope 选择与回到自定义状态，中文桌面/英文手机 2/2 通过（10396 ms）。已查看新版 automation-zh-CN.png 和 automation-preset-en.png：品牌正常、无页面横向溢出；手机权限表单仍较长，需进一步优化分组与摘要。尚未完成演示成对截图及所有任务的 Key/UI 对等验收，A6 不关闭，整体暂估不变。

## 完整创建与信息顺序

分组权限组件已抽离，复用 CheckField；创建页中英文真实浏览器完整提交、秘密首次显示、关闭、刷新与列表读取 2/2 通过（13108 ms），确认落库仅 machines:read/dns:read、DNS existing_ids 为空且不允许创建、last_used_at 初始为空。截图 automation-created-en.png 已查看；发现指南压低列表，随后将日常 Key 管理前置、指南后置并增加区块间距。此最后布局调整仍待成对截图复验。没有运行重复全量回归。

## 能力指导一致性复核（2026-11-06）

修正skill入口与流程参考中会误导调用的旧边界：脚本资产、部署/加载、自动申请与独立续期、周期同步、成员邀请及归档对订阅的影响。不以仓库静态清单替代实例capabilities/OpenAPI，也未扩大Key权限。本次只调整指导，不重复运行产品完整回归。宿主skill格式校验器缺少PyYAML，改用项目已有YAML解析器核对frontmatter和引用链接；未给项目引入Python依赖。

只读审查指出下一批应整体处理任务预设与实际任务的对应：资产测试需要来源读取，应用需要目标订阅写入；服务器只读预设不能代表节点维护任务。须保留只读最小权限方案，并用独立明确的任务选择提供写入权限，资源及创建授权仍显式选择。对应Key/UI完整任务验收和演示成对截图继续，不提高60%暂估。

## 任务预设与页面集中验收（2026-11-06）

保留原仅上传资产与只读服务器预设，增加上传/真实数据测试、测试/应用订阅、维护服务器节点三个明确任务预设。资产测试组合recipes读写与sources读取；应用另含subscriptions读写，不自动给链接秘密读取；节点维护只组合machines读写，不隐含配对或DNS权限。资源ID与创建授权仍逐项选择，切换预设清空旧授权选择。没有更改服务端授权语义。

类型检查与构建通过，日志 /tmp/palsproxy-a6-presets-check.log、/tmp/palsproxy-a6-presets-build.log；中英文浏览器2/2（24248ms，/tmp/palsproxy-a6-presets-browser.log），覆盖新预设选择、返回只读、自定义DNS、创建秘密首次显示及刷新后持久结果。已查看 automation-zh-CN.png、automation-created-en.png 并对照 page-design-audit/demo-automation.png：沿用侧栏与Neutral，使用批准双P替代原演示占位；真实密钥管理优先于指南，手机无横向溢出。

仍待：新预设逐项真实业务API链路（本轮浏览器只证明配置/创建，不是所有任务已完成）、资源名称摘要、实例能力联动、完整跨角色任务。整体60%暂估保持，不关闭A6；未运行重复全量回归。

### 资产预设真实业务验证

直接引用前端实际预设创建受限Key，验证同一资产/来源的脚本预览与会话结果一致；仅上传预设即使拥有来源ID仍因缺少读取scope被拒绝；测试预设不能创建订阅；应用预设可创建并读取应用后的订阅，但不能领取链接秘密。与既有幂等/撤权流程合并2/2通过（9471ms，/tmp/palsproxy-a6-preset-journey-verified.log）。没有改动生产代码或页面，不重复构建和截图；节点维护全任务与既有订阅更新/应用仍须继续，不关闭A6。

### 节点维护预设业务链路

实际machineManage预设Key在显式授权服务器上通过节点创建、修改、暂停/恢复，读取与会话结果一致；只读Key拒绝创建，范围外返回404隐藏资源，维护Key不能签发配对凭证、读取DNS授权或创建未授权服务器，撤销后拒绝访问。配对前置使用已有隔离夹具，本项不声称真实Agent应用完成。初测发现测试对资源隐藏状态和If-Match引号约定理解有误，仅修正测试；最终专项1/1（7001ms，/tmp/palsproxy-a6-machine-final.log）。相关资产/回执2项在本批首轮通过，未重复完整回归。

本批没有生产页面修改，沿用上一批已对照的双语截图。A6仍缺既有订阅应用、能力联动和资源可读摘要等收口，整体60%暂估保持。

### 密钥范围展开与空授权解释

资源摘要抽为KeyResourceSummary，复用现有Radix/shadcn Collapsible和Button。隐藏与该Key操作无关且无授权的空类别；保留有scope但未选资源的类别并明确提示没有已有资源权限。非空范围可展开查看精确ID，创建授权独立说明，不暗示未来所有资源自动获权。现阶段未解析显示名，名称/删除状态摘要仍保留为后续缺口，不将UUID展示视为完整可读性验收。

检查与构建通过（/tmp/palsproxy-a6-summary-{check,build}.log）；中英文浏览器2/2（14872ms，/tmp/palsproxy-a6-summary-browser.log），真实选择服务器、创建Key、刷新读取持久范围并展开ID；手机automation-created-en.png已查看，间距与换行正常。没有重复完整回归。A6与整体60%暂估保持。

### 授权范围的当前可见名称

KeyResourceNames按展开加载既有安全目录API，复用TanStack Query的身份隔离缓存、取消及重试，不获取资源秘密或增加新权限。找到全部选中ID即停止；最多20页，未遍历完成时名称未确认，完整目录缺失时只称当前不可见，不推断删除。失败隐藏旧名称，保留已授权ID供核对。名称是当前账户目录视图，不声称Key所有动作获权。首次页面不加载名称目录，关闭折叠可取消在途读取。

检查/构建通过（/tmp/palsproxy-a6-names-{check,build}.log）；真实双语浏览器2/2（15304ms，/tmp/palsproxy-a6-names-browser.log），覆盖选择、刷新后展开与显示名称。最终手机automation-created-en.png已查看，名称与ID分层、无横向溢出。缺失/失败/分页异常仍须纳入专项，不能将成功路径当成全矩阵验收。整体60%暂估及A6未验收保持，无完整回归。

### 名称异常与实例能力契约

双语浏览器已补目录503后的旧名称隐藏、显式重试恢复、完整空目录后的不可见提示与ID保留，2/2（15253ms，/tmp/palsproxy-a6-names-recovery.log）。目录异常由浏览器受控响应注入，不代替后端撤权测试；最终英文不可见截图已查看。

发现并修复capabilities共享schema仍把script_sdk_versions定义为空数组：实际配置RECIPE_RUNNER的实例返回["1"]，曾被合法契约拒绝。现允许已实现版本1，未配置仍为[]。用真实Worker两种绑定响应校验共享契约，并合并资产/节点Key任务3/3通过（16639ms，/tmp/palsproxy-a6-capabilities-journey.log）；检查通过（/tmp/palsproxy-a6-capabilities-check.log）。未重复完整回归。

A6四项复核：任务预设与权限选择功能已有证据；页面安装仍缺可照做的获取/加载确认说明；skill按实例发现已有指导及两种脚本绑定契约实证，但不等于独立agent前向使用验收；同资源UI与Key完整任务对照仍缺既有订阅更新等路径。范围不缩减，整体60%暂估保持。

### 随版本发布的skill安装包

自动化页提供palsproxy-skill.tar.gz下载入口，说明完整文件夹安装与让agent只读确认加载的步骤。web开发/构建调用tools/export-skill.mjs，使用系统tar打包明确列出的SKILL.md和references/workflow.md，不打包秘密或其他本地文件；产物忽略Git且随静态站点发布。构建环境需提供标准tar命令，失败会终止构建，不能发布缺包页面。

检查/构建通过（/tmp/palsproxy-a6-package-{check,build}.log）；已解压dist归档逐字节比对两个版本化源文件一致；双语页面流程2/2（16154ms，/tmp/palsproxy-a6-package-browser.log），已查看新增下载入口的桌面截图。尚未在外部coding agent安装或公网部署验证，不将包存在视为agent任务验收。整体60%暂估保持，A6原范围继续。

### 安装包下载与前向指导纠错

独立只读前向任务审查发现workflow.md仍称模板/脚本不可用，与主skill矛盾。已替换为已有订阅上传新版本、保留其他绑定/参数的隔离预览、用户决定后应用及保留链接的连续指引，并修正节点编辑不可用的旧边界。安装步骤改为先配置实例/Key，再要求agent只读报告能力。此审查是文档前向推演，不声称实际外部agent执行成功。

浏览器路由模拟两次取消下载（修改MIME也未解决），最终使用真实本地HTTP附件响应，点击下载并逐字节比对构建归档；中英文完整自动化页2/2通过（15401ms，/tmp/palsproxy-a6-download-http.log）。构建日志 /tmp/palsproxy-a6-download-build.log；该结果不代表公网Cloudflare资源路由验证。没有全量回归，A6及整体60%暂估保持。

### 已有订阅的脚本升级连续任务

实际recipeApply预设Key在已有订阅范围内读取输入/资产revision、追加脚本版本并隔离试运行；核对试运行后订阅revision与绑定完全不变。明确PUT应用后，旧revision冲突被拒绝，来源选择保留，Key与会话读取一致；原链接URL不变且实际下载输出切为新脚本结果。preview预设不能执行更新。与已有创建/回执/节点维护合并3/3通过（16432ms，/tmp/palsproxy-a6-existing-subscription.log）。这是同服务Key/会话及下载证据，不冒称浏览器点击更新对照已完成。

本批仅新增业务验收，不改生产代码，不重复构建/截图或完整回归。A6剩余跨任务浏览器对等与真实独立agent执行，原A0–A8范围不变，整体60%暂估保持。

### 网页与受限Key的订阅更新对照

扩展既有subscription-script-binding-browser，不新建重复流程：中文桌面/英文手机通过网页创建、版本选择、试运行不保存、变更保护、应用及清除脚本；同源同资产的对应订阅用实际recipeApply预设Key更新，逐项核对inputs/template/script/target/status和脱敏配置内容一致。两条订阅的ID及生成时间不同属预期，不将其混为配置差异。网页原链接保留并继续可下载。

最终1项包含两语言流程通过（15332ms，/tmp/palsproxy-a6-ui-key-parity-final.log）。已查看subscription-advanced-{zh-CN,en}.png并对照page-design-audit/demo-subscription-advanced.png：保留模板/脚本双栏、只读代码、试运行/保存分区，手机顺序堆叠，无横向溢出；品牌用批准双P，未恢复演示占位图标。首次断言误比较不同订阅的ID/生成时间，仅修正为真实业务输出字段比较，未改生产行为。

该证据补齐已有订阅脚本更新的UI/Key对照，不代表所有来源/服务器任务或外部agent验收完成。整体60%暂估保持，A6原范围不缩减，本批未重复完整回归。

### 来源与节点同资源网页/Key对照及累计回归

扩展既有来源创建与节点详情浏览器流程：网页创建后，实际sources预设Key读取同一来源，修改名称并在网页刷新确认；节点/记录保持不变。网页暂停恢复后，实际machineManage Key操作同一节点，再由网页刷新确认，Key与会话详情一致。双语2项通过（29868ms，/tmp/palsproxy-a6-source-node-parity.log），覆盖原有失响应恢复、节点页面错误恢复和归档；节点手机概览截图已查看。Agent ACK仍为测试夹具上报，不冒称真实代理连接通过。

本批累计检查/构建/全量回归已启动，日志 /tmp/palsproxy-a6-consolidated-{check,build,full}.log，执行session 67537；尚未取得终态。代码保持冻结，不将正在运行当成通过。整体60%暂估不提高，原A5完整协议/公网验证及A8仍保留。

### 累计回归终态与环境失败补跑

2026-11-06 A6累计检查/构建通过；完整回归终态594/602，514100ms，8项均在Miniflare夹具初始化连接127.0.0.1时报EADDRNOTAVAIL，尚未执行业务断言。仅串行补跑这8项（session16919，/tmp/palsproxy-a6-consolidated-recovery.log），当前未取得补跑终态；不声称完整全绿，整体60%暂估保持。 原日志 /tmp/palsproxy-a6-consolidated-full.log。未改业务逻辑，未启动第二套全量。

2026-11-06 A6累计回归已收尾：原运行594/602通过，8项本机连接初始化失败经单并发专项补跑8/8通过（49434ms）；检查/构建通过。这是原回归加补跑的分段证据，不是单次602/602。日志 /tmp/palsproxy-a6-consolidated-full.log 与 /tmp/palsproxy-a6-consolidated-recovery.log。代码冻结期结束；下一批继续A5原协议范围，整体60%暂估保持。

## 独立下载包演练（2026-11-06）

2026-11-06 A6独立skill演练：初次演练因下载包未包含引用示例、缺少脚本输入/RecipePlan说明而失败；已补打包示例/文档、独立脚本与组合绑定指南，并从共享契约发布RecipeContext/RecipePlan/两类模板schema。第二次agent仅凭更新包与实时API完成上传→真实预览→创建订阅→追加版本/预览不自动应用→显式升级原链接保持→下载确认新版输出。演练在隔离实际Worker上完成，来源为私有合成SS，不证明真实代理连通；前序agent得到指南修复和selector澄清，非完全无指导首跑。下载产物真实API专项1/1通过（/tmp/palsproxy-skill-artifact-test.log），证据 [脱敏演练报告](2026-11-06-skill-acceptance.json)。集中类型检查与构建通过（/tmp/palsproxy-skill-final-{check,build}.log）；隔离实例已停止且临时凭证已删除。未重跑完整回归，整体60%暂估保持，A0–A8原范围不变。
