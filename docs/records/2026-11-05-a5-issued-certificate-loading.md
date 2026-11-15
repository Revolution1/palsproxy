# A5 原任务证书加载

## 实现

certrequest.Store.Material 只按原 machine/node/revision/name/request 读取私有库中的已签发材料，重新验证当前信任/有效期、原 CSR 私钥、CSR 摘要和精确指纹。返回的本机内存材料字段禁止 JSON 序列化，不创建私钥副本文件、不加入面板响应或用量备份。

私有运行配置增加可选 issued_certificate（request_id/csr_sha256/fingerprint_sha256），不是普通成员配置字段，也不是文件路径。共享契约与 Go 节点解析都校验格式并拒绝显式 null；普通节点创建接口不能注入这个选择。控制面尚未生成该字段，不自动把“最新已签发”当作已授权部署。

Fleet 复用已有 Xray Trojan TLS 启动与应用状态逻辑，通过 NewFleetWithIssuedCertificates 获得本机请求库及操作员信任池。明确选择 issued 时核对节点精确版本再加载，不使用外部别名替代错误绑定；普通外部证书路径保持原逻辑。外部路径的旧材料保留不能误用上次 issued 材料。managed 命令连接本机库与信任配置，但没有部署选择时仍使用既有外部证书。

## 验证

- 真实 Xray TLS 监听器握手取得叶证书，SHA-256 与指定签发回执及 AppliedCertificates 相同；相同配置可重复应用。
- 错误指纹、将旧请求用于新节点版本、无操作员信任、显式 null 选择均拒绝；切回配置正确但文件缺失的外部别名时，也不得保留此前 issued 材料。加载元数据明确为 loaded；错误应用清除已应用元数据，不能虚报已部署。
- 验证 Material JSON 结果为空对象；私钥不进入 API/日志/磁盘派生文件。
- Go 全量、core/certrequest/nodeconfig race、pnpm check/build 均通过；完整回归 529/529 通过、0 失败，约 406 秒；全量日志 /tmp/palsproxy-certificate-load-full.log。
- 未访问真实 CA/DNS，未迁移预览数据库；无页面改动或新截图声明。

## 剩余

控制面需要持久授权部署选择、机器配置版本更新、Agent 精确部署 ACK 及失败恢复，随后接成员统一签发/部署流程和页面。当前只验证本地加载路径，不代表端到端自动部署/续期已经开放。完整 A5–A8 及其他未验收项不缩减。
