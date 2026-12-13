# 订阅编排契约 v0.2

> 2026-11-26 起，普通成员的有效 Key 可管理本人模板和脚本，用当前可见来源试运行，并显式应用到自己的订阅。下文按日期记录早期实现，资产 scope、创建许可和 ID 范围均已退出该流程。现行调用见[订阅管理](subscriptions.md)和[脚本指南](../skills/palsproxy/references/recipes.md)。

> 2026-11-19：网页创建可省略输出格式。客户端地址通过 `target` 指定固定格式，预览和完整配置请求也可指定。客户端下载按当前保存快照生成。订阅定时入口只恢复主动诊断任务。本页较早的周期生成流程属于沿革，现行范围见[产品规则](product-rules.md)。

2026-11-16模板/脚本规则修订：使用他人内容仅复制为自己的私有副本，不建立跨用户运行绑定、不随作者更新，不建设用户版本管理流程；下文共享绑定/版本选择属于旧实现描述，以[产品规则](product-rules.md)为准。代码未改。

订阅最终输出支持 Mihomo YAML 与 sing-box JSON。SDK v1 引用型计划通过显式适配保留节点、分组和规则含义，详情见 [输出与 SDK 兼容](subscriptions.md)。客户端不支持的已选连接会阻止生成。

> 2026-10-30：模板、脚本、生成配置是三个不同概念。界面可分别绑定模板/脚本固定版本，运行链为授权来源 → 脚本处理 → 模板渲染 → 校验；内置处理无需用户配置代码。TypeScript 必须有明确编译契约。来源集合仅兼容内部读取，不作为第一版 UI；本文中的预览/发布为内部阶段，高层用户流程见 information-architecture.md。

状态：设计提案。示例是目标接口，不是可运行 SDK。客户端目标以能力矩阵为准。

## 输入模型

一个 Profile 对应一个明确 target + target_version + output_encoding。不同客户端完整配置建立不同方案，可以复用同一个 Recipe 的不同版本。
Profile 绑定来源别名，如 company、daily；每项含 source_id 或 pool_id、selector、required、import_sections。默认只导入节点，上游 rules/groups 需显式开启。
选择器使用受限结构化条件（协议、标签、地区元数据、名称包含），第一版不支持任意用户正则，以免复杂度不可控。地区等来源标签只作参考，不当作真实出口证明。
池按当前成员与 Key 权限展开并记录实际来源集合；候选列表只是构建时快照，用户看到预览后发布仍要重验权限。

## 稳定节点身份

内部 NodeRef 为不透明引用，与展示名分离。指纹覆盖来源归属、协议、主机、端口、传输、TLS 和凭证摘要；凭证不同不能去重，跨来源不自动合并所有权。
同名节点生成稳定的显示后缀，所有策略组引用使用内部 ID 后由输出器统一转名。源节点凭证轮换产生新内容版本，不能被名称缓存遮盖。

## 模板模式

模板上传包含目标客户端、原生配置 base、参数定义和结构化 bindings。插槽用 JSON pointer/目标适配器的字段路径绑定数组或对象，不用任意字符串拼接秘密，也不把模板表达式当代码执行。
例如将 daily 的节点绑定到 Clash proxies，将 SDK 生成的策略组绑定到 proxy-groups。未知字段按目标 schema 判断，不能盲目剔除有语义的字段。
纯文本目标由专用输出器序列化；不提供能绕过节点 provenance 检查的任意文本透传。

## 脚本模式

入口约定为 export default function build(ctx)，可返回 Promise；结果是结构化配置草案，不是任意 HTTP 响应。
ctx 包含 sdkVersion、target、固定构建时间、已校验 params、template、sources、nodes/groups/rules 工具。
第一版脚本无网络、无文件系统、无平台密钥、无动态包安装。时间与随机性如需使用由 SDK 显式注入；构建摘要包含 SDK/解析器/输出器版本，不仅含源代码。

关键调整：默认脚本拿到 NodeRef 和安全属性，不拿到连接密码、原始订阅 URL 或含秘密的上游原文。上游规则解析成脱敏的结构化输入；秘密只在脚本结束、权限校验后的可信输出器中注入。
这使不含敏感读取 scope 的 coding agent 能编辑算法并获得预览，又不会通过脚本日志或把密码写进节点名绕过 artifacts:read-sensitive。
禁止脚本修改 host/port/password 等连接身份字段；需要手动节点时先使用 manual_nodes 私人来源登记。允许改展示名、过滤、排序、分组和路由策略。
自建节点的连接凭证按方案成员生成，不把贡献者身份的凭证发给所有成员。

## 拟议 SDK 行为

- sources[alias].nodes：NodeRef 集合；规则与组仅在声明导入后存在。
- nodes.select / combine / rename：保持来源追踪，返回新的引用集合。
- groups.select / urlTest / fallback：引用 NodeRef/GroupRef，不接受未授权的原始连接对象。
- rules.import：必须明确上游策略名到本地策略的映射；DIRECT/REJECT 保持原意，未知策略报错而非默认日常代理。
- rules.prepend / append：保留顺序，兜底只允许一个且必须末尾（按客户端能力验证）。

完整 JSON schema、函数签名与错误代码在引擎切片固化。以前聊天里的 company.rules 示例只是需求示意，不作为实际 SDK 兼容承诺。

## 校验与失败

| 情况 | 结果 |
|---|---|
| required 输入不可用/被撤销 | 构建失败，不自动换来源 |
| optional 输入缺失 | 记录告警，继续校验结果；空关键策略组仍失败 |
| 未知节点/组引用、循环引用 | 阻止发布，返回字段路径 |
| 未追踪外部 provider 或手写连接 | 阻止发布，引导登记来源 |
| 公司专用组空、fallback 越界 | 失败关闭，不回退日常节点或 DIRECT |
| 不支持的客户端协议参数 | 明确失败或按用户显式策略排除并告警，不能静默降级 |
| 未知上游规则策略 | 要求映射或显式排除 |
| 宽泛规则遮蔽特例 | 可检测时告警，不承诺完整静态证明 |

日志、异常和 diff 都经过安全输出处理，不能仅靠正则隐藏 token。原始异常正文不直接返回；用户脚本日志有长度与条数上限。
原始完整产物单独鉴权；预览默认只返回节点名/计数、规则、组结构和变更摘要。

## 导入/导出与分享

Recipe bundle 只含 schema_version、target、SDK 版本、参数定义、模板和脚本。Profile 导出用输入别名占位，不包含 source_id、URL、令牌或生成配置。
导入先验证体积与 schema，作为草稿保存，不自动执行或发布。引用共享 Recipe 默认复制固定版本成为个人副本，作者后续撤回不影响已获得的逻辑副本；来源授权永远独立且可撤销。
已发布 RecipeVersion 不原地修改，升级版本需重新预览。

## 本地开发与测试

已确认：不做在线代码编辑，模板/脚本通过 API 上传；网站负责只读展示、真实数据试运行与发布。
提供轻量 TypeScript/JavaScript SDK：输入/输出类型、JSON Schema、纯编排函数、目标校验器与虚构数据夹具。用户可以在自己的编辑器和现有 Node 测试工具中调试，不需要新建一套项目 harness 或 Python 工具。
流程：下载 SDK/示例 → 本地编写模板或脚本 → 使用 fixture 执行与断言 → API 上传 RecipeVersion → 网站或 API 用真实来源构建 → 验证后发布。
本地测试执行的是用户明确选择信任的自有代码，普通 Node 运行器不是安全隔离环境；来自他人的脚本优先在服务器隔离执行器测试，不能将本地 runner 宣传为安全沙箱。
共享 SDK 与服务端使用相同的 sdk_version、target schema 和校验器；本地环境不模拟成已具备 Workers 资源限制，服务器执行是最终验收。禁止依赖 Node 文件系统/任意联网等服务端不可用能力。
默认 fixture 全部使用虚构凭证。可从自己有权访问的 Profile 导出脱敏构建输入用于复现（NodeRef、公开属性、规则、参数、固定构建时间及版本），不包含节点密码、来源 URL 或平台密钥。规则可能涉及私人域名，导出文件按私人资料处理；不要自动写进 Git。
本地预览输出为脱敏配置草案；最终含凭证配置由服务端可信输出器生成。真实输入导出需 builds:read、对应 Profile 范围和当前来源授权；导出前再校验权限。

## 已实现的编排草案基础（2026-11-02）

`contracts/recipe.ts` 定义 SDK v1 的结构化草案；`subscriptions/src/recipe.ts` 提供安全节点投影与引用校验。当前目标 clash-meta，支持节点过滤/排序/改名、select 组、DOMAIN / DOMAIN-SUFFIX / MATCH 规则及显式 DIRECT/REJECT 策略。未实现的组类型与规则会明确校验失败，不冒充全部客户端能力。

草案节点只能包含 ref 和可选展示名，不能携带端点、凭证、provider 或原始 YAML。安全输入仅包含 ref/name/protocol；无来源 URL、主机和密码。可信输出器 `renderMihomo(nodes, plan)` 用当前调用方授权及准入后的节点集合解析引用，凭证仍从可信节点记录注入。未知/撤销引用、重复节点/组、循环组、空组及非末尾或重复 MATCH 均失败，不自动回退。显示名加稳定前缀，规则目标从引用生成；节点名中的逗号被替换，防止破坏规则字段边界。

这只是可本地测试的纯逻辑基础，尚未绑定订阅/API、保存版本或执行脚本；不新增 capabilities。后续仍需不可变版本上传、参数/模板绑定、隔离执行预算、真实数据预览与最终分发授权重验。不能把此函数当安全沙箱，也不能把草案验证当来源授权。

仓库内可运行示例：`node packages/subscriptions/examples/recipe-local.ts`。示例以安全上下文筛选 SS 节点，生成选择组和末尾 MATCH，经同一草案校验器验证；只打印计数，不打印凭证。它是可信自有代码的本地开发示例，不提供服务器隔离保证，当前 build(ctx) 也尚未包含设计中的 sources/params/template 工具。

## 隔离执行适配器的本地验证（2026-11-02）

内部 `worker/adapters/recipe-script.ts` 使用 Dynamic Workers Worker Loader；每次执行创建新实例，只提供安全节点上下文，不传父 Worker bindings，显式 `globalOutbound: null`。用户 ES module 的默认 build 函数可返回 Promise；不启用 Node 兼容、动态 npm 安装或 TypeScript 编译。runner 动态导入用户模块前关闭 console，捕获错误仅返回稳定错误码，不透传异常正文。结果经 256 KiB 流读取上限和编排草案/引用校验；源码上限 64 KiB、安全输入上限 256 KiB。

配置 50 ms CPU、0 subrequests，外层 2 秒等待预算和 AbortSignal。**等待超时不是 CPU 抢占或内存回收证明**，本地测试不能证明云端资源隔离；当前没有自定义内存限额或真实云限额验收，因此尚不接公开 API，不增加 capabilities 或生产 Worker Loader 绑定。未解决前不能宣传为可供不可信用户使用的完整执行服务。

本地 workerd 测试覆盖 async build、父绑定/凭证不可见、出站 fetch 被拒、执行间状态隔离、原始异常不外泄及越权节点引用拒绝。后续仍需同步死循环/原生高 CPU 操作、内存耗尽、取消后资源回收和并发隔离验证，再接不可变版本与授权服务。

官方依据：[Worker Loader API](https://developers.cloudflare.com/dynamic-workers/api-reference/)、[出站控制](https://developers.cloudflare.com/dynamic-workers/usage/egress-control/)、[CPU 与子请求限额](https://developers.cloudflare.com/dynamic-workers/usage/limits/)。本实现不在主 Worker 使用 eval/new Function 执行用户代码。

### 本地 CPU 限制实测失败

2026-11-02 运行 `node apps/worker/test/integration/script-resource-probe.ts`：独立 Miniflare/workerd 已就绪，执行同步 `while(true)` 后，配置的 50 ms CPU 限额与父 Worker 2 秒等待都没有产生可观察返回。4 秒外部看门狗向仅属于该测试的独立 POSIX 进程组发 SIGKILL，诊断退出码 1。这是**本地资源闸门失败**，不是测试通过，不代表云端也无 CPU 限额。

诊断仅限开发机，默认测试套件不包含它；带启动上限、输出上限和独立进程组清理。不用无外部看门狗的常规测试执行死循环，也不将执行入口接到人工预览。下一步需选定本地可强制限制 CPU/内存的执行边界，或单独完成云资源限制验收；云部署仍需授权。模板版本管理、只读展示等不依赖执行安全闸门的工作可以继续。

## 不可变版本存储基础（2026-11-02）

迁移 0031 引入个人 recipes 与 recipe_versions；kind 区分 script/template，正文只接受密文。内部 RecipeRepository 按所有者创建和读取，追加版本用当前 revision 比较更新，并与新版本、审计在同一事务提交；并发仅一个成功。数据库触发器禁止更新或删除历史版本。服务层接入时必须按 owner/recipe/version 绑定加密 purpose；存储层不执行或解析正文，也不能代替上传契约验证。

每次读写在同一 D1 batch 复核有效成员与会话/Key，Key 另查数据库中当前 recipes:read/write 及具体资源范围，创建时将新资源加入当前 Key 范围。相关 scope 仍是内部预留，没有加入公开 Key schema/capabilities，不能据此声称 API Key 上传已经可用。

定向测试使用真实本地 D1 和正式加密模块，覆盖跨成员/owner 不可读他人私有代码、并发追加、历史不可变、密文关联版本不可换用、会话撤销、Key scope/资源范围撤销及失败事务不留额外版本/审计。公开上传契约、应用服务、幂等重试、API/skill、只读页面及订阅绑定仍待接入；人工预览未应用本迁移。

## 上传应用服务与格式（2026-11-02）

内部 RecipeService 提供 create/append/read：bundle 固定 sdk_version=1、target=clash-meta，payload 区分 script（language=javascript、source）和 template（format=json、source）。source 按 UTF-8 限制 64 KiB；模板仅验证为 JSON 对象，不声称语义有效；脚本只存储，不编译执行。TypeScript 必须在本地编译成 JavaScript 后上传，当前不接受直接上传 TS。将来原生配置模板的语义、绑定和参数仍需独立校验。

创建和追加都要求幂等标识，正文请求摘要使用 HMAC，回执加密并与版本写入原子提交；重试复核当前凭证和具体 Key 资源范围。版本内容使用 owner/id/version 作为 AES-GCM 关联上下文，读取后再次复核权限。追加不能改变 script/template 类型，不改动订阅或执行状态，响应 state 始终为 stored。只写 Key 可以保存版本，但不能读取正文。

迁移 0032 扩展版本上传回执类型。当前仍是内部应用服务，公开路由、Key scope/schema、OpenAPI、skill 与网页只读入口尚未开放，人工预览未迁移；不要把内部服务验证当作 HTTP 上传已可用。

## 已接公开 API（2026-11-02）

- POST /api/v1/recipes：{name,bundle}，创建个人编排及版本 1。
- POST /api/v1/recipes/{id}/versions：bundle，If-Match 为当前资产 revision（不是 version/latest_version），追加不可变版本。
- GET /api/v1/recipes：按 UUID 游标分页，每页最多 50 个个人编排最新版本摘要，不含正文。
- GET /api/v1/recipes/{id}/versions/{version}：读取固定版本正文。

写操作需 recipes:write，读需 recipes:read；Key 必须声明 recipes.existing_ids 或创建时 allow_create=true。创建后资源原子加入该 Key 的 existing_ids，旧 Key 不因新增功能自动扩权。两种 POST 都需 Idempotency-Key，返回 201；读取与错误均 no-store，JSON 请求上限 512 KiB。普通有效成员可使用，owner 不能读取别人的私人编排。API Key 页面提供对应双语权限与资源选择；OpenAPI/skill/capabilities 同步。公开上传不提供执行、发布或订阅绑定能力，script_sdk_versions 仍为空。

## 只读编排页面（2026-11-02）

真实工作台新增“模板与脚本”，通过个人列表 API 展示类型、最新版本和保存时间；详情按固定版本读取正文，可前后浏览历史版本。使用现有 shadcn 组件、统一查询/分页/重试和按需加载的 highlight.js，只读展示 JS/JSON，不引入在线编辑。上传引导明确 API/本地编辑流程，stored 不表示测试通过或订阅已应用；执行和真实数据试运行仍未开放。

页面和高亮模块均懒加载，正文区域可独立滚动，界面中英双语、日期/版本号按语言格式化。浏览器测试通过正式 API 准备两个合成版本并验证历史切换、HTML 注入文本仅显示不执行、真实语法高亮、无编辑控件，以及 390×844 英文弹窗无横向溢出。

## 结构化 JSON 模板渲染基础（2026-11-02）

`recipeTemplateSchema` 与 `compileTemplate` / `renderTemplateMihomo` 已实现纯逻辑渲染。示例见 `packages/subscriptions/examples/template.json`：根字段为 schema_version=1、base、groups、rules；不是可直接交给客户端的完整配置。base 当前支持 mixed-port、allow-lan、log-level，客户端 mode 固定 rule。组/规则沿用编排草案结构，组成员可用 `{kind:"nodes"}` 展开当前授权节点，或 `{kind:"nodes",source_id:"UUID"}` 绑定当前授权来源。直接节点引用、组引用和显式 DIRECT/REJECT 仍可用；重复成员去重。

指定 source_id 无节点时返回 template_input_unavailable，不把缺失来源换成别的来源或直连；全局节点裁剪后重新生成组引用。只把组或规则实际引用的节点交给可信输出器，保持凭证来源和稳定名字。禁止原始 proxies/providers、未支持的根字段/基础选项及字符串代码插值；未知字段明确拒绝，不静默丢弃。选择组、DOMAIN/DOMAIN-SUFFIX/MATCH 之外的能力尚未支持。

此层不执行 JavaScript，仍由调用方负责实时来源授权和分发准入。目前尚未绑定公开试运行 API、已上传版本或订阅下载；state=stored 的 JSON 仅经语法检查，不保证符合这一模板契约。后续应用时必须运行此语义校验，不可直接透传存储的 JSON。

## 模板真实输入试运行 API（2026-11-02）

POST /api/v1/recipes/{id}/versions/{version}/preview 接受 {inputs}，使用订阅相同的来源选择器，不要求先建订阅。需 recipes:read、sources:read 与各自资源范围。只读已保存模板版本，复用 SubscriptionOutput.prepare 读取当前节点；不调用 IP 准入、不生成订阅、不发布。编排和所有成功输入来源（含自建节点状态/版本/授权）在返回前同一 D1 batch 重验，Key 当前 scope/范围收回同样阻止输出。

结果包含安全节点 ref/name/protocol、组、规则、基础设置及 omitted，最大 256 KiB，不包含主机、端口、密码、原始 URL 或可连接配置。distribution_checked=false：预览成功不保证之后的 IP 名额或来源可用。仅模板可试运行；脚本返回 recipe_execution_unavailable，不因新增预览绕过执行资源限制。未知模板语义返回 invalid_recipe_template。OpenAPI/capabilities/skill 同步；网页来源选择与试运行按钮尚待接入。

## 网页真实数据试运行（2026-11-02）

模板版本详情提供来源分页选择（最多 50 个），当前页面使用每个来源全部节点且全部必选；更细的固定节点/可选输入仍可通过 API 指定。运行期间禁止更改选择，变更输入清除旧结果，版本切换重建试运行状态。结果用节点/组名称展示成员及规则策略，不显示连接凭证；明确标识一次性快照、未检查 IP 名额且不改变订阅。仅模板出现试运行控件，脚本入口保持关闭。

真实 Chrome 验证正式登录、API 上传两版模板和合成来源、网页选择并运行、结果无主机/密码、清空输入及切换版本清除旧预览、390×844 英文布局。此测试使用实际 API 与 D1，来源连接为 example.invalid 合成数据，不证明实际代理连通。

## 本地 JSON 模板调试（2026-11-02）

从仓库根目录运行（Node 24+）：

```sh
pnpm template:check packages/subscriptions/examples/template.json packages/subscriptions/examples/context.json
```

第一个参数是结构化 JSON 模板文件（最多 64 KiB），第二个是安全上下文 JSON（最多 256 KiB、1000 个节点）。上下文结构为 `{sdkVersion:"1",target:"clash-meta",nodes:[{ref,name,protocol}]}`，ref 为 `source UUID:node UUID`，protocol 为 ss 或 trojan。只放节点引用、展示名和协议，不放主机、密码或订阅 URL；未知字段拒绝。可按线上 preview 返回的 nodes 构造上下文，在本地删掉来源节点以测试缺失输入行为。

命令复用线上 compileTemplate，不请求网络、不执行 JS、不上传，也不会生成可连接订阅。成功 stdout 为 JSON：state=local-preview、distribution_checked=false、plan 与 settings；失败退出 1，stderr 仅稳定错误码，不回显文件内容、路径或异常正文。命令行需要纯 JSON 输出时直接执行 `node packages/subscriptions/tools/template-check.ts template.json context.json`，避免包管理器命令提示混入输出。

本地调试 → API 上传不可变版本 → 网页用真实来源试运行 → 编辑订阅主动选择版本。离线结果不验证账号权限、来源最新快照、IP 名额或代理连通；线上步骤仍必须执行。此工具只处理 JSON 模板，不是用户 JS 隔离执行器；脚本 CPU/内存安全闸门仍未完成。

## 真实脚本试运行

Workers 入口 entry.ts 静态载入 WASM，SCRIPT_EXECUTION_ENABLED=true 时注入内部执行器。生产配置默认关闭，本地预览配置显式开启。capabilities.script_sdk_versions 按当前入口是否启用返回 ["1"] 或 []。

现有 previewRecipeVersion 接受已保存的 JS 默认导出 async build(ctx)，沿用来源权限、版本读取和返回前授权复核。ctx 包含 sdkVersion、target、nodes 的 ref/name/protocol。返回 RecipePlan，节点改名会体现在安全预览中。JSON 模板与脚本共享网页输入选择及结果展示。脚本订阅绑定仍待接入。

每个 Worker 实例最多同时执行 1 个脚本，忙碌请求返回 script_busy、503 和 Retry-After=1。执行采用新 WASM 实例，硬内存 32 MiB，堆配置 8 MiB，栈 128 KiB，中断回调和 Promise 作业各限 1000 次。所有上下文与运行时按所有权清理后释放执行名额。其他脚本错误返回 recipe_script_failed，异常正文由服务端丢弃。

本地 workerd 验证 8 个同时调用时 1 个完成、7 个返回忙碌，死循环失败后可正常执行下一次任务。公开 API 验证异步执行、改名、安全输入和输出、跨成员拒绝、来源撤销、错误脱敏，以及零 IP 名额和订阅创建副作用。网页验证两版脚本、真实输入试运行、清空/切换版本后的状态重置、中英文及 390×844 布局。

## 脚本下载链路接入

固定版本脚本已接入订阅创建、编辑与下载。compileStoredRecipe 供试运行、保存验证和下载共同使用。下载执行两阶段编排，第一次确定使用范围，第二次按准入结果重新生成组和规则。错误返回稳定状态，script_busy 可退避重试。API 的 template 字段同时表示 JSON 模板和 JavaScript 固定版本引用。

## 本地 JavaScript 调试

仓库根目录运行以下命令，使用与线上相同的隔离执行器和 RecipePlan 校验。

```sh
pnpm script:check packages/subscriptions/examples/recipe.js packages/subscriptions/examples/context.json
```

第一个参数为默认导出 build(context) 的 JavaScript 文件，可返回 Promise，最大 64 KiB。第二个参数沿用模板的安全上下文 JSON，最大 256 KiB，含 sdkVersion、target、nodes(ref/name/protocol)。示例 recipe.js 可直接上传为 SDK v1 的 script payload。TypeScript 在本地编译成 JavaScript 后运行。

命令在独立子进程加载引擎，沿用 32 MiB WASM 内存上限与执行预算，外层 10 秒超时会终止子进程。正常退出 0，stdout 输出 state=local-preview、plan、settings 与 distribution_checked=false。失败退出 1，stderr 输出稳定错误码。机器调用可直接执行 `node apps/worker/tools/script-check.ts script.js context.json`，获取纯 JSON 输出。来源权限和分发名额通过上传后的真实数据试运行与订阅下载验证。

输入读取、上下文校验与合成节点构造由两种本地命令共同复用。子进程输入和输出按 UTF-8 流解码，支持大于单个数据块的中文名称。输出包含编排计划，连接字段由实际下载时的可信输出器生成。

## 草案绑定模板组合试运行

模板 schema_version=2 使用 bindings.nodes="script.nodes"、bindings.groups="script.groups"、bindings.rules="script.rules"，base 使用现有受控客户端设置。模板版本 preview 请求可增加 script={recipe_id,version}，脚本先处理当前有权来源，模板消费校验后的完整草案。该版本目前只支持这三个完整绑定，参数与更细的模板插槽仍待补齐。

两个资产及来源的访问权限在返回前共同重验。脚本上传新版本不改变显式指定的版本，试运行不创建订阅、不占分发名额、不更新线上绑定。独立脚本和 v1 模板试运行保持兼容。模板缺少脚本输入或资产类型不匹配会拒绝执行。订阅双绑定及网页选择仍待实现。

## 参数定义、固定版本与试运行（实施中）

脚本和模板上传的 payload 可包含 `parameterDefinitions`，与源码一起加密存入不可变版本；读取固定版本返回该版本定义。资产版本 preview 接受 `params`；组合模板另外用 `script_params` 为明确绑定的脚本传值，两套参数独立校验。没有 script 绑定却传 script_params 会拒绝。省略参数使用该版本默认值；无默认的必填参数缺失会失败。订阅 template/script 绑定支持各自的 params，自定义值随固定版本保存并用于实际下载；网页高级设置和资产试运行已接入共用参数表单，试运行不会自动保存。

本地 `script:check` 和 `template:check` 上下文可加入 `parameterDefinitions` 与 `params`：定义按参数名映射，最多 32 个，名称为 ASCII 字母开头、字母数字下划线且最多 48 字符，拒绝原型保留名称。每项包含 type、label、可选 description/required/default；string 支持 minLength/maxLength/enum，number 支持 minimum/maximum/integer，boolean 使用真实布尔值。不自动把字符串转为数字或布尔值；未知参数、缺失必填、矛盾边界、非法默认值或枚举均拒绝。默认值来自定义，显式 false/0/空字符串按对应规则保留。当前是受限的表单参数契约，不是任意 JSON Schema，不支持正则、远程引用、嵌套对象或执行表达式。

解析器复用 Zod。参数值只在通过定义校验后传入 `ctx.params`，不把定义、凭证或宿主绑定传进脚本。旧无参数上下文保持原形；Worker Loader 和 QuickJS 使用同一安全上下文投影，输入字节、执行和输出限制继续生效。错误只输出稳定代码，不回显参数内容。

可运行示例：

```sh
pnpm script:check packages/subscriptions/examples/recipe-parameters.js packages/subscriptions/examples/context-parameters.json
```

v1/v2 JSON 模板可增加 `parameter_bindings`，例如 `{"mixed-port":"port","allow-lan":"lan"}`，值为参数名。当前仅支持 mixed-port、allow-lan、log-level 三个受控客户端设置。绑定覆盖对应 base 字段，未绑定设置保留；缺失参数或类型不符合客户端设置会失败。不是字符串插值，也不允许任意 JSON 路径或连接凭证字段。模板和脚本组合仍遵循脚本草案验证后模板渲染。

订阅绑定省略 params 时使用固定版本默认值；显式 params={} 恢复该版本默认值。普通更新省略整个 template/script 字段保留原绑定和值，显式 null 清除对应绑定和值；复制保留两套参数并重新校验。参数是普通配置，不是密码存储，不应填入节点凭证或访问令牌。网页 shadcn 参数表单主流程已有浏览器验证，版本切换、完整权限与异常矩阵仍须完成，不能宣布产品参数功能已完成。


## 资产列表与固定版本页面

listRecipes 支持 kind=template/script，筛选在数据库分页前执行。每项新增 target、sdk_version、subscription_count：当前所有被接受的 bundle（含历史）由同一契约固定为 clash-meta / SDK 1，列表声明直接来自该契约，不解密正文，也不声称已经真实运行兼容。以后增加多个客户端/SDK 时须保存并读取逐版本声明，不能继续套用常量。

subscription_count 统计本人绑定该资产任意固定版本的订阅，包含暂停状态，同一订阅只计一次。Key 没有 subscriptions:read 时为 null；有读取 scope 时只计其明确资源范围内的订阅。查询在同一事务内检查当前身份及 Key scope/范围，不返回订阅名称或 ID。

网页列表按全部/模板/脚本分类，kind 和 cursor 保存在 URL，切换类型重置分页。固定版本详情使用 /recipes/:id/versions/:version，旧 recipe/version 查询链接兼容跳转。返回列表保留分类和分页；详情 tab 保存说明与参数/只读代码/版本/试运行，首次进入代码才加载高亮。查看/切换版本和试运行不更新订阅。参数 false/0/空值准确展示，试运行输入在当前版本的页签切换之间保留。

仍待完成：资产生命周期与共享目录的完整异常矩阵、资产应用的完整撤权/分页/组合验证、跨页面草稿和失败恢复的完整矩阵。内置/我的/共享分类已有独立主线证据，不代表上述完整矩阵已完成。

### 完整版本与订阅依赖

GET /api/v1/recipes/{id}/versions 按版本倒序返回每页最多 50 条，next_cursor 为最后一条版本号；latest_version 单独标记当前仍存在的最大版本号。各行 subscription_count 仅统计绑定该固定版本的可读订阅。翻页期间上传新版本不会挤走尚未读取的旧版本；刷新从第一页读取新版本。

GET /api/v1/recipes/{id}/dependencies 返回当前可读的绑定订阅（包含暂停状态），可用 version 筛选固定版本；UUID 游标按订阅 ID 升序分页。仅返回订阅 ID、名称、状态及模板/脚本版本引用，不返回输入、参数、链接和凭证。Key 同时需要 recipes:read 与 subscriptions:read 以及明确的资产和订阅范围；没有订阅读取 scope 时计数为 null，依赖读取返回 403。版本与依赖读取和列表计数复用实时授权边界。

网页版本页可以直接选择任意已保存版本，并在 URL 保留版本列表分页。列表使用数量和版本使用数量打开同一只读抽屉；关闭或打开订阅都不改变绑定。错误刷新隐藏旧依赖名称，重试重新读取。订阅绑定数量不代表真实执行、在线或分发次数。

### 从资产应用到订阅

网页 `/recipes/:id/versions/:version/apply` 提供目标订阅分页选择；选择结果进入 URL，可以刷新重新读取。应用草案从目标订阅当前配置产生，仅替换选中的 template 或 script，保留另一阶段和来源/筛选。不同资产或版本重置该阶段 params 为新版本默认值；同一资产与版本保留已保存参数。页面同时展示当前绑定、应用后绑定和保留阶段，只有当前有权读取的名称才显示。

复用 ProcessingTrial 完成实际组合试运行，参数或订阅修订改变使旧预览失效；成功预览后再显示明确确认。保存复用 PUT /subscriptions/{id}、If-Match 和已有服务端校验/历史，没有单独的资产应用写接口。试运行不是服务端授权凭据，保存仍独立核验全部权限和依赖。链接、暂停状态和成本字段不进入修改正文，由已有更新语义保留。

冲突或不确定响应停止再次应用；用户确认放弃草案后通过“重新读取并检查”读取当前配置，重新形成草案。已实际保存但丢响应的同版本/同参数不再次写入。浏览器成功后进入目标订阅高级设置并显示结果。完整跨页草稿、权限撤销与异常矩阵仍须继续复核。

### 朋友圈共享资产

共享是明确发布一个固定版本，独立于上传版本。0057 recipe_shares 为旧/新资产初始化 revision=1、published_version=null；分享修订和上传修订互不影响。PUT /recipes/{id}/sharing 提交 {published_version} 并使用分享修订的 If-Match，null 撤回未来读取。只有所有者可修改；上传新版本保持原共享版本。

GET /recipe-shares 是当前有效成员可读的共享目录，支持 kind、UUID 游标；GET /recipe-shares/{id} 仅返回当前明确共享的版本、公开作者名称和代码/参数定义。作者当前状态、调用者凭据与 Key scope/range 都重新检查；不暴露未共享新版本号、私人订阅使用数量或邮箱。此响应 latest_version 指当前共享版本，不是作者私有库的最新上传。

POST /recipe-shares/{id}/copies 提交 {name,version}、分享修订 If-Match 和稳定 Idempotency-Key，生成 version=1 的独立私有资产。副本复制该版本完整代码和参数定义，不读取/复制作者订阅输入、参数覆盖值、来源绑定或链接凭证。代码内自行写入的常量不会被系统识别并删除，发布者应在共享确认前检查源码。复制只存储代码，不执行、不创建订阅、不自动应用。

复制事务最终再次校验当前分享修订/版本、作者状态、调用者 read 范围和新建 write 权限；撤回发生在读取和提交之间则整体回滚。成功回执按副本当前所有权和 Key 范围读取：即使原分享已撤回，同键回放可以取回已成功创建的副本，不重复创建。已复制的独立内容不能通过撤回原分享收回。

Key 需要 recipes:read 与原共享资产的 existing_ids；复制另需 recipes:write 和 allow_create，成功后新资产自动加入该 Key 范围。没有扩大 GET /recipes 或私有固定版本读取权限，共享内容必须走共享读取接口。网页提供“我的上传 / 朋友圈共享”、类型筛选、共享确认、只读代码和私有复制；复制结果不确定时锁定名称，用同一请求核对。

### 内置资产示例目录（2026-11-05）

普通订阅默认内置合并与“可复制的内置示例”是不同入口。目录 `/builtin-recipes` 提供项目维护的不可变 slug/version 示例，GET 仅返回摘要，详情 `/builtin-recipes/{slug}/versions/{version}` 返回代码和参数定义。已有版本不得原位改写，后续修改增加版本并保留旧版本；这些示例不占用某位成员的私有资产 ID。

当前包含独立的全部节点选择模板、需要处理脚本的草案绑定模板、带 keyword 参数的名称筛选脚本。页面明确说明独立模板不能与脚本组合，草案绑定模板必须组合使用；脚本留空保留全部，没有匹配时输出校验失败。复制之前不执行代码，也不绑定来源。

`POST /builtin-recipes/{slug}/copies` 使用 `{name,version}` 与 Idempotency-Key，复制为当前成员的私有资产 version=1；复用加密存储、事务授权与回执。固定内置版本无 If-Match。GET 需 recipes:read，但无需私有资源 ID 授权；复制需 recipes:write 和 recipes.allow_create，成功原子授予新 ID。复制后沿用已有私有资产试运行和预览后应用流程，不自动创建订阅或更改已有绑定。

### 删除整个私有资产（2026-11-05）

`GET /recipes/{id}/deletion` 返回当前资产修订、版本数、是否仍有订阅绑定、是否共享及 can_delete。即使暂停订阅仍阻止删除。Key 不具备订阅读取范围时只知道存在阻断，不会获得私人订阅名称或数量；可读依赖继续使用原 dependencies API。

`DELETE /recipes/{id}` 需 recipes:write、明确资源范围、If-Match 与 Idempotency-Key。先停止共享并解除全部绑定，提交事务再次检查所有条件；删除全部加密版本、分享策略和资产，追加审计，清理所有 Key 对已删除 ID 的失效授权。已复制的独立资产、来源及已经解绑的订阅/链接不变。历史快照仍可查看，但引用被删除资产的历史不能恢复；页面确认明确说明。

0058 保留版本更新不可变约束；删除仅在事务中存在显式删除 guard 且没有当前订阅/分享引用时允许，guard 在同一事务清除。失败整体回滚。没有自动升级/替换依赖，没有操作手工预览数据库。

删除回执只返回 ok，绑定原操作者、原会话/Key、删除操作路径、修订和幂等键。因为资源已删除，核对回执不要求已经清除的资源授权；仍要求当前有效凭据和 recipes:write。它不复用上传/复制回执的读取规则，后者继续要求原资产存在和当前 ID 授权。回执过期后不能据此再次报告成功。

网页确认保留已查看的修订；并发冲突要求重新检查后再次确认，不静默改用新版本。未知结果保留同一请求核对。依赖列表内嵌在确认框中，复用现有授权/分页列表，避免嵌套弹层遮挡。单独删除固定版本另见下方“单版本删除与资产修订”，不以整个资产删除替代。

### 单版本删除与资产修订（2026-11-05）

版本列表可分别检查和删除固定版本。GET /recipes/{id}/versions/{version}/deletion 复用删除检查契约，但 has_subscriptions/published_version 只检查选中版本；version_count 为资产总剩余版本数，remaining_version 为删除后可读取的最高版本。最后一个版本禁止单独删除，页面引导使用整个资产删除流程，避免空资产没有管理入口。

DELETE /recipes/{id}/versions/{version} 使用当前资产 revision 的 If-Match 和 Idempotency-Key。暂停绑定同样阻断，选中版本正在共享时阻断；其他版本的订阅与共享不阻止删除。事务内重新检查存在性、所有者、凭据、Key scope/ID、revision、剩余版本数与依赖；只移除目标密文，资产 revision 加一，保留其他版本、订阅、来源与分享策略。成功返回 ok、remaining_version，页面进入仍存在的版本清单。不会替换任何订阅绑定。删除回执在资产仍存在时继续要求当前 Key ID 范围；整个资产后续删除后只可核对原凭据的无秘密成功回执，仍须当前写 scope。

0059 为 recipes 增加 last_version，升级时从旧 revision 回填。三者分开：

- revision：资产并发修订，上传及单版本删除都会增长；私有上传/列表/版本读取返回它，If-Match 使用它。
- last_version：仅用于分配新版本的持久高水位，删除不降低；不作为客户端页面的可读版本。
- latest_version：当前仍存在的最大版本号，页面标“最新可用”。previous_version/next_version 指相邻仍存在的版本，没有时为 null。

例如上传 1、2、3，删除 2 和 3 后可读最新为 1，下一次上传分配 4，不能复用 2 或 3。旧版本号及旧密文用途不重定向到新内容。资产详情和订阅高级设置复用相邻版本元数据，不再通过加减一构造可能已删除的地址。没有单版本删除前旧版的 version/revision 一致性保持兼容，但新自动化必须读 revision，不可依赖二者继续相等。

## 保存配置后的输出节点变化（0060）

成功创建、更新和恢复配置时，保存已通过真实模板/脚本编译及渲染校验的输出节点投影。只保留节点引用、处理后的展示名称与协议，并独立加密绑定到本人、订阅、历史记录和修订；不保存连接地址、密码或完整配置。与上一次成功保存的输出比较，历史列表和详情返回 node_changes={added,removed,renamed}。基于稳定节点引用计数，改名不重复计入新增/移除；仅顺序、规则、连接参数等变化不在这三项计数中，不应把三项为零解释为配置完全相同。

输出投影来自筛选和来源别名之后、模板/脚本执行之后，不能使用来源总数或候选节点数代替。当前比较的是逻辑输出名称，不是客户端渲染时为避免同名追加的内部标识。新增历史和配置更新处于原有授权/修订守卫保护的同一事务；冲突、渲染失败不产生新快照。保存和比较不执行分发 IP 准入，不占用设备名额。

旧记录迁移保留密文和修订，output_ciphertext 与 node_changes 均为空；首次保存或缺少上一份投影时变化为 null，不能回填虚假零值。旧订阅升级后第一次成功保存建立新基准，下次成功保存才能比较。比较采用上一条成功配置记录，而非 revision-1，暂停、成本记录、链接等操作造成的修订间隔不影响结果。

API 仅返回汇总计数，不返回历史投影中的节点名字/引用。历史仍按当前订阅所有者与 Key 资源范围读取。此记录不表示下载后的实际分发结果；下载仍重新检查来源和 IP 限制。独立自动检查已由 0061 接入，见下一节；保存记录和来源同步记录仍不能替代自动检查结果。

### 自动生成边界与接入进度（0061）

自动生成应形成独立于配置修订的结果记录：用户未修改配置时，来源更新也可能改变处理结果；不能伪造一条“用户保存”，也不能用来源同步成功替代整个编排成功。现有五分钟 Cron 可作为任务入口，执行频率不是完成时限保证。

- 为每份启用订阅保留有界的到期任务与短租约，按到期顺序领取，限制每轮数量；租约失效、暂停、删除或配置修订变化使旧任务不能提交。成员停用同样停止任务。不能在一次来源同步请求中同步编译所有引用订阅，也不能启动无人追踪的后台 Promise。
- 使用专用的内部生成身份，绑定任务租约、成员、订阅及配置修订；不伪造会话，不读取/借用下载 token，不绕过 Key/会话体系开放公共执行入口。读取仅限已保存 inputs 中的来源及已绑定的固定模板/脚本，仍检查当下成员、来源共享/分组/排除、托管节点状态；资产版本不能隐式升级。
- 来源准备、别名、模板/脚本执行与渲染校验复用既有链路。输出比较复用本节的安全节点投影；所有读取快照和任务身份在结果提交时再次检查。任务不能调用分发 IP 准入、发放用户凭证或记为客户端使用。
- 保存独立的最近检查时间、最近成功时间、处理状态及结果记录。输入及输出指纹未变时不刷出重复成功历史；第一次没有旧结果时变化未知。配置修改、来源撤权和暂停后，旧成功结果不能显示为当前可用证明。
- 失败记录仅保存白名单原因代码，不能持久化异常原文、源码或连接凭证。失败不会修改已保存的配置或恢复旧来源权限，也不能把旧产物当作可绕过当前授权的下载缓存。
- 更新记录已区分配置修改与自动结果；页面刷新仅重新读取记录。0062 已接通概览状态摘要、主动检查 API 和网页请求；响应丢失同键重试，暂停/修订变化拒绝新请求。
- 必须覆盖定时触发、重入领取、过期租约、同内容去重、脚本过滤后差异、配置中途修改、来源/资产不可用、成员停用、不占 IP 名额、跨用户/Key 不可读、旧数据基准未知与中英桌面/手机展示。相关能力和 skill 仅在实现并验证后声明。

0061 当前实现：既有五分钟 Cron 在来源同步之后调用 SubscriptionGenerationService.runPending；每轮最多初始化 100 份启用订阅的状态、领取 5 个到期任务，租约 120 秒，检查结束后至少 300 秒再到期。大量积压时会晚于五分钟，不能将 Cron 频率当作完成 SLA。过期任务可重新领取，旧令牌无法再提交；暂停、删除、成员停用、配置修订变化均使旧任务失效。

GenerationPrincipal 只用于已保存订阅的读取链路，来源受已保存 inputs 及当前共享权限限制，资产只读固定绑定。会话/Key 变更服务拒绝这种身份；分发准入、凭证生成和使用记录同时保留类型及运行时拒绝。完成事务重查任务、来源/托管状态及资产存在性。

subscription_generation_state 保存最近检查与成功基准，subscription_generations 保存结果变化事件；事件仅含时间、配置修订、状态、节点数量/变化与安全错误代码。完整 YAML 只用于渲染校验与带密钥指纹，不持久化或返回。节点投影单独加密；指纹/加密投影不进入读 API。同输出重复检查只更新时间，名称或成本等不影响输出的修改不刷重复事件；失败恢复会记录新成功。失败不会发布或缓存旧凭证。

GET /subscriptions/{id}/generations 由 listSubscriptionGenerations 声明，需 subscriptions:read 和该订阅范围，仅本人可读；使用数字游标、每页 50 条。返回 pending/paused/succeeded/failed、in_progress、最近检查/成功时间和安全历史。配置修订改变后返回 pending，而非把旧检查标成当前检查。失败刷新隐藏缓存行。自动检查结果只说明检查时的状态，下载仍实时生成并重新授权；主动重新检查和概览摘要见 0062；生产定时运行验收仍待完成。

### 主动检查与概览（0062）

POST /subscriptions/{id}/generation-requests 使用空 JSON、If-Match 和 Idempotency-Key，需 subscriptions:write 及明确订阅范围；返回 202 {accepted,requested_at,revision} 仅表示请求已持久保存，不表示检查通过。读取状态另需 subscriptions:read。请求不修改订阅修订、绑定或链接，不占 IP 名额。

保存请求、幂等回执与审计处于同一授权事务。每成员最多每分钟 3 个新请求；同键重试复用原回执，不再次入队。当前订阅已暂停或修订不符则拒绝。执行中的同修订检查可合并请求，旧修订租约不能阻碍新配置检查。请求的成员/Key 权限在入队最终事务重查；回执读取也重新检查当前写权限与资源范围。旧回执只证明原操作被接受，不能证明现在仍排队。

HTTP 响应后通过 waitUntil 优先领取该订阅的显式请求，不领取其他人的任务；只有请求仍存在且到期时才执行。中断时持久队列由 Cron 接续，已完成后的回执重放不会启动新检查。执行仍使用专用任务身份，当前来源、成员、固定资产与租约约束不变。

概览和更新记录复用 SubscriptionGenerations，概览在链接之后显示简明状态和重新检查入口，再展示成本等辅助信息；完整历史留在记录页。进入页面或提交后，在有排队/执行状态时最多轮询 30 秒，随后仍可手动刷新。刷新记录仅 GET，重新检查才 POST。结果未确认时保留原请求标识与修订重试；已有成功/失败在新检查期间标为上次结果。

## 来源别名绑定（2026-11-07）

订阅及资产试运行的 `inputs[].source_alias` 是可选的可复用逻辑名称，例如 `daily`。以 ASCII 字母开头，允许字母、数字、`_`、`-`，最长48字符；同一次输入内必须唯一。普通来源选择不要求填写。别名随订阅输入保存、复制、历史恢复，修改别名进入输入变化摘要；不改变来源 ID、分享授权或分发预算。

SDK v1 的 `ctx.nodes[]` 可包含 `source_alias`，只在用户设置时出现，旧无别名上下文保持形状。JSON v1 模板组成员支持 `{kind:"nodes",source_alias:"daily"}`；只从当前授权候选中匹配，缺失绑定失败，不回退到全部节点。若同时给出 `source_id`，两个条件都必须满足。不能通过别名读取未选来源或绕过来源撤销。

资产试运行显示所需别名，未匹配或格式/重复错误时不能提交；订阅高级和资产预览共用来源别名控件。别名不是连接凭证，也不同于节点显示名称的 `output_aliases`。历史节点结果继续仅保存 ref/name/protocol，别名保存在输入快照。

本地 `script:check` / `template:check` 的 context fixture 支持共享契约声明的全部节点协议，节点仅需 ref（source_id:node_id）、name、protocol 及可选 source_alias，不需要连接地址或密码。同一来源的 alias 必须一致，不同来源不可复用 alias；本地计划测试不代表真实协议连通性验证。
