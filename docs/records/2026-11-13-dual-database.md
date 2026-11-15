# D1/PostgreSQL双后端开发

目标：维护两个可选后端，共用产品API、权限和状态机。默认D1，PG原生查询与事务；不是旧模型兼容，不双写/静默回退。

当前差距：既有业务repository仍为SQLite查询；之前仅抽离类型端口、预检Supabase双段TLS。SQL JSON展开、changes保护、触发器、授权事务与物理回收语义不能靠换连接串迁移。

本批关闭项与计划：先实现Workers可用的原生PG连接/事务/隔离schema迁移，并对实例初始化和登录身份生命周期运行同口径双后端验证；随后继续Agent/保留与其余模块。未覆盖的PG业务不得声明支持。PG全站可替换和Free预算仍须完整生命周期与真实Trojan证据。

运行边界：Supabase17.11 Transaction pooler、官方CA严格验证；配置在Git忽略文件，不打印秘密。只在随机项目测试schema中建表/写合成数据/清理，不碰用户public或其他schema；无部署/提交/推送。测试证据与最终完成范围随本批更新。


## 已验证的运行时差异

原生PG连接/SQL-only事务/校验和迁移与身份repository已实现，并由共用AuthService、Setup服务和repository工厂选择D1/PG。真实Supabase身份生命周期与事务固定后端测试已通过（/tmp/palsproxy-pg-heap.log）。

发现目标实例默认default_table_access_method=orioledb：同一backend pid/txid内，父members UPDATE后INSERT带FK的password_credentials稳定40001，多次有限重试不解决，无自定义触发器。只在隔离迁移事务内设置default_table_access_method=heap后，相同父子操作及完整身份契约均通过。保留SERIALIZABLE安全语义，不通过降隔离、删除FK或改数据库全局设置绕过。应用迁移明确使用成熟heap，OrioleDB扩展不作为产品依赖。依据https://supabase.com/docs/guides/database/orioledb（Public Beta）。

真实workerd直连Supabase因自签CA失败，pg8.23.1的CF stream分支不使用传入ca；实验切换成熟Node net/tls路径仍未通过CA验证，补丁没有进入产品或锁文件。保留失败证据/tmp/palsproxy-pg-worker-test.log与/tmp/palsproxy-pg-customtls-worker.log。直连adapter现在在Workers中遇到自定义CA时明确拒绝，不关闭rejectUnauthorized、不发明外置代理；WebPKI直连与Hyperdrive为独立传输选择。

## Cloudflare目标运行时验收

账号当前Paid。隔离Worker使用正式产品PG入口、Hyperdrive5连接/禁用缓存/官方CA verify-full、Supabase直接端点；数据库运行账号仅项目随机schema的DML与数据库CONNECT，2小时到期，无DDL/创建角色权限。初始化密钥在Cloudflare Secret，连接密码只交Hyperdrive，业务接口不导出它们。

真实云端流程通过：system/status未初始化→正式setup API→密码bootstrap→owner会话读取→capabilities仅声明预览范围/API Key关闭→未迁移sources返回503→logout→原Cookie读到null。证据`/tmp/palsproxy-pg-cloud-5.log`；Worker/Hyperdrive配置、阶段和清理记录仅在忽略目录。本次不验GitHub供应商真实OAuth跳转，身份绑定/邀请由共用repository契约验。

失败保留：第一次Hyperdrive创建未成功，首次CA短时显示hyperdrive关联但配置列表为空，删除返回1476；随后关联消失，精确删除确认。第二次配置创建成功，但远程预览WebSocket网络超时，改用独立短期测试Worker，未修改正式站点。第三次验收命令误沿用dev的log-level选项，deploy拒绝，修正工具参数。第四次Worker已部署，业务断言失败但旧工具没有保留实际响应，不能判断根因；增加接口阶段/状态/稳定错误码诊断后第五次全部通过，不能将前次未知失败宣称为已证明根因。所有失败测试资源均已核对清理。

## 同口径与回归证据

- 完整JS一次：909项，906通过、0失败、3可选环境跳过；`/tmp/palsproxy-pg-full.log`。新增最后契约/guard后仅定向复验，不重启全量。
- D1与真实PG共用身份契约：初始化原请求重放/冲突、密码bootstrap/错误登录、改密全会话失效、暂停后旧会话不复活、退出、单次OAuth消费、策略停用；新增并发单邀请只接纳一人/无孤儿、已知GitHub身份重用、暂停拒绝、epoch失败完整回滚邀请消费。D1专项4/4通过（含3项事务测试），真实PG及workerd拒绝不支持自定义CA专项2/2通过；`/tmp/palsproxy-pg-focused-final.log`、`/tmp/palsproxy-pg-identity-final.log`。
- 原生事务guard4/4：只重试服务器确认的终止、未知COMMIT不重放/当前连接失效、只读/标识符边界、迁移原文改动在连接前拒绝及无ledger schema不修改；`/tmp/palsproxy-pg-migration-guard.log`。
- capabilities/OpenAPI/未迁移操作拒绝与部署参数guard2/2；`/tmp/palsproxy-pg-capabilities.log`。
- 最终类型检查、前端构建、PG Worker dry-run构建通过；`/tmp/palsproxy-pg-check.log`、`/tmp/palsproxy-pg-build.log`、`/tmp/palsproxy-pg-bundle.log`。未修改Agent，本批不重复Go全包。
- `pg@8.23.1`、`@types/pg@8.23.1`已按官方npm dist-tag核对并精确锁定。pg-types/pgpass发布README中的完整MIT原文按官方gitHead固定存档，未虚构LICENSE文件。导出327版本/521原文；新PG原文缺口已清，原有两项sharp-libvips Darwin开发依赖原文缺口仍报告失败，不声称许可全通过。`/tmp/palsproxy-pg-licenses.log`。

## 清理与剩余工作

5组测试manifest中的Worker/Hyperdrive/PG账号/schema均已只读复核不存在，两张项目上传CA已精确删除；曾超时遗留角色已独立连接撤销并删除。本地临时setup密钥已移除，用户数据库凭据与公共CA保留私密配置。`/tmp/palsproxy-pg-cleanup-verified.log`记录5组、剩余Worker/role/schema/Hyperdrive均0；CA删除见`/tmp/palsproxy-pg-ca-cleanup-final.log`及此前cleanup日志。未清理用户public/auth/storage，未切库、部署正式站点、提交或推送。

下一阶段仍是实现工作：原生PG成员管理/API Key、Agent配置/心跳/用量及保留、来源/订阅/DNS/ACME、后台持久调度；部署迁移工具、显式数据迁移/恢复和真实Trojan全链路；分别计算PG/Hyperdrive与Workers Free预算。PG预览不是全站双后端完成，不把D1成本参考套用为PG容量。当前没有需要用户补交的凭据或批准。

## 不经过Hyperdrive的原生直连试验（2026-11-13）

用户要求先试直连。目标是在Workers内安全直连现有Supabase、避免Hyperdrive日SQL门限；不关闭证书/主机校验，不引入外置中央进程，不把Node本地成功当Workers成功。本轮仅握手预检；不迁移、不写数据库，不发送数据库密码，不扩大服务权限。

选取现有Supabase Transaction pooler、同一pooler的Session端口与数据库direct端点。Node预检使用系统信任链及目标主机SNI，三者均返回SELF_SIGNED_CERT_IN_CHAIN；此结果说明默认公共信任链不能验证这些端点，不说明加入官方CA的Node直连不可用（之前已验）。证据`/tmp/palsproxy-direct-tls.log`。

真实独立Cloudflare Worker（Paid、compatibility_date=2026-08-06、nodejs_compat，无Hyperdrive/DB binding），固定三种目标、随机Secret鉴权，不接受任意主机地址。仅发送Postgres SSLRequest及无密码的合成StartupMessage，收到后续认证请求也不提供凭据。每次8秒超时，不回退明文。未经鉴权GET返回401。

| 端点 | cloudflare:sockets StartTLS | node:net + node:tls（提供官方CA） |
| --- | --- | --- |
| Transaction pooler | TLS阶段校验失败 | Startup等待响应超时 |
| Session pooler | TLS阶段校验失败 | Startup等待响应超时 |
| Database direct | TLS阶段校验失败 | Startup等待响应超时 |

Node TLS兼容路径出现secureConnect事件但没有数据库响应，不能由此声称证书校验或可用SQL连接成功，超时原因没有单独确定。原生socket路径则明确TLS失败。官方Workers StartTLS接口仅提供expectedServerHostname，不能像Node客户端一样传自定义CA；pg的CF适配也最终调用该原生接口。当前结论限于本轮原生/Node兼容路径，未声称穷尽其他TLS库、供应商或未来运行时版本。

Cloudflare官方API：[TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/)、[Node TLS](https://developers.cloudflare.com/workers/runtime-apis/nodejs/tls/)。核对官方workerd main的internal_tls_wrap.ts，StartTLS实际传递expectedServerHostname；源码不是部署版本证明，结论以本轮真实Worker失败为准。未引入手写TLS或实验依赖来绕过平台限制。

第一次上传前发现原Cloudflare OAuth过期，正常Wrangler刷新后才继续；未创建成功的旧名称及完成测试的新Worker均已确认404。专用Worker删除并核对不存在，本地probe Secret文件已删除，官方公共CA与原数据库凭据保留；未创建Hyperdrive、数据库角色/schema/记录。脱敏六项结果见`/tmp/palsproxy-direct-cloud.log`，忽略目录只保存短期实验，不是长期服务或维护工具。正式站点未部署/切库，无提交推送。

本轮没有产品代码或依赖变更，不重复已通过的全量回归；检查文档链接和实验资源清理。现有D1/PG能力不变，不能标记Supabase Workers直连可用，无法据此给Free CPU/并发容量承诺。后续可验证不经Hyperdrive的供应商HTTPS/RPC路径，原子多步业务须落在受限数据库函数内；这不是本轮已经实现的能力。

## Supabase HTTPS/RPC预备验证（2026-11-13）

目标：不经过Hyperdrive、保持控制面计算在Workers，使用Supabase HTTPS Data API的固定业务RPC。不可把多次HTTP请求伪装成原子事务，也不提供接受任意SQL的公开函数。适配仍须共享授权/幂等规则，不能将Supabase服务角色视作产品成员授权。

当前私密配置仅DATABASE_URL，没有Data API凭据。按官方API Keys规则，数据库密码不是Data API的apikey，不能用数据库读取JWT签名秘密或伪造令牌绕过。已在原忽略文件追加SUPABASE_SECRET_KEY空字段，权限0600，向用户请求在控制台创建专用现代Secret key（sb_secret_…）；不索取聊天中的密钥或账户Management Token。未创建公开函数或修改Data API暴露schema。

独立SQL基础已验证：`test/fixtures/supabase-rpc.sql`为仅验收用固定业务函数，`test/integration/supabase-rpc.ts`在随机schema内建heap测试状态/回执。函数SECURITY INVOKER、固定pg_catalog search_path、显式超时及serializable配置；PUBLIC/anon/authenticated无EXECUTE，仅service_role获该schema所需权限。不拼接客户端SQL，不把测试函数声明为产品能力。

真实Supabase专项通过：同ID并发请求仅入账一次、同ID同hash恢复原回执、不同hash冲突、9007199254740993字节保持精确字符串、插入后故意异常完整回滚状态和回执、撤权后原回执/新请求都拒绝。只用SQL-only事务测试，未验证PostgREST实际隔离级别、HTTP错误映射/权限或Workers预算；不能由此声称HTTPS/RPC已接通。证据`/tmp/palsproxy-rpc-sql.log`（1通过，52985ms），类型检查通过（`/tmp/palsproxy-rpc-check.log`）。原test fixture清理随机schema成功，未向public/auth/storage写入。

原子性依据：[PostgREST事务](https://docs.postgrest.org/en/stable/references/transactions.html)：每个API请求一个事务，失败约束或异常回滚；默认READ COMMITTED，函数配置是否被当前Supabase版本正确提升至SERIALIZABLE必须通过HTTP实测。凭据依据：[Supabase API Keys](https://supabase.com/docs/guides/getting-started/api-keys)。

剩余真正输入：项目专用Data API Secret Key。拿到后先验证HTTPS和固定RPC的权限/回滚/并发/原幂等恢复，再测Workers，不直接将原生PG跨多条查询回调映射成多次HTTP调用。不安装未选定依赖、不部署正式站点；本批仅隔离SQL证据/测试与文档，没有产品运行时代码变更，未重复整套回归。

## 真实HTTPS与Workers RPC验收（2026-11-13，凭据阻塞已解除）

用户在原私密文件填入现代SUPABASE_SECRET_KEY后继续。只验证格式和是否存在，不打印值，不读取JWT签名秘密或使用Management Token。Secret仅发送到本项目Supabase Data API以及授权的独立临时Worker加密Secret；未向浏览器/日志/Git导出。没有创建Hyperdrive，没有向Workers提供数据库密码。

本批创建唯一`public.palsproxy_rpc_test_<随机标识>`包装函数，内层状态与回执仍在独立随机schema，未改Data API暴露schema列表。包装函数SECURITY INVOKER、固定pg_catalog search_path、默认SERIALIZABLE及8秒超时，安装同一事务中撤销PUBLIC/anon/authenticated执行权，仅service_role可调用；评论归属标记用于精确清理。函数只接固定业务参数，不提供任意SQL执行、动态schema或动态表名。首次触及public的对象仅为这些临时唯一函数，未替换已有函数或修改已有表。

真实HTTP断言通过：缺少/错误apikey为401；anon/authenticated实际SQL调用包装函数42501；服务端Secret可调用；PostgREST实际返回SERIALIZABLE；同ID并发/同hash恢复原回执仅一次入账；不同hash22023；故意异常P0001完整回滚；9007199254740993保持精确字符串；禁用后旧回执/新请求都42501。这是合成准入规则的授权证明，不代表产品全部成员/来源授权已迁移。

真实Cloudflare Worker→Supabase HTTPS同一固定RPC通过：并发同ID两请求都200且原回执相同，累计值9007199254741000精确；不同hash拒绝、故意失败回滚、原回执撤权拒绝、DB侧总量/回执数核对通过。Worker仅标准fetch，无nodejs_compat/SQL驱动/Hyperdrive binding/外置进程。两次成功调用的Worker观察上游墙钟156ms/63ms，样本2；不是CPU时间、稳定分位值或Free容量证据。账户仍Paid，未运行真实Agent，也未验Free CPU/整日额度/长期吞吐。

失败保留与修正：首次HTTP业务断言全部通过，但node:test after钩子先清理fixture数据库连接，后续public函数清理失败；已用独立连接按函数名及评论标记精确清理，并将包装函数清理移到测试主体finally，先于schema after钩子。首次云端503，增加脱敏阶段诊断后确认TypeError；最小workerd对照证明`new Request(...,{redirect:'error'})`明确不支持该值。改用manual并显式拒绝3xx，不跟随跨源携带Secret，实际复验通过。未将这些工具失败掩盖或误归因于Supabase能力不足。

证据：`/tmp/palsproxy-rpc-http.log`保留初次清理失败；`/tmp/palsproxy-rpc-cloud.log`、`/tmp/palsproxy-rpc-cloud-diag.log`保留503；最终`/tmp/palsproxy-rpc-cloud-final.log`1项通过、0失败，业务及云端断言同批执行，最终类型检查`/tmp/palsproxy-rpc-check-final.log`通过。入口`apps/worker/test/integration/supabase-rpc-http.ts`，需要显式PALSPROXY_TEST_RPC_WORKER=1才创建云端短期资源；不进入普通离线pnpm test。没有产品运行时代码/依赖/前端变化，不重复之前已通过的整套回归。

清理：4组RPC manifest中临时public函数与随机schema均经独立连接确认不存在，3个临时Worker逐个删除后settings查询404，临时Worker Secret JSON文件全部删除。用户长期配置的专用Secret与数据库密码保留在忽略文件0600。证据`/tmp/palsproxy-rpc-cleanup-verified.log`及每组worker-resources.json，无待清理项。正式站点未部署/切库，未提交推送。

下一步是正式业务实现：通过明确用例repository接固定RPC，把同一业务动作的原子授权/幂等/更新放进一次受限调用，不能将原PG事务回调拆成多次HTTP，也不能建立通用exec_sql端点。当前只证明可行，不在capabilities/OpenAPI中声明产品已支持RPC传输或全站Supabase；D1仍完整默认后端。Supabase自身数据库/连接/存储/流量与Workers请求/CPU预算仍须验证，不承诺绕过Hyperdrive即无限容量。

## 正式身份HTTPS/RPC切片实现与验收（2026-11-13）

本批目标/约束/差距：把上轮固定RPC技术证明接入真实实例初始化、密码/GitHub身份与会话服务；D1默认、Cloudflare控制面、Free优先、不引入外置服务及旧模型兼容。此前只有合成RPC，业务repository仅D1/原生PG。本批关闭固定领域动作迁移、HTTP适配、repository选择、独立标准Workers入口与部署准备工具，并以三种数据访问方式共用契约、真实产品API和资源清理验收。其他PG业务与Free预算不纳入完成声明。

实现：0002_identity_rpc.sql增加固定identity_v1领域动作，涵盖初始化读取/创建、策略、邀请预览、密码/成员读取、限流/有界清理、会话签发/读取/撤销、owner绑定、改密、OAuth存取与GitHub绑定。每个动作一个事务，无动态客户端SQL/标识符；授权条件/版本/一次性邀请/审计在同一调用中完成。SECURITY INVOKER、固定迁移时search_path、SERIALIZABLE；角色授予仅存在Supabase service_role时启用，普通PG无该角色不作为依赖。PUBLIC/anon/authenticated不得执行函数。数据库中的字节计量仍未迁移。

SupabaseIdentity使用平台成熟fetch和现有zod，封装固定HTTPS入口、apikey、manual拒绝3xx、有界64KiB请求/响应、超时、完整响应校验、脱敏错误。没有新增第三方依赖。只在PostgREST明确40001/40P01终止时有限重放相同请求体；网络、未知HTTP/JSON/提交结果不自动重放。默认fetch绑定globalThis，避免Workers接收者错误。

SupabaseAuthRepository/SupabaseInstanceRepository实现原AuthStore/InstanceStore，共用AuthService/Setup与原有API。entry-supabase.ts无需nodejs_compat/SQL socket/Hyperdrive，不依赖本机代理。显式postgres + identity-preview + supabase_rpc选择，无D1静默回退。原entry-postgres拒绝用错RPC传输。capabilities/OpenAPI仍仅声明现有身份预览操作，未迁移业务继续503，不新增公开任意SQL或低层执行API。

部署准备：installSupabaseIdentity仅部署时创建固定public包装函数，标记绑定具体schema，拒绝覆盖其他实例的函数；0002内层函数/表留在项目schema。postgres-migrate.ts默认仅输出计划，--apply才连接/迁移，--supabase-identity-function才安装公开包装。请求启动不迁移、不读取数据库密码。部署模板wrangler.supabase.example.jsonc独立于D1和原生PG，Secret不写配置。此工具未用于正式实例。

验收证据：

- 共用身份契约覆盖初始化原请求重放/冲突、owner/password绑定、错误登录、改密撤销所有旧密码会话、暂停后不复活、退出、单次OAuth、策略停用；并发单邀请、回滚不消费邀请、已知GitHub身份、邀请预览、GitHub会话及暂停撤权。D1最后定向通过；原生PG与Supabase HTTPS/RPC顺序专项2/2通过，见`/tmp/palsproxy-identity-rpc-proxy-contract.log`（75525/31926ms）。本机直连曾连接/事务开始超时，未知网络失败没有自动重放；通过本地代理严格TLS对照后，仅显式本地验收走nc隧道，TLS与主机校验保持。该测试夹具不是产品路径，也不是Workers能原生TLS直连Supabase的证据。
- 真正产品入口在独立Worker完成system/status→setup 201→同key重放200→password bootstrap→owner session→capabilities不宣称API Key→未迁移sources503→logout→旧Cookie session=null。`/tmp/palsproxy-identity-rpc-worker-5.log`1/1通过，115612ms，未借助Hyperdrive或数据库密码。没有真实GitHub供应商跳转或Agent/Trojan链路声明，没有前端页面完成声明。
- 本批唯一完整JS回归916项：913通过、0失败、3可选跳过，585173ms，`/tmp/palsproxy-identity-rpc-full.log`。最后RPC专属严格参数/归属guard及扩展契约按定向纪律复验，9/9通过：`/tmp/palsproxy-identity-rpc-focused-last.log`。没有重启全量；最后类型检查、SPA构建、HTTP-only Worker dry-run及迁移计划通过，相关日志前缀/tmp/palsproxy-identity-rpc-*。未改Agent，不重复Go全包。

失败保留：Cloudflare OAuth过期阻止一次准备；正常刷新后恢复。云端曾503、上传超时与HTML响应，均记录，不作为成功。补了default fetch接收者guard，压缩测试构建并对只读就绪保留状态/类型诊断及有界等待；业务写请求不盲目重试。旧合成GitHub会话夹具不符合64位hex正式令牌格式，修正夹具后D1及两个PG方式全部通过；没有给产品增加测试后门。原生PG网络失败及被取消的专项不算通过，保留原日志，最终代理对照通过另列。

最终独立核对发现一次旧原生连接失败留下的测试函数/schema，早期fixture曾错误地在finally写cleanup_finished；已修正为只有成功才标记，并用精确manifest、函数评论及迁移SHA三重核对恢复清理。不以本地标记代替现场确认。最终`/tmp/palsproxy-identity-rpc-cleanup-verified.log`：5个记录Worker均404，5份RPC manifest核对完成，public测试身份函数0、所有palsproxy_test_* schema0；临时Worker Secret文件不存在。用户私密凭据保留0600。无正式部署/切库、提交或推送。

剩余：当前仅身份预览支持D1/原生PG/Supabase RPC。Agent配置/心跳/用量/保留、成员管理/API Key、来源/订阅/DNS/ACME/后台的PG/RPC实现与恢复仍待迁移；Free CPU、整日请求/数据库/传输/存储预算及真实Trojan全生命周期未验。RPC执行SQL上限当前部署函数固定8秒，运行配置仅开放HTTP超时/有限重试；不会静默接受无法按请求生效的schema/SQL超时字段。后续扩展需明确对应部署层配置与预算，不抬高默认上限来掩盖工作负载。

## 安全设置切片计划（2026-11-13）

目标是会话列表/撤销其他会话及访问策略的完整PG/RPC流程；默认D1、同一授权服务、原子撤权与幂等回执、Cloudflare控制面及Free优先不变。成员目录/API Key还依赖来源与分组授权，当前不绕过这些依赖宣称支持。本批补原生PG和RPC固定安全动作、businessPrincipal的数据库端口选择及同口径正反例，验收覆盖重放不误撤销新会话、所有者防锁死、过期身份与并发版本；功能证据与Free预算分别记录。

### 安全设置切片结果

已实现会话列表/撤销其他会话与管理访问策略的原生PG及HTTPS/RPC适配；SessionService和AccessPolicyService复用原业务服务，businessPrincipal限流改走共用AuthStore，/auth与/admin恢复路径仍不进入未迁移的用量预算仓储。PG对API Key仍明确不支持，不会落回D1查Key。capabilities/OpenAPI只增加这四个已有产品操作在PG上的覆盖，来源/分组/成员目录/API Key继续不宣称可用。未改前端布局或新增用户文案，不声称PG全站UI完成。

0003_security_settings.sql新增公开会话ID、会话撤销回执及固定security_v1领域动作；原生PG和RPC共用同一SQL函数。私有schema、SECURITY INVOKER、固定search_path、SERIALIZABLE，显式拒绝非session身份；在事务中核对当前成员角色/状态、会话撤销/到期、策略epoch和密码版本，锁定授权行。分页固定51候选，列表只返回公开随机ID与时间/方法，不导出token hash。撤销回执绑定当前授权会话，同ID重放只返回原revoked_count，不伤及之后创建的会话。回执随原会话删除级联回收。

访问策略在事务内核对所有者、实际会话10分钟新鲜度、环境配置版本、站点revision及最后一个可用所有者登录方式；禁止关闭当前登录方式导致锁死；更新epoch及审计与策略同事务。共享测试还发现既有D1访问策略修改只在服务层检查新鲜度，数据库UPDATE缺该条件；已补created_at原子条件，并对明确guard失败后的过期会话映射reauthentication_required。没有通过删除检查或修改测试期望来掩盖差异。

证据与范围：

- D1共享安全契约+原访问策略专项4/4通过（/tmp/palsproxy-security-d1-final.log）。包含同ID并发撤销、重放保留新会话、50+4分页及游标去重、策略版本竞争仅一成功且另一明确revision_conflict、防锁死、伪造角色拒绝、实际会话变旧后的两类写入拒绝、注销后的旧服务对象失权。
- 原生PG与Supabase RPC同口径最终专项2/2通过，43570/29551ms（/tmp/palsproxy-security-pg-fixed.log），使用显式本地验收代理与严格TLS，非产品依赖。初轮夹具使用相对URL导致正式Origin检查拒绝，修正夹具，不放宽来源校验。扩展夹具还曾重复声明变量、PG造数参数类型含糊；均修正并保留失败日志。
- 正式无Hyperdrive Worker新增HTTP验收：密码登录第二会话→会话列表→撤销其他会话及同key重放→旧Cookie失效→读访问策略→按If-Match修改→阻止关闭所有登录方式。加上既有初始化/绑定/退出流程，1/1通过，36762ms（/tmp/palsproxy-security-cloud-final.log）。临时Worker没有数据库密码，不依赖本机代理。
- 本批唯一完整JS回归919项：915通过、1新夹具在加载时编译失败、3可选跳过（/tmp/palsproxy-security-full.log）。该失败是测试重复变量，修复后相关D1/PG/RPC定向全部通过；D1数据库新鲜度补强也由原访问策略与新安全契约覆盖。不将全量记录改写为零失败，也未重启整套回归。最终类型、SPA构建、Worker dry-run、格式与迁移计划通过。无Agent修改，不重复Go全包。
- 第一次云端准备时旧OAuth过期，正常刷新后通过；一次自动审批审查超时，按工具允许重试一次后继续，没有被判定为不安全或要求用户重复授权。所有未完成运行均未计作通过。

最终现场清理核对（/tmp/palsproxy-security-cleanup-verified.log）覆盖累计7个记录Worker均404、11份RPC manifest，测试身份包装函数0、palsproxy_test_* schema0；临时Worker Secret文件均不存在。用户长期私密配置保留0600。没有正式部署/切库、提交或推送。

剩余开发依赖：成员/分组/来源权限、邀请创建与恢复、API Key、Agent及其用量/保留、订阅/DNS/ACME/后台的完整PG/RPC适配。Free CPU、请求/SQL/存储/传输整日工作负载及真实Trojan仍未签收。本批不扩大Free Agent名额。

## 邀请加入切片计划

继续补齐创建/列出/恢复/撤销邀请并复用已实现的GitHub消费。边界为D1默认、原生PG/RPC共享固定领域SQL、当前授权与加密回执原子写入，不提前宣称来源/成员目录/API Key已适配。当前差距还包括非管理业务请求的usage_daily原子准入，因此本批同时补齐该依赖，不绕过预算。验收覆盖同ID并发与重放、密文恢复、撤销/消费后失效、角色/站点策略变化、请求额度及真实Workers API；Free整日与真实GitHub提供商跳转单独标记未验。

### 邀请加入切片实现及验收

已将邀请业务从CircleService提取为共享InvitationService，D1原入口委托同一服务；PG/RPC提供InvitationStore，并将通用幂等助手依赖缩到实际使用的receipt/readReceipt/cleanReceipts契约。每次创建使用独立receipt上下文，避免同一服务实例并发创建互相覆盖密文。没有新建一套用户业务API或测试后门。

0004_invitations.sql新增固定邀请领域动作、加密回执表和与D1对应的用量策略/日计数；session_actor_v1复用当前会话/角色/密码版本/策略epoch验证，security_v1也复用该权限函数。旧迁移未修改，没有旧模型双读/双写。请求准入按数据库UTC日期原子计数、满额429、不退还失败尝试；不绕过非管理业务的预算。当前只实现requests准入，不宣称尚依赖来源/订阅统计的/admin/limits界面已适配。部署可维护usage_policy；D1行计账与PG请求准入仍是不同口径。

邀请创建把当前策略revision/角色/分享邀请开关、邀请本身、加密原结果和审计放在同一事务；raw邀请值只在Worker/调用方内存和加密回执内，不保存明文response_json。并发相同命令通过唯一回执冲突回滚失败方，再恢复原结果。列表无bearer链接，恢复需要近期会话且仅原创建者；owner可以列出/撤销其他创建者邀请，但不能恢复他人的链接。消费、撤销、到期、站点禁用/成员邀请权限收回后恢复与重放均不复活旧邀请。原生PG与RPC共用同一固定SQL函数，不翻译SQLite SQL，不开放exec_sql。

PG开放邀请创建/列表/恢复/撤销与个人访问参数；capabilities/OpenAPI支持真实UUID路径及模板路径，按PG实际支持将session_or_key改为session并移除ApiKey安全选项/Key scope要求，写Origin明确必填。API Key仍关闭；成员目录、来源等继续503。D1受限邀请Key保持原行为，内部策略读取不错误叠加site:manage要求。

验收：

- D1新共用邀请契约+原匿名预览专项2/2通过（/tmp/palsproxy-invitations-d1.log）。同命令并发/重放同链接、不同内容冲突、密文而非明文回执、消费后失效、成员默认禁邀→开启后创建→权限收回后恢复拒绝、owner不能恢复成员链接、重复撤销、注销后失权、个人访问参数及全局请求额度。
- 原生PG/RPC同口径契约2/2通过，74746/30602ms（/tmp/palsproxy-invitations-pg.log），包括通过已有GitHub绑定事务真实消费邀请；没有真实GitHub提供商跳转声明。本地原生连接使用显式代理严格TLS，不作为Worker运行前提。
- 真实无Hyperdrive Worker通过产品API创建/同key重放、原链接恢复、列表脱敏、撤销后409及个人访问参数，既有安全/身份流程同时通过：1/1，36470ms（/tmp/palsproxy-invitations-cloud.log）。测试专用DATA_ENCRYPTION_KEY放Worker Secret，未改用户正式数据密钥或数据库密码。
- 本批唯一完整JS回归920项，917通过/0失败/3可选跳过，578053ms（/tmp/palsproxy-invitations-full.log）。最后PG公开能力/安全元数据专项2/2通过；最终类型、SPA构建、HTTP-only Worker dry-run与格式检查通过。元数据转换的TypeScript unknown类型检查错误已修正，未把失败的类型检查算通过。未改Agent，不重跑Go全包，没有新增依赖。

最终独立现场核对（/tmp/palsproxy-invitations-cleanup-verified.log）覆盖累计8个记录Worker、13份RPC manifest，所有测试包装函数及palsproxy_test_* schema为0；临时Worker Secret文件不存在。用户长期私密凭据保留。没有正式部署/切库、提交或推送。

仍未完成：成员/分组/来源授权与API Key、Agent及计量/保留、订阅/DNS/证书/后台的完整PG适配。Free CPU、持续请求与存储、真实Trojan生命周期没有因本批通过而签收，未扩大Agent容量建议。

## 后台成员与个人资料切片计划

继续补齐后台成员列表/详情/角色与停用恢复，以及个人资料和头像。公开成员目录的可见分享计数依赖尚未迁移的来源权限，保持未支持，不伪造0。后台分组筛选读取真实关系表，Key统计及停用撤销读取真实Key表，但不因此启用Key创建/认证。沿用共享业务服务/契约与D1默认，PG/RPC共用固定事务；验收所有者保护、管理员不能升权、角色变动/停用后旧凭据失效、头像版本/清理、字段隐私、并发revision与真实Workers API。

### 后台成员与个人资料切片结果

MemberService与最小MemberStore已接D1/原生PG/Supabase RPC：后台成员列表/详情/角色/停用恢复、本人名称/简介/头像，路由复用既有契约。CircleService保留委托以复用原内部调用；公开成员目录继续依赖尚未迁移的来源授权，不扩capabilities、不用0冒充可见分享计数。PG能力仍只允许session，不误报Key支持。没有新增前端布局或文案，不声称PG全站UI/公开成员目录完成。

0005_member_management.sql增加真实member_groups/member_group_members/api_keys/member_avatars及固定member_v1。分组关系用于筛选，Key表用于统计及停用撤销，尚未开放分组变更/Key创建/Key认证。函数复用session_actor_v1，原子核对实际会话、角色/状态、策略及密码版本；管理员不能升权或修改管理角色，pending所有者不得经此激活，最后有效所有者受保护，并发revision只允许一个更新。停用、全部会话/Key撤销及审计在同一事务；恢复不会复活旧凭据。SECURITY INVOKER、固定迁移search_path、SERIALIZABLE与8秒上限；撤销PUBLIC/anon/authenticated调用，仅授service_role所需权限。

头像复用已有fast-png规范化/128KiB上限和版本hash；错误图片不改变资料，旧hash及清除后的图片404。为了容纳合法base64头像与51条简介列表，仅managed_members/member_profile/member_avatar三个固定RPC动作使用256KiB传输界限，其余仍64KiB；没有新增依赖或把图片清洗移至数据库。后台列表查询按D1同口径的字面量ASCII大小写处理，不引入通配搜索差异。

证据：

- D1共用成员与既有头像专项5/5通过（/tmp/palsproxy-members-d1.log）；增加真实分组/Key统计与RPC边界后最后定向8/8通过（/tmp/palsproxy-members-focused.log）。非法图片原子拒绝、其他有效成员读取头像/错误hash、清除、非管理者拒绝、最后所有者/管理员限制、并发revision、停用及恢复后旧会话/Key不复活均覆盖。
- 原生PG与真实Supabase HTTPS/RPC扩展共用契约2/2通过，55490/28819ms（/tmp/palsproxy-members-pg-final.log）。Key仅造数用于计数/撤销，不用于认证，不把它报告为Key鉴权已适配。角色变化后缓存Principal在数据库处失权，D1与PG允许既有revision_conflict/forbidden错误差异而不放宽拒绝行为。本地原生路径使用可选严格TLS代理，仅为本机测试。
- 真实无Hyperdrive Worker产品API1/1通过，39150ms（/tmp/palsproxy-members-cloud.log）：资料/头像上传与session hash、PNG读取、后台过滤/详情、最后所有者停用409及清除后404；既有初始化、安全设置、邀请/恢复/撤销、登录退出同时通过。没有真实GitHub提供商跳转或Trojan链路声明。
- 唯一完整JS回归922项：919通过、0失败、3可选跳过，593534ms（/tmp/palsproxy-members-full.log）。最终类型检查、格式、SPA构建与HTTP-only Worker dry-run通过，日志前缀/tmp/palsproxy-members-*。最后仅删除两个未使用import并重新类型检查，没有重启全量。未改Agent，不重复Go全包，无新依赖。

清理独立核对时数据库测试对象已为0，但Cloudflare旧OAuth过期401；正常刷新登录后只读复核通过，不把401当作已清理。最终/tmp/palsproxy-members-cleanup-verified.log覆盖累计9个记录Worker均404、16份RPC manifest，测试包装函数与palsproxy_test_* schema均0，临时Worker Secret文件不存在。长期私密配置保留。没有正式部署/切库、提交或推送。

剩余：公开成员目录/来源可见性授权、分组变更/API Key、Agent及计量/保留、来源/订阅/DNS/ACME/后台的完整PG适配。当前账户Paid，本批未验证Free CPU/整日额度/数据库存储/长期吞吐，未扩大Agent容量建议。继续采用固定领域动作与共享业务授权，不建立通用SQL RPC或以额外中央进程补缺口。

## 站点设置与API Key切片计划

目标闭合站点资料和个人Key创建/列表/幂等恢复/撤销，以及已迁移业务的受限Key调用。D1默认，PG/RPC共用固定原子SQL，运行时无新外部依赖；尚未迁移的来源/Agent等接口仍503。当前差距是PG仅session，管理和邀请事务只核对会话；本批新增实际Key凭据/角色/范围检查及回执，不能只接入口认证。验收覆盖跨成员隔离、scope与资源名单、数据库中途撤权、角色降级、有效期/新鲜度/20个Key上限、加密原Token回执/并发重放、撤销后不能恢复/调用、站点revision及真实无Hyperdrive Worker；Free容量另验，不据Paid成功扩大名额。

## 活动与管理审计切片计划

在Key批次回归期间继续核对下一项可执行工作：把现有个人活动与管理审计接入PG/RPC，仍按实际已迁移业务解析目标，未迁移来源/订阅等不宣称可操作。当前审计已真实写入，但PG读取接口未接；本批复用原服务、筛选/分页和安全契约，固定SQL重新核对Key范围/角色，不导出凭据。补齐错误/任务/版本关联字段与稳定时间排序索引，验证同秒事件、55条游标、个人隔离、无scope的Key拒绝、权限变化后目标消失及真实Worker请求关联。D1逻辑保留原实现，Free预算未签收。

### 站点设置与API Key切片结果

CredentialService/SiteService已从CircleService提取为共享业务，路由直接选择最小repository；D1保持原SQLite事务，原生PG/RPC共用0006_governance_credentials.sql中的governance_v1及business_actor_v1。Key创建、列表和撤销仍只接受会话，创建及原Token恢复核对实际数据库会话10分钟新鲜度；输入有效期遵守当前key_days，成员不能授管理scope，单成员最多20个有效Key。同服务对象的并发命令各自持有独立receipt仓储，原Token只在加密回执保存，重放/撤销/到期沿用原语义。D1回执读取的真实新鲜度在批事务内核对，回执清理按本人Key每批64条，有界且不扫描回收其他资源。

固定business_actor_v1在业务事务内读取真实Key状态、当前成员角色、scope与资源名单，不相信缓存Principal的授权；成员管理、资料/头像、邀请、请求日额度及访问策略改用该共同守卫，会话列表/撤销、Key管理、邀请原链接恢复保持session限制。Key首次认证/使用时间通过固定动作处理。后台成员列表按实际Key成员名单过滤，站点及访问策略管理要求site:manage及管理角色。未迁移业务继续503，不接受跨D1回退。capabilities/OpenAPI同步已真实验证的Key认证，不再统一掩盖为session。

合法Key策略可含多类100项资源名单，因此仅key_create动作界限128KiB、keys_list界限2MiB，头像相关256KiB边界保持，其他固定动作仍64KiB；普通调用不会因Key支持全局放宽。未新增依赖、前端文案/布局或Agent代码，不声称PG全站UI完成。

验证：

- D1新共享生命周期加原圈子回归15/15通过，41917ms（/tmp/palsproxy-credentials-d1-fixed.log）；最后数据库新鲜度/本人有界回执调整后，成员/Key共同定向与传输/能力11/11通过，6869ms（/tmp/palsproxy-credentials-focused-final.log）。
- 原生PG与Supabase RPC同口径2/2通过，140350/43664ms（/tmp/palsproxy-credentials-pg-fixed.log）。覆盖同ID并发原Token一致/冲突、密文而非明文回执、跨成员隔离、scope/资源名单缓存撤权、降级、撤销与到期、真实会话变旧、站点revision/字段保留，以及20Key上限；Key数量夹具只批量填充剩余槽位，溢出仍走正式创建事务。
- 真实无Hyperdrive Worker1/1通过，57410ms（/tmp/palsproxy-credentials-cloud.log），正式API验证站点设置、Key创建/原请求恢复、site:manage、访问策略读写、无scope拒绝、session-only Key管理、last_used_at脱敏列表、撤销后401及原回执409。既有身份/安全/邀请/成员/头像同时通过，没有数据库密码进入Worker。
- 本批唯一完整JS回归924项：921通过、0失败、3可选跳过，578826ms（/tmp/palsproxy-credentials-full.log）。类型、SPA构建、HTTP-only Worker dry-run通过。无新依赖/Agent，不重复Go。

失败保留：初轮本地模拟器因回环监听EPERM无法运行；停止已确认的本轮进程后，在允许本地监听的环境复验通过。PG初轮240秒未完成，下一RPC被中断，两者记cancelled不算通过；改用批量造数填剩余Key槽位后原生全流程140秒，RPC44秒，并加入可选脱敏阶段日志。测试代理的握手失败清理补2秒上限，保证释放管道/nc；不改变产品TLS/连接/SQL预算。中断RPC按精确manifest+评论+迁移SHA恢复清理成功（/tmp/palsproxy-credentials-recovered-cleanup.log）。初轮夹具类型检查错误也已修复，不改写失败记录。

正式站点未部署/切库，未提交推送。Free CPU、整日请求/SQL/存储/传输及真实Trojan仍未签收，未提高容量建议。清理现场复核另见本批最终记录。

## 公告切片计划

在同一治理批次继续适配公告的草稿创建/原请求重放、编辑、发布/撤回及成员可见列表，复用已存在的分组事实与正式权限。D1和PG/RPC共同验证公开响应隐私、动态组成员/归档、发布后禁止原地编辑、撤回即时失效、旧创建回执不可恢复、并发revision和Key中途撤权；不以尚未迁移的分组变更UI冒充已完成，分组事实仅在隔离夹具准备。仍无新外置服务/依赖，默认D1与Free目标不变，批次末集中回归及真实Worker验收。

### 活动、审计与公告实现证据（集中回归中）

活动/管理审计通过最小repository复用原ActivityService/AdminAuditService，PG/RPC共用0007的audit_v1。固定事务核对当前角色和Key scope；个人只读本人事件，他人事件游标不能用来越权；管理响应target固定null。当前已迁移成员/Key/邀请/站点/分组目标按实际当前权限解析，未迁移来源/Agent不虚构内容。新增错误/任务/版本关联及created_at_order生成排序键，统一既有SQL秒精度与服务毫秒UTC值，避免同秒事件排序和[from,to)边界错误。Key分组名单变化也在成员管理筛选事务内重新核对，D1同口径补强。

审计D1共同契约及原有管理专项2/2通过，8634ms（/tmp/palsproxy-audit-d1.log）；原生PG/RPC2/2通过，63999/31545ms（/tmp/palsproxy-audit-pg.log）。包括55条分页、同秒秒/毫秒、分类/时间/行为者、字段隐私、请求/任务/版本、scope/分组名单撤销、当前目标与会话撤销。首轮夹具Record类型的undefined推断错误已修复，未改产品校验。

公告由noticeStore复用原服务，PG/RPC共用0008的notice_v1、真实notices表及现有组事实。创建命令每次独立receipt，避免同服务对象并发覆盖；公告列表仅对活动成员、真实组成员和活动组开放。原发布/撤回/revision/回执失效语义保留，发布时重新核对所有组，公开响应仅id/title/body/published_at。分页先选51个可见ID再读正文，RPC列表单动作1MiB，其余普通动作64KiB。D1及PG的公告回执触发清理均仅本人notice，每批64条；不因本批启用PG分组变更UI。

公告初轮共同夹具把同步权限异常直接传给assert.rejects导致失败，原生PG及D1均保留该失败；改为异步闭包，不放宽管理权限。D1共同契约通过（/tmp/palsproxy-notices-d1-fixed-final.log，3757ms），原生PG/RPC最终2/2通过，78883/43072ms（/tmp/palsproxy-notices-pg-fixed.log）。覆盖并发相同/独立创建、revision竞争、内容不能在发布中编辑、撤回/再编辑、旧回执不可恢复、动态组成员/归档、不可见游标、55条分页与Key scope撤回。随后本人有界清理及传输边界集中定向13/13通过，20167ms（/tmp/palsproxy-governance-focused.log）。没有新增依赖或Agent/前端布局文案变化。

云端首轮全部审计业务断言通过，但Worker删除失败，因此整轮0通过/1失败（/tmp/palsproxy-audit-cloud.log），不能报告绿灯；原错误未保留具体HTTP状态，不将OAuth过期断言为确定根因。按精确manifest删除单个Worker并settings404确认（/tmp/palsproxy-audit-recovered-cleanup.log）。发现夹具在Wrangler可能刷新登录之前缓存了SDK Token，现清理前重读当前凭据并保存安全错误状态，避免旧缓存及吞错诊断。数据库fixture清理与临时Secret删除独立保留。

最终真实无Hyperdrive Worker集中1/1通过，74865ms（/tmp/palsproxy-governance-cloud-final.log），含正式公告创建/重放/发布/字段安全/发布中拒改/撤回、管理审计与个人活动、原Key创建单事件及请求关联、site:manage审计和无activity scope拒绝，以及全部既有身份/安全/邀请/成员/资料/Key流程；Worker/数据库测试对象由fixture清理，最终现场独立核对另记。当前Paid，不是Free CPU/整日额度或完整PG全站/真实Trojan签收。无正式部署、切库、提交或推送。

### 治理批次最终回归与多所有者补强

最终完整JS927项：924通过、0失败、3可选跳过，584699ms（/tmp/palsproxy-governance-full.log）；类型/SPA构建/HTTP-only Worker打包通过（/tmp/palsproxy-notices-check-final.log及/tmp/palsproxy-governance-{build,bundle}-final.log）。集中现场清理核对累计12个记录Worker全部404、24份RPC manifest、测试public函数与palsproxy_test_* schema均0，临时Worker Secret文件不存在（/tmp/palsproxy-governance-cleanup-verified.log）。没有并行启动两套全量，没有新依赖或Agent运行代码变化。

之后审计发现PG baseline的single_owner唯一索引不符合D1允许多个owner、只保护最后有效owner的业务。0009_multiple_owners.sql移除该错误约束；初始化仍由instance_state(id=1)事务唯一性串行，不增加旧模型兼容。扩展共用成员契约验证第二所有者晋升、两位owner同时自行降级仅一成功、最后有效owner保留、恢复所有者及缓存身份重新授权。D1专项1/1通过（/tmp/palsproxy-owners-d1.log，4918ms）；原生PG/RPC2/2通过（/tmp/palsproxy-owners-pg.log，82711/34315ms）。这是新发现SQL差异的定向补强，不将原927项改写为覆盖新增用例，也不重复全部D1回归。专项资源清理最终另核对。

用户随后明确批准一次限定Cloudflare Containers实验；该授权与PG治理适配分开，不改变默认D1/Free目标，不接受长期容器依赖。见[ADR0017草案](../decisions/0017-cloudflare-native-source-fetching.md)。

多所有者专项清理独立核对完成：累计12个Worker、25份RPC manifest，测试函数/schema及临时Secret文件均0（/tmp/palsproxy-governance-owners-cleanup-verified.log）。

## 工具链收尾

官方npm及GitHub核对最新稳定Wrangler4.161.0，替换4.155.0；锁文件精确更新。该稳定CLI自身依赖Miniflare5.20261110.2-beta，这是构建/部署工具传递依赖的显式例外，原CLI已含上一beta，产品直接模拟器仍为稳定4系列；不把beta称为稳定产品运行时。发布年龄例外仅保留准确Wrangler与该传递版本，不放宽整个包范围。422项依赖安装审查通过。工具链升级集中JS927项，924通过/0失败/3可选跳过，572673ms，类型/构建通过（/tmp/palsproxy-toolchain-{full,check,build}.log）。

随后来源实验修复只改Go网络超时分类，Go工具链固定当前稳定1.27.4、最低go版本仍1.27.0，产品x/net保持原版本；专项及全包通过，见[实验记录](2026-11-13-cloudflare-source-container-experiment.md)。没有为Go-only修复重复完整JS回归。Wrangler/Miniflare/workerd四个新版本原文按官方精确发布提交、registry integrity及文件SHA补齐；新native包仅补顶层许可证，不声称完整嵌入依赖闭包已审计。原有两个sharp告知缺口继续保留，详见[依赖告知](../dependency-notices.md)。

## B2第一切片：分组目录与创建

按收敛计划，产品仅D1/Supabase HTTPS RPC，原生PG仅迁移和契约验证。0010_group_catalog.sql新增固定原子分组目录/创建/幂等回执动作，复用CircleService和正式认证；不复制来源或订阅服务，也不启用尚未适配的分组成员变更/删除/来源分享入口。

分组创建与回执、审计、Key新增资源授权在同一事务完成；目录只投影公开成员名/头像，不返回邮箱、凭据或私有字段。读取和写入重新校验实际会话/Key范围。对应D1目录查询合并为一个授权事务，并补齐创建时Key当前scope/allow_create检查。CircleService按使用点初始化D1 repository，PG分组路径不再误建D1连接。

D1共同契约通过；原生PG/RPC初轮2项通过，补充Key创建、scope撤销及缓存身份拒绝后2项再次通过（/tmp/palsproxy-group-pg-auth.log，约70秒）。已有分组编辑/删除/成员/分享预览和能力声明专项11项通过，双语创建浏览器1项通过，类型检查通过。临时schema/RPC由夹具清理完成；云端验证状态将在本段补充，不将RPC测试冒称真实Worker通过。全量回归留到本业务批次收尾。

云端准备首轮401/10000，未开始上传；官方Wrangler自动刷新登录后恢复。第二阶段遇到本地代理TLS连接中断，临时Worker已删除并核对不存在；隔离测试工具只记录脱敏失败状态，401时交官方CLI刷新一次，不实现自有OAuth刷新逻辑。没有启用任何正式部署或新增长期资源。

2026-11-14云端分组专项完成：真实无Hyperdrive Worker的初始化→登录→创建分组→同请求重放→目录读取→不同内容冲突→退出后拒绝访问通过（/tmp/palsproxy-group-cloud-final.log，约48秒）。使用一份隔离schema/RPC与临时Worker，Worker删除及404核对完成，数据库夹具清理完成。仅GET/POST groups加入PG能力声明，成员变更/删除与来源/订阅仍未开放。类型检查和现有分组浏览器均通过；Cloudflare登录问题已自动恢复，无需用户介入。

2026-11-14分组生命周期继续完成：0011保留当前来源/快照/分享事实及PG可见性条件，0012覆盖分组预览、编辑、成员替换和删除；服务继续共用原预览计算，数据库提交重新比较内部快照，不在PG伪造SQLite事务语句。旧预览后的来源改名能阻止删除；有效删除原子清理分组授权并将最后一个组来源改为私有。D1与PG/RPC共同测试通过（PG/RPC约113秒），云端真实编辑→删除→撤销会话通过（约62秒）。完整JS回归运行中，未声明来源/订阅API已可用。

2026-11-14本批集中JS912项：908通过、1失败、3跳过，555639ms。唯一失败是旧“周期刷新应因索引缺失而阻止抓取”的回填测试；当前模型不再扫描历史，已替换为验证刷新只写本来源当前索引、其他来源缺索引不被隐式迁移，定向通过（/tmp/palsproxy-current-refresh-fix.log）。未重新跑全量或将初次结果改写为全绿。构建和类型通过。

## 普通成员目录与来源可见性

0013_public_member_directory.sql接入普通成员目录/详情，复用memberStore与CircleService，继续与管理员成员响应分离。查询只返回公开字段，来源分享计数按当前所有者状态、快照、排除名单、批准的组成员及Key名单计算；缺sources:read时为null而不是零。D1公开查询也放入认证事务，分组标签/来源计数读取当前Key scope与资源名单，避免使用缓存Principal的旧授权投影。

D1目录、详情、来源分享/节点专项18项通过；原生PG/RPC基础与实时Key资源撤销均通过，后者2项约88秒。真实隔离Worker目录/详情与分组选择、编辑、删除流程通过，约43秒；双语成员目录和分组编辑页面2项通过。类型检查通过。来源读写/刷新/订阅尚未开放，PG新来源表仅作为已实现目录/分组联动的事实存储，不能把建表与目录计数当作来源生命周期完成。


## 来源/订阅依赖继续适配（2026-11-14）

复用现有usage_policy/usage_daily，0014新增固定usage_admit_v1，覆盖抓取、脚本、构建和下载请求的UTC日准入。调用者先完成业务授权；此函数仅部署服务凭据可调用，不是公开API。不接受客户端日期/限额/SQL列名，限额由数据库当前策略决定，失败尝试不退款；未改供应商D1写入账本或增加计费系统。来源抓取、脚本编译及下载服务改用同一后端工厂，PG不再隐式创建D1计数仓库。业务HTTP请求原有认证准入保持不变，来源/订阅API能力声明仍关闭。

0015补齐脚本执行状态的PG存储，编译器继续使用既有QuickJS隔离执行。只保存随机ID、时间、运行状态和固定失败码，不存脚本正文、节点凭据或异常内容；已完成记录不会被重放的finish覆盖。两后端沿用7日窗口，触发清理复用严格配置retention_batch_rows（默认32、最大256），避免脚本调用携带无界删除。

共用D1/原生PG/RPC契约覆盖并发到限、降低/提高当前限额、UTC跨日、指标独立，以及实际QuickJS处理Trojan输入、脚本失败、超额后不执行、终态不回退和记录不含秘密。D1本次5项（含既有后台DO和操作边界）通过；原生PG/RPC2项通过，约77.5秒。此前独立预算及来源/脚本消费者D1专项9项通过，PG/RPC2项通过。类型检查与构建通过。证据：/tmp/palsproxy-compiler-{d1,pg,check}.log、/tmp/palsproxy-usage-{d1,pg}.log。

同时修正分组删除后的回执清理：保留策略不再依赖已经删除的分组行，仍经过当前管理授权并限定group类型/到期时间/每批64条。删除后先擦除到期响应，再清理超过7日回执，D1和PG/RPC共同生命周期测试通过（/tmp/palsproxy-group-retention-{d1,pg}.log）。当前目标迁移0012直接修正；未在已有正式数据库改写迁移或执行数据转换。

本轮无依赖升级、Agent代码改动、新服务、新增付费能力或正式部署。完整来源/订阅闭环及Free预算仍待；集中全量结果与最终清理在下文补充。


本批收尾集中JS914项：911通过、0失败、3项可选环境跳过，567792ms（/tmp/palsproxy-b2-final-regression.log）；包含普通目录实时授权、分组生命周期、最终配置批次的D1准入/真实QuickJS与既有来源/订阅流程。PG/RPC最终配置专项2项通过，123428ms（/tmp/palsproxy-compiler-config-pg.log）。类型、SPA构建与Worker dry-run打包均通过（/tmp/palsproxy-b2-final-{types,build,bundle}.log）。没有并行第二套完整回归；本次Go无新增变更，不重复此前已通过的Agent检查。

最终独立只读核验本批累计16份RPC manifest：对应临时schema/public函数均0（/tmp/palsproxy-b2-cleanup-latest.log）。此前真实临时Worker删除与404验证仍有效，本段未创建新Worker。正式环境未部署或切库，Free容量未声明实测。下一主线仍是来源创建/刷新/分享与订阅的完整PG业务闭环，不扩大基础设施范围。


来源迁移进行中：将周期同步服务直接执行D1事务的租约检查收回SourceSyncRepository.validateJob，保留原事务与授权条件，避免PG适配时复制同步编排。类型检查、来源同步13项及周期委托6项通过（/tmp/palsproxy-source-boundary-{check,test}.log、/tmp/palsproxy-source-delegations-check.log）。这是存储边界调整，尚未完成来源PG持久化，也未新增API能力声明；业务批次未完成，不追加一次全量回归。

来源读取继续解耦：SourceReader只依赖list/snapshot两个已有操作，允许注入原生存储实现；订阅保存的来源授权SQL改由订阅写仓库提供语句，保留同一提交事务，不再依赖读取服务暴露整个D1仓库。类型检查、分享7项及subscriptions.test.ts专项通过。PG来源实现仍待，不能据此开放capabilities。本轮无云资源或全量回归，下一步接来源PG原生读写。日志：/tmp/palsproxy-source-read-boundary.log、/tmp/palsproxy-source-read-sharing.log、/tmp/palsproxy-source-subscription-boundary.log。

来源PG适配继续：0016建立当前版本的来源限额组、身份映射、IP窗口和索引事实；source_identity_plan_v1提供所有者隔离的原生计划查询，默认禁止公开/普通Supabase角色调用。真实隔离PG测试验证相同身份摘要在两位所有者间不会串组、空计划和函数权限；迁移及类型检查通过，测试schema自动清理。证据/tmp/palsproxy-source-identities-pg.log和/tmp/palsproxy-source-identities-types.log。这是来源写事务所需基础，尚未接入SourceService.create/replace；无API能力扩展，不代表来源流程完成。下一步实现原子创建/替换与身份合并，并接入共用服务。

0017继续实现来源身份组原子合并，供后续已授权的创建/替换事务内部调用，不加入公开RPC分发。提交重新检查映射、组revision、来源归属及快照归属；合并保留严格限额、较长窗口和最新IP签发时间，再写当前v2索引/分发revision。真实隔离PG测试验证旧计划拒绝并回滚之前写入、成功合并不影响其他所有者、IP记录去重与限额保留。首轮仅错误断言失败（适配器按约定隐藏SQL错误）；改按脱敏sqlstate断言后通过，类型检查通过。日志/tmp/palsproxy-source-identity-commit-final.log、/tmp/palsproxy-source-identity-commit-types.log。临时schema由夹具清理；尚未接业务写入包装、实时Key授权和SourceService，不能视为来源流程完成。

0018新增原生手动来源创建/节点替换事务：当前会话/Key授权、创建与关联来源权限、分享组revision、来源数量、当前来源快照字节额度、身份合并、Key新资源授权、创建回执及审计在一个事务内完成。冲突异常在函数子事务回滚后返回稳定码。真实PG测试通过创建→旧revision拒绝且无多余快照→替换→会话撤销拒绝，并验证Key无创建权限及缓存Key权限撤回后拒绝写入。Key测试初次夹具缺必填groups/members策略，修正后通过；类型检查通过。证据/tmp/palsproxy-source-write-pg.log、/tmp/palsproxy-source-write-key-verified.log、/tmp/palsproxy-source-write-key-types.log。隔离schema由夹具清理。尚未接入RPC分发和SourceService，URL同步及其余内容存储字节汇总待后续领域适配，不开放来源API或宣称完整来源交付。下一步为PG来源读取及共用服务适配，沿现有事务继续扩展URL同步。

来源读取服务接入：0019与PgSourceReader使共用SourceReader走PG/RPC，覆盖当前手动来源列表/筛选/详情与授权快照读取。SQL读取当前成员/Key/分享权限；公开投影仅安全节点字段，密文只通过内部快照操作读取。两条传输的真实隔离测试通过SQL创建→共用服务读取/分页→节点替换→撤权，默认D1分享7项通过，类型通过。初次构造器使用不符合erasableSyntaxOnly的参数属性，已改为仓库一致的显式字段后验证通过。证据/tmp/palsproxy-source-read-service.log、/tmp/palsproxy-source-reader-d1.log、/tmp/palsproxy-source-reader-pg-types.log。测试schema/RPC自动清理，无正式部署。

仍待：SourceService创建/替换的PG仓库接入；URL/managed投影与刷新委托；来源元数据/治理投影；大来源列表与快照的RPC传输边界验证。现阶段SQL列表仅覆盖manual，后台委托明确拒绝，公开来源能力保持关闭。下一轮直接接写仓库与共用创建服务，不把本段读服务验证称为完整业务闭环。


## 手动来源共用服务接入（2026-11-14）

SourceContentService改用实际SourceStore操作集合，D1继续使用现有SourceRepository，PG使用PgSources与固定RPC；SourceService的节点加密、稳定节点ID、幂等输入摘要与响应回执逻辑共用。0020补当前身份、所有者显示名、身份计划、回执读取/有界清理和节点版本检查；0021补手动来源记录、名称、分享和状态更新，提交读取当前Key scope、组revision与有效成员。写事务与审核记录同提交，不增加SQL翻译层或提供商框架。

同一业务契约在D1、原生PG、Supabase HTTPS RPC上通过：创建→同请求重放→不同内容冲突→读取→改名保留节点ID→换密码更换节点ID→旧revision拒绝且无多余快照→记录更新→朋友圈分享→排除成员→分组分享→组成员撤回即时失去访问→过期组更新回滚。补充两个独立服务实例并发同请求创建，恢复同一结果且只保留一个来源；PG/RPC最终2项约121秒，D1约4.9秒。密文解密证明真实密码写入加密快照，公开来源响应不含密码。

合法来源快照超过默认RPC 64KiB，来源创建/替换/快照固定动作上限调整为1MiB，列表为8MiB，其余动作保持原限额。初次规模夹具使用300节点被当前100节点规则拒绝；改为100个合成Trojan节点、每个512字符密码，D1/PG/RPC均验证密文大于64KiB且成功读回100节点。未提高产品节点上限；未以该测试宣称8MiB列表或Free CPU容量验收。

最终证据：/tmp/palsproxy-source-service-concurrent-{d1,pg}.log，前序较大快照专项/tmp/palsproxy-source-service-sized-final-{d1,pg}.log；类型检查和Worker dry-run打包通过（/tmp/palsproxy-source-service-final-{types,bundle}.log）。未运行另一套完整回归，URL/订阅业务批次仍在推进；无Agent变化或正式部署。

当前边界：已接入共用内部服务与固定RPC，不等于公开来源API或完整来源生命周期发布。URL抓取/任务/委托、逐节点增删/元数据、治理/生命周期、managed来源及订阅仍待；PgSources对未适配操作明确拒绝，不回退D1。下一步继续URL刷新事务与共用服务，公共capabilities保持关闭，完成完整流程后集中验收。


手动来源权限差异修复（2026-11-14）：仅有sources:write的Key需要在更新前读取自己的快照。PgSources内部读取允许以当前写权限访问本人且当前Key资源名单包含的来源；独立PgSourceReader仍要求sources:read。SQL重新核验当前凭据，不信任缓存Principal中的scopes/policy；没有读权限时不能借此读取他人分享。未开放新的公开API。

共同契约新增仅写Key替换成功、未授权来源拒绝、Key撤销后原服务实例不能再次替换且revision不变。首轮测试复用另一来源的连接身份，触发现有跨来源合并授权而正确失败（D1/PG/RPC一致）；修正为独立合成连接，不放宽合并规则。D1最终通过（/tmp/palsproxy-source-write-scope-d1-final.log），原生PG与RPC最终2项通过，约145秒（/tmp/palsproxy-source-write-scope-pg-final.log）。独立PG/RPC读写授权专项均通过（前轮日志/tmp/palsproxy-source-write-scope-pg.log的后两项）；类型及Worker dry-run通过。前批清理审计22份manifest，剩余schema/function为0（/tmp/palsproxy-source-service-cleanup.log）；本轮结束再次只读核验25份manifest，剩余schema/function为0（/tmp/palsproxy-source-write-scope-cleanup.log）。没有正式部署或新的Free容量声明。

## URL来源任务与设置接入（2026-11-14）

目标是复用现有SourceService、SourceFetcher和executeSourceSync，补齐Supabase中的URL保存→首次任务→导入→设置更新→再次导入→分享/撤权；本段不把周期委托、完整来源生命周期或公开API算作完成。无新服务、依赖或PG传输。

0022新增URL密文设置、同步任务及抓取间隔事实；sourceSyncStore为原有任务操作选择D1/PG固定RPC，认证策略更新复用authStore。PG领取按来源串行检查抓取间隔，更新租约和尝试数；提交重新检查会话/Key授权、来源版本与当前任务租约，快照/身份/URL元数据/任务终态原子保存。旧租约不能提交或终结新任务；终态清空任务内的加密授权和替换参数。URL设置更新支持格式/请求头，取消既有任务，实际快照及URL/头密文一起纳入内容额度；URL名称/记录/分享更新复用现有编辑事务。

共同契约扩展Trojan URL导入、两个执行者只抓取一次、终态不重抓、间隔阻止立即领取、过期租约恢复、旧租约校验失败且不能标记新任务失败、修改导入设置取消旧任务、清空头后刷新不发送旧Authorization、节点ID稳定、URL分享/撤权、抓取中撤Key后不产生新快照。D1相关14项通过（/tmp/palsproxy-url-d1-leases.log），设置/分享扩展后的共用契约通过（/tmp/palsproxy-url-settings-d1.log）。首轮PG/RPC已运行到URL导入后，但末段测试Key幂等标识不足16字符，修正夹具后正在复验（/tmp/palsproxy-url-pg-final.log），不把首轮算整套通过。类型检查与Worker打包通过（/tmp/palsproxy-url-types-final.log、/tmp/palsproxy-url-bundle.log）。

待继续：周期刷新配置/委托/派发及失效、相关调度PG入口；来源治理/生命周期/元数据与逐节点编辑、managed来源、审计目标/任务字段投影、订阅闭环。PG暂明确拒绝非空刷新间隔与周期委托任务；公开来源API仍关闭，不能将默认排队任务成功称为自动周期刷新已完成。本轮不提交、部署或声称Free容量验证。

扩展PG/RPC复验发现真实SQL缺陷：任务失败回执中的表别名s与局部sources行变量s冲突，均返回42702；已改为独立src别名。失败证据/tmp/palsproxy-url-pg-final.log（两项失败，不能算通过）；修复后的同契约复验日志为/tmp/palsproxy-url-pg-verified.log；原生PG（约174秒）与Supabase HTTPS RPC（约71秒）完整扩展契约均通过，2通过/0失败。D1与两条PG传输共用服务的URL任务/设置/分享流程已验证；周期刷新与公开API仍未宣称完成。

本轮测试结束后只读核验28份manifest，剩余schema/function为0（/tmp/palsproxy-url-cleanup.log）；无完整回归重跑，集中回归仍留到来源/订阅业务批次闭合。

## 周期刷新委托与Workers入口（2026-11-14）

0023接入持久刷新配置、所有者epoch、委托版本、当前Key权限、到期派发和有界失败退避；`sourceRefreshStore`复用现有服务操作，在D1/PG选择原生仓库。周期Actor只访问其指定来源，身份合并仍检查关联来源与当前Key权限；数据库事务在读/最终提交重新检查当前授权。登出不撤销持久委托；成员停用或Key撤权会阻止旧委托，恢复状态不自动复活。修改间隔/关闭刷新使旧版本失效，调度重复调用不重复排队。来源任务成功/失败更新已有下一次时间和失败计数，没有新增外部服务或业务状态层。

D1、原生PG和Supabase HTTPS RPC共用周期契约通过（/tmp/palsproxy-refresh-d1-final.log、/tmp/palsproxy-refresh-pg-final.log，PG两项约163秒），覆盖正常周期、并发派发、登出后继续、失败退避、改间隔/关闭/重授权、成员停用恢复与抓取中撤Key。D1既有设置/派发/委托及后台脚本19项通过（/tmp/palsproxy-refresh-d1-regression.log）。随后补受限Key不能通过周期导入合并未授权来源的用例；D1来源与周期两个共同契约通过（/tmp/palsproxy-refresh-final-d1.log），最终PG/RPC共同来源及周期四项全部通过（/tmp/palsproxy-refresh-final-pg.log，约493秒），包括受限Key身份合并拒绝、周期重授权、真实workerd链路和既有手动/URL来源完整共同契约。

运行入口同时闭合：`entry-supabase.ts`为HTTP、scheduled及现有SQLite后台DO安装相同RPC/脚本绑定；`runtime-bindings.ts`复用QuickJS初始化。真实本地workerd scheduled→后台DO→真实隔离Supabase RPC完成URL首次导入和到期刷新，断言实际调用refresh_dispatch/refresh_actor/claim/replace，且没有D1绑定；仅合成Trojan上游被替换，RPC通过本机代理转发。该验证通过（/tmp/palsproxy-refresh-runtime.log，约66秒），不等于Cloudflare云端或Free预算通过。示例增加WASM规则和后台DO声明；因PG其他后台领域仍未完成，示例不默认启用全站Cron。

开发中发现并修正：新夹具setup幂等标识过短；来源refresh可选投影拼接错误导致迁移42601；运行测试回调缺类型；Supabase示例缺WASM规则导致dry-run失败。错误各自修复后，当前类型及D1/Supabase两个Worker dry-run通过（/tmp/palsproxy-refresh-final-types.log、/tmp/palsproxy-refresh-bundle.log、/tmp/palsproxy-refresh-supabase-bundle-final.log）。没有重跑全套JS或Go，未改变Agent、正式部署、提交或推送。

仍待：来源治理/生命周期/元数据及逐节点编辑、managed来源、来源审计目标投影、订阅相关业务和其余PG后台任务；公开来源API仍未开放。最终专项已通过；只读核验32份manifest，剩余schema/function为0（/tmp/palsproxy-refresh-final-cleanup.log）。继续同一B2业务批次，无正式部署。

来源更新记录接入（2026-11-14，待PG专项完成）：sourceHistoryStore复用原SourceHistoryService游标/响应契约，固定source_history RPC在当前读权限及所有者检查后合并操作事件与同步终态，按统一UTC毫秒时间和ID分页，去掉任务对应的重复审计事件。managed历史仍明确未适配，不伪造节点事件。共同契约补成功/失败/设置事件、去重、敏感内容不出现及他人不可读；类型与D1通过（/tmp/palsproxy-source-history-types.log、/tmp/palsproxy-source-history-d1.log）。真实PG/RPC专项仍运行（exec session 61674，/tmp/palsproxy-source-history-pg.log），尚不能声明通过；结束后复核结果和隔离资源清理。无公开能力扩展、提交或部署。

节点标注接入进行中（2026-11-14）：0024保存当前来源节点region/tags，sourceNodeMetadataStore复用原服务和幂等逻辑。PG编辑事务重新检查所有者、当前写权限、版本与当前快照节点存在性，标注/版本/回执/审计同提交；列表按真实节点ID投影标注，region允许null，与共享契约一致。managed分支仍明确未适配。共同契约补空地区值、读回、回执重放、旧版本与他人拒绝。类型与D1通过（/tmp/palsproxy-metadata-types.log、/tmp/palsproxy-metadata-d1.log）；PG标注专项尚未运行，需在当前来源历史PG/RPC任务结束后执行新版postgres-source-service.ts。当前历史专项session 61674仍运行，原生PG已通过，RPC结果及资源清理待核验。未开放API或宣称来源详情全部完成。

来源历史专项已结束：原生PG/Supabase RPC共同契约2通过、0失败，约253秒（/tmp/palsproxy-source-history-pg.log），当前读取授权、事件合并去重与成功/失败状态投影通过。节点标注专项随后启动，session 75429，日志/tmp/palsproxy-source-metadata-pg.log；仍在运行，不宣称通过。两批临时资源清理审计合并到此任务结束后执行，避免把正在使用的隔离对象误报为残留。

节点标注专项已结束：原生PG/Supabase RPC共同契约2通过、0失败，约270秒（/tmp/palsproxy-source-metadata-pg.log），覆盖标注读取、幂等重放、版本冲突及他人拒绝。新增独立历史分页契约，用55条同时间事件跨页验证排序、不重复不遗漏，以及只读Key撤销后旧游标不可继续；首次D1夹具漏填Trojan必填SNI，修正后D1通过（/tmp/palsproxy-history-pagination-d1.log）。PG/RPC补充专项运行于/tmp/palsproxy-history-pagination-pg.log，仍待结果；不重复整套来源契约。

历史分页补充专项最终通过：D1通过，原生PG/Supabase RPC两项通过、0失败（/tmp/palsproxy-history-pagination-pg.log，约62秒）。分页夹具修复仅补必填SNI，未改变业务代码；新增文件已格式化，类型检查通过（/tmp/palsproxy-history-pagination-types.log）。只读清理审计核验35份manifest，剩余schema/function为0（/tmp/palsproxy-metadata-history-cleanup.log）。历史/标注内部服务验证已完成，公开来源API和B2仍未完成，无新部署或全套回归。下一步分享预览/保存及关联来源分发策略需同时适配；另发现周期失效扫描D1/PG仍写死100条，后续应接现有批次配置并补有界处理验证，不能宣称严格配置全部完成。

## 周期失效处理遵循部署批次（2026-11-14）

目标是让部署者配置的后台单批上限覆盖周期委托失效标记，消除D1/PG硬编码100条的差距；不新增配置、状态层或服务。后台来源任务将现有background_batch_size传入invalidateExpired；D1和PG/RPC共用参数，限制1–256（产品配置仍最多16），SQL按来源ID选择本批，剩余失效委托后续继续处理。授权仍在任务执行和提交检查，尚未标记blocked不意味着旧委托可执行；有效委托不受影响。此项只约束本批标记数，不宣称全表扫描成本或Free预算已闭合。

新增D1/PG/RPC共同契约：三条真实创建的URL周期来源，模拟其中两条owner epoch失效；批次1连续处理1/1/0，第三条有效委托保留；拒绝零、负值、超上限和非整数。D1与既有委托专项7通过（/tmp/palsproxy-refresh-batch-d1.log）；原生PG及真实Supabase HTTPS RPC两项通过（/tmp/palsproxy-refresh-batch-pg.log，约71秒）。实际scheduled入口另用配置1验证两次调度分别只标记一条（/tmp/palsproxy-refresh-batch-entry.log），初始网络任务在隔离夹具中取消，未向外抓取。类型检查通过（/tmp/palsproxy-refresh-batch-types.log）；测试夹具初版数组缺类型已修正。未重复完整回归、未提交或部署。只读清理审计核验36份manifest，剩余schema/function为0（/tmp/palsproxy-refresh-batch-cleanup.log）。

## 来源分发策略PG适配（2026-11-14，验证进行中）

目标是复用DistributionService，补策略读取/修改/合并这条来源管理流程，为分享预览同时编辑IP限制提供现有存储依赖。D1保留现有仓库，distributionStore选择PG固定RPC；0025原生查询处理当前所有者/Key权限、全部绑定来源范围、策略版本、递归关联账户有效限制及去重IP计数。合并在同事务中保留两组IP并取最新时间、保留最严格启用限制及较长窗口，更新绑定/身份映射并移除旧组；审计同提交。没有新增提供商、服务或缓存层，下载准入尚未适配，公开来源入口继续关闭。

共用Trojan来源服务契约覆盖默认策略、版本冲突、只读Key不能修改、窄Key不能合并未授权来源、合并后窄Key失去访问、当前撤权、两并发修改只有一个提交、IP去重与最新时间保留。D1共享契约通过（/tmp/palsproxy-distribution-d1.log），类型通过（/tmp/palsproxy-distribution-types.log；初版构造器参数属性不符合erasableSyntaxOnly，已改显式字段）。真实PG/RPC专项运行于/tmp/palsproxy-distribution-pg.log，既有D1分发专项运行于/tmp/palsproxy-distribution-existing-d1.log；结果和清理待核对，不宣称该适配已验证或分享/下载已完成。

分发策略共同契约最终通过：原生PG与Supabase HTTPS RPC两项通过、0失败（/tmp/palsproxy-distribution-pg.log，约153秒）；既有D1分发专项17通过（/tmp/palsproxy-distribution-existing-d1.log），类型通过。本批验证的是策略管理与显式合并，不是PG下载准入或跨所有者递归账户图完整验收，后两项继续随分享/订阅流程推进。Worker打包dry-run通过（/tmp/palsproxy-distribution-bundle.log）。只读清理审计核验37份manifest，剩余schema/function为0（/tmp/palsproxy-distribution-cleanup.log）。无新部署、提交或全套回归。

## 来源分享预览与原子保存（2026-11-14，验证进行中）

目标是闭合来源详情的分享范围与可选IP策略一次提交，复用SourceSharingService的受众计算、预览签名和分组缩小规则；只适配存储和原子复核。sourceSharingStore接D1/PgSourceSharing，0026原生事务读取成员/相关分组/有效授权指纹并在保存时复核，策略和分享同事务更新。0025补只读关联账户图，供预览签名检查跨所有者关联策略版本；返回产品响应仍只含本人来源名称，不扩展公开来源能力。managed来源继续等待节点领域，不伪造节点写入。

共用Trojan契约覆盖跨所有者相同凭据的有效限制、来源名隐私、非所有者拒绝、关联策略变更后旧预览拒绝、直接仓库保存拒绝并保留原分享/策略、有效分享和分组授权、分组成员移除即时撤权、仅分享Key修改范围、无policy scope拒绝IP策略及Key撤权。D1共同契约和类型通过（/tmp/palsproxy-sharing-d1.log、/tmp/palsproxy-sharing-types.log）；PG/RPC专项运行于/tmp/palsproxy-sharing-pg.log，既有D1分享专项运行于/tmp/palsproxy-sharing-existing-d1.log。待核对终态与隔离清理，不把代码接入称为PG验收完成。下载准入、订阅流程仍待，无新部署。

分享PG首轮两项失败（/tmp/palsproxy-sharing-pg.log），均在首次分享快照响应校验：PG的distribution_paused为BOOLEAN，共用SharingSnapshot契约为0/1。0026返回投影已修正，不改变业务语义；D1既有分享7项通过（/tmp/palsproxy-sharing-existing-d1.log），Worker打包通过（/tmp/palsproxy-sharing-bundle.log）。修复后真实PG/RPC复验运行于/tmp/palsproxy-sharing-pg-fixed.log，仍待终态，不能把首轮记为成功。

分享修复后共同契约最终通过：原生PG与Supabase HTTPS RPC两项通过、0失败（/tmp/palsproxy-sharing-pg-fixed.log，约234秒）。跨所有者相同凭据账户图的有效限制与隐私、关联策略版本变化、受众变化、事务复核、分享Key与撤销均通过；managed来源仍等待节点领域，下载准入及订阅持久层仍待。只读清理审计核验39份manifest，剩余schema/function为0（/tmp/palsproxy-sharing-cleanup.log）。类型与Worker打包使用本轮已通过证据，无重复全套回归或新部署。

## 订阅保存的跨数据库校验事实（2026-11-14）

目标是继续来源→订阅→下载流程；核对发现SubscriptionService直接拼接D1来源/managed节点/资产授权SQL，历史恢复和克隆也把D1语句当作服务返回值，不能直接接PG而仍声称共用业务。此轮将既有事实整理为SubscriptionChecks（来源版本、managed节点状态、资产版本及克隆/恢复读取的订阅版本）；D1仓库在创建/更新/恢复最终事务内复用原授权查询生成语句。服务层保留同一渲染、加密历史、幂等与指纹，默认链接读取的最终授权也移至仓库assertLink。不是新增业务状态、兼容桥或通用SQL转换器。

D1定向25项中24通过/1夹具时点断言失败（/tmp/palsproxy-subscription-checks-d1.log）：恢复预览校验失败时由空集合变成undefined，原竞态注入以显式参数识别最终边界，故没有发生预期的中途修改。已统一失败路径也传显式空校验事实；复验恢复预览/不可用依赖诊断与managed节点订阅三项全部通过（/tmp/palsproxy-subscription-checks-final-d1.log）。已通过内容包括创建/更新/幂等、来源变化回滚订阅和回执、Key权限变化、克隆/历史恢复、默认及命名链接、节点分享撤权。类型通过（/tmp/palsproxy-subscription-checks-types.log）；未将首次定向重写为全通过。

这是PG订阅持久层接入所需的存储边界调整，PG订阅创建/生成/下载尚未实现，不能声明新业务完成或开放能力。下一步实现原生订阅/历史/链接事实和最终权限事务，再接既有业务服务。未部署、提交或重跑全套回归。

本轮订阅边界调整后的Worker打包dry-run通过（/tmp/palsproxy-subscription-checks-bundle.log）。没有云端资源创建或待清理对象。

## 订阅管理服务PG存储（2026-11-14，验证进行中）

本批沿来源→订阅推进。0027加入当前订阅、命名链接事实表及加密历史，subscriptionStore复用SubscriptionService创建/读取/列表/更新/克隆/暂停/删除/默认链接读取与轮换；固定RPC在同事务检查当前成员/Key、来源可见性/版本、克隆原订阅读取授权、资源额度，并保存历史、回执和审计。订阅服务继续使用现有Trojan渲染与加密；不翻译SQL、不新增数据库提供商。PG目前明确拒绝未接入的模板/script绑定和managed授权事实，配置输出/下载入口仍关闭；命名链接表存在不代表其管理API已经接入。

已接入的加密内容容量统一函数包含来源快照、远程URL/头与订阅历史，来源写入/导入设置也使用该函数，避免订阅历史落库后来源写入漏算现有内容。后续资产及生成结果接入时仍需扩展实际总量，未声称整个内容额度矩阵完成。

D1共同服务契约通过（/tmp/palsproxy-subscription-service-d1.log），覆盖共享Trojan来源、创建回执重放/冲突、隐私读取、加密历史读回、更新/旧版本拒绝、克隆独立链接、暂停/轮换/恢复/记录/删除、校验后撤分享时事务回滚及同请求恢复、受限Key创建/并发/撤销。类型与Worker打包通过（/tmp/palsproxy-subscription-pg-types.log、/tmp/palsproxy-subscription-pg-bundle.log）。真实PG/RPC专项运行于/tmp/palsproxy-subscription-service-pg.log，D1配置输出/历史专项运行于/tmp/palsproxy-subscription-pg-d1-regression.log，终态及清理待核对。无公开能力扩展或部署，不将管理服务接入算作下载闭环完成。

订阅PG首轮两项失败（/tmp/palsproxy-subscription-service-pg.log）：SubscriptionOutput在仅prepare时提前创建D1 DistributionAdmission，尚未进入订阅写入。已把下载准入改为按需创建并缓存实例，模板服务也只在有绑定时创建，保留实际下载时的准入。修复轮RPC完整契约通过，原生PG仍因cleanReceipts调用运行部署配置校验、其测试fixture未设POSTGRES_FEATURE_SET而失败（/tmp/palsproxy-subscription-service-pg-fixed.log，RPC约50秒）。回执清理已与现有PgSources一致只解析DATABASE_LIMITS_JSON的严格批次schema；仅复验失败的原生PG（/tmp/palsproxy-subscription-service-native-final.log），未重跑已通过RPC。

D1配置预览/输出和加密历史三项通过（/tmp/palsproxy-subscription-pg-d1-regression.log）；下载准入按需初始化后，真实加密来源、容量裁剪、固定节点删除、解密后撤权、标注变更后的最终准入四项通过（/tmp/palsproxy-subscription-lazy-d1.log）。类型检查通过，最终打包运行于/tmp/palsproxy-subscription-pg-bundle-final.log。PG复验与清理待核对。

原生PG单独复验最终通过（/tmp/palsproxy-subscription-service-native-final.log，约115秒，1通过/0失败）；结合前轮已通过RPC与D1共同契约，订阅管理服务已验证。最终类型和Worker打包通过（/tmp/palsproxy-subscription-pg-types.log、/tmp/palsproxy-subscription-pg-bundle-final.log）。只读清理审计核验41份manifest，剩余schema/function为0（/tmp/palsproxy-subscription-pg-cleanup.log）。仍未完成：资产绑定、生成/下载准入、历史/恢复/失败事件和命名链接等剩余PG接口、实际Worker产品API与UI验收；公开能力保持关闭。不把加密历史存储已落库算作历史API或备份恢复完成。

## 资产版本与订阅绑定（2026-11-14，验证进行中）

recipeStore接入现有RecipeService上传/追加/读取/列表及幂等；0028保存资产与版本，加密内容总量包含资产版本。订阅0027事务增加当前资产读取权限、所有者、具体版本及脚本类型检查，绑定采用实际版本外键，更新同步模板/script及参数字段。业务仍复用原加密/渲染/隔离编译，不在主Worker执行脚本。资产分享导入、删除/依赖预览和目录高级操作仍待，不把基础上传等同整个资产模块完成。

D1共同契约通过（/tmp/palsproxy-recipe-service-d1.log），覆盖上传重放、追加版本与旧版本保留、过期修订拒绝、固定版本订阅与真实依赖计数、上传不执行脚本、真实QuickJS处理Trojan、从模板切到script绑定、校验后撤销recipes:read阻止整个订阅创建、密文不含脚本。首轮夹具模板路径多一个父目录，已修正；类型通过（/tmp/palsproxy-recipe-pg-types.log）。PG/RPC同契约运行于/tmp/palsproxy-recipe-service-pg.log，既有D1上传/API专项运行于/tmp/palsproxy-recipe-existing-d1.log，打包运行于/tmp/palsproxy-recipe-pg-bundle.log。结果及清理待核对；公开来源/订阅能力仍关闭，无新部署。

资产绑定共同契约最终D1/PG/RPC全部通过（/tmp/palsproxy-recipe-service-pg.log，原生PG约77秒、RPC约46秒）；既有D1上传/API四项通过，类型与Worker打包dry-run通过。只读清理核验42份manifest，schema/function剩余0（/tmp/palsproxy-recipe-cleanup.log）。

同批继续补资产版本目录与引用查询：RecipeCatalogService共用既有分页/响应契约，PG固定动作按当前资产和订阅读取授权返回版本与绑定，读取Key撤权立即生效。D1共同契约及类型通过（/tmp/palsproxy-catalog-d1.log、/tmp/palsproxy-catalog-types.log）；真实PG/RPC补充验证进行中（/tmp/palsproxy-catalog-pg.log）。本次补充不包含资产分享/删除，也未开放公开能力。

目录补充契约最终通过：/tmp/palsproxy-catalog-pg.log原生PG约87秒、RPC约40秒，2通过/0失败；D1、类型及最终Worker打包dry-run也通过。只读清理审计运行于/tmp/palsproxy-catalog-cleanup.log。仍待资产分享/删除及订阅生成/下载，不宣布B2完成。

本轮只读清理最终通过：43份manifest对应schema/function剩余0（/tmp/palsproxy-catalog-cleanup.log）。没有新公开部署、提交或推送。下一项继续资产分享/生命周期，再闭合订阅生成/下载。

## 资产发布与私有复制（2026-11-14，验证进行中）

本批关闭资产上传后无法在Supabase发布/浏览/复制的差距，仍复用现有RecipeSharingService与加密/回执，不新增服务或公开能力。0029保存独立分享修订、固定发布版本与私有默认值；固定RPC提供所有者策略、当前有效成员共享目录/内容和CAS发布/撤回。复制最终检查从D1语句改为共用RecipeCopyCheck，D1仍构造原事务guard，PG在创建事务中检查当前读取Key范围、发布者有效、分享修订及发布版本；成功副本独立加密归属接收者、默认私有。

D1现有分享专项5项通过（/tmp/palsproxy-sharing-asset-d1.log），共同服务契约通过（/tmp/palsproxy-sharing-asset-contract-d1.log），验证跨成员访问、私有版本不可直接读、追加不改变固定发布版本、私有独立副本、撤回后成功回执重放不重复创建、读取后撤回导致复制事务回滚及恢复后新请求成功。类型通过（/tmp/palsproxy-sharing-asset-types-final.log）；PG/RPC专项进行中（/tmp/palsproxy-sharing-asset-pg.log），打包运行于/tmp/palsproxy-sharing-asset-bundle.log。版本/整体删除及最终公开API/下载闭环仍待。

首次资产分享PG/RPC专项均因共享读取SQL中PL/pgSQL变量s与表别名s同名触发42702失败（/tmp/palsproxy-sharing-asset-pg.log）。已把局部策略行变量改为v_share，保留原失败记录，修复轮重验共同契约。

共享复制授权参数改造后的D1普通上传/订阅绑定与内置资产复制三项回归通过（/tmp/palsproxy-sharing-asset-create-regression.log）；Worker打包dry-run通过（/tmp/palsproxy-sharing-asset-bundle.log）。

资产分享修复轮PG/RPC共同契约全部通过（/tmp/palsproxy-sharing-asset-pg-fixed.log，原生PG约65秒，RPC约40秒）。前轮失败保留，不将修复覆盖为首次通过。清理审计运行于/tmp/palsproxy-sharing-asset-cleanup.log；下一项为资产版本/整体删除事务，公开能力仍关闭。

资产分享清理只读复核完成：45份manifest，对应schema/function剩余0（/tmp/palsproxy-sharing-asset-cleanup.log）。未新部署、提交或推送。

## 资产版本与整体删除（2026-11-14，验证进行中）

本批补齐资产删除预览→指定版本/整体删除→重复请求与撤权的PG事务，复用RecipeLifecycleService与既有公开契约，不增加服务/兼容模型。0030新增最终依赖与发布检查、版本不可变触发器、事务内删除guard；保留last_version高水位，删除整个资产同步移除Key资源授权。删除回执使用单独读取动作：资产已删除仍可按原凭据重放，但Key撤权后不可重放；普通上传回执仍要求资产存在。

D1共同契约与现有生命周期8项专项通过（/tmp/palsproxy-lifecycle-d1-final.log）：订阅引用/发布版本阻止删除、最后版本保护、版本删除重放、删除最高版本后追加不复用版本号、整体删除/Key授权清理、删除后原上传回执不可用、Key撤权后删除回执拒绝、直接UPDATE/DELETE版本被数据库拒绝。PG/RPC同契约正在运行（/tmp/palsproxy-lifecycle-pg.log）。类型和打包最终检查运行于/tmp/palsproxy-lifecycle-types-final.log及/tmp/palsproxy-lifecycle-bundle.log。公开能力仍关闭，B2订阅生成/下载与其余来源/订阅操作仍待。

资产生命周期PG/RPC最终共同契约通过（/tmp/palsproxy-lifecycle-pg.log，原生PG约136秒、RPC约59秒，2通过/0失败）。最终类型及Worker打包dry-run通过；只读清理审计运行于/tmp/palsproxy-lifecycle-cleanup.log。继续待办为订阅历史/恢复、命名链接、生成/下载及剩余来源流程，不将资产服务接入视作B2完成。

生命周期专项清理审计完成：46份manifest对应schema/function剩余0（/tmp/palsproxy-lifecycle-cleanup.log）。未提交、推送或新公开部署。

## 订阅历史与恢复（2026-11-14，验证进行中）

本批补齐查看历史→比较→恢复→撤权拒绝与失败记录，复用SubscriptionHistory/Restore/FailureService；subscription-history-store分派D1与原生PG固定动作。历史读取检查当前订阅权限/修订，解密后复核；预览复用保存的来源/资产校验事实；恢复沿用现有签名确认及fingerprint验证，最终保存再次授权并原子写入历史和subscription_restore回执。0031允许该回执类型，旧成功恢复可重放但仍要求当前订阅读写授权，恢复不放宽来源/资产授权。

失败仍复用安全audit_events，只保存已知错误码，不保存历史内容或凭据，不把未知提交结果记成确定失败。D1共同服务契约通过（/tmp/palsproxy-history-d1.log），包含历史顺序/游标、详情、恢复与回执重放、来源撤权后预览阻塞/恢复拒绝且修订不变、失败事件、跨所有者与撤销Key读取拒绝。PG/RPC专项进行中（/tmp/palsproxy-history-pg.log），现有D1历史/恢复/失败专项运行于/tmp/palsproxy-history-d1-regression.log；类型通过（/tmp/palsproxy-history-types-final.log）。公开能力仍关闭，命名链接/生成/下载及其余来源业务仍待。

既有D1历史/恢复/失败7项专项全部通过（/tmp/palsproxy-history-d1-regression.log），最终类型与Worker打包dry-run通过。原生PG共同契约通过（/tmp/palsproxy-history-pg.log，约182秒），RPC仍在同一顺序测试运行中。

订阅历史/恢复PG/RPC共同契约最终2通过/0失败（/tmp/palsproxy-history-pg.log，RPC约66秒）；原生PG与D1既有证据保留。清理审计运行于/tmp/palsproxy-history-cleanup.log，未开放公共能力或新部署；命名链接与生成/下载仍待。

历史恢复批次清理最终通过：47份manifest，对应schema/function剩余0（/tmp/palsproxy-history-cleanup.log）。未提交、推送或新公开部署。

## 命名订阅链接（2026-11-14，验证进行中）

subscriptionLinksStore将既有SubscriptionLinksService接入D1/PG；0032固定RPC覆盖列表、授权读取、创建、重命名、暂停/恢复、轮换及解密后的最终权限复核。沿用产品现有停用方式，不新增独立链接删除API。创建事务复核当前subscriptions:links范围、父订阅修订和49条命名链接上限，同时保存加密Token、回执与审计；父订阅暂停作用于所有链接，单链接状态独立。公开API能力保持关闭，下载准入与生成仍待。

D1共同契约通过（/tmp/palsproxy-links-d1.log），覆盖默认/命名链接凭据独立、创建回执重放、列表无Token、标签/旧修订拒绝、独立暂停和轮换、父暂停、跨所有者拒绝、Key创建、解密后撤权拒绝返回Secret、撤权后创建回执拒绝、父订阅删除后旧创建不可重放。类型通过（/tmp/palsproxy-links-types-final.log）；PG/RPC同契约运行于/tmp/palsproxy-links-pg.log，既有D1专项运行于/tmp/palsproxy-links-existing-d1.log，打包运行于/tmp/palsproxy-links-bundle.log。终态和清理待核对。

命名链接既有D1专项8项通过（/tmp/palsproxy-links-existing-d1.log），包含50条总链接容量并发与撤权保护；最终类型和Worker打包dry-run通过。原生PG共同契约通过（/tmp/palsproxy-links-pg.log，约100秒），RPC仍在运行。D1容量并发专项不冒充PG同项实测，PG本批验证范围以共同fixture为准。

命名链接PG/RPC共同契约最终通过（/tmp/palsproxy-links-pg.log，2通过/0失败，RPC约48秒）；临时资源只读审计运行于/tmp/palsproxy-links-cleanup.log。仍未接入Supabase下载准入、最终配置交付与后台生成，不将链接CRUD通过声明为完整订阅交付。

命名链接清理审计完成：48份manifest，对应schema/function剩余0（/tmp/palsproxy-links-cleanup.log）。未提交、推送或新公开部署。

## 下载身份与固定依赖读取（2026-11-14，验证进行中）

本批先关闭下载Token解析及来源/模板读取只能走D1的差距，为后续分发准入和最终交付提供当前授权身份。0033定义独立subscription_actor_v1，仅认当前成员/订阅状态、修订、默认或命名链接Token及状态，不能作为业务写入Principal。subscriptionDeliveryStore复用下载解析与固定模板读取；PG来源读取只允许当前inputs中的来源且复核所有者分享，模板/脚本只读当前绑定的具体版本。下载限流复用现有authStore，不新建服务。后台生成身份仍明确待适配，不以下载身份替代。

D1共同契约与既有下载专项6项通过（/tmp/palsproxy-delivery-identity-d1-fixed.log），新增验证固定模板版本、实际Trojan准备、圈内可见但未被订阅选中的来源拒绝、父修订变化、命名链接暂停、分享撤回、默认链接轮换与父暂停。初始夹具遗漏Trojan sni已补齐（失败保留/tmp/palsproxy-delivery-identity-d1.log）；下载仓库收窄为只读接口后，原不可写测试改为显式调用写仓库验证相同拒绝。类型及Worker打包通过（/tmp/palsproxy-delivery-identity-types-final.log、/tmp/palsproxy-delivery-identity-bundle.log），PG/RPC专项进行中（/tmp/palsproxy-delivery-identity-pg.log）。分发IP准入、最终交付/用量事务、配置预览和后台生成仍待，公共能力未开放。

下载身份PG/RPC共同契约最终2通过/0失败（/tmp/palsproxy-delivery-identity-pg.log，原生PG约95秒、RPC约48秒）。临时资源审计运行于/tmp/palsproxy-delivery-identity-cleanup.log。仍未运行PG完整下载/分发准入，不扩大完成声明；下一项接现有DistributionAdmission的PG事务。

下载身份专项只读清理完成：49份manifest对应schema/function剩余0（/tmp/palsproxy-delivery-identity-cleanup.log）。未提交、推送或新公开部署。

## 分发IP准入（2026-11-14，验证进行中）

本批补齐DistributionAdmission的PG原子准入，仍复用规范化IP/密钥摘要及既有策略模型，不新增服务。0034在一个事务复核当前成员/Key/下载Token、来源可见性与修订、订阅inputs，读取完整关联账户、最长窗口/最严有效名额、按规范账户记账并返回策略修订供最终交付复核。关联数沿用每账户200、输入50上限；串行冲突沿用既有数据库重试，不在未知提交后重放。最终输出/用量事务仍待，不把准入成功算完整下载通过。

D1共同契约通过（/tmp/palsproxy-admission-d1-final.log）：跨所有者相同上游共用账本、一IP一条记录、最后名额并发只有一方成功、IPv4映射IPv6归一、未知IP与满额裁剪、分享撤回不新增账本、窗口到期重入及订阅暂停拒绝。首次夹具重复now声明（/tmp/palsproxy-admission-d1.log）；第二次未统一关联来源的最长默认窗口，错误预期302秒过期（/tmp/palsproxy-admission-d1-fixed.log），已显式将两组窗口设300而不改业务规则。类型通过（/tmp/palsproxy-admission-types-final.log）。PG/RPC专项运行于/tmp/palsproxy-admission-pg.log，原有D1分发专项于/tmp/palsproxy-admission-existing-d1.log，打包于/tmp/palsproxy-admission-bundle.log；终态及清理待核对。

PG/RPC分发准入共同契约通过（/tmp/palsproxy-admission-pg.log，原生PG约95秒、RPC约52秒）。原D1分发17项通过后发现其中含旧owner-salted IP哈希兼容分支，按首版不兼容要求移除服务中的旧哈希识别/迁移和专属升级测试，保留当前账户哈希、关联组历史与传递关联规则。当前模型共同契约+剩余D1专项运行于/tmp/palsproxy-admission-current-model-d1.log，类型通过（/tmp/palsproxy-admission-current-types.log），最终打包/tmp/palsproxy-admission-current-bundle.log；不改已有环境数据，不声称旧IP账本可兼容。PG实现未变，不重复已通过PG测试。

当前模型D1共同契约+既有分发专项17项全部通过（/tmp/palsproxy-admission-current-model-d1.log），最终类型/打包通过。只读清理核对50份manifest，schema/function剩余0（/tmp/palsproxy-admission-cleanup.log）。下一项为最终配置交付/用量事务，当前尚不宣称Supabase完整下载；未提交、推送或公开部署。

## 最终订阅配置交付（2026-11-14，验证进行中）

本批将SubscriptionOutput最终分发记录分派至sourceDeliveryStore，复用原渲染、模板编译、日额度和下载限流；共用参数校验从D1仓库提取，未增加提供商或服务。0035在当前凭据、来源修订/分享、账户关联/策略版本全部复核后，同事务写source_usage_summaries与默认/命名链接最后下载时间。验证发生在任何统计写入前，不能把只拿到IP名额算成配置已交付。当前PG仍明确拒绝managed节点和未适配的额外配置导出guard，不用忽略guard假装兼容。

D1共同契约通过（/tmp/palsproxy-delivery-d1.log）：真实共享Trojan来源+固定模板生成、来源凭据出现在实际配置、分发次数/链接时间记录；准入后撤分享、改策略和轮换链接全部拒绝且计数不增加；满额拒绝、旧Token失效、当前命名链接可成功交付并记录自身时间。PG/RPC共同契约运行于/tmp/palsproxy-delivery-pg.log；现有D1输出/下载/用量专项运行于/tmp/palsproxy-delivery-existing-d1.log，类型检查于/tmp/palsproxy-delivery-types-final.log。公开HTTP能力、配置预览/导出、后台生成、managed与剩余来源操作仍待，不以内部服务通过宣布B2完成。

最终配置交付共同契约PG/RPC均通过（/tmp/palsproxy-delivery-pg.log，原生PG约110秒、RPC约58秒）。现有D1输出/下载/用量10项通过（/tmp/palsproxy-delivery-existing-d1.log），类型/Worker打包通过；本批启动唯一集中pnpm test（/tmp/palsproxy-b2-delivery-full-tests.log，运行中），pnpm build已通过（/tmp/palsproxy-b2-delivery-build.log）。只读清理审计运行于/tmp/palsproxy-delivery-cleanup.log。未改Agent，本批不重复Go测试；完整发布候选仍未达成。

最终交付临时资源只读审计完成：51份manifest，对应schema/function剩余0（/tmp/palsproxy-delivery-cleanup.log）。集中回归仍为同一进程进行中（会话30138，日志/tmp/palsproxy-b2-delivery-full-tests.log），不得重复启动；当前未观察到失败不等于整轮通过。未提交、推送或新公开部署。

## 配置预览与完整导出（2026-11-14，验证进行中）

移除SubscriptionConfigurationService的PG占位拒绝。脱敏预览复用subscriptionHistoryStore最终事务核对订阅/来源/固定资产；完整导出将D1语句数组改为DeliveryAuthorization事实，D1/PG最终交付事务同时复核请求用户/Key的subscriptions:links及订阅修订，保留独立下载Token检查。不会因为Token有效而绕过已撤销的导出Key。managed仍待节点后端适配。

D1原配置预览专项和共同契约/完整导出专项均通过（/tmp/palsproxy-config-d1.log、/tmp/palsproxy-config-d1-final.log）。共同契约验证脱敏不含Trojan主机/密码且不计分发，links-only Key不能预览但可按权限导出，生成期间撤销Key拒绝最终输出并不计数，来源撤回后预览/导出均拒绝。夹具最初未收窄多目标响应的yaml类型，已加入目标字段断言；最终类型检查/tmp/palsproxy-config-types-final.log，PG/RPC运行于/tmp/palsproxy-config-pg.log，打包/tmp/palsproxy-config-bundle.log。先前集中回归仍为会话30138，不重复启动；新配置切片另有上述专项，不声称启动前已经覆盖新文件。

集中回归终态：同一pnpm test进程共926项，923通过/0失败/3可选跳过（/tmp/palsproxy-b2-delivery-full-tests.log，约587秒），未重复启动。构建通过，配置新切片由本轮专项补充覆盖。配置PG/RPC共同契约2通过/0失败（/tmp/palsproxy-config-pg.log，原生PG约90秒、RPC约46秒），最终类型/Worker打包通过；只读资源审计运行于/tmp/palsproxy-config-cleanup.log。后续继续后台生成和未闭合来源流程/公开API，B2尚未完成。

配置输出资源审计最终通过：52份manifest，对应schema/function剩余0（/tmp/palsproxy-config-cleanup.log）。未提交、推送或新公开部署。


## 2026-11-14 B2 后台生成与历史（实施中）

- 目标：复用 SubscriptionGenerationService，将后台生成的租约、日额度准入、快照与去重历史接入 PG/RPC；保留当前授权与失败回滚。不新增执行器或定时服务。
- 已实现：`subscription-generation-store.ts` 选择 D1/PG；0036 包含有界初始化、原子租约/日额度、租约身份、生成结果及历史查询。来源/固定模板读取只接受当前租约且限当前订阅输入；来源修订或授权变化不能提交旧成功。旧执行者仅能释放自己的租约。
- 生成内容计入 stored_content_bytes_v1；配额超限时事件、审计、快照整笔回滚。生成历史仍检查当前所有者、Key 范围与订阅修订，不返回凭据。
- 证据：原有 D1 定向 15 项通过；含新 Trojan 共同契约与历史查询的最终 D1 定向 16 项通过（`/tmp/palsproxy-generation-d1-final.log`）；类型检查与 Worker dry-run 打包通过。首轮原生 PG/RPC 生成契约 2/2 通过；配额补强后 RPC 通过，原生 PG 遇到 database_operation_failed 连接结果不明确，不能计为通过。新增历史权限与原生 PG 失败项复验运行中（`/tmp/palsproxy-generation-history-pg.log`）。
- 未关闭：PG 手动生成请求的幂等入队、相关活动关联与完整公共 API/后台调度验收；managed 持久层仍属 B3。不开放 PG 全业务能力，不宣称云端或 Free 预算通过。测试资源须在最终进程结束后独立核对清理。

- 复验更新：`/tmp/palsproxy-generation-history-pg.log` 原生 PG 生成/历史通过，RPC 在初始化测试数据库连接时失败，未形成该轮业务通过证据。为避免把传输异常误计作配额通过，最终共同契约严格断言 usage_content_limit，并在数据库内填充隔离测试数据；增加已有数据超额时仍可记录失败的恢复断言。最终三后端专项运行中：`/tmp/palsproxy-generation-contract-final.log`。这不是 Free 负载验收。

- 最终结果：`/tmp/palsproxy-generation-contract-final.log` 三后端共同契约3/3通过（原生PG约109s、RPC约59s、D1约4s）；明确断言 usage_content_limit，快照/历史回滚与超额后失败记录恢复通过。`/tmp/palsproxy-generation-check.log` 类型检查通过；`/tmp/palsproxy-generation-d1-final.log` 16项D1专项通过；`/tmp/palsproxy-generation-bundle.log` Worker打包通过。旧失败记录保留。手动请求幂等入队为下一项，不把此结果称为整个B2或后台任务完成。

- 最终独立清理核对：`/tmp/palsproxy-generation-cleanup-final.log` 检查55份manifest，对应临时schema/RPC剩余0；没有正式部署或切库。


## 2026-11-14 B2 手动生成请求（实施中）

- 复用 SubscriptionGenerationRequest、既有成员限流和幂等服务；0037 将当前写权限/订阅修订/状态复核、任务入队、请求行、加密回执和审计作为同一事务。请求不改变订阅版本，合并到当前有效租约，不重放入队。
- 每次请求创建独立 repository 保存回执，修复同一个服务实例并发执行时可变回执共享的问题；D1与PG沿用同一服务。
- PG活动目标关联已接入订阅/生成记录：合并请求使用各自request_id指向相同generation_sequence，当前读权限决定能否解析目标。
- D1原有专项加共同契约8项通过，类型检查通过；原生PG/RPC共同契约及新增活动关联专项仍在验证。没有公开PG全业务能力或正式部署。

- 最终验证：`/tmp/palsproxy-generation-request-activity-pg.log` 原生PG/RPC共同契约2/2通过，包含请求重放不重新入队、有效租约合并、同一服务对象并发命令回执隔离、当前所有权及多个请求关联同一生成记录；`/tmp/palsproxy-generation-request-activity-d1.log` 同契约D1通过。原有D1专项与新契约合计8项通过（`/tmp/palsproxy-generation-request-d1.log`），类型与Worker打包通过。尚未声明公共API/后台完整云端或Free验收通过。

- 清理：`/tmp/palsproxy-generation-request-cleanup.log` 独立检查57份manifest，临时schema/RPC剩余0。没有提交、推送或正式部署。


## 2026-11-14 B2 来源生命周期

- 复用现有 SourceLifecycleService；`source-lifecycle-store.ts` 选择D1/PG，0038提供来源影响快照和最终事务。快照包含有序的订阅引用/修订/状态与在途任务，响应只暴露聚合数量和当前有权读取的本人订阅名称。
- 暂停/恢复刷新、暂停/恢复分发、归档/恢复、软删除均在最终事务重新校验当前所有权、Key范围、来源修订与依赖快照；同步取消旧任务、清除旧授权/租约，并复用既有周期调度reconcile。
- PG managed来源显式保持未接入，不返回伪造的零影响；没有新服务或兼容路径。
- D1共同契约通过；既有来源/逐节点/managed生命周期专项18项通过；原生PG共同契约通过，RPC同契约运行中（`/tmp/palsproxy-source-lifecycle-pg.log`）。类型检查与Worker打包通过。首次D1契约误期望非所有者404，已按实际授权403修正；刷新字段采用正式refresh_interval_seconds。
- 下一项：逐节点内容修改和删除的最终依赖校验；完整来源公开API、managed持久层及云端/Free验收仍未关闭。

- 最终结果：`/tmp/palsproxy-source-lifecycle-pg.log` 原生PG/RPC 2/2通过（约127s/57s）；D1共同契约通过，相关回归18项通过。类型和Worker打包通过，未重复全量回归。

- 独立清理：`/tmp/palsproxy-source-lifecycle-cleanup.log` 核查58份manifest，临时schema/RPC剩余0；无正式部署、提交或推送。


## 2026-11-14 B2 逐节点内容维护

- 复用 SourceNodeService 和 source_write_v1 快照提交事务。PG新增节点回执与快照/身份映射一起写入，重放不重复添加；更新/删除使用来源生命周期的节点级依赖快照做最终复核。
- 周期刷新身份不能提交节点编辑；仅manual来源允许逐节点操作。修改显示名保持节点身份和未重新输入的凭据；读取设置仍脱敏。删除最后一个节点允许保留空来源，依赖订阅不能因此获得旧凭据。
- D1共同契约通过，覆盖新增重放、改名保密、固定引用变化与最终提交时引用竞争、删除最后节点和非所有者拒绝。类型通过，PG/RPC契约及Worker打包验证进行中；本轮复用上一批18项D1相关回归，没有为PG专属写入分支重复全量测试。

- 最终验证：`/tmp/palsproxy-source-nodes-pg.log` 原生PG/RPC共同契约2/2通过（约141s/75s），`/tmp/palsproxy-source-nodes-d1.log` 同契约D1通过。类型与Worker打包通过；无新增依赖或正式部署，未声明整个来源公开入口或Free验收通过。

- 独立清理：`/tmp/palsproxy-source-nodes-cleanup.log` 核查59份manifest，对应临时schema/RPC剩余0。


## 2026-11-14 B2 来源使用情况查询（实施中）

- `source-usage-store.ts` 让共用 SourceUsageService 选择 D1/PG，0039在同一事务内核对当前所有者、Key用量读取scope与来源名单/修订，计算绑定/分发人数、分发次数、当前可见路径与不可用原因，以及关联账户IP额度。列表不返回他人订阅名称、IP标识或外部来源详情；managed暂不声明支持。
- 单来源分页总数覆盖全体成员；批量摘要按请求顺序返回并检查每个来源修订。分发统计沿用已验证的实际下载最终提交，查询本身不创建分发记录。
- D1既有用量批量/详情9项通过。新共同契约首轮D1/PG/RPC均执行到最后“未使用来源”准备时，因nodes空数组违反创建schema而失败；修正为有节点、无使用记录，未放宽产品校验。
- 最终三后端共同契约运行中（`/tmp/palsproxy-source-usage-final.log`），增加仅usage scope的Key名单/撤权，以及52名成员分页与全量汇总。类型通过；公开来源入口、managed、脚本试运行/资源池与云端/Free预算仍未关闭。

- 共同契约第二轮仍因新Trojan夹具缺少必填SNI失败，补齐后先单独运行D1完整契约通过（含Key和52成员分页），再启动最终PG/RPC专项。没有放宽产品schema。
- 范围核对：现行information-architecture.md已采用直接多选来源，并取消独立资源池入口；发布计划的旧资源池措辞已澄清为现有多来源选择流程验收，不增加独立池模块。

- 最终契约：`/tmp/palsproxy-source-usage-contract-d1.log` D1通过；`/tmp/palsproxy-source-usage-pg-final.log` 原生PG/RPC2项通过（约88s/47s）。除实际下载和批量摘要外，已验证usage-only Key名单与撤销、分享撤回后的历史统计、52成员跨页总数与无重复；类型通过。首两轮夹具失败保留，不改写成当轮成功。

- 最终Worker打包通过；独立核对62份manifest，对应临时schema/RPC剩余0（`/tmp/palsproxy-source-usage-cleanup.log`）。未部署正式站点、提交或推送。


## 2026-11-14 B2 模板/脚本试运行

- RecipePreviewService通过recipe-preview-store选择D1/PG；0040在返回预览前重新核对调用者、资产固定版本、来源修订/分享及当前Key范围。去除未使用的D1 extraGuards参数，服务不携带数据库语句。
- D1最终校验补齐空候选集时的来源读取scope检查；managed继续等待B3持久层，不伪造支持。真实用户脚本仍在QuickJS WASM隔离器内运行，不使用主Worker eval。
- D1既有试运行专项5项通过；共同契约第一次因示例脚本只筛选SS而无法处理Trojan夹具失败，改为明确筛选Trojan后通过。共同契约覆盖内置/模板/真实QuickJS预览、脱敏、不计分发、脚本完成后撤回分享以及空候选集Key撤销。类型通过；PG/RPC同契约运行中。
- 发布计划进度段落已按流程归并，补出尚未迁移的订阅内来源同步记录和后台资源治理，保留公开入口/云端/Free验收边界。

- 最终结果：`/tmp/palsproxy-recipe-preview-pg.log` 原生PG/RPC2项通过（约87s/44s）；`/tmp/palsproxy-recipe-preview-contract-d1.log` D1共同契约通过，原有专项5项通过，类型与Worker打包通过。此为隔离WASM+真实存储服务契约，不能代替B4的Cloudflare运行时/套餐验收。

- 独立清理核对63份manifest，对应临时schema/RPC剩余0（`/tmp/palsproxy-recipe-preview-cleanup.log`）；无正式部署、提交或推送。


## 2026-11-15 B2 订阅内来源同步记录

- SubscriptionSourceUpdatesService复用双后端repository工厂；0041在当前订阅所有权/修订、subscriptions:read和sources:read范围下读取，逐来源复核当前可见性。完成时间+原生ordinal分页，前后快照只读取安全节点元数据用于计算变化数。
- D1共同契约通过；`/tmp/palsproxy-source-updates-pg.log` 原生PG/RPC2/2通过（约75s/39s），覆盖真实URL Trojan来源首次同步、前后节点变化摘要、55条同秒合成记录分页、当前订阅修订拒绝、非所有者拒绝、Key撤销与分享撤回。结果不包含节点服务器/密码。
- 类型检查通过；原有D1专项与最终清理核对仍在结束核查。公共来源/订阅入口和后台资源治理仍待，managed与云端/Free预算不在本切片声明中。

- 结束核查：D1原有专项2/2通过，Worker打包通过；`/tmp/palsproxy-source-updates-cleanup.log`独立核查64份manifest，对应临时schema/RPC剩余0。未正式部署、提交或推送。


## 2026-11-15 来源资源治理

复用SourceGovernanceService，增加PG治理存储和0042原子函数/触发器，当前管理身份与site:manage在最终事务校验。隔离取消来源任务并使旧生成失效；解除后仍暂停，URL须产生新快照才能恢复分发。所有者可查看治理说明，普通分享接收者不能读取该元数据。managed仍明确拒绝，随B3补齐。

D1共同契约和既有专项6/6通过（`/tmp/palsproxy-source-governance-d1.log`），类型与Worker打包通过。首次原生PG及HTTPS RPC在列表查询失败；函数行变量s与列表表别名重名，改为v_source后同一契约2/2通过（`/tmp/palsproxy-source-governance-pg-fix.log`）。覆盖手动来源隔离/解除、旧生成拒绝、非管理角色拒绝、元数据访问范围、URL同步取消及新快照复核。测试为隔离数据库服务契约，不代表公开HTTP/云端调度或Free额度通过。

后续入口核查发现个人活动的来源/资产/命名链接目标解析尚未适配PG；后台保留清理仍直连D1，归B3。公开来源/订阅能力继续受覆盖门控，待完整流程验收后开放。

治理验收清理：66份本批manifest对应schema/RPC均无残留（`/tmp/palsproxy-source-governance-cleanup.log`）。


## 2026-11-15 活动目标与批次回归（进行中）

个人活动查询复用当前来源可见性函数和当前Key范围，补齐source、recipe（最新版本）和subscription_link（父订阅）的PG目标解析；继续使用现有ActivityService。共同夹具增加实际来源/资产/链接目标断言，以及仅activity:read的Key不可读取资源目标、撤销后读取拒绝。D1定向通过；本地夹具曾因重复变量、过短幂等键和缺失Key策略字段失败，已修正后才启动远端。原生PG和HTTPS RPC共同契约2/2通过（`/tmp/palsproxy-activity-targets-pg.log`）；67份manifest对应临时schema/RPC清零（`/tmp/palsproxy-activity-targets-cleanup.log`）。类型检查和Web构建通过。本批唯一集中回归仍运行（`/tmp/palsproxy-b2-governance-full-tests.log`），尚不能声明当前全量通过。


## 2026-11-15 公开来源/订阅入口

新增同一HTTP契约，经正式会话与路由完成双手动来源创建、私有来源拒绝、分享、多来源订阅与模板上传、默认链接下载、来源内容更新、撤权后旧链接拒绝；来源列表不返回凭据。D1及Supabase HTTPS RPC均通过（`/tmp/palsproxy-http-d1.log`、`/tmp/palsproxy-http-rpc.log`）。明确清单开放已适配的B2公开操作，未适配的机器/Agent和管理聚合仍关闭；能力/OpenAPI门控专项和类型检查通过。真实Cloudflare Worker复验正在运行；此HTTP契约尚不覆盖URL刷新、所有管理动作或Free额度。

治理/历史/活动批次集中JS回归终态：935项、932通过、0失败、3可选跳过（`/tmp/palsproxy-b2-governance-full-tests.log`）；Web构建通过。随后公开能力入口变更另有能力专项和HTTP契约，不把此前启动的集中回归说成覆盖随后改动。未重复启动完整回归。

真实Worker首次上传构建失败：隔离部署工具缺少现有产品的CompiledWasm加载规则，未进入业务请求，Worker缺席已核验。工具已同步该规则。第二次在创建数据库连接时失败，未进入部署；保留`/tmp/palsproxy-http-cloud-fix.log`。第三次复验运行中，额外使用本站真实下载链接作为URL来源，核对Workers原生抓取与waitUntil任务，无另建抓取器或测试后门。

云端复验补充：WASM规则修正后的上传已成功；一次Wrangler后续API查询10007中断部署，清理确认Worker不存在。测试工具仅对此精确错误且日志明确Uploaded同名Worker时，通过官方API核验原脚本并启用测试路由，不吞掉其他部署失败。下一次已进入真实HTTP业务，创建/分享/模板上传/下载成功；额外同Worker自引用URL导入返回source_http_error，该用例不适合证明普通外部来源抓取，未断言具体平台根因，未改变产品抓取或分发保护。撤回这一新增夹具以完成原定手动来源流程，URL成功抓取验收仍列未完成。

最终手动多来源云端HTTP契约通过（`/tmp/palsproxy-http-cloud-manual.log`），实际使用entry-supabase、HTTPS RPC、正式会话/授权与下载路由，未使用D1/Hyperdrive或外置中央进程。该次从创建、分享到订阅/下载、内容更新、撤权完整通过；所有本轮4份Worker清理manifest均记录官方API缺席核验，无待清理。URL成功抓取、完整管理/后台及Free预算仍未关闭。D1同一HTTP契约已加入常规测试入口，后续集中回归会包含该流程。

最终数据库清理核对：72份本批manifest对应schema/RPC均无残留（`/tmp/palsproxy-http-cleanup.log`）。


## 2026-11-15 后台任务管理

OperationsService共用operations-store，0043增加PG任务元数据查询、取消/重试及原子回执。最终事务复核当前site:manage和管理角色，取消同步清除租约/委托；重试仅允许当前有效订阅版本且无活动租约。相同回执不重新执行，即使后来任务再次失败；撤销管理Key后旧回执也不能复活授权。列表聚合来源同步、订阅生成与脚本元数据，不返回URL、脚本或凭据。PG Agent汇总尚未实现，响应明确null、页面显示双语暂不可用；D1继续返回真实配对数量，B3补齐PG统计后才能闭合该项。

D1共同契约及原有专项4项通过；RPC共同契约通过。原生PG初次因测试夹具缺少feature-set标记被配置校验拒绝，补齐夹具后定向通过；未削弱产品配置校验。公开GET/POST管理任务入口已按明确清单开放，RPC HTTP验证通过（`/tmp/palsproxy-operations-http-rpc.log`）。中英文浏览器取消/重试4项通过，null数量展示经过浏览器断言及截图检查（`/tmp/operations-en.png`）；类型和Web构建通过。74份manifest对应schema/RPC清零（`/tmp/palsproxy-operations-http-cleanup.log`）。未重复前批完整回归；最新专项补充此后改动。


## 2026-11-15 原生URL导入与刷新

继续复用真实entry-supabase及HTTPS RPC Worker，在已通过的手动来源闭环后，以公共httpbingo回显纯合成Trojan URI作为上游。该服务仅是测试数据源，不进入产品依赖。实际Workers fetch + waitUntil首次导入成功，随后仅将隔离schema中该来源的source_fetch_attempts时间回拨两小时，保持生产refresh_minutes不变，通过正式POST refresh再次抓取并产生不同snapshot_id；来源仍含一个节点。通过完整Cloudflare HTTP契约（`/tmp/palsproxy-url-cloud.log`）；这验证元数据抓取/刷新，不代表连接到合成节点。未增加外置抓取器、公共测试后门或中央服务。Worker删除与官方API缺席核对完成；Free额度及云端定时/DO完整链路仍未签收。

URL验收最终清理：75份本批manifest对应schema/RPC均无残留（`/tmp/palsproxy-url-cleanup.log`）。


## 2026-11-15 云端后台调度

本批目标是补齐真实Cron→SQLite DO→Supabase RPC的自动来源刷新与订阅生成证据，复用现有产品入口，不新增测试HTTP触发端点。隔离Worker的维护调度每3分钟执行，maintenance_slot_seconds=60，将维护限定到sources lane；生产默认节奏不变。测试结束先移除Cron，再按Cloudflare exports删除声明退休本轮BackgroundTaskRunner namespace，验证namespace缺席后删除Worker并核对404。

首轮订阅生成已由真实Cron完成，generation_state为succeeded且checked_revision匹配当前订阅。之后URL创建因夹具使用1800秒（现有API最短选项为3600秒）返回400，整项测试失败，不能记为整条流程通过。日志：`/tmp/palsproxy-background-cloud.log`。已修正夹具为3600；仅补验来源调度，不重复等待已通过的生成调度。首轮namespace/Worker清理均已验证，76份数据库manifest对应schema/RPC零残留（`/tmp/palsproxy-background-first-cleanup.log`）。当前证据来自Paid账户，不证明Free CPU或duration预算。


来源Cron补验结果：真实Cloudflare Cron经BackgroundTaskRunner调用Supabase RPC完成来源自动刷新，snapshot_id与手动刷新后不同，正式HTTP返回refresh active、sync succeeded及一个合成节点（`/tmp/palsproxy-background-source-cloud.log`，含`cron verified: source refresh`）。随后清理因OAuth过期返回401，测试进程终态失败，不能将整项TAP改记绿色。经官方Wrangler刷新现有OAuth后，精确移除本轮Cron、退休唯一BackgroundTaskRunner namespace并核验缺席，删除Worker并核验404（`/tmp/palsproxy-source-cron-cleanup.log`）。业务成功与清理恢复分别保留证据，不重跑已通过业务。夹具复用官方CLI刷新方法，在清理Cron遇401时刷新后重试；不实现自有OAuth刷新器。两次云端结果合起来证明来源和订阅后台功能，仍不是Free预算或整日负载通过。

## 2026-11-15 B3 Agent配对存储

本批先适配Agent使用配对令牌交换机器凭据的现有流程；不开放未完成的PG机器/节点公开能力。MachineEnrollmentService复用正式输入、令牌hash、限流与重放规则，通过machine-enrollment-store选择D1或PG/RPC。0044保存当前机器/配对/凭据模型，消费令牌在原子事务内复核所有者active、机器pending、令牌有效期、单次消费和部署容量；容量锁按部署schema隔离，后续配对名额预留写入须共用。未添加旧协议兼容或第二套业务服务。机器管理、心跳、节点配置、DNS/ACME及计量等仍待B3后续完成。

三后端共同契约通过（`/tmp/palsproxy-enrollment-final.log`）：真实正式bootstrap/session激活所有者，首次配对及相同请求重放、竞争消费仅一次成功、并发同凭据恢复、过期/未来令牌、容量不足不留凭据、凭据撤销及成员停用。原有D1机器专项4项通过；初版新夹具使用待激活所有者导致拒绝，随后又误用只查询待初始化所有者的方法，均已修正为正式session结果；保留初次日志，不放宽产品授权。类型检查通过，未重复完整回归；本轮未改Agent代码、依赖版本或公开API声明。

本轮收尾：Worker打包检查通过；80份本批数据库manifest对应schema/RPC均无残留（`/tmp/palsproxy-b3-enrollment-cleanup.log`）。云端测试Worker及其DO清理恢复已单独核验。无正式部署、提交或推送。

配对边界补充：PG恢复查询与D1一致，对无效hash/时间直接返回不可恢复，不访问数据库；定向输入测试通过，类型检查通过。机器管理写入仍需连同授权及幂等回执适配，未开放未完成入口。

机器管理前置收敛：AgentCapacityService.assertSlot通过现有配对存储的used查询同时支持D1/PG，配对服务恢复调用同一容量服务，去掉重复错误映射。容量展示的counts/overReference仍待PG适配，没有用假统计填充。D1容量与共同配对两项专项、类型检查通过（`/tmp/palsproxy-capacity-store-test.log`）。机器创建/签发等PG写入尚未完成。

B3机器管理实施中：0045新增当前所有者/Key范围复核、版本锁定、改名/记录/撤销与审计同事务的SQL。尚未接入服务/RPC公开动作，创建与签发回执仍待实现；不能声明机器管理通过。隔离迁移及既有配对回归正在运行，日志`/tmp/palsproxy-machine-management-migration.log`。

B3合并开发进度：0045机器写入与幂等回执接入MachineService，D1完整写入流程通过；RPC首次因服务构造时提前依赖D1失败，改为读取时构造后同流程通过（`/tmp/palsproxy-machine-lifecycle-rpc.log`）。82份测试manifest无schema/RPC残留。0046心跳日志/最新视图及独立心跳服务、0047节点配置事实与实际容量统计继续开发中，尚未验收；统一presence/交换仍需节点与证书授权联动，公开能力未开启。回执清理批量沿用数据库配置，不写死新增上限。


## 2026-11-15 节点配置、目录与自动域名状态

继续同一B3节点批次，未开放公开PG节点能力。0050–0054补齐当前DNS事实、节点发布/归档事务、机器目录、DNS观测/预期和自动域名后台状态；NodeConfigService、MachineService读取、NodeDNSService/Expectations及SiteDNSRunner按数据库选择适配器，共用既有配置生成、加密、授权规则、DNS计划与执行逻辑。归档保留DNS确认规则，解绑分享、释放监听器、提升机器期望版本；不新建签发器或外置服务。

共同契约沿现有机器生命周期延伸：创建/列表/配对/撤销，Trojan配置创建与同键重放、冲突端口拒绝、更新/旧版本拒绝、Agent读取成员配置，DNS观测与预期地址更新/重放/旧版本拒绝，归档后列表和分享/监听器解绑；另用合成配置验证自动域名模板、地址落库、领取单次成功、未确认DNS阻止归档、确认后归档及清理状态。真实RPC往返与事务使用隔离Supabase；DNS查询结果及配置确认是合成夹具，不调用Cloudflare DNS/CA、不建立真实代理连接，不代表公网DNS/TLS验收。

证据（本地脱敏日志）：
- `/tmp/palsproxy-node-lifecycle-contract.log`：初轮失败，PG回执SQL变量/表别名重名；D1夹具幂等标识不足长度。修正后`/tmp/palsproxy-node-lifecycle-contract-2.log` D1/RPC均通过。
- `/tmp/palsproxy-node-dns-contract.log`：配置拉取、DNS观测与预期、节点生命周期D1/RPC均通过（约61秒）。
- `/tmp/palsproxy-site-dns-contract.log`：自动域名持久状态D1通过；RPC在数据库连接阶段失败，未冒充业务通过。仅重试RPC的`/tmp/palsproxy-site-dns-rpc.log`通过（约56秒）。

没有重跑全量回归或历史Cron/证书验收；Agent无改动。证书任务/签发续期、managed分发与计量/保留等仍待适配，完整节点领域完成后再集中回归。当前契约不能替代HTTP/浏览器、真实Trojan或Free套餐证据。

本批最终 `pnpm check` 通过（`/tmp/palsproxy-node-batch-check.log`）；清理只读复核88份manifest，对应临时schema/RPC残留为0（`/tmp/palsproxy-node-dns-cleanup.log`）。无后台测试进程待收尾。


## 2026-11-15 证书任务、原订单与DNS-01持久化

同一节点批次继续，0055–0057迁移与PG适配接入现有业务服务：自动派发与手动任务、Agent待办/真实CSR签名校验与不可替换重放、任务取消、原ACME订单单次领取和事实回执、证书DNS授权、DNS-01准备及TXT提交/恢复/清理。共用现有Issuer、CloudflareDNS执行器和类型校验；没有新增中央服务或公开PG节点能力。保留任务/订单/TXT不可变与历史约束，取消条件不因过期而释放未知外部操作。订单准备采用当前完整绑定，不实现旧空issuer绑定补全兼容。

D1/RPC共同契约沿节点生命周期验证：
- 同一自动派发不重复任务/工作流，手动任务原请求重放；真实ECDSA CSR校验、同CSR重放、不同CSR/域名拒绝；取消同步关闭工作流，固定任务意图不可篡改。
- 合成Issuer首次返回submitted，再次start只lookup原claim并确认order_known；重复claim、改账户绑定、错误claim回执拒绝。归档后保留原事实回执，但拒绝继续写入授权。
- 错误原订单DNS证明拒绝。TXT提供商合成“已写入但响应丢失”，原身份查询恢复；重复execute不再次创建；合成删除丢失响应后确认清理，重复cleanup不再次删除；禁止回退TXT状态。

证据：`/tmp/palsproxy-certificate-task-contract.log`共同契约与原D1任务专项8项通过；`/tmp/palsproxy-certificate-orders-contract.log`共同契约及受影响D1订单/证书领取专项14项通过。TXT批次`/tmp/palsproxy-certificate-dns-contract.log`D1契约与5项TXT专项通过，RPC迁移失败；`/tmp/palsproxy-certificate-dns-rpc.log`确认SQLSTATE 42601，`/tmp/palsproxy-certificate-migration-check.log`定向定位到PL/pgSQL `IF NOT CASE`表达式，增加括号后`/tmp/palsproxy-certificate-dns-rpc-fixed.log`RPC完整共同契约通过（约80秒）。临时静态语法诊断已移除，仅保留测试失败的脱敏SQLSTATE/阶段/操作序号诊断。

边界：没有连接CA、创建公网DNS或建立Trojan TLS传输，不是签发完成证据。PG已签发证书列表/领取/ACK适配已接入，当前只验证空列表及无签发事实时拒绝ACK；成功分支随最终签发补齐。代码复核修正PG列表内部csr_sha256剥离后再进入严格公开契约，尚未用PG非空已签发列表验收。CA挑战、最终签发、部署、续签、工作流租约与恢复仍待适配；不将本批阶段契约算作B3完成。未运行全量回归，Agent无改动。

本轮最终 `pnpm check` 通过（`/tmp/palsproxy-certificate-final-check.log`）；91份manifest对应的隔离schema/RPC残留为0（`/tmp/palsproxy-certificate-cleanup.log`），测试进程均已结束。


### 2026-11-15 节点证书签发、部署与加载状态

0058–0059补齐挑战/签发结果与部署事务；机器证书观测复用D1投影。部署选择要求原始领取回执，重放不重复提升机器配置版本，Agent配置携带原证书绑定；加载状态必须来自当前Agent上报，单纯下载或选择不能报告已加载。原生ACME、续签/工作流及完整节点分享计量仍未关闭，公开能力不扩大。

验证：`/tmp/palsproxy-finalization-contract.log`17项通过；最终关联流程`/tmp/palsproxy-node-loading-d1.log`与`/tmp/palsproxy-node-loading-rpc-fixed.log`各通过，类型检查`/tmp/palsproxy-node-observations-final-check.log`通过。首次RPC部署检查发现心跳JSON对象被按文本解析，已在PG返回边界修正后复验通过。首次本地沙箱运行未启动workerd且挂起，核对进程后终止，允许本地监听的复验通过。证书与提供商响应为合成数据，不证明真实签发、代理连接或Free预算。

清理核验：`/tmp/palsproxy-node-loading-cleanup.log`检查94份测试manifest，残留schema/RPC为0。


### 2026-11-15 原生ACME持久化

0060为内部原生签发日志提供PG事务：订单单次领取/固定原订单、挑战与最终提交回执、证书身份/信任校验检查点和锚点进度。沿用现有schema校验、摘要与签发服务；数据库增加与D1相同的初始状态、不可变记录及先校验证书后交付约束。原生签发器按实际数据库检查配置，不再对PG运行强制要求D1绑定。

共用节点契约已在D1/RPC通过，覆盖重复领取不授予第二次提交、输入/信任根变化拒绝、未经校验不能保存最终证书、锚点重放和最终回执恢复。夹具人为推进校验检查点，只验证持久化约束，不代表真实证书信任或真实CA验证。相关现有原生签发专项集中日志：`/tmp/palsproxy-native-journal-contract.log`；最终19项通过、0失败；`/tmp/palsproxy-native-final-check.log`类型检查通过。

本轮清理核验`/tmp/palsproxy-native-cleanup.log`：95份manifest对应schema/RPC残留为0。


### 2026-11-15 续签策略与派发

0061补齐PG续签策略读取/配置、到期扫描、单次派发与子任务状态回收；当前服务按数据库选择仓储。启用需要已完成部署和当前机器/DNS授权，派发复核原签发账户与策略创建者权限；禁用策略使已派发子任务失权，保留当前运行证书。成员停用、DNS变更和Key撤销的策略失效触发器与D1一致。

现有D1续签专项5项通过。共同节点契约新增配置、并发派发、禁用和账户变化检查；首轮两个失败来自夹具把相同指纹当成变更，以及未接受D1并发竞争的预期事务回滚，已修正后仅复验共同契约。原日志`/tmp/palsproxy-renewal-contract.log`保留；修正后日志`/tmp/palsproxy-renewal-contract-fixed.log`。完成工作流边界由夹具显式建立，不能据此声称PG后台执行器已完成；完整续签执行/恢复仍随工作流适配验证。

最终共同契约D1/RPC均通过，类型检查`/tmp/palsproxy-renewal-final-check.log`通过。

清理核验`/tmp/palsproxy-renewal-cleanup.log`：97份manifest对应schema/RPC残留为0。


### 2026-11-15 后台证书工作流

0062与共用仓储入口接通PG工作流创建/状态、租约、阶段推进、暂停恢复、完成和取消清理。API和后台执行器使用同一适配入口；原签发服务与每阶段恢复方式保留。完成事务复核Agent当前配置、心跳、证书加载观测及TXT清理状态；取消只授予原任务清理权限。工作流签发账户、部署意图和取消期限不可变约束同步到PG。

共同节点契约不再直接写入完成状态：在各步骤的持久事实成立时推进工作流，以真实完成事务接入续签；覆盖独占领取、旧租约拒绝、等待CSR时暂停/恢复、取消清理以及创建重放的原子冲突。首轮夹具错误地在TXT已清理后补走DNS阶段，D1/RPC都拒绝；修正顺序后仅复验共同契约。原日志`/tmp/palsproxy-workflow-contract.log`内既有D1工作流专项13项通过；复验日志`/tmp/palsproxy-workflow-contract-fixed.log`，类型检查`/tmp/palsproxy-workflow-current-check.log`。仍为合成CA/DNS状态，未声明真实云端自动续签或Free预算通过。

最终D1/RPC共同契约2项均通过，类型检查通过；先前13项D1工作流专项结果复用，不重复运行。

清理核验`/tmp/palsproxy-workflow-cleanup.log`：99份manifest对应schema/RPC残留为0。


### 2026-11-15 自建来源分享与订阅核心流程

0063补齐PG自建来源读取/分享、动态凭据投影及订阅创建、后台生成、预览和最终分发的当前授权检查。共用ManagedSourceReader继续解密和投影节点配置；存储边界复核来源版本、节点版本、机器版本、实际成员、Agent当前应用版本与90秒心跳窗口。自建来源不占用上游IP分发名额；最终分发仍记录真实用量。

完整服务契约：机器配对→Trojan节点→私有来源→分享→Agent获得成员独立凭据→上报应用→订阅创建/后台生成/下载→撤权拒绝旧准备内容和旧链接→移除成员凭据→重新分享生成新凭据，Agent未应用前仍拒绝下载。D1通过`/tmp/palsproxy-managed-contract.log`；RPC最终通过`/tmp/palsproxy-managed-rpc-current-time.log`。共用函数影响的既有外部来源下载/撤权契约通过`/tmp/palsproxy-managed-external-regression.log`，仅跑实际Supabase RPC路径。类型检查`/tmp/palsproxy-managed-final-check.log`通过。

修复中发现两处真实适配错误：最终分发JSON别名与原有行变量重名；把秒级分发统计时间用于毫秒级心跳检查。最终改用独立别名及数据库当前时间，前两次失败日志保留在`/tmp/palsproxy-managed-contract.log`、`/tmp/palsproxy-managed-rpc-fixed.log`。没有降低授权或心跳有效性要求。节点上报为合成数据，未做真实Trojan连接、部署或Free实测；managed其余管理/生命周期与节点计量仍待。

清理核验`/tmp/palsproxy-managed-cleanup.log`：103份manifest对应schema/RPC残留为0。


### 2026-11-15 节点在线状态与用量上报

0064–0065接入在线状态、Agent用量接收与机器累计/日月用量读取；PG沿用追加批次、派生epoch高水位与去重回执，不新增可变计数表。D1/PG共享在线状态投影、时间范围/排序校验和批次规范化；服务统一使用已有认证限流存储。PG接收按机器加锁，并在事务内复核凭据、节点版本/历史成员授权、epoch、原批次摘要及单调计数。NUMERIC求和后返回十进制字符串。

共同节点契约新增：真实服务入口接收合成Agent用量，并发重复提交仅一个新批次；累计和日用量保持9007199254740993字节精度；同批次改内容拒绝；在线列表与节点成员对应，过期后不显示在线成员。D1与Supabase RPC均通过，日志`/tmp/palsproxy-telemetry-contract.log`；类型检查`/tmp/palsproxy-telemetry-check.log`通过。开发中一次类型检查发现构造参数属性不符合erasableSyntaxOnly，已改为显式字段后通过。没有运行全量回归、访问CA或部署Worker。

边界：历史流量、保留清理/删除保护和必要汇总仍待接PG，0065不能单独视为完整遥测生命周期完成；公开PG节点能力尚未开放。

本批清理核验`/tmp/palsproxy-telemetry-cleanup.log`：104份manifest对应schema/RPC残留为0，测试进程已结束。


### 2026-11-15 节点历史、保留及监控汇总

0066–0067接通PG历史流量、资源观测、心跳裁剪、存储水位清理、服务器总览和后台配对Agent数量。流量序列与总览沿用现有领域函数/共享投影；后台retention分支按数据库选择实现，不再对PG执行D1 SQL。PG保留单事务锁定策略/状态，限制扫描和删除批量，同时保存历史截断边界、去重回执并删除旧明细；保护本月/最短天数与每个epoch最新累计基线。没有新增计数表、缓存或长期服务。

存储量使用整个PG数据库的pg_database_size，包含其他schema，但仅回收本项目表。DELETE不保证文件立刻缩小，释放页可复用；不自动VACUUM FULL。已同步数据库部署说明。PG单事务锁替代D1跨请求租约，仍保留配置间隔与批次限制。

历史/清理共同契约通过`/tmp/palsproxy-history-contract.log`；加入服务器/后台汇总后的最终D1/RPC节点契约通过`/tmp/palsproxy-node-monitoring-contract.log`。覆盖正常历史读取、一次清理旧批次且保留最新累计值、截断标记、回执重放不重复计量、相同slot拒绝重复清理、心跳裁剪有界、禁止直接删除最新基线/回执，以及总览大整数累计与后台真实配对数。类型检查`/tmp/palsproxy-history-final-check.log`通过。未运行全量回归、未部署/触发真实云端Cron，Agent/CA/DNS仍是本批合成输入，不能宣称PG公网TLS或Free已验收。

下一步自建来源生命周期/治理/使用详情与其余节点/DNS公开入口，复用本批监控证据，不再单独重跑已通过模块。

本批清理核验`/tmp/palsproxy-node-monitoring-cleanup.log`：106份manifest对应schema/RPC残留为0，相关测试均已结束。


### 2026-11-15 自建来源管理、节点控制与独立Agent入口

0068沿用原来源生命周期、治理、使用及历史函数，补齐managed分支：影响预览计入绑定节点；暂停/归档/治理标记节点按当前分享重新分配；使用详情/摘要不读取上游IP预算，节点数来自当前未暂停节点；历史读取现有审计事实。元数据仍用0063实现，手动逐节点编辑限制仍为manual，不为managed开放错误入口。

0069接通节点暂停/恢复和健康读取，复用D1健康投影，不新增探测。节点写入复核机器/节点版本并原子推进机器配置与来源版本。0070补独立在线上报：复核当前机器凭据/心跳及完整节点成员，回填同一心跳的空快照并拒绝替换；控制快照复用现有跨库任务提示读取。共用在线快照规范化、时间校验与限流入口。

先完成来源管理契约`/tmp/palsproxy-managed-management-contract.log`；补节点控制后`/tmp/palsproxy-managed-node-control.log`发现PG服务器详情有心跳时响应无效，定位到0052函数返回JSONB而适配器要求文本，0069中明确转换后修复。该轮D1通过，PG失败记录保留。最终`/tmp/palsproxy-managed-node-final.log`D1/RPC共同流程均通过，类型检查`/tmp/palsproxy-managed-node-final-check.log`通过。

最终流程覆盖：分享/撤权/恢复、使用计数和非所有者拒绝、节点标注、来源影响/禁止直接删自建来源、分发暂停/归档移除Agent凭据与旧下载拒绝、恢复后重新应用、管理隔离及解除后仍暂停、节点暂停/恢复/归档、过期版本写入拒绝、健康层不虚报外部握手/出站、独立在线快照重放和错心跳序号拒绝、控制快照及提示读取。Agent/CA仍为合成输入；没有公网DNS/真实TLS、本轮云端部署或Free实测。

剩余明确为手动DNS授权/预览/创建与变更/绑定的PG入口及公开能力，不把自动域名/签发已通过部分重新列为开发任务。

清理核验`/tmp/palsproxy-managed-node-cleanup.log`：109份manifest对应schema/RPC残留为0，测试进程已结束。


### 2026-11-15 手动DNS存储与服务接线

0071接通DNS授权、预览、操作准备/单次提交领取/只读恢复、绑定与更新/删除/解绑；共用服务选择D1或PG实现，Cloudflare执行器、凭据加密及DNS记录领域核对不重写。RPC只允许固定动作；准备与结果保存复核当前调用者、节点/凭据/绑定版本，结果与绑定在同一事务提交。新增ordinal只用于同秒最新操作排序。

共同契约先在绑定读取发现SQL别名冲突，修复后创建→未知结果恢复→更新→删除在D1/RPC均通过（`/tmp/palsproxy-manual-dns-contract-final.log`）。扩展权限用例的第一轮因夹具Key缺必填策略失败；修复后RPC通过（`/tmp/palsproxy-manual-dns-authority-final.log`），D1直接仓储撤权返回事务保护约束错误而非服务错误码，断言按该明确边界调整，D1定向复验通过（`/tmp/palsproxy-manual-dns-d1-final.log`）。覆盖并发只领取一次、提交后禁止取消/重发、错误记录不绑定、轮换后旧凭据拒绝/新版本恢复、只读Key拒绝写操作与撤销后的最终读取拒绝、删除保留绑定历史。此处直接调用仓储绕过HTTP认证，未声称两后端内部错误类型相同。

所有Agent与DNS输入均为合成数据；没有调用真实Cloudflare DNS或CA，没有部署。公开HTTP回执/解绑及真实PG Trojan闭环仍待。未启动全量回归或Go测试；本轮只做相关共同契约与类型检查。清理只读审计`/tmp/palsproxy-manual-dns-cleanup.log`确认113份manifest对应schema/RPC残留为0。


### 2026-11-15 公开节点HTTP闭环与节点批次验收

显式开放已适配的机器/Agent/DNS/证书/保留策略操作，capabilities和OpenAPI沿用同一清单。相同HTTP契约走正式认证、路由、应用服务与最终事务，覆盖机器创建→签发配对→Trojan配置→Agent交换（心跳+在线）→用量上报/重放→机器/容量/健康/流量/资源/在线历史及证书查询→DNS预览/创建→提交成功但服务商响应丢失后的读取恢复→原请求重放无重复写→解绑重放→机器撤销及旧Agent拒绝。DNS响应为合成，验证提交的record包含palsproxy注释，解绑不删除服务商记录。无公开造数入口。

首轮D1夹具未传历史时间范围，修正后D1通过；RPC在在线历史入口返回storage_unavailable，确认PresenceHistoryService遗漏PG适配。0072补原生历史查询并复用D1历史投影，不新增状态表。修复后`/tmp/palsproxy-node-http-fixed.log`D1/RPC均通过，包含实际历史点/在线人数断言。原失败保留于`/tmp/palsproxy-node-http-contract.log`。能力专项通过，旧可选云端身份测试的来源未适配断言同步到当前已开放事实，但未重跑该旧云端测试。

清理审计`/tmp/palsproxy-node-http-cleanup.log`：115份manifest对应schema/RPC残留为0。节点批次类型检查`/tmp/palsproxy-node-batch-check.log`及Web构建`/tmp/palsproxy-node-batch-build.log`通过；一次集中JS回归`/tmp/palsproxy-node-batch-tests.log`已结束：939通过、0失败、3项可选跳过。不修改Agent源码，未重复Go全量。

真实验收预检：Cloudflare OAuth身份只读核对成功；专用SSH有效，现有palsproxy-test-managed容器占80/443，保持不变。当前源码本地/Linux Agent构建成功；沿用已有production账户离线导出到忽略目录内0600文件，无CA请求、不注册账户。为后续隔离Worker夹具增加仅DNS token/ACME JWK的Secret输入，尚未部署。当前Paid，仍没有独立Free实测证据。


### 2026-11-15 真实节点验收中的两处入口缺口

当前沿用同一隔离Cloudflare Worker、Supabase schema和sub2api Trojan节点，未部署正式站点。首次大文件上传超时已改为预上传并核验SHA256，失败环境按归属清理；第二轮保留原节点继续恢复，没有重新创建DNS/CA订单。

- 创建后立即分享会由Agent成员协调推进配置版本，但D1/PG均未推进尚未提交的自动DNS地址绑定，导致调度筛选跳过。已在同一成员更新事务推进待创建DNS的地址版本；PG迁移0073。D1共同流程通过；RPC业务断言通过但after清理失败，精确清理残留schema/function后成功，不把原测试进程记为通过。第一次新增用例未合成DNS完成回执，归档被正确拒绝；补齐合成回执后再验证。
- 原生签发底层已支持RPC，但CertificateIssuer.binding仍要求D1绑定。已改为检查选定数据库，RPC无D1绑定的定向检查和类型检查通过。
- 云端原节点通过正式地址API重新确认原公网IP/当前版本，随后真实Cron将DNS推进configured；这是受故障影响后的恢复，不声称首次全自动通过。原验收进程超时后保留环境，远端Agent与观察过程已恢复，证书/实际代理及最终清理尚未签收。

本批仅补以上实际故障的定向检查，复用此前集中回归。Paid事实不等于Free验收。


### 2026-11-15 基本恢复与受影响页面

- 官方pg_dump/pg_restore 18.7、verify-full，经本地显式代理做隔离schema逻辑备份；原schema保留为hold，恢复到同名空目标。首次恢复工具连接中断，单事务回滚；复用原备份恢复成功。长等待后原诊断连接已失效，换新连接继续验证，没有再次恢复或删除原数据。
- 通过重新安装原固定RPC入口后，恢复的原订阅可解密并下载（含原Trojan凭据），已撤销会话仍被正式授权仓储拒绝，原密码登录可用。验证后删除隔离hold、目标schema及测试RPC；备份SHA256为863e2d96f8e9fb8412f93d0c08a7697fd2d3d5dfa2ed4911beaecfbcb8ff52d6。此为基本逻辑恢复，不是跨库迁移、正式切换或灾备平台。操作入口已补入backup-and-recovery playbook。
- 当前构建SPA接真实隔离Cloudflare/Supabase只读API，中文1440与英文390的节点连接/自动域名、机器节点列表均加载完成，未出现API错误、页面异常或横向溢出；截图已检查。没有另建节点，不能把只读页面核对扩大成全站浏览器验收。
- 核对206项公开操作发现后台总览、用量策略GET/PATCH和数据库预算GET仍受PG能力门禁，前两项服务仍只接D1。正在以现有统计查询/授权补齐，不新增预算功能；相关验收未完成前不宣称全后端候选完成。


后台收尾：0074以原生PG查询复用现有业务统计，接通总览、用量策略读取/更新；预算状态返回实际provider，PG关闭D1行数保护的页面说明同步双语。D1/RPC同一管理流程通过真实计数、密文内容用量、配置revision冲突、Key撤销后的拒绝及公开HTTP入口。原用例仍将PG Agent数期待为null，经0067实际实现核对改为0；D1写授权沿用既有revision_conflict拒绝，未放宽授权。类型与Web构建通过，真实隔离API下中英文后台总览/用量页面通过；首次英文标题定位错误已按既有词条修正。206项能力入口核对无缺失，不等于每项均重跑云端。

原节点证书已完成production签发、Agent接收与加载，服务器本机openssl对真实监听验证TLS1.3、系统信任链与域名均通过。公网客户端遇到EOF/连接重置，直连及显式本地代理均可复现，尚未进入可证明的Trojan认证；保留失败，正在核对网络目标。未以本机TLS成功宣称公网代理通过。


网络对照补充：测试机公网地址仍为5.223.87.185，原隔离Agent保持53383监听；本机TLS成功。Mac使用原域名或显式公网IP、直连或127.0.0.1:10808代理均在TLS握手阶段EOF。一次18秒限定端口tcpdump报告0 captured/3 received by filter，证据不足以确定丢包层；未修改防火墙、原palsproxy-test-managed或公共端口。原订阅、证书和节点继续保留用于后续连接核对，不能签收公网Trojan。


### 2026-11-15 再次压缩执行范围

用户要求减少无必要工作、加快收尾。发布计划去掉重复条款及已完成的基本恢复/受影响页面验收，保留原节点业务收尾和候选交付。环境问题独立记录，在条件改变前不重复换通道实验；候选可整理，但不将未完成公网验收标为通过。

复核现有日志 `/tmp/palsproxy-node-remote-client.log`：测试机原生客户端已返回Cloudflare trace，脚本因只允许IPv4出口5.223.87.185而拒绝IPv6结果；进程以断言失败结束。该结果支持已取得代理请求响应，但尚不能替代出口归属核对、计量、撤权和归档断言，更不能视为Mac公网直连成功。后续只修正该验证假设并续验剩余流程，不重新部署或签发。


### 2026-11-15 真实流量与撤权后的证书连续性

测试机eth0实际全局IPv6与代理响应出口一致；保留原订阅路由，无DIRECT兜底、无TLS跳过。原生客户端请求通过，随后正式机器用量接口确认Alice上下行均大于0。原IPv4专用断言已修正，不将同机测试称为Mac公网直连验收。

撤权后旧下载拒绝、旧凭据连接失败，但增加的TLS连续性核对发现53383连接拒绝：成员配置版本由2推进3后，Agent配置查询要求原证书部署版本等于最新节点版本，证书选择被遗漏，Agent停止监听。这是产品故障，不是撤权验收成功。当前客户端与隔离Agent容器在finally中停止，Worker/schema/DNS和原证书状态保留用于修复复验；未申请新证书。

修复将成员变更后的适用修订保存在现有证书选择行中，只有受授权的成员协调更新才推进；普通配置编辑仍因修订不匹配而不携带证书。原始部署/签发身份不改写，新证书选择清除该成员修订。Agent只在收到当前明确选择时按原始请求读取本地材料，仍校验节点、主机名、CSR、指纹、私钥和信任；原签发/接收流程保持严格版本校验。续期采用当前节点修订。D1迁移0135、PG迁移0075，尚未应用云端原环境。

定向Go证书存储与真实TLS测试通过；类型检查通过。双库契约初次启动缺环境路径、D1迁移注释分号被分句器拆开，随后发现新增测试提前改变了尚未完成工作流的配置修订；均修正测试输入/阶段后继续同一范围验证，未重复全量。最终结果待本轮进程结束补充。


最终补验 `/tmp/palsproxy-cert-member-loading-contract.log`：D1与Supabase RPC均通过，包含成员版本推进后保留选择、心跳证书观察被接受、部署状态仍为loaded、续期以当前节点版本创建、普通连接设置修改后不再下发旧选择。测试使用原有合成CA，不重复真实签发。早先误插入辅助函数的测试块已删除，失败日志保留；不是产品工作流放宽授权。

`/tmp/palsproxy-cert-member-go-batch.log`：本批一次 `go test ./...` 通过；`/tmp/palsproxy-cert-member-check.log` 类型通过。Linux Agent构建SHA256为7f3891f54ea795dcc894587db8cf2d9324e4a33ea9b4e2c36b2b9a19f3b84c7a，尚未上传。云端原环境仍为0074/旧Agent，不能把本地修复称为真实问题已关闭。

专用SSH到期前最后只读核对仅原palsproxy-test-managed运行，临时客户端PID和18796监听不存在；原私有状态目录保留。专用key于2026-11-15T02:46:57Z到期，已请求用户确认续期7天，未回退默认身份、未修改SSH限制。公网路径的独立未验收项仍保留。


控制面修复已在原隔离环境应用：0075迁移完成，原RPC更新；目标配置dry-run通过后，Worker从e9a8ad8c-60f0-4627-b646-0264e1b4f6d8更新为eee8f3f8-76d4-423c-a094-f39197409cb1。未创建新环境、未新增签发。原节点选择恢复前，事务核对精确schema/function归属、原request_id、版本2→3的成员协调审计，并解密比较除成员/版本外的设置和私密参数完全相同，只更新现有选择的成员修订。原签发事实保持不变。这是已受故障影响测试数据的显式恢复，不增加产品兼容路径。

清理只读核验覆盖125份已结束测试manifest（含30/32位schema名），schema/function残留为0；明确排除仍保留的原节点验收环境。Worker本地默认打包与原Supabase配置打包均通过。SSH续期确认仍待，修复版Agent尚未上传。


### 2026-11-15 候选安装交付核对

等待SSH续期期间核对实际安装入口，发现Supabase示例仍为早期身份预览：缺ASSETS/Custom Domain占位，Cron显式关闭。补齐与当前入口匹配的静态SPA、四路Cron、认证/分发变量和默认关闭脚本，保留HTTPS RPC及D1预算关闭；未新增服务或真实部署。`/tmp/palsproxy-supabase-template-bundle.log`目标配置dry-run通过。部署文档移除残留“长期认证签发器入口”要求，并按实际四路Cron描述调度。

候选说明集中链接安装、数据库、认证、备份、告知及本批证据，清楚保留真实撤权、外部直连和Free未实测边界。9个skill归档文件与显式允许源逐字节核对一致，未重新导出或引入私有材料；候选说明相对链接有效。未重复业务回归、未变更正式站点；SSH续期确认仍待。


### 2026-11-15 专用SSH续期、真实撤权复验与最终清理

用户明确批准同一专用key续期7天。经原bootstrap身份仅替换该公钥expiry-time至20261122035818Z，保留restrict、其他key及原文件权限；专用连接验证成功。未开启端口转发、未修改SSH服务/防火墙/原容器。修复版Agent上传原目录并验证SHA256与候选一致。

`/tmp/palsproxy-node-member-fixed-live.log`：复用原Worker、schema、节点及production证书，普通成员与所有者分别从正式订阅下载原生sing-box配置，只添加环回入口，默认TLS验证保留。真实Trojan请求与成员上下行增量上报通过；切回私有后旧下载拒绝、旧代理凭据失效，系统信任TLS仍正常，所有者原客户端继续成功。随后正式归档并由原Cron完成DNS自动回收。本轮没有新CA签发。这关闭此前“撤权停掉整个监听”的实际故障；不作为外部网络入站证据。

`/tmp/palsproxy-node-member-fixed-cleanup-proof.log`：供应商侧精确查询该节点A/TXT名均无记录，正式API撤销机器后旧Agent身份返回401/authentication_required。初次Python默认请求头遭403；使用已核对的Agent请求头取得产品401，不将403当作产品撤权证据。

远端临时容器/两份客户端及两个精确测试目录已删除，原palsproxy-test-managed保持运行。Cloudflare清理初次OAuth过期401，现有Wrangler登录刷新后继续同一清理；确认单个BackgroundTaskRunner namespace删除、Worker不存在，Cron随之回收。随后按迁移摘要/RPC归属标记删除原隔离schema/function，独立查询126份manifest对应对象残留为0（`/tmp/palsproxy-node-final-absence.log`）。临时本地会话、客户端配置、Worker秘密副本及导出的账户JWK已删除，原DNS凭据与production账户数据库保留。公开证据和脱敏manifest保留。

候选交付说明及当前状态已同步：实现修复与已测节点生命周期完成；外部公网直连和独立Free预算仍未签收。没有重复全量JS回归、没有正式部署或自动提交推送。

### 2026-11-15 公网端口纠正

用户明确防火墙仅开放22/80/443，允许项目使用80/443。此前53383连接失败不能解释为整台测试机不可达。本机TCP连接22/80/443均成功；进一步使用原有订阅与原生sing-box 1.14.4，通过既有443 VLESS Reality节点请求Cloudflare HTTPS trace，出口确认为5.223.87.185。未跳过TLS验证，未修改防火墙、容器或远端配置，本机临时客户端及配置已清理。脱敏结果：`work/deploy/public-443-recheck-20261115.json`。这关闭了“需要用户提供另一网络路径”的判断，不替代当前Trojan公网443补验。

### 2026-11-15 Trojan 443 公网补验（运行中）

原隔离环境已清理，本次沿用现有端到端夹具、production账户和已验证Linux Agent，建立单个隔离Cloudflare/Supabase环境。节点内部53383，订阅公网443；DNS/证书就绪后才短暂借用原非AutoRemove项目容器端口，finally恢复原容器，不改防火墙。既有VLESS公网成功只作为路径预检，不替代本轮Trojan。

运行日志：`/tmp/palsproxy-trojan443-cloud.log`；私密manifest目录：`work/identity-rpc-test/palsproxy_test_45c0820ff17e41c39c98ddeb9c4cad80`。当前DNS pending、Agent已配对，尚无公网Trojan通过结论。未重跑全量回归，未部署正式站点。

### 2026-11-15 Trojan 443 公网补验结果与清理

本轮Worker `palsproxy-rpc-test-7afd44e458848aa7`，实际上传版本`10a2bf94-881b-4e32-89a0-ff6bb5dd54a4`；远端Agent SHA256与候选一致：`7f3891f54ea795dcc894587db8cf2d9324e4a33ea9b4e2c36b2b9a19f3b84c7a`。真实Cron自动完成DNS与production证书签发/加载；原容器在准备期间保持运行，仅就绪后短暂借用443。

首轮 `/tmp/palsproxy-trojan443-cloud.log` 终态失败：切换容器后立即下载返回409/subscription_required_source，finally恢复原容器并保留节点与证书。恢复同一Agent后等待订阅重新可用，未修改产品准入或重签证书。夹具已增加有界就绪等待、保留原失败摘要及成功后的临时凭据清理，语法检查通过；不重跑已完成的签发流程。

`/tmp/palsproxy-trojan443-resume.log` 退出0：Mac原生sing-box 1.14.4通过实际订阅、443、默认系统TLS验证完成HTTPS trace，出口5.223.87.185；成员上下行相对基线增加。切回私有后旧下载和旧代理身份拒绝，所有者原客户端仍成功。随后正式归档，Cron自动DNS清理完成。

`/tmp/palsproxy-trojan443-cleanup-proof.log`：供应商侧精确A/TXT名称均为空，机器经正式API撤销，旧Agent凭据401。临时容器及精确远端目录移除，原palsproxy-test-managed恢复；`work/deploy/restore-public443-20261115.json`记录原443订阅真实HTTPS请求成功。原80/443映射保留，未修改防火墙、SSH或无关服务。

Worker/Cron及唯一BackgroundTaskRunner namespace已清理并核验缺席；`/tmp/palsproxy-trojan443-schema-cleanup.log`记录迁移摘要/函数归属核对后的隔离schema/RPC删除，独立连接确认schema_absent/rpc_absent均true。临时账户JWK导出、会话恢复文件、managed配置、Worker秘密副本及客户端配置均已删除；保留原账户数据库、用户DNS/数据库凭据及脱敏证据。

本轮关闭公网Trojan缺口，未做新全量回归、未正式部署。独立Free套餐仍无实测证据，候选明确保留此发布验证边界，不能将Paid成功改称Free通过。
