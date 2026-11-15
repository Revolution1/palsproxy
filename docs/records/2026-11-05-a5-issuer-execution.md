# A5 独立签发执行器与调用适配

增加 issuer 命令和 acmeissuer HTTP handler，使用已注册的专属账户库、独立 Bearer 秘密、固定 staging 和回环监听。远程需要操作员配置 HTTPS 入口。独立进程生命周期在退出时取消请求、等待 HTTP 关闭后释放数据库，未接入 managed 机器凭证。

内部 create/lookup 共享 CreateClaim 与安全 OrderReceipt。AccountStore 在独立 bucket 保存提交标识、输入摘要和回执，同时索引 request_id；同请求换标识、同标识换 CSR/版本/账户均拒绝。精确重放只返回已有结果。最多 1024 条保留记录，不自动过期或清理。账户当前状态检查是只读前置，失败不会占用本地提交权；真正 newOrder 之前先同步保存 submitted。CA 结果未知保持该状态，重启不重发；控制面丢回执时可查询原 order_known。Lookup 仅返回事实，可在账户撤销后读取，不授予继续签发权限。

公开 CSR 校验复用 Go crypto/x509、encoding/asn1 与原私钥库的共同解析器；验证签名、P-256/SHA256、单一精确 DNS SAN、空主体、单扩展请求、DER 指纹以及 PEM 边界。与原本地 CSR 验证共享规则，不手写签名或 ASN.1 编码。这里只验证提交材料；当前成员/节点/DNS 授权仍必须由控制面在派发前检查。

HTTP 认证早于读取输入，使用固定时间摘要比较；只接两个 POST 路径，32 KiB 请求上限、单处理槽、30 秒预算、no-store、固定错误。Worker CertificateIssuer 使用操作员 HTTPS origin 与专用秘密，手动拒绝跳转，回执最多 8 KiB，逐项核对提交/请求/CSR/账户绑定；不透传错误、不自动重试。内部响应 schema 已加入 contracts，不声明新的成员 API 或 capabilities。

验证包括真实 ACME 库+本地 TLS CA 桩+真实 HTTP handler：8 路并发只创建一个订单、关闭重开同回执、CA 丢响应不再下单、控制面连接断开后只读查回、普通机器 token/错误秘密/错误 CSR/账户/未知字段拒绝、只读账户检查失败后同标识可恢复。CLI 测试以明确的合成注册账户检查启动、401/400、退出与解锁，不伪称实际 CA 注册。Worker 适配器的两个专项验证完整回执、未知状态、跳转/错误/超大体积/错误绑定/配置/取消；它们采用 HTTP 回执桩，不是 Worker→真实 CA 全链实测。

尚未接通：Worker 业务任务派发与恢复入口、账户配置投影、TXT 生命周期、签发完成与回传、部署/续期和页面状态；服务启动不代表自动签发产品已经完成。没有真实外部 CA/DNS 变更，没有预览数据库迁移或部署。无 UI 修改，完整计划保持进行中。

最终验证：Go 全包通过，CLI/acmeissuer/certrequest race 通过；Worker 适配专项 2/2 通过；pnpm check、pnpm build 通过；完整 pnpm test 485/485 通过，0 失败/跳过，360609ms。日志：/tmp/palsproxy-issuer-execution-go-final.log、/tmp/palsproxy-issuer-execution-race-final.log、/tmp/palsproxy-issuer-execution-worker.log、/tmp/palsproxy-issuer-execution-check.log、/tmp/palsproxy-issuer-execution-build.log、/tmp/palsproxy-issuer-execution-tests.log。
