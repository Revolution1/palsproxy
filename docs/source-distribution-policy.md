# 节点源、共享范围与分发 IP 策略

2026-11-16人工确认：订阅下载IP窗口默认关闭，所有者在高级设置按需开启；下文建议数值不是默认强制启用。账户聚合、授权和其他限制不变，详见产品规则M29关联条款。

2026-10-30。真实策略页面、原子准入与跨成员重复账户关联已实现，见 [当前实现](source-distribution.md)；订阅裁剪和凭证出口尚未接入。下文保留整体设计，早期演示不代表真实完成。此文补充并修正 source-sharing-capacity.md 的静态设备模型，不能用分发 IP 代替真实在线 IP。

## 调研证据与边界

阅读本地参考快照：Xboard e68fec50ef48d86f7666c5ff5e758f2a6e9fa313，Xboard-Node 0a29338e1f102a462363ce3527417029f89bab28。没有复制上游实现。

- [Xboard DeviceStateService](https://github.com/cedar2025/Xboard/blob/e68fec50ef48d86f7666c5ff5e758f2a6e9fa313/app/Services/DeviceStateService.php)：setDevices 按用户/节点写入 IP，normalizeIP 标准化，getDeviceCount 跨节点去重并过滤过期状态；该版本 TTL=300 秒。
- [Xboard-Node Xray dispatcher](https://github.com/cedar2025/Xboard-Node/blob/0a29338e1f102a462363ce3527417029f89bab28/internal/kernel/xray/dispatcher.go)：identifyAndCheck 从入站 session.Source 取得真实代理连接的来源地址，checkDeviceLimit 按认证用户及 IP 计数，TCP 连接引用计数随连接生命周期更新。该代码不能证明所有协议、内核和部署版本行为相同，也不是对上游所有实现并发正确性的审计。
- [Tracker](https://github.com/cedar2025/Xboard-Node/blob/0a29338e1f102a462363ce3527417029f89bab28/internal/tracker/tracker.go)：内核提供每用户 alive IP，FlushAliveIPs 用于上报。面板汇总和节点拦截属于不同层次。
- [Server 类型](https://github.com/cedar2025/Xboard/blob/e68fec50ef48d86f7666c5ff5e758f2a6e9fa313/app/Models/Server.php)：协议类型用于设计手动节点字段，不代表 PalsProxy 已实现协议转换/代理内核。

这是 Xboard 参考实现的证据，不能推断每个第三方机场具体计数口径。提供商可能按节点或账户全局、活跃窗口或连接数限制，需向其核对。PalsProxy 是订阅配置中转，代理流量仍由客户端直接连接第三方节点，不经过 Worker。

| 观测 | 可知 | 不可知 |
|---|---|---|
| 订阅分发请求 IP | 哪个网络出口请求了配置 | 实际代理连接数、设备/人数、是否继续使用缓存 |
| 受控 Agent 上报 | 自建节点认证用户的连接 IP/状态 | 第三方账户在线状态 |
| 提供商授权接口 | 提供商明确返回的计数及时间 | 未返回的设备身份、过期数据代表的现状 |

同 Wi-Fi/NAT 多人可能只有一个 IP；同一手机 Wi-Fi/蜂窝/IPv6 临时地址可能有多个；订阅拉取可能走代理，而节点连接走另一条路径。6 小时是本产品分发窗口，不是 Xboard 的 300 秒在线状态窗口。无法凭订阅下载限额保证不触发上游限制。

## 来源定义与手动录入

source.kind = subscription | manual。manual 是已有连接参数的录入，不是部署服务器；managed 节点仍由服务器/Agent 模块管理。

一份手动来源可包含多个节点。公共字段：别名、协议、主机、端口、地区；认证字段按协议区分 UUID、密码、用户名、加密方式；按协议能力呈现 TLS/SNI/ALPN、传输、Reality、Hysteria 版本、TUIC 等配置。服务端采用协议判别联合运行时 schema，拒绝不支持的字段组合；凭证加密存储、只写更新、日志脱敏。类型支持按客户端矩阵验收，不以枚举存在宣布支持。

当前演示只录入基础表单，保留名称/协议/地区摘要；地址、端口、凭证不保存或连接。高级协议字段、导入解析、真实测试待实现。

## 共享范围

private / circle / groups(group_ids)。默认 private；所有者自行选择分享范围，不设置上游许可状态。所有者可编辑；其他成员不可编辑。分组取并集，私有来源不能从直接 URL、模板、集合或历史发布获得访问。目录可见不等于凭证访问。

当前授权：分享给组覆盖当前及未来有效成员；新增成员自动获得该组授权，无需来源所有者确认；移出组立即撤销对应组授权，多组并集重新计算，显式排除优先。旧成员授权快照与逐人确认不再是目标规则。后续构建、下载与条件请求均复核当前授权。客户端已下载的第三方凭证不能远程收回。

当前演示按实时组成员过滤来源库、朋友圈公开分享、创建向导及工作台输入；尚无服务端授权或授权快照。

## 订阅分发 IP 限制

独立开关。默认建议输入 5 个 / 6 小时，不自动声称等于上游设备上限。服务端每账户限制组计数；尚未归组时按来源。同一来源所有所有者/成员/订阅/设备入口共用计数；同上游账户多个来源必须绑定同组。复制来源不得扩容；外部使用不可观测，需保守设置预算。

1. 认证入口、解析可信客户端 IP、检查来源状态与用户授权。
2. 将 IP 标准化（含 IPv4-mapped IPv6）；由服务端 HMAC 形成限制组内去重键。只信任已验证 Cloudflare 入口的地址头，剥离不可信转发头；缺少可信 IP 拒绝受限来源分发。需按实际部署验证 CF-Connecting-IP/Workers 子请求/Pseudo IPv4 行为。
3. 在限制组串行原子事务内读取有效记录，窗口采用 lastIssuedAt > now − window。已在窗口内的 IP 可以刷新，更新 lastIssuedAt；新 IP 只有未满时准入。被拒绝的请求不占位、不续期。
4. 容量已满时，仅在此请求输出中剔除该来源，不修改用户草稿或永久发布；已有 IP 继续准入。窗口过期只释放“分发许可”，不释放设备 exposed 名额，也不表示原客户端断线。
5. 根据准入来源重新渲染模板、重新校验所有节点/策略组/规则引用；剔除后无有效配置则返回 SOURCE_DISTRIBUTION_EMPTY 或配置不可用错误，禁止自动添加 DIRECT。明确 required 来源则阻止整个输出，其他来源可以省略。此动态裁剪规则取代旧文档对 IP 满额一律报错的笼统描述；静态设备预算不足仍遵循原规则。
6. 在可能暴露凭证前持久化预留/分发记录，响应失败保守保留。多组并发按固定顺序预留，有效配置确定后提交；未暴露预留可回滚，部分失败不可用内存回退绕过限额。模板执行失败不得输出原始未裁剪配置。

当前使用同一 D1 batch 持久化事务串行处理授权和名额，见 [ADR 0006](decisions/0006-distribution-transactions.md)；Durable Object 留作未来规模演进选项。不要用 KV 读改写实现强制限额。纯函数只计算准入，不承担持久化/并发/可信 IP 提取。

每次 GET/导出/API/真实数据测试/历史产物下载都经过同一分发边界，避免替代入口泄露凭证。HEAD 不发凭证、不续期；OPTIONS 不计数。启用动态策略的输出先禁用 304，返回 Cache-Control: private, no-store；内部构建缓存按来源集合/权限版本/模板版本隔离，不能把一个 IP 的完整输出复用于另一个请求。CDN 不得缓存公开响应。

限制服务失败应拒绝受限来源分发；降低上限不丢弃已有记录，新 IP 冻结，既有 IP 按窗口继续刷新；严格停发须单独禁用来源/撤销授权。记录原因、计数、策略版本、请求时间，不记原始凭证或完整 IP。贡献者默认查看成员和聚合状态，不展示他人网络位置。

## 早期 API 草案（下列路径未发布，以当前契约为准）

已实现的 3 个策略操作见 [分发名额 API](source-distribution.md)，其路径、版本与 scopes 已进入 OpenAPI。下列早期路径不得调用。

- POST /api/v1/sources：kind、节点判别联合或订阅 URL、share_scope/group_ids、distribution_policy。
- PATCH /api/v1/sources/{id}：所有者 + sources:write，If-Match；敏感字段只写。
- PUT /api/v1/source-limit-groups/{id}/distribution-policy：sources:policy，max_unique_ips/window_seconds/enabled。
- GET /api/v1/sources/{id}/distribution-status：所有者安全汇总；来源使用者仅可读自己的准入状态。
- POST /api/v1/sources/{id}/distribution-preview：仅虚构/脱敏数据的规则试验，不发真实凭证也不改变生产租约。

skill 顺序：读 capabilities → 新建/更新来源 → 设置共享对象 → 设置策略 → 脱敏试验 → 通过正式订阅入口分发。真实 API 未完成前不在 OpenAPI/capabilities 宣告可用。

### 共享模型简化（2026-10-30）

用户确认彻底移除上游共享许可功能：删除字段、选择器、页面标签、隐式门槛及相关错误。新建仍默认 private，所有者可直接改为 circle/groups；历史来源保留原分享范围，不自动开放。上游条款由所有者自行判断。来源授权、IP 分发限制、设备预算、撤销与使用记录继续独立生效。
