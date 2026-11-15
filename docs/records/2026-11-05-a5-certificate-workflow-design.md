# A5：一次提交的签发流程与后台授权设计

## 当前状态（2026-11-06）

2026-11-06 A5证书与调度证据复核完成。持续续期策略/页面及真实Agent本地换证已存在，旧当前执行位置的未实现描述已迁入历史快照。证书续期专项改走正式scheduled入口，验证并发派发只生成一个子任务、关闭后不新增及旧证书保留，5/5通过（32905ms）；中英浏览器经同一入口启用/派发/关闭/停止收尾2/2通过（20714ms），类型检查通过。已查看certificate-renewal-en截图。D09既有source-refresh-dispatch/delegations也已包含scheduled入口断言，不能重复报为完全缺失。公网CA/DNS/真实签发执行器、长期故障处置和A8统一任务验收继续待办。整体60%暂估；本轮未增加完整回归。

## 初始证据和缺口

已读 CertificateTasksService、CertificateOrderExecutionService、CertificateDNSPreparationsService、CertificateTXTOperationsService、CertificateChallengeOperationsService、CertificateIssuanceOperationsService、CertificateDeploymentsService、scheduled.ts 和 Principal 定义。各阶段已具备固定原请求、当前权限复核和部分丢响应恢复；当前只有会话/Key Principal 能执行一般写服务，scheduled 未派发证书流程。因此不能把前端顺序调用这些内部阶段当成后台签发完成，也不能把原浏览器会话保存后长期使用。

## 用户流程

节点连接页选择已授权的精确域名/DNS 连接和证书模式后，一次提交“申请并部署测试证书”。当前仍限 staging，应明确普通客户端未必信任测试 CA。用户不填写 CSR、claim、order URL 或 TXT 原始值。

提交确认授权的范围包括该节点、固定配置版本、域名、DNS 授权版本、既定签发实例，以及是否在该任务完成验证后部署。页面异步显示：准备中 → 验证域名 → 签发中 → 等待 Agent 接收 → 等待加载 → 当前已加载。内部阶段保留在脱敏诊断中，不变成必须逐个点击的主要按钮。

关闭页面后流程继续；页面刷新只读状态，不触发外部写入。遇到授权变化、原结果未知或外部冲突时停在明确的待处理状态。恢复优先核对原结果，不创建新的任务或替换原订单。用户取消是停止后续工作与安全收尾的意图，不是立即删除历史或保证外部副作用撤回。

## 后台执行边界

使用持久任务授权及租约，不存储会话 token，不构造虚假的 session/owner Principal。后台执行身份单独建模，只允许证书流程所需动作与精确资源；不得作为一般资源写入身份。不能通过扩大所有现有 write 服务的身份范围作为捷径。

任务记录绑定所有者、原始提交者类型及 Key 指纹（若有）、节点/配置、DNS 连接/版本、域名、签发实例、动作范围和截止时间。每次派发/外部写入前在同一事务复核成员有效、资源归属/状态/版本及提交 Key 当前 scopes/资源范围。会话退出不自动撤回已明确提交的任务授权；停用用户、撤销任务、撤销 Key 或 DNS 授权应阻止后续派发。

复用既有阶段仓库/适配器的幂等状态机，新增编排层只决定下一项可执行动作，不另实现 ACME、DNS 或证书校验。租约应限制并发且绑定阶段；单次调度有数量、时间和重试预算，释放/续租后旧执行器不能提交新阶段。外部未知结果先恢复原事实；现有接口不能证明安全重试时保持待处理，不把超时当失败再发一次。

生命周期分别处理：主动运行授权、外部已发生事实、清理所需当前 DNS 权限、运行中已加载证书。准备任务过期不能删除外部结果，也不能静默撤下已加载 TLS；续期须有独立的持续授权，不能无限复用一次性申请授权。当前一小时任务期限不足以覆盖长期续期，不能直接把它无限延长。

## 成功与失败收尾

已加载只是实时观测，不是任务永久健康。任务可记录某次匹配加载确认的历史，但卡片仍按当前心跳/观测新鲜度展示。域名和节点版本发生变化要明确失配，不复制旧绑定。

失败释放沿用 0086 的严格条件；成功任务的完成/释放需要独立终态，不得伪装成 cancelled。只有原 TXT 清理已确认且无未知外部写入，才允许释放申请占用并建立下一轮任务。失败/成功历史、旧证书与部署选择分别保留。

## 实现顺序与验收

1. 安全的统一状态投影与持久任务授权/租约；不得暴露 issuer token、CSR/claim 或 DNS 令牌。
2. 受限后台身份接入现有阶段服务与 scheduled，有并发防重、预算和安全恢复。
3. 申请/取消/恢复正式 API 与 capabilities/OpenAPI/skill，再接节点页一次提交。
4. 真实本地 Worker+Agent+受控 CA/DNS 桩全流程；关闭页面继续、重启恢复、并发派发、丢回执、撤权、错误 AAAA/外部冲突、签发成功未部署、失败续期与旧证书有效性。
5. 中英文桌面/手机截图和操作验证，沿用现有双 P/Neutral、节点内 DNS/证书布局。真实外部 CA/DNS/协议验证按已授权环境执行，不能用模拟结果关闭相关门槛。

本节为初始实现约束；实际交付边界以分阶段记录为准，持续续期尚未实现。

## 2026-11-06 继续实施前的代码/页面复核

本次只读核对，不把此前截图当成本次实机运行证据。查看 node-detail-connection-zh-CN.png 与 certificate-deployment-loaded-zh-CN.png，并逐项对照现有组件：

| 用户需要完成的任务 | 当前可核实的实现 | 下一批必须交付 |
| --- | --- | --- |
| 从节点页申请证书 | NodeConnection 仅组合连接信息、MachineCertificates 和DNS配置；CertificateDeployment 无任务时返回null | 账户配置与申请入口、明确staging范围，复用精确域名授权 |
| 关闭网页后继续申请 | scheduled.ts 仅调度来源同步/订阅生成与保留期清理，没有证书编排 | 持久授权、租约、阶段预算与恢复；不能用前端连续请求代替 |
| 看懂申请进度及失败处理 | /certificate-tasks/:taskId/progress 与 domain/certificate-progress.ts 已有统一投影，但页面只读取部署状态 | 页面接统一投影，展示准备/验证/签发/接收/加载及对应恢复动作 |
| 续期不打断已使用节点 | 部署选择与Agent加载观测已分离，未见持续续期授权和完整成功释放 | 独立续期授权、TXT安全收尾、旧证书保留与新版本加载确认 |

布局保持节点“连接与证书”内的连接信息/证书分栏和下方DNS区域；新申请入口放在证书卡片，不新增独立顶级域名/证书页面。现有部署观测、DNS授权和阶段服务均应复用。完整批次需同时覆盖前后端、API/skill、双语与真实本地Agent/受控CA流程，然后集中测试。

另发现 MachineCertificates 先判断整台机器 items.length、再按 nodeId 过滤：机器其他节点有上报但当前节点无项时，会呈现空白而非缺失提示。下批一并修正按当前节点过滤后的空态，不能把无数据当健康。当前回归冻结期间未改此代码。

### 授权适配与持久编排的具体接入点

只读复核及现有审查助手复核后，下一批按以下边界整体实现：

- `certificate_tasks` 原一小时准备期限与持续工作流授权期限分离。工作流记录固定提交者、Key指纹（如有）、资源/版本、issuer/account、部署意图、截止时间、阶段、取消意图和租约。申请事务同时创建原任务与工作流，避免孤立任务或前端串行API。
- 后台 `CertificateWorkflowAuthority` 只供证书领域使用，不并入通用 `Principal`。阶段服务共享执行逻辑，但通过独立授权适配器选择原HTTP Principal guards或精确任务 guards；不能给所有 CircleRepository.write 放开后台身份。
- `certificate-task-access.ts` 已集中核验所有者、节点版本、DNS授权及原Key。复用这些资源条件，新增有期限的工作流授权分支；不可全局移除 task.expires_at、Key权限或节点版本检查。
- `scheduled.ts` 仅接有预算的单步派发；租约固定阶段与revision，过期后先核对原外部回执。原执行器可保存核实的结果事实，但租约失效后不能推进下一阶段。
- 已有 `domain/certificate-progress.ts` 和HTTP progress端点，应扩展并接入页面，不另造一套同义进度模型。当前部署卡片只读取 deployment，统一进度存在不等于完整编排已实现。
- 一次申请授权、取消后的安全TXT清理、成功完成释放、持续续期授权分别建模；不把成功标成cancelled，也不以原浏览器会话长期运行。会话退出与撤销Key/停用用户的语义按上文区别执行。

本节是实现边界复核，不提高完成百分比。初始化审计请求关联和当前节点证书空态也保留在下一批清单，避免忘记已发现缺口。

证书空态实现更新：MachineCertificates 已先按当前 nodeId 筛选，再判断是否为空，缺失时使用证书上报缺失提示；后台编排、申请入口和续期仍未实现。此次没有把空态修复计为证书流程完成。

修改后的既有证书部署浏览器流程中英文2/2通过（17465ms，`/tmp/palsproxy-certificate-empty-browser.log`），已查看最终英文手机loaded截图，部署与观测布局未退化。该流程证明正常部署显示，未模拟“其他节点有数据、当前节点无项”的API返回；空态修正由过滤顺序代码核对，不扩称为该异常场景已端到端验证。

## 2026-11-06 持久授权基础已实现，未开放完整能力

0100新增 certificate_workflows，固定原任务/提交者类型/issuer与账户/部署意图/截止时间，保存阶段、revision、有限尝试预算与租约。CertificateTasksRepository抽取原创建语句，内部CertificateWorkflowsRepository.start在同一事务创建原任务与工作流；固定参数不同的重放回滚。CertificateWorkflowsService复用原输入/节点校验，只从操作员环境读取签发实例，不接受用户指定issuer端点。没有加入capabilities或开放新HTTP入口。

claim为单条条件UPDATE，仅一个执行器领取；内部CertificateWorkflowAuthority不属于Principal，不携带会话秘密。workflowGuard固定任务、所有者、阶段、revision、token、租约和deadline，并复用现有certificateTaskLive的资源/DNS/Key实时检查。会话退出不撤销已提交任务；Key范围变化、DNS撤销、所有者停用会拒绝后续提交。当前deadline仍限原准备任务有效期，不冒充长期续期授权。

审查发现原取消接口可能留下active工作流，已用同一任务取消事务的数据库trigger同步cancelled、清租约及递增revision；原取消条件继续阻止未知外部结果被直接释放。

最终专项4/4，18070ms，`/tmp/palsproxy-workflow-final-test.log`；类型检查通过，`/tmp/palsproxy-workflow-final-check.log`。覆盖创建失败整体回滚、重放固定参数、并发唯一领取、过期租约竞争、跨任务拒绝、DNS/Key/owner撤权、退出会话与取消联动。原证书任务6项曾在抽取创建语句后通过（`/tmp/palsproxy-workflow-test.log`，该次另外2项新夹具失败，不能称整次全绿）。

**仍需实施**：各阶段独立授权适配器、派发/阶段推进/重试与预算耗尽展示、部署及成功终态、取消清理、独立续期授权、HTTP/skill与节点页面、端到端Worker+Agent+CA验证。当前没有scheduled调用，因此后台申请尚不可用。本批不启动完整回归、不改变总体60%暂估。

### 后台阶段授权适配（2026-11-06）

订单、DNS准备、TXT、挑战和签发服务已接受独立CertificateActor（原Principal或精确CertificateWorkflowAuthority）。CertificateStageRepository仅供证书阶段使用，通用CircleRepository.write继续拒绝后台身份；所有后台查询额外限定原task ID，写入在同一事务检查租约/阶段/revision及实时资源授权。workflow guard已抽成共用函数，避免阶段间复制授权SQL。

订单prepare另在事务核对工作流固定issuer/account，防止环境变化后将原任务发给新签发实例。订单的原claim、丢响应恢复与CA适配器继续复用。后台TXT仅能读取任务固定DNS连接/版本，普通DNS服务和后台路径共用decodeDNSCredential，不新增密码学实现或公开凭证端点。

验证：订单及工作流批次10/10（`/tmp/palsproxy-workflow-orders-test.log`）；DNS准备/TXT/挑战/签发/原DNS服务集中26/26（35805ms，`/tmp/palsproxy-workflow-stage-batch.log`），包含后台TXT写入和旧租约拒绝、跨连接/任务拒绝、challenge/issuance恢复及原HTTP权限边界。类型检查通过；最后仅清理CertificateActor的类型命名，不将它别名为Principal。

仍未接调度和阶段推进，也未开放申请入口：不能把阶段可被调用当成完整自动签发。下一步需要有限队列派发、阶段完成的持久推进、Agent接收/部署和成功收尾；取消后的受限清理授权与续期仍需独立实现。当前workflowGuard要求原任务仍有效，故暂停或过期后的后台清理暂不能执行，不能照搬HTTP恢复权限或删掉live条件。

### 自动派发至签发结果（2026-11-06）

新增CertificateWorkflowRunner并接scheduled。每次最多选5个到期任务，批次开始后20秒不再启动新任务（不是中断已发出的请求）；单次租约推进一步。preparing→order→dns→challenge→cleanup→issuance→delivery分别由数据库事实约束，推进事务复核当前租约并清租约/重置该阶段预算。没有CSR时延后；预算耗尽或授权变化记录稳定last_error进入attention。原订单/原TXT/原挑战/原签发的start会恢复已提交结果，不调用盲目retry。

0101只为工作流添加脱敏错误代码。暂停/过期后的受限清理仍未授权，不放宽原live条件；已失效任务进入待处理。签发实例配置缺失时不派发。

专项2/2（10604ms，`/tmp/palsproxy-workflow-runner-test.log`），类型检查通过。验证重新构造runner后按已持久化的真实阶段事实一路恢复至delivery且不再次联系issuer，CSR未到时延迟、并发调度、阶段事实不足拒绝推进及预算耗尽。首次断言暴露把Agent接收回执误作签发回执，已改为检查已验证的issuance receipt_json；Agent接收属于下一阶段。该测试不是一次新申请的真实CA端到端签发。

**当前派发边界**：due暂不选择delivery/loading，Agent接收、自动部署、加载确认与成功释放尚需接通；HTTP申请、UI、取消后清理、续期也仍未完成。因此不声明完整自动签发可用，不提高整体暂估完成率。

### Agent接收后的自动部署与成功收尾（2026-11-06）

Runner已继续派发delivery/loading：先等待原证书的Agent接收回执，deploy=true时复用原部署选择服务，进入loading后等待当前匹配上报。deploy=false仅在已接收时完成，不创建部署选择。证书专用后台身份仍不进入通用资源写权限。

完成复用certificateLoading验证请求/CSR/指纹、节点版本、配置版本与新鲜度；提交事务再次核对同一presence payload、heartbeat、接收时间、desired revision、当前选择及有效截止时间，并复核工作流租约和原资源授权。单纯签发/接收/保存部署选择不会完成。历史完成事实与当前健康观测分开。

0102新增只进不退的completed_at。成功事务要求原签发结果、Agent接收及TXT已清理/无需写入，再将工作流标记completed并记录完成时间；active node/name唯一索引仅释放已确认完成任务，旧证书选择和历史保留。certificateTaskLive排除已完成任务，避免旧授权被再次用于外部操作；新申请使用新任务，不重新打开旧记录。老实例迁移默认completed_at=NULL，已有任务不会被自动释放。

验证：自动部署/工作流基础批次8/8；最终成功收尾、旧数据迁移、原Agent接收与加载/进度接口集中11/11（31239ms，`/tmp/palsproxy-workflow-completion-final-test.log`），类型检查通过（`/tmp/palsproxy-workflow-completion-final-check.log`）。测试使用真实仓储/服务和合成的合法Agent上报，证明控制面状态推进与事务约束；不声称新跑过外部服务器的真实TLS连接。审查助手未发现接收/过期/配置变化误判完成的可确认代码路径。

剩余主线：正式申请与查询/恢复接口、API skill与节点页、取消后的受限清理、持续续期授权、配置变化处理，以及新申请Worker+真实Agent+受控CA/DNS的完整端到端流程和协议矩阵。还不能关闭A5或整个计划。


### 正式申请、状态恢复与节点页面（2026-11-06）

关联 A5 / D23。新增自动申请 POST、工作流状态 GET 和携带工作流 If-Match 的恢复 POST；共享契约、能力发现、OpenAPI 和 skill 同步。请求固定原意图，未知提交响应重用 request_id，恢复复核原签发实例与当前资源/Key 权限及截止时间。响应不包含租约、账户密钥、CSR 或 DNS 凭证；恢复缺少执行器配置返回稳定503。

节点“连接与证书”中选择精确 TLS 域名的 DNS 授权，一次确认后后台执行；刷新页面读取原任务，待处理状态提供继续原任务。使用既有 shadcn Collapsible/Select/Button、QueryView/Feedback 与共享查询变更 hooks；中英文同步。桌面保持连接信息/证书两栏，手机顺序堆叠；长确认按钮允许换行。测试 CA 的信任限制明确显示，没有把合成上报解释为实际公网验证。

验证：API权限/意图重放/版本冲突专项1/1（/tmp/palsproxy-workflow-entry-test.log）；最终发现契约与桌面中文/手机英文浏览器7/7（/tmp/palsproxy-workflow-entry-final-test.log）。浏览器走真实Worker接口，覆盖申请、刷新恢复、待处理后继续、仅一个任务和无横向溢出；未跑全量回归。类型检查及构建日志为 /tmp/palsproxy-workflow-entry-final-check.log 和 /tmp/palsproxy-workflow-entry-final-build.log。

视觉对照：工作目录的 page-design-audit/demo-node-connection.png 与 automatic-certificate-{zh-CN,en}.png、automatic-certificate-form-{zh-CN,en}.png。沿用节点内证书归属、Neutral和批准的双P；真实页拆分连接摘要、申请进度、加载观测和DNS管理，避免演示中的“检查通过”替代真实证据。没有恢复演示旧Network占位标。申请表单和结果已检查移动端文字换行。

剩余：撤权/过期后的受限TXT清理、取消意图收尾、持续续期授权与轮换、配置变化恢复，以及真实Agent+受控CA/DNS完整新申请端到端和协议矩阵。当前浏览器只证明提交与恢复入口，不证明外部证书签发成功。A5不关闭，整体暂估60%不因测试数提高。

### 取消意图与受限清理（2026-11-06）

关联 A5/D23。节点证书区域增加停止确认，复用 shadcn Dialog 和同一 API；携带 workflow revision 的取消命令将任务置为 cancel_requested，清除旧租约并阻止后续签发/部署。已存在部署记录不接受取消，不回滚当前证书。完成取消后显示可重新申请，不再将主动取消呈现为部署错误。

清理由独立 cancellation 服务/仓储协调，复用原订单、挑战、签发恢复及 TXT 清理服务。cleanup_only 租约不能推进普通阶段、完成部署或发起签发；阶段写只允许原TXT清理提交。共享 certificateResourceAuthority 保留所有者有效、原DNS连接/版本/域名、原Key当前权限，允许节点暂停/配置变化或原签发期限结束后进行受限清理。取消窗口固定24小时；继续原清理不延长窗口。授权撤销、版本变化或窗口结束保留待处理，不擅自读取旧凭证。

订单、TXT、挑战或签发结果未知时仅恢复原结果，不补发外部写入、不释放节点/域名占用。清理确定后才在同一事务将原任务与工作流取消；0103保留0086历史失败释放条件，并增加有有效清理租约、无未决操作且无部署记录的释放分支。原订单、证书与审计历史保留。

本批早期集中18项中15项通过，3个新取消用例发现旧数据库触发器仍阻止收尾及测试撤权缺少清空密文。补齐0103兼容与夹具后，取消/撤权/未知原订单和中英文浏览器6/6通过（/tmp/palsproxy-cancellation-final-test.log）。最终验证与截图修正见下面追加结果；没有重复全量回归。独立只读审查未找到清理权限扩大或未知结果释放路径；这不替代实际外部Agent/CA/DNS联调。

仍需完成：授权已撤销或清理窗口结束后的人工核对/释放产品流程、持续续期及轮换、配置变化后的重新编排，以及真实外部端到端和协议矩阵。不能将本批受限自动清理表述为所有异常均可自动取消。整体暂估60%保持，不关闭A5。

最终集中验收14/14通过（40281ms，/tmp/palsproxy-cancellation-verified-test.log），覆盖取消权限、未知结果、原TXT清理、历史失败释放和双语浏览器。类型检查/构建见 /tmp/palsproxy-cancellation-verified-check.log、/tmp/palsproxy-cancellation-verified-build.log。最终截图 certificate-cancelled-zh-CN.png / certificate-cancelled-en.png 已查看；主动取消改为明确完成说明，隐藏该取消任务的部署错误区域，保留当前节点证书观测。

### 中断恢复与配置变化的调度收口（2026-11-06）

复核发现两类卡住路径并修复：清理租约过期且重试预算耗尽时，进入待处理状态必须同时清空过期租约，否则恢复条件永远不成立；签发实例绑定变化时，清理任务不能每轮占用前五条调度名额却不显示原因。现在以 execution_unavailable 停止调度并允许恢复原配置后按版本继续，仍拒绝转发到另一签发实例。

正常签发任务也按同一口径处理：到期任务先进入受限领取校验，实例不匹配转为待处理，不能因查询过滤而永久显示“进行中”。领取授权仍固定原实例和账户，状态观测不产生外部写入。修复不改变24小时清理窗口、不扩大资源授权，也不把未知结果释放为完成。

清理定向6/6通过（36126ms，/tmp/palsproxy-cleanup-recovery-test.log），包含原取消/撤权/未知结果保护及新中断/配置变化恢复用例。当前批次仅后端行为修复，沿用上批已检查的双语页面与截图，不重复浏览器/全量回归。

正常调度恢复专项3/3通过（15695ms，/tmp/palsproxy-workflow-recovery-final-test.log），类型检查 /tmp/palsproxy-workflow-recovery-final-check.log 通过。两组验证均已结束；不作为A5全范围验收完成。

### 独立自动续期授权、调度与节点页面（2026-11-06）

关联A5/D23。0104新增按节点保存的续期策略，显式记录原已完成部署、提交者类型/Key、策略版本、下次时间和当前子任务。默认不启用；仅当前选中且完成自动部署的证书可用于首次授权。用户和API Key共用GET/PUT `/machines/{id}/nodes/{nodeId}/certificate-renewal`；首次revision=0，后续携带当前策略版本，冲突或未知结果重新读取。启用与关闭都有页面确认和双语说明，自动化指南同步。

每次续期创建独立一小时任务和现有工作流，不伪造会话，不无限延长首次申请授权。策略和子任务创建同一事务复核原节点版本、DNS版本/域名、原实例/账户及委托Key当前权限；并发只创建一个子任务。子任务还绑定策略版本，关闭策略立即阻止后续签发/部署，但不撤下已加载证书；未决子任务需沿用原取消/清理流程。所有者停用、DNS授权变化和Key撤销/范围变化会持久阻断策略，不因账户恢复而静默复活。

续期时间采用实际证书有效期的2/3位置作为当前回退算法，兼容短期证书，未宣称已实现CA提供的ARI续期窗口。首次部署完成后页面显示下次时间、当前任务和问题说明。续期失败不自动重复外部提交：可恢复的attention子任务保留原授权，用户用既有workflow/resume恢复；撤权等不可恢复情况须核对/清理后再显式授权。新证书接收/加载复用原部署与Agent观测；旧选择直到新证书进入部署前保留，成功后使用新证书寿命安排下一轮。

工程分层：certificate-renewals服务负责入口/调度；对应仓储负责策略授权与原子派发；certificate-renewal领域函数负责寿命相对时间；前端CertificateRenewal只组合查询、shadcn按钮/对话框和双语展示。没有新增在线编辑器、额外后台证书页面或跨任务万能授权。

初始相关批次12/12通过，覆盖并发子任务、关闭后阻断、停用恢复、原取消与成功部署兼容（/tmp/palsproxy-renewal-batch-test.log）。双语浏览器初验2/2通过并查看截图（/tmp/palsproxy-renewal-browser.log）。随后扩大换证链路/Key/API验证发现测试证书not_before晚于实际采样时间，正确被在线上报契约拒绝，已修正合成夹具；没有放宽业务时间校验。最终结果在下方追加。

限制继续保留：仅staging；真实外部Worker+Agent+CA/DNS的续期联调尚未完成，CA建议窗口与持续故障后的运维处置仍需验收。本地合成签发回执/Agent观测证明控制面事务流程，不代表真实公网证书续期成功。A5及完整计划不关闭，整体暂估60%暂不提高。

最终续期批次7/7通过（25449ms，/tmp/palsproxy-renewal-verified-test.log）；类型检查/构建为 /tmp/palsproxy-renewal-verified-check.log 与 /tmp/palsproxy-renewal-verified-build.log。最终手机图 certificate-renewal-en.png 已查看，完成状态改为明确历史完成说明，续期区域保留段落间距；桌面对应 certificate-renewal-zh-CN.png。独立审查提出的child attention死锁经完整原任务恢复用例证明不成立，未为此增加重复恢复入口。

### 真实Agent接收、加载与续期集成（2026-11-06）

本批扩展既有 certificate-agent 集成测试，运行真实Go CLI、Worker接口和TLS监听器；由Agent生成原私钥/CSR，受控本地CA签名，经过正式工作流、领取、接收回执、部署选择和Agent加载观测完成首次换证，再通过正式续期策略创建子任务完成第二次换证。实际TLS握手校验每次叶证书指纹，旧证书在新证书部署前保留。两次签发均模拟保存结果后丢响应，只恢复原证书，断言共两次签名与两次恢复。

首轮失败定位到跨语言时间格式兼容：Worker的ISO毫秒编码与Go的RFC3339编码表示相同时间但字符串不同。现在比较解析后的精确时间点，仍拒绝1毫秒差异；不放宽信任链、原公钥、域名或有效期校验。针对性Go测试通过。最终真实集成1/1通过（225609ms，/tmp/palsproxy-real-certificate-retry.log），原失败记录保留于 /tmp/palsproxy-real-certificate-test.log。Agent全包测试输出 /tmp/palsproxy-certificate-agent-batch-go.log 全部通过，相关进程已结束；类型检查 /tmp/palsproxy-real-certificate-check.log 通过。本批未重复Node完整回归，未修改页面，不新增截图。

边界：CA签名及DNS提供者是测试适配，尚未证明真实Go签发执行器连接公网ACME与CloudflareDNS的整链路；本用例也不替代所有代理协议及两成员实际代理流量矩阵。A5、A6–A8和原始完整计划继续，整体60%暂估保持。


### 较早状态摘要（供历史追溯）

2026-11-06 A5新增停止确认、取消意图、独立清理租约和后台原结果核对；未知结果不释放占用，撤销DNS/Key授权不绕过。最终相关14/14、类型检查与构建通过，桌面中文/手机英文截图已查看。取消清理窗口固定24小时，超期/撤权后人工核对、持续续期与真实外部联调仍未完成；整体仍60%暂估。

A5 已接一次提交的测试证书申请、脱敏状态查询和按版本恢复，节点连接页与 API/skill 共用正式服务；API 权限/重放专项1/1、最终能力发现及双语浏览器7/7通过，类型检查与构建通过。已对比演示节点连接页与真实桌面/手机截图，保留节点内归属、双P品牌与分区布局。当前仅 staging；取消清理、持续续期和真实外部端到端仍待完成，整体仍为60%暂估。 下文早期分析与分阶段记录保留时间边界，以末尾最新实现记录为准。
