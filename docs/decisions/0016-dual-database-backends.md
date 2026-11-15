# ADR0016：D1与PostgreSQL双后端

2026-11-13最新范围：用户已采纳简化，产品运行路径只维护D1与Supabase HTTPS RPC；下文Workers直连/Hyperdrive试验仅作历史证据，不再作为首版部署选项。原生PG驱动用于迁移、必要管理和测试，共用SQL/事务仍复用；代码与部署示例的退出工作尚待完成。见[后端发布计划](../backend-release-plan.md)。

2026-11-13，用户明确要求同时维护D1与PG。这里兼容的是两个当前数据库后端，不是首版旧协议或旧模型。每个实例配置选择一个后端，不双写、不自动跨库回退；切换既有数据另有显式迁移与验收。

API、校验、授权语义、幂等身份及业务服务共用，数据访问维护原生SQLite和PostgreSQL实现与各自迁移。禁止运行时正则翻译SQLite语法、模拟changes()或复制第二套业务状态机。以用例所需的repository接口注入，不为每个函数制造框架。

D1保持默认部署与原有Free预算保护。PG使用官方支持Workers的pg驱动、事务池、证书链及主机验证、可配置连接/语句/锁超时；数据库凭据只在服务端Secret。D1写行保护不适用于PG，不通过伪造扫描行或写行指标代替PG资源计量。SQL数、传输字节、数据库大小与延迟分别记录。

本批先闭合原生连接/事务/迁移与实例初始化、登录、会话、OAuth身份绑定的双后端契约；随后复用相同业务入口扩展Agent与历史保留，再接全部来源、订阅、DNS/ACME模块。阶段未覆盖的能力不得在PG模式声明可用，PG不能据此列为全站可替换。每个垂直流程在D1与真实Supabase隔离schema执行同口径正反例，检查并发、撤权、未知结果和回滚；最终以真实Trojan和Cloudflare目标运行时验收，不只依赖本地连接成功。

真实数据库仅创建本批专用随机测试schema，schema内写入合成数据，验收后只清理该schema；不修改public/auth/storage或其他已有schema、不迁移现站数据、不自动部署正式站点；既有测试授权下可创建/验收/删除隔离短期Worker。用户已提供连接凭据并要求继续开发测试，复用授权，不再重复索取密码或一般测试批准。

已验传输为Hyperdrive（自定义官方CA、verify-full、缓存禁用）→Supabase直接数据库端点。Node直连用于迁移/隔离契约；当前Workers直接socket自定义CA失败，明确拒绝，不关闭TLS校验。Supabase OrioleDB默认引擎出现可复现父子表事务失败，应用迁移局部选heap，保留SERIALIZABLE。具体失败对照与清理证据见[批次记录](../records/2026-11-13-dual-database.md)。

2026-11-13补充：Supabase固定业务函数+HTTPS RPC已在真实Workers验证技术可行，作为不经过Hyperdrive的后续访问适配方向。每个原子动作一次RPC，函数内授权/状态/幂等完整一致；不提供任意SQL端点，不把原生PG多次事务查询拆成独立HTTP。正式repository未实现前不加入部署选项或capabilities，默认D1不变，Free与Supabase预算独立验收。

2026-11-13身份切片已按上述方向实现：固定identity_v1函数承载原子领域动作，repository复用服务，标准fetch入口无需Node/Hyperdrive。D1/原生PG/RPC共用契约和真实Workers产品API通过；仍是identity-preview，其他业务不得复用HTTP多请求伪装事务。运行HTTP参数与部署SQL参数分开，未实现的RPC参数明确拒绝。

2026-11-13安全设置切片：新的原生PG与RPC业务共用固定领域SQL函数security_v1，避免复制两套事务规则；D1继续原生实现，共用服务与行为契约。新增会话公开ID/撤销回执及站点访问策略操作，API Key、来源等依赖未补齐前仍拒绝。原子授权同时检查实际会话新鲜度，不只信服务层缓存的Principal。

2026-11-13邀请切片：提取共享InvitationService并维护最小回执端口，原生PG与RPC共用固定invitation_v1，权限验证复用session_actor_v1。保留原链接加密恢复与原子请求准入，不靠跳过预算或把依赖未实现的统计设为0接通流程；成员目录/API Key与完整用量管理继续标为未适配。

2026-11-13后台成员及个人资料切片：MemberService与最小MemberStore复用现有API，PG/RPC共同执行member_v1，D1保持原生事务。实际分组关系/Key表仅为后台筛选、统计与停用撤销提供事实，不先行启用依赖更广的分组变更或Key认证。公开成员目录依赖来源可见分享，继续拒绝而非返回伪造0；头像沿用统一PNG清洗与权限规则。传输边界按固定动作有界扩大，不将整个RPC入口放宽。

2026-11-13治理扩展：原生PG/RPC的凭据和站点共用governance_v1，business_actor_v1在原子操作内核对真实Key、scope及资源名单；会话专用操作保留限制。活动与管理审计经audit_v1读取已有事件和当前已适配目标；公告经notice_v1维护草稿/发布/撤回与实际组受众。D1继续原生规则、共用服务和同口径契约。Key/公告每次创建独立回执仓储，有界回收本人对应回执；PG仍是有限预览，公开目录/来源、分组变更及Agent等未迁移能力不因此启用。
