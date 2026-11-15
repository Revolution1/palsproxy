# ADR 0011：Cloudflare 原生 ACME 执行边界

状态：采纳。2026-11-11第二阶段已实现原生订单、DNS观察、挑战、签发及默认入口；云端原生staging首签/续签与公网Trojan已通过，原生production及Free预算仍未完成，不能将本地实现等同整体验收。

## 目标

自动 DNS/TLS 控制面在 Cloudflare 内独立运行，遵循[项目约束](../project-constraints.md)。节点 Agent 保管节点私钥、生成 CSR、安装证书；中央 ACME 账户、CA 请求与持久恢复不依赖 sub2api、Go HTTP 服务或 Tunnel。既有业务授权与 D1 状态继续复用。

## 库选型核对

先核对现成方案，再决定适配边界。核对 npm 发布源码而不只依据 README 的平台宣称：

| 候选 | 本次检查 | 结论 |
| --- | --- | --- |
| `@peculiar/acme-client@2.0.0` | npm 包声明 AGPL；不同于已使用的 X.509 库许可 | 不因包名相近而直接引入；本次不改变项目许可策略 |
| `@shortfuse/acmejs` | 上游 package.json 标为 0.0.0，接口/分发成熟度不足以优先替换现有状态机 | 本次不选 |
| `@fishballpkg/acme@0.18.0` | 固定全局 fetch，默认跟随重定向；JWS 层自动 badNonce 重试；高层 finalize 自行生成证书私钥；部分失败直接输出响应 | 不能直接满足固定出口、脱敏、持久单次提交及节点本地私钥边界；不 fork 整套实现 |
| `jose@6.2.17` | MIT、Web Crypto、支持 Workers 的签名/密钥/指纹模块 | 复用 JWS、JWK、RFC 7638 指纹；不手写密码学 |

来源：[Peculiar 上游](https://github.com/PeculiarVentures/acme-ts)、[Shortfuse 上游](https://github.com/clshortfuse/acmejs)、[Fishball 上游](https://github.com/fishballapp/acme)、[jose 上游](https://github.com/panva/jose)。协议依据 [RFC 8555](https://www.rfc-editor.org/rfc/rfc8555.html)。以上是本次固定版本的适配结论，不宣称候选库一般不安全或不可用。

## 实现边界

`adapters/acme-client.ts` 仅执行单步 HTTPS 协议交换：同密钥账户查找/绑定核对、订单创建/查询、DNS-01 观察/提交、提交调用方已验证的 CSR、读取证书链。只有固定 Let’s Encrypt staging/production；目录及响应中的后续 URL 同环境校验。使用原生 fetch/Web Crypto，无 Node 兼容层、文件系统或外置执行器。

账户只做 `onlyReturnExisting` 查找，不自动注册、不自动接受条款。导入的 P-256 JWK 校验公私钥一致性，公钥 SPKI SHA-256 与现有账户契约一致；签名仅包含公开 JWK 或已绑定账户 URL。账户私钥来自 Cloudflare Secret；离线 `issuer-account export-native` 已实现现有注册账户的私密文件迁移，保留账户/密钥/条款，不启动外置服务。

每次请求使用独立 nonce，查询使用空 POST-as-GET，挑战提交使用 `{}`。禁止自动跟随重定向、自动轮询和自动重试；响应限长、限时，错误不携带远端正文。协议层不知道用户权限，不能直接成为公开 API；调用方必须先校验授权并持久领取写操作。签发回复还须进行证书链、CSR、名称和有效期验收，不能仅因 CA 返回 200 就发布。

## 后续接入门槛

1. 0126 已为订单增加 D1 不可逆提交记录，与现有请求、账户、CSR、claim 精确绑定；内部 `NativeAcmeOrders` 与原业务服务可组合，专项覆盖并发仅一个写入者、中断后读取原回执、未知结果不重发和历史不可改写。0127已接入挑战、finalize持久记录；无法定位原订单的未知提交仍保守保留，不能以重试整个流程制造重复订单。
2. 已将同一原生适配器接入订单、TXT 可见性、挑战、授权、签发及续期全流程；不能把某一步接入原生、另一步仍依赖外置 Go 后称已迁移。
3. 账户 Secret 准备/迁移、条款记录、证书链校验和恢复操作有受控入口及测试；私钥不进日志、Git 或页面。
4. 停用外部 helper 后以真实 Trojan 完成隔离 Cloudflare 验收，再测量目标负载的 CPU、子请求、D1 与调度费用；本地 workerd 通过不能代替 Free 预算或公网验收。

第二阶段补充：0127保存挑战和finalize的原生提交及回执，未知结果只查原CA事实；统一 `CertificateIssuer` 默认选择 native，外置路径须显式 external-test。沿用已实现的业务API和调度，不新增虚假 capability。`PKIjs@4.0.1` 是本次核对的最新稳定版，复用其证书路径/签名/约束验证，结合原CSR、精确SAN、serverAuth和有效期核对；不宣称执行在线CRL/OCSP撤销检查。官方公开根按环境固定在 `trust/letsencrypt-roots.ts`，production仅信任已广泛部署的X1/X2，staging使用四个官方测试根，包含来源和DER指纹。正式站点尚未更新。原生staging首签与续签已完成真实Cloudflare/Agent/Trojan验收并清理；Free预算未通过，真实证据及限制以记录为准。

第三阶段：原生issuance细化为finalize、身份检查、逐根完整路径验证、回执发布四类独立调用，0128持久化私有证书准入检查点和根游标，数据库拒绝提前发布。每根仍执行PKIjs完整路径规则，任一原信任根通过才可发布；不是逐对签名替代路径约束。类型/专项和基础完整回归已有证据，云端合成测量仍有超预算峰值，Free门槛未关闭。细节见[分步记录](../records/2026-11-11-native-acme-admission-steps.md)。
