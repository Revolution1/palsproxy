# A5 控制面 CSR 校验基础

自动签发不能直接信任 Agent 请求中的域名或自报摘要。新增共享严格契约与 Worker 适配器；ASN.1/X.509 解析和 WebCrypto 签名验证复用 @peculiar/x509 3.1.0（MIT），reflect-metadata 0.2.2 按库要求先加载，依赖解析保存在 pnpm-lock.yaml。官方依据：[项目与使用文档](https://github.com/PeculiarVentures/x509)。不手写 DER 解析或 ECDSA 验证。

输入只允许当前 Agent 的单个 PEM CSR，限制文本/DER 大小、canonical UUID、正版本及规范化精确 DNS 名称。与独立传入的 request/machine/node/revision/server_name 逐项比较，再校验 P-256、ECDSA SHA-256 签名、空 Subject、唯一扩展请求属性、唯一 DNS SAN 和 DER SHA-256。拒绝多名称、IP/通配符、CA 权限、其他属性、额外 PEM、损坏签名、额外字段及不匹配任务。所有失败使用固定错误，不返回解析器输入或秘密属性。

返回公开规范化 CSR 与原 DER 指纹；签名不证明成员或域名授权。应用服务尚须从当前有效持久任务独立读取 expected，处理机器身份、成员权限、DNS 范围、任务状态与版本，并在提交前复查。当前未增加公开路由、capability 或页面，不把这一纯验证模块表述为签发 API 已完成。

真实 Go CLI 生成的公开样本位于 apps/worker/test/fixtures/agent-certificate-request.json，只存公钥和签名请求，不存私钥。专项覆盖正常 Go 请求、PEM 换行变化、全部任务字段不符、非法域名、摘要与签名篡改、额外属性/扩展/SAN、其他曲线。Miniflare 在没有 nodejs_compat 的条件下运行同一适配器，验证真实 Go 签名并拒绝重新计算摘要后的签名篡改；禁止外部 IO。测试入口仅在测试 bundle 中，不进入产品路由。

此轮无页面变更；不以旧截图作为新 UI 验收。控制面授权/持久签发任务、CA 账户和订单、TXT 清理、监听部署、续期与整个 A5 仍待继续。

验证：专项 5 项通过；最终 pnpm check、pnpm build 通过，pnpm test 全部 471 项通过、0 失败/跳过。日志：/tmp/palsproxy-csr-admission-check.log、/tmp/palsproxy-csr-admission-build.log、/tmp/palsproxy-csr-admission-tests.log。此次未改 Go 源码，使用现有 CLI 生成跨语言样本。另修正文档中的旧演示描述：真实曲线使用采样 API，DNS 授权为节点内联操作。
