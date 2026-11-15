# A5 控制面签发编排

## 实现

0083 增加 certificate_issuance_operations，分别记录 prepared/submitted/issued。准备要求原挑战已经确认 authorization_valid，提交领取检查任务、节点版本、机器、DNS 授权及原创建 Key 的当前有效性；签发执行器仍再次核对实时 CA 状态。该历史里程碑不替代 CA 当前检查。

CertificateIssuanceOperationsService 复用当前任务授权、原订单 claim 和专用传输。首次领取后再次检查授权才派发；未知响应保持 submitted。重复 start 使用只读 issue-recover；显式 retry 必须当前写权限且复用原 claim，由执行器持久账本防止重复 finalize。恢复仅需当前资源读权限，不会发送新 CSR。配置切换不将旧任务转发给新实例。

签发结果必须匹配原执行器/账户/CSR/订单/节点版本/域名，才可原子保存。已发生事实可在响应途中暂停或撤权后保留，但不能授予部署/后续操作权。issued 及原回执不可修改、状态不可回退、记录不可删除。证书内容为内部私有传输材料，不加入成员响应或审计元数据；issued 不等于节点部署。

## 验证

- 定向最终 5/5 通过：并发仅一次 issue、重复/恢复/显式重试、原回执不可替换、暂停前拒绝与在途事实保存、撤权后只读恢复、错误原绑定/节点版本拒绝、API Key 读写权限分离。
- 首次定向测试发现测试数据直接将 DNS 状态改为 revoked 却未清除 token_sealed，数据库约束正确拒绝；修正测试设置同步清除后通过。
- pnpm check、pnpm build 通过；首次完整回归加载了修正前撤销测试设置；随后重叠的两轮运行出现大量本机 EADDRNOTAVAIL 连接失败，不能作为通过证据。已对确切进程发送 SIGINT 并确认终止，保留 /tmp/palsproxy-issuance-control-full{,-final}.log；被中断测试的 pending 错误属于本次停止。首个活动目标失败单独复跑 4/4 通过，新增编排定向 5/5 通过。确认旧进程全部停止、loopback TIME_WAIT 降至 8 后，单独运行的最终完整回归 526/526 通过、0 失败，约 401 秒，日志 /tmp/palsproxy-issuance-control-full-isolated.log。定向最终日志 /tmp/palsproxy-issuance-control-focused-final.log。
- 无 Go 变更；迁移仅隔离数据库，无预览迁移、真实 CA/DNS 调用或页面变化。

## 下一步

继续成员/API Key 安全投影及统一流程入口、Agent 领取证书与加载 ACK、失败任务释放、续期与页面状态。完整 A5 的网络/协议矩阵和 A6–A8 等未验收项不缩减；无新截图验收声明。
