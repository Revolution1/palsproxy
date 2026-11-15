# A5 签发账户持久化与恢复

acmeissuer.AccountStore 使用独立 issuer-account.db 保存 P-256 账户私钥、面板/执行器/CA 绑定、注册状态和已接受条款。数据库与节点 CSR、用量库分离；只给受控签发执行器使用，普通 managed 节点不获得此账户。公开构造器固定 staging，执行器 ID 为规范 UUID，面板为 HTTPS origin。私钥从不出现在 Snapshot，公开指纹为 DER SubjectPublicKeyInfo 的 SHA-256，与 Worker 订单契约一致。

抽取 internal/privatedb.Open，账户与已有 CSR 库共用私有目录/普通文件/0600/拒绝符号链接和 bbolt 排他锁规则。没有新存储框架或 Python。原 CSR 文件名、bucket、身份绑定和记录格式不变。母目录须由操作员持有，不声称能抵御同用户恶意进程；无需通过迁移重写已有私钥库。

账户状态 prepared → submitted → registered。Open 只本地生成并同步保存一次密钥，不联系 CA。RegisterOnce 每次显式尝试重新发现当前条款，要求传入完全匹配的 HTTPS 条款 URL（CA 无条款时允许空值）；先持久 submitted，再由成熟 ACME 库注册。响应丢失、5xx、不可信账户或注册后落盘失败均不清除提交状态或更换密钥。既有账户响应转只读查询，不重复注册。

Recover 只发送 onlyReturnExisting 查询；缺失、失效、外部 URL 或不同账户身份拒绝，缺失不触发重新生成/注册。BoundOrders 对照持久账户 URL、公钥指纹，并实时重读 CA 账户状态，只有有效且完全相同的账户才生成订单适配器；不能只靠旧本地 registered 标记继续使用已撤销账户。

测试使用真实 ACME 库与本地 TLS 协议桩，核对公开 JWK 签名请求绑定和 onlyReturnExisting。覆盖：条款不符零注册、条款更新不沿用缓存、创建后丢响应/关闭重开同密钥恢复、禁止重复注册、503/外部或撤销账户、查不到账户保留未知状态、已注册账户恢复、不同账户拒绝、错误订单公钥指纹、调用订单前实时撤销检查、面板/执行器/CA 绑定、权限、符号链接与损坏记录拒绝。已有 CSR 库和 Agent 回归同时验证。

仍未开放 CLI/API 或自动执行注册；没有真实 CA 账户、订单或 DNS 变更。缺失账户的人工核对、账户配置入口、执行器凭证/任务派发、DNS TXT 生命周期、证书签发/部署/续期继续。无 UI 修改，不能用本轮测试代替页面截图或完整签发验收。依据锁定 x/crypto/acme v0.49.0 与 [RFC 8555 账户查询](https://www.rfc-editor.org/rfc/rfc8555.html#section-7.3.1)。整体计划保持未完成。

最终验证：go test ./... 与 acmeissuer/certrequest race 通过；pnpm check、pnpm build 通过；完整 pnpm test 483/483 通过，0 失败/跳过，363739ms。日志：/tmp/palsproxy-issuer-account-go.log、/tmp/palsproxy-issuer-account-race.log、/tmp/palsproxy-issuer-account-check.log、/tmp/palsproxy-issuer-account-build.log、/tmp/palsproxy-issuer-account-tests.log。状态入口另补当前执行位置，区分当前缺口和历史阶段记录。
