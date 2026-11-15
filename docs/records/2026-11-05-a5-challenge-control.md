# A5 控制面挑战编排

## 实现

0081 增加 certificate_challenge_operations，分别记录 prepared/submitted/accepted/authorization_valid，以及原接受回执阶段和 CA valid 事实回执。accepted/acceptance_state=valid 不能被误当作完整域名授权已核对。

CertificateChallengeOperationsService 复用现有任务、原订单、原 proof、执行器传输及当前身份授权：开始前核对新鲜公共 TXT 和完整原 proof；原子领取后才发起接受请求。未知响应保留 submitted，普通重复开始只查原回执；显式 retry 使用原 claim 和 proof，重新检查当前权限和 TXT 状态。

恢复单独核对执行器原回执及原 CA 授权。匹配原账户、执行器、CSR、订单、节点版本、域名与 authorization URL 后才能记录 valid。已发生事实可在在途撤权后保留，但不能据此重新授予操作权。

数据库和应用层同时约束挑战与 TXT 清理：领取挑战要求原 TXT 仍为 present；领取清理要求不存在 submitted/accepted 挑战。两者并发只有一个成功。prepared 尚未发送 CA，可以被清理抢先阻止；CA 原授权 valid 后允许清理。原回执不回退、历史不删除，重复操作不转移到新执行器或新 proof。

内部返回包含原 proof 的编排对象，尚未作为成员响应。普通页面/自动运行、安全公开投影、CA invalid/expired/revoked 等终态、最终签发与部署继续；未知或失败观测不会提前释放 TXT。

## 验证

- 定向 5/5 通过：并发单派发、接受与授权 valid 分离、清理原子互斥、丢响应后撤权恢复、显式原 claim 重试、公共观测失效不派发、最终撤权阻断、错误原授权回执不得释放清理。
- 写权限 Key 派发与读权限 Key 恢复的交叉拒绝场景已在完整回归中通过；本模块新增 6 项均通过。
- pnpm check、pnpm build 通过，完整 pnpm test 517/517 通过。日志 /tmp/palsproxy-challenge-control-{check,build,full}.log。
- 上轮完整回归 511/511 通过。无 Go 代码变更；迁移只在隔离数据库测试，无真实 CA/DNS 请求、预览库迁移、页面变化或新增截图验收声明。
