# A5 签发结果本地接收

节点准备 CSR 后，返回证书必须对应原请求；收到材料不等于已经部署。新增 certrequest Store.Accept/Certificate，复用独立 certificates 验证器，原有 control 入口委托该验证器，避免两套信任规则。

- 接收有界、叶证书在前的 PEM 链，拒绝其他块、重复证书、异常前后缀及超限数据。
- 原持久请求核对机器、节点、版本、域名和 CSR 签名/密钥，再校验返回证书与本地私钥及当前信任库、有效期、serverAuth。
- 单个精确 DNS 名称，不接受泛域名、附加 DNS/IP/URI/email、CA 叶证书或不同 CN。链内 CA 不成为新信任锚。
- bbolt 同步事务首次保存，重复同链幂等，不同签发结果或损坏记录不能静默覆盖；读取亦重验当前时间与信任。
- 公开摘要只有绑定、CSR/证书指纹、有效期、信任类型与 awaiting_deployment；不导出私钥，不改变监听或健康观测。

专项覆盖并发重试、重启读取、过期、信任撤回、版本变化、错误密钥、名称扩张、恶意 PEM、损坏记录与完整链。此轮没有页面变更，不沿用旧截图作为新验收证据。

尚未完成：控制面当前授权、CA 账户/订单、DNS TXT 清理、签发任务接入、监听部署证明、续期和本地密钥清理。无外部 CA 或 DNS 操作，不声明自动证书功能可用，A5 和全计划保持未完成。

验证：最终版本 go test ./... 与 go test -race ./internal/certrequest 均通过；pnpm check、pnpm build 通过；pnpm test 全部 466 项通过、0 失败。项目日志：/tmp/palsproxy-issued-check.log、/tmp/palsproxy-issued-build.log、/tmp/palsproxy-issued-tests.log。
